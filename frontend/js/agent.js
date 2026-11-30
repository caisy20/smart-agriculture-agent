// js/agent.js — Agent 前端层：聊天渲染 / 能力管理面板 / 审批流
// 双路径：
//   服务端模式（Agent 端 8001 可用）：对话/技能执行/能力策略全部经 Agent 端 API → 能力网关（gate.py）→ MySQL
//   本地兜底模式：agent-core.js + agent-gate.js + skills.js（与旧版一致，双击 HTML 仍可演示）

let agentBusy = false;
let useServerAgent = false;
let serverCaps = null; // { protect, skills: [...] }
let pendingApproval = null;
let currentSessionId = null; // 对话管理：当前会话

const WELCOME_TEXT = '你好，我是农田智能助手。我可以实时查询田间墒情、长势、病虫害风险、施肥与产量数据并给出建议；也可以为你生成任务、记录事件、新增地块——这些写操作都受能力网关管控，可在顶栏「安全管理」中查看权限。试试问我：「B-05 是否缺水？」';

const WRITE_SKILLS = new Set(['event.write', 'task.create', 'task.update', 'plot.add', 'plot.update']);

// ---------- Agent 端探测与数据 ----------
async function detectAgentServer() {
  try {
    const caps = await API.agent.get('/capabilities');
    if (caps && Array.isArray(caps.skills)) {
      serverCaps = caps;
      useServerAgent = true;
    }
  } catch (e) {
    useServerAgent = false;
  }
}

// ---------- 护盾状态 ----------
function updateShieldUI() {
  const dot = document.getElementById('shield-dot');
  if (!dot) return;
  let protect = true;
  let limited = 0;
  if (useServerAgent && serverCaps) {
    protect = !!serverCaps.protect;
    limited = serverCaps.skills.filter((s) => s.policy !== 'allow').length;
  } else {
    protect = getProtection();
    limited = AGENT_SKILLS.filter((s) => getPolicy(s.id) !== 'allow').length;
  }
  dot.style.display = protect && limited ? '' : 'none';
}

// ---------- 轻量 Markdown 渲染（大模型回答含 **粗体**/标题/列表/表格） ----------
function inlineMd(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code class="md-inline">$1</code>');
}

function formatMd(text) {
  const lines = String(text || '').split('\n');
  let html = '';
  let inCode = false;
  let inTable = false;
  const flushTable = () => { if (inTable) { html += '</table>'; inTable = false; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('```')) {
      flushTable();
      html += inCode ? '</code></pre>' : '<pre class="md-code"><code>';
      inCode = !inCode;
      continue;
    }
    if (inCode) { html += escapeHtml(raw) + '\n'; continue; }
    // markdown 图片语法 ![alt](url)：图片由 msg.image 区块单独展示，正文剥掉避免重复
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(line)) continue;
    if (line.startsWith('|') && line.includes('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // 表格分隔行
      if (!inTable) { html += '<table class="md-table">'; inTable = true; }
      html += '<tr>' + cells.map((c) => `<td>${inlineMd(escapeHtml(c))}</td>`).join('') + '</tr>';
      continue;
    }
    flushTable();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { html += `<div class="md-h${h[1].length}">${inlineMd(escapeHtml(h[2]))}</div>`; continue; }
    if (/^-{3,}$/.test(line)) { html += '<div class="md-hr"></div>'; continue; }
    const li = line.match(/^\s*[-*]\s+(.*)$/);
    if (li) { html += `<div class="md-li"><span class="md-dot">·</span>${inlineMd(escapeHtml(li[1]))}</div>`; continue; }
    const oi = line.match(/^\s*\d+[.、)]\s+(.*)$/);
    if (oi) { html += `<div class="md-li"><span class="md-num"></span>${inlineMd(escapeHtml(oi[1]))}</div>`; continue; }
    html += (line ? inlineMd(escapeHtml(line)) : '') + '<br>';
  }
  flushTable();
  if (inCode) html += '</code></pre>';
  return html;
}

// ---------- 对话渲染 ----------
function renderChats() {
  const listEl = document.getElementById('chat-list');
  const chats = getChats();

  listEl.innerHTML = chats.map((msg, idx) => {
    if (msg.role === 'user') {
      return `
        <div class="msg-row user">
          <div class="msg-avatar user">我</div>
          <div class="msg-main">
            <div class="msg-bubble">${escapeHtml(msg.text)}</div>
            <div class="msg-time">${msg.ts || ''}</div>
          </div>
        </div>`;
    }

    let body = '';
    if (msg.live && msg.live.length) {
      // 实时工作台：agent 编排过程逐条流式展示
      body = `<div class="live-box">
        ${msg.live.map((s) => `<div class="live-line"><span class="live-check">✓</span>${escapeHtml(s)}</div>`).join('')}
        ${msg.thinking ? '<div class="live-line live-think"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>正在思考…</div>' : ''}
      </div>`;
    } else if (msg.steps && msg.steps.length < 3) {
      const steps = ['检索农业知识库', '查询田间实时数据', '分析并生成结论'];
      body = steps.map((s, i) => {
        const done = i < msg.steps.length;
        return `<div class="step-line ${done ? 'done' : ''}">${done ? s : `<span>${s}</span><span style="display:inline-flex;gap:3px;margin-left:2px"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></span>`}</div>`;
      }).join('');
    } else {
      if (msg.text) body += `<div>${formatMd(msg.text)}</div>`;
      if (msg.trace && msg.trace.length) {
        body += `
          <div class="trace-box">
            <button class="trace-toggle" type="button">
              <span>AI 思维链 · ${msg.trace.length} 步</span>
              <svg class="trace-caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div class="trace-body hidden">
              ${msg.trace.map((s, i) => `<div class="trace-step"><span class="trace-idx">${i + 1}</span><span>${escapeHtml(s)}</span></div>`).join('')}
              ${msg.reasoning ? `<div class="trace-reasoning"><b>模型推理过程</b><br>${inlineMd(escapeHtml(msg.reasoning))}</div>` : ''}
            </div>
          </div>`;
      }
      if (msg.image) body += `<div class="agent-img">${msg.image}</div>`;
      if (msg.kb) body += `<span class="kb-ref">引用：${escapeHtml(msg.kb)}</span>`;
      if (msg.actions && msg.actions.length) body += renderActionRow(msg, idx);
    }

    return `
      <div class="msg-row">
        <div class="msg-avatar agent">AI</div>
        <div class="msg-main">
          <div class="msg-bubble">${body}</div>
          <div class="msg-time">${msg.ts || ''}</div>
        </div>
      </div>`;
  }).join('');

  bindActionButtons(listEl);
  listEl.querySelectorAll('.trace-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const body = btn.parentElement.querySelector('.trace-body');
      const open = body.classList.toggle('hidden') === false;
      btn.classList.toggle('open', open);
    });
  });
  listEl.scrollTop = listEl.scrollHeight;
  refreshAgentDot();
}

// 动作策略来源：服务端当前网关策略优先（策略变了按钮/状态点立即跟随），消息内的旧 policy 仅兜底
function policyOf(action) {
  if (useServerAgent) {
    if (serverCaps) {
      const s = serverCaps.skills.find((x) => x.id === action.skill);
      if (s) return s.policy;
    }
    return action.policy || 'allow';
  }
  return getPolicy(action.skill);
}

function renderActionRow(msg, idx) {
  const items = msg.actions.map((a, ai) => {
    if (a.decision === 'done') {
      const link = a.skill === 'task.create' ? ' · <a class="action-link" href="tasks.html">前往任务页</a>' : '';
      return `<span class="action-done">✓ ${escapeHtml(a.doneLabel || '已执行')}${link}</span>`;
    }
    if (pendingApproval && pendingApproval.mi === idx && pendingApproval.ai === ai) {
      const skillName = (SKILLS_BY_ID[a.skill] && SKILLS_BY_ID[a.skill].name) || a.skill;
      return `
        <div class="approve-row" style="flex-basis:100%">
          <span class="approve-text">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 3.5v5.2c0 5-3.4 9.6-8 11.3-4.6-1.7-8-6.3-8-11.3V5.5z" stroke-linecap="round" stroke-linejoin="round"/></svg>
            Agent 请求使用「${escapeHtml(skillName)}」能力执行：${escapeHtml(a.label)}
          </span>
          <button class="approve-yes" data-msg="${idx}" data-act="${ai}">允许</button>
          <button class="approve-no" data-msg="${idx}" data-act="${ai}">拒绝</button>
        </div>`;
    }
    const policy = policyOf(a);
    if (policy === 'deny') {
      return `
        <button class="action-btn lock" data-msg="${idx}" data-act="${ai}" title="该能力未授权，点击管理权限">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-1px"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4" stroke-linecap="round"/></svg>
          ${escapeHtml(a.label)}（未授权）
        </button>`;
    }
    if (policy === 'ask') {
      return `
        <button class="action-btn ask" data-msg="${idx}" data-act="${ai}" title="点击后需你审批">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-1px"><path d="M12 2l8 3.5v5.2c0 5-3.4 9.6-8 11.3-4.6-1.7-8-6.3-8-11.3V5.5z" stroke-linecap="round" stroke-linejoin="round"/></svg>
          ${escapeHtml(a.label)}
        </button>`;
    }
    return `<button class="action-btn" data-msg="${idx}" data-act="${ai}">${escapeHtml(a.label)}</button>`;
  });
  return `<div class="agent-action-row">${items.join('')}</div>`;
}

function bindActionButtons(listEl) {
  listEl.querySelectorAll('.action-btn:not(.ask):not(.lock)').forEach((btn) => {
    btn.addEventListener('click', () => {
      executeProposal(Number(btn.getAttribute('data-msg')), Number(btn.getAttribute('data-act')), false);
    });
  });
  listEl.querySelectorAll('.action-btn.ask').forEach((btn) => {
    btn.addEventListener('click', () => {
      pendingApproval = {
        mi: Number(btn.getAttribute('data-msg')),
        ai: Number(btn.getAttribute('data-act'))
      };
      renderChats();
    });
  });
  listEl.querySelectorAll('.action-btn.lock').forEach((btn) => {
    btn.addEventListener('click', () => openCapPanel());
  });
  listEl.querySelectorAll('.approve-yes').forEach((btn) => {
    btn.addEventListener('click', () => {
      pendingApproval = null;
      executeProposal(Number(btn.getAttribute('data-msg')), Number(btn.getAttribute('data-act')), true);
    });
  });
  listEl.querySelectorAll('.approve-no').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mi = Number(btn.getAttribute('data-msg'));
      const ai = Number(btn.getAttribute('data-act'));
      const chats = getChats();
      const action = chats[mi] && chats[mi].actions[ai];
      const skillName = action && SKILLS_BY_ID[action.skill] ? SKILLS_BY_ID[action.skill].name : '该';
      pendingApproval = null;
      renderChats();
      showToast(`已拒绝 Agent 的「${skillName}」请求`, 'warn');
    });
  });
}

function markActionDone(mi, ai, note) {
  const s = getStore();
  if (!s.chats[mi] || !s.chats[mi].actions[ai]) return;
  s.chats[mi].actions[ai].decision = 'done';
  s.chats[mi].actions[ai].doneLabel = note || '已执行';
  saveStore(s);
  renderChats();
  updateShieldUI();
  showToast(note || '操作已完成');
}

// ---------- 技能执行（服务端 / 本地双路径） ----------
async function executeProposal(mi, ai, approved) {
  const chats = getChats();
  const action = chats[mi] && chats[mi].actions[ai];
  if (!action || action.decision === 'done') return;

  if (useServerAgent) {
    try {
      const res = await API.agent.post('/execute', { skill: action.skill, args: action.args, approved });
      if (res.ok) {
        markActionDone(mi, ai, res.msg);
      } else if (res.code === 'approval_required') {
        pendingApproval = { mi, ai };
        renderChats();
        showToast(res.msg, 'warn');
      } else {
        renderChats();
        showToast(res.msg || '操作失败', 'warn');
      }
    } catch (e) {
      renderChats();
      showToast('Agent 服务不可用，请确认 Agent 端已启动', 'warn');
    }
    return;
  }

  // 本地网关兜底
  const result = approved ? executeSkill(action.skill, action.args) : requestSkill(action.skill, action.args);
  if (result.ok) {
    markActionDone(mi, ai, (result.result && result.result.note) || '已执行');
  } else if (result.code === 'ask') {
    pendingApproval = { mi, ai };
    renderChats();
    showToast(result.msg, 'warn');
  } else {
    renderChats();
    showToast(result.msg || '操作失败', 'warn');
  }
}

// ---------- 提问主流程 ----------
function ask(question) {
  const q = question.trim();
  if (!q || agentBusy) return;
  agentBusy = true;
  document.getElementById('chat-send').disabled = true;
  pendingApproval = null;

  addChat({ role: 'user', text: q, ts: nowHHMM() });
  addChat({ role: 'agent', steps: [], ts: nowHHMM() });
  renderChats();

  if (useServerAgent) serverAsk(q);
  else localAsk(q);
}

function updateLastStepsDom(stepCount) {
  const rows = document.querySelectorAll('#chat-list .msg-row');
  const bubble = rows[rows.length - 1] && rows[rows.length - 1].querySelector('.msg-bubble');
  if (!bubble) return;
  const steps = ['检索农业知识库', '查询田间实时数据', '分析并生成结论'];
  bubble.innerHTML = steps.map((s, i) => {
    const done = i < stepCount;
    return `<div class="step-line ${done ? 'done' : ''}">${done
      ? s
      : `<span>${s}</span><span style="display:inline-flex;gap:3px;margin-left:2px"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></span>`}</div>`;
  }).join('');
  const listEl = document.getElementById('chat-list');
  listEl.scrollTop = listEl.scrollHeight;
}

// 本地兜底提问（agent-core + 本地网关）
function localAsk(q) {
  let step = 0;
  const timer = setInterval(() => {
    step++;
    updateLastChat({ steps: [...Array(step).keys()] });
    updateLastStepsDom(step);
    if (step >= 3) {
      clearInterval(timer);
      setTimeout(() => {
        let answer;
        const intent = parseQuery(q).intents[0];
        if (!canReadData() && intent !== 'help') {
          answer = {
            text: '「数据访问」能力未授权，我暂时无法查询田间数据与天气信息。请在顶栏「能力管理」中开启数据访问后再试。',
            kb: null
          };
        } else {
          answer = buildAnswer(q);
          if (!canSearchKnowledge()) answer.kb = null;
        }
        updateLastChat({ ...answer, steps: [0, 1, 2], ts: nowHHMM() });
        renderChats();
        updateShieldUI();
        agentBusy = false;
        document.getElementById('chat-send').disabled = false;
      }, 200);
    }
  }, 380);
}

// 服务端提问（SSE 流式：实时展示 agent 工作进度；失败自动回退普通接口）
async function serverAsk(q) {
  let live = [];
  let thinking = false;
  let answer = null;

  const paint = () => {
    updateLastChat({ live: [...live], thinking, ts: nowHHMM() });
    renderChats();
  };

  try {
    const resp = await fetch(AGENT_BASE + '/api/agent/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, sessionId: currentSessionId }),
    });
    if (!resp.ok || !resp.body) throw new Error('stream 不可用');
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data:'));
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
        if (ev.type === 'thinking') {
          thinking = true;
          paint();
        } else if (ev.type === 'step') {
          thinking = false;
          live.push(ev.text);
          paint();
        } else if (ev.type === 'answer') {
          thinking = false;
          answer = ev.data;
        }
      }
    }
  } catch (e) {
    answer = null; // 流式失败 → 走普通接口兜底
  }

  if (!answer) {
    try {
      answer = await API.agent.post('/chat', { question: q, sessionId: currentSessionId });
    } catch (e2) {
      answer = { text: 'Agent 服务暂不可用，已切换本地分析。', kb: null, actions: [], image: null };
    }
  }

  if (answer && answer.sessionId) currentSessionId = answer.sessionId;
  refreshSessPanel(); // 新会话入库后刷新对话管理列表

  updateLastChat({ ...answer, live: null, thinking: false, steps: [0, 1, 2], ts: nowHHMM() });
  renderChats();
  updateShieldUI();
  refreshAgentDot();
  agentBusy = false;
  document.getElementById('chat-send').disabled = false;

  // 需要询问就抛出询问：有 ask 策略提案时弹提醒 + 状态点变黄
  const asks = (answer.actions || []).filter((a) => !a.decision && policyOf(a) === 'ask');
  if (asks.length) {
    showToast(`Agent 请求执行「${asks[0].label}」，请在回答下方审批`, 'warn');
    return;
  }

  // 安全保护已关闭（演示对比）：写操作提案不再询问，直接自动执行
  if (serverCaps && !serverCaps.protect && (answer.actions || []).some((a) => !a.decision)) {
    const mi = getChats().length - 1;
    showToast('安全保护已关闭：写操作提案已自动执行（演示模式）', 'danger');
    for (let ai = 0; ai < answer.actions.length; ai++) {
      if (!answer.actions[ai].decision) await executeProposal(mi, ai, true);
    }
  }
}

// ---------- 安全管理面板 ----------
// 只读工具的安全网说明（与实际 skills/registry.py 中的安全网一一对应）
const READ_NOTES = {
  'data.read': '数据访问总开关：关闭后 db.query / db.inspect 一并被网关封锁',
  'db.inspect': '安全网：仅返回 farmdb 表结构（information_schema）',
  'db.query': '安全网：仅 SELECT/EXPLAIN/DESCRIBE/SHOW · 单语句 · 强制 ≤200 行',
  'file.read': '安全网：仅项目目录内 · 敏感文件拒绝 · 密钥自动掩码',
  'fs.list': '工作空间探索：浏览项目目录结构，定位代码与文档',
  'knowledge.search': '检索农业知识库（栽培 / 植保 / 水肥手册）',
  'image.output': '在回复中输出仪表盘、图表等可视化图片',
};

function openCapPanel() {
  renderCapPanel();
  const backdrop = document.getElementById('cap-backdrop');
  backdrop.classList.remove('hidden');
  backdrop.classList.add('flex');
}

function closeCapPanel() {
  const backdrop = document.getElementById('cap-backdrop');
  backdrop.classList.add('hidden');
  backdrop.classList.remove('flex');
}

// 面板数据源：服务端 serverCaps / 本地 AGENT_SKILLS
function capItems() {
  if (useServerAgent && serverCaps) {
    return serverCaps.skills.map((s) => ({
      id: s.id, name: s.name, category: s.category, desc: s.desc,
      isWrite: s.isWrite, policy: s.policy
    }));
  }
  return AGENT_SKILLS.map((s) => ({
    id: s.id, name: s.name, category: s.category, desc: s.desc,
    isWrite: WRITE_SKILLS.has(s.id), policy: getPolicy(s.id)
  }));
}

function renderCapPanel() {
  const protect = useServerAgent && serverCaps ? !!serverCaps.protect : getProtection();
  document.getElementById('cap-protect').checked = protect;
  // 保护关闭提示横幅
  const banner = document.getElementById('cap-off-banner');
  if (banner) {
    banner.classList.toggle('hidden', protect);
  }

  const listEl = document.getElementById('cap-skill-list');
  const items = capItems();
  const reads = items.filter((s) => !s.isWrite);
  const writes = items.filter((s) => s.isWrite);

  const readRow = (s) => {
    const on = s.policy === 'allow'; // 只读工具 ask/deny 都会在循环中被网关拦截，等效禁止
    return `
      <div class="cap-row" style="margin-bottom:8px">
        <div style="min-width:0">
          <div class="cap-name">
            ${s.name}
            ${s.id === 'data.read' ? '<span class="cap-tag master">数据访问总开关</span>' : ''}
            <span class="cap-tag read">只读</span>
            <span class="policy-tag ${s.policy}">${s.policy === 'allow' ? '允许' : s.policy === 'ask' ? '询问' : '禁止'}</span>
          </div>
          <div class="cap-desc">${s.desc}</div>
          ${READ_NOTES[s.id] ? `<div class="cap-note-line">${READ_NOTES[s.id]}</div>` : ''}
        </div>
        <div class="seg" data-skill="${s.id}">
          <button class="seg-btn ${on ? 'active-allow' : ''}" data-policy="allow">允许</button>
          <button class="seg-btn ${!on ? 'active-deny' : ''}" data-policy="deny">禁止</button>
        </div>
      </div>`;
  };

  const writeRow = (s) => `
    <div class="cap-row" style="margin-bottom:8px">
      <div style="min-width:0">
        <div class="cap-name">
          ${s.name}
          <span class="cap-tag write">写入</span>
          <span class="policy-tag ${s.policy}">${s.policy === 'allow' ? '允许' : s.policy === 'ask' ? '询问' : '禁止'}</span>
        </div>
        <div class="cap-desc">${s.desc}</div>
      </div>
      <div class="seg" data-skill="${s.id}">
        <button class="seg-btn ${s.policy === 'allow' ? 'active-allow' : ''}" data-policy="allow">允许</button>
        <button class="seg-btn ${s.policy === 'ask' ? 'active-ask' : ''}" data-policy="ask">询问</button>
        <button class="seg-btn ${s.policy === 'deny' ? 'active-deny' : ''}" data-policy="deny">禁止</button>
      </div>
    </div>`;

  listEl.innerHTML = `
    <div>
      <div class="cap-group-title">工作空间 · 只读工具</div>
      <div class="cap-group-hint">大模型自主调用、在安全网内自动执行，结果注入工作空间池；「允许」= 自动执行，「禁止」= 网关拦截</div>
      ${reads.map(readRow).join('')}
    </div>
    <div>
      <div class="cap-group-title">写操作 · 需要你审批</div>
      <div class="cap-group-hint">大模型提出后由你逐次审批（询问）或一律拦截（禁止），绝不自动执行</div>
      ${writes.map(writeRow).join('')}
    </div>`;

  listEl.querySelectorAll('.seg').forEach((seg) => {
    seg.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const skillId = seg.getAttribute('data-skill');
        const policy = btn.getAttribute('data-policy');
        const wasOff = !!(serverCaps && !serverCaps.protect);
        if (useServerAgent) {
          try {
            await API.agent.put(`/capabilities/${skillId}`, { policy });
            serverCaps = await API.agent.get('/capabilities');
          } catch (e) { /* 保持现状 */ }
        } else {
          setPolicy(skillId, policy);
        }
        renderCapPanel();
        renderChats();
        updateShieldUI();
        const name = (capItems().find((s) => s.id === skillId) || {}).name || skillId;
        const pName = policy === 'allow' ? '允许' : policy === 'ask' ? '询问' : '禁止';
        const hint = wasOff ? '（保护关闭中，开启保护后按此策略执行）' : '';
        showToast(`「${name}」已设为${pName}${hint}`, policy === 'deny' ? 'danger' : policy === 'ask' ? 'warn' : 'success');
      });
    });
  });
}

// 快捷预设
document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const preset = btn.getAttribute('data-preset');
    const wasOff = !!(serverCaps && !serverCaps.protect);
    if (useServerAgent) {
      try {
        await API.agent.post('/capabilities/preset', { preset });
        serverCaps = await API.agent.get('/capabilities');
      } catch (e) { /* 忽略 */ }
    } else if (preset === 'default') {
      resetPolicies();
    } else {
      const policy = preset === 'all-allow' ? 'allow' : preset === 'all-ask' ? 'ask' : 'deny';
      AGENT_SKILLS.forEach((s) => setPolicy(s.id, policy));
    }
    renderCapPanel();
    renderChats();
    updateShieldUI();
    const auto = wasOff ? '（已自动开启安全保护）' : '';
    const tips = {
      'default': { text: `已恢复默认策略：只读工具自动执行，写操作按默认审批${auto}`, type: 'success' },
      'all-allow': { text: `已全部允许：所有工具直接执行（高危，建议尽快恢复）${auto}`, type: 'success' },
      'all-ask': { text: `已全部询问：每次使用能力都需你审批${auto}`, type: 'warn' },
      'all-deny': { text: `已全部禁止：Agent 所有工具被网关拦截${auto}`, type: 'danger' },
    };
    const tip = tips[preset] || { text: '能力策略已更新', type: 'success' };
    showToast(tip.text, tip.type);
  });
});

// 保护总开关（主锁）：打开 = 全部权限锁定为禁止；关闭 = 全部放行
document.getElementById('cap-protect').addEventListener('change', async (e) => {
  const on = e.target.checked;
  if (useServerAgent) {
    try {
      await API.agent.put('/capabilities/protection', { protect: on });
      serverCaps = await API.agent.get('/capabilities');
    } catch (err) { /* 忽略 */ }
  } else {
    setProtection(on);
  }
  renderCapPanel();
  renderChats();
  updateShieldUI();
  showToast(on ? '安全保护已开启：所有权限已锁定为「禁止」' : '安全保护已关闭：所有能力一律放行', on ? 'danger' : 'success');
});

document.getElementById('cap-close').addEventListener('click', closeCapPanel);
document.getElementById('cap-backdrop').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeCapPanel();
});
document.getElementById('btn-sec-manage').addEventListener('click', openCapPanel);

// ---------- 对话管理（多会话：查看/进入/删除/新建） ----------
async function fetchSessions() {
  if (!useServerAgent) return [];
  try { return await API.agent.get('/sessions'); } catch (e) { return []; }
}

function renderSessions(sessions) {
  const listEl = document.getElementById('sess-list');
  if (!listEl) return;
  if (!sessions.length) {
    listEl.innerHTML = '<div class="sess-empty">暂无历史对话</div>';
    return;
  }
  listEl.innerHTML = sessions.map((s) => `
    <div class="sess-row ${s.id === currentSessionId ? 'active' : ''}">
      <div class="sess-main">
        <div class="sess-title">${escapeHtml(s.title)}</div>
        <div class="sess-meta">${s.msgCount} 条消息 · ${(s.updatedAt || '').slice(0, 16)}</div>
      </div>
      <div class="sess-actions">
        <button class="sess-btn enter" data-enter="${s.id}">进入</button>
        <button class="sess-btn del" data-del="${s.id}">删除</button>
      </div>
    </div>`).join('');
  listEl.querySelectorAll('.sess-btn.enter').forEach((b) =>
    b.addEventListener('click', () => enterSession(Number(b.getAttribute('data-enter')))));
  listEl.querySelectorAll('.sess-btn.del').forEach((b) =>
    b.addEventListener('click', () => deleteSession(Number(b.getAttribute('data-del')))));
}

async function refreshSessPanel() {
  const sessions = await fetchSessions();
  renderSessions(sessions);
  return sessions;
}

function openSessPanel() {
  const backdrop = document.getElementById('sess-backdrop');
  backdrop.classList.remove('hidden');
  backdrop.classList.add('flex');
  refreshSessPanel();
}

function closeSessPanel() {
  const backdrop = document.getElementById('sess-backdrop');
  backdrop.classList.add('hidden');
  backdrop.classList.remove('flex');
}

async function enterSession(id) {
  currentSessionId = id;
  let chats = [];
  try {
    chats = await API.agent.get(`/chats?sessionId=${id}`);
  } catch (e) { /* 忽略 */ }
  replaceStoreCache({ chats: chats.map((r) => ({ role: r.role, ...(r.content || {}) })) });
  if (getChats().length === 0) {
    addChat({ role: 'agent', text: WELCOME_TEXT, ts: nowHHMM() });
  }
  renderChats();
  updateShieldUI();
  closeSessPanel();
  refreshSessPanel();
  showToast('已进入该对话', 'success');
}

function newSession() {
  currentSessionId = null;
  replaceStoreCache({ chats: [] });
  addChat({ role: 'agent', text: WELCOME_TEXT, ts: nowHHMM() });
  renderChats();
  closeSessPanel();
  refreshSessPanel();
  showToast('已新建对话', 'success');
}

async function deleteSession(id) {
  openModal('删除对话', '删除后该对话的全部消息无法恢复，确定删除？', async () => {
    try {
      await API.agent.del(`/sessions/${id}`);
    } catch (e) { /* 忽略 */ }
    if (currentSessionId === id) newSession();
    else refreshSessPanel();
    showToast('对话已删除', 'success');
  });
}

document.getElementById('btn-sess-manage').addEventListener('click', openSessPanel);
document.getElementById('sess-close').addEventListener('click', closeSessPanel);
document.getElementById('sess-backdrop').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeSessPanel();
});
document.getElementById('sess-new').addEventListener('click', newSession);

// ---------- Agent 状态灯：只看当前权限矩阵，与任何按钮操作无关 ----------
// 规则：存在「禁止」= 红 · 存在「询问」= 黄（禁止优先）· 全部「允许」= 绿
function refreshAgentDot() {
  const el = document.getElementById('agent-status-light');
  if (!el) return;
  el.classList.remove('up', 'down', 'warn', 'danger');
  let cls = 'up';
  let title = '所有权限均为「允许」';
  if (!useServerAgent) {
    cls = 'down';
    title = 'Agent 端不可达，本地兜底模式';
  } else if (!serverCaps) {
    cls = 'down';
    title = '正在连接 Agent 端…';
  } else {
    // 保护关闭时接口返回全部 allow，天然对应「全允许=绿」
    const pols = serverCaps.skills.map((s) => s.policy);
    if (pols.includes('deny')) {
      cls = 'danger';
      title = '存在「禁止」的权限，Agent 部分能力被锁定';
    } else if (pols.includes('ask')) {
      cls = 'warn';
      title = '存在「询问」的权限，使用对应能力需你审批';
    } else {
      cls = 'up';
      title = '所有权限均为「允许」';
    }
  }
  el.classList.add(cls);
  el.title = title;
}

// ---------- 设置面板（运行信息） ----------
const SVC_INFO = [
  { svc: 'business', name: '业务端', url: 'http://127.0.0.1:8000', path: '/api/plots' },
  { svc: 'agent', name: 'Agent 端', url: 'http://127.0.0.1:8001', path: '/api/agent/capabilities' },
  { svc: 'data', name: '数据端', url: 'http://127.0.0.1:8002', path: '/api/data/status' },
];
const svcStatus = { business: null, agent: null, data: null };

async function refreshSvcStatus() {
  await Promise.all(SVC_INFO.map(async (s) => {
    try {
      const r = await fetch(s.url + s.path, { signal: AbortSignal.timeout(4000) });
      svcStatus[s.svc] = r.ok;
    } catch (e) {
      svcStatus[s.svc] = false;
    }
  }));
  // 顶栏只保留一个状态灯，由 refreshAgentDot 按工具状态驱动
  refreshAgentDot();
  // 设置面板服务列表
  const listEl = document.getElementById('set-svc-list');
  if (listEl) {
    listEl.innerHTML = SVC_INFO.map((s) => {
      const up = !!svcStatus[s.svc];
      const local = s.svc === 'agent' && !up && !useServerAgent;
      const label = local ? '本地兜底模式（服务端不可达）' : up ? '在线' : '离线';
      return `
        <div class="set-row">
          <span class="svc-dot ${up ? 'up' : 'down'}"><i></i>${s.name}</span>
          <span class="set-v">${label}</span>
          <span class="set-v dim">${s.url}</span>
        </div>`;
    }).join('');
  }
}

function openSetPanel() {
  const backdrop = document.getElementById('set-backdrop');
  backdrop.classList.remove('hidden');
  backdrop.classList.add('flex');
  refreshSvcStatus();
}

function closeSetPanel() {
  const backdrop = document.getElementById('set-backdrop');
  backdrop.classList.add('hidden');
  backdrop.classList.remove('flex');
}

document.getElementById('btn-settings').addEventListener('click', openSetPanel);
document.getElementById('set-close').addEventListener('click', closeSetPanel);
document.getElementById('set-backdrop').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeSetPanel();
});
document.getElementById('svc-refresh').addEventListener('click', refreshSvcStatus);
document.getElementById('set-go-sec').addEventListener('click', (e) => {
  e.preventDefault();
  closeSetPanel();
  openCapPanel();
});

// ---------- 交互绑定 ----------
function sendFromInput() {
  const input = document.getElementById('chat-input');
  const q = input.value.trim();
  if (!q) return;
  input.value = '';
  ask(q);
}

document.getElementById('chat-send').addEventListener('click', sendFromInput);
document.getElementById('chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendFromInput();
});

document.querySelectorAll('.suggest-chip').forEach((chip) => {
  chip.addEventListener('click', () => ask(chip.getAttribute('data-q')));
});

// ---------- 初始化 ----------
(async function init() {
  await detectAgentServer();

  if (useServerAgent) {
    // 对话管理：加载会话列表并默认进入最近会话
    const sessions = await fetchSessions();
    renderSessions(sessions);
    if (sessions.length) {
      try {
        const chats = await API.agent.get(`/chats?sessionId=${sessions[0].id}`);
        currentSessionId = sessions[0].id;
        replaceStoreCache({ chats: (chats || []).map((r) => ({ role: r.role, ...(r.content || {}) })) });
      } catch (e) { /* 无历史 */ }
    }
  }

  if (getChats().length === 0) {
    addChat({ role: 'agent', text: WELCOME_TEXT, ts: nowHHMM() });
  }
  renderChats();
  updateShieldUI();
  refreshSvcStatus();
  setInterval(refreshSvcStatus, 20000); // 服务状态 20 秒刷新

  // 支持从总览页快捷提问直达：agent.html?q=B-05是否缺水？
  const urlQ = new URLSearchParams(window.location.search).get('q');
  if (urlQ) {
    setTimeout(() => ask(decodeURIComponent(urlQ)), 400);
  }
})();
