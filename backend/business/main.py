# -*- coding: utf-8 -*-
"""backend/business/main.py — 传统业务端入口（端口 8000，托管前端静态文件与 /static 媒体目录）"""
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from config import FRONTEND_DIR, STATIC_DIR
from routers import crop, events, meta, monitor, overview, plots, tasks, weather

app = FastAPI(title="农田数字化管理平台 · 传统业务端", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (plots.router, tasks.router, events.router, monitor.router, crop.router, overview.router, meta.router, weather.router):
    app.include_router(r, prefix="/api")

# 照片等媒体目录：/static/photos/...（照片文件由 database/init_db.py 生成，数据库只记录路径）
os.makedirs(os.path.join(STATIC_DIR, "photos"), exist_ok=True)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# 托管前端（最后挂载，避免覆盖 /api、/static 路由）
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
