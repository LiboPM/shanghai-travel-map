// 景点资料采集（开发用，结果写入 scripts/.cache/research/，不随站点发布）
// 来源：Wikidata（坐标、地址、官网、Commons 分类）、维基百科（中/英文正文摘录）、
//       OpenStreetMap Nominatim（坐标、地址、开放时间标签）、Wikivoyage（开放时间、门票、交通，含最后编辑日期）
// 用法：node scripts/research-pois.mjs            # 全部
//       node scripts/research-pois.mjs bund pearl # 指定景点
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const UA = { 'User-Agent': 'ShanghaiTravelMapBuild/0.3 (https://shanghai-travel-map.vercel.app; data research script)' };
const MASTER = JSON.parse(readFileSync(new URL('./poi-research.json', import.meta.url), 'utf8'));
const OUT = new URL('./.cache/research/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, gap = 500) {
  for (let i = 0; i < 6; i++) {
    await sleep(gap);
    try {
      const res = await fetch(url, { headers: UA });
      const text = await res.text();
      return JSON.parse(text);
    } catch {
      await sleep(2500 * (i + 1));
    }
  }
  return null;
}
const wiki = (host, params) => getJson(`https://${host}/w/api.php?format=json&maxlag=5&` + new URLSearchParams(params));

async function wikidata(qid) {
  const r = await wiki('www.wikidata.org', { action: 'wbgetentities', ids: qid, props: 'labels|descriptions|claims|sitelinks', languages: 'zh-hans|zh-cn|zh|en' });
  const e = r?.entities?.[qid];
  if (!e) return null;
  const v = (p) => e.claims?.[p]?.[0]?.mainsnak?.datavalue?.value;
  const c = v('P625');
  return {
    qid,
    label: e.labels?.['zh-hans']?.value || e.labels?.zh?.value || e.labels?.en?.value,
    desc: (e.descriptions?.['zh-hans'] || e.descriptions?.zh || e.descriptions?.en)?.value,
    lat: c?.latitude,
    lng: c?.longitude,
    commons: v('P373') || null,
    address: v('P6375')?.text || null,
    website: v('P856') || null,
    inception: v('P571')?.time || null,
    zhwiki: e.sitelinks?.zhwiki?.title || null,
    enwiki: e.sitelinks?.enwiki?.title || null,
  };
}

async function extract(host, title, chars) {
  if (!title) return null;
  const r = await wiki(host, { action: 'query', prop: 'extracts', explaintext: 1, exsectionformat: 'plain', exchars: chars, titles: title, redirects: 1, variant: 'zh-cn' });
  const page = Object.values(r?.query?.pages || {})[0];
  return page?.extract ? { title: page.title, text: page.extract } : null;
}

async function zhSearch(name) {
  const r = await wiki('zh.wikipedia.org', { action: 'query', list: 'search', srsearch: `${name} 上海`, srlimit: 3 });
  return (r?.query?.search || []).map((s) => s.title);
}

async function nominatim(name) {
  const params = new URLSearchParams({
    q: `${name.replace(/（.*?）/g, '')}, 上海`,
    format: 'jsonv2',
    addressdetails: 1,
    extratags: 1,
    namedetails: 1,
    limit: 3,
    'accept-language': 'zh-CN',
    countrycodes: 'cn',
    viewbox: '120.85,31.9,122.0,30.65',
    bounded: 1,
  });
  const r = await getJson(`https://nominatim.openstreetmap.org/search?${params}`, 1100);
  return (r || []).map((x) => ({
    osm: `${x.osm_type}/${x.osm_id}`,
    name: x.name,
    type: `${x.category}/${x.type}`,
    lat: +x.lat,
    lng: +x.lon,
    address: x.address,
    tags: x.extratags,
  }));
}

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(MASTER);
for (const id of ids) {
  const file = new URL(`${id}.json`, OUT);
  if (existsSync(file) && process.argv.slice(2).length === 0) continue;
  const [name, cat, qid, commonsCat] = MASTER[id];
  const wd = qid ? await wikidata(qid) : null;
  let zhTitle = wd?.zhwiki;
  if (!zhTitle) {
    const hits = await zhSearch(name.replace(/（.*?）/g, ''));
    zhTitle = hits.find((t) => t.includes(name.replace(/（.*?）|美食街|休闲街|古镇|纪念馆/g, '').slice(0, 3))) || null;
  }
  const zh = await extract('zh.wikipedia.org', zhTitle, 3200);
  const en = await extract('en.wikipedia.org', wd?.enwiki, 2500);
  const osm = await nominatim(name);
  const rec = { id, name, cat, qid, commons: wd?.commons || commonsCat || null, wd, zh, en, osm };
  writeFileSync(file, JSON.stringify(rec, null, 1));
  console.log(
    id.padEnd(18),
    (wd?.lat ? `wd ${wd.lat.toFixed(4)},${wd.lng.toFixed(4)}` : 'wd -').padEnd(22),
    (osm[0] ? `osm ${osm[0].lat.toFixed(4)},${osm[0].lng.toFixed(4)} ${osm[0].type} ${osm[0].name}` : 'osm -').slice(0, 60).padEnd(60),
    `zh:${zh ? zh.text.length : 0} en:${en ? en.text.length : 0}`,
  );
}
