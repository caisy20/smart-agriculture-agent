# static/ 照片存储规范

> 本目录**专门存放照片/图片文件**，由业务端挂载为 `/static` 直接对外提供（如 `http://127.0.0.1:8000/static/detail/corn_canopy.svg`）。
> 数据库**只记录文件路径**（`plot_photos.file_path` 等），不存二进制。

## 目录结构

```
static/
├─ detail/      区块详情页「作物实时照片」
│               命名：<作物>_<视角>.svg
│               作物：corn 玉米 / wheat 小麦 / soy 大豆 / fallow 休耕
│               视角：canopy 冠层长势 / stem 茎基部 / leaf 叶片细节 / panorama 田间全景
├─ task/        巡检任务现场照片（预留；命名建议 <任务id>_<序号>.<ext>）
├─ agent/       Agent 对话输出的图片（预留；命名建议 <消息id>_<序号>.<ext>）
├─ event/       事件记录附图（预留；命名建议 <事件id>_<序号>.<ext>）
└─ README.md    本规范
```

## 新增照片的步骤

1. 把文件放进对应场景目录（如详情页照片 → `detail/`），文件名遵守上述命名约定
2. 在对应表里插入一条**路径记录**：
   ```sql
   -- 详情页照片示例
   INSERT INTO plot_photos (plot_code, label, file_path, taken_at)
   VALUES ('A-02', '冠层长势', '/static/detail/corn_canopy.svg', '2026-06-02 08:45');
   ```
3. 前端通过业务端 API（如 `GET /api/plots/{code}/photos`）拿到路径后直接 `<img src="...">` 加载

## 约定

- 照片文件**按场景分目录**，禁止混放（详情页照片一律 `detail/`，任务照片一律 `task/`……）
- 数据库永不存图片二进制，只存 `/static/...` 相对路径
- 种子照片由 `database/init_db.py` 生成（写入 `detail/`），可重复执行
