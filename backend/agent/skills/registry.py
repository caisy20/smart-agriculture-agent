# -*- coding: utf-8 -*-
"""backend/agent/skills/registry.py — 技能层：Agent 全部副作用的实现
每个技能对应 DB agent_skills 一条记录；执行时经能力网关（gate.py）鉴权后调用。
写操作一律通过业务端 API 完成（Agent 与业务解耦、可审计）。
"""
from datetime import datetime

from http_client import http_request

# 技能引用（知识库资料标题）
KB_REFS = {
    "water": "《玉米拔节期水分管理技术规程》",
    "pest": "《小麦叶锈病识别与防治手册》",
    "fert": "《测土配方施肥指南（黄淮海地区）》",
    "yield": "《冬小麦-夏玉米产量形成模型》",
    "growth": "《作物物候期观测规范》",
    "weather": "《农田小气候监测站数据说明》",
}


def now_hhmm():
    return datetime.now().strftime("%H:%M")


# ---------- 读类（无副作用，返回说明即可） ----------

def run_data_read(args):
    """田间实时数据（工作空间数据源）：args.code 指定单地块，缺省返回天气+全田概况"""
    import json
    from http_client import get_plots, get_monitor_summary
    plots = get_plots()
    summary = get_monitor_summary()
    today = summary.get("today") or {}
    code = args.get("code") or args.get("plotCode")  # 兼容模型传 plotCode
    if code:
        p = next((x for x in plots if x["code"] == code), None)
        if not p:
            return {"note": f"未找到地块 {code}", "result": ""}
        text = json.dumps(p, ensure_ascii=False, default=str)
        return {"note": f"已读取地块 {code} 实时数据", "result": text}
    # 天气放最前（防截断），地块压成一行式（46 块 × ~60 字，远低于截断上限）
    lines = []
    for p in plots:
        lines.append(
            f"{p['code']} {p.get('crop')}({p.get('phenology') or '--'}) {p.get('area')}亩 {p.get('status')} "
            f"湿度{p.get('moisture')}% 土温{p.get('temp')}℃ NDVI{p.get('ndvi')} "
            f"肥力{p.get('fertility')} pH{p.get('ph')} 亩产{p.get('yieldPerMu')}斤 "
            f"收获{p.get('harvestDate')} 建议:{p.get('advice') or '无'}")
    payload = {"weather_today": today, "weather_week": summary.get("week") or [],
               "plots": lines}
    text = json.dumps(payload, ensure_ascii=False, default=str)[:9000]
    return {"note": f"已读取田间实时数据：{len(plots)} 个地块", "result": text}


def run_knowledge_search(args):
    """农业知识库检索（工作空间数据源）"""
    import json
    from kb import search
    q = args.get("query") or args.get("q") or ""
    if not q:
        return {"note": "缺少检索关键词", "result": ""}
    docs = search(q)
    text = json.dumps(docs, ensure_ascii=False)[:4000]
    return {"note": f"知识库检索到 {len(docs)} 篇资料", "result": text}


def run_image_output(args):
    """可视化图表：把模型查到的数据画成 SVG 折线/柱状图存到 static/agent/，返回 URL
    模型须把数据放 args.data（数组，每项含 day/tempHigh/tempLow/rain/cond 等字段）"""
    import json
    import os
    import time
    from config import IMG_SAVE_DIR, IMG_PUBLIC_URL
    data = args.get("data") or args.get("series") or []
    title = args.get("title") or "可视化图表"
    if not data:
        return {"note": "缺少图表数据：请先用 db.query 等工具查出数据，再把数据放进 args.data "
                        "（数组，每项含 day/tempHigh/tempLow/rain/cond 等字段）重试", "result": ""}
    try:
        svg = _build_chart_svg(title, data)
    except Exception as e:
        return {"note": f"图表生成失败：{e}", "result": ""}
    os.makedirs(IMG_SAVE_DIR, exist_ok=True)
    fname = f"chart_{int(time.time())}.svg"
    with open(os.path.join(IMG_SAVE_DIR, fname), "w", encoding="utf-8") as f:
        f.write(svg)
    url = f"{IMG_PUBLIC_URL}/{fname}"
    return {"note": f"已生成图表：{url}（请把该 URL 原样写进回答，让用户看到图表）", "result": url}


def _esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _build_chart_svg(title, data):
    """天气类可视化：最高/最低温折线 + 降水柱状 + 天气状况标注（640×360）"""
    rows = []
    for r in data:
        if not isinstance(r, dict):
            continue
        day = str(r.get("day") or r.get("date") or r.get("d") or "")
        t_high = float(r.get("tempHigh") if r.get("tempHigh") is not None else r.get("max") or 0)
        t_low = float(r.get("tempLow") if r.get("tempLow") is not None else r.get("min") or 0)
        rain = float(r.get("rain") if r.get("rain") is not None else r.get("rain24h") or 0)
        cond = str(r.get("cond") or r.get("weather") or "")
        rows.append({"day": day, "high": t_high, "low": t_low, "rain": rain, "cond": cond})
    if not rows:
        return ""
    W, H = 640, 360
    ml, mr, mt, mb = 46, 16, 54, 46
    t_max = max(r["high"] for r in rows)
    t_min = min(r["low"] for r in rows)
    y_top, y_bot = t_max + 3, max(0, t_min - 3)
    # 注意：span 必须为 y_top - y_bot（正数）。曾误写为 y_bot - y_top，导致
    # 温度越低 y 越小（越出画布），折线大部分画到负坐标不可见
    span = (y_top - y_bot) or 10
    n = len(rows)
    step = (W - ml - mr) / max(n - 1, 1)
    x_of = lambda i: ml + i * step
    y_of = lambda v: mt + (y_top - v) / span * (H - mt - mb)
    rain_max = max([r["rain"] for r in rows] + [1.0])
    # 网格与刻度
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Inter,Noto Sans SC,sans-serif">']
    parts.append(f'<rect width="{W}" height="{H}" fill="#fbfdfb"/>')
    parts.append(f'<text x="{W/2}" y="30" text-anchor="middle" font-size="17" font-weight="700" fill="#1f3d28">{_esc(title)}</text>')
    for i in range(5):
        v = y_top + (y_bot - y_top) * i / 4
        y = y_of(v)
        parts.append(f'<line x1="{ml}" y1="{y:.1f}" x2="{W-mr}" y2="{y:.1f}" stroke="#e8efe8" stroke-width="1"/>')
        parts.append(f'<text x="{ml-6}" y="{y+4:.1f}" text-anchor="end" font-size="10" fill="#94a3b8">{v:.0f}℃</text>')
    # 降水柱
    for i, r in enumerate(rows):
        if r["rain"] > 0:
            bw = min(step * 0.5, 26)
            bh = r["rain"] / rain_max * 52
            x = x_of(i)
            parts.append(f'<rect x="{x-bw/2:.1f}" y="{H-mb-bh:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="3" fill="#3b82f6" opacity="0.75"/>')
            parts.append(f'<text x="{x:.1f}" y="{H-mb-bh-4:.1f}" text-anchor="middle" font-size="10" fill="#3b82f6">{r["rain"]:g}mm</text>')
    # 温度折线
    pts_h = " ".join(f"{x_of(i):.1f},{y_of(r['high']):.1f}" for i, r in enumerate(rows))
    pts_l = " ".join(f"{x_of(i):.1f},{y_of(r['low']):.1f}" for i, r in enumerate(rows))
    parts.append(f'<polyline points="{pts_h}" fill="none" stroke="#ea580c" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>')
    parts.append(f'<polyline points="{pts_l}" fill="none" stroke="#0369a1" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" stroke-linejoin="round"/>')
    for i, r in enumerate(rows):
        x = x_of(i)
        parts.append(f'<circle cx="{x:.1f}" cy="{y_of(r["high"]):.1f}" r="3.4" fill="#ea580c"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{y_of(r["low"]):.1f}" r="3" fill="#0369a1"/>')
        parts.append(f'<text x="{x:.1f}" y="{y_of(r["high"])-9:.1f}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#c2410c">{r["high"]:g}°</text>')
        parts.append(f'<text x="{x:.1f}" y="{y_of(r["low"])+15:.1f}" text-anchor="middle" font-size="10" fill="#0369a1">{r["low"]:g}°</text>')
        parts.append(f'<text x="{x:.1f}" y="{H-mb+16}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155">{_esc(r["day"])}</text>')
        parts.append(f'<text x="{x:.1f}" y="{H-mb+30}" text-anchor="middle" font-size="10" fill="#64748b">{_esc(r["cond"])}</text>')
    # 图例
    lg_x = W - mr - 240
    parts.append(f'<line x1="{lg_x}" y1="18" x2="{lg_x+18}" y2="18" stroke="#ea580c" stroke-width="2.5"/>')
    parts.append(f'<text x="{lg_x+23}" y="21" font-size="10.5" fill="#475569">最高温</text>')
    parts.append(f'<line x1="{lg_x+78}" y1="18" x2="{lg_x+96}" y2="18" stroke="#0369a1" stroke-width="2" stroke-dasharray="5 4"/>')
    parts.append(f'<text x="{lg_x+101}" y="21" font-size="10.5" fill="#475569">最低温</text>')
    parts.append(f'<rect x="{lg_x+156}" y="12" width="14" height="14" rx="3" fill="#3b82f6" opacity="0.75"/>')
    parts.append(f'<text x="{lg_x+175}" y="21" font-size="10.5" fill="#475569">24h 降水</text>')
    parts.append("</svg>")
    return "".join(parts)


def run_image_generate(args):
    """文生图（ModelScope Qwen-Image）：异步提交 → 轮询 → 图片落盘业务端 static/agent/，返回公网 URL
    把返回的 URL 原样写进回答即可让用户看到图片（chat.py 会自动把 URL 渲染成 <img>）"""
    import json
    import os
    import time
    import urllib.request
    from config import LLM_API_KEY, IMG_API_BASE, IMG_MODEL, IMG_SAVE_DIR, IMG_PUBLIC_URL
    prompt = (args.get("prompt") or "").strip()
    if not prompt:
        return {"note": "缺少图片描述 prompt", "result": ""}
    headers = {"Authorization": f"Bearer {LLM_API_KEY}", "Content-Type": "application/json",
               "X-ModelScope-Async-Mode": "true"}
    body = {"model": IMG_MODEL, "prompt": prompt[:1800],
            "size": str(args.get("size") or "1024x1024")}
    try:
        req = urllib.request.Request(f"{IMG_API_BASE}/v1/images/generations",
                                     data=json.dumps(body).encode("utf-8"), headers=headers)
        with urllib.request.urlopen(req, timeout=30) as r:
            resp = json.loads(r.read().decode("utf-8"))
    except Exception as e:
        return {"note": f"图像生成任务提交失败：{e}", "result": ""}
    task_id = resp.get("task_id")
    if not task_id:
        return {"note": "图像生成任务提交失败：未返回 task_id", "result": ""}
    # 轮询任务状态（约 30~60 秒出图）
    task_headers = {"Authorization": f"Bearer {LLM_API_KEY}", "X-ModelScope-Task-Type": "image_generation"}
    image_url = None
    for _ in range(30):
        time.sleep(5)
        try:
            req = urllib.request.Request(f"{IMG_API_BASE}/v1/tasks/{task_id}", headers=task_headers)
            with urllib.request.urlopen(req, timeout=20) as r:
                t = json.loads(r.read().decode("utf-8"))
        except Exception:
            continue
        status = t.get("task_status")
        if status == "SUCCEED":
            urls = t.get("output_images") or []
            image_url = urls[0] if urls else None
            break
        if status == "FAILED":
            return {"note": f"图像生成失败：{t.get('error_message') or t}", "result": ""}
    if not image_url:
        return {"note": "图像生成超时（150 秒内未出图）", "result": ""}
    # 下载并落盘（ModelScope 返回的临时 URL 会过期）
    os.makedirs(IMG_SAVE_DIR, exist_ok=True)
    fname = f"gen_{int(time.time())}.png"
    fpath = os.path.join(IMG_SAVE_DIR, fname)
    try:
        req = urllib.request.Request(image_url, headers={"Authorization": f"Bearer {LLM_API_KEY}"})
        with urllib.request.urlopen(req, timeout=60) as r, open(fpath, "wb") as f:
            f.write(r.read())
    except Exception as e:
        return {"note": f"图片下载失败：{e}", "result": ""}
    url = f"{IMG_PUBLIC_URL}/{fname}"
    return {"note": f"已生成图片：{url}（请把该 URL 原样写进回答，让用户看到图片）", "result": url}


# ---------- 写类（经业务端 API 落库） ----------

def run_event_write(args):
    ev = http_request("POST", "/events", {
        "type": "Agent 动态",
        "level": args.get("level") or "info",
        "plotCode": args.get("plotCode"),
        "title": args.get("title") or "Agent 分析记录",
        "desc": args.get("desc") or "",
        "timeLabel": f"11-29 {now_hhmm()}",
        "status": "已处理",
    })
    return {"note": "已写入事件台账", "eventId": ev["id"]}


def run_task_create(args):
    plot_code = args.get("plotCode")
    kind = args.get("type") or "巡检"
    task_type = "灌溉补水确认" if kind == "补水" else "病虫害复查" if kind == "病虫害" else "田间抽检"
    title = args.get("title") or f"{plot_code}区块{kind}"
    task = http_request("POST", "/tasks", {
        "plotCode": plot_code,
        "title": title,
        "statusTab": "待处理",
        "type": task_type,
        "plannedWindow": args.get("plannedWindow") or "16:00-17:30",
        "assignee": "Agent 建议",
        "photoUploaded": False,
        "timeLabel": f"今日 {now_hhmm()}",
    })
    http_request("POST", "/events", {
        "type": "Agent 动态",
        "level": "info",
        "plotCode": plot_code,
        "title": f"Agent 生成 {plot_code} {kind}任务",
        "desc": f"智能助手结合田间实时数据与知识库生成「{title}」并写入任务页，等待人工确认执行。",
        "timeLabel": f"11-29 {now_hhmm()}",
        "status": "待处理",
    })
    return {"note": f"任务「{title}」已创建", "taskId": task["id"]}


def run_task_update(args):
    task_id = args.get("taskId")
    patch = {k: v for k, v in (args.get("patch") or {}).items() if v is not None}
    if not task_id or not patch:
        return {"note": "任务修改参数不完整"}
    task = http_request("PATCH", f"/tasks/{task_id}", patch)
    return {"note": f"任务「{task['title']}」已更新", "taskId": task["id"]}


def run_plot_add(args):
    """地块增加：兼容 {plot:{...}} 包裹与模型摊平的 {...} 两种传参；缺省字段自动补默认值"""
    import re
    plot = args.get("plot") or {}
    if not isinstance(plot, dict):
        return {"note": "地块数据不完整"}
    # 模型常把字段摊平传（如 {code, crop, area, ...}），并入 plot；忽略无意义字段
    flat = dict(args)
    flat.pop("plot", None)
    for k, v in flat.items():
        if v is not None and k not in ("areaUnit", "raw", "owner", "assignee"):
            plot.setdefault(k, v)
    code = str(plot.get("code") or plot.get("plotCode") or "").strip()
    if not code:
        return {"note": "缺少地块编号"}
    # 编号归一化：A50 / a-50 / B 05 → A-50
    m = re.fullmatch(r"([AB])\s*-?\s*(\d{1,2})", code, re.IGNORECASE)
    code = f"{m.group(1).upper()}-{int(m.group(2)):02d}" if m else code
    if not plot.get("crop"):
        return {"note": "缺少作物名称"}
    payload = {
        "code": code,
        "crop": plot["crop"],
        "phenology": plot.get("phenology"),
        "area": float(plot.get("area") or 2),
        "status": plot.get("status") or "健康",
        "moisture": int(plot.get("moisture") or 50),
        "fertility": plot.get("fertility") or "中",
        "ph": float(plot.get("ph") or 6.5),
        "organic": float(plot.get("organic") or 1.8),
        "temp": int(plot.get("temp") or 24),
        "ndvi": int(plot.get("ndvi") or plot.get("growth") or 65),
        "advice": plot.get("advice"),
        "yieldPerMu": int(plot.get("yieldPerMu") or plot.get("yield_per_mu") or 0),
        "harvestDate": plot.get("harvestDate") or plot.get("harvest_date"),
        "time": plot.get("time") or plot.get("timeLabel"),
    }
    try:
        http_request("POST", "/plots", payload)
    except RuntimeError as e:
        if "已存在" in str(e):
            return {"note": f"地块 {code} 已存在"}
        raise
    http_request("POST", "/events", {
        "type": "系统通知",
        "level": "info",
        "plotCode": code,
        "title": f"新地块 {code} 已加入数字台账",
        "desc": f"Agent 经「地块增加」能力授权后，将 {code}（{payload['crop']} · {payload['area']}亩）写入系统，总览地图与各数据页刷新后可见。",
        "timeLabel": f"11-30 {now_hhmm()}",
        "status": "已处理",
    })
    return {"note": f"地块 {code} 已加入台账", "code": code}


def run_plot_update(args):
    code = args.get("code")
    patch = args.get("patch") or {}
    if not code:
        return {"note": "缺少目标地块编号"}
    http_request("PATCH", f"/plots/{code}", patch)
    http_request("POST", "/events", {
        "type": "Agent 动态",
        "level": "warn",
        "plotCode": code,
        "title": f"Agent 修改 {code} 地块数据",
        "desc": f"经「地块数据修改」能力授权，Agent 更新了 {code} 的 {'、'.join(patch.keys())} 字段。",
        "timeLabel": f"11-29 {now_hhmm()}",
        "status": "已处理",
    })
    return {"note": f"地块 {code} 数据已更新"}







def run_db_query(args):
    """数据库只读查询（安全网：仅 SELECT/EXPLAIN/DESCRIBE/SHOW、单条语句、最多 200 行）"""
    import re
    import json
    import db as agent_db
    sql = (args.get("sql") or "").strip().rstrip(";").strip()
    if not sql:
        return {"note": "缺少 SQL 语句", "result": ""}
    low = sql.lower()
    if not re.match(r"^(select|explain|describe|desc|show)\b", low):
        return {"note": "仅允许只读查询（SELECT/EXPLAIN/DESCRIBE/SHOW）", "result": ""}
    if ";" in sql:
        return {"note": "禁止多语句查询", "result": ""}
    m = re.search(r"\blimit\s+(\d+)", low)
    if m and int(m.group(1)) > 200:
        sql = re.sub(r"\blimit\s+\d+", "LIMIT 200", sql, flags=re.IGNORECASE)
    elif "limit" not in low:
        sql += " LIMIT 200"
    # pymysql 会把 % 当作参数占位符；本工具无参数绑定，转义为字面 %
    sql = sql.replace("%", "%%")
    try:
        rows = agent_db.fetch_all(sql)
    except Exception as e:
        return {"note": f"查询失败：{e}", "result": ""}
    text = json.dumps(rows, ensure_ascii=False, default=str)[:8000]
    return {"note": f"查询返回 {len(rows)} 行", "result": text}


def run_file_read(args):
    """项目文件只读（安全网：仅项目目录内、敏感文件拒绝、200KB 上限、密钥自动掩码）"""
    import os
    import re
    ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
    path = (args.get("path") or "").strip()
    # 相对路径以项目根目录为基准（而不是进程 cwd）
    full = os.path.abspath(path if os.path.isabs(path) else os.path.join(ROOT, path))
    if not full.startswith(ROOT):
        return {"note": "仅允许读取项目目录内的文件", "content": ""}
    name = os.path.basename(full).lower()
    if any(k in name for k in (".env", "key", "secret", "token", "credential", "password")):
        return {"note": "该文件可能包含敏感信息，禁止读取", "content": ""}
    if not os.path.isfile(full):
        return {"note": f"文件不存在：{path}", "content": ""}
    if os.path.getsize(full) > 200 * 1024:
        return {"note": "文件超过 200KB 上限，禁止读取", "content": ""}
    try:
        with open(full, encoding="utf-8", errors="replace") as f:
            content = f.read()
    except Exception as e:
        return {"note": f"读取失败：{e}", "content": ""}
    content = re.sub(r"(ms-[A-Za-z0-9-]{16,})", "***", content)
    content = re.sub(r'(?i)(password|passwd|pwd|secret|token|api[_-]?key|key)[\'"]?\s*[:=]\s*[\'"][^\'"]+[\'"]',
                     r"\1=***", content)
    return {"note": f"已读取 {os.path.relpath(full, ROOT)}（{len(content)} 字符，敏感信息已掩码）",
            "content": content[:8000]}


def run_fs_list(args):
    """目录浏览（工作空间探索）：列出项目目录下的文件与子目录，最多 200 项"""
    import os
    ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
    path = (args.get("path") or "").strip()
    full = os.path.abspath(path if os.path.isabs(path) else os.path.join(ROOT, path))
    if not full.startswith(ROOT):
        return {"note": "仅允许浏览项目目录", "result": ""}
    if not os.path.isdir(full):
        return {"note": f"目录不存在：{path}", "result": ""}
    lines = []
    for e in sorted(os.listdir(full)):
        p = os.path.join(full, e)
        rel = os.path.relpath(p, ROOT).replace("\\", "/")
        lines.append(rel + "/" if os.path.isdir(p) else f"{rel}（{os.path.getsize(p)} 字节）")
    rel = os.path.relpath(full, ROOT).replace("\\", "/")
    label = "项目根目录" if rel == "." else rel
    return {"note": f"已列出 {label}：{len(lines)} 项",
            "result": "\n".join(lines[:200])}

def run_db_inspect(args):
    """数据库结构查询（只读）：返回 farmdb 表与字段结构文本"""
    import db as agent_db
    rows = agent_db.fetch_all(
        "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, COLUMN_COMMENT "
        "FROM information_schema.COLUMNS "
        "WHERE TABLE_SCHEMA='farmdb' ORDER BY TABLE_NAME, ORDINAL_POSITION")
    if not rows:
        return {"note": "未查询到 farmdb 的表结构", "schema": ""}
    tables, order = {}, []
    for r in rows:
        if r["TABLE_NAME"] not in tables:
            tables[r["TABLE_NAME"]] = []
            order.append(r["TABLE_NAME"])
        tables[r["TABLE_NAME"]].append(
            f"{r['COLUMN_NAME']} {r['COLUMN_TYPE']}"
            + (f"（{r['COLUMN_COMMENT']}）" if r["COLUMN_COMMENT"] else ""))
    schema_lines = []
    for t in order:
        schema_lines.append(f"表 {t}（{len(tables[t])} 个字段）:")
        schema_lines.extend(f"  - {col}" for col in tables[t])
    return {
        "note": f"已读取 farmdb 结构：{len(order)} 张表",
        "schema": "\n".join(schema_lines),
    }


SKILL_IMPL = {
    "data.read": run_data_read,
    "knowledge.search": run_knowledge_search,
    "event.write": run_event_write,
    "image.output": run_image_output,
    "image.generate": run_image_generate,
    "task.create": run_task_create,
    "task.update": run_task_update,
    "plot.add": run_plot_add,
    "plot.update": run_plot_update,
    "db.inspect": run_db_inspect,
    "db.query": run_db_query,
    "file.read": run_file_read,
    "fs.list": run_fs_list,
}
