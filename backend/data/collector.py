# -*- coding: utf-8 -*-
"""backend/data/collector.py — 每日数据采集核心
把指定日期（跟随真实世界日期）的全部数据落库：
  天气：今天 → uapis.cn 实时接口；过去 → uapis.cn 历史接口（真实数据）；失败回退模拟
  田间数据：监测序列 / 地块快照 / 传感器读数（确定性模拟，与历史种子同源公式）
  照片记录 / 数据日清单
"""
import datetime
import json
import math
import time
import urllib.parse
import urllib.request

import db

CROP_FILE_KEY = {"小麦": "wheat", "玉米": "corn", "大豆": "soy", "休耕": "fallow"}
PHOTO_VARIANTS = [("canopy", "冠层长势"), ("stem", "茎基部"), ("leaf", "叶片细节"), ("panorama", "田间全景")]
CONDS = ["晴", "多云", "阴", "小雨", "晴转多云"]
ICONS = {"晴": "sun", "多云": "cloud", "阴": "overcast", "小雨": "rain", "晴转多云": "suncloud"}


def today_mmdd():
    return datetime.date.today().strftime("%m-%d")


def mmdd_of(date_obj):
    return date_obj.strftime("%m-%d")


def shift_day(mmdd, delta):
    d = datetime.date(2026, int(mmdd[:2]), int(mmdd[3:]))
    d += datetime.timedelta(days=delta)
    return mmdd_of(d)


def icon_for(text):
    t = text or ""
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


def _http_get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "farm-data/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_realtime_weather(city="上海"):
    """今天：uapis.cn 实时接口 → 天气行数据"""
    raw = _http_get("https://uapis.cn/api/v1/misc/weather?" + urllib.parse.urlencode(
        {"city": city, "extended": "true"}))
    return {
        "cond": raw.get("weather") or "晴",
        "icon": icon_for(raw.get("weather") or ""),
        "temp_high": int(raw.get("temp_max") or raw.get("temperature") or 15),
        "temp_low": int(raw.get("temp_min") or 10),
        "feels": int(raw.get("feels_like") or raw.get("temperature") or 15),
        "humidity": raw.get("humidity"),
        "wind_level": 1,
        "wind_dir": raw.get("wind_direction") or "微风",
        "rain_prob": 0,
        "sunshine": 8.0,
        "uv": raw.get("uv"),
        "rain24h": raw.get("precipitation"),
        "dew": None,
        "pressure": raw.get("pressure"),
    }


def fetch_history_weather(day, city="上海"):
    """过去日期：uapis.cn 历史接口 → 该日天气行数据"""
    raw = _http_get("https://uapis.cn/api/v1/misc/weather/history?" + urllib.parse.urlencode({
        "city": city, "start_date": f"2026-{day}", "end_date": f"2026-{day}"}))
    days = raw.get("daily") or raw.get("days") or []
    if not days:
        raise RuntimeError("历史接口未返回该日数据")
    d = days[0]
    return {
        "cond": d.get("weather") or "晴",
        "icon": icon_for(d.get("weather") or ""),
        "temp_high": int(d.get("temp_max") or 20),
        "temp_low": int(d.get("temp_min") or 10),
        "feels": int(d.get("temp_min") or 10) + 1,
        "humidity": None,
        "wind_level": None,
        "wind_dir": None,
        "rain_prob": None,
        "sunshine": None,
        "uv": None,
        "rain24h": d.get("rain"),
        "dew": None,
        "pressure": None,
    }


def build_weather_fallback(day):
    """外部接口不可用时的确定性模拟"""
    s = int(day.replace("-", ""))
    cond = CONDS[(s // 4) % len(CONDS)]
    high = 21 + (s % 6)
    low = high - 8 - (s % 3)
    rain = 12 if cond == "小雨" else 3 if cond == "阴" else 0
    return {
        "cond": cond, "icon": ICONS[cond],
        "temp_high": high, "temp_low": low, "feels": high - 1,
        "humidity": 58 + (s % 15), "wind_level": 2 + (s % 3),
        "wind_dir": ["东南风", "东风", "南风"][s % 3],
        "rain_prob": 60 if cond == "小雨" else 30 if cond == "阴" else 10,
        "sunshine": 8.0 - (s % 5) * 0.6, "uv": 4 + (s % 3),
        "rain24h": float(rain), "dew": low - 2, "pressure": 1004 + (s % 8),
    }


def weather_for_day(day, city="上海"):
    """该日天气数据：今天→实时接口；过去→历史接口；未来→拒绝；失败→回退模拟"""
    today = today_mmdd()
    source = "simulated"
    if day == today:
        source = "realtime"
        try:
            return fetch_realtime_weather(city), source
        except Exception:
            return build_weather_fallback(day), "simulated"
    if day < today:
        source = "history"
        try:
            return fetch_history_weather(day, city), source
        except Exception:
            return build_weather_fallback(day), "simulated"
    raise ValueError(f"未来日期 {day} 无天气数据（今天 {today}）")


def write_log(day, task_type, status, weather_source=None, plots=0, readings=0,
              records=0, events=0, task_created=0, note=None):
    """记录采集日志（每天干了什么）"""
    try:
        db.execute(
            "INSERT INTO collect_logs (day,task_type,status,weather_source,plots,readings,records,events,task_created,note) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (day, task_type, status, weather_source, plots, readings, records, events, task_created, note))
    except Exception:
        pass  # 日志失败不影响采集


def get_logs(limit=100):
    rows = db.fetch_all(
        "SELECT * FROM collect_logs ORDER BY id DESC LIMIT %s", (int(limit),))
    return [{
        "id": r["id"], "day": r["day"], "taskType": r["task_type"], "status": r["status"],
        "weatherSource": r["weather_source"], "plots": r["plots"], "readings": r["readings"],
        "records": r["records"], "events": r["events"], "taskCreated": r["task_created"],
        "note": r["note"], "createdAt": str(r["created_at"]),
    } for r in rows]


def collect_day(day, city="上海", force=False, task_type="manual"):
    """采集指定日期的全部数据；已存在且未 force 时跳过。返回统计字典（并写日志）。"""
    today = today_mmdd()
    if day > today:
        write_log(day, task_type, "failed", note=f"未来日期（今天 {today}）")
        return {"ok": False, "error": f"{day} 是未来日期，跳过（今天 {today}）"}

    conn = db.get_conn()
    cur = conn.cursor()

    exists = db.fetch_one("SELECT COUNT(*) AS n FROM data_days WHERE day=%s", (day,))["n"]
    if exists and not force:
        conn.close()
        write_log(day, task_type, "skipped", note="该日数据已存在")
        return {"ok": True, "day": day, "skipped": True, "note": "该日数据已存在"}

    # 清除该日旧数据（幂等重采；任务/事件/长势记录也按日清除，避免重复）
    for t in ("plot_photos", "sensor_readings", "plot_snapshots", "monitor_series",
              "monitor_records", "events", "tasks", "weather_daily", "data_days"):
        cur.execute(f"DELETE FROM {t} WHERE day=%s", (day,))

    # 1. 天气（真实数据优先）
    w, source = weather_for_day(day, city)
    is_today = 1 if day == today else 0
    cur.execute(
        "INSERT INTO weather_daily (day,cond,icon,temp_high,temp_low,feels,humidity,wind_level,wind_dir,rain_prob,sunshine,uv,rain24h,dew,pressure,is_today) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        (day, w["cond"], w["icon"], w["temp_high"], w["temp_low"], w.get("feels"),
         w.get("humidity"), w.get("wind_level"), w.get("wind_dir"), w.get("rain_prob"),
         w.get("sunshine"), w.get("uv"), w.get("rain24h"), w.get("dew"), w.get("pressure"),
         is_today))

    # 2. 监测序列（当天一个点，与快照均值一致）
    s = int(day.replace("-", ""))
    m = max(34, min(70, 48 + round(10 * math.sin(s * 0.17))))
    t = 22 + round(4 * math.sin(s * 0.23))
    r = float(12 if (s % 6 == 3) else (2 if (s % 6 == 5) else 0))
    cur.execute("INSERT INTO monitor_series (day,moisture,temp,rain) VALUES (%s,%s,%s,%s)", (day, m, t, r))

    # 3. 地块快照 + 4. 传感器读数
    plots = db.fetch_all("SELECT code, crop, phenology, moisture, temp, ndvi, status, yield_per_mu FROM plots")
    avg_m_sum = 0
    avg_n_sum = 0
    for pi, p in enumerate(plots):
        cur.execute(
            "INSERT INTO plot_snapshots (plot_code,day,moisture,temp,ndvi,status,phenology) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s)",
            (p["code"], day,
             max(30, min(72, p["moisture"] + round(8 * math.sin(s * 0.11 + pi * 0.7)))),
             p["temp"] + round(3 * math.sin(s * 0.13 + pi * 0.3)),
             max(30, min(90, p["ndvi"] + round(6 * math.sin(s * 0.09 + pi * 0.5)))),
             p["status"], p.get("phenology")))
        m0 = max(30, min(72, p["moisture"] + round(8 * math.sin(s * 0.11 + pi * 0.7))))
        t0 = p["temp"] + round(3 * math.sin(s * 0.13 + pi * 0.3))
        avg_m_sum += m0
        avg_n_sum += max(30, min(90, p["ndvi"] + round(6 * math.sin(s * 0.09 + pi * 0.5))))
        rain = float(12 if (s % 6 == 3) else (2 if (s % 6 == 5) else 0))
        for slot in ("08:30", "14:00"):
            extra = 1 if slot == "14:00" else 0
            cur.execute(
                "INSERT INTO sensor_readings (plot_code,day,time_label,moisture,temp,air_humidity,light,rain24h,wind_level) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (p["code"], day, slot, m0 + extra, t0 + extra, 58 + (s % 15),
                 round(30 + (s % 8) * 1.6, 1), rain, 2 + (s % 3)))

    # 5. 地块照片记录（复用作物级照片文件）
    for p in plots:
        for variant_id, label in PHOTO_VARIANTS:
            cur.execute(
                "INSERT INTO plot_photos (plot_code,label,file_path,taken_at,day) VALUES (%s,%s,%s,%s,%s)",
                (p["code"], label, f"/static/detail/{CROP_FILE_KEY[p['crop']]}_{variant_id}.svg",
                 f"{day} 08:45", day))

    # 5.5 每日长势记录（2 条：无人机巡田 + 墒情传感）
    n_plots = len(plots) or 1
    avg_m = round(avg_m_sum / n_plots)
    avg_n = round(avg_n_sum / n_plots)
    cur.execute(
        "INSERT INTO monitor_records (day,time_label,plot_code,type,note) VALUES (%s,%s,%s,%s,%s)",
        (day, "08:30", plots[0]["code"], "无人机巡田", f"全田巡飞完成，NDVI 均值 {avg_n}，长势监测正常"))
    cur.execute(
        "INSERT INTO monitor_records (day,time_label,plot_code,type,note) VALUES (%s,%s,%s,%s,%s)",
        (day, "14:00", plots[1]["code"], "墒情传感", f"土壤湿度均值 {avg_m}%，{'低于 45% 适宜下限，需关注补水' if avg_m < 45 else '处于适宜区间'}"))

    # 5.6 每日事件（系统通知：当日采集完成）
    cur.execute(
        "INSERT INTO events (id,type,level,plot_code,title,`desc`,advice,time_label,status,day) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        (f"E-AUTO-{day.replace('-', '')}", "系统通知", "info", None,
         f"{day} 数据采集完成",
         f"数据端完成 {day} 全量数据采集：天气（来源 {source}）、地块快照 {n_plots} 块、传感器读数 {n_plots * 2} 条、NDVI 均值 {avg_n}、墒情均值 {avg_m}%。",
         None, f"{day} 08:45", "已处理", day))

    # 6. 仅当天：推进地块「当前状态」（总览/作物页随之每天变化）并生成例行巡检任务
    if day == today:
        for pi, p in enumerate(plots):
            m0 = max(30, min(72, p["moisture"] + round(8 * math.sin(s * 0.11 + pi * 0.7))))
            t0 = p["temp"] + round(3 * math.sin(s * 0.13 + pi * 0.3))
            n0 = max(30, min(90, p["ndvi"] + round(6 * math.sin(s * 0.09 + pi * 0.5))))
            status = p["status"]
            if m0 < 45 and status == "健康":
                status = "一般"
            yd = max(0, p["yield_per_mu"] + ((s + pi) % 5) - 2) if p["yield_per_mu"] > 0 else 0
            cur.execute(
                "UPDATE plots SET moisture=%s, temp=%s, ndvi=%s, status=%s, yield_per_mu=%s, time_label=%s WHERE code=%s",
                (m0, t0, n0, status, yd, "08:45", p["code"]))
        cur.execute(
            "INSERT INTO tasks (id,code,plot_code,title,status_tab,type,planned_window,assignee,photo_uploaded,time_label,day) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (f"T-AUTO-{day.replace('-', '')}", f"A-{100 + s % 900:03d}", plots[2]["code"],
             f"{day} 例行巡田", "待处理", "例行巡田", "09:00-11:00", "李农艺", 0, f"今日 09:00", day))

    # 7. 数据日清单
    cur.execute("INSERT INTO data_days (day) VALUES (%s)", (day,))
    conn.close()

    stats = {
        "ok": True, "day": day, "skipped": False,
        "weatherSource": source,
        "plots": len(plots), "readings": len(plots) * 2,
        "records": 2, "events": 1, "taskCreated": 1 if day == today else 0,
    }
    write_log(day, task_type, "success", source, len(plots), len(plots) * 2,
              2, 1, stats["taskCreated"])
    return stats


def catch_up(days_back=30, task_type="catchup"):
    """启动追补：补齐最近 N 天（截止昨天）缺失的数据 + 保证今天已有当日数据"""
    today = datetime.date.today()
    results = []
    for i in range(days_back, 0, -1):
        day = mmdd_of(today - datetime.timedelta(days=i))
        r = collect_day(day, task_type=task_type)
        if not r.get("skipped") and r.get("ok"):
            results.append(f"{day}:{r.get('weatherSource')}")
    # 今天（部分采集：以实时天气 + 当日模拟田间数据）
    r = collect_day(today_mmdd(), task_type=task_type)
    if not r.get("skipped") and r.get("ok"):
        results.append(f"{today_mmdd()}:{r.get('weatherSource')}")
    return results
