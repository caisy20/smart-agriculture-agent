# -*- coding: utf-8 -*-
"""backend/data/main.py — 数据采集端（端口 8002）
职责：
  1. 每天定时（默认 00:30）模拟每日采集：把「昨天」完整数据与「今天」当日数据落库（跟随真实世界日期）
  2. 启动时自动追补最近 30 天缺失的数据（真实天气 + 田间模拟）
  3. 提供管理接口：/status（运行状态与下次采集时间）/collect（手动采集某日）/days（已有数据日）
"""
import asyncio
import contextlib
import datetime
import time

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import collector
from config import CATCHUP_DAYS, COLLECT_HOUR, COLLECT_MINUTE

app = FastAPI(title="农田数字化管理平台 · 数据采集端", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# 运行状态（内存）
STATE = {
    "started_at": time.time(),
    "last_collect": None,     # 最近一次定时采集日期（真实日期 MM-DD）
    "last_collect_at": None,  # 时间戳
    "last_result": None,
    "catchup_result": None,
    "next_run": None,
    "heartbeat_at": time.time(),  # 定时循环心跳（检测任务是否在跑）
}


def _scheduled_time_today():
    now = datetime.datetime.now()
    return now.replace(hour=COLLECT_HOUR, minute=COLLECT_MINUTE, second=0, microsecond=0)


async def scheduler_loop():
    """每分钟检查一次：到达计划时刻且今天尚未执行过定时采集 → 执行"""
    while True:
        STATE["heartbeat_at"] = time.time()  # 心跳：证明定时循环在跑
        now = datetime.datetime.now()
        scheduled = _scheduled_time_today()
        if now >= scheduled and STATE["last_collect"] != collector.today_mmdd():
            try:
                results = await run_in_threadpool(collector.catch_up, CATCHUP_DAYS, "schedule")
                STATE.update(
                    last_collect=collector.today_mmdd(),
                    last_collect_at=time.time(),
                    last_result=results)
            except Exception as e:  # 记录失败，下一轮重试
                STATE["last_result"] = {"error": str(e)}
                collector.write_log(collector.today_mmdd(), "schedule", "failed", note=str(e))
        next_run = _scheduled_time_today()
        if next_run <= now:
            next_run += datetime.timedelta(days=1)
        STATE["next_run"] = next_run.strftime("%Y-%m-%d %H:%M:%S")
        await asyncio.sleep(60)


@contextlib.asynccontextmanager
async def lifespan(_app):
    # 启动追补：补齐最近 N 天 + 今天
    try:
        STATE["catchup_result"] = await run_in_threadpool(collector.catch_up, CATCHUP_DAYS)
    except Exception as e:
        STATE["catchup_result"] = {"error": str(e)}
    task = asyncio.create_task(scheduler_loop())
    yield
    task.cancel()


app.router.lifespan_context = lifespan


@app.get("/api/data/status")
def status():
    now = time.time()
    return {
        "service": "数据采集端",
        "today": collector.today_mmdd(),
        "startedAt": STATE["started_at"],
        "lastCollect": STATE["last_collect"],
        "lastCollectAt": STATE["last_collect_at"],
        "lastResult": STATE["last_result"],
        "catchupResult": STATE["catchup_result"],
        "nextRun": STATE["next_run"],
        "schedule": f"每天 {COLLECT_HOUR:02d}:{COLLECT_MINUTE:02d}（模拟每日定时采集）",
        # 定时任务运行检测
        "schedulerAlive": now - STATE["heartbeat_at"] < 180,  # 3 分钟内有心跳 = 定时循环在跑
        "heartbeatSecondsAgo": round(now - STATE["heartbeat_at"], 1),
    }


class CollectIn(BaseModel):
    day: str  # MM-DD
    force: bool = False


@app.post("/api/data/collect")
async def collect(req: CollectIn):
    result = await run_in_threadpool(collector.collect_day, req.day, "上海", req.force, "manual")
    return result


@app.get("/api/data/logs")
def logs(limit: int = 100):
    return {"logs": collector.get_logs(limit)}


@app.get("/api/data/days")
def days():
    rows = collector.db.fetch_all("SELECT day FROM data_days ORDER BY day")
    ds = [r["day"] for r in rows]
    return {"days": ds, "min": ds[0] if ds else None, "max": ds[-1] if ds else None, "count": len(ds)}
