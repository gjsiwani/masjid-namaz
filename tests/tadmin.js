// The admin page at /admin (needs the Firebase emulator, see emu.js). A device is an admin only when its ID is under /admins
// (set in the Firebase console). It approves or rejects new masjids (a new PIN is made and shown once; a new city is made when
// asked for), new programmes and removal requests, makes a new PIN for a masjid, and brings a removed masjid back.
const { chromium } = require('playwright');
const crypto = require('crypto');
const { serve, ready, data, CITY, masjidId, ILAHI, TEST_PIN, pinHash } = require('./helpers');
const { EMU } = require('./emu');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const ymd = n => new Date(Date.now() + n * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
(async () => {
  const D = data(), NANDED = CITY.Nanded, MUMBRA_M = masjidId('Taiba Masjid', 'Mumbra');
  const A = '11111111-aaaa-4aaa-8aaa-111111111111', B = '22222222-bbbb-4bbb-8bbb-222222222222', C = '66666666-ffff-4fff-8fff-666666666666';
  const P = '33333333-cccc-4ccc-8ccc-333333333333', Q = '44444444-dddd-4ddd-8ddd-444444444444', R = '55555555-eeee-4eee-8eee-555555555555';
  const now = Date.now(), who = { name: 'Ahmed', phone: '98765 43210', email: 'ahmed@example.com' };
  const times = { fajr: { jamaats: { j1: '06:15' } }, zuhr: { jamaats: { j1: '13:30' } }, asr: { azan: '16:20', jamaats: { j1: '16:45' } }, isha: { jamaats: { j1: '20:00', j2: '21:00' } }, jumuah: { jamaats: { j1: '13:30' }, khutbah: '13:15' } };
  await EMU.reset();
  await EMU.owner('PUT', '/', Object.assign(D, {
    pins: { [ILAHI]: pinHash(ILAHI, TEST_PIN) },
    pendingMasjid: {
      [A]: { masjid: { name: 'Masjid Noor E Islam', area: 'Station Road', city: NANDED, location: { lat: 19.1402, lng: 77.3051 }, facilities: { wudu: true } }, namaz: { prayers: times }, submitter: who, note: 'Near the bus stand', createdAt: now - 3600e3 },
      [B]: { masjid: { name: 'Jama Masjid', area: 'Old Town', location: { lat: 19.2704, lng: 76.7742 } }, newCity: { name: 'Parbhani', state: 'Maharashtra' }, namaz: { prayers: times }, submitter: who, createdAt: now - 1800e3 },
      [C]: { masjid: { name: 'Masjid Bilal', area: 'Itwara', location: { lat: 19.15, lng: 77.31 } }, newCity: { name: 'nanded' }, namaz: { prayers: times }, submitter: who, createdAt: now - 1200e3 }
    },
    masjidIndex: { [NANDED]: { 'masjidnooreislam~stationroad': A }, 'new-parbhani': { 'jamamasjid~oldtown': B }, 'new-nanded': { 'masjidbilal~itwara': C } },
    pendingPrograms: {
      [P]: { program: { title: 'Mehfil-e-Naat', type: 'naat', city: NANDED, date: ymd(3), afterPrayer: 'isha', startTime: '21:00', venue: { name: 'Community Hall', area: 'Station Road' }, message: 'Line one\n*Bold line*' }, submitter: who, createdAt: now - 600e3 },
      [Q]: { program: { title: 'Spam programme', city: NANDED, date: ymd(2), masjid: ILAHI }, submitter: who, createdAt: now - 500e3 }
    },
    requests: { [R]: { type: 'removeMasjid', masjid: MUMBRA_M, reason: 'This masjid has moved to a new building.', createdAt: now - 100e3 } }
  }));
  const srv = await serve(8819); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 } });
  await EMU.route(ctx);
  await ctx.route('https://unpkg.com/**', r => r.abort());
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:8819' });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  const yes = async () => { await pg.waitForSelector('#askDlg[open]'); await pg.click('#askYes'); };
  const pinShown = async () => { await pg.waitForSelector('#pinDlg[open]'); const pin = (await pg.textContent('#pinV')).replace(/\s/g, ''); return pin; };

  // 1. not an admin yet: the device's ID and how to add it; nothing private is read
  await pg.goto('http://localhost:8819/admin'); await pg.waitForSelector('#gate:not([hidden])');
  const uid = await pg.textContent('#uid');
  chk('a new device: "not an admin yet", its ID to add under admins in the Firebase console, nothing else shown', uid.length > 10 && await pg.isHidden('#panel') && /admins/.test(await pg.textContent('#gate')) &&
    (await pg.getAttribute('meta[name="robots"]', 'content')) === 'noindex, nofollow', uid);
  chk('the app has no link to the admin page', !(await pg.evaluate(async () => /\/admin|admin\.html/.test(await (await fetch('/')).text()))));
  await pg.click('#copyUid'); chk('Copy ID copies it', await pg.evaluate(() => navigator.clipboard.readText()) === uid);
  await EMU.owner('PUT', '/admins/' + uid, true);
  await pg.click('#check'); await pg.waitForSelector('#panel:not([hidden])');
  chk('once added: the panel with what is waiting (3 masjids, 2 programmes, 1 removal request)', [await pg.textContent('#n-m'), await pg.textContent('#n-p'), await pg.textContent('#n-r')].join() === '3,2,1');
  chk('an admin cannot make other devices admins from the page (admins are set only in the console)', (await EMU.req('PUT', '/admins/someone', true, { token: await pg.evaluate(() => JSON.parse(localStorage.getItem('mjt-admin-auth-v1')).token) })).status === 401);

  // 2. a new masjid: approve, with a new PIN shown once
  const cardA = pg.locator(`[data-pm="${A}"]`);
  chk('the waiting masjid shows its details, times and sender (phone and email links)', /Station Road/.test(await cardA.textContent()) && /6:15 AM/.test(await cardA.textContent()) &&
    (await cardA.locator('a[href^="tel:"]').count()) > 0 && (await cardA.locator('a[href^="mailto:"]').count()) > 0);
  await cardA.locator('[data-act="approveM"]').click(); await yes();
  const pinA = await pinShown();
  chk('approving shows the new 6-digit PIN once, with Copy, "Email it" (to the sender) and "Call"', /^\d{6}$/.test(pinA) && /^mailto:ahmed%40example\.com\?subject=/.test(await pg.getAttribute('#pinMail', 'href')) &&
    (await pg.getAttribute('#pinCall', 'href')) === 'tel:9876543210', pinA);
  await pg.click('#pinCopy'); chk('Copy PIN copies it', await pg.evaluate(() => navigator.clipboard.readText()) === pinA);
  await pg.click('#pinDone');
  const mA = await EMU.owner('GET', '/masjid/' + A), nA = await EMU.owner('GET', '/namaz/' + A);
  chk('approved: the masjid (active, last in its city), its times and its PIN (only the hash) are saved; the waiting copy and its name check are gone',
    mA && mA.status === 'active' && mA.city === NANDED && mA.order === 31 && nA && nA.prayers.fajr.jamaats.j1 === '06:15' && typeof nA.confirmedAt === 'number' &&
    (await EMU.owner('GET', '/pins/' + A)) === pinHash(A, pinA) && !(await EMU.owner('GET', '/pendingMasjid/' + A)) && !(await EMU.owner('GET', '/masjidIndex/' + NANDED)), { mA, nA });
  // a new city asked for, and a "new city" that is really a listed one
  const cardC = pg.locator(`[data-pm="${C}"]`);
  chk('"nanded" as a new city: the page picks the listed Nanded instead', /already has Nanded/.test(await cardC.textContent()) && (await cardC.locator('.e-city').inputValue()) === NANDED);
  await cardC.locator('[data-act="approveM"]').click(); await yes(); await pinShown(); await pg.click('#pinDone');
  chk('approved into Nanded (no new city)', (await EMU.owner('GET', '/masjid/' + C)).city === NANDED && Object.keys(await EMU.owner('GET', '/cities')).length === 3);
  const cardB = pg.locator(`[data-pm="${B}"]`);
  await cardB.locator('.e-clabel').fill('Parbhani'); await cardB.locator('.e-name').fill('Jama Masjid Parbhani');
  await cardB.locator('[data-act="approveM"]').click(); await yes(); await pinShown(); await pg.click('#pinDone');
  const mB = await EMU.owner('GET', '/masjid/' + B), cities = await EMU.owner('GET', '/cities'), nc = cities[mB.city];
  chk('a new city: made with the masjid\'s map pin as its centre, shown last in the city list; the name can be fixed before approving',
    !!nc && nc.name === 'Parbhani' && nc.label === 'Parbhani' && nc.status === 'active' && nc.order === 4 && nc.location.lat === 19.2704 && mB.name === 'Jama Masjid Parbhani' && mB.order === 1, { nc, mB });

  // 3. programmes: approve one, reject one
  await pg.click('#tab-p');
  await pg.locator(`[data-pp="${P}"] [data-act="approveP"]`).click(); await yes(); await pg.waitForTimeout(700);
  await pg.locator(`[data-pp="${Q}"] [data-act="rejectP"]`).click(); await yes(); await pg.waitForTimeout(700);
  const pr = await EMU.owner('GET', '/programs/' + P);
  chk('a programme approved is live (scheduled); one rejected is deleted; none left waiting', pr && pr.status === 'scheduled' && pr.venue.name === 'Community Hall' && !(await EMU.owner('GET', '/programs/' + Q)) &&
    !(await EMU.owner('GET', '/pendingPrograms')) && /Rejected: Spam programme/.test(await pg.textContent('#msg')), pr);

  // 4. a removal request: the masjid is hidden (not deleted), and can be brought back
  await pg.click('#tab-r');
  chk('the request shows the masjid and the reason', /Taiba Masjid/.test(await pg.textContent('#tp-r')) && /new building/.test(await pg.textContent('#tp-r')));
  await pg.locator(`[data-rq="${R}"] [data-act="approveR"]`).click(); await yes(); await pg.waitForTimeout(700);
  chk('approved: the masjid is marked removed (hidden in the app), the request is closed', (await EMU.owner('GET', '/masjid/' + MUMBRA_M)).status === 'deleted' && !(await EMU.owner('GET', '/requests')));
  await pg.click('#tab-a'); await pg.selectOption('#aCity', CITY.Mumbra);
  await pg.locator(`[data-m="${MUMBRA_M}"] [data-act="restore"]`).click(); await yes(); await pg.waitForTimeout(700);
  chk('"Bring back" puts it back in the app', (await EMU.owner('GET', '/masjid/' + MUMBRA_M)).status === 'active');

  // 5. a new PIN for a masjid: the old one stops working
  await pg.selectOption('#aCity', NANDED); await pg.fill('#aQ', 'ilahi');
  await pg.locator(`[data-m="${ILAHI}"] [data-act="pin"]`).click(); await yes();
  const pinI = await pinShown(); await pg.click('#pinDone');
  chk('"New PIN": a new 6-digit PIN is saved (its hash only), the old one no longer matches', /^\d{6}$/.test(pinI) && (await EMU.owner('GET', '/pins/' + ILAHI)) === pinHash(ILAHI, pinI) && pinI !== TEST_PIN);
  chk('no PIN is ever written in clear (only SHA-256 hashes under /pins)', Object.values(await EMU.owner('GET', '/pins')).every(h => /^[0-9a-f]{64}$/.test(h)));
  chk('no errors on the admin page', !errs.length, errs);

  // 6. in the app: the new masjid with its PIN, the new city, the approved programme
  const app = await ctx.newPage(); const aerrs = []; app.on('pageerror', e => aerrs.push(e.message));
  await app.goto('http://localhost:8819/'); await ready(app);
  const opts = await app.$$eval('#city option', os => os.map(o => o.textContent));
  chk('the app lists the new city', opts.includes('Parbhani'), opts);
  await app.fill('#q', 'noor'); await app.waitForTimeout(400);
  await app.click(`#list [data-upd="${A}"]`); await app.waitForSelector('#updBox:not([hidden])');
  await app.click('.tc[data-tk="u:fajr.j1"]'); await app.click('.tp-pop:not([hidden]) [data-d="1"]'); await app.click('.tp-pop:not([hidden]) .tp-done');
  await app.fill('#u-pin', pinA); await app.click('#uSave'); await app.waitForSelector('#updBox', { state: 'hidden', timeout: 10000 }).catch(() => {});
  chk('the new masjid is in the app and its PIN from the admin page saves', (await EMU.owner('GET', '/namaz/' + A)).prayers.fajr.jamaats.j1 === '06:16');
  await app.click('.tab[data-view="programs"] >> visible=true'); await app.waitForTimeout(500);
  chk('the approved programme is on the Programs page, the rejected one is not', await app.locator('.pc', { hasText: 'Mehfil-e-Naat' }).count() === 1 && await app.locator('.pc', { hasText: 'Spam programme' }).count() === 0);
  chk('no errors in the app', !aerrs.length, aerrs);
  console.log(`\n${ok} passed, ${bad} failed`);
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
