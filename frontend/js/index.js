// js/index.js — 地块总览页逻辑：顶部动作 / 搜索筛选 / 地块列表 / 属性抽屉 / 模块摘要卡
// 依赖：data.js / utils.js / store.js / nav.js / map.js（地图引擎与相机）

// ---------- 顶部动态操作（上传影像 / 新增区块） ----------
function renderHeaderActions() {
  const container = document.getElementById('dynamic-header-actions');
  if (!container) return;
  container.innerHTML = `
    <button id="btn-upload-imagery" class="btn-press px-3.5 py-1.5 rounded-xl bg-[#2e7d32] hover:bg-[#246627] text-white text-xs font-semibold shadow-xs cursor-pointer">
      上传影像
    </button>
    <button id="btn-add-plot" class="btn-press px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold cursor-pointer">
      新增区块
    </button>
  `;

  document.getElementById('btn-upload-imagery').onclick = () => {
    openModal('上传遥感/无人机正射影像', `
      <p class="text-slate-600 leading-relaxed">选择最新采集的多光谱影像批次，系统将自动更新植被指数（NDVI）与地块状态图层。</p>
      <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[#2e7d32] font-medium">
        已就绪：UAV_Orthomosaic_20260602_10cm.tif（覆盖 48 个数字区块）
      </div>
    `, () => {
      toggleSatellite(true);
      showToast('影像上传完成，已同步刷新卫星影像与长势图层');
    });
  };

  document.getElementById('btn-add-plot').onclick = () => {
    const idx = state.plots.length + 1;
    const code = `A-${String(idx).padStart(2, '0')}`;
    const uBase = 0.06 + ((idx * 0.13) % 0.72);
    const vBase = 0.78;
    const poly = [
      projectFieldPoint(uBase, vBase),
      projectFieldPoint(uBase + 0.08, vBase),
      projectFieldPoint(uBase + 0.08, vBase + 0.09),
      projectFieldPoint(uBase, vBase + 0.09)
    ];
    const center = projectFieldPoint(uBase + 0.04, vBase + 0.045);

    const newPlot = {
      code,
      crop: '玉米',
      area: 4.0,
      status: '健康',
      moisture: 58,
      fertility: '高',
      ph: 6.8,
      organic: 1.4,
      temp: 25,
      ndvi: 83,
      time: '刚刚',
      advice: '新建区块，已接入自动化监测',
      yieldPerMu: 625,
      phenology: '拔节期',
      harvestDate: '2026-09-24',
      polygon: poly,
      center
    };
    state.plots.unshift(newPlot);
    selectPlot(code, { fly: true });
    renderModuleCards();
    if (window.__apiReady) {
      // 后端模式：写入 MySQL（业务端 /plots）
      API.business.post('/plots', newPlot)
        .then(() => showToast(`已新增数字区块 ${code}（已同步数据库）`))
        .catch(() => showToast(`已新增数字区块 ${code}（本地模式）`, 'warn'));
    } else {
      addPlotToStore(newPlot); // 离线兜底持久化
      showToast(`已新增数字区块 ${code}（本地模式）`);
    }
  };
}

// ---------- 选中地块（更新属性抽屉 + 相机飞行） ----------
function selectPlot(code, opts = { fly: true }) {
  const plot = state.plots.find((p) => p.code === code);
  if (!plot) return;
  state.selectedPlotCode = code;

  const pal = STATUS_PALETTE[plot.status] || STATUS_PALETTE['健康'];
  document.getElementById('attr-code').textContent = plot.code;
  document.getElementById('attr-crop').textContent = plot.crop;
  document.getElementById('attr-phenology').textContent = plot.phenology || '—';
  document.getElementById('attr-area').textContent = `${plot.area}亩`;
  document.getElementById('attr-moisture').textContent = `${plot.moisture}%`;
  document.getElementById('attr-temp').textContent = `${plot.temp}℃`;
  document.getElementById('attr-ndvi').textContent = String(plot.ndvi);
  document.getElementById('attr-advice').textContent = plot.advice;

  // 建议区 → 区块详情页
  const adviceLink = document.getElementById('attr-advice-btn');
  if (adviceLink) adviceLink.href = `plot.html?code=${plot.code}`;

  const pill = document.getElementById('attr-status-pill');
  pill.textContent = plot.status;
  pill.className = `px-2 py-0.5 rounded-md text-[11px] font-semibold ${pal.badgeBg} ${pal.badgeText}`;

  renderOverviewList();

  if (opts.fly) {
    flyToWorld(plot.center.x, plot.center.y, 1.25);
  } else {
    renderMap();
  }
}

// ---------- 地块列表 ----------
function renderOverviewList() {
  const filtered = state.plots.filter(isPlotMatchedByFilter);
  document.getElementById('overview-match-count').textContent = `共 ${filtered.length} 块`;

  const listEl = document.getElementById('overview-plot-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="py-10 text-center text-slate-400 text-xs">暂无符合条件的区块</div>`;
    return;
  }

  listEl.innerHTML = filtered.map((p) => {
    const isSel = p.code === state.selectedPlotCode;
    const pal = STATUS_PALETTE[p.status] || STATUS_PALETTE['健康'];
    return `
      <div data-code="${p.code}" class="ov-row grid grid-cols-12 items-center px-3 py-2 text-xs cursor-pointer transition-colors ${isSel ? 'bg-emerald-50/90 border-l-4 border-l-[#2e7d32]' : 'hover:bg-slate-50/80'}">
        <div class="col-span-3 font-bold text-slate-800 flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${pal.fill}"></span>
          <span>${p.code}</span>
        </div>
        <div class="col-span-3">
          <div class="font-medium text-slate-700">${p.crop}</div>
          <div class="text-[11px] text-slate-400">${p.area}亩</div>
        </div>
        <div class="col-span-4">
          <div class="font-semibold ${p.status === '异常' ? 'text-orange-600' : p.status === '健康' ? 'text-emerald-700' : 'text-slate-600'}">${p.status}</div>
          <div class="text-[11px] text-slate-400">${p.time}</div>
        </div>
        <div class="col-span-2 text-right">
          <button class="text-[#2e7d32] hover:underline font-semibold text-[11px] cursor-pointer">查看</button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.ov-row').forEach((row) => {
    row.addEventListener('click', () => {
      selectPlot(row.getAttribute('data-code'), { fly: true });
    });
  });
}

// ---------- 搜索框双向同步 ----------
function syncSearchInputs(val) {
  state.searchKeyword = val;
  ['overview-search-left', 'overview-search-map'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && el.value !== val) el.value = val;
  });
  document.getElementById('overview-clear-search').classList.toggle('hidden', !val);
  renderOverviewList();
  renderMap();
}

['overview-search-left', 'overview-search-map'].forEach((id) => {
  document.getElementById(id).addEventListener('input', (e) => syncSearchInputs(e.target.value));
});
document.getElementById('overview-clear-search').addEventListener('click', () => syncSearchInputs(''));

// ---------- 作物筛选 Chips ----------
document.querySelectorAll('.ov-crop-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.filterCrop = btn.getAttribute('data-crop');
    document.querySelectorAll('.ov-crop-chip').forEach((b) => {
      const active = b.getAttribute('data-crop') === state.filterCrop;
      b.className = `ov-crop-chip px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${active ? 'bg-[#2e7d32] text-white' : 'bg-white text-slate-600 border border-slate-200 hover:border-emerald-400'}`;
    });
    renderOverviewList();
    renderMap();
  });
});

// ---------- 状态筛选 Chips & 图例联动 ----------
function setOverviewStatusFilter(status) {
  state.filterStatus = status;
  document.querySelectorAll('.ov-status-chip').forEach((b) => {
    const active = b.getAttribute('data-status') === status;
    b.className = `ov-status-chip px-2.5 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${active ? 'bg-emerald-50 text-[#2e7d32] border border-emerald-400 font-bold' : 'bg-white text-slate-600 border border-slate-200 hover:border-emerald-300'}`;
  });
  document.querySelectorAll('.ov-legend-btn').forEach((lb) => {
    const active = lb.getAttribute('data-legend-status') === status;
    lb.classList.toggle('bg-emerald-50', active);
    lb.classList.toggle('ring-1', active);
    lb.classList.toggle('ring-[#2e7d32]', active);
  });
  renderOverviewList();
  renderMap();
}

document.querySelectorAll('.ov-status-chip').forEach((b) => {
  b.addEventListener('click', () => setOverviewStatusFilter(b.getAttribute('data-status')));
});

document.querySelectorAll('.ov-legend-btn').forEach((lb) => {
  lb.addEventListener('click', () => {
    const target = lb.getAttribute('data-legend-status');
    setOverviewStatusFilter(state.filterStatus === target ? '全部' : target);
  });
});

// ---------- 属性抽屉 ----------
document.getElementById('close-overview-drawer').addEventListener('click', () => {
  document.getElementById('overview-right-drawer').classList.add('hidden');
});

// 「建议」区点击 → 跳转该区块详情页（href 随选中地块动态更新）

// ---------- 模块摘要卡（部分内容 + 扩展按钮进入板块页） ----------
function renderModuleCards() {
  const container = document.getElementById('overview-module-cards');
  if (!container) return;

  const plots = state.plots;
  const store = getStore();
  const avgMoisture = Math.round(plots.reduce((a, p) => a + p.moisture, 0) / plots.length);
  const avgNdvi = Math.round(plots.reduce((a, p) => a + p.ndvi, 0) / plots.length);
  const totalTons = plots.reduce((a, p) => a + (p.yieldPerMu * p.area) / 2000, 0);
  const todoTasks = store.tasks.filter((t) => t.statusTab === '待处理').length;
  const runningTasks = store.tasks.filter((t) => t.statusTab === '进行中').length;
  const pendingEvents = store.events.filter((e) => e.status === '待处理').length;

  container.innerHTML = `
    <a class="module-card" href="monitor.html">
      <span class="module-name">数据监测</span>
      <span class="module-stat">${WEATHER_TODAY.cond} ${WEATHER_TODAY.tempHigh}°/${WEATHER_TODAY.tempLow}° · 墒情均值 <b>${avgMoisture}%</b></span>
      <span class="module-enter">进入板块 →</span>
    </a>
    <a class="module-card" href="crop.html">
      <span class="module-name">作物状态</span>
      <span class="module-stat">NDVI 均值 <b>${avgNdvi}</b> · 预计总产 <b>${totalTons.toFixed(1)}</b> 吨</span>
      <span class="module-enter">进入板块 →</span>
    </a>
    <a class="module-card" href="events.html">
      <span class="module-name">事件记录</span>
      <span class="module-stat">共 <b>${store.events.length}</b> 起事件 · <b style="color:#c2410c">${pendingEvents}</b> 起待处理</span>
      <span class="module-enter">进入板块 →</span>
    </a>
    <a class="module-card" href="tasks.html">
      <span class="module-name">任务</span>
      <span class="module-stat">待处理 <b>${todoTasks}</b> · 进行中 <b>${runningTasks}</b></span>
      <span class="module-enter">进入板块 →</span>
    </a>
    <div class="module-card" style="grid-column: 1 / -1;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span class="module-name">Agent 助手 <span class="badge badge-emerald" style="margin-left:4px">在线</span></span>
        <a class="module-enter" href="agent.html" style="margin-top:0;text-decoration:none;white-space:nowrap">进入对话 →</a>
      </div>
      <span class="module-stat">实时查询田间数据 · 试试问我：</span>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
        <a href="agent.html?q=B-05是否缺水？" class="chip">B-05 是否缺水？</a>
        <a href="agent.html?q=A-11病虫害情况如何？" class="chip">A-11 病虫害？</a>
        <a href="agent.html?q=今年总产量预估多少？" class="chip">产量预估？</a>
      </div>
    </div>
  `;
}

// ---------- 通知中心 ----------
document.getElementById('header-notify-btn').addEventListener('click', () => {
  openModal('农情预警与巡检提醒', `
    <div class="space-y-2">
      <div class="p-2.5 rounded-xl bg-orange-50 border border-orange-200 text-orange-800">
        <strong>异常预警：</strong>A-02、A-03、B-05、B-07 区块出现墒情偏低或长势波动，建议及时巡检。
      </div>
      <div class="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800">
        <strong>农事建议：</strong>对 B-05 和 B-07 区块补充灌溉，对 A-11 区块复查病虫害。
      </div>
    </div>
  `, () => {
    document.getElementById('notify-badge').classList.add('hidden');
    showToast('已确认所有预警提醒');
  });
});

document.getElementById('header-reset-btn').addEventListener('click', () => {
  resetCamera();
  showToast('地图视角已复位');
});

// ---------- 左侧面板收起 / 展开（唯一开关：左侧导航栏第一个图标） ----------
function setPanelCollapsed(collapsed) {
  const panel = document.getElementById('overview-panel');
  if (!panel) return;
  panel.classList.toggle('-translate-x-[130%]', collapsed);
  panel.classList.toggle('opacity-0', collapsed);
  panel.classList.toggle('pointer-events-none', collapsed);
  // 同步左侧导航栏开关按钮的提示与视觉
  const rail = document.getElementById('rail-panel-toggle');
  if (rail) {
    rail.title = collapsed ? '展开地块面板' : '收起地块面板';
    rail.classList.toggle('text-white/70', collapsed);
    rail.classList.toggle('text-white', !collapsed);
  }
  try { localStorage.setItem('farmapp.panelCollapsed', collapsed ? '1' : '0'); } catch (e) { /* 忽略 */ }
}

// 左侧深绿导航栏第一个按钮：点击切换面板收起/展开
document.getElementById('rail-panel-toggle').addEventListener('click', () => {
  const panel = document.getElementById('overview-panel');
  setPanelCollapsed(!panel.classList.contains('opacity-0'));
});

// ---------- 初始化（后端数据就绪后渲染；不可用时使用本地种子） ----------
onDataReady(() => {
  renderHeaderActions();
  renderModuleCards();
  selectPlot('A-02', { fly: false });
  resizeCanvas();

  // 恢复面板收起状态
  try {
    if (localStorage.getItem('farmapp.panelCollapsed') === '1') setPanelCollapsed(true);
  } catch (e) { /* 忽略 */ }

  // 从详情页「在总览地图定位」跳转：index.html?focus=A-02 → 选中并飞行定位
  const focusCode = new URLSearchParams(window.location.search).get('focus');
  if (focusCode) selectPlot(focusCode.toUpperCase(), { fly: true });
});
