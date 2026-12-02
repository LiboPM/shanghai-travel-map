// 全屏看图：左右滑动切换，显示作者与许可；手机返回键、Esc、关闭按钮都能退出
import { imgUrl, escapeHtml } from './detail.js';

let el = null;
let track = null;
let state = null;
let pushed = false;
let lastFocus = null;

function ensure() {
  if (el) return;
  el = document.createElement('div');
  el.className = 'lb';
  el.id = 'lightbox';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', '查看大图');
  el.innerHTML = `<div class="lb-track"></div>
    <div class="lb-top"><span class="lb-count"></span><button class="lb-close" aria-label="关闭大图">✕</button></div>
    <button class="lb-nav prev" aria-label="上一张">‹</button><button class="lb-nav next" aria-label="下一张">›</button>
    <div class="lb-cap"></div>`;
  document.body.appendChild(el);
  track = el.querySelector('.lb-track');
  track.addEventListener('scroll', () => sync(), { passive: true });
  track.addEventListener('click', (e) => {
    if (!e.target.closest('img')) requestClose();
  });
  el.querySelector('.lb-close').addEventListener('click', requestClose);
  el.querySelector('.prev').addEventListener('click', () => go(-1));
  el.querySelector('.next').addEventListener('click', () => go(1));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') requestClose();
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  });
  window.addEventListener('popstate', () => {
    if (!el.hidden) {
      pushed = false;
      hide();
    }
  });
}

function index() {
  return Math.max(0, Math.min(state.count - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
}

function go(step) {
  const i = Math.max(0, Math.min(state.count - 1, index() + step));
  track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
}

function sync() {
  if (!state) return;
  const i = index();
  el.querySelector('.lb-count').textContent = `${i + 1} / ${state.count}`;
  el.querySelector('.prev').disabled = i === 0;
  el.querySelector('.next').disabled = i === state.count - 1;
  const img = state.credits()?.[i];
  el.querySelector('.lb-cap').innerHTML = `<b>${escapeHtml(state.title)}</b>${
    img
      ? `<span>© ${escapeHtml(img.by)} · ${
          img.licUrl ? `<a href="${escapeHtml(img.licUrl)}" target="_blank" rel="noopener">${escapeHtml(img.lic)}</a>` : escapeHtml(img.lic)
        } · <a href="${escapeHtml(img.src)}" target="_blank" rel="noopener">Wikimedia Commons 原图</a></span>`
      : '<span>图片来自 Wikimedia Commons</span>'
  }`;
}

function hide() {
  el.hidden = true;
  el.classList.remove('is-open');
  document.body.classList.remove('lb-open');
  track.innerHTML = '';
  state = null;
  lastFocus?.focus?.({ preventScroll: true });
}

function requestClose() {
  if (pushed) history.back();
  else hide();
}

// credits: 返回该景点图片署名数组的函数（详情数据可能稍后才加载完成）
export function openLightbox({ id, title, count, index: start = 0, credits }) {
  ensure();
  state = { id, title, count, credits };
  lastFocus = document.activeElement;
  track.innerHTML = Array.from(
    { length: count },
    (_, i) => `<figure class="lb-slide"><img src="${imgUrl(`${id}-${i}`, 960)}" srcset="${imgUrl(`${id}-${i}`, 480)} 480w, ${imgUrl(`${id}-${i}`, 960)} 960w" sizes="100vw" alt="${escapeHtml(title)} 照片 ${i + 1}" decoding="async" draggable="false" /></figure>`,
  ).join('');
  el.hidden = false;
  document.body.classList.add('lb-open');
  track.scrollLeft = start * track.clientWidth;
  requestAnimationFrame(() => {
    track.scrollLeft = start * track.clientWidth;
    el.classList.add('is-open');
    sync();
  });
  if (!pushed) {
    history.pushState({ lightbox: true }, '');
    pushed = true;
  }
  el.querySelector('.lb-close').focus({ preventScroll: true });
}

export const refreshLightbox = () => state && sync();
export const isLightboxOpen = () => !!el && !el.hidden;
