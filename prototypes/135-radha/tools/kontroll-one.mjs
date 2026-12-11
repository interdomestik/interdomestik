import fs from 'node:fs/promises';
import { chromium } from '/Users/gazmendabazi/development/interdomestik-m5/node_modules/.pnpm/playwright@1.63.0/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell' });
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
// gaz/135-one: shërbim nga dosja e sha-s (route), pa ndërruar portën 4215.
{ const path = await import('node:path'); const root = process.env.SITE; const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
  await p.context().route('http://127.0.0.1:4215/**', async r => { let f = path.join(root, decodeURIComponent(new URL(r.request().url()).pathname)); try { if ((await fs.stat(f)).isDirectory()) f = path.join(f, 'index.html'); await r.fulfill({ status: 200, contentType: mime[path.extname(f)] || 'application/octet-stream', body: await fs.readFile(f) }); } catch { await r.fulfill({ status: 404, body: 'nf' }); } }); }
const t0 = Date.now();
await p.goto('http://127.0.0.1:4215/green-card-mobile/light/kobalt/platforma/radha/kontroll.html', { waitUntil: 'load' });
await p.waitForSelector('#done', { timeout: 1800000 });
await p.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
const out = await p.evaluate(() => {
  const txt = s => (document.querySelector(s)?.innerText || '').trim();
  const fails = [...document.querySelectorAll('td.fail, [data-result="fail"]')].map(td => td.closest('tr')?.innerText.replace(/\s+/g, ' ').slice(0, 400));
  return { run: txt('#run'), tok: txt('#tok-sum'), ref: txt('#ref-sum'), nav: txt('#nav320-sum'), fails: [...new Set(fails)], body: document.body.innerText };
});
out.seconds = Math.round((Date.now() - t0) / 1000);
await fs.writeFile(process.argv[2], JSON.stringify(out, null, 1));
console.log(JSON.stringify({ run: out.run, tok: out.tok.slice(0, 600), ref: out.ref, nav: out.nav, nFails: out.fails.length, seconds: out.seconds }, null, 1));
await b.close();
