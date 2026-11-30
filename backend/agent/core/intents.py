# -*- coding: utf-8 -*-
"""backend/agent/core/intents.py — 意图解析（移植自前端 agent-core.js）"""
import re

PLOT_CODE_RE = re.compile(r"(?<![A-Za-z0-9])([AB])\s*-?\s*(\d{1,2})(?!\d)", re.IGNORECASE)

INTENT_RULES = [
    ("water", re.compile(r"缺水|干旱|墒情|湿度|灌溉|补水|浇水")),
    ("pest", re.compile(r"病虫|病害|虫害|病斑|锈病|虫")),
    ("fert", re.compile(r"施肥|肥力|养分|追肥|钾肥|氮肥")),
    ("yield", re.compile(r"产量|收成|预估|亩产|总产")),
    ("weather", re.compile(r"天气|下雨|降水|气温|预报|风")),
    ("growth", re.compile(r"长势|ndvi|生长|物候|阶段|拔节|抽穗|灌浆")),
    ("plotadd", re.compile(r"新增|添加|登记|加入.*地块|建块|加一块")),
    ("help", re.compile(r"帮助|你好|能做什么|功能|怎么用")),
]


def parse_query(q: str):
    m = PLOT_CODE_RE.search(q)
    # 归一化为标准编号 A-15（兼容 a15 / A15 / b5 等写法）
    code = f"{m.group(1).upper()}-{int(m.group(2)):02d}" if m else None
    intents = [name for name, pattern in INTENT_RULES if pattern.search(q)]
    return {"code": code, "intents": intents if intents else ["fallback"]}
