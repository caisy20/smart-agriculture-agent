// js/map.js — 3. 本地 Canvas WebGIS 地图引擎（投影/底图/渲染/交互）
// 依赖：data.js（state 等）；运行时调用 views 的 selectPlot。

    /**
     * ============================================================================
     * 3. 本地矢量/栅格 WebGIS 地图引擎（纯 Canvas，零外部 API / Carto）
     * ============================================================================
     */
    const canvas = document.getElementById('map-canvas');
    const ctx = canvas.getContext('2d');

    function resizeCanvas() {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderMap();
    }

    function worldToScreen(wx, wy) {
      const rect = canvas.getBoundingClientRect();
      // 略微向右偏移中心，避开左侧固定面板视觉遮挡
      const viewCenterBiasX = state.activeView === 'soil' ? 25 : 75;
      const viewCenterBiasY = state.activeView === 'soil' ? -35 : 0;
      const cx = rect.width * 0.5 + viewCenterBiasX + state.camera.offsetX;
      const cy = rect.height * 0.5 + viewCenterBiasY + state.camera.offsetY;
      return {
        x: cx + wx * state.camera.zoom,
        y: cy + wy * state.camera.zoom
      };
    }

    function screenToWorld(sx, sy) {
      const rect = canvas.getBoundingClientRect();
      const viewCenterBiasX = state.activeView === 'soil' ? 25 : 75;
      const viewCenterBiasY = state.activeView === 'soil' ? -35 : 0;
      const cx = rect.width * 0.5 + viewCenterBiasX + state.camera.offsetX;
      const cy = rect.height * 0.5 + viewCenterBiasY + state.camera.offsetY;
      return {
        x: (sx - cx) / state.camera.zoom,
        y: (sy - cy) / state.camera.zoom
      };
    }

    function flyToWorld(wx, wy, targetZoom = 1.25) {
      if (state.flyAnimId) cancelAnimationFrame(state.flyAnimId);
      const startX = state.camera.offsetX;
      const startY = state.camera.offsetY;
      const startZ = state.camera.zoom;
      const goalX = -wx * targetZoom;
      const goalY = -wy * targetZoom;
      const duration = 520;
      const t0 = performance.now();

      const step = (now) => {
        const p = Math.min(1, (now - t0) / duration);
        const ease = 1 - Math.pow(1 - p, 3);
        state.camera.offsetX = startX + (goalX - startX) * ease;
        state.camera.offsetY = startY + (goalY - startY) * ease;
        state.camera.zoom = startZ + (targetZoom - startZ) * ease;
        updateZoomLabel();
        renderMap();
        if (p < 1) {
          state.flyAnimId = requestAnimationFrame(step);
        }
      };
      state.flyAnimId = requestAnimationFrame(step);
    }

    function resetCamera() {
      flyToWorld(0, 0, 1);
    }

    function updateZoomLabel() {
      document.getElementById('zoom-level-text').textContent = `${Math.round(state.camera.zoom * 100)}%`;
    }

    // 绘制本地路网、河流与模拟卫星影像底图
    function drawLocalBasemap(width, height) {
      ctx.save();

      if (state.satelliteMode) {
        // 模拟高分遥感卫星影像底图（纯本地生成）
        const satGrad = ctx.createLinearGradient(0, 0, width, height);
        satGrad.addColorStop(0, '#364d32');
        satGrad.addColorStop(0.5, '#2b3f28');
        satGrad.addColorStop(1, '#1f301d');
        ctx.fillStyle = satGrad;
        ctx.fillRect(0, 0, width, height);

        // 卫星纹理细网格
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        const step = 48 * state.camera.zoom;
        for (let gx = (state.camera.offsetX % step + step) % step; gx < width; gx += step) {
          ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, height); ctx.stroke();
        }
        for (let gy = (state.camera.offsetY % step + step) % step; gy < height; gy += step) {
          ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(width, gy); ctx.stroke();
        }
      } else {
        // 浅色地图底图（无任何外部瓦片与 API 提示）
        ctx.fillStyle = '#f4f6f2';
        ctx.fillRect(0, 0, width, height);

        // 周边浅绿林带/绿地斑块
        const greenZones = [
          { x: -640, y: -220, w: 180, h: 120 },
          { x: 520, y: -290, w: 210, h: 140 },
          { x: 540, y: 180, w: 190, h: 150 },
          { x: -680, y: 240, w: 200, h: 130 }
        ];
        ctx.fillStyle = '#e3eedc';
        greenZones.forEach((z) => {
          const p = worldToScreen(z.x, z.y);
          ctx.beginPath();
          ctx.roundRect(p.x, p.y, z.w * state.camera.zoom, z.h * state.camera.zoom, 18);
          ctx.fill();
        });

        // 周边道路网（主干道、支路、灌溉渠）
        const roadPaths = [
          [[-1200, -345], [0, -355], [1200, -335]],
          [[-1200, 330], [0, 315], [1200, 345]],
          [[-445, -900], [-455, 0], [-435, 900]],
          [[455, -900], [465, 0], [448, 900]],
          [[-1200, -90], [1200, -110]],
          [[140, -900], [160, 900]]
        ];

        // 道路外描边
        ctx.strokeStyle = '#e5dcc3';
        ctx.lineWidth = 7 * state.camera.zoom;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        roadPaths.forEach((path) => {
          ctx.beginPath();
          path.forEach(([wx, wy], idx) => {
            const sp = worldToScreen(wx, wy);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.stroke();
        });

        // 道路内芯
        ctx.strokeStyle = '#fffdf7';
        ctx.lineWidth = 4 * state.camera.zoom;
        roadPaths.forEach((path) => {
          ctx.beginPath();
          path.forEach(([wx, wy], idx) => {
            const sp = worldToScreen(wx, wy);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.stroke();
        });

        // 左侧灌溉河道
        ctx.strokeStyle = '#9ecae1';
        ctx.lineWidth = 6 * state.camera.zoom;
        ctx.beginPath();
        const riverPts = [[-520, -700], [-495, -240], [-515, 160], [-470, 680]];
        riverPts.forEach(([wx, wy], idx) => {
          const sp = worldToScreen(wx, wy);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.stroke();

        // 地名与道路标注
        ctx.fillStyle = '#7c8b82';
        ctx.font = `${Math.max(10, Math.round(11 * state.camera.zoom))}px "Noto Sans SC", sans-serif`;
        const labels = [
          { text: '北灌渠干路', x: -120, y: -375 },
          { text: '南田环路', x: 60, y: 355 },
          { text: '西河灌溉渠', x: -565, y: 40 },
          { text: '东农机道', x: 485, y: -20 }
        ];
        labels.forEach((lb) => {
          const sp = worldToScreen(lb.x, lb.y);
          ctx.fillText(lb.text, sp.x, sp.y);
        });
      }

      ctx.restore();
    }

    // 根据当前视图决定每个区块的填充颜色
    function getPlotFillColor(plot) {
      if (state.activeView === 'monitoring') {
        if (!state.monShowNdvi) return 'rgba(148, 163, 184, 0.35)';
        if (plot.ndvi >= 78) return '#4ea854';
        if (plot.ndvi >= 68) return '#e5dc5c';
        if (plot.ndvi >= 55) return '#e69646';
        return '#9ac7c4';
      }

      if (state.activeView === 'soil') {
        if (state.soilMetric === 'moisture') {
          if (plot.moisture >= 55) return '#4ea854';
          if (plot.moisture >= 45) return '#9bc96b';
          return '#e69646';
        }
        if (state.soilMetric === 'fertility') {
          if (plot.fertility === '高') return '#4ea854';
          if (plot.fertility === '中') return '#e5dc5c';
          return '#e69646';
        }
        // pH 值区间着色
        if (plot.ph >= 6.5 && plot.ph <= 7.2) return '#57a85d';
        return '#e5dc5c';
      }

      if (state.activeView === 'yield') {
        if (plot.yieldPerMu >= 600) return '#3b8e43';
        if (plot.yieldPerMu >= 520) return '#78be66';
        if (plot.yieldPerMu > 0) return '#e5dc5c';
        return '#cbd5e1';
      }

      return (STATUS_PALETTE[plot.status] || STATUS_PALETTE['健康']).fill;
    }

    function isPlotMatchedByFilter(plot) {
      const kw = state.searchKeyword.trim().toLowerCase();
      const matchCrop = state.filterCrop === '全部' || plot.crop === state.filterCrop;
      const matchStatus = state.filterStatus === '全部' || plot.status === state.filterStatus;
      const matchKw = !kw ||
        plot.code.toLowerCase().includes(kw) ||
        plot.crop.toLowerCase().includes(kw) ||
        plot.status.toLowerCase().includes(kw);
      return matchCrop && matchStatus && matchKw;
    }

    function renderMap() {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      // 1. 底图
      drawLocalBasemap(w, h);

      // 2. 片区外围虚线边界
      const outerPts = [
        projectFieldPoint(-0.01, -0.01),
        projectFieldPoint(0.5, -0.012),
        projectFieldPoint(1.01, -0.01),
        projectFieldPoint(1.015, 0.5),
        projectFieldPoint(1.01, 1.01),
        projectFieldPoint(0.5, 1.012),
        projectFieldPoint(-0.01, 1.01),
        projectFieldPoint(-0.012, 0.5)
      ];
      ctx.save();
      ctx.strokeStyle = state.satelliteMode ? '#a7f3d0' : '#3d6b43';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      outerPts.forEach((pt, idx) => {
        const sp = worldToScreen(pt.x, pt.y);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // 3. 逐个绘制地块多边形
      state.plots.forEach((plot) => {
        const matched = state.activeView === 'overview' ? isPlotMatchedByFilter(plot) : true;
        const isSelected = plot.code === state.selectedPlotCode;
        const isHovered = plot.code === state.hoveredPlotCode;

        ctx.save();
        ctx.beginPath();
        plot.polygon.forEach((pt, idx) => {
          const sp = worldToScreen(pt.x, pt.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();

        // 半透明填充，使周边路网与地形细节自然透出
        ctx.globalAlpha = !matched ? 0.16 : isSelected ? 0.94 : isHovered ? 0.88 : 0.78;
        ctx.fillStyle = getPlotFillColor(plot);
        ctx.fill();

        // 格网边界线
        const showGrid = state.activeView !== 'monitoring' || state.monShowGrid;
        if (showGrid) {
          ctx.globalAlpha = matched ? 0.92 : 0.25;
          ctx.strokeStyle = isSelected ? '#14532d' : '#ffffff';
          ctx.lineWidth = isSelected ? 3 : 1.7;
          ctx.stroke();
        }

        // 作物监测视图下的“异常标注”徽记
        if (state.activeView === 'monitoring' && state.monShowAnomaly && plot.status === '异常') {
          const cScreen = worldToScreen(plot.center.x, plot.center.y);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#ea580c';
          ctx.beginPath();
          ctx.arc(cScreen.x, cScreen.y, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', cScreen.x, cScreen.y + 0.5);
        }

        // 巡检视图下的区块编号标签
        if (state.activeView === 'inspection' && (plot.code === 'A-02' || plot.code === 'B-05' || plot.code === 'A-11' || isSelected)) {
          const cScreen = worldToScreen(plot.center.x, plot.center.y);
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.beginPath();
          ctx.roundRect(cScreen.x - 18, cScreen.y - 9, 36, 18, 5);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(plot.code, cScreen.x, cScreen.y + 0.5);
        }

        ctx.restore();
      });

      // 4. 在“巡检任务”视图绘制蓝色巡检路线与“当前位置”标记
      if (state.activeView === 'inspection') {
        const pStart = projectFieldPoint(0.22, 0.68);
        const pWay1 = projectFieldPoint(0.45, 0.72);
        const pWay2 = projectFieldPoint(0.56, 0.48);
        const pEnd = projectFieldPoint(0.36, 0.28);

        const s0 = worldToScreen(pStart.x, pStart.y);
        const s1 = worldToScreen(pWay1.x, pWay1.y);
        const s2 = worldToScreen(pWay2.x, pWay2.y);
        const s3 = worldToScreen(pEnd.x, pEnd.y);

        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.bezierCurveTo(s1.x, s1.y, s2.x, s2.y, s3.x, s3.y);
        ctx.stroke();

        // “当前位置”深灰胶囊标记
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.roundRect(s0.x - 36, s0.y - 26, 72, 22, 6);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('当前位置', s0.x, s0.y - 15);

        // 终点标记点
        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.arc(s3.x, s3.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 点在多边形内判定（射线法）
    function pointInPolygon(wx, wy, poly) {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x, yi = poly[i].y;
        const xj = poly[j].x, yj = poly[j].y;
        const intersect = ((yi > wy) !== (yj > wy)) &&
          (wx < ((xj - xi) * (wy - yi)) / (yj - yi + 1e-9) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    }

    // 地图鼠标/触摸交互（拖拽平移 + 滚轮缩放 + 点击选中地块）
    canvas.addEventListener('mousedown', (e) => {
      state.isDragging = true;
      state.dragMoved = false;
      state.dragStart = { x: e.clientX, y: e.clientY };
      state.camStart = { x: state.camera.offsetX, y: state.camera.offsetY };
    });

    window.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (state.isDragging) {
        const dx = e.clientX - state.dragStart.x;
        const dy = e.clientY - state.dragStart.y;
        if (Math.hypot(dx, dy) > 4) state.dragMoved = true;
        state.camera.offsetX = state.camStart.x + dx;
        state.camera.offsetY = state.camStart.y + dy;
        renderMap();
        return;
      }

      // 悬停检测
      const worldPt = screenToWorld(sx, sy);
      const hit = state.plots.find((p) => pointInPolygon(worldPt.x, worldPt.y, p.polygon));
      const tooltip = document.getElementById('map-hover-tooltip');

      if (hit) {
        state.hoveredPlotCode = hit.code;
        canvas.style.cursor = 'pointer';
        document.getElementById('tt-code').textContent = hit.code;
        document.getElementById('tt-status').textContent = hit.status;
        document.getElementById('tt-sub').textContent = `${hit.crop} · ${hit.area}亩 · 湿度 ${hit.moisture}%`;
        tooltip.style.left = `${e.clientX + 14}px`;
        tooltip.style.top = `${e.clientY + 14}px`;
        tooltip.classList.remove('hidden');
      } else {
        state.hoveredPlotCode = null;
        canvas.style.cursor = 'grab';
        tooltip.classList.add('hidden');
      }
      renderMap();
    });

    window.addEventListener('mouseup', (e) => {
      if (!state.isDragging) return;
      state.isDragging = false;
      if (!state.dragMoved) {
        const rect = canvas.getBoundingClientRect();
        const worldPt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const hit = state.plots.find((p) => pointInPolygon(worldPt.x, worldPt.y, p.polygon));
        if (hit) {
          selectPlot(hit.code, { fly: false });
        }
      }
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      state.camera.zoom = Math.min(2.6, Math.max(0.65, state.camera.zoom * factor));
      updateZoomLabel();
      renderMap();
    }, { passive: false });

    // 缩放与底图快捷按钮
    document.getElementById('zoom-in-btn').addEventListener('click', () => {
      state.camera.zoom = Math.min(2.6, state.camera.zoom * 1.18);
      updateZoomLabel();
      renderMap();
    });
    document.getElementById('zoom-out-btn').addEventListener('click', () => {
      state.camera.zoom = Math.max(0.65, state.camera.zoom * 0.85);
      updateZoomLabel();
      renderMap();
    });

    function toggleSatellite(forceVal) {
      state.satelliteMode = typeof forceVal === 'boolean' ? forceVal : !state.satelliteMode;
      const btn = document.getElementById('map-basemap-toggle');
      btn.textContent = state.satelliteMode ? '卫星影像' : '路网底图';
      renderMap();
    }

    document.getElementById('map-basemap-toggle').addEventListener('click', () => toggleSatellite());
    document.getElementById('rail-toggle-satellite').addEventListener('click', () => {
      toggleSatellite();
      showToast(state.satelliteMode ? '已切换至模拟卫星影像底图' : '已切换至本地路网底图');
    });
