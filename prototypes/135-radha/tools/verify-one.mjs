// GAZ135 · matje në shfletues për prototipin e verdiktit (#135). Ekzekutohet vetëm në M5.
import fs from 'node:fs/promises';
import { chromium } from '/Users/gazmendabazi/development/interdomestik-m5/node_modules/.pnpm/playwright@1.63.0/node_modules/playwright/index.mjs';
const executablePath = process.env.HOME + '/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const browser = await chromium.launch({ executablePath });
const origin = 'http://127.0.0.1:4215/green-card-mobile/light/kobalt/platforma/radha/';
const out = process.argv[2] || 'proof';
// gaz/135-one: shërbim nga dosja e sha-s (route), pa ndërruar portën 4215.
const root = process.env.SITE; const path = await import('node:path');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
async function serveCtx(ctx) { await ctx.route('http://127.0.0.1:4215/**', async r => { let f = path.join(root, decodeURIComponent(new URL(r.request().url()).pathname)); try { if ((await fs.stat(f)).isDirectory()) f = path.join(f, 'index.html'); await r.fulfill({ status: 200, contentType: mime[path.extname(f)] || 'application/octet-stream', body: await fs.readFile(f) }); } catch { await r.fulfill({ status: 404, body: 'nf' }); } }); }

await fs.mkdir(out + '/shots', { recursive: true });
const profiles = [['390', 390, 844, false], ['1280', 1280, 900, false], ['320z', 320, 844, true]];
const screens = [
  ['home', 'public.html', null, '#entry'],
  ['demo1', 'public.html', async p => { await p.click('[data-v135-demo]'); }, '#entry'],
  ['demo4', 'public.html', async p => { await p.click('[data-v135-demo]'); for (let i = 0; i < 3; i++) await p.click('[data-v135-next]'); }, '#entry'],
  ['aktiv', 'member-135.html', null, '#aktiv'],
  ['aktiv-closed', 'member-135.html', null, '#aktiv', '&zyra=mbyllur'],
  ['oferta', 'member-135.html', null, '#oferta'],
  ['oferta-asked', 'member-135.html', async p => { await p.click('[data-ask]'); }, '#oferta'],
  ['oferta-expert', 'member-135.html', async p => { await p.click('[data-ask]'); await p.click('[data-ans="1"]'); }, '#oferta'],
  ['dosja', 'member-135.html', null, '#dosja'],
  ['dosja-sent', 'member-135.html', async p => { await p.click('[data-send]'); }, '#dosja'],
  ['lendimi', 'member-135.html', null, '#lendimi'],
  ['ndermjetesim', 'member-135.html', null, '#ndermjetesim'],
  ['ndermjetesim-done', 'member-135.html', async p => { await p.click('[data-med]'); }, '#ndermjetesim'],
  ['greencard', 'member-135.html', null, '#greencard'],
  ['pub-s04', 'public.html', null, '#s-04'],
  ['pub-s07', 'public.html', null, '#s-07'],
  ['mem-s07', 'member-135.html', null, '#s-07'],
  ['mem-s07-asked', 'member-135.html', async p => { await p.click('[data-v135-pay]'); }, '#s-07'],
  ['mem-svon', 'member-135.html', null, '#s-von']
];
const banned = [/24\s*\/\s*7/i, /DAIM/, /\bMKD\b/, /denar/i, /денар/i, /\bfalas\b(?! edhe pa anëtarësim)/i];
const results = { candidate: process.env.CAND || null, checks: [], errors: [] };
async function zoom(page) {
  await page.evaluate(() => { const n = [...document.querySelectorAll('body, body *')]; const s = n.map(e => [e, parseFloat(getComputedStyle(e).fontSize)]); s.forEach(([e, v]) => e.style.setProperty('font-size', v * 2 + 'px', 'important')); });
  await page.waitForTimeout(150);
}
try {
  for (const loc of ['sq', 'mk']) for (const [pname, w, h, z] of profiles) for (const [name, file, act, hash = '', extra = ''] of screens) {
    const page = await (async () => { const pg = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true }); await serveCtx(pg); return pg; })();
    const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(origin + file + '?pilot=shkup&loc=' + loc + extra + hash, { waitUntil: 'load' });
    await page.locator('main h1').first().waitFor({ state: 'visible' });
    if (act) await act(page);
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
    if (z) await zoom(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const m = await page.evaluate(() => {
      const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), w: Math.round(b.width) }; };
      const small = [...document.querySelectorAll('a, button, input')].filter(e => e.offsetParent !== null && !e.closest('.proto')).map(e => { const b = e.getBoundingClientRect(); const t = e.tagName === 'INPUT' ? e.closest('label').getBoundingClientRect() : b; return { t: (e.innerText || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 40), h: Math.round(t.height), w: Math.round(t.width) }; }).filter(x => x.h < 44 || x.w < 44);
      return { lang: document.documentElement.lang, overflowX: document.scrollingElement.scrollWidth - innerWidth, h1: r('main h1'), urgent: r('.v135-urgent'), cta: r('[data-v135-cta]'), demo: r('[data-v135-demo]'), limits: r('.v135-limits'), example: r('.v135-example'), summary: r('.v135-summary'), dock: r('nav.ng-pwa-dock, nav.m-nav'), small, text: document.body.innerText };
    });
    const hits = banned.filter(b => b.test(m.text)).map(String);
    const priceOnHome = name === 'home' && /20\s*€|€\s*20/.test(m.text);
    results.checks.push({ loc, profile: pname, screen: name, overflowX: m.overflowX, h1: m.h1, urgent: m.urgent, cta: m.cta, demo: m.demo, limits: m.limits, example: m.example, summary: m.summary, dock: m.dock, small: m.small, banned: hits, priceOnHome, errors: errs, lang: m.lang });
    if (!z) await page.screenshot({ path: `${out}/shots/${loc}-${pname}-${name}.png`, fullPage: pname === '390' });
    await page.close();
  }
  // Ndërveprimi dhe fokusi (390, SQ/MK)
  for (const loc of ['sq', 'mk']) {
    const p = await (async () => { const pg = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); await serveCtx(pg); return pg; })();
    const flow = { loc };
    await p.goto(origin + 'public.html?pilot=shkup&loc=' + loc + '#entry', { waitUntil: 'load' });
    await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
    flow.tab4 = await p.evaluate(() => document.activeElement.className + '|' + document.activeElement.innerText.slice(0, 30));
    // gaz/135-one: faqja e parë nuk ka më «.v135-urgent»; ndihma arrihet nga skeda «Ndihmë IDA» dhe 112 nga koka. Destinacioni kontrollohet në dosjen e sha-s.
    const urgentHref = await p.evaluate(() => (document.querySelector('.v135-urgent, .v135-contact17 a, nav.ng-pwa-dock a[href*="#help"]') || {}).getAttribute?.('href') || '');
    { const u = new URL(urgentHref, origin + 'public.html'); let f = path.join(root, decodeURIComponent(u.pathname)); try { if ((await fs.stat(f)).isDirectory()) f = path.join(f, 'index.html'); await fs.stat(f); flow.urgentStatus = 200; } catch { flow.urgentStatus = 404; } flow.urgentHref = urgentHref; flow.sos112 = await p.evaluate(() => (document.querySelector('.m-top .ng-sos-top') || {}).getAttribute?.('href')); }
    await p.tap('[data-v135-demo]'); await p.waitForTimeout(200); flow.demoFocus = await p.evaluate(() => document.activeElement.tagName + '|' + document.activeElement.innerText.slice(0, 30));
    for (let i = 0; i < 3; i++) await p.tap('[data-v135-next]');
    await p.tap('[data-v135-done]'); await p.waitForTimeout(150); flow.afterDemoFocus = await p.evaluate(() => (document.activeElement.getAttribute('data-v135-demo') !== null) + '|' + location.hash);
    await p.tap('[data-v135-cta]'); await p.waitForURL(/member-135/); flow.ctaLands = p.url().split('/').pop();
    await p.tap('main a[href="#oferta"]'); await p.waitForTimeout(150); flow.ofertaFocus = await p.evaluate(() => document.activeElement.tagName + '|' + document.activeElement.innerText.slice(0, 40));
    await p.tap('[data-ask]'); flow.askFocus = await p.evaluate(() => document.activeElement.id);
    await p.tap('[data-ans="1"]'); flow.tabFocus = await p.evaluate(() => document.activeElement.id + '|' + document.activeElement.getAttribute('aria-selected'));
    await p.tap('main a.v135-back'); await p.waitForTimeout(150); flow.backFocus = await p.evaluate(() => document.activeElement.getAttribute('href'));
    await p.tap('main a[href="#ndermjetesim"]'); await p.waitForTimeout(150); await p.tap('[data-med]'); await p.waitForTimeout(150); flow.medStatus = await p.evaluate(() => document.activeElement.getAttribute('role') + '|' + document.activeElement.innerText.slice(0, 40));
    flow.services = [];
    for (const id of ['dosja', 'lendimi', 'greencard', 'oferta', 'ndermjetesim']) {
      await p.goto(origin + 'member-135.html?pilot=shkup&loc=' + loc + '#aktiv', { waitUntil: 'load' }); await p.waitForTimeout(200);
      await p.tap('main a[href="#' + id + '"]'); await p.waitForTimeout(200);
      const open = await p.evaluate(() => location.hash + '|' + document.activeElement.tagName + '|' + document.activeElement.textContent.trim().slice(0, 30));
      await p.tap('main a.v135-back'); await p.waitForTimeout(200);
      const back = await p.evaluate(() => location.hash + '|' + document.activeElement.getAttribute('href'));
      flow.services.push({ id, open, back });
    }
    await p.waitForTimeout(500); flow.navCurrent = await p.evaluate(() => { const n = document.querySelector('nav.ng-pwa-dock'); return n ? [...n.querySelectorAll('a')].length + ' tabs | current=' + ([...n.querySelectorAll('a[aria-current="page"]')].map(a => a.textContent.trim()).join(',')) + ' | visible=' + (getComputedStyle(n).display !== 'none') : 'none'; });
    const other = loc === 'sq' ? 'mk' : 'sq';
    await p.goto(origin + 'member-135.html?pilot=shkup&loc=' + loc + '#dosja', { waitUntil: 'load' }); await p.waitForTimeout(150);
    await p.waitForTimeout(500); flow.dosjaNav = await p.evaluate(() => [...document.querySelectorAll('nav.ng-pwa-dock a[aria-current="page"]')].map(a => a.textContent.trim()).join(',') + ' | dock=' + !!document.querySelector('nav.ng-pwa-dock'));
    flow.sendButton = await p.evaluate(() => { const b = document.querySelector('[data-send]').getBoundingClientRect(); const n = document.querySelector('nav.ng-pwa-dock').getBoundingClientRect(); return Math.round(b.bottom) + ' < ' + Math.round(n.top) + ' = ' + (b.bottom <= n.top); });
    await p.tap('[data-send]'); await p.waitForTimeout(150);
    await p.evaluate(() => { const d = document.querySelector('details.proto-box'); if (d) d.open = true; });
    await p.selectOption('#proto-locale', other); await p.waitForTimeout(400);
    flow.langSwitch = await p.evaluate(() => location.hash + '|' + document.documentElement.lang + '|' + document.querySelector('main h1').textContent.trim() + '|' + document.querySelector('.v135-chip').textContent.trim() + '|' + document.querySelector('.v135-dates dd').textContent.trim().slice(0, 30));
    await p.goto(origin + 'member-135.html?pilot=shkup&loc=' + loc + '#greencard', { waitUntil: 'load' }); await p.waitForTimeout(150);
    await p.check('[data-gc="0"]'); await p.waitForTimeout(100);
    await p.evaluate(() => { const d = document.querySelector('details.proto-box'); if (d) d.open = true; });
    await p.selectOption('#proto-locale', other); await p.waitForTimeout(400);
    const gc1 = await p.evaluate(() => document.documentElement.lang + ':' + [...document.querySelectorAll('[data-gc]')].map(c => c.checked).join(','));
    await p.selectOption('#proto-locale', loc); await p.waitForTimeout(400);
    const gc2 = await p.evaluate(() => document.documentElement.lang + ':' + [...document.querySelectorAll('[data-gc]')].map(c => c.checked).join(','));
    flow.gcLangSwitch = gc1 + ' | ' + gc2;
    flow.offerFileTime = await p.evaluate(async () => '');
    await p.goto(origin + 'member-135.html?pilot=shkup&loc=' + loc + '#oferta', { waitUntil: 'load' }); await p.waitForTimeout(150);
    if (await p.$('[data-ask]')) { await p.tap('[data-ask]'); await p.waitForTimeout(150); }
    await p.evaluate(() => sessionStorage.removeItem('v135-state')); await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(150); await p.tap('[data-ask]'); await p.waitForTimeout(150); await p.focus('#tab-0'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(100);
    flow.tabArrow = await p.evaluate(() => document.activeElement.id + '|' + document.activeElement.getAttribute('aria-selected') + '|' + document.getElementById('tab-0').getAttribute('tabindex'));
    results.flow = (results.flow || []).concat(flow);
    await p.close();
  }
  // Paketa publike: secila pllakë hapet dhe kthimi e rikthen fokusin te e njëjta pllakë (SQ/MK); «Shërbimet» në shirit hap paketën
  results.tiles = [];
  for (const loc of ['sq', 'mk']) {
    const p = await (async () => { const pg = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); await serveCtx(pg); return pg; })();
    await p.goto(origin + 'public.html?pilot=shkup&loc=' + loc + '#entry', { waitUntil: 'load' }); await p.waitForTimeout(600);
    const ids = await p.evaluate(() => [...document.querySelectorAll('[data-v135-svc]')].map(a => a.getAttribute('data-v135-svc')));
    for (const id of ids) {
      await p.click('[data-v135-svc="' + id + '"]'); await p.waitForTimeout(200);
      const open = await p.evaluate(() => location.hash + '|' + document.activeElement.tagName + '|' + document.documentElement.lang);
      await p.click('main a.v135-back'); await p.waitForTimeout(250);
      const back = await p.evaluate(() => location.hash + '|' + (document.activeElement.getAttribute('data-v135-svc') || document.activeElement.tagName) + '|' + Math.round(document.activeElement.getBoundingClientRect().top));
      /* GAZ135 (Astra F14, pika 2): «Dëm në banesë» hapet te #home (jo #s-home); pritja e vjetër #s-home ishte gabim i matjes, jo i produktit */
      const want = id === 'home' ? '#home' : '#s-' + id;
      results.tiles.push({ loc, id, open, back, pass: open.startsWith(want + '|') && back.split('|')[1] === id && back.startsWith('#entry|') });
    }
    await p.waitForTimeout(400);
    const dockSvc = await p.evaluate(() => { const a = [...document.querySelectorAll('nav.ng-pwa-dock a')][1]; return a ? a.getAttribute('href') : null; });
    if (dockSvc) { await p.goto(dockSvc, { waitUntil: 'load' }); await p.waitForTimeout(500); results.tiles.push({ loc, id: 'dock-sherbimet', open: await p.evaluate(() => location.hash + '|' + document.querySelectorAll('main [data-v135-svc]').length + ' tiles'), pass: await p.evaluate(() => document.querySelectorAll('main [data-v135-svc]').length === 13) }); }
    if (dockSvc) {
      await p.click('main [data-v135-svc="07"]'); await p.waitForTimeout(700);
      const cur = await p.evaluate(() => [...document.querySelectorAll('nav.ng-pwa-dock a[aria-current="page"]')].map(a => a.textContent.trim()).join(',') + '|' + location.hash);
      await p.click('main a.v135-back'); await p.waitForTimeout(400);
      const back = await p.evaluate(() => location.hash + '|' + (document.activeElement.getAttribute('data-v135-svc') || document.activeElement.tagName));
      results.tiles.push({ loc, id: 'dock-sheet-07', open: cur, back, pass: cur.startsWith(loc === 'mk' ? 'Услуги' : 'Shërbimet') && back === '#guidance|07' });
    }
    await p.close();
  }
  // WP-18: 360 px, veprimi kryesor kundrejt shiritit PWA dhe prekja e tij (SQ/MK)
  results.wp18 = [];
  for (const loc of ['sq', 'mk']) for (const [name, file, sel] of [['home', 'public.html', '[data-v135-cta]'], ['oferta', 'member-135.html', '[data-ask]'], ['dosja', 'member-135.html', '[data-send]']]) {
    const p = await (async () => { const pg = await browser.newPage({ viewport: { width: 360, height: 780 }, hasTouch: true }); await serveCtx(pg); return pg; })();
    await p.goto(origin + file + '?pilot=shkup&loc=' + loc + '#' + (name === 'home' ? 'entry' : name), { waitUntil: 'load' }); await p.waitForTimeout(700);
    const m = await p.evaluate((sel) => { const e = document.querySelector(sel), d = document.querySelector('nav.ng-pwa-dock'); const b = e.getBoundingClientRect(), t = d ? d.getBoundingClientRect().top : innerHeight; const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { bottom: Math.round(b.bottom), dockTop: Math.round(t), above: b.bottom <= t, hit: e === hit || e.contains(hit), h: Math.round(b.height) }; }, sel);
    await p.tap(sel); await p.waitForTimeout(300);
    m.after = await p.evaluate(() => location.pathname.split('/').pop() + location.hash + '|' + (document.activeElement.id || document.activeElement.tagName));
    m.pass = m.above && m.hit && m.h >= 56; results.wp18.push({ loc, name, ...m }); await p.close();
  }
  // GAZ135 (Astra F14 33/40, pika 4): vazhdimësia publik -> anëtar (SQ/MK): katër etiketat, aria-current, statusi, kthimi me fokus, gjuha, Diaspora veç nga VONESA
  results.nav17 = [];
  const LAB = { sq: ['Ballina', 'Shërbimet', 'Ndihmë IDA', 'Llogaria'], mk: ['Почетна', 'Услуги', 'Помош IDA', 'Сметка'] };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const dockInfo = p => p.evaluate(() => { const n = document.querySelector('nav.ng-pwa-dock'); const a = n ? [...n.querySelectorAll('a')] : []; return { labels: a.map(x => (x.querySelector('.tab-label') || x).textContent.trim()), cur: a.map((x, i) => x.getAttribute('aria-current') === 'page' ? i : -1).filter(i => i >= 0), visible: !!n && getComputedStyle(n).display !== 'none' }; });
  for (const loc of ['sq', 'mk']) {
    const other = loc === 'sq' ? 'mk' : 'sq', G = { sq: /Në përgatitje/, mk: /Во подготовка/ }[loc], GA = /Në përgatitje|Во подготовка/, SOON = /Së shpejti|Наскоро/, DIA = { sq: /Çfarë përdorni sot/, mk: /Што користите денес/ }[loc];
    const p = await (async () => { const pg = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); await serveCtx(pg); return pg; })();
    const row = (name, pass, d) => results.nav17.push({ loc, name, pass: !!pass, d });
    await p.goto(origin + 'public.html?pilot=shkup&loc=' + loc + '&r17=P#entry', { waitUntil: 'load' }); await p.locator('main h1').first().waitFor(); await p.waitForTimeout(800);
    const pub = await dockInfo(p);
    await p.goto(origin + 'member-135.html?pilot=shkup&loc=' + loc + '#aktiv', { waitUntil: 'load' }); await p.locator('main h1').first().waitFor(); await p.waitForTimeout(800);
    const mem = await dockInfo(p);
    const status = await p.evaluate(() => { const s = document.querySelector('.v135-activated[role="status"]'); return s ? { txt: s.innerText.trim(), vis: s.offsetParent !== null } : null; });
    row('labels4', same(mem.labels, LAB[loc]) && same(pub.labels, LAB[loc]) && mem.visible, { pub: pub.labels, mem: mem.labels });
    row('status', status && status.vis && status.txt.length > 10, status);
    await p.tap('main a[href="#oferta"]'); await p.waitForTimeout(400); const mid = await dockInfo(p);
    await p.tap('main a.v135-back'); await p.waitForTimeout(400);
    const back = await p.evaluate(() => ({ href: document.activeElement.getAttribute('href'), hash: location.hash })); const after = await dockInfo(p);
    row('aria-current', same(pub.cur, [0]) && same(mem.cur, [3]) && same(mid.cur, [3]) && same(after.cur, [3]), { pub: pub.cur, mem: mem.cur, mid: mid.cur, after: after.cur });
    row('backFocus', back.href === '#oferta' && back.hash === '#aktiv' && same(mid.labels, LAB[loc]) && same(after.labels, LAB[loc]), { back, mid: mid.labels, after: after.labels });
    // gjuha ndërrohet: etiketat ndjekin gjuhën, aria-current mbetet te «Llogaria»
    await p.evaluate(() => { const d = document.querySelector('details.proto-box'); if (d) d.open = true; }); await p.selectOption('#proto-locale', other); await p.waitForTimeout(900);
    const sw = await dockInfo(p); row('langSwitch', same(sw.labels, LAB[other]) && same(sw.cur, [3]), sw);
    await p.selectOption('#proto-locale', loc); await p.waitForTimeout(900);
    // nga anëtari te «Ndihmë IDA»: skeda e ndihmës aktive, etiketa e njëjtë
    await p.goto(origin + 'public.html?pilot=shkup&loc=' + loc + '&r17=P#help', { waitUntil: 'load' }); await p.locator('main h1').first().waitFor(); await p.waitForTimeout(800);
    const hp = await dockInfo(p); row('helpTab', same(hp.labels, LAB[loc]) && same(hp.cur, [2]), hp);
    // Diaspora veç nga VONESA te lista e anëtarit
    await p.goto(origin + 'member-135.html?pilot=shkup&loc=' + loc + '#aktiv', { waitUntil: 'load' }); await p.locator('main h1').first().waitFor(); await p.waitForTimeout(600);
    const sh = await p.evaluate(() => { const hs = [...document.querySelectorAll('main h3')]; const head = a => { const h = hs.filter(x => x.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING).pop(); return h ? h.innerText.trim() : ''; }; const tiles = [...document.querySelectorAll('main [data-v135-svc]')]; const by = id => tiles.find(a => a.getAttribute('data-v135-svc') === id); const dia = by('dia'), von = by('von'); const vh = head(von); return { n: tiles.length, dh: head(dia), vh, dsub: dia ? (dia.querySelector('small') || {}).innerText || '' : '', vsub: von ? (von.querySelector('small') || {}).innerText || '' : '', vGroup: tiles.filter(a => head(a) === vh).map(a => a.getAttribute('data-v135-svc')), text: document.querySelector('main').innerText }; });
    row('diaVon', sh.n === 13 && sh.dh && sh.vh && sh.dh !== sh.vh && G.test(sh.vh) && !GA.test(sh.dh) && DIA.test(sh.dsub) && G.test(sh.vsub) && same(sh.vGroup, ['von']) && !SOON.test(sh.text), { n: sh.n, dh: sh.dh, vh: sh.vh, dsub: sh.dsub, vsub: sh.vsub, vGroup: sh.vGroup });
    const sheets = {};
    for (const id of ['dia', 'von']) { await p.goto(origin + 'member-135.html?pilot=shkup&loc=' + loc + '#s-' + id, { waitUntil: 'load' }); await p.locator('main h1').first().waitFor(); await p.waitForTimeout(400); sheets[id] = await p.evaluate(() => ({ tag: (document.querySelector('main .tag') || {}).innerText || '', txt: document.querySelector('main').innerText, cta: document.querySelectorAll('main [data-v135-pay], main [data-v135-cta]').length })); }
    row('diaVonSheet', !GA.test(sheets.dia.tag) && DIA.test(sheets.dia.tag + ' ' + sheets.dia.txt) && G.test(sheets.von.tag) && !SOON.test(sheets.dia.txt + sheets.von.txt) && !sheets.von.cta, { dia: sheets.dia.tag, von: sheets.von.tag, cta: sheets.von.cta });
    await p.close();
  }
} catch (e) { results.errors.push(String(e && e.stack || e)); }
await browser.close();
await fs.writeFile(out + '/v135-results.json', JSON.stringify(results, null, 1));
const bad = results.checks.filter(c => c.overflowX > 0 || c.small.length || c.banned.length || c.priceOnHome || c.errors.length || c.lang !== c.loc);
console.log(JSON.stringify({ total: results.checks.length, bad: bad.length, errors: results.errors, flow: results.flow, wp18: results.wp18, tilesPass: (results.tiles||[]).filter(t => t.pass).length + '/' + (results.tiles||[]).length, tilesFail: (results.tiles||[]).filter(t => !t.pass), nav17Pass: (results.nav17||[]).filter(t => t.pass).length + '/' + (results.nav17||[]).length, nav17Fail: (results.nav17||[]).filter(t => !t.pass) }, null, 1));
console.log(JSON.stringify(bad.slice(0, 15).map(c => ({ s: c.loc + '-' + c.profile + '-' + c.screen, o: c.overflowX, small: c.small, b: c.banned, p: c.priceOnHome, e: c.errors })), null, 0));
const fold = results.checks.filter(c => c.screen === 'home').map(c => ({ s: c.loc + '-' + c.profile, urgentBottom: c.urgent?.bottom, h1Bottom: c.h1?.bottom, ctaBottom: c.cta?.bottom, demoBottom: c.demo?.bottom, limitsTop: c.limits?.top, dockTop: c.dock?.top }));
console.log(JSON.stringify(fold));
