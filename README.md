# 农田数字化管理平台

智慧农业 Agent 助手项目的 Web 系统。**四层架构**：前端 / 业务后端（FastAPI）/ Agent 后端（FastAPI）/ MySQL。美术基调见 [参考style.md](./参考style.md)。

## 架构总览

```
frontend/                    前端（沿用现有设计，7 页面，含区块详情页 plot.html）
   │  HTTP（JSON）
backend/business/            传统业务端 FastAPI :8000 —— 托管前端 + 地块/任务/事件/监测/作物 REST API
backend/agent/                Agent 端 FastAPI :8001 —— 对话 + 能力网关（安全中间层）+ 技能 + 知识库
backend/data/                 数据采集端 FastAPI :8002 —— 每天 00:30 定时采集真实数据（跟随真实日期）

   │  MySQL（pymysql）
database/                    farmdb 库表结构与种子数据（MySQL 8，root/123456）
```

### Agent 端内部分层（与前端版同构）
```
core/         Agent 大脑（纯逻辑）：意图解析、回答生成、SVG 图片、地块几何
gate.py       能力网关（安全中间层）：策略三态 allow/ask/deny + 保护总开关，服务端强制鉴权
skills/       技能注册表：数据访问/知识库检索/事件写入/图片输出/任务创建/任务修改/地块增加/地块数据修改
knowledge_base/  知识库资料（markdown：水分管理/病虫害防治/施肥指南/产量模型/物候规范/气象说明）
routers/      /chat /capabilities /execute /knowledge
```
Agent 的田间数据读取与写操作均通过业务端 API 完成，两端解耦、可审计；前端不可绕过网关。

## 目录结构

```
D:\田野
├─ frontend/           # 7 页面（含 plot.html 区块详情）+ css/js（js/api.js 为 API 客户端；后端不可用时自动回退本地种子）
├─ backend/
│  ├─ business/        # config.py / db.py / main.py / routers/{plots,tasks,events,monitor,crop,overview}.py
│  └─ agent/           # config.py / db.py / gate.py / kb.py / http_client.py / main.py
│                      # core/{intents,answers,svg,geometry}.py · skills/registry.py · routers/{chat,capabilities,execute,knowledge}.py
├─ database/           # schema.sql / seed.sql 数据源 / init_db.py（建库+灌种子，可重复执行）
└─ 参考style.md / 项目概述.md
```

## 设计文档（各端）

- [database/设计文档.md](database/设计文档.md) — farmdb 12 张表设计、种子策略、JSON 约定
- [backend/business/设计文档.md](backend/business/设计文档.md) — 业务端分层、API 清单、序列化约定
- [backend/agent/设计文档.md](backend/agent/设计文档.md) — Agent 四层内部分层、能力网关、技能、对话数据流、安全设计
- [backend/data/设计文档.md](backend/data/设计文档.md) — 数据采集端：每日定时采集、真实天气来源、追补机制、与两端的协作
- [frontend/设计文档.md](frontend/设计文档.md) — 页面数据源映射（含区块详情页）、js 模块、数据流、离线降级、双路径

## 快速启动

1. 确保 MySQL 已启动（本机 8.0，root/123456）
2. 首次初始化数据库：`python database/init_db.py`
3. 分别启动三个后端（Agent 端需先设置环境变量 MODELSCOPE_API_KEY）
   - 业务端：`cd backend/business && python -m uvicorn main:app --port 8000`
   - Agent 端：`cd backend/agent && python -m uvicorn main:app --port 8001`
   - 数据端：`cd backend/data && python -m uvicorn main:app --port 8002`
4. 访问 http://127.0.0.1:8000（前端由业务端托管）

前端也可直接双击 HTML 打开（后端不可用时自动降级为本地演示数据）。

## 主要 API

**业务端（/api）**：`GET/POST/PATCH /plots` · `GET /overview` · `GET/POST/PATCH /tasks` · `GET/POST/PATCH /events` · `GET /monitor/summary` · `GET /monitor/series` · `GET /crop/summary|yield|records`

**Agent 端（/api/agent）**：`POST /chat`（对话，返回带策略标记的能力提案）· `GET/PUT /capabilities`（能力管理）· `POST /capabilities/preset` · `PUT /capabilities/protection` · `POST /execute`（技能执行，网关强制鉴权）· `GET /knowledge/search` · `GET/DELETE /chats`

## 数据库（farmdb）

plots / weather_daily / monitor_series / monitor_records / tasks / events / agent_chats / agent_skills / agent_permissions / app_settings / knowledge_docs —— 结构与种子见 `database/schema.sql` 与 `database/init_db.py`。

## 安全设计（能力网关）

- 策略三态：**允许**（直接执行）/ **询问**（每次操作在对话内审批）/ **禁止**（按钮锁定）
- 默认：读类允许、任务创建询问、任务修改/地块增加/地块数据修改禁止（高危写操作）
- 策略持久化于 `agent_permissions`，安全保护总开关存于 `app_settings`
- 前端与本地兜底版（js/agent-gate.js）同策略语义；服务端为最终强制点

## 环境变量（运行 Agent 大模型 / 文生图）

- `MODELSCOPE_API_KEY`：ModelScope 推理 API 密钥（LLM 对话与 Qwen-Image 文生图共用）。出于安全考虑密钥不入库，运行前请先设置：`setx MODELSCOPE_API_KEY "你的密钥"`
