// js/data-log.js — 数据端日志页：服务状态 / 定时任务检测 / 采集日志时间线（10 秒自动刷新）
// 数据源：数据采集端 8002（/api/data/status、/api/data/logs）

const DATA_BASE = 'http://127.0.0.1:8002/api/data';

const TYPE_LABEL = { schedule: '定时采集', manual: '手动采集', catchup: '启动追补' };
const STATUS_BADGE = {
  success: { cls: 'badge badge-emerald', text: '成功' },
  failed: { cls: 'badge badge-orange', text: '失败' },
  skipped: { cls: 'badge badge-slate', text: '跳过' }
};

async function fetchDataJson(path) {
  const res = await fetch(`${DATA_BASE}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function renderStatus(status) {
  if (!status) {
    document.getElementById('dl-service').textContent = '离线';
    document.getElementById('dl-service').style.color = '#c2410c';
    document.getElementById('dl-started').textContent = '数据端未运行（8002）';
    document.getElementById('dl-scheduler').textContent = '未知';
    return;
  }
  const sEl = document.getElementById('dl-service');
  sEl.textContent = '在线';
  sEl.style.color = '#2e7d32';
  document.getElementById('dl-started').textContent =
    `已启动 · 采集计划 ${status.schedule || '--'}`;
  document.getElementById('dl-today').textContent = status.today || '--';
  document.getElementById('dl-next-run').textContent = status.nextRun || '--';
  document.getElementById('dl-schedule').textContent =
    status.lastCollect ? `今日已采集（${status.lastCollect}）` : '今日尚未执行定时采集';

  const sc = document.getElementById('dl-scheduler');
  if (status.schedulerAlive) {
    sc.textContent = '运行中';
    sc.style.color = '#2e7d32';
  } else {
    sc.textContent = '未运行';
    sc.style.color = '#c2410c';
  }
  document.getElementById('dl-heartbeat').textContent =
    `心跳 ${status.heartbeatSecondsAgo ?? '--'} 秒前（>3 分钟无心跳即判定停止）`;
}

function renderLogs(logs) {
  const listEl = document.getElementById('dl-log-list');
  document.getElementById('dl-count').textContent = `共 ${logs.length} 条`;
  if (!logs.length) {
    listEl.innerHTML = `<div class="dt-empty">暂无采集日志（数据端每次采集都会在此记录）</div>`;
    return;
  }
  listEl.innerHTML = logs.map((l) => {
    const badge = STATUS_BADGE[l.status] || STATUS_BADGE.skipped;
    return `
      <div class="tl-item" style="padding:10px 4px">
        <div class="tl-rail" style="width:88px">
          <span class="tl-time">${l.createdAt ? l.createdAt.slice(5, 16).replace('T', ' ') : ''}</span>
          <span class="tl-dot ${l.status === 'success' ? 'info' : l.status === 'failed' ? 'critical' : 'warn'}"></span>
        </div>
        <div class="tl-body">
          <div class="tl-title">
            <span style="font-weight:700;color:#1e293b">${l.day}</span>
            <span class="badge badge-slate">${TYPE_LABEL[l.taskType] || l.taskType}</span>
            <span class="${badge.cls}">${badge.text}</span>
            ${l.weatherSource ? `<span class="badge badge-teal">天气:${l.weatherSource === 'realtime' ? '实时' : l.weatherSource === 'history' ? '历史' : '模拟'}</span>` : ''}
          </div>
          <div class="tl-desc" style="-webkit-line-clamp:unset">
            ${l.status === 'success'
              ? `写入：地块 ${l.plots} · 传感器读数 ${l.readings} · 长势记录 ${l.records} · 事件 ${l.events} · 任务 ${l.taskCreated}`
              : (l.note || '')}
          </div>
        </div>
      </div>`;
  }).join('');
}

async function refresh() {
  try {
    const [status, logsData] = await Promise.all([
      fetchDataJson('/status'),
      fetchDataJson('/logs?limit=100')
    ]);
    renderStatus(status);
    renderLogs(logsData.logs || []);
  } catch (e) {
    renderStatus(null);
    renderLogs([]);
  }
}

document.getElementById('dl-refresh').addEventListener('click', () => {
  refresh();
  showToast('日志已刷新');
});

refresh();
setInterval(refresh, 10000); // 每 10 秒自动刷新
