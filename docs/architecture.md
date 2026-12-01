# 架构说明

## 总体

纯静态单页应用，构建后只有 `index.html` + 一个 JS + 一个 CSS，可以放在任何静态托管上。没有后端、没有数据库、不调用任何需要 Key 的接口。

```
浏览器
 ├─ index.html          页面骨架（顶部筛选/搜索、地图容器、底部面板）
 ├─ src/main.js         全部交互逻辑
 │   ├─ Leaflet 地图 + 高德瓦片图层
 │   ├─ 景点标记、分类筛选、搜索
 │   ├─ 底部面板（列表 / 景点详情 / 路线），拖拽吸附
 │   ├─ 路线绘制与自动游览动画
 │   ├─ 定位（navigator.geolocation）
 │   └─ URL hash 深链接（#p= / #r=）
 ├─ src/data/pois.json  景点数据（GCJ-02）
 ├─ src/data/routes.js  分类 CATEGORIES 与路线 ROUTES
 └─ src/geo.js          坐标转换与距离计算
```

## 坐标系

| 数据 | 坐标系 | 说明 |
| --- | --- | --- |
| 高德瓦片 | GCJ-02 | 国内地图通用的加偏坐标 |
| `scripts/pois.source.json` | WGS-84 | 来自 OpenStreetMap，人工对照底图核对 |
| `src/data/pois.json` | GCJ-02 | 由 `npm run build:pois` 生成，页面直接使用 |
| 浏览器定位 | WGS-84 | 在 `src/geo.js` 中转成 GCJ-02 后显示 |

所有在地图上显示的坐标都统一为 GCJ-02，这样标记和底图不会出现几百米的偏移。

## 交互状态

- 当前分类、搜索词决定可见的景点标记与列表
- 选中景点时写入 `#p=id`，选中路线时写入 `#r=id`；页面启动时读取 hash 恢复状态，所以链接可以直接分享
- 自动游览：按路线 `steps` 顺序依次飞到每一站并显示该站提示，可随时停止

## 构建

- `vite.config.js` 中 `base: './'`，产物使用相对路径
- 构建目标 `es2018`，兼容较旧的手机浏览器和微信内置浏览器
