# -*- coding: utf-8 -*-
"""backend/business/config.py — 业务端配置"""
import os

# MySQL 连接（与 database/init_db.py 保持一致）
DB_CONFIG = dict(
    host="127.0.0.1",
    port=3306,
    user="root",
    password="123456",
    database="farmdb",
    charset="utf8mb4",
)

# 前端静态目录（本端托管）
FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "frontend"))

# 照片等媒体静态目录（/static 挂载；照片文件放 static/photos/，数据库只记录路径）
STATIC_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "static"))

# Agent 端地址（供将来业务端回调使用）
AGENT_BASE = "http://127.0.0.1:8001/api/agent"
