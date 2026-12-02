// 抓取英文 Wikivoyage 上海相关页面中的景点条目（see/do/buy/eat/drink/sleep 模板），含开放时间、票价与更新日期
// 结果写入 scripts/.cache/wikivoyage-listings.json，供 collect-facts.mjs 使用（开发用，不进入网站）
// 用法：node scripts/fetch-wikivoyage.mjs
import { writeFileSync } from 'node:fs';
const UA = { 'User-Agent': 'ShanghaiTravelMapBuild/0.3 (https://shanghai-travel-map.vercel.app; data research script)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (host, p) => { for (let i = 0; i < 5; i++) { await sleep(400); try { return await (await fetch(`https://${host}/w/api.php?format=json&` + new URLSearchParams(p), { headers: UA })).json(); } catch { await sleep(3000); } } };
const all = await api('en.wikivoyage.org', { action: 'query', list: 'allpages', apprefix: 'Shanghai/', aplimit: 100 });
const pages = (all.query.allpages || []).map((p) => p.title).concat(['Shanghai', 'Zhujiajiao', 'Qibao', 'Fengjing', 'Songjiang', 'Jiading', 'Nanxiang', 'Shanghai Disney Resort', 'Sheshan', 'Xinchang', 'Chongming']);
console.log('pages:', pages.join(' | '));
function splitTop(s) { const out = []; let depth = 0, cur = ''; for (let i = 0; i < s.length; i++) { const c = s[i], n = s[i + 1]; if ((c === '{' && n === '{') || (c === '[' && n === '[')) { depth++; cur += c + n; i++; continue; } if ((c === '}' && n === '}') || (c === ']' && n === ']')) { depth--; cur += c + n; i++; continue; } if (c === '|' && depth === 0) { out.push(cur); cur = ''; continue; } cur += c; } out.push(cur); return out; }
const listings = [];
for (const title of pages) {
  const r = await api('en.wikivoyage.org', { action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: title });
  const page = Object.values(r?.query?.pages || {})[0];
  const text = page?.revisions?.[0]?.slots?.main?.['*'];
  if (!text) { console.log('missing', title); continue; }
  const re = /\{\{\s*(see|do|buy|eat|drink|sleep|listing|go)\s*\|/gi;
  let m;
  while ((m = re.exec(text))) {
    let depth = 0, i = m.index;
    for (; i < text.length; i++) { if (text[i] === '{' && text[i + 1] === '{') { depth++; i++; } else if (text[i] === '}' && text[i + 1] === '}') { depth--; i++; if (depth === 0) break; } }
    const body = text.slice(m.index + 2, i - 1);
    const parts = splitTop(body);
    const rec = { page: title, type: parts[0].trim().toLowerCase() };
    for (const p of parts.slice(1)) { const k = p.indexOf('='); if (k > 0) rec[p.slice(0, k).trim()] = p.slice(k + 1).trim(); }
    if (rec.name) listings.push(rec);
  }
}
writeFileSync('scripts/.cache/wikivoyage-listings.json', JSON.stringify(listings, null, 1));
console.log('listings', listings.length, 'with wikidata', listings.filter((l) => l.wikidata).length, 'with hours', listings.filter((l) => l.hours).length);
