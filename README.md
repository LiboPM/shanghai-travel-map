# 沪上寻趣 · 上海 3D 旅游互动地图（v0.3.1）

手机优先的上海旅游互动地图，“AI 创意小作品”系列第 01 期。纯静态站点，无后端、无需任何 API Key，面向在微信里打开链接的普通用户。

v0.3 把景点扩充到 **113 个**，每个景点都有图文详情：可滑动的照片图集、多段介绍、开放时间与门票（注明来源和查询日期）、地址、地铁线路与出入口、游玩贴士。地图仍是 v0.2 的 3D 城市（地球开场、夜景光轨、无人机游览），不支持 3D 的设备自动回落到 2D 简易地图。

v0.3.1 在 3D 地图上加了**竖排立体字**：景点名称一字一行，立在景点上方；超高层的字立在楼顶，夜间是类别色霓虹，白天是实色立体字加投影，随镜头俯仰、旋转和无人机游览呈现真实的透视与厚度。

![夜景立体字](docs/screenshots/v0.3.1/01-night-lujiazui.jpg) ![白天立体字](docs/screenshots/v0.3.1/02-day.jpg) ![地标近景](docs/screenshots/v0.3.1/03-landmark-closeup.jpg) ![无人机游览](docs/screenshots/v0.3.1/04-drone-tour.jpg)

![景点详情](docs/screenshots/v0.3/01-detail.jpg) ![详情信息](docs/screenshots/v0.3/02-detail-info.jpg) ![全屏看图](docs/screenshots/v0.3/03-lightbox.jpg) ![景点列表](docs/screenshots/v0.3/04-list.jpg)

## 功能

- **113 个景点 / 9 个分类**：经典地标、老街洋房、博物馆展馆、公园滨江、美食小吃、夜景夜游、逛街购物、小众打卡、近郊一日游（朱家角、七宝、枫泾、新场、迪士尼、佘山……）
- **图文详情页**
  - 2–4 张照片，左右滑动，点击全屏查看；手机返回键即可退出大图
  - 2–4 段介绍（历史与看点）、游玩贴士、建议游玩时长、最佳游览时间
  - 开放时间、门票/人均：注明来源（OpenStreetMap / Wikivoyage）、来源更新日期和查询日期；查不到可靠来源的明确写“未能核实”
  - 地址、最近地铁站（按官方线路配色）、出入口编号与直线距离
  - 每张图片的作者与许可，以及文字依据的条目链接
- **8 条一日路线**：外滩—南京路经典线、老城厢线、武康路散步线，以及 v0.3 新增的新华路—张园老洋房漫步、老城厢到静安·美食一日、浦江两岸夜景线、龙华—西岸艺术滨江、虹口文化名人漫步
- **3D 竖排立体字**（3D 地图）：
  - 摆放：东方明珠、上海中心、环球金融中心、金茂大厦的字立在楼顶上方；其余悬浮在景点上方，用细光柱连到地面。
  - 显示：低缩放级别只显示地标、路线站点和选中的景点，放大后逐步增加，互不重叠，远处渐隐。
  - 交互：点击立体字打开景点详情；选中的字放大并置顶。
  - 省电特效下自动简化，2D 简易地图不显示。
- **3D 地图**：地球开场（可跳过，每个会话自动播放一次）、约 3.8 万栋 3D 建筑、夜景模式、路线光轨、无人机游览
- 搜索支持景点名、简介、英文名/别称、区名（如“The Bund”“虹口区”）；列表带照片缩略图并与地图联动
- 景点密集时，相互遮挡的次要标记缩成小圆点，放大后恢复
- 我的位置、高德导航
- **图片与资料来源页**：列表底部“图片与资料来源”，或直接打开 `#credits`
- 分享链接：`#p=景点id` 打开景点，`#r=路线id` 打开路线（带链接打开时不播放开场）

## 本地运行

需要 Node.js 18 及以上。

```bash
npm install
npm run dev        # 开发模式：http://localhost:5191
npm run build      # 构建到 dist/
npm run preview    # 预览构建结果：http://localhost:5192
npm run test:smoke # 冒烟测试（先 build + preview；首次需 npx playwright install chromium）
```

调试用的 URL 参数：

| 参数 | 作用 |
| --- | --- |
| `?engine=gl` / `?engine=lite` | 强制使用 3D / 2D 地图 |
| `?fx=high` / `?fx=low` | 完整特效 / 省电特效 |
| `?theme=day` / `?theme=night` | 白天 / 夜晚 |
| `?intro=1` / `?intro=0` | 强制播放 / 不播放开场 |
| `?labels=0` | 关闭 3D 立体字（对比性能或排查问题） |

注意：浏览器定位只在 `https` 或 `localhost` 下可用。

## 3D、省电与 2D 兜底

启动时自动选择：

1. 设备不支持 WebGL，或 WebGL 只有软件渲染（GPU 不可用）→ **2D 简易地图**（Leaflet）
2. 系统开启了“减少动态效果”或内存很小的安卓机 → 3D 地图 + **省电特效**（不自动播开场、关闭流动光点与脉动动画、降低渲染分辨率）
3. 其它情况 → 3D 地图 + 完整特效；若前几秒帧率明显偏低，会自动降为省电特效并提示

列表底部可以手动切换“省电特效 / 完整特效”和“2D / 3D 地图”，选择保存在本机。

## 数据、图片与坐标

详细流程见 [`docs/data.md`](docs/data.md)，页面结构见 [`docs/architecture.md`](docs/architecture.md)。

- **底图**：高德栅格瓦片（GCJ-02），街道图 `webrd0{1-4}.is.autonavi.com`（`style=8`），地球与俯冲阶段使用卫星图 `webst0{1-4}.is.autonavi.com`（`style=6`），均可直接作为 WebGL 纹理使用，不需要 Key 或代理
- **景点坐标**：来自 OpenStreetMap / Wikidata（WGS-84，`scripts/pois.source.json`），转换为 GCJ-02 后逐一在高德底图上截图核对；`npm run build:pois` 生成 `src/data/pois.json` 与按需加载的 `src/data/details.json`
- **详情文案**：`scripts/content/{id}.json`，依据维基百科、Wikivoyage、OpenStreetMap 资料改写，规范见 [`docs/content-guide.md`](docs/content-guide.md)；`npm run check:content` 会检查文案里的数字都能在资料中找到
- **开放时间与票价**：来自 OpenStreetMap 与 Wikivoyage，查询于 2026-12-02，没有逐一向景区官方核实，可能已经调整；页面上都有提示
- **地铁**：根据 OpenStreetMap 的地铁线路、车站与出入口计算（`npm run build:transit`），距离为直线距离
- **图片**：330 张，全部来自 Wikimedia Commons（CC0 / 公有领域 / CC BY / CC BY-SA），转为 sRGB 并压缩为 WebP 后自托管在 `public/img/poi/`（960 与 480 两种宽度，单张 ≤150 KB，另有 160 px 缩略图，合计 42.5 MB），不外链，大陆网络可正常加载。挑选结果在 `scripts/images.source.json`，`npm run build:images` 重新生成；署名清单见 [`docs/credits.md`](docs/credits.md)
- **3D 立体字字形**：只取景点名称用到的 235 个字，构建时从思源黑体 Bold（Noto Sans SC，SIL OFL 1.1）提取轮廓并展平（`npm run build:label-font`），以约 40 KB（gzip）的数据随站点自托管，浏览器不加载字体文件、不访问任何字体 CDN；名称过长的景点在 `scripts/pois.source.json` 的 `label` 字段给出短名称。立在楼顶的景点与楼高由 `npm run build:poi-tops` 从 OSM 建筑高度得出。详见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/data.md`](docs/data.md)
- **3D 建筑**：OpenStreetMap 建筑轮廓，构建时转换为 GCJ-02 并切成静态矢量瓦片 `public/tiles/buildings/{z}/{x}/{y}.pbf`（13–15 级，234 个文件、1.7 MB），覆盖市区全部一日路线。更新：`npm run build:buildings`。部分建筑缺少高度信息，按类型和面积估算，仅用于视觉效果
- 浏览器定位返回 WGS-84，页面中已转换为 GCJ-02 再显示

## 部署为静态站点

### Vercel（连接 Git 仓库）

Vercel 会自动识别 Vite：Build Command `npm run build`，Output Directory `dist`，无需额外配置。推送代码后自动重新部署。`sharp`、`playwright` 只是开发依赖，构建时不会用到。

### 其它静态托管

`npm run build` 后把 `dist/` 整个目录上传即可（包括 `dist/img/` 和 `dist/tiles/`）。构建产物使用相对路径，可以放在根目录或子目录下，不需要路由改写。

## 面向中国大陆用户的提示

- 地图瓦片来自高德；图片、3D 建筑瓦片和全部脚本都由站点自身提供，不依赖境外 CDN；但站点本身托管在 Vercel 等境外平台时，大陆部分网络下可能偏慢
- 长期面向大陆用户，建议迁移到国内云厂商的静态托管 / 对象存储 + CDN；使用大陆服务器或 CDN 并绑定自有域名需要先完成 **ICP 备案**，在微信中分享也建议使用已备案域名
- 详情页里指向维基百科、Wikimedia Commons 的来源链接在大陆网络下可能打不开，但不影响图片和内容显示（图片都是自托管的）
- 高德瓦片地址为公开的瓦片地址，适合个人作品与小流量演示；正式商用或访问量较大时，请改用高德开放平台的正式授权
- 流量：首次打开并播放开场时，高德瓦片约 3 MB；不播开场时约 1 MB；站点脚本和样式约 0.35 MB（gzip 后，3D 模式），立体字字形约 40 KB，详情数据在空闲时预取约 124 KB；每打开一个景点，图集约 30–100 KB/张（按屏幕清晰度选择）

## 开发辅助脚本

```
scripts/build-pois.mjs         景点坐标 WGS-84 → GCJ-02，合并详情文案、地铁与图片署名
scripts/build-transit.mjs      根据 OSM 地铁数据计算最近车站、线路与出入口
scripts/build-images.mjs       下载 Commons 图片并生成 WebP 与署名清单（需 sharp）
scripts/build-buildings.mjs    OSM 建筑 → GCJ-02 矢量瓦片
scripts/build-poi-tops.mjs     根据 OSM 建筑高度找出立体字立在楼顶的景点
scripts/build-label-font.mjs   提取立体字用到的思源黑体字形子集
scripts/check-content.mjs      校验详情文案的结构与数字来源
scripts/research-pois.mjs      资料采集：Wikidata、维基百科摘要、Nominatim
scripts/fetch-wikivoyage.mjs   资料采集：Wikivoyage 景点条目
scripts/collect-facts.mjs      汇总每个景点的资料包（撰写文案用）
scripts/extra-context.mjs      为资料偏少的景点补充维基百科段落
scripts/image-candidates.mjs   从 Commons 分类收集可自由使用的图片候选
scripts/smoke-test.mjs         冒烟测试（先 build + preview；ONLY=core,detail,extra 可只跑部分）
scripts/verify-coords.mjs      逐个景点截图核对坐标（需先 npm run dev）
scripts/shot.mjs               打开页面、执行操作并截图
```

资料采集的缓存放在 `scripts/.cache/`（已 gitignore）。

## 目录结构

```
index.html                 页面骨架
src/main.js                启动：检测设备能力、加载 3D 或 2D 引擎
src/capability.js          WebGL 检测、特效档位、URL 参数
src/app.js                 界面层：搜索、分类、底部面板、路线、定位、游览字幕、开场流程
src/detail.js              详情页：图集、开放信息、交通、介绍、来源
src/lightbox.js            全屏看图
src/credits.js             图片与资料来源页
src/declutter.js           地图标记避让
src/engines/gl.js          3D 引擎（MapLibre GL）：建筑、主题、光轨、无人机游览、地球开场
src/engines/labels3d.js    3D 竖排立体字（自定义 WebGL 图层）
src/engines/lite.js        2D 引擎（Leaflet）
src/geo.js                 坐标转换与距离计算
src/data/                  景点（pois.json / details.json）、立体字字形（label-glyphs.json 及其 OFL 许可）、路线与分类、建筑瓦片元数据
scripts/content/           113 个景点的详情文案
public/img/poi/            景点图片（WebP，构建生成）
public/tiles/buildings/    3D 建筑矢量瓦片（构建生成）
docs/                      数据说明、架构说明、文案规范、图片署名、截图
```

## 版权与致谢

地图 © 高德地图；OpenStreetMap 数据 © OpenStreetMap 贡献者（ODbL）；Wikidata（CC0）；介绍文字依据维基百科、Wikivoyage（CC BY-SA）的条目改写；景点图片来自 Wikimedia Commons，作者与许可见 [`docs/credits.md`](docs/credits.md) 与站内“图片与资料来源”页；3D 立体字字形取自思源黑体 Bold（Noto Sans SC，© 2014-2021 Adobe，SIL Open Font License 1.1，见 `src/data/label-glyphs.OFL.txt`）。地图渲染使用 MapLibre GL JS 与 Leaflet，立体字三角化使用 earcut。景点信息仅供参考，出行前请以官方信息为准。
