# -*- coding: utf-8 -*-
"""backend/agent/routers/capabilities.py — 能力管理（安全中间层策略）"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import gate

router = APIRouter(tags=["capabilities"])


class PolicyIn(BaseModel):
    policy: str


class PresetIn(BaseModel):
    preset: str


class ProtectIn(BaseModel):
    protect: bool


@router.get("/capabilities")
def list_capabilities():
    return gate.list_capabilities()


# 注意：/capabilities/protection 必须定义在 /capabilities/{skill_id} 之前，
# 否则 "protection" 会被动态路由当成 skill_id 吞掉（FastAPI 按声明顺序匹配）
@router.put("/capabilities/protection")
def set_protection(body: ProtectIn):
    # 主锁语义：打开 = 所有权限锁定为「禁止」（面板全部跳到禁止）；关闭 = 所有能力一律放行
    if body.protect:
        gate.apply_preset("all-deny")
    else:
        gate.apply_preset("all-allow")
    gate.set_protection(body.protect)
    return {"ok": True, "protect": gate.get_protection()}


@router.put("/capabilities/{skill_id}")
def set_policy(skill_id: str, body: PolicyIn):
    # 单项调整不动主锁：保护关闭时仅写入配置（放行状态下不生效，开启保护后按此策略执行）
    try:
        gate.set_policy(skill_id, body.policy)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True, "skillId": skill_id, "policy": gate.get_policy(skill_id), "protect": gate.get_protection()}


@router.post("/capabilities/preset")
def apply_preset(body: PresetIn):
    # 保护关闭时应用预设 → 自动开启保护（不触发全锁定），使配置立即生效可见
    if not gate.get_protection():
        gate.set_protection(True)
    try:
        gate.apply_preset(body.preset)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"ok": True, "protect": gate.get_protection()}
