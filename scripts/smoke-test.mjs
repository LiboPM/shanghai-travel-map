// 冒烟测试：先 npm run build && npm run preview，再运行 node scripts/smoke-test.mjs（可用 ONLY=core,detail,extra,labels 只跑部分）
// 覆盖：开场/跳过/同会话不重播、搜索（含别名）、分类、定位、主题、重播开场、深链接、2D 兜底与游览、
//       详情页（结构化信息、介绍、贴士、来源）、图集滑动、大图浏览（含返回键关闭）、图片来源页、新路线、密集标记降级、
//       3D 竖排立体字（避让、楼顶摆放、点击打开、选中强调、主题、省电、开场、游览、2D 无立体字、字形自托管）
import { chromium } from 'playwright';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5192/';
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const run = (name) => !ONLY.length || ONLY.includes(name);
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
  // 高德瓦片偶尔超时（引擎会换子域名重试），不算页面错误；站点自身资源加载失败仍然计入
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && page.errors.push(m.text()));
  // 地图移动时被取消的瓦片请求（ERR_ABORTED）属于正常行为
  page.on('requestfailed', (r) => !/\.autonavi\.com\//.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && page.errors.push(`requestfailed ${r.url()} ${r.failure()?.errorText}`));
  // 记录站点自身与高德瓦片以外的请求（如外部字体 CDN），应当一个都没有
  page.external = [];
  page.requests = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    page.requests.push(u.pathname);
    if (/^https?:$/.test(u.protocol) && u.host !== new URL(BASE).host && !/\.autonavi\.com$/.test(u.hostname)) page.external.push(u.hostname);
  });
  await page.goto(url);
  return page;
}
const labelState = (pg) => pg.evaluate(() => document.querySelector('#map').labels3d?.state() ?? null);
const waitLabels = (pg, min = 1, timeout = 15000) =>
  pg.waitForFunction((n) => (document.querySelector('#map').labels3d?.state().visible.length ?? 0) >= n, min, { timeout }).then(
    () => true,
    () => false,
  );
const overlaps = (vis) => vis.some((a, i) => vis.some((b, j) => j > i && a.box[0] < b.box[2] && a.box[2] > b.box[0] && a.box[1] < b.box[3] && a.box[3] > b.box[1]));
let p;
if (run('core')) {
  // 1. 开场 + 跳过
  p = await newPage(BASE + '?engine=gl&fx=high');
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
  check('category filter count', (await p.textContent('#count')) === '22');
  for (const [cat, n] of [
    ['shopping', '7'],
    ['niche', '5'],
    ['daytrip', '13'],
  ]) {
    await p.click(`[data-cat=${cat}]`);
    await p.waitForTimeout(900);
    check(`new category ${cat}`, (await p.textContent('#count')) === n, await p.textContent('#count'));
  }
  await p.click('[data-cat=all]');
  await p.waitForTimeout(800);
  check('all count', (await p.textContent('#count')) === '113');
  check('9 category chips + all', (await p.locator('.chip').count()) === 10);
  await p.fill('#q', 'The Bund');
  await p.press('#q', 'Enter');
  await p.waitForTimeout(1500);
  check('search by English alias', (await p.textContent('.detail h2').catch(() => '')) === '外滩');
  await p.fill('#q', '虹口区');
  await p.waitForTimeout(1200);
  check('search by district', +(await p.textContent('#count')) >= 8, await p.textContent('#count'));
  await p.click('#q-clear');
  await p.waitForTimeout(800);
  const thumbs = await p.evaluate(() => [...document.querySelectorAll('.poi-ico.has-img img')].slice(0, 3).map((i) => i.complete && i.naturalWidth));
  check('list thumbnails load', thumbs.length > 0 && thumbs.every((w) => w > 0), JSON.stringify(thumbs));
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
}

// 10. 详情页：图集、结构化信息、介绍、贴士、来源；大图浏览；图片来源页
for (const engine of run('detail') ? ['gl', 'lite'] : []) {
  p = await newPage(BASE + `?engine=${engine}&intro=0#p=sh-museum`);
  const loaded = await p.waitForSelector('.facts .fact', { timeout: 15000 }).then(() => true, () => false);
  const d = await p.evaluate(() => ({
    facts: document.querySelectorAll('.facts .fact').length,
    volatile: [...document.querySelectorAll('.fact.is-volatile .f-src')].map((e) => e.textContent).join(' '),
    paras: document.querySelectorAll('.d-sec p').length,
    tips: document.querySelectorAll('.tips li').length,
    lines: document.querySelectorAll('.station .line').length,
    sources: document.querySelectorAll('.d-sources a').length,
    slides: document.querySelectorAll('.gal-slide').length,
  }));
  check(`[${engine}] detail facts`, loaded && d.facts >= 5 && /查询/.test(d.volatile), JSON.stringify(d));
  check(`[${engine}] detail intro & tips`, d.paras >= 2 && d.tips >= 2);
  check(`[${engine}] detail transit lines & sources`, d.lines >= 2 && d.sources >= 3);
  check(`[${engine}] gallery slides`, d.slides === 3);
  await p.waitForFunction(() => document.querySelector('.gal-slide img')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => {});
  check(`[${engine}] gallery image loads`, await p.evaluate(() => document.querySelector('.gal-slide img').naturalWidth > 0));
  check(`[${engine}] gallery credit`, (await p.textContent('.gal-credit')).includes('©'));
  await p.evaluate(() => {
    const t = document.querySelector('.gal-track');
    t.scrollTo({ left: t.clientWidth * 2 });
  });
  await p.waitForTimeout(700);
  check(`[${engine}] gallery swipe`, await p.evaluate(() => document.querySelectorAll('.gal-dots i')[2].classList.contains('on') && document.querySelector('.gal-count').textContent.startsWith('3/3')));
  await p.evaluate(() => {
    const t = document.querySelector('.gal-track');
    t.scrollTo({ left: t.clientWidth });
  });
  await p.waitForTimeout(600);
  await p.click('.gal-slide[data-lb="1"]');
  await p.waitForTimeout(900);
  const lb = await p.evaluate(() => ({
    open: !document.querySelector('#lightbox').hidden,
    count: document.querySelector('.lb-count').textContent,
    cap: document.querySelector('.lb-cap').textContent,
  }));
  check(`[${engine}] lightbox opens tapped image`, lb.open && lb.count === '2 / 3' && lb.cap.includes('©'), JSON.stringify(lb));
  await p.waitForFunction(() => [...document.querySelectorAll('.lb-slide img')][1]?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => {});
  check(`[${engine}] lightbox 960w image loads`, await p.evaluate(() => [...document.querySelectorAll('.lb-slide img')][1].naturalWidth > 0));
  await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(800);
  check(`[${engine}] lightbox next`, (await p.textContent('.lb-count')) === '3 / 3');
  await p.goBack();
  await p.waitForTimeout(800);
  check(`[${engine}] back button closes lightbox`, await p.evaluate(() => document.querySelector('#lightbox').hidden && location.hash === '#p=sh-museum' && !!document.querySelector('.detail h2')));
  await p.evaluate(() => document.querySelector('.gal-track').scrollTo({ left: 0 }));
  await p.waitForTimeout(600);
  await p.click('.gal-slide[data-lb="0"]');
  await p.waitForTimeout(600);
  await p.click('.lb-close');
  await p.waitForTimeout(800);
  check(`[${engine}] close button closes lightbox`, await p.evaluate(() => document.querySelector('#lightbox').hidden && (document.querySelector('.detail h2')?.textContent === '上海博物馆')));
  await p.click('.d-sources [data-act=credits]');
  await p.waitForSelector('.cp-poi', { timeout: 10000 }).catch(() => {});
  const cp = await p.evaluate(() => ({ groups: document.querySelectorAll('.cp-poi').length, items: document.querySelectorAll('.cp-poi li').length, hash: location.hash }));
  check(`[${engine}] credits page`, cp.groups === 113 && cp.items >= 226 && cp.hash === '#credits', JSON.stringify(cp));
  await p.click('.credits-page .lb-close');
  await p.waitForTimeout(800);
  check(`[${engine}] credits close returns to detail`, await p.evaluate(() => document.querySelector('.credits-page').hidden && location.hash === '#p=sh-museum' && !!document.querySelector('.detail .facts')));
  check(`no page errors (detail ${engine})`, p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
  await p.context().close();
}

// 11. 图片来源页深链接、新路线、密集标记降级
if (run('extra')) {
  p = await newPage(BASE + '?engine=gl#credits');
  await p.waitForSelector('.cp-poi', { timeout: 15000 }).catch(() => {});
  check('credits deep link', await p.evaluate(() => !document.querySelector('.credits-page').hidden && document.querySelectorAll('.cp-poi').length === 113 && !document.body.classList.contains('is-intro')));
  await p.click('.credits-page .lb-close');
  await p.waitForTimeout(800);
  check('credits deep link close', await p.evaluate(() => document.querySelector('.credits-page').hidden && location.hash === ''));
  const dots = await p.evaluate(() => ({ dots: document.querySelectorAll('.pm.is-dot').length, full: document.querySelectorAll('.pm:not(.is-dot)').length }));
  check('dense markers become dots', dots.dots > 0 && dots.full > 5, JSON.stringify(dots));
  await p.evaluate(() => (location.hash = '#r=food-day'));
  await p.waitForTimeout(2500);
  check('new route via hash', (await p.textContent('.route-head h2').catch(() => '')).includes('美食一日') && (await p.locator('.sm').count()) === 6);
  check('8 routes listed', (await p.textContent('.tab[data-tab=routes] b')) === '8');
  check('no page errors (credits/routes)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
  await p.context().close();
}

// 12. 3D 竖排立体字
if (run('labels')) {
  p = await newPage(BASE + '?engine=gl&fx=high&intro=0');
  const shown = await waitLabels(p, 3);
  let st = await labelState(p);
  check('3d labels ready & shown at overview', shown && st.ready && st.visible.length >= 3 && st.visible.length <= 22, st && st.visible.map((v) => v.id).join(','));
  check('3d labels: landmarks first at low zoom', st.visible.some((v) => ['bund', 'pearl', 'sh-tower', 'wfc', 'jinmao'].includes(v.id)));
  check('3d labels never overlap', !overlaps(st.visible));
  check('3d label glyphs self-hosted', p.requests.some((u) => /label-glyphs/.test(u)) && p.external.length === 0, [...new Set(p.external)].join(','));
  check('flat name tags hidden while 3d labels on', await p.evaluate(() => document.querySelector('#map').classList.contains('labels3d-on') && getComputedStyle(document.querySelector('.pm .pm-label')).display === 'none'));
  // 靠近陆家嘴：超高层的字立在楼顶上方
  await p.evaluate(() => document.querySelector('#map').labels3d.map.jumpTo({ center: [121.4992, 31.2386], zoom: 14.4, pitch: 64, bearing: 78, padding: { top: 220, bottom: 150 } }));
  await p.waitForTimeout(2500);
  st = await labelState(p);
  const towers = st.visible.filter((v) => v.top > 0);
  check('tower labels sit on the roof', towers.length >= 2 && towers.every((v) => v.roof > 300 && v.base > v.roof), JSON.stringify(towers.map((v) => [v.id, v.roof, v.base])));
  const floaters = st.visible.filter((v) => !v.top);
  check('other labels float above ground', floaters.length > 0 && floaters.every((v) => v.roof === 0 && v.base > 0));
  check('more labels when zoomed in', st.visible.length >= 4, String(st.visible.length));
  // 点击立体字打开景点详情（等启动画面完全淡出）
  await p.waitForFunction(() => getComputedStyle(document.querySelector('#splash')).visibility === 'hidden', null, { timeout: 15000 }).catch(() => {});
  const target = await p.evaluate((vis) => {
    const r = document.querySelector('#map').getBoundingClientRect();
    for (const v of vis) {
      for (const k of [0.5, 0.3, 0.7, 0.15, 0.85]) {
        const x = r.left + (v.box[0] + v.box[2]) / 2;
        const y = r.top + v.box[1] + (v.box[3] - v.box[1]) * k;
        if (y > 0 && y < innerHeight && document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { id: v.id, x, y };
      }
    }
    return null;
  }, st.visible);
  if (target) await p.touchscreen.tap(target.x, target.y);
  await p.waitForTimeout(2500);
  const picked = await p.evaluate(() => location.hash);
  check('tap a 3d label opens the poi', !!target && picked === `#p=${target.id}`, `${target?.id} → ${picked}`);
  st = await labelState(p);
  const sel = st.visible.find((v) => v.sel);
  check('selected label emphasized & shown', st.selected === target?.id && !!sel, JSON.stringify(sel));
  check('selected marker becomes a foot dot', await p.evaluate((id) => !!document.querySelector('.pm.is-selected.has-label'), target?.id));
  // 主题与省电
  await p.click('#btn-theme');
  await p.waitForTimeout(800);
  check('3d labels follow day theme', (await labelState(p)).theme === 'day');
  check('no page errors (labels)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
  await p.context().close();

  p = await newPage(BASE + '?engine=gl&fx=low&intro=0');
  await waitLabels(p, 1);
  st = await labelState(p);
  check('power-saving: fewer labels, no glow', st.fx === 'low' && !st.halos && st.visible.length >= 1 && st.visible.length <= 8, String(st.visible.length));
  await p.context().close();

  // 开场期间不显示，落地后出现
  p = await newPage(BASE + '?engine=gl&fx=high&intro=1');
  await p.waitForFunction(() => document.body.classList.contains('is-intro'), null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(1500);
  check('hidden during globe intro', (await labelState(p))?.visible.length === 0);
  await p.click('#btn-skip', { timeout: 10000 }).catch(() => {});
  check('shown after intro', await waitLabels(p, 2));
  await p.context().close();

  // 无人机游览：只显示路线站点
  p = await newPage(BASE + '?engine=gl&fx=high&intro=0#r=river-night');
  await p.waitForTimeout(3000);
  await p.click('[data-act=tour]');
  await p.waitForTimeout(12000);
  st = await labelState(p);
  const stops = ['north-bund', 'waibaidu', 'bund-source', 'bund', 'shiliupu', 'lujiazui-riverside'];
  const touring = await p.evaluate(() => document.body.classList.contains('is-touring'));
  check('drone tour shows only route-stop labels', touring && st.visible.length >= 1 && st.visible.every((v) => stops.includes(v.id)), st.visible.map((v) => v.id).join(','));
  check('no page errors (labels tour)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
  await p.context().close();

  p = await newPage(BASE + '?engine=lite&intro=0');
  await p.waitForTimeout(3000);
  check('2d fallback has no 3d labels', await p.evaluate(() => !document.querySelector('#map').labels3d && !document.querySelector('canvas')));
  await p.context().close();
}
await b.close();
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
