// 冒烟测试：先 npm run build && npm run preview，再运行 node scripts/smoke-test.mjs
// 覆盖：开场/跳过/同会话不重播、搜索、分类、定位、主题、重播开场、深链接、2D 兜底与游览
import { chromium } from 'playwright';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5192/';
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [];
const check = (name, ok, extra = '') => {
  const line = `${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`;
  results.push(line);
  console.log(line);
};
async function newPage(url) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, geolocation: { latitude: 31.2365, longitude: 121.4855 }, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto(url);
  return page;
}
// 1. 开场 + 跳过
let p = await newPage(BASE + '?engine=gl&fx=high');
const introOn = await p.waitForFunction(() => document.body.classList.contains('is-intro'), null, { timeout: 15000 }).then(() => true, () => false);
check('intro auto-plays on first visit', introOn, await p.evaluate(() => document.body.className));
await p.waitForTimeout(1500);
if (introOn) await p.click('#btn-skip', { timeout: 10000 });
await p.waitForTimeout(2500);
const after = await p.evaluate(() => ({ intro: document.body.classList.contains('is-intro'), z: window.__engine?.map?.getZoom?.() ?? null, played: sessionStorage.getItem('intro-played') }));
check('skip ends intro', !after.intro, JSON.stringify(after));
await p.reload();
await p.waitForTimeout(4000);
check('intro not replayed in same session', !(await p.evaluate(() => document.body.classList.contains('is-intro'))));
// 2. 搜索
await p.fill('#q', '豫园');
await p.press('#q', 'Enter');
await p.waitForTimeout(1500);
check('search selects single result', (await p.textContent('.detail h2').catch(() => '')) === '豫园');
check('hash updated', (await p.evaluate(() => location.hash)) === '#p=yuyuan');
// 3. 分类
await p.click('#q-clear');
await p.waitForTimeout(800);
await p.click('[data-cat=museum]');
await p.waitForTimeout(1500);
check('category filter count', (await p.textContent('#count')) === '7');
await p.click('[data-cat=all]');
await p.waitForTimeout(800);
check('all count', (await p.textContent('#count')) === '38');
// 4. 定位
await p.click('#btn-locate');
await p.waitForTimeout(2500);
check('locate toast', (await p.textContent('#toast')).includes('离你最近'), await p.textContent('#toast'));
check('me marker', (await p.locator('.me').count()) === 1);
// 5. 主题
await p.click('#btn-theme');
await p.waitForTimeout(800);
check('theme day', await p.evaluate(() => document.body.classList.contains('theme-day') && localStorage.getItem('theme') === 'day'));
await p.click('#btn-theme');
await p.waitForTimeout(500);
// 6. 重播开场
await p.click('#btn-intro');
await p.waitForTimeout(1500);
check('replay intro', await p.evaluate(() => document.body.classList.contains('is-intro')));
await p.click('#btn-skip');
await p.waitForTimeout(1500);
check('engine', (await p.evaluate(() => document.body.className)).includes('engine-gl'));
check('no page errors (main)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
await p.context().close();
// 7. 深链接
p = await newPage(BASE + '?engine=gl#p=wukang');
await p.waitForTimeout(5000);
check('deep link #p skips intro & opens detail', (await p.textContent('.detail h2').catch(() => '')) === '武康大楼' && !(await p.evaluate(() => document.body.classList.contains('is-intro'))));
await p.context().close();
p = await newPage(BASE + '?engine=gl#r=old-city');
await p.waitForTimeout(5000);
check('deep link #r opens route', (await p.textContent('.route-head h2').catch(() => '')).includes('老城厢线'));
check('stop markers', (await p.locator('.sm').count()) === 5);
check('no page errors (deeplink)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
await p.context().close();
// 8. 2D 兜底
p = await newPage(BASE + '?engine=lite#r=bund-classic');
await p.waitForTimeout(3000);
check('lite engine route', (await p.evaluate(() => document.body.className)).includes('engine-lite') && (await p.locator('.step-dot').count()) === 6);
await p.click('[data-act=tour]');
await p.waitForTimeout(4000);
check('lite tour hud', await p.evaluate(() => document.body.classList.contains('is-touring') && document.querySelector('#hud-step').textContent.includes('站')));
await p.click('#hud-stop');
await p.waitForTimeout(800);
check('lite tour stop', !(await p.evaluate(() => document.body.classList.contains('is-touring'))));
check('no page errors (lite)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
await p.context().close();
// 9. 省电特效 + 哈希切换
p = await newPage(BASE + '?engine=gl&fx=low#r=wukang-walk');
await p.waitForTimeout(4000);
check('fx-low class', await p.evaluate(() => document.body.classList.contains('fx-low')));
await p.click('[data-act=tour]');
await p.waitForTimeout(3000);
check('fx-low tour runs', await p.evaluate(() => document.body.classList.contains('is-touring')));
await p.click('#hud-stop');
await p.evaluate(() => (location.hash = '#p=tianzifang'));
await p.waitForTimeout(1500);
check('hashchange opens poi', (await p.textContent('.detail h2').catch(() => '')) === '田子坊');
check('no page errors (fx-low)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
await p.context().close();
await b.close();
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
