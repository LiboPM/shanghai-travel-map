// 「图片与资料来源」页：列出全部景点图片的作者、许可与原图链接，以及地图和文字资料的来源
import { loadDetails, escapeHtml, thumbUrl } from './detail.js';

let el = null;
let viaPush = false;

const link = (href, text) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;

function ensure() {
  if (el) return;
  el = document.createElement('div');
  el.className = 'credits-page';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', '图片与资料来源');
  el.innerHTML = `<header class="cp-head"><h2>图片与资料来源</h2><button class="lb-close" aria-label="关闭">✕</button></header><div class="cp-body"></div>`;
  document.body.appendChild(el);
  el.querySelector('.lb-close').addEventListener('click', closeCredits);
  el.addEventListener('keydown', (e) => e.key === 'Escape' && closeCredits());
  window.addEventListener('popstate', () => {
    if (!el.hidden && location.hash !== '#credits') hide();
  });
}

function render(data, pois) {
  const imgCount = Object.values(data.pois).reduce((s, d) => s + d.images.length, 0);
  const groups = pois
    .filter((p) => data.pois[p.id]?.images.length)
    .map((p) => {
      const items = data.pois[p.id].images
        .map(
          (img, i) =>
            `<li><span class="n">${i + 1}</span><span>${link(img.src, img.by)} · ${img.licUrl ? link(img.licUrl, img.lic) : escapeHtml(img.lic)}</span></li>`,
        )
        .join('');
      return `<section class="cp-poi"><h4><img src="${thumbUrl(p.id)}" alt="" loading="lazy" decoding="async" />${escapeHtml(p.name)}</h4><ol>${items}</ol></section>`;
    })
    .join('');
  return `<section class="cp-intro">
      <h3>地图与数据</h3>
      <ul>
        <li>底图：高德地图（GCJ-02 坐标系）</li>
        <li>3D 建筑轮廓、景点坐标核对、地铁站与出入口：${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} 贡献者，ODbL 许可</li>
        <li>景点基础信息：${link('https://www.wikidata.org/', 'Wikidata')}（CC0）</li>
        <li>3D 立体字：${link('https://github.com/notofonts/noto-cjk', '思源黑体 Bold（Noto Sans SC）')}中景点名称用到的字形子集，© 2014-2021 Adobe，${link('https://openfontlicense.org/', 'SIL Open Font License 1.1')}，随站点自托管</li>
        <li>介绍文字依据 ${link('https://zh.wikipedia.org/', '维基百科')}、${link('https://en.wikivoyage.org/', 'Wikivoyage')}（CC BY-SA）整理改写，每个景点详情页列出了具体条目</li>
        <li>开放时间与票价来自 OpenStreetMap 与 Wikivoyage，查询于 ${escapeHtml(data.checked)}，可能已经调整，出行前请以官方信息为准</li>
      </ul>
    </section>
    <section class="cp-intro">
      <h3>景点图片（共 ${imgCount} 张）</h3>
      <p>全部来自 ${link('https://commons.wikimedia.org/', 'Wikimedia Commons')}，仅选用 CC0、公有领域、CC BY 与 CC BY-SA 许可的作品。图片经本站缩放并转换为 WebP 格式后自托管，未做其他修改；CC BY-SA 作品的缩放版本沿用原许可。点击作者名可查看原图页面。</p>
    </section>
    ${groups}`;
}

function hide() {
  el.hidden = true;
  document.body.classList.remove('cp-open');
}

export async function openCredits(pois, { push = true } = {}) {
  ensure();
  const body = el.querySelector('.cp-body');
  el.hidden = false;
  document.body.classList.add('cp-open');
  if (push && location.hash !== '#credits') {
    history.pushState({ credits: true }, '', '#credits');
    viaPush = true;
  } else viaPush = false;
  el.querySelector('.lb-close').focus({ preventScroll: true });
  body.scrollTop = 0;
  body.innerHTML = '<div class="sk sk-line"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div>';
  try {
    body.innerHTML = render(await loadDetails(), pois);
  } catch {
    body.innerHTML = '<div class="load-error">来源信息没有加载出来，请检查网络后重试。</div>';
  }
}

export function closeCredits() {
  if (!el || el.hidden) return;
  if (viaPush) {
    viaPush = false;
    history.back();
  } else {
    hide();
    history.replaceState(null, '', location.pathname + location.search);
  }
}

export const isCreditsOpen = () => !!el && !el.hidden;
