// 3D 竖排立体字的字形数据：只取景点立体字名称用到的字（当前 235 个），从思源黑体 Bold（Noto Sans SC，SIL OFL 1.1）
// 中提取轮廓，把曲线展平成折线并简化，区分外轮廓与内孔，写入 src/data/label-glyphs.json。
// 运行时再三角化并挤出成带倒角的立体字（src/engines/labels3d.js），不需要在浏览器里加载字体文件。
// 字体只在构建时使用：首次运行会把 NotoSansSC-Bold.otf 下载到 scripts/.cache/fonts/（已 gitignore）。
// 用法：node scripts/build-label-font.mjs（修改了景点名称或 pois.source.json 的 label 后运行，再 npm run build:pois）
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import opentype from 'opentype.js';

const FONT_URL = 'https://github.com/notofonts/noto-cjk/raw/main/Sans/SubsetOTF/SC/NotoSansSC-Bold.otf';
const FONT_FILE = new URL('./.cache/fonts/NotoSansSC-Bold.otf', import.meta.url);
const OUT = new URL('../src/data/label-glyphs.json', import.meta.url);
// 曲线展平与折线简化的容差（字体单位，1 em = 1000），立体字每个字通常只有十几到几十像素高
const FLAT_TOL = 4;
const SIMPLIFY_TOL = 3.5;

if (!existsSync(FONT_FILE)) {
  mkdirSync(new URL('./', FONT_FILE), { recursive: true });
  console.log('下载字体：', FONT_URL);
  const res = await fetch(FONT_URL);
  if (!res.ok) throw new Error(`字体下载失败：HTTP ${res.status}`);
  writeFileSync(FONT_FILE, Buffer.from(await res.arrayBuffer()));
}

const pois = JSON.parse(readFileSync(new URL('./pois.source.json', import.meta.url), 'utf8'));
export const labelOf = (p) => p.label || p.name.replace(/（.*$/, '');
const text = pois.map(labelOf).join('');
const chars = [...new Set(text)].sort();

const buf = readFileSync(FONT_FILE);
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const upm = font.unitsPerEm;
const k = 1000 / upm;

function flatten(commands) {
  const contours = [];
  let cur = null;
  let last = null;
  const push = (x, y) => {
    cur.push([x * k, -y * k]);
    last = [x, y];
  };
  for (const c of commands) {
    if (c.type === 'M') {
      cur = [];
      contours.push(cur);
      push(c.x, c.y);
    } else if (c.type === 'L') push(c.x, c.y);
    else if (c.type === 'Q') {
      const [x0, y0] = last;
      const d = Math.hypot(x0 - 2 * c.x1 + c.x, y0 - 2 * c.y1 + c.y) / 4;
      const n = Math.max(1, Math.ceil(Math.sqrt((d * k) / FLAT_TOL)));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const u = 1 - t;
        push(u * u * x0 + 2 * u * t * c.x1 + t * t * c.x, u * u * y0 + 2 * u * t * c.y1 + t * t * c.y);
      }
    } else if (c.type === 'C') {
      const [x0, y0] = last;
      const d = (Math.max(Math.hypot(x0 - 2 * c.x1 + c.x2, y0 - 2 * c.y1 + c.y2), Math.hypot(c.x1 - 2 * c.x2 + c.x, c.y1 - 2 * c.y2 + c.y)) * 3) / 4;
      const n = Math.max(1, Math.ceil(Math.sqrt((d * k) / FLAT_TOL)));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const u = 1 - t;
        push(
          u * u * u * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
        );
      }
    }
  }
  return contours;
}

// Ramer–Douglas–Peucker（闭合轮廓：先在最远的两点处切开）
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let best = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > best) {
        best = d;
        idx = i;
      }
    }
    if (best > eps) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyClosed(ring) {
  const pts = ring.slice();
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.01) pts.pop();
  if (pts.length < 4) return pts;
  let far = 0;
  let fd = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const a = rdp(pts.slice(0, far + 1), SIMPLIFY_TOL);
  const b = rdp([...pts.slice(far), pts[0]], SIMPLIFY_TOL);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)].map(([x, y]) => [Math.round(x), Math.round(y)]);
  return out.filter((p, i) => {
    const q = out[(i + out.length - 1) % out.length];
    return p[0] !== q[0] || p[1] !== q[1];
  });
}

const area = (r) => r.reduce((s, [x, y], i) => {
  const [x2, y2] = r[(i + 1) % r.length];
  return s + x * y2 - x2 * y;
}, 0) / 2;
function inside([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const glyphs = {};
let points = 0;
for (const ch of chars) {
  const g = font.charToGlyph(ch);
  if (!g || g.index === 0) throw new Error(`字体中缺少字符：${ch}`);
  const rings = flatten(g.getPath(0, 0, upm).commands)
    .map(simplifyClosed)
    .filter((r) => r.length >= 3 && Math.abs(area(r)) > 4);
  const info = rings.map((r) => ({ r, a: area(r) }));
  // 嵌套层数为偶数的是外轮廓，奇数的是内孔，内孔归到面积最小的直接外层
  for (const it of info) {
    const probe = it.r[0];
    it.parents = info.filter((o) => o !== it && Math.abs(o.a) > Math.abs(it.a) && inside(probe, o.r));
    it.depth = it.parents.length;
  }
  const polys = [];
  for (const it of info.filter((i) => i.depth % 2 === 0)) {
    if (it.a < 0) it.r.reverse();
    it.poly = [it.r];
    polys.push(it.poly);
  }
  for (const it of info.filter((i) => i.depth % 2 === 1)) {
    const parent = it.parents.filter((p) => p.depth === it.depth - 1).sort((a, b) => Math.abs(a.a) - Math.abs(b.a))[0];
    if (!parent?.poly) continue;
    if (it.a > 0) it.r.reverse();
    parent.poly.push(it.r);
  }
  const all = rings.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  points += all.length;
  glyphs[ch] = {
    a: Math.round(g.advanceWidth * k),
    b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    // 每个环：首点为绝对坐标，其余为与前一点的差值（数值更小，压缩率更高）
    p: polys.map((poly) => poly.map((ring) => ring.flatMap(([x, y], i) => (i ? [x - ring[i - 1][0], y - ring[i - 1][1]] : [x, y])))),
  };
}

const os2 = font.tables.os2;
const data = {
  font: 'Noto Sans SC Bold（思源黑体）字形子集的轮廓转换；© 2014-2021 Adobe (http://www.adobe.com/)；SIL Open Font License 1.1，见 src/data/label-glyphs.OFL.txt',
  em: 1000,
  // CJK 字身框：上下界（字体单位），竖排时按字身框居中
  box: [Math.round(os2.sTypoDescender * k), Math.round(os2.sTypoAscender * k)],
  glyphs,
};
writeFileSync(OUT, JSON.stringify(data));
const size = readFileSync(OUT).length;
console.log(`立体字字形：${chars.length} 个字，${points} 个轮廓点，${(size / 1024).toFixed(1)} KB → src/data/label-glyphs.json`);
