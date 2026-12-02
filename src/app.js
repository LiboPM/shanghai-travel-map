// 界面层：顶部搜索与分类、底部面板（列表 / 详情 / 路线）、定位、游览字幕。
// 地图相关操作全部通过 engine 接口完成，3D（MapLibre）与 2D（Leaflet）两套引擎共用这一层。
import POIS from './data/pois.json';
import { ROUTES, CATEGORIES } from './data/routes.js';
import { wgs84ToGcj02, distanceMeters, formatDistance } from './geo.js';
import { storageSet } from './capability.js';
import { loadDetails, escapeHtml, thumbUrl, galleryHtml, bindGallery, factsHtml, bodyHtml, sourcesHtml, skeletonHtml, loadErrorHtml } from './detail.js';
import { openLightbox, refreshLightbox } from './lightbox.js';
import { openCredits, isCreditsOpen } from './credits.js';

const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const POI = Object.fromEntries(POIS.map((p) => [p.id, p]));
const SH_CENTER = [31.2285, 121.478];
const SNAP_PEEK = 148;
const DESKTOP_PANEL_W = 400;
const INTRO_KEY = 'intro-played';

const $ = (sel) => document.querySelector(sel);

export function createApp(env) {
  const els = {
    body: document.body,
    topbar: $('#topbar'),
    chips: $('#chips'),
    q: $('#q'),
    qClear: $('#q-clear'),
    sheet: $('#sheet'),
    head: $('#sheet-head'),
    panel: $('#sheet-body'),
    count: $('#count'),
    toast: $('#toast'),
    splash: $('#splash'),
    locate: $('#btn-locate'),
    reset: $('#btn-reset'),
    theme: $('#btn-theme'),
    intro: $('#btn-intro'),
    skip: $('#btn-skip'),
    hud: $('#tour-hud'),
    hudRoute: $('#hud-route'),
    hudStep: $('#hud-step'),
    hudName: $('#hud-name'),
    hudNote: $('#hud-note'),
    hudDots: $('#hud-dots'),
    hudStop: $('#hud-stop'),
  };

  const state = {
    cat: 'all',
    q: '',
    tab: 'list',
    view: 'list', // list | detail | routes | route
    selectedId: null,
    routeId: null,
    activeStep: -1,
    touring: false,
    showAll: false,
    snap: 'peek',
    user: null,
    theme: env.theme === 'day' ? 'day' : 'night',
    fx: env.fx === 'low' ? 'low' : 'high',
    intro: false,
  };

  let engine = null;
  const mqDesktop = window.matchMedia('(min-width: 900px)');
  const isDesktop = () => mqDesktop.matches;

  /* ---------------- 工具 ---------------- */
  let toastTimer = 0;
  function showToast(msg, ms = 2600) {
    els.toast.textContent = msg;
    els.toast.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('is-show'), ms);
  }

  const latlngOf = (p) => [p.lat, p.lng];
  const shortName = (p) => p.name.replace(/（.*$/, '');
  const currentRoute = () => ROUTES.find((r) => r.id === state.routeId);

  function setHash(kind, id) {
    const h = id ? `#${kind}=${id}` : '';
    history.replaceState(null, '', location.pathname + location.search + h);
  }

  function amapNavUrl(p) {
    return `https://uri.amap.com/navigation?to=${p.lng},${p.lat},${encodeURIComponent(p.name)}&mode=bus&src=shanghai-travel-map&coordinate=gaode&callnative=1`;
  }

  /* ---------------- 底部面板 ---------------- */
  function fullHeight() {
    const safeTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0;
    return Math.max(320, Math.round(window.innerHeight - 64 - safeTop));
  }
  function snapPx(name) {
    const vh = window.innerHeight;
    if (name === 'peek') return SNAP_PEEK;
    if (name === 'card') return Math.min(340, Math.round(vh * 0.5));
    if (name === 'half') return Math.round(vh * 0.5);
    return fullHeight();
  }
  function sheetVisible() {
    return isDesktop() ? 0 : snapPx(state.snap);
  }

  function insets() {
    const cinematic = state.touring || state.intro;
    return {
      top: cinematic ? 0 : els.topbar.offsetHeight,
      bottom: state.touring ? els.hud.offsetHeight + 24 : state.intro ? 0 : sheetVisible(),
      left: isDesktop() && !cinematic ? DESKTOP_PANEL_W : 0,
    };
  }

  function applySheet() {
    const root = document.documentElement.style;
    root.setProperty('--top-h', `${els.topbar.offsetHeight}px`);
    els.body.classList.toggle('sheet-full', !isDesktop() && state.snap === 'full');
    if (isDesktop()) {
      els.sheet.style.height = '';
      els.sheet.style.transform = '';
      root.setProperty('--sheet-vis', '0px');
      els.sheet.style.setProperty('--hidden', '0px');
    } else {
      const full = fullHeight();
      const vis = Math.min(snapPx(state.snap), full);
      els.sheet.style.height = `${full}px`;
      els.sheet.style.transform = `translateY(${full - vis}px)`;
      els.sheet.style.setProperty('--hidden', `${full - vis}px`);
      root.setProperty('--sheet-vis', `${vis}px`);
    }
    engine?.setInsets(insets());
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
      const offset = Math.min(fullHeight() - SNAP_PEEK, Math.max(0, startOffset + (y - startY)));
      els.sheet.style.transform = `translateY(${offset}px)`;
      els.sheet.style.setProperty('--hidden', `${offset}px`);
      document.documentElement.style.setProperty('--sheet-vis', `${fullHeight() - offset}px`);
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      els.sheet.classList.remove('is-dragging');
      if (Math.abs(lastY - startY) < 5 && fromHead) {
        setSnap(state.snap === 'peek' ? 'half' : state.snap === 'full' ? 'half' : 'peek');
        return;
      }
      const m = new DOMMatrixReadOnly(getComputedStyle(els.sheet).transform);
      const vis = fullHeight() - m.m42 - velocity * 160;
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
      setSnap(state.snap === 'peek' ? 'half' : 'peek');
    });

    let tY = 0;
    let touching = false;
    els.panel.addEventListener(
      'touchstart',
      (e) => {
        tY = e.touches[0].clientY;
        touching = false;
      },
      { passive: true },
    );
    els.panel.addEventListener(
      'touchmove',
      (e) => {
        if (isDesktop()) return;
        const y = e.touches[0].clientY;
        if (!touching) {
          const dy = y - tY;
          const canDown = dy > 6 && els.panel.scrollTop <= 0 && state.snap !== 'peek';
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
    els.panel.addEventListener('touchend', touchEnd);
    els.panel.addEventListener('touchcancel', touchEnd);
  }

  /* ---------------- 筛选 ---------------- */
  function matches(p) {
    if (state.cat !== 'all' && p.cat !== state.cat) return false;
    const q = state.q.trim().toLowerCase();
    if (!q) return true;
    return [p.name, p.desc, p.metro ?? '', CAT[p.cat].name, p.district ?? '', ...(p.aliases ?? [])].some((s) => s.toLowerCase().includes(q));
  }
  const filteredPois = () => POIS.filter(matches);

  function syncMarkers() {
    const ids = new Set(filteredPois().map((p) => p.id));
    engine.setVisiblePois(ids);
    els.count.textContent = ids.size;
  }

  function renderChips() {
    const all = [{ id: 'all', name: '全部', emoji: '✨', color: '#5b6cff' }, ...CATEGORIES];
    els.chips.innerHTML = all
      .map(
        (c) =>
          `<button class="chip${state.cat === c.id ? ' is-active' : ''}" role="tab" aria-selected="${state.cat === c.id}" data-cat="${c.id}" style="--c:${c.color}"><span>${c.emoji}</span>${c.name}</button>`,
      )
      .join('');
  }

  /* ---------------- 面板内容 ---------------- */
  function sortByDistance(list) {
    const ref = state.user ?? engine.getCenter();
    return list.map((p) => ({ p, d: distanceMeters(ref[0], ref[1], p.lat, p.lng) })).sort((a, b) => a.d - b.d);
  }

  function poiItemHtml({ p, d }, i) {
    const c = CAT[p.cat];
    const sub = [c.name, p.metro].filter(Boolean).join(' · ');
    const dist = state.user ? `<span class="poi-dist">${formatDistance(d)}</span>` : '';
    const thumb = p.img ? `<img src="${thumbUrl(p.id)}" alt="" width="52" height="52" loading="lazy" decoding="async" />` : '';
    return `<li><button class="poi-item" data-id="${p.id}" style="--c:${c.color};--i:${Math.min(i, 10)}">
      <span class="poi-ico${p.img ? ' has-img' : ''}">${thumb}<i>${c.emoji}</i></span>
      <span class="poi-txt"><div class="poi-name">${p.name}</div><div class="poi-sub"><span class="dot">●</span> ${sub}</div></span>
      ${dist}
    </button></li>`;
  }

  function footerHtml() {
    const is3d = engine.kind === 'gl';
    const modes = is3d
      ? `<button class="link-btn" data-act="fx">${state.fx === 'high' ? '切换到省电特效' : '开启完整特效'}</button> · <button class="link-btn" data-act="engine">切换到 2D 简易地图</button>`
      : `<button class="link-btn" data-act="engine">切换到 3D 地图</button>`;
    return `<div class="credit">
      <div>${is3d ? '3D 模式' : '2D 简易模式'} · ${modes}</div>
      <div>地图 © 高德地图${is3d ? ' · 3D 建筑 © OpenStreetMap 贡献者' : ''} · <button class="link-btn" data-act="credits">图片与资料来源</button></div>
      <div>景点信息仅供参考，出行前请以官方信息为准</div>
    </div>`;
  }

  function renderList() {
    const list = filteredPois();
    const searching = state.q.trim().length > 0;
    let shown = list;
    if (!searching && !state.showAll) shown = list.filter((p) => engine.isInView(p.lat, p.lng));
    const sorted = sortByDistance(shown);
    let meta;
    if (searching) meta = `找到 <b>${list.length}</b> 个相关景点`;
    else if (state.showAll) meta = `共 <b>${list.length}</b> 个景点`;
    else meta = `当前地图范围内 <b>${shown.length}</b> 个 · 共 ${list.length} 个`;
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
    els.panel.innerHTML = `<div class="list-meta"><span>${meta}</span>${toggle}</div>${content}${footerHtml()}`;
  }

  let details = null;
  let detailToken = 0;
  let gallery = null;

  function renderDetail() {
    const p = POI[state.selectedId];
    const c = CAT[p.cat];
    const inRoutes = ROUTES.filter((r) => r.steps.some((s) => s.id === p.id));
    const dist = state.user ? distanceMeters(state.user[0], state.user[1], p.lat, p.lng) : null;
    const token = ++detailToken;
    els.panel.innerHTML = `<article class="detail" style="--c:${c.color}">
      <div class="d-top">
        <button class="back" data-act="back">‹ 返回列表</button>
        <span class="d-tag">${c.emoji} ${c.name}${p.district ? `<em>${p.district}</em>` : ''}</span>
      </div>
      <h2>${escapeHtml(p.name)}</h2>
      ${galleryHtml(p)}
      <p class="d-desc">${escapeHtml(p.desc)}</p>
      ${dist != null ? `<div class="d-meta"><span>📍 距你约 ${formatDistance(dist)}</span></div>` : ''}
      <div class="d-actions">
        <a class="btn primary" href="${amapNavUrl(p)}" target="_blank" rel="noopener">🧭 高德导航前往</a>
        <button class="btn ghost" data-act="zoom-in">🔍 ${engine.kind === 'gl' ? '环绕看看' : '放大看看'}</button>
      </div>
      <div class="d-more" data-more>${skeletonHtml()}</div>
      ${
        inRoutes.length
          ? `<div class="d-routes">出现在这些一日路线里<div class="row">${inRoutes
              .map((r) => `<button class="pill" style="--c:${r.color}" data-route="${r.id}">${r.emoji} ${r.name}</button>`)
              .join('')}</div></div>`
          : ''
      }
      <div data-sources></div>
    </article>`;
    const credits = () => details?.pois[p.id]?.images;
    gallery = bindGallery(els.panel, {
      credits,
      onOpen: (i) => openLightbox({ id: p.id, title: p.name, count: p.img, index: i, credits }),
    });
    fillDetail(p, token);
  }

  function fillDetail(p, token) {
    const apply = () => {
      if (token !== detailToken || state.view !== 'detail') return;
      const d = details.pois[p.id];
      els.panel.querySelector('[data-more]').innerHTML = factsHtml(d, details) + bodyHtml(d);
      els.panel.querySelector('[data-sources]').innerHTML = sourcesHtml(d);
      gallery?.refresh();
      refreshLightbox();
    };
    if (details) return apply();
    loadDetails()
      .then((data) => {
        details = data;
        apply();
      })
      .catch(() => {
        if (token !== detailToken || state.view !== 'detail') return;
        els.panel.querySelector('[data-more]').innerHTML = loadErrorHtml();
      });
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

  function renderRoutes() {
    els.panel.innerHTML = `<div class="list-meta"><span>选一条路线，${engine.kind === 'gl' ? '再点“无人机游览”飞一遍' : '地图上会画出行进顺序'}</span></div>${ROUTES.map(
      (r, i) => `<button class="route-card" data-route="${r.id}" style="--c:${r.color};--i:${i}">
        <span class="emoji">${r.emoji}</span>
        <h3>${r.name}</h3>
        <p>${r.tagline}</p>
        <div class="stops">${r.steps.map((s, k) => `${k ? '›' : ''}<i>${shortName(POI[s.id])}</i>`).join('')}</div>
      </button>`,
    ).join('')}<div class="credit">路线为示意性游览顺序，各站之间请按实际交通方式前往</div>`;
  }

  function tourLabel() {
    if (state.touring) return '⏹ 停止游览';
    return engine.kind === 'gl' ? '🚁 无人机游览这条路线' : '▶ 自动游览这条路线';
  }

  function renderRouteDetail() {
    const r = currentRoute();
    els.panel.innerHTML = `<div class="detail" style="--c:${r.color}">
      <div class="route-head">
        <button class="back" data-act="back-routes">‹ 全部路线</button>
        <h2>${r.emoji} ${r.name}</h2>
        <p>${r.tagline}</p>
        <div class="sum">共 ${r.steps.length} 站 · 站间直线距离合计约 ${formatDistance(routeDistance(r))}</div>
      </div>
      <button class="btn primary tour-btn" data-act="tour">${tourLabel()}</button>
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
    if (state.view === 'detail') return renderDetail();
    if (state.view === 'routes') return renderRoutes();
    if (state.view === 'route') return renderRouteDetail();
    return renderList();
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === tab));
  }

  /* ---------------- 景点 ---------------- */
  function selectPoi(id, { fly = true } = {}) {
    if (state.touring) stopTour();
    if (state.routeId) clearRoute();
    state.selectedId = id;
    state.view = 'detail';
    setTab('list');
    setHash('p', id);
    if (!filteredPois().some((p) => p.id === id)) {
      state.cat = 'all';
      state.q = '';
      els.q.value = '';
      els.qClear.hidden = true;
      renderChips();
      syncMarkers();
    }
    setSnap('half');
    engine.setSelected(id);
    renderDetail();
    els.panel.scrollTop = 0;
    if (fly) engine.focusPoi(POI[id]);
  }

  function backToList(render = true) {
    state.selectedId = null;
    state.view = 'list';
    setTab('list');
    setHash('p', null);
    engine.setSelected(null);
    if (render) {
      renderList();
      if (state.snap === 'card') setSnap('half');
    }
  }

  /* ---------------- 路线 ---------------- */
  function clearRoute() {
    if (state.touring) stopTour();
    engine.clearRoute();
    state.routeId = null;
    state.activeStep = -1;
  }

  function selectRoute(id) {
    if (state.touring) stopTour();
    const r = ROUTES.find((x) => x.id === id);
    state.selectedId = null;
    engine.setSelected(null);
    state.routeId = id;
    state.activeStep = -1;
    state.view = 'route';
    setTab('routes');
    setHash('r', id);
    setSnap(isDesktop() || state.snap === 'full' ? 'full' : 'card');
    engine.showRoute(r);
    renderRouteDetail();
    els.panel.scrollTop = 0;
  }

  function showRoutesTab() {
    if (state.routeId) clearRoute();
    state.selectedId = null;
    engine.setSelected(null);
    state.view = 'routes';
    setTab('routes');
    setHash('r', null);
    renderRoutes();
    els.panel.scrollTop = 0;
    if (state.snap === 'peek' || state.snap === 'card') setSnap('half');
  }

  function setActiveStep(i, fly = false) {
    state.activeStep = i;
    els.panel.querySelectorAll('.step').forEach((el) => el.classList.toggle('is-active', +el.dataset.step === i));
    els.panel.querySelector(`.step[data-step="${i}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    engine.setActiveStep(i, { fly });
  }

  function renderHud(r, i) {
    els.hud.style.setProperty('--c', r.color);
    els.hudRoute.textContent = `${r.emoji} ${r.name}`;
    els.hudDots.innerHTML = r.steps.map((_, k) => `<i class="${k < i ? 'done' : k === i ? 'on' : ''}"></i>`).join('');
    if (i < 0) {
      els.hudStep.textContent = '起飞中…';
      els.hudName.textContent = shortName(POI[r.steps[0].id]);
      els.hudNote.textContent = r.tagline;
      return;
    }
    const s = r.steps[i];
    els.hudStep.textContent = `第 ${i + 1} / ${r.steps.length} 站`;
    els.hudName.textContent = POI[s.id].name;
    els.hudNote.textContent = s.note;
    els.hud.classList.remove('is-swap');
    void els.hud.offsetWidth;
    els.hud.classList.add('is-swap');
  }

  function setTourButton() {
    const b = els.panel.querySelector('[data-act="tour"]');
    if (b) b.textContent = tourLabel();
  }

  function startTour() {
    const r = currentRoute();
    if (!r || state.touring) return;
    state.touring = true;
    els.body.classList.add('is-touring');
    renderHud(r, -1);
    setTourButton();
    applySheet();
    engine.startTour(r, {
      insets: insets(),
      onStep: (i) => {
        state.activeStep = i;
        els.panel.querySelectorAll('.step').forEach((el) => el.classList.toggle('is-active', +el.dataset.step === i));
        renderHud(r, i);
      },
      onEnd: () => endTourUi(),
    });
  }

  function endTourUi() {
    if (!state.touring) return;
    state.touring = false;
    els.body.classList.remove('is-touring');
    setTourButton();
    applySheet();
  }

  function stopTour() {
    engine.stopTour();
    endTourUi();
  }

  /* ---------------- 总览 / 搜索 / 定位 ---------------- */
  function resetView() {
    if (state.touring) stopTour();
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
    engine.fitOverview();
  }

  let searchTimer = 0;
  function runSearch(v) {
    state.q = v;
    if (state.routeId) clearRoute();
    state.selectedId = null;
    engine.setSelected(null);
    state.view = 'list';
    setTab('list');
    setHash('p', null);
    syncMarkers();
    renderList();
    const list = filteredPois();
    if (v.trim()) {
      if (state.snap === 'peek' || state.snap === 'card') setSnap('half');
      engine.fitPoints(list.map(latlngOf), { maxZoom: 15 });
    } else {
      if (state.snap === 'card') setSnap('half');
      if (state.cat === 'all') engine.fitOverview();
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
        // 浏览器定位返回 WGS-84，需转换为 GCJ-02 才能与高德底图对齐
        const [lng, lat] = wgs84ToGcj02(pos.coords.longitude, pos.coords.latitude);
        state.user = [lat, lng];
        els.locate.classList.add('is-on');
        const far = distanceMeters(lat, lng, SH_CENTER[0], SH_CENTER[1]) > 60000;
        engine.setUser(lat, lng, pos.coords.accuracy, { fly: !far });
        if (far) {
          showToast('你好像不在上海附近，这里为你展示上海全景', 3600);
          engine.fitOverview();
        } else {
          const [{ p, d }] = sortByDistance(POIS);
          showToast(`离你最近：${p.name}（约${formatDistance(d)}）`, 3600);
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

  /* ---------------- 主题 / 特效 / 开场 ---------------- */
  function applyThemeClass() {
    els.body.classList.toggle('theme-night', state.theme === 'night');
    els.body.classList.toggle('theme-day', state.theme === 'day');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', state.theme === 'night' ? '#060914' : '#f4f1ec');
  }

  function toggleTheme() {
    state.theme = state.theme === 'night' ? 'day' : 'night';
    storageSet('theme', state.theme);
    applyThemeClass();
    engine.setTheme(state.theme);
    showToast(state.theme === 'night' ? '🌙 夜景模式' : '☀️ 白天模式', 1400);
  }

  function setFx(fx, { silent = false } = {}) {
    state.fx = fx;
    els.body.classList.toggle('fx-low', fx === 'low');
    engine.setFx?.(fx);
    if (!silent) storageSet('fx', fx);
    if (state.view === 'list') renderList();
  }

  function hideSplash() {
    els.splash.classList.add('is-gone');
    els.body.classList.remove('is-booting');
    if (state.intro) els.body.classList.add('intro-live');
  }

  async function playIntro() {
    if (!engine.canIntro || state.intro) return;
    if (state.touring) stopTour();
    state.intro = true;
    els.body.classList.add('is-intro');
    applySheet();
    try {
      await engine.playIntro({
        onReady: hideSplash,
        insets: () => insets(),
      });
    } finally {
      state.intro = false;
      els.body.classList.remove('is-intro', 'intro-live');
      try {
        sessionStorage.setItem(INTRO_KEY, '1');
      } catch {
        /* 忽略 */
      }
      applySheet();
      engine.revealMarkers?.();
      if (state.view === 'list') renderList();
    }
  }

  /* ---------------- 事件 ---------------- */
  function bindEvents() {
    els.chips.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      state.cat = btn.dataset.cat;
      if (state.routeId) clearRoute();
      backToList(false);
      renderChips();
      syncMarkers();
      renderBody();
      const list = filteredPois();
      if (state.cat === 'all' && !state.q) engine.fitOverview();
      else engine.fitPoints(list.map(latlngOf), { maxZoom: 15 });
      btn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    });

    els.q.addEventListener('input', () => {
      const v = els.q.value;
      els.qClear.hidden = !v;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => runSearch(v), 280);
    });
    els.q.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      clearTimeout(searchTimer);
      runSearch(els.q.value);
      const q = state.q.trim();
      const list = filteredPois();
      const lq = q.toLowerCase();
      const exact = list.find((p) => p.name === q || shortName(p) === q || p.aliases?.some((a) => a.toLowerCase() === lq));
      if (q && (exact || list.length === 1)) selectPoi((exact || list[0]).id);
      els.q.blur();
    });
    els.qClear.addEventListener('click', () => {
      els.q.value = '';
      els.qClear.hidden = true;
      runSearch('');
      els.q.focus();
    });

    els.locate.addEventListener('click', locate);
    els.reset.addEventListener('click', resetView);
    els.theme.addEventListener('click', toggleTheme);
    els.intro.addEventListener('click', () => {
      backToList();
      if (state.routeId) clearRoute();
      setSnap('peek');
      playIntro();
    });
    els.skip.addEventListener('click', () => engine.skipIntro?.());
    els.hudStop.addEventListener('click', stopTour);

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

    els.panel.addEventListener('click', (e) => {
      const poiBtn = e.target.closest('[data-id]');
      if (poiBtn) return selectPoi(poiBtn.dataset.id);
      const routeBtn = e.target.closest('[data-route]');
      if (routeBtn) return selectRoute(routeBtn.dataset.route);
      const stepBtn = e.target.closest('[data-step]');
      if (stepBtn) {
        if (state.touring) stopTour();
        return setActiveStep(+stepBtn.dataset.step, true);
      }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'back') backToList();
      else if (act === 'back-routes') showRoutesTab();
      else if (act === 'toggle-all') {
        state.showAll = !state.showAll;
        renderList();
      } else if (act === 'zoom-in') engine.closeUp(POI[state.selectedId]);
      else if (act === 'credits') openCredits(POIS);
      else if (act === 'retry-details') {
        els.panel.querySelector('[data-more]').innerHTML = skeletonHtml();
        fillDetail(POI[state.selectedId], detailToken);
      } else if (act === 'tour') (state.touring ? stopTour() : startTour());
      else if (act === 'fx') {
        setFx(state.fx === 'high' ? 'low' : 'high');
        showToast(state.fx === 'high' ? '已开启完整特效' : '已切换到省电特效', 1800);
      } else if (act === 'engine') {
        storageSet('engine', engine.kind === 'gl' ? 'lite' : 'gl');
        location.reload();
      }
    });

    els.panel.addEventListener('mouseover', (e) => {
      const item = e.target.closest('.poi-item');
      engine.setHover(item ? item.dataset.id : null);
    });
    els.panel.addEventListener('mouseleave', () => engine.setHover(null));

    window.addEventListener('hashchange', () => {
      if (location.hash === '#credits') {
        if (!isCreditsOpen()) openCredits(POIS, { push: false });
        return;
      }
      const h = new URLSearchParams(location.hash.slice(1));
      const pid = h.get('p');
      const rid = h.get('r');
      // 从大图或来源页返回时哈希会变回当前景点，此时无需重新选中
      if (pid && POI[pid] && !(state.view === 'detail' && state.selectedId === pid)) selectPoi(pid);
      else if (rid && ROUTES.some((r) => r.id === rid) && state.routeId !== rid) selectRoute(rid);
    });

    window.addEventListener('resize', () => {
      applySheet();
      engine.resize();
    });
    mqDesktop.addEventListener('change', () => {
      applySheet();
      engine.resize();
    });
  }

  const callbacks = {
    onPoiClick: (id) => {
      if (state.touring || state.intro) return;
      selectPoi(id);
    },
    onStepClick: (i) => {
      if (state.touring) return;
      setActiveStep(i, true);
    },
    onMapClick: () => {
      if (state.touring || state.intro) return;
      if (state.view === 'detail') backToList();
      else if (state.snap === 'half' || state.snap === 'full') setSnap('peek');
    },
    onMoveEnd: (() => {
      let t = 0;
      const listFollowsMap = () => state.view === 'list' && !state.showAll && !state.q.trim() && !state.touring && !state.intro;
      return () => {
        if (!listFollowsMap()) return;
        clearTimeout(t);
        t = setTimeout(() => {
          if (!listFollowsMap()) return;
          const top = els.panel.scrollTop;
          renderList();
          els.panel.scrollTop = top;
        }, 150);
      };
    })(),
    onFpsLow: () => {
      if (state.fx === 'high') {
        setFx('low', { silent: true });
        showToast('检测到设备较吃力，已自动切换为省电特效', 3000);
      }
    },
    onTileTrouble: () => showToast('地图加载较慢，请检查网络后刷新页面', 4000),
  };

  /* ---------------- 启动 ---------------- */
  // 在创建地图之前决定是否播放开场，地图可以直接从地球视角起步，不必先加载城市瓦片
  function planStart() {
    const hash = new URLSearchParams(location.hash.slice(1));
    const pid = POI[hash.get('p')] ? hash.get('p') : null;
    const rid = ROUTES.some((r) => r.id === hash.get('r')) ? hash.get('r') : null;
    let played = false;
    try {
      played = sessionStorage.getItem(INTRO_KEY) === '1';
    } catch {
      /* 忽略 */
    }
    const credits = location.hash === '#credits';
    const wantIntro = !env.noIntro && (env.forceIntro || (!played && !pid && !rid && !credits && state.fx === 'high'));
    return { pid, rid, credits, wantIntro };
  }

  // 首屏稳定后在空闲时预取详情数据，第一次打开详情时就不用等
  function prefetchDetails() {
    if (navigator.connection?.saveData) return;
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
    setTimeout(
      () =>
        idle(() =>
          loadDetails()
            .then((d) => (details = d))
            .catch(() => {}),
        ),
      2500,
    );
  }

  async function start(eng) {
    engine = eng;
    applyThemeClass();
    els.body.classList.toggle('fx-low', state.fx === 'low');
    els.body.classList.add(`engine-${engine.kind}`);
    els.intro.hidden = !engine.canIntro;
    document.querySelector('.tab[data-tab="routes"] b').textContent = ROUTES.length;
    renderChips();
    syncMarkers();
    initSheetDrag();
    bindEvents();
    applySheet();

    const { pid, rid, credits, wantIntro: planned } = planStart();
    const wantIntro = engine.canIntro && planned;

    if (wantIntro) {
      renderList();
      await playIntro();
    } else {
      engine.fitOverview({ instant: true });
      hideSplashSoon();
      if (pid && POI[pid]) selectPoi(pid);
      else if (rid && ROUTES.some((r) => r.id === rid)) selectRoute(rid);
      else renderList();
      engine.revealMarkers?.();
      if (credits) openCredits(POIS, { push: false });
    }
    prefetchDetails();
  }

  function hideSplashSoon() {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      hideSplash();
    };
    engine.whenReady().then(() => setTimeout(go, 250));
    setTimeout(go, 3000);
  }

  return { start, callbacks, state, planStart };
}
