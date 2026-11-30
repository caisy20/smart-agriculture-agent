# -*- coding: utf-8 -*-
"""backend/agent/routers/chat.py — Agent 对话（自主编排 + 安全网关）

架构：不做任何固定数据注入。大模型自主决定调用哪些工具（db.query / data.read /
file.read / knowledge.search 等），工具经能力网关鉴权后执行，结果注入工作空间池，
多轮循环直到模型给出回答；写操作工具转为用户审批提案。失败时降级规则引擎。
"""
import asyncio
import json
import re
import threading
from datetime import datetime

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

import db
import gate
from core.answers import build_answer

router = APIRouter(tags=["chat"])


class ChatIn(BaseModel):
    question: str
    sessionId: int | None = None


def now_hhmm():
    return datetime.now().strftime("%H:%M")


def _ensure_session(session_id, title=None):
    """取用或创建会话：sessionId 有效则沿用，否则新建（标题取问题前 30 字）"""
    if session_id:
        row = db.fetch_one("SELECT id FROM agent_sessions WHERE id=%s", (session_id,))
        if row:
            return session_id
    # db.execute 返回 lastrowid（同一连接内取，可靠）
    return db.execute("INSERT INTO agent_sessions (title) VALUES (%s)", ((title or "新对话")[:30],))


def _fallback(q, data_allowed):
    """规则引擎兜底：大模型不可用或数据被拦截时使用"""
    if not data_allowed:
        return {"text": "「数据访问」能力未授权，我暂时无法查询田间数据。请在顶栏「安全管理」中开启数据访问后再试。",
                "kb": None, "actions": [], "image": None}
    from http_client import get_monitor_summary, get_plots
    plots = get_plots()
    summary = get_monitor_summary()
    answer = build_answer(q, plots, summary.get("today") or {}, summary.get("week") or [])
    if gate.get_policy("knowledge.search") != "allow":
        answer["kb"] = None
    return answer


def _load_history(limit=8):
    """对话记忆：从当前会话 agent_chats 取最近 N 条（用户问题 + 回答正文摘要），支持追问"""
    row = db.fetch_one("SELECT id FROM agent_sessions ORDER BY updated_at DESC LIMIT 1")
    sid = row["id"] if row else None
    if not sid:
        return []
    rows = db.fetch_all(
        "SELECT role, content FROM agent_chats WHERE session_id=%s AND role IN ('user','agent') "
        "ORDER BY id DESC LIMIT %s", (sid, limit))
    history = []
    for r in reversed(rows):  # 倒序取回，正序排列
        try:
            c = json.loads(r["content"])
        except Exception:
            continue
        if r["role"] == "user":
            text = (c.get("text") or "").strip()
            if text:
                history.append({"role": "user", "content": text})
        else:
            text = (c.get("text") or "").strip()[:500]  # 回答只保留正文摘要，避免上下文膨胀
            if text:
                history.append({"role": "assistant", "content": text})
    return history


def process(q, on_event=None):
    """主路径处理：自主编排循环 → 互补 → 网关策略标注，返回最终 answer dict（不落库）
    on_event：可选回调，实时工作事件透传给 /chat/stream"""
    data_allowed = gate.get_policy("data.read") == "allow"
    trace = []
    answer = None

    # 主路径：大模型自主编排（工具调用循环，安全网内自由活动；带对话记忆）
    try:
        from core.llm import run_agent_loop
        result = run_agent_loop(q, on_event=on_event, history=_load_history())
        answer = {
            "text": result["text"],
            "kb": None,
            "actions": result["actions"],
            "image": None,
            "reasoning": result.get("reasoning"),
        }
        trace = result["trace"]
        trace.append("大模型（Qwen/Qwen3.8-Flash-Next）：自主编排工具调用并生成回答")
    except Exception as e:
        trace.append(f"大模型调用失败（{e}）→ 自动降级规则引擎")
        answer = _fallback(q, data_allowed)

    # 互补：知识库引用 / 可视化图片由规则引擎提供（图片含地块数据，受 data.read 门控）
    if gate.get_policy("knowledge.search") == "allow" and not answer.get("kb"):
        try:
            fb = _fallback(q, True)
            answer["kb"] = fb.get("kb")
        except Exception:
            pass
    if data_allowed and not answer.get("image"):
        try:
            fb = _fallback(q, True)
            answer["image"] = fb.get("image")
        except Exception:
            pass

    # 动作附带网关策略（前端据此渲染 允许/询问/禁止 态）
    for a in answer.get("actions") or []:
        a["policy"] = gate.get_policy(a["skill"])
    if answer.get("actions"):
        trace.append(f"{len(answer['actions'])} 个写操作提案，交由能力网关判定策略")

    # 文生图/图表：回答正文里出现业务端 static 图片 URL 时渲染成 <img>（image.generate/image.output 工具产出）
    m = re.search(r"http://127\.0\.0\.1:8000/static/agent/[\w\-\.]+\.(?:png|jpe?g|webp|svg)", answer.get("text") or "")
    if m and not answer.get("image"):
        answer["image"] = f'<img class="agent-gen-img" src="{m.group(0)}" alt="Agent 生成图片" />'

    answer["trace"] = trace
    return answer


def persist_chats(q, answer, session_id):
    """对话落库（agent_chats，归属会话）"""
    db.execute("INSERT INTO agent_chats (role, content, ts, session_id) VALUES ('user', %s, %s, %s)",
               (json.dumps({"text": q}, ensure_ascii=False), now_hhmm(), session_id))
    db.execute("INSERT INTO agent_chats (role, content, ts, session_id) VALUES ('agent', %s, %s, %s)",
               (json.dumps(answer, ensure_ascii=False), now_hhmm(), session_id))
    db.execute("UPDATE agent_sessions SET title=%s, updated_at=NOW() WHERE id=%s AND title='新对话'",
               (q[:30], session_id))
    db.execute("UPDATE agent_sessions SET updated_at=NOW() WHERE id=%s", (session_id,))


@router.post("/chat")
def chat(req: ChatIn):
    q = req.question.strip()
    session_id = _ensure_session(req.sessionId, title=q)
    answer = process(q)
    persist_chats(q, answer, session_id)
    answer["sessionId"] = session_id
    return answer


@router.post("/chat/stream")
async def chat_stream(req: ChatIn):
    """SSE 流式对话：实时推送 agent 工作进度（thinking / step / answer）"""
    q = req.question.strip()
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()

    def on_event(ev):
        loop.call_soon_threadsafe(queue.put_nowait, ev)

    def worker():
        try:
            session_id = _ensure_session(req.sessionId, title=q)
            answer = process(q, on_event=on_event)
            persist_chats(q, answer, session_id)
            answer["sessionId"] = session_id
            on_event({"type": "answer", "data": answer})
        except Exception as e:
            on_event({"type": "error", "message": str(e)})

    threading.Thread(target=worker, daemon=True).start()

    async def gen():
        while True:
            try:
                ev = await asyncio.wait_for(queue.get(), timeout=300)
            except asyncio.TimeoutError:
                break
            yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
            if ev["type"] in ("answer", "error"):
                break

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/chats")
def list_chats(sessionId: int | None = None):
    """会话消息列表：不传 sessionId 时返回最近会话"""
    if sessionId is None:
        row = db.fetch_one("SELECT id FROM agent_sessions ORDER BY updated_at DESC LIMIT 1")
        sessionId = row["id"] if row else None
    if sessionId is None:
        return []
    rows = db.fetch_all("SELECT role, content, ts FROM agent_chats WHERE session_id=%s ORDER BY id", (sessionId,))
    return [{"role": r["role"], "content": json.loads(r["content"]), "ts": r["ts"]} for r in rows]


@router.get("/sessions")
def list_sessions():
    """对话管理列表：全部会话（标题/时间/消息数）"""
    rows = db.fetch_all(
        "SELECT s.id, s.title, s.updated_at, "
        "(SELECT COUNT(*) FROM agent_chats c WHERE c.session_id=s.id) AS msg_count "
        "FROM agent_sessions s ORDER BY s.updated_at DESC")
    return [{"id": r["id"], "title": r["title"], "updatedAt": str(r["updated_at"]),
             "msgCount": r["msg_count"]} for r in rows]


@router.delete("/sessions/{session_id}")
def delete_session(session_id: int):
    """删除会话及其全部消息"""
    db.execute("DELETE FROM agent_chats WHERE session_id=%s", (session_id,))
    db.execute("DELETE FROM agent_sessions WHERE id=%s", (session_id,))
    return {"ok": True}


@router.delete("/chats")
def clear_chats():
    """清空最近会话的消息（兼容旧接口；不再整表清空，会话管理走 /sessions）"""
    row = db.fetch_one("SELECT id FROM agent_sessions ORDER BY updated_at DESC LIMIT 1")
    if row:
        db.execute("DELETE FROM agent_chats WHERE session_id=%s", (row["id"],))
    return {"ok": True}
