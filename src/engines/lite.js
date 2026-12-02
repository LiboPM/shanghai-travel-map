// 2D 简易地图引擎（Leaflet + 高德栅格瓦片）
// 用于不支持 WebGL、或只有软件渲染的设备；功能与 3D 版一致，只是没有 3D 与开场动画。
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import POIS from '../data/pois.json';
import { CATEGORIES } from '../data/routes.js';
import { declutter, throttled } from '../declutter.js';

const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const POI = Object.fromEntries(POIS.map((p) => [p.id, p]));
const CORE_BOUNDS = [
  [31.205, 121.455],
  [31.26, 121.51],
];
const latlngOf = (p) => [p.lat, p.lng];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export async function createLiteEngine(container, env) {
  const cb = env.callbacks;
  let insets = { top: 0, bottom: 0, left: 0 };

  const map = L.map(container, {
    center: [31.2285, 121.478],
    zoom: 13,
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
    wheelPxPerZoomLevel: 90,
  });
  L.control.zoom({ position: 'topright', zoomInTitle: '放大', zoomOutTitle: '缩小' }).addTo(map);

  const tiles = L.tileLayer(
    'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
    { subdomains: '1234', maxZoom: 18, minZoom: 3, keepBuffer: 4, updateWhenIdle: false },
  ).addTo(map);
  let tileErrors = 0;
  let warned = false;
  tiles.on('tileerror', () => {
    tileErrors += 1;
    if (tileErrors >= 8 && !warned) {
      warned = true;
      cb.onTileTrouble?.();
    }
  });
  tiles.on('tileload', () => {
    tileErrors = 0;
  });
  const ready = new Promise((resolve) => {
    tiles.once('load', resolve);
    setTimeout(resolve, 2500);
  });

  const poiLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const meLayer = L.layerGroup().addTo(map);

  function centerFor(latlng, zoom) {
    const size = map.getSize();
    const vcx = insets.left + (size.x - insets.left) / 2;
    const vcy = insets.top + (size.y - insets.bottom - insets.top) / 2;
    const pt = map.project(latlng, zoom).add([size.x / 2 - vcx, size.y / 2 - vcy]);
    return map.unproject(pt, zoom);
  }

  function fitTo(latlngs, { maxZoom = 16, duration = 0.9, animate = true } = {}) {
    if (!latlngs.length) return;
    const opts = {
      paddingTopLeft: [insets.left + 24, insets.top + 12],
      paddingBottomRight: [24, insets.bottom + 16],
      maxZoom,
    };
    if (animate) map.flyToBounds(L.latLngBounds(latlngs), { ...opts, duration });
    else map.fitBounds(L.latLngBounds(latlngs), { ...opts, animate: false });
  }

  /* ---------------- 景点标记 ---------------- */
  const entries = new Map();
  let selectedId = null;
  let routeIds = new Set();

  function decorate(entry) {
    const pin = entry.marker.getElement()?.querySelector('.pin');
    if (!pin) return;
    pin.classList.toggle('is-selected', selectedId === entry.poi.id);
    pin.classList.toggle('in-route', routeIds.has(entry.poi.id));
  }

  POIS.forEach((p, i) => {
    const c = CAT[p.cat];
    const marker = L.marker(latlngOf(p), {
      keyboard: false,
      riseOnHover: true,
      title: p.name,
      icon: L.divIcon({
        className: 'pin-wrap',
        iconSize: [36, 44],
        iconAnchor: [18, 44],
        html: `<div class="pin" style="--c:${c.color};--d:${(i % 12) * 35}ms"><span class="pin-body"><i>${c.emoji}</i></span><span class="pin-label">${p.name.replace(/（.*$/, '')}</span></div>`,
      }),
    });
    const entry = { poi: p, marker };
    marker.on('add', () => decorate(entry));
    marker.on('click', () => cb.onPoiClick(p.id));
    entries.set(p.id, entry);
  });

  const refresh = () => entries.forEach(decorate);

  // 标记互相遮挡时，次要的景点只显示一个小圆点（放大地图后会恢复成完整标记）
  const ORDER = POIS.map((p) => p.id);
  function relayout() {
    const size = map.getSize();
    const visible = ORDER.filter((id) => poiLayer.hasLayer(entries.get(id).marker));
    const dots = declutter(
      visible,
      (id) => {
        const pt = map.latLngToContainerPoint(latlngOf(POI[id]));
        return pt.x < -60 || pt.y < -80 || pt.x > size.x + 60 || pt.y > size.y + 40 ? null : pt;
      },
      { keep: selectedId },
    );
    entries.forEach(({ marker }, id) => marker.getElement()?.classList.toggle('is-dot', dots.has(id)));
  }
  const relayoutSoon = throttled(relayout);
  map.on('zoomend moveend resize', relayout);
  map.on('zoom', relayoutSoon);

  function updateLabels() {
    const z = map.getZoom();
    container.classList.toggle('show-labels', z >= 15);
    container.classList.toggle('zoom-sm', z < 14);
  }
  map.on('zoomend', updateLabels);
  updateLabels();

  /* ---------------- 路线 ---------------- */
  let route = null;
  let walker = null;
  let tourToken = 0;
  let touring = false;

  function drawRoute(r) {
    routeLayer.clearLayers();
    const pts = r.steps.map((s) => latlngOf(POI[s.id]));
    L.polyline(pts, { color: r.color, weight: 16, opacity: 0.18, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(routeLayer);
    L.polyline(pts, { color: '#fff', weight: 9, opacity: 0.85, lineCap: 'round', lineJoin: 'round', interactive: false, className: 'route-casing' }).addTo(routeLayer);
    L.polyline(pts, { color: r.color, weight: 6, opacity: 1, dashArray: '1 11', lineCap: 'round', lineJoin: 'round', className: 'route-line', interactive: false }).addTo(routeLayer);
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
      L.marker(latlngOf(p), {
        zIndexOffset: 1000 + i,
        title: `${i + 1}. ${p.name}`,
        icon: L.divIcon({
          className: 'step-wrap',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
          html: `<div class="step-dot" data-i="${i}" style="--c:${r.color};--d:${i * 90}ms">${i + 1}<span class="step-name-tag">${p.name.replace(/（.*$/, '')}</span></div>`,
        }),
      })
        .on('click', () => cb.onStepClick(i))
        .addTo(routeLayer);
    });
  }

  function showRoute(r, { fit = true } = {}) {
    stopTour();
    route = r;
    routeIds = new Set(r.steps.map((s) => s.id));
    container.classList.add('route-mode');
    refresh();
    drawRoute(r);
    if (fit) fitTo(r.steps.map((s) => latlngOf(POI[s.id])), { maxZoom: 15, duration: 1 });
  }

  function clearRoute() {
    stopTour();
    routeLayer.clearLayers();
    route = null;
    routeIds = new Set();
    container.classList.remove('route-mode');
    refresh();
  }

  function markStep(i) {
    container.querySelectorAll('.step-dot').forEach((el) => el.classList.toggle('is-active', +el.dataset.i === i));
  }

  function stopTour() {
    tourToken += 1;
    touring = false;
    if (walker) {
      routeLayer.removeLayer(walker);
      walker = null;
    }
  }

  async function startTour(r, { onStep, onEnd }) {
    if (!route || route.id !== r.id) showRoute(r, { fit: false });
    stopTour();
    const token = ++tourToken;
    const alive = () => token === tourToken;
    touring = true;
    const pts = r.steps.map((s) => latlngOf(POI[s.id]));
    const Z = 15;
    walker = L.marker(pts[0], {
      interactive: false,
      zIndexOffset: 3000,
      icon: L.divIcon({ className: 'walker-wrap', iconSize: [44, 44], iconAnchor: [22, 40], html: '<div class="walker">🚶</div>' }),
    }).addTo(routeLayer);
    const onUserDrag = () => {
      if (!alive()) return;
      stopTour();
      onEnd();
    };
    map.once('dragstart', onUserDrag);
    map.flyTo(centerFor(pts[0], Z), Z, { duration: 1.1 });
    await sleep(1250);
    if (!alive()) return;
    markStep(0);
    onStep(0);
    await sleep(1500);
    for (let i = 1; i < pts.length && alive(); i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const t0 = performance.now();
      await new Promise((resolve) => {
        const frame = (now) => {
          if (!alive()) return resolve();
          const t = Math.min(1, (now - t0) / 2600);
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
      markStep(i);
      onStep(i);
      await sleep(1700);
    }
    map.off('dragstart', onUserDrag);
    if (!alive()) return;
    stopTour();
    fitTo(pts, { maxZoom: 15, duration: 1.1 });
    onEnd();
  }

  /* ---------------- 我的位置 ---------------- */
  function setUser(lat, lng, acc, { fly = true } = {}) {
    meLayer.clearLayers();
    L.circle([lat, lng], { radius: Math.min(acc || 50, 800), color: '#2f7cf6', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(meLayer);
    L.marker([lat, lng], {
      interactive: false,
      zIndexOffset: 2000,
      icon: L.divIcon({ className: 'me-wrap', iconSize: [20, 20], iconAnchor: [10, 10], html: '<div class="me"></div>' }),
    }).addTo(meLayer);
    if (fly) map.flyTo(centerFor([lat, lng], 15), 15, { duration: 1 });
  }

  map.on('moveend', () => cb.onMoveEnd());
  map.on('click', () => cb.onMapClick());

  return {
    kind: 'lite',
    canIntro: false,
    map,
    whenReady: () => ready,
    setInsets(next) {
      insets = next;
    },
    setVisiblePois(ids) {
      entries.forEach(({ marker }, id) => {
        const on = poiLayer.hasLayer(marker);
        if (ids.has(id) && !on) poiLayer.addLayer(marker);
        else if (!ids.has(id) && on) poiLayer.removeLayer(marker);
      });
      relayout();
    },
    setSelected(id) {
      selectedId = id;
      refresh();
      relayout();
    },
    setHover(id) {
      entries.forEach(({ marker }, k) => marker.getElement()?.querySelector('.pin')?.classList.toggle('is-hover', k === id));
    },
    focusPoi(p) {
      const z = Math.max(map.getZoom(), 15);
      map.flyTo(centerFor(latlngOf(p), z), z, { duration: 0.85 });
    },
    closeUp(p) {
      map.flyTo(centerFor(latlngOf(p), 17), 17, { duration: 0.85 });
    },
    fitPoints: (latlngs, opts) => fitTo(latlngs, opts),
    fitOverview: ({ instant = false } = {}) => fitTo(CORE_BOUNDS, { maxZoom: 13.5, animate: !instant }),
    isInView: (lat, lng) => map.getBounds().contains([lat, lng]),
    getCenter: () => {
      const c = map.getCenter();
      return [c.lat, c.lng];
    },
    showRoute,
    clearRoute,
    setActiveStep(i, { fly = false } = {}) {
      markStep(i);
      if (fly && route) {
        const z = Math.max(map.getZoom(), 15);
        map.flyTo(centerFor(latlngOf(POI[route.steps[i].id]), z), z, { duration: 0.85 });
      }
    },
    startTour,
    stopTour,
    setUser,
    setTheme() {},
    setFx() {},
    resize: () => map.invalidateSize(),
    get touring() {
      return touring;
    },
  };
}
