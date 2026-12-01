# 更新记录

本项目的所有重要改动都记录在这个文件里。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [未发布]

（暂无）

## [0.1.0] - 2026-12-01

第一个版本：沪上寻趣 · 上海旅游互动地图。

### 新增

- 基于 Vite + 原生 JavaScript + Leaflet 的纯静态站点，无后端、无需 API Key，手机优先布局（桌面端为左侧栏）
- 高德栅格瓦片底图，国内网络可直接加载；Leaflet 通过 npm 打包，不依赖境外 CDN
- 38 个上海热门景点，分为经典地标、老街与建筑、博物馆与展览、公园与自然、美食街区、夜景 6 类，坐标为 GCJ-02，与高德底图对齐
- 顶部分类筛选，按名称、简介、地铁站搜索
- 点击标记弹出景点卡片：简介、最近地铁站、高德导航入口
- 可拖拽吸附的底部景点列表，随地图移动显示当前范围内的景点
- 「我的位置」定位（WGS-84 自动转 GCJ-02），并提示离你最近的景点
- 3 条一日游路线：外滩-南京路经典线、老城厢线、武康路/梧桐区散步线，带方向箭头和序号，支持「自动游览」动画
- 分享深链接：`#p=景点id` 打开景点，`#r=路线id` 打开路线
- 数据脚本：`scripts/pois.source.json`（WGS-84 原始数据）+ `npm run build:pois` 生成 GCJ-02 数据
- 开发辅助脚本：`scripts/verify-coords.mjs` 逐个核对坐标，`scripts/shot.mjs` 截图
- 中文文档：README、docs/architecture.md、docs/deploy.md、docs/data.md，以及 docs/screenshots 截图
- 本更新记录 CHANGELOG.md

### 已知限制

- 路线为站点之间的示意直线，未接入真实路径规划
- 高德公开瓦片仅适合个人作品和小流量，正式使用需申请官方授权
- 尚未在大陆网络和真机微信内置浏览器中完整测试

[未发布]: https://github.com/LiboPM/shanghai-travel-map/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/LiboPM/shanghai-travel-map/releases/tag/v0.1.0
