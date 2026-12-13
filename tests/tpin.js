// The masjid PIN on the Update form (served as /pin.html: only Masjid-E-Ilahi has a PIN, 123456). The PIN guards both
// the times and the location. No "previous time" button and no "who changed it". Uses a small fake shared database that
// remembers what it is sent.
const { chromium } = require('playwright'); const fs = require('fs');
const { STUB, serve, TEST_PIN_KEY, TEST_PIN, eachPage, pick, setTime } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
(async () => {
  const srv = await serve(8851); const URL = 'http://localhost:8851/pin.html';
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  await ctx.route('https://unpkg.com/**', r => r.request().url().endsWith('.css') ? r.fulfill({ contentType: 'text/css', body: '' }) : r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(STUB, 'utf8') }));
  await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
  const store = {}, puts = [];
  await ctx.route('https://fb.example.com/**', r => {
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' }, m = r.request().method(), path = new globalThis.URL(r.request().url()).pathname;
    if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    if (m === 'PUT') { const body = r.request().postData(); const k = /^\/(jamaat|location)\/(.+)\.json$/.exec(path); if (k) { store[k[1] + '/' + k[2]] = JSON.parse(body); puts.push(k[1] + '/' + k[2]); } return r.fulfill({ headers: h, contentType: 'application/json', body }); }
    const all = kind => { const o = {}; Object.keys(store).filter(x => x.startsWith(kind + '/')).forEach(x => { o[x.slice(kind.length + 1)] = store[x]; }); return Object.keys(o).length ? JSON.stringify(o) : 'null'; };
    return r.fulfill({ headers: h, contentType: 'application/json', body: path === '/jamaat.json' ? all('jamaat') : (path === '/location.json' ? all('location') : 'null') });
  });
  const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
  await pg.clock.install({ time: new Date('2026-12-02T04:30:00Z') });   // 10 AM IST: the time picker offers that day's times
  await pg.goto(URL); await pg.waitForTimeout(400);
  const open = async key => { await pg.click(`#list [data-upd="${key}"]`); await pg.waitForTimeout(150); };
  const card = () => pg.evaluate(k => (document.querySelector('#list [data-key="' + k + '"]') || {}).textContent || '', TEST_PIN_KEY);

  await open(TEST_PIN_KEY);
  chk('PIN box shows for a masjid whose PIN is not known on this phone', await pg.isVisible('#pinRow'));
  chk('no "bring back the previous time" button and no "your name" box', !(await pg.$('#uUndo')) && !(await pg.$('#u-by')));
  await setTime(pg, 'fajr', '05:55'); await pg.fill('#u-pin', '000000'); await pg.click('#uSave'); await pg.waitForTimeout(300);
  chk('wrong PIN: message, nothing sent, form stays open', /PIN/.test(await pg.textContent('#uMsg')) && puts.length === 0 && await pg.isVisible('#updBox'), { msg: await pg.textContent('#uMsg'), puts });
  await pg.fill('#u-pin', ''); await pg.click('#uSave'); await pg.waitForTimeout(300);
  chk('empty PIN is refused too', puts.length === 0 && /PIN/.test(await pg.textContent('#uMsg')));
  await pg.fill('#u-pin', TEST_PIN); await pg.click('#uSave'); await pg.waitForTimeout(400);
  const e = store['jamaat/' + TEST_PIN_KEY] || {};
  chk('right PIN: saved to the database, without a name or a previous time', puts.length === 1 && e.t && e.t.fajr === '05:55' && !('by' in e) && !('prev' in e), e);
  chk('the PIN is never sent to the database', !JSON.stringify(e).includes(TEST_PIN), e);
  const c1 = await card();
  chk('card shows the new time, and no "changed by"', c1.includes('5:55') && !/changed by|ne badla/i.test(c1), c1.slice(0, 300));
  chk('form closed after saving', !(await pg.isVisible('#updBox')));

  await open(TEST_PIN_KEY);
  chk('PIN box is hidden once the right PIN was entered on this phone', !(await pg.isVisible('#pinRow')));
  await pg.click('#updCancel'); await pg.waitForTimeout(100);
  await pg.reload(); await pg.waitForTimeout(500);
  await open(TEST_PIN_KEY);
  chk('the phone still remembers the PIN after a reload', !(await pg.isVisible('#pinRow')));
  await pg.click('#updCancel'); await pg.waitForTimeout(100);

  // the PIN guards the location too, and one masjid's PIN does not open another
  const other = await pg.evaluate(k => [...document.querySelectorAll('#list [data-upd]')].map(x => x.getAttribute('data-upd')).filter(v => v !== k)[0], TEST_PIN_KEY);
  await open(other);
  chk('a masjid with no PIN set shows the PIN box', await pg.isVisible('#pinRow'));
  await pg.click('#uTabL'); await pg.fill('#locPaste', '19.14321, 77.30123'); await pg.click('#uSave'); await pg.waitForTimeout(300);
  chk('a location change without the PIN is refused (nothing sent)', puts.length === 1 && /PIN/.test(await pg.textContent('#uMsg')) && await pg.isVisible('#updBox'), { puts, msg: await pg.textContent('#uMsg') });
  await pg.fill('#u-pin', TEST_PIN); await pg.click('#uSave'); await pg.waitForTimeout(300);
  chk('another masjid cannot be changed with this PIN', puts.length === 1 && /PIN/.test(await pg.textContent('#uMsg')), { puts, msg: await pg.textContent('#uMsg') });
  await pg.click('#updCancel'); await pg.waitForTimeout(100);
  await open(TEST_PIN_KEY); await pg.click('#uTabL'); await pg.fill('#locPaste', '19.14321, 77.30123'); await pg.click('#uSave'); await pg.waitForTimeout(400);
  chk('its own masjid: the location saves (the phone knows the PIN), times untouched', puts.length === 2 && puts[1] === 'location/' + TEST_PIN_KEY && store['location/' + TEST_PIN_KEY].lat === 19.14321, puts);

  // every masjid in the list must have a PIN in the code (a renamed masjid or area changes its key and would lose its PIN)
  const src = fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  const hashed = [...(/var PIN_HASH = \{([\s\S]*?)\n  \};/.exec(src) || [0, ''])[1].matchAll(/'([^']+)': '[0-9a-f]{64}'/g)].map(m => m[1]);
  const pinPage = await ctx.newPage(); await pinPage.goto('http://localhost:8851/fb.html'); await pinPage.waitForTimeout(300);
  const all = [];
  for (const city of await pinPage.$$eval('#city option', os => os.map(o => o.value))) {
    await pick(pinPage, 'city', city);
    (await eachPage(pinPage, p => p.$$eval('#list [data-upd]', xs => xs.map(x => x.getAttribute('data-upd'))))).forEach(ks => all.push(...ks));
  }
  chk('every masjid in the list has a PIN in index.html, and no PIN is left over', all.length > 40 && all.every(k => hashed.includes(k)) && hashed.every(k => all.includes(k)), { n: all.length, missing: all.filter(k => !hashed.includes(k)), extra: hashed.filter(k => !all.includes(k)) });
  chk('no page errors', !pg.errs.length, pg.errs);
  console.log(ok + ' passed, ' + bad + ' failed');
  await b.close(); srv.close && srv.close(); process.exit(bad ? 1 : 0);
})();
