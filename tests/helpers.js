// Shared paths and a small local server for the Playwright scripts in this folder.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const PAGE_URL = pathToFileURL(INDEX).href;
const STUB = path.join(__dirname, 'leaflet-stub.js');
const out = name => path.join(__dirname, 'output', name);   // screenshots (git ignored)

// index.html as served to the tests. Leaflet's integrity hashes are removed so the
// stub served in place of unpkg can load. fb.html is the same page with FIREBASE_URL set.
const crypto = require('crypto');
const TEST_PIN_KEY = 'masjid-e-ilahi-hyder-bagh-degloor-naka', TEST_PIN = '123456';
// mode: false = no shared database; true = database on, PIN check off; 'pin' = database on, PIN check on
// (only Masjid-E-Ilahi has a PIN there, 123456).
function pageHtml(mode) {
  let html = fs.readFileSync(INDEX, 'utf8');
  const sri = /(css|js)\.integrity = '[^']*'; /g;
  if ((html.match(sri) || []).length !== 2) throw new Error('Leaflet integrity lines not found in index.html');
  html = html.replace(sri, '');
  const fbRe = /var FIREBASE_URL = '[^']*';/, pinRe = /var PIN_HASH = \{[\s\S]*?\n  \};/;
  if (!fbRe.test(html)) throw new Error('FIREBASE_URL line not found in index.html');
  if (!pinRe.test(html)) throw new Error('PIN_HASH block not found in index.html');
  html = html.replace(fbRe, mode ? "var FIREBASE_URL = 'https://fb.example.com';" : "var FIREBASE_URL = '';");
  const h = crypto.createHash('sha256').update(TEST_PIN_KEY + ':' + TEST_PIN).digest('hex');
  html = html.replace(pinRe, mode === 'pin' ? "var PIN_HASH = { '" + TEST_PIN_KEY + "': '" + h + "' };" : 'var PIN_HASH = null;');
  return html;
}

// Files the page links to, served as they are: icons, the app manifest and sky.js (the page colours)
const TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8' };

// Serves / and /index.html (the page), /fb.html (the page with Firebase on), sky.js and the icon files.
// No other script (so no service worker: these tests always see the page fresh).
function serve(port) {
  const srv = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/' || p === '/index.html' || p === '/fb.html' || p === '/pin.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(pageHtml(p === '/pin.html' ? 'pin' : p === '/fb.html'));
    }
    let file;
    try { file = path.join(ROOT, decodeURIComponent(p)); } catch (e) { res.writeHead(400); return res.end(); }
    const type = p === '/sky.js' ? 'text/javascript; charset=utf-8' : TYPES[path.extname(file)];
    if (!type || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': type });
    res.end(fs.readFileSync(file));
  });
  return new Promise(resolve => srv.listen(port, () => resolve(srv)));
}

// A fake shared database for fb.html: reads return nothing, writes succeed.
// Use it as: context.route('https://fb.example.com/**', fbMock)
function fbMock(route) {
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' };
  const m = route.request().method();
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
  return route.fulfill({ headers: h, contentType: 'application/json', body: m === 'PUT' ? route.request().postData() : 'null' });
}

// Masjids that have lat/lng written in index.html itself (the tests assume the rest have none).
const SRC = fs.readFileSync(INDEX, 'utf8');
const located = s => (s.match(/^\s+lat: \d/gm) || []).length;
const BUNDLED = located(SRC);   // masjids with a location in the code, all cities
const BUNDLED_NANDED = located(SRC.slice(SRC.indexOf("C('Nanded'"), SRC.indexOf("C('Mumbra'")));   // the same, Nanded only (these tests run in Nanded)

// The list shows a few masjids at a time. Runs fn(pg) on each page, first to last, returns what each
// call gave, and leaves the list on its first page again.
async function eachPage(pg, fn) {
  const prev = pg.locator('#pager .pager-prev'), next = pg.locator('#pager .pager-next');
  const can = async b => await pg.isVisible('#pager') && !(await b.isDisabled());
  const toFirst = async () => { for (let i = 0; await can(prev); i++) { if (i > 50) throw new Error('the list never got back to its first page'); await prev.click(); } };
  await toFirst();
  const out = [await fn(pg)];
  for (let i = 0; await can(next); i++) { if (i > 50) throw new Error('the list never reached its last page'); await next.click(); out.push(await fn(pg)); }
  await toFirst();
  return out;
}

// The page's own dropdowns (city, sort, area, Programs city): the real <select> is hidden, so pick the way a
// person does: tap the button, then the choice. value = the option value in the hidden <select>.
async function pick(pg, id, value) {
  await pg.click(`#${id}Pick`);
  await pg.click(`#pickList [data-v="${value}"]`);
  await pg.waitForTimeout(150);
}

// The update form's time picker: set a jamat ('fajr', 'zuhr', 'asr', 'isha', 'jumuah', 'jumuah2') to "HH:MM" (24 h)
// or '-' (not known) by tapping: hour, the 5-minute step, then +1 minute as needed, then Done.
async function setTime(pg, key, v) {
  const pop = `#tpp-${key}`;
  await pg.click(`#u-${key}`);
  if (v === '-') await pg.click(`${pop} .tp-none`);
  else {
    const [h, m] = v.split(':').map(Number), m5 = m - m % 5;
    await pg.click(`${pop} [data-h="${h}"]`);
    await pg.click(`${pop} [data-m="${m5}"]`);
    for (let i = 0; i < m - m5; i++) await pg.click(`${pop} [data-d="1"]`);
  }
  await pg.click(`${pop} .tp-done`);
}

module.exports = { TEST_PIN_KEY, TEST_PIN, ROOT, INDEX, PAGE_URL, STUB, out, serve, fbMock, BUNDLED, BUNDLED_NANDED, eachPage, pick, setTime };
