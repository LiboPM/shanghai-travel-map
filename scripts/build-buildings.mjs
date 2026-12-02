// 生成 3D 建筑矢量瓦片：OpenStreetMap 建筑轮廓（WGS-84）→ GCJ-02 → public/tiles/buildings/{z}/{x}/{y}.pbf
// 瓦片随站点一起静态部署，不依赖任何第三方矢量瓦片服务。
// 运行：npm run build:buildings（首次会通过 Overpass API 下载数据并缓存到 scripts/.cache/）
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';
import { wgs84ToGcj02 } from '../src/geo.js';

// 覆盖全部市区一日路线（含西岸、虹口）与市中心主要景点（WGS-84：南、西、北、东）
const BBOX = { s: 31.16, w: 121.415, n: 31.28, e: 121.545 };
const MIN_Z = 13;
const MAX_Z = 15;
// z13–14 只保留高层建筑（天际线），z15 包含全部建筑
const TALL_M = 50;

const CACHE = new URL('./.cache/osm-buildings.json', import.meta.url);
const OUT = new URL('../public/tiles/buildings/', import.meta.url);
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

async function loadOsm() {
  if (existsSync(CACHE)) return JSON.parse(readFileSync(CACHE, 'utf8'));
  const b = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
  const query = `[out:json][timeout:300];(way["building"](${b});relation["building"](${b});way["building:part"](${b}););out tags geom;`;
  for (const url of ENDPOINTS) {
    try {
      console.log(`下载 OSM 建筑数据：${url}`);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', 'user-agent': 'shanghai-travel-map-build' },
        body: new URLSearchParams({ data: query }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      mkdirSync(new URL('./', CACHE), { recursive: true });
      writeFileSync(CACHE, JSON.stringify(json));
      return json;
    } catch (err) {
      console.warn(`  失败：${err.message}`);
    }
  }
  throw new Error('所有 Overpass 节点都不可用，请稍后重试');
}

const num = (v) => {
  if (v == null) return NaN;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
};

// 由 id 得到稳定的 0–1 伪随机数，用于给缺少高度标签的建筑估算高度
const rand = (id) => {
  let x = Number(id) % 2147483647;
  x = (x * 16807) % 2147483647;
  x = (x * 16807) % 2147483647;
  return x / 2147483647;
};

const eq = (a, b) => a[0] === b[0] && a[1] === b[1];
const closed = (r) => r.length > 3 && eq(r[0], r[r.length - 1]);

function areaM2(ring) {
  const lat0 = (ring[0][1] * Math.PI) / 180;
  const kx = 111320 * Math.cos(lat0);
  const ky = 110540;
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += ring[j][0] * kx * (ring[i][1] * ky) - ring[i][0] * kx * (ring[j][1] * ky);
  }
  return Math.abs(s / 2);
}

function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function centroid(ring) {
  let x = 0;
  let y = 0;
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) {
    x += ring[i][0];
    y += ring[i][1];
  }
  return [x / n, y / n];
}

function assembleRings(ways) {
  const rings = [];
  const pool = ways.map((w) => w.slice());
  while (pool.length) {
    let ring = pool.shift();
    let guard = 0;
    while (!closed(ring) && guard++ < 500) {
      const end = ring[ring.length - 1];
      const i = pool.findIndex((w) => eq(w[0], end) || eq(w[w.length - 1], end));
      if (i < 0) break;
      let w = pool.splice(i, 1)[0];
      if (!eq(w[0], end)) w = w.reverse();
      ring = ring.concat(w.slice(1));
    }
    if (closed(ring)) rings.push(ring);
  }
  return rings;
}

const SMALL_TYPES = new Set(['garage', 'garages', 'shed', 'kiosk', 'hut', 'toilets', 'service', 'carport', 'gatehouse', 'guardhouse', 'transformer_tower', 'container']);

function heights(tags, area, id) {
  let h = num(tags.height);
  let tagged = h > 0;
  if (!tagged) {
    const lv = num(tags['building:levels']);
    if (lv > 0) {
      h = lv * 3.2 + (num(tags['roof:levels']) > 0 ? num(tags['roof:levels']) * 2.5 : 0);
      tagged = true;
    }
  }
  let b = num(tags.min_height);
  if (!(b >= 0)) {
    const ml = num(tags['building:min_level']);
    b = ml > 0 ? ml * 3.2 : 0;
  }
  const type = tags.building || tags['building:part'] || 'yes';
  if (!tagged) {
    const r = rand(id);
    if (type === 'roof') {
      h = 6;
      b = 5;
    } else if (SMALL_TYPES.has(type)) h = 3.5 + r * 2;
    else if (type === 'house' || type === 'detached' || type === 'terrace' || area < 120) h = 6 + r * 4;
    else if (area < 400) h = 8 + r * 8;
    else if (type === 'residential' || type === 'apartments' || type === 'dormitory') h = 18 + r * 40;
    else if (type === 'commercial' || type === 'office' || type === 'retail' || type === 'hotel') h = 16 + r * 30;
    else if (area < 2000) h = 10 + r * 20;
    else h = 14 + r * 22;
  }
  if (b >= h) b = Math.max(0, h - 1);
  return { h: Math.round(h), b: Math.round(b), est: tagged ? 0 : 1 };
}

function toGcj(ring) {
  return ring.map(([lng, lat]) => {
    const [x, y] = wgs84ToGcj02(lng, lat);
    return [+x.toFixed(6), +y.toFixed(6)];
  });
}

const osm = await loadOsm();
const items = [];
for (const el of osm.elements) {
  const t = el.tags || {};
  if (t.building === 'no' || t.location === 'underground' || t.building === 'underground') continue;
  const isPart = Boolean(t['building:part']) && t['building:part'] !== 'no';
  if (el.type === 'way' && el.geometry) {
    const ring = el.geometry.map((g) => [g.lon, g.lat]);
    if (!closed(ring)) continue;
    items.push({ id: el.id, tags: t, isPart, polys: [[ring]] });
  } else if (el.type === 'relation' && el.members) {
    const outers = assembleRings(el.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry.map((g) => [g.lon, g.lat])));
    const inners = assembleRings(el.members.filter((m) => m.type === 'way' && m.role === 'inner' && m.geometry).map((m) => m.geometry.map((g) => [g.lon, g.lat])));
    const polys = outers.map((o) => [o, ...inners.filter((r) => pointInRing(r[0], o))]);
    if (polys.length) items.push({ id: el.id, tags: t, isPart, polys });
  }
}

// OSM 简单 3D 建筑规范：若建筑轮廓内含有 building:part，则只渲染各部分，不渲染外轮廓
const parts = items.filter((i) => i.isPart);
const partCentroids = parts.map((p) => centroid(p.polys[0][0]));
const outlines = items.filter((i) => !i.isPart);
let suppressed = 0;
for (const o of outlines) {
  const outer = o.polys[0][0];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of outer) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  o.hasParts = partCentroids.some(([x, y]) => x >= minX && x <= maxX && y >= minY && y <= maxY && o.polys.some((p) => pointInRing([x, y], p[0])));
  if (o.hasParts) suppressed += 1;
}

// 陆家嘴“四件套”：夜间单独用霓虹色渲染，其余建筑使用亮灯窗户贴图
const ICON_NAMES = ['东方明珠', '上海中心大厦', '上海环球金融中心', '金茂大厦'];
const icons = outlines.filter((o) => ICON_NAMES.some((n) => (o.tags.name || '').includes(n)));
const isIcon = (it) => {
  if (icons.includes(it)) return true;
  if (!it.isPart) return false;
  const c = centroid(it.polys[0][0]);
  return icons.some((o) => o.polys.some((p) => pointInRing(c, p[0])));
};
console.log(`地标：${icons.map((o) => o.tags.name).join('、')}`);

const all = [];
for (const it of items) {
  if (it.hasParts) continue;
  const area = areaM2(it.polys[0][0]);
  const { h, b, est } = heights(it.tags, area, it.id);
  const lm = isIcon(it) ? 1 : 0;
  for (const poly of it.polys) {
    all.push({
      type: 'Feature',
      properties: { h, b, e: est, lm },
      geometry: { type: 'Polygon', coordinates: poly.map(toGcj) },
    });
  }
}
const tall = all.filter((f) => f.properties.h >= TALL_M);

const vtOpts = { maxZoom: MAX_Z, indexMaxZoom: MAX_Z, tolerance: 1.5, extent: 4096, buffer: 48 };
const idxAll = geojsonvt({ type: 'FeatureCollection', features: all }, vtOpts);
const idxTall = geojsonvt({ type: 'FeatureCollection', features: tall }, vtOpts);

const [gw, gs] = wgs84ToGcj02(BBOX.w, BBOX.s);
const [ge, gn] = wgs84ToGcj02(BBOX.e, BBOX.n);
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
let files = 0;
let bytes = 0;
let maxTile = 0;
for (let z = MIN_Z; z <= MAX_Z; z++) {
  const idx = z < MAX_Z ? idxTall : idxAll;
  for (let x = lon2x(gw, z); x <= lon2x(ge, z); x++) {
    for (let y = lat2y(gn, z); y <= lat2y(gs, z); y++) {
      const dir = new URL(`${z}/${x}/`, OUT);
      mkdirSync(dir, { recursive: true });
      const tile = idx.getTile(z, x, y);
      const buf = tile && tile.features.length ? vtpbf.fromGeojsonVt({ buildings: tile }, { version: 2 }) : new Uint8Array(0);
      writeFileSync(new URL(`${y}.pbf`, dir), buf);
      files += 1;
      bytes += buf.length;
      maxTile = Math.max(maxTile, buf.length);
    }
  }
}

const meta = { bounds: [+gw.toFixed(5), +gs.toFixed(5), +ge.toFixed(5), +gn.toFixed(5)], minzoom: MIN_Z, maxzoom: MAX_Z, buildings: all.length };
writeFileSync(new URL('../src/data/buildings-meta.json', import.meta.url), JSON.stringify(meta, null, 1) + '\n');
console.log(
  `建筑 ${all.length} 个（含 ${parts.length} 个 building:part，隐藏 ${suppressed} 个被拆分的外轮廓；高层 ${tall.length} 个）`,
);
console.log(`瓦片 ${files} 个，共 ${(bytes / 1024 / 1024).toFixed(2)} MB，最大单块 ${(maxTile / 1024).toFixed(0)} KB`);
