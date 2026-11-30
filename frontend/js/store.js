// js/store.js — 数据访问层：内存缓存 + 后端 API 同步 + 本地回退
// 后端可用（window.__apiReady）时 MySQL 为真相源：读用 api.js 引导的缓存，写先更新缓存再异步落库；
// 后端不可用时降级为 localStorage（双击 HTML 仍可演示）。
// Agent 能力权限仍由 agent-gate.js（本地兜底）或 Agent 端 /capabilities（服务端）管理。

const STORE_KEY = 'farmapp.v1';

function loadLocalCache() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && Array.isArray(p.tasks) && Array.isArray(p.events)) {
        return {
          tasks: p.tasks,
          events: p.events,
          chats: Array.isArray(p.chats) ? p.chats : [],
          addedPlots: Array.isArray(p.addedPlots) ? p.addedPlots : []
        };
      }
    }
  } catch (e) { /* 解析失败回退种子 */ }
  return {
    tasks: JSON.parse(JSON.stringify(TASK_SEEDS)),
    events: JSON.parse(JSON.stringify(EVENT_SEEDS)),
    chats: [],
    addedPlots: []
  };
}

let storeCache = loadLocalCache();

function saveLocalCache() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(storeCache)); } catch (e) { /* 忽略 */ }
}

function getStore() { return storeCache; }
function saveStore(s) { storeCache = s; saveLocalCache(); }

// 由 api.js 引导远程数据时整体替换缓存
function replaceStoreCache(remote) {
  if (remote.tasks !== undefined) storeCache.tasks = remote.tasks;
  if (remote.events !== undefined) storeCache.events = remote.events;
  if (remote.chats !== undefined) storeCache.chats = remote.chats;
  saveLocalCache();
}

// 写操作异步同步到业务端（失败不影响本地体验）
function syncBusiness(method, path, body) {
  if (!window.__apiReady) return;
  API.business[method](path, body).catch(() => { /* 后端暂时不可达 */ });
}

// ---------- 任务 ----------
function getTasks() { return storeCache.tasks; }

function addTask(task) {
  storeCache.tasks.unshift(task);
  saveLocalCache();
  syncBusiness("post", "/tasks", task);
  return task;
}

function updateTask(taskId, patch) {
  const t = storeCache.tasks.find((x) => x.id === taskId);
  if (t) {
    Object.assign(t, patch);
    saveLocalCache();
    syncBusiness("patch", `/tasks/${taskId}`, patch);
  }
  return t;
}

// ---------- 事件 ----------
function getEvents() { return storeCache.events; }

function addEvent(ev) {
  storeCache.events.unshift(ev);
  saveLocalCache();
  syncBusiness("post", "/events", ev);
  return ev;
}

function updateEvent(eventId, patch) {
  const e = storeCache.events.find((x) => x.id === eventId);
  if (e) {
    Object.assign(e, patch);
    saveLocalCache();
    syncBusiness("patch", `/events/${eventId}`, patch);
  }
  return e;
}

// ---------- Agent 对话（本地回退路径使用；服务端模式由 Agent 端持久化） ----------
function getChats() { return storeCache.chats; }

function addChat(msg) {
  storeCache.chats.push(msg);
  if (storeCache.chats.length > 200) storeCache.chats = storeCache.chats.slice(-200);
  saveLocalCache();
  return msg;
}

function updateLastChat(patch) {
  if (storeCache.chats.length) {
    Object.assign(storeCache.chats[storeCache.chats.length - 1], patch);
    saveLocalCache();
  }
}

function clearChats() {
  storeCache.chats = [];
  saveLocalCache();
}

// ---------- 新增地块（离线回退路径；在线由业务端 /plots 持久化） ----------
function addPlotToStore(plot) {
  storeCache.addedPlots.push(plot);
  saveLocalCache();
}

// 页面加载时把离线新增的地块合并进当前会话数据（仅离线模式生效）
(function mergeAddedPlots() {
  if (typeof state === 'undefined' || !state || !state.plots) return;
  if (window.__apiReady) return; // 在线模式以数据库为准
  if (storeCache.addedPlots && storeCache.addedPlots.length) {
    state.plots.unshift(...storeCache.addedPlots.map((p) => ({ ...p })));
  }
})();
