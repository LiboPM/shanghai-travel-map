// 下载 scripts/images.source.json 中挑选的 Wikimedia Commons 图片，转成自托管的 WebP，并生成署名清单
// 产物：public/img/poi/{id}-{n}-960.webp / -480.webp、{id}-thumb.webp（列表缩略图）、
//       scripts/images.json（图片尺寸与署名，由 build-pois.mjs 合并进详情数据）、docs/credits.md（图片来源与许可清单）
// 依赖：sharp（devDependency）。原图缓存在 scripts/.cache/images/src/（已 gitignore）
// 用法：node scripts/build-images.mjs [--force]
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const ROOT = new URL('../', import.meta.url);
const SOURCE = JSON.parse(readFileSync(new URL('scripts/images.source.json', ROOT), 'utf8'));
const POIS = JSON.parse(readFileSync(new URL('scripts/pois.source.json', ROOT), 'utf8'));
const OUT_DIR = new URL('public/img/poi/', ROOT);
const CACHE = new URL('scripts/.cache/images/src/', ROOT);
const META_CACHE = new URL('scripts/.cache/images/meta.json', ROOT);
const FORCE = process.argv.includes('--force');
const UA = { 'User-Agent': 'ShanghaiTravelMapBuild/0.3 (https://shanghai-travel-map.vercel.app; image build script)' };
const FREE = /^(cc0|public domain|pd\b|pd-|cc[- ]by(-sa)?[- ]\d)/i;
const LIMITS = { 960: 150 * 1024, 480: 48 * 1024, thumb: 12 * 1024 };

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(CACHE, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (html) =>
  (html || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

async function getJson(url) {
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(url, { headers: UA });
      if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      await sleep(2000 * (i + 1));
    }
  }
  throw new Error('failed: ' + url);
}

async function fetchMeta(titles) {
  const cache = existsSync(META_CACHE) ? JSON.parse(readFileSync(META_CACHE, 'utf8')) : {};
  const todo = titles.filter((t) => !cache[t] || FORCE);
  for (let i = 0; i < todo.length; i += 40) {
    const batch = todo.slice(i, i + 40);
    const r = await getJson(
      'https://commons.wikimedia.org/w/api.php?format=json&' +
        new URLSearchParams({
          action: 'query',
          titles: batch.join('|'),
          prop: 'imageinfo',
          iiprop: 'url|size|mime|extmetadata',
          iiurlwidth: 1280,
          iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|Credit|AttributionRequired|UsageTerms|DateTimeOriginal',
        }),
    );
    const norm = Object.fromEntries((r.query.normalized || []).map((n) => [n.to, n.from]));
    for (const p of Object.values(r.query.pages)) {
      const title = norm[p.title] || p.title;
      if (!p.imageinfo) throw new Error('missing on Commons: ' + title);
      const ii = p.imageinfo[0];
      const m = ii.extmetadata || {};
      cache[title] = {
        page: ii.descriptionurl,
        original: ii.url,
        thumb: ii.thumburl,
        width: ii.width,
        height: ii.height,
        license: strip(m.LicenseShortName?.value),
        licenseUrl: m.LicenseUrl?.value || null,
        artist: strip(m.Artist?.value) || null,
        credit: strip(m.Credit?.value) || null,
        date: strip(m.DateTimeOriginal?.value).slice(0, 10) || null,
      };
    }
    await sleep(400);
  }
  writeFileSync(META_CACHE, JSON.stringify(cache, null, 1));
  return cache;
}

async function download(meta, file) {
  if (existsSync(file) && statSync(file).size > 10000) return;
  const url = meta.width > 1280 && meta.thumb ? meta.thumb : meta.original;
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(url, { headers: UA });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      return;
    } catch (e) {
      await sleep(3000 * (i + 1));
    }
  }
  throw new Error('download failed: ' + url);
}

// sharp 会按内嵌 ICC 配置文件（Display P3、Adobe RGB、XYB 等）转换到 sRGB，避免偏色
async function encode(src, out, widths, limit, startQ, square = false) {
  // 枝叶密集的照片即使压低质量也可能超出体积上限，此时依次改用更小的宽度
  let buf;
  for (const w of widths) {
    for (let q = startQ; q >= 38; q -= 6) {
      const img = sharp(src).rotate();
      const sized = square ? img.resize(w, w, { fit: 'cover', position: sharp.strategy.attention }) : img.resize({ width: w, withoutEnlargement: true });
      buf = await sized.webp({ quality: q, effort: 6, smartSubsample: true }).toBuffer();
      if (buf.length <= limit) return writeFileSync(out, buf);
    }
  }
  writeFileSync(out, buf);
}

const allTitles = [...new Set(Object.values(SOURCE).flat())];
const meta = await fetchMeta(allTitles);
const names = Object.fromEntries(POIS.map((p) => [p.id, p.name]));
const manifest = {};
const expected = new Set();
let n = 0;

const jobs = [];
for (const [id, titles] of Object.entries(SOURCE)) {
  manifest[id] = [];
  titles.forEach((title, i) => {
    const m = meta[title];
    if (!FREE.test(m.license)) throw new Error(`non-free license for ${title}: ${m.license}`);
    const key = `${id}-${i}`;
    manifest[id].push({ key, title, m });
    jobs.push({ id, i, title, m, key });
  });
}

async function runJob(job) {
  const src = new URL(createHash('sha1').update(job.title).digest('hex').slice(0, 16) + '.img', CACHE);
  await download(job.m, src);
  const srcPath = src.pathname;
  const o960 = new URL(`${job.key}-960.webp`, OUT_DIR).pathname;
  const o480 = new URL(`${job.key}-480.webp`, OUT_DIR).pathname;
  expected.add(`${job.key}-960.webp`).add(`${job.key}-480.webp`);
  if (FORCE || !existsSync(o960)) await encode(srcPath, o960, [960, 840, 720], LIMITS[960], 74);
  if (FORCE || !existsSync(o480)) await encode(srcPath, o480, [480, 400], LIMITS[480], 72);
  if (job.i === 0) {
    const ot = new URL(`${job.id}-thumb.webp`, OUT_DIR).pathname;
    expected.add(`${job.id}-thumb.webp`);
    if (FORCE || !existsSync(ot)) await encode(srcPath, ot, [160], LIMITS.thumb, 70, true);
  }
  const { width: w, height: h } = await sharp(o960).metadata();
  job.size = statSync(o960).size + statSync(o480).size;
  job.dim = { w, h };
  n++;
  if (n % 20 === 0) console.log(`  ${n}/${jobs.length}`);
}

const queue = [...jobs];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const job = queue.shift();
      await sleep(150);
      await runJob(job);
    }
  }),
);

for (const f of readdirSync(OUT_DIR)) if (!expected.has(f)) unlinkSync(new URL(f, OUT_DIR));

const author = (m) => (m.artist || m.credit || '佚名').replace(/\s*\(talk\)\s*/i, '').slice(0, 80);
const data = {};
for (const [id, items] of Object.entries(manifest)) {
  data[id] = items.map(({ key, title }) => {
    const job = jobs.find((j) => j.key === key);
    const m = job.m;
    return {
      f: key,
      w: job.dim.w,
      h: job.dim.h,
      by: author(m),
      lic: m.license,
      licUrl: m.licenseUrl,
      src: m.page,
    };
  });
}
writeFileSync(new URL('scripts/images.json', ROOT), JSON.stringify(data) + '\n');

const lines = [
  '# 图片来源与许可',
  '',
  '本站景点图片均来自 [Wikimedia Commons](https://commons.wikimedia.org/)，仅选用 CC0、公有领域、CC BY、CC BY-SA 许可的作品。',
  '图片已由本项目缩放并转换为 WebP 格式后自托管（`public/img/poi/`），未做其他修改。按各许可要求注明作者、许可与原始出处如下。',
  'CC BY-SA 作品的缩放版本同样以原许可（相同方式共享）提供。',
  '',
  '> 本文件由 `scripts/build-images.mjs` 自动生成，请勿手工修改。',
  '',
  '| 景点 | 图片 | 作者 | 许可 |',
  '| --- | --- | --- | --- |',
];
for (const [id, items] of Object.entries(manifest)) {
  for (const { key, title, m } of items) {
    const lic = m.licenseUrl ? `[${m.license}](${m.licenseUrl})` : m.license;
    lines.push(`| ${names[id] || id} | [${title.replace(/^File:/, '').replace(/\|/g, '\\|')}](${m.page}) | ${author(m).replace(/\|/g, '\\|')} | ${lic} |`);
  }
}
mkdirSync(new URL('docs/', ROOT), { recursive: true });
writeFileSync(new URL('docs/credits.md', ROOT), lines.join('\n') + '\n');

const total = jobs.reduce((s, j) => s + j.size, 0) + [...expected].filter((f) => f.endsWith('-thumb.webp')).reduce((s, f) => s + statSync(new URL(f, OUT_DIR)).size, 0);
const max960 = Math.max(...jobs.map((j) => statSync(new URL(`${j.key}-960.webp`, OUT_DIR)).size));
console.log(`images: ${jobs.length} photos for ${Object.keys(manifest).length} POIs, ${expected.size} files, ${(total / 1048576).toFixed(1)} MB total, largest 960w ${(max960 / 1024).toFixed(0)} KB`);
