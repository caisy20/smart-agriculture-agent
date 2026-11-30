-- database/schema.sql — 农田数字化管理平台（farmdb）建库建表
-- 执行方式：python init_db.py（或 mysql -uroot -p123456 < schema.sql）

CREATE DATABASE IF NOT EXISTS farmdb DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE farmdb;

-- 数字地块（总览地图与各数据页的核心实体）
CREATE TABLE IF NOT EXISTS plots (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(16) NOT NULL UNIQUE COMMENT '区块编号 A-01',
  crop VARCHAR(16) NOT NULL,
  phenology VARCHAR(16) DEFAULT NULL COMMENT '物候期',
  area DECIMAL(4,1) NOT NULL,
  status VARCHAR(16) NOT NULL COMMENT '健康/一般/异常/休耕/待确认',
  moisture INT NOT NULL,
  fertility VARCHAR(8) NOT NULL,
  ph DECIMAL(3,1) NOT NULL,
  organic DECIMAL(3,1) NOT NULL,
  temp INT NOT NULL,
  ndvi INT NOT NULL,
  advice VARCHAR(128) DEFAULT NULL,
  yield_per_mu INT NOT NULL DEFAULT 0,
  harvest_date VARCHAR(16) DEFAULT NULL,
  time_label VARCHAR(8) DEFAULT NULL,
  polygon JSON DEFAULT NULL COMMENT '[[x,y],...] 地块多边形顶点',
  center JSON DEFAULT NULL COMMENT '[x,y]',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 天气（今日 + 7 天预报）
CREATE TABLE IF NOT EXISTS weather_daily (
  id INT AUTO_INCREMENT PRIMARY KEY,
  day VARCHAR(8) NOT NULL,
  cond VARCHAR(16) NOT NULL,
  icon VARCHAR(16) NOT NULL,
  temp_high INT DEFAULT NULL,
  temp_low INT DEFAULT NULL,
  feels INT DEFAULT NULL,
  humidity INT DEFAULT NULL,
  wind_level INT DEFAULT NULL,
  wind_dir VARCHAR(16) DEFAULT NULL,
  rain_prob INT DEFAULT NULL,
  sunshine DECIMAL(3,1) DEFAULT NULL,
  uv INT DEFAULT NULL,
  rain24h DECIMAL(3,1) DEFAULT NULL,
  dew INT DEFAULT NULL,
  pressure INT DEFAULT NULL,
  is_today TINYINT DEFAULT 0
);

-- 近 30 天监测序列（墒情 / 气温 / 降水）
CREATE TABLE IF NOT EXISTS monitor_series (
  id INT AUTO_INCREMENT PRIMARY KEY,
  day VARCHAR(8) NOT NULL,
  moisture INT DEFAULT NULL,
  temp INT DEFAULT NULL,
  rain DECIMAL(4,1) DEFAULT NULL
);

-- 近期长势记录（作物状态页时间线）
CREATE TABLE IF NOT EXISTS monitor_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  day VARCHAR(8) NOT NULL,
  time_label VARCHAR(8) NOT NULL,
  plot_code VARCHAR(16) DEFAULT NULL,
  type VARCHAR(16) NOT NULL,
  note VARCHAR(255) DEFAULT NULL
);

-- 巡检任务
CREATE TABLE IF NOT EXISTS tasks (
  id VARCHAR(32) PRIMARY KEY,
  code VARCHAR(16) DEFAULT NULL,
  plot_code VARCHAR(16) DEFAULT NULL,
  title VARCHAR(128) NOT NULL,
  status_tab VARCHAR(16) NOT NULL COMMENT '待处理/进行中/已完成',
  type VARCHAR(32) DEFAULT NULL,
  planned_window VARCHAR(32) DEFAULT NULL,
  assignee VARCHAR(32) DEFAULT NULL,
  photo_uploaded TINYINT DEFAULT 0,
  time_label VARCHAR(32) DEFAULT NULL,
  day VARCHAR(8) DEFAULT NULL COMMENT '任务日期 MM-DD（日期筛选）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 事件台账
CREATE TABLE IF NOT EXISTS events (
  id VARCHAR(32) PRIMARY KEY,
  type VARCHAR(16) NOT NULL COMMENT '异常预警/农事操作/系统通知/Agent 动态',
  level VARCHAR(16) NOT NULL COMMENT 'critical/warn/info',
  plot_code VARCHAR(16) DEFAULT NULL,
  title VARCHAR(128) NOT NULL,
  `desc` TEXT,
  advice TEXT,
  time_label VARCHAR(32) DEFAULT NULL,
  status VARCHAR(16) NOT NULL DEFAULT '待处理',
  day VARCHAR(8) DEFAULT NULL COMMENT '事件日期 MM-DD（日期筛选）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 地块每日快照（历史数据：支持任意日期回看墒情/长势/温度/状态）
CREATE TABLE IF NOT EXISTS plot_snapshots (
  id INT AUTO_INCREMENT PRIMARY KEY,
  plot_code VARCHAR(16) NOT NULL,
  day VARCHAR(8) NOT NULL,
  moisture INT NOT NULL,
  temp INT NOT NULL,
  ndvi INT NOT NULL,
  status VARCHAR(16) NOT NULL,
  phenology VARCHAR(16) DEFAULT NULL,
  UNIQUE KEY uq_plot_day (plot_code, day)
);

-- Agent 对话历史（content 为 JSON：text/image/kb/actions/steps/ts）
CREATE TABLE IF NOT EXISTS agent_chats (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role VARCHAR(8) NOT NULL COMMENT 'user/agent',
  content JSON NOT NULL,
  ts VARCHAR(8) DEFAULT NULL,
  day VARCHAR(8) DEFAULT NULL COMMENT '对话日期 MM-DD（时间约定）',
  session_id INT DEFAULT NULL COMMENT '所属对话会话',
  INDEX idx_day (day),
  INDEX idx_session (session_id)
);

-- Agent 对话会话（对话管理：查看/删除/进入历史对话）
CREATE TABLE IF NOT EXISTS agent_sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(120) NOT NULL DEFAULT '新对话',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Agent 能力（技能）注册表
CREATE TABLE IF NOT EXISTS agent_skills (
  id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(32) NOT NULL,
  category VARCHAR(16) NOT NULL,
  `desc` VARCHAR(255) DEFAULT NULL,
  default_policy VARCHAR(8) NOT NULL COMMENT 'allow/ask/deny',
  is_write TINYINT DEFAULT 0,
  sort_no INT DEFAULT 0
);

-- Agent 能力策略（安全中间层持久化）
CREATE TABLE IF NOT EXISTS agent_permissions (
  skill_id VARCHAR(32) PRIMARY KEY,
  policy VARCHAR(8) NOT NULL COMMENT 'allow/ask/deny'
);

-- 全局设置（安全保护总开关）
CREATE TABLE IF NOT EXISTS app_settings (
  k VARCHAR(32) PRIMARY KEY,
  v VARCHAR(64) NOT NULL
);

-- 知识库文档索引（资料本体位于 backend/agent/knowledge_base/）
CREATE TABLE IF NOT EXISTS knowledge_docs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(128) NOT NULL,
  category VARCHAR(32) NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  tags VARCHAR(255) DEFAULT NULL
);

-- 地块照片索引：照片文件存于 backend/business/static/photos/，本表只记录位置
CREATE TABLE IF NOT EXISTS plot_photos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  plot_code VARCHAR(16) NOT NULL,
  label VARCHAR(32) NOT NULL,
  file_path VARCHAR(255) NOT NULL COMMENT '相对路径，如 /static/photos/corn_canopy.svg',
  taken_at VARCHAR(32) DEFAULT NULL,
  day VARCHAR(8) DEFAULT NULL COMMENT '拍摄日期 MM-DD（时间约定）',
  INDEX idx_plot_code (plot_code)
);

-- 每日传感器原始读数（每天记录的数据落库：按地块逐日存储）
CREATE TABLE IF NOT EXISTS sensor_readings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  plot_code VARCHAR(16) NOT NULL,
  day VARCHAR(8) NOT NULL,
  time_label VARCHAR(8) NOT NULL,
  moisture INT NOT NULL,
  temp INT NOT NULL,
  air_humidity INT DEFAULT NULL,
  light DECIMAL(5,1) DEFAULT NULL,
  rain24h DECIMAL(4,1) DEFAULT NULL,
  wind_level INT DEFAULT NULL,
  UNIQUE KEY uq_reading (plot_code, day, time_label)
);

-- 数据日清单（哪些日期已有完整数据，供日期选择器动态读取）
CREATE TABLE IF NOT EXISTS data_days (
  day VARCHAR(8) PRIMARY KEY,
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 数据端采集日志（每天干了什么 / 定时任务执行记录）
CREATE TABLE IF NOT EXISTS collect_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  day VARCHAR(8) NOT NULL,
  task_type VARCHAR(16) NOT NULL COMMENT 'schedule/manual/catchup',
  status VARCHAR(16) NOT NULL COMMENT 'success/failed/skipped',
  weather_source VARCHAR(16) DEFAULT NULL,
  plots INT DEFAULT 0,
  readings INT DEFAULT 0,
  records INT DEFAULT 0,
  events INT DEFAULT 0,
  task_created INT DEFAULT 0,
  note VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_day (day)
);
