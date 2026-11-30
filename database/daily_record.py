# -*- coding: utf-8 -*-
"""database/daily_record.py — 每日数据采集 CLI（薄封装）
采集逻辑已迁移到数据端 backend/data/collector.py（定时服务）；本脚本保留命令行用法：
    python database/daily_record.py                # 采集今天（跟随真实日期）
    python database/daily_record.py --day MM-DD    # 采集指定日期（真实天气，过去日期走历史接口）
    python database/daily_record.py --day MM-DD --force  # 重采
"""
import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.normpath(os.path.join(HERE, "..", "backend", "data")))

import collector  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description="每日数据采集（调用数据端采集逻辑）")
    parser.add_argument("--day", help="目标日期 MM-DD（缺省 = 今天）")
    parser.add_argument("--force", action="store_true", help="该日已有数据则清除后重新采集")
    args = parser.parse_args()

    day = args.day or collector.today_mmdd()
    result = collector.collect_day(day, "上海", args.force)
    if not result.get("ok"):
        print(result.get("error") or "采集失败")
        sys.exit(1)
    if result.get("skipped"):
        print(f"{day} 已有数据，跳过。如需重采加 --force")
        return
    print(f"采集完成：{day} 已入 data_days，天气来源={result.get('weatherSource')}，"
          f"地块 {result.get('plots')} 个，传感器读数 {result.get('readings')} 条")


if __name__ == "__main__":
    main()
