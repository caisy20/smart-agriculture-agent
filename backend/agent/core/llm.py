# -*- coding: utf-8 -*-
"""backend/agent/core/llm.py — 真实大模型大脑（ModelScope Qwen，OpenAI 兼容接口）

自主编排架构：不做任何固定注入。系统只告诉模型「有哪些工具 + 安全边界」，
模型自主决定需要什么数据、调用哪些工具；工具结果注入工作空间（对话上下文池），
多轮循环直到模型给出最终回答。

安全网（唯一硬约束）：
  - 每个工具执行前经能力网关（gate.py）鉴权，未授权的工具不执行；
  - db.query 仅允许只读 SQL（SELECT/EXPLAIN/DESCRIBE/SHOW、单语句、≤200 行）；
  - file.read 仅允许项目目录内、敏感文件拒绝、密钥自动掩码；
  - 写操作工具（task.create 等）不自动执行，转为用户审批提案。
降级策略：调用失败/超时时由 chat 路由回退到规则引擎（answers.py）。
"""
import json
import re

from openai import OpenAI

from config import LLM_API_KEY, LLM_BASE_URL, LLM_MODEL

_client = None

MAX_STEPS = 6  # 工作空间循环上限（防止无限查询）


def get_client():
    global _client
    if _client is None:
        _client = OpenAI(base_url=LLM_BASE_URL, api_key=LLM_API_KEY)
    return _client


def _skill_rows():
    import db as agent_db
    return agent_db.fetch_all(
        "SELECT id, name, `desc`, is_write FROM agent_skills ORDER BY sort_no, id")


def build_system_prompt():
    """动态工具清单 + 工作空间协议：模型据此自主编排（不注入任何业务数据）"""
    skills = _skill_rows()
    tool_lines = []
    for s in skills:
        tag = "（写操作，需审批）" if s["is_write"] else ""
        tool_lines.append(f"- {s['id']}：{s['desc']}{tag}")
    tools = "\n".join(tool_lines)
    return f"""你是农田智能助手，运行在一个受控工作空间中。工作方式：
1. 你拥有以下工具（tools），可自主决定需要什么数据、调用哪些工具：
{tools}
2. 需要数据时，在回复末尾单独一行输出 JSON 数组调用工具（可一次调用多个）：
[{{"tool":"db.query","args":{{"sql":"SELECT code, crop, moisture FROM plots"}}}}]
工具结果会自动注入工作空间并继续本轮对话；你可以连续多轮调用，直到信息足够。
3. 不需要工具时，直接输出最终回答（不要输出 JSON 行）。
4. 写操作类工具输出后需要用户审批，输出写工具调用即视为回答结束。
5. 数据库只允许只读查询；先查表结构可用 db.inspect，查数据用 db.query（表名、字段名以上面说明与数据库实际结构为准）。
6. 工作空间（项目根目录）下有 frontend/（前端页面与 js）、backend/（业务端/Agent 端/数据端 Python 代码）、database/（建库脚本）等目录与设计文档；涉及项目代码/文件的问题先用 fs.list 浏览目录，再用 file.read 读取具体文件，路径相对项目根目录。
7. 回答用简洁专业的中文，直接给结论；只能使用工作空间中的数据，不要编造数据之外的事实；plotCode 使用标准编号（如 A-15）。
8. 上文对话历史会在每次提问时提供给你：理解「它」「这个地块」「那 B-05 呢」等指代，直接基于上文追问，无需重新询问已确认的信息。"""


def call_llm(messages):
    """调用大模型，返回 (文本, 思维链或 None)"""
    client = get_client()
    resp = client.chat.completions.create(
        model=LLM_MODEL,
        messages=messages,
        temperature=0.3,
        timeout=60,
    )
    text = (resp.choices[0].message.content or "").strip()
    if not text:
        raise RuntimeError("模型返回空回答")
    # 模型自带思维链（Qwen thinking 系列返回 reasoning_content，兼容缺失）
    reasoning = getattr(resp.choices[0].message, "reasoning_content", None) or None
    return text, reasoning


def _clean_line(line):
    """容错清洗工具调用行：去代码围栏、<tool_call> 包裹、多余空白"""
    s = line.strip()
    if s.startswith("```"):
        s = s.strip("`").strip()
    s = s.replace("<tool_call>", "").replace("</tool_call>", "").strip()
    return s


def parse_tool_calls(text):
    """从回答末尾提取工具调用 JSON 行（兼容 <tool_call> 包裹/代码围栏/多行包裹）；
    解析失败返回 []（安全默认：什么都不执行）"""
    for line in reversed(text.strip().splitlines()):
        s = _clean_line(line)
        # 跳过空行与 XML 包裹行（如 </tool_call>、</parameter> 等模型偶发的收尾标签）
        if not s or re.fullmatch(r"</?[A-Za-z_][^>]*>", s):
            continue
        if not (s.startswith("[") and s.endswith("]")):
            break
        parsed = None
        try:
            parsed = json.loads(s)
        except Exception:
            for cand in reversed(re.findall(r"\[.*\]", s)):  # 行内嵌套情况兜底
                try:
                    parsed = json.loads(cand)
                    break
                except Exception:
                    continue
        if parsed is None:
            break
        if isinstance(parsed, list):
            calls = []
            for item in parsed:
                if isinstance(item, dict) and item.get("tool"):
                    calls.append({"tool": item["tool"], "args": item.get("args") or {}})
            return calls
        break
    return []


def strip_tool_lines(text):
    """去掉回答中的 JSON 工具行与 XML 包裹行（<tool_call>/</tool_call> 等），只保留正文"""
    out = []
    for line in text.splitlines():
        s = _clean_line(line)
        if re.fullmatch(r"</?[A-Za-z_][^>]*>", s):
            continue
        if s.startswith("[") and s.endswith("]"):
            try:
                parsed = json.loads(s)
                if isinstance(parsed, list):
                    continue
            except Exception:
                pass
        if "<tool_call>" in line or line.strip().startswith("```"):
            continue
        out.append(line)
    return "\n".join(out).strip()


def is_write_tool(tool_id):
    """未知工具按写操作对待（安全默认：走用户审批，不自动执行）"""
    import db as agent_db
    row = agent_db.fetch_one("SELECT is_write FROM agent_skills WHERE id=%s", (tool_id,))
    return bool(row["is_write"]) if row else True


def _action_label(tool_id, args):
    import db as agent_db
    name = tool_id
    row = agent_db.fetch_one("SELECT name FROM agent_skills WHERE id=%s", (tool_id,))
    if row:
        name = row["name"]
    # 地块编号可能藏在 plotCode / plot.code / code 三个位置
    plot = args.get("plot")
    code = args.get("plotCode") or args.get("code")
    if isinstance(plot, dict):
        code = code or plot.get("code") or plot.get("plotCode")
    if code:
        return f"{name}：{code}"
    if args.get("title"):
        return f"{name}：{args['title'][:20]}"
    brief = json.dumps(args, ensure_ascii=False)[:40]
    return f"{name}" + (f"（{brief}）" if brief not in ("{}", "") else "")


def execute_read_tool(call):
    """安全网内的只读工具执行：能力网关鉴权 → 技能实现 → 结果注入工作空间"""
    import gate
    from skills.registry import SKILL_IMPL
    tool = call["tool"]
    args = call.get("args") or {}
    # 数据访问总开关：data.read 未授权时封锁全部数据类工具
    if tool in ("data.read", "db.query", "db.inspect") and gate.get_policy("data.read") != "allow":
        return {"note": "「数据访问」能力未授权，网关已拦截", "result": ""}
    if gate.get_policy(tool) != "allow":
        return {"note": f"工具 {tool} 当前策略未放行（网关已拦截）", "result": ""}
    impl = SKILL_IMPL.get(tool)
    if not impl:
        return {"note": f"工具 {tool} 不存在", "result": ""}
    try:
        return impl(args)
    except Exception as e:
        return {"note": f"工具 {tool} 执行出错：{e}", "result": ""}


def _pool_message(results):
    """工具结果打包成一条注入消息"""
    parts = []
    for r in results:
        note = r.get("note") or ""
        data = r.get("result") or r.get("content") or r.get("schema") or ""
        if data:
            parts.append(f"{note}\n{data}")
        else:
            parts.append(note)
    return "\n---\n".join(parts)


def _emit(on_event, ev):
    """事件回调（供 /chat/stream 实时推送工作进度）"""
    if on_event:
        try:
            on_event(ev)
        except Exception:
            pass


def run_agent_loop(q, on_event=None, history=None):
    """自主编排主循环：模型提问 → 工具执行（安全网内）→ 结果注入工作空间 → 循环
    返回与规则引擎同构的 {text, image, kb, actions, reasoning, trace}
    on_event：可选回调，接收 {"type":"thinking"|"step", "text":...} 实时事件
    history：可选，[{"role":"user"|"assistant","content":...}] 对话记忆（支持追问）"""
    messages = [
        {"role": "system", "content": build_system_prompt()},
    ]
    for h in history or []:
        messages.append(h)
    messages.append({"role": "user", "content": q})
    trace = []
    reasoning = None

    for step in range(MAX_STEPS):
        _emit(on_event, {"type": "thinking"})
        text, reasoning = call_llm(messages)
        calls = parse_tool_calls(text)
        if not calls:
            # 无工具调用：最终回答
            trace.append("模型完成编排，输出最终回答")
            return {"text": text, "image": None, "kb": None, "actions": [],
                    "reasoning": reasoning, "trace": trace}

        write_calls = [c for c in calls if is_write_tool(c["tool"])]
        read_calls = [c for c in calls if not is_write_tool(c["tool"])]
        if write_calls:
            # 写操作：结束循环，转用户审批提案（不自动执行）
            actions = [{"skill": c["tool"], "label": _action_label(c["tool"], c["args"]),
                        "args": c["args"]} for c in write_calls]
            trace.append(f"模型提出 {len(actions)} 个写操作，转交能力网关与用户审批")
            _emit(on_event, {"type": "step", "text": f"模型提出 {len(actions)} 个写操作，等待你的审批"})
            body = strip_tool_lines(text)
            if not body:
                # 模型只输出工具调用、没有正文时：生成友好的请求文案，而不是把原始 JSON 当回答
                labels = "、".join(a["label"] for a in actions)
                body = f"已提出写操作请求：{labels}。请点击下方按钮审批。"
            return {"text": body, "image": None, "kb": None,
                    "actions": actions, "reasoning": reasoning, "trace": trace}

        # 只读工具：经网关执行，结果注入工作空间池
        results = []
        for c in read_calls:
            res = execute_read_tool(c)
            results.append(res)
            note = res.get("note") or "执行完成"
            trace.append(f"调用工具 {c['tool']} → {note}")
            _emit(on_event, {"type": "step", "text": f"调用工具 {c['tool']} → {note}"})
        messages.append({"role": "assistant", "content": text})
        messages.append({"role": "user",
                         "content": f"工具结果已注入工作空间：\n{_pool_message(results)}\n\n请基于这些数据继续。"})

    trace.append(f"工作空间循环达到上限（{MAX_STEPS} 轮）")
    return {"text": "抱歉，经过多轮查询仍未获得足够信息。请换个问法，或检查数据服务是否正常。",
            "image": None, "kb": None, "actions": [], "reasoning": reasoning, "trace": trace}
