# -*- coding: utf-8 -*-
"""backend/agent/core/svg.py — 可视化图片生成（移植自前端 agent-core.js）"""


def gauge_svg(value, label, unit):
    color = "#e69646" if value < 45 else ("#e8df63" if value < 55 else "#2e7d32")
    half = 3.1415926 * 90
    frac = min(1.0, max(0.0, value / 100))
    return f"""
    <svg viewBox="0 0 240 150" width="260" height="163">
      <path d="M 30 120 A 90 90 0 0 1 210 120" fill="none" stroke="#eef2ee" stroke-width="14" stroke-linecap="round"/>
      <path d="M 30 120 A 90 90 0 0 1 210 120" fill="none" stroke="{color}" stroke-width="14" stroke-linecap="round"
            stroke-dasharray="{half * frac:.1f} {half:.1f}"/>
      <line x1="30" y1="120" x2="30" y2="112" stroke="#cbd5e1" stroke-width="2"/>
      <line x1="120" y1="30" x2="120" y2="38" stroke="#cbd5e1" stroke-width="2"/>
      <line x1="210" y1="120" x2="210" y2="112" stroke="#cbd5e1" stroke-width="2"/>
      <text x="120" y="102" text-anchor="middle" font-size="30" font-weight="700" fill="#1e293b">{value}{unit}</text>
      <text x="120" y="128" text-anchor="middle" font-size="12" fill="#64748b">{label}</text>
      <text x="30" y="142" text-anchor="middle" font-size="9" fill="#94a3b8">0</text>
      <text x="120" y="146" text-anchor="middle" font-size="9" fill="#94a3b8">50</text>
      <text x="210" y="142" text-anchor="middle" font-size="9" fill="#94a3b8">100</text>
    </svg>"""


def bar_mini_svg(items, label_key):
    max_val = max((i["val"] for i in items), default=1) or 1
    rows = []
    for idx, i in enumerate(items):
        color = "#e69646" if i.get("low") else "#2e7d32"
        w = max(8, (i["val"] / max_val) * 150)
        rows.append(f"""
      <g transform="translate(0, {idx * 26})">
        <text x="0" y="14" font-size="11" font-weight="600" fill="#1e293b">{i['code']}</text>
        <rect x="56" y="5" width="150" height="12" rx="6" fill="#f1f5f1"/>
        <rect x="56" y="5" width="{w:.0f}" height="12" rx="6" fill="{color}"/>
        <text x="216" y="15" font-size="11" fill="#64748b">{i['val']}{i.get('unit', '')}</text>
      </g>""")
    return f"""
    <svg viewBox="0 0 300 {len(items) * 26 + 4}" width="300" height="{len(items) * 26 + 4}">
      <text x="0" y="-2" font-size="10" fill="#94a3b8">{label_key}</text>
      {''.join(rows)}
    </svg>"""


def yield_bar_svg(crops):
    max_val = max((c["avg"] for c in crops), default=1) or 1
    bars = []
    for i, c in enumerate(crops):
        h = (c["avg"] / max_val) * 70
        bars.append(f"""
      <g transform="translate({20 + i * 90}, 0)">
        <rect x="12" y="{86 - h}" width="46" height="{h}" rx="6" fill="{c['color']}" fill-opacity="0.9"/>
        <text x="35" y="{80 - h}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e293b">{c['avg']}</text>
        <text x="35" y="106" text-anchor="middle" font-size="11" fill="#64748b">{c['name']}</text>
      </g>""")
    return f"""
    <svg viewBox="0 0 300 120" width="300" height="120">
      <text x="0" y="-2" font-size="10" fill="#94a3b8">作物平均亩产（斤/亩）</text>
      {''.join(bars)}
    </svg>"""


def field_photo_svg():
    return """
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
    </svg>"""
