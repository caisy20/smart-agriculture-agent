# -*- coding: utf-8 -*-
"""backend/business/routers/plots.py — 数字地块 CRUD"""
import json

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from db import fetch_all, fetch_one, execute

router = APIRouter(tags=["plots"])

PLOT_FIELDS = ("code", "crop", "phenology", "area", "status", "moisture", "fertility",
               "ph", "organic", "temp", "ndvi", "advice", "yield_per_mu", "harvest_date", "time_label")


def _to_point(p):
    """统一为前端 {x, y} 格式（DB 存 [[x,y],...] 数组形式）"""
    if isinstance(p, dict):
        return {"x": p.get("x"), "y": p.get("y")}
    return {"x": p[0], "y": p[1]}


def row_to_plot(r):
    polygon = json.loads(r["polygon"]) if r["polygon"] else []
    center = json.loads(r["center"]) if r["center"] else []
    return {
        "code": r["code"],
        "crop": r["crop"],
        "phenology": r["phenology"],
        "area": float(r["area"]),
        "status": r["status"],
        "moisture": r["moisture"],
        "fertility": r["fertility"],
        "ph": float(r["ph"]),
        "organic": float(r["organic"]),
        "temp": r["temp"],
        "ndvi": r["ndvi"],
        "advice": r["advice"],
        "yieldPerMu": r["yield_per_mu"],
        "harvestDate": r["harvest_date"],
        "time": r["time_label"],
        "polygon": [_to_point(p) for p in polygon],
        "center": _to_point(center) if center else [],
    }


class PlotIn(BaseModel):
    code: str
    crop: str
    area: float
    status: str
    moisture: int
    fertility: str
    ph: float
    organic: float
    temp: int
    ndvi: int
    phenology: str | None = None
    advice: str | None = None
    yieldPerMu: int = 0
    harvestDate: str | None = None
    time: str | None = None
    polygon: list | None = None
    center: dict | list | None = None  # 兼容 {x,y} 对象与 [x,y] 数组两种格式


def merge_day_snapshot(plot_row, day):
    """按日期把每日快照覆盖到地块当前数据上（历史回看）"""
    p = row_to_plot(plot_row)
    if not day:
        return p
    snap = fetch_one(
        "SELECT moisture, temp, ndvi, status, phenology FROM plot_snapshots WHERE plot_code=%s AND day=%s",
        (p["code"], day))
    if snap:
        p["moisture"] = snap["moisture"]
        p["temp"] = snap["temp"]
        p["ndvi"] = snap["ndvi"]
        p["status"] = snap["status"]
        p["phenology"] = snap["phenology"]
        p["snapshotDay"] = day
    return p


@router.get("/plots")
def list_plots(day: str | None = None):
    rows = fetch_all("SELECT * FROM plots ORDER BY id")
    return [merge_day_snapshot(r, day) for r in rows]


@router.get("/plots/{code}")
def get_plot(code: str, day: str | None = None):
    row = fetch_one("SELECT * FROM plots WHERE code=%s", (code,))
    if not row:
        raise HTTPException(status_code=404, detail=f"地块 {code} 不存在")
    return merge_day_snapshot(row, day)


@router.get("/plots/{code}/photos")
def plot_photos(code: str):
    """地块照片：文件在 /static/photos/，数据库只记录位置"""
    rows = fetch_all(
        "SELECT id, plot_code, label, file_path, taken_at FROM plot_photos WHERE plot_code=%s ORDER BY id",
        (code,))
    return [{
        "id": r["id"],
        "plotCode": r["plot_code"],
        "label": r["label"],
        "path": r["file_path"],
        "takenAt": r["taken_at"],
    } for r in rows]


@router.post("/plots")
def add_plot(plot: PlotIn):
    if fetch_one("SELECT id FROM plots WHERE code=%s", (plot.code,)):
        raise HTTPException(status_code=409, detail=f"地块 {plot.code} 已存在")
    execute(
        "INSERT INTO plots (code,crop,phenology,area,status,moisture,fertility,ph,organic,temp,ndvi,advice,yield_per_mu,harvest_date,time_label,polygon,center) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        (plot.code, plot.crop, plot.phenology, plot.area, plot.status, plot.moisture, plot.fertility,
         plot.ph, plot.organic, plot.temp, plot.ndvi, plot.advice, plot.yieldPerMu,
         plot.harvestDate, plot.time,
         json.dumps(plot.polygon) if plot.polygon else None,
         json.dumps(plot.center) if plot.center else None),
    )
    return row_to_plot(fetch_one("SELECT * FROM plots WHERE code=%s", (plot.code,)))


@router.patch("/plots/{code}")
def patch_plot(code: str, patch: dict):
    row = fetch_one("SELECT * FROM plots WHERE code=%s", (code,))
    if not row:
        raise HTTPException(status_code=404, detail=f"地块 {code} 不存在")
    col_map = {"yieldPerMu": "yield_per_mu", "harvestDate": "harvest_date", "timeLabel": "time_label"}
    allowed = set(PLOT_FIELDS) | set(col_map)
    updates = {}
    for k, v in patch.items():
        col = col_map.get(k, k)
        if col in PLOT_FIELDS:
            updates[col] = v
    if updates:
        set_clause = ", ".join(f"{c}=%s" for c in updates)
        execute(f"UPDATE plots SET {set_clause} WHERE code=%s", (*updates.values(), code))
    return row_to_plot(fetch_one("SELECT * FROM plots WHERE code=%s", (code,)))
