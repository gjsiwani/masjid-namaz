// Posters and proof photos from start to end, with the site's Cloudflare code (worker.js) and Firebase's emulator:
// - the app: posters (up to 3) inside Add / Edit programme, sent with Send or Save; the PIN saves at once and deletes the posters
//   taken out; without it the admin decides; a proof photo with a new masjid and with changes sent without the PIN; the poster
//   viewer with 2 posters; a send that fails leaves nothing behind; the photo messages
// - the admin page: posters and proofs in what was sent, approve / reject (and what is deleted), each masjid's proof photos,
//   tidying unused posters, and moving the old posters of the repository into their programmes' folders.
// Run from the repository root: npx firebase emulators:exec --only database,auth --project demo-jamat "node tests/tposter.js"
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve, ready, data, ILAHI, TEST_PIN, pinHash, CITY, masjidId } = require('./helpers');
const { EMU, LIVE_DB, firebaseAuthMock } = require('./emu');
const { startWorker, POSTER } = require('./worker');

let ok = 0, bad = 0;
const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const ymd = n => new Date(Date.now() + n * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);   // a day from today, in India
const NEW_POSTER = id => new RegExp('^posters/' + id + '/\\d{4}-\\d\\d-\\d\\d-[a-z0-9]{8}\\.jpg$');
const NEW_PROOF = id => new RegExp('^proofs/' + id + '/\\d{4}-\\d\\d-\\d\\d-[a-z0-9]{8}\\.jpg$');
const GHOUSIYA = masjidId('Masjid-E-Ghousiya', 'Nanded');
const HALQA = 'd093d25e-7df7-4c27-990f-09725b0335a6';   // at Masjid-E-Ilahi, every 2 weeks, with an old poster of the repository

(async () => {
  await EMU.reset();
  await EMU.owner('PUT', '/', Object.assign(data(), { pins: { [ILAHI]: pinHash(ILAHI, TEST_PIN) } }));
  const admin = await EMU.google('admin@example.com');
  await EMU.owner('PUT', '/admins/' + admin.uid, true);
  const W = await startWorker({ port: 8791 });
  const srv = await serve(8819, W.url), SITE = 'http://localhost:8819';
  const b = await chromium.launch();
  const file = async p => { const r = await fetch(W.url + '/' + p); return { status: r.status, type: r.headers.get('content-type'), len: (await r.arrayBuffer()).byteLength }; };
  try {
    const ctx = await b.newContext({ viewport: { width: 400, height: 860 } });
    await EMU.route(ctx);
    await ctx.route('https://unpkg.com/**', r => r.abort());
    const pg = await ctx.newPage(), errs = [];
    pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(SITE + '/'); await ready(pg);
    const msg = sel => pg.textContent(sel);
    const next = async (box, wait) => { await pg.click(box === 'a' ? '#aNext' : '#pNext'); await pg.waitForTimeout(wait || 300); };
    const items = sel => pg.$$eval(sel + ' .ph-item img', l => l.map(i => ({ src: i.getAttribute('src'), alt: i.alt, w: i.naturalWidth })));
    const shot = await pg.screenshot();   // a PNG (400 x 860), as a phone screenshot would be
    const uidOf = () => pg.evaluate(() => (JSON.parse(localStorage.getItem('mjt-auth-v1') || 'null') || {}).uid);

    // ---- 1. Add a programme without the PIN, with 2 posters: they go with Send, into the new programme's folder ----
    await pg.click('.tab[data-view="programs"] >> visible=true'); await pg.waitForTimeout(300);
    await pg.click('[data-add="prog"] >> visible=true'); await pg.waitForSelector('#paBox:not([hidden])');
    await pg.fill('#p-title', 'Jalsa with posters'); await next('p');
    await pg.click('#pAtV'); await pg.fill('#p-vname', 'Town Hall'); await next('p');
    await pg.fill('#p-date', ymd(3)); await next('p');
    chk('step 4 starts with "Posters": up to 3, inside the form (no separate page)', await pg.isVisible('#pAddPoster') && (await msg('#pPostersH')) === 'Posters' &&
      /Up to 3 photos or screenshots/.test(await msg('#pStep4')) && (await items('#pPosters')).length === 0);
    await pg.setInputFiles('#pPosterFile', { name: 'poster.jpg', mimeType: 'image/jpeg', buffer: POSTER }); await pg.waitForFunction(() => document.querySelectorAll('#pPosters .ph-item').length === 1);
    await pg.setInputFiles('#pPosterFile', { name: 'screenshot.png', mimeType: 'image/png', buffer: shot }); await pg.waitForFunction(() => document.querySelectorAll('#pPosters .ph-item').length === 2);
    let it = await items('#pPosters');
    chk('2 posters picked: shown at once, from the phone (nothing sent yet), named Poster 1 and Poster 2', it.length === 2 && it.every(x => /^blob:/.test(x.src) && x.w > 0) && it[0].alt === 'Poster 1' && it[1].alt === 'Poster 2' &&
      !(await EMU.owner('GET', '/uploadTries')), it);
    await pg.setInputFiles('#pPosterFile', { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is not a photo') }); await pg.waitForTimeout(500);
    chk('a file that is not a photo: a clear message, nothing added', (await msg('#pMsg')) === 'This photo could not be opened. Choose a JPG or PNG photo or a screenshot.' && (await items('#pPosters')).length === 2, await msg('#pMsg'));
    const removeLabels = await pg.$$eval('#pPosters [data-ph-del]', l => l.map(x => x.getAttribute('aria-label') + '|' + x.textContent));
    chk('each poster has its own Remove button (its label says which)', removeLabels.join() === 'Remove poster 1|Remove,Remove poster 2|Remove', removeLabels);
    await next('p');
    chk('the check before sending says how many posters', /Posters\s*2/.test(await msg('#pReview')), await msg('#pReview'));
    await pg.fill('#p-you', 'Bilal'); await pg.fill('#p-phone', '+91 99999 11111'); await pg.fill('#p-email', 'bilal@example.com');
    chk('the note for the admin no longer says to send the poster on WhatsApp', !/poster/i.test(await msg('#pYouBox .hint')), await msg('#pYouBox .hint'));
    await next('p', 4000);
    const pend = Object.entries(await EMU.owner('GET', '/pendingPrograms') || {})[0] || [];
    const pp = pend[1] && pend[1].program && pend[1].program.posters;
    chk('sent: the programme waits for the admin with its 2 posters, in its own folder, with their sizes', /has been sent/i.test(await msg('#pDoneT')) && !!pp && Object.keys(pp).join() === 'p1,p2' &&
      NEW_POSTER(pend[0]).test(pp.p1.path) && NEW_POSTER(pend[0]).test(pp.p2.path) && pp.p1.width === 600 && pp.p1.height === 800 && pp.p2.width === 400 && pp.p2.height === 860, { done: await msg('#pDoneT'), pend });
    const f1 = pp ? await file(pp.p1.path) : {};
    chk('...the posters are in storage (JPEG)', f1.status === 200 && f1.type === 'image/jpeg' && (await file(pp.p2.path)).status === 200, f1);
    chk('...and counted for this phone (2 photos today)', ((await EMU.owner('GET', '/uploadTries/' + await uidOf())) || {}).count === 2);
    await pg.click('#pBack'); await pg.waitForTimeout(300);

    // ---- 2. With the masjid's PIN: published at once with its poster; Edit takes posters out and adds new ones ----
    await pg.click('[data-add="prog"] >> visible=true'); await pg.waitForSelector('#paBox:not([hidden])');
    await pg.fill('#p-title', 'Dars with a poster'); await next('p');
    await pg.fill('#p-mq', 'Ilahi'); await pg.click('#pMasjids [data-pm="' + ILAHI + '"]'); await next('p');
    await pg.fill('#p-date', ymd(1)); await next('p');
    await pg.setInputFiles('#pPosterFile', { name: 'poster.jpg', mimeType: 'image/jpeg', buffer: POSTER }); await pg.waitForFunction(() => document.querySelectorAll('#pPosters .ph-item').length === 1);
    await next('p');
    await pg.click('#pViaPin'); await pg.fill('#p-pin', TEST_PIN); await next('p', 4000);
    let liveId = Object.entries(await EMU.owner('GET', '/programs')).find(([, p]) => p.title === 'Dars with a poster');
    const firstPoster = liveId && liveId[1].posters && liveId[1].posters.p1.path;
    chk('with the PIN: live at once, its poster in its own folder', !!liveId && NEW_POSTER(liveId[0]).test(firstPoster) && liveId[1].posters.p1.width === 600, liveId);
    liveId = liveId && liveId[0];
    await pg.click('#pBack'); await pg.waitForTimeout(1200);
    const card = pg.locator('#pvList .pc', { hasText: 'Dars with a poster' });
    chk('its card shows the poster from storage', await card.locator('.pc-media img').evaluate(i => i.complete && i.naturalWidth === 600 && i.getAttribute('src')) === firstPoster);
    await card.locator('[data-pedit]').click(); await pg.waitForTimeout(300);
    await next('p'); await next('p'); await next('p');
    it = await items('#pPosters');
    chk('Edit shows the programme\'s poster in the form', it.length === 1 && it[0].src === firstPoster && it[0].w === 600, it);
    await pg.click('#pPosters [data-ph-del="0"]');
    chk('taking it out leaves the Add button focused', (await pg.evaluate(() => document.activeElement.id)) === 'pAddPoster');
    for (const buf of [POSTER, shot, POSTER]) {
      const n = (await items('#pPosters')).length;
      await pg.setInputFiles('#pPosterFile', buf === shot ? { name: 's.png', mimeType: 'image/png', buffer: buf } : { name: 'p.jpg', mimeType: 'image/jpeg', buffer: buf });
      await pg.waitForFunction(k => document.querySelectorAll('#pPosters .ph-item').length === k, n + 1);
    }
    chk('3 posters: the Add button goes away', (await items('#pPosters')).length === 3 && await pg.isHidden('#pAddPoster'));
    await pg.click('#pPosters [data-ph-del="2"]');
    chk('...and comes back when one is taken out', (await items('#pPosters')).length === 2 && await pg.isVisible('#pAddPoster'));
    await next('p');
    await pg.click('#pViaPin'); await pg.fill('#p-pin', TEST_PIN); await next('p', 5000);
    const edited = await EMU.owner('GET', '/programs/' + liveId);
    const ep = edited && edited.posters;
    chk('saved with the PIN: the 2 new posters, numbered p1 and p2', /has been updated/.test(await msg('#pDoneT')) && !!ep && Object.keys(ep).join() === 'p1,p2' &&
      NEW_POSTER(liveId).test(ep.p1.path) && ep.p2.width === 400, { done: await msg('#pDoneT'), ep });
    await pg.waitForTimeout(800);
    chk('...the poster taken out is deleted from storage', (await file(firstPoster)).status === 404);
    await pg.click('#pBack'); await pg.waitForTimeout(1200);

    // ---- 3. The poster viewer: 2 posters, one at a time ----
    await pg.locator('#pvList .pc', { hasText: 'Dars with a poster' }).locator('.pc-media').click(); await pg.waitForSelector('#posterBox:not([hidden])');
    const view = () => pg.evaluate(() => ({ src: document.getElementById('posterImg').getAttribute('src'), alt: document.getElementById('posterImg').alt, nav: !document.getElementById('posterNav').hidden,
      count: document.getElementById('posterCount').textContent, prev: document.getElementById('posterPrev').disabled, next: document.getElementById('posterNext').disabled,
      open: document.getElementById('posterOpen').getAttribute('href'), focus: document.activeElement.id }));
    let v = await view();
    chk('the viewer opens on poster 1 of 2, Previous off', v.nav && v.src === ep.p1.path && v.count === '1 of 2' && v.prev && !v.next && v.open === ep.p1.path && v.alt.replace(/\s/g, ' ') === 'Dars with a poster · Poster 1', v);
    await pg.click('#posterNext'); v = await view();
    chk('Next: poster 2 of 2, "Open full size" opens that one, focus moves off the switched-off button', v.src === ep.p2.path && v.count === '2 of 2' && !v.prev && v.next && v.open === ep.p2.path && v.focus === 'posterPrev', v);
    chk('the arrow buttons have names for screen readers', (await pg.textContent('#posterPrev')).trim() === 'Previous poster' && (await pg.textContent('#posterNext')).trim() === 'Next poster');
    await pg.click('#posterClose'); await pg.waitForTimeout(200);

    // ---- 4. Without the PIN, changing a programme that has an old poster of the repository: kept, a new one added ----
    await pg.locator('#pvList .pc', { hasText: 'Halqa-e-Zikr-e-Ilahi' }).locator('[data-pedit]').click(); await pg.waitForTimeout(300);
    await next('p'); await next('p'); await next('p');
    it = await items('#pPosters');
    chk('the old poster shows in the form too', it.length === 1 && it[0].src === 'posters/halqa-zikr-e-ilahi-2026-12-17.jpg' && it[0].w === 1000, it);
    await pg.setInputFiles('#pPosterFile', { name: 'p.jpg', mimeType: 'image/jpeg', buffer: POSTER }); await pg.waitForFunction(() => document.querySelectorAll('#pPosters .ph-item').length === 2);
    await next('p');
    await pg.fill('#p-you', 'Bilal'); await pg.fill('#p-phone', '+91 99999 11111'); await pg.fill('#p-email', 'bilal@example.com'); await next('p', 4000);
    const pe = Object.values(await EMU.owner('GET', '/programEdits') || {})[0] || {};
    const pep = pe.changes && pe.changes.posters;
    chk('sent to the admin: only the posters changed (the old one kept where it was, a new one in the programme\'s folder)', /Your changes have been sent/.test(await msg('#pDoneT')) && pe.program === HALQA &&
      !!pep && Object.keys(pe.changes).join() === 'posters' && pep.p1.path === 'posters/halqa-zikr-e-ilahi-2026-12-17.jpg' && NEW_POSTER(HALQA).test(pep.p2.path), pe);
    await pg.click('#pBack'); await pg.waitForTimeout(300);

    // ---- 5. A send that fails after the photo went: closing the form deletes that photo ----
    await pg.click('[data-add="prog"] >> visible=true'); await pg.waitForSelector('#paBox:not([hidden])');
    await pg.fill('#p-title', 'Will fail'); await next('p'); await pg.click('#pAtV'); await pg.fill('#p-vname', 'Hall'); await next('p'); await pg.fill('#p-date', ymd(4)); await next('p');
    await pg.setInputFiles('#pPosterFile', { name: 'p.jpg', mimeType: 'image/jpeg', buffer: POSTER }); await pg.waitForFunction(() => document.querySelectorAll('#pPosters .ph-item').length === 1);
    await next('p'); await pg.fill('#p-you', 'Bilal'); await pg.fill('#p-phone', '+91 99999 11111'); await pg.fill('#p-email', 'bilal@example.com');
    const block = route => (route.request().method() === 'PATCH' ? route.abort() : route.fallback());
    await ctx.route(LIVE_DB + '/.json**', block);
    const before = Object.keys(((await (await fetch(W.url + '/api/files?in=posters', { headers: { authorization: 'Bearer ' + admin.token } })).json()) || {}).files || {}).length;
    await next('p', 4000);
    await ctx.unroute(LIVE_DB + '/.json**', block);
    const listed = (await (await fetch(W.url + '/api/files?in=posters', { headers: { authorization: 'Bearer ' + admin.token } })).json()).files;
    const orphan = listed.map(f => f.path).filter(p => p.includes('/') && !Object.values(pp || {}).some(x => x.path === p))
      .find(p => !Object.values(ep || {}).some(x => x.path === p) && p !== (pep && pep.p2.path));
    chk('the save failed after the poster went: the message says so, and the form stays open', /^Could not (send|save)/.test(await msg('#pMsg')) && await pg.isVisible('#pStep5') && !!orphan && listed.length === before + 1, { m: await msg('#pMsg'), orphan });
    await pg.click('#pBack'); await pg.click('#pBack'); await pg.click('#pBack'); await pg.click('#pBack'); await pg.click('#pBack'); await pg.waitForTimeout(1000);
    chk('closing the form deletes the poster that was sent but not saved', await pg.isHidden('#paBox') && (await file(orphan)).status === 404);

    // ---- 6. The photo messages the code can give ----
    const fake = (status) => pg.route('**/api/upload**', r => r.fulfill({ status, contentType: 'application/json', body: '{"error":"x"}' }));
    for (const [status, text] of [[429, 'This phone has already sent 20 photos today. Please try again tomorrow.'], [413, 'This photo is too big. Choose a smaller one.'], [503, 'The photo could not be sent. Check the internet and try again.']]) {
      await fake(status);
      await pg.click('[data-add="prog"] >> visible=true'); await pg.waitForSelector('#paBox:not([hidden])');
      await pg.fill('#p-title', 'Limit'); await next('p'); await pg.click('#pAtV'); await pg.fill('#p-vname', 'Hall'); await next('p'); await pg.fill('#p-date', ymd(4)); await next('p');
      await pg.setInputFiles('#pPosterFile', { name: 'p.jpg', mimeType: 'image/jpeg', buffer: POSTER }); await pg.waitForFunction(() => document.querySelectorAll('#pPosters .ph-item').length === 1);
      await next('p'); await pg.fill('#p-you', 'Bilal'); await pg.fill('#p-phone', '+91 99999 11111'); await pg.fill('#p-email', 'bilal@example.com'); await next('p', 1500);
      chk('upload answer ' + status + ': "' + text + '"; nothing sent', (await msg('#pMsg')) === text && (await msg('#pNext')) === 'Send', await msg('#pMsg'));
      await pg.unroute('**/api/upload**');
      for (let i = 0; i < 5; i++) await pg.click('#pBack');
      await pg.waitForTimeout(200);
    }

    // ---- 7. Edit a masjid without the PIN: the proof photo is asked for in the step that sends to the admin ----
    await pg.click('.tab[data-view="namaz"] >> visible=true'); await pg.waitForTimeout(300);
    await pg.fill('#q', 'Ghousiya'); await pg.waitForTimeout(400);
    await pg.click('[data-upd="' + GHOUSIYA + '"]'); await pg.waitForSelector('#updBox:not([hidden])');
    chk('the proof photo is not on the form itself', await pg.isHidden('#uProofBox') || await pg.isHidden('#uPaneY'));
    await pg.click('#uTabD'); await pg.fill('#u-imam', 'Maulana Yusuf');
    await pg.click('#uSave'); await pg.waitForTimeout(300);
    chk('Save without the PIN: "Send to the admin" with the optional proof photo and its hint', await pg.isVisible('#uPaneY') && await pg.isVisible('#uProofBox') && await pg.isVisible('#uAddProof') &&
      /Proof photo\s*\(optional\)/.test(await msg('#uProofH')) && /timing board/.test(await msg('#uProofBox')));
    await pg.setInputFiles('#uProofFile', { name: 'board.jpg', mimeType: 'image/jpeg', buffer: POSTER }); await pg.waitForFunction(() => document.querySelectorAll('#uProof .ph-item').length === 1);
    chk('one proof photo: shown, its button to add another goes away', (await items('#uProof')).length === 1 && await pg.isHidden('#uAddProof') && (await items('#uProof'))[0].alt === 'Proof photo');
    await pg.fill('#u-you', 'Ahmed'); await pg.fill('#u-phone', '9876543210'); await pg.fill('#u-email', 'ahmed@example.com');
    await pg.click('#uSave'); await pg.waitForTimeout(4000);
    const me = Object.values(await EMU.owner('GET', '/masjidEdits') || {})[0] || {};
    chk('sent: the change carries the proof photo, in the masjid\'s folder', /Your changes have been sent/.test(await msg('#uDoneT')) && me.masjid === GHOUSIYA && !!me.proof && NEW_PROOF(GHOUSIYA).test(me.proof.path) &&
      me.proof.width === 600 && me.proof.height === 800 && me.changes && me.changes.imam === 'Maulana Yusuf', me);
    const pubProof = me.proof ? await fetch(W.url + '/' + me.proof.path) : null;
    chk('...nobody but an admin can open the proof photo', !!pubProof && pubProof.status === 401);
    await pg.click('#updCancel'); await pg.waitForTimeout(300);
    await pg.click('[data-upd="' + GHOUSIYA + '"]'); await pg.waitForSelector('#updBox:not([hidden])');
    chk('the form opens again without the earlier proof photo', (await items('#uProof')).length === 0);
    await pg.click('#uTabD'); await pg.click('#uRemove summary'); await pg.fill('#u-reason', 'Closed'); await pg.click('#uRemoveSend'); await pg.waitForTimeout(300);
    chk('asking to remove the masjid: no proof photo asked for', await pg.isVisible('#uPaneY') && await pg.isHidden('#uProofBox'));
    await pg.click('#updCancel'); await pg.click('#updCancel'); await pg.waitForTimeout(300);

    // ---- 8. Add a masjid with a proof photo (in the new masjid's folder) ----
    await pg.click('[data-add="masjid"] >> visible=true'); await pg.waitForSelector('#addBox:not([hidden])');
    await pg.fill('#a-name', 'Masjid Noor E Islam'); await pg.fill('#a-area', 'Station Road'); await next('a', 800);
    await next('a'); await next('a'); await next('a');
    chk('the last step asks for an optional proof photo, above "Check before sending"', await pg.isVisible('#aAddProof') &&
      await pg.evaluate(() => document.getElementById('aProofH').getBoundingClientRect().top < document.getElementById('aReview').getBoundingClientRect().top));
    await pg.setInputFiles('#aProofFile', { name: 'board.png', mimeType: 'image/png', buffer: shot }); await pg.waitForFunction(() => document.querySelectorAll('#aProof .ph-item').length === 1);
    await pg.fill('#a-you', 'Ahmed'); await pg.fill('#a-phone', '9876543210'); await pg.fill('#a-email', 'ahmed@example.com');
    await next('a', 4000);
    const pm = Object.entries(await EMU.owner('GET', '/pendingMasjid') || {})[0] || [];
    chk('sent: the new masjid carries the proof photo, in its own folder', /has been sent/.test(await msg('#aDone')) && !!pm[1] && !!pm[1].proof && NEW_PROOF(pm[0]).test(pm[1].proof.path) && pm[1].proof.width === 400, pm);
    await pg.click('#aBack'); await pg.waitForTimeout(300);
    chk('no errors on the page', errs.length === 0, errs);

    // ---- 9. The admin page: first the old posters of the repository move into their programmes' folders (once) ----
    const phoneX = await EMU.signUp();
    const upload = async (kind, id) => (await (await fetch(W.url + `/api/upload?kind=${kind}&for=${id}`, { method: 'POST', headers: { authorization: 'Bearer ' + phoneX.token, 'content-type': 'image/jpeg' }, body: POSTER })).json()).path;
    const REJ = '12121212-aaaa-4aaa-8aaa-121212121212', rejPoster = await upload('poster', REJ), extra = await upload('poster', liveId), stray = await upload('poster', liveId);
    const who = { name: 'Ahmed', phone: '9876543210', email: 'ahmed@example.com' };
    await EMU.owner('PATCH', '/', {
      ['pendingPrograms/' + REJ]: { program: { title: 'Programme to reject', city: CITY.Nanded, venue: { name: 'Hall' }, date: ymd(5), posters: { p1: { path: rejPoster, width: 600, height: 800 } } }, submitter: who, createdAt: Date.now() },
      ['programEdits/13131313-aaaa-4aaa-8aaa-131313131313']: { program: liveId, changes: { posters: { p1: ep.p1, p2: { path: extra, width: 600, height: 800 } } }, submitter: who, createdAt: Date.now() }
    });
    const before9 = await EMU.owner('GET', '/programs');
    const oldOnes = Object.entries(before9).filter(([, p]) => p.posters && Object.values(p.posters).some(x => /^posters\/[^/]+$/.test(x.path)));
    const actx = await b.newContext({ viewport: { width: 420, height: 900 } });
    await EMU.route(actx);
    await firebaseAuthMock(actx, admin);
    await actx.route('https://unpkg.com/**', r => r.abort());
    let ap = await actx.newPage();
    const aerrs = [];
    ap.on('pageerror', e => aerrs.push(e.message));
    const yes = async () => { await ap.waitForSelector('#askDlg[open]'); await ap.click('#askYes'); };
    await ap.goto(SITE + '/admin'); await ap.waitForSelector('#signin:not([hidden])');
    await ap.click('#google'); await ap.waitForSelector('#panel:not([hidden])');
    await ap.waitForFunction(() => /^Moved \d+ old posters/.test(document.getElementById('msg').textContent), null, { timeout: 60000 });
    const after9 = await EMU.owner('GET', '/programs');
    const movedAll = oldOnes.map(([id]) => [id, after9[id].posters.p1]);
    const islahi = oldOnes.filter(([, p]) => p.posters.p1.path === 'posters/islahi-program-5-roza.jpg').map(([id]) => after9[id].posters.p1.path);
    chk('opening the admin page moves every old poster into its programme\'s folder (' + oldOnes.length + '), and says so', (await ap.textContent('#msg')) === 'Moved ' + oldOnes.length + ' old posters into storage.' &&
      oldOnes.length === 18 && movedAll.every(([id, x]) => NEW_POSTER(id).test(x.path) && x.width > 0 && x.height > 0) && oldOnes.every(([id, p]) => after9[id].updatedAt > p.updatedAt), { msg: await ap.textContent('#msg'), bad: movedAll.filter(([id, x]) => !NEW_POSTER(id).test(x.path)) });
    chk('...a file used by 3 programmes: each gets its own copy', islahi.length === 3 && new Set(islahi).size === 3, islahi);
    const halqaMoved = after9[HALQA].posters.p1, repoFile = fs.readFileSync(path.join(__dirname, '..', 'posters', 'halqa-zikr-e-ilahi-2026-12-17.jpg'));
    const hf = await fetch(W.url + '/' + halqaMoved.path);
    chk('...the same file, with its size; the Sunni Ijtema poster gets its size too (it had none)', hf.status === 200 && Buffer.compare(Buffer.from(await hf.arrayBuffer()), repoFile) === 0 && halqaMoved.width === 1000 && halqaMoved.height === 1498);
    await ap.reload(); await ap.waitForSelector('#panel:not([hidden])'); await ap.waitForTimeout(1500);
    chk('...only once: opening the page again moves nothing', !/Moved/.test(await ap.textContent('#msg')) && JSON.stringify(await EMU.owner('GET', '/programs')) === JSON.stringify(after9));
    chk('the stray poster (uploaded now, used by nothing) is kept for now: a send may still be on its way', (await file(stray)).status === 200);

    // ---- 10. New programmes: their posters; approve keeps them, reject deletes them ----
    await ap.click('#tab-p');
    const ppCard = ap.locator('[data-pp="' + pend[0] + '"]');
    await ap.waitForFunction(id => { const l = document.querySelectorAll('[data-pp="' + id + '"] .thumbs img'); return l.length === 2 && [...l].every(i => i.complete && i.naturalWidth > 0); }, pend[0]);
    chk('a new programme shows its 2 posters (each opens full size)', (await ppCard.locator('.thumbs a').evaluateAll(l => l.map(a => a.getAttribute('href')))).join() === ['/' + pp.p1.path, '/' + pp.p2.path].join());
    await ap.locator('[data-pp="' + REJ + '"] [data-act="rejectP"]').click(); await yes(); await ap.waitForTimeout(1500);
    chk('rejecting a new programme deletes its posters', !(await EMU.owner('GET', '/pendingPrograms/' + REJ)) && (await file(rejPoster)).status === 404);
    await ppCard.locator('[data-act="approveP"]').click(); await yes(); await ap.waitForTimeout(1500);
    const approved = await EMU.owner('GET', '/programs/' + pend[0]);
    chk('approving a new programme: live with its posters (same folder, same files)', !!approved && JSON.stringify(approved.posters) === JSON.stringify(pp) && (await file(pp.p1.path)).status === 200);

    // ---- 11. Changes: posters side by side; the old poster named in a change sent before the move is swapped for its copy ----
    await ap.click('#tab-e');
    const peCard = ap.locator('.item', { hasText: 'Halqa-e-Zikr-e-Ilahi' });
    await ap.waitForFunction(() => [...document.querySelectorAll('#tp-e .diff .thumbs img')].length >= 3);
    const row = await peCard.locator('tr', { hasText: 'Posters' }).evaluate(tr => [...tr.querySelectorAll('td')].map(td => td.querySelectorAll('img').length));
    chk('a programme change shows the posters now in the app and the ones sent', row.join() === '0,1,2', row);
    await ap.setViewportSize({ width: 320, height: 800 });
    const narrow = [];
    for (const tab of ['p', 'e']) { await ap.click('#tab-' + tab); await ap.waitForTimeout(300); narrow.push(await ap.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
    chk('on a 320 px phone, posters in what was sent never make the admin page scroll sideways', narrow.every(Boolean), narrow);
    await ap.setViewportSize({ width: 420, height: 900 }); await ap.click('#tab-e'); await ap.waitForTimeout(300);
    await peCard.locator('[data-act="approveE"]').click(); await yes(); await ap.waitForTimeout(1500);
    const hq = (await EMU.owner('GET', '/programs/' + HALQA)).posters;
    chk('approved: the old poster is now the programme\'s copy, the new one added', !!hq && hq.p1.path === halqaMoved.path && hq.p2.path === pep.p2.path, hq);
    const xCard = ap.locator('.item', { hasText: 'Dars with a poster' });
    await xCard.locator('[data-act="rejectE"]').click(); await yes(); await ap.waitForTimeout(1500);
    chk('rejecting a change deletes only the posters sent with it (the programme\'s own stay)', (await file(extra)).status === 404 && (await file(ep.p1.path)).status === 200);

    // ---- 12. Proof photos: only for admins, shown with what was sent, kept after the decision, listed for each masjid ----
    const meCard = ap.locator('[data-me]');
    await ap.waitForFunction(() => { const i = document.querySelector('[data-me] .thumbs img'); return i && i.complete && i.naturalWidth === 600; });
    chk('a masjid change shows its proof photo (loaded with the admin\'s sign-in)', /^blob:/.test(await meCard.locator('.thumbs img').getAttribute('src')) && (await meCard.locator('dt', { hasText: 'Proof photo' }).count()) === 1);
    await meCard.locator('[data-act="approveE"]').click(); await yes(); await ap.waitForTimeout(1500);
    const adminGet = async p => (await fetch(W.url + '/' + p, { headers: { authorization: 'Bearer ' + admin.token } })).status;
    chk('approved: the change is in the app, the proof photo is kept', (await EMU.owner('GET', '/masjid/' + GHOUSIYA)).imam === 'Maulana Yusuf' && await adminGet(me.proof.path) === 200);
    await ap.click('#tab-m');
    await ap.waitForFunction(id => { const i = document.querySelector('[data-pm="' + id + '"] .thumbs img'); return i && i.complete && i.naturalWidth === 400; }, pm[0]);
    chk('a new masjid shows its proof photo', true);
    await ap.locator('[data-pm="' + pm[0] + '"] [data-act="approveM"]').click(); await yes(); await ap.waitForSelector('#pinDlg[open]'); await ap.click('#pinDone');
    await ap.waitForTimeout(1500);
    chk('approved: the masjid is listed (same id), its proof photo kept', !!(await EMU.owner('GET', '/masjid/' + pm[0])) && await adminGet(pm[1].proof.path) === 200);
    await ap.click('#tab-a'); await ap.fill('#aQ', 'Ghousiya'); await ap.waitForTimeout(300);
    const gRow = ap.locator('[data-m="' + GHOUSIYA + '"]');
    chk('All masjids: "Proof photos (1)" for a masjid that has one', (await gRow.locator('[data-act="proofs"]').textContent()) === 'Proof photos (1)' && (await gRow.locator('[data-act="proofs"]').getAttribute('aria-expanded')) === 'false');
    await gRow.locator('[data-act="proofs"]').click();
    await ap.waitForFunction(id => { const i = document.querySelector('[data-m="' + id + '"] .proofs img'); return i && i.complete && i.naturalWidth === 600; }, GHOUSIYA);
    const pv = await gRow.locator('.proofs .p').innerText();
    chk('...opened: the photo, when it was sent and by whom; the button stays focused and says it is open', /^Sent .+\n\s*by Ahmed$/.test(pv.trim()) && (await gRow.locator('[data-act="proofs"]').getAttribute('aria-expanded')) === 'true' &&
      await ap.evaluate(() => document.activeElement.getAttribute('data-act') === 'proofs'), pv);
    await ap.fill('#aQ', 'Noor E Islam'); await ap.waitForTimeout(300);
    chk('...the new masjid has its proof photo there too', (await ap.locator('[data-m="' + pm[0] + '"] [data-act="proofs"]').textContent()) === 'Proof photos (1)');
    chk('no errors on the admin page', aerrs.length === 0, aerrs);

    // ---- 13. A day later: posters nothing uses are deleted when the admin page opens; the rest stay ----
    await ap.close();
    ap = await actx.newPage();
    ap.on('pageerror', e => aerrs.push(e.message));
    await ap.clock.install({ time: new Date(Date.now() + 2 * 864e5) });
    await ap.goto(SITE + '/admin'); await ap.waitForSelector('#panel:not([hidden])'); await ap.waitForTimeout(3000);
    const kept = [pp.p1.path, pp.p2.path, ep.p1.path, ep.p2.path, halqaMoved.path, pep.p2.path];
    const keptOk = await Promise.all(kept.map(file));
    chk('the stray poster is deleted; every poster a programme shows stays', (await file(stray)).status === 404 && keptOk.every(f => f.status === 200), keptOk.map(f => f.status));
    chk('proof photos are never tidied away', await adminGet(me.proof.path) === 200 && await adminGet(pm[1].proof.path) === 200);
    chk('no errors on the admin page (a day later)', aerrs.length === 0, aerrs);
  } finally {
    await b.close();
    srv.close();
    await W.stop();
  }
  console.log(`\n${ok} passed, ${bad} failed`);
  process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
