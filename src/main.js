import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';

import POIS from './data/pois.json';
import { ROUTES, CATEGORIES } from './data/routes.js';
import { wgs84ToGcj02, distanceMeters, formatDistance } from './geo.js';

/* ------------------------------------------------------------------ */
/* 基础数据                                                            */
/* ------------------------------------------------------------------ */
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const POI = Object.fromEntries(POIS.map((p) => [p.id, p]));
const SH_CENTER = [31.2285, 121.478];
const SNAP_PEEK = 148;
const DESKTOP_PANEL_W = 400;

const $ = (sel) => document.querySelector(sel);
const els = {
  app: $('#app'),
  topbar: $('#topbar'),
  chips: $('#chips'),
  q: $('#q'),
  qClear: $('#q-clear'),
  sheet: $('#sheet'),
  head: $('#sheet-head'),
  body: $('#sheet-body'),
  count: $('#count'),
  toast: $('#toast'),
  splash: $('#splash'),
  fabs: $('#fabs'),
  locate: $('#btn-locate'),
  reset: $('#btn-reset'),
};

const state = {
  cat: 'all',
  q: '',
  tab: 'list', // list | routes
  view: 'list', // list | detail | routes | route
  selectedId: null,
  routeId: null,
  activeStep: -1,
  touring: false,
  showAll: false,
  snap: 'peek',
  user: null, // [lat, lng]（GCJ-02）
};

const mqDesktop = window.matchMedia('(min-width: 900px)');
const isDesktop = () => mqDesktop.matches;

/* ------------------------------------------------------------------ */
/* 地图                                                                */
/* ------------------------------------------------------------------ */
const map = L.map('map', {
  center: SH_CENTER,
  zoom: 12,
  minZoom: 10,
  maxZoom: 18,
  zoomControl: false,
  attributionControl: false,
  maxBounds: [
    [30.5, 120.7],
    [32.0, 122.3],
  ],
  maxBoundsViscosity: 0.7,
  zoomSnap: 0.5,
  zoomDelta: 1,
  wheelPxPerZoomLevel: 90,
});
L.control.zoom({ position: 'topright', zoomInTitle: '放大', zoomOutTitle: '缩小' }).addTo(map);

// 高德栅格瓦片（GCJ-02 坐标系），国内可直接访问
const tiles = L.tileLayer(
  'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
  { subdomains: '1234', maxZoom: 18, minZoom: 3, keepBuffer: 4, updateWhenIdle: false },
).addTo(map);

let tileErrors = 0;
let tileToastShown = false;
tiles.on('tileerror', () => {
  tileErrors += 1;
  if (tileErrors >= 8 && !tileToastShown) {
    tileToastShown = true;
    showToast('地图加载较慢，请检查网络后刷新页面', 4000);
  }
});
tiles.on('tileload', () => {
  tileErrors = 0;
});

const poiLayer = L.layerGroup().addTo(map);
const routeLayer = L.layerGroup().addTo(map);
const meLayer = L.layerGroup().addTo(map);

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */
let toastTimer = 0;
function showToast(msg, ms = 2600) {
  els.toast.textContent = msg;
  els.toast.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-show'), ms);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const latlngOf = (p) => [p.lat, p.lng];
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function setHash(kind, id) {
  const h = id ? `#${kind}=${id}` : '';
  history.replaceState(null, '', location.pathname + location.search + h);
}

function amapNavUrl(p) {
  return `https://uri.amap.com/navigation?to=${p.lng},${p.lat},${encodeURIComponent(p.name)}&mode=bus&src=shanghai-travel-map&coordinate=gaode&callnative=1`;
}

/* ------------------------------------------------------------------ */
/* 底部面板：三档吸附（桌面端为固定侧栏）                                */
/* ------------------------------------------------------------------ */
function fullHeight() {
  const safeTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0;
  return Math.max(320, Math.round(window.innerHeight - 64 - safeTop));
}
function snapPx(name) {
  const vh = window.innerHeight;
  switch (name) {
    case 'peek':
      return SNAP_PEEK;
    case 'card':
      return Math.min(340, Math.round(vh * 0.5));
    case 'half':
      return Math.round(vh * 0.5);
    default:
      return fullHeight();
  }
}
function sheetVisible() {
  return isDesktop() ? 0 : snapPx(state.snap);
}

function applySheet() {
  const root = document.documentElement.style;
  root.setProperty('--top-h', `${els.topbar.offsetHeight}px`);
  if (isDesktop()) {
    els.sheet.style.height = '';
    els.sheet.style.transform = '';
    root.setProperty('--hidden', '0px');
    root.setProperty('--sheet-vis', '0px');
    return;
  }
  const full = fullHeight();
  const vis = Math.min(snapPx(state.snap), full);
  els.sheet.style.height = `${full}px`;
  els.sheet.style.transform = `translateY(${full - vis}px)`;
  els.sheet.style.setProperty('--hidden', `${full - vis}px`);
  root.setProperty('--sheet-vis', `${vis}px`);
}

function setSnap(name) {
  state.snap = name;
  applySheet();
}

function initSheetDrag() {
  let startY = 0;
  let startOffset = 0;
  let lastY = 0;
  let lastT = 0;
  let velocity = 0;
  let dragging = false;
  let fromHead = false;
  const full = () => fullHeight();

  const begin = (y) => {
    const m = new DOMMatrixReadOnly(getComputedStyle(els.sheet).transform);
    startOffset = m.m42;
    startY = lastY = y;
    lastT = performance.now();
    velocity = 0;
    dragging = true;
    els.sheet.classList.add('is-dragging');
  };
  const move = (y) => {
    const now = performance.now();
    velocity = (y - lastY) / Math.max(1, now - lastT);
    lastY = y;
    lastT = now;
    const offset = Math.min(full() - SNAP_PEEK, Math.max(0, startOffset + (y - startY)));
    els.sheet.style.transform = `translateY(${offset}px)`;
    els.sheet.style.setProperty('--hidden', `${offset}px`);
    document.documentElement.style.setProperty('--sheet-vis', `${full() - offset}px`);
  };
  const end = () => {
    if (!dragging) return;
    dragging = false;
    els.sheet.classList.remove('is-dragging');
    if (Math.abs(lastY - startY) < 5 && fromHead) {
      els.sheet.style.transform = '';
      setSnap(state.snap === 'peek' ? 'half' : state.snap === 'full' ? 'half' : 'peek');
      return;
    }
    const m = new DOMMatrixReadOnly(getComputedStyle(els.sheet).transform);
    const vis = full() - m.m42 - velocity * 160;
    const names = state.view === 'detail' ? ['peek', 'card', 'half', 'full'] : ['peek', 'half', 'full'];
    let best = names[0];
    for (const n of names) if (Math.abs(snapPx(n) - vis) < Math.abs(snapPx(best) - vis)) best = n;
    setSnap(best);
  };

  els.head.addEventListener('pointerdown', (e) => {
    if (isDesktop() || e.target.closest('.tab')) return;
    els.head.setPointerCapture(e.pointerId);
    fromHead = true;
    begin(e.clientY);
  });
  els.head.addEventListener('pointermove', (e) => dragging && move(e.clientY));
  els.head.addEventListener('pointerup', end);
  els.head.addEventListener('pointercancel', end);

  $('#grabber').addEventListener('click', (e) => {
    if (isDesktop() || e.detail !== 0) return;
    setSnap(state.snap === 'peek' ? 'half' : state.snap === 'full' ? 'half' : 'peek');
  });

  // 内容区在顶部继续下拉 / 未展开时上滑，也带动面板
  let tY = 0;
  let touching = false;
  els.body.addEventListener(
    'touchstart',
    (e) => {
      tY = e.touches[0].clientY;
      touching = false;
    },
    { passive: true },
  );
  els.body.addEventListener(
    'touchmove',
    (e) => {
      if (isDesktop()) return;
      const y = e.touches[0].clientY;
      if (!touching) {
        const dy = y - tY;
        const canDown = dy > 6 && els.body.scrollTop <= 0 && state.snap !== 'peek';
        const canUp = dy < -6 && state.snap !== 'full';
        if (!canDown && !canUp) return;
        touching = true;
        fromHead = false;
        begin(tY);
      }
      e.preventDefault();
      move(y);
    },
    { passive: false },
  );
  const touchEnd = () => {
    if (touching) {
      touching = false;
      end();
    }
  };
  els.body.addEventListener('touchend', touchEnd);
  els.body.addEventListener('touchcancel', touchEnd);
}

/* ------------------------------------------------------------------ */
/* 地图视角辅助                                                         */
/* ------------------------------------------------------------------ */
function viewInsets() {
  const panel = isDesktop() ? DESKTOP_PANEL_W : 0;
  return {
    left: panel,
    top: els.topbar.offsetHeight,
    bottom: sheetVisible(),
  };
}

// 让目标点落在“未被顶部栏和底部面板遮挡的区域”正中
function centerFor(latlng, zoom) {
  const size = map.getSize();
  const { left, top, bottom } = viewInsets();
  const vcx = left + (size.x - left) / 2;
  const vcy = top + (size.y - bottom - top) / 2;
  const pt = map.project(latlng, zoom).add([size.x / 2 - vcx, size.y / 2 - vcy]);
  return map.unproject(pt, zoom);
}

function fitTo(latlngs, opts = {}) {
  if (!latlngs.length) return;
  const { left, top, bottom } = viewInsets();
  map.flyToBounds(L.latLngBounds(latlngs), {
    paddingTopLeft: [left + 24, top + 12],
    paddingBottomRight: [24, bottom + 16],
    maxZoom: opts.maxZoom ?? 16,
    duration: opts.duration ?? 0.9,
  });
}

function focusPoi(p, zoom) {
  const z = Math.max(map.getZoom(), zoom ?? 15);
  map.flyTo(centerFor(latlngOf(p), z), z, { duration: 0.85 });
}

/* ------------------------------------------------------------------ */
/* 景点标记                                                            */
/* ------------------------------------------------------------------ */
const entries = new Map(); // id -> { poi, marker }

function pinIcon(p, i) {
  const c = CAT[p.cat];
  return L.divIcon({
    className: 'pin-wrap',
    iconSize: [36, 44],
    iconAnchor: [18, 44],
    html: `<div class="pin" style="--c:${c.color};--d:${(i % 12) * 35}ms"><span class="pin-body"><i>${c.emoji}</i></span><span class="pin-label">${p.name.replace(/（.*$/, '')}</span></div>`,
  });
}

function decorate(entry) {
  const pin = entry.marker.getElement()?.querySelector('.pin');
  if (!pin) return;
  pin.classList.toggle('is-selected', state.selectedId === entry.poi.id);
  pin.classList.toggle('in-route', routePoiIds().has(entry.poi.id));
}

function routePoiIds() {
  const r = ROUTES.find((x) => x.id === state.routeId);
  return new Set(r ? r.steps.map((s) => s.id) : []);
}

POIS.forEach((p, i) => {
  const marker = L.marker(latlngOf(p), {
    icon: pinIcon(p, i),
    keyboard: false,
    riseOnHover: true,
    title: p.name,
  });
  const entry = { poi: p, marker };
  marker.on('add', () => decorate(entry));
  marker.on('click', () => selectPoi(p.id));
  entries.set(p.id, entry);
});

function refreshMarkerStates() {
  entries.forEach(decorate);
}

function matches(p) {
  if (state.cat !== 'all' && p.cat !== state.cat) return false;
  const q = state.q.trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.desc, p.metro ?? '', CAT[p.cat].name].some((s) => s.toLowerCase().includes(q));
}

function filteredPois() {
  return POIS.filter(matches);
}

function syncMarkers() {
  const ids = new Set(filteredPois().map((p) => p.id));
  entries.forEach(({ marker }, id) => {
    const on = poiLayer.hasLayer(marker);
    if (ids.has(id) && !on) poiLayer.addLayer(marker);
    else if (!ids.has(id) && on) poiLayer.removeLayer(marker);
  });
  els.count.textContent = ids.size;
}

function updateLabels() {
  const z = map.getZoom();
  map.getContainer().classList.toggle('show-labels', z >= 15);
  map.getContainer().classList.toggle('zoom-sm', z < 14);
}

/* ------------------------------------------------------------------ */
/* 分类 chips                                                          */
/* ------------------------------------------------------------------ */
function renderChips() {
  const all = [{ id: 'all', name: '全部', emoji: '✨', color: '#1d2a44' }, ...CATEGORIES];
  els.chips.innerHTML = all
    .map(
      (c) =>
        `<button class="chip${state.cat === c.id ? ' is-active' : ''}" role="tab" aria-selected="${state.cat === c.id}" data-cat="${c.id}" style="--c:${c.color}"><span>${c.emoji}</span>${c.name}</button>`,
    )
    .join('');
}

els.chips.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cat]');
  if (!btn) return;
  state.cat = btn.dataset.cat;
  backToList(false);
  renderChips();
  syncMarkers();
  renderBody();
  const list = filteredPois();
  if (state.cat === 'all' && !state.q) fitAll();
  else fitTo(list.map(latlngOf), { maxZoom: 15 });
  btn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
});

/* ------------------------------------------------------------------ */
/* 面板内容                                                            */
/* ------------------------------------------------------------------ */
function sortByDistance(list) {
  const ref = state.user ?? [map.getCenter().lat, map.getCenter().lng];
  return list
    .map((p) => ({ p, d: distanceMeters(ref[0], ref[1], p.lat, p.lng) }))
    .sort((a, b) => a.d - b.d);
}

function poiItemHtml({ p, d }, i) {
  const c = CAT[p.cat];
  const sub = [c.name, p.metro].filter(Boolean).join(' · ');
  const dist = state.user ? `<span class="poi-dist">${formatDistance(d)}</span>` : '';
  return `<li><button class="poi-item" data-id="${p.id}" style="--c:${c.color};--i:${Math.min(i, 10)}">
    <span class="poi-ico">${c.emoji}</span>
    <span class="poi-txt"><div class="poi-name">${p.name}</div><div class="poi-sub"><span class="dot">●</span> ${sub}</div></span>
    ${dist}
  </button></li>`;
}

function renderList() {
  const list = filteredPois();
  const searching = state.q.trim().length > 0;
  let shown = list;
  let inView = list.length;
  if (!searching && !state.showAll) {
    const b = map.getBounds();
    shown = list.filter((p) => b.contains(latlngOf(p)));
    inView = shown.length;
  }
  const sorted = sortByDistance(shown);
  let meta;
  if (searching) meta = `找到 <b>${list.length}</b> 个相关景点`;
  else if (state.showAll) meta = `共 <b>${list.length}</b> 个景点`;
  else meta = `当前地图范围内 <b>${inView}</b> 个 · 共 ${list.length} 个`;
  const toggle =
    searching || list.length === 0
      ? ''
      : `<button class="link-btn" data-act="toggle-all">${state.showAll ? '只看地图范围内' : '查看全部'}</button>`;

  let content;
  if (!sorted.length) {
    content = list.length
      ? `<div class="empty"><div class="big">🗺️</div>当前地图范围内没有景点<br/>拖动地图，或<button class="link-btn" data-act="toggle-all">查看全部景点</button></div>`
      : `<div class="empty"><div class="big">🔍</div>没有找到「${escapeHtml(state.q)}」相关的景点<br/>换个关键词试试，比如“外滩”或“博物馆”</div>`;
  } else {
    content = `<ul class="poi-list">${sorted.map(poiItemHtml).join('')}</ul>`;
  }
  els.body.innerHTML = `<div class="list-meta"><span>${meta}</span>${toggle}</div>${content}
    <div class="credit">地图数据 © 高德地图 · 景点信息仅供参考，出行前请以官方信息为准</div>`;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function renderDetail() {
  const p = POI[state.selectedId];
  const c = CAT[p.cat];
  const inRoutes = ROUTES.filter((r) => r.steps.some((s) => s.id === p.id));
  const dist = state.user ? distanceMeters(state.user[0], state.user[1], p.lat, p.lng) : null;
  els.body.innerHTML = `<div class="detail" style="--c:${c.color}">
    <button class="back" data-act="back">‹ 返回列表</button><br/>
    <span class="d-tag">${c.emoji} ${c.name}</span>
    <h2>${p.name}</h2>
    <p class="d-desc">${p.desc}</p>
    <div class="d-meta">
      ${p.metro ? `<span>🚇 ${p.metro}</span>` : ''}
      ${dist != null ? `<span>📍 距你约 ${formatDistance(dist)}</span>` : ''}
    </div>
    <div class="d-actions">
      <a class="btn primary" href="${amapNavUrl(p)}" target="_blank" rel="noopener">🧭 高德导航前往</a>
      <button class="btn ghost" data-act="zoom-in">🔍 放大看看</button>
    </div>
    ${
      inRoutes.length
        ? `<div class="d-routes">出现在这些一日路线里<div class="row">${inRoutes
            .map((r) => `<button class="pill" style="--c:${r.color}" data-route="${r.id}">${r.emoji} ${r.name}</button>`)
            .join('')}</div></div>`
        : ''
    }
  </div>`;
}

function renderRoutes() {
  els.body.innerHTML = `<div class="list-meta"><span>选一条路线，地图上会画出行进顺序</span></div>${ROUTES.map(
    (r, i) => `<button class="route-card" data-route="${r.id}" style="--c:${r.color};--i:${i}">
      <span class="emoji">${r.emoji}</span>
      <h3>${r.name}</h3>
      <p>${r.tagline}</p>
      <div class="stops">${r.steps.map((s, k) => `${k ? '›' : ''}<i>${POI[s.id].name.replace(/（.*$/, '')}</i>`).join('')}</div>
    </button>`,
  ).join('')}<div class="credit">路线为示意性游览顺序，各站之间请按实际交通方式前往</div>`;
}

function routeDistance(r) {
  let sum = 0;
  for (let i = 1; i < r.steps.length; i++) {
    const a = POI[r.steps[i - 1].id];
    const b = POI[r.steps[i].id];
    sum += distanceMeters(a.lat, a.lng, b.lat, b.lng);
  }
  return sum;
}

function renderRouteDetail() {
  const r = ROUTES.find((x) => x.id === state.routeId);
  els.body.innerHTML = `<div class="detail" style="--c:${r.color}">
    <div class="route-head">
      <button class="back" data-act="back-routes">‹ 全部路线</button>
      <h2>${r.emoji} ${r.name}</h2>
      <p>${r.tagline}</p>
      <div class="sum">共 ${r.steps.length} 站 · 站间直线距离合计约 ${formatDistance(routeDistance(r))}</div>
    </div>
    <button class="btn primary tour-btn" data-act="tour">${state.touring ? '⏹ 停止游览' : '▶ 自动游览这条路线'}</button>
    <ol class="steps">${r.steps
      .map((s, i) => {
        const p = POI[s.id];
        return `<li><button class="step${state.activeStep === i ? ' is-active' : ''}" data-step="${i}" style="--c:${r.color}">
          <span class="step-n">${i + 1}</span>
          <div class="step-name">${p.name}${p.metro ? `<small>🚇 ${p.metro.replace(/站（/, '站 ').replace(/）$/, '')}</small>` : ''}</div>
          <div class="step-note">${s.note}</div>
        </button></li>`;
      })
      .join('')}</ol></div>`;
}

function renderBody() {
  switch (state.view) {
    case 'detail':
      return renderDetail();
    case 'routes':
      return renderRoutes();
    case 'route':
      return renderRouteDetail();
    default:
      return renderList();
  }
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === tab));
}

/* ------------------------------------------------------------------ */
/* 交互：景点                                                          */
/* ------------------------------------------------------------------ */
function selectPoi(id, { fly = true } = {}) {
  stopTour();
  if (state.routeId) clearRoute();
  state.selectedId = id;
  state.view = 'detail';
  setTab('list');
  setHash('p', id);
  setSnap(state.snap === 'full' ? 'half' : 'card');
  refreshMarkerStates();
  renderDetail();
  els.body.scrollTop = 0;
  const p = POI[id];
  if (!poiLayer.hasLayer(entries.get(id).marker)) {
    state.cat = 'all';
    state.q = '';
    els.q.value = '';
    els.qClear.hidden = true;
    renderChips();
    syncMarkers();
  }
  if (fly) focusPoi(p, 15);
}

function backToList(render = true) {
  state.selectedId = null;
  state.view = 'list';
  setTab('list');
  setHash('p', null);
  refreshMarkerStates();
  if (render) {
    renderList();
    if (state.snap === 'card') setSnap('half');
  }
}

/* ------------------------------------------------------------------ */
/* 交互：路线                                                          */
/* ------------------------------------------------------------------ */
let walker = null;
let tourToken = 0;

function drawRoute(r) {
  routeLayer.clearLayers();
  const pts = r.steps.map((s) => latlngOf(POI[s.id]));
  L.polyline(pts, { color: '#fff', weight: 10, opacity: 0.85, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(routeLayer);
  L.polyline(pts, {
    color: r.color,
    weight: 6,
    opacity: 1,
    dashArray: '1 11',
    lineCap: 'round',
    lineJoin: 'round',
    className: 'route-line',
    interactive: false,
  }).addTo(routeLayer);

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const dx = (b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180);
    const dy = b[0] - a[0];
    const deg = (-Math.atan2(dy, dx) * 180) / Math.PI;
    L.marker(mid, {
      interactive: false,
      icon: L.divIcon({
        className: 'arrow-wrap',
        iconSize: [20, 20],
        iconAnchor: [10, 10],
        html: `<div class="arrow" style="--c:${r.color};transform:rotate(${deg}deg)"><svg viewBox="0 0 12 12" width="16" height="16"><path d="M1.5 1l9.5 5-9.5 5 2.2-5z" fill="currentColor" stroke="#fff" stroke-width="1"/></svg></div>`,
      }),
    }).addTo(routeLayer);
  }

  r.steps.forEach((s, i) => {
    const p = POI[s.id];
    const m = L.marker(latlngOf(p), {
      zIndexOffset: 1000 + i,
      title: `${i + 1}. ${p.name}`,
      icon: L.divIcon({
        className: 'step-wrap',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
        html: `<div class="step-dot" data-i="${i}" style="--c:${r.color};--d:${i * 90}ms">${i + 1}<span class="step-name-tag">${p.name.replace(/（.*$/, '')}</span></div>`,
      }),
    }).addTo(routeLayer);
    m.on('click', () => {
      stopTour();
      setActiveStep(i, true);
    });
  });
}

function clearRoute() {
  stopTour();
  routeLayer.clearLayers();
  state.routeId = null;
  state.activeStep = -1;
  map.getContainer().classList.remove('route-mode');
  refreshMarkerStates();
}

function selectRoute(id) {
  stopTour();
  const r = ROUTES.find((x) => x.id === id);
  state.selectedId = null;
  state.routeId = id;
  state.activeStep = -1;
  state.view = 'route';
  setTab('routes');
  setHash('r', id);
  map.getContainer().classList.add('route-mode');
  refreshMarkerStates();
  drawRoute(r);
  setSnap(state.snap === 'full' ? 'full' : 'half');
  renderRouteDetail();
  els.body.scrollTop = 0;
  fitTo(
    r.steps.map((s) => latlngOf(POI[s.id])),
    { maxZoom: 15, duration: 1 },
  );
}

function showRoutesTab() {
  stopTour();
  if (state.routeId) clearRoute();
  state.selectedId = null;
  state.view = 'routes';
  setTab('routes');
  setHash('r', null);
  refreshMarkerStates();
  renderRoutes();
  els.body.scrollTop = 0;
  if (state.snap === 'peek' || state.snap === 'card') setSnap('half');
}

function setActiveStep(i, fly = false) {
  state.activeStep = i;
  document.querySelectorAll('.step').forEach((el) => el.classList.toggle('is-active', +el.dataset.step === i));
  document.querySelectorAll('.step-dot').forEach((el) => el.classList.toggle('is-active', +el.dataset.i === i));
  const stepEl = els.body.querySelector(`.step[data-step="${i}"]`);
  stepEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  if (fly) {
    const r = ROUTES.find((x) => x.id === state.routeId);
    focusPoi(POI[r.steps[i].id], 15);
  }
}

function setTourButton() {
  const b = els.body.querySelector('[data-act="tour"]');
  if (b) b.textContent = state.touring ? '⏹ 停止游览' : '▶ 自动游览这条路线';
}

function stopTour() {
  tourToken += 1;
  if (walker) {
    routeLayer.removeLayer(walker);
    walker = null;
  }
  if (state.touring) {
    state.touring = false;
    setTourButton();
  }
}

async function startTour() {
  const r = ROUTES.find((x) => x.id === state.routeId);
  if (!r) return;
  stopTour();
  const token = ++tourToken;
  const alive = () => token === tourToken;
  state.touring = true;
  setTourButton();
  if (state.snap === 'full') setSnap('half');

  const pts = r.steps.map((s) => latlngOf(POI[s.id]));
  const Z = 15;
  walker = L.marker(pts[0], {
    interactive: false,
    zIndexOffset: 3000,
    icon: L.divIcon({ className: 'walker-wrap', iconSize: [40, 40], iconAnchor: [20, 38], html: '<div class="walker">🚶</div>' }),
  }).addTo(routeLayer);

  map.flyTo(centerFor(pts[0], Z), Z, { duration: 1.1 });
  await sleep(1250);
  if (!alive()) return;
  setActiveStep(0);
  await sleep(1300);

  const onUserDrag = () => stopTour();
  map.once('dragstart', onUserDrag);

  for (let i = 1; i < pts.length && alive(); i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dur = 2600;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const frame = (now) => {
        if (!alive()) return resolve();
        const t = Math.min(1, (now - t0) / dur);
        const k = easeInOut(t);
        const pos = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        walker.setLatLng(pos);
        map.setView(centerFor(pos, Z), Z, { animate: false });
        if (t < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    if (!alive()) return;
    setActiveStep(i);
    await sleep(1400);
  }
  map.off('dragstart', onUserDrag);
  if (!alive()) return;
  stopTour();
  fitTo(pts, { maxZoom: 15, duration: 1.1 });
}

/* ------------------------------------------------------------------ */
/* 总览 / 搜索 / 定位                                                   */
/* ------------------------------------------------------------------ */
// 总览以市中心为主（远郊景点通过缩放或列表查看）
const CORE_BOUNDS = [
  [31.205, 121.455],
  [31.26, 121.51],
];
function fitAll() {
  fitTo(CORE_BOUNDS, { maxZoom: 13.5, duration: 0.9 });
}

function resetView() {
  stopTour();
  if (state.routeId) clearRoute();
  state.cat = 'all';
  state.q = '';
  state.showAll = false;
  els.q.value = '';
  els.qClear.hidden = true;
  renderChips();
  syncMarkers();
  backToList();
  setSnap('peek');
  fitAll();
}

let searchTimer = 0;
els.q.addEventListener('input', () => {
  const v = els.q.value;
  els.qClear.hidden = !v;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(v), 280);
});
els.q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(searchTimer);
    runSearch(els.q.value);
    const list = filteredPois();
    if (state.q.trim() && list.length === 1) selectPoi(list[0].id);
    els.q.blur();
  }
});
els.qClear.addEventListener('click', () => {
  els.q.value = '';
  els.qClear.hidden = true;
  runSearch('');
  els.q.focus();
});

function runSearch(v) {
  state.q = v;
  if (state.routeId) clearRoute();
  state.selectedId = null;
  state.view = 'list';
  setTab('list');
  setHash('p', null);
  syncMarkers();
  refreshMarkerStates();
  renderList();
  const list = filteredPois();
  if (v.trim()) {
    if (state.snap === 'peek' || state.snap === 'card') setSnap('half');
    fitTo(list.map(latlngOf), { maxZoom: 15 });
  } else {
    if (state.snap === 'card') setSnap('half');
    if (state.cat === 'all') fitAll();
  }
}

function locate() {
  if (!('geolocation' in navigator) || !window.isSecureContext) {
    showToast('当前环境暂不支持定位，请使用 https 链接或在系统浏览器中打开', 3600);
    return;
  }
  els.locate.classList.add('is-busy');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      els.locate.classList.remove('is-busy');
      // 浏览器定位返回 WGS-84，需转换为 GCJ-02 才能与高德瓦片对齐
      const [lng, lat] = wgs84ToGcj02(pos.coords.longitude, pos.coords.latitude);
      state.user = [lat, lng];
      meLayer.clearLayers();
      L.circle([lat, lng], { radius: Math.min(pos.coords.accuracy || 50, 800), color: '#2f7cf6', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(meLayer);
      L.marker([lat, lng], {
        interactive: false,
        zIndexOffset: 2000,
        icon: L.divIcon({ className: 'me-wrap', iconSize: [20, 20], iconAnchor: [10, 10], html: '<div class="me"></div>' }),
      }).addTo(meLayer);
      els.locate.classList.add('is-on');

      const far = distanceMeters(lat, lng, SH_CENTER[0], SH_CENTER[1]) > 60000;
      if (far) {
        showToast('你好像不在上海附近，这里为你展示上海全景', 3600);
        fitAll();
      } else {
        const [{ p, d }] = sortByDistance(POIS);
        showToast(`离你最近：${p.name}（约${formatDistance(d)}）`, 3600);
        map.flyTo(centerFor([lat, lng], 15), 15, { duration: 1 });
      }
      if (state.view === 'list') renderList();
      if (state.view === 'detail') renderDetail();
    },
    (err) => {
      els.locate.classList.remove('is-busy');
      const msg =
        err.code === 1
          ? '没有获得定位权限，请在系统或微信设置中允许位置信息后重试'
          : err.code === 3
            ? '定位超时，请到开阔处再试一次'
            : '暂时无法获取你的位置';
      showToast(msg, 3800);
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
  );
}

/* ------------------------------------------------------------------ */
/* 事件绑定                                                            */
/* ------------------------------------------------------------------ */
els.locate.addEventListener('click', locate);
els.reset.addEventListener('click', resetView);

document.querySelector('.tabs').addEventListener('click', (e) => {
  const t = e.target.closest('.tab');
  if (!t) return;
  if (t.dataset.tab === 'routes') showRoutesTab();
  else {
    if (state.routeId) clearRoute();
    backToList();
    if (state.snap === 'peek') setSnap('half');
  }
});

els.body.addEventListener('click', (e) => {
  const poiBtn = e.target.closest('[data-id]');
  if (poiBtn) return selectPoi(poiBtn.dataset.id);
  const routeBtn = e.target.closest('[data-route]');
  if (routeBtn) return selectRoute(routeBtn.dataset.route);
  const stepBtn = e.target.closest('[data-step]');
  if (stepBtn) {
    stopTour();
    return setActiveStep(+stepBtn.dataset.step, true);
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'back') backToList();
  else if (act === 'back-routes') showRoutesTab();
  else if (act === 'toggle-all') {
    state.showAll = !state.showAll;
    renderList();
  } else if (act === 'zoom-in') focusPoi(POI[state.selectedId], 17);
  else if (act === 'tour') (state.touring ? stopTour() : startTour());
});

// 桌面端：悬停列表项时高亮对应地图标记
els.body.addEventListener('mouseover', (e) => {
  const item = e.target.closest('.poi-item');
  entries.forEach(({ marker }) => marker.getElement()?.querySelector('.pin')?.classList.remove('is-hover'));
  if (item) entries.get(item.dataset.id)?.marker.getElement()?.querySelector('.pin')?.classList.add('is-hover');
});
els.body.addEventListener('mouseleave', () => {
  entries.forEach(({ marker }) => marker.getElement()?.querySelector('.pin')?.classList.remove('is-hover'));
});

let moveTimer = 0;
map.on('moveend', () => {
  if (state.view !== 'list' || state.showAll || state.q.trim()) return;
  clearTimeout(moveTimer);
  moveTimer = setTimeout(() => {
    const top = els.body.scrollTop;
    renderList();
    els.body.scrollTop = top;
  }, 120);
});
map.on('zoomend', updateLabels);
map.on('click', () => {
  if (state.view === 'detail') backToList();
  else if (state.snap === 'half' || state.snap === 'full') setSnap('peek');
});

window.addEventListener('resize', () => {
  applySheet();
  map.invalidateSize();
});
mqDesktop.addEventListener('change', () => {
  applySheet();
  map.invalidateSize();
});

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */
function boot() {
  renderChips();
  syncMarkers();
  updateLabels();
  initSheetDrag();
  applySheet();
  renderList();

  const hash = new URLSearchParams(location.hash.slice(1));
  const pid = hash.get('p');
  const rid = hash.get('r');
  if (pid && POI[pid]) selectPoi(pid);
  else if (rid && ROUTES.some((r) => r.id === rid)) selectRoute(rid);
  else {
    const { left, top, bottom } = viewInsets();
    map.fitBounds(CORE_BOUNDS, {
      paddingTopLeft: [left + 16, top + 8],
      paddingBottomRight: [16, bottom + 8],
      maxZoom: 13.5,
      animate: false,
    });
    renderList();
  }

  let hidden = false;
  const hideSplash = () => {
    if (hidden) return;
    hidden = true;
    els.splash.classList.add('is-gone');
  };
  tiles.once('load', () => setTimeout(hideSplash, 350));
  setTimeout(hideSplash, 2500);
}

boot();
if (import.meta.env.DEV) window.__map = map;
