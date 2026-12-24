// The admin page at /admin (needs the Firebase emulator, see emu.js). Admins sign in with Google (a pretend Google account from
// the emulator; Firebase's sign-in library is a stand-in, see firebaseAuthMock), and an account is an admin only when its ID is
// under /admins (set in the Firebase console). It approves or rejects new masjids (a new PIN is made and shown once; a new city is made when
// asked for), new programmes, changes sent without a PIN and removal requests, makes a new PIN for a masjid, and brings a removed masjid back.
// Each of these writes a history row in the same save; the History tab lists them (search, filters, pages) with each entry's details.
// "Alerts on this device" (when the site's notifications are set up) puts the device on the admins' alerts.
const { chromium } = require('playwright');
const crypto = require('crypto');
const fs = require('fs'), path = require('path');
const { serve, ready, data, CITY, masjidId, ILAHI, TEST_PIN, pinHash } = require('./helpers');
const { EMU, LIVE_DB, CORS, firebaseAuthMock } = require('./emu');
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
  const pinShown = async () => { await pg.waitForSelector('#pinDlg[open]'); const pin = await pg.textContent('#pinV'); return /^\d{4} \d{4}$/.test(pin) ? pin.replace(' ', '') : 'shown as: ' + pin; };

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
  chk('approving shows the new 8-digit PIN once (as 1234 5678), with Copy, "Email it" (to the sender) and "Call"', /^\d{8}$/.test(pinA) && /^mailto:ahmed%40example\.com\?subject=/.test(await pg.getAttribute('#pinMail', 'href')) &&
    (await pg.getAttribute('#pinCall', 'href')) === 'tel:9876543210', pinA);
  const size = pg.viewportSize(); await pg.setViewportSize({ width: 320, height: 640 });
  chk('the PIN fits on one line on the smallest phones', await pg.evaluate(() => { const v = document.getElementById('pinV'), g = document.createRange(); g.selectNodeContents(v);
    return v.scrollWidth <= v.clientWidth && new Set([...g.getClientRects()].map(r => Math.round(r.top))).size === 1; }));
  await pg.setViewportSize(size);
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

  // 4c. sent later (seen after Refresh): a new masjid that is rejected, and a removal request turned down (the masjid is kept)
  const RJ = 'abababab-aaaa-4aaa-8aaa-abababababab', RK = 'cdcdcdcd-aaaa-4aaa-8aaa-cdcdcdcdcdcd';
  await EMU.owner('PATCH', '/', { ['pendingMasjid/' + RJ]: { masjid: { name: 'Fake Masjid', area: 'Nowhere', city: NANDED }, submitter: { name: 'Spammer', phone: '90000 00000' }, createdAt: Date.now() - 60e3 },
    [`masjidIndex/${NANDED}/fakemasjid~nowhere`]: RJ,
    ['requests/' + RK]: { type: 'removeMasjid', masjid: ILAHI, reason: 'Closed for good', submitter: { name: 'Imran', email: 'imran@example.com' }, createdAt: Date.now() - 30e3 } });
  await pg.click('#refresh'); await pg.waitForTimeout(800);
  await pg.click('#tab-m'); await pg.locator(`[data-pm="${RJ}"] [data-act="rejectM"]`).click(); await yes(); await pg.waitForTimeout(800);
  chk('a new masjid rejected: deleted with its name check, never listed', !(await EMU.owner('GET', '/pendingMasjid/' + RJ)) && !(await EMU.owner('GET', `/masjidIndex/${NANDED}/fakemasjid~nowhere`)) && !(await EMU.owner('GET', '/masjid/' + RJ)));
  await pg.click('#tab-r'); await pg.locator(`[data-rq="${RK}"] [data-act="rejectR"]`).click(); await pg.waitForTimeout(800);
  chk('a removal request turned down ("Keep the masjid"): the request is closed, the masjid stays', !(await EMU.owner('GET', '/requests/' + RK)) && (await EMU.owner('GET', '/masjid/' + ILAHI)).status === 'active');
  await pg.click('#tab-a');

  // 5. a new PIN for a masjid: the old one stops working
  await pg.selectOption('#aCity', NANDED); await pg.fill('#aQ', 'ilahi');
  await pg.locator(`[data-m="${ILAHI}"] [data-act="pin"]`).click(); await yes();
  const pinI = await pinShown(); await pg.click('#pinDone');
  chk('"New PIN": a new 8-digit PIN is saved (its hash only), the old one (6 digits) no longer matches', /^\d{8}$/.test(pinI) && (await EMU.owner('GET', '/pins/' + ILAHI)) === pinHash(ILAHI, pinI) && pinI !== TEST_PIN);
  chk('no PIN is ever written in clear (only SHA-256 hashes under /pins)', Object.values(await EMU.owner('GET', '/pins')).every(h => /^[0-9a-f]{64}$/.test(h)));

  // 5b. History: one row for each thing done above, in the admin's name, written with it; the History tab lists them (newest first,
  // by day) with search, filters (dates, section, person, action types), pages of 25 and "Load older", and each entry's details
  const H0 = await EMU.owner('GET', '/history') || {}, hr = Object.entries(H0).map(([id, r]) => Object.assign({ id }, r));
  const kinds = hr.map(r => r.action + ':' + r.section).sort(), hv = (r, k, ba) => JSON.parse(((r.changes || {})[k] || {})[ba] || 'null');
  const one = (a, sec, m) => hr.find(r => r.action === a && r.section === sec && (!m || r.masjid === m || r.program === m)) || {};
  chk('a history row for each thing done (approved 4 masjids and a change in 2 parts, made a city, approved 1 programme and rejected 1 and a change, removed and brought back a masjid, rejected a masjid, kept one, a new PIN), each in the admin\'s name at Firebase\'s time',
    JSON.stringify(kinds) === JSON.stringify(['approve:masjid', 'approve:masjid', 'approve:masjid', 'approve:masjid', 'approve:masjid', 'approve:programme', 'approve:times', 'close:request', 'create:city', 'delete:masjid', 'pin:masjid', 'reject:masjid', 'reject:programme', 'reject:programme', 'restore:masjid']) &&
    hr.every(r => r.role === 'admin' && r.by === G.uid && r.who.email === 'admin@example.com' && typeof r.at === 'number' && Math.abs(r.at - Date.now()) < 600e3), kinds);
  const hA = one('approve', 'masjid', A), hT = one('approve', 'times', ILAHI), hD = one('delete', 'masjid', MUMBRA_M), hPin = one('pin', 'masjid', ILAHI);
  chk('...the new masjid: what was approved, who sent it and that a new PIN was made; the change: Fajr before and after; the removal: the status and the reason',
    hA.isNew === true && hv(hA, 'name', 'a') === 'Masjid Noor E Islam' && /Sent from the app by Ahmed/.test(hA.note) && /Their note: Near the bus stand\. A new PIN was made\.$/.test(hA.note) &&
    hv(hT, 'prayers', 'a').fajr.jamaats.j1 === '06:25' && hv(hT, 'prayers', 'b').fajr.jamaats.j1 === D.namaz[ILAHI].prayers.fajr.jamaats.j1 &&
    hv(hD, 'status', 'b') === 'active' && hv(hD, 'status', 'a') === 'deleted' && /new building/.test(hD.note) && /stopped working/.test(hPin.note), { hA, hT, hD, hPin });
  const hRj = one('reject', 'masjid', RJ), hK = one('close', 'request', ILAHI);
  chk('...the rejected masjid: what was sent and by whom (phone only); the request turned down: the masjid kept, who asked and why',
    hRj.isNew === true && hv(hRj, 'name', 'a') === 'Fake Masjid' && /^Not added\. Sent from the app by Spammer \(90000 00000\) on /.test(hRj.note) &&
    /^Kept the masjid\. Sent from the app by Imran \(imran@example\.com\) on .+ Reason given: Closed for good$/.test(hK.note), { hRj, hK });
  chk('...and no PIN is in the history (only that a new one was made)', !JSON.stringify(H0).includes(pinA) && !JSON.stringify(H0).includes(pinI));
  const hlist = () => pg.$$eval('#hList .h-row', bs => bs.map(b => b.querySelector('.h-t').textContent + ' | ' + b.querySelector('.h-n').textContent));
  const hsum = () => pg.textContent('#hSum');
  const chips = () => pg.$$eval('#hActs .h-chip', bs => bs.map(b => b.textContent.replace(/\s+/g, ' ').trim() + (b.getAttribute('aria-pressed') === 'true' ? ' (on)' : '')));
  await pg.click('#tab-h'); await pg.waitForSelector('#hList .h-row');
  const l0 = await hlist();
  chk('History tab: all 15, newest first ("Made a new PIN" on top) under "Today", "15 entries", a chip with the count of each kind',
    l0.length === 15 && l0[0] === 'Made a new PIN | ' + D.masjid[ILAHI].name && l0[1] === 'Kept a masjid (request closed) | ' + D.masjid[ILAHI].name && l0[2] === 'Rejected a new masjid | Fake Masjid' &&
    await hsum() === '15 entries' && (await pg.textContent('#hList .h-day')) === 'Today' &&
    (await chips()).join() === 'Created 1,Approved 7,Rejected 3,Removed 1,Brought back 1,New PIN 1,Request closed 1', { l0, sum: await hsum(), chips: await chips() });
  await pg.fill('#hQ', 'taiba'); await pg.waitForTimeout(300);
  chk('search: "taiba" finds the masjid removed and brought back', JSON.stringify(await hlist()) === JSON.stringify(['Brought back a masjid | Taiba Masjid', 'Removed a masjid | Taiba Masjid']) && await hsum() === '2 entries' && await pg.isVisible('#hClear'), await hlist());
  await pg.fill('#hQ', 'ilahi approved'); await pg.waitForTimeout(300);
  chk('...every word must match ("ilahi approved": the approved change, in its 2 parts)', (await hlist()).sort().join() === ['Approved changes to a masjid | ' + D.masjid[ILAHI].name, 'Approved changes to namaz times | ' + D.masjid[ILAHI].name].join(), await hlist());
  await pg.fill('#hQ', '6:25'); await pg.waitForTimeout(300);
  chk('...and the values before and after ("6:25" finds the new Fajr time)', (await hlist()).join() === 'Approved changes to namaz times | ' + D.masjid[ILAHI].name, await hlist());
  await pg.fill('#hQ', ''); await pg.selectOption('#hSec', 'programme'); await pg.waitForTimeout(200);
  chk('Section "Programmes": the 3 about programmes; the chips count only those', (await hlist()).length === 3 && (await chips()).join() === 'Approved 1,Rejected 2', { l: await hlist(), c: await chips() });
  await pg.click('#hActs [data-hact="reject"]');
  chk('an action chip narrows it down (Rejected: 2) and shows as pressed', (await hlist()).length === 2 && (await hlist()).every(x => /^Rejected/.test(x)) && (await chips()).includes('Rejected 2 (on)') &&
    await pg.evaluate(() => document.activeElement.getAttribute('data-hact')) === 'reject', await chips());
  await pg.click('#hClear');
  chk('"Clear filters": everything again, no chip pressed, the search box focused', (await hlist()).length === 15 && !(await chips()).some(x => / \(on\)$/.test(x)) && (await pg.inputValue('#hSec')) === '' &&
    await pg.evaluate(() => document.activeElement.id) === 'hQ' && await pg.isHidden('#hClear'));
  const people = await pg.$$eval('#hWho option', os => os.map(o => (o.parentElement.label || '') + ':' + o.textContent));
  chk('Person: "Everyone", then each person by group (the admin under Admins)', people.join() === ':Everyone,Admins:admin@example.com', people);
  await pg.selectOption('#hRange', 'custom'); await pg.fill('#hFrom', ymd(-3)); await pg.dispatchEvent('#hFrom', 'change'); await pg.fill('#hTo', ymd(-1)); await pg.dispatchEvent('#hTo', 'change'); await pg.waitForTimeout(600);
  chk('Dates "Choose dates" (3 days ago to yesterday): nothing in those dates, said plainly', await pg.isVisible('#hFrom') && (await hlist()).length === 0 && /Nothing recorded in these dates/.test(await pg.textContent('#hList')), await pg.textContent('#hList'));
  await pg.selectOption('#hRange', '1'); await pg.waitForTimeout(600);
  chk('Dates "Today": the 15 of today', (await hlist()).length === 15 && await pg.isHidden('#hFrom'));
  // an entry's details: before and after
  await pg.locator('#hList .h-row', { hasText: 'Approved changes to namaz times' }).click(); await pg.waitForSelector('#hDlg[open]');
  const dl = await pg.evaluate(() => ({ t: document.getElementById('hDlgT').textContent, sub: document.getElementById('hDlgSub').textContent, body: document.getElementById('hDlgBody').textContent,
    head: [...document.querySelectorAll('#hDlgBody .h-cmp th')].map(x => x.textContent), rows: [...document.querySelectorAll('#hDlgBody .h-cmp tbody tr')].map(tr => [...tr.cells].map(c => c.textContent)), focus: document.activeElement.id }));
  chk('clicking an entry opens its details: what, when (India time, to the second), by whom (Admin and their email, once), the masjid, and Fajr jamat before and after in a table',
    dl.t === 'Approved changes to namaz times' && dl.sub === D.masjid[ILAHI].name && /\d{1,2}:\d{2}:\d{2} (am|pm) \(India time\)/.test(dl.body) && /ByAdmin\s*admin@example\.comMasjid/.test(dl.body) &&
    dl.head.join() === 'What,Before,After' && dl.rows.some(r => r[0] === 'Fajr jamat' && r[2] === '6:25 AM' && r[1] !== r[2]) && /Sent from the app by Ahmed/.test(dl.body) && dl.focus === 'hDlgX', dl);
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
  chk('Escape closes it and focus goes back to the entry', await pg.evaluate(() => !document.getElementById('hDlg').open && /Approved changes to namaz times/.test(document.activeElement.textContent)));
  await pg.locator('#hList .h-row', { hasText: 'Approved a new masjid' }).filter({ hasText: 'Masjid Noor E Islam' }).click(); await pg.waitForSelector('#hDlg[open]');
  const da = await pg.evaluate(() => ({ head: [...document.querySelectorAll('#hDlgBody .h-cmp th')].map(x => x.textContent), h3: (document.querySelector('#hDlgBody h3') || {}).textContent }));
  chk('a new masjid\'s entry: one column of what was approved ("Details", What and Value), no before', da.head.join() === 'What,Value' && da.h3 === 'Details', da);
  // on a short phone screen the window fits what is seen: its title and Close at the top, and its last line reached by scrolling inside it
  await pg.setViewportSize({ width: 360, height: 560 }); await pg.waitForTimeout(200);
  const fit = await pg.evaluate(async () => {
    const d = document.getElementById('hDlg'), body = document.getElementById('hDlgBody'), r = d.getBoundingClientRect(), x = document.getElementById('hDlgX').getBoundingClientRect();
    body.scrollTop = body.scrollHeight; await new Promise(res => setTimeout(res, 50));
    const last = body.lastElementChild.getBoundingClientRect(), b = body.getBoundingClientRect();
    const rule = [...document.styleSheets].flatMap(ss => { try { return [...ss.cssRules]; } catch (e) { return []; } }).find(c => c.selectorText === 'dialog.h-dlg');
    return { top: r.top, bottom: r.bottom, h: innerHeight, x: x.top, scrolls: body.scrollHeight > body.clientHeight, lastIn: last.bottom <= b.bottom + 1, rule: rule ? rule.style.maxHeight : '' };
  });
  chk('History details on a short phone screen: the whole window is on the screen (title and Close at its top), and its last line is reached by scrolling inside it; sized to the screen as it is seen (dvh), not vh, which on a phone counts the space behind the browser\'s bars',
    fit.top >= 0 && fit.bottom <= fit.h && fit.x >= fit.top && fit.scrolls && fit.lastIn && /100dvh/.test(fit.rule), fit);
  await pg.setViewportSize({ width: 420, height: 900 }); await pg.waitForTimeout(150);
  await pg.click('#hDlgX'); await pg.waitForTimeout(100);
  // many entries: 40 saves with a PIN in the last 5 days and 2001 more than 30 days ago (put in as the console would)
  const old = {}, tNow = Date.now();
  for (let i = 0; i < 40; i++) old[crypto.randomUUID()] = { at: tNow - (i + 1) * 3 * 3600e3, by: 'pin-phone-abc123', role: 'pin', action: 'update', section: 'times', masjid: ILAHI, name: D.masjid[ILAHI].name, changes: { prayers: { b: '{"isha":{"jamaats":{"j1":"20:00"}}}', a: '{"isha":{"jamaats":{"j1":"20:15"}}}' } } };
  for (let i = 0; i < 2001; i++) old[crypto.randomUUID()] = { at: tNow - 31 * 864e5 - i * 60e3, by: G.uid, role: 'admin', action: 'pin', section: 'masjid', masjid: ILAHI, name: D.masjid[ILAHI].name, who: { name: 'admin@example.com', email: 'admin@example.com' }, note: 'Made a new PIN. The old PIN stopped working.' };
  await EMU.owner('PATCH', '/history', old);
  await pg.selectOption('#hRange', '30'); await pg.waitForTimeout(800);
  chk('pages of 25: "Showing 1–25 of 55 entries", pages ‹ 1 2 3 ›', await hsum() === 'Showing 1–25 of 55 entries' && (await hlist()).length === 25 &&
    (await pg.$$eval('#hPager button', bs => bs.map(b => b.textContent))).join(' ') === '‹ 1 2 3 ›' && await pg.isDisabled('#hPager [aria-label="Previous page"]'), await hsum());
  await pg.click('#hPager [data-hpage="2"]');
  chk('page 2: entries 26–50, the first one focused', await hsum() === 'Showing 26–50 of 55 entries' && (await pg.getAttribute('#hPager [aria-current="page"]', 'data-hpage')) === '2' &&
    await pg.evaluate(() => document.activeElement === document.querySelector('#hList .h-row')), await hsum());
  await pg.click('#hPager [aria-label="Next page"]');
  chk('page 3: the last 5; "Next" is off', await hsum() === 'Showing 51–55 of 55 entries' && (await hlist()).length === 5 && await pg.isDisabled('#hPager [aria-label="Next page"]'), await hsum());
  const pinPeople = await pg.$$eval('#hWho optgroup[label="PIN holders"] option', os => os.map(o => o.value + '=' + o.textContent));
  await pg.selectOption('#hWho', 'pin:pin-phone-abc123'); await pg.waitForTimeout(200);
  chk('Person: a PIN holder (by masjid and phone) shows only theirs, back on page 1', pinPeople.join() === 'pin:pin-phone-abc123=' + D.masjid[ILAHI].name + ' (device …abc123)' && await hsum() === 'Showing 1–25 of 40 entries', { pinPeople, sum: await hsum() });
  await pg.selectOption('#hWho', '');
  let tt = Date.now(); await pg.selectOption('#hRange', 'all'); await pg.waitForFunction(() => /2000\+/.test(document.getElementById('hSum').textContent), null, { timeout: 15000 });
  const tAll = Date.now() - tt;
  chk('"All time" with 2056 entries: the newest 2000 load at once ("…of 2000+ entries"), with "Load older entries"', /^Showing 1–25 of 2000\+ entries$/.test(await hsum()) && await pg.isVisible('#hMore') && tAll < 8000, { sum: await hsum(), ms: tAll });
  tt = Date.now(); await pg.fill('#hQ', 'noor'); await pg.waitForFunction(() => /^\d+ entr/.test(document.getElementById('hSum').textContent), null, { timeout: 5000 });
  const tSearch = Date.now() - tt;
  chk('...searching them is quick (well under a second after typing stops)', await hsum() === '1 entry' && tSearch < 1500, { sum: await hsum(), ms: tSearch });
  await pg.fill('#hQ', ''); await pg.waitForTimeout(300);
  await pg.click('#hMore'); await pg.waitForFunction(() => /of 2056 entries/.test(document.getElementById('hSum').textContent), null, { timeout: 15000 });
  chk('"Load older entries" adds the rest (2056), then is hidden', await hsum() === 'Showing 1–25 of 2056 entries' && await pg.isHidden('#hMoreBox'), await hsum());
  await pg.click('#hPager [data-hpage="83"]');
  chk('the last page (83): the oldest entries, with "…" between page numbers', await hsum() === 'Showing 2051–2056 of 2056 entries' && (await pg.$$eval('#hPager .gap', g => g.length)) === 1, await hsum());
  // the rules not published yet: the read is refused, and the tab says what to do
  const deny = r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill({ status: 401, headers: CORS, contentType: 'application/json', body: '{"error":"Permission denied"}' });
  await ctx.route(LIVE_DB + '/history.json**', deny);
  await pg.click('#refresh'); await pg.waitForTimeout(1200);
  chk('a refused read: the tab says to publish the new database rules, nothing else is shown', /publish the new database rules/.test(await pg.textContent('#hList')) && (await hlist()).length === 0 && !(await pg.textContent('#hSum')), await pg.textContent('#hList'));
  await ctx.unroute(LIVE_DB + '/history.json**', deny);
  await pg.selectOption('#hRange', '30'); await pg.waitForTimeout(800);
  chk('...and after that, the history again', await hsum() === 'Showing 1–25 of 55 entries', await hsum());
  // a cleanup: one column of the files deleted, each on its own line
  const CL = crypto.randomUUID();
  await EMU.owner('PUT', '/history/' + CL, { at: Date.now() - 5 * 60e3, by: G.uid, role: 'admin', action: 'cleanup', section: 'photos', name: 'Unused posters', who: { name: 'admin@example.com', email: 'admin@example.com' },
    changes: { files: { b: JSON.stringify(['posters/a/2026-12-19-x.jpg', 'posters/b/2026-12-19-y.jpg']) } }, note: 'Deleted 2 unused posters from storage.' });
  await pg.click('#refresh'); await pg.waitForSelector(`[data-h="${CL}"]`); await pg.click(`[data-h="${CL}"]`); await pg.waitForSelector('#hDlg[open]');
  const dc = await pg.evaluate(() => ({ h3: document.querySelector('#hDlgBody h3').textContent, head: [...document.querySelectorAll('#hDlgBody .h-cmp th')].map(x => x.textContent),
    cell: (document.querySelector('#hDlgBody .h-cmp tbody td') || {}).nextElementSibling.innerText }));
  chk('a cleanup entry: "What was deleted", one column with each file on its own line', dc.h3 === 'What was deleted' && dc.head.join() === 'What,Deleted' &&
    dc.cell.split('\n').join() === 'posters/a/2026-12-19-x.jpg,posters/b/2026-12-19-y.jpg', dc);
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  await pg.click('#signOut'); await pg.waitForSelector('#signin:not([hidden])');
  chk('Sign out: back to "Sign in with Google", and none of the admin data is left on the page',
    await pg.isHidden('#panel') && /Not signed in/.test(await pg.textContent('#who')) && await pg.isHidden('#signOut') &&
    !(await pg.evaluate(() => /Taiba|Noor E Islam|Mehfil|Ilahi|ahmed@example|abc123/.test(document.getElementById('panel').textContent))) && !(await pg.$('#hList .h-row')) &&
    !(await pg.evaluate(() => document.getElementById('hDlg').open)) && (await pg.$$eval('#hWho option', os => os.length)) === 1 && (await pg.inputValue('#hQ')) === '',
    await pg.evaluate(() => (document.getElementById('panel').textContent.match(/.{0,40}(Taiba|Noor E Islam|Mehfil|Ilahi|ahmed@example|abc123).{0,40}/) || [''])[0]));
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

  // 7. alerts on this device: shown only when the site's notifications are set up; on and off through the site's Cloudflare code
  {
    const c2 = await b.newContext({ viewport: { width: 420, height: 900 } });
    await EMU.route(c2); await firebaseAuthMock(c2, G);
    await c2.route('https://unpkg.com/**', r => r.abort());
    const MSG = "export function getMessaging(app) { return { app }; } export async function getToken(m, o) { window.__alertTok = { scope: o.serviceWorkerRegistration && o.serviceWorkerRegistration.scope, sender: m.app.options.messagingSenderId }; return 'adminTok:APA91b' + 'q'.repeat(140); }";
    await c2.route('https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging.js', r => r.fulfill({ status: 200, headers: CORS, contentType: 'text/javascript', body: MSG }));
    await c2.route('**/sw.js', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8') }));
    let cfgOn = false; const calls = [];
    await c2.route('**/api/notify/config', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ on: cfgOn, vapid: null }) }));
    await c2.route('**/api/notify/admin', r => { calls.push({ body: JSON.parse(r.request().postData() || '{}'), auth: r.request().headers().authorization }); return r.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); });
    await c2.addInitScript(() => {   // headless Chromium reports "denied" whatever is allowed: report what a browser does (and remembers)
      Object.defineProperty(Notification, 'permission', { get: () => localStorage.getItem('test-perm') || 'default', configurable: true });
      Object.defineProperty(Notification, 'requestPermission', { value: () => { localStorage.setItem('test-perm', 'granted'); return Promise.resolve('granted'); }, configurable: true });
    });
    let ap = await c2.newPage(); const e2 = []; ap.on('pageerror', e => e2.push(e.message));
    await ap.goto('http://localhost:8819/admin'); await ap.waitForSelector('#signin:not([hidden])'); await ap.click('#google'); await ap.waitForSelector('#panel:not([hidden])'); await ap.waitForTimeout(400);
    chk('alerts: not offered while the site\'s notifications are not set up', await ap.isHidden('#alerts'));
    await ap.close(); cfgOn = true;
    ap = await c2.newPage(); ap.on('pageerror', e => e2.push(e.message));
    await ap.goto('http://localhost:8819/admin'); await ap.waitForSelector('#panel:not([hidden])'); await ap.waitForSelector('#alerts:not([hidden])');
    const l0 = [await ap.textContent('#alerts'), await ap.getAttribute('#alerts', 'aria-pressed')];
    await ap.click('#alerts'); await ap.waitForTimeout(1200);
    const l1 = [await ap.textContent('#alerts'), await ap.getAttribute('#alerts', 'aria-pressed'), await ap.textContent('#msg')], tk = await ap.evaluate(() => window.__alertTok);
    chk('set up: "Alerts on this device: off"; turning it on asks the browser, gets this device\'s token (with the site\'s service worker) and tells the Cloudflare code, with the admin\'s sign-in',
      l0.join() === 'Alerts on this device: off,false' && l1[0] === 'Alerts on this device: on' && l1[1] === 'true' && /on for this device/.test(l1[2]) && tk && /\/$/.test(tk.scope) && tk.sender === '144927432598' &&
      calls.length === 1 && calls[0].body.on === true && /^adminTok:/.test(calls[0].body.token) && calls[0].auth === 'Bearer ' + G.token, { l0, l1, tk, calls });
    await ap.reload(); await ap.waitForSelector('#alerts:not([hidden])');
    chk('...still on after a reload (kept on this device)', (await ap.getAttribute('#alerts', 'aria-pressed')) === 'true');
    await ap.click('#alerts'); await ap.waitForTimeout(800);
    chk('...and off again: the same token taken off', calls.length === 2 && calls[1].body.on === false && calls[1].body.token === calls[0].body.token && (await ap.getAttribute('#alerts', 'aria-pressed')) === 'false' &&
      /off for this device/.test(await ap.textContent('#msg')), calls);
    chk('no errors (alerts)', !e2.length, e2);
    await c2.close();
  }
  console.log(`\n${ok} passed, ${bad} failed`);
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
