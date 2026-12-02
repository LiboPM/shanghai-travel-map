// 为资料偏少的景点补充维基百科中提到该名称的段落（前后各约 350 字），写入 scripts/.cache/facts/{id}.json 的 extra 字段
// 这些段落来自全文搜索，可能与景点无关，撰写文案时只采用明确讲本景点的内容。用法：node scripts/extra-context.mjs（先运行 collect-facts.mjs）
import { readFileSync, writeFileSync } from 'node:fs';
const UA = { 'User-Agent': 'ShanghaiTravelMapBuild/0.3 (https://shanghai-travel-map.vercel.app; data research script)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TERMS = {
  anfu: ['安福路'], 'yunnan-rd': ['云南南路'], 'wujiang-rd': ['吴江路'], shiliupu: ['十六铺'], 'north-bund': ['北外滩'], 'museum-pudong': ['浦东美术馆'],
  'post-museum': ['邮政博物馆', '邮政大楼'], 'west-bund-museum': ['西岸美术馆'], 'glass-museum': ['玻璃博物馆'], 'expo-museum': ['世博会博物馆'], 'shanyin-rd': ['山阴路'],
  bugaoli: ['步高里'], 'shouning-rd': ['寿宁路'], chenshan: ['辰山植物园'], gucun: ['顾村公园'], 'lujiazui-green': ['陆家嘴中心绿地', '陆家嘴绿地'], 'yongkang-rd': ['永康路'],
  'global-harbor': ['环球港'], 'tianai-rd': ['甜爱路'], xinchang: ['新场古镇', '新场镇'],
};
async function api(lang, p) {
  for (let i = 0; i < 5; i++) {
    await sleep(500 + i * 2000);
    try { return await (await fetch(`https://${lang}.wikipedia.org/w/api.php?format=json&` + new URLSearchParams(p), { headers: UA })).json(); } catch {}
  }
  return null;
}
for (const [id, terms] of Object.entries(TERMS)) {
  const file = `scripts/.cache/facts/${id}.json`;
  const facts = JSON.parse(readFileSync(file, 'utf8'));
  const own = facts.zhwiki?.title;
  const extra = [];
  for (const term of terms) {
    const s = await api('zh', { action: 'query', list: 'search', srsearch: `"${term}"`, srlimit: 8, srnamespace: 0 });
    for (const hit of s?.query?.search || []) {
      if (hit.title === own || extra.some((e) => e.title === hit.title) || extra.length >= 5) continue;
      const r = await api('zh', { action: 'query', prop: 'extracts|info', inprop: 'url', explaintext: 1, variant: 'zh-cn', titles: hit.title, redirects: 1 });
      const page = r && Object.values(r.query.pages)[0];
      const text = page?.extract || '';
      const parts = [];
      let at = text.indexOf(term);
      while (at >= 0 && parts.length < 3) {
        parts.push(text.slice(Math.max(0, at - 350), at + 350).replace(/\n+/g, ' '));
        at = text.indexOf(term, at + 350);
      }
      if (parts.length) extra.push({ title: page.title, url: page.fullurl, excerpt: parts.join(' …… ') });
    }
  }
  facts.extra = extra;
  writeFileSync(file, JSON.stringify(facts, null, 1));
  console.log(id.padEnd(16), extra.map((e) => e.title).join(' | '));
}
