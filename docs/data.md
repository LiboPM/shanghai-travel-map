# 数据维护说明

## 景点（scripts/pois.source.json）

每个景点一个对象：

| 字段 | 说明 |
| --- | --- |
| `id` | 唯一英文 id，用于深链接 `#p=id` 和路线引用 |
| `name` | 中文名称 |
| `cat` | 分类 id，见 `src/data/routes.js` 中的 `CATEGORIES`：`landmark` / `oldstreet` / `museum` / `park` / `food` / `night` |
| `metro` | 最近地铁站（没把握可以省略） |
| `desc` | 一两句事实性简介，不写票价和开放时间 |
| `lat` / `lng` | **WGS-84** 坐标（例如从 OpenStreetMap 获取） |

修改后执行：

```bash
npm run build:pois   # 生成 src/data/pois.json（GCJ-02）
npm run dev          # 打开页面检查标记是否对准底图
```

不要直接改 `src/data/pois.json` 里的坐标，下次运行脚本会被覆盖。

## 路线（src/data/routes.js）

`ROUTES` 中每条路线包含 `id`、`name`、`emoji`、`color`、`tagline` 和 `steps`。`steps` 是按顺序排列的 `{ id, note }`，`id` 必须是已存在的景点 id，`note` 是自动游览时显示的该站提示。

## 改完别忘了

在 `CHANGELOG.md` 的 `[未发布]` 下记一笔，例如「新增：景点 xxx」。
