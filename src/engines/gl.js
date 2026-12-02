// 3D 地图引擎（MapLibre GL）
// - 底图：高德栅格瓦片（GCJ-02），夜间模式在 GPU 上反相调色；地球视角使用高德卫星瓦片
// - 3D 建筑：OpenStreetMap 建筑轮廓，构建时转为 GCJ-02 并切成静态矢量瓦片（public/tiles/buildings）
// - 路线：平滑曲线 + 发光光带 + 流动光点；无人机游览逐帧控制相机
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import POIS from '../data/pois.json';
import { CATEGORIES } from '../data/routes.js';
import BMETA from '../data/buildings-meta.json';
import { declutter, throttled } from '../declutter.js';
import { createLabels3d } from './labels3d.js';

const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const POI = Object.fromEntries(POIS.map((p) => [p.id, p]));

const SUB = [1, 2, 3, 4];
const ROAD_TILES = SUB.map((s) => `https://webrd0${s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}`);
const SAT_TILES = SUB.map((s) => `https://webst0${s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}`);
// 栅格瓦片走自定义协议：单次请求超时后换一个子域名重试，避免个别瓦片卡住导致地图“缺块”
let protocolAdded = false;
function addAmapProtocol() {
  if (protocolAdded) return;
  protocolAdded = true;
  maplibregl.addProtocol('amap', async (params, abortController) => {
    const [, kind, z, x, y] = params.url.match(/^amap:\/\/(road|sat)\/(\d+)\/(\d+)\/(\d+)/);
    const templates = kind === 'road' ? ROAD_TILES : SAT_TILES;
    const first = (+x + +y) % templates.length;
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      const url = templates[(first + attempt) % templates.length].replace('{x}', x).replace('{y}', y).replace('{z}', z);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), attempt === 0 ? 6000 : 9000);
      const relay = () => ctl.abort();
      abortController.signal.addEventListener('abort', relay);
      try {
        const res = await fetch(url, { signal: ctl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { data: await res.arrayBuffer(), cacheControl: res.headers.get('cache-control'), expires: res.headers.get('expires') };
      } catch (err) {
        lastError = err;
        if (abortController.signal.aborted) throw err;
      } finally {
        clearTimeout(timer);
        abortController.signal.removeEventListener('abort', relay);
      }
    }
    throw lastError;
  });
}

const BASE_URL = new URL(import.meta.env.BASE_URL, location.href).href;
const BUILDING_TILES = [`${BASE_URL}tiles/buildings/{z}/{x}/{y}.pbf`];

// 总览范围（GCJ-02，[lng, lat]）：人民广场—外滩—陆家嘴
const OVERVIEW = [
  [121.462, 31.214],
  [121.512, 31.252],
];
const EMPTY = { type: 'FeatureCollection', features: [] };
// 卫星图与街道图的交叉淡入：开场俯冲时卫星图保留得更久，给街道瓦片留出加载时间
const SAT_OPACITY = ['interpolate', ['linear'], ['zoom'], 11.5, 1, 13.6, 0];
const ROAD_OPACITY = ['interpolate', ['linear'], ['zoom'], 11, 0, 13.2, 1];
const SAT_OPACITY_INTRO = ['interpolate', ['linear'], ['zoom'], 13.2, 1, 14.8, 0];
const ROAD_OPACITY_INTRO = ['interpolate', ['linear'], ['zoom'], 13.4, 0, 14.8, 1];
const INTRO_START = { center: [96, 24], zoom: window.matchMedia('(max-width: 899px)').matches ? 0.75 : 1.5, pitch: 0, bearing: 0 };
// 环绕超高层时把镜头拉远一些，让塔顶留在画面里
const TALL_STOP_ZOOM = { 'sh-tower': -1.1, wfc: -0.8, pearl: -0.6 };
const CLEAR = 'rgba(0,0,0,0)';

const THEMES = {
  day: {
    bg: '#dfe3e8',
    road: { 'raster-brightness-min': 0, 'raster-brightness-max': 1, 'raster-saturation': 0, 'raster-contrast': 0, 'raster-hue-rotate': 0 },
    sat: { 'raster-brightness-min': 0, 'raster-brightness-max': 1, 'raster-saturation': 0.1, 'raster-contrast': 0.05 },
    buildingColor: ['interpolate', ['linear'], ['get', 'h'], 0, '#efe9e1', 30, '#e4ded6', 100, '#d5dbe6', 250, '#bfcde8', 500, '#a7bdee'],
    landmarkColor: ['interpolate', ['linear'], ['get', 'h'], 0, '#dfe6f2', 300, '#b5c8ee', 632, '#93aef0'],
    buildingOpacity: 0.95,
    windows: false,
    sky: {
      'sky-color': '#7fb8ff',
      'horizon-color': '#dceaff',
      'fog-color': '#eef3f9',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.85,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 8, 0],
    },
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.42, position: [1.2, 210, 32] },
    glow: 0.32,
    casing: 0.95,
    lineMix: 0,
  },
  night: {
    bg: '#04060d',
    // 反相 + 色相旋转 180°：把浅色底图变成深色，同时基本保留水系、绿地的色相
    road: { 'raster-brightness-min': 0.86, 'raster-brightness-max': 0.02, 'raster-saturation': -0.45, 'raster-contrast': 0.18, 'raster-hue-rotate': 180 },
    sat: { 'raster-brightness-min': 0, 'raster-brightness-max': 0.62, 'raster-saturation': -0.15, 'raster-contrast': 0.12 },
    buildingColor: ['interpolate', ['linear'], ['get', 'h'], 0, '#141b36', 25, '#1c2850', 80, '#2a3d85', 200, '#3f5fe0', 400, '#7c5cff', 620, '#d08cff'],
    landmarkColor: ['interpolate', ['linear'], ['get', 'h'], 0, '#4a2fb8', 150, '#7a4dff', 350, '#b06bff', 632, '#f0a6ff'],
    buildingOpacity: 1,
    windows: true,
    sky: {
      'sky-color': '#050816',
      'horizon-color': '#1b2a66',
      'fog-color': '#070b1d',
      'sky-horizon-blend': 0.55,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.8,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 8, 0],
    },
    light: { anchor: 'viewport', color: '#aebfff', intensity: 0.38, position: [1.3, 200, 40] },
    glow: 0.75,
    casing: 0,
    lineMix: 0.35,
  },
};

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mixWhite = ([r, g, b], k) => [r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k].map(Math.round);
const rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${a.toFixed(3)})`;

function heightExpr() {
  // 13–14.6 级之间建筑从地面“长”出来；俯冲落地时会有生长效果
  return ['interpolate', ['linear'], ['zoom'], 13, 0, 14.6, ['get', 'h']];
}
function baseExpr() {
  return ['interpolate', ['linear'], ['zoom'], 13, 0, 14.6, ['get', 'b']];
}

// 夜景“亮灯的窗户”贴图：三种亮灯比例，按建筑高度取余分配，避免整片城市千篇一律
const WINDOW_PATTERN = ['case', ['>=', ['get', 'h'], 120], 'win-tall', ['match', ['%', ['get', 'h'], 3], 0, 'win-0', 1, 'win-1', 'win-2']];

function addWindowPatterns(map) {
  const S = 64;
  [0.32, 0.45, 0.58].forEach((lit, k) => {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#0e1534';
    g.fillRect(0, 0, S, S);
    let seed = 97 + k * 131;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let y = 3; y < S; y += 9) {
      for (let x = 2; x < S; x += 8) {
        const r = rnd();
        g.fillStyle = r < lit ? (rnd() > 0.75 ? '#d7e6ff' : rnd() > 0.5 ? '#ffe2a0' : '#ffc76b') : r < lit + 0.2 ? '#22306a' : '#18214a';
        g.fillRect(x, y, 4, 5);
      }
    }
    const data = g.getImageData(0, 0, S, S).data;
    if (!map.hasImage(`win-${k}`)) map.addImage(`win-${k}`, { width: S, height: S, data: new Uint8Array(data.buffer) }, { pixelRatio: 2 });
  });
  // 超高层：玻璃幕墙 + 竖向灯带
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#101a44';
  g.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 8) {
    g.fillStyle = x % 16 === 0 ? 'rgba(120,190,255,0.85)' : 'rgba(70,110,220,0.55)';
    g.fillRect(x, 0, 2, S);
  }
  let seed = 4242;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 2; y < S; y += 6) {
    for (let x = 3; x < S; x += 8) {
      if (rnd() < 0.42) {
        g.fillStyle = rnd() > 0.5 ? '#e6f0ff' : '#ffe3a3';
        g.fillRect(x, y, 4, 3);
      }
    }
  }
  const data = g.getImageData(0, 0, S, S).data;
  if (!map.hasImage('win-tall')) map.addImage('win-tall', { width: S, height: S, data: new Uint8Array(data.buffer) }, { pixelRatio: 2 });
}

// 开场俯冲前预取沿途瓦片（写入浏览器 HTTP 缓存，URL 与 MapLibre 请求的完全一致）
function tileXY(lng, lat, z) {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
}
function tileUrls(templates, [lng, lat], z, span) {
  const [cx, cy] = tileXY(lng, lat, z);
  const urls = [];
  const lo = -Math.floor((span - 1) / 2);
  for (let dx = lo; dx < lo + span; dx++) {
    for (let dy = lo; dy < lo + span; dy++) {
      const x = cx + dx;
      const y = cy + dy;
      urls.push(templates[(x + y) % templates.length].replace('{x}', x).replace('{y}', y).replace('{z}', z));
    }
  }
  return urls;
}
// 限制并发，避免一次性大量请求触发瓦片服务限流
async function prefetchTiles(urls, concurrency = 6) {
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const u = urls[next++];
      try {
        await (await fetch(u)).blob();
      } catch {
        /* 预取失败不影响正常加载 */
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}

// ---------------- 路线几何：平滑曲线、按距离取点 ----------------
function buildPath(stops) {
  const lat0 = (stops[0][1] * Math.PI) / 180;
  const kx = 111320 * Math.cos(lat0);
  const ky = 110540;
  const P = stops.map(([x, y]) => [x * kx, y * ky]);
  const pts = [];
  const stopIdx = [0];
  const tension = 0.35;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] || P[i];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[i + 2] || P[i + 1];
    const m1 = [(1 - tension) * 0.5 * (p2[0] - p0[0]), (1 - tension) * 0.5 * (p2[1] - p0[1])];
    const m2 = [(1 - tension) * 0.5 * (p3[0] - p1[0]), (1 - tension) * 0.5 * (p3[1] - p1[1])];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(16, Math.ceil(len / 15));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      pts.push([
        h00 * p1[0] + h10 * m1[0] + h01 * p2[0] + h11 * m2[0],
        h00 * p1[1] + h10 * m1[1] + h01 * p2[1] + h11 * m2[1],
      ]);
    }
    stopIdx.push(pts.length - 1);
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { ll: pts.map(([x, y]) => [x / kx, y / ky]), xy: pts, cum, stopIdx, total: cum[cum.length - 1], kx, ky };
}

function pointAt(path, d) {
  const { cum, xy, kx, ky } = path;
  d = clamp(d, 0, path.total);
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1;
  const t = (d - cum[lo]) / seg;
  const x = xy[lo][0] + (xy[hi][0] - xy[lo][0]) * t;
  const y = xy[lo][1] + (xy[hi][1] - xy[lo][1]) * t;
  return [x / kx, y / ky];
}

function bearingAt(path, d) {
  const a = pointAt(path, d - 40);
  const b = pointAt(path, d + 90);
  const dx = (b[0] - a[0]) * path.kx;
  const dy = (b[1] - a[1]) * path.ky;
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

function lerpAngle(a, b, k) {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return a + d * k;
}

// ---------------- 引擎 ----------------
export async function createGlEngine(container, env) {
  const cb = env.callbacks;
  const isMobile = window.matchMedia('(max-width: 899px)').matches;
  let theme = env.theme === 'day' ? 'day' : 'night';
  let fx = env.fx === 'low' ? 'low' : 'high';
  let insets = { top: 0, bottom: 0, left: 0 };
  let labels = null;

  addAmapProtocol();
  const map = new maplibregl.Map({
    container,
    style: buildStyle(theme),
    ...(env.startWithIntro ? INTRO_START : { center: [121.487, 31.233], zoom: isMobile ? 12.6 : 13.4, pitch: 52, bearing: -14 }),
    minZoom: 0.6,
    maxZoom: 18.5,
    maxPitch: 75,
    attributionControl: false,
    renderWorldCopies: false,
    fadeDuration: 180,
    pixelRatio: pixelRatioFor(fx),
    canvasContextAttributes: { antialias: !isMobile && fx === 'high', powerPreference: 'high-performance' },
    validateStyle: false,
  });
  if (!isMobile) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

  function pixelRatioFor(level) {
    const dpr = window.devicePixelRatio || 1;
    return level === 'low' ? Math.min(dpr, 1.25) : Math.min(dpr, 2);
  }

  function buildStyle(th) {
    const t = THEMES[th];
    return {
      version: 8,
      projection: { type: env.startWithIntro ? 'globe' : 'mercator' },
      sources: {
        sat: { type: 'raster', tiles: ['amap://sat/{z}/{x}/{y}'], tileSize: 256, maxzoom: 18 },
        road: { type: 'raster', tiles: ['amap://road/{z}/{x}/{y}'], tileSize: 256, minzoom: 3, maxzoom: 18 },
        buildings: { type: 'vector', tiles: BUILDING_TILES, minzoom: BMETA.minzoom, maxzoom: BMETA.maxzoom, bounds: BMETA.bounds },
        route: { type: 'geojson', lineMetrics: true, data: EMPTY },
      },
      sky: t.sky,
      light: t.light,
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': t.bg } },
        {
          id: 'sat',
          type: 'raster',
          source: 'sat',
          maxzoom: 15,
          paint: { ...t.sat, 'raster-opacity': SAT_OPACITY, 'raster-fade-duration': 250 },
        },
        {
          id: 'road',
          type: 'raster',
          source: 'road',
          minzoom: 10.5,
          paint: { ...t.road, 'raster-opacity': ROAD_OPACITY, 'raster-fade-duration': 250 },
        },
        {
          id: 'buildings',
          type: 'fill-extrusion',
          source: 'buildings',
          'source-layer': 'buildings',
          minzoom: 13,
          filter: ['!=', ['get', 'lm'], 1],
          paint: {
            'fill-extrusion-color': t.buildingColor,
            'fill-extrusion-height': heightExpr(),
            'fill-extrusion-base': baseExpr(),
            'fill-extrusion-opacity': t.buildingOpacity,
            'fill-extrusion-vertical-gradient': true,
          },
        },
        {
          id: 'buildings-lm',
          type: 'fill-extrusion',
          source: 'buildings',
          'source-layer': 'buildings',
          minzoom: 13,
          filter: ['==', ['get', 'lm'], 1],
          paint: {
            'fill-extrusion-color': t.landmarkColor,
            'fill-extrusion-height': heightExpr(),
            'fill-extrusion-base': baseExpr(),
            'fill-extrusion-opacity': 1,
            'fill-extrusion-vertical-gradient': true,
          },
        },
        {
          id: 'route-glow',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-opacity': t.glow,
            'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 10, 15, 26, 18, 54],
            'line-blur': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 8, 15, 18, 18, 36],
          },
        },
        {
          id: 'route-casing',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-opacity': t.casing,
            'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 6, 15, 11, 18, 19],
          },
        },
        {
          id: 'route-line',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 3, 15, 6.5, 18, 12],
            'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, CLEAR, 1, CLEAR],
          },
        },
        {
          id: 'route-flow',
          type: 'line',
          source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 4, 15, 9, 18, 16],
            'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 1, 18, 4],
            'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, CLEAR, 1, CLEAR],
          },
        },
      ],
    };
  }

  // 只等样式解析完成即可继续；瓦片随后逐步加载，不阻塞开场与界面
  const ready = new Promise((resolve) => {
    if (map.isStyleLoaded()) return resolve();
    const done = () => {
      clearInterval(poll);
      resolve();
    };
    map.once('style.load', done);
    map.once('load', done);
    const poll = setInterval(() => map.isStyleLoaded() && done(), 50);
  });
  const idleOnce = () => new Promise((resolve) => map.once('idle', resolve));

  let tileErrors = 0;
  let tileTroubleShown = false;
  map.on('error', (e) => {
    if (e?.sourceId === 'road' || e?.sourceId === 'sat') {
      tileErrors += 1;
      if (tileErrors >= 10 && !tileTroubleShown) {
        tileTroubleShown = true;
        cb.onTileTrouble?.();
      }
    }
  });
  map.on('sourcedata', (e) => {
    if (e.sourceId === 'road' && e.tile) tileErrors = 0;
  });

  await ready;
  addWindowPatterns(map);

  /* ---------------- 主题 ---------------- */
  function applyTheme(th) {
    const t = THEMES[th];
    map.setPaintProperty('bg', 'background-color', t.bg);
    for (const [k, v] of Object.entries(t.road)) map.setPaintProperty('road', k, v);
    for (const [k, v] of Object.entries(t.sat)) map.setPaintProperty('sat', k, v);
    map.setPaintProperty('buildings', 'fill-extrusion-color', t.buildingColor);
    map.setPaintProperty('buildings', 'fill-extrusion-opacity', t.buildingOpacity);
    map.setPaintProperty('buildings', 'fill-extrusion-pattern', t.windows ? WINDOW_PATTERN : undefined);
    map.setPaintProperty('buildings-lm', 'fill-extrusion-color', t.landmarkColor);
    map.setPaintProperty('route-glow', 'line-opacity', t.glow);
    map.setPaintProperty('route-casing', 'line-opacity', t.casing);
    map.setSky(t.sky);
    map.setLight(t.light);
    if (route) {
      paintRouteColors();
      drawReveal(revealP);
    }
  }

  /* ---------------- 景点标记（DOM） ---------------- */
  const entries = new Map();
  let suppressClickUntil = 0;
  const swallow = () => {
    suppressClickUntil = performance.now() + 450;
  };

  POIS.forEach((p, i) => {
    const c = CAT[p.cat];
    const el = document.createElement('div');
    el.className = 'pm';
    el.style.setProperty('--c', c.color);
    el.style.setProperty('--d', `${(i % 12) * 45}ms`);
    el.innerHTML = `<div class="pm-in"><div class="pm-beam"></div><div class="pm-ground"></div><div class="pm-stem"></div><div class="pm-pulse"></div><div class="pm-core"><i>${c.emoji}</i></div><div class="pm-label">${p.name.replace(/（.*$/, '')}</div></div>`;
    el.addEventListener('pointerdown', swallow);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      swallow();
      cb.onPoiClick(p.id);
    });
    const marker = new maplibregl.Marker({ element: el, anchor: 'bottom', subpixelPositioning: true }).setLngLat([p.lng, p.lat]);
    entries.set(p.id, { poi: p, marker, el, on: false });
  });

  function setVisiblePois(ids) {
    entries.forEach((e, id) => {
      const want = ids.has(id);
      if (want && !e.on) e.marker.addTo(map);
      if (!want && e.on) e.marker.remove();
      e.on = want;
    });
    relayout();
    labels?.setFilter(ids);
  }

  let selectedId = null;
  function setSelected(id) {
    selectedId = id;
    entries.forEach((e, k) => {
      e.el.classList.toggle('is-selected', k === id);
      e.el.style.zIndex = k === id ? '5' : '';
    });
    relayout();
    labels?.setSelected(id);
  }

  // 标记互相遮挡时，次要的景点只显示一个小圆点（放大地图后会恢复成完整标记）。
  // 有 3D 立体字的景点，图钉缩成立在光柱脚下的小圆点；其余图钉要让开立体字
  const ORDER = POIS.map((p) => p.id);
  function relayout() {
    const { width, height } = map.getCanvas().getBoundingClientRect();
    const labelled = labels?.boxes() ?? new Map();
    const visible = ORDER.filter((id) => entries.get(id).on && !labelled.has(id));
    const dots = declutter(
      visible,
      (id) => {
        const p = POI[id];
        const pt = map.project([p.lng, p.lat]);
        return pt.x < -60 || pt.y < -80 || pt.x > width + 60 || pt.y > height + 40 ? null : pt;
      },
      { keep: selectedId, obstacles: [...labelled.values()] },
    );
    entries.forEach((e, id) => {
      e.el.classList.toggle('is-dot', dots.has(id) || labelled.has(id));
      e.el.classList.toggle('has-label', labelled.has(id));
    });
  }
  const relayoutSoon = throttled(relayout);
  map.on('move', relayoutSoon);
  map.on('moveend', relayout);
  map.on('resize', relayout);

  function setHover(id) {
    entries.forEach((e, k) => e.el.classList.toggle('is-hover', k === id));
  }

  const updateLabels = () => {
    const z = map.getZoom();
    container.classList.toggle('show-labels', z >= 14.8);
    container.classList.toggle('zoom-far', z < 12.5);
  };
  map.on('zoom', updateLabels);
  updateLabels();

  /* ---------------- 相机工具 ---------------- */
  const offset = () => [insets.left / 2, (insets.top - insets.bottom) / 2];
  const pad = (extra = 40) => ({
    top: insets.top + extra * 0.6,
    bottom: insets.bottom + extra * 0.6,
    left: insets.left + extra,
    right: extra,
  });

  function fly(opts) {
    return new Promise((resolve) => {
      const done = () => resolve();
      map.once('moveend', done);
      map.flyTo({ ...opts, essential: true });
    });
  }

  function focusPoi(p) {
    map.flyTo({
      center: [p.lng, p.lat],
      zoom: Math.max(map.getZoom(), 15.8),
      pitch: Math.max(map.getPitch(), 55),
      bearing: map.getBearing(),
      offset: offset(),
      duration: 1400,
      essential: true,
    });
  }

  let orbitToken = 0;
  async function closeUp(p) {
    const token = ++orbitToken;
    await fly({ center: [p.lng, p.lat], zoom: 16.6, pitch: 66, bearing: map.getBearing() - 20, offset: offset(), duration: 1600 });
    if (token !== orbitToken) return;
    const b0 = map.getBearing();
    const t0 = performance.now();
    const stopOnUser = (e) => {
      if (e.originalEvent) orbitToken += 1;
    };
    map.on('movestart', stopOnUser);
    await new Promise((resolve) => {
      const frame = (now) => {
        if (token !== orbitToken) return resolve();
        const t = Math.min(1, (now - t0) / 9000);
        map.rotateTo(b0 + 140 * easeSine(t), { duration: 0, offset: offset() });
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    map.off('movestart', stopOnUser);
  }

  function fitPoints(latlngs, { maxZoom = 15 } = {}) {
    if (!latlngs.length) return;
    const b = new maplibregl.LngLatBounds();
    latlngs.forEach(([lat, lng]) => b.extend([lng, lat]));
    map.fitBounds(b, { padding: pad(50), maxZoom, pitch: 45, bearing: map.getBearing(), duration: 1300, essential: true });
  }

  function fitOverview({ instant = false } = {}) {
    map.fitBounds(OVERVIEW, {
      padding: pad(16),
      pitch: 52,
      bearing: -14,
      maxZoom: 14,
      duration: instant ? 0 : 1500,
      essential: true,
    });
  }

  /* ---------------- 我的位置 ---------------- */
  let meMarker = null;
  function setUser(lat, lng, acc, { fly: doFly = true } = {}) {
    if (!meMarker) {
      const el = document.createElement('div');
      el.className = 'me';
      meMarker = new maplibregl.Marker({ element: el, anchor: 'center' });
    }
    meMarker.setLngLat([lng, lat]).addTo(map);
    if (doFly) map.flyTo({ center: [lng, lat], zoom: 15.5, pitch: 50, offset: offset(), duration: 1500, essential: true });
  }

  /* ---------------- 路线：光带与流动光点 ---------------- */
  let route = null;
  let path = null;
  let routeRgb = [255, 255, 255];
  let stopMarkers = [];
  let revealP = 1;
  let flowRaf = 0;
  let flowLast = 0;

  function paintRouteColors() {
    const t = THEMES[theme];
    routeRgb = mixWhite(hexRgb(route.color), t.lineMix);
    map.setPaintProperty('route-glow', 'line-color', route.color);
  }

  function drawReveal(p) {
    revealP = p;
    const solid = rgba(routeRgb, 1);
    const dim = rgba(routeRgb, theme === 'night' ? 0.18 : 0.25);
    let expr;
    if (p >= 0.999) expr = ['interpolate', ['linear'], ['line-progress'], 0, solid, 1, solid];
    else {
      const q = clamp(p, 0.002, 0.996);
      expr = ['interpolate', ['linear'], ['line-progress'], 0, solid, q, solid, q + 0.003, dim, 1, dim];
    }
    map.setPaintProperty('route-line', 'line-gradient', expr);
  }

  function flowExpr(phase) {
    const N = 72;
    const TAIL = 0.13;
    const COMETS = 3;
    const stops = [];
    for (let i = 0; i <= N; i++) {
      const p = i / N;
      let a = 0;
      if (p <= revealP + 0.001) {
        for (let k = 0; k < COMETS; k++) {
          let d = (phase + k / COMETS) % 1;
          d -= p;
          if (d < 0) d += 1;
          if (d < TAIL) a = Math.max(a, (1 - d / TAIL) ** 2);
        }
      }
      stops.push(p, rgba(mixWhite(routeRgb, 0.55 + 0.45 * a * a), a * (theme === 'night' ? 1 : 0.9)));
    }
    return ['interpolate', ['linear'], ['line-progress'], ...stops];
  }

  function flowLoop(now) {
    flowRaf = requestAnimationFrame(flowLoop);
    if (document.hidden || now - flowLast < 33) return;
    flowLast = now;
    const phase = ((now / 1000) * 0.11) % 1;
    map.setPaintProperty('route-flow', 'line-gradient', flowExpr(phase));
  }

  function startFlow() {
    cancelAnimationFrame(flowRaf);
    if (!route || fx === 'low') {
      map.setPaintProperty('route-flow', 'line-gradient', ['interpolate', ['linear'], ['line-progress'], 0, CLEAR, 1, CLEAR]);
      return;
    }
    flowRaf = requestAnimationFrame(flowLoop);
  }

  function makeStopMarker(r, i) {
    const p = POI[r.steps[i].id];
    const el = document.createElement('div');
    el.className = 'sm';
    el.style.setProperty('--c', r.color);
    el.style.setProperty('--d', `${i * 110}ms`);
    el.innerHTML = `<div class="sm-in"><span class="sm-n">${i + 1}</span><span class="sm-name">${p.name.replace(/（.*$/, '')}</span></div>`;
    el.addEventListener('pointerdown', swallow);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      swallow();
      cb.onStepClick(i);
    });
    return new maplibregl.Marker({ element: el, anchor: 'center', subpixelPositioning: true }).setLngLat([p.lng, p.lat]).addTo(map);
  }

  function showRoute(r, { fit = true } = {}) {
    stopTour();
    clearRoute();
    route = r;
    path = buildPath(r.steps.map((s) => [POI[s.id].lng, POI[s.id].lat]));
    map.getSource('route').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: path.ll } });
    paintRouteColors();
    drawReveal(1);
    stopMarkers = r.steps.map((_, i) => makeStopMarker(r, i));
    const ids = new Set(r.steps.map((s) => s.id));
    entries.forEach((e, id) => e.el.classList.toggle('in-route', ids.has(id)));
    container.classList.add('route-mode');
    labels?.setRoute([...ids]);
    startFlow();
    if (fit) fitRoute();
  }

  function clearRoute() {
    stopTour();
    cancelAnimationFrame(flowRaf);
    stopMarkers.forEach((m) => m.remove());
    stopMarkers = [];
    route = null;
    path = null;
    map.getSource('route')?.setData(EMPTY);
    container.classList.remove('route-mode');
    entries.forEach((e) => e.el.classList.remove('in-route'));
    labels?.setRoute(null);
  }

  function markStop(i) {
    stopMarkers.forEach((m, k) => {
      m.getElement().classList.toggle('is-active', k === i);
      m.getElement().classList.toggle('is-done', k < i);
    });
  }

  function setActiveStep(i, { fly: doFly = false } = {}) {
    markStop(i);
    if (doFly && route) {
      const p = POI[route.steps[i].id];
      map.flyTo({ center: [p.lng, p.lat], zoom: 16.2, pitch: 62, bearing: map.getBearing(), offset: offset(), duration: 1500, essential: true });
    }
  }

  /* ---------------- 无人机游览 ---------------- */
  let tourToken = 0;
  let drone = null;
  let touring = false;
  let tourEnd = null;

  function stopTour() {
    if (!touring) return;
    touring = false;
    tourToken += 1;
    map.stop();
    drone?.remove();
    drone = null;
    container.classList.remove('is-touring');
    if (route) drawReveal(1);
    map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 600 });
  }

  async function startTour(r, { insets: tourInsets, onStep, onEnd }) {
    if (!route || route.id !== r.id) showRoute(r, { fit: false });
    stopTour();
    orbitToken += 1;
    const token = ++tourToken;
    const alive = () => token === tourToken;
    touring = true;
    tourEnd = onEnd;
    container.classList.add('is-touring');
    markStop(-1);

    const Z = isMobile ? 15.6 : 16;
    const PITCH = 63;
    map.setPadding({ top: tourInsets.top + 40, bottom: tourInsets.bottom, left: 0, right: 0 });

    const el = document.createElement('div');
    el.className = 'drone';
    el.style.setProperty('--c', r.color);
    el.innerHTML = '<div class="drone-in"><i></i></div>';
    drone = new maplibregl.Marker({ element: el, anchor: 'center', subpixelPositioning: true }).setLngLat(path.ll[0]).addTo(map);
    drawReveal(0.003);

    const userStop = (e) => {
      if (e.originalEvent && alive()) {
        stopTour();
        tourEnd?.();
      }
    };
    map.on('movestart', userStop);

    const frameLoop = (dur, fn) =>
      new Promise((resolve) => {
        const t0 = performance.now();
        let last = t0;
        const frame = (now) => {
          if (!alive()) return resolve();
          const t = Math.min(1, (now - t0) / dur);
          fn(t, now - last);
          last = now;
          if (t < 1) requestAnimationFrame(frame);
          else resolve();
        };
        requestAnimationFrame(frame);
      });

    const orbit = (center, deg, dur, zTo) => {
      const b0 = map.getBearing();
      const z0 = map.getZoom();
      const p0 = map.getPitch();
      return frameLoop(dur, (t) => {
        const e = easeSine(t);
        map.jumpTo({ center, bearing: b0 + deg * e, zoom: z0 + (zTo - z0) * e, pitch: p0 + (PITCH + 2 - p0) * e });
      });
    };

    try {
      const first = path.ll[0];
      const b0 = bearingAt(path, 0);
      await fly({ center: first, zoom: Z + 0.5, pitch: PITCH, bearing: b0 - 40, duration: 2600, curve: 1.2 });
      if (!alive()) return;
      markStop(0);
      onStep(0);
      await orbit(first, 36, 3000, Z + 0.6 + (TALL_STOP_ZOOM[route.steps[0].id] ?? 0));

      for (let i = 1; i < route.steps.length && alive(); i++) {
        const d0 = path.cum[path.stopIdx[i - 1]];
        const d1 = path.cum[path.stopIdx[i]];
        const len = d1 - d0;
        const dur = clamp(len / 0.42, 3600, 7600);
        const hump = clamp(len / 1600, 0.3, 1.25);
        const zStart = map.getZoom();
        let bearing = map.getBearing();
        await frameLoop(dur, (t, dt) => {
          const e = easeInOut(t);
          const d = d0 + len * e;
          const pos = pointAt(path, d);
          bearing = lerpAngle(bearing, bearingAt(path, d), 1 - Math.exp(-dt / 420));
          const zBase = zStart + (Z - zStart) * Math.min(1, t * 3);
          map.jumpTo({ center: pos, zoom: zBase - hump * Math.sin(Math.PI * t), bearing, pitch: PITCH - 4 * Math.sin(Math.PI * t) });
          drone?.setLngLat(pos);
          drawReveal(d / path.total);
        });
        if (!alive()) return;
        markStop(i);
        onStep(i);
        await orbit(path.ll[path.stopIdx[i]], i % 2 ? -34 : 34, 2900, Z + 0.55 + (TALL_STOP_ZOOM[route.steps[i].id] ?? 0));
      }
    } finally {
      map.off('movestart', userStop);
      if (alive()) {
        // 正常飞完：先恢复界面（会更新 insets），再把整条路线收进可见区域
        touring = false;
        drone?.remove();
        drone = null;
        container.classList.remove('is-touring');
        drawReveal(1);
        map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
        onEnd();
        fitRoute({ duration: 3200, bearingDelta: -25 });
      }
    }
  }

  function fitRoute({ duration = 1600, bearingDelta = null } = {}) {
    if (!path) return;
    const b = new maplibregl.LngLatBounds();
    path.ll.forEach((c) => b.extend(c));
    const bearing = bearingDelta == null ? -18 : map.getBearing() + bearingDelta;
    map.fitBounds(b, { padding: pad(isMobile ? 26 : 60), pitch: 55, bearing, maxZoom: 15.6, duration, essential: true });
  }

  /* ---------------- 地球开场 ---------------- */
  let introToken = 0;
  let introSkip = null;
  const beaconEl = document.createElement('div');
  beaconEl.className = 'intro-beacon';
  beaconEl.innerHTML = '<div class="ib-in"><i></i><b>上海 · SHANGHAI</b></div>';
  const beacon = new maplibregl.Marker({ element: beaconEl, anchor: 'center' }).setLngLat([POI.bund.lng, POI.bund.lat]);

  function landing() {
    const a = POI.bund;
    const b = POI.pearl;
    const center = [a.lng + (b.lng - a.lng) * 0.42, a.lat + (b.lat - a.lat) * 0.42];
    const dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180);
    const dy = b.lat - a.lat;
    const bearing = (Math.atan2(dx, dy) * 180) / Math.PI - 12;
    return { center, zoom: isMobile ? 15.25 : 15.7, pitch: 64, bearing };
  }

  function finishIntro() {
    beacon.remove();
    container.classList.remove('is-intro');
    map.setProjection({ type: 'mercator' });
    labels?.setHidden(false);
    map.setPaintProperty('bg', 'background-color', THEMES[theme].bg);
    map.setPaintProperty('sat', 'raster-opacity', SAT_OPACITY);
    map.setPaintProperty('road', 'raster-opacity', ROAD_OPACITY);
  }

  async function playIntro({ onReady }) {
    const token = ++introToken;
    const alive = () => token === introToken;
    stopTour();
    orbitToken += 1;
    container.classList.add('is-intro');
    labels?.setHidden(true);
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.setProjection({ type: 'globe' });
    map.jumpTo(INTRO_START);
    beacon.addTo(map);
    map.setPaintProperty('bg', 'background-color', theme === 'night' ? '#0a1430' : '#9fb7d6');
    const L0 = landing();
    const warm = [];
    for (let z = 5; z <= 15; z++) warm.push(...tileUrls(SAT_TILES, L0.center, z, 2));
    for (let z = 13; z <= 15; z++) warm.push(...tileUrls(ROAD_TILES, L0.center, z, 2));
    warm.push(...tileUrls(ROAD_TILES, L0.center, 16, 3));
    map.setPaintProperty('sat', 'raster-opacity', SAT_OPACITY_INTRO);
    map.setPaintProperty('road', 'raster-opacity', ROAD_OPACITY_INTRO);
    const skipped = new Promise((resolve) => {
      introSkip = resolve;
    });
    const run = (async () => {
      await Promise.race([idleOnce(), sleep(5000)]);
      if (!alive()) return;
      // 地球瓦片就绪后再预取俯冲沿途的瓦片
      prefetchTiles(warm);
      onReady?.();
      await new Promise((resolve) => {
        map.once('moveend', resolve);
        map.easeTo({ center: [112, 28], duration: 2600, easing: (t) => t, essential: true });
      });
      if (!alive()) return;
      const L = landing();
      await fly({ ...L, duration: 9500, curve: 1.25, easing: easeInOut });
    })();
    await Promise.race([run, skipped]);
    introSkip = null;
    if (token !== introToken) {
      // 被“跳过”：停止飞行，直接落到外滩
      map.stop();
      map.jumpTo(landing());
    }
    finishIntro();
    onReady?.();
  }

  function skipIntro() {
    if (!introSkip) return;
    introToken += 1;
    introSkip();
  }

  function revealMarkers() {
    container.classList.add('markers-pop');
    setTimeout(() => container.classList.remove('markers-pop'), 1800);
  }

  /* ---------------- 性能监测：完整特效下帧率过低则自动降级 ---------------- */
  if (env.fxAuto && fx === 'high') {
    let frames = 0;
    let t0 = 0;
    const sample = (now) => {
      if (!t0) t0 = now;
      frames += 1;
      if (now - t0 < 5000) requestAnimationFrame(sample);
      else if ((frames * 1000) / (now - t0) < 22) cb.onFpsLow?.();
    };
    setTimeout(() => requestAnimationFrame(sample), 1500);
  }

  applyTheme(theme);

  /* ---------------- 3D 竖排立体字 ---------------- */
  // ?labels=0 可关闭立体字（用于对比性能或排查问题）
  if (new URLSearchParams(location.search).get('labels') !== '0') {
    labels = createLabels3d(map, { pois: POIS, categories: CATEGORIES, container, isMobile, theme, fx, onChange: relayout });
    if (env.startWithIntro) labels.setHidden(true);
  }
  // 冒烟测试通过地图容器读取立体字状态
  container.labels3d = labels;
  if (!isMobile) {
    map.on('mousemove', (e) => {
      if (labels) map.getCanvas().style.cursor = labels.pick(e.point) ? 'pointer' : '';
    });
  }

  map.on('moveend', () => cb.onMoveEnd());
  map.on('click', (e) => {
    if (performance.now() < suppressClickUntil) return;
    const id = labels?.pick(e.point);
    if (id) return cb.onPoiClick(id);
    cb.onMapClick();
  });

  return {
    kind: 'gl',
    canIntro: true,
    map,
    whenReady: () => Promise.race([idleOnce(), sleep(2500)]),
    setInsets(next) {
      insets = next;
      labels?.setInsets(next);
    },
    setVisiblePois,
    setSelected,
    setHover,
    focusPoi,
    closeUp,
    fitPoints,
    fitOverview,
    isInView: (lat, lng) => map.getBounds().contains([lng, lat]),
    getCenter: () => {
      const c = map.getCenter();
      return [c.lat, c.lng];
    },
    showRoute,
    clearRoute,
    setActiveStep,
    startTour,
    stopTour,
    setUser,
    setTheme(th) {
      theme = th;
      applyTheme(th);
      labels?.setTheme(th);
    },
    setFx(level) {
      fx = level;
      map.setPixelRatio(pixelRatioFor(level));
      startFlow();
      labels?.setFx(level);
    },
    playIntro,
    skipIntro,
    revealMarkers,
    resize: () => map.resize(),
  };
}
