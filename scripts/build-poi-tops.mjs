// 用 OpenStreetMap 建筑高度，找出“立在楼顶”的景点：坐标落在（或紧挨着）有高度标注的建筑上的地标、展馆等
// 3D 立体字会放在这些建筑的楼顶上方，其余景点的立体字悬浮在地面上方
// 输入：scripts/.cache/osm-buildings.json（npm run build:buildings 下载的 OSM 建筑数据）、scripts/pois.source.json
// 输出：scripts/poi-tops.json（景点 id → 建筑高度，米）
// 用法：node scripts/build-poi-tops.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const CACHE = new URL('./.cache/osm-buildings.json', import.meta.url);
if (!existsSync(CACHE)) throw new Error('缺少 scripts/.cache/osm-buildings.json，请先运行 npm run build:buildings');
const osm = JSON.parse(readFileSync(CACHE, 'utf8'));
const pois = JSON.parse(readFileSync(new URL('./pois.source.json', import.meta.url), 'utf8'));

// 只有这些分类的景点本身是一栋楼；街区、公园、滨江等不放到楼顶
const BUILDING_CATS = new Set(['landmark', 'museum', 'shopping', 'niche']);
const MIN_TOP = 60;
const NEAR_M = 25;

const num = (v) => {
  const m = String(v ?? '').replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
};
function heightOf(tags) {
  const h = num(tags.height);
  if (h > 0) return h;
  const lv = num(tags['building:levels']);
  return lv > 0 ? lv * 3.2 : NaN;
}
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToRing([x, y], ring, kx, ky) {
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const ax = ring[i - 1][0] * kx;
    const ay = ring[i - 1][1] * ky;
    const bx = ring[i][0] * kx;
    const by = ring[i][1] * ky;
    const px = x * kx;
    const py = y * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}

const items = [];
for (const el of osm.elements) {
  const t = el.tags || {};
  if (!t.building && !t['building:part']) continue;
  const h = heightOf(t);
  if (!(h > 0)) continue;
  const rings = [];
  if (el.type === 'way' && el.geometry) rings.push(el.geometry.map((g) => [g.lon, g.lat]));
  else if (el.type === 'relation') for (const m of el.members || []) if (m.role !== 'inner' && m.geometry) rings.push(m.geometry.map((g) => [g.lon, g.lat]));
  if (rings.length) items.push({ h, rings, name: t.name || t['name:zh'] || '' });
}

const out = {};
for (const p of pois) {
  if (!BUILDING_CATS.has(p.cat)) continue;
  const pt = [p.lng, p.lat];
  const kx = 111320 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110540;
  let best = null;
  for (const it of items) {
    for (const r of it.rings) {
      const d = inRing(pt, r) ? 0 : distToRing(pt, r, kx, ky);
      if (d <= NEAR_M && (!best || it.h > best.h)) best = { h: it.h, d, name: it.name };
    }
  }
  if (best && best.h >= MIN_TOP) {
    out[p.id] = Math.round(best.h);
    console.log(p.id.padEnd(18), p.name.padEnd(12), `${Math.round(best.h)} m`.padEnd(8), best.d ? `${Math.round(best.d)} m 外` : '楼内', best.name);
  }
}
writeFileSync(new URL('./poi-tops.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`共 ${Object.keys(out).length} 个景点的立体字放在楼顶`);
