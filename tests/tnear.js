// "Show Mosques Near Me" (from the masjids' map pins in the database) and the Location part of the Update form: GPS, a tap
// or drag on the map, a pasted link, place search and masjids from OpenStreetMap (all faked here). Nothing is saved in this
// test; saving a location with the masjid PIN is in tpin.js (emulator).
const { chromium } = require('playwright'); const fs = require('fs');
const { STUB, serve, dbMock, ready, data, DATA, CITY, BUNDLED, BUNDLED_NANDED, eachPage, pick } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
(async () => {
  const srv = await serve(8791); const URL = 'http://localhost:8791/';
  const b = await chromium.launch();
  async function mk(geo, perms, d) {   // d: other data in place of the usual
    const ctx = await b.newContext({ viewport: { width: 400, height: 900 }, geolocation: geo, permissions: perms ? ['geolocation'] : [] });
    await ctx.route('https://unpkg.com/**', r => r.request().url().endsWith('.css') ? r.fulfill({ contentType: 'text/css', body: '' }) : r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(STUB, 'utf8') }));
    await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
    await dbMock(ctx, d);
    ctx.nomReq = []; ctx.ovReq = [];
    await ctx.route('https://nominatim.openstreetmap.org/**', r => { ctx.nomReq.push(r.request().url()); r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ lat: '19.15', lon: '77.31', display_name: 'Vazirabad, Nanded <b>x</b>' }, { lat: '51.5', lon: '-0.1', display_name: 'London' }]) }); });
    await ctx.route('https://overpass-api.de/**', r => { ctx.ovReq.push(r.request().postData()); r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ elements: [{ type: 'node', lat: 19.1401, lon: 77.3222, tags: { name: '<img src=x onerror=alert(1)>Masjid A' } }, { type: 'way', center: { lat: 19.1405, lon: 77.3230 }, tags: {} }] }) }); });
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message)); pg.ctx = ctx;
    await pg.goto(URL); await ready(pg); return pg;
  }
  const keys = pg => pg.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#list [data-upd]'), x => x.getAttribute('data-upd')));
  /* a masjid's Update form, Location part */
  async function locTab(pg, idx) {
    const ks = await keys(pg); await pg.click(`#list [data-upd="${ks[idx]}"]`); await pg.waitForSelector('#updBox:not([hidden])'); await pg.click('#uTabL'); await pg.waitForTimeout(200);
    return ks[idx];
  }
  let pg = await mk({ latitude: 19.13865, longitude: 77.32135, accuracy: 20 }, true);   // near the centre of Nanded
  // 1. the list: one Update button per card; the cards of masjids with a pin use it for the map and directions
  chk('near button visible', await pg.isVisible('#nearBtn'));
  const allCards = await pg.locator('#list .card').count();
  const locs = await eachPage(pg, p => p.evaluate(() => ({ upd: document.querySelectorAll('#list [data-upd]').length, loc: document.querySelectorAll('#list [data-loc]').length, cards: document.querySelectorAll('#list .card').length,
    exact: [...document.querySelectorAll('#list .card .btn.dir')].filter(a => /destination=\d+\.\d+,\d+\.\d+/.test(a.href)).length })));
  const total = k => locs.reduce((n, x) => n + x[k], 0);
  chk('every card has one Update button (times, special namaz, location and details in one form)', allCards > 0 && locs.length > 1 && total('upd') === total('cards') && total('loc') === 0, locs);
  chk('the masjids with a map pin in the database (and only they) get directions to it', total('exact') === BUNDLED_NANDED, { exact: total('exact'), want: BUNDLED_NANDED });
  const suleman = Object.keys(DATA.masjid).find(k => DATA.masjid[k].name === 'Masjid E Suleman');
  chk('a card\'s map and directions links use its pin', (await eachPage(pg, p => p.evaluate(k => { const c = document.querySelector(`#list [data-key="${k}"]`); return c ? [c.querySelector('.btn.map').href, c.querySelector('.btn.dir').href].join(' ') : ''; }, suleman))).join('').includes('19.14999,77.32705'));

  // 2. Near me, from the centre of Nanded: masjids with a pin, nearest first; the other cities' after them, in km
  await pg.click('#nearBtn'); await pg.waitForTimeout(500);
  const dists = await pg.$$eval('#list .dist', els => els.map(e => e.textContent));
  const names = await pg.$$eval('#list .card h2', els => els.map(e => e.textContent));
  console.log('near order:', names.map((n, i) => n.slice(0, 22) + ' [' + dists[i] + ']').join(' | '));
  chk('near list shows masjids (a page at a time)', names.length >= 4, names.length);
  chk('first is nearest (<1 km, in m)', /^\d+ m/.test(dists[0]) || /door|away/.test(dists[0]), dists[0]);
  const allD = (await eachPage(pg, p => p.$$eval('#list .dist', els => els.map(e => e.textContent)))).flat();   // the list is paged, so look at every page
  chk('every masjid with a pin, in every city, is in the near list', allD.length === BUNDLED, [allD.length, BUNDLED]);
  chk('Mumbra and Palghar come last, in km', /\d{3} km/.test(allD[allD.length - 1]) && allD.filter(d => /\d{3} km/.test(d)).length === BUNDLED - BUNDLED_NANDED, allD.slice(-3));
  const near = (await eachPage(pg, p => p.$$eval('#list .dist', els => els.map(e => parseFloat(e.textContent) * (/km/.test(e.textContent) ? 1000 : 1))))).flat();
  chk('nearest first, all the way down', near.every((d, i) => i === 0 || d >= near[i - 1] || isNaN(d)), near);
  chk('the near note says how many masjids have no location yet', /\d+/.test(await pg.textContent('#nearM')), await pg.textContent('#nearM'));
  chk('near bar text ok', +((/\((\d+)\)/.exec(await pg.textContent('#nearT')) || [0, 0])[1]) >= names.length && /±20/.test(await pg.textContent('#nearS')), await pg.textContent('#nearT'));   // the count is the whole list; a page shows at most 6
  chk('card tags show city instead of #', (await pg.locator('#list .card').first().locator('.num').textContent()) === 'Nanded');
  chk('sort/area disabled', await pg.isDisabled('#sortPick') && await pg.isDisabled('#areaPick'));
  await pg.click('.chip[data-p="isha"]'); await pg.waitForTimeout(100);
  chk('prayer filter works in near', (await pg.locator('#list .card').count()) === names.length);
  await pg.fill('#q', 'zzzzz'); await pg.waitForTimeout(100);
  chk('no match shows empty box', await pg.isVisible('#empty'));
  await pg.click('#clear'); await pg.waitForTimeout(100);
  await pick(pg, 'city', 'Mumbra');
  chk('city change exits near', !(await pg.isVisible('#nearBar')) && await pg.isVisible('#nearBtn'));
  await pick(pg, 'city', 'Nanded');
  await pg.click('#nearBtn'); await pg.waitForTimeout(400); await pg.click('#nearOff'); await pg.waitForTimeout(200);
  chk('exit near restores list', (await pg.locator('#list .card').count()) === allCards && !(await pg.isDisabled('#sortPick')));
  chk('userPos not stored', await pg.evaluate(() => !Object.keys(localStorage).some(k => /pos|near/i.test(k)) && !/19\.13865/.test(JSON.stringify(localStorage))));

  // 3. the Location part of the Update form: a pasted link, GPS, a tap or drag on the map
  await locTab(pg, 0);
  await pg.fill('#locPaste', 'https://maps.google.com/?q=19.1390,77.3215');
  chk('paste parsed', /19\.13900, 77\.32150/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  chk('map tools visible + stub map made', await pg.isVisible('#mapTools') && await pg.evaluate(() => !!window.__lmap));
  chk('marker placed', await pg.evaluate(() => !!window.__marker));
  await pg.click('#updCancel'); await pg.waitForTimeout(100);
  await pg.ctx.setGeolocation({ latitude: 19.1500, longitude: 77.3300, accuracy: 15 });
  await locTab(pg, 1); await pg.click('#locGpsBtn');
  await pg.waitForFunction(() => /19\.15000/.test(document.getElementById('locRes').textContent), null, { timeout: 5000 }).catch(() => {});   // the GPS answer can take a moment
  const gpsRes = await pg.textContent('#locRes');
  chk('gps parsed w/ accuracy', /19\.15000, 77\.33000/.test(gpsRes) && /±15 m/.test(gpsRes), gpsRes);
  await pg.click('#updCancel'); await pg.waitForTimeout(100);
  await pg.ctx.setGeolocation({ latitude: 19.2, longitude: 77.4, accuracy: 400 });
  await locTab(pg, 2); await pg.click('#locGpsBtn'); await pg.waitForTimeout(400);
  chk('weak accuracy warning', (await pg.textContent('#locMsg')).length > 5, await pg.textContent('#locMsg'));
  await pg.evaluate(v => window.__lmap.fire('click', { latlng: { lat: v[0], lng: v[1] } }), [19.1100, 77.2900]);
  chk('tap replaces draft + clears weak warn', /19\.11000, 77\.29000/.test(await pg.textContent('#locRes')) && (await pg.textContent('#locMsg')) === '', await pg.textContent('#locMsg'));
  chk('check link has coords, no WhatsApp button', await pg.evaluate(() => document.getElementById('locCheck').href.includes('query=19.11000,77.29000') && !document.querySelector('#updBox [href*="wa.me"], #locSend')));
  await pg.evaluate(() => { window.__marker._ll = { lat: 19.1111, lng: 77.2911 }; window.__marker.h.dragend(); });
  chk('drag updates draft', /19\.11110, 77\.29110/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  await pg.click('#updCancel'); await pg.waitForTimeout(100);
  // bad inputs, on a masjid with no location yet
  const noLoc = (await keys(pg)).findIndex(k => !DATA.masjid[k].location);
  await locTab(pg, noLoc);
  chk('a masjid with no location yet: nothing chosen when the form opens', !(await pg.isVisible('#locRes')));
  await pg.fill('#locPaste', 'hello this is not a link');
  chk('garbage -> locBad (no location chosen)', (await pg.textContent('#locMsg')).length > 5 && !(await pg.isVisible('#locRes')), await pg.textContent('#locMsg'));
  await pg.fill('#locPaste', 'https://maps.app.goo.gl/AbCdEf123');
  chk('short link -> locBad', (await pg.textContent('#locMsg')).length > 5 && !(await pg.isVisible('#locRes')));
  await pg.fill('#locPaste', '40.7128, -74.0060');
  chk('outside India -> locOut', (await pg.textContent('#locMsg')).length > 5 && !(await pg.isVisible('#locRes')), await pg.textContent('#locMsg'));
  await pg.fill('#locPaste', '77.3210, 19.1383');
  chk('swapped lat/lng auto-fixed', /19\.13830, 77\.32100/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  for (const [u, e] of [['https://www.google.com/maps/place/Masjid/@19.2000,77.1000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d19.2111!4d77.1222', '19.21110, 77.12220'], ['lat: 19.3, lng: 77.5', '19.30000, 77.50000'], ['https://www.openstreetmap.org/?mlat=19.4&mlon=77.6#map=18/19.4/77.6', '19.40000, 77.60000'], ['geo:19.5,77.7', '19.50000, 77.70000'], ['https://maps.google.com/maps?ll=19.6,77.8&z=16', '19.60000, 77.80000']]) {
    await pg.fill('#locPaste', ''); await pg.fill('#locPaste', u); chk('parse ' + u.slice(0, 40), (await pg.textContent('#locRes')).includes(e), await pg.textContent('#locRes'));
  }
  await pg.click('#updCancel'); await pg.waitForTimeout(100);
  chk('close hides the form, body scroll restored', !(await pg.isVisible('#updBox')) && (await pg.evaluate(() => document.body.style.overflow)) === '');
  // 4. place search + masjids already mapped on OpenStreetMap
  await locTab(pg, 5);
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
  await pg.keyboard.press('Escape'); chk('Escape closes the form', !(await pg.isVisible('#updBox')));
  chk('no page errors', pg.errs.length === 0, pg.errs);
  await pg.ctx.close();
  // 5. location permission denied
  pg = await mk(undefined, false);
  await pg.click('#nearBtn'); await pg.waitForTimeout(500);
  chk('denied -> message, still normal list', await pg.isVisible('#nearMsg') && (await pg.textContent('#nearMsg')).length > 20 && await pg.isVisible('#nearBtn') && !(await pg.isDisabled('#nearBtn')), await pg.textContent('#nearMsg'));
  chk('no errors (denied)', pg.errs.length === 0, pg.errs);
  // the map library does not load: GPS and paste still work
  await pg.ctx.unroute('https://unpkg.com/**'); await pg.ctx.route('https://unpkg.com/**', r => r.abort());
  const ks = await keys(pg); await pg.click(`#list [data-upd="${ks[0]}"]`); await pg.click('#uTabL'); await pg.waitForTimeout(600);
  chk('leaflet fail -> map hidden, message, GPS+paste remain', !(await pg.isVisible('#mapTools')) && (await pg.textContent('#mapHint')).length > 10 && await pg.isVisible('#locPaste') && await pg.isVisible('#locGpsBtn'), await pg.textContent('#mapHint'));
  await pg.fill('#locPaste', '19.14, 77.32'); chk('paste still works w/o map', /19\.14000, 77\.32000/.test(await pg.textContent('#locRes')), await pg.textContent('#locRes'));
  await pg.ctx.close();
  {   // 1:52 PM on a Sunday in Nanded: a masjid without a location still has Zuhr at 2:15 PM, so "Near me" must not say Zuhr is over at all masjids
    const ctx = await b.newContext({ viewport: { width: 400, height: 900 }, geolocation: { latitude: 19.1527, longitude: 77.3281 }, permissions: ['geolocation'] });
    await ctx.clock.install({ time: new Date('2026-12-13T08:22:00Z') });
    await ctx.route('https://unpkg.com/**', r => r.abort());
    await dbMock(ctx);
    const pg = await ctx.newPage(); await pg.goto(URL); await ready(pg);
    const state = () => pg.evaluate(() => ({ banner: document.getElementById('allDone').hidden ? '' : document.getElementById('allDone').textContent, cards: Array.prototype.map.call(document.querySelectorAll('#list .card'), c => c.textContent.replace(/\s+/g, ' ')).join(' | ') }));
    const all = (await eachPage(pg, p => p.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#list .card'), c => c.textContent.replace(/\s+/g, ' ')).join(' | ')))).join(' | ');
    chk('1:52 PM, all masjids: some masjid still has Zuhr coming, no "over" banner', /Zuhr in \d+ min/.test(all) && !(await state()).banner, all.slice(0, 300));
    await pg.click('#nearBtn'); await pg.waitForTimeout(900);
    const on = await state();
    chk('1:52 PM, Near me: banner does not claim Zuhr is over at all masjids (masjids without a location still count)', !/over at all/.test(on.banner), on.banner);
    await ctx.close();
  }
  // Near me keeps the Facilities filter (Sort and Area are off there): "the nearest masjid with parking"
  {
    const d = data(), pins = Object.keys(d.masjid).filter(k => d.masjid[k].city === CITY.Nanded && d.masjid[k].location);
    d.masjid[pins[0]].facilities = { parking: true }; d.masjid[pins[1]].facilities = { parking: true, women: true }; d.masjid[pins[2]].facilities = { wudu: true };
    const fpg = await mk({ latitude: 19.13865, longitude: 77.32135, accuracy: 20 }, true, d);
    await fpg.click('#nearBtn'); await fpg.waitForTimeout(600);
    const off = await fpg.evaluate(() => ({ sort: document.getElementById('sortPick').disabled, area: document.getElementById('areaPick').disabled, fac: document.getElementById('facPick').disabled }));
    await pick(fpg, 'fac', 'parking'); await fpg.waitForTimeout(200);
    const nf = await fpg.evaluate(() => ({ keys: [...document.querySelectorAll('#list .card')].map(c => c.getAttribute('data-key')), km: [...document.querySelectorAll('#list .card .dist')].map(e => parseFloat(e.textContent)),
      near: !document.getElementById('nearBar').hidden, clear: !document.getElementById('clearAll').hidden }));
    chk('Near me: Sort and Area are off but Facilities works; "Parking" lists only the 2 masajid with it, nearest first',
      off.sort && off.area && !off.fac && nf.near && nf.keys.slice().sort().join() === [pins[0], pins[1]].sort().join() && nf.km.length === 2 && nf.km[0] <= nf.km[1] && nf.clear && !fpg.errs.length, { off, nf, errs: fpg.errs });
    await fpg.ctx.close();
  }
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
