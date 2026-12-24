// "Add a masjid" and "Add a programme" (needs the Firebase emulator, see emu.js): the steps and their checks, the duplicate
// check (already listed, or already sent and waiting), what is sent (only admins can read it), the daily limit per phone,
// a programme at a masjid published at once with that masjid's PIN, and Edit on a programme card (the PIN saves at once,
// without it the change goes to the admin). The sender gives a name and a phone number or an email (one is enough); each
// thing sent and each save with the PIN is written with its history row, in the same save.
const { chromium } = require('playwright');
const { serve, ready, data, setTime, ILAHI, pinHash } = require('./helpers');
const { EMU } = require('./emu');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const ymd = n => new Date(Date.now() + n * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);   // a day from today, in India
(async () => {
  await EMU.reset();
  const PIN = '48203917';   // 8 digits, as the admin page makes them
  await EMU.owner('PUT', '/', Object.assign(data(), { pins: { [ILAHI]: pinHash(ILAHI, PIN) } }));
  const srv = await serve(8818); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 860 } });
  await EMU.route(ctx);
  await ctx.route('https://unpkg.com/**', r => r.abort());
  const told = [];   // the emails to the admins the page asks for (POST /api/notify): the kind, and whether it was signed in
  await ctx.route('**/api/notify', r => { const q = r.request(); told.push((JSON.parse(q.postData() || '{}').kind || '?') + (/^Bearer \S+$/.test(q.headers().authorization || '') ? '' : ' (not signed in)')); r.fulfill({ status: 200, contentType: 'application/json', body: '{"sent":1}' }); });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto('http://localhost:8818/'); await ready(pg);
  const msg = sel => pg.textContent(sel);
  const next = async (box, wait) => { await pg.click(box === 'a' ? '#aNext' : '#pNext'); await pg.waitForTimeout(wait || 300); };
  const hist = async () => Object.entries(await EMU.owner('GET', '/history') || {}).map(([id, r]) => Object.assign({ id }, r));
  const val = (r, k, ba) => JSON.parse(((r.changes || {})[k] || {})[ba] || 'null');
  const above = (el, ...below) => pg.evaluate(([e, xs]) => { const top = s => document.querySelector(s).getBoundingClientRect().top; return xs.every(x => top(e) < top(x)); }, [el, below]);
  // after sending: the thank-you message and the lone Close button sit in the middle (the button as wide as one of two)
  const centred = (btn, txt) => pg.evaluate(([bt, tx]) => { const b = document.querySelector(bt).getBoundingClientRect(), r = document.querySelector(bt).parentElement.getBoundingClientRect();
    return Math.abs((b.left + b.right) / 2 - (r.left + r.right) / 2) < 1 && Math.abs(b.width - (r.width - 10) / 2) < 1 && getComputedStyle(document.querySelector(tx)).textAlign === 'center'; }, [btn, txt]);

  // ---- Add a masjid ----
  chk('"Add a masjid" sits at the top of the Namaz page, above the search and the masjid list',
    await pg.isVisible('#viewNamaz [data-add="masjid"]') && await above('#viewNamaz [data-add="masjid"]', '#q', '#list'));
  await pg.click('[data-add="masjid"]'); await pg.waitForSelector('#addBox:not([hidden])');
  chk('step 1 of 5, with the chosen city already picked', /Step 1 of 5/.test(await msg('#aStepT')) && (await pg.getAttribute('#aCities [aria-pressed="true"]', 'data-acity')) === data().masjid[ILAHI].city, await msg('#aStepT'));
  await next('a');
  chk('the name is needed', await msg('#aMsg') === 'Write the name.', await msg('#aMsg'));
  await pg.fill('#a-name', 'Masjid-e-Ilahi'); await pg.fill('#a-area', 'Hyder Bagh, Degloor Naka'); await next('a', 800);
  chk('a masjid already in the list is caught (any spelling of the same name and area), and it does not go on', /already listed: Masjid-E-Ilahi/.test(await msg('#aDup')) && /Step 1 of 5/.test(await msg('#aStepT')), await msg('#aDup'));
  await pg.fill('#a-name', 'Masjid Noor E Islam'); await pg.fill('#a-area', 'Station Road'); await next('a', 800);
  chk('a new name goes on to step 2 (map pin), which says the pin is optional', /Step 2 of 5/.test(await msg('#aStepT')) && /map pin is optional/.test(await msg('#aPinHint')), { step: await msg('#aStepT'), hint: await msg('#aPinHint') });
  await pg.fill('#locPaste', '19.1402, 77.3051'); await next('a');
  chk('step 3: the namaz times, all optional (no "No Jumuah" button any more)', /Step 3 of 5/.test(await msg('#aStepT')) && /All the times are optional/.test(await msg('#aStep3')) && !(await pg.$('#aNoJum')), await msg('#aStepT'));
  await setTime(pg, 'a:fajr.j1', '06:15'); await setTime(pg, 'a:zuhr.j1', '13:30'); await setTime(pg, 'a:asr.j1', '16:45'); await setTime(pg, 'a:isha.j1', '20:00'); await setTime(pg, 'a:isha.j2', '19:30');
  await next('a');
  chk('times that are given are still checked: a 2nd jamat before the 1st is refused', /2nd jamat should be after/.test(await msg('#aMsg')) && /Step 3 of 5/.test(await msg('#aStepT')), await msg('#aMsg'));
  await setTime(pg, 'a:isha.j2', '-'); await next('a');
  chk('step 4: more details (all optional)', /Step 4 of 5/.test(await msg('#aStepT')) && !(await msg('#aMsg')), await msg('#aStepT'));
  await pg.click('[data-fac="wudu"]'); await pg.click('[data-fac="noMic"]'); await next('a');
  chk('step 5: your details, and a summary to check', /Step 5 of 5/.test(await msg('#aStepT')) && /Masjid Noor E Islam/.test(await msg('#aReview')) && /Fajr 6:15 AM/.test(await msg('#aReview')) && /Wudu area/.test(await msg('#aReview')) && /Namaz without mic/.test(await msg('#aReview')), await msg('#aReview'));
  await next('a');
  chk('the sender\'s name is needed', await msg('#aMsg') === 'Write your name.', await msg('#aMsg'));
  await pg.fill('#a-you', 'Ahmed'); await next('a');
  chk('...and a phone number or an email (one is enough, the form says so)', await msg('#aMsg') === 'Write a phone number or an email.' && /phone number or an email is enough/.test(await msg('#addBox .hint[data-i="contactOne"]')), await msg('#aMsg'));
  await pg.fill('#a-phone', '12'); await next('a');
  chk('a wrong phone number is refused', /phone/i.test(await msg('#aMsg')), await msg('#aMsg'));
  await pg.fill('#a-phone', '98765 43210'); await pg.fill('#a-email', 'ahmed'); await next('a');
  chk('a wrong email is refused', /email/i.test(await msg('#aMsg')), await msg('#aMsg'));
  await pg.fill('#a-email', 'ahmed@example.com'); await next('a', 2000);
  chk('sent: thank-you message, the form can be closed', await pg.isVisible('#aDone') && !(await pg.isVisible('#aNext')) && (await msg('#aBack')) === 'Close', await msg('#aMsg'));
  chk('the thank-you message and the Close button are in the middle', await centred('#aBack', '#aDone .done-t'));
  const pend = await EMU.owner('GET', '/pendingMasjid'), pid = Object.keys(pend || {})[0], pm = pid && pend[pid];
  chk('what is sent: the masjid, its times, the map pin and facilities, and the sender (for the admin only)',
    !!pm && pm.masjid.name === 'Masjid Noor E Islam' && pm.masjid.area === 'Station Road' && pm.masjid.location.lat === 19.1402 && pm.masjid.facilities.wudu === true && pm.masjid.facilities.noMic === true &&
    pm.namaz.prayers.fajr.jamaats.j1 === '06:15' && !pm.namaz.prayers.jumuah && pm.submitter.name === 'Ahmed' && pm.submitter.email === 'ahmed@example.com' && typeof pm.createdAt === 'number', pm);
  const hm = (await hist()).find(r => r.id === pid) || {};
  chk('...with its history row (the same id): a new masjid sent from the app by Ahmed, with what was sent (name, Fajr)',
    hm.role === 'public' && hm.action === 'submit' && hm.section === 'masjid' && hm.isNew === true && hm.masjid === pid && hm.who.name === 'Ahmed' && hm.who.email === 'ahmed@example.com' &&
    val(hm, 'name', 'a') === 'Masjid Noor E Islam' && val(hm, 'name', 'b') === null && val(hm, 'prayers', 'a').fajr.jamaats.j1 === '06:15', hm);
  chk('a masjid sent for approval is not in the app yet', !(await pg.evaluate(() => /Noor E Islam/.test(document.getElementById('list').textContent))));
  const anon = await EMU.signUp();
  chk('nobody but an admin can read what was sent (names, phone numbers, emails)', (await EMU.req('GET', '/pendingMasjid', undefined, anon)).status === 401);
  await pg.click('#aBack'); await pg.waitForTimeout(300);
  await pg.click('[data-add="masjid"]'); await pg.waitForTimeout(300);
  await pg.fill('#a-name', 'Masjid Noor-e-Islam'); await pg.fill('#a-area', 'Station Road'); await next('a', 800);
  chk('the same masjid again: "already sent and waiting for approval"', /waiting for approval/.test(await msg('#aDup')) && /Step 1 of 5/.test(await msg('#aStepT')), await msg('#aDup'));
  await pg.click('#aBack'); await pg.waitForTimeout(300);
  // only what is needed: the name, area and city; the map pin and the times are skipped
  await pg.click('[data-add="masjid"]'); await pg.waitForTimeout(300);
  await pg.fill('#a-name', 'Masjid Bilal'); await pg.fill('#a-area', 'Itwara'); await next('a', 800);
  await next('a'); const sk3 = await msg('#aStepT');
  await next('a'); const sk4 = await msg('#aStepT');
  await next('a'); const rows = await pg.$$eval('#aReview dt', ds => ds.map(d => d.textContent));
  await pg.fill('#a-you', 'Ahmed'); await pg.fill('#a-phone', '98765 43210'); await pg.fill('#a-email', ''); await next('a', 2000);
  const bare = Object.values(await EMU.owner('GET', '/pendingMasjid') || {}).find(x => x.masjid && x.masjid.name === 'Masjid Bilal');
  chk('...sent with a phone number only (no email)', !!bare && JSON.stringify(bare.submitter) === '{"name":"Ahmed","phone":"98765 43210"}', bare && bare.submitter);
  chk('a masjid with only its name, area and city: no map pin and no times needed; the summary leaves them out; it is sent without them',
    /Step 3 of 5/.test(sk3) && /Step 4 of 5/.test(sk4) && !rows.includes('Map pin') && !rows.includes('Times') && rows.includes('Masjid name') && !!bare && !bare.masjid.location && !bare.namaz &&
    bare.masjid.area === 'Itwara' && await pg.isVisible('#aDone'), { sk3, sk4, rows, bare });
  await pg.click('#aBack'); await pg.waitForTimeout(300);
  // a new city still needs the map pin: the city's prayer times are worked out from it
  await pg.click('[data-add="masjid"]'); await pg.waitForTimeout(300);
  await pg.click('[data-acity="new"]'); await pg.fill('#a-ncity', 'Latur'); await pg.fill('#a-name', 'Jama Masjid'); await pg.fill('#a-area', 'Gandhi Chowk'); await next('a', 800);
  const nh = await msg('#aPinHint'); await next('a');
  chk('a new city still needs the map pin, and step 2 says why', /new city needs the masjid on the map/.test(nh) && /Put the masjid on the map/.test(await msg('#aMsg')) && /Step 2 of 5/.test(await msg('#aStepT')), { nh, m: await msg('#aMsg') });
  await pg.click('#aBack'); await pg.waitForTimeout(200); await pg.click('#aBack'); await pg.waitForTimeout(300);

  // ---- Add a programme ----
  await pg.click('.tab[data-view="programs"] >> visible=true'); await pg.waitForTimeout(300);
  chk('"Add a programme" sits at the top of the Programs page, above the filters and the programme list',
    await pg.isVisible('#viewProgs [data-add="prog"]') && await above('#viewProgs [data-add="prog"]', '#viewProgs .pv-bar', '#pvList'));
  await pg.click('[data-add="prog"]'); await pg.waitForSelector('#paBox:not([hidden])');
  await next('p');
  chk('the programme needs a name', await msg('#pMsg') === 'Write the programme name.', await msg('#pMsg'));
  await pg.fill('#p-title', 'Mehfil-e-Naat'); await pg.click('[data-ptype="naat"]'); await next('p');
  await next('p');
  chk('at a masjid: the masjid must be chosen', /masjid/i.test(await msg('#pMsg')), await msg('#pMsg'));
  await pg.click('#pAtV'); await next('p');
  chk('at another place: its name is needed', /place|name/i.test(await msg('#pMsg')), await msg('#pMsg'));
  await pg.fill('#p-vname', 'Community Hall'); await pg.fill('#p-vmap', 'http://maps.example.com'); await next('p');
  chk('a map link must be a full https:// link', /link/i.test(await msg('#pMsg')), await msg('#pMsg'));
  await pg.fill('#p-vmap', ''); await next('p');
  await pg.fill('#p-date', ymd(-1)); await next('p');
  chk('a date in the past is refused', await msg('#pMsg') === 'This date has already passed.', await msg('#pMsg'));
  await pg.fill('#p-date', ymd(3)); await pg.click('[data-pafter="isha"]'); await setTime(pg, 'p:prog.start', '21:00'); await setTime(pg, 'p:prog.end', '20:00'); await next('p');
  chk('an end time before the start is refused', /end/i.test(await msg('#pMsg')), await msg('#pMsg'));
  await setTime(pg, 'p:prog.end', '22:30'); await next('p');
  await pg.fill('#p-note', 'Everyone is welcome'); await next('p');
  chk('at another place it can only be sent to the admin (no PIN choice)', await pg.isHidden('#pPinChoice') && /Mehfil-e-Naat/.test(await msg('#pReview')), await msg('#pReview'));
  await pg.fill('#p-you', 'Bilal'); await pg.fill('#p-phone', ''); await pg.fill('#p-email', 'bilal@example.com'); await next('p', 2000);
  const ppAll = await EMU.owner('GET', '/pendingPrograms') || {}, pp = Object.values(ppAll)[0], hp = (await hist()).find(r => r.id === Object.keys(ppAll)[0]) || {};
  chk('...sent with an email only (no phone number), and its history row: a new programme sent from the app, what was sent',
    !!pp && JSON.stringify(pp.submitter) === '{"email":"bilal@example.com","name":"Bilal"}' && hp.role === 'public' && hp.action === 'submit' && hp.section === 'programme' && hp.isNew === true &&
    hp.program === Object.keys(ppAll)[0] && !hp.masjid && val(hp, 'title', 'a') === 'Mehfil-e-Naat' && val(hp, 'venue', 'a').name === 'Community Hall', { submitter: pp && pp.submitter, hp });
  chk('sent to the admin: the programme with its place, date and times, and the sender', /sent/i.test(await msg('#pDoneT')) && !!pp && pp.program.title === 'Mehfil-e-Naat' && pp.program.type === 'naat' &&
    pp.program.venue.name === 'Community Hall' && pp.program.date === ymd(3) && pp.program.afterPrayer === 'isha' && pp.program.startTime === '21:00' && pp.program.endTime === '22:30' && pp.submitter.name === 'Bilal', pp);
  chk('the programme\'s thank-you message and its Close button are in the middle', await centred('#pBack', '#pDoneT'));
  await pg.click('#pBack'); await pg.waitForTimeout(300);
  // at a masjid, with its PIN: published at once
  await pg.click('[data-add="prog"]'); await pg.waitForTimeout(300);
  await pg.fill('#p-title', 'Dars-e-Quran'); await next('p');
  await pg.fill('#p-mq', 'ilahi'); await pg.click('#pMasjids [data-pm]'); await next('p');
  await pg.fill('#p-date', ymd(2)); await next('p'); await next('p');
  await pg.click('#pViaPin'); await pg.fill('#p-pin', '4820391'); await next('p', 1000);
  chk('a PIN of 7 digits: asked for 8 (or 6), and no try is used up', (await msg('#pMsg')) === 'Enter the masjid PIN: 8 digits (older PINs have 6).' && !(await EMU.owner('GET', '/pinTries')), await msg('#pMsg'));
  await pg.fill('#p-pin', '00000000'); await next('p', 2000);
  chk('publishing with a wrong PIN is refused', /Wrong PIN/.test(await msg('#pMsg')), await msg('#pMsg'));
  await pg.fill('#p-pin', PIN); await next('p', 2500);
  const live = Object.values(await EMU.owner('GET', '/programs') || {}).find(p => p.title === 'Dars-e-Quran');
  chk('with the masjid\'s PIN the programme is live at once', /now shows on the Programs page/.test(await msg('#pDoneT')) && !!live && live.masjid === ILAHI && live.status === 'scheduled' && live.date === ymd(2), { done: await msg('#pDoneT'), live });
  const hc = (await hist()).find(r => r.id === (live || {}).h) || {};
  chk('...and the history has it: the PIN holder added a new programme (its name and date), named by the programme\'s h',
    hc.role === 'pin' && hc.action === 'create' && hc.section === 'programme' && hc.isNew === true && hc.masjid === ILAHI && hc.program === Object.entries(await EMU.owner('GET', '/programs')).find(([, p]) => p.title === 'Dars-e-Quran')[0] &&
    val(hc, 'title', 'a') === 'Dars-e-Quran' && val(hc, 'date', 'a') === ymd(2) && !('status' in (hc.changes || {})), hc);
  await pg.click('#pBack'); await pg.waitForTimeout(800);
  chk('closing goes to the new programme on the Programs page', await pg.locator('#pvList .pc', { hasText: 'Dars-e-Quran' }).count() === 1);

  // ---- Edit a programme (Edit on its card): the same form, filled in; the PIN saves at once (only what changed), without it the admin checks ----
  const liveId = Object.entries(await EMU.owner('GET', '/programs')).find(([, p]) => p.title === 'Dars-e-Quran')[0];
  await pg.locator('#pvList .pc', { hasText: 'Dars-e-Quran' }).locator('[data-pedit]').click(); await pg.waitForTimeout(300);
  chk('Edit opens "Edit programme" filled in (name, date) with "Is it still on?"', (await msg('#paTitle')) === 'Edit programme' && (await pg.inputValue('#p-title')) === 'Dars-e-Quran' &&
    (await pg.inputValue('#p-date')) === ymd(2) && await pg.isVisible('#pStatusBox') && (await pg.getAttribute('#pStatus [aria-pressed="true"]', 'data-pstatus')) === 'scheduled');
  await next('p'); await next('p'); await next('p'); await next('p');
  await pg.click('#pViaPin'); await pg.fill('#p-pin', PIN);
  chk('with the PIN the button says Save', (await msg('#pNext')) === 'Save', await msg('#pNext'));
  await next('p', 800);
  chk('nothing changed: nothing is sent', (await msg('#pMsg')) === 'Nothing has been changed yet.' && (await EMU.owner('GET', '/programs/' + liveId)).title === 'Dars-e-Quran', await msg('#pMsg'));
  for (let i = 0; i < 4; i++) await pg.click('#pBack');
  await pg.fill('#p-title', 'Dars-e-Quran (new time)'); await pg.click('#pStatus [data-pstatus="postponed"]');
  await next('p'); await next('p'); await next('p'); await next('p'); await next('p', 2500);
  const edited = await EMU.owner('GET', '/programs/' + liveId);
  chk('with the PIN: saved at once, only the name and "postponed" (and the time it changed); the rest as it was',
    /has been updated/.test(await msg('#pDoneT')) && edited.title === 'Dars-e-Quran (new time)' && edited.status === 'postponed' && edited.date === ymd(2) && edited.masjid === ILAHI &&
    edited.createdAt === live.createdAt && edited.updatedAt > live.updatedAt && !(await EMU.owner('GET', '/programEdits')), { done: await msg('#pDoneT'), edited });
  const hu = (await hist()).find(r => r.id === edited.h) || {};
  chk('...its history row: the PIN holder changed the programme, the name and "Is it on?" before and after, nothing else',
    hu.role === 'pin' && hu.action === 'update' && hu.section === 'programme' && hu.program === liveId && Object.keys(hu.changes).sort().join() === 'status,title' &&
    val(hu, 'title', 'b') === 'Dars-e-Quran' && val(hu, 'title', 'a') === 'Dars-e-Quran (new time)' && val(hu, 'status', 'b') === 'scheduled' && val(hu, 'status', 'a') === 'postponed', hu);
  await pg.click('#pBack'); await pg.waitForTimeout(800);
  chk('closing shows the programme, marked postponed', await pg.locator('#pvList .pc.st-postponed', { hasText: 'Dars-e-Quran (new time)' }).count() === 1);
  await pg.locator('#pvList .pc', { hasText: 'Dars-e-Quran (new time)' }).locator('[data-pedit]').click(); await pg.waitForTimeout(300);
  await pg.fill('#p-title', 'Dars-e-Quran by a visitor'); await next('p'); await next('p'); await next('p'); await next('p');
  chk('without the PIN (the default): "Send to admin"', (await pg.getAttribute('#pViaAdmin', 'aria-pressed')) === 'true' && (await msg('#pNext')) === 'Send');
  await pg.fill('#p-you', 'Bilal'); await pg.fill('#p-phone', '+91 99999 11111'); await pg.fill('#p-email', 'bilal@example.com'); await next('p', 2000);
  const pe = Object.values(await EMU.owner('GET', '/programEdits') || {})[0] || {};
  chk('without the PIN: sent to the admin (only the new name, and who sent it); the programme itself is unchanged',
    /Your changes have been sent/.test(await msg('#pDoneT')) && pe.program === liveId && JSON.stringify(pe.changes) === JSON.stringify({ title: 'Dars-e-Quran by a visitor' }) && !pe.cleared &&
    pe.submitter.name === 'Bilal' && (await EMU.owner('GET', '/programs/' + liveId)).title === 'Dars-e-Quran (new time)', pe);
  const peId = Object.keys(await EMU.owner('GET', '/programEdits'))[0], hs = (await hist()).find(r => r.id === peId) || {};
  chk('...with its history row (the same id): changes to a programme sent from the app, the name before and after',
    hs.role === 'public' && hs.action === 'submit' && hs.section === 'programme' && hs.program === liveId && !hs.isNew && val(hs, 'title', 'b') === 'Dars-e-Quran (new time)' && val(hs, 'title', 'a') === 'Dars-e-Quran by a visitor', hs);
  const nHist = (await hist()).length;
  await pg.click('#pBack'); await pg.waitForTimeout(300);

  // ---- the daily limit: 10 things sent per phone in 24 hours ----
  const tries = Object.values(await EMU.owner('GET', '/submitTries') || {})[0];
  chk('the phone\'s count for today went up with each thing sent to the admin (3 new ones and 1 change)', tries && tries.count === 4, tries);
  const setCount = async n => EMU.owner('PATCH', '/submitTries/' + Object.keys(await EMU.owner('GET', '/submitTries'))[0], { count: n });
  await setCount(10);
  await pg.click('[data-add="prog"]'); await pg.waitForTimeout(300);
  await pg.fill('#p-title', 'One too many'); await next('p'); await pg.click('#pAtV'); await pg.fill('#p-vname', 'Hall'); await next('p');
  await pg.fill('#p-date', ymd(4)); await next('p'); await next('p');
  await pg.fill('#p-you', 'Bilal'); await pg.fill('#p-phone', '+91 99999 11111'); await pg.fill('#p-email', 'bilal@example.com'); await next('p', 2000);
  chk('the 11th in a day is refused, with a message, and nothing is added to the history', /already sent 10 today/.test(await msg('#pMsg')) && Object.keys(await EMU.owner('GET', '/pendingPrograms')).length === 1 &&
    (await hist()).length === nHist, await msg('#pMsg'));
  const thisPhone = Object.keys(await EMU.owner('GET', '/submitTries'))[0];
  chk('every history row was written by this phone, at Firebase\'s time (one each: 2 masjids, 1 programme, 1 change sent; 2 saves with the PIN)',
    nHist === 6 && (await hist()).every(r => r.by === thisPhone && typeof r.at === 'number' && r.at > Date.now() - 600000), nHist);
  chk('the admins are emailed after each thing sent to them (2 new masajid, a new programme, a change), not after saving with the PIN or a send that was refused',
    told.join() === 'masjid,masjid,program,programEdit', told);
  await setCount(9); await next('p', 2000);
  chk('...the 10th still goes through', Object.keys(await EMU.owner('GET', '/pendingPrograms')).length === 2 && Object.values(await EMU.owner('GET', '/submitTries'))[0].count === 10 && (await hist()).length === nHist + 1, await msg('#pMsg'));
  chk('no page errors', !errs.length, errs);
  console.log(`\n${ok} passed, ${bad} failed`);
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
