// The masjid PIN on the Update Timings form (served as /pin.html: only Masjid-E-Ilahi has a PIN, 123456),
// who changed the time, and bringing the previous time back. Uses a small fake shared database that remembers what it is sent.
const { chromium } = require('playwright'); const fs = require('fs');
const { STUB, serve, TEST_PIN_KEY, TEST_PIN } = require('./helpers');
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
    if (m === 'PUT') { const body = r.request().postData(); const k = /^\/jamaat\/(.+)\.json$/.exec(path); if (k) { store[k[1]] = JSON.parse(body); puts.push(k[1]); } return r.fulfill({ headers: h, contentType: 'application/json', body }); }
    return r.fulfill({ headers: h, contentType: 'application/json', body: path === '/jamaat.json' && Object.keys(store).length ? JSON.stringify(store) : 'null' });
  });
  const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
  await pg.goto(URL); await pg.waitForTimeout(400);
  const open = async key => { await pg.evaluate(() => document.getElementById('adminBtn').click()); await pg.waitForTimeout(150); await pg.selectOption('#uMasjid', key); await pg.waitForTimeout(100); };
  const card = () => pg.evaluate(k => (document.querySelector('#list [data-key="' + k + '"]') || {}).textContent || '', TEST_PIN_KEY);

  await open(TEST_PIN_KEY);
  chk('PIN box shows for a masjid whose PIN is not known on this phone', await pg.isVisible('#pinRow'));
  chk('Undo button is hidden before any change', !(await pg.isVisible('#uUndo')));
  await pg.fill('#u-fajr', '5:55 AM'); await pg.fill('#u-pin', '000000'); await pg.click('#uSave'); await pg.waitForTimeout(300);
  chk('wrong PIN: message, nothing sent, form stays open', /PIN/.test(await pg.textContent('#uMsg')) && puts.length === 0 && await pg.isVisible('#updBox'), { msg: await pg.textContent('#uMsg'), puts });
  await pg.fill('#u-pin', ''); await pg.click('#uSave'); await pg.waitForTimeout(300);
  chk('empty PIN is refused too', puts.length === 0 && /PIN/.test(await pg.textContent('#uMsg')));
  await pg.fill('#u-by', 'Test Bhai'); await pg.fill('#u-pin', TEST_PIN); await pg.click('#uSave'); await pg.waitForTimeout(400);
  const e = store[TEST_PIN_KEY] || {};
  chk('right PIN: saved to the database with who changed it and the previous time', puts.length === 1 && e.by === 'Test Bhai' && e.t && e.t.fajr === '05:55' && e.prev && e.prev.t && /^\d\d:\d\d$/.test(e.prev.t.fajr) && e.prev.t.fajr !== '05:55' && !('prev' in e.prev), e);
  chk('the PIN is never sent to the database', !JSON.stringify(e).includes(TEST_PIN), e);
  const c1 = await card();
  chk('card shows the new time and who changed it', c1.includes('5:55') && /Test Bhai/.test(c1), c1.slice(0, 300));
  chk('form closed after saving', !(await pg.isVisible('#updBox')));

  await open(TEST_PIN_KEY);
  chk('PIN box is hidden once the right PIN was entered on this phone', !(await pg.isVisible('#pinRow')));
  chk('Undo button shows after a change', await pg.isVisible('#uUndo'));
  const before = e.prev.t.fajr;
  await pg.click('#uUndo'); await pg.waitForTimeout(400);
  const e2 = store[TEST_PIN_KEY] || {};
  chk('Undo saves the previous time back, and keeps the changed one as its own previous', puts.length === 2 && e2.t.fajr === before && e2.prev && e2.prev.t.fajr === '05:55', e2);
  chk('card is back to the old time', !(await card()).includes('5:55'), (await card()).slice(0, 200));

  await pg.reload(); await pg.waitForTimeout(500);
  await open(TEST_PIN_KEY);
  chk('the phone still remembers the PIN after a reload', !(await pg.isVisible('#pinRow')));
  await pg.evaluate(() => document.getElementById('updCancel').click()); await pg.waitForTimeout(100);

  // the pencil in the top bar is easy to miss: every card has its own "Update this masjid time" button
  const first = await pg.evaluate(() => { const b = document.querySelector('#list .btn.tedit'); return b ? { key: b.getAttribute('data-upd'), text: b.textContent.trim() } : null; });
  await pg.click('#list .btn.tedit'); await pg.waitForTimeout(200);
  chk('card button opens the form with that masjid already chosen', !!first && /Update/.test(first.text) && await pg.isVisible('#updBox') && (await pg.inputValue('#uMasjid')) === first.key, first);
  await pg.evaluate(() => document.getElementById('updCancel').click()); await pg.waitForTimeout(100);

  const other = await pg.evaluate(k => [].map.call(document.querySelectorAll('#uMasjid option'), o => o.value).filter(v => v !== k)[0], TEST_PIN_KEY);
  await open(other);
  chk('a masjid with no PIN set shows the PIN box', await pg.isVisible('#pinRow'));
  await pg.fill('#u-fajr', '5:55 AM'); await pg.fill('#u-pin', TEST_PIN); await pg.click('#uSave'); await pg.waitForTimeout(300);
  chk('another masjid cannot be changed with this PIN', puts.length === 2 && /PIN/.test(await pg.textContent('#uMsg')), { puts, msg: await pg.textContent('#uMsg') });
  // every masjid in the list must have a PIN in the code (a renamed masjid or area changes its key and would lose its PIN)
  const keys = await pg.evaluate(() => [].map.call(document.querySelectorAll('#uMasjid option'), o => o.value));
  const src = fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  const hashed = [...(/var PIN_HASH = \{([\s\S]*?)\n  \};/.exec(src) || [0, ''])[1].matchAll(/'([^']+)': '[0-9a-f]{64}'/g)].map(m => m[1]);
  const pinPage = await ctx.newPage(); await pinPage.goto('http://localhost:8851/fb.html'); await pinPage.waitForTimeout(300);
  const all = await pinPage.evaluate(() => [].map.call(document.querySelectorAll('#uMasjid option'), o => o.value));
  chk('every masjid in the list has a PIN in index.html, and no PIN is left over', all.length > 40 && all.every(k => hashed.includes(k)) && hashed.every(k => all.includes(k)), { missing: all.filter(k => !hashed.includes(k)), extra: hashed.filter(k => !all.includes(k)) });
  chk('no page errors', !pg.errs.length, pg.errs);
  console.log(ok + ' passed, ' + bad + ' failed');
  await b.close(); srv.close && srv.close(); process.exit(bad ? 1 : 0);
})();
