// Turns the single-file build into an installable web app for GitHub Pages:
//   npm run build && node scripts/pages.mjs [outDir]        (default out/pages)
// Adds a web app manifest, home-screen icons and a service worker that keeps the game playable offline.
// The game itself is untouched: the Claude artifact page (scripts/artifact.mjs) has none of this.
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const out = path.resolve(process.argv[2] || path.join(root, 'out/pages'));
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
let html = fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8');

const head = `<meta name="description" content="Powder Panic: race an avalanche down the mountain on a snowboard.">
<meta name="apple-mobile-web-app-title" content="Powder Panic">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">
<link rel="apple-touch-icon" href="icons/icon-180.png">
`;
const register = `<script>
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
</script>
`;
if (!html.includes('<title>Powder Panic</title>') || !html.includes('</body>')) throw new Error('build output not recognised');
html = html.replace('<title>Powder Panic</title>', '<title>Powder Panic</title>\n' + head).replace('</body>', register + '</body>');

const manifest = {
  name: 'Powder Panic', short_name: 'Powder Panic', description: 'Race an avalanche down the mountain on a snowboard.',
  start_url: './', scope: './', display: 'fullscreen', orientation: 'any',
  background_color: '#0b3a7a', theme_color: '#0b3a7a',
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
};

// Network first, so a new version arrives as soon as it is published; the saved copy is used with no connection.
const sw = `// Powder Panic offline cache. The name changes with every release so old copies are cleared.
const CACHE = 'powder-panic-${version}';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('index.html')))
  );
});
`;

fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(out, 'sw.js'), sw);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
for (const size of [180, 192, 512]) fs.copyFileSync(path.join(root, `assets/ui/icons/icon-${size}.png`), path.join(out, `icons/icon-${size}.png`));
console.log(`pages build ${version} written to ${out} (index.html ${(html.length / 1048576).toFixed(1)} MB)`);
