// 开发辅助：逐个景点放大截图，中心红色十字即景点坐标，目测是否落在高德底图的对应地点上
// 需先启动开发服务器（npm run dev）。用法：Z=17 OUT=sel node scripts/verify-coords.mjs [id ...]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const pois = JSON.parse(readFileSync('src/data/pois.json', 'utf8'));
const ids = process.argv.slice(2);
const list = ids.length ? ids.map((i) => pois.find((p) => p.id === i)) : pois;
const zoom = +(process.env.Z || 17);
const out = process.env.OUT || 'sel';
const b = await chromium.launch();
const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage();
await page.goto('http://127.0.0.1:5191/?engine=lite&intro=0&theme=day');
await page.waitForTimeout(2500);
await page.addStyleTag({ content: '.topbar,.sheet,.fabs,.splash,.leaflet-control-zoom,.toast,.leaflet-marker-pane{display:none!important}' });
const imgs = [];
for (const p of list) {
  await page.evaluate(([lat, lng, z]) => window.__engine.map.setView([lat, lng], z, { animate: false }), [p.lat, p.lng, zoom]);
  await page.waitForTimeout(1300);
  const buf = await page.screenshot({ clip: { x: 195 - 160, y: 422 - 130, width: 320, height: 260 } });
  imgs.push({ name: `${p.name} · ${p.id}`, src: 'data:image/png;base64,' + buf.toString('base64') });
}
const cross = '<div style="position:absolute;left:150px;top:129px;width:20px;height:2px;background:#e00"></div><div style="position:absolute;left:159px;top:120px;width:2px;height:20px;background:#e00"></div>';
const html = `<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(3,320px);gap:4px">${imgs
  .map((i) => `<div style="position:relative;height:260px"><img src="${i.src}">${cross}<b style="position:absolute;left:0;top:0;background:#000c;color:#fff;font:bold 13px sans-serif;padding:2px 6px">${i.name}</b></div>`)
  .join('')}</body>`;
const sheet = await b.newPage({ viewport: { width: 968, height: 100 } });
await sheet.setContent(html);
await sheet.waitForTimeout(500);
await sheet.screenshot({ path: `shots/verify-${out}.png`, fullPage: true });
await b.close();
console.log(`shots/verify-${out}.png`);
