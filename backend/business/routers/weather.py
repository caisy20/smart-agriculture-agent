# -*- coding: utf-8 -*-
"""backend/business/routers/weather.py — 实时天气（uapis.cn 免费接口，默认地点上海）
提供 GET /api/weather/realtime?city=上海：带内存缓存（10 分钟），
返回格式与前端 WEATHER_ICONS 对齐（icon: sun/suncloud/cloud/overcast/rain/snow/fog）。
"""
import json
import time
import urllib.parse
import urllib.request

from fastapi import APIRouter

router = APIRouter(tags=["weather"])

# 内存缓存（10 分钟），避免频繁调用外部接口
_CACHE = {"city": None, "ts": 0, "data": None}
CACHE_TTL = 600

# 历史天气缓存（按城市+日期区间，历史数据稳定，缓存 1 小时）
_HISTORY_CACHE = {"key": None, "ts": 0, "data": None}
HISTORY_CACHE_TTL = 3600

ICON_BY_CODE = {
    "100": "sun", "101": "suncloud", "102": "suncloud", "103": "suncloud", "104": "overcast",
}


def icon_for(weather_text, code):
    if code and str(code) in ICON_BY_CODE:
        return ICON_BY_CODE[str(code)]
    t = weather_text or ""
    if "雷" in t or "雨" in t:
        return "rain"
    if "雪" in t:
        return "snow"
    if "雾" in t or "霾" in t or "沙" in t:
        return "fog"
    if "阴" in t:
        return "overcast"
    if "多云" in t or "云" in t:
        return "suncloud"
    if "晴" in t:
        return "sun"
    return "cloud"


def fetch(city):
    url = "https://uapis.cn/api/v1/misc/weather?" + urllib.parse.urlencode({
        "city": city, "extended": "true", "forecast": "true"})
    req = urllib.request.Request(url, headers={"User-Agent": "farm-platform/1.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        return json.loads(resp.read().decode("utf-8"))


@router.get("/weather/realtime")
def realtime_weather(city: str = "上海"):
    now = time.time()
    if _CACHE["data"] and _CACHE["city"] == city and now - _CACHE["ts"] < CACHE_TTL:
        return _CACHE["data"]
    try:
        raw = fetch(city)
    except Exception as e:
        # 外部接口失败：若有缓存则返回过期数据，否则报错给前端回退
        if _CACHE["data"] and _CACHE["city"] == city:
            return {**_CACHE["data"], "stale": True}
        return {"error": "天气服务暂不可用", "detail": str(e)}

    data = {
        "city": raw.get("city"),
        "province": raw.get("province"),
        "weather": raw.get("weather"),
        "icon": icon_for(raw.get("weather") or "", raw.get("weather_icon")),
        "temperature": raw.get("temperature"),
        "tempMax": raw.get("temp_max"),
        "tempMin": raw.get("temp_min"),
        "humidity": raw.get("humidity"),
        "windDirection": raw.get("wind_direction"),
        "windPower": raw.get("wind_power"),
        "feelsLike": raw.get("feels_like"),
        "pressure": raw.get("pressure"),
        "uv": raw.get("uv"),
        "visibility": raw.get("visibility"),
        "precip": raw.get("precipitation"),
        "aqi": raw.get("aqi"),
        "aqiCategory": raw.get("aqi_category"),
        "reportTime": raw.get("report_time"),
        "forecast": [{
            "date": f.get("date"),
            "week": f.get("week"),
            "high": f.get("temp_max"),
            "low": f.get("temp_min"),
            "weatherDay": f.get("weather_day"),
            "icon": icon_for(f.get("weather_day") or "", None),
        } for f in (raw.get("forecast") or [])][:7],
    }
    _CACHE.update(city=city, ts=now, data=data)
    return data


@router.get("/weather/history")
def history_weather(city: str = "上海", start_date: str = "", end_date: str = "", days: int = 7):
    """历史每日天气（uapis.cn history 接口）：返回区间内每日 weather/temp/rained/rain。
    注意：接口的 end_date 不能是今天，最多回看 366 天。"""
    if not start_date:
        end = (__import__("datetime").date.today() - __import__("datetime").timedelta(days=1))
        start = end - __import__("datetime").timedelta(days=max(1, min(days, 366)) - 1)
        start_date, end_date = start.strftime("%Y-%m-%d"), end.strftime("%Y-%m-%d")
    elif not end_date:
        end_date = start_date

    key = f"{city}|{start_date}|{end_date}"
    now = time.time()
    if _HISTORY_CACHE["data"] and _HISTORY_CACHE["key"] == key and now - _HISTORY_CACHE["ts"] < HISTORY_CACHE_TTL:
        return _HISTORY_CACHE["data"]

    url = "https://uapis.cn/api/v1/misc/weather/history?" + urllib.parse.urlencode({
        "city": city, "start_date": start_date, "end_date": end_date})
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "farm-platform/1.0"})
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
    except Exception as e:
        if _HISTORY_CACHE["data"] and _HISTORY_CACHE["key"] == key:
            return {**_HISTORY_CACHE["data"], "stale": True}
        return {"error": "历史天气服务暂不可用", "detail": str(e)}

    # 实际响应结构：daily[] + summary{}（文档略有出入，按实测字段兼容两者）
    raw_days = raw.get("daily") or raw.get("days") or []
    summary = raw.get("summary") or {}
    data = {
        "city": raw.get("city") or city,
        "startDate": summary.get("start_date") or raw.get("start_date") or start_date,
        "endDate": summary.get("end_date") or raw.get("end_date") or end_date,
        "summary": {
            "rainyDays": summary.get("rainy_days"),
            "totalRain": summary.get("total_rain"),
            "maxDailyRain": summary.get("max_daily_rain"),
            "maxDailyRainDate": summary.get("max_daily_rain_date"),
        },
        "days": [{
            "date": d.get("date"),
            "weather": d.get("weather"),
            "icon": icon_for(d.get("weather") or "", d.get("weather_code")),
            "tempMax": d.get("temp_max"),
            "tempMin": d.get("temp_min"),
            "rained": bool(d.get("rained")),
            "rain": d.get("rain"),
        } for d in raw_days],
    }
    _HISTORY_CACHE.update(key=key, ts=now, data=data)
    return data
