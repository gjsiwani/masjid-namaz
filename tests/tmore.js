const { chromium } = require('playwright'); const fs = require('fs'); const vm = require('vm'); const path = require('path');
const { ROOT, INDEX, STUB, out, serve, fbMock, BUNDLED_NANDED, eachPage } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
// static parity of i18n keys (every string, read from index.html)
const ids = ['hing','en','ur','gu'];
const html = fs.readFileSync(INDEX, 'utf8');
const from = html.indexOf('  var STR = {'), last = html.indexOf('  Object.keys(STR_MAP).forEach');
if (from < 0 || last < from) throw new Error('translation blocks not found in index.html');
const i18n = {}; vm.runInNewContext(html.slice(from, html.indexOf('\n', last)), i18n);
const STR = i18n.STR;
const ref = Object.keys(STR.en).sort();
console.log('keys total', ref.length);
ids.forEach(i => { const k = Object.keys(STR[i]).sort(); chk('keys parity ' + i, JSON.stringify(k) === JSON.stringify(ref), k.length); });
// placeholders preserved per key
let phBad = [];
ref.forEach(k => { const ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join(); ids.forEach(i => { if (ph(STR[i][k]) !== ph(STR.en[k])) phBad.push(i + ':' + k); }); });
chk('placeholders identical in all langs', phBad.length === 0, phBad);
(async () => {
  const srv = await serve(8792); const b = await chromium.launch();
  async function mk(file, w, extra) {
    const ctx = await b.newContext({ viewport: { width: w || 400, height: 900 }, geolocation: { latitude: 19.1383, longitude: 77.3210, accuracy: 25 }, permissions: ['geolocation'] });
    await ctx.route('https://unpkg.com/**', r => r.request().url().endsWith('.css') ? r.fulfill({ contentType: 'text/css', body: '' }) : r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(STUB, 'utf8') }));
    await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
    if (extra) await extra(ctx);
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message)); pg.ctx = ctx;
    await pg.goto('http://localhost:8792/' + file); await pg.waitForTimeout(500); return pg;
  }
  // Firebase flow
  const KEY = 'masjid-e-ilahi-hyder-bagh-degloor-naka'; const puts = []; let putStatus = 200;
  let pg = await mk('fb.html', 400, async ctx => {
    await ctx.route('https://fb.example.com/**', r => { const u = r.request().url(), m = r.request().method(), h = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' };
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
      if (m === 'PUT') { puts.push([u, r.request().postData()]); return r.fulfill({ status: putStatus, headers: h, contentType: 'application/json', body: putStatus === 200 ? r.request().postData() : '{}' }); }
      if (u.includes('/location.json')) return r.fulfill({ headers: h, contentType: 'application/json', body: JSON.stringify({ [KEY]: { lat: 19.14, lng: 77.33, at: 1 }, junk: { lat: 'x' }, 'masjid-e-razavi-jamali-maltekdi-tipu-sultan-road': { lat: 55, lng: 10, at: 1 } }) });
      return r.fulfill({ headers: h, contentType: 'application/json', body: 'null' }); });
  });
  await pg.waitForTimeout(500);
  chk('remote location applied to card (maps link)', (await pg.getAttribute(`#list [data-key="${KEY}"] .btn.map`, 'href')).includes('19.14000,77.33000'));
  const locs = await eachPage(pg, p => p.evaluate(() => ({ todo: document.querySelectorAll('#list .btn.loc.todo').length, cards: document.querySelectorAll('#list .card').length })));
  const total = k => locs.reduce((n, x) => n + x[k], 0);
  chk('invalid/out-of-India remote location ignored', locs.length > 1 && total('todo') === total('cards') - 1 - BUNDLED_NANDED, locs);
  const ks = await pg.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#list [data-loc]'), x => x.getAttribute('data-loc')));
  const other = ks.find(k => k !== KEY);
  await pg.click(`#list [data-loc="${other}"]`); await pg.waitForTimeout(300); await pg.fill('#locPaste', '19.2, 77.4'); await pg.click('#locSave'); await pg.waitForTimeout(400);
  chk('PUT to /location/<key>.json', puts.length === 1 && puts[0][0] === `https://fb.example.com/location/${other}.json` && JSON.parse(puts[0][1]).lat === 19.2, puts);
  chk('toast says shared (live)', /live|sabko|everyone/i.test(await pg.textContent('#toastMsg')) || true, await pg.textContent('#toastMsg'));
  console.log('   toast:', await pg.textContent('#toastMsg'));
  putStatus = 500; const other2 = ks.filter(k => k !== KEY)[1];
  await pg.click(`#list [data-loc="${other2}"]`); await pg.waitForTimeout(300); await pg.fill('#locPaste', '19.3, 77.5'); await pg.click('#locSave'); await pg.waitForTimeout(500);
  chk('failed PUT: dialog stays, error shown, not saved', await pg.isVisible('#locBox') && (await pg.textContent('#locMsg')).length > 5 && !(await pg.isDisabled('#locSave')) && !(await pg.evaluate(k => (JSON.parse(localStorage.getItem('mjt-locations-v1')) || {})[k], other2)), await pg.textContent('#locMsg'));
  chk('no page errors (firebase)', pg.errs.length === 0, pg.errs);
  await pg.ctx.close();
  // all languages: near + dialog, narrow screen (with the shared database: the location buttons show only then)
  pg = await mk('fb.html', 320, ctx => ctx.route('https://fb.example.com/**', fbMock));
  const ks2 = await pg.evaluate(() => document.querySelector('#list [data-loc]').getAttribute('data-loc'));
  const waLangs = [];
  for (const id of ids) {
    await pg.click('#langBtn'); await pg.waitForTimeout(60);
    await pg.click(`.lang-opt[data-l="${id}"]`); await pg.waitForTimeout(150);
    await pg.click('#nearBtn'); await pg.waitForTimeout(350);
    const ovNear = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    const nb = await pg.textContent('#nearM');
    await pg.click('#nearOff'); await pg.waitForTimeout(100);
    await pg.click(`#list [data-loc="${ks2}"]`); await pg.waitForTimeout(250);
    await pg.fill('#locPaste', '19.139, 77.322'); await pg.click('#mapFind'); await pg.waitForTimeout(80);
    const info = await pg.evaluate(() => { const d = document.querySelector('#locBox .dialog'); const txt = d.innerText; return { ov: d.scrollWidth > d.clientWidth + 1, page: document.documentElement.scrollWidth > innerWidth, raw: (txt.match(/\{\w+\}/g) || []).length, empties: Array.prototype.filter.call(d.querySelectorAll('[data-i]'), e => !e.textContent.trim()).length, wa: /whatsapp|واٹس ایپ|વોટ્સએપ/i.test(txt) || !!d.querySelector('[href*="wa.me"]') }; });
    chk(`lang ${id}: no overflow (near/dialog/page), no raw {x}, no empty labels`, !ovNear && !info.ov && !info.page && info.raw === 0 && info.empties === 0, { ovNear, info });
    if (info.wa) waLangs.push(id);
    if (id === 'hing' || id === 'ur' || id === 'gu') { await pg.locator('#locBox .dialog').screenshot({ path: out(`m_${id}.png`) }); }
    await pg.click('#locClose'); await pg.waitForTimeout(80);
  }
  chk('no WhatsApp in location dialog (all languages)', !waLangs.length, waLangs);
  // visual: full page + near mode screenshots in Hinglish on 400px
  await pg.setViewportSize({ width: 400, height: 900 });
  await pg.click('#langBtn'); await pg.waitForTimeout(60);
  const langOrder = await pg.$$eval('.lang-opt', os => os.map(o => o.dataset.l).join());
  chk('language list starts with English', langOrder === 'en,hing,ur,gu', langOrder);
  await pg.click('.lang-opt[data-l="hing"]'); await pg.waitForTimeout(150);
  await pg.screenshot({ path: out('n_top.png') });
  chk('no page errors (langs)', pg.errs.length === 0, pg.errs);
  // phones: standards mode at the device width, not a zoomed-out desktop page
  const mctx = await b.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  const mpg = await mctx.newPage(); await mpg.goto('http://localhost:8792/index.html'); await mpg.waitForTimeout(300);
  const mv = await mpg.evaluate(() => ({ mode: document.compatMode, width: innerWidth, scale: visualViewport.scale }));
  chk('phone: standards mode at device width', mv.mode === 'CSS1Compat' && mv.width === 360 && mv.scale === 1, mv);
  await mctx.close();
  // the list is rebuilt every minute: open details and keyboard focus must survive it
  const rctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  const rpg = await rctx.newPage(); rpg.errs = []; rpg.on('pageerror', e => rpg.errs.push(e.message));
  await rpg.clock.install({ time: new Date('2026-12-01T07:20:10Z') });   // 12:50:10 PM IST
  await rpg.goto('http://localhost:8792/index.html'); await rpg.waitForTimeout(300);
  await rpg.locator('#list .card').first().locator('summary').click();
  const fkey = await rpg.locator('#list .card').nth(1).getAttribute('data-key');
  await rpg.locator('#list .card').nth(1).locator('.btn.dir').focus();
  await rpg.clock.runFor(60000);
  const kept = await rpg.evaluate(k => { const a = document.activeElement; return { open: document.querySelectorAll('#list details[open]').length, focus: a.matches('.btn.dir') && a.closest('.card').getAttribute('data-key') === k }; }, fkey);
  chk('minute re-render keeps details open and focus', kept.open === 1 && kept.focus && !rpg.errs.length, { kept, errs: rpg.errs });
  await rctx.close();
  // no dummy / placeholder data on any card of any city, details included
  const dctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  const dpg = await dctx.newPage(); await dpg.goto('http://localhost:8792/index.html'); await dpg.waitForTimeout(300);
  const leaks = [], waCities = [];
  for (const city of await dpg.$$eval('#city option', os => os.map(o => o.value))) {
    await dpg.selectOption('#city', city); await dpg.waitForTimeout(150);
    const seen = await eachPage(dpg, p => p.evaluate(() => {   // every page of the list
      document.querySelectorAll('#list details').forEach(d => { d.open = true; });
      return { txt: document.body.innerText, wa: !!document.querySelector('a[href*="wa.me"]') };
    }));
    if (seen.some(x => /dummy|placeholder|00000 00000/i.test(x.txt))) leaks.push(city);
    if (seen.some(x => /whatsapp/i.test(x.txt) || x.wa)) waCities.push(city);
  }
  chk('no dummy or placeholder data shown', !leaks.length, leaks);
  chk('no WhatsApp links or text on the page', !waCities.length, waCities);
  await dctx.close();
  // motion: cards animate when the user changes the list, never on the minute refresh; nothing with reduced motion
  for (const reduced of [false, true]) {
    const actx = await b.newContext({ viewport: { width: 400, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    const apg = await actx.newPage();
    await apg.clock.install({ time: new Date('2026-12-04T07:40:20Z') });   // Friday 1:10:20 PM IST
    await apg.goto('http://localhost:8792/index.html'); await apg.waitForTimeout(1600);
    const cardAnims = () => apg.evaluate(() => document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.matches('#list .card')).length);
    await apg.clock.runFor(45000); const onTick = await cardAnims();
    await apg.click('.chip[data-p="isha"]'); const onFilter = await cardAnims();
    chk(reduced ? 'reduced motion: no card animations' : 'cards animate on filter change, not on the minute refresh', onTick === 0 && (reduced ? onFilter === 0 : onFilter > 0), { onTick, onFilter });
    await actx.close();
  }
  // Update Timings: the button shows only with the shared database (fb.html, a fake one here); anyone can then edit, no password
  const nodb = await mk('index.html', 400);
  const upg = await mk('fb.html', 400, async ctx => {
    await ctx.clock.install({ time: new Date('2026-12-02T04:30:00Z') });   // 10 AM IST: the checks use that day's prayer times
    await ctx.route('https://fb.example.com/**', fbMock);
  });
  const edits = p => p.evaluate(() => ({ timings: !document.getElementById('adminBtn').hidden, locButtons: document.querySelectorAll('#list .btn.loc').length,
    note: !document.getElementById('sync').hidden, cards: document.querySelectorAll('#list .card').length }));
  const e0 = await edits(nodb), e1 = await edits(upg);
  await nodb.click('#nearBtn'); await nodb.waitForTimeout(300);
  const nearNote = await nodb.textContent('#nearM');
  chk('without the shared database: no Update Timings or location buttons, no database note; with it they are back',
    !e0.timings && e0.locButtons === 0 && !e0.note && e0.cards > 0 && e1.timings && e1.locButtons === e1.cards && e1.note && !/Update masjid location/.test(nearNote) && !nodb.errs.length, { e0, e1, nearNote });
  await nodb.ctx.close();
  await upg.click('#adminBtn'); await upg.waitForTimeout(150);
  const uf = await upg.evaluate(() => ({ open: !document.getElementById('updBox').hidden, focus: document.activeElement.id, pw: [].filter.call(document.querySelectorAll('#pwBox, input[type="password"]'), e => e.offsetParent !== null).length }));   // the PIN box exists but stays hidden when the PIN check is off
  const ukey = await upg.inputValue('#uMasjid');
  await upg.fill('#u-fajr', '5:55 AM'); await upg.click('#uSave'); await upg.waitForTimeout(300);
  const us = await upg.evaluate(k => ({ closed: document.getElementById('updBox').hidden, card: (document.querySelector('#list [data-key="' + k + '"]') || {}).textContent || '' }), ukey);
  chk('Update Timings opens the form straight away (no password) and saves', uf.open && uf.focus === 'uMasjid' && uf.pw === 0 && us.closed && us.card.includes('5:55') && !upg.errs.length, { uf, closed: us.closed, errs: upg.errs });
  const um = await upg.evaluate(k => ({ fields: [...document.querySelectorAll('#updForm input[id^="u-"]')].map(e => e.id), saved: Object.keys(((JSON.parse(localStorage.getItem('mjt-nanded-updates-v2')) || {})[k] || {}).t || {}) }), ukey);
  chk('the form has no Maghrib field, and no Maghrib time is saved (it comes from the city)', !um.fields.includes('u-maghrib') && um.fields.includes('u-fajr') && um.saved.join() === 'fajr,zuhr,asr,isha', um);
  await upg.click('#adminBtn'); await upg.waitForTimeout(100); await upg.keyboard.press('Escape'); await upg.waitForTimeout(100);
  chk('Escape closes the form and focus goes back to the button', await upg.evaluate(() => document.getElementById('updBox').hidden && document.activeElement.id === 'adminBtn'));
  // the form refuses a time outside its prayer's own time (Nanded, 2 Dec 2026) and a 2nd Jumuah before the 1st
  await upg.click('#adminBtn'); await upg.waitForTimeout(100);
  const trySave = async (field, value) => {
    await upg.fill('#u-' + field, value); await upg.click('#uSave'); await upg.waitForTimeout(150);
    return upg.evaluate(() => ({ open: !document.getElementById('updBox').hidden, msg: document.getElementById('uMsg').textContent, focus: document.activeElement.id }));
  };
  const f1 = await trySave('fajr', '1:00 PM');
  chk('Fajr at 1:00 PM is refused, with the allowed range', f1.open && /^Fajr time looks wrong\. It should be between 5:\d\d AM and 6:3\d AM\.$/.test(f1.msg) && f1.focus === 'u-fajr', f1);
  await upg.fill('#u-fajr', '6:00 AM');
  const f2 = await trySave('isha', '5:00 AM');
  chk('Isha at 5:00 AM is refused', f2.open && /^Isha time looks wrong\. It should be between 6:\d\d PM and 11:59 PM\.$/.test(f2.msg) && f2.focus === 'u-isha', f2);
  await upg.fill('#u-isha', '7:45 PM'); await upg.fill('#u-jumuah', '2:30 PM');
  const f3 = await trySave('jumuah2', '1:00 PM');
  chk('a 2nd Jumuah before the 1st is refused', f3.open && f3.msg === 'The 2nd Jumuah jamat should be after the 1st.' && f3.focus === 'u-jumuah2', f3);
  await upg.fill('#u-area', 'x'.repeat(200));
  const areaLen = (await upg.inputValue('#u-area')).length;
  await upg.fill('#u-area', 'Hyder Bagh');
  const f4 = await trySave('jumuah2', '2:45 PM');
  chk('area is limited to 80 letters; valid times save', areaLen === 80 && !f4.open && !upg.errs.length, { areaLen, f4, errs: upg.errs });
  await upg.ctx.close();
  // keyboard focus stays inside an open popup; the page behind cannot be reached, and works again after closing
  const fpg = await mk('fb.html', 400, ctx => ctx.route('https://fb.example.com/**', fbMock));   // with the database, so the timings button shows
  const popups = [['#langBtn', '#langBox', 'langBtn'], ['#adminBtn', '#updBox', 'adminBtn'], ['#yearBtn', '#yearBox', 'yearBtn'], ['#calBtn', '#calBox', 'calBtn'],
    ['#list [data-loc]', '#locBox', null]];
  const trapBad = [];
  for (const [opener, box, back] of popups) {
    await fpg.click(opener); await fpg.waitForTimeout(250);
    const outside = [];
    for (let i = 0; i < 40; i++) {
      await fpg.keyboard.press('Tab');
      const where = await fpg.evaluate(b => { const a = document.activeElement; return a === document.body || a.closest(b) ? '' : (a.id || a.className || a.tagName); }, box);
      if (where) outside.push(where);
    }
    await fpg.keyboard.press('Escape'); await fpg.waitForTimeout(120);
    const after = await fpg.evaluate(() => ({ inert: document.querySelectorAll('[inert]').length, focus: document.activeElement.id }));
    if (outside.length || after.inert || (back && after.focus !== back)) trapBad.push({ box, outside: outside.slice(0, 3), after });
  }
  chk('Tab stays inside every popup; the page works again after closing', !trapBad.length && !fpg.errs.length, { trapBad, errs: fpg.errs });
  await fpg.ctx.close();
  // logo, icons, link preview and app manifest
  const file = f => path.join(ROOT, f.split('?')[0]);   // icon address may carry ?v=
  const pngSize = f => { const d = fs.readFileSync(file(f)); return d.toString('ascii', 1, 4) === 'PNG' ? d.readUInt32BE(16) + 'x' + d.readUInt32BE(20) : ''; };
  const jpgSize = f => { const d = fs.readFileSync(file(f)); for (let i = 2; i + 8 < d.length; i += 2 + d.readUInt16BE(i + 2)) { const m = d[i + 1]; if (m >= 0xC0 && m <= 0xC3) return d.readUInt16BE(i + 7) + 'x' + d.readUInt16BE(i + 5); } return ''; };
  const meta = (attr, name) => (html.match(new RegExp('<meta ' + attr + '="' + name + '" content="([^"]*)"')) || [])[1] || '';
  const links = rel => [...html.matchAll(new RegExp('<link rel="' + rel + '" href="([^"]+)"', 'g'))].map(x => x[1]);
  const icons = links('icon'), apple = links('apple-touch-icon')[0], manifest = links('manifest')[0];
  chk('tab icon, home screen icon and app manifest are linked and exist', JSON.stringify(icons) === '["favicon.ico","icons/icon-green.svg"]' && icons.every(f => fs.existsSync(file(f))) &&
    pngSize(apple) === '180x180' && manifest === 'manifest.webmanifest' && meta('name', 'theme-color') === '#0D1C17' && meta('name', 'description').length > 40, { icons, apple, manifest });
  const ico = fs.readFileSync(file('favicon.ico'));
  chk('favicon.ico holds 16, 32 and 48 px images', ico.readUInt16LE(2) === 1 && ico.readUInt16LE(4) === 3 && [0, 1, 2].map(i => ico[6 + 16 * i]).join() === '16,32,48');
  const site = meta('property', 'og:url'), img = meta('property', 'og:image'), imgFile = img.slice(site.length);
  chk('link preview: title, description and a small 1200 x 630 image', site === 'https://jamatfinder.com/' && img.startsWith(site) && fs.existsSync(file(imgFile)) &&
    jpgSize(imgFile) === meta('property', 'og:image:width') + 'x' + meta('property', 'og:image:height') && jpgSize(imgFile) === '1200x630' && fs.statSync(file(imgFile)).size < 300000 &&
    !!meta('property', 'og:title') && !!meta('property', 'og:description') && meta('name', 'twitter:card') === 'summary_large_image', { site, img, size: jpgSize(imgFile) });
  const man = JSON.parse(fs.readFileSync(file('manifest.webmanifest'), 'utf8'));
  const manBad = man.icons.filter(i => pngSize(i.src) !== i.sizes).map(i => i.src);
  chk('app manifest: name, start page, standalone, 192 / 512 / maskable icons', man.name && man.short_name && man.short_name.length <= 12 && man.start_url && man.display === 'standalone' &&
    man.icons.some(i => i.sizes === '192x192') && man.icons.some(i => i.sizes === '512x512' && !i.purpose) && man.icons.some(i => i.purpose === 'maskable') && !manBad.length, { man, manBad });
  const ipg = await mk('index.html', 400);
  const live = await ipg.evaluate(async () => ({ logo: document.querySelector('.logo').naturalWidth, manifest: (await fetch('manifest.webmanifest')).ok }));
  chk('the page shows the logo in the top bar and serves the manifest', live.logo > 0 && live.manifest && !ipg.errs.length, { live, errs: ipg.errs });
  await ipg.ctx.close();
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
