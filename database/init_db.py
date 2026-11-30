# -*- coding: utf-8 -*-
"""database/init_db.py — 初始化 farmdb：执行 schema.sql 并灌入种子数据。
用法：python init_db.py（可重复执行，会先删库重建 farmdb）
MySQL：root / 123456（与 backend 各端 config.py 一致）
"""
import datetime
import json
import math
import os
import sys

import pymysql

DB_CONFIG = dict(host="127.0.0.1", port=3306, user="root", password="123456",
                 charset="utf8mb4", autocommit=True)

HERE = os.path.dirname(os.path.abspath(__file__))

# ==================== 地块生成（与前端 data.js 逻辑一致） ====================

def project_field_point(u, v):
    top_arch = math.sin(u * math.pi) * 34
    right_bulge = math.sin(v * math.pi * 1.15) * 42
    west_cut = math.pow(1 - v, 1.7) * 46
    south_slope = u * 26
    x = -430 + west_cut + u * (875 - west_cut + right_bulge)
    y = 320 - south_slope - v * (640 + top_arch)
    return [round(x, 4), round(y, 4)]

PHENOLOGY_BY_CROP = {
    "小麦": ["灌浆期", "成熟期"],
    "玉米": ["拔节期", "抽穗期"],
    "大豆": ["开花期", "结荚期"],
    "休耕": [None],
}

CUSTOM_PRESETS = {
    "0-4": {"code": "A-01", "crop": "小麦", "area": 4.1, "status": "健康", "moisture": 52, "fertility": "高", "ph": 6.7, "organic": 1.5, "temp": 24, "ndvi": 84, "time": "08:30", "advice": "正常灌溉，保持长势", "yieldPerMu": 590, "phenology": "灌浆期"},
    "1-4": {"code": "A-02", "crop": "玉米", "area": 3.8, "status": "异常", "moisture": 48, "fertility": "中", "ph": 6.9, "organic": 1.3, "temp": 26, "ndvi": 76, "time": "08:45", "advice": "本周三前完成巡检", "yieldPerMu": 630, "phenology": "拔节期"},
    "2-4": {"code": "A-03", "crop": "玉米", "area": 2.9, "status": "异常", "moisture": 41, "fertility": "高", "ph": 6.6, "organic": 1.4, "temp": 27, "ndvi": 64, "time": "08:45", "advice": "暂缓追水，注意补肥", "yieldPerMu": 610, "phenology": "抽穗期"},
    "3-4": {"code": "A-04", "crop": "大豆", "area": 5.2, "status": "待确认", "moisture": 55, "fertility": "中", "ph": 6.8, "organic": 1.3, "temp": 25, "ndvi": 73, "time": "09:30", "advice": "建议今日完成墒情复核", "yieldPerMu": 395, "phenology": "结荚期"},
    "1-3": {"code": "B-05", "crop": "玉米", "area": 4.6, "status": "异常", "moisture": 38, "fertility": "中", "ph": 6.7, "organic": 1.2, "temp": 28, "ndvi": 61, "time": "09:42", "advice": "对B-05区块补充灌溉", "yieldPerMu": 585, "phenology": "拔节期"},
    "3-3": {"code": "B-07", "crop": "玉米", "area": 5.0, "status": "异常", "moisture": 40, "fertility": "中", "ph": 6.8, "organic": 1.3, "temp": 27, "ndvi": 63, "time": "09:50", "advice": "对B-07区块补充灌溉", "yieldPerMu": 600, "phenology": "抽穗期"},
    "2-2": {"code": "A-11", "crop": "小麦", "area": 4.3, "status": "异常", "moisture": 46, "fertility": "高", "ph": 6.5, "organic": 1.4, "temp": 26, "ndvi": 62, "time": "10:05", "advice": "对A-11区块复查病虫害", "yieldPerMu": 550, "phenology": "灌浆期"},
}

def create_initial_plots():
    cols, rows = 8, 6
    skipped = {"0-5", "7-5"}
    crops = ["小麦", "玉米", "大豆", "休耕"]
    statuses = ["健康", "健康", "一般", "异常", "休耕", "待确认"]
    fertilities = ["高", "中", "低"]
    times = ["08:30", "08:45", "09:12", "09:30", "10:15", "10:40"]
    plots, seq = [], 5
    preset_codes = {p["code"] for p in CUSTOM_PRESETS.values()}
    for r in range(rows - 1, -1, -1):
        for c in range(cols):
            key = f"{c}-{r}"
            if key in skipped:
                continue
            gap_u, gap_v = 0.0055, 0.0065
            jitter = math.sin(r * 2.7 + c * 1.9) * 0.004
            u0 = c / cols + gap_u + (jitter if c > 0 else 0)
            u1 = (c + 1) / cols - gap_u + (jitter if c < cols - 1 else 0)
            v0 = r / rows + gap_v
            v1 = (r + 1) / rows - gap_v
            poly = [
                project_field_point(u0, v0), project_field_point((u0 + u1) * 0.5, v0), project_field_point(u1, v0),
                project_field_point(u1, (v0 + v1) * 0.5), project_field_point(u1, v1), project_field_point((u0 + u1) * 0.5, v1),
                project_field_point(u0, v1), project_field_point(u0, (v0 + v1) * 0.5),
            ]
            center = project_field_point((u0 + u1) * 0.5, (v0 + v1) * 0.5)
            if key in CUSTOM_PRESETS:
                p = dict(CUSTOM_PRESETS[key])
                p["harvestDate"] = "2026-09-22"
            else:
                code = f"A-{seq:02d}"
                seq += 1
                while code in preset_codes:  # 跳过与预设区块冲突的编号（如 A-11）
                    code = f"A-{seq:02d}"
                    seq += 1
                status = statuses[(r * 5 + c * 3) % len(statuses)]
                crop = "休耕" if status == "休耕" else crops[(r + c) % 3]
                area = round(2.8 + ((r * 7 + c * 11) % 34) * 0.1, 1)
                moisture = (39 + (c % 7)) if status == "异常" else (48 + ((r + c) % 18))
                fertility = fertilities[(r + c * 2) % len(fertilities)]
                ph = round(6.3 + ((r * 3 + c) % 8) * 0.1, 1)
                organic = round(1.1 + ((r + c * 2) % 5) * 0.1, 1)
                temp = 24 + ((r + c) % 4)
                if status == "健康":
                    ndvi = 80 + (c % 11)
                elif status == "一般":
                    ndvi = 70 + (r % 7)
                elif status == "异常":
                    ndvi = 58 + (c % 8)
                else:
                    ndvi = 34
                if crop == "休耕":
                    yield_per_mu = 0
                elif crop == "玉米":
                    yield_per_mu = 620 + (c % 5) * 12
                elif crop == "小麦":
                    yield_per_mu = 570 + (r % 4) * 10
                else:
                    yield_per_mu = 385 + (c % 4) * 8
                if status == "异常":
                    advice = "建议尽快现场巡检"
                elif status == "待确认":
                    advice = "待确认农情数据"
                elif status == "休耕":
                    advice = "休耕轮作养地"
                else:
                    advice = "正常灌溉与长势监测"
                p = {
                    "code": code, "crop": crop, "area": area, "status": status,
                    "moisture": moisture, "fertility": fertility, "ph": ph,
                    "organic": organic, "temp": temp, "ndvi": ndvi,
                    "time": times[(r + c) % len(times)], "advice": advice,
                    "yieldPerMu": yield_per_mu,
                    "phenology": PHENOLOGY_BY_CROP[crop][(r + c) % 2],
                    "harvestDate": "2026-06-15" if crop == "小麦" else "2026-09-25",
                }
            plots.append({**p, "polygon": poly, "center": center})
    return plots

# ==================== 其余种子数据（与前端 data.js 常量一致） ====================

WEATHER_TODAY = {"day": "11-29", "cond": "晴", "icon": "sun", "temp_high": 15, "temp_low": 10,
                 "feels": 11, "humidity": 65, "wind_level": 1, "wind_dir": "西北风", "rain_prob": 0,
                 "sunshine": 8.0, "uv": 0, "rain24h": 0, "dew": 5, "pressure": 1026, "is_today": 1}
WEATHER_7D = [
    {"day": "11-27", "cond": "晴", "icon": "sun", "high": 26, "low": 16},
    {"day": "11-28", "cond": "晴转多云", "icon": "suncloud", "high": 25, "low": 15},
    {"day": "11-29", "cond": "多云", "icon": "cloud", "high": 24, "low": 15},
    {"day": "06-03", "cond": "小雨", "icon": "rain", "high": 21, "low": 14},
    {"day": "06-04", "cond": "中雨", "icon": "rain", "high": 19, "low": 13},
    {"day": "06-05", "cond": "阴", "icon": "overcast", "high": 22, "low": 14},
    {"day": "06-06", "cond": "多云", "icon": "cloud", "high": 24, "low": 15},
]
# ---- 30 天历史数据生成（确定性伪随机，今日 11-29 与当前展示值一致） ----

def build_days():
    """2026-05-04 .. 2026-11-29 共 30 个数据日"""
    days = []
    d = datetime.date(2026, 10, 31)
    end = datetime.date(2026, 11, 29)
    while d <= end:
        days.append(d.strftime("%m-%d"))
        d += datetime.timedelta(days=1)
    return days

DAYS = build_days()

def build_weather_rows(days):
    conds = ["晴", "多云", "阴", "小雨", "晴转多云"]
    icon_map = {"晴": "sun", "多云": "cloud", "阴": "overcast", "小雨": "rain", "晴转多云": "suncloud"}
    rows = []
    for i, day in enumerate(days):
        if day == "11-29":
            rows.append({**WEATHER_TODAY, "day": day, "is_today": 1})
            continue
        cond = conds[(i // 4) % len(conds)]
        high = 21 + ((i * 7) % 6)
        low = high - 8 - (i % 3)
        rain = 12 if cond == "小雨" else 3 if cond == "阴" else 0
        rows.append({
            "day": day, "cond": cond, "icon": icon_map[cond],
            "temp_high": high, "temp_low": low, "feels": high - 1,
            "humidity": 58 + (i % 15), "wind_level": 2 + (i % 3),
            "wind_dir": ["东南风", "东风", "南风"][i % 3],
            "rain_prob": 60 if cond == "小雨" else 30 if cond == "阴" else 10,
            "sunshine": 8.0 - (i % 5) * 0.6, "uv": 4 + (i % 3),
            "rain24h": float(rain), "dew": low - 2, "pressure": 1004 + (i % 8),
            "is_today": 0,
        })
    return rows

def build_series(days):
    """逐日墒情/气温/降水序列（30 天），11-29 与当前展示值一致"""
    rows = []
    for i, day in enumerate(days):
        if day == "11-29":
            rows.append((day, 48, 24, 2.0))
            continue
        m = 46 + round(14 * math.sin(i / 30 * math.pi * 2) + 6 * math.sin(i / 30 * math.pi * 5))
        m = max(34, min(70, m))
        t = 22 + round(4 * math.sin(i / 30 * math.pi * 2 + 1) + 2)
        r = 0.0
        if i % 6 == 3:
            r = 8 + (i % 3) * 4
        elif i % 6 == 5:
            r = 2.0
        rows.append((day, m, t, float(r)))
    return rows

def build_plot_snapshots(plots, days):
    """每地块每天一条快照：墒情/温度/NDVI/状态随日期波动，11-29 与基础数据一致"""
    rows = []
    for pi, p in enumerate(plots):
        for i, day in enumerate(days):
            if day == "11-29":
                rows.append((p["code"], day, p["moisture"], p["temp"], p["ndvi"], p["status"], p.get("phenology")))
                continue
            m = max(30, min(72, p["moisture"] + round(8 * math.sin(i / 30 * math.pi * 2 + pi * 0.7))))
            t = p["temp"] + round(3 * math.sin(i / 30 * math.pi * 2 + pi * 0.3))
            n = max(30, min(90, p["ndvi"] + round(6 * math.sin(i / 30 * math.pi * 2 + pi * 0.5))))
            status = p["status"]
            if m < 45 and status == "健康":
                status = "一般"
            rows.append((p["code"], day, m, t, n, status, p.get("phenology")))
    return rows


def build_sensor_readings(plots, days):
    """每日传感器原始读数：每地块每天 2 次（08:30 / 14:00），与快照同源波动"""
    rows = []
    for pi, p in enumerate(plots):
        for i, day in enumerate(days):
            if day == "11-29":
                m, t = p["moisture"], p["temp"]
            else:
                m = max(30, min(72, p["moisture"] + round(8 * math.sin(i / 30 * math.pi * 2 + pi * 0.7))))
                t = p["temp"] + round(3 * math.sin(i / 30 * math.pi * 2 + pi * 0.3))
            rain = 12.0 if (i % 6 == 3) else (2.0 if (i % 6 == 5) else 0.0)
            for slot in ("08:30", "14:00"):
                extra = 1 if slot == "14:00" else 0
                rows.append((
                    p["code"], day, slot,
                    m + extra, t + extra,
                    58 + (i % 15),
                    round(30 + (i % 8) * 1.6, 1),
                    rain,
                    2 + (i % 3),
                ))
    return rows

def _task_day(time_label):
    if time_label.startswith("今日"):
        return "11-29"
    if time_label.startswith("昨日"):
        return "11-28"
    return None

def _event_day(time_label):
    return time_label[:5] if time_label and time_label[:2].isdigit() else None


SERIES = {  # 保留旧常量仅作文档对照；实际使用 build_series(DAYS)
    "soil": [("05-04", 46), ("05-08", 58), ("11-08", 54), ("05-16", 42), ("11-16", 39), ("11-20", 56), ("05-28", 68), ("11-28", 62), ("11-29", 48)],
    "temp": [("05-04", 21), ("05-08", 24), ("11-08", 26), ("05-16", 22), ("11-16", 19), ("11-20", 23), ("05-28", 27), ("11-28", 25), ("11-29", 24)],
    "rain": [("05-04", 0), ("05-08", 12), ("11-08", 3), ("05-16", 26), ("11-16", 8), ("11-20", 0), ("05-28", 0), ("11-28", 5), ("11-29", 2)],
}
MONITOR_RECORDS = [
    ("11-29", "08:30", "A-01", "无人机巡田", "NDVI 84，灌浆期长势优"),
    ("11-29", "08:45", "A-02", "墒情传感", "土壤湿度 48%，低于适宜区间"),
    ("11-28", "09:30", "A-04", "人工复核", "墒情复核通过，状态转正常"),
    ("11-28", "10:05", "A-11", "影像分析", "西北角 NDVI 异常，疑似叶锈病"),
    ("11-27", "16:20", "A-01", "灌溉记录", "滴灌补水 120m³ 完成"),
    ("11-27", "09:42", "B-05", "墒情传感", "土壤湿度 39%，触发缺水预警"),
    ("11-22", "15:30", "A-02", "灌溉记录", "滴灌补水 90m³ 完成，墒情回升"),
    ("11-20", "09:10", "B-07", "墒情传感", "土壤湿度 44%，轻度偏低"),
    ("11-16", "16:40", "A-11", "无人机巡田", "NDVI 78，长势正常"),
    ("11-11", "08:50", "A-01", "施肥记录", "追施尿素 10kg/亩完成"),
    ("11-06", "10:20", "B-05", "影像分析", "NDVI 66，进入拔节期"),
]
TASK_SEEDS = [
    ("T-001", "A-001", "A-02", "A-02区块病虫害复查", "待处理", "病虫害复查", "09:30-11:00", "李农艺", 0, "今日 09:30"),
    ("T-002", "A-002", "B-05", "B-05区块补水确认", "待处理", "灌溉补水确认", "14:00-15:30", "李农艺", 0, "今日 14:00"),
    ("T-003", "A-003", "A-11", "A-11区块补水确认", "进行中", "补水与长势确认", "10:30-12:00", "王农技", 1, "今日 10:30"),
    ("T-004", "A-004", "A-11", "A-11区块异常上报", "已完成", "异常状况上报", "昨日 10:30-11:30", "赵巡检", 1, "昨日 10:30"),
]
EVENT_SEEDS = [
    ("E-001", "异常预警", "critical", "A-02", "A-02 区块墒情持续偏低", "近 3 日土壤湿度 48% 且缓慢下行，玉米处于拔节期需水量大，建议 48 小时内安排滴灌补水。", "对 A-02 区块补充灌溉 40-60m³/亩，灌溉后 24h 复查墒情。", "11-29 08:45", "待处理"),
    ("E-002", "异常预警", "warn", "B-05", "B-05 灌溉后墒情仍未达标", "昨日补水后今晨墒情 38%，仍低于玉米拔节期 55% 的适宜下限，疑似滴灌带堵塞。", "现场检查滴灌带压力与出水均匀度，必要时人工补灌。", "11-29 07:30", "待处理"),
    ("E-003", "异常预警", "warn", "A-11", "A-11 叶片出现疑似病斑", "无人机影像显示西北角约 0.6 亩区域 NDVI 异常下降，叶片出现黄褐色斑点，疑似叶锈病早期。", "复查病虫害，确认后按《小麦叶锈病防治手册》喷施防治。", "11-28 10:05", "待处理"),
    ("E-004", "农事操作", "info", "A-01", "A-01 完成滴灌补水", "完成滴灌补水 120m³，灌溉时长 3.2h，土壤湿度由 44% 回升至 52%。", None, "11-27 16:20", "已处理"),
    ("E-005", "系统通知", "info", None, "无人机影像批次已同步", "UAV_Orthomosaic_20261129_10cm.tif 已完成拼接，覆盖 48 个数字区块，NDVI 与长势图层已刷新。", None, "11-29 06:00", "已处理"),
    ("E-006", "农事操作", "info", "B-07", "B-07 追施钾肥", "追施硫酸钾 15kg/亩，结合中耕松土，改善抽穗期养分供给。", None, "11-26 09:40", "已处理"),
    ("E-007", "Agent 动态", "info", "B-05", "Agent 生成 B-05 补水建议", "智能助手结合墒情时序与玉米拔节期需水模型，生成滴灌补水方案并推送至任务页。", None, "11-27 14:00", "已处理"),
    ("E-008", "系统通知", "warn", None, "强对流天气预警", "气象局发布未来 24h 雷暴大风蓝色预警，阵风可达 8 级，请注意设施农业防风与田间排水。", None, "11-27 06:00", "已处理"),
    ("E-009", "农事操作", "info", "A-04", "A-04 墒情复核完成", "人工复核土壤湿度 55%，与传感器一致，解除待确认状态。", None, "11-26 15:10", "已处理"),
    ("E-010", "异常预警", "warn", "B-07", "B-07 墒情轻度偏低", "连续 5 日无有效降水，土壤湿度降至 44%，接近适宜下限。", "视天气情况安排补水，优先保障抽穗期需水。", "11-22 09:20", "已处理"),
    ("E-011", "农事操作", "info", "A-01", "A-01 完成追肥作业", "追施尿素 10kg/亩，结合中耕松土，作业面积 4.1 亩。", None, "11-18 16:50", "已处理"),
    ("E-012", "系统通知", "info", None, "无人机巡田计划已发布", "5 月下旬巡田计划已生成：覆盖全部 46 个数字区块，重点复查 NDVI 异常区。", None, "11-14 08:00", "已处理"),
    ("E-013", "异常预警", "info", "B-05", "B-05 进入拔节期提示", "物候观测确认 B-05 玉米进入拔节期，需水量上升，请调整灌溉计划。", "拔节期保持墒情 55% 以上。", "11-08 10:30", "已处理"),
]
SKILL_SEEDS = [
    ("db.inspect", "数据库结构查询", "数据类", "查询后台数据库的表与字段结构（只读，用于回答系统与数据类问题）。", "allow", 0),
    ("db.query", "数据库查询", "数据类", "在农场数据库上执行只读 SQL 查询（仅 SELECT/EXPLAIN/DESCRIBE/SHOW，单条语句，最多 200 行）。", "allow", 0),
    ("file.read", "项目文件读取", "数据类", "读取项目目录内的代码与文档文件（敏感文件拒绝、密钥自动掩码）。", "allow", 0),
    ("fs.list", "目录浏览", "数据类", "浏览项目目录结构（工作空间探索），配合文件读取定位代码与文档。", "allow", 0),
    ("data.read", "数据访问", "数据类", "读取地块墒情、长势、天气与事件数据用于分析作答。关闭后 Agent 将无法查询任何田间数据。", "allow", 0),
    ("knowledge.search", "知识库检索", "数据类", "检索农业知识库（栽培、植保、水肥手册）为结论附注专业依据。", "allow", 0),
    ("event.write", "事件记录写入", "数据类", "将分析结论与 Agent 动态写入事件台账。", "allow", 1),
    ("image.output", "图片输出", "输出类", "根据你查询到的数据生成可视化图表并返回图片 URL。参数：{\"title\":\"天气可视化\",\"data\":[{\"day\":\"11-24\",\"tempHigh\":21,\"tempLow\":13,\"rain\":0,\"cond\":\"多云\"},...]}。生成后把返回的图片 URL 原样写进回答，用户即可看到图表。", "allow", 0),
    ("image.generate", "图片生成", "输出类", "调用 Qwen-Image 文生图模型生成图片。参数：{\"prompt\":\"画面描述\"}（可选 size 如 1024x1024）。生成后把返回的图片 URL 原样写进回答，用户即可看到图片。", "allow", 0),
    ("task.create", "任务创建", "操作类", "为区块生成巡检/补水/病虫害任务并写入任务页。默认每次询问。", "ask", 1),
    ("task.update", "任务修改", "操作类", "修改已有任务的状态、负责人与执行时段。默认禁止（高危写操作）。", "deny", 1),
    ("plot.add", "地块增加", "操作类", "向农田数字台账新增地块。参数：{\"plot\":{\"code\":\"A-50\",\"crop\":\"大豆\",\"area\":2,\"moisture\":20,\"status\":\"健康\"}}，编号写成标准格式（如 A-50）；未提供的字段（肥力/pH/NDVI 等）自动补默认值。默认禁止（高危写操作）。", "deny", 1),
    ("plot.update", "地块数据修改", "操作类", "修改地块的墒情、状态、作物等属性数据。默认禁止（高危写操作）。", "deny", 1),
]
# ==================== 地块照片：文件写入 backend/business/static/detail/，DB 只记录位置 ====================
# static 目录结构规范见 backend/business/static/README.md（detail=详情页照片 / task / agent / event）

PHOTOS_DIR = os.path.normpath(os.path.join(HERE, "..", "backend", "business", "static", "detail"))

CROP_FILE_KEY = {"小麦": "wheat", "玉米": "corn", "大豆": "soy", "休耕": "fallow"}

PHOTO_VARIANTS = [("canopy", "冠层长势"), ("stem", "茎基部"), ("leaf", "叶片细节"), ("panorama", "田间全景")]

CROP_PHOTO_COLORS = {
    "小麦": {"stem": "#a8872f", "leaf": "#c9a227", "leaf2": "#d9c86a", "ground": "#d9cf8f", "soil": "#cbb890"},
    "大豆": {"stem": "#4a7a3a", "leaf": "#5b9a4a", "leaf2": "#7ab46a", "ground": "#cfe0bd", "soil": "#cbb890"},
    "休耕": {"stem": "#a89870", "leaf": "#cbb890", "leaf2": "#d8c9a8", "ground": "#d8c9a8", "soil": "#cbb890"},
    "玉米": {"stem": "#5b8a4a", "leaf": "#6aa855", "leaf2": "#8cc06e", "ground": "#b9d29f", "soil": "#cbb890"},
}


def photo_svg(variant_id, crop_name, c):
    """生成模拟田间实拍 SVG（与前端离线回退版一致的设计）"""
    caption = f"{crop_name} · 模拟实拍"
    sky = '<circle cx="296" cy="22" r="14" fill="#f6e3a1"/>'
    if variant_id == "panorama":
        return f"""
<svg viewBox="0 0 320 180" width="320" height="180" xmlns="http://www.w3.org/2000/svg">
  <rect width="320" height="180" rx="8" fill="#cfe0d8"/><rect width="320" height="130" rx="8" fill="#dce8d4"/>{sky}
  <path d="M0 90 Q80 70 160 88 T320 84 V130 H0 Z" fill="{c['ground']}"/>
  <g stroke="{c['stem']}" stroke-width="3" stroke-linecap="round">
    <path d="M30 112 V78 M38 112 V64"/><path d="M80 114 V82 M88 114 V70 M96 114 V84"/>
    <path d="M140 112 V76 M148 112 V62"/><path d="M200 114 V84 M208 114 V72 M216 114 V86"/><path d="M270 112 V80 M278 112 V66"/>
  </g>
  <g fill="{c['leaf']}">
    <ellipse cx="34" cy="70" rx="12" ry="5"/><ellipse cx="84" cy="62" rx="13" ry="6"/><ellipse cx="144" cy="56" rx="13" ry="6"/>
    <ellipse cx="204" cy="64" rx="13" ry="6"/><ellipse cx="274" cy="58" rx="12" ry="5"/>
  </g>
  <path d="M0 150 Q160 138 320 150 V180 H0 Z" fill="{c['soil']}"/>
  <path d="M120 130 L200 130 L170 180 L150 180 Z" fill="#e5dcc3"/>
  <text x="14" y="170" font-size="10" fill="#3f5e35">{caption}</text>
</svg>"""
    if variant_id == "canopy":
        return f"""
<svg viewBox="0 0 320 180" width="320" height="180" xmlns="http://www.w3.org/2000/svg">
  <rect width="320" height="180" rx="8" fill="#cfe0bd"/><rect width="320" height="120" rx="8" fill="#dce8d4"/>{sky}
  <g stroke="{c['stem']}" stroke-width="3" stroke-linecap="round">
    <path d="M40 110 V72 M48 110 V60"/><path d="M100 112 V78 M108 112 V66 M116 112 V80"/>
    <path d="M170 110 V70 M178 110 V58"/><path d="M230 112 V80 M238 112 V68 M246 112 V84"/>
  </g>
  <g fill="{c['leaf']}">
    <ellipse cx="44" cy="64" rx="12" ry="5"/><ellipse cx="112" cy="58" rx="13" ry="6"/>
    <ellipse cx="178" cy="52" rx="13" ry="6"/><ellipse cx="242" cy="60" rx="13" ry="6"/>
  </g>
  <g fill="{c['leaf2']}">
    <circle cx="60" cy="52" r="7"/><circle cx="130" cy="46" r="8"/><circle cx="196" cy="40" r="8"/><circle cx="258" cy="48" r="7"/>
  </g>
  <path d="M0 150 Q160 138 320 150 V180 H0 Z" fill="{c['soil']}"/>
  <text x="14" y="170" font-size="10" fill="#3f5e35">{caption}</text>
</svg>"""
    if variant_id == "stem":
        return f"""
<svg viewBox="0 0 320 180" width="320" height="180" xmlns="http://www.w3.org/2000/svg">
  <rect width="320" height="180" rx="8" fill="{c['soil']}"/><rect width="320" height="110" rx="8" fill="#e8e0c8"/>
  <path d="M0 110 Q160 96 320 110 V180 H0 Z" fill="{c['soil']}"/>
  <g stroke="{c['stem']}" stroke-width="7" stroke-linecap="round"><path d="M120 130 V30"/><path d="M190 132 V44"/></g>
  <g stroke="{c['leaf']}" stroke-width="3" stroke-linecap="round">
    <path d="M120 70 Q90 60 78 40"/><path d="M120 88 Q150 78 164 58"/><path d="M190 86 Q160 76 148 58"/><path d="M190 104 Q220 96 234 78"/>
  </g>
  <g fill="{c['leaf']}">
    <ellipse cx="78" cy="38" rx="14" ry="6" transform="rotate(-25 78 38)"/><ellipse cx="164" cy="56" rx="14" ry="6" transform="rotate(22 164 56)"/>
    <ellipse cx="148" cy="56" rx="14" ry="6" transform="rotate(-22 148 56)"/><ellipse cx="234" cy="76" rx="14" ry="6" transform="rotate(20 234 76)"/>
  </g>
  <text x="14" y="170" font-size="10" fill="#5c4a2e">{caption}</text>
</svg>"""
    # leaf 叶片细节
    return f"""
<svg viewBox="0 0 320 180" width="320" height="180" xmlns="http://www.w3.org/2000/svg">
  <rect width="320" height="180" rx="8" fill="#eef2e6"/>
  <path d="M160 160 C 100 130, 70 70, 150 18 C 230 70, 220 130, 160 160 Z" fill="{c['leaf2']}" stroke="{c['leaf']}" stroke-width="3"/>
  <path d="M160 160 C 140 120, 150 70, 152 22" fill="none" stroke="{c['stem']}" stroke-width="2.5"/>
  <g stroke="{c['stem']}" stroke-width="1.6" stroke-linecap="round">
    <path d="M150 60 L110 48 M152 60 L190 52"/><path d="M147 90 L105 82 M153 90 L195 86"/><path d="M148 120 L112 116 M154 120 L192 118"/>
  </g>
  <text x="14" y="170" font-size="10" fill="#3f5e35">{caption}</text>
</svg>"""


def seed_plot_photos(cur, plots):
    """生成作物级照片文件（写入 static/detail/）并为每个地块插入位置记录"""
    os.makedirs(PHOTOS_DIR, exist_ok=True)
    for crop in ("小麦", "玉米", "大豆", "休耕"):
        colors = CROP_PHOTO_COLORS[crop]
        for variant_id, label in PHOTO_VARIANTS:  # 元组顺序：variant_id, label
            path = os.path.join(PHOTOS_DIR, f"{CROP_FILE_KEY[crop]}_{variant_id}.svg")
            with open(path, "w", encoding="utf-8") as f:
                f.write(photo_svg(variant_id, crop, colors))

    rows = []
    for p in plots:
        for variant_id, label in PHOTO_VARIANTS:
            rows.append((
                p["code"], label,
                f"/static/detail/{CROP_FILE_KEY[p['crop']]}_{variant_id}.svg",
                "11-29 08:45", "11-29",
            ))
    cur.executemany(
        "INSERT INTO plot_photos (plot_code,label,file_path,taken_at,day) VALUES (%s,%s,%s,%s,%s)", rows)
    return len(rows)


KNOWLEDGE_SEEDS = [
    ("玉米拔节期水分管理技术规程", "水肥管理", "water_mgmt.md", "玉米,拔节期,灌溉,墒情,水分"),
    ("小麦叶锈病识别与防治手册", "植保", "wheat_rust.md", "小麦,叶锈病,病虫害,防治"),
    ("测土配方施肥指南（黄淮海地区）", "水肥管理", "fertilizer_guide.md", "施肥,肥力,氮磷钾,配方"),
    ("冬小麦-夏玉米产量形成模型", "产量模型", "yield_model.md", "产量,亩产,模型,预估"),
    ("作物物候期观测规范", "栽培", "phenology_guide.md", "物候期,拔节,抽穗,灌浆,观测"),
    ("农田小气候监测站数据说明", "气象", "weather_station.md", "气象,温度,降水,风速,监测站"),
]

def main():
    conn = pymysql.connect(**DB_CONFIG)  # 不指定 database，先建库
    cur = conn.cursor()

    # 1. 建库建表
    cur.execute("CREATE DATABASE IF NOT EXISTS farmdb DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
    cur.execute("USE farmdb")
    with open(os.path.join(HERE, "schema.sql"), encoding="utf-8") as f:
        sql = f.read()
    for chunk in sql.split(";"):
        # 剥离注释行与空行后执行
        stmt = "\n".join(
            line for line in chunk.splitlines()
            if line.strip() and not line.strip().startswith("--")
        ).strip()
        if stmt:
            cur.execute(stmt)

    # 1.5 幂等补列（旧库升级：tasks/events 增加 day 日期列）
    def ensure_column(table, column, ddl):
        cur.execute(
            "SELECT COUNT(*) AS n FROM information_schema.COLUMNS "
            "WHERE TABLE_SCHEMA='farmdb' AND TABLE_NAME=%s AND COLUMN_NAME=%s",
            (table, column))
        if cur.fetchone()[0] == 0:
            cur.execute(ddl)

    ensure_column("tasks", "day", "ALTER TABLE tasks ADD COLUMN day VARCHAR(8) DEFAULT NULL COMMENT '任务日期 MM-DD（日期筛选）'")
    ensure_column("events", "day", "ALTER TABLE events ADD COLUMN day VARCHAR(8) DEFAULT NULL COMMENT '事件日期 MM-DD（日期筛选）'")
    ensure_column("plot_photos", "day", "ALTER TABLE plot_photos ADD COLUMN day VARCHAR(8) DEFAULT NULL COMMENT '拍摄日期 MM-DD（时间约定）'")
    ensure_column("agent_chats", "day", "ALTER TABLE agent_chats ADD COLUMN day VARCHAR(8) DEFAULT NULL COMMENT '对话日期 MM-DD（时间约定）'")
    ensure_column("agent_chats", "session_id", "ALTER TABLE agent_chats ADD COLUMN session_id INT DEFAULT NULL, ADD INDEX idx_session (session_id)")
    # agent_sessions 表若不存在则建（对话管理）
    cur.execute("""CREATE TABLE IF NOT EXISTS agent_sessions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(120) NOT NULL DEFAULT '新对话',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )""")

    # 2. 清空旧数据（可重复执行）
    for t in ("agent_permissions", "agent_chats", "agent_skills", "app_settings", "knowledge_docs",
              "plot_photos", "plot_snapshots", "sensor_readings", "data_days", "collect_logs",
              "tasks", "events", "monitor_records",
              "monitor_series", "weather_daily", "plots"):
        cur.execute(f"TRUNCATE TABLE {t}")

    # 3. 地块
    plots = create_initial_plots()
    for p in plots:
        cur.execute(
            "INSERT INTO plots (code,crop,phenology,area,status,moisture,fertility,ph,organic,temp,ndvi,advice,yield_per_mu,harvest_date,time_label,polygon,center) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (p["code"], p["crop"], p.get("phenology"), p["area"], p["status"], p["moisture"], p["fertility"],
             p["ph"], p["organic"], p["temp"], p["ndvi"], p.get("advice"), p["yieldPerMu"],
             p.get("harvestDate"), p.get("time"), json.dumps(p["polygon"]), json.dumps(p["center"])))
    print(f"plots: {len(plots)}")

    # 4. 天气（今日 + 7 天预报）
    # 4. 天气：30 天历史（05-04..11-29，11-29 为今日实况）+ 未来预报（06-03..06-06）
    rows = build_weather_rows(DAYS) + [
        {"day": w["day"], "cond": w["cond"], "icon": w["icon"],
         "temp_high": w.get("high"), "temp_low": w.get("low"),
         "feels": None, "humidity": None, "wind_level": None, "wind_dir": None, "rain_prob": None,
         "sunshine": None, "uv": None, "rain24h": None, "dew": None, "pressure": None, "is_today": 0}
        for w in WEATHER_7D if w["day"] not in DAYS
    ]
    for w in rows:
        cur.execute(
            "INSERT INTO weather_daily (day,cond,icon,temp_high,temp_low,feels,humidity,wind_level,wind_dir,rain_prob,sunshine,uv,rain24h,dew,pressure,is_today) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (w["day"], w["cond"], w["icon"], w["temp_high"], w["temp_low"],
             w.get("feels"), w.get("humidity"), w.get("wind_level"), w.get("wind_dir"), w.get("rain_prob"),
             w.get("sunshine"), w.get("uv"), w.get("rain24h"), w.get("dew"), w.get("pressure"),
             w.get("is_today", 0)))
    print(f"weather: {len(rows)} 天")

    # 5. 30 天逐日监测序列（墒情/气温/降水）
    series_rows = build_series(DAYS)
    cur.executemany("INSERT INTO monitor_series (day,moisture,temp,rain) VALUES (%s,%s,%s,%s)", series_rows)
    print(f"monitor_series: {len(series_rows)} 天")

    # 5.5 地块每日快照（历史数据，支持任意日期回看）
    snap_rows = build_plot_snapshots(plots, DAYS)
    cur.executemany(
        "INSERT INTO plot_snapshots (plot_code,day,moisture,temp,ndvi,status,phenology) VALUES (%s,%s,%s,%s,%s,%s,%s)",
        snap_rows)
    print(f"plot_snapshots: {len(snap_rows)} 条（{len(plots)} 地块 × {len(DAYS)} 天）")

    # 5.6 每日传感器原始读数（每天记录的数据落库）与数据日清单
    read_rows = build_sensor_readings(plots, DAYS)
    cur.executemany(
        "INSERT INTO sensor_readings (plot_code,day,time_label,moisture,temp,air_humidity,light,rain24h,wind_level) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        read_rows)
    cur.executemany("INSERT INTO data_days (day) VALUES (%s)", [(d,) for d in DAYS])
    print(f"sensor_readings: {len(read_rows)} 条，data_days: {len(DAYS)} 天")

    # 6. 长势记录 / 任务 / 事件（带 day 列，支持日期筛选）
    cur.executemany("INSERT INTO monitor_records (day,time_label,plot_code,type,note) VALUES (%s,%s,%s,%s,%s)", MONITOR_RECORDS)
    cur.executemany(
        "INSERT INTO tasks (id,code,plot_code,title,status_tab,type,planned_window,assignee,photo_uploaded,time_label,day) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        [t + (_task_day(t[9]),) for t in TASK_SEEDS])
    cur.executemany(
        "INSERT INTO events (id,type,level,plot_code,title,`desc`,advice,time_label,status,day) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        [e + (_event_day(e[7]),) for e in EVENT_SEEDS])
    print(f"monitor_records: {len(MONITOR_RECORDS)}, tasks: {len(TASK_SEEDS)}, events: {len(EVENT_SEEDS)}")

    # 7. 地块照片：文件写入 backend/business/static/photos/，DB 记录位置
    photo_rows = seed_plot_photos(cur, plots)
    print(f"plot_photos: {photo_rows} 条记录（照片文件写入 static/detail/）")

    # 8. Agent 能力与策略
    cur.executemany("INSERT INTO agent_skills (id,name,category,`desc`,default_policy,is_write) VALUES (%s,%s,%s,%s,%s,%s)", SKILL_SEEDS)
    cur.executemany("INSERT INTO agent_permissions (skill_id,policy) VALUES (%s,%s)",
                    [(s[0], s[4]) for s in SKILL_SEEDS])
    cur.execute("INSERT INTO app_settings (k,v) VALUES ('agent_protect','1')")
    cur.executemany("INSERT INTO knowledge_docs (title,category,file_path,tags) VALUES (%s,%s,%s,%s)", KNOWLEDGE_SEEDS)
    print(f"skills: {len(SKILL_SEEDS)}, knowledge_docs: {len(KNOWLEDGE_SEEDS)}")

    conn.close()
    print("初始化完成：farmdb 已就绪。")

if __name__ == "__main__":
    try:
        main()
    except pymysql.err.OperationalError as e:
        print(f"数据库连接失败：{e}", file=sys.stderr)
        print("请确认 MySQL 已启动且 root/123456 可用。", file=sys.stderr)
        sys.exit(1)
