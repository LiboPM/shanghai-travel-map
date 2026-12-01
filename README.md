# 沪上寻趣 · 上海 3D 旅游互动地图（v0.2.0）

手机优先的上海旅游互动地图，“AI 创意小作品”系列第 01 期。纯静态站点，无后端、无需任何 API Key，面向在微信里打开链接的普通用户。

v0.2 起默认使用 3D 地图：从地球俯冲到外滩的开场动画、立起来的 3D 城市、夜景光轨，以及无人机视角的一日游路线；不支持 3D 的设备会自动回落到 2D 简易地图。

![地球开场](docs/screenshots/v0.2/01-globe-intro.jpg) ![夜景无人机游览](docs/screenshots/v0.2/07-night-drone-tour-2.jpg) ![白天 3D 建筑](docs/screenshots/v0.2/04-day-3d-buildings.jpg)

## 功能

- **地球开场**：首次打开时从地球视角俯冲到外滩，落地后界面再滑入；可“跳过”，同一会话只自动播放一次，顶部地球按钮可重播
- **3D 城市**：倾斜视角 + 约 2 万栋 3D 建筑，东方明珠、上海中心、环球金融中心、金茂大厦使用 OpenStreetMap 中的精细 3D 部件
- **夜景模式（默认）**：深色底图、亮灯的窗户、霓虹地标、发光脉动的景点信标；顶部太阳/月亮按钮切换白天/夜晚，选择会被记住
- **路线光轨**：路线以平滑曲线绘制，带发光光带和沿路线流动的光点
- **无人机游览**：镜头沿路线飞行、在每一站环绕，底部字幕显示当前站点；拖动地图或点“结束游览”可随时停止
- 保留 v0.1 全部功能：38 个景点 / 6 个分类、分类筛选、按名称搜索、景点卡片（地铁站、高德导航）、列表与地图联动、我的位置、3 条一日路线
- 分享链接：`#p=景点id` 打开景点，`#r=路线id` 打开路线（带链接打开时不播放开场）

## 本地运行

需要 Node.js 18 及以上。

```bash
npm install
npm run dev        # 开发模式：http://localhost:5191
npm run build      # 构建到 dist/
npm run preview    # 预览构建结果：http://localhost:5192
```

调试用的 URL 参数：

| 参数 | 作用 |
| --- | --- |
| `?engine=gl` / `?engine=lite` | 强制使用 3D / 2D 地图 |
| `?fx=high` / `?fx=low` | 完整特效 / 省电特效 |
| `?theme=day` / `?theme=night` | 白天 / 夜晚 |
| `?intro=1` / `?intro=0` | 强制播放 / 不播放开场 |

注意：浏览器定位只在 `https` 或 `localhost` 下可用。

## 3D、省电与 2D 兜底

启动时自动选择：

1. 设备不支持 WebGL，或 WebGL 只有软件渲染（GPU 不可用）→ **2D 简易地图**（Leaflet，即 v0.1 的地图）
2. 系统开启了“减少动态效果”或内存很小的安卓机 → 3D 地图 + **省电特效**（不自动播开场、关闭流动光点与脉动动画、降低渲染分辨率）
3. 其它情况 → 3D 地图 + 完整特效；若前几秒帧率明显偏低，会自动降为省电特效并提示

列表底部可以手动切换“省电特效 / 完整特效”和“2D / 3D 地图”，选择保存在本机。

## 数据与坐标

- 底图：高德栅格瓦片（GCJ-02），街道图 `webrd0{1-4}.is.autonavi.com`（`style=8`），地球与俯冲阶段使用卫星图 `webst0{1-4}.is.autonavi.com`（`style=6`）。这两个地址都返回 `Access-Control-Allow-Origin: *`，可以直接作为 WebGL 纹理使用，不需要 Key 或代理
- 景点：`src/data/pois.json`（GCJ-02），原始 WGS-84 坐标在 `scripts/pois.source.json`，修改后运行 `npm run build:pois`
- 3D 建筑：来自 OpenStreetMap（覆盖三条路线和市中心主要景点），构建时转换为 GCJ-02 并切成静态矢量瓦片 `public/tiles/buildings/{z}/{x}/{y}.pbf`（13–15 级，约 130 个文件、0.9 MB），随站点一起部署，不依赖任何第三方矢量瓦片服务。更新数据：`npm run build:buildings`（首次会通过 Overpass API 下载并缓存到 `scripts/.cache/`）
- 部分建筑在 OSM 中没有高度信息，按建筑类型和占地面积估算，仅用于视觉效果
- 浏览器定位返回 WGS-84，页面中已转换为 GCJ-02 再显示

## 部署为静态站点

### Vercel（连接 Git 仓库）

Vercel 会自动识别 Vite：Build Command `npm run build`，Output Directory `dist`，无需额外配置。推送代码后自动重新部署。

### 其它静态托管

`npm run build` 后把 `dist/` 整个目录上传即可（包括 `dist/tiles/`）。构建产物使用相对路径，可以放在根目录或子目录下，不需要路由改写。

## 面向中国大陆用户的提示

- 地图瓦片来自高德，3D 建筑瓦片和全部脚本都由站点自身提供，不依赖境外 CDN；但站点本身托管在 Vercel 等境外平台时，大陆部分网络下可能偏慢
- 长期面向大陆用户，建议迁移到国内云厂商的静态托管 / 对象存储 + CDN；使用大陆服务器或 CDN 并绑定自有域名需要先完成 **ICP 备案**，在微信中分享也建议使用已备案域名
- 高德瓦片地址为公开的瓦片地址，适合个人作品与小流量演示；正式商用或访问量较大时，请改用高德开放平台的正式授权
- 流量：实测首次打开并播放开场时，高德瓦片约 3 MB（开场会预取俯冲沿途的卫星与街道瓦片）；不播开场时约 1 MB；站点自身的脚本、样式和建筑瓦片约 0.3 MB（gzip 后）。开场每个会话只自动播放一次

## 开发辅助脚本

```
scripts/build-pois.mjs       景点坐标 WGS-84 → GCJ-02
scripts/build-buildings.mjs  OSM 建筑 → GCJ-02 矢量瓦片
scripts/smoke-test.mjs       冒烟测试（先 build + preview，再运行；需安装 Playwright 浏览器）
scripts/verify-coords.mjs    逐个景点截图，核对标记位置（需先 npm run dev）
scripts/shot.mjs             打开页面、执行操作并截图
```

## 目录结构

```
index.html                 页面骨架
src/main.js                启动：检测设备能力、加载 3D 或 2D 引擎
src/capability.js          WebGL 检测、特效档位、URL 参数
src/app.js                 界面层：搜索、分类、底部面板、路线、定位、游览字幕、开场流程
src/engines/gl.js          3D 引擎（MapLibre GL）：建筑、主题、光轨、无人机游览、地球开场
src/engines/lite.js        2D 引擎（Leaflet）
src/geo.js                 坐标转换与距离计算
src/data/                  景点、路线、建筑瓦片元数据
public/tiles/buildings/    3D 建筑矢量瓦片（构建生成）
```

## 版权与致谢

地图 © 高德地图；3D 建筑数据 © OpenStreetMap 贡献者（ODbL）；地图渲染使用 MapLibre GL JS 与 Leaflet。景点简介为简短的事实性描述，不含票价和开放时间，出行前请以官方信息为准。
