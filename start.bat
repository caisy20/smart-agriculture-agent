@echo off
rem ============================================================
rem  农田数字化管理平台 · 一键启动
rem  业务端 8000 + Agent 端 8001 + 数据采集端 8002
rem  依赖：MySQL 已启动（farmdb 已初始化）、Python + fastapi/uvicorn/pymysql
rem ============================================================
echo [1/4] 启动传统业务端 (http://127.0.0.1:8000) ...
start "farm-business" cmd /k "cd /d %~dp0backend\business && python -m uvicorn main:app --host 127.0.0.1 --port 8000"

echo [2/4] 启动 Agent 端 (http://127.0.0.1:8001) ...
start "farm-agent" cmd /k "cd /d %~dp0backend\agent && python -m uvicorn main:app --host 127.0.0.1 --port 8001"

echo [3/4] 启动数据采集端 (http://127.0.0.1:8002) ...
start "farm-data" cmd /k "cd /d %~dp0backend\data && python -m uvicorn main:app --host 127.0.0.1 --port 8002"

timeout /t 3 /nobreak >nul
echo [4/4] 打开平台首页 ...
start http://127.0.0.1:8000
