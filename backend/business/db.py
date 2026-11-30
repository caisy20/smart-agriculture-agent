# -*- coding: utf-8 -*-
"""backend/business/db.py — pymysql 访问层（每个请求独立连接）"""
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
