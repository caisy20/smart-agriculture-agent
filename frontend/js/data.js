// js/data.js — 共享数据源：地块数据集 / 全局 state / 天气 / 事件与任务种子 / Agent 知识库
// 加载顺序第 1 位：不依赖任何其他模块。所有页面共用同一份地块数据。

    /**
     * ============================================================================
     * 1. 统一农田区块数据集与状态配色（所有视图共享同一份数据源）
     * ============================================================================
     */
    const STATUS_PALETTE = {
      '健康': { fill: '#57a85d', badgeBg: 'bg-emerald-100', badgeText: 'text-emerald-700' },
      '一般': { fill: '#e8df63', badgeBg: 'bg-lime-100', badgeText: 'text-lime-800' },
      '异常': { fill: '#e69646', badgeBg: 'bg-orange-100', badgeText: 'text-orange-700' },
      '休耕': { fill: '#9ac7c4', badgeBg: 'bg-teal-100', badgeText: 'text-teal-800' },
      '待确认': { fill: '#a9c97a', badgeBg: 'bg-sky-100', badgeText: 'text-sky-700' }
    };

    // 状态徽章内联样式（数据表格/详情卡通用，色板同 STATUS_PALETTE）
    const STATUS_BADGE_STYLE = {
      '健康': 'background:#ecfdf5;color:#047857',
      '一般': 'background:#fefce8;color:#a16207',
      '异常': 'background:#fff7ed;color:#c2410c',
      '休耕': 'background:#f0fdfa;color:#0f766e',
      '待确认': 'background:#f0f9ff;color:#0369a1'
    };

    // 将逻辑归一化坐标 (u ∈ [0,1], v ∈ [0,1]) 映射为有机不规则农田片区坐标（单位：米，相对片区中心）
    function projectFieldPoint(u, v) {
      // 模拟被周边公路、河道围合的不规则农田边缘弧度
      const topArch = Math.sin(u * Math.PI) * 34;
      const rightBulge = Math.sin(v * Math.PI * 1.15) * 42;
      const westCut = Math.pow(1 - v, 1.7) * 46;
      const southSlope = u * 26;

      const x = -430 + westCut + u * (875 - westCut + rightBulge);
      const y = 320 - southSlope - v * (640 + topArch);
      return { x, y };
    }

    // 各作物当前所处的物候期（按网格位置交替，模拟田间生育进程差异）
    const PHENOLOGY_BY_CROP = {
      '小麦': ['灌浆期', '成熟期'],
      '玉米': ['拔节期', '抽穗期'],
      '大豆': ['开花期', '结荚期'],
      '休耕': [null]
    };

    function createInitialPlots() {
      const cols = 8;
      const rows = 6;
      const skipped = new Set(['0-5', '7-5']);

      const customPresets = {
        '0-4': { code: 'A-01', crop: '小麦', area: 4.1, status: '健康', moisture: 52, fertility: '高', ph: 6.7, organic: 1.5, temp: 24, ndvi: 84, time: '08:30', advice: '正常灌溉，保持长势', yieldPerMu: 590, phenology: '灌浆期' },
        '1-4': { code: 'A-02', crop: '玉米', area: 3.8, status: '异常', moisture: 48, fertility: '中', ph: 6.9, organic: 1.3, temp: 26, ndvi: 76, time: '08:45', advice: '本周三前完成巡检', yieldPerMu: 630, phenology: '拔节期' },
        '2-4': { code: 'A-03', crop: '玉米', area: 2.9, status: '异常', moisture: 41, fertility: '高', ph: 6.6, organic: 1.4, temp: 27, ndvi: 64, time: '08:45', advice: '暂缓追水，注意补肥', yieldPerMu: 610, phenology: '抽穗期' },
        '3-4': { code: 'A-04', crop: '大豆', area: 5.2, status: '待确认', moisture: 55, fertility: '中', ph: 6.8, organic: 1.3, temp: 25, ndvi: 73, time: '09:30', advice: '建议今日完成墒情复核', yieldPerMu: 395, phenology: '结荚期' },
        '1-3': { code: 'B-05', crop: '玉米', area: 4.6, status: '异常', moisture: 38, fertility: '中', ph: 6.7, organic: 1.2, temp: 28, ndvi: 61, time: '09:42', advice: '对B-05区块补充灌溉', yieldPerMu: 585, phenology: '拔节期' },
        '3-3': { code: 'B-07', crop: '玉米', area: 5.0, status: '异常', moisture: 40, fertility: '中', ph: 6.8, organic: 1.3, temp: 27, ndvi: 63, time: '09:50', advice: '对B-07区块补充灌溉', yieldPerMu: 600, phenology: '抽穗期' },
        '2-2': { code: 'A-11', crop: '小麦', area: 4.3, status: '异常', moisture: 46, fertility: '高', ph: 6.5, organic: 1.4, temp: 26, ndvi: 62, time: '10:05', advice: '对A-11区块复查病虫害', yieldPerMu: 550, phenology: '灌浆期' }
      };

      const crops = ['小麦', '玉米', '大豆', '休耕'];
      const statuses = ['健康', '健康', '一般', '异常', '休耕', '待确认'];
      const fertilities = ['高', '中', '低'];
      const times = ['08:30', '08:45', '09:12', '09:30', '10:15', '10:40'];

      const plots = [];
      let seq = 5;

      for (let r = rows - 1; r >= 0; r--) {
        for (let c = 0; c < cols; c++) {
          if (skipped.has(`${c}-${r}`)) continue;

          const key = `${c}-${r}`;
          const gapU = 0.0055;
          const gapV = 0.0065;
          const jitter = Math.sin(r * 2.7 + c * 1.9) * 0.004;

          const u0 = c / cols + gapU + (c > 0 ? jitter : 0);
          const u1 = (c + 1) / cols - gapU + (c < cols - 1 ? jitter : 0);
          const v0 = r / rows + gapV;
          const v1 = (r + 1) / rows - gapV;

          // 构建带中间采样点的不规则多边形顶点
          const poly = [
            projectFieldPoint(u0, v0),
            projectFieldPoint((u0 + u1) * 0.5, v0),
            projectFieldPoint(u1, v0),
            projectFieldPoint(u1, (v0 + v1) * 0.5),
            projectFieldPoint(u1, v1),
            projectFieldPoint((u0 + u1) * 0.5, v1),
            projectFieldPoint(u0, v1),
            projectFieldPoint(u0, (v0 + v1) * 0.5)
          ];

          const center = projectFieldPoint((u0 + u1) * 0.5, (v0 + v1) * 0.5);

          if (customPresets[key]) {
            const p = customPresets[key];
            plots.push({
              ...p,
              polygon: poly,
              center,
              harvestDate: '2026-09-22'
            });
          } else {
            const code = `A-${String(seq).padStart(2, '0')}`;
            seq++;
            const status = statuses[(r * 5 + c * 3) % statuses.length];
            const crop = status === '休耕' ? '休耕' : crops[(r + c) % 3];
            const area = Number((2.8 + ((r * 7 + c * 11) % 34) * 0.1).toFixed(1));
            const moisture = status === '异常' ? 39 + (c % 7) : 48 + ((r + c) % 18);
            const fertility = fertilities[(r + c * 2) % fertilities.length];
            const ph = Number((6.3 + ((r * 3 + c) % 8) * 0.1).toFixed(1));
            const organic = Number((1.1 + ((r + c * 2) % 5) * 0.1).toFixed(1));
            const temp = 24 + ((r + c) % 4);
            const ndvi = status === '健康' ? 80 + (c % 11) : status === '一般' ? 70 + (r % 7) : status === '异常' ? 58 + (c % 8) : 34;
            const yieldPerMu = crop === '休耕' ? 0 : crop === '玉米' ? 620 + (c % 5) * 12 : crop === '小麦' ? 570 + (r % 4) * 10 : 385 + (c % 4) * 8;
            const advice = status === '异常' ? '建议尽快现场巡检' : status === '待确认' ? '待确认农情数据' : status === '休耕' ? '休耕轮作养地' : '正常灌溉与长势监测';

            plots.push({
              code,
              crop,
              area,
              status,
              moisture,
              fertility,
              ph,
              organic,
              temp,
              ndvi,
              time: times[(r + c) % times.length],
              advice,
              yieldPerMu,
              phenology: PHENOLOGY_BY_CROP[crop][(r + c) % 2],
              polygon: poly,
              center,
              harvestDate: crop === '小麦' ? '2026-06-15' : '2026-09-25'
            });
          }
        }
      }
      return plots;
    }

    const state = {
      activeView: 'overview', // overview | monitoring | soil | yield | inspection
      plots: createInitialPlots(),
      selectedPlotCode: 'A-02',
      hoveredPlotCode: null,
      searchKeyword: '',
      filterCrop: '全部',
      filterStatus: '全部',
      // 作物监测状态
      monDate: '2026-11-29',
      monShowNdvi: true,
      monShowGrid: true,
      monShowAnomaly: true,
      satelliteMode: false,
      // 土壤分析状态
      soilMetric: 'moisture', // moisture | fertility | ph
      // 地图相机变换（本地世界坐标 -> 屏幕坐标）
      camera: {
        offsetX: 0,
        offsetY: 0,
        zoom: 1
      },
      isDragging: false,
      dragMoved: false,
      dragStart: { x: 0, y: 0 },
      camStart: { x: 0, y: 0 },
      flyAnimId: null
    };

    // 近30天土壤湿度序列数据（let：后端可用时由 api.js 覆盖为数据库数据）
    let SOIL_30D_SERIES = [
      { day: '05-04', val: 46 }, { day: '05-08', val: 58 }, { day: '11-08', val: 54 },
      { day: '05-16', val: 42 }, { day: '11-16', val: 39 }, { day: '11-20', val: 56 },
      { day: '05-28', val: 68 }, { day: '11-28', val: 62 }, { day: '11-29', val: 48 }
    ];

    // 近30天气温（℃）与降水（mm）序列（数据监测页组合图）
    let TEMP_30D_SERIES = [
      { day: '05-04', val: 21 }, { day: '05-08', val: 24 }, { day: '11-08', val: 26 },
      { day: '05-16', val: 22 }, { day: '11-16', val: 19 }, { day: '11-20', val: 23 },
      { day: '05-28', val: 27 }, { day: '11-28', val: 25 }, { day: '11-29', val: 24 }
    ];
    let RAIN_30D_SERIES = [
      { day: '05-04', val: 0 }, { day: '05-08', val: 12 }, { day: '11-08', val: 3 },
      { day: '05-16', val: 26 }, { day: '11-16', val: 8 }, { day: '11-20', val: 0 },
      { day: '05-28', val: 0 }, { day: '11-28', val: 5 }, { day: '11-29', val: 2 }
    ];

    // 今日天气与未来 7 天预报（数据监测页 / Agent 天气问答）
    let WEATHER_TODAY = {
      date: '11-29', cond: '晴', icon: 'sun', tempHigh: 15, tempLow: 10,
      feels: 11, humidity: 65, windLevel: 1, windDir: '西北风', rainProb: 0,
      sunshine: 8.0, uv: 0, rain24h: 0, dew: 5, pressure: 1026
    };
    let WEATHER_7D = [
      { day: '11-27', cond: '晴', icon: 'sun', high: 26, low: 16 },
      { day: '11-28', cond: '晴转多云', icon: 'suncloud', high: 25, low: 15 },
      { day: '11-29', cond: '多云', icon: 'cloud', high: 24, low: 15 },
      { day: '06-03', cond: '小雨', icon: 'rain', high: 21, low: 14 },
      { day: '06-04', cond: '中雨', icon: 'rain', high: 19, low: 13 },
      { day: '06-05', cond: '阴', icon: 'overcast', high: 22, low: 14 },
      { day: '06-06', cond: '多云', icon: 'cloud', high: 24, low: 15 }
    ];

    // 巡检任务种子（任务页 / Agent 生成任务共用的持久层初值）
    const TASK_SEEDS = [
      { id: 'T-001', code: 'A-001', plotCode: 'A-02', title: 'A-02区块病虫害复查', timeLabel: '今日 09:30', statusTab: '待处理', type: '病虫害复查', plannedWindow: '09:30-11:00', assignee: '李农艺', photoUploaded: false },
      { id: 'T-002', code: 'A-002', plotCode: 'B-05', title: 'B-05区块补水确认', timeLabel: '今日 14:00', statusTab: '待处理', type: '灌溉补水确认', plannedWindow: '14:00-15:30', assignee: '李农艺', photoUploaded: false },
      { id: 'T-003', code: 'A-003', plotCode: 'A-11', title: 'A-11区块补水确认', timeLabel: '今日 10:30', statusTab: '进行中', type: '补水与长势确认', plannedWindow: '10:30-12:00', assignee: '王农技', photoUploaded: true },
      { id: 'T-004', code: 'A-004', plotCode: 'A-11', title: 'A-11区块异常上报', timeLabel: '昨日 10:30', statusTab: '已完成', type: '异常状况上报', plannedWindow: '昨日 10:30-11:30', assignee: '赵巡检', photoUploaded: true }
    ];

    // 事件记录种子（事件页 / 任务与 Agent 运行会持续写入新事件）
    const EVENT_SEEDS = [
      { id: 'E-001', type: '异常预警', level: 'critical', plotCode: 'A-02', title: 'A-02 区块墒情持续偏低', desc: '近 3 日土壤湿度 48% 且缓慢下行，玉米处于拔节期需水量大，建议 48 小时内安排滴灌补水。', time: '11-29 08:45', status: '待处理', advice: '对 A-02 区块补充灌溉 40-60m³/亩，灌溉后 24h 复查墒情。' },
      { id: 'E-002', type: '异常预警', level: 'warn', plotCode: 'B-05', title: 'B-05 灌溉后墒情仍未达标', desc: '昨日补水后今晨墒情 38%，仍低于玉米拔节期 55% 的适宜下限，疑似滴灌带堵塞。', time: '11-29 07:30', status: '待处理', advice: '现场检查滴灌带压力与出水均匀度，必要时人工补灌。' },
      { id: 'E-003', type: '异常预警', level: 'warn', plotCode: 'A-11', title: 'A-11 叶片出现疑似病斑', desc: '无人机影像显示西北角约 0.6 亩区域 NDVI 异常下降，叶片出现黄褐色斑点，疑似叶锈病早期。', time: '11-28 10:05', status: '待处理', advice: '复查病虫害，确认后按《小麦叶锈病防治手册》喷施防治。' },
      { id: 'E-004', type: '农事操作', level: 'info', plotCode: 'A-01', title: 'A-01 完成滴灌补水', desc: '完成滴灌补水 120m³，灌溉时长 3.2h，土壤湿度由 44% 回升至 52%。', time: '11-27 16:20', status: '已处理', advice: null },
      { id: 'E-005', type: '系统通知', level: 'info', plotCode: null, title: '无人机影像批次已同步', desc: 'UAV_Orthomosaic_20260602_10cm.tif 已完成拼接，覆盖 48 个数字区块，NDVI 与长势图层已刷新。', time: '11-29 06:00', status: '已处理', advice: null },
      { id: 'E-006', type: '农事操作', level: 'info', plotCode: 'B-07', title: 'B-07 追施钾肥', desc: '追施硫酸钾 15kg/亩，结合中耕松土，改善抽穗期养分供给。', time: '11-26 09:40', status: '已处理', advice: null },
      { id: 'E-007', type: 'Agent 动态', level: 'info', plotCode: 'B-05', title: 'Agent 生成 B-05 补水建议', desc: '智能助手结合墒情时序与玉米拔节期需水模型，生成滴灌补水方案并推送至任务页。', time: '11-27 14:00', status: '已处理', advice: null },
      { id: 'E-008', type: '系统通知', level: 'warn', plotCode: null, title: '强对流天气预警', desc: '气象局发布未来 24h 雷暴大风蓝色预警，阵风可达 8 级，请注意设施农业防风与田间排水。', time: '11-27 06:00', status: '已处理', advice: null },
      { id: 'E-009', type: '农事操作', level: 'info', plotCode: 'A-04', title: 'A-04 墒情复核完成', desc: '人工复核土壤湿度 55%，与传感器一致，解除待确认状态。', time: '11-26 15:10', status: '已处理', advice: null }
    ];

    // 作物状态页「近期长势记录」时间线种子
    let MONITOR_RECORDS = [
      { time: '11-29 08:30', plotCode: 'A-01', type: '无人机巡田', note: 'NDVI 84，灌浆期长势优' },
      { time: '11-29 08:45', plotCode: 'A-02', type: '墒情传感', note: '土壤湿度 48%，低于适宜区间' },
      { time: '11-28 09:30', plotCode: 'A-04', type: '人工复核', note: '墒情复核通过，状态转正常' },
      { time: '11-28 10:05', plotCode: 'A-11', type: '影像分析', note: '西北角 NDVI 异常，疑似叶锈病' },
      { time: '11-27 16:20', plotCode: 'A-01', type: '灌溉记录', note: '滴灌补水 120m³ 完成' },
      { time: '11-27 09:42', plotCode: 'B-05', type: '墒情传感', note: '土壤湿度 39%，触发缺水预警' }
    ];

    // Agent 知识库引用（对话页作答时附带的专业依据）
    const AGENT_KB = {
      water: '《玉米拔节期水分管理技术规程》',
      pest: '《小麦叶锈病识别与防治手册》',
      fert: '《测土配方施肥指南（黄淮海地区）》',
      yield: '《冬小麦-夏玉米产量形成模型》',
      growth: '《作物物候期观测规范》',
      weather: '《农田小气候监测站数据说明》'
    };
