// Strings in every language; locations from the database and saving one; the Update form in every language and on a narrow
// phone (times, special namaz, location, details); the time picker; special namaz (adding, checks, saving, the card); the list's
// minute refresh; motion; keyboard focus in popups;
// no dummy data; the logo, icons, link preview and app manifest. The database is a stand-in (helpers.js) that accepts any PIN:
// the PIN rules themselves are tested on the emulator (tpin.js, trules.js).
const { chromium } = require('playwright'); const fs = require('fs'); const vm = require('vm'); const path = require('path');
const { ROOT, INDEX, STUB, out, serve, dbMock, ready, data, DATA, ILAHI, BUNDLED_NANDED, eachPage, pick, chooseLang, listOrder, setTime } = require('./helpers');
const { LIVE_DB } = require('./emu');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' };
// The page saves the rows of one change together, in one PATCH at the database's root ({ 'masjid/<id>/location': ..., 'namaz/<id>': ...,
// 'history/<id>': ... }): each row it touched, as [path, what was written, 'fields' (some of its fields) or 'row' (the whole row)]
const rowsOf = ws => ws.flatMap(([m, p, b]) => {
  if (m !== 'PATCH' || p !== '/') return [[p, b, m === 'PATCH' ? 'fields' : 'row']];
  const g = {};
  Object.keys(b || {}).forEach(k => {
    const s = k.split('/'), row = '/' + s.slice(0, 2).join('/');
    if (s.length > 2) { g[row] = g[row] || [{}, 'fields']; g[row][0][s.slice(2).join('/')] = b[k]; } else g[row] = [b[k], 'row'];
  });
  return Object.entries(g).map(([row, v]) => [row, v[0], v[1]]);
});
// static parity of i18n keys (every string, read from index.html)
const ids = ['hing','en','ur','gu'];
const html = fs.readFileSync(INDEX, 'utf8');
const from = html.indexOf('  var STR = {'), last = html.indexOf('  Object.keys(STR_DB).forEach');
if (from < 0 || last < from) throw new Error('translation blocks not found in index.html');
const i18n = {}; vm.runInNewContext(html.slice(from, html.indexOf('\n', last)), i18n);
const STR = i18n.STR;
const ref = Object.keys(STR.en).sort();
console.log('keys total', ref.length);
ids.forEach(i => { const k = Object.keys(STR[i]).sort(); chk('keys parity ' + i, JSON.stringify(k) === JSON.stringify(ref), { n: k.length, missing: ref.filter(x => !k.includes(x)), extra: k.filter(x => !ref.includes(x)) }); });
// placeholders preserved per key
let phBad = [];
ref.forEach(k => { const ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join(); ids.forEach(i => { if (ph(STR[i][k]) !== ph(STR.en[k])) phBad.push(i + ':' + k); }); });
chk('placeholders identical in all langs', phBad.length === 0, phBad);
// a masjid's times hold only its own azan and jamat times (and bayan / khutbah): times that follow the sun (sunrise, zawal, sahr,
// iftar, tahajjud ...) go stale on a board, and the app works them out every day; Maghrib is only "minutes after the azan"
const shapes = Object.values(DATA.namaz).flatMap(n => Object.entries(n.prayers || {}).map(([p, x]) => [p, Object.keys(x)]));
chk('masjid times in the data: only Fajr, Zuhr, Asr, Isha and Jumuah (azan, jamats, bayan, khutbah); Maghrib only as minutes after the azan',
  shapes.length > 0 && shapes.every(([p, ks]) => p === 'maghrib' ? ks.every(k => /AfterStart$/.test(k)) : /^(fajr|zuhr|asr|isha|jumuah)$/.test(p) && ks.every(k => /^(azan|jamaats|bayan|khutbah|place|note)$/.test(k))),
  [...new Set(shapes.map(([p, ks]) => p + ':' + ks.join('+')))]);
(async () => {
  const srv = await serve(8792); const b = await chromium.launch();
  // opts: w, data (the database), writes (it accepts saves), time (the page's clock), wait (false: do not wait for the list)
  async function mk(opts = {}) {
    const ctx = await b.newContext({ viewport: { width: opts.w || 400, height: 900 }, geolocation: { latitude: 19.1383, longitude: 77.3210, accuracy: 25 }, permissions: ['geolocation'] });
    await ctx.route('https://unpkg.com/**', r => r.request().url().endsWith('.css') ? r.fulfill({ contentType: 'text/css', body: '' }) : r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(STUB, 'utf8') }));
    await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
    ctx.db = await dbMock(ctx, opts.data, { writes: !!opts.writes });
    if (opts.extra) await opts.extra(ctx);
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message)); pg.ctx = ctx;
    if (opts.time) await pg.clock.install({ time: new Date(opts.time) });
    await pg.goto('http://localhost:8792/');
    if (opts.wait !== false) { await ready(pg); await listOrder(pg); await pg.waitForTimeout(200); }   /* the masajid it opens on the first page */
    return pg;
  }
  const saved = () => pg => pg.waitForFunction(() => !document.getElementById('uSave').disabled, null, { timeout: 10000 }).then(() => pg.waitForTimeout(300));

  // 1. locations come from the database; a location from the Update form is saved to the masjid's row
  const SULEMAN = Object.keys(DATA.masjid).find(k => DATA.masjid[k].name === 'Masjid E Suleman');
  const d1 = data(); d1.masjid[ILAHI].location = { lat: 19.14, lng: 77.33 }; d1.masjid[SULEMAN].location = { lat: 55, lng: 10 };   // the 2nd is outside India (the rules refuse it, and so does the page)
  let pg = await mk({ data: d1, writes: true });
  chk('a masjid\'s location from the database is used on its card (maps link)', (await pg.getAttribute(`#list [data-key="${ILAHI}"] .btn.map`, 'href')).includes('19.14000,77.33000'));
  const locs = await eachPage(pg, p => p.evaluate(() => ({ exact: [...document.querySelectorAll('#list .card .btn.map')].filter(a => /query=\d+\.\d+,\d+\.\d+/.test(a.href)).length, cards: document.querySelectorAll('#list .card').length })));
  const total = k => locs.reduce((n, x) => n + x[k], 0);
  chk('a location outside India is ignored', locs.length > 1 && total('exact') === BUNDLED_NANDED, locs);
  const ks = await pg.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#list [data-upd]'), x => x.getAttribute('data-upd')));
  const free = ks.filter(k => k !== ILAHI && k !== SULEMAN);
  const saveLoc = async (key, ll) => {
    await pg.click(`#list [data-upd="${key}"]`); await pg.waitForSelector('#updBox:not([hidden])'); await pg.click('#uTabL'); await pg.fill('#locPaste', ll);
    if (await pg.isVisible('#pinRow')) await pg.fill('#u-pin', '123456');
    await pg.click('#uSave'); await saved()(pg);
  };
  let n0 = pg.ctx.db.writes.length;
  await saveLoc(free[0], '19.2, 77.4');
  const saves = pg.ctx.db.writes.slice(n0).filter(x => x[0] === 'PATCH' && x[1] === '/'), w1 = rowsOf(saves).filter(x => /^\/(masjid|namaz)\//.test(x[0])), h1 = rowsOf(saves).filter(x => /^\/history\//.test(x[0]));
  chk('a new location from the Update form: one save (all together, after the PIN check) with the location, the time it was saved and its history entry; the times are not touched',
    saves.length === 1 && w1.length === 1 && w1[0][0] === '/masjid/' + free[0] && w1[0][2] === 'fields' && w1[0][1].location.lat === 19.2 && w1[0][1].location.lng === 77.4 &&
    typeof w1[0][1].updatedAt === 'number' && !('prayers' in w1[0][1]) && h1.length === 1 && h1[0][0] === '/history/' + w1[0][1].h, { saves });
  const hrow = (h1[0] || [])[1] || {}, hl = JSON.parse(((hrow.changes || {}).location || {}).a || 'null');
  chk('...its history entry: the PIN holder changed the masjid details (map pin before and after), at Firebase\'s time, by this phone',
    hrow.role === 'pin' && hrow.action === 'update' && hrow.section === 'masjid' && hrow.masjid === free[0] && typeof hrow.at === 'number' && hrow.by === 'test-uid' &&
    !!hl && hl.lat === 19.2 && hl.lng === 77.4 && Object.keys(hrow.changes).join() === 'location', hrow);
  chk('toast says it is shared, and the card has the new location at once', /Everyone will now see this/.test(await pg.textContent('#toastMsg')) &&
    (await pg.getAttribute(`#list [data-key="${free[0]}"] .btn.map`, 'href')).includes('19.20000,77.40000'), await pg.textContent('#toastMsg'));
  // saved, but reading the row back fails (the internet drops just then): still saved, and the card has what was written
  const failRead = r => r.request().method() === 'GET' ? r.fulfill({ status: 500, headers: CORS, contentType: 'application/json', body: '{}' }) : r.fallback();
  await pg.ctx.route(LIVE_DB + '/masjid/' + free[2] + '.json**', failRead);
  await saveLoc(free[2], '19.25, 77.45');
  chk('saved, but reading it back fails: the form closes as saved, and the card has the new location as it was written',
    await pg.isHidden('#updBox') && (await pg.getAttribute(`#list [data-key="${free[2]}"] .btn.map`, 'href')).includes('19.25000,77.45000') && !pg.errs.length, { open: await pg.isVisible('#updBox'), errs: pg.errs });
  await pg.ctx.unroute(LIVE_DB + '/masjid/' + free[2] + '.json**', failRead);
  await pg.ctx.route(LIVE_DB + '/.json**', r => r.request().method() === 'PATCH' ? r.fulfill({ status: 500, headers: CORS, contentType: 'application/json', body: '{}' }) : r.fallback());
  await saveLoc(free[1], '19.3, 77.5');
  chk('a failed save: the form stays open with a message, Save can be pressed again, the card is unchanged', await pg.isVisible('#updBox') && (await pg.textContent('#uMsg')).length > 5 && !(await pg.isDisabled('#uSave')) &&
    !(await pg.getAttribute(`#list [data-key="${free[1]}"] .btn.map`, 'href')).includes('19.30000'), await pg.textContent('#uMsg'));
  chk('no page errors (saving)', pg.errs.length === 0, pg.errs);
  await pg.ctx.close();

  // 2. all languages: near + the Update form (all four parts, the time picker open), narrow screen
  pg = await mk({ w: 320 });
  const ks2 = await pg.evaluate(() => document.querySelector('#list [data-upd]').getAttribute('data-upd'));
  const waLangs = [];
  for (const id of ids) {
    await chooseLang(pg, id);
    await pg.click('#nearBtn'); await pg.waitForTimeout(350);
    const ovNear = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    await pg.click('#nearOff'); await pg.waitForTimeout(100);
    await pg.click(`#list [data-upd="${ks2}"]`); await pg.waitForTimeout(250);
    await pg.click('.tc[data-tk="u:jumuah.j2"]'); await pg.waitForTimeout(80);   /* the time picker open: its buttons must fit too */
    const look = () => pg.evaluate(() => { const d = document.querySelector('#updBox .dialog'); const txt = d.innerText; return { ov: d.scrollWidth > d.clientWidth + 1, page: document.documentElement.scrollWidth > innerWidth, raw: (txt.match(/\{\w+\}/g) || []).length, empties: Array.prototype.filter.call(d.querySelectorAll('[data-i]'), e => e.offsetParent !== null && !e.textContent.trim()).length, wa: /whatsapp|واٹس ایپ|વોટ્સએપ/i.test(txt) || !!d.querySelector('[href*="wa.me"]') }; });
    const times = await look();
    await pg.click('.tp-pop:not([hidden]) .tp-done');
    await pg.click('#uTabS'); await pg.click('[data-sp-add="taraweeh"]'); await pg.waitForTimeout(100);   /* the editor with every field */
    const special = await look();
    await pg.click('#uTabL'); await pg.waitForTimeout(150);
    await pg.fill('#locPaste', '19.139, 77.322'); await pg.click('#mapFind'); await pg.waitForTimeout(80);
    const info = await look();
    await pg.click('#uTabD'); await pg.waitForTimeout(100);
    const details = await look();
    const all = [times, special, info, details];
    chk(`lang ${id}: no overflow (near / form: times with the picker open, special namaz editor, location, details / page), no raw {x}, no empty labels`,
      !ovNear && all.every(x => !x.ov && !x.page && !x.raw && !x.empties), { ovNear, times, special, info, details });
    if (all.some(x => x.wa)) waLangs.push(id);
    if (id === 'hing' || id === 'ur' || id === 'gu') { await pg.locator('#updBox .dialog').screenshot({ path: out(`m_${id}.png`) }); }
    await pg.click('#updCancel'); await pg.waitForTimeout(80);
  }
  chk('no WhatsApp in the Update form (all languages)', !waLangs.length, waLangs);
  await pg.setViewportSize({ width: 400, height: 900 });
  await pg.click('#setBtn'); await pg.waitForTimeout(60);
  const langOrder = await pg.$$eval('#langMain .lang-opt', os => os.map(o => o.dataset.l).join());
  chk('language list (in Settings) starts with English', langOrder === 'en,hing,ur,gu', langOrder);
  await pg.click('#langMain [data-l="hing"]'); await pg.waitForTimeout(150); await pg.click('#setClose'); await pg.waitForTimeout(100);
  await pg.screenshot({ path: out('n_top.png') });
  chk('no page errors (langs)', pg.errs.length === 0, pg.errs);
  await pg.ctx.close();
  // phones: standards mode at the device width, not a zoomed-out desktop page
  const mctx = await b.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true }); await dbMock(mctx);
  const mpg = await mctx.newPage(); await mpg.goto('http://localhost:8792/index.html'); await ready(mpg);
  const mv = await mpg.evaluate(() => ({ mode: document.compatMode, width: innerWidth, scale: visualViewport.scale }));
  chk('phone: standards mode at device width', mv.mode === 'CSS1Compat' && mv.width === 360 && mv.scale === 1, mv);
  await mctx.close();
  // the list is rebuilt every minute: open details and keyboard focus must survive it
  const rpg = await mk({ time: '2026-12-01T07:20:10Z' });   // 12:50:10 PM IST
  await rpg.locator('#list .card').first().locator('summary').click();
  const fkey = await rpg.locator('#list .card').nth(1).getAttribute('data-key');
  await rpg.locator('#list .card').nth(1).locator('.btn.dir').focus();
  await rpg.clock.runFor(60000);
  const kept = await rpg.evaluate(k => { const a = document.activeElement; return { open: document.querySelectorAll('#list details[open]').length, focus: a.matches('.btn.dir') && a.closest('.card').getAttribute('data-key') === k }; }, fkey);
  chk('minute re-render keeps details open and focus', kept.open === 1 && kept.focus && !rpg.errs.length, { kept, errs: rpg.errs });
  await rpg.ctx.close();
  // no dummy / placeholder data on any card of any city, details included
  const dpg = await mk();
  const leaks = [], waCities = [];
  for (const city of await dpg.$$eval('#city option', os => os.map(o => o.value))) {
    await pick(dpg, 'city', city);
    const seen = await eachPage(dpg, p => p.evaluate(() => {   // every page of the list
      document.querySelectorAll('#list details').forEach(d => { d.open = true; });
      return { txt: document.body.innerText, wa: !!document.querySelector('a[href*="wa.me"]'), rows: [...document.querySelectorAll('#list details dt')].map(x => x.textContent) };
    }));
    const odd = seen.flatMap(x => x.rows).filter(r => /Exact Location|Map Link|Tahajjud|Sahr|Iftar|Maghrib Azan|Sunrise|Zawal|Gurub|Makrooh/i.test(r));
    if (odd.length) leaks.push(DATA.cities[city].name + ': ' + [...new Set(odd)].join(', '));
    if (seen.some(x => /dummy|placeholder|00000 00000/i.test(x.txt) || /\bundefined\b|\bNaN\b|\[object /.test(x.txt))) leaks.push(DATA.cities[city].name);
    if (seen.some(x => /whatsapp/i.test(x.txt) || x.wa)) waCities.push(DATA.cities[city].name);
  }
  chk('no dummy or placeholder data shown; Full Details has no location rows (the buttons do that) and no sun-based board times', !leaks.length, leaks);
  chk('no WhatsApp links or text on the page', !waCities.length, waCities);
  await dpg.ctx.close();
  // motion: cards animate when the user changes the list, never on the minute refresh; nothing with reduced motion
  for (const reduced of [false, true]) {
    const actx = await b.newContext({ viewport: { width: 400, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' }); await dbMock(actx);
    const apg = await actx.newPage();
    await apg.clock.install({ time: new Date('2026-12-04T07:40:20Z') });   // Friday 1:10:20 PM IST
    await apg.goto('http://localhost:8792/index.html'); await ready(apg); await apg.waitForTimeout(1600);
    const cardAnims = () => apg.evaluate(() => document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.matches('#list .card')).length);
    await apg.clock.runFor(45000); const onTick = await cardAnims();
    await apg.click('.chip[data-p="isha"]'); const onFilter = await cardAnims();
    chk(reduced ? 'reduced motion: no card animations' : 'cards animate on filter change, not on the minute refresh', onTick === 0 && (reduced ? onFilter === 0 : onFilter > 0), { onTick, onFilter });
    await actx.close();
  }

  // 3. the database cannot be reached: on a first visit the page says so and offers "Try again"; a phone with a saved copy shows it, with a short note
  let down = true;
  const first = await mk({ wait: false, extra: ctx => ctx.route(LIVE_DB + '/**', r => down ? r.abort() : r.fallback()) });
  await first.waitForFunction(() => !document.getElementById('bootRetry').hidden, null, { timeout: 20000 }).catch(() => {});
  const f0 = await first.evaluate(() => ({ boot: !document.getElementById('bootLoad').hidden, txt: document.getElementById('bootTxt').textContent, retry: !document.getElementById('bootRetry').hidden, cards: document.querySelectorAll('#list .card').length }));
  down = false; await first.click('#bootRetry'); await ready(first);
  const f1 = await first.evaluate(() => ({ boot: !document.getElementById('bootLoad').hidden, cards: document.querySelectorAll('#list .card').length, note: !document.getElementById('sync').hidden }));
  chk('first visit without the database: "Could not load the masjids" with "Try again"; after it, the list', f0.boot && f0.txt === 'Could not load the masjids. Check the internet and try again.' && f0.retry && !f0.cards &&
    !f1.boot && f1.cards > 0 && !f1.note && !first.errs.length, { f0, f1, errs: first.errs });
  down = true; await first.reload(); await ready(first); await first.waitForTimeout(800);
  const dn = await first.evaluate(() => ({ cards: document.querySelectorAll('#list .card').length, shown: !document.getElementById('sync').hidden, txt: document.getElementById('syncTxt').textContent }));
  chk('a phone with a saved copy: the list from the copy, and a note only when the database cannot be reached', dn.cards > 0 && dn.shown && dn.txt === 'Cannot reach the internet or server. Showing the last saved times.', dn);
  await first.ctx.close();

  // 4. the Update form: one button on every card; times are picked; Maghrib is a gap after the azan; keyboard; checks
  const upg = await mk({ writes: true, time: '2026-12-02T04:30:00Z' });   // 10 AM IST: the checks use that day's prayer times
  const e1 = await upg.evaluate(() => ({ upd: document.querySelectorAll('#list [data-upd]').length, loc: document.querySelectorAll('#list [data-loc]').length, top: !!document.getElementById('adminBtn'),
    note: !document.getElementById('sync').hidden, cards: document.querySelectorAll('#list .card').length }));
  chk('one Update button on every masjid card (no separate location button, nothing in the top bar, no "Live" note)', e1.cards > 0 && e1.upd === e1.cards && !e1.loc && !e1.top && !e1.note, e1);
  const ukey = await upg.getAttribute('#list .card [data-upd]', 'data-upd');
  await upg.click(`#list [data-upd="${ukey}"]`); await upg.waitForTimeout(150);
  const uf = await upg.evaluate(() => ({ open: !document.getElementById('updBox').hidden, focus: document.activeElement.id, pin: !document.getElementById('pinRow').hidden, pinType: document.getElementById('u-pin').getAttribute('inputmode') }));
  await setTime(upg, 'fajr', '05:55'); await upg.fill('#u-pin', '123456');
  n0 = upg.ctx.db.writes.length; await upg.click('#uSave'); await saved()(upg);
  const us = await upg.evaluate(k => ({ closed: document.getElementById('updBox').hidden, card: (document.querySelector('#list [data-key="' + k + '"]') || {}).textContent || '' }), ukey);
  chk('Update opens the masjid\'s form on Times, asks for the masjid PIN once (number keypad), and saves a picked time', uf.open && uf.focus === 'uTabT' && uf.pin && uf.pinType === 'numeric' && us.closed && us.card.includes('5:55') && !upg.errs.length, { uf, closed: us.closed, errs: upg.errs });
  const tw = rowsOf(upg.ctx.db.writes.slice(n0)), nzw = tw.find(x => x[0] === '/namaz/' + ukey) || [], th = (tw.find(x => x[0] === '/history/' + (nzw[1] || {}).h) || [])[1] || {};
  const um = await upg.evaluate(() => ({ cells: [...document.querySelectorAll('#uTimes .tc')].map(e => e.getAttribute('data-tk')), typing: document.querySelectorAll('#uPaneT input').length, mg: !!document.querySelector('#uTimes [data-mg]') || !!document.getElementById('uMgTxt') }));
  const body = nzw[1] || {}, prayers = Object.keys(body.prayers || {});
  chk('times are picked, not typed (azan, jamat, 2nd jamat; bayan and khutbah for Jumuah); Maghrib has no time of its own (minutes after the azan), and none is saved',
    nzw[2] === 'row' && um.typing === 0 && um.mg && !um.cells.some(k => /maghrib/.test(k)) && ['fajr', 'zuhr', 'asr', 'isha', 'jumuah'].every(p => um.cells.includes('u:' + p + '.j1') && um.cells.includes('u:' + p + '.azan')) &&
    um.cells.includes('u:jumuah.khutbah') && body.prayers.fajr.jamaats.j1 === '05:55' && (!body.prayers.maghrib || Object.keys(body.prayers.maghrib).every(k => /AfterStart$/.test(k))) &&
    typeof body.confirmedAt === 'number' && typeof body.updatedAt === 'number', { um, prayers, write: nzw.slice(0, 1) });
  const fb = JSON.parse(((th.changes || {}).prayers || {}).b || '{}'), fa = JSON.parse(((th.changes || {}).prayers || {}).a || '{}');
  chk('...saved with its history entry: the namaz times before and after (Fajr 5:55 AM after), in the same save',
    th.role === 'pin' && th.action === 'update' && th.section === 'times' && th.masjid === ukey && fa.fajr.jamaats.j1 === '05:55' && fb.fajr.jamaats.j1 !== '05:55', th);
  await upg.click(`#list [data-upd="${ukey}"]`); await upg.waitForTimeout(100); await upg.keyboard.press('Escape'); await upg.waitForTimeout(100);
  chk('Escape closes the form and focus goes back to the masjid\'s Update button', await upg.evaluate(k => document.getElementById('updBox').hidden && document.activeElement.getAttribute('data-upd') === k, ukey));
  // the picker offers only times inside each prayer's own time (Nanded, 2 Dec 2026); a 2nd jamat before the 1st is refused
  await upg.click(`#list [data-upd="${ukey}"]`); await upg.waitForTimeout(100);
  chk('this phone is not asked for the PIN again', !(await upg.isVisible('#pinRow')));
  const POP = '.tp-pop:not([hidden])';
  const hours = async k => { await upg.click(`.tc[data-tk="u:${k}.j1"]`); const r = await upg.evaluate(P => { const p = document.querySelector(P); return { head: p.querySelector('.tp-h').textContent, h: [...p.querySelectorAll('[data-h]')].map(b => b.textContent).join() }; }, POP); await upg.click(POP + ' .tp-done'); return r; };
  const hf = await hours('fajr'), hi = await hours('isha'), hz = await hours('zuhr');
  chk('Fajr offers only 5 and 6 AM, Zuhr 12 to 4 PM, Isha 6 to 11 PM', hf.head === 'Hour (AM)' && hf.h === '5,6' && hz.head === 'Hour (PM)' && hz.h === '12,1,2,3,4' && hi.head === 'Hour (PM)' && hi.h === '6,7,8,9,10,11', { hf, hz, hi });
  const ASR = '.tc[data-tk="u:asr.j1"]';
  await upg.click(ASR); await upg.click(POP + ' [data-h="16"]'); await upg.click(POP + ' [data-m="45"]'); await upg.click(POP + ' [data-d="1"]'); await upg.click(POP + ' [data-d="1"]'); await upg.click(POP + ' [data-d="-1"]');
  const pa = await upg.evaluate(([P, A]) => ({ now: document.querySelector(P + ' .tp-now').textContent, row: document.querySelector(A + ' .tc-v').textContent }), [POP, ASR]);
  await upg.click(POP + ' .tp-none'); const pnone = await upg.evaluate(A => document.querySelector(A + ' .tc-v').textContent, ASR);
  await upg.keyboard.press('Escape'); await upg.waitForTimeout(100);
  const pe = await upg.evaluate(() => ({ form: !document.getElementById('updBox').hidden, pop: !!document.querySelector('.tp-pop:not([hidden])'), focus: document.activeElement.getAttribute('data-tk') }));
  chk('time picker: hour 4, minute 45, +1 +1 -1 = 4:46 PM (shown on its button too); "Not known" clears it; Escape closes only the picker, focus on its button',
    pa.now === '4:46 PM' && pa.row === '4:46 PM' && pnone === 'Not known' && pe.form && !pe.pop && pe.focus === 'u:asr.j1', { pa, pnone, pe });
  await setTime(upg, 'asr', '16:30');
  await setTime(upg, 'jumuah', '14:30'); await setTime(upg, 'jumuah2', '13:00');
  await upg.click('#uSave'); await upg.waitForTimeout(150);
  const f3 = await upg.evaluate(() => ({ open: !document.getElementById('updBox').hidden, msg: document.getElementById('uMsg').textContent, focus: document.activeElement.getAttribute('data-tk') }));
  chk('a 2nd Jumuah jamat before the 1st is refused, with the focus on it', f3.open && f3.msg === 'Jumuah 2nd jamat should be after the jamat before it.' && f3.focus === 'u:jumuah.j2', f3);
  await upg.click('#uTabL');
  await upg.fill('#u-area', 'x'.repeat(200));
  const areaLen = (await upg.inputValue('#u-area')).length;
  await upg.fill('#u-area', 'Hyder Bagh');
  await upg.click('#uTabT'); await setTime(upg, 'jumuah2', '14:45');
  await upg.click('#uSave'); await saved()(upg);
  chk('area is limited to 150 letters; valid times save', areaLen === 150 && !(await upg.isVisible('#updBox')) && !upg.errs.length, { areaLen, errs: upg.errs });
  await upg.ctx.close();

  // 4b. Special namaz (the Update form's second tab): Taraweeh, Eid, a nafil or any other namaz on one day, or every day till a last
  //     day; the checks, Edit, Cancel and Remove, what is saved, and the strip on the masjid card till its last day is over
  {
    const SP_OVER = 'aaaaaaaa-0000-4000-8000-00000000000a', SP_OLDSHAPE = 'aaaaaaaa-0000-4000-8000-00000000000b', SP_NAFIL = 'aaaaaaaa-0000-4000-8000-00000000000c';
    const dsp = data();
    dsp.namaz[ILAHI].special = {
      [SP_OVER]: { type: 'nafil', title: 'Over', date: '2026-11-20', jamaats: { j1: '21:00' } },   // its day is over
      [SP_OLDSHAPE]: { type: 'ramzan', from: '2026-12-01', to: '2026-12-30', prayers: { isha: { jamaats: { j1: '20:15' } } } },   // the old Ramzan & Eid shape
      [SP_NAFIL]: { type: 'nafil', title: 'Nafil namaz - Shab-e-Barat', date: '2026-12-10', jamaats: { j1: '22:00' } }
    };
    const spg = await mk({ data: dsp, writes: true, time: '2026-12-02T04:30:00Z' });   // Wed 2 Dec 2026, 10 AM IST
    const strips = () => spg.evaluate(k => [...document.querySelectorAll(`#list .card[data-key="${k}"] .sp-strip`)].map(x => (x.classList.contains('now') ? '* ' : '') + x.innerText.replace(/\s+/g, ' ').trim()), ILAHI);
    const spList = () => spg.evaluate(() => [...document.querySelectorAll('#uSpList .sp-card')].map(c => ['.sp-card-t', '.sp-card-d', '.sp-card-l'].map(q => c.querySelector(q).textContent.replace(/\s+/g, ' ')).join(' | ')));
    const spMsg = () => spg.evaluate(() => ({ msg: document.getElementById('sMsg').textContent, focus: document.activeElement.id || document.activeElement.getAttribute('data-tk') }));
    const spHours = async k => {   // the hours the picker offers (Escape: nothing is picked)
      await spg.click(`.tc[data-tk="${k}"]`);
      const r = await spg.evaluate(P => { const p = document.querySelector(P); return { head: p.querySelector('.tp-h').textContent, h: [...p.querySelectorAll('[data-h]')].map(b => b.getAttribute('data-h')).join() }; }, POP);
      await spg.keyboard.press('Escape'); await spg.waitForTimeout(50); return r;
    };
    const c0 = await strips();
    chk('special namaz on the card: the one coming up (Shab-e-Barat), not one whose day is over, nor one in the old Ramzan & Eid shape',
      c0.join('|') === 'Special namaz · Thu, 10 Dec · 10:00 PM Nafil namaz - Shab-e-Barat', c0);
    await spg.click(`#list [data-upd="${ILAHI}"]`); await spg.waitForSelector('#updBox:not([hidden])');
    await spg.click('#uTabS'); await spg.waitForTimeout(100);
    const s0 = await spg.evaluate(() => ({ tabs: [...document.querySelectorAll('#updBox [role="tab"]')].map(b => b.textContent.trim()).join(), chips: [...document.querySelectorAll('#uSpNew [data-sp-add]')].map(b => b.textContent.trim()).join(),
      editor: !document.getElementById('uSpEd').hidden, ramzan: /Ramzan (&|and) Eid/i.test(document.getElementById('updBox').innerText) }));
    const l0 = await spList();
    chk('the Update form has a "Special namaz" tab (no Ramzan & Eid tab): the coming one is listed, and Taraweeh, Eid-ul-Fitr, Eid-ul-Adha, Nafil or Other can be added',
      s0.tabs === 'Times,Special namaz,Location,Details' && s0.chips === 'Taraweeh,Eid-ul-Fitr namaz,Eid-ul-Adha namaz,Nafil namaz,Other' && !s0.editor && !s0.ramzan &&
      l0.join('/') === 'Nafil namaz - Shab-e-Barat | 10 Dec 2026 | 10:00 PM', { s0, l0 });
    // Taraweeh: from today, every day till the end of the month
    await spg.click('[data-sp-add="taraweeh"]'); await spg.waitForTimeout(100);
    const e0 = await spg.evaluate(() => ({ focus: document.activeElement.id, until: !!document.getElementById('s-until'), list: document.getElementById('uSpList').hidden,
      box: document.getElementById('s-title').value, ph: document.getElementById('s-title').placeholder,
      head: document.querySelector('#uSpEd .sp-ed-h').textContent, cells: [...document.querySelectorAll('#uSpEd .tc')].map(e => e.getAttribute('data-tk')).join(),
      daysAround: /days? (before|after)/i.test(document.getElementById('uSpEd').innerText) }));
    await spg.fill('#s-date', '2026-12-02'); await spg.dispatchEvent('#s-date', 'change'); await spg.fill('#s-until', '2026-12-31');
    await spg.click('#sDone'); const m1 = await spMsg();
    const ht = await spHours('s:taraweeh.j1');
    chk('Taraweeh: its name already in the name box, a first day and "Every day till" (no "days before / after" to show it), a 1st and 2nd jamat picked after Isha (6 to 11 PM); with no time it is refused, with the focus on the time',
      e0.box === 'Taraweeh' && e0.ph === 'Taraweeh' && e0.focus === 's-date' && e0.until && e0.list && e0.head === 'Taraweeh' && e0.cells === 's:taraweeh.j1,s:taraweeh.j2' && !e0.daysAround && m1.msg === 'Add the jamat time.' && m1.focus === 's:taraweeh.j1' &&
      ht.head === 'Hour (PM)' && ht.h === '18,19,20,21,22,23', { e0, m1, ht });
    await setTime(spg, 's:taraweeh.j1', '21:00'); await spg.fill('#s-note', '20 rakat'); await spg.click('#sDone'); await spg.waitForTimeout(80);
    // Eid: one day, two jamats
    await spg.click('[data-sp-add="eidUlFitr"]'); await spg.waitForTimeout(100);
    const e1 = await spg.evaluate(() => ({ box: document.getElementById('s-title').value, until: !!document.getElementById('s-until'), cells: [...document.querySelectorAll('#uSpEd .tc')].map(e => e.getAttribute('data-tk')).join() }));
    await spg.fill('#s-date', '2026-12-05'); await spg.dispatchEvent('#s-date', 'change');
    const he = await spHours('s:eid.j1');
    await setTime(spg, 's:eid.j1', '07:30'); await setTime(spg, 's:eid.j2', '07:00'); await spg.click('#sDone'); const m2 = await spMsg();
    chk('Eid: its name already in the name box, one day only (no "Every day till"), picked after sunrise and before Zuhr (6 AM to 12 PM); a 2nd jamat before the 1st is refused, with the focus on it',
      e1.box === 'Eid-ul-Fitr namaz' && !e1.until && e1.cells === 's:eid.j1,s:eid.j2' && he.h === '6,7,8,9,10,11,12' && /2nd jamat should be after the jamat before it\.$/.test(m2.msg) && m2.focus === 's:eid.j2', { e1, he, m2 });
    await setTime(spg, 's:eid.j2', '08:30'); await spg.click('#sDone'); await spg.waitForTimeout(80);
    // Other: needs its name; a day that is over, or a last day before the first, is refused
    await spg.click('[data-sp-add="other"]'); await spg.waitForTimeout(100);
    const f0 = await spg.evaluate(() => document.activeElement.id), b0 = await spg.evaluate(() => ({ box: document.getElementById('s-title').value, ph: document.getElementById('s-title').placeholder }));
    await spg.click('#sDone'); const m3 = await spMsg();
    await spg.fill('#s-title', 'Salatul Tasbeeh'); await spg.fill('#s-date', '2026-11-30'); await spg.click('#sDone'); const m4 = await spMsg();
    await spg.fill('#s-date', '2026-12-03'); await spg.fill('#s-until', '2026-12-01'); await spg.click('#sDone'); const m5 = await spMsg();
    await spg.fill('#s-until', ''); await spg.dispatchEvent('#s-date', 'change');
    const ho = await spHours('s:other.j1');
    chk('Other: its name comes first, in an empty box ("Example: Salatul Tasbeeh"), and is needed; a day that is over, or a last day before the first, is refused; any hour of the day can be picked',
      f0 === 's-title' && b0.box === '' && b0.ph === 'Example: Salatul Tasbeeh' && m3.msg === 'Write the name of the namaz.' && m3.focus === 's-title' && m4.msg === 'This date has already passed.' && m4.focus === 's-date' &&
      m5.msg === 'The last day should be after the first day.' && m5.focus === 's-until' && ho.h === Array.from({ length: 24 }, (_, i) => i).join(), { f0, b0, m3, m4, m5, ho });
    await setTime(spg, 's:other.j1', '22:15'); await spg.click('#sDone'); await spg.waitForTimeout(80);
    // Edit the one from the database; Cancel adds nothing; Remove takes one off
    await spg.click(`#uSpList [data-sp-edit="${SP_NAFIL}"]`); await spg.waitForTimeout(100);
    const ed = await spg.evaluate(() => ({ title: document.getElementById('s-title').value, date: document.getElementById('s-date').value, time: document.querySelector('.tc[data-tk="s:nafil.j1"] .tc-v').textContent }));
    await setTime(spg, 's:nafil.j1', '22:30'); await spg.click('#sDone'); await spg.waitForTimeout(80);
    await spg.click('[data-sp-add="nafil"]'); await spg.waitForTimeout(80);
    const nf = await spg.evaluate(() => { const b = document.getElementById('s-title'); return { box: b.value, focus: document.activeElement.id, caret: b.selectionStart === b.value.length && b.selectionEnd === b.value.length }; });
    await spg.click('#sCancel'); await spg.waitForTimeout(80);
    await spg.click('[data-sp-add="eidUlAdha"]'); await spg.waitForTimeout(80);
    await spg.fill('#s-date', '2026-12-20'); await spg.dispatchEvent('#s-date', 'change'); await setTime(spg, 's:eid.j1', '07:00'); await spg.click('#sDone'); await spg.waitForTimeout(80);
    const l1 = await spList();
    const adha = await spg.evaluate(() => { const c = [...document.querySelectorAll('#uSpList .sp-card')].find(x => /Adha/.test(x.textContent)); return c ? c.querySelector('[data-sp-del]').getAttribute('data-sp-del') : ''; });
    await spg.click(`#uSpList [data-sp-del="${adha}"]`); await spg.waitForTimeout(80);
    const l2 = await spList(), fRm = await spg.evaluate(() => document.activeElement.id);
    const L2 = ['Taraweeh | 2 Dec 2026 – 31 Dec 2026 | 9:00 PM · 20 rakat', 'Salatul Tasbeeh | 3 Dec 2026 | 10:15 PM', 'Eid-ul-Fitr namaz | 5 Dec 2026 | 7:30 AM, 8:30 AM', 'Nafil namaz - Shab-e-Barat | 10 Dec 2026 | 10:30 PM'];
    chk('a new Nafil starts as "Nafil namaz - ", with the cursor after it to write the occasion', nf.box === 'Nafil namaz - ' && nf.focus === 's-title' && nf.caret, nf);
    chk('Edit opens one with its name, day and time; Cancel adds nothing; Remove takes one off (focus back on the tab); the list is in date order',
      ed.title === 'Nafil namaz - Shab-e-Barat' && ed.date === '2026-12-10' && ed.time === '10:00 PM' && l1.length === 5 && !!adha && l2.join('/') === L2.join('/') && fRm === 'uTabS', { ed, l1, l2, fRm });
    // A nafil whose box is left as it was ("Nafil namaz - "): no name is saved, so the button's name shows (in each reader's language)
    await spg.click('[data-sp-add="nafil"]'); await spg.waitForTimeout(80);
    await spg.fill('#s-date', '2026-12-24'); await spg.dispatchEvent('#s-date', 'change'); await setTime(spg, 's:nafil.j1', '22:00'); await spg.click('#sDone'); await spg.waitForTimeout(80);
    const l3 = await spList();
    chk('a Nafil left as "Nafil namaz - " is listed as "Nafil namaz"', l3.length === 5 && l3[4] === 'Nafil namaz | 24 Dec 2026 | 10:00 PM', l3);
    // Save: into the masjid's times, /namaz/<id>.special
    await spg.fill('#u-pin', '123456'); n0 = spg.ctx.db.writes.length; await spg.click('#uSave'); await saved()(spg);
    const spw = rowsOf(spg.ctx.db.writes.slice(n0)).find(x => x[0] === '/namaz/' + ILAHI) || [], got = (spw[1] || {}).special || {};
    const canon = v => v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
    const SP_WANT = [{ type: 'taraweeh', date: '2026-12-02', until: '2026-12-31', jamaats: { j1: '21:00' }, note: '20 rakat' }, { type: 'other', title: 'Salatul Tasbeeh', date: '2026-12-03', jamaats: { j1: '22:15' } },
      { type: 'eidUlFitr', date: '2026-12-05', jamaats: { j1: '07:30', j2: '08:30' } }, { type: 'nafil', title: 'Nafil namaz - Shab-e-Barat', date: '2026-12-10', jamaats: { j1: '22:30' } },
      { type: 'nafil', date: '2026-12-24', jamaats: { j1: '22:00' } }].map(canon).sort();
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    chk('Save puts them in the masjid\'s times (special): one day or a first and last day, 1 or 2 jamats, a name only when it is more than the button\'s name, a note only when given; the edited one keeps its id; the one that is over and the old shape are dropped',
      spw[2] === 'row' && Object.values(got).map(canon).sort().join() === SP_WANT.join() && !!got[SP_NAFIL] && got[SP_NAFIL].jamaats.j1 === '22:30' && !got[SP_OVER] && !got[SP_OLDSHAPE] &&
      Object.keys(got).every(k => UUID.test(k)) && !(await spg.isVisible('#updBox')), { write: spw.slice(0, 2), got });
    const c1 = await strips();
    chk('the card shows each special namaz till its last day, in date order; the one going on today is lit (Taraweeh: "every day till ...")',
      c1.join('|') === ['* Special namaz · every day till Thu, 31 Dec · 9:00 PM Taraweeh 20 rakat', 'Special namaz · Tomorrow · 10:15 PM Salatul Tasbeeh',
        'Special namaz · Sat, 5 Dec · 7:30 AM, 8:30 AM Eid-ul-Fitr namaz', 'Special namaz · Thu, 10 Dec · 10:30 PM Nafil namaz - Shab-e-Barat', 'Special namaz · Thu, 24 Dec · 10:00 PM Nafil namaz'].join('|'), c1);
    await spg.clock.fastForward(2 * 864e5); await spg.waitForTimeout(300);   // Fri 4 Dec
    const c2 = await strips();
    chk('two days later: the one on 3 Dec is gone from the card, Eid on 5 Dec says "Tomorrow", Taraweeh goes on',
      c2.join('|') === ['* Special namaz · every day till Thu, 31 Dec · 9:00 PM Taraweeh 20 rakat', 'Special namaz · Tomorrow · 7:30 AM, 8:30 AM Eid-ul-Fitr namaz',
        'Special namaz · Thu, 10 Dec · 10:30 PM Nafil namaz - Shab-e-Barat', 'Special namaz · Thu, 24 Dec · 10:00 PM Nafil namaz'].join('|'), c2);
    await chooseLang(spg, 'ur');
    const c3 = await strips();
    chk('in Urdu the card says "خاص نماز", with no placeholder left; a name left as the button\'s shows in Urdu, a name written in the box as it was written; no page errors (special namaz)',
      c3.length === 4 && c3.every(x => x.includes('خاص نماز') && !/\{\w+\}/.test(x)) && c3.some(x => x.includes('تراویح')) && c3.some(x => x.includes('عید الفطر کی نماز')) &&
      c3.some(x => x.includes('Nafil namaz - Shab-e-Barat')) && c3.some(x => /نفل نماز$/.test(x)) && !spg.errs.length, { c3, errs: spg.errs });
    const urDots = await spg.evaluate(() => document.body.innerText.match(/.{0,12}·.{0,12}/g) || []);
    chk('in Urdu no "·" shows anywhere (next to a number it looks like the Urdu zero ۰): the card says "خاص نماز، ..."',
      !urDots.length && c3.every(x => x.includes('خاص نماز، ')), { urDots, c3 });
    await spg.ctx.close();
  }

  // 5. keyboard focus stays inside an open popup; the page behind cannot be reached, and works again after closing
  const fpg = await mk();
  const popups = [['#setBtn', '#setBox', 'setBtn'], ['#list .card [data-upd]', '#updBox', null], ['#yearBtn', '#yearBox', 'yearBtn'], ['#calBtn', '#calBox', 'calBtn'],
    ['#cityPick', '#pickBox', 'cityPick'], ['#areaPick', '#pickBox', 'areaPick'], ['[data-add="masjid"]', '#addBox', null]];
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
  chk('Tab stays inside every popup (Update and Add a masjid too); the page works again after closing', !trapBad.length && !fpg.errs.length, { trapBad, errs: fpg.errs });
  await fpg.ctx.close();

  // 6. logo, icons, link preview and app manifest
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
  const ipg = await mk();
  const live = await ipg.evaluate(async () => ({ logo: document.querySelector('.logo').naturalWidth, manifest: (await fetch('manifest.webmanifest')).ok }));
  chk('the page shows the logo in the top bar and serves the manifest', live.logo > 0 && live.manifest && !ipg.errs.length, { live, errs: ipg.errs });
  await ipg.ctx.close();
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
