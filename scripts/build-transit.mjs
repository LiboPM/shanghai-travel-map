// 用 OpenStreetMap 的上海地铁数据，为每个景点找出最近的地铁站、所属线路和离景点最近的出入口
// 距离为景点坐标到出入口（无出入口数据时取车站）的直线距离，实际步行距离会更长
// 输入：scripts/pois.source.json（WGS-84）；OSM 数据缓存在 scripts/.cache/metro-*.json，不存在时自动从 Overpass 下载
// 输出：scripts/transit.json（lineColors：各线路官方配色，取自 OSM 线路关系的 colour 标签；pois：每个景点的车站）
// 用法：node scripts/build-transit.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const CACHE = new URL('./.cache/', import.meta.url);
const BBOX = '30.6,120.8,31.9,122.1';
const OVERPASS = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const QUERIES = {
  'metro-stations.json': `[out:json][timeout:120];(node["railway"="station"](${BBOX});node["railway"="subway_entrance"](${BBOX}););out;`,
  'metro-routes.json': `[out:json][timeout:120];rel["route"="subway"](${BBOX});out body;`,
  'metro-members.json': `[out:json][timeout:120];rel["route"="subway"](${BBOX});node(r);out;`,
};

async function load(name) {
  const file = new URL(name, CACHE);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).elements;
  mkdirSync(CACHE, { recursive: true });
  for (let i = 0; i < 5; i++) {
    const res = await fetch(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(QUERIES[name]), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ShanghaiTravelMapBuild/0.3' } });
    if (res.ok) {
      const text = await res.text();
      writeFileSync(file, text);
      return JSON.parse(text).elements;
    }
    await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
  }
  throw new Error('Overpass 下载失败：' + name);
}

const dist = (aLat, aLng, bLat, bLng) => {
  const x = (bLng - aLng) * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180)) * 111320;
  const y = (bLat - aLat) * 110540;
  return Math.hypot(x, y);
};

const [stationEls, routeEls, memberEls] = await Promise.all(['metro-stations.json', 'metro-routes.json', 'metro-members.json'].map(load));

const memberName = new Map(memberEls.map((e) => [e.id, e.tags?.name]));
const linesByName = new Map();
const lineColors = {};
for (const r of routeEls) {
  if (r.tags?.network !== '上海地铁' || !r.tags.ref) continue;
  if (/^#[0-9a-f]{6}$/i.test(r.tags.colour || '')) lineColors[r.tags.ref] = r.tags.colour.toUpperCase();
  for (const m of r.members || []) {
    if (m.type !== 'node' || !/^(stop|stop_entry_only|stop_exit_only)$/.test(m.role)) continue;
    const name = memberName.get(m.ref);
    if (!name) continue;
    if (!linesByName.has(name)) linesByName.set(name, new Set());
    linesByName.get(name).add(r.tags.ref);
  }
}

// 不少车站在 OSM 中没有 railway=station 节点，因此同时用线路关系里的停靠点定位车站
const groups = new Map();
for (const e of [...memberEls, ...stationEls.filter((s) => s.tags?.railway === 'station')]) {
  const name = e.tags?.name;
  if (!name || !linesByName.has(name)) continue;
  if (!groups.has(name)) groups.set(name, { name, pts: [], entrances: [] });
  groups.get(name).pts.push([e.lat, e.lon]);
}
const stations = [...groups.values()].map((g) => ({
  ...g,
  lat: g.pts.reduce((s, p) => s + p[0], 0) / g.pts.length,
  lng: g.pts.reduce((s, p) => s + p[1], 0) / g.pts.length,
  lines: [...linesByName.get(g.name)].sort((a, b) => +a - +b),
}));

for (const e of stationEls) {
  if (e.tags?.railway !== 'subway_entrance') continue;
  let best = null;
  for (const s of stations) {
    const d = Math.min(...s.pts.map((p) => dist(e.lat, e.lon, p[0], p[1])));
    if (d < 400 && (!best || d < best.d)) best = { s, d };
  }
  const ref = /^\d{1,2}[A-Za-z]?$/.test(e.tags.ref || '') ? e.tags.ref : null;
  if (best) best.s.entrances.push({ lat: e.lat, lng: e.lon, ref });
}

const pois = JSON.parse(readFileSync(new URL('./pois.source.json', import.meta.url), 'utf8'));
const out = {};
for (const p of pois) {
  const ranked = stations
    .map((s) => {
      let d = dist(p.lat, p.lng, s.lat, s.lng);
      let exit = null;
      if (s.entrances.length) {
        const ents = s.entrances.map((en) => ({ ...en, d: dist(p.lat, p.lng, en.lat, en.lng) })).sort((a, b) => a.d - b.d);
        d = ents[0].d;
        exit = ents.find((en) => en.ref && en.d <= ents[0].d + 50)?.ref || null;
      }
      return { name: s.name, lines: s.lines, exit, dist: Math.round(d / 10) * 10 };
    })
    .sort((a, b) => a.dist - b.dist);
  const picks = ranked.filter((s, i) => i === 0 || (s.dist <= 1200 && s.dist <= ranked[0].dist * 1.8)).slice(0, 2);
  out[p.id] = picks;
}
const sortedColors = Object.fromEntries(Object.entries(lineColors).sort((a, b) => +a[0] - +b[0]));
writeFileSync(new URL('./transit.json', import.meta.url), JSON.stringify({ lineColors: sortedColors, pois: out }, null, 1) + '\n');
const far = Object.entries(out).filter(([, v]) => v[0].dist > 1500);
console.log(`已计算 ${Object.keys(out).length} 个景点的地铁信息（车站 ${stations.length} 个）；最近车站超过 1.5 公里：${far.map(([k, v]) => `${k}(${v[0].dist}m)`).join(' ')}`);
