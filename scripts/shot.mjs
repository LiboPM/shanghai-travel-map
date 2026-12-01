import { chromium } from 'playwright';
const [,, url, out, w = '390', h = '844', ...actions] = process.argv;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2, hasTouch: +w < 900, isMobile: +w < 900, geolocation: { latitude: 31.2400, longitude: 121.4903 }, permissions: ['geolocation'], locale: 'zh-CN' });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await page.goto(url);
await page.waitForTimeout(3500);
for (const a of actions) {
  const [k, v] = a.split('::');
  if (k === 'click') await page.click(v);
  else if (k === 'wait') await page.waitForTimeout(+v);
  else if (k === 'type') await page.fill('#q', v);
  else if (k === 'eval') await page.evaluate(v);
}
await page.screenshot({ path: out });
console.log('errors:', errs);
await b.close();
