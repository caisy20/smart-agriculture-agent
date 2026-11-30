# -*- coding: utf-8 -*-
"""backend/business/routers/crop.py — 作物状态（NDVI / 物候 / 产量预测 / 长势记录）"""
from collections import Counter

from fastapi import APIRouter

from db import fetch_all

router = APIRouter(tags=["crop"])

CROP_COLORS = {"小麦": "#e8df63", "玉米": "#2e7d32", "大豆": "#57a85d"}


@router.get("/crop/summary")
def crop_summary(day: str | None = None):
    # 指定日 → 用每日快照回看；未指定 → 当前地块数据
    if day:
        snaps = fetch_all(
            "SELECT plot_code, status, ndvi, phenology FROM plot_snapshots WHERE day=%s", (day,))
        base = None
        stats = snaps
    else:
        base = fetch_all("SELECT * FROM plots")
        stats = base

    n = len(stats) or 1
    avg_ndvi = round(sum(p["ndvi"] for p in stats) / n)
    healthy = sum(1 for p in stats if p["status"] == "健康")
    anomaly = sum(1 for p in stats if p["status"] == "异常")

    pheno = Counter(p["phenology"] or "休耕" for p in stats)
    phenology_dist = [{"key": k, "count": v} for k, v in pheno.most_common()]

    ndvi_bins = [
        {"label": "弱 <55", "color": "#9ac7c4", "count": sum(1 for p in stats if p["ndvi"] < 55)},
        {"label": "偏弱 55-67", "color": "#e8df63", "count": sum(1 for p in stats if 55 <= p["ndvi"] < 68)},
        {"label": "正常 68-77", "color": "#78be66", "count": sum(1 for p in stats if 68 <= p["ndvi"] < 78)},
        {"label": "优 ≥78", "color": "#2e7d32", "count": sum(1 for p in stats if p["ndvi"] >= 78)},
    ]
    return {
        "avgNdvi": avg_ndvi,
        "healthRate": round(healthy / n * 100),
        "anomalyCount": anomaly,
        "phenologyDist": phenology_dist,
        "ndviBins": ndvi_bins,
        "day": day,
    }


@router.get("/crop/yield")
def crop_yield():
    plots = fetch_all("SELECT * FROM plots")
    active = [p for p in plots if p["yield_per_mu"] > 0]
    total_tons = round(sum(p["yield_per_mu"] * float(p["area"]) / 2000 for p in active), 1)
    avg_mu = round(sum(p["yield_per_mu"] for p in active) / len(active)) if active else 0

    by_crop = []
    for name, color in CROP_COLORS.items():
        lst = [p for p in active if p["crop"] == name]
        by_crop.append({
            "name": name,
            "color": color,
            "avg": round(sum(p["yield_per_mu"] for p in lst) / len(lst)) if lst else 0,
        })

    top = sorted(active, key=lambda p: -p["yield_per_mu"])[:12]
    plot_list = [{
        "code": p["code"], "crop": p["crop"], "area": float(p["area"]), "status": p["status"],
        "yieldPerMu": p["yield_per_mu"], "phenology": p["phenology"], "harvestDate": p["harvest_date"],
    } for p in top]

    return {"totalTons": total_tons, "avgMu": avg_mu, "byCrop": by_crop, "plotList": plot_list}


@router.get("/crop/records")
def crop_records(plot: str | None = None, day: str | None = None):
    where, params = [], []
    if plot:
        where.append("plot_code=%s")
        params.append(plot)
    if day:
        where.append("day=%s")
        params.append(day)
    clause = f"WHERE {' AND '.join(where)}" if where else ""
    rows = fetch_all(
        f"SELECT day,time_label,plot_code,type,note FROM monitor_records {clause} ORDER BY id DESC", params)
    return [{
        "day": r["day"], "time": r["time_label"], "plotCode": r["plot_code"],
        "type": r["type"], "note": r["note"],
    } for r in rows]
