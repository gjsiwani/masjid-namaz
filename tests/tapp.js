// The site as an app: installable (manifest, icons, no installability problems), works without internet (service worker
// sw.js), shows changes at once when online, falls back to the saved copy on a slow connection, and the Install button.
// Uses its own small server on a copy of the site, so the page can be changed, slowed down and switched off.
const { chromium, devices } = require('playwright');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { dbMock, ready, CITY, DATA, POSTER_FILE, POSTER_PATH } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const ROOT = path.join(__dirname, '..'), PORT = 8798, BASE = `http://localhost:${PORT}/`, AT = '2026-12-03T10:00:00Z';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'mjt-app-'));
for (const f of ['index.html', 'sw.js', 'sky.js', 'manifest.webmanifest', 'favicon.ico']) fs.copyFileSync(path.join(ROOT, f), path.join(SITE, f));
fs.cpSync(path.join(ROOT, 'icons'), path.join(SITE, 'icons'), { recursive: true });
const HALQA_POSTER = Object.values(DATA.programs).find(p => p.title === 'Halqa-e-Zikr-e-Ilahi').posters.p1.path;   // posters live in Cloudflare's storage: here every poster address shows the test poster
const INDEX = path.join(SITE, 'index.html'), ORIGINAL = fs.readFileSync(INDEX, 'utf8');
const version = v => fs.writeFileSync(INDEX, ORIGINAL.replace('<head>\n', `<head>\n<meta name="test-version" content="${v}">\n`));   // a "new deploy"
let srv = null, delay = 0;
const hits = {};   // requests per address that reached the server
function start() {
  srv = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]), file = path.join(SITE, p.endsWith('/') ? p + 'index.html' : p);
    hits[p] = (hits[p] || 0) + 1;
    if (POSTER_PATH.test(p)) { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-cache' }); return res.end(fs.readFileSync(POSTER_FILE)); }
    if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !TYPES[path.extname(file)]) { res.writeHead(404); return res.end(); }
    const send = () => { res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' }); res.end(fs.readFileSync(file)); };
    if (file === INDEX && delay) setTimeout(send, delay); else send();
  });
  return new Promise(r => srv.listen(PORT, r));
}
function stop() { return new Promise(r => { srv.close(r); srv.closeAllConnections(); }); }
const pngSize = f => { const b = fs.readFileSync(path.join(ROOT, f.split('?')[0])); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };   // icon address may carry ?v=

(async () => {
  version(1); await start();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await dbMock(ctx);
  await ctx.addInitScript(c => { try { localStorage.setItem('mjt-lang', 'en'); localStorage.setItem('mjt-city', c); } catch (e) {} }, CITY.Nanded);
  const errs = [];
  const open = async (hash = '') => {
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
    await pg.clock.install({ time: new Date(AT) });
    await pg.goto(BASE + hash); await ready(pg); await pg.waitForTimeout(300);
    return pg;
  };
  const marker = pg => pg.evaluate(() => (document.querySelector('meta[name="test-version"]') || {}).content);

  // 1. the manifest: what phones need to install the site as an app
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const icons = man.icons.map(i => ({ src: i.src, sizes: i.sizes, real: pngSize(i.src), purpose: i.purpose || 'any' }));
  chk('manifest: name, short name, start page, standalone app window, colours, icons 192 and 512 px (and a maskable one) at their real sizes, Programs shortcut',
    man.name && man.short_name && man.start_url === './' && man.scope === './' && man.display === 'standalone' && /^#[0-9A-F]{6}$/i.test(man.theme_color) &&
    icons.every(i => i.sizes === i.real) && icons.some(i => i.sizes === '192x192') && icons.some(i => i.sizes === '512x512' && i.purpose === 'any') &&
    icons.some(i => i.purpose === 'maskable') && man.shortcuts[0].url === './#programs' && pngSize(man.shortcuts[0].icons[0].src) === man.shortcuts[0].icons[0].sizes, { man, icons });
  const appleTitle = (ORIGINAL.match(/<meta name="apple-mobile-web-app-title" content="([^"]*)">/) || [])[1];
  chk('the installed app is called "Jamat Finder" (Android and computer: manifest name and short name; iPhone: home screen title)',
    man.name === 'Jamat Finder' && man.short_name === 'Jamat Finder' && appleTitle === 'Jamat Finder', { name: man.name, short: man.short_name, appleTitle });
  const CACHE = 'mjt-' + /var VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'))[1];   /* the service worker's current saved-files store */

  // 2. first visit: service worker in charge, the browser finds nothing missing for installing, and the files needed offline are saved
  let pg = await open();
  const sw = await pg.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise(r => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 3000); });   /* the worker takes charge a moment after it is active */
    return { scope: reg.scope, active: !!reg.active, controlled: !!navigator.serviceWorker.controller };
  });
  const cdp = await ctx.newCDPSession(pg);
  const inst = await cdp.send('Page.getInstallabilityErrors');
  chk('installable: service worker active and in charge of the page, the browser reports no installability problems',
    sw.active && sw.controlled && sw.scope === BASE && inst.installabilityErrors.length === 0, { sw, inst });
  let saved = null;
  for (let i = 0; i < 40 && !(saved && saved.missing.length === 0); i++) {
    await pg.waitForTimeout(250);
    saved = await pg.evaluate(async ([CACHE, POSTER]) => {
      const c = await caches.open(CACHE), keys = (await c.keys()).map(r => r.url), fonts = performance.getEntriesByType('resource').map(r => r.name).filter(u => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u));
      const want = ['./', 'sky.js', 'manifest.webmanifest', 'favicon.ico', 'icons/icon.svg', 'icons/icon-green.svg', 'icons/icon-192.png?v=2', 'icons/icon-512.png?v=2', 'icons/icon-maskable-512.png?v=2', 'icons/apple-touch-icon.png?v=2',
        POSTER].map(u => new URL(u, location.href).href).concat(fonts);
      return { count: keys.length, fonts: fonts.length, missing: want.filter(u => !keys.includes(u)) };
    }, [CACHE, HALQA_POSTER]);
  }
  chk('first visit saves what is needed offline: the page, its colours (sky.js), icons, the current posters (once the data has come) and the fonts in use', saved.missing.length === 0 && saved.count >= 10, saved);
  const snap = await pg.evaluate(() => { try { const s = JSON.parse(localStorage.getItem('mjt-db-v1')); return { masjids: Object.keys(s.masjid).length, programs: Object.keys(s.programs).length }; } catch (e) { return null; } });
  chk('first visit keeps a copy of the data on the phone (masjids, times and programmes)', snap && snap.masjids > 50 && snap.programs > 0, snap);
  await pg.close();

  // 3. no internet: the page opens from the saved copy and keeps working
  await stop(); await ctx.setOffline(true);
  pg = await open();
  const off = await pg.evaluate(() => ({ title: document.title, cards: document.querySelectorAll('#list .card').length, hero: document.getElementById('date').textContent.trim() }));
  await pg.evaluate(() => { location.hash = '#programs'; }); await pg.waitForTimeout(500);
  await pg.evaluate(() => document.querySelectorAll('#pvList .pc-media img').forEach(i => { i.loading = 'eager'; })); await pg.waitForTimeout(600);   // the images below the fold are lazy
  const offProg = await pg.evaluate(() => ({ cards: document.querySelectorAll('#pvList .pc').length, poster: [...document.querySelectorAll('#pvList .pc-media img')].map(i => i.complete && i.naturalWidth > 0) }));
  const msg = pg.locator('#pvList .pc', { hasText: 'Siddiq-e-Akbar' }).locator('.pc-msg');
  await msg.locator('summary').click(); await pg.waitForTimeout(200);
  const offMsg = await msg.evaluate(d => ({ open: d.open, text: d.querySelector('.pc-msg-t').textContent.slice(0, 80) })).catch(() => null);
  chk('no internet: the page opens from the saved copy (masjid list, date), Programs shows its poster, and the full message opens',
    off.title === 'Jamat Finder - Nanded' && off.cards > 0 && /2026/.test(off.hero) && offProg.cards > 0 && offProg.poster.length > 0 && offProg.poster.every(Boolean) &&
    offMsg && offMsg.open && offMsg.text.length > 20, { off, offProg, offMsg });
  await pg.close();
  // the short note: when the internet goes while the page is open, and when the page is opened without internet
  await ctx.setOffline(false); await start();
  pg = await open();
  await ctx.setOffline(true); await pg.waitForTimeout(300);
  const noteLive = await pg.evaluate(() => !document.getElementById('toast').hidden && document.getElementById('toastMsg').textContent);
  const notePos = await pg.evaluate(() => { const m = document.querySelector('#toast > div').getBoundingClientRect(), t = document.querySelector('.tabs-bottom').getBoundingClientRect(); return { noteBottom: Math.round(m.bottom), tabsTop: Math.round(t.top) }; });
  await pg.close();
  const pgOff = await ctx.newPage(); pgOff.on('pageerror', e => errs.push(e.message));
  await pgOff.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }); });   /* a phone opened with no network */
  await pgOff.clock.install({ time: new Date(AT) });
  await pgOff.goto(BASE); await ready(pgOff); await pgOff.waitForTimeout(1000);
  const noteStart = await pgOff.evaluate(() => !document.getElementById('toast').hidden && document.getElementById('toastMsg').textContent);
  await pgOff.close();
  chk('a short note says there is no internet and the saved timings are shown (when the internet goes, and when opened offline), above the bottom tabs',
    noteLive === 'No internet. Showing the saved timings.' && noteStart === noteLive && notePos.noteBottom <= notePos.tabsTop, { noteLive, noteStart, notePos });
  await ctx.setOffline(false);

  // 4. online: a changed page shows at once (internet first), not the saved copy
  version(2);
  pg = await open();
  const v2 = await marker(pg);
  await pg.close();
  chk('online, a new version of the page shows at once instead of the saved copy', v2 === '2', { v2 });
  // ... and so does a changed app manifest (a new icon or name), so installed apps pick it up
  const MAN = path.join(SITE, 'manifest.webmanifest'), MAN0 = fs.readFileSync(MAN, 'utf8');
  fs.writeFileSync(MAN, MAN0.replace('"name": "Jamat Finder",', '"name": "Jamat Finder", "x_test": 2,'));
  pg = await open();
  const manNow = await pg.evaluate(async () => (await (await fetch('manifest.webmanifest')).json()).x_test);
  await pg.close(); fs.writeFileSync(MAN, MAN0);
  chk('online, a changed app manifest (new icon or name) is read at once instead of the saved copy', manNow === 2, { manNow });

  // 5. slow internet: after about 4 seconds the saved copy opens; the newer page is saved in the background for next time
  version(3); delay = 7000;
  const t0 = Date.now();
  pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
  await pg.goto(BASE, { waitUntil: 'domcontentloaded' });
  const slowMs = Date.now() - t0, slowV = await marker(pg);
  await pg.waitForTimeout(4500);   // the slow answer arrives (7 s) and is saved
  await pg.close(); delay = 0;
  await stop(); await ctx.setOffline(true);
  pg = await open();
  const afterSlow = await marker(pg);
  await pg.close(); await ctx.setOffline(false); await start();
  chk('slow internet: the saved copy opens after about 4 s (not 7 s), and the newer page is saved for next time',
    slowMs >= 3500 && slowMs < 6000 && slowV === '2' && afterSlow === '3', { slowMs, slowV, afterSlow });

  // 5b. photos: a new poster (posters/<programme id>/<name>.jpg, whose name never changes) is fetched once, then always opened from
  // the saved copy; sending photos (/api/) and proof photos (/proofs/, admins only) are never saved
  const NEWP = 'posters/0f81c2aa-c4f8-45b2-ab67-f72c8c10b9cd/2026-12-20-testtest.jpg';
  pg = await open();
  const got = [];
  for (let i = 0; i < 3; i++) got.push(await pg.evaluate(u => fetch(u).then(r => r.ok && r.headers.get('content-type')), NEWP));
  const notSaved = await pg.evaluate(async CACHE => {
    await fetch('proofs/0f81c2aa-c4f8-45b2-ab67-f72c8c10b9cd/2026-12-20-aaaaaaaa.jpg').catch(() => null);
    await fetch('api/files?in=posters').catch(() => null);
    return (await (await caches.open(CACHE)).keys()).map(r => new URL(r.url).pathname).filter(p => /^\/(api|proofs)\//.test(p));
  }, CACHE);
  await pg.close();
  chk('a new poster is fetched once and then opened from the saved copy; /api/ and /proofs/ are never saved',
    got.every(t => t === 'image/jpeg') && hits['/' + NEWP] === 1 && notSaved.length === 0 && hits['/proofs/0f81c2aa-c4f8-45b2-ab67-f72c8c10b9cd/2026-12-20-aaaaaaaa.jpg'] === 1, { got, hits: hits['/' + NEWP], notSaved });

  // 6. the Install button: only when the browser offers to install; opens the browser's own prompt; a note once installed
  pg = await open();
  const ib = () => pg.evaluate(() => ({ hidden: document.getElementById('installBtn').hidden, toast: !document.getElementById('toast').hidden && document.getElementById('toastMsg').textContent }));
  const before = await ib();
  await pg.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompts = (window.__prompts || 0) + 1; }; window.dispatchEvent(e); });
  const offered = await ib();
  await pg.click('#installBtn'); await pg.waitForTimeout(100);
  const asked = await pg.evaluate(() => window.__prompts || 0), afterClick = await ib();
  await pg.evaluate(() => window.dispatchEvent(new Event('appinstalled'))); await pg.waitForTimeout(100);
  const installed = await ib();
  chk('Install button: hidden until the browser offers installing, then opens the browser\'s own prompt once and hides; "installed" note after installing',
    before.hidden && !offered.hidden && asked === 1 && afterClick.hidden && installed.hidden && installed.toast === 'App installed. It works without internet too.', { before, offered, asked, afterClick, installed });
  await pg.close();
  await ctx.close();

  // 7. iPhone: Safari never offers installing, so the button explains Share > Add to Home Screen; hidden when opened from the home screen
  const iph = async standalone => {
    const c = await b.newContext({ ...devices['iPhone 13'], reducedMotion: 'reduce' });
    await dbMock(c);
    await c.addInitScript(s => { try { localStorage.setItem('mjt-lang', 'en'); } catch (e) {} if (s) Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }); }, standalone);
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE); await ready(p);
    const hidden = await p.evaluate(() => document.getElementById('installBtn').hidden);
    let note = '';
    if (!hidden) { await p.click('#installBtn'); await p.waitForTimeout(100); note = await p.evaluate(() => document.getElementById('toastMsg').textContent); }
    await c.close();
    return { hidden, note };
  };
  const iphone = await iph(false), iphoneApp = await iph(true);
  chk('iPhone: the Install button explains Share > "Add to Home Screen"; no button when already opened from the home screen',
    !iphone.hidden && iphone.note === 'To install on iPhone: open this page in Safari, tap Share, then "Add to Home Screen".' && iphoneApp.hidden, { iphone, iphoneApp });

  // 8. the button in every language, and the top bar still fits on a small phone with all its buttons
  const langs = [];
  for (const [lang, w] of [['hing', 320], ['ur', 320], ['gu', 360], ['en', 1280]]) {
    const c = await b.newContext({ viewport: { width: w, height: 700 } });
    await dbMock(c);
    await c.addInitScript(l => { try { localStorage.setItem('mjt-lang', l); } catch (e) {} }, lang);
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE); await ready(p);
    langs.push(await p.evaluate(([lang, w]) => {
      document.getElementById('installBtn').hidden = false;   /* the fullest top bar: install, theme and language */
      const bar = document.querySelector('.topbar-in').getBoundingClientRect(), btns = [...document.querySelectorAll('.top-actions > .top-btn')].map(x => x.getBoundingClientRect());
      return { lang, w, label: document.querySelector('#installBtn .lbl').textContent, fits: btns.every(r => r.left >= bar.left - 1 && r.right <= bar.right + 1 && r.height <= 50), sideways: document.documentElement.scrollWidth > innerWidth };
    }, [lang, w]));
    await c.close();
  }
  const want = { hing: 'App install karein', ur: 'ایپ انسٹال کریں', gu: 'એપ ઇન્સ્ટોલ કરો', en: 'Install app' };
  chk('Install button in each language, and the top bar fits with all its buttons (320 px phones to laptop)', langs.every(l => l.label === want[l.lang] && l.fits && !l.sideways), langs);

  chk('no page errors', !errs.length, errs);
  await b.close(); await stop(); fs.rmSync(SITE, { recursive: true, force: true });
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
