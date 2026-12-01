// 开发辅助：逐个景点放大到 17 级截图，目测图钉尖端是否落在高德底图的对应地点上
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const pois = JSON.parse(readFileSync('src/data/pois.json', 'utf8'));
const ids = process.argv.slice(2);
const list = ids.length ? ids.map((i) => pois.find((p) => p.id === i)) : pois;
const from = 'sel';
const b = await chromium.launch();
const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
await page.goto('http://127.0.0.1:5191/?engine=lite&intro=0&theme=day');
await page.waitForTimeout(2500);
await page.addStyleTag({ content: '.topbar,.sheet,.fabs,.splash,.leaflet-control-zoom,.toast{display:none!important}' });
const imgs = [];
for (const p of list) {
  await page.evaluate(([lat, lng]) => window.__engine.map.setView([lat, lng], 17, { animate: false }), [p.lat, p.lng]);
  await page.waitForTimeout(1300);
  const buf = await page.screenshot({ clip: { x: 195 - 160, y: 422 - 200, width: 320, height: 260 } });
  imgs.push({ name: p.name, src: 'data:image/png;base64,' + buf.toString('base64') });
}
const html = `<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(3,320px);gap:4px">${imgs
  .map((i) => `<div style="position:relative"><img src="${i.src}"><b style="position:absolute;left:0;top:0;background:#000c;color:#fff;font:bold 14px sans-serif;padding:2px 6px">${i.name}</b></div>`)
  .join('')}</body>`;
const sheet = await b.newPage({ viewport: { width: 980, height: 100 } });
await sheet.setContent(html);
await sheet.waitForTimeout(500);
await sheet.screenshot({ path: `shots/verify-${from}.png`, fullPage: true });
await b.close();
