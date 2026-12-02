# 景点详情文案撰写规范

每个景点打开后有详情页：图集 + 多段介绍 + 结构化信息。详情文案存放在 `scripts/content/{id}.json`，
由 `npm run build:pois` 合并进 `src/data/details.json`。v0.3 的 113 份文案都按本规范、只依据资料包撰写，并通过了校验脚本。

新增或修改景点文案的流程：

1. `node scripts/research-pois.mjs <id>`、`node scripts/collect-facts.mjs <id>`（资料偏少时再跑 `node scripts/extra-context.mjs`）生成资料包；
2. 按下文规范写 `scripts/content/<id>.json`；
3. `npm run check:content -- <id>` 校验，全部 ✓ 后 `npm run build:pois`。

## 输入
- 资料包：`scripts/.cache/facts/{id}.json`，字段：
  - `name` `cat` `district`（所属区，来自 OSM 行政区）
  - `zhwiki` / `enwiki`：维基百科正文（`title` `url` `text`），可能为 null
  - `wikidata`：`qid` `address`（英文/中文地址）`website` `inception` `desc`
  - `osm`：匹配到的 OpenStreetMap 对象（`id` 如 `way/161090899`，`tags` 中可能有 `opening_hours` `fee` `addr:*`），`address` 为 Nominatim 结构化地址（road、house_number 等）
  - `wikivoyage`：Wikivoyage 英文版条目（`page` 如 `Shanghai/Huangpu`，`hours` `price` `address` `directions` `content` `lastedit`）。**注意：这是按名称/距离粗匹配的，里面可能混入附近其他景点的条目，只能使用明确就是本景点的那一条。**
  - `extra`（部分景点才有）：维基百科里提到该名称的其他条目段落，是搜索结果，**可能与本景点无关**，只使用明确讲的是本景点的内容。
  - `transit`：程序计算的最近地铁站（不用你写进 JSON，界面会自动显示；贴士里可以引用）
- 旧版简介：`scripts/pois.source.json` 中该景点的 `desc`（部分景点为空）。

## 输出：`scripts/content/{id}.json`（UTF-8，2 空格缩进）
```json
{
  "id": "sh-museum",
  "desc": "一句话简介，≤45 字为宜（上限 60），用于列表与卡片",
  "intro": ["第一段……", "第二段……", "第三段（可选）……"],
  "duration": "2–3 小时",
  "bestTime": "工作日上午人少；……",
  "tips": ["贴士 1", "贴士 2", "贴士 3"],
  "address": { "text": "黄浦区人民大道201号", "source": "OpenStreetMap" },
  "hours": { "text": "每天 09:00–17:00（16:00 停止入场）", "source": "Wikivoyage", "sourceDate": null },
  "price": { "text": "免费", "source": "OpenStreetMap / Wikivoyage", "sourceDate": null },
  "caveat": null,
  "aliases": ["Shanghai Museum", "上博"],
  "sources": [
    { "label": "维基百科：上海博物馆", "url": "https://zh.wikipedia.org/wiki/…" },
    { "label": "Wikivoyage：Shanghai/Huangpu", "url": "https://en.wikivoyage.org/wiki/Shanghai/Huangpu" },
    { "label": "OpenStreetMap", "url": "https://www.openstreetmap.org/way/161090899" }
  ]
}
```

## 硬性规则
1. **只写资料包里有依据的事实。** 不得凭记忆补充年份、高度、面积、人物、票价、开放时间、排名、"最大/第一"之类说法。资料包里没有的就不写。资料互相矛盾时，选更可靠/更新的说法或干脆不写具体数字，并可在 `caveat` 里简短说明。
2. 用自己的话概括，不要大段照抄或直译维基百科原句。
3. 简体中文，语气是靠谱的旅行指南：具体、克制、好读。不用"必打卡""绝美"之类营销腔，不用第一人称，不用 emoji。
4. `intro`：2–4 段，总计约 250–600 字。建议结构：①它是什么、在哪、最大的特点；②历史沿革（有资料才写）；③现在去能看到/体验什么、值得留意的细节。
5. `desc`：一句话，与 intro 一致，不重复景点名开头也可以。旧版有 desc 且准确的可以保留或微调。
6. `duration`：建议游玩时长（编辑建议，例如"1 小时左右""半天"）。
7. `bestTime`：最佳游览时段/季节。可以给常识性建议（如夜景在天黑亮灯后、园林在春秋季）；涉及具体花期、活动时间时必须有资料依据。
8. `tips`：2–4 条实用贴士。可以来自资料（如 Wikivoyage 的 directions/content、维基百科提到的需预约等），也可以是低风险的通用建议（如节假日人多、穿舒适的鞋、可与附近某景点串联——附近景点须是本项目已有的景点或资料中提到的）。不要写票价、具体营业时间（那些放在 hours/price）。
9. `address`：用中文写"区 + 道路 + 门牌号"，例如"黄浦区人民大道201号"。依据 `osm.tags.addr:*`、`osm.address`（road + house_number）、`wikidata.address`、Wikivoyage 中文地址。只有道路没有门牌时写到道路；街区/街道类写成"徐汇区武康路"或"黄浦区中山东一路（外滩沿线）"这类。`source` 填所依据的来源名（OpenStreetMap / Wikidata / Wikivoyage / 维基百科）。区名用资料包的 `district`。
10. `hours` 与 `price`（易变信息）：
    - 只能来自：`osm.tags.opening_hours` / `osm.tags.fee`、`charge`（source 写 "OpenStreetMap"，sourceDate 写 null，若有 `check_date` 标签则写它），或明确属于本景点的 Wikivoyage 条目的 `hours` / `price`（source 写 "Wikivoyage"，sourceDate 写该条目的 `lastedit`，没有就 null）。
    - 忠实翻译成简洁中文，例如 "Tue-Sun 09:00-17:00 (last entry at 16:00)" → "周二至周日 09:00–17:00（16:00 停止入场）"；"Mo-Su 09:00-17:00" → "每天 09:00–17:00"；`fee=no` → "免费"。时间统一 24 小时制 HH:MM。金额写成 "¥40" 形式。
    - 价格：Wikivoyage 价格条目若 `lastedit` 早于 2019 年或没有日期，则 **不要采用具体金额**（price 设为 null），但"免费"可以采用。
    - 公共街道、步行街、滨江步道、开放式街区等没有门禁的地方：hours 可写 `{ "text": "公共街区，全天可通行（沿街店铺营业时间各异）", "source": "公共空间", "sourceDate": null }`，price 可写 `{ "text": "免费（店铺消费另计）", "source": "公共空间", "sourceDate": null }`。只有确定是开放空间时才这样写。
    - 美食街/餐馆的人均消费没有可靠来源，price 设为 null。
    - 其余情况一律设为 null（界面会显示"未核实，请以官方公布为准"）。
11. `caveat`：可选，≤60 字，面向用户的一句提醒，例如资料较旧、景点改造中、需提前预约等（须有依据），没有则为 null。
12. `aliases`：英文名、常见别称（必须出现在资料里，如维基百科标题、OSM name:en、Wikivoyage 名称）。没有就 []。
13. `sources`：列出你实际用到的资料链接（维基百科 url、Wikivoyage 页面 `https://en.wikivoyage.org/wiki/{page}`、OSM 对象 `https://www.openstreetmap.org/{osm.id}`、`extra` 中用到的条目 url）。至少 1 条。
14. 数字：文案中出现的所有两位及以上的数字都必须能在资料包原文中找到（校验脚本会检查）。年份写阿拉伯数字。

## 自检
写完后在仓库根目录运行 `node scripts/check-content.mjs id1 id2 …`，修复所有 ✗ 项直到全部 ✓。
