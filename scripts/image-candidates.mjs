// 从 Wikimedia Commons 收集景点图片候选（开发用，结果写入 scripts/.cache/images/candidates/）
// 只保留可自由使用的许可（CC0 / 公有领域 / CC BY / CC BY-SA），并按清晰度、横幅比例、年份、优质图片标记排序
// 用法：node scripts/image-candidates.mjs [id ...]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const UA = { 'User-Agent': 'ShanghaiTravelMapBuild/0.3 (https://shanghai-travel-map.vercel.app; image research script)' };
const MASTER = JSON.parse(readFileSync(new URL('./poi-research.json', import.meta.url), 'utf8'));
const OUT = new URL('./.cache/images/candidates/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(params) {
  for (let i = 0; i < 6; i++) {
    await sleep(350);
    try {
      const res = await fetch('https://commons.wikimedia.org/w/api.php?format=json&maxlag=5&' + new URLSearchParams(params), { headers: UA });
      return JSON.parse(await res.text());
    } catch {
      await sleep(3000 * (i + 1));
    }
  }
  return null;
}

const FREE = /^(cc0|public domain|pd\b|pd-|cc[- ]by(-sa)?[- ]\d)/i;
const BAD_TITLE = /\b(map|plan|logo|diagram|sign|signage|ticket|menu|poster|leaflet|scan|document|coat of arms|station|metro|line \d|train|bus|car\b|seal|stamp|coin|banknote)\b|地图|平面图|车站|站台/i;
const strip = (html) => (html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function filesIn(category, depth = 0, seen = new Set()) {
  if (seen.has(category) || seen.size > 6) return [];
  seen.add(category);
  const files = [];
  let cont = {};
  do {
    const r = await api({
      action: 'query',
      generator: 'categorymembers',
      gcmtitle: `Category:${category}`,
      gcmtype: 'file',
      gcmlimit: 100,
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: 1600,
      iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|Credit|AttributionRequired|DateTimeOriginal|DateTime|Categories|ImageDescription|GPSLatitude|GPSLongitude|Restrictions',
      ...cont,
    });
    for (const p of Object.values(r?.query?.pages || {})) if (p.imageinfo) files.push({ title: p.title, ii: p.imageinfo[0] });
    cont = r?.continue?.gcmcontinue ? { gcmcontinue: r.continue.gcmcontinue } : null;
  } while (cont && files.length < 300);
  if (depth < 1 && files.length < 40) {
    const sub = await api({ action: 'query', list: 'categorymembers', cmtitle: `Category:${category}`, cmtype: 'subcat', cmlimit: 20 });
    for (const s of sub?.query?.categorymembers || []) {
      const name = s.title.replace(/^Category:/, '');
      if (/maps|logos|signs|stations|interior of|videos|audio|drawings|historical images|people/i.test(name)) continue;
      files.push(...(await filesIn(name, depth + 1, seen)));
      if (files.length > 200) break;
    }
  }
  return files;
}

function score(f) {
  const ii = f.ii;
  const m = ii.extmetadata || {};
  const lic = m.LicenseShortName?.value || '';
  if (!FREE.test(lic)) return null;
  if (!/image\/(jpeg|png)/.test(ii.mime)) return null;
  const w = ii.width;
  const h = ii.height;
  const ar = w / h;
  if (w < 1000 || h < 600 || ar < 1.15 || ar > 2.3) return null;
  if (BAD_TITLE.test(f.title)) return null;
  if (/personality|trademark/i.test(m.Restrictions?.value || '')) return null;
  const cats = m.Categories?.value || '';
  const year = parseInt(((m.DateTimeOriginal?.value || m.DateTime?.value || '').match(/(19|20)\d\d/) || [])[0] || '0', 10);
  let s = 0;
  if (/Quality images|Featured pictures|Valued images/i.test(cats)) s += 3;
  if (year >= 2016) s += 1.5;
  else if (year >= 2010) s += 0.8;
  else if (year && year < 2000) s -= 2.5;
  if (ar >= 1.3 && ar <= 1.8) s += 1;
  s += Math.min(1.5, Math.log2(w / 1000));
  return {
    title: f.title,
    page: ii.descriptionurl,
    thumb: ii.thumburl,
    width: w,
    height: h,
    year: year || null,
    license: lic,
    licenseUrl: m.LicenseUrl?.value || null,
    artist: strip(m.Artist?.value) || null,
    credit: strip(m.Credit?.value).slice(0, 160) || null,
    description: strip(m.ImageDescription?.value).slice(0, 200) || null,
    gps: m.GPSLatitude ? [+m.GPSLatitude.value, +m.GPSLongitude.value] : null,
    score: +s.toFixed(2),
  };
}

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(MASTER);
for (const id of ids) {
  const file = new URL(`${id}.json`, OUT);
  if (existsSync(file) && process.argv.slice(2).length === 0) continue;
  const research = JSON.parse(readFileSync(new URL(`./.cache/research/${id}.json`, import.meta.url), 'utf8'));
  const category = MASTER[id][3] || research.commons;
  if (!category) {
    console.log(id.padEnd(18), 'no commons category');
    continue;
  }
  const files = await filesIn(category);
  const uniq = new Map(files.map((f) => [f.title, f]));
  const ranked = [...uniq.values()].map(score).filter(Boolean).sort((a, b) => b.score - a.score);
  writeFileSync(file, JSON.stringify({ id, category, total: uniq.size, candidates: ranked.slice(0, 12) }, null, 1));
  console.log(id.padEnd(18), category.slice(0, 34).padEnd(34), `files ${uniq.size} usable ${ranked.length}`);
}
