# 沪上寻趣 · 上海旅游互动地图

一个手机优先的上海旅游互动地图（「AI 创意小作品」系列第 01 期）。纯静态站点，无后端、不需要任何 API Key，面向微信内置浏览器和国内网络设计。

![地图总览](docs/screenshots/01-map.png) ![景点卡片](docs/screenshots/02-detail.png) ![一日路线](docs/screenshots/03-route.png)

当前版本：**v0.1.0**（更新记录见 [CHANGELOG.md](CHANGELOG.md)）

## 项目简介

打开网页就能在高德底图上浏览上海 38 个热门景点，按分类筛选、搜索、定位，还能沿 3 条一日游路线「自动游览」，适合手机上随手逛，也适合录屏做视频。

- 技术栈：Vite + 原生 JavaScript + [Leaflet](https://leafletjs.com/)（npm 打包，不依赖境外 CDN）
- 底图：高德栅格瓦片（`webrd0{1-4}.is.autonavi.com`，`style=8`）
- 坐标系：GCJ-02（与高德底图对齐）

更多文档：

- [docs/architecture.md](docs/architecture.md)：代码结构、数据流、坐标系说明
- [docs/deploy.md](docs/deploy.md)：部署到 Vercel / 国内静态托管的详细步骤
- [docs/data.md](docs/data.md)：如何新增或修改景点、路线

## 功能

- 38 个上海知名景点，分 6 类：经典地标、老街与建筑、博物馆与展览、公园与自然、美食街区、夜景
- 顶部分类筛选；按名称、简介、地铁站搜索
- 点击地图标记，从底部弹出景点卡片（简介、最近地铁站、高德导航入口）
- 底部面板为景点列表，随地图移动同步显示「当前地图范围内」的景点，可上下拖拽吸附（桌面端为左侧栏）
- 「我的位置」定位按钮，并提示离你最近的景点
- 3 条一日游路线（外滩-南京路经典线、老城厢线、武康路/梧桐区散步线）：地图上绘制带方向、带序号的路线，支持「自动游览」动画
- 分享链接：`#p=景点id` 直接打开某个景点，`#r=路线id` 直接打开某条路线（例如 `#p=bund`、`#r=old-city`）

## 目录结构

```
index.html                页面骨架
public/favicon.svg        网站图标
src/main.js               地图、交互、面板、路线与自动游览逻辑
src/style.css             样式（手机优先，桌面端左侧栏布局）
src/geo.js                WGS-84 ↔ GCJ-02 坐标转换、距离计算
src/data/pois.json        景点数据（GCJ-02，由脚本生成，不要手改坐标）
src/data/routes.js        分类与一日游路线定义
scripts/pois.source.json  景点原始数据（WGS-84）
scripts/build-pois.mjs    坐标转换脚本（npm run build:pois）
scripts/verify-coords.mjs 开发辅助：逐个景点截图，核对标记是否对准底图（需先 npm run dev）
scripts/shot.mjs          开发辅助：用 Playwright 截图
docs/                     项目文档与截图
CHANGELOG.md              版本更新记录
```

## 本地运行

需要 Node.js 18 及以上版本。

```bash
npm install
npm run dev        # 开发模式，默认 http://localhost:5191
```

用手机预览：电脑和手机连同一个 Wi-Fi，用手机访问 `http://电脑局域网IP:5191`。
注意：浏览器定位只在 `https` 或 `localhost` 下可用，局域网 `http` 地址无法定位，部署到 https 域名后即可使用。

构建并预览生产版本：

```bash
npm run build      # 输出到 dist/
npm run preview    # http://localhost:5192
```

构建产物使用相对路径（`base: './'`），可以放在任意静态托管的根目录或子目录下。

## 数据更新

- 景点的原始坐标（WGS-84，来自 OpenStreetMap，并逐个对照高德底图人工核对）保存在 `scripts/pois.source.json`
- 修改或新增景点后运行 `npm run build:pois`，脚本会转换成 GCJ-02 并重新生成 `src/data/pois.json`
- 浏览器定位返回 WGS-84，页面通过 `src/geo.js` 转成 GCJ-02 后再显示
- 路线在 `src/data/routes.js` 中定义，`steps` 里的 `id` 对应景点 id

详细字段说明见 [docs/data.md](docs/data.md)。

## 部署到 Vercel

1. 代码已在 GitHub 仓库 `LiboPM/shanghai-travel-map`
2. 在 Vercel 点击 “Add New Project”，导入该仓库
3. Framework Preset 选 **Vite**（通常会自动识别），Build Command 为 `npm run build`，Output Directory 为 `dist`
4. 点击 Deploy，得到 `xxx.vercel.app` 网址；之后每次推送到 `main` 分支都会自动重新部署

也可以执行 `npm run build`，把 `dist/` 里的文件上传到任意静态托管（Cloudflare Pages、Netlify、GitHub Pages、腾讯云 COS、阿里云 OSS、华为云 OBS 等）。详见 [docs/deploy.md](docs/deploy.md)。

## 国内访问与 ICP 备案

- 地图瓦片来自高德，大陆网络下可以直接访问；但 Vercel、Netlify 等境外托管的域名，在大陆部分网络下可能偏慢或不稳定
- 如果主要面向大陆用户，建议后续迁移到**国内云厂商的静态托管 / 对象存储 + CDN**
- 使用大陆境内服务器或 CDN 并绑定自有域名，需要先完成 **ICP 备案**（个人也可以办，一般需要一到两周）；在微信里分享链接也建议用已备案的域名，减少被拦截的风险

## 已知限制

- **路线是示意线**：各站之间画的是直线，没有接入真实的步行/驾车路径规划
- **高德瓦片授权**：目前直接使用高德公开瓦片地址，只适合个人作品和小流量演示；正式商用或访问量较大时，需要改用高德开放平台的官方 Key 与正式授权，并遵守其使用条款
- **尚未真机实测**：还没有在中国大陆网络环境下、以及真机微信内置浏览器中完整测试过
- 景点简介为简短的事实性描述，不含票价与开放时间；地铁站信息只标注了有把握的景点，出行前请以景点官方信息为准

## 参与贡献 / 更新记录约定

**每次改动都要同步更新 [CHANGELOG.md](CHANGELOG.md)**：

1. 先把改动写在 CHANGELOG 顶部的 `[未发布]` 下面，按「新增 / 变更 / 修复 / 移除」分类，一句话说清做了什么
2. 发布新版本时，把 `[未发布]` 改成版本号和日期（如 `## [0.2.0] - 2026-12-15`），同时修改 `package.json` 里的 `version`
3. 版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)：新功能升次版本号（0.1.0 → 0.2.0），只修 bug 升修订号（0.1.0 → 0.1.1）
4. 提交信息建议使用 `feat:` / `fix:` / `docs:` / `chore:` 前缀
