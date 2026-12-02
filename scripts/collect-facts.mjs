// 为每个景点汇总撰写详情所需的资料（开发用，结果写入 scripts/.cache/facts/{id}.json，不进入网站）：
//   维基百科中英文正文、Wikidata 地址、OSM 标签（开放时间/收费/地址）、Wikivoyage 条目（含更新日期）、所属区、地铁信息
// 依赖 research-pois.mjs 生成的 scripts/.cache/research/{id}.json 与 build-transit.mjs 生成的 scripts/transit.json
// 用法：node scripts/collect-facts.mjs [id ...]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const UA = { 'User-Agent': 'ShanghaiTravelMapBuild/0.3 (https://shanghai-travel-map.vercel.app; data research script)' };
const CACHE = new URL('./.cache/', import.meta.url);
const OUT = new URL('./.cache/facts/', import.meta.url);
const WIKI = new URL('./.cache/wiki/', import.meta.url);
mkdirSync(OUT, { recursive: true });
mkdirSync(WIKI, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const POIS = JSON.parse(readFileSync(new URL('./pois.source.json', import.meta.url), 'utf8'));
const TRANSIT = JSON.parse(readFileSync(new URL('./transit.json', import.meta.url), 'utf8')).pois;
const LISTINGS = JSON.parse(readFileSync(new URL('wikivoyage-listings.json', CACHE), 'utf8'));
const MASTER = JSON.parse(readFileSync(new URL('./poi-research.json', import.meta.url), 'utf8'));
const only = process.argv.slice(2);

const dist = (aLat, aLng, bLat, bLng) => Math.hypot((bLng - aLng) * Math.cos(((aLat + bLat) / 2) * (Math.PI / 180)) * 111320, (bLat - aLat) * 110540);

async function wikiText(lang, title) {
  if (!title) return null;
  const file = new URL(`${lang}-${encodeURIComponent(title)}.json`, WIKI);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let i = 0; i < 5; i++) {
    await sleep(500 + i * 2000);
    try {
      const p = { action: 'query', format: 'json', prop: 'extracts|info', inprop: 'url', explaintext: 1, exsectionformat: 'plain', redirects: 1, titles: title };
      if (lang === 'zh') p.variant = 'zh-cn';
      const r = await (await fetch(`https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams(p), { headers: UA })).json();
      const page = Object.values(r.query.pages)[0];
      const text = (page.extract || '')
        .replace(/\n{2,}/g, '\n')
        .replace(/\n(参见|参考文献|外部链接|参考资料|注释|延伸阅读|See also|References|External links|Further reading|Notes)\n[\s\S]*$/, '')
        .trim();
      const out = { title: page.title, url: page.fullurl, text: text.slice(0, 9000) };
      writeFileSync(file, JSON.stringify(out));
      return out;
    } catch {}
  }
  return null;
}

async function districts() {
  const file = new URL('districts.json', CACHE);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const q = '[out:json][timeout:180];' + POIS.map((p) => `make m name="${p.id}";out;is_in(${p.lat},${p.lng})->.a;rel(pivot.a)["admin_level"="6"];out tags;`).join('');
  for (let i = 0; i < 5; i++) {
    const res = await fetch('https://maps.mail.ru/osm/tools/overpass/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA['User-Agent'] } });
    if (res.ok) {
      const els = (await res.json()).elements;
      const out = {};
      let cur = null;
      for (const e of els) {
        if (e.type === 'm') cur = e.tags.name;
        else if (cur && !out[cur]) out[cur] = e.tags['name:zh'] || e.tags.name;
      }
      writeFileSync(file, JSON.stringify(out, null, 1));
      return out;
    }
    await sleep(6000 * (i + 1));
  }
  throw new Error('is_in 查询失败');
}

const DISTRICTS = await districts();
for (const p of POIS) {
  if (only.length && !only.includes(p.id)) continue;
  const r = JSON.parse(readFileSync(new URL(`research/${p.id}.json`, CACHE), 'utf8'));
  const qid = MASTER[p.id]?.[2] || r.qid;
  const osm = (r.osm || []).find((o) => o.tags?.wikidata === qid) || (r.osm || []).find((o) => o.name === p.name && !/bus_stop|railway|highway\/(?!pedestrian)/.test(o.type) && dist(p.lat, p.lng, o.lat, o.lng) < 600);
  const bare = p.name.replace(/（.*?）|\(.*?\)/g, '');
  const listings = LISTINGS.filter((l) => {
    if (qid && l.wikidata === qid) return true;
    if (l.alt && l.alt.includes(bare)) return true;
    return l.lat && dist(p.lat, p.lng, +l.lat, +l.long) < 120 && l.type !== 'sleep' && l.type !== 'eat';
  }).map(({ page, type, name, alt, address, directions, hours, price, lastedit, content, url }) => ({ page, type, name, alt, address, directions, hours, price, lastedit: lastedit || null, content, url }));
  const zh = await wikiText('zh', r.wd?.zhwiki || r.zh?.title);
  const en = await wikiText('en', r.wd?.enwiki || r.en?.title);
  const facts = {
    id: p.id,
    name: p.name,
    cat: p.cat,
    lat: p.lat,
    lng: p.lng,
    district: DISTRICTS[p.id] || null,
    wikidata: qid ? { qid, address: r.wd?.address || null, website: r.wd?.website || null, inception: r.wd?.inception || null, desc: r.wd?.desc || null } : null,
    osm: osm ? { id: osm.osm, type: osm.type, address: osm.address, tags: Object.fromEntries(Object.entries(osm.tags || {}).filter(([k]) => /^(addr:|opening_hours|fee|charge|check_date|website|start_date|heritage|operator|name:en|description|wikipedia)/.test(k))) } : null,
    wikivoyage: listings,
    transit: TRANSIT[p.id],
    zhwiki: zh,
    enwiki: en,
  };
  writeFileSync(new URL(`${p.id}.json`, OUT), JSON.stringify(facts, null, 1));
  console.log(p.id.padEnd(18), facts.district || '?', 'zh', zh?.text.length || 0, 'en', en?.text.length || 0, 'wv', listings.length, osm ? 'osm' : '');
}
