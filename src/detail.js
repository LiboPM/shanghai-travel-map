// 景点详情：图集、开放信息、交通、介绍、贴士与来源。
// 详情数据（src/data/details.json）体积较大，按需加载后缓存；地图与列表只依赖精简的 pois.json。
import { formatDistance } from './geo.js';

const BASE = import.meta.env.BASE_URL;
export const imgUrl = (key, size) => `${BASE}img/poi/${key}-${size}.webp`;
export const thumbUrl = (id) => `${BASE}img/poi/${id}-thumb.webp`;

let detailsPromise = null;
export function loadDetails() {
  detailsPromise ??= import('./data/details.json')
    .then((m) => m.default)
    .catch((err) => {
      detailsPromise = null;
      throw err;
    });
  return detailsPromise;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const shortDate = (d) => (d ? d.slice(0, 7) : null);

export function creditText(img) {
  return `© ${img.by} · ${img.lic}`;
}

/* ---------------- 图集 ---------------- */
export function galleryHtml(p) {
  const n = p.img || 0;
  if (!n) return '';
  const slides = Array.from({ length: n }, (_, i) => {
    const key = `${p.id}-${i}`;
    return `<button class="gal-slide" data-lb="${i}" aria-label="查看大图 ${i + 1}/${n}">
      <img src="${imgUrl(key, 480)}" srcset="${imgUrl(key, 480)} 480w, ${imgUrl(key, 960)} 960w"
        sizes="(min-width: 900px) 372px, calc(100vw - 28px)" alt="${escapeHtml(p.name)} 照片 ${i + 1}"
        ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" draggable="false" />
    </button>`;
  }).join('');
  return `<div class="gal" data-gal>
    <div class="gal-track" tabindex="0" aria-label="${escapeHtml(p.name)} 照片，左右滑动查看">${slides}</div>
    ${n > 1 ? `<div class="gal-dots" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}
    <span class="gal-count">${n > 1 ? `1/${n} · ` : ''}点击看大图</span>
    <span class="gal-credit" data-credit></span>
  </div>`;
}

// 滑动时同步圆点与署名；点击图片打开大图
export function bindGallery(root, { onOpen, credits }) {
  const gal = root.querySelector('[data-gal]');
  if (!gal) return;
  const track = gal.querySelector('.gal-track');
  const dots = [...gal.querySelectorAll('.gal-dots i')];
  const count = gal.querySelector('.gal-count');
  const credit = gal.querySelector('[data-credit]');
  const n = track.children.length;
  let cur = -1;
  const sync = () => {
    const i = Math.max(0, Math.min(n - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
    if (i === cur) return;
    cur = i;
    dots.forEach((d, k) => d.classList.toggle('on', k === i));
    if (count) count.textContent = `${n > 1 ? `${i + 1}/${n} · ` : ''}点击看大图`;
    const img = credits()?.[i];
    if (credit) credit.textContent = img ? creditText(img) : '';
  };
  track.addEventListener('scroll', sync, { passive: true });
  track.addEventListener('click', (e) => {
    const slide = e.target.closest('[data-lb]');
    if (slide) onOpen(+slide.dataset.lb);
  });
  track.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    track.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * track.clientWidth, behavior: 'smooth' });
  });
  return {
    refresh() {
      cur = -1;
      sync();
    },
  };
}

/* ---------------- 信息与正文 ---------------- */
function volatileSrc(v, checked) {
  const parts = [v.source];
  if (v.sourceDate) parts[0] += `（${shortDate(v.sourceDate)} 更新）`;
  parts.push(`${checked} 查询`);
  return parts.join(' · ');
}

function factRow(icon, label, value, src, cls = '') {
  return `<div class="fact ${cls}"><span class="f-ico" aria-hidden="true">${icon}</span><div class="f-main"><div class="f-k">${label}</div><div class="f-v">${value}</div>${src ? `<div class="f-src">${src}</div>` : ''}</div></div>`;
}

function lineBadges(lines, colors) {
  return lines.map((l) => `<b class="line" style="--l:${colors[l] || '#888'}">${escapeHtml(l)}</b>`).join('');
}

function transitHtml(list, colors) {
  if (!list.length) return '附近 5 公里内没有地铁站，建议乘公交、出租车或自驾前往';
  return list
    .map((s) => {
      const exit = s.exit ? ` ${escapeHtml(s.exit)}号口` : '';
      const dist = s.dist > 1500 ? `直线约 ${(s.dist / 1000).toFixed(1)} 公里` : `直线约 ${formatDistance(s.dist)}`;
      return `<div class="station">${lineBadges(s.lines, colors)}<span>${escapeHtml(s.name.replace(/站$/, ''))}站${exit}<small> · ${dist}</small></span></div>`;
    })
    .join('');
}

export function factsHtml(d, data) {
  const rows = [];
  // 开放时间与票价：有来源的标注来源与查询日期；街区、滨江等开放空间不属于易变信息；查不到的明确说明
  const volatileRow = (icon, label, v) => {
    if (!v) return factRow(icon, label, '<span class="muted">未能核实最新信息</span>', '请以景区官方公布为准', 'is-volatile');
    if (v.source === '公共空间') return factRow(icon, label, escapeHtml(v.text));
    return factRow(icon, label, escapeHtml(v.text), `${volatileSrc(v, data.checked)} · 可能调整`, 'is-volatile');
  };
  rows.push(volatileRow('🕘', '开放时间', d.hours));
  rows.push(volatileRow('🎫', '门票 / 人均', d.price));
  if (d.duration) rows.push(factRow('⏱️', '建议游玩', escapeHtml(d.duration)));
  if (d.bestTime) rows.push(factRow('🌤️', '最佳时间', escapeHtml(d.bestTime)));
  if (d.address) rows.push(factRow('📍', '地址', escapeHtml(d.address.text), `来源：${escapeHtml(d.address.source)}`));
  rows.push(factRow('🚇', '交通', transitHtml(d.transit, data.lineColors), d.transit.length ? '据 OpenStreetMap 地铁数据计算，步行距离会更长' : ''));
  return `<div class="facts">${rows.join('')}</div>`;
}

export function bodyHtml(d) {
  const intro = d.intro.length ? `<section class="d-sec"><h3>关于这里</h3>${d.intro.map((t) => `<p>${escapeHtml(t)}</p>`).join('')}</section>` : '';
  const tips = d.tips.length ? `<section class="d-sec"><h3>游玩贴士</h3><ul class="tips">${d.tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul></section>` : '';
  const caveat = d.caveat ? `<p class="caveat">⚠️ ${escapeHtml(d.caveat)}</p>` : '';
  return caveat + intro + tips;
}

export function sourcesHtml(d) {
  const links = d.sources.map((s) => `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.label)}</a>`);
  const imgs = d.images.map(
    (img, i) =>
      `<li>图 ${i + 1}：<a href="${escapeHtml(img.src)}" target="_blank" rel="noopener">${escapeHtml(img.by)}</a> · ${
        img.licUrl ? `<a href="${escapeHtml(img.licUrl)}" target="_blank" rel="noopener">${escapeHtml(img.lic)}</a>` : escapeHtml(img.lic)
      }</li>`,
  );
  return `<section class="d-sec d-sources">
    <h3>资料与图片来源</h3>
    ${links.length ? `<p>文字依据：${links.join('、')}；交通与坐标：OpenStreetMap。</p>` : ''}
    ${imgs.length ? `<ul>${imgs.join('')}</ul><p>图片来自 Wikimedia Commons，经缩放与格式转换后自托管。<button class="link-btn" data-act="credits">查看全部图片来源</button></p>` : ''}
  </section>`;
}

export const skeletonHtml = () =>
  `<div class="facts is-loading" aria-busy="true">${'<div class="sk"></div>'.repeat(4)}</div><div class="d-sec"><div class="sk sk-line"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>`;

export const loadErrorHtml = () =>
  `<div class="load-error">介绍没有加载出来，可能是网络不太稳定。<button class="link-btn" data-act="retry-details">重新加载</button></div>`;
