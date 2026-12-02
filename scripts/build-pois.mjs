// 生成前端数据：
//   src/data/pois.json    —— 地图与列表用的精简数据（坐标转换为 GCJ-02），随首屏加载
//   src/data/details.json —— 详情页数据（介绍、贴士、开放信息、交通、图片署名），打开详情时按需加载
// 输入：scripts/pois.source.json（WGS-84 坐标，来自 OpenStreetMap / Wikidata 并经人工核对）
//       scripts/content/{id}.json（详情文案，见 scripts/check-content.mjs）
//       scripts/transit.json（build-transit.mjs 生成）、scripts/images.json（build-images.mjs 生成）
//       scripts/poi-tops.json（build-poi-tops.mjs 生成：3D 立体字放在楼顶的景点及建筑高度）
// pois.source.json 中可选的 label 字段是 3D 竖排立体字用的短名称（名称过长时使用）。
// 高德瓦片使用 GCJ-02 坐标系，页面运行时直接使用转换后的坐标，无需再做任何偏移。
// 运行：npm run build:pois
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { wgs84ToGcj02 } from '../src/geo.js';

// 开放时间、票价等易变信息的查询日期（上海时间）
const CHECKED = '2026-12-02';

const read = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const src = read('./pois.source.json');
const { pois: transit, lineColors } = read('./transit.json');
const images = read('./images.json');
const districts = existsSync(new URL('./.cache/districts.json', import.meta.url)) ? read('./.cache/districts.json') : {};
const tops = read('./poi-tops.json');

const lines = (s) => `${s.lines.join('/')}号线`;
const station = (s) => `${s.name.replace(/站$/, '')}站`;
function metroShort(t) {
  const s = t?.[0];
  if (!s || s.dist > 5000) return undefined;
  if (s.dist > 1500) return `距${station(s)}约 ${(s.dist / 1000).toFixed(1)} 公里`;
  return `${station(s)} · ${lines(s)}`;
}

const missing = [];
const pois = [];
const details = {};
for (const { lat, lng, desc, ...rest } of src) {
  const [gLng, gLat] = wgs84ToGcj02(lng, lat);
  const file = new URL(`./content/${rest.id}.json`, import.meta.url);
  const c = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (!c) missing.push(rest.id);
  const imgs = images[rest.id] || [];
  const district = (c?.address?.text.match(/^(\S+?区)/) || [])[1] || districts[rest.id];
  pois.push({
    ...rest,
    desc: c?.desc || desc,
    metro: metroShort(transit[rest.id]),
    district,
    aliases: c?.aliases?.length ? c.aliases : undefined,
    img: imgs.length,
    top: tops[rest.id],
    lat: +gLat.toFixed(6),
    lng: +gLng.toFixed(6),
  });
  details[rest.id] = {
    intro: c?.intro || [],
    duration: c?.duration || null,
    bestTime: c?.bestTime || null,
    tips: c?.tips || [],
    address: c?.address || null,
    hours: c?.hours || null,
    price: c?.price || null,
    caveat: c?.caveat || null,
    transit: (transit[rest.id] || []).filter((s) => s.dist <= 5000),
    sources: c?.sources || [],
    images: imgs,
  };
}

writeFileSync(new URL('../src/data/pois.json', import.meta.url), JSON.stringify(pois, null, 1) + '\n');
writeFileSync(new URL('../src/data/details.json', import.meta.url), JSON.stringify({ checked: CHECKED, lineColors, pois: details }) + '\n');
console.log(`已生成 ${pois.length} 个景点（GCJ-02）与详情数据${missing.length ? `；缺少文案：${missing.join(' ')}` : ''}`);
