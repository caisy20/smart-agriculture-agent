# -*- coding: utf-8 -*-
"""backend/business/routers/monitor.py — 数据监测（天气 / 传感器统计 / 30 天序列）"""
from fastapi import APIRouter

from db import fetch_all, fetch_one

router = APIRouter(tags=["monitor"])


@router.get("/monitor/summary")
def monitor_summary(day: str | None = None):
    # 天气：指定日 → 该日行；未指定 → 今日(is_today)
    weather = fetch_all("SELECT * FROM weather_daily ORDER BY day")
    if day:
        today = fetch_one("SELECT * FROM weather_daily WHERE day=%s", (day,))
        if not today:
            today = next((w for w in weather if w["is_today"]), (weather[-1] if weather else None))
    else:
        today = next((w for w in weather if w["is_today"]), (weather[-1] if weather else None))

    # 周条带：以所选日期为中心取近 7 天（前后各 3 天），边界不足时向可用区间平移
    anchor = (today or {}).get("day")
    all_days = [w["day"] for w in weather]
    if anchor in all_days:
        idx = all_days.index(anchor)
        lo = max(0, idx - 3)
        hi = min(len(all_days), lo + 7)
        if hi - lo < 7:
            lo = max(0, hi - 7)
        week = weather[lo:hi]
    else:
        week = weather[-7:]

    # 指标：指定日 → 地块每日快照；未指定 → 地块当前数据
    if day:
        snaps = fetch_all(
            "SELECT moisture, temp, ndvi, status, phenology, plot_code FROM plot_snapshots WHERE day=%s", (day,))
        n = len(snaps) or 1
        avg_moisture = round(sum(s["moisture"] for s in snaps) / n)
        avg_temp = round(sum(s["temp"] for s in snaps) / n)
        low = [{"code": s["plot_code"], "moisture": s["moisture"], "phenology": s["phenology"]}
               for s in snaps if s["moisture"] < 45]
        pest = [{"code": s["plot_code"], "ndvi": s["ndvi"]}
                for s in snaps if s["status"] == "异常" and s["ndvi"] < 64 and s["moisture"] >= 45]
    else:
        plots = fetch_all("SELECT * FROM plots")
        n = len(plots) or 1
        avg_moisture = round(sum(p["moisture"] for p in plots) / n)
        avg_temp = round(sum(p["temp"] for p in plots) / n)
        low = [{"code": p["code"], "moisture": p["moisture"], "crop": p["crop"], "phenology": p["phenology"]}
               for p in plots if p["moisture"] < 45]
        pest = [{"code": p["code"], "ndvi": p["ndvi"], "crop": p["crop"]}
                for p in plots if p["status"] == "异常" and p["ndvi"] < 64 and p["moisture"] >= 45]

    return {
        "today": today,
        "week": week,
        "day": day,
        "stats": {
            "avgMoisture": avg_moisture,
            "avgSoilTemp": avg_temp,
            "airHumidity": today["humidity"] if today else None,
            "light": 38.2,
            "rain24h": today["rain24h"] if today else None,
            "windLevel": today["wind_level"] if today else None,
        },
        "alerts": {"low": low, "pest": pest},
    }


@router.get("/monitor/series")
def monitor_series():
    rows = fetch_all("SELECT day,moisture,temp,rain FROM monitor_series ORDER BY id")
    return {
        "soil": [{"day": r["day"], "val": r["moisture"]} for r in rows],
        "temp": [{"day": r["day"], "val": r["temp"]} for r in rows],
        "rain": [{"day": r["day"], "val": float(r["rain"])} for r in rows],
    }


@router.get("/monitor/readings")
def monitor_readings(plot: str | None = None, day: str | None = None):
    """每日传感器原始读数（每天记录的数据落库结果）"""
    where, params = [], []
    if plot:
        where.append("plot_code=%s")
        params.append(plot)
    if day:
        where.append("day=%s")
        params.append(day)
    clause = f"WHERE {' AND '.join(where)}" if where else ""
    rows = fetch_all(
        f"SELECT plot_code, day, time_label, moisture, temp, air_humidity, light, rain24h, wind_level "
        f"FROM sensor_readings {clause} ORDER BY day, time_label, plot_code LIMIT 500", params)
    return [{
        "plotCode": r["plot_code"], "day": r["day"], "time": r["time_label"],
        "moisture": r["moisture"], "temp": r["temp"], "airHumidity": r["air_humidity"],
        "light": float(r["light"]) if r["light"] is not None else None,
        "rain24h": float(r["rain24h"]) if r["rain24h"] is not None else None,
        "windLevel": r["wind_level"],
    } for r in rows]
