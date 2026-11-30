// js/nav.js — 6 个页面共享的顶部导航渲染与当前页高亮
// 依赖：无。页面 <body data-page="xxx"> 声明当前页，<nav id="site-nav"> 为容器。

const SITE_NAV = [
  { key: 'index', href: 'index.html', label: '地块总览' },
  { key: 'monitor', href: 'monitor.html', label: '数据监测' },
  { key: 'crop', href: 'crop.html', label: '作物状态' },
  { key: 'events', href: 'events.html', label: '事件记录' },
  { key: 'tasks', href: 'tasks.html', label: '任务' },
  { key: 'agent', href: 'agent.html', label: 'Agent 助手' },
  { key: 'datalog', href: 'data-log.html', label: '数据端日志' }
];

function renderSiteNav() {
  const navEl = document.getElementById('site-nav');
  if (!navEl) return;
  const page = document.body.getAttribute('data-page') || 'index';
  navEl.innerHTML = SITE_NAV.map((n) => {
    const active = n.key === page;
    return `<a href="${n.href}" class="nav-link ${active ? 'nav-active' : ''}">${n.label}</a>`;
  }).join('');
}

renderSiteNav();
