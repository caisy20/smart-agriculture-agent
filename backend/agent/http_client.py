# -*- coding: utf-8 -*-
"""backend/agent/http_client.py — 调用业务端 API 的轻量客户端（仅标准库）"""
import json
import urllib.request
import urllib.error

from config import BUSINESS_API


def http_request(method, path, body=None, base=BUSINESS_API):
    url = f"{base}{path}"
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = json.loads(e.read().decode("utf-8")).get("detail", "")
        except Exception:
            pass
        raise RuntimeError(f"业务端请求失败 {method} {path} → {e.code} {detail}") from e


def get_plots():
    return http_request("GET", "/plots")


def get_monitor_summary():
    return http_request("GET", "/monitor/summary")
