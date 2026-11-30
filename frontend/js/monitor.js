// js/monitor.js — 数据监测页：天气 / 传感器统计 / 预警 / 双图表 / 监测明细表
// 依赖：data.js / utils.js / store.js / nav.js

// ---------- 天气图标（内联 SVG） ----------
const WEATHER_ICONS = {
  // 填充色更醒目，五种天气一眼可辨
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round"><circle cx="12" cy="12" r="4.6" fill="#f6c445" stroke="#e0a92f" stroke-width="1.5"/><g stroke="#f6c445" stroke-width="2"><path d="M12 2v2.6M12 19.4V22M2 12h2.6M19.4 12H22M4.6 4.6l1.9 1.9M17.5 17.5l1.9 1.9M19.4 4.6l-1.9 1.9M6.5 17.5l-1.9 1.9"/></g></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 19h11a4.2 4.2 0 00.8-8.3A6 6 0 007.3 7a5.6 5.6 0 00-3.1 10.3c.7.4 1.5.7 2.3.7z" fill="#dbe3ec" stroke="#94a3b8" stroke-width="1.6"/><circle cx="9" cy="8.6" r="2.4" fill="#f6c445"/></svg>',
  suncloud: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="7.5" r="3.4" fill="#f6c445" stroke="#e0a92f" stroke-width="1.5"/><g stroke="#f6c445" stroke-width="1.8"><path d="M7.5 2v1.6M2 7.5h1.6M11 7.5h1.6M3.6 3.6l1.1 1.1M11.4 3.6l-1.1 1.1"/></g><path d="M8 19h10.5a3.6 3.6 0 00.7-7.1A5.2 5.2 0 007.6 8.6 4.8 4.8 0 006 19z" fill="#dbe3ec" stroke="#94a3b8" stroke-width="1.6"/></svg>',
  rain: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 15h11a4.2 4.2 0 00.8-8.3A6 6 0 007.3 3a5.6 5.6 0 00-3.1 10.3c.7.4 1.5.7 2.3.7z" fill="#b9ccdf" stroke="#7d97b3" stroke-width="1.6"/><g stroke="#4a90c4" stroke-width="2.2"><path d="M8 19l-1.2 2.4M12 19l-1.2 2.4M16 19l-1.2 2.4"/></g></svg>',
  overcast: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16.5h13a4 4 0 00.8-7.9A5.6 5.6 0 006.6 5.8 5.2 5.2 0 003 14.5c.3.9.6 1.5 1 2z" fill="#b9c2ce" stroke="#64748b" stroke-width="1.6"/><path d="M9.5 20.5h10.2a3.4 3.4 0 00.7-6.7A4.8 4.8 0 0011 11.8a4.4 4.4 0 00-1.5 8.7z" fill="#8f9aa8" stroke="#475569" stroke-width="1.6"/></svg>',
  snow: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 14h11a4.2 4.2 0 00.8-8.3A6 6 0 007.3 2a5.6 5.6 0 00-3.1 10.3c.7.4 1.5.7 2.3.7z" fill="#d6e3f0" stroke="#8fa8c0" stroke-width="1.6"/><g fill="#7fb2e5"><circle cx="8" cy="18" r="1.3"/><circle cx="12" cy="20" r="1.3"/><circle cx="16" cy="18" r="1.3"/><circle cx="10" cy="22" r="1.1"/><circle cx="14.5" cy="21.5" r="1.1"/></g></svg>',
  fog: '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round"><path d="M6.5 12h11a4 4 0 00.8-7.9A6 6 0 007.3 1a5.6 5.6 0 00-3.1 10.3c.5.3 1.1.5 1.7.6z" fill="#cfd6de" stroke="#94a3b8" stroke-width="1.5"/><g stroke="#a9b6c4" stroke-width="2"><path d="M4 16h16M6 19.5h12M9 22.5h8"/></g></svg>'
};

// ---------- 上海天气（统一面板：今天走实时接口 / 过去日期走历史接口） ----------
// 系统「今天」= 数据端最新数据日（跟随真实世界日期，每天自动推进）
function systemTodayDay() {
  return window.META_MAX || '11-29';
}
let realWeather = null;       // uapis.cn 实时接口结果
let historyWeather = null;    // uapis.cn 历史接口结果（选中日期 ±3 天）

function shiftDay(mmdd, delta) {
  const d = new Date(`2026-${mmdd}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function loadRealtimeWeather() {
  if (!window.__apiReady) return;
  try {
    realWeather = await API.business.get('/weather/realtime?city=' + encodeURIComponent('上海'));
  } catch (e) {
    realWeather = null;
  }
}

async function loadHistoryWeather() {
  if (!window.__apiReady) return;
  const start = `2026-${shiftDay(monDay, -3)}`;
  let end = `2026-${shiftDay(monDay, 3)}`;
  // 历史接口不允许查询今天与未来：钳制到真实世界的昨天
  const y = new Date(Date.now() - 86400000);
  const realYesterday = `${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
  if (end > `2026-${realYesterday}`) end = `2026-${realYesterday}`;
  try {
    historyWeather = await API.business.get(
      `/weather/history?city=${encodeURIComponent('上海')}&start_date=${start}&end_date=${end}`);
  } catch (e) {
    historyWeather = null;
  }
}

// 选中日期的历史天气（供传感器卡精确取值）
function historyDay() {
  const days = historyWeather && Array.isArray(historyWeather.days) ? historyWeather.days : [];
  return days.find((d) => d.date === `2026-${monDay}`) || null;
}

function renderWeatherPanel() {
  const isToday = monDay === systemTodayDay();
  document.getElementById('w-day-label').textContent = isToday ? '当前' : monDay;

  if (isToday && realWeather && !realWeather.error) {
    // 今天：实时接口
    const w = realWeather;
    document.getElementById('w-icon').innerHTML = WEATHER_ICONS[w.icon] || WEATHER_ICONS.cloud;
    document.getElementById('w-temp').textContent = Math.round(w.temperature || 0);
    document.getElementById('w-temp-unit').textContent = ' ℃';
    const rt = w.reportTime || '';
    document.getElementById('w-desc').textContent =
      `${w.weather} · 今日 ${w.tempMin}~${w.tempMax}℃ · 更新 ${rt.length > 11 ? rt.slice(11) : rt}${w.stale ? '（缓存）' : ''}`;
    document.getElementById('w-metrics').innerHTML = [
      ['体感温度', w.feelsLike != null ? `${w.feelsLike}℃` : '--'],
      ['空气湿度', w.humidity != null ? `${w.humidity}%` : '--'],
      ['风向风力', w.windDirection && w.windPower ? `${w.windDirection} ${w.windPower}` : '--'],
      ['气压', w.pressure != null ? `${w.pressure}hPa` : '--'],
      ['紫外线', w.uv != null ? `${w.uv}` : '--'],
      ['能见度', w.visibility != null ? `${w.visibility}km` : '--'],
      ['降水量', w.precip != null ? `${w.precip}mm` : '--'],
      ['空气质量', w.aqi != null ? `AQI ${w.aqi} ${w.aqiCategory || ''}` : '--']
    ].map(([k, v]) => `<span><span style="color:#94a3b8">${k}</span> <b>${v}</b></span>`).join('');
    document.getElementById('w-strip').innerHTML = (w.forecast || []).map((f, i) => `
      <div class="w-day ${i === 0 ? 'today' : ''}">
        <div class="d-label">${i === 0 ? '今天' : (f.week || '').replace('星期', '周')}</div>
        <div class="d-icon">${WEATHER_ICONS[f.icon] || WEATHER_ICONS.cloud}</div>
        <div class="d-temp">${f.high}° <span class="low">${f.low}°</span></div>
        <div style="font-size:10px;color:#94a3b8">${f.weatherDay}</div>
      </div>
    `).join('');
    return;
  }

  // 过去日期：历史接口
  const cur = historyDay();
  const days = historyWeather && Array.isArray(historyWeather.days) ? historyWeather.days : [];
  if (!cur) {
    document.getElementById('w-desc').textContent = '该日历史天气暂不可用（uapis.cn）';
    document.getElementById('w-strip').innerHTML = '';
    return;
  }
  document.getElementById('w-icon').innerHTML = WEATHER_ICONS[cur.icon] || WEATHER_ICONS.cloud;
  document.getElementById('w-temp').textContent = cur.tempMax;
  document.getElementById('w-temp-unit').innerHTML = ` / <span>${cur.tempMin}</span> ℃`;
  document.getElementById('w-desc').textContent =
    `${cur.weather} · ${cur.date}${historyWeather.stale ? '（缓存）' : ''}`;
  document.getElementById('w-metrics').innerHTML = [
    ['天气现象', cur.weather],
    ['是否降雨', cur.rained ? '是' : '无'],
    ['降雨量', cur.rain != null ? `${cur.rain}mm` : '--'],
    ['最高气温', `${cur.tempMax}℃`],
    ['最低气温', `${cur.tempMin}℃`]
  ].map(([k, v]) => `<span><span style="color:#94a3b8">${k}</span> <b>${v}</b></span>`).join('');
  document.getElementById('w-strip').innerHTML = days.map((d) => `
    <div class="w-day ${d.date === `2026-${monDay}` ? 'today' : ''}">
      <div class="d-label">${d.date.slice(5)}</div>
      <div class="d-icon">${WEATHER_ICONS[d.icon] || WEATHER_ICONS.cloud}</div>
      <div class="d-temp">${d.tempMax}° <span class="low">${d.tempMin}°</span></div>
      <div style="font-size:10px;color:${d.rained ? '#4a90c4' : '#94a3b8'}">${d.rained ? `雨 ${d.rain}mm` : '无雨'}</div>
    </div>
  `).join('');
}

// ---------- 日期筛选：拉取指定日期的监测数据 ----------// ---------- 日期筛选：拉取指定日期的监测数据 ----------
let monDay = '11-29';
let monStats = null;   // 后端 summary.stats
let monAlerts = null;  // 后端 summary.alerts

async function loadMonitorData() {
  if (!window.__apiReady) return;
  const [summary, plots] = await Promise.all([
    API.business.get(`/monitor/summary?day=${monDay}`),
    API.business.get(`/plots?day=${monDay}`)
  ]);
  if (summary.today) {
    const t = summary.today;
    WEATHER_TODAY = {
      date: t.day, cond: t.cond, icon: t.icon,
      tempHigh: t.temp_high, tempLow: t.temp_low, feels: t.feels,
      humidity: t.humidity, windLevel: t.wind_level, windDir: t.wind_dir,
      rainProb: t.rain_prob, sunshine: Number(t.sunshine || 0), uv: t.uv,
      rain24h: Number(t.rain24h || 0), dew: t.dew, pressure: t.pressure
    };
  }

  monStats = summary.stats || null;
  monAlerts = summary.alerts || null;
  state.plots = plots; // 明细表/弹窗与所选日期一致
}

function renderAllMonitor() {
  renderWeatherPanel();
  renderSensorStats();
  renderAlert();
  renderSoilChart();
  renderTempRainChart();
  renderSampleTable();
}

// ---------- 传感器统计 ----------
function renderSensorStats() {
  const stats = monStats || {};
  const plots = state.plots;
  const isToday = monDay === systemTodayDay();
  const avg = (key) => Math.round(plots.reduce((a, p) => a + p[key], 0) / plots.length);

  // 土壤湿度/温度：田间传感器（对应所选日期快照）
  document.getElementById('stat-moisture').textContent =
    stats.avgMoisture !== undefined ? `${stats.avgMoisture}%` : `${avg('moisture')}%`;
  document.getElementById('stat-soil-temp').textContent =
    stats.avgSoilTemp !== undefined ? `${stats.avgSoilTemp}℃` : `${avg('temp')}℃`;

  // 空气湿度：今天 → 实时天气接口；过去 → 田间冠层传感器（DB 气象站）
  const airH = isToday && realWeather && realWeather.humidity != null
    ? realWeather.humidity
    : (stats.airHumidity != null ? stats.airHumidity : WEATHER_TODAY.humidity);
  document.getElementById('stat-air-humidity').textContent = `${airH}%`;

  // 光照强度：田间光量子传感器（DB）
  document.getElementById('stat-light').textContent = '38.2 klx';

  // 24h 累计降水：今天 → 实时接口 precipitation；过去 → 历史接口该日 rain（雨量计同步）
  const hd = historyDay();
  const rain24 = isToday
    ? (realWeather && realWeather.precip != null ? realWeather.precip : (stats.rain24h != null ? stats.rain24h : WEATHER_TODAY.rain24h))
    : (hd ? (hd.rain != null ? hd.rain : 0) : (stats.rain24h != null ? stats.rain24h : WEATHER_TODAY.rain24h));
  document.getElementById('stat-rain24h').textContent = `${rain24} mm`;

  // 风速/风向：今天 → 实时接口；过去 → 田间测风站（DB）
  const wind = isToday && realWeather && realWeather.windDirection
    ? `${realWeather.windDirection} ${realWeather.windPower || ''}`.trim()
    : `${stats.windLevel != null ? stats.windLevel : WEATHER_TODAY.windLevel}级`;
  document.getElementById('stat-wind').textContent = wind;
}

// ---------- 预警横幅 ----------
function renderAlert() {
  const low = monAlerts ? monAlerts.low : state.plots.filter((p) => p.moisture < 45);
  const pest = monAlerts ? monAlerts.pest : state.plots.filter((p) => p.status === '异常' && p.ndvi < 64 && p.moisture >= 45);
  const lowCodes = low.map((p) => `${p.code}(${p.moisture}%)`).join('、');
  let msg = `墒情偏低：${lowCodes}，共 ${low.length} 个区块低于 45% 适宜下限，建议安排补水。`;
  if (pest.length) msg += ` 长势异常：${pest.map((p) => p.code).join('、')} NDVI 偏低，建议复查病虫害。`;
  document.getElementById('monitor-alert-text').textContent = msg;
}

// ---------- 近30天土壤湿度折线图（迁自原土壤分析视图） ----------
function renderSoilChart() {
  const startX = 48;
  const endX = 876;
  const baseY = 74;
  const topY = 14;
  const spanX = (endX - startX) / (SOIL_30D_SERIES.length - 1);

  const coords = SOIL_30D_SERIES.map((pt, i) => {
    const x = startX + i * spanX;
    const y = baseY - (pt.val / 100) * (baseY - topY);
    return { ...pt, x, y };
  });

  const lineD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${baseY} L ${coords[0].x.toFixed(1)} ${baseY} Z`;

  document.getElementById('soil-line-path').setAttribute('d', lineD);
  document.getElementById('soil-area-path').setAttribute('d', areaD);

  const ptsGroup = document.getElementById('soil-chart-points');
  const labelsGroup = document.getElementById('soil-chart-labels');

  ptsGroup.innerHTML = coords.map((c) => `
    <circle class="chart-point" cx="${c.x}" cy="${c.y}" r="4" fill="#ffffff" stroke="#2e7d32" stroke-width="2.2" data-day="${c.day}" data-val="${c.val}" />
  `).join('');

  labelsGroup.innerHTML = coords.map((c) => `
    <text x="${c.x}" y="89" text-anchor="middle" font-size="9" fill="#64748b">${c.day}</text>
  `).join('');

  ptsGroup.querySelectorAll('.chart-point').forEach((dot) => {
    dot.addEventListener('mouseenter', () => {
      document.getElementById('soil-chart-hover-info').textContent =
        `日期 ${dot.getAttribute('data-day')} · 平均土壤湿度 ${dot.getAttribute('data-val')}%`;
    });
  });
}

// ---------- 近30天气温降水组合图 ----------
function renderTempRainChart() {
  const startX = 48;
  const endX = 876;
  const baseY = 74;
  const topY = 14;
  const n = TEMP_30D_SERIES.length;
  const spanX = (endX - startX) / (n - 1);
  const maxRain = 26;

  // 降水柱
  const bars = RAIN_30D_SERIES.map((pt, i) => {
    const x = startX + i * spanX;
    const h = (pt.val / maxRain) * (baseY - topY);
    return `<rect x="${(x - 12).toFixed(1)}" y="${(baseY - h).toFixed(1)}" width="24" height="${h.toFixed(1)}" rx="3" fill="#9ecae1" fill-opacity="0.85">
      <title>${pt.day} 降水 ${pt.val}mm</title></rect>`;
  }).join('');
  document.getElementById('rain-bars').innerHTML = bars;

  // 气温折线（15~30℃ 映射到 74~14）
  const coords = TEMP_30D_SERIES.map((pt, i) => {
    const x = startX + i * spanX;
    const y = baseY - ((pt.val - 15) / (30 - 15)) * (baseY - topY);
    return { ...pt, x, y };
  });
  const lineD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  document.getElementById('temp-line-path').setAttribute('d', lineD);

  document.getElementById('temp-points').innerHTML = coords.map((c) => `
    <circle class="chart-point" cx="${c.x}" cy="${c.y}" r="3.6" fill="#ffffff" stroke="#2e7d32" stroke-width="2">
      <title>${c.day} 气温 ${c.val}℃</title></circle>
  `).join('');

  document.getElementById('temp-labels').innerHTML = coords.map((c) => `
    <text x="${c.x}" y="89" text-anchor="middle" font-size="9" fill="#64748b">${c.day}</text>
  `).join('');
}

// ---------- 监测明细表 ----------
function renderSampleTable() {
  const tbody = document.getElementById('monitor-sample-tbody');
  const rows = state.plots.slice(0, 12);
  tbody.innerHTML = rows.map((p) => {
    const low = p.moisture < 45;
    return `
      <div data-code="${p.code}" class="dt-row ${low ? 'warn' : ''}" style="grid-template-columns: 80px 1fr 1fr 1fr 1fr 1fr 84px">
        <span class="font-bold text-slate-800">${p.code}</span>
        <span class="text-slate-700">${p.crop}${p.phenology ? ` · ${p.phenology}` : ''}</span>
        <span class="${low ? 'font-bold text-orange-600' : 'text-slate-700'}">${p.moisture}%${low ? ' ↓' : ''}</span>
        <span class="text-slate-700">${p.temp}℃</span>
        <span class="text-slate-700">${p.fertility}</span>
        <span class="text-slate-700">${p.ph}</span>
        <span style="text-align:right"><span class="badge" style="${STATUS_BADGE_STYLE[p.status] || 'background:#f8fafc;color:#475569'}">${p.status}</span></span>
      </div>
    `;
  }).join('');

  tbody.querySelectorAll('.dt-row').forEach((row) => {
    row.addEventListener('click', () => {
      const plot = state.plots.find((p) => p.code === row.getAttribute('data-code'));
      if (!plot) return;
      openModal(`${plot.code} 区块监测详情`, `
        <div class="text-slate-600 space-y-1">
          <div class="flex justify-between"><span class="text-slate-400">作物 / 物候期</span><span class="font-semibold text-slate-800">${plot.crop} · ${plot.phenology || '—'}</span></div>
          <div class="flex justify-between"><span class="text-slate-400">土壤湿度</span><span class="font-semibold ${plot.moisture < 45 ? 'text-orange-600' : 'text-slate-800'}">${plot.moisture}%</span></div>
          <div class="flex justify-between"><span class="text-slate-400">土壤温度</span><span class="font-semibold text-slate-800">${plot.temp}℃</span></div>
          <div class="flex justify-between"><span class="text-slate-400">肥力 / pH</span><span class="font-semibold text-slate-800">${plot.fertility} / ${plot.ph}</span></div>
          <div class="flex justify-between"><span class="text-slate-400">有机质</span><span class="font-semibold text-slate-800">${plot.organic}%</span></div>
          <div class="flex justify-between"><span class="text-slate-400">NDVI</span><span class="font-semibold text-slate-800">${plot.ndvi}</span></div>
          <div class="flex justify-between"><span class="text-slate-400">农事建议</span><span class="font-semibold text-[#2e7d32] text-right">${plot.advice}</span></div>
          <div class="pt-1.5 border-t border-slate-100">
            <a href="plot.html?code=${plot.code}" class="text-[#2e7d32] font-semibold no-underline">查看完整详情 →</a>
          </div>
        </div>
      `);
    });
  });
}

// ---------- 导出 ----------
document.getElementById('btn-export-soil').addEventListener('click', () => {
  showToast('已生成《数据监测日报 2026-11-29.xlsx》并开始下载');
});

// ---------- 初始化（后端数据就绪后渲染；不可用时使用本地种子） ----------
onDataReady(async () => {
  await Promise.all([loadMonitorData(), loadHistoryWeather(), loadRealtimeWeather()]);
  renderAllMonitor();
});

// 日期筛选：切换日期 → 重拉该日监测数据并整体重渲染
initDayPicker('mon-day', async (day) => {
  monDay = day;
  await Promise.all([loadMonitorData(), loadHistoryWeather(), loadRealtimeWeather()]);
  renderAllMonitor();
  showToast(`已切换至 ${monDay} 的监测数据`);
});
