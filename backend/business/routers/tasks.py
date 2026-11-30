# -*- coding: utf-8 -*-
"""backend/business/routers/tasks.py — 巡检任务 CRUD"""
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from db import fetch_all, fetch_one, execute

router = APIRouter(tags=["tasks"])


def row_to_task(r):
    return {
        "id": r["id"],
        "code": r["code"],
        "plotCode": r["plot_code"],
        "title": r["title"],
        "statusTab": r["status_tab"],
        "type": r["type"],
        "plannedWindow": r["planned_window"],
        "assignee": r["assignee"],
        "photoUploaded": bool(r["photo_uploaded"]),
        "timeLabel": r["time_label"],
        "day": r["day"],
    }


class TaskIn(BaseModel):
    id: str | None = None
    code: str | None = None
    plotCode: str | None = None
    title: str
    statusTab: str = "待处理"
    type: str | None = "田间抽检"
    plannedWindow: str | None = None
    assignee: str | None = "李农艺"
    photoUploaded: bool = False
    timeLabel: str | None = None


@router.get("/tasks")
def list_tasks(tab: str | None = None, plot: str | None = None, day: str | None = None):
    where, params = [], []
    if tab and tab != "全部":
        where.append("status_tab=%s")
        params.append(tab)
    if plot:
        where.append("plot_code=%s")
        params.append(plot)
    if day:
        where.append("day=%s")
        params.append(day)
    clause = f"WHERE {' AND '.join(where)}" if where else ""
    rows = fetch_all(f"SELECT * FROM tasks {clause} ORDER BY created_at DESC, id", params)
    return [row_to_task(r) for r in rows]


@router.post("/tasks")
def add_task(task: TaskIn):
    task_id = task.id or f"T-{int(time.time() * 1000)}"
    if task.code:
        code = task.code
    else:
        seq = fetch_one("SELECT COUNT(*) AS n FROM tasks")
        code = f"A-{int(seq['n']) + 1:03d}"
    execute(
        "INSERT INTO tasks (id,code,plot_code,title,status_tab,type,planned_window,assignee,photo_uploaded,time_label) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        (task_id, code, task.plotCode, task.title, task.statusTab, task.type,
         task.plannedWindow, task.assignee, int(task.photoUploaded), task.timeLabel),
    )
    return row_to_task(fetch_one("SELECT * FROM tasks WHERE id=%s", (task_id,)))


@router.patch("/tasks/{task_id}")
def patch_task(task_id: str, patch: dict):
    row = fetch_one("SELECT * FROM tasks WHERE id=%s", (task_id,))
    if not row:
        raise HTTPException(status_code=404, detail=f"任务 {task_id} 不存在")
    col_map = {"plotCode": "plot_code", "statusTab": "status_tab", "plannedWindow": "planned_window",
               "photoUploaded": "photo_uploaded", "timeLabel": "time_label"}
    updates = {}
    for k, v in patch.items():
        col = col_map.get(k, k)
        if col in ("code", "plot_code", "title", "status_tab", "type", "planned_window",
                   "assignee", "photo_uploaded", "time_label"):
            updates[col] = v
    if updates:
        set_clause = ", ".join(f"{c}=%s" for c in updates)
        execute(f"UPDATE tasks SET {set_clause} WHERE id=%s", (*updates.values(), task_id))
    return row_to_task(fetch_one("SELECT * FROM tasks WHERE id=%s", (task_id,)))
