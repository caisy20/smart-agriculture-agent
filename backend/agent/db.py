# -*- coding: utf-8 -*-
"""backend/agent/db.py — Agent 端数据库访问（对话/权限/技能/知识索引）"""
import pymysql
from pymysql.cursors import DictCursor

from config import DB_CONFIG


def get_conn():
    return pymysql.connect(**DB_CONFIG, cursorclass=DictCursor, autocommit=True)


def fetch_all(sql, params=None):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params or ())
            return cur.fetchall()


def fetch_one(sql, params=None):
    rows = fetch_all(sql, params)
    return rows[0] if rows else None


def execute(sql, params=None):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params or ())
            return cur.lastrowid
