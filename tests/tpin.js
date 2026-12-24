// The masjid PIN on the Edit form, checked by Firebase (needs the emulator, see emu.js). Masjid-E-Ilahi has the PIN 123456
// (PINs made earlier have 6 digits, new ones 8); one other masjid has none. With the PIN the times, the location and the
// details are saved at once; each phone gets 10 tries a day per masjid; the PIN itself never leaves the phone (only SHA-256 of
// "<masjid id>:<PIN>" is compared, by the database rules).
// Without the PIN, a change (or a request to remove the masjid) goes to the admin with the sender's name and a phone number or
// an email (one is enough). Each save and each send is written with its history row (what changed, before and after), in one save.
const { chromium } = require('playwright'); const fs = require('fs');
const { STUB, INDEX, serve, ready, data, setTime, ILAHI, TEST_PIN, pinHash } = require('./helpers');
const { EMU } = require('./emu');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
(async () => {
  await EMU.reset();
  await EMU.owner('PUT', '/', Object.assign(data(), { pins: { [ILAHI]: pinHash(ILAHI, TEST_PIN) } }));
  const srv = await serve(8851); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  await ctx.route('https://unpkg.com/**', r => r.request().url().endsWith('.css') ? r.fulfill({ contentType: 'text/css', body: '' }) : r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(STUB, 'utf8') }));
  await ctx.route('https://tile.openstreetmap.org/**', r => r.abort());
  const told = [];   // the emails to the admins the page asks for (POST /api/notify): the kind, and whether it was signed in
  await ctx.route('**/api/notify', r => { const q = r.request(); told.push((JSON.parse(q.postData() || '{}').kind || '?') + (/^Bearer \S+$/.test(q.headers().authorization || '') ? '' : ' (not signed in)')); r.fulfill({ status: 200, contentType: 'application/json', body: '{"sent":1}' }); });
  await EMU.route(ctx);
  const sent = [];   // everything the page sends to Firebase (address and body)
  ctx.on('request', r => { if (/firebasedatabase|googleapis/.test(r.url())) sent.push(r.url() + ' ' + (r.postData() || '')); });
  const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
  await pg.clock.install({ time: new Date('2026-12-02T04:30:00Z') });   // 10 AM IST: the time picker offers that day's times
  await pg.goto('http://localhost:8851/'); await ready(pg);
  await pg.fill('#q', 'ilahi'); await pg.waitForTimeout(300);
  const open = async key => { await pg.click(`#list [data-upd="${key}"]`); await pg.waitForSelector('#updBox:not([hidden])'); };
  const save = async () => { await pg.click('#uSave'); await pg.waitForFunction(() => !document.getElementById('uSave').disabled, null, { timeout: 15000 }); await pg.waitForTimeout(200); };
  const nz = () => EMU.owner('GET', '/namaz/' + ILAHI);
  const before = await nz();
  const hist = async () => Object.entries(await EMU.owner('GET', '/history') || {}).map(([id, r]) => Object.assign({ id }, r));
  const val = (r, k, ba) => JSON.parse(((r.changes || {})[k] || {})[ba] || 'null');

  await open(ILAHI);
  chk('PIN box shows for a masjid this phone has not opened yet', await pg.isVisible('#pinRow'));
  chk('no "bring back the previous time" button and no "your name" box', !(await pg.$('#uUndo')) && !(await pg.$('#u-by')));
  await setTime(pg, 'fajr', '05:55');
  chk('the PIN is optional, and the form says what happens without it', /\(optional\)/.test(await pg.textContent('label[for="u-pin"]')) && /admin/.test(await pg.textContent('#pinOptHint')));
  await pg.fill('#u-pin', ''); await save();
  chk('empty PIN: the change is to go to the admin (asks for the sender\'s name, phone and email), nothing saved to the masjid',
    await pg.isVisible('#uPaneY') && !(await pg.isVisible('#uTabs')) && (await pg.textContent('#uWhat')) === 'Changes: Times' && JSON.stringify(await nz()) === JSON.stringify(before), await pg.textContent('#uWhat'));
  await pg.click('#updCancel'); await pg.waitForTimeout(100);
  chk('Back: the form again, with the PIN box and the time that was picked', await pg.isVisible('#uTabs') && await pg.isVisible('#pinRow') && (await pg.textContent('.tc[data-tk="u:fajr.j1"]')).includes('5:55'));
  await pg.fill('#u-pin', ''); await pg.locator('#u-pin').pressSequentially('1234567890');
  chk('the PIN box takes up to 8 digits', (await pg.inputValue('#u-pin')) === '12345678', await pg.inputValue('#u-pin'));
  await pg.fill('#u-pin', '1234567'); await save();
  chk('a PIN of 7 digits: asked for 8 (or 6), and no try is used up', (await pg.textContent('#uMsg')) === 'Enter the masjid PIN: 8 digits (older PINs have 6).' && !(await EMU.owner('GET', '/pinTries')), await pg.textContent('#uMsg'));
  await pg.fill('#u-pin', '000000'); await save();
  chk('wrong PIN: "9 tries left today", nothing saved, form stays open', /Wrong PIN\. 9 tries left today/.test(await pg.textContent('#uMsg')) && JSON.stringify(await nz()) === JSON.stringify(before) && await pg.isVisible('#updBox'), await pg.textContent('#uMsg'));
  await pg.fill('#u-pin', TEST_PIN); await save();
  const after = await nz();
  chk('right PIN (an older one, 6 digits): the times are saved, with the time they were confirmed', after.prayers.fajr.jamaats.j1 === '05:55' && after.confirmedAt > before.confirmedAt, after.prayers.fajr);
  chk('form closed after saving, and the card shows the new time', !(await pg.isVisible('#updBox')) && (await pg.textContent(`#list [data-key="${ILAHI}"]`)).includes('5:55'));
  chk('the PIN itself is never sent anywhere (only its SHA-256 hash)', sent.length > 0 && !sent.some(s => s.includes(TEST_PIN)) && sent.some(s => s.includes(pinHash(ILAHI, TEST_PIN))), sent.filter(s => s.includes(TEST_PIN)));
  const phone = Object.keys(await EMU.owner('GET', '/pinTries/' + ILAHI) || {})[0], h1 = await hist(), t1 = h1[0] || {};
  chk('the history has the save: the PIN holder (this phone) changed the namaz times, at the time it was saved, Fajr before and after',
    h1.length === 1 && t1.role === 'pin' && t1.action === 'update' && t1.section === 'times' && t1.masjid === ILAHI && t1.by === phone && after.h === t1.id &&
    Math.abs(t1.at - after.updatedAt) < 1000 && val(t1, 'prayers', 'b').fajr.jamaats.j1 === before.prayers.fajr.jamaats.j1 && val(t1, 'prayers', 'a').fajr.jamaats.j1 === '05:55' && !t1.who, h1);

  await open(ILAHI);
  chk('PIN box is hidden once the right PIN was entered on this phone', !(await pg.isVisible('#pinRow')));
  await pg.click('#updCancel');
  await pg.reload(); await ready(pg); await pg.fill('#q', 'ilahi'); await pg.waitForTimeout(300);
  await open(ILAHI);
  chk('the phone still knows the masjid after a reload', !(await pg.isVisible('#pinRow')));
  await pg.click('#uTabL'); await pg.fill('#locPaste', '19.14321, 77.30123'); await save();
  const m = await EMU.owner('GET', '/masjid/' + ILAHI);
  chk('the location saves without asking again (same phone)', m.location && m.location.lat === 19.14321 && !(await pg.isVisible('#updBox')), m.location);
  chk('changing only the location keeps the date the times were confirmed', (await nz()).confirmedAt === (await nz()).confirmedAt && (await nz()).confirmedAt === after.confirmedAt);
  const h2 = await hist(), l2 = h2.find(r => r.section === 'masjid') || {};
  chk('...and the history has it: the masjid details (the map pin, before and after), nothing about the times',
    h2.length === 2 && l2.role === 'pin' && l2.action === 'update' && l2.masjid === ILAHI && m.h === l2.id && Object.keys(l2.changes).join() === 'location' &&
    val(l2, 'location', 'a').lat === 19.14321 && (val(l2, 'location', 'b') || {}).lat !== 19.14321, h2);

  // one masjid's PIN does not open another (this one has no PIN at all)
  await pg.fill('#q', ''); await pg.waitForTimeout(300);
  const other = await pg.evaluate(k => [...document.querySelectorAll('#list [data-upd]')].map(x => x.getAttribute('data-upd')).filter(v => v !== k)[0], ILAHI);
  const otherBefore = await EMU.owner('GET', '/masjid/' + other);
  await open(other);
  chk('another masjid shows the PIN box', await pg.isVisible('#pinRow'));
  await pg.click('#uTabL'); await pg.fill('#locPaste', '19.2, 77.4'); await pg.fill('#u-pin', TEST_PIN); await save();
  chk('another masjid cannot be changed with this PIN (nothing saved)', /Wrong PIN/.test(await pg.textContent('#uMsg')) && JSON.stringify(await EMU.owner('GET', '/masjid/' + other)) === JSON.stringify(otherBefore), await pg.textContent('#uMsg'));
  for (let i = 0; i < 8; i++) { await pg.fill('#u-pin', (i % 2 ? '1111111' : '11111') + i); await save(); }   // of 6 and 8 digits
  chk('the 9th wrong try: "1 try left today"', /Wrong PIN\. 1 try left today/.test(await pg.textContent('#uMsg')), await pg.textContent('#uMsg'));
  await pg.fill('#u-pin', '111119'); await save();
  chk('the 10th wrong try: no tries left today', /No tries left today/.test(await pg.textContent('#uMsg')), await pg.textContent('#uMsg'));
  await pg.fill('#u-pin', '222222'); await save();
  chk('an 11th try is not even checked: this phone waits until the same time tomorrow', /Too many wrong PINs on this phone\. Try again after/.test(await pg.textContent('#uMsg')), await pg.textContent('#uMsg'));
  await pg.click('#updCancel');

  // without a PIN (this masjid has none): the change goes to the admin, with the sender's details; so does a request to remove it
  await open(other);
  await setTime(pg, 'fajr', '06:05'); await pg.click('#uTabD'); await pg.fill('#u-imam', 'Maulana Yusuf');
  await pg.fill('#u-pin', ''); await save();
  chk('no PIN: "Send to the admin", saying what changed', await pg.isVisible('#uPaneY') && (await pg.textContent('#uWhat')) === 'Changes: Times, Details', await pg.textContent('#uWhat'));
  chk('a phone number or an email is enough (the form says so)', await pg.isVisible('#uPaneY .hint[data-i="contactOne"]') && /phone number or an email is enough/.test(await pg.textContent('#uPaneY .hint[data-i="contactOne"]')));
  await pg.fill('#u-you', 'Ahmed'); await save();
  chk('a name alone is not enough: "Write a phone number or an email.", nothing sent', (await pg.textContent('#uMsg')) === 'Write a phone number or an email.' && !(await EMU.owner('GET', '/masjidEdits')), await pg.textContent('#uMsg'));
  await pg.fill('#u-phone', '98765 43210'); await pg.fill('#u-anote', 'Fajr changes from Monday'); await save();
  const sentEdits = await EMU.owner('GET', '/masjidEdits') || {}, ed = Object.values(sentEdits)[0] || {};
  chk('sent: "Thank you", only Close left; the database has the change for the admin (only what changed) and the masjid itself is unchanged',
    /Thank you/.test(await pg.textContent('#uDoneT')) && !(await pg.isVisible('#uSave')) && Object.keys(sentEdits).length === 1 && ed.masjid === other && ed.changes.imam === 'Maulana Yusuf' &&
    ed.changes.prayers.fajr.jamaats.j1 === '06:05' && !ed.changes.name && ed.submitter.phone === '98765 43210' && !ed.submitter.email && ed.note === 'Fajr changes from Monday' &&
    JSON.stringify(await EMU.owner('GET', '/masjid/' + other)) === JSON.stringify(otherBefore), ed);
  const eid = Object.keys(sentEdits)[0], he = (await hist()).find(r => r.id === eid) || {};
  chk('...and its history row (the same id): sent from the app by Ahmed (phone only), the imam and Fajr before and after, the note',
    he.role === 'public' && he.action === 'submit' && he.section === 'masjid' && he.masjid === other && he.by === phone && JSON.stringify(he.who) === '{"name":"Ahmed","phone":"98765 43210"}' &&
    val(he, 'imam', 'a') === 'Maulana Yusuf' && val(he, 'prayers', 'a').fajr.jamaats.j1 === '06:05' && he.note === 'Fajr changes from Monday', he);
  chk('...and the admins are emailed (not for the changes saved with the PIN before)', told.join() === 'masjidEdit', told);
  await pg.click('#updCancel');
  await open(other); await pg.click('#uTabD'); await pg.click('#uRemove summary'); await pg.fill('#u-reason', 'It is a duplicate'); await pg.click('#uRemoveSend'); await pg.waitForTimeout(150);
  await pg.fill('#u-you', 'Ahmed'); await pg.fill('#u-phone', ''); await pg.fill('#u-email', 'ahmed@example.com'); await save();
  const rqs = await EMU.owner('GET', '/requests') || {}, rq = Object.values(rqs)[0] || {}, hr = (await hist()).find(r => r.id === Object.keys(rqs)[0]) || {};
  chk('a request to remove the masjid without the PIN: sent with the reason and the sender\'s details (an email only is enough)', /Request sent/.test(await pg.textContent('#uDoneT')) && rq.masjid === other && rq.reason === 'It is a duplicate' &&
    JSON.stringify(rq.submitter) === '{"email":"ahmed@example.com","name":"Ahmed"}', rq);
  chk('...and its history row (the same id), with the reason', hr.role === 'public' && hr.action === 'submit' && hr.section === 'request' && hr.masjid === other && hr.note === 'Asked to remove the masjid: It is a duplicate' && hr.who.email === 'ahmed@example.com', hr);
  chk('...and the admins are emailed', told.join() === 'masjidEdit,removal', told);
  await pg.click('#updCancel');

  // the admin gives the masjid a new PIN (8 digits): the phone is asked again, and the new PIN works
  await EMU.owner('PUT', '/pins/' + ILAHI, pinHash(ILAHI, '77777777'));
  await pg.fill('#q', 'ilahi'); await pg.waitForTimeout(300);
  await open(ILAHI);
  await setTime(pg, 'fajr', '05:50'); await save();
  chk('after a new PIN: "the masjid PIN has changed", and the PIN box shows again', /PIN has changed/.test(await pg.textContent('#uMsg')) && await pg.isVisible('#pinRow'), await pg.textContent('#uMsg'));
  await pg.fill('#u-pin', '77777777'); await save();
  chk('the new PIN (8 digits) saves', (await nz()).prayers.fajr.jamaats.j1 === '05:50' && !(await pg.isVisible('#updBox')));

  // a request to remove the masjid with its PIN (this phone has it): sent at once, counted like the other sends, the admins emailed
  await open(ILAHI); await pg.click('#uTabD'); await pg.click('#uRemove summary'); await pg.fill('#u-reason', 'Being rebuilt'); await pg.click('#uRemoveSend');
  await pg.waitForFunction(() => !document.getElementById('uRemoveSend').disabled, null, { timeout: 15000 }); await pg.waitForTimeout(1000);
  const pinRq = Object.values(await EMU.owner('GET', '/requests') || {}).find(x => x.reason === 'Being rebuilt'), triesNow = Object.values(await EMU.owner('GET', '/submitTries') || {})[0] || {};
  chk('a request to remove the masjid with its PIN: sent at once (no sender details needed), counted like the other sends, and the admins are emailed',
    !!pinRq && pinRq.masjid === ILAHI && !pinRq.submitter && triesNow.count === 3 && told.join() === 'masjidEdit,removal,removal', { pinRq, triesNow, told });
  await pg.click('#updCancel');

  // no PIN or PIN hash is in the site's code (they live only in the database, which nobody can read)
  const src = fs.readFileSync(INDEX, 'utf8') + fs.readFileSync(require('path').join(__dirname, '..', 'admin.html'), 'utf8');
  chk('no PIN hash in index.html or admin.html', !/\b[0-9a-f]{64}\b/.test(src));
  chk('no page errors', !pg.errs.length, pg.errs);
  console.log(ok + ' passed, ' + bad + ' failed');
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
