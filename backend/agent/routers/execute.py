# -*- coding: utf-8 -*-
"""backend/agent/routers/execute.py — 技能执行（能力网关服务端强制鉴权）"""
from fastapi import APIRouter
from pydantic import BaseModel

import gate

router = APIRouter(tags=["execute"])


class ExecuteIn(BaseModel):
    skill: str
    args: dict = {}
    approved: bool = False


@router.post("/execute")
def execute(req: ExecuteIn):
    ok, code, msg, skill_name = gate.request_skill(req.skill, req.args, req.approved)
    return {"ok": ok, "code": code, "msg": msg, "skill": req.skill, "skillName": skill_name}
