// js/agent-gate.js — 能力网关（安全中间层）
// Agent 大脑与前端之间唯一的副作用通道：任何能力的调用都必须经过本层鉴权。
// 策略三态：allow（允许）/ ask（每次询问，由前端发起审批）/ deny（拒绝）。
// 另有安全保护总开关：关闭后所有能力一律放行（开放模式，仅用于演示）。

const PERM_KEY = 'farmapp.permissions';

function defaultPolicies() {
  const p = {};
  AGENT_SKILLS.forEach((s) => { p[s.id] = s.defaultPolicy; });
  return p;
}

function loadPerms() {
  try {
    const raw = localStorage.getItem(PERM_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && p.policies) {
        return { protect: p.protect !== false, policies: { ...defaultPolicies(), ...p.policies } };
      }
    }
  } catch (e) { /* 解析失败回退默认 */ }
  return { protect: true, policies: defaultPolicies() };
}

function savePerms(perms) {
  try { localStorage.setItem(PERM_KEY, JSON.stringify(perms)); } catch (e) { /* 忽略写入失败 */ }
}

// ---------- 策略读写 ----------
function getPolicy(skillId) {
  const perms = loadPerms();
  if (!perms.protect) return 'allow'; // 保护关闭 = 全部放行
  return perms.policies[skillId] || 'deny';
}

function setPolicy(skillId, policy) {
  const perms = loadPerms();
  perms.policies[skillId] = policy;
  savePerms(perms);
}

function getProtection() {
  return loadPerms().protect;
}

function setProtection(on) {
  const perms = loadPerms();
  perms.protect = !!on;
  savePerms(perms);
}

function resetPolicies() {
  savePerms({ protect: getProtection(), policies: defaultPolicies() });
}

// ---------- 网关核心 ----------
// 请求使用某能力：返回 { code: 'allow' | 'ask' | 'deny' | 'unknown', ... }
// allow 时立即执行技能并返回结果；ask 由前端展示审批后调 executeSkill；deny 直接拦截。
function requestSkill(skillId, args) {
  const skill = SKILLS_BY_ID[skillId];
  if (!skill) return { ok: false, code: 'unknown', msg: `未知能力：${skillId}`, skill: null };

  const policy = getPolicy(skillId);
  if (policy === 'deny') {
    return { ok: false, code: 'deny', msg: `「${skill.name}」能力未授权`, skill };
  }
  if (policy === 'ask') {
    return { ok: false, code: 'ask', msg: `Agent 请求使用「${skill.name}」能力`, skill };
  }
  const executed = executeSkill(skillId, args);
  return { ...executed, code: executed.ok ? 'done' : 'error', skill };
}

// 审批通过 / 直接执行技能（调用方保证已获授权）
function executeSkill(skillId, args) {
  const skill = SKILLS_BY_ID[skillId];
  if (!skill) return { ok: false, code: 'unknown', msg: `未知能力：${skillId}`, skill: null };
  try {
    const result = skill.run(args || {});
    return { ok: true, code: 'done', result, skill };
  } catch (e) {
    return { ok: false, code: 'error', msg: String((e && e.message) || e), skill };
  }
}

// 数据读取类能力（数据访问/知识库）不做逐次审批：策略非 allow 即视为拦截。
function canReadData() {
  return getPolicy('data.read') === 'allow';
}

function canSearchKnowledge() {
  return getPolicy('knowledge.search') === 'allow';
}
