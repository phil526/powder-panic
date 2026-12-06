// Checks the GitHub Pages build (run `node scripts/pages.mjs` first): served from a sub-folder like
// username.github.io/powder-panic/, it must boot, offer a manifest and icons, register its service worker,
// and start again with the network switched off.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const dir = path.resolve(process.argv[2] || 'out/pages');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!rel.startsWith('/powder-panic/')) { res.writeHead(404); res.end(); return; }
  rel = rel.slice('/powder-panic/'.length) || 'index.html';
  const file = path.join(dir, rel);
  if (!file.startsWith(dir) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(0);
const base = `http://localhost:${server.address().port}/powder-panic/`;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log((ok ? '  ok   ' : '  FAIL ') + name + (!ok && detail ? '  -> ' + detail : '')); };
await page.goto(base + '?test');
check('the game boots to the title screen', await page.waitForFunction(() => window.__pp && window.__pp.state === 'menu', null, { timeout: 30000 }).then(() => true, () => false));
const man = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const r = await fetch(l.href); return r.ok ? r.json() : null; });
check('the manifest names the game and stays inside its folder', !!man && man.name === 'Powder Panic' && man.start_url === './' && man.display === 'fullscreen' && man.icons.length === 2, JSON.stringify(man));
check('the icons load', await page.evaluate(async () => { const urls = ['icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png']; const rs = await Promise.all(urls.map(u => fetch(u))); return rs.every(r => r.ok && r.headers.get('content-type') === 'image/png'); }));
check('the home-screen icon and title are declared', await page.evaluate(() => !!document.querySelector('link[rel=apple-touch-icon]') && document.querySelector('meta[name=apple-mobile-web-app-title]').content === 'Powder Panic' && document.querySelector('meta[name=apple-mobile-web-app-capable]').content === 'yes'));
check('the service worker takes control', await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; return !!reg.active && reg.scope.endsWith('/powder-panic/'); }).catch(() => false));
check('the game is saved for offline play', await page.waitForFunction(async () => { const keys = await caches.keys(); if (!keys.length) return false; const c = await caches.open(keys[0]); return !!(await c.match('index.html')); }, null, { timeout: 20000 }).then(() => true, () => false));
await ctx.setOffline(true);
await page.reload();
check('with no connection it still starts', await page.waitForFunction(() => window.__pp && window.__pp.state === 'menu', null, { timeout: 30000 }).then(() => true, () => false));
await page.tap('[data-a=play]');
check('and a run starts offline', await page.waitForFunction(() => window.__pp.state === 'playing', null, { timeout: 10000 }).then(() => true, () => false));
check('no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
