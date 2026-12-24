// Shared paths, a small local server and a stand-in for the database, for the Playwright scripts in this folder.
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { LIVE_DB, CORS, APP_CHECK, appCheckMock } = require('./emu');

const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const PAGE_URL = pathToFileURL(INDEX).href;
const STUB = path.join(__dirname, 'leaflet-stub.js');
const out = name => path.join(__dirname, 'output', name);   // screenshots (git ignored)

// The data the tests use: today's data in the database's collections (cities, masjid, namaz, programs, ...)
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'db.json'), 'utf8'));
const data = () => JSON.parse(JSON.stringify(DATA));   // a fresh copy, to change in one test
const CITY = {};   // CITY.Mumbra = that city's id
Object.keys(DATA.cities).forEach(id => { CITY[DATA.cities[id].name] = id; });
const masjidId = (name, city) => Object.keys(DATA.masjid).find(id => DATA.masjid[id].name === name && (!city || DATA.masjid[id].city === CITY[city]));
const ILAHI = masjidId('Masjid-E-Ilahi', 'Nanded');   // the masjid the PIN tests use
const TEST_PIN = '123456';   // a PIN made earlier, with 6 digits (new ones have 8)
const pinHash = (id, pin) => crypto.createHash('sha256').update(id + ':' + pin).digest('hex');   // as stored in /pins
// Masjids with an exact location (map pin) in the data, in every city and in Nanded only
const located = city => Object.keys(DATA.masjid).filter(id => { const m = DATA.masjid[id]; return m.status === 'active' && m.location && (!city || m.city === CITY[city]); }).length;
const BUNDLED = located(), BUNDLED_NANDED = located('Nanded');

// index.html as served to the tests. Leaflet's integrity hashes are removed so the stub served in place of unpkg can load.
function pageHtml() {
  let html = fs.readFileSync(INDEX, 'utf8');
  const sri = /(css|js)\.integrity = '[^']*'; /g;
  if ((html.match(sri) || []).length !== 2) throw new Error('Leaflet integrity lines not found in index.html');
  return html.replace(sri, '');
}

// Files the page links to, served as they are: icons, the app manifest and sky.js (the page colours)
const TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8' };

// Serves / and /index.html (the page), /admin (the admin page), sky.js and the icon files. Posters are kept by the site's
// Cloudflare code, so here every poster address (posters/<programme id>/<name>.jpg) shows the test poster (POSTER_FILE).
// No other script (so no service worker: these tests always see the page fresh).
// worker: the address of the site's Cloudflare code on this computer (worker.js): /api/, /posters/ and /proofs/ are passed to it.
const POSTER_FILE = path.join(__dirname, 'fixtures', 'poster.jpg');
const POSTER_PATH = /^\/posters\/[A-Za-z0-9-]{8,40}\/[0-9a-z-]+\.jpg$/;
function serve(port, worker) {
  const srv = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (worker && /^\/(api|posters|proofs)\//.test(p)) {
      const u = new URL(req.url, worker);
      const fwd = http.request(u, { method: req.method, headers: Object.assign({}, req.headers, { host: u.host }) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      fwd.on('error', () => { res.writeHead(502); res.end(); });
      return req.pipe(fwd);
    }
    if (p === '/' || p === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(pageHtml());
    }
    if (POSTER_PATH.test(p)) {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      return res.end(fs.readFileSync(POSTER_FILE));
    }
    let file;
    try { file = path.join(ROOT, p === '/admin' ? 'admin.html' : decodeURIComponent(p)); } catch (e) { res.writeHead(400); return res.end(); }
    const type = p === '/sky.js' ? 'text/javascript; charset=utf-8' : TYPES[path.extname(file)];
    if (!type || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': type });
    res.end(fs.readFileSync(file));
  });
  return new Promise(resolve => srv.listen(port, () => resolve(srv)));
}

// A stand-in for the database: answers the page's requests to the live database from memory (the data above, or a test's
// own copy), the way Firebase does: /<collection>.json, ?orderBy="updatedAt"&startAt=<n> (rows changed since then) and
// ?shallow=true. By default saving and signing in are refused. With { writes: true } every save is accepted (no rules: a PIN
// is always right) and kept in memory, with Firebase's server time filled in, and signing in gives a test ID: for checks of
// what the page does around a save. The rules themselves are tested on the emulator (trules.js, tpin.js).
// Returns { db, gets, writes }: the data, the paths read and the saves made so far ([method, path, body]).
// opts.appCheck: the App Check mode for appCheckMock (emu.js); the result's appCheck tells which passes were sent.
async function dbMock(ctx, d, opts) {
  const db = d || data(), gets = [], writes = [], open = !!(opts && opts.writes), ac = await appCheckMock(ctx, opts && opts.appCheck);
  const parts = p => p.replace(/\.json$/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const at = path => { let v = db; for (const k of parts(path)) v = v && typeof v === 'object' ? v[k] : undefined; return v; };
  const sv = v => v && typeof v === 'object' ? (v['.sv'] === 'timestamp' ? Date.now() : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sv(x)]))) : v;
  const put = (path, v) => {
    const ks = parts(path); let o = db;
    if (!ks.length) { Object.keys(db).forEach(k => delete db[k]); Object.assign(db, v || {}); return; }
    for (const k of ks.slice(0, -1)) o = o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {};
    if (v === null) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = v;
  };
  await ctx.route(LIVE_DB + '/**', route => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    ac.passes.push([m, u.pathname, req.headers()['x-firebase-appcheck'] || '']);
    const json = (body, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body === undefined ? null : body) });
    if (m !== 'GET') {
      if (!open) return json({ error: 'Permission denied' }, 401);
      const body = sv(JSON.parse(req.postData() || 'null'));
      writes.push([m, u.pathname.replace(/\.json$/, ''), body]);
      if (m === 'PATCH') Object.keys(body).forEach(k => put(u.pathname.replace(/\.json$/, '') + '/' + k, body[k]));
      else put(u.pathname, m === 'DELETE' ? null : body);
      return json(body);
    }
    gets.push(u.pathname + u.search);
    let v = at(u.pathname);
    if (v && typeof v === 'object' && u.searchParams.get('orderBy') === '"updatedAt"' && u.searchParams.has('startAt')) {
      const from = Number(u.searchParams.get('startAt'));
      v = Object.fromEntries(Object.entries(v).filter(([, r]) => r && r.updatedAt >= from));
    }
    if (v && typeof v === 'object' && u.searchParams.get('shallow') === 'true') v = Object.fromEntries(Object.keys(v).map(k => [k, true]));
    return json(v);
  });
  const auth = route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const send = (body, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (!open) return send({ error: { message: 'NOT_IN_TESTS' } }, 400);
    return /securetoken/.test(req.url()) ? send({ user_id: 'test-uid', id_token: 'test-token', refresh_token: 'test-refresh', expires_in: '3600' })
      : send({ localId: 'test-uid', idToken: 'test-token', refreshToken: 'test-refresh', expiresIn: '3600' });
  };
  await ctx.route('https://identitytoolkit.googleapis.com/**', auth);
  await ctx.route('https://securetoken.googleapis.com/**', auth);
  return { db, gets, writes, appCheck: ac };
}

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
// person does: tap the button, then the choice. value = the option value in the hidden <select> (a city's name works too).
async function pick(pg, id, value) {
  if ((id === 'city' || id === 'pvCity') && CITY[value]) value = CITY[value];
  await pg.click(`#${id}Pick`);
  await pg.click(`#pickList [data-v="${value}"]`);
  await pg.waitForTimeout(150);
}

// The list opens sorted by the nearest jamat time, which changes with the clock. A test that looks for a masjid on the first page,
// or checks which masajid a page shows, puts it in list order first: the sort set as its picker does (the change redraws the list
// and the picker's button), without opening the picker, so it works on the Programs view too.
async function listOrder(pg) {
  await pg.evaluate(() => { const s = document.getElementById('sort'); if (s.value !== 'order') { s.value = 'order'; s.dispatchEvent(new Event('change')); } });
  await pg.waitForTimeout(100);
}

// The forms' time picker: set a time to "HH:MM" (24 h) or '-' (not known) by tapping: hour, the 5-minute step, then +1 minute
// as needed, then Done. key: 'fajr', 'zuhr', 'asr', 'isha', 'jumuah' (the 1st jamat on the Update form), 'jumuah2' (its 2nd),
// or a full key like 'u:isha.j2', 'u:fajr.azan', 'a:zuhr.j1' (Add a masjid), 'p:prog.start' (Add a programme).
// Settings (the gear in the top bar): choose a language or a theme there, then close Settings, as a person would.
async function chooseLang(pg, id) {
  await pg.click('#setBtn'); await pg.waitForTimeout(100);
  await pg.click(`#langMain [data-l="${id}"]`); await pg.waitForTimeout(150);
  await pg.click('#setClose'); await pg.waitForTimeout(100);
}
async function chooseTheme(pg, id) {
  await pg.click('#setBtn'); await pg.waitForTimeout(100);
  await pg.click(`#themeMain [data-th="${id}"]`); await pg.waitForTimeout(150);
  await pg.click('#setClose'); await pg.waitForTimeout(100);
}

async function setTime(pg, key, v) {
  const k = key.includes(':') ? key : 'u:' + (key === 'jumuah2' ? 'jumuah.j2' : key + '.j1'), pop = '.tp-pop:not([hidden])';
  await pg.click(`.tc[data-tk="${k}"]`);
  if (v === '-') await pg.click(`${pop} .tp-none`);
  else {
    const [h, m] = v.split(':').map(Number), m5 = m - m % 5;
    await pg.click(`${pop} [data-h="${h}"]`);
    await pg.click(`${pop} [data-m="${m5}"]`);
    for (let i = 0; i < m - m5; i++) await pg.click(`${pop} [data-d="1"]`);
  }
  await pg.click(`${pop} .tp-done`);
}

// Waits until the page has its data and shows the masjid list (or the Programs view)
async function ready(pg) {
  await pg.waitForFunction(() => { const b = document.getElementById('bootLoad'); return b && b.hidden && document.querySelector('#list .card, #pvList .pc, #empty:not([hidden])'); }, null, { timeout: 15000 });
}

module.exports = { ROOT, INDEX, PAGE_URL, STUB, out, DATA, data, CITY, masjidId, ILAHI, TEST_PIN, pinHash, BUNDLED, BUNDLED_NANDED, POSTER_FILE, POSTER_PATH, serve, dbMock, eachPage, pick, chooseLang, chooseTheme, listOrder, setTime, ready };
