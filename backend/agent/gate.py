# -*- coding: utf-8 -*-
"""backend/agent/gate.py — 能力网关（安全中间层）
Agent 所有写操作必须经本层鉴权：
  策略三态 allow（直接执行）/ ask（每次审批）/ deny（一律拦截）；
  另有安全保护总开关，关闭后全部放行（仅演示）。
策略持久化于 MySQL（agent_permissions / app_settings）。
"""
from db import fetch_all, fetch_one, execute


def get_policy(skill_id):
    """保护关闭 → 全部放行；否则按 agent_permissions 判定"""
    protect = fetch_one("SELECT v FROM app_settings WHERE k='agent_protect'")
    if protect and protect["v"] == "0":
        return "allow"
    row = fetch_one("SELECT policy FROM agent_permissions WHERE skill_id=%s", (skill_id,))
    return row["policy"] if row else "deny"


def set_policy(skill_id, policy):
    if policy not in ("allow", "ask", "deny"):
        raise ValueError("policy 必须是 allow/ask/deny")
    execute(
        "INSERT INTO agent_permissions (skill_id, policy) VALUES (%s,%s) "
        "ON DUPLICATE KEY UPDATE policy=VALUES(policy)",
        (skill_id, policy),
    )


def get_protection():
    row = fetch_one("SELECT v FROM app_settings WHERE k='agent_protect'")
    return (row["v"] == "1") if row else True


def set_protection(on):
    execute(
        "INSERT INTO app_settings (k,v) VALUES ('agent_protect',%s) "
        "ON DUPLICATE KEY UPDATE v=VALUES(v)",
        ("1" if on else "0",),
    )


def reset_policies():
    rows = fetch_all("SELECT id, default_policy FROM agent_skills")
    for r in rows:
        set_policy(r["id"], r["default_policy"])


def list_capabilities():
    protect = get_protection()
    skills = fetch_all(
        "SELECT s.id, s.name, s.category, s.`desc`, s.default_policy, s.is_write, "
        "COALESCE(p.policy, s.default_policy) AS policy "
        "FROM agent_skills s LEFT JOIN agent_permissions p ON p.skill_id = s.id "
        "ORDER BY s.sort_no, s.id"
    )
    return {
        "protect": protect,
        "skills": [{
            "id": s["id"],
            "name": s["name"],
            "category": s["category"],
            "desc": s["desc"],
            "defaultPolicy": s["default_policy"],
            "isWrite": bool(s["is_write"]),
            "policy": s["policy"] if protect else "allow",
        } for s in skills],
    }


def apply_preset(preset):
    if preset == "default":
        reset_policies()
        return
    policy = {"all-allow": "allow", "all-ask": "ask", "all-deny": "deny"}.get(preset)
    if not policy:
        raise ValueError("preset 必须是 default/all-allow/all-ask/all-deny")
    for s in fetch_all("SELECT id FROM agent_skills"):
        set_policy(s["id"], policy)


def request_skill(skill_id, args, approved=False):
    """网关核心：返回 (ok, code, msg, skill_name)
    code: done / approval_required / denied / unknown / error"""
    skill = fetch_one("SELECT id, name FROM agent_skills WHERE id=%s", (skill_id,))
    if not skill:
        return False, "unknown", f"未知能力：{skill_id}", None

    policy = get_policy(skill_id)
    if policy == "deny":
        return False, "denied", f"「{skill['name']}」能力未授权", skill["name"]
    if policy == "ask" and not approved:
        return False, "approval_required", f"Agent 请求使用「{skill['name']}」能力，等待审批", skill["name"]

    # 策略放行（allow 或已审批）→ 由技能层执行（skills.registry）
    from skills.registry import SKILL_IMPL
    impl = SKILL_IMPL.get(skill_id)
    if not impl:
        return False, "error", f"「{skill['name']}」技能尚未实现", skill["name"]
    try:
        result = impl(args or {})
        return True, "done", (result or {}).get("note", "操作已完成"), skill["name"]
    except Exception as e:  # 技能执行失败（如业务端不可用）
        return False, "error", str(e), skill["name"]
