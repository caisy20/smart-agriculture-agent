// js/skills.js — Agent 能力层（中间层技能注册表）
// 架构：Agent 大脑(agent-core.js) → 能力网关(agent-gate.js) → 本层技能 → 系统数据(store/state)
// Agent 与前端均不直接修改数据：所有副作用集中在本层，逐项受权限控制。
// 新增能力：registerSkill({...}) 一条即可，能力管理面板与网关自动识别。

const AGENT_SKILLS = [];
const SKILLS_BY_ID = {};

function registerSkill(skill) {
  AGENT_SKILLS.push(skill);
  SKILLS_BY_ID[skill.id] = skill;
}

function nextTaskCode() {
  return `A-${String(getTasks().length + 1).padStart(3, '0')}`;
}

// ==================== 数据类 ====================

registerSkill({
  id: 'data.read',
  name: '数据访问',
  category: '数据类',
  desc: '读取地块墒情、长势、天气与事件数据用于分析作答。关闭后 Agent 将无法查询任何田间数据。',
  defaultPolicy: 'allow',
  run() {
    return { ok: true, note: '已读取田间实时数据' };
  }
});

registerSkill({
  id: 'knowledge.search',
  name: '知识库检索',
  category: '数据类',
  desc: '检索农业知识库（栽培、植保、水肥手册）为结论附注专业依据。',
  defaultPolicy: 'allow',
  run() {
    return { ok: true, note: '已检索农业知识库' };
  }
});

registerSkill({
  id: 'event.write',
  name: '事件记录写入',
  category: '数据类',
  desc: '将分析结论与 Agent 动态写入事件台账（事件记录页可见）。',
  defaultPolicy: 'allow',
  run(args) {
    args = args || {};
    addEvent({
      id: `E-${Date.now()}`,
      type: 'Agent 动态',
      level: args.level || 'info',
      plotCode: args.plotCode || null,
      title: args.title || 'Agent 分析记录',
      desc: args.desc || '',
      time: `11-29 ${nowHHMM()}`,
      status: '已处理',
      advice: null
    });
    return { ok: true, note: '已写入事件台账' };
  }
});

// ==================== 输出类 ====================

registerSkill({
  id: 'image.output',
  name: '图片输出',
  category: '输出类',
  desc: '在回复中输出仪表盘、图表与田间实拍等可视化图片。',
  defaultPolicy: 'allow',
  run() {
    return { ok: true, note: '已生成可视化图片' };
  }
});

// ==================== 操作类（写操作，默认更严格） ====================

registerSkill({
  id: 'task.create',
  name: '任务创建',
  category: '操作类',
  desc: '为区块生成巡检/补水/病虫害任务并写入任务页。默认每次询问。',
  defaultPolicy: 'ask',
  run(args) {
    args = args || {};
    const task = addTask({
      id: `T-${Date.now()}`,
      code: nextTaskCode(),
      plotCode: args.plotCode,
      title: args.title || `${args.plotCode}区块${args.type || '巡检'}`,
      timeLabel: `今日 ${nowHHMM()}`,
      statusTab: '待处理',
      type: args.type === '补水' ? '灌溉补水确认' : args.type === '病虫害' ? '病虫害复查' : '田间抽检',
      plannedWindow: args.plannedWindow || '16:00-17:30',
      assignee: 'Agent 建议',
      photoUploaded: false
    });
    // 任务生成伴随事件（技能内部组合调用，属任务创建的一部分）
    addEvent({
      id: `E-${Date.now()}`,
      type: 'Agent 动态',
      level: 'info',
      plotCode: args.plotCode,
      title: `Agent 生成 ${args.plotCode} ${args.type || '巡检'}任务`,
      desc: `智能助手结合田间实时数据与知识库生成「${task.title}」并写入任务页，等待人工确认执行。`,
      time: `11-29 ${nowHHMM()}`,
      status: '待处理',
      advice: null
    });
    return { ok: true, taskId: task.id, note: `任务「${task.title}」已创建` };
  }
});

registerSkill({
  id: 'task.update',
  name: '任务修改',
  category: '操作类',
  desc: '修改已有任务的状态、负责人与执行时段。默认禁止（高危写操作）。',
  defaultPolicy: 'deny',
  run(args) {
    args = args || {};
    const t = updateTask(args.taskId, args.patch || {});
    if (!t) return { ok: false, note: '未找到目标任务' };
    return { ok: true, note: `任务「${t.title}」已更新` };
  }
});

registerSkill({
  id: 'plot.add',
  name: '地块增加',
  category: '操作类',
  desc: '向农田数字台账新增地块（影响总览地图与全部数据页）。默认禁止（高危写操作）。',
  defaultPolicy: 'deny',
  run(args) {
    const plot = args && args.plot;
    if (!plot || !plot.code) return { ok: false, note: '地块数据不完整' };
    if (state.plots.some((p) => p.code === plot.code)) {
      return { ok: false, note: `地块 ${plot.code} 已存在` };
    }
    state.plots.unshift(plot);
    addPlotToStore(plot);
    addEvent({
      id: `E-${Date.now()}`,
      type: '系统通知',
      level: 'info',
      plotCode: plot.code,
      title: `新地块 ${plot.code} 已加入数字台账`,
      desc: `Agent 经「地块增加」能力授权后，将 ${plot.code}（${plot.crop} · ${plot.area}亩）写入系统，总览地图与各数据页刷新后可见。`,
      time: `11-29 ${nowHHMM()}`,
      status: '已处理',
      advice: null
    });
    return { ok: true, code: plot.code, note: `地块 ${plot.code} 已加入台账` };
  }
});

registerSkill({
  id: 'plot.update',
  name: '地块数据修改',
  category: '操作类',
  desc: '修改地块的墒情、状态、作物等属性数据。默认禁止（高危写操作）。',
  defaultPolicy: 'deny',
  run(args) {
    args = args || {};
    const p = state.plots.find((x) => x.code === args.code);
    if (!p) return { ok: false, note: '未找到目标地块' };
    Object.assign(p, args.patch || {});
    addEvent({
      id: `E-${Date.now()}`,
      type: 'Agent 动态',
      level: 'warn',
      plotCode: args.code,
      title: `Agent 修改 ${args.code} 地块数据`,
      desc: `经「地块数据修改」能力授权，Agent 更新了 ${args.code} 的 ${Object.keys(args.patch || {}).join('、')} 字段。`,
      time: `11-29 ${nowHHMM()}`,
      status: '已处理',
      advice: null
    });
    return { ok: true, note: `地块 ${args.code} 数据已更新` };
  }
});
