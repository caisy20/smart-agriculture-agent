# -*- coding: utf-8 -*-
"""backend/agent/routers/knowledge.py — 知识库检索"""
from fastapi import APIRouter

import kb

router = APIRouter(tags=["knowledge"])


@router.get("/knowledge/search")
def search_knowledge(q: str = ""):
    return {"results": kb.search(q) if q else []}
