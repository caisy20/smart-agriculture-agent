// js/agent-core.js — Agent 大脑（纯逻辑层，无任何副作用）
// 职责：意图解析、结合田间数据生成回答文本、生成可视化 SVG、提出「能力调用提案」。
// 本层不读写 store、不操作 DOM：所有副作用以 {skill, args} 提案形式交给能力网关（agent-gate.js）。

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- SVG 图片生成（纯输出） ----------
function gaugeSVG(value, label, unit) {
  const color = value < 45 ? '#e69646' : value < 55 ? '#e8df63' : '#2e7d32';
  const r = 90;
  const half = Math.PI * r;
  const frac = Math.min(1, Math.max(0, value / 100));
  return `
    <svg viewBox="0 0 240 150" width="260" height="163">
      <path d="M 30 120 A 90 90 0 0 1 210 120" fill="none" stroke="#eef2ee" stroke-width="14" stroke-linecap="round"/>
      <path d="M 30 120 A 90 90 0 0 1 210 120" fill="none" stroke="${color}" stroke-width="14" stroke-linecap="round"
            stroke-dasharray="${(half * frac).toFixed(1)} ${half.toFixed(1)}"/>
      <line x1="30" y1="120" x2="30" y2="112" stroke="#cbd5e1" stroke-width="2"/>
      <line x1="120" y1="30" x2="120" y2="38" stroke="#cbd5e1" stroke-width="2"/>
      <line x1="210" y1="120" x2="210" y2="112" stroke="#cbd5e1" stroke-width="2"/>
      <text x="120" y="102" text-anchor="middle" font-size="30" font-weight="700" fill="#1e293b">${value}${unit}</text>
      <text x="120" y="128" text-anchor="middle" font-size="12" fill="#64748b">${label}</text>
      <text x="30" y="142" text-anchor="middle" font-size="9" fill="#94a3b8">0</text>
      <text x="120" y="146" text-anchor="middle" font-size="9" fill="#94a3b8">50</text>
      <text x="210" y="142" text-anchor="middle" font-size="9" fill="#94a3b8">100</text>
    </svg>`;
}

function barMiniSVG(items, labelKey) {
  const max = Math.max(...items.map((i) => i.val), 1);
  const rows = items.map((i, idx) => {
    const color = i.low ? '#e69646' : '#2e7d32';
    const w = Math.max(8, (i.val / max) * 150);
    return `
      <g transform="translate(0, ${idx * 26})">
        <text x="0" y="14" font-size="11" font-weight="600" fill="#1e293b">${i.code}</text>
        <rect x="56" y="5" width="150" height="12" rx="6" fill="#f1f5f1"/>
        <rect x="56" y="5" width="${w.toFixed(0)}" height="12" rx="6" fill="${color}"/>
        <text x="216" y="15" font-size="11" fill="#64748b">${i.val}${i.unit || ''}</text>
      </g>`;
  }).join('');
  return `
    <svg viewBox="0 0 300 ${items.length * 26 + 4}" width="300" height="${items.length * 26 + 4}">
      <text x="0" y="-2" font-size="10" fill="#94a3b8">${labelKey}</text>
      ${rows}
    </svg>`;
}

function yieldBarSVG(crops) {
  const max = Math.max(...crops.map((c) => c.avg), 1);
  const bars = crops.map((c, i) => {
    const h = (c.avg / max) * 70;
    return `
      <g transform="translate(${20 + i * 90}, 0)">
        <rect x="12" y="${86 - h}" width="46" height="${h}" rx="6" fill="${c.color}" fill-opacity="0.9"/>
        <text x="35" y="${80 - h}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e293b">${c.avg}</text>
        <text x="35" y="106" text-anchor="middle" font-size="11" fill="#64748b">${c.name}</text>
      </g>`;
  }).join('');
  return `
    <svg viewBox="0 0 300 120" width="300" height="120">
      <text x="0" y="-2" font-size="10" fill="#94a3b8">作物平均亩产（斤/亩）</text>
      ${bars}
    </svg>`;
}

function fieldPhotoSVG() {
  return `
    <svg viewBox="0 0 320 180" width="300" height="169">
      <rect width="320" height="180" rx="8" fill="#dce8d4" />
      <rect width="320" height="120" rx="8" fill="#cfe0bd" />
      <path d="M0 90 Q80 70 160 88 T320 84 V120 H0 Z" fill="#b9d29f" />
      <g stroke="#5b8a4a" stroke-width="3" stroke-linecap="round">
        <path d="M40 110 V72 M48 110 V60" />
        <path d="M100 112 V78 M108 112 V66 M116 112 V80" />
        <path d="M170 110 V70 M178 110 V58" />
        <path d="M230 112 V80 M238 112 V68 M246 112 V84" />
      </g>
      <g fill="#5b8a4a">
        <ellipse cx="44" cy="64" rx="12" ry="5" />
        <ellipse cx="112" cy="58" rx="13" ry="6" />
        <ellipse cx="178" cy="52" rx="13" ry="6" />
        <ellipse cx="242" cy="60" rx="13" ry="6" />
      </g>
      <circle cx="296" cy="22" r="14" fill="#f6e3a1" />
      <path d="M0 150 Q160 138 320 150 V180 H0 Z" fill="#a9c48f" />
      <text x="14" y="170" font-size="10" fill="#3f5e35">田间实拍 · 玉米拔节期（模拟图）</text>
    </svg>`;
}

// ---------- 意图解析 ----------
function parseQuery(q) {
  // 兼容 a15 / A15 / b5 / B 05 等写法，归一化为 A-15
  const codeMatch = q.match(/([AB])\s*-?\s*(\d{1,2})/i);
  const code = codeMatch ? `${codeMatch[1].toUpperCase()}-${String(Number(codeMatch[2])).padStart(2, '0')}` : null;
  const intents = [];
  if (/缺水|干旱|墒情|湿度|灌溉|补水|浇水/.test(q)) intents.push('water');
  if (/病虫|病害|虫害|病斑|锈病|虫/.test(q)) intents.push('pest');
  if (/施肥|肥力|养分|追肥|钾肥|氮肥/.test(q)) intents.push('fert');
  if (/产量|收成|预估|亩产|总产/.test(q)) intents.push('yield');
  if (/天气|下雨|降水|气温|预报|风/.test(q)) intents.push('weather');
  if (/长势|ndvi|生长|物候|阶段|拔节|抽穗|灌浆/.test(q)) intents.push('growth');
  if (/新增|添加|登记|加入.*地块|建块|加一块/.test(q)) intents.push('plotadd');
  if (/帮助|你好|能做什么|功能|怎么用/.test(q)) intents.push('help');
  return { code, intents: intents.length ? intents : ['fallback'] };
}

// 生成拟新增地块对象（供 plot.add 能力使用）
function buildPlotForAdd() {
  const nums = state.plots.map((p) => parseInt(p.code.replace(/\D/g, ''), 10)).filter((n) => !isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  const code = `A-${String(next).padStart(2, '0')}`;
  const uBase = 0.06 + ((next * 0.13) % 0.72);
  const vBase = 0.62 + ((next * 0.07) % 0.18);
  const poly = [
    projectFieldPoint(uBase, vBase),
    projectFieldPoint(uBase + 0.07, vBase),
    projectFieldPoint(uBase + 0.07, vBase + 0.08),
    projectFieldPoint(uBase, vBase + 0.08)
  ];
  return {
    code,
    crop: '玉米',
    area: 4.5,
    status: '健康',
    moisture: 58,
    fertility: '高',
    ph: 6.8,
    organic: 1.4,
    temp: 25,
    ndvi: 82,
    time: '刚刚',
    advice: '新建区块，已接入自动化监测',
    yieldPerMu: 620,
    phenology: '拔节期',
    harvestDate: '2026-09-24',
    polygon: poly,
    center: projectFieldPoint(uBase + 0.035, vBase + 0.04)
  };
}

// ---------- 回答生成（纯逻辑；动作以 {skill, args} 提案输出） ----------
function buildAnswer(q) {
  const { code, intents } = parseQuery(q);
  const intent = intents[0];
  const plot = code ? state.plots.find((p) => p.code === code) : null;

  if (intent === 'plotadd') {
    const newPlot = buildPlotForAdd();
    return {
      text: `我可以将一个新地块加入数字台账。拟新增：\n\n${newPlot.code}（${newPlot.crop} · ${newPlot.area}亩 · ${newPlot.phenology}）\n\n注意：这是对系统台账的写操作，需要「地块增加」能力授权。你可以在下方确认，或在能力管理中调整该权限。`,
      kb: null,
      actions: [
        {
          skill: 'plot.add',
          label: `新增地块 ${newPlot.code}（${newPlot.crop} · ${newPlot.area}亩）`,
          args: { plot: newPlot },
          done: false
        }
      ]
    };
  }

  if (intent === 'weather') {
    const w = WEATHER_TODAY;
    const week = WEATHER_7D.map((d) => `· ${d.day === '11-29' ? '今天' : d.day} ${d.cond} ${d.low}~${d.high}℃`).join('\n');
    return {
      text: `今日（${w.date}）${w.cond}，气温 ${w.low}~${w.high}℃，体感 ${w.feels}℃，${w.windDir} ${w.windLevel}级，降水概率 ${w.rainProb}%，近 24h 降水 ${w.rain24h}mm，日照 ${w.sunshine}h。\n\n未来 7 天预报：\n${week}\n\n${w.rainProb >= 50 ? '提示：未来降水概率较高，露天晾晒与喷药作业建议避开。' : '近期以晴到多云为主，适宜安排田间作业。'}`,
      kb: AGENT_KB.weather,
      actions: []
    };
  }

  if (intent === 'help') {
    return {
      text: '我是农田智能助手，可以实时查询田间数据并给出建议。你可以这样问我：\n\n· 「B-05 是否缺水？」—— 墒情诊断与补水方案\n· 「A-11 病虫害情况如何？」—— 长势与病虫害风险分析\n· 「A-02 需要施肥吗？」—— 肥力与养分诊断\n· 「今年总产量预估多少？」—— 产量模型测算\n· 「今天天气怎么样？」—— 气象实况与预报\n· 「新增一块地」—— 地块入册（需授权）\n\n我的所有操作都受能力网关管控，可在输入框左侧的护盾按钮中查看与调整权限。',
      kb: null,
      actions: []
    };
  }

  if (intent === 'yield') {
    if (plot) {
      const total = ((plot.yieldPerMu * plot.area) / 2000).toFixed(2);
      return {
        text: `${plot.code}（${plot.crop} · ${plot.area}亩 · ${plot.phenology || '—'}）：预估亩产 ${plot.yieldPerMu} 斤/亩，区块总产约 ${total} 吨，预计收获期 ${plot.harvestDate}。当前长势 ${plot.status}，NDVI ${plot.ndvi}。`,
        kb: AGENT_KB.yield,
        actions: [
          { skill: 'event.write', label: '将产量测算写入事件台账', args: { plotCode: plot.code, title: `${plot.code} 产量测算`, desc: `预估亩产 ${plot.yieldPerMu} 斤/亩，区块总产约 ${total} 吨，收获期 ${plot.harvestDate}。`, level: 'info' }, done: false }
        ]
      };
    }
    const active = state.plots.filter((p) => p.yieldPerMu > 0);
    const totalTons = active.reduce((a, p) => a + (p.yieldPerMu * p.area) / 2000, 0);
    const avgMu = Math.round(active.reduce((a, p) => a + p.yieldPerMu, 0) / active.length);
    const byCrop = ['小麦', '玉米', '大豆'].map((c) => {
      const list = active.filter((p) => p.crop === c);
      return {
        name: c,
        color: c === '小麦' ? '#e8df63' : c === '玉米' ? '#2e7d32' : '#57a85d',
        avg: list.length ? Math.round(list.reduce((a, p) => a + p.yieldPerMu, 0) / list.length) : 0
      };
    });
    return {
      text: `全田 ${active.length} 个在种区块，预计总产 ${totalTons.toFixed(1)} 吨，平均亩产 ${avgMu} 斤/亩。分作物看：小麦 ${byCrop[0].avg} 斤/亩、玉米 ${byCrop[1].avg} 斤/亩、大豆 ${byCrop[2].avg} 斤/亩。`,
      image: yieldBarSVG(byCrop),
      kb: AGENT_KB.yield,
      actions: [
        { skill: 'event.write', label: '将产量测算写入事件台账', args: { plotCode: null, title: '全田产量测算', desc: `预计总产 ${totalTons.toFixed(1)} 吨，平均亩产 ${avgMu} 斤/亩。`, level: 'info' }, done: false }
      ]
    };
  }

  if (intent === 'water') {
    if (plot) {
      const m = plot.moisture;
      let verdict;
      let advice;
      if (m < 45) {
        verdict = '已低于 45% 的适宜下限，属于偏旱状态';
        const need = Math.round((55 - m) * 0.8 * plot.area);
        advice = `建议 48 小时内滴灌补水约 ${need}m³（按 ${plot.area} 亩、目标墒情 55% 估算），灌溉后 24h 复查墒情；若滴灌带出现出水不均，请顺带检查堵塞情况。`;
      } else if (m < 55) {
        verdict = '处于适宜区间下沿，略有偏干';
        advice = `可少量补水 ${Math.round((55 - m) * 0.6 * plot.area)}m³ 或暂缓观察 1-2 天；${plot.phenology ? plot.phenology + '需水量大，' : ''}若未来无有效降水建议优先安排。`;
      } else {
        verdict = '墒情正常，暂无需补水';
        advice = `保持现有灌溉节奏即可，注意 ${plot.phenology || '当前阶段'}对水分的消耗变化。`;
      }
      const needWater = m < 55;
      const actions = [];
      if (needWater) {
        actions.push({
          skill: 'task.create',
          label: `为 ${plot.code} 生成补水任务`,
          args: { plotCode: plot.code, type: '补水', plannedWindow: '16:00-17:30' },
          done: false
        });
      }
      actions.push({
        skill: 'event.write',
        label: '将墒情诊断写入事件台账',
        args: { plotCode: plot.code, title: `${plot.code} 墒情诊断`, desc: `土壤湿度 ${m}%，${verdict}。${advice}`, level: m < 45 ? 'warn' : 'info' },
        done: false
      });
      return {
        text: `${plot.code}（${plot.crop} · ${plot.phenology || '—'} · ${plot.area}亩）当前土壤湿度 ${m}%，${verdict}。\n\n${advice}`,
        image: gaugeSVG(m, `${plot.code} 土壤湿度`, '%'),
        kb: AGENT_KB.water,
        actions
      };
    }
    const lowList = [...state.plots].sort((a, b) => a.moisture - b.moisture).slice(0, 5);
    const lowest = lowList[0];
    const actions = [];
    if (lowest.moisture < 45) {
      actions.push({
        skill: 'task.create',
        label: `为 ${lowest.code} 生成补水任务`,
        args: { plotCode: lowest.code, type: '补水', plannedWindow: '16:00-17:30' },
        done: false
      });
    }
    actions.push({
      skill: 'event.write',
      label: '将墒情诊断写入事件台账',
      args: { plotCode: null, title: '全田墒情诊断', desc: `墒情最低的 5 个区块：${lowList.map((p) => `${p.code} ${p.moisture}%`).join('、')}。`, level: lowest.moisture < 45 ? 'warn' : 'info' },
      done: false
    });
    return {
      text: `全田墒情最低的 5 个区块如下（最低 ${lowest.code}：${lowest.moisture}%）：\n\n${lowList.map((p) => `· ${p.code} ${p.moisture}%（${p.crop}${p.phenology ? ' · ' + p.phenology : ''}）`).join('\n')}\n\n低于 45% 的区块建议尽快补水；${lowest.moisture}% 已明显偏旱。`,
      image: barMiniSVG(lowList.map((p) => ({ code: p.code, val: p.moisture, unit: '%', low: p.moisture < 45 })), '墒情最低 5 区块（%）'),
      kb: AGENT_KB.water,
      actions
    };
  }

  if (intent === 'pest') {
    if (plot) {
      const risk = plot.status === '异常' || plot.ndvi < 65;
      const pestName = plot.crop === '小麦' ? '叶锈病' : plot.crop === '玉米' ? '大斑病/玉米螟' : '食心虫/霜霉病';
      const text = risk
        ? `${plot.code}（${plot.crop}）NDVI ${plot.ndvi}、状态「${plot.status}」，长势指标偏弱，存在病虫害风险，重点排查${pestName}。建议现场复核病斑形态后，按手册对症防治；严重区域可先行隔离处理。`
        : `${plot.code}（${plot.crop}）NDVI ${plot.ndvi}、状态「${plot.status}」，暂未发现明显病虫害特征。保持每周例行巡查即可。`;
      const actions = [];
      if (risk) {
        actions.push({
          skill: 'task.create',
          label: `为 ${plot.code} 生成病虫害复查任务`,
          args: { plotCode: plot.code, type: '病虫害', plannedWindow: '明日 09:00-10:30' },
          done: false
        });
      }
      actions.push({
        skill: 'event.write',
        label: '将诊断写入事件台账',
        args: { plotCode: plot.code, title: `${plot.code} 病虫害诊断`, desc: text, level: risk ? 'warn' : 'info' },
        done: false
      });
      return { text, image: fieldPhotoSVG(), kb: AGENT_KB.pest, actions };
    }
    const riskList = state.plots.filter((p) => p.status === '异常').sort((a, b) => a.ndvi - b.ndvi).slice(0, 5);
    return {
      text: `当前有 ${state.plots.filter((p) => p.status === '异常').length} 个区块标记为「异常」。NDVI 最低的：\n\n${riskList.map((p) => `· ${p.code} ${p.crop} NDVI ${p.ndvi}（${p.advice}）`).join('\n')}\n\n建议按 NDVI 从低到高安排复查顺序。`,
      image: barMiniSVG(riskList.map((p) => ({ code: p.code, val: p.ndvi, low: p.ndvi < 65 })), '异常区块 NDVI'),
      kb: AGENT_KB.pest,
      actions: [
        { skill: 'task.create', label: `为 ${riskList[0].code} 生成病虫害复查任务`, args: { plotCode: riskList[0].code, type: '病虫害', plannedWindow: '明日 09:00-10:30' }, done: false },
        { skill: 'event.write', label: '将诊断写入事件台账', args: { plotCode: null, title: '全田病虫害风险诊断', desc: `${state.plots.filter((p) => p.status === '异常').length} 个区块标记异常，按 NDVI 从低到高安排复查。`, level: 'warn' }, done: false }
      ]
    };
  }

  if (intent === 'fert') {
    if (plot) {
      const lowFert = plot.fertility === '低';
      const text = `${plot.code}（${plot.crop}）肥力等级「${plot.fertility}」，pH ${plot.ph}，有机质 ${plot.organic}%。${lowFert
        ? '肥力偏低，建议结合灌水追施速效肥；' : '肥力尚可，按计划维持常规施肥即可；'}pH ${plot.ph >= 6.5 && plot.ph <= 7.2 ? '处于适宜区间' : '需注意调节酸碱度'}。`;
      return {
        text,
        kb: AGENT_KB.fert,
        actions: [
          { skill: 'event.write', label: '将诊断写入事件台账', args: { plotCode: plot.code, title: `${plot.code} 肥力诊断`, desc: text, level: 'info' }, done: false }
        ]
      };
    }
    const lowFertPlots = state.plots.filter((p) => p.fertility === '低');
    return {
      text: `全田肥力「低」的区块共 ${lowFertPlots.length} 个：${lowFertPlots.slice(0, 8).map((p) => p.code).join('、')}${lowFertPlots.length > 8 ? ' 等' : ''}。建议结合下次灌水安排追肥，具体用量按《测土配方施肥指南》执行。`,
      kb: AGENT_KB.fert,
      actions: [
        { skill: 'event.write', label: '将诊断写入事件台账', args: { plotCode: null, title: '全田肥力诊断', desc: `肥力「低」区块 ${lowFertPlots.length} 个，建议结合灌水追肥。`, level: 'info' }, done: false }
      ]
    };
  }

  if (intent === 'growth') {
    if (plot) {
      const level = plot.ndvi >= 78 ? '优' : plot.ndvi >= 68 ? '正常' : plot.ndvi >= 55 ? '偏弱' : '弱';
      return {
        text: `${plot.code}（${plot.crop}）当前处于${plot.phenology || '—'}，NDVI ${plot.ndvi}（${level}），状态「${plot.status}」。${plot.advice}。`,
        image: gaugeSVG(plot.ndvi, `${plot.code} NDVI`, ''),
        kb: AGENT_KB.growth,
        actions: [
          { skill: 'event.write', label: '将长势分析写入事件台账', args: { plotCode: plot.code, title: `${plot.code} 长势分析`, desc: `NDVI ${plot.ndvi}（${level}），${plot.phenology || '—'}，状态「${plot.status}」。`, level: 'info' }, done: false }
        ]
      };
    }
    const avg = Math.round(state.plots.reduce((a, p) => a + p.ndvi, 0) / state.plots.length);
    const stageCount = {};
    state.plots.forEach((p) => { stageCount[p.phenology || '休耕'] = (stageCount[p.phenology || '休耕'] || 0) + 1; });
    const stageText = Object.entries(stageCount).map(([k, v]) => `${k} ${v} 块`).join(' · ');
    return {
      text: `全田平均 NDVI ${avg}。物候期分布：${stageText}。整体长势良好，重点跟踪 NDVI 低于 65 的区块。`,
      kb: AGENT_KB.growth,
      actions: []
    };
  }

  return {
    text: '我没有完全理解你的问题。你可以试试：「B-05 是否缺水？」「A-11 病虫害情况如何？」「今年总产量预估多少？」「今天天气怎么样？」「新增一块地」——我会实时查询田间数据后作答。',
    kb: null,
    actions: []
  };
}
