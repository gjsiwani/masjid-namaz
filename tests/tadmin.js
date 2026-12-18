// The admin page at /admin (needs the Firebase emulator, see emu.js). Admins sign in with Google (a pretend Google account from
// the emulator; Firebase's sign-in library is a stand-in, see firebaseAuthMock), and an account is an admin only when its ID is
// under /admins (set in the Firebase console). It approves or rejects new masjids (a new PIN is made and shown once; a new city is made when
// asked for), new programmes, changes sent without a PIN and removal requests, makes a new PIN for a masjid, and brings a removed masjid back.
const { chromium } = require('playwright');
const crypto = require('crypto');
const { serve, ready, data, CITY, masjidId, ILAHI, TEST_PIN, pinHash } = require('./helpers');
const { EMU, firebaseAuthMock } = require('./emu');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const ymd = n => new Date(Date.now() + n * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
(async () => {
  const D = data(), NANDED = CITY.Nanded, MUMBRA_M = masjidId('Taiba Masjid', 'Mumbra');
  const A = '11111111-aaaa-4aaa-8aaa-111111111111', B = '22222222-bbbb-4bbb-8bbb-222222222222', C = '66666666-ffff-4fff-8fff-666666666666';
  const P = '33333333-cccc-4ccc-8ccc-333333333333', Q = '44444444-dddd-4ddd-8ddd-444444444444', R = '55555555-eeee-4eee-8eee-555555555555';
  const E = '77777777-aaaa-4aaa-8aaa-777777777777';   // sent with only its name, area and city (no map pin, no times)
  const ME = '88888888-aaaa-4aaa-8aaa-888888888888', PE = '99999999-bbbb-4bbb-8bbb-999999999999';   // changes sent without a PIN
  const PROG = Object.keys(D.programs).find(k => D.programs[k].masjid === ILAHI), PROG_TITLE = D.programs[PROG].title;
  const now = Date.now(), who = { name: 'Ahmed', phone: '98765 43210', email: 'ahmed@example.com' };
  const times = { fajr: { jamaats: { j1: '06:15' } }, zuhr: { jamaats: { j1: '13:30' } }, asr: { azan: '16:20', jamaats: { j1: '16:45' } }, isha: { jamaats: { j1: '20:00', j2: '21:00' } }, jumuah: { jamaats: { j1: '13:30' }, khutbah: '13:15' } };
  await EMU.reset();
  await EMU.owner('PUT', '/', Object.assign(D, {
    pins: { [ILAHI]: pinHash(ILAHI, TEST_PIN) },
    pendingMasjid: {
      [A]: { masjid: { name: 'Masjid Noor E Islam', area: 'Station Road', city: NANDED, location: { lat: 19.1402, lng: 77.3051 }, facilities: { wudu: true } }, namaz: { prayers: times }, submitter: who, note: 'Near the bus stand', createdAt: now - 3600e3 },
      [B]: { masjid: { name: 'Jama Masjid', area: 'Old Town', location: { lat: 19.2704, lng: 76.7742 } }, newCity: { name: 'Parbhani', state: 'Maharashtra' }, namaz: { prayers: times }, submitter: who, createdAt: now - 1800e3 },
      [C]: { masjid: { name: 'Masjid Bilal', area: 'Itwara', location: { lat: 19.15, lng: 77.31 } }, newCity: { name: 'nanded' }, namaz: { prayers: times }, submitter: who, createdAt: now - 1200e3 },
      [E]: { masjid: { name: 'Masjid Umar', area: 'Deglur Naka, https://maps.app.goo.gl/' + 'x'.repeat(80), city: NANDED }, submitter: who, createdAt: now - 600e3 }   // a pasted map link as the area
    },
    masjidIndex: { [NANDED]: { 'masjidnooreislam~stationroad': A }, 'new-parbhani': { 'jamamasjid~oldtown': B }, 'new-nanded': { 'masjidbilal~itwara': C } },
    pendingPrograms: {
      [P]: { program: { title: 'Mehfil-e-Naat', type: 'naat', city: NANDED, date: ymd(3), afterPrayer: 'isha', startTime: '21:00', venue: { name: 'Community Hall', area: 'Station Road' }, message: 'Line one\n*Bold line*' }, submitter: who, createdAt: now - 600e3 },
      [Q]: { program: { title: 'Spam programme', city: NANDED, date: ymd(2), masjid: ILAHI }, submitter: who, createdAt: now - 500e3 }
    },
    requests: { [R]: { type: 'removeMasjid', masjid: MUMBRA_M, reason: 'This masjid has moved to a new building.', submitter: who, createdAt: now - 100e3 } },
    masjidEdits: { [ME]: { masjid: ILAHI, changes: { imam: 'Maulana Yusuf', prayers: Object.assign({}, D.namaz[ILAHI].prayers, { fajr: { jamaats: { j1: '06:25' } } }) }, submitter: who, note: 'Fajr changes from Monday', createdAt: now - 300e3 } },
    programEdits: { [PE]: { program: PROG, changes: { title: 'Changed by a stranger', status: 'cancelled' }, submitter: who, createdAt: now - 200e3 } }
  }));
  const srv = await serve(8819); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 } });
  const ac = await EMU.route(ctx);
  const G = await EMU.google('admin@example.com'), fbm = await firebaseAuthMock(ctx, G);
  await ctx.route('https://unpkg.com/**', r => r.abort());
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:8819' });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  const yes = async () => { await pg.waitForSelector('#askDlg[open]'); await pg.click('#askYes'); };
  const pinShown = async () => { await pg.waitForSelector('#pinDlg[open]'); const pin = (await pg.textContent('#pinV')).replace(/\s/g, ''); return pin; };

  // 1. signed out: only "Sign in with Google", nothing is read; then signed in but not an admin yet: the account's ID and how to add it
  await pg.goto('http://localhost:8819/admin'); await pg.waitForSelector('#signin:not([hidden])');
  chk('signed out: only "Sign in with Google" (Firebase\'s sign-in library, the pinned version), nothing read from the database; kept out of search engines',
    await pg.isHidden('#panel') && await pg.isHidden('#gate') && /Not signed in/.test(await pg.textContent('#who')) && await pg.isHidden('#signOut') &&
    fbm.urls.length === 2 && fbm.urls.every(u => u.includes('/firebasejs/12.19.0/')) && !ac.passes.length && (await pg.getAttribute('meta[name="robots"]', 'content')) === 'noindex, nofollow',
    { urls: fbm.urls, reads: ac.passes });
  await pg.evaluate(() => { window.__authMock.popup = 'blocked'; }); await pg.click('#google'); await pg.waitForTimeout(200);
  chk('a blocked sign-in window: a message says to allow pop-ups', /Allow pop-ups/.test(await pg.textContent('#msg')), await pg.textContent('#msg'));
  await pg.evaluate(() => { window.__authMock.popup = 'closed'; }); await pg.click('#google'); await pg.waitForTimeout(200);
  chk('the sign-in window closed without choosing: no message, still "Sign in"', !(await pg.textContent('#msg')) && await pg.isVisible('#signin'), await pg.textContent('#msg'));
  await pg.evaluate(() => { window.__authMock.popup = 'ok'; }); await pg.click('#google'); await pg.waitForSelector('#gate:not([hidden])');
  const uid = await pg.textContent('#uid'), cfg = await pg.evaluate(() => ({ o: window.__authMock.options, params: window.__authMock.params, provider: window.__authMock.provider }));
  const gate = (await pg.textContent('#gate')).replace(/\s+/g, ' ');
  chk('signed in with Google (the account is chosen each time), not an admin: only "not added as an admin" and the ID to add, no steps',
    uid === G.uid && /admin@example\.com is not added as an admin\. Use this ID to add it/.test(gate) && !/Firebase console|Realtime Database/.test(gate) && await pg.isHidden('#panel') &&
    /Signed in as admin@example\.com/.test(await pg.textContent('#who')) && await pg.isVisible('#signOut') && cfg.provider === 'google.com' && cfg.params.prompt === 'select_account' &&
    cfg.o.authDomain === 'jamat-finder-001.firebaseapp.com' && cfg.o.projectId === 'jamat-finder-001' && /^1:\d+:web:[0-9a-f]+$/.test(cfg.o.appId) && cfg.o.apiKey.startsWith('AIza'), { uid, cfg, gate });
  chk('the app has no link to the admin page', !(await pg.evaluate(async () => /\/admin|admin\.html/.test(await (await fetch('/')).text()))));
  await pg.click('#copyUid'); chk('Copy ID copies it', await pg.evaluate(() => navigator.clipboard.readText()) === uid);
  await EMU.owner('PUT', '/admins/' + uid, true);
  await pg.click('#check'); await pg.waitForSelector('#panel:not([hidden])');
  chk('once added: the panel with what is waiting (4 masjids, 2 programmes, 1 removal request)', [await pg.textContent('#n-m'), await pg.textContent('#n-p'), await pg.textContent('#n-r')].join() === '4,2,1');
  chk('a long link in a submission wraps (the panel never scrolls sideways) and each item heading comes right under the page heading (h2)',
    await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelectorAll('#tp-m .item h2').length === 4 && !document.querySelector('.item h3')));
  chk('an admin cannot make other accounts admins from the page (admins are set only in the console)', (await EMU.req('PUT', '/admins/someone', true, G)).status === 401);
  await pg.reload(); await pg.waitForSelector('#panel:not([hidden])');
  chk('opening the page again: still signed in, straight to the panel', /Signed in as admin@example\.com/.test(await pg.textContent('#who')), await pg.textContent('#who'));
  chk('every database request of the admin page carries the App Check pass', ac.passes.length > 5 && ac.passes.every(p => p[2] === 'test-app-check'), ac.passes.slice(0, 4));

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

  // a masjid sent without map pin or times: a new city cannot be made from it (no position for its prayer times); a listed city can
  const cardE = pg.locator(`[data-pm="${E}"]`);
  await cardE.locator('.e-city').selectOption('new'); await cardE.locator('.e-cname').fill('Latur'); await cardE.locator('.e-clabel').fill('Latur');
  await cardE.locator('[data-act="approveM"]').click(); await pg.waitForTimeout(300);
  chk('no map pin: approving it into a new city is refused with a message, and nothing is saved',
    /new city needs the masjid's map pin/.test(await pg.textContent('#msg')) && !(await pg.isVisible('#askDlg[open]')) && !!(await EMU.owner('GET', '/pendingMasjid/' + E)), await pg.textContent('#msg'));
  await cardE.locator('.e-city').selectOption(NANDED);
  await cardE.locator('[data-act="approveM"]').click(); await yes(); await pinShown(); await pg.click('#pinDone');
  const mE = await EMU.owner('GET', '/masjid/' + E), nE = await EMU.owner('GET', '/namaz/' + E);
  chk('approved into Nanded without map pin or times: listed with no location, its times row has none yet, and it is no longer waiting',
    !!mE && mE.status === 'active' && mE.city === NANDED && !mE.location && !!nE && !nE.prayers && typeof nE.confirmedAt === 'number' && !(await EMU.owner('GET', '/pendingMasjid/' + E)), { mE, nE });

  // 3. programmes: approve one, reject one
  await pg.click('#tab-p');
  await pg.locator(`[data-pp="${P}"] [data-act="approveP"]`).click(); await yes(); await pg.waitForTimeout(700);
  await pg.locator(`[data-pp="${Q}"] [data-act="rejectP"]`).click(); await yes(); await pg.waitForTimeout(700);
  const pr = await EMU.owner('GET', '/programs/' + P);
  chk('a programme approved is live (scheduled); one rejected is deleted; none left waiting', pr && pr.status === 'scheduled' && pr.venue.name === 'Community Hall' && !(await EMU.owner('GET', '/programs/' + Q)) &&
    !(await EMU.owner('GET', '/pendingPrograms')) && /Rejected: Spam programme/.test(await pg.textContent('#msg')), pr);

  // 4. a removal request: the masjid is hidden (not deleted), and can be brought back
  await pg.click('#tab-r');
  chk('the request shows the masjid, the reason, and who sent it without the PIN', /Taiba Masjid/.test(await pg.textContent('#tp-r')) && /new building/.test(await pg.textContent('#tp-r')) &&
    /Ahmed/.test(await pg.textContent('#tp-r')) && /sent without its PIN/.test(await pg.textContent('#tp-r')));
  await pg.locator(`[data-rq="${R}"] [data-act="approveR"]`).click(); await yes(); await pg.waitForTimeout(700);
  chk('approved: the masjid is marked removed (hidden in the app), the request is closed', (await EMU.owner('GET', '/masjid/' + MUMBRA_M)).status === 'deleted' && !(await EMU.owner('GET', '/requests')));
  await pg.click('#tab-a'); await pg.selectOption('#aCity', CITY.Mumbra);
  await pg.locator(`[data-m="${MUMBRA_M}"] [data-act="restore"]`).click(); await yes(); await pg.waitForTimeout(700);
  chk('"Bring back" puts it back in the app', (await EMU.owner('GET', '/masjid/' + MUMBRA_M)).status === 'active');

  // 4b. changes sent without a PIN: what the app shows now and what was sent; approving one changes the app, rejecting one leaves it
  await pg.click('#tab-e');
  const ed = await pg.evaluate(() => [...document.querySelectorAll('#tp-e .item')].map(c => ({ h: c.querySelector('h2').textContent,
    rows: [...c.querySelectorAll('.diff tbody tr')].map(r => [...r.cells].map(x => x.textContent.trim()).join(' | ')), by: /ahmed@example\.com/.test(c.textContent), note: /Fajr changes from Monday/.test(c.textContent) })));
  chk('Changes (2): the masjid change shows its imam and Fajr time now and as sent, the programme change its name and "Is it on?", each with who sent it',
    await pg.textContent('#n-e') === '2' && ed.length === 2 && ed[0].h === 'Masjid-E-Ilahi' && ed[0].rows.includes('Imam | empty | Maulana Yusuf') && ed[0].rows.includes('Fajr jamat | 6:20 AM | 6:25 AM') &&
    ed[0].rows.length === 2 && ed[0].by && ed[0].note && ed[1].h === PROG_TITLE && ed[1].rows.includes('Name | ' + PROG_TITLE + ' | Changed by a stranger') && ed[1].rows.includes('Is it on? | Yes, as planned | Cancelled') && ed[1].by, ed);
  await pg.locator(`[data-me="${ME}"] [data-act="approveE"]`).click(); await yes(); await pg.waitForTimeout(700);
  const mI = await EMU.owner('GET', '/masjid/' + ILAHI), nI = await EMU.owner('GET', '/namaz/' + ILAHI);
  chk('approved: the masjid has the new imam and Fajr time (times confirmed now), and the change is no longer waiting',
    mI.imam === 'Maulana Yusuf' && nI.prayers.fajr.jamaats.j1 === '06:25' && nI.prayers.isha.jamaats.j1 === D.namaz[ILAHI].prayers.isha.jamaats.j1 && nI.confirmedAt > now - 60e3 && !(await EMU.owner('GET', '/masjidEdits')), { mI, nI });
  await pg.locator(`[data-pe="${PE}"] [data-act="rejectE"]`).click(); await yes(); await pg.waitForTimeout(700);
  const pI = await EMU.owner('GET', '/programs/' + PROG);
  chk('rejected: the programme stays as it was and the change is deleted', pI.title === PROG_TITLE && pI.status !== 'cancelled' && !(await EMU.owner('GET', '/programEdits')) && await pg.textContent('#n-e') === '0', pI);
  await pg.click('#tab-a');

  // 5. a new PIN for a masjid: the old one stops working
  await pg.selectOption('#aCity', NANDED); await pg.fill('#aQ', 'ilahi');
  await pg.locator(`[data-m="${ILAHI}"] [data-act="pin"]`).click(); await yes();
  const pinI = await pinShown(); await pg.click('#pinDone');
  chk('"New PIN": a new 6-digit PIN is saved (its hash only), the old one no longer matches', /^\d{6}$/.test(pinI) && (await EMU.owner('GET', '/pins/' + ILAHI)) === pinHash(ILAHI, pinI) && pinI !== TEST_PIN);
  chk('no PIN is ever written in clear (only SHA-256 hashes under /pins)', Object.values(await EMU.owner('GET', '/pins')).every(h => /^[0-9a-f]{64}$/.test(h)));
  await pg.click('#signOut'); await pg.waitForSelector('#signin:not([hidden])');
  chk('Sign out: back to "Sign in with Google", and none of the admin data is left on the page',
    await pg.isHidden('#panel') && /Not signed in/.test(await pg.textContent('#who')) && await pg.isHidden('#signOut') &&
    !(await pg.evaluate(() => /Taiba|Noor E Islam|Mehfil|Ilahi|ahmed@example/.test(document.getElementById('panel').textContent))));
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
