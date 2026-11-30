// js/events.js — 事件记录页：类型/级别筛选 + 搜索 + 时间线 + 详情抽屉
// 依赖：data.js / utils.js / store.js / nav.js

// ---------- 页面状态 ----------
let evFilterType = '全部';
let evFilterLevel = '全部';
let evSearch = '';
let evSelectedId = null;
let evDay = '11-29';
let evCache = []; // 当前日期的事件（后端 ?day= 过滤 / 本地回退）

const EVENT_TYPE_BADGE = {
  '异常预警': 'badge-orange',
  '农事操作': 'badge-emerald',
  '系统通知': 'badge-slate',
  'Agent 动态': 'badge-teal'
};

const LEVEL_LABEL = { critical: '严重', warn: '警告', info: '提示' };

async function loadEventsData() {
  if (window.__apiReady) {
    try {
      evCache = await API.business.get(`/events?day=${evDay}`);
    } catch (e) { evCache = []; }
  } else {
    // 本地回退：按 timeLabel 前缀匹配日期
    evCache = getEvents().filter((e) =>
      !evDay || (e.day && e.day === evDay) || (e.timeLabel || '').startsWith(evDay));
  }
}

function filteredEvents() {
  const kw = evSearch.trim().toLowerCase();
  return evCache.filter((e) => {
    const matchType = evFilterType === '全部' || e.type === evFilterType;
    const matchLevel = evFilterLevel === '全部' || e.level === evFilterLevel;
    const matchKw = !kw ||
      (e.title || '').toLowerCase().includes(kw) ||
      (e.plotCode || '').toLowerCase().includes(kw) ||
      (e.desc || '').toLowerCase().includes(kw);
    return matchType && matchLevel && matchKw;
  });
}

// ---------- 时间线渲染 ----------
function renderEventList() {
  const list = filteredEvents();
  const pending = list.filter((e) => e.status === '待处理').length;
  document.getElementById('events-count').textContent = `共 ${list.length} 起 · ${pending} 起待处理`;
  document.getElementById('events-sub').textContent =
    `${evDay} 事件时间线 · 共 ${evCache.length} 起 · ${evCache.filter((e) => e.status === '待处理').length} 起待处理 · 任务执行与 Agent 动态会自动写入`;

  const listEl = document.getElementById('event-list');
  if (list.length === 0) {
    listEl.innerHTML = `<div class="dt-empty">暂无符合条件的记录</div>`;
    return;
  }

  listEl.innerHTML = list.map((e) => {
    const isSel = e.id === evSelectedId;
    return `
      <div data-id="${e.id}" class="tl-item ${isSel ? 'sel' : ''}">
        <div class="tl-rail">
          <span class="tl-time">${e.time}</span>
          <span class="tl-dot ${e.level}"></span>
        </div>
        <div class="tl-body">
          <div class="tl-title">
            <span class="badge ${EVENT_TYPE_BADGE[e.type] || 'badge-slate'}">${e.type}</span>
            ${e.plotCode ? `<span style="font-weight:700;color:#1e293b">${e.plotCode}</span>` : ''}
            <span style="color:#1e293b;font-weight:600">${e.title}</span>
            <span class="pill ${e.status === '待处理' ? 'pill-todo' : 'pill-done'}">${e.status}</span>
          </div>
          <div class="tl-desc">${e.desc}</div>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.tl-item').forEach((row) => {
    row.addEventListener('click', () => selectEvent(row.getAttribute('data-id')));
  });
}

// ---------- 详情抽屉 ----------
function selectEvent(id) {
  evSelectedId = id;
  const e = getEvents().find((x) => x.id === id);
  if (!e) return;

  const typeEl = document.getElementById('ev-detail-type');
  typeEl.textContent = e.type;
  typeEl.className = `badge ${EVENT_TYPE_BADGE[e.type] || 'badge-slate'}`;

  const levelEl = document.getElementById('ev-detail-level');
  levelEl.textContent = LEVEL_LABEL[e.level] || e.level;
  levelEl.style.color = e.level === 'critical' ? '#ea580c' : e.level === 'warn' ? '#a16207' : '#047857';

  document.getElementById('ev-detail-plot').textContent = e.plotCode || '全局';
  document.getElementById('ev-detail-time').textContent = e.time;

  const statusEl = document.getElementById('ev-detail-status');
  statusEl.textContent = e.status;
  statusEl.className = `pill ${e.status === '待处理' ? 'pill-todo' : 'pill-done'}`;

  document.getElementById('ev-detail-desc').textContent = e.desc;
  const adviceEl = document.getElementById('ev-detail-advice');
  if (e.advice) {
    adviceEl.style.display = '';
    adviceEl.innerHTML = `<b>处理建议</b><br>${e.advice}`;
  } else {
    adviceEl.style.display = 'none';
  }

  const doneBtn = document.getElementById('ev-btn-done');
  if (e.status === '待处理') {
    doneBtn.style.display = '';
    doneBtn.textContent = '标记已处理';
  } else {
    doneBtn.style.display = 'none';
  }

  const taskLink = document.getElementById('ev-btn-task');
  taskLink.style.display = e.plotCode ? '' : 'none';

  renderEventList();
}

// ---------- 交互绑定 ----------
document.querySelectorAll('.ev-type-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    evFilterType = btn.getAttribute('data-etype');
    document.querySelectorAll('.ev-type-chip').forEach((b) => b.classList.toggle('chip-active', b === btn));
    renderEventList();
  });
});

document.querySelectorAll('.ev-level-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    evFilterLevel = btn.getAttribute('data-elevel');
    document.querySelectorAll('.ev-level-chip').forEach((b) => b.classList.toggle('chip-active', b === btn));
    renderEventList();
  });
});

document.getElementById('events-search').addEventListener('input', (e) => {
  evSearch = e.target.value;
  renderEventList();
});

document.getElementById('ev-btn-done').addEventListener('click', () => {
  const e = evCache.find((x) => x.id === evSelectedId) || getEvents().find((x) => x.id === evSelectedId);
  if (!e) return;
  updateEvent(e.id, { status: '已处理' });
  addEvent({
    id: `E-${Date.now()}`,
    type: '系统通知',
    level: 'info',
    day: evDay,
    plotCode: e.plotCode,
    title: `事件「${e.title}」已确认处理`,
    desc: `已确认处理，处理人与处理方式已记入台账。`,
    time: '11-29 10:15',
    status: '已处理',
    advice: null
  });
  renderEventList();
  selectEvent(e.id);
  showToast('已标记为已处理，并记入处理台账');
});

// ---------- 初始化（后端数据就绪后渲染；不可用时使用本地种子） ----------
onDataReady(async () => {
  await loadEventsData();
  renderEventList();
  if (filteredEvents().length) selectEvent(filteredEvents()[0].id);
});

// 日期筛选：切换日期 → 重拉该日事件
initDayPicker('ev-day', async (day) => {
  evDay = day;
  await loadEventsData();
  renderEventList();
  if (filteredEvents().length) selectEvent(filteredEvents()[0].id);
  showToast(`已切换至 ${evDay} 的事件记录`);
});
