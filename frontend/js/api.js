// js/api.js — 后端 API 客户端与远程数据引导
// 业务端 http://127.0.0.1:8000（若前端由业务端托管则同源 /api）；Agent 端 http://127.0.0.1:8001。
// 后端不可用时自动回退本地种子数据（双击 HTML 仍可演示）。

const BUSINESS_BASE =
  location.port === "8000" && (location.hostname === "127.0.0.1" || location.hostname === "localhost")
    ? "" : "http://127.0.0.1:8000";
const AGENT_BASE = "http://127.0.0.1:8001";

async function apiFetch(url, method, body) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store" // 禁止浏览器缓存 API 响应（能力策略/对话历史必须实时）
  });
  if (!res.ok) {
    let detail = "";
    try { detail = JSON.stringify(await res.json()); } catch (e) { /* 忽略 */ }
    throw new Error(`HTTP ${res.status} ${detail}`);
  }
  return res.json();
}

const API = {
  business: {
    get: (p) => apiFetch(`${BUSINESS_BASE}/api${p}`, "GET"),
    post: (p, b) => apiFetch(`${BUSINESS_BASE}/api${p}`, "POST", b),
    patch: (p, b) => apiFetch(`${BUSINESS_BASE}/api${p}`, "PATCH", b)
  },
  agent: {
    get: (p) => apiFetch(`${AGENT_BASE}/api/agent${p}`, "GET"),
    post: (p, b) => apiFetch(`${AGENT_BASE}/api/agent${p}`, "POST", b),
    put: (p, b) => apiFetch(`${AGENT_BASE}/api/agent${p}`, "PUT", b),
    del: (p) => apiFetch(`${AGENT_BASE}/api/agent${p}`, "DELETE")
  }
};

// 业务端是否可用（决定页面数据源与写操作通道）
window.__apiReady = false;

const readyHooks = [];
function onDataReady(fn) {
  if (window.__dataReady) fn();
  else readyHooks.push(fn);
}

// 同步后端任务/事件到本地缓存（供 store.js 使用）
async function syncRemoteStore() {
  try {
    const [tasks, events] = await Promise.all([
      API.business.get("/tasks"),
      API.business.get("/events")
    ]);
    replaceStoreCache({ tasks, events });
  } catch (e) { /* 保持本地缓存 */ }
  try {
    const chats = await API.agent.get("/chats");
    if (Array.isArray(chats) && chats.length) {
      replaceStoreCache({
        chats: chats.map((r) => ({ role: r.role, ...(r.content || {}) }))
      });
    }
  } catch (e) { /* Agent 端不可用 */ }
}

// 页面数据引导：后端可用 → 覆盖本地种子；不可用 → 保持本地
async function bootstrapRemoteData() {
  try {
    const plots = await API.business.get("/plots");
    if (Array.isArray(plots) && plots.length) {
      state.plots = plots;
      window.__apiReady = true;
    }
  } catch (e) { /* 后端不可用，使用本地数据 */ }

  if (window.__apiReady) {
    try {
      const [monitor, series, records] = await Promise.all([
        API.business.get("/monitor/summary"),
        API.business.get("/monitor/series"),
        API.business.get("/crop/records")
      ]);
      if (monitor && monitor.today) {
        const t = monitor.today;
        WEATHER_TODAY = {
          date: t.day, cond: t.cond, icon: t.icon,
          tempHigh: t.temp_high, tempLow: t.temp_low, feels: t.feels,
          humidity: t.humidity, windLevel: t.wind_level, windDir: t.wind_dir,
          rainProb: t.rain_prob, sunshine: Number(t.sunshine || 0), uv: t.uv,
          rain24h: Number(t.rain24h || 0), dew: t.dew, pressure: t.pressure
        };
      }
      if (monitor && Array.isArray(monitor.week)) {
        WEATHER_7D = monitor.week.map((w) => ({
          day: w.day, cond: w.cond, icon: w.icon, high: w.temp_high, low: w.temp_low
        }));
      }
      if (series && Array.isArray(series.soil)) {
        SOIL_30D_SERIES = series.soil;
        TEMP_30D_SERIES = series.temp;
        RAIN_30D_SERIES = series.rain;
      }
      if (Array.isArray(records)) {
        MONITOR_RECORDS = records.map((r) => ({
          time: `${r.day} ${r.time}`, plotCode: r.plotCode, type: r.type, note: r.note
        }));
      }
    } catch (e) { /* 部分数据回退本地 */ }

    // 可用数据日清单：日期选择器 min/max 动态跟随数据库
    try {
      const meta = await API.business.get('/meta/days');
      if (meta && Array.isArray(meta.days) && meta.days.length) {
        const full = (mmdd) => `2026-${mmdd}`;
        window.META_MAX = meta.max; // 数据端最新数据日 = 系统「今天」
        document.querySelectorAll('.day-input').forEach((el) => {
          el.min = full(meta.min);
          el.max = full(meta.max);
          // 默认跟随最新数据日（日期跟随真实世界，明天自动推进）
          if (el.value > el.max) el.value = el.max;
        });
      }
    } catch (e) { /* 保持默认区间 */ }

    await syncRemoteStore();
  }

  window.__dataReady = true;
  readyHooks.forEach((fn) => fn());
  readyHooks.length = 0;
}

bootstrapRemoteData();

// ---------- 日期筛选公共工具（历史数据区间 2026-10-31 .. 2026-11-29） ----------
const DAY_MIN = '2026-10-31';
const DAY_MAX = '2026-11-29';

function initDayPicker(id, onChange) {
  const el = document.getElementById(id);
  if (!el) return;
  // 输入框为 YYYY-MM-DD，后端按 MM-DD 存储，统一转换
  el.addEventListener('change', () => onChange((el.value || DAY_MAX).slice(5)));
}
