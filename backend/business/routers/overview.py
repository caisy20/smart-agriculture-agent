# -*- coding: utf-8 -*-
"""backend/business/routers/overview.py — 总览页模块摘要卡汇总"""
from fastapi import APIRouter

from db import fetch_all, fetch_one

router = APIRouter(tags=["overview"])


@router.get("/overview")
def overview_summary():
    plots = fetch_all("SELECT * FROM plots")
    n = len(plots) or 1
    avg_moisture = round(sum(p["moisture"] for p in plots) / n)
    avg_ndvi = round(sum(p["ndvi"] for p in plots) / n)
    total_tons = round(sum(p["yield_per_mu"] * float(p["area"]) / 2000 for p in plots), 1)

    tasks_todo = fetch_one("SELECT COUNT(*) AS n FROM tasks WHERE status_tab='待处理'")["n"]
    tasks_running = fetch_one("SELECT COUNT(*) AS n FROM tasks WHERE status_tab='进行中'")["n"]
    events_total = fetch_one("SELECT COUNT(*) AS n FROM events")["n"]
    events_pending = fetch_one("SELECT COUNT(*) AS n FROM events WHERE status='待处理'")["n"]
    today = fetch_one("SELECT cond,temp_high,temp_low FROM weather_daily WHERE is_today=1") \
        or fetch_one("SELECT cond,temp_high,temp_low FROM weather_daily ORDER BY day DESC LIMIT 1")

    return {
        "plotsCount": len(plots),
        "avgMoisture": avg_moisture,
        "avgNdvi": avg_ndvi,
        "totalTons": total_tons,
        "tasksTodo": tasks_todo,
        "tasksRunning": tasks_running,
        "eventsTotal": events_total,
        "eventsPending": events_pending,
        "weather": today,
    }
