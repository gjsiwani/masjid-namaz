const { chromium } = require('playwright'); const fs = require('fs'); const vm = require('vm'); const path = require('path');
const { ROOT, INDEX, STUB, out, serve, fbMock, BUNDLED_NANDED, eachPage, pick, setTime } = require('./helpers');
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
// a masjid's extra rows hold only its own azan times: times that follow the sun (sunrise, zawal, sahr, iftar, tahajjud ...) and
// the Maghrib azan go stale on a board, and the app works them out itself every day
const extraKeys = [...html.matchAll(/^\s*extras:\s*(\[.*\]),?\s*$/gm)].flatMap(m => [...m[1].matchAll(/\['([^']+)', '/g)].map(x => x[1]));
chk('masjid extras are only azan times (Fajr, Zuhr, Asr, Isha, Jumuah)', extraKeys.length > 0 && extraKeys.every(k => /^(Fajr|Zuhr|Asr|Isha|Jumuah) Azan$/.test(k)), [...new Set(extraKeys)]);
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
  const locs = await eachPage(pg, p => p.evaluate(() => ({ exact: [...document.querySelectorAll('#list .card .btn.map')].filter(a => /query=\d+\.\d+,\d+\.\d+/.test(a.href)).length, cards: document.querySelectorAll('#list .card').length })));
  const total = k => locs.reduce((n, x) => n + x[k], 0);
  chk('invalid/out-of-India remote location ignored', locs.length > 1 && total('exact') === BUNDLED_NANDED + 1, locs);
  const ks = await pg.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#list [data-upd]'), x => x.getAttribute('data-upd')));
  const other = ks.find(k => k !== KEY);
  const saveLoc = async (key, ll) => { await pg.click(`#list [data-upd="${key}"]`); await pg.waitForTimeout(300); await pg.click('#uTabL'); await pg.fill('#locPaste', ll); await pg.click('#uSave'); await pg.waitForTimeout(500); };
  await saveLoc(other, '19.2, 77.4');
  chk('a new location from the Update form: PUT to /location/<key>.json only (times unchanged)', puts.length === 1 && puts[0][0] === `https://fb.example.com/location/${other}.json` && JSON.parse(puts[0][1]).lat === 19.2, puts);
  chk('toast says it is shared', /Everyone will now see this/.test(await pg.textContent('#toastMsg')), await pg.textContent('#toastMsg'));
  putStatus = 500; const other2 = ks.filter(k => k !== KEY)[1];
  await saveLoc(other2, '19.3, 77.5');
  chk('failed PUT: the form stays, error shown, not saved', await pg.isVisible('#updBox') && (await pg.textContent('#uMsg')).length > 5 && !(await pg.isDisabled('#uSave')) && !(await pg.evaluate(k => (JSON.parse(localStorage.getItem('mjt-locations-v1')) || {})[k], other2)), await pg.textContent('#uMsg'));
  chk('no page errors (firebase)', pg.errs.length === 0, pg.errs);
  await pg.ctx.close();
  // all languages: near + the Update form (both parts), narrow screen (with the shared database: the Update button shows only then)
  pg = await mk('fb.html', 320, ctx => ctx.route('https://fb.example.com/**', fbMock));
  const ks2 = await pg.evaluate(() => document.querySelector('#list [data-upd]').getAttribute('data-upd'));
  const waLangs = [];
  for (const id of ids) {
    await pg.click('#langBtn'); await pg.waitForTimeout(60);
    await pg.click(`.lang-opt[data-l="${id}"]`); await pg.waitForTimeout(150);
    await pg.click('#nearBtn'); await pg.waitForTimeout(350);
    const ovNear = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    const nb = await pg.textContent('#nearM');
    await pg.click('#nearOff'); await pg.waitForTimeout(100);
    await pg.click(`#list [data-upd="${ks2}"]`); await pg.waitForTimeout(250);
    await pg.click('#u-jumuah2'); await pg.waitForTimeout(80);   /* the time picker open: its buttons must fit too */
    const look = () => pg.evaluate(() => { const d = document.querySelector('#updBox .dialog'); const txt = d.innerText; return { ov: d.scrollWidth > d.clientWidth + 1, page: document.documentElement.scrollWidth > innerWidth, raw: (txt.match(/\{\w+\}/g) || []).length, empties: Array.prototype.filter.call(d.querySelectorAll('[data-i]'), e => e.offsetParent !== null && !e.textContent.trim()).length, wa: /whatsapp|واٹس ایپ|વોટ્સએપ/i.test(txt) || !!d.querySelector('[href*="wa.me"]') }; });
    const times = await look();
    await pg.click('#uTabL'); await pg.waitForTimeout(150);
    await pg.fill('#locPaste', '19.139, 77.322'); await pg.click('#mapFind'); await pg.waitForTimeout(80);
    const info = await look();
    chk(`lang ${id}: no overflow (near / form: times with the picker open, location / page), no raw {x}, no empty labels`, !ovNear && !times.ov && !info.ov && !info.page && times.raw + info.raw === 0 && times.empties + info.empties === 0, { ovNear, times, info });
    if (info.wa || times.wa) waLangs.push(id);
    if (id === 'hing' || id === 'ur' || id === 'gu') { await pg.locator('#updBox .dialog').screenshot({ path: out(`m_${id}.png`) }); }
    await pg.click('#updCancel'); await pg.waitForTimeout(80);
  }
  chk('no WhatsApp in the Update form (all languages)', !waLangs.length, waLangs);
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
    await pick(dpg, 'city', city);
    const seen = await eachPage(dpg, p => p.evaluate(() => {   // every page of the list
      document.querySelectorAll('#list details').forEach(d => { d.open = true; });
      return { txt: document.body.innerText, wa: !!document.querySelector('a[href*="wa.me"]'), rows: [...document.querySelectorAll('#list details dt')].map(x => x.textContent) };
    }));
    const odd = seen.flatMap(x => x.rows).filter(r => /Exact Location|Map Link|Tahajjud|Sahr|Iftar|Maghrib Azan|Sunrise|Zawal|Gurub|Makrooh/i.test(r));
    if (odd.length) leaks.push(city + ': ' + [...new Set(odd)].join(', '));
    if (seen.some(x => /dummy|placeholder|00000 00000/i.test(x.txt))) leaks.push(city);
    if (seen.some(x => /whatsapp/i.test(x.txt) || x.wa)) waCities.push(city);
  }
  chk('no dummy or placeholder data shown; Full Details has no location rows (the buttons do that) and no sun-based board times', !leaks.length, leaks);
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
  // Update: one button on every masjid card, only with the shared database (fb.html, a fake one here); none in the top bar
  const nodb = await mk('index.html', 400);
  const upg = await mk('fb.html', 400, async ctx => {
    await ctx.clock.install({ time: new Date('2026-12-02T04:30:00Z') });   // 10 AM IST: the checks use that day's prayer times
    await ctx.route('https://fb.example.com/**', fbMock);
  });
  const edits = p => p.evaluate(() => ({ upd: document.querySelectorAll('#list [data-upd]').length, loc: document.querySelectorAll('#list [data-loc]').length, top: !!document.getElementById('adminBtn'),
    note: !document.getElementById('sync').hidden, cards: document.querySelectorAll('#list .card').length }));
  const e0 = await edits(nodb), e1 = await edits(upg);
  await nodb.click('#nearBtn'); await nodb.waitForTimeout(300);
  const nearNote = await nodb.textContent('#nearM');
  chk('without the shared database: no Update button; with it, one per masjid card (no separate location button, nothing in the top bar, no "Live" note)',
    e0.upd === 0 && e0.cards > 0 && e1.upd === e1.cards && e0.loc + e1.loc === 0 && !e0.top && !e1.top && !e0.note && !e1.note && !/Update masjid/.test(nearNote) && !nodb.errs.length, { e0, e1, nearNote });
  await nodb.ctx.close();
  const down = await mk('fb.html', 400, ctx => ctx.route('https://fb.example.com/**', r => r.abort()));
  const dn = await down.evaluate(() => ({ shown: !document.getElementById('sync').hidden, txt: document.getElementById('syncTxt').textContent }));
  chk('the database note shows only when the database cannot be reached', dn.shown && dn.txt === 'Cannot reach the internet or server. Showing the last saved times.', dn);
  await down.ctx.close();
  const ukey = await upg.getAttribute('#list .card [data-upd]', 'data-upd');
  await upg.click(`#list [data-upd="${ukey}"]`); await upg.waitForTimeout(150);
  const uf = await upg.evaluate(() => ({ open: !document.getElementById('updBox').hidden, focus: document.activeElement.id, pw: [].filter.call(document.querySelectorAll('input[type="password"]'), e => e.offsetParent !== null).length }));   // the PIN box exists but stays hidden when the PIN check is off
  await setTime(upg, 'fajr', '05:55'); await upg.click('#uSave'); await upg.waitForTimeout(300);
  const us = await upg.evaluate(k => ({ closed: document.getElementById('updBox').hidden, card: (document.querySelector('#list [data-key="' + k + '"]') || {}).textContent || '' }), ukey);
  chk('Update opens the masjid\'s form straight away (no password needed here) and saves a picked time', uf.open && uf.focus === 'uTabT' && uf.pw === 0 && us.closed && us.card.includes('5:55') && !upg.errs.length, { uf, closed: us.closed, errs: upg.errs });
  const um = await upg.evaluate(k => ({ times: [...document.querySelectorAll('#uTimes .tp-btn')].map(e => e.id), typing: document.querySelectorAll('#uPaneT input').length, saved: Object.keys(((JSON.parse(localStorage.getItem('mjt-nanded-updates-v2')) || {})[k] || {}).t || {}) }), ukey);
  chk('times are picked, not typed; no Maghrib among them, and no Maghrib time is saved (it comes from the city)', um.times.join() === 'u-fajr,u-zuhr,u-asr,u-isha,u-jumuah,u-jumuah2' && um.typing === 0 && um.saved.join() === 'fajr,zuhr,asr,isha', um);
  await upg.click(`#list [data-upd="${ukey}"]`); await upg.waitForTimeout(100); await upg.keyboard.press('Escape'); await upg.waitForTimeout(100);
  chk('Escape closes the form and focus goes back to the masjid\'s Update button', await upg.evaluate(k => document.getElementById('updBox').hidden && document.activeElement.getAttribute('data-upd') === k, ukey));
  // the picker offers only times inside each prayer's own time (Nanded, 2 Dec 2026); a 2nd Jumuah before the 1st is refused
  await upg.click(`#list [data-upd="${ukey}"]`); await upg.waitForTimeout(100);
  const hours = async k => { await upg.click('#u-' + k); const r = await upg.evaluate(x => ({ head: document.querySelector('#tpp-' + x + ' .tp-h').textContent, h: [...document.querySelectorAll('#tpp-' + x + ' [data-h]')].map(b => b.textContent).join() }), k); await upg.click(`#tpp-${k} .tp-done`); return r; };
  const hf = await hours('fajr'), hi = await hours('isha'), hz = await hours('zuhr');
  chk('Fajr offers only 5 and 6 AM, Zuhr 12 to 4 PM, Isha 6 to 11 PM', hf.head === 'Hour (AM)' && hf.h === '5,6' && hz.head === 'Hour (PM)' && hz.h === '12,1,2,3,4' && hi.head === 'Hour (PM)' && hi.h === '6,7,8,9,10,11', { hf, hz, hi });
  await upg.click('#u-asr'); await upg.click('#tpp-asr [data-h="16"]'); await upg.click('#tpp-asr [data-m="45"]'); await upg.click('#tpp-asr [data-d="1"]'); await upg.click('#tpp-asr [data-d="1"]'); await upg.click('#tpp-asr [data-d="-1"]');
  const pa = await upg.evaluate(() => ({ now: document.querySelector('#tpp-asr .tp-now').textContent, row: document.getElementById('u-asr').textContent }));
  await upg.click('#tpp-asr .tp-none'); const pn = await upg.evaluate(() => document.getElementById('u-asr').textContent);
  await upg.keyboard.press('Escape'); await upg.waitForTimeout(100);
  const pe = await upg.evaluate(() => ({ form: !document.getElementById('updBox').hidden, pop: !document.getElementById('tpp-asr').hidden, focus: document.activeElement.id }));
  chk('time picker: hour 4, minute 45, +1 +1 -1 = 4:46 PM (shown on the row too); "Not known" clears it; Escape closes only the picker, focus on its row',
    pa.now === '4:46 PM' && pa.row === '4:46 PM' && pn === 'Not known' && pe.form && !pe.pop && pe.focus === 'u-asr', { pa, pn, pe });
  await setTime(upg, 'asr', '16:30');
  await setTime(upg, 'jumuah', '14:30'); await setTime(upg, 'jumuah2', '13:00');
  await upg.click('#uSave'); await upg.waitForTimeout(150);
  const f3 = await upg.evaluate(() => ({ open: !document.getElementById('updBox').hidden, msg: document.getElementById('uMsg').textContent, focus: document.activeElement.id }));
  chk('a 2nd Jumuah before the 1st is refused', f3.open && f3.msg === 'The 2nd Jumuah jamat should be after the 1st.' && f3.focus === 'u-jumuah2', f3);
  await upg.click('#uTabL');
  await upg.fill('#u-area', 'x'.repeat(200));
  const areaLen = (await upg.inputValue('#u-area')).length;
  await upg.fill('#u-area', 'Hyder Bagh');
  await upg.click('#uTabT'); await setTime(upg, 'jumuah2', '14:45');
  await upg.click('#uSave'); await upg.waitForTimeout(300);
  const f4 = { open: await upg.isVisible('#updBox') };
  chk('area (now with the location) is limited to 80 letters; valid times save', areaLen === 80 && !f4.open && !upg.errs.length, { areaLen, f4, errs: upg.errs });
  await upg.ctx.close();
  // keyboard focus stays inside an open popup; the page behind cannot be reached, and works again after closing
  const fpg = await mk('fb.html', 400, ctx => ctx.route('https://fb.example.com/**', fbMock));   // with the database, so the Update buttons show
  const popups = [['#langBtn', '#langBox', 'langBtn'], ['#list .card [data-upd]', '#updBox', null], ['#yearBtn', '#yearBox', 'yearBtn'], ['#calBtn', '#calBox', 'calBtn'],
    ['#cityPick', '#pickBox', 'cityPick'], ['#areaPick', '#pickBox', 'areaPick']];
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
