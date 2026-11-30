# -*- coding: utf-8 -*-
"""backend/business/routers/meta.py — 元信息：可用数据日清单（供日期选择器动态读取）"""
from fastapi import APIRouter

from db import fetch_all

router = APIRouter(tags=["meta"])


@router.get("/meta/days")
def meta_days():
    rows = fetch_all("SELECT day FROM data_days ORDER BY day")
    days = [r["day"] for r in rows]
    return {
        "days": days,
        "min": days[0] if days else None,
        "max": days[-1] if days else None,
        "count": len(days),
    }
