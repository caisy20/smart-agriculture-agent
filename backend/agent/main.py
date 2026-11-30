# -*- coding: utf-8 -*-
"""backend/agent/main.py — Agent 端入口（端口 8001）
架构：对话/意图/回答（core） → 能力网关鉴权（gate） → 技能执行（skills） → 业务端 API → MySQL
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers import capabilities, chat, execute, knowledge

app = FastAPI(title="农田数字化管理平台 · Agent 端", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (chat.router, capabilities.router, execute.router, knowledge.router):
    app.include_router(r, prefix="/api/agent")
