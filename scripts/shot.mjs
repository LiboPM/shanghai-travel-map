// 开发辅助：用 Playwright 打开页面、执行操作并截图
// 用法：node scripts/shot.mjs <url> <out.png> [宽] [高] [操作...]
// 操作：click::<selector>  wait::<ms>  type::<text>  eval::<js>  shot::<file>
import { chromium } from 'playwright';
const [, , url, out, w = '390', h = '844', ...actions] = process.argv;
const mobile = +w < 900;
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({
  viewport: { width: +w, height: +h },
  deviceScaleFactor: mobile ? 2 : 1,
  hasTouch: mobile,
  isMobile: mobile,
  geolocation: { latitude: 31.2365, longitude: 121.4855 },
  permissions: ['geolocation'],
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(`${m.type()}: ${m.text()}`));
await page.goto(url);
await page.waitForTimeout(4000);
for (const a of actions) {
  const i = a.indexOf('::');
  const k = a.slice(0, i);
  const v = a.slice(i + 2);
  if (k === 'click') await page.click(v);
  else if (k === 'wait') await page.waitForTimeout(+v);
  else if (k === 'type') await page.fill('#q', v);
  else if (k === 'eval') console.log('eval:', JSON.stringify(await page.evaluate(`(() => { const r = (${v}); return r && typeof r === 'object' && !Array.isArray(r) ? String(r) : r; })()`)));
  else if (k === 'shot') await page.screenshot({ path: v });
}
await page.screenshot({ path: out });
console.log(logs.length ? logs.join('\n') : 'no console errors');
await b.close();
