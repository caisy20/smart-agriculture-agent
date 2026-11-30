# -*- coding: utf-8 -*-
"""backend/agent/kb.py — 知识库：扫描 knowledge_base/ 资料文件并做关键词检索"""
import os

import db
from config import KB_DIR


def _load_docs():
    """加载知识库资料：DB 索引（标题/分类/标签） + 文件内容"""
    docs = []
    for row in db.fetch_all("SELECT id, title, category, file_path, tags FROM knowledge_docs"):
        content = ""
        path = os.path.join(KB_DIR, os.path.basename(row["file_path"]))
        if os.path.exists(path):
            try:
                with open(path, encoding="utf-8") as f:
                    content = f.read()
            except Exception:
                content = ""
        docs.append({
            "id": row["id"],
            "title": row["title"],
            "category": row["category"],
            "tags": (row["tags"] or ""),
            "content": content,
        })
    return docs


def search(q: str, limit: int = 3):
    """简单关键词检索：问题中的关键词（2 字以上）命中标题/标签/正文计分"""
    docs = _load_docs()
    keywords = [ch for ch in set(q) if ch.strip()]  # 单字关键词 + 常见词
    stop = set("的是我你要他她它们吗呢啊了在有没有多少怎么样今天请帮可不可以是否请")
    keywords = [k for k in keywords if k not in stop]
    if not keywords:
        return docs[:limit]

    scored = []
    for d in docs:
        title = d["title"] + " " + d["tags"]
        score = sum(2 for k in keywords if k in title) + sum(1 for k in keywords if k in d["content"][:800])
        if score:
            scored.append((score, d))
    scored.sort(key=lambda x: -x[0])
    results = []
    for score, d in scored[:limit]:
        snippet = d["content"][:120].replace("\n", " ")
        results.append({
            "title": d["title"],
            "category": d["category"],
            "tags": d["tags"],
            "snippet": snippet + "…",
        })
    return results
