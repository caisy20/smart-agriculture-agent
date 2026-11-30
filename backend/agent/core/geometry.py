# -*- coding: utf-8 -*-
"""backend/agent/core/geometry.py — 地块几何生成（与 database/init_db.py 同源）"""
import math


def project_field_point(u, v):
    top_arch = math.sin(u * math.pi) * 34
    right_bulge = math.sin(v * math.pi * 1.15) * 42
    west_cut = math.pow(1 - v, 1.7) * 46
    south_slope = u * 26
    x = -430 + west_cut + u * (875 - west_cut + right_bulge)
    y = 320 - south_slope - v * (640 + top_arch)
    return {"x": round(x, 4), "y": round(y, 4)}  # 与业务端 API 输出一致的 {x, y} 格式


def build_plot_for_add(plots):
    """生成拟新增地块（供 plot.add 能力使用，与前端 agent-core.js 一致）"""
    nums = []
    for p in plots:
        digits = "".join(ch for ch in p["code"] if ch.isdigit())
        if digits:
            nums.append(int(digits))
    next_no = (max(nums) if nums else 0) + 1
    code = f"A-{next_no:02d}"
    u_base = 0.06 + ((next_no * 0.13) % 0.72)
    v_base = 0.62 + ((next_no * 0.07) % 0.18)
    poly = [
        project_field_point(u_base, v_base),
        project_field_point(u_base + 0.07, v_base),
        project_field_point(u_base + 0.07, v_base + 0.08),
        project_field_point(u_base, v_base + 0.08),
    ]
    return {
        "code": code, "crop": "玉米", "area": 4.5, "status": "健康", "moisture": 58,
        "fertility": "高", "ph": 6.8, "organic": 1.4, "temp": 25, "ndvi": 82,
        "time": "刚刚", "advice": "新建区块，已接入自动化监测",
        "yieldPerMu": 620, "phenology": "拔节期", "harvestDate": "2026-09-24",
        "polygon": poly,
        "center": project_field_point(u_base + 0.035, v_base + 0.04),
    }
