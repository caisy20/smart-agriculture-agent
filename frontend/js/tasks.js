// js/tasks.js — 任务页：人工巡检任务（列表/Tab/详情/照片/开始/提交）+ 事件联动
// 依赖：data.js / utils.js / store.js / nav.js

// ---------- 页面状态 ----------
let taskTab = '待处理';
let taskSearch = '';
let selectedTaskId = 'T-001';
let taskDay = '11-29';
let taskCache = []; // 当前日期的任务（后端 ?day= 过滤 / 本地回退）

function nowLabel() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

async function loadTasksData() {
  if (window.__apiReady) {
    try {
      taskCache = await API.business.get(`/tasks?day=${taskDay}`);
    } catch (e) { taskCache = []; }
  } else {
    taskCache = getTasks().filter((t) =>
      !taskDay || (t.day && t.day === taskDay) ||
      (taskDay === '11-29' && (t.timeLabel || '').startsWith('今日')) ||
      (taskDay === '11-28' && (t.timeLabel || '').startsWith('昨日')));
  }
}

function filteredTasks() {
  const kw = taskSearch.trim().toLowerCase();
  return taskCache.filter((t) => {
    const matchTab = t.statusTab === taskTab;
    const matchKw = !kw ||
      t.title.toLowerCase().includes(kw) ||
      t.plotCode.toLowerCase().includes(kw) ||
      t.code.toLowerCase().includes(kw);
    return matchTab && matchKw;
  });
}

// ---------- 列表渲染 ----------
function renderTasks() {
  // Tab 高亮
  document.querySelectorAll('.task-tab').forEach((tab) => {
    const active = tab.getAttribute('data-task-tab') === taskTab;
    tab.style.color = active ? '#2e7d32' : '#64748b';
    tab.style.fontWeight = active ? '700' : '400';
    tab.style.borderBottom = active ? '2px solid #2e7d32' : '2px solid transparent';
  });

  const tasks = filteredTasks();
  const listEl = document.getElementById('task-list');

  if (tasks.length === 0) {
    listEl.innerHTML = `<div class="dt-empty">当前状态暂无任务</div>`;
    return;
  }

  listEl.innerHTML = tasks.map((t) => {
    const active = t.id === selectedTaskId;
    const typeBadge = t.type.includes('病虫害') ? 'badge-orange' : t.type.includes('补水') || t.type.includes('灌溉') ? 'badge-teal' : 'badge-slate';
    return `
      <div data-task-id="${t.id}" class="tl-item ${active ? 'sel' : ''}" style="border-radius:10px">
        <div class="tl-rail" style="width:64px">
          <span class="tl-time">${t.timeLabel}</span>
          <span class="tl-dot ${t.statusTab === '已完成' ? 'info' : t.statusTab === '进行中' ? 'warn' : 'critical'}"></span>
        </div>
        <div class="tl-body">
          <div class="tl-title">
            <span style="font-weight:700;color:#1e293b">${t.code}</span>
            <span style="color:#1e293b;font-weight:600">${t.title}</span>
            <span class="badge ${typeBadge}">${t.type}</span>
          </div>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px">${t.plotCode} · ${t.plannedWindow} · ${t.assignee}${t.photoUploaded ? ' · 已传图' : ''}</div>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.tl-item').forEach((row) => {
    row.addEventListener('click', () => selectTask(row.getAttribute('data-task-id')));
  });

  // 保证当前选中任务在筛选后仍可见，否则回退到第一项
  const current = getTasks().find((t) => t.id === selectedTaskId && tasks.some((x) => x.id === t.id));
  if (current) updateTaskDrawer(current);
}

// ---------- 选中任务 + 详情抽屉 ----------
function selectTask(taskId) {
  const task = getTasks().find((t) => t.id === taskId);
  if (!task) return;
  selectedTaskId = task.id;
  updateTaskDrawer(task);
  renderTasks();
}

function updateTaskDrawer(task) {
  document.getElementById('task-detail-id').textContent = task.code.replace(/^A-/, '') || '001';
  document.getElementById('task-detail-plot').textContent = task.plotCode;
  document.getElementById('task-detail-type').textContent = task.type;
  document.getElementById('task-detail-time').textContent = task.plannedWindow;
  document.getElementById('task-detail-assignee').textContent = task.assignee;

  const photoBtn = document.getElementById('task-upload-photo-btn');
  const photoStatus = document.getElementById('task-photo-status');
  const thumbCard = document.getElementById('task-photo-thumb-card');
  if (task.photoUploaded) {
    photoStatus.textContent = '已上传';
    photoBtn.className = 'px-2.5 py-1 rounded-lg bg-emerald-50 text-[#2e7d32] border border-emerald-200 font-semibold cursor-pointer';
    thumbCard.style.display = '';
  } else {
    photoStatus.textContent = '待上传';
    photoBtn.className = 'px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-semibold cursor-pointer';
    thumbCard.style.display = 'none';
  }

  const live = document.getElementById('task-live-badge');
  if (task.statusTab === '已完成') {
    live.textContent = '结果已提交 · 已同步至地块状态';
    document.getElementById('task-start-btn').disabled = true;
    document.getElementById('task-start-btn').style.opacity = '0.45';
    document.getElementById('task-submit-btn').disabled = true;
    document.getElementById('task-submit-btn').style.opacity = '0.45';
  } else if (task.statusTab === '进行中') {
    live.textContent = '巡检进行中 · GPS 轨迹记录中';
    document.getElementById('task-start-btn').disabled = true;
    document.getElementById('task-start-btn').style.opacity = '0.45';
    document.getElementById('task-submit-btn').disabled = false;
    document.getElementById('task-submit-btn').style.opacity = '';
  } else {
    live.textContent = '健康状态 · 任务待执行';
    document.getElementById('task-start-btn').disabled = false;
    document.getElementById('task-start-btn').style.opacity = '';
    document.getElementById('task-submit-btn').disabled = true;
    document.getElementById('task-submit-btn').style.opacity = '0.45';
  }
}

// ---------- Tab / 搜索 ----------
document.querySelectorAll('.task-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    taskTab = tab.getAttribute('data-task-tab');
    renderTasks();
  });
});

document.getElementById('task-search').addEventListener('input', (e) => {
  taskSearch = e.target.value;
  renderTasks();
});

// ---------- 照片上传 / 切换 ----------
document.getElementById('task-upload-photo-btn').addEventListener('click', () => {
  const task = getTasks().find((t) => t.id === selectedTaskId);
  if (!task) return;
  updateTask(task.id, { photoUploaded: !task.photoUploaded });
  updateTaskDrawer(getTasks().find((t) => t.id === selectedTaskId));
  showToast(task.photoUploaded ? `已为区块 ${task.plotCode} 上传现场照片` : `已撤回区块 ${task.plotCode} 照片`);
});

document.getElementById('task-photo-thumb-card').addEventListener('click', () => {
  showToast('切换查看：玉米拔节期茎基部实拍图（模拟）');
});

// ---------- 开始 / 提交 ----------
document.getElementById('task-start-btn').addEventListener('click', () => {
  const task = getTasks().find((t) => t.id === selectedTaskId);
  if (!task) return;
  updateTask(task.id, { statusTab: '进行中', timeLabel: `今日 ${nowLabel()}` });
  updateTaskDrawer(getTasks().find((t) => t.id === selectedTaskId));
  renderTasks();
  showToast('已开始田间巡检');
});

document.getElementById('task-submit-btn').addEventListener('click', () => {
  const task = getTasks().find((t) => t.id === selectedTaskId);
  if (!task) return;
  updateTask(task.id, { statusTab: '已完成', photoUploaded: true });
  addEvent({
    id: `E-${Date.now()}`,
    type: '农事操作',
    level: 'info',
    day: taskDay,
    plotCode: task.plotCode,
    title: `巡检完成：${task.title}`,
    desc: `${task.assignee} 完成「${task.title}」并提交现场照片，结果已同步至地块状态。`,
    time: `11-29 ${nowLabel()}`,
    status: '已处理',
    advice: null
  });
  updateTaskDrawer(getTasks().find((t) => t.id === selectedTaskId));
  renderTasks();
  showToast('巡检结果已提交并同步至地块状态');
});

// ---------- 新建任务 ----------
document.getElementById('btn-new-task').addEventListener('click', () => {
  openModal('新建田间巡检任务', `
    <div>
      <label class="block text-slate-600 mb-1">目标区块</label>
      <select id="new-task-plot" class="w-full border border-slate-200 rounded-lg px-2.5 py-1.5">
        ${state.plots.slice(0, 12).map((p) => `<option value="${p.code}">${p.code}（${p.crop}）</option>`).join('')}
      </select>
    </div>
    <div>
      <label class="block text-slate-600 mb-1">巡检任务名称</label>
      <input id="new-task-title" type="text" value="叶片长势与墒情抽检" class="w-full border border-slate-200 rounded-lg px-2.5 py-1.5" />
    </div>
    <div>
      <label class="block text-slate-600 mb-1">负责人</label>
      <select id="new-task-assignee" class="w-full border border-slate-200 rounded-lg px-2.5 py-1.5">
        <option>李农艺</option>
        <option>王农技</option>
        <option>赵巡检</option>
      </select>
    </div>
  `, () => {
    const plotCode = document.getElementById('new-task-plot').value;
    const title = document.getElementById('new-task-title').value.trim() || `${plotCode}常规巡检`;
    const assignee = document.getElementById('new-task-assignee').value;
    const nextNum = String(getTasks().length + 1).padStart(3, '0');
    addTask({
      id: `T-${Date.now()}`,
      code: `A-${nextNum}`,
      day: taskDay,
      plotCode,
      title,
      timeLabel: `今日 ${nowLabel()}`,
      statusTab: '待处理',
      type: '田间抽检',
      plannedWindow: '16:00-17:00',
      assignee,
      photoUploaded: false
    });
    addEvent({
      id: `E-${Date.now()}`,
      type: '系统通知',
      level: 'info',
      plotCode,
      title: `新任务已创建：${title}`,
      desc: `${assignee} 负责执行，计划时段 16:00-17:00。`,
      time: `11-29 ${nowLabel()}`,
      status: '已处理',
      advice: null
    });
    taskTab = '待处理';
    renderTasks();
    showToast(`已创建巡检任务：${title}`);
  });
});

// ---------- 初始化（后端数据就绪后渲染；不可用时使用本地种子） ----------
onDataReady(async () => {
  await loadTasksData();
  renderTasks();
  updateTaskDrawer(taskCache.find((t) => t.id === selectedTaskId) || taskCache[0] || getTasks()[0]);
});

// 日期筛选：切换日期 → 重拉该日任务
initDayPicker('task-day', async (day) => {
  taskDay = day;
  await loadTasksData();
  renderTasks();
  updateTaskDrawer(taskCache.find((t) => t.id === selectedTaskId) || taskCache[0]);
  showToast(`已切换至 ${taskDay} 的任务`);
});
