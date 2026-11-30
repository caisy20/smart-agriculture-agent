# -*- coding: utf-8 -*-
"""backend/agent/config.py — Agent 端配置"""
import os

DB_CONFIG = dict(
    host="127.0.0.1",
    port=3306,
    user="root",
    password="123456",
    database="farmdb",
    charset="utf8mb4",
)

# 业务端 API（Agent 的田间数据与写操作均经业务端，保持两端解耦）
BUSINESS_API = "http://127.0.0.1:8000/api"

# 知识库资料目录
KB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "knowledge_base")

# 大模型（ModelScope Qwen，OpenAI 兼容接口）
# 可用环境变量覆盖：MODELSCOPE_BASE_URL / MODELSCOPE_API_KEY / MODELSCOPE_MODEL
LLM_BASE_URL = os.environ.get("MODELSCOPE_BASE_URL", "https://api-inference.modelscope.cn/v1")
# 密钥不入库：仅从环境变量读取（本机需设置 MODELSCOPE_API_KEY，见 README）
LLM_API_KEY = os.environ.get("MODELSCOPE_API_KEY", "")
LLM_MODEL = os.environ.get("MODELSCOPE_MODEL", "Qwen/Qwen3.8-Flash-Next")

# 文生图（ModelScope Qwen-Image，与 LLM 同一 base_url/key；异步提交 + 轮询）
IMG_API_BASE = "https://api-inference.modelscope.cn"
IMG_MODEL = os.environ.get("MODELSCOPE_IMG_MODEL", "Qwen/Qwen-Image")
IMG_SAVE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "business", "static", "agent")
IMG_PUBLIC_URL = "http://127.0.0.1:8000/static/agent"
