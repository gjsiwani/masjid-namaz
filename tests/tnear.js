const { chromium } = require('playwright'); const fs = require('fs');
const { STUB, serve, fbMock, BUNDLED, BUNDLED_NANDED, eachPage } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
(async () => {
  const srv = await serve(8791); const URL = 'http://localhost:8791/fb.html';   // with a (fake) shared database: the location buttons show only then
  const b = await chromium.launch();
  async function mk(geo, perms) {
    const ctx = await b.newContext({ viewport: { width: 400, height: 900 }, geolocation: geo, permissions: perms ? ['geolocation'] : [] });
    await ctx.route('https://unpkg.com/**', r => r.request().url().endsWith('.css') ? r.fulfill({ contentType: 'text/css', body: '' }) : r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(STUB, 'utf8') }));
    await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
    await ctx.route('https://fb.example.com/**', fbMock);
    ctx.nomReq = []; ctx.ovReq = [];
    await ctx.route('https://nominatim.openstreetmap.org/**', r => { ctx.nomReq.push(r.request().url()); r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ lat: '19.15', lon: '77.31', display_name: 'Vazirabad, Nanded <b>x</b>' }, { lat: '51.5', lon: '-0.1', display_name: 'London' }]) }); });
    await ctx.route('https://overpass-api.de/**', r => { ctx.ovReq.push(r.request().postData()); r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ elements: [{ type: 'node', lat: 19.1401, lon: 77.3222, tags: { name: '<img src=x onerror=alert(1)>Masjid A' } }, { type: 'way', center: { lat: 19.1405, lon: 77.3230 }, tags: {} }] }) }); });
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message)); pg.ctx = ctx;
    await pg.goto(URL); await pg.waitForTimeout(400); return pg;
  }
  const keys = pg => pg.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#list [data-loc]'), x => x.getAttribute('data-loc')));
  async function addLoc(pg, idx, how, val) {
    const ks = await keys(pg); await pg.click(`#list [data-loc="${ks[idx]}"]`); await pg.waitForSelector('#locBox:not([hidden])'); await pg.waitForTimeout(200);
    if (how === 'paste') await pg.fill('#locPaste', val); else if (how === 'gps') { await pg.click('#locGpsBtn'); await pg.waitForTimeout(300); } else if (how === 'tap') await pg.evaluate(v => window.__lmap.fire('click', { latlng: { lat: v[0], lng: v[1] } }), val);
    return ks[idx];
  }
  let pg = await mk({ latitude: 19.1383, longitude: 77.3210, accuracy: 20 }, true);
  // 1. no coords yet
  chk('near button visible', await pg.isVisible('#nearBtn'));
  const allCards = await pg.locator('#list .card').count();
  const locs = await eachPage(pg, p => p.evaluate(() => ({ todo: document.querySelectorAll('#list .btn.loc.todo').length, cards: document.querySelectorAll('#list .card').length })));
  const total = k => locs.reduce((n, x) => n + x[k], 0);
  chk('every card has location button (todo)', allCards > 0 && locs.length > 1 && total('todo') === total('cards') - BUNDLED_NANDED, locs);
  await pg.click('#nearBtn'); await pg.waitForTimeout(400);
  chk('near bar shown with none-note', await pg.isVisible('#nearBar') && /location/i.test(await pg.textContent('#nearM')), await pg.textContent('#nearM'));
  chk('no cards, no empty box in near w/o coords', (await pg.locator('#list .card').count()) <= BUNDLED && !(await pg.isVisible('#empty')));
  chk('sort/area disabled', await pg.isDisabled('#sort') && await pg.isDisabled('#area'));
  await pg.click('#nearOff'); await pg.waitForTimeout(200);
  chk('exit near restores list', (await pg.locator('#list .card').count()) === allCards && !(await pg.isDisabled('#sort')));
  // 2. add locations
  const k0 = await addLoc(pg, 0, 'paste', 'https://maps.google.com/?q=19.1390,77.3215');
  chk('paste parsed', /19\.13900, 77\.32150/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  chk('map tools visible + stub map made', await pg.isVisible('#mapTools') && await pg.evaluate(() => !!window.__lmap));
  chk('marker placed', await pg.evaluate(() => !!window.__marker));
  chk('save enabled', !(await pg.isDisabled('#locSave')));
  await pg.click('#locSave'); await pg.waitForSelector('#locBox', { state: 'hidden', timeout: 5000 }).catch(() => {});   // saving can take a moment
  chk('dialog closed + toast', !(await pg.isVisible('#locBox')) && await pg.isVisible('#toast'), await pg.textContent('#toastMsg'));
  chk('card maps link uses coords', (await pg.getAttribute(`#list [data-key="${k0}"] .btn.map`, 'href')).includes('query=19.13900,77.32150'));
  chk('dir link uses coords', (await pg.getAttribute(`#list [data-key="${k0}"] .btn.dir`, 'href')).includes('destination=19.13900,77.32150'));
  chk('loc button no longer todo', (await pg.locator(`#list [data-key="${k0}"] .btn.loc.todo`).count()) === 0);
  chk('persisted in localStorage', await pg.evaluate(k => !!JSON.parse(localStorage.getItem('mjt-locations-v1'))[k], k0));
  // GPS
  await pg.ctx.setGeolocation({ latitude: 19.1500, longitude: 77.3300, accuracy: 15 });
  await addLoc(pg, 1, 'gps');
  await pg.waitForFunction(() => /19\.15000/.test(document.getElementById('locRes').textContent), null, { timeout: 5000 }).catch(() => {});   // the GPS answer can take a moment
  const gpsRes = await pg.textContent('#locRes');
  chk('gps parsed w/ accuracy', /19\.15000, 77\.33000/.test(gpsRes) && /±15 m/.test(gpsRes), gpsRes);
  await pg.click('#locSave'); await pg.waitForSelector('#locBox', { state: 'hidden', timeout: 5000 }).catch(() => {});   // saving can take a moment
  // weak GPS accuracy
  await pg.ctx.setGeolocation({ latitude: 19.2, longitude: 77.4, accuracy: 400 });
  await addLoc(pg, 2, 'gps');
  chk('weak accuracy warning', (await pg.textContent('#locMsg')).length > 5, await pg.textContent('#locMsg'));
  // tap on map
  await pg.evaluate(v => window.__lmap.fire('click', { latlng: { lat: v[0], lng: v[1] } }), [19.1100, 77.2900]);
  chk('tap replaces draft + clears weak warn', /19\.11000, 77\.29000/.test(await pg.textContent('#locRes')) && (await pg.textContent('#locMsg')) === '', await pg.textContent('#locMsg'));
  chk('check link has coords, no WhatsApp button', await pg.evaluate(() => document.getElementById('locCheck').href.includes('query=19.11000,77.29000') && !document.querySelector('#locBox [href*="wa.me"], #locSend')));
  // drag marker
  await pg.evaluate(() => { window.__marker._ll = { lat: 19.1111, lng: 77.2911 }; window.__marker.h.dragend(); });
  chk('drag updates draft', /19\.11110, 77\.29110/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  await pg.click('#locSave'); await pg.waitForSelector('#locBox', { state: 'hidden', timeout: 5000 }).catch(() => {});   // saving can take a moment
  // 3. bad inputs
  const bk = await addLoc(pg, 3, 'paste', 'hello this is not a link');
  chk('garbage -> locBad', (await pg.textContent('#locMsg')).length > 5 && await pg.isDisabled('#locSave'), await pg.textContent('#locMsg'));
  await pg.fill('#locPaste', 'https://maps.app.goo.gl/AbCdEf123');
  chk('short link -> locBad', (await pg.textContent('#locMsg')).length > 5 && await pg.isDisabled('#locSave'));
  await pg.fill('#locPaste', '40.7128, -74.0060');
  chk('outside India -> locOut', (await pg.textContent('#locMsg')).length > 5 && await pg.isDisabled('#locSave'), await pg.textContent('#locMsg'));
  await pg.fill('#locPaste', '77.3210, 19.1383');
  chk('swapped lat/lng auto-fixed', /19\.13830, 77\.32100/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  for (const [u, e] of [['https://www.google.com/maps/place/Masjid/@19.2000,77.1000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d19.2111!4d77.1222', '19.21110, 77.12220'], ['lat: 19.3, lng: 77.5', '19.30000, 77.50000'], ['https://www.openstreetmap.org/?mlat=19.4&mlon=77.6#map=18/19.4/77.6', '19.40000, 77.60000'], ['geo:19.5,77.7', '19.50000, 77.70000'], ['https://maps.google.com/maps?ll=19.6,77.8&z=16', '19.60000, 77.80000']]) {
    await pg.fill('#locPaste', ''); await pg.fill('#locPaste', u); chk('parse ' + u.slice(0, 40), (await pg.textContent('#locRes')).includes(e), await pg.textContent('#locRes'));
  }
  await pg.click('#locClose'); await pg.waitForTimeout(100);
  chk('close hides dialog, body scroll restored', !(await pg.isVisible('#locBox')) && (await pg.evaluate(() => document.body.style.overflow)) === '');
  // Mumbra
  await pg.selectOption('#city', 'Mumbra'); await pg.waitForTimeout(200);
  const mk0 = await addLoc(pg, 0, 'paste', 'https://www.google.com/maps/@19.1859,73.0205,17z');
  await pg.click('#locSave'); await pg.waitForSelector('#locBox', { state: 'hidden', timeout: 5000 }).catch(() => {});   // saving can take a moment
  await pg.selectOption('#city', 'Nanded'); await pg.waitForTimeout(200);
  // 4. near with user at Nanded
  await pg.ctx.setGeolocation({ latitude: 19.1383, longitude: 77.3210, accuracy: 20 });
  await pg.click('#nearBtn'); await pg.waitForTimeout(500);
  const dists = await pg.$$eval('#list .dist', els => els.map(e => e.textContent));
  const names = await pg.$$eval('#list .card h2', els => els.map(e => e.textContent));
  console.log('near order:', names.map((n, i) => n.slice(0, 22) + ' [' + dists[i] + ']').join(' | '));
  chk('4 or 5 masjids in near list', names.length >= 4, names.length);
  chk('first is nearest (<1 km, in m)', /^\d+ m/.test(dists[0]) || /door|away/.test(dists[0]), dists[0]);
  const allD = (await eachPage(pg, p => p.$$eval('#list .dist', els => els.map(e => e.textContent)))).flat();   // the list is paged, so look at every page
  chk('Mumbra shown last with km', /\d{3} km/.test(allD[allD.length - 1]), allD[allD.length - 1]);
  chk('near note mentions missing', /\d+/.test(await pg.textContent('#nearM')), await pg.textContent('#nearM'));
  chk('near bar text ok', +((/\((\d+)\)/.exec(await pg.textContent('#nearT')) || [0, 0])[1]) >= names.length && /±20/.test(await pg.textContent('#nearS')), await pg.textContent('#nearT'));   // the count is the whole list; a page shows at most 6
  chk('card tags show city instead of #', (await pg.locator('#list .card').first().locator('.num').textContent()) === 'Nanded');
  // prayer filter + search in near
  await pg.click('.chip[data-p="isha"]'); await pg.waitForTimeout(100);
  chk('prayer filter works in near', (await pg.locator('#list .card').count()) === names.length);
  await pg.fill('#q', 'zzzzz'); await pg.waitForTimeout(100);
  chk('no match shows empty box', await pg.isVisible('#empty'));
  await pg.click('#clear'); await pg.waitForTimeout(100);
  // city change exits near
  await pg.selectOption('#city', 'Mumbra'); await pg.waitForTimeout(200);
  chk('city change exits near', !(await pg.isVisible('#nearBar')) && await pg.isVisible('#nearBtn'));
  // persistence of locations after reload
  await pg.reload(); await pg.waitForTimeout(400);
  chk('locations persist after reload', await pg.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('mjt-locations-v1'))).length) >= 4);
  chk('userPos not stored', await pg.evaluate(() => !Object.keys(localStorage).some(k => /pos|near/i.test(k)) && !/19\.1383/.test(JSON.stringify(localStorage))));
  // 5. search + overpass
  await pg.selectOption('#city', 'Nanded'); await pg.waitForTimeout(200);
  await addLoc(pg, 5, 'none');
  await pg.fill('#mapQ', 'Vazirabad Nanded'); await pg.click('#mapGo'); await pg.waitForTimeout(400);
  chk('nominatim called w/ countrycodes=in', pg.ctx.nomReq.length === 1 && /countrycodes=in/.test(pg.ctx.nomReq[0]) && /q=Vazirabad%20Nanded/.test(pg.ctx.nomReq[0]), pg.ctx.nomReq);
  chk('only India results listed (london dropped)', (await pg.locator('#mapRes li').count()) === 1);
  chk('result text not parsed as html', (await pg.textContent('#mapRes li')).includes('<b>x</b>'));
  chk('search button throttled', await pg.isDisabled('#mapGo'));
  await pg.click('#mapRes li button'); chk('result click pans to zoom 17', await pg.evaluate(() => { const l = window.__lmap.log; const s = l.filter(x => x[0] === 'setView').pop(); return s[2] === 17 && s[1][0] === 19.15; }));
  await pg.evaluate(() => window.__lmap.setZoomT(12)); await pg.click('#mapFind'); await pg.waitForTimeout(200);
  chk('find masjids needs zoom', (await pg.textContent('#mapHint')).length > 5 && pg.ctx.ovReq.length === 0, await pg.textContent('#mapHint'));
  await pg.evaluate(() => window.__lmap.setZoomT(16)); await pg.click('#mapFind'); await pg.waitForTimeout(500);
  chk('overpass query ok', pg.ctx.ovReq.length === 1 && /place_of_worship/.test(decodeURIComponent(pg.ctx.ovReq[0])) && /religion/.test(decodeURIComponent(pg.ctx.ovReq[0])) && /out center/.test(decodeURIComponent(pg.ctx.ovReq[0])), pg.ctx.ovReq);
  chk('2 markers found', await pg.evaluate(() => window.__found.layers.length) === 2);
  chk('popup name is textContent (no html injected)', await pg.evaluate(() => { const n = window.__found.layers[0].pop; return n.querySelector('img') === null && n.querySelector('strong').textContent.includes('<img'); }));
  chk('unnamed uses default label', await pg.evaluate(() => window.__found.layers[1].pop.querySelector('strong').textContent.length > 0));
  await pg.evaluate(() => window.__found.layers[0].pop.querySelector('button').click());
  chk('popup use button sets draft', /19\.14010, 77\.32220/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  // Escape closes
  await pg.keyboard.press('Escape'); chk('Escape closes dialog', !(await pg.isVisible('#locBox')));
  chk('no page errors', pg.errs.length === 0, pg.errs);
  await pg.ctx.close();
  // 6. denied
  pg = await mk(undefined, false);
  await pg.click('#nearBtn'); await pg.waitForTimeout(500);
  chk('denied -> message, still normal list', await pg.isVisible('#nearMsg') && (await pg.textContent('#nearMsg')).length > 20 && await pg.isVisible('#nearBtn') && !(await pg.isDisabled('#nearBtn')), await pg.textContent('#nearMsg'));
  chk('no errors (denied)', pg.errs.length === 0, pg.errs);
  // leaflet failure
  await pg.ctx.unroute('https://unpkg.com/**'); await pg.ctx.route('https://unpkg.com/**', r => r.abort());
  const ks = await keys(pg); await pg.click(`#list [data-loc="${ks[0]}"]`); await pg.waitForTimeout(600);
  chk('leaflet fail -> map hidden, message, GPS+paste remain', !(await pg.isVisible('#mapTools')) && (await pg.textContent('#mapHint')).length > 10 && await pg.isVisible('#locPaste') && await pg.isVisible('#locGpsBtn'), await pg.textContent('#mapHint'));
  await pg.fill('#locPaste', '19.14, 77.32'); chk('paste still works w/o map', !(await pg.isDisabled('#locSave')));
  await pg.ctx.close();
  {   // 1:52 PM on a Sunday in Nanded: Masjid E Suleman (no location yet) still has Zuhr at 2:15 PM, so "Near me" must not say Zuhr is over at all masjids
    const ctx = await b.newContext({ viewport: { width: 400, height: 900 }, geolocation: { latitude: 19.1527, longitude: 77.3281 }, permissions: ['geolocation'] });
    await ctx.clock.install({ time: new Date('2026-12-13T08:22:00Z') });
    await ctx.route('https://unpkg.com/**', r => r.request().url().endsWith('.css') ? r.fulfill({ contentType: 'text/css', body: '' }) : r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(STUB, 'utf8') }));
    await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
    await ctx.route('https://fb.example.com/**', fbMock);
    const pg = await ctx.newPage(); await pg.goto(URL); await pg.waitForTimeout(500);
    const state = () => pg.evaluate(() => ({ banner: document.getElementById('allDone').hidden ? '' : document.getElementById('allDone').textContent, cards: Array.prototype.map.call(document.querySelectorAll('#list .card'), c => c.textContent.replace(/\s+/g, ' ')).join(' | ') }));
    const off = await state();
    chk('1:52 PM, all masjids: some masjid still has Zuhr coming, no "over" banner', /Zuhr in \d+ min/.test(off.cards) && !off.banner, off);
    await pg.click('#nearBtn'); await pg.waitForTimeout(900);
    const on = await state();
    chk('1:52 PM, Near me: banner does not claim Zuhr is over at all masjids (masjids without a location still count)', !/over at all/.test(on.banner), on.banner);
    await ctx.close();
  }
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
