// 校验 scripts/content/{id}.json（景点详情文案）的结构与事实来源：
// 文案中出现的两位及以上数字（年份、高度、票价、时间等）必须能在该景点的资料包（scripts/.cache/facts/{id}.json）里找到
// 用法：node scripts/check-content.mjs [id ...]   （无参数时检查全部，存在问题时退出码为 1）
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const CONTENT = new URL('./content/', import.meta.url);
const FACTS = new URL('./.cache/facts/', import.meta.url);
const POIS = JSON.parse(readFileSync(new URL('./pois.source.json', import.meta.url), 'utf8'));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : POIS.map((p) => p.id);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const len = (s) => [...(s || '')].length;
let bad = 0;
let skippedFacts = 0;

for (const id of ids) {
  const file = new URL(`${id}.json`, CONTENT);
  const problems = [];
  if (!existsSync(file)) {
    console.log(`✗ ${id}: 缺少 scripts/content/${id}.json`);
    bad++;
    continue;
  }
  let c;
  try {
    c = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    console.log(`✗ ${id}: JSON 解析失败 ${e.message}`);
    bad++;
    continue;
  }
  const hasFacts = existsSync(new URL(`${id}.json`, FACTS));
  if (!hasFacts) skippedFacts++;
  const corpus = hasFacts ? readFileSync(new URL(`${id}.json`, FACTS), 'utf8').replace(/,(?=\d{3}\b)/g, '') : '';

  if (c.id !== id) problems.push('id 不一致');
  if (!isStr(c.desc) || len(c.desc) > 60) problems.push(`desc 需为 1 句、≤60 字（当前 ${len(c.desc)}）`);
  if (!Array.isArray(c.intro) || c.intro.length < 2 || c.intro.length > 4 || !c.intro.every(isStr)) problems.push('intro 需为 2–4 段文字');
  const introLen = (c.intro || []).reduce((s, p) => s + len(p), 0);
  if (introLen < 180 || introLen > 900) problems.push(`intro 总字数应在 180–900 之间（当前 ${introLen}）`);
  if (!Array.isArray(c.tips) || c.tips.length < 2 || c.tips.length > 5 || !c.tips.every(isStr)) problems.push('tips 需为 2–5 条');
  if (!isStr(c.duration)) problems.push('缺少 duration');
  if (!isStr(c.bestTime)) problems.push('缺少 bestTime');
  if (!c.address || !isStr(c.address.text) || !isStr(c.address.source)) problems.push('address 需含 text 与 source');
  for (const k of ['hours', 'price']) {
    const v = c[k];
    if (v === null) continue;
    if (!v || !isStr(v.text) || !isStr(v.source)) {
      problems.push(`${k} 需为 null 或含 text、source 的对象`);
      continue;
    }
    if (v.sourceDate != null && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(v.sourceDate)) problems.push(`${k}.sourceDate 格式应为 YYYY 或 YYYY-MM 或 YYYY-MM-DD`);
  }
  if (!Array.isArray(c.aliases)) problems.push('aliases 需为数组（可为空）');
  if (!Array.isArray(c.sources) || !c.sources.every((s) => isStr(s.label) && isStr(s.url))) problems.push('sources 需为 [{label,url}]');

  // 资料里 12 小时制的时间（如 10PM）可以写成 24 小时制（22:00）
  const lowCorpus = corpus.toLowerCase().replace(/\s+/g, '');
  const timeOk = (h, m) => {
    const H = +h;
    const h12 = H % 12 || 12;
    const ampm = H < 12 ? 'am' : 'pm';
    return [`${H}:${m}`, `${String(H).padStart(2, '0')}:${m}`, `${h12}:${m}${ampm}`, ...(m === '00' ? [`${h12}${ampm}`] : [])].some((t) => lowCorpus.includes(t));
  };
  const stripTimes = (s) => String(s || '').replace(/(\d{1,2}):(\d{2})/g, (all, h, m) => (timeOk(h, m) ? ' ' : all));
  const fields = { desc: c.desc, intro: (c.intro || []).join('\n'), tips: (c.tips || []).join('\n'), bestTime: c.bestTime, address: c.address?.text, hours: stripTimes(c.hours?.text), price: c.price?.text };
  for (const [k, text] of hasFacts ? Object.entries(fields) : []) {
    for (const n of String(text || '').replace(/(\d),(\d{3})/g, '$1$2').match(/\d+(?:\.\d+)?/g) || []) {
      if (n.length < 2) continue;
      if (!corpus.includes(n)) problems.push(`${k} 中的数字 ${n} 在资料包中找不到`);
    }
  }
  if (/[¥￥]|\d\s*元/.test(fields.tips + fields.intro + fields.bestTime)) problems.push('票价等易变信息只放在 price 字段里');

  if (problems.length) {
    bad++;
    console.log(`✗ ${id}: ${[...new Set(problems)].join('；')}`);
  } else console.log(`✓ ${id}`);
}
const missing = readdirSync(CONTENT).filter((f) => f.endsWith('.json') && !POIS.some((p) => `${p.id}.json` === f));
if (missing.length) console.log('多余的文件：', missing.join(' '));
if (skippedFacts) console.log(`有 ${skippedFacts} 个景点缺少资料包，只检查了结构、未核对数字；先运行 node scripts/collect-facts.mjs 生成资料包`);
process.exit(bad ? 1 : 0);
