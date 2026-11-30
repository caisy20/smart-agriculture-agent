# -*- coding: utf-8 -*-
"""backend/agent/core/answers.py — 回答生成（纯逻辑，移植自前端 agent-core.js）
输出动作以 {skill, label, args} 提案形式给出，策略判定由能力网关（gate.py）完成。
"""
from core.geometry import build_plot_for_add
from core.intents import parse_query
from core.svg import bar_mini_svg, field_photo_svg, gauge_svg, yield_bar_svg
from skills.registry import KB_REFS

CROP_COLORS = {"小麦": "#e8df63", "玉米": "#2e7d32", "大豆": "#57a85d"}


def _action(skill, label, args):
    return {"skill": skill, "label": label, "args": args}


def build_answer(q: str, plots: list, weather_today: dict, weather_week: list):
    parsed = parse_query(q)
    code = parsed["code"]
    intent = parsed["intents"][0]
    plot = next((p for p in plots if p["code"] == code), None) if code else None

    # ---- 新增地块（plot.add 能力提案，默认禁止，需授权） ----
    if intent == "plotadd":
        new_plot = build_plot_for_add(plots)
        return {
            "text": f"我可以将一个新地块加入数字台账。拟新增：\n\n{new_plot['code']}（{new_plot['crop']} · {new_plot['area']}亩 · {new_plot['phenology']}）\n\n注意：这是对系统台账的写操作，需要「地块增加」能力授权。你可以在下方确认，或在能力管理中调整该权限。",
            "kb": None,
            "actions": [_action("plot.add",
                                f"新增地块 {new_plot['code']}（{new_plot['crop']} · {new_plot['area']}亩）",
                                {"plot": new_plot})],
        }

    # ---- 帮助 ----
    if intent == "help":
        return {
            "text": "我是农田智能助手，可以实时查询田间数据并给出建议。你可以这样问我：\n\n· 「B-05 是否缺水？」—— 墒情诊断与补水方案\n· 「A-11 病虫害情况如何？」—— 长势与病虫害风险分析\n· 「A-02 需要施肥吗？」—— 肥力与养分诊断\n· 「今年总产量预估多少？」—— 产量模型测算\n· 「今天天气怎么样？」—— 气象实况与预报\n· 「新增一块地」—— 地块入册（需授权）\n\n我的所有操作都受能力网关管控，可在输入框左侧的护盾按钮中查看与调整权限。",
            "kb": None, "actions": [],
        }

    # ---- 天气 ----
    if intent == "weather":
        w = weather_today or {}
        week_lines = [f"· {'今天' if d['day'] == '06-02' else d['day']} {d['cond']} {d.get('temp_low') or d.get('low')}~{d.get('temp_high') or d.get('high')}℃"
                      for d in (weather_week or [])]
        tip = "提示：未来降水概率较高，露天晾晒与喷药作业建议避开。" if (w.get("rain_prob") or 0) >= 50 \
            else "近期以晴到多云为主，适宜安排田间作业。"
        return {
            "text": f"今日（{w.get('day', '06-02')}）{w.get('cond', '—')}，气温 {w.get('temp_low', '—')}~{w.get('temp_high', '—')}℃，"
                    f"体感 {w.get('feels', '—')}℃，{w.get('wind_dir', '—')} {w.get('wind_level', '—')}级，"
                    f"降水概率 {w.get('rain_prob', '—')}%，近 24h 降水 {w.get('rain24h', '—')}mm，日照 {w.get('sunshine', '—')}h。\n\n"
                    f"未来 7 天预报：\n" + "\n".join(week_lines) + f"\n\n{tip}",
            "kb": KB_REFS["weather"], "actions": [],
        }

    # ---- 产量 ----
    if intent == "yield":
        if plot:
            total = plot["yieldPerMu"] * plot["area"] / 2000
            return {
                "text": f"{plot['code']}（{plot['crop']} · {plot['area']}亩 · {plot['phenology'] or '—'}）："
                        f"预估亩产 {plot['yieldPerMu']} 斤/亩，区块总产约 {total:.2f} 吨，预计收获期 {plot['harvestDate']}。"
                        f"当前长势 {plot['status']}，NDVI {plot['ndvi']}。",
                "kb": KB_REFS["yield"],
                "actions": [_action("event.write", "将产量测算写入事件台账", {
                    "plotCode": plot["code"], "title": f"{plot['code']} 产量测算",
                    "desc": f"预估亩产 {plot['yieldPerMu']} 斤/亩，区块总产约 {total:.2f} 吨，收获期 {plot['harvestDate']}。",
                    "level": "info"})],
            }
        active = [p for p in plots if p["yieldPerMu"] > 0]
        total_tons = sum(p["yieldPerMu"] * p["area"] / 2000 for p in active)
        avg_mu = round(sum(p["yieldPerMu"] for p in active) / len(active)) if active else 0
        by_crop = []
        for name in ("小麦", "玉米", "大豆"):
            lst = [p for p in active if p["crop"] == name]
            by_crop.append({"name": name, "color": CROP_COLORS[name],
                            "avg": round(sum(p["yieldPerMu"] for p in lst) / len(lst)) if lst else 0})
        return {
            "text": f"全田 {len(active)} 个在种区块，预计总产 {total_tons:.1f} 吨，平均亩产 {avg_mu} 斤/亩。"
                    f"分作物看：小麦 {by_crop[0]['avg']} 斤/亩、玉米 {by_crop[1]['avg']} 斤/亩、大豆 {by_crop[2]['avg']} 斤/亩。",
            "image": yield_bar_svg(by_crop),
            "kb": KB_REFS["yield"],
            "actions": [_action("event.write", "将产量测算写入事件台账", {
                "plotCode": None, "title": "全田产量测算",
                "desc": f"预计总产 {total_tons:.1f} 吨，平均亩产 {avg_mu} 斤/亩。", "level": "info"})],
        }

    # ---- 墒情 / 缺水 ----
    if intent == "water":
        if plot:
            m = plot["moisture"]
            if m < 45:
                verdict = "已低于 45% 的适宜下限，属于偏旱状态"
                need = round((55 - m) * 0.8 * plot["area"])
                advice = f"建议 48 小时内滴灌补水约 {need}m³（按 {plot['area']} 亩、目标墒情 55% 估算），灌溉后 24h 复查墒情；若滴灌带出现出水不均，请顺带检查堵塞情况。"
            elif m < 55:
                verdict = "处于适宜区间下沿，略有偏干"
                advice = f"可少量补水 {round((55 - m) * 0.6 * plot['area'])}m³ 或暂缓观察 1-2 天；" \
                         f"{plot['phenology'] + '需水量大，' if plot['phenology'] else ''}若未来无有效降水建议优先安排。"
            else:
                verdict = "墒情正常，暂无需补水"
                advice = f"保持现有灌溉节奏即可，注意 {plot['phenology'] or '当前阶段'}对水分的消耗变化。"
            actions = []
            if m < 55:
                actions.append(_action("task.create", f"为 {plot['code']} 生成补水任务",
                                       {"plotCode": plot["code"], "type": "补水", "plannedWindow": "16:00-17:30"}))
            actions.append(_action("event.write", "将墒情诊断写入事件台账", {
                "plotCode": plot["code"], "title": f"{plot['code']} 墒情诊断",
                "desc": f"土壤湿度 {m}%，{verdict}。{advice}", "level": "warn" if m < 45 else "info"}))
            return {
                "text": f"{plot['code']}（{plot['crop']} · {plot['phenology'] or '—'} · {plot['area']}亩）当前土壤湿度 {m}%，{verdict}。\n\n{advice}",
                "image": gauge_svg(m, f"{plot['code']} 土壤湿度", "%"),
                "kb": KB_REFS["water"], "actions": actions,
            }
        low_list = sorted(plots, key=lambda p: p["moisture"])[:5]
        lowest = low_list[0]
        lines = [f"· {p['code']} {p['moisture']}%（{p['crop']}{' · ' + p['phenology'] if p['phenology'] else ''}）" for p in low_list]
        actions = []
        if lowest["moisture"] < 45:
            actions.append(_action("task.create", f"为 {lowest['code']} 生成补水任务",
                                   {"plotCode": lowest["code"], "type": "补水", "plannedWindow": "16:00-17:30"}))
        actions.append(_action("event.write", "将墒情诊断写入事件台账", {
            "plotCode": None, "title": "全田墒情诊断",
            "desc": "墒情最低的 5 个区块：" + "、".join(f"{p['code']} {p['moisture']}%" for p in low_list) + "。",
            "level": "warn" if lowest["moisture"] < 45 else "info"}))
        return {
            "text": f"全田墒情最低的 5 个区块如下（最低 {lowest['code']}：{lowest['moisture']}%）：\n\n" +
                    "\n".join(lines) +
                    f"\n\n低于 45% 的区块建议尽快补水；{lowest['moisture']}% 已明显偏旱。",
            "image": bar_mini_svg([{"code": p["code"], "val": p["moisture"], "unit": "%", "low": p["moisture"] < 45} for p in low_list], "墒情最低 5 区块（%）"),
            "kb": KB_REFS["water"], "actions": actions,
        }

    # ---- 病虫害 ----
    if intent == "pest":
        if plot:
            risk = plot["status"] == "异常" or plot["ndvi"] < 65
            pest_name = {"小麦": "叶锈病", "玉米": "大斑病/玉米螟", "大豆": "食心虫/霜霉病"}.get(plot["crop"], "常见病虫害")
            text = (f"{plot['code']}（{plot['crop']}）NDVI {plot['ndvi']}、状态「{plot['status']}」，长势指标偏弱，"
                    f"存在病虫害风险，重点排查{pest_name}。建议现场复核病斑形态后，按手册对症防治；严重区域可先行隔离处理。") if risk else \
                (f"{plot['code']}（{plot['crop']}）NDVI {plot['ndvi']}、状态「{plot['status']}」，暂未发现明显病虫害特征。保持每周例行巡查即可。")
            actions = []
            if risk:
                actions.append(_action("task.create", f"为 {plot['code']} 生成病虫害复查任务",
                                       {"plotCode": plot["code"], "type": "病虫害", "plannedWindow": "明日 09:00-10:30"}))
            actions.append(_action("event.write", "将诊断写入事件台账", {
                "plotCode": plot["code"], "title": f"{plot['code']} 病虫害诊断", "desc": text,
                "level": "warn" if risk else "info"}))
            return {"text": text, "image": field_photo_svg(), "kb": KB_REFS["pest"], "actions": actions}
        risk_list = sorted((p for p in plots if p["status"] == "异常"), key=lambda p: p["ndvi"])[:5]
        lines = [f"· {p['code']} {p['crop']} NDVI {p['ndvi']}（{p['advice']}）" for p in risk_list]
        actions = []
        if risk_list:
            actions.append(_action("task.create", f"为 {risk_list[0]['code']} 生成病虫害复查任务",
                                   {"plotCode": risk_list[0]["code"], "type": "病虫害", "plannedWindow": "明日 09:00-10:30"}))
        actions.append(_action("event.write", "将诊断写入事件台账", {
            "plotCode": None, "title": "全田病虫害风险诊断",
            "desc": f"{sum(1 for p in plots if p['status'] == '异常')} 个区块标记异常，按 NDVI 从低到高安排复查。",
            "level": "warn"}))
        return {
            "text": f"当前有 {sum(1 for p in plots if p['status'] == '异常')} 个区块标记为「异常」。NDVI 最低的：\n\n" +
                    "\n".join(lines) + "\n\n建议按 NDVI 从低到高安排复查顺序。",
            "image": bar_mini_svg([{"code": p["code"], "val": p["ndvi"], "low": p["ndvi"] < 65} for p in risk_list], "异常区块 NDVI"),
            "kb": KB_REFS["pest"],
            "actions": actions,
        }

    # ---- 施肥 ----
    if intent == "fert":
        if plot:
            low_fert = plot["fertility"] == "低"
            text = (f"{plot['code']}（{plot['crop']}）肥力等级「{plot['fertility']}」，pH {plot['ph']}，有机质 {plot['organic']}%。" +
                    ("肥力偏低，建议结合灌水追施速效肥；" if low_fert else "肥力尚可，按计划维持常规施肥即可；") +
                    f"pH {'处于适宜区间' if 6.5 <= plot['ph'] <= 7.2 else '需注意调节酸碱度'}。")
            return {"text": text, "kb": KB_REFS["fert"],
                    "actions": [_action("event.write", "将诊断写入事件台账", {
                        "plotCode": plot["code"], "title": f"{plot['code']} 肥力诊断", "desc": text, "level": "info"})]}
        low_fert = [p for p in plots if p["fertility"] == "低"]
        names = "、".join(p["code"] for p in low_fert[:8]) + (" 等" if len(low_fert) > 8 else "")
        text = f"全田肥力「低」的区块共 {len(low_fert)} 个：{names}。建议结合下次灌水安排追肥，具体用量按《测土配方施肥指南》执行。"
        return {"text": text, "kb": KB_REFS["fert"],
                "actions": [_action("event.write", "将诊断写入事件台账", {
                    "plotCode": None, "title": "全田肥力诊断",
                    "desc": f"肥力「低」区块 {len(low_fert)} 个，建议结合灌水追肥。", "level": "info"})]}

    # ---- 长势 / NDVI / 物候 ----
    if intent == "growth":
        if plot:
            level = "优" if plot["ndvi"] >= 78 else "正常" if plot["ndvi"] >= 68 else "偏弱" if plot["ndvi"] >= 55 else "弱"
            return {
                "text": f"{plot['code']}（{plot['crop']}）当前处于{plot['phenology'] or '—'}，NDVI {plot['ndvi']}（{level}），"
                        f"状态「{plot['status']}」。{plot['advice']}。",
                "image": gauge_svg(plot["ndvi"], f"{plot['code']} NDVI", ""),
                "kb": KB_REFS["growth"],
                "actions": [_action("event.write", "将长势分析写入事件台账", {
                    "plotCode": plot["code"], "title": f"{plot['code']} 长势分析",
                    "desc": f"NDVI {plot['ndvi']}（{level}），{plot['phenology'] or '—'}，状态「{plot['status']}」。", "level": "info"})],
            }
        avg = round(sum(p["ndvi"] for p in plots) / len(plots))
        from collections import Counter
        stage = Counter(p["phenology"] or "休耕" for p in plots)
        stage_text = " · ".join(f"{k} {v} 块" for k, v in stage.most_common())
        return {
            "text": f"全田平均 NDVI {avg}。物候期分布：{stage_text}。整体长势良好，重点跟踪 NDVI 低于 65 的区块。",
            "kb": KB_REFS["growth"], "actions": [],
        }

    # ---- 兜底 ----
    return {
        "text": "我没有完全理解你的问题。你可以试试：「B-05 是否缺水？」「A-11 病虫害情况如何？」"
                "「今年总产量预估多少？」「今天天气怎么样？」「新增一块地」——我会实时查询田间数据后作答。",
        "kb": None, "actions": [],
    }
