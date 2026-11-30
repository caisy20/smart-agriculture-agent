// js/crop.js — 作物状态页：统计 / 物候期 / NDVI 分布 / 单产对比 / 产量明细 / 单块模型 / 长势记录
// 依赖：data.js / utils.js / store.js / nav.js

// ---------- 日期筛选：按日期回看作物状态（统计/物候/NDVI/长势记录） ----------
let cropDay = '11-29';
let cropSummary = null; // 后端 /crop/summary?day 的结果

async function loadCropData() {
  if (!window.__apiReady) return;
  const [summary, records] = await Promise.all([
    API.business.get(`/crop/summary?day=${cropDay}`),
    API.business.get(`/crop/records?day=${cropDay}`)
  ]);
  cropSummary = summary;
  if (Array.isArray(records)) {
    MONITOR_RECORDS = records.map((r) => ({
      time: `${r.day} ${r.time}`, plotCode: r.plotCode, type: r.type, note: r.note
    }));
  }
}

function renderAllCrop() {
  renderStats();
  renderPhenology();
  renderNdviChart();
  renderCropBars();
  selectCropPlot(cropSelectedCode);
  renderRecords();
}

// ---------- 统计卡 ----------
function renderStats() {
  const plots = state.plots;
  const active = plots.filter((p) => p.yieldPerMu > 0);
  const s = cropSummary || {};
  const avgNdvi = s.avgNdvi !== undefined ? s.avgNdvi : Math.round(plots.reduce((a, p) => a + p.ndvi, 0) / plots.length);
  const healthRate = s.healthRate !== undefined ? s.healthRate : Math.round(plots.filter((p) => p.status === '健康').length / plots.length * 100);
  const anomaly = s.anomalyCount !== undefined ? s.anomalyCount : plots.filter((p) => p.status === '异常').length;
  const totalTons = plots.reduce((a, p) => a + (p.yieldPerMu * p.area) / 2000, 0);
  const avgMu = active.length ? Math.round(active.reduce((a, p) => a + p.yieldPerMu, 0) / active.length) : 0;

  document.getElementById('stat-ndvi').textContent = String(avgNdvi);
  document.getElementById('stat-health-rate').textContent = `${healthRate}%`;
  document.getElementById('stat-anomaly').textContent = `${anomaly} 块`;
  document.getElementById('stat-total').textContent = `${totalTons.toFixed(1)} 吨`;
  document.getElementById('stat-avg-mu').textContent = `${avgMu} 斤/亩`;
}

// ---------- 物候期分布 ----------
function renderPhenology() {
  let stages;
  if (cropSummary && Array.isArray(cropSummary.phenologyDist)) {
    stages = cropSummary.phenologyDist;
  } else {
    stages = [];
    state.plots.forEach((p) => {
      const key = p.phenology || '休耕';
      const found = stages.find((s) => s.key === key);
      if (found) found.count++;
      else stages.push({ key, count: 1 });
    });
  }
  const max = Math.max(...stages.map((s) => s.count), 1);
  document.getElementById('pheno-list').innerHTML = stages.map((s) => `
    <div class="pheno-row">
      <span class="pheno-label">${s.key}</span>
      <span class="pheno-track"><span class="pheno-fill" style="width:${(s.count / max) * 100}%;${s.key === '休耕' ? 'background:#9ac7c4' : ''}"></span></span>
      <span class="pheno-count">${s.count} 块</span>
    </div>
  `).join('');
}

// ---------- NDVI 区间分布（SVG 柱状图） ----------
function renderNdviChart() {
  let bins;
  if (cropSummary && Array.isArray(cropSummary.ndviBins)) {
    bins = cropSummary.ndviBins;
  } else {
    const plots = state.plots;
    bins = [
      { label: '弱 <55', color: '#9ac7c4', count: plots.filter((p) => p.ndvi < 55).length },
      { label: '偏弱 55-67', color: '#e8df63', count: plots.filter((p) => p.ndvi >= 55 && p.ndvi < 68).length },
      { label: '正常 68-77', color: '#78be66', count: plots.filter((p) => p.ndvi >= 68 && p.ndvi < 78).length },
      { label: '优 ≥78', color: '#2e7d32', count: plots.filter((p) => p.ndvi >= 78).length }
    ];
  }
  const svg = document.getElementById('ndvi-chart-svg');
  const W = 640;
  const H = 150;
  const baseY = 118;
  const topY = 22;
  const max = Math.max(...bins.map((b) => b.count), 1);
  const bw = 72;
  const gap = (W - 80 - bw * bins.length) / (bins.length - 1);

  svg.innerHTML = bins.map((b, i) => {
    const x = 40 + i * (bw + gap);
    const h = (b.count / max) * (baseY - topY);
    return `
      <rect x="${x}" y="${baseY - h}" width="${bw}" height="${h}" rx="8" fill="${b.color}" fill-opacity="0.9">
        <title>${b.label}：${b.count} 块</title>
      </rect>
      <text x="${x + bw / 2}" y="${baseY - h - 6}" text-anchor="middle" font-size="13" font-weight="700" fill="#1e293b">${b.count}</text>
      <text x="${x + bw / 2}" y="${baseY + 16}" text-anchor="middle" font-size="11" fill="#64748b">${b.label}</text>
    `;
  }).join('');
}

// ---------- 作物单产对比（横向条形） ----------
function renderCropBars() {
  const crops = [
    { name: '小麦', color: '#e8df63', avg: null },
    { name: '玉米', color: '#2e7d32', avg: null },
    { name: '大豆', color: '#57a85d', avg: null }
  ];
  crops.forEach((c) => {
    const list = state.plots.filter((p) => p.crop === c.name && p.yieldPerMu > 0);
    c.avg = list.length ? Math.round(list.reduce((a, p) => a + p.yieldPerMu, 0) / list.length) : 0;
  });
  const max = Math.max(...crops.map((c) => c.avg), 1);

  document.getElementById('crop-yield-bars').innerHTML = crops.map((c) => `
    <div class="pheno-row" style="margin-top:10px">
      <span class="pheno-label" style="width:44px">${c.name}</span>
      <span class="pheno-track" style="height:14px">
        <span class="pheno-fill" style="width:${(c.avg / max) * 100}%;background:${c.color};height:14px"></span>
      </span>
      <span class="pheno-count" style="width:auto;font-weight:700;color:#1e293b">${c.avg} 斤/亩</span>
    </div>
  `).join('');
}

// ---------- 单块产量模型（选中地块详情） ----------
let cropSelectedCode = 'A-02';

function selectCropPlot(code) {
  const plot = state.plots.find((p) => p.code === code);
  if (!plot) return;
  cropSelectedCode = code;

  document.getElementById('model-code').textContent = plot.code;
  document.getElementById('model-crop').textContent = plot.crop;
  document.getElementById('model-phenology').textContent = plot.phenology || '—';
  document.getElementById('model-mu').textContent = `${plot.yieldPerMu} 斤/亩`;
  document.getElementById('model-total').textContent = `${((plot.yieldPerMu * plot.area) / 2000).toFixed(2)} 吨`;
  document.getElementById('model-harvest').textContent = plot.harvestDate;

  const statusEl = document.getElementById('model-status');
  statusEl.textContent = plot.status;
  statusEl.style.cssText = STATUS_BADGE_STYLE[plot.status] || 'background:#f8fafc;color:#475569';

  // 模型卡 → 详情页链接
  const detailLink = document.getElementById('model-detail-link');
  if (detailLink) detailLink.href = `plot.html?code=${plot.code}`;

  renderYieldList();
}

// ---------- 区块产量明细 ----------
function renderYieldList() {
  const listEl = document.getElementById('yield-plot-list');
  const sorted = [...state.plots].sort((a, b) => b.yieldPerMu - a.yieldPerMu).slice(0, 12);

  listEl.innerHTML = sorted.map((p) => {
    const isSel = p.code === cropSelectedCode;
    return `
      <div data-code="${p.code}" class="dt-row ${isSel ? 'sel' : ''}" style="grid-template-columns: 80px 1fr 1fr 100px">
        <span class="font-bold text-slate-800">${p.code}</span>
        <span class="text-slate-700">${p.crop} · ${p.area}亩</span>
        <span><span class="badge" style="${STATUS_BADGE_STYLE[p.status] || 'background:#f8fafc;color:#475569'}">${p.status}</span></span>
        <span class="text-[#2e7d32] font-bold" style="text-align:right">${p.yieldPerMu} 斤/亩</span>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.dt-row').forEach((row) => {
    // 行点击 → 同步模型卡后跳转该区块详情页
    row.addEventListener('click', () => {
      const code = row.getAttribute('data-code');
      selectCropPlot(code);
      window.location.href = `plot.html?code=${code}`;
    });
  });
}

// ---------- 近期长势记录 ----------
function renderRecords() {
  document.getElementById('records-list').innerHTML = MONITOR_RECORDS.map((r) => `
    <div class="tl-item" style="padding:9px 4px">
      <div class="tl-rail" style="width:64px">
        <span class="tl-time">${r.time.split(' ')[1]}</span>
        <span class="tl-dot info"></span>
      </div>
      <div class="tl-body">
        <div class="tl-title">
          <span class="badge badge-emerald">${r.type}</span>
          <span style="font-weight:700;color:#1e293b">${r.plotCode}</span>
          <span style="font-size:10px;color:#94a3b8">${r.time.split(' ')[0]}</span>
        </div>
        <div class="tl-desc" style="-webkit-line-clamp:unset">${r.note}</div>
      </div>
    </div>
  `).join('');
}

// ---------- 初始化（后端数据就绪后渲染；不可用时使用本地种子） ----------
onDataReady(async () => {
  await loadCropData();
  renderAllCrop();
});

// 日期筛选：切换日期 → 回看该日作物状态
initDayPicker('crop-day', async (day) => {
  cropDay = day;
  await loadCropData();
  renderAllCrop();
  showToast(`已切换至 ${cropDay} 的作物状态`);
});
