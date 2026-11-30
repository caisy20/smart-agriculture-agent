// js/plot.js — 区块详情页：单地块全景（指标卡/墒情趋势/建议/长势记录/相关事件与任务）
// 入口：plot.html?code=A-02（来自作物状态行点击 / 总览属性卡建议 / 监测明细表）
// 依赖：data.js / utils.js / store.js / api.js / nav.js

function getPlotCode() {
  const code = new URLSearchParams(window.location.search).get('code');
  return code ? code.toUpperCase() : null;
}

function renderHero(plot) {
  document.getElementById('d-hero-code').textContent = plot.code;
  document.getElementById('d-crop').textContent = plot.crop;
  document.getElementById('d-phenology').textContent = plot.phenology || '—';
  const statusEl = document.getElementById('d-status');
  statusEl.textContent = plot.status;
  statusEl.style.cssText = STATUS_BADGE_STYLE[plot.status] || 'background:#f8fafc;color:#475569';
  document.getElementById('d-sub').textContent =
    `编号 ${plot.code} · ${plot.time ? '最近采集 ' + plot.time : ''} · 数据实时来自数据库`;

  document.getElementById('d-btn-map').href = `index.html?focus=${plot.code}`;
  document.getElementById('d-btn-task').href = 'tasks.html';
  document.getElementById('d-btn-agent').href = `agent.html?q=${encodeURIComponent(`${plot.code} 情况如何？`)}`;
}

function renderStats(plot) {
  const total = (plot.yieldPerMu * plot.area) / 2000;
  document.getElementById('d-area').textContent = `${plot.area} 亩`;
  document.getElementById('d-moisture').textContent = `${plot.moisture}%`;
  document.getElementById('d-temp').textContent = `${plot.temp}℃`;
  document.getElementById('d-ndvi').textContent = String(plot.ndvi);
  document.getElementById('d-fertility').textContent = plot.fertility;
  document.getElementById('d-ph').textContent = String(plot.ph);
  document.getElementById('d-organic').textContent = `${plot.organic}%`;
  document.getElementById('d-yield').textContent = `${plot.yieldPerMu} 斤/亩`;
  document.getElementById('d-total').textContent = `${total.toFixed(2)} 吨`;
  document.getElementById('d-harvest').textContent = plot.harvestDate || '—';
  document.getElementById('d-advice').textContent = plot.advice || '暂无农事建议';

  const moistureEl = document.getElementById('d-moisture');
  moistureEl.style.color = plot.moisture < 45 ? '#ea580c' : '';
}

// 近 30 天墒情趋势（与数据监测页同图）
function renderTrendChart() {
  const series = SOIL_30D_SERIES;
  const startX = 48, endX = 876, baseY = 74, topY = 14;
  const spanX = (endX - startX) / (series.length - 1);
  const coords = series.map((pt, i) => {
    const x = startX + i * spanX;
    const y = baseY - (pt.val / 100) * (baseY - topY);
    return { ...pt, x, y };
  });
  const lineD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;

  document.getElementById('d-line-path').setAttribute('d', lineD);
  document.getElementById('d-area-path').setAttribute('d', areaD);
  document.getElementById('d-chart-points').innerHTML = coords.map((c) => `
    <circle class="chart-point" cx="${c.x}" cy="${c.y}" r="4" fill="#ffffff" stroke="#2e7d32" stroke-width="2.2" data-day="${c.day}" data-val="${c.val}" />
  `).join('');
  document.getElementById('d-chart-labels').innerHTML = coords.map((c) => `
    <text x="${c.x}" y="89" text-anchor="middle" font-size="9" fill="#64748b">${c.day}</text>
  `).join('');
  document.querySelectorAll('#d-chart-points .chart-point').forEach((dot) => {
    dot.addEventListener('mouseenter', () => {
      document.getElementById('d-chart-hover').textContent =
        `日期 ${dot.getAttribute('data-day')} · 平均土壤湿度 ${dot.getAttribute('data-val')}%`;
    });
  });
}

function renderRecords(records) {
  const el = document.getElementById('d-records');
  if (!records.length) {
    el.innerHTML = `<div class="dt-empty">该区块暂无长势记录</div>`;
    return;
  }
  el.innerHTML = records.slice(0, 5).map((r) => `
    <div class="tl-item" style="padding:9px 4px">
      <div class="tl-rail" style="width:64px">
        <span class="tl-time">${(r.time || r.day).split(' ').pop()}</span>
        <span class="tl-dot info"></span>
      </div>
      <div class="tl-body">
        <div class="tl-title"><span class="badge badge-emerald">${r.type}</span><span style="font-size:10px;color:#94a3b8">${r.day || (r.time || '').split(' ')[0]}</span></div>
        <div class="tl-desc" style="-webkit-line-clamp:unset">${r.note}</div>
      </div>
    </div>
  `).join('');
}

// ---------- 作物实时照片（本地 SVG 模拟实拍，按作物配色） ----------
function cropPalette(crop) {
  if (crop === '小麦') return { stem: '#a8872f', leaf: '#c9a227', leaf2: '#d9c86a', ground: '#d9cf8f', soil: '#cbb890' };
  if (crop === '大豆') return { stem: '#4a7a3a', leaf: '#5b9a4a', leaf2: '#7ab46a', ground: '#cfe0bd', soil: '#cbb890' };
  if (crop === '休耕') return { stem: '#a89870', leaf: '#cbb890', leaf2: '#d8c9a8', ground: '#d8c9a8', soil: '#cbb890' };
  return { stem: '#5b8a4a', leaf: '#6aa855', leaf2: '#8cc06e', ground: '#b9d29f', soil: '#cbb890' }; // 玉米
}

function photoSVG(variant, plot, pal, ts) {
  const caption = `${plot.code} · ${variant.label} · ${ts}`;
  const sky = `<circle cx="296" cy="22" r="14" fill="#f6e3a1"/>`;
  const groundBase = `
    <rect width="320" height="180" rx="8" fill="${pal.ground}" />
    <rect width="320" height="130" rx="8" fill="#dce8d4" />
    <path d="M0 90 Q80 70 160 88 T320 84 V130 H0 Z" fill="${pal.ground}" />
    <path d="M0 150 Q160 138 320 150 V180 H0 Z" fill="${pal.soil}" />`;

  if (variant.id === 'panorama') {
    return `
    <svg viewBox="0 0 320 180" width="320" height="180">
      <rect width="320" height="180" rx="8" fill="#cfe0d8" />
      <rect width="320" height="130" rx="8" fill="#dce8d4" />
      ${sky}
      <path d="M0 90 Q80 70 160 88 T320 84 V130 H0 Z" fill="${pal.ground}" />
      <g stroke="${pal.stem}" stroke-width="3" stroke-linecap="round">
        <path d="M30 112 V78 M38 112 V64" />
        <path d="M80 114 V82 M88 114 V70 M96 114 V84" />
        <path d="M140 112 V76 M148 112 V62" />
        <path d="M200 114 V84 M208 114 V72 M216 114 V86" />
        <path d="M270 112 V80 M278 112 V66" />
      </g>
      <g fill="${pal.leaf}">
        <ellipse cx="34" cy="70" rx="12" ry="5" /><ellipse cx="84" cy="62" rx="13" ry="6" />
        <ellipse cx="144" cy="56" rx="13" ry="6" /><ellipse cx="204" cy="64" rx="13" ry="6" />
        <ellipse cx="274" cy="58" rx="12" ry="5" />
      </g>
      <path d="M0 150 Q160 138 320 150 V180 H0 Z" fill="${pal.soil}" />
      <path d="M120 130 L200 130 L170 180 L150 180 Z" fill="#e5dcc3" />
      <text x="14" y="170" font-size="10" fill="#3f5e35">${caption}</text>
    </svg>`;
  }
  if (variant.id === 'canopy') {
    return `
    <svg viewBox="0 0 320 180" width="320" height="180">
      <rect width="320" height="180" rx="8" fill="#cfe0bd" />
      <rect width="320" height="120" rx="8" fill="#dce8d4" />
      ${sky}
      <g stroke="${pal.stem}" stroke-width="3" stroke-linecap="round">
        <path d="M40 110 V72 M48 110 V60" />
        <path d="M100 112 V78 M108 112 V66 M116 112 V80" />
        <path d="M170 110 V70 M178 110 V58" />
        <path d="M230 112 V80 M238 112 V68 M246 112 V84" />
      </g>
      <g fill="${pal.leaf}">
        <ellipse cx="44" cy="64" rx="12" ry="5" /><ellipse cx="112" cy="58" rx="13" ry="6" />
        <ellipse cx="178" cy="52" rx="13" ry="6" /><ellipse cx="242" cy="60" rx="13" ry="6" />
      </g>
      <g fill="${pal.leaf2}">
        <circle cx="60" cy="52" r="7" /><circle cx="130" cy="46" r="8" /><circle cx="196" cy="40" r="8" /><circle cx="258" cy="48" r="7" />
      </g>
      <path d="M0 150 Q160 138 320 150 V180 H0 Z" fill="${pal.soil}" />
      <text x="14" y="170" font-size="10" fill="#3f5e35">${caption}</text>
    </svg>`;
  }
  if (variant.id === 'stem') {
    return `
    <svg viewBox="0 0 320 180" width="320" height="180">
      <rect width="320" height="180" rx="8" fill="${pal.soil}" />
      <rect width="320" height="110" rx="8" fill="#e8e0c8" />
      <path d="M0 110 Q160 96 320 110 V180 H0 Z" fill="${pal.soil}" />
      <g stroke="${pal.stem}" stroke-width="7" stroke-linecap="round">
        <path d="M120 130 V30" /><path d="M190 132 V44" />
      </g>
      <g stroke="${pal.leaf}" stroke-width="3" stroke-linecap="round">
        <path d="M120 70 Q90 60 78 40" /><path d="M120 88 Q150 78 164 58" />
        <path d="M190 86 Q160 76 148 58" /><path d="M190 104 Q220 96 234 78" />
      </g>
      <g fill="${pal.leaf}">
        <ellipse cx="78" cy="38" rx="14" ry="6" transform="rotate(-25 78 38)" />
        <ellipse cx="164" cy="56" rx="14" ry="6" transform="rotate(22 164 56)" />
        <ellipse cx="148" cy="56" rx="14" ry="6" transform="rotate(-22 148 56)" />
        <ellipse cx="234" cy="76" rx="14" ry="6" transform="rotate(20 234 76)" />
      </g>
      <text x="14" y="170" font-size="10" fill="#5c4a2e">${caption}</text>
    </svg>`;
  }
  // leaf 叶片细节
  return `
    <svg viewBox="0 0 320 180" width="320" height="180">
      <rect width="320" height="180" rx="8" fill="#eef2e6" />
      <path d="M160 160 C 100 130, 70 70, 150 18 C 230 70, 220 130, 160 160 Z" fill="${pal.leaf2}" stroke="${pal.leaf}" stroke-width="3" />
      <path d="M160 160 C 140 120, 150 70, 152 22" fill="none" stroke="${pal.stem}" stroke-width="2.5" />
      <g stroke="${pal.stem}" stroke-width="1.6" stroke-linecap="round">
        <path d="M150 60 L110 48 M152 60 L190 52" />
        <path d="M147 90 L105 82 M153 90 L195 86" />
        <path d="M148 120 L112 116 M154 120 L192 118" />
      </g>
      <text x="14" y="170" font-size="10" fill="#3f5e35">${caption}</text>
    </svg>`;
}

async function renderPhotos(plot) {
  const el = document.getElementById('d-photos');
  if (!el) return;

  // 后端模式：照片文件在业务端 /static/photos/，数据库只记录位置（/plots/{code}/photos）
  if (window.__apiReady) {
    try {
      const photos = await API.business.get(`/plots/${plot.code}/photos`);
      if (photos && photos.length) {
        el.innerHTML = photos.map((p) => {
          const src = p.path.startsWith('/') ? (BUSINESS_BASE || '') + p.path : p.path;
          return `
            <div class="photo-item">
              <img src="${src}" alt="${p.label}" loading="lazy" />
              <div class="photo-cap"><b>${p.label}</b><span>${p.takenAt || ''}</span></div>
            </div>`;
        }).join('');
        return;
      }
    } catch (e) { /* 回退本地模拟 */ }
  }

  // 离线回退：内联 SVG 模拟实拍
  const pal = cropPalette(plot.crop);
  const ts = '今日 08:45 · 自动采集';
  const variants = [
    { id: 'canopy', label: '冠层长势' },
    { id: 'stem', label: '茎基部' },
    { id: 'leaf', label: '叶片细节' },
    { id: 'panorama', label: '田间全景' }
  ];
  el.innerHTML = variants.map((v) => `
    <div class="photo-item">
      ${photoSVG(v, plot, pal, ts)}
      <div class="photo-cap"><b>${v.label}</b><span>${plot.ndvi ? 'NDVI ' + plot.ndvi : ''}</span></div>
    </div>
  `).join('');
}

function renderRelatedEvents(events) {
  const el = document.getElementById('d-events');
  document.getElementById('d-events-count').textContent = `共 ${events.length} 起`;
  if (!events.length) {
    el.innerHTML = `<div class="dt-empty">该区块暂无事件</div>`;
    return;
  }
  el.innerHTML = events.slice(0, 5).map((e) => `
    <div class="tl-item" style="padding:9px 4px">
      <div class="tl-rail" style="width:64px">
        <span class="tl-time">${e.timeLabel}</span>
        <span class="tl-dot ${e.level}"></span>
      </div>
      <div class="tl-body">
        <div class="tl-title">
          <span class="badge ${e.type === '异常预警' ? 'badge-orange' : e.type === '农事操作' ? 'badge-emerald' : e.type === 'Agent 动态' ? 'badge-teal' : 'badge-slate'}">${e.type}</span>
          <span style="color:#1e293b;font-weight:600">${e.title}</span>
          <span class="pill ${e.status === '待处理' ? 'pill-todo' : 'pill-done'}">${e.status}</span>
        </div>
        <div class="tl-desc">${e.desc}</div>
      </div>
    </div>
  `).join('');
}

function renderRelatedTasks(tasks) {
  const el = document.getElementById('d-tasks');
  document.getElementById('d-tasks-count').textContent = `共 ${tasks.length} 项`;
  if (!tasks.length) {
    el.innerHTML = `<div class="dt-empty">该区块暂无任务</div>`;
    return;
  }
  el.innerHTML = tasks.slice(0, 5).map((t) => `
    <div class="tl-item" style="padding:9px 4px">
      <div class="tl-rail" style="width:64px">
        <span class="tl-time">${t.timeLabel}</span>
        <span class="tl-dot ${t.statusTab === '已完成' ? 'info' : t.statusTab === '进行中' ? 'warn' : 'critical'}"></span>
      </div>
      <div class="tl-body">
        <div class="tl-title">
          <span style="font-weight:700;color:#1e293b">${t.code}</span>
          <span style="color:#1e293b;font-weight:600">${t.title}</span>
          <span class="pill ${t.statusTab === '已完成' ? 'pill-done' : 'pill-todo'}">${t.statusTab}</span>
        </div>
        <div class="tl-desc">${t.type} · ${t.plannedWindow} · ${t.assignee}</div>
      </div>
    </div>
  `).join('');
}

// ---------- 初始化 / 日期回看 ----------
let plotDay = window.META_MAX || DAY_MAX; // 跟随数据端最新数据日

async function loadPlotDetail() {
  const code = getPlotCode();
  if (!code) {
    document.getElementById('d-hero-code').textContent = '未指定区块';
    document.getElementById('d-sub').textContent = '请从地块总览或作物状态页点击进入。';
    return;
  }

  // 主数据：后端优先（?day= 按日期回看快照）/ 本地回退
  let plot = null;
  if (window.__apiReady) {
    try {
      plot = await API.business.get(`/plots/${code}?day=${plotDay}`);
    } catch (e) { /* 未找到时回退本地 */ }
  }
  if (!plot) {
    plot = state.plots.find((p) => p.code === code);
  }
  if (!plot) {
    document.getElementById('d-hero-code').textContent = code;
    document.getElementById('d-sub').textContent = '未找到该区块（可能已删除）。';
    return;
  }

  renderHero(plot);
  renderStats(plot);
  await renderPhotos(plot);
  renderTrendChart();

  // 相关数据：后端按区块 + 日期过滤 / 本地回退
  if (window.__apiReady) {
    try {
      const [records, events, tasks] = await Promise.all([
        API.business.get(`/crop/records?plot=${code}&day=${plotDay}`),
        API.business.get(`/events?plot=${code}&day=${plotDay}`),
        API.business.get(`/tasks?plot=${code}&day=${plotDay}`)
      ]);
      renderRecords(records || []);
      renderRelatedEvents(events || []);
      renderRelatedTasks(tasks || []);
    } catch (e) {
      renderRecords([]);
      renderRelatedEvents([]);
      renderRelatedTasks([]);
    }
  } else {
    renderRecords(MONITOR_RECORDS.filter((r) => r.plotCode === code));
    renderRelatedEvents(getEvents().filter((e) => e.plotCode === code));
    renderRelatedTasks(getTasks().filter((t) => t.plotCode === code));
  }
}

onDataReady(() => loadPlotDetail());

// 日期筛选：回看该区块历史数据
initDayPicker('d-day', async (day) => {
  plotDay = day;
  await loadPlotDetail();
  showToast(`已回看 ${plotDay} 的区块数据`);
});
