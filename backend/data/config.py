# -*- coding: utf-8 -*-
"""backend/data/config.py — 数据采集端配置"""
import os

DB_CONFIG = dict(
    host="127.0.0.1",
    port=3306,
    user="root",
    password="123456",
    database="farmdb",
    charset="utf8mb4",
)

# 定时采集：每天 HH:MM 执行（默认凌晨 00:30，模拟每日定时采集）
COLLECT_HOUR = 0
COLLECT_MINUTE = 30

# 天气来源：uapis.cn（真实数据）；失败时回退确定性模拟
CITY = "上海"

# 追补范围：启动时补齐最近 N 天缺失的数据
CATCHUP_DAYS = 30
