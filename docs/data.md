# 数据说明（v0.3.1）

站点不调用任何需要 Key 的接口。所有数据在开发时整理好，以静态文件随站点部署。

```
scripts/poi-research.json ──research-pois.mjs──▶ .cache/research/{id}.json ─┐
  （景点清单：名称、分类、Wikidata、Commons 分类）                              │
                                                                             ├─collect-facts.mjs─▶ .cache/facts/{id}.json（资料包）
fetch-wikivoyage.mjs ─▶ .cache/wikivoyage-listings.json ─────────────────────┤        │
build-transit.mjs（OSM 地铁）─▶ scripts/transit.json ─────────────────────────┘        ▼
                                                                          scripts/content/{id}.json（详情文案，check-content.mjs 校验）
image-candidates.mjs ─▶ 人工挑选 ─▶ scripts/images.source.json ─build-images.mjs─▶ public/img/poi/*.webp + scripts/images.json + docs/credits.md
scripts/pois.source.json（WGS-84 坐标）─┐
scripts/content、transit、images ───────┴─build-pois.mjs─▶ src/data/pois.json（首屏）+ src/data/details.json（详情，按需加载）
```

`scripts/.cache/` 是本地缓存（已 gitignore），删除后脚本会重新下载。

## 景点与坐标

- 景点清单：`scripts/poi-research.json`，格式为 `id: [名称, 分类, Wikidata QID, Commons 分类（可选，覆盖 Wikidata 中的值）]`。
- 坐标：`scripts/pois.source.json`（WGS-84）。来源依次为 OpenStreetMap 对象（Nominatim / Overpass 查询，优先选 `wikidata` 标签匹配的对象）和 Wikidata P625；街道类景点取路段中点并吸附到 OSM 道路上，外滩观光隧道取浦西入口。
- 核对：`npm run build:pois` 转成 GCJ-02 后，用 `Z=17 OUT=batch node scripts/verify-coords.mjs id1 id2 …`（需先 `npm run dev`）逐个截图，红色十字即景点坐标，与高德底图上的名称和建筑对照。v0.3 新增的 75 个景点全部这样核对过，发现并修正了西岸美术馆、南京西路、淮海中路、武康路、M50、外滩观光隧道等的偏差。
- `npm run build:pois` 输出：
  - `src/data/pois.json`：id、名称、立体字短名称（`label`，可选）、分类、简介、最近地铁（短文本）、所属区、别名、图片数、楼顶高度（`top`，可选）、GCJ-02 坐标。打包进首屏脚本。
  - `src/data/details.json`：介绍、贴士、开放信息、地址、交通、来源与图片署名。Vite 会把它拆成独立文件，打开详情时才加载（首屏空闲时预取）。

## 3D 立体字的名称、楼顶高度与字形

- **名称**：竖排立体字默认用景点名去掉括号部分（“徐汇滨江（西岸）”→“徐汇滨江”）。名称超过 6–7 个字的在 `scripts/pois.source.json` 里加 `label` 字段给出短名称，共 22 个，例如“东方明珠广播电视塔”→“东方明珠”、“上海环球金融中心”→“环球金融中心”、“吴淞炮台湾湿地森林公园”→“炮台湾湿地公园”。目前最长 7 个字。
- **楼顶高度**：`npm run build:poi-tops` 读取 `npm run build:buildings` 缓存的 OSM 建筑数据，只看地标、展馆、商场、小众打卡这几类“本身是一栋楼”的景点，找出坐标落在（或 25 m 内）有高度标注、且不低于 60 m 的建筑。结果写入 `scripts/poi-tops.json`，目前只有东方明珠（468 m）、上海中心（632 m）、环球金融中心（492 m）、金茂大厦（421 m）。和平饭店、国际饭店等的建筑轮廓在 OSM 中没有高度标注，所以它们的字悬浮显示。
- **字形**：`npm run build:label-font` 从思源黑体 Bold（Noto Sans SC，首次运行时下载到 `scripts/.cache/fonts/`）提取所有立体字名称用到的字（当前 235 个），曲线展平、简化后写入 `src/data/label-glyphs.json`。修改了景点名称或 `label` 后要重新运行，再 `npm run build:pois`。
  - 字形数据是该字体的修改版本（子集 + 格式转换），按 SIL Open Font License 1.1 发布，许可文本与版权声明见 `src/data/label-glyphs.OFL.txt`。

## 分类

| id | 名称 | 数量 |
| --- | --- | --- |
| landmark | 经典地标 | 17 |
| oldstreet | 老街洋房 | 16 |
| museum | 博物馆展馆 | 22 |
| park | 公园滨江 | 18 |
| food | 美食小吃 | 7 |
| night | 夜景夜游 | 8 |
| shopping | 逛街购物 | 7 |
| niche | 小众打卡 | 5 |
| daytrip | 近郊一日游 | 13 |

分类定义在 `src/data/routes.js` 的 `CATEGORIES`；`pois.json` 中的顺序同时是地图标记的优先级（越靠前越不容易被缩成小圆点）。

## 地铁信息

`npm run build:transit`：从 OpenStreetMap 读取上海地铁线路关系（`route=subway`，`network=上海地铁`）、停靠点与 `railway=subway_entrance` 出入口，为每个景点找出直线距离最近的 1–2 个车站、所属线路和离景点最近的出入口编号。线路配色取自 OSM 线路关系的 `colour` 标签。

- 距离是景点坐标到出入口的**直线距离**，实际步行更远，界面上注明“直线约”。
- 5 公里内没有地铁站的（如枫泾）显示“附近 5 公里内没有地铁站”。
- 尚未开通的线路如果 OSM 中已经录入，也会被算进去；OSM 数据快照时间为 2026-12-01。

## 详情文案

1. `node scripts/research-pois.mjs [id]`：Wikidata（坐标、地址、官网、中英文维基条目）、维基百科摘要、Nominatim 结果。
2. `node scripts/fetch-wikivoyage.mjs`：英文 Wikivoyage 上海相关页面里的景点条目（含开放时间、票价、`lastedit` 日期）。
3. `node scripts/collect-facts.mjs [id]`：汇总成资料包，含中英文维基百科正文、OSM 标签（`opening_hours`、`fee`、地址）、Wikivoyage 条目、所属区（Overpass `is_in`）和地铁信息。资料偏少的景点再运行 `node scripts/extra-context.mjs` 补充维基百科中提到该名称的段落。
4. 按 [`docs/content-guide.md`](content-guide.md) 撰写 `scripts/content/{id}.json`。
5. `npm run check:content`：检查结构，并要求文案中出现的两位及以上数字（年份、高度、票价、时间等）都能在资料包中找到。v0.3 的 113 份文案全部通过。
6. `npm run build:pois` 合并进 `src/data/details.json`。

### 开放时间与票价

- 只采用 OpenStreetMap 的 `opening_hours` / `fee` 标签和明确属于该景点的 Wikivoyage 条目；界面上显示来源、来源更新日期（Wikivoyage 的 `lastedit`）和查询日期 2026-12-02（`scripts/build-pois.mjs` 中的 `CHECKED`）。
- Wikivoyage 价格早于 2019 年或没有日期的，不采用具体金额（“免费”除外）。
- 街道、步行街、滨江步道等开放空间标为“公共街区，全天可通行”，不作为易变信息处理。
- 查不到可靠来源的显示“未能核实最新信息，请以景区官方公布为准”。目前 113 个景点中有开放时间的 60 个（其中开放空间 29 个），有门票信息的 48 个（其中开放空间 23 个）。

## 图片

1. `node scripts/image-candidates.mjs [id]`：读取景点对应的 Wikimedia Commons 分类（不足 40 张时再看一级子分类），只保留 CC0 / 公有领域 / CC BY / CC BY-SA 许可、JPEG/PNG、宽 ≥1000 px、横幅比例 1.15–2.3 的照片，排除地图、标志、车站等，按“优质图片”标记、年份、清晰度排序取前 12 张。
2. 人工看缩略图挑选 2–4 张，按 Commons 文件名写入 `scripts/images.source.json`（顺序即展示顺序，第一张用作列表缩略图）。
3. `npm run build:images`：通过 Commons API 取许可与作者信息（非自由许可直接报错），下载 1280 px 缩略图（缓存在 `scripts/.cache/images/src/`），用 sharp 按内嵌 ICC 配置文件转为 sRGB（Display P3、Adobe RGB、XYB 等照片不会偏色），输出：
   - `public/img/poi/{id}-{n}-960.webp`（≤150 KB；枝叶特别密的照片会改用 840 / 720 宽）和 `-480.webp`（≤48 KB）
   - `public/img/poi/{id}-thumb.webp`（160×160，按画面重点裁切）
   - `scripts/images.json`（尺寸、作者、许可、原图页面）与 `docs/credits.md`

v0.3 共 330 张：960 宽平均 103 KB，480 宽平均 28 KB，缩略图平均 5 KB，合计 42.5 MB（773 个文件）。

## 3D 建筑

`npm run build:buildings`：Overpass 下载范围内的 OSM 建筑（WGS-84：北纬 31.16–31.28，东经 121.415–121.545，覆盖市区全部一日路线），转 GCJ-02 后切成 13–15 级矢量瓦片 `public/tiles/buildings/`。v0.3 约 3.8 万栋、234 个瓦片、1.7 MB。

## 许可

- 地图瓦片 © 高德地图。
- OpenStreetMap 数据 © OpenStreetMap 贡献者，ODbL。
- Wikidata 数据 CC0。
- 介绍文字依据维基百科、Wikivoyage（CC BY-SA）的内容改写；每个景点的详情页列出了具体条目。
- 图片作者与许可见 `docs/credits.md` 和站内“图片与资料来源”页。
- 3D 立体字字形取自思源黑体 Bold（Noto Sans SC，© 2014-2021 Adobe），SIL Open Font License 1.1，见 `src/data/label-glyphs.OFL.txt`。
