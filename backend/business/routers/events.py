# -*- coding: utf-8 -*-
"""backend/business/routers/events.py — 事件台账 CRUD"""
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from db import fetch_all, fetch_one, execute

router = APIRouter(tags=["events"])


def row_to_event(r):
    return {
        "id": r["id"],
        "type": r["type"],
        "level": r["level"],
        "plotCode": r["plot_code"],
        "title": r["title"],
        "desc": r["desc"],
        "advice": r["advice"],
        "timeLabel": r["time_label"],
        "status": r["status"],
        "day": r["day"],
    }


class EventIn(BaseModel):
    id: str | None = None
    type: str
    level: str = "info"
    plotCode: str | None = None
    title: str
    desc: str | None = None
    advice: str | None = None
    timeLabel: str | None = None
    status: str = "待处理"


@router.get("/events")
def list_events(plot: str | None = None, day: str | None = None):
    where, params = [], []
    if plot:
        where.append("plot_code=%s")
        params.append(plot)
    if day:
        where.append("day=%s")
        params.append(day)
    clause = f"WHERE {' AND '.join(where)}" if where else ""
    rows = fetch_all(f"SELECT * FROM events {clause} ORDER BY created_at DESC, id", params)
    return [row_to_event(r) for r in rows]


@router.post("/events")
def add_event(ev: EventIn):
    event_id = ev.id or f"E-{int(time.time() * 1000)}"
    execute(
        "INSERT INTO events (id,type,level,plot_code,title,`desc`,advice,time_label,status) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        (event_id, ev.type, ev.level, ev.plotCode, ev.title, ev.desc, ev.advice, ev.timeLabel, ev.status),
    )
    return row_to_event(fetch_one("SELECT * FROM events WHERE id=%s", (event_id,)))


@router.patch("/events/{event_id}")
def patch_event(event_id: str, patch: dict):
    row = fetch_one("SELECT * FROM events WHERE id=%s", (event_id,))
    if not row:
        raise HTTPException(status_code=404, detail=f"事件 {event_id} 不存在")
    col_map = {"plotCode": "plot_code", "timeLabel": "time_label"}
    updates = {}
    for k, v in patch.items():
        col = col_map.get(k, k)
        if col in ("type", "level", "plot_code", "title", "desc", "advice", "time_label", "status"):
            updates[col] = v
    if updates:
        set_clause = ", ".join(f"{c}=%s" for c in updates)
        execute(f"UPDATE events SET {set_clause} WHERE id=%s", (*updates.values(), event_id))
    return row_to_event(fetch_one("SELECT * FROM events WHERE id=%s", (event_id,)))
