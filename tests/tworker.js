// The site's Cloudflare code (worker/index.js): uploads of posters and proof photos into Workers KV, who may see and delete
// them, the daily limit of 20 photos per phone, signatures (Firebase sign-in and App Check), the old posters' addresses and
// the emails to the admins when something waits for approval.
// It runs `wrangler dev` (see worker.js) next to Firebase's emulator, from the repository root:
// npx firebase emulators:exec --only database,auth --project demo-jamat "node tests/tworker.js"
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { EMU, DB_HOST, PROJECT } = require('./emu');
const { startWorker, keyServer, POSTER } = require('./worker');

let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  -> ' + info));
}
const uuid = () => crypto.randomUUID();
const ROOT = path.join(__dirname, '..');
const NAME_RE = id => new RegExp('^posters/' + id + '/\\d{4}-\\d\\d-\\d\\d-[a-z0-9]{8}\\.jpg$');
const indiaDate = () => new Date(Date.now() + 330 * 6e4).toISOString().slice(0, 10);

(async () => {
  await EMU.reset();
  const CITY = uuid(), A = uuid(), P1 = uuid(), PEND = uuid(), t0 = Date.now() - 864e5;
  await EMU.owner('PUT', '/', {
    cities: { [CITY]: { name: 'Nanded', label: 'Nanded', location: { lat: 19.1383, lng: 77.321 }, order: 1, status: 'active', createdAt: t0, updatedAt: t0 } },
    masjid: { [A]: { name: 'Masjid A', city: CITY, order: 1, area: 'Area A', status: 'active', createdAt: t0, updatedAt: t0 } },
    programs: { [P1]: { title: 'Jalsa', city: CITY, masjid: A, date: '2026-12-30', status: 'scheduled', createdAt: t0, updatedAt: t0 } }
  });
  const phone = await EMU.signUp(), phone2 = await EMU.signUp(), phone3 = await EMU.signUp(), admin = await EMU.google('admin@example.com');
  await EMU.owner('PUT', '/admins/' + admin.uid, true);
  const keys = await keyServer();
  const workers = [];
  const start = async o => { const w = await startWorker(o); workers.push(w); return w; };
  try {
    const W = await start({ port: 8787, vars: { ID_KEYS: keys.url, APP_CHECK_KEYS: keys.url } });
    const call = async (method, p, who, o) => {
      o = o || {};
      const headers = Object.assign({}, o.headers);
      if (who) headers.authorization = 'Bearer ' + (typeof who === 'string' ? who : who.token);
      if (o.json !== undefined) { headers['content-type'] = 'application/json'; o.body = JSON.stringify(o.json); }
      const r = await fetch((o.base || W.url) + p, { method, headers, body: o.body, redirect: 'manual' });
      const buf = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || '';
      return { status: r.status, h: r.headers, buf, j: /json/.test(type) ? JSON.parse(buf.toString() || 'null') : null };
    };
    const up = (who, kind, id, body, headers, base) => call('POST', `/api/upload?kind=${kind}&for=${encodeURIComponent(id)}`, who,
      { body: body === undefined ? POSTER : body, headers: Object.assign({ 'content-type': 'image/jpeg' }, headers), base });

    // ---- 1. The site and the addresses ----
    let r = await call('GET', '/');
    check('the site is still served as it is', r.status === 200 && /text\/html/.test(r.h.get('content-type')) && /<title>/.test(r.buf.toString()), r.status);
    check('/admin opens the admin page', (await call('GET', '/admin')).status === 200);
    for (const p of ['/worker/index.js', '/wrangler.jsonc', '/.git/HEAD', '/README.md', '/tests/tworker.js', '/.assetsignore']) {
      check('not served: ' + p, (await call('GET', p)).status === 404);
    }
    r = await call('GET', '/api/nope');
    check('an unknown API address: 404 in JSON', r.status === 404 && r.j && r.j.error === 'not-found');
    r = await call('GET', '/api/upload');
    check('upload only takes POST (405, Allow: POST)', r.status === 405 && r.h.get('allow') === 'POST');
    r = await call('POST', '/posters/' + P1 + '/2026-12-20-abcdefgh.jpg');
    check('posters only take GET and HEAD', r.status === 405 && r.h.get('allow') === 'GET, HEAD');
    r = await call('GET', '/posters/' + P1 + '/2026-12-20-abcdefgh.jpg');
    check('a poster that is not there: 404, not kept by browsers', r.status === 404 && r.h.get('cache-control') === 'no-store');
    check('a poster address of another shape: 404', (await call('GET', '/posters/' + P1 + '/x.png')).status === 404 && (await call('GET', '/posters/a%20b.jpg')).status === 404);
    r = await call('GET', '/posters/halqa-zikr-e-ilahi-2026-12-17.jpg');
    check('an old poster address with no copy in storage: 404, not kept by browsers (the repository has no posters folder)', r.status === 404 && r.h.get('cache-control') === 'no-store');

    // ---- 2. Who is asking: Firebase's sign-in ----
    r = await up(null, 'poster', P1);
    check('an upload without signing in: 401', r.status === 401 && r.j.error === 'sign-in');
    check('...with a made-up token: 401', (await up('a.b.c', 'poster', P1)).status === 401 && (await up('nonsense', 'poster', P1)).status === 401);
    r = await up(phone, 'poster', P1);
    check('a phone\'s sign-in (the emulator\'s token, in the tests)', r.status === 200 && NAME_RE(P1).test(r.j.path), r.status + ' ' + r.buf.toString().slice(0, 120));
    const first = r.j && r.j.path;
    r = await up(keys.idToken('signed-user'), 'poster', P1);
    check('a token signed with Google\'s key (here: the test key)', r.status === 200, r.status);
    const signedPath = r.j && r.j.path;
    check('...signed with another key: 401', (await up(keys.idToken('signed-user', null, { wrongKey: true }), 'poster', P1)).status === 401);
    check('...for another Firebase project: 401', (await up(keys.idToken('signed-user', { aud: 'other-project' }), 'poster', P1)).status === 401);
    check('...from another issuer: 401', (await up(keys.idToken('signed-user', { iss: 'https://securetoken.google.com/other' }), 'poster', P1)).status === 401);
    check('...that has run out: 401', (await up(keys.idToken('signed-user', { exp: Math.floor(Date.now() / 1000) - 10 }), 'poster', P1)).status === 401);
    check('...issued in the future: 401', (await up(keys.idToken('signed-user', { iat: Math.floor(Date.now() / 1000) + 900 }), 'poster', P1)).status === 401);
    check('...without a user: 401', (await up(keys.idToken('', { sub: '' }), 'poster', P1)).status === 401);
    const hits = keys.srv.hits;
    check('...with an unknown key id: 401', (await up(keys.idToken('signed-user', null, { kid: 'nope' }), 'poster', P1)).status === 401 && (await up(keys.idToken('signed-user', null, { kid: 'nope2' }), 'poster', P1)).status === 401);
    check('unknown key ids do not make it fetch Google\'s keys again and again (at most once a minute)', keys.srv.hits - hits <= 1, keys.srv.hits - hits);
    check('...with alg HS256: 401', (await up(keys.idToken('signed-user', null, { alg: 'HS256' }), 'poster', P1)).status === 401);

    // ---- 3. Uploads ----
    check('kind is poster or proof only', (await up(phone, 'banner', P1)).status === 400);
    check('for: a row id only', (await up(phone, 'poster', 'x')).status === 400 && (await up(phone, 'poster', '../' + P1)).status === 400);
    check('only image/jpeg (415)', (await up(phone, 'poster', P1, POSTER, { 'content-type': 'image/png' })).status === 415);
    check('not a JPEG inside (415)', (await up(phone, 'poster', P1, crypto.randomBytes(5000))).status === 415);
    check('a cut-off JPEG (415)', (await up(phone, 'poster', P1, POSTER.subarray(0, POSTER.length - 200))).status === 415);
    check('more than 2 MB (413)', (await up(phone, 'poster', P1, Buffer.concat([POSTER.subarray(0, POSTER.length - 2), Buffer.alloc(2 * 1024 * 1024), Buffer.from([0xFF, 0xD9])]))).status === 413);
    const sof = (w, h) => Buffer.from([0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xFF, 0xD9]);
    check('wider than 5,000 pixels (413)', (await up(phone, 'poster', P1, sof(6000, 100))).status === 413);
    check('an image with no size (415)', (await up(phone, 'poster', P1, sof(0, 0))).status === 415);
    r = await up(phone, 'poster', P1);
    const second = r.j && r.j.path;
    check('a poster: kept in its programme\'s folder, named with India\'s date, size given back', r.status === 200 && NAME_RE(P1).test(second) && second.split('/')[2].startsWith(indiaDate()) &&
      r.j.width === 600 && r.j.height === 800 && second !== first, JSON.stringify(r.j));
    check('the answer is never kept by browsers', r.h.get('cache-control') === 'no-store' && /application\/json/.test(r.h.get('content-type')));
    r = await call('GET', '/' + first);
    check('anyone sees a poster: the same file, kept for a year (its name never changes)', r.status === 200 && r.h.get('content-type') === 'image/jpeg' && Buffer.compare(r.buf, POSTER) === 0 &&
      r.h.get('cache-control') === 'public, max-age=31536000, immutable' && r.h.get('x-content-type-options') === 'nosniff' && !!r.h.get('etag'));
    const etag = r.h.get('etag');
    r = await call('HEAD', '/' + first);
    check('HEAD: the headers only', r.status === 200 && r.buf.length === 0 && r.h.get('content-type') === 'image/jpeg');
    r = await call('GET', '/' + first, null, { headers: { 'if-none-match': etag } });
    check('asked again with its tag: 304', r.status === 304);
    const urdu = 'جلسہ سیرت النبی ﷺ'.repeat(8);
    r = await up(phone, 'proof', A, POSTER, { 'x-label': encodeURIComponent('Masjid A\n<b>'), 'x-sender': encodeURIComponent(urdu) });
    const proofPath = r.j && r.j.path;
    check('a proof photo: kept in its masjid\'s folder', r.status === 200 && new RegExp('^proofs/' + A + '/\\d{4}-\\d\\d-\\d\\d-[a-z0-9]{8}\\.jpg$').test(proofPath), r.status);
    r = await up(phone, 'poster', PEND, POSTER, { 'x-label': encodeURIComponent('Mehfil-e-Naat') });
    const pendingPath = r.j && r.j.path;
    check('a poster for a programme not approved yet (its folder already)', r.status === 200 && NAME_RE(PEND).test(pendingPath));
    const count = await EMU.owner('GET', '/uploadTries/' + phone.uid);
    check('each photo kept is counted for the phone (uploadTries); refused ones are not', count && count.count === 4, JSON.stringify(count));

    // ---- 4. 20 photos a day per phone ----
    let ok20 = true;
    for (let i = 1; i <= 20; i++) ok20 = ok20 && (await up(phone2, 'poster', P1, sof(10, 10))).status === 200;
    check('20 photos in a day', ok20);
    r = await up(phone2, 'poster', P1, sof(10, 10));
    check('...the 21st: 429', r.status === 429 && r.j.error === 'limit');
    check('another phone can still send', (await up(phone3, 'poster', P1, sof(10, 10))).status === 200);

    // ---- 5. Proof photos: only admins ----
    r = await call('GET', '/' + proofPath);
    check('a proof photo without signing in: 401', r.status === 401 && r.buf.length === 0);
    check('...for a phone (even the one that sent it): 403', (await call('GET', '/' + proofPath, phone)).status === 403);
    r = await call('GET', '/' + proofPath, admin);
    check('...for an admin: the photo, never kept by the browser', r.status === 200 && r.h.get('content-type') === 'image/jpeg' && Buffer.compare(r.buf, POSTER) === 0 && r.h.get('cache-control') === 'private, no-store');
    check('...HEAD for an admin', (await call('HEAD', '/' + proofPath, admin)).status === 200);
    check('...one that is not there: 404', (await call('GET', '/proofs/' + A + '/2026-12-20-zzzzzzzz.jpg', admin)).status === 404);

    // ---- 6. Deleting: posters their programme does not show; never proofs ----
    await EMU.owner('PUT', '/programs/' + P1 + '/posters', { p1: { path: first, width: 600, height: 800 } });
    const del = (who, paths, o) => call('POST', '/api/delete', who, o || { json: { paths } });
    r = await del(phone, [first, second, signedPath]);
    check('a poster the programme shows is kept; the others are deleted', r.status === 200 && r.j.kept.join() === first && r.j.deleted.sort().join() === [second, signedPath].sort().join(), JSON.stringify(r.j));
    check('...gone', (await call('GET', '/' + second)).status === 404 && (await call('GET', '/' + first)).status === 200);
    r = await del(phone, [pendingPath]);
    check('a poster of a programme that is not listed yet can be deleted (by the phone that sent it)', r.status === 200 && r.j.deleted.join() === pendingPath);
    r = await del(admin, [proofPath, first, 'posters/halqa-zikr-e-ilahi-2026-12-17.jpg']);
    check('proofs are never deleted, and an admin cannot delete a poster still shown or an old one either', r.status === 200 && r.j.deleted.length === 0 && r.j.kept.length === 3);
    check('...the proof is still there', (await call('GET', '/' + proofPath, admin)).status === 200);
    check('delete: without signing in 401', (await del(null, [first])).status === 401);
    check('delete: not JSON (400)', (await del(phone, null, { body: 'paths=' + first, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status === 400);
    check('delete: no list, an empty one or over 20 (400)', (await del(phone, null, { json: {} })).status === 400 && (await del(phone, [])).status === 400 && (await del(phone, Array(21).fill(first))).status === 400);
    check('delete: something that is not text (400)', (await del(phone, [5])).status === 400);

    // ---- 7. The list of files (admins) ----
    check('the list: not for phones (403)', (await call('GET', '/api/files?in=posters', phone)).status === 403);
    check('the list: posters or proofs only (400)', (await call('GET', '/api/files?in=moved', admin)).status === 400);
    r = await call('GET', '/api/files?in=posters', admin);
    const fp = r.j && r.j.files.find(f => f.path === first);
    check('the posters with their labels (size, pixels, upload time), without who uploaded them', r.status === 200 && !!fp && fp.w === 600 && fp.h === 800 && fp.s === POSTER.length && typeof fp.d === 'number' && !('u' in fp) &&
      !r.j.files.some(f => f.path === second), JSON.stringify(fp));
    r = await call('GET', '/api/files?in=proofs', admin);
    const pf = r.j && r.j.files.find(f => f.path === proofPath);
    check('the proofs, with the masjid\'s name and the sender (Urdu kept, cut to 80 letters, one line)', !!pf && pf.t === 'Masjid A <b>' && pf.by === Array.from(urdu).slice(0, 80).join(''), JSON.stringify(pf));

    // ---- 8. The database rules for the count not published yet: a clear answer, nothing kept ----
    const rulesUrl = 'http://' + DB_HOST + '/.settings/rules.json?ns=' + EMU.NS;
    const live = fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'), older = JSON.parse(live);
    delete older.rules.uploadTries;
    await fetch(rulesUrl, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(older) });
    r = await up(phone3, 'poster', P1);
    check('before the new database rules are published: 503 not-ready', r.status === 503 && r.j.error === 'not-ready', r.status);
    await fetch(rulesUrl, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: live });
    check('...and fine again once they are', (await up(phone3, 'poster', P1)).status === 200);

    // ---- 9. App Check switched on ("required") ----
    const W2 = await start({ port: 8788, vars: { ID_KEYS: keys.url, APP_CHECK_KEYS: keys.url, APP_CHECK: 'required' } });
    const pass2 = keys.appCheck();
    r = await up(phone, 'poster', P1, POSTER, {}, W2.url);
    check('App Check on: an upload without the pass is refused', r.status === 401 && r.j.error === 'app-check');
    check('...with the pass, fine', (await up(phone, 'poster', P1, POSTER, { 'x-firebase-appcheck': pass2 }, W2.url)).status === 200);
    check('...a pass for another project', (await up(phone, 'poster', P1, POSTER, { 'x-firebase-appcheck': keys.appCheck({ aud: ['projects/1'] }) }, W2.url)).status === 401);
    check('...a pass from another issuer', (await up(phone, 'poster', P1, POSTER, { 'x-firebase-appcheck': keys.appCheck({ iss: 'https://firebaseappcheck.googleapis.com/1' }) }, W2.url)).status === 401);
    check('...a pass that has run out', (await up(phone, 'poster', P1, POSTER, { 'x-firebase-appcheck': keys.appCheck({ exp: Math.floor(Date.now() / 1000) - 5 }) }, W2.url)).status === 401);
    check('...a pass signed with another key', (await up(phone, 'poster', P1, POSTER, { 'x-firebase-appcheck': keys.appCheck(null, { wrongKey: true }) }, W2.url)).status === 401);
    const proof2 = (await up(phone, 'proof', A, POSTER, { 'x-firebase-appcheck': pass2 }, W2.url)).j.path, poster2 = (await up(phone, 'poster', P1, POSTER, { 'x-firebase-appcheck': pass2 }, W2.url)).j.path;
    check('...an admin sees a proof only with the pass', (await call('GET', '/' + proof2, admin, { base: W2.url })).status === 403 &&
      (await call('GET', '/' + proof2, admin, { base: W2.url, headers: { 'x-firebase-appcheck': pass2 } })).status === 200);
    check('...posters are for everyone still', (await call('GET', '/' + poster2, null, { base: W2.url })).status === 200);

    // ---- 10. On the live site, never the emulator's unsigned tokens ----
    const W3 = await start({ port: 8789, vars: { AUTH_EMULATOR: null } });
    check('without AUTH_EMULATOR an unsigned token is refused', (await up(phone, 'poster', P1, POSTER, {}, W3.url)).status === 401);
    const W4 = await start({ port: 8790, vars: { FIREBASE_URL: 'https://db.example.invalid' } });
    check('AUTH_EMULATOR only counts with the database on this computer', (await up(phone, 'poster', P1, POSTER, {}, W4.url)).status === 401);
  } finally {
    for (const w of workers) await w.stop();
    await keys.close();
  }

  // ---- 11. An old poster's address (posters/<name>.jpg, from before they were moved into storage): sent to its copy ----
  const src = fs.readFileSync(path.join(ROOT, 'worker', 'index.js'), 'utf8');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const to = 'posters/' + P1 + '/2026-12-20-abcdefgh.jpg';
  const env = { FILES: { get: async k => (k === 'moved/posters/old-one.jpg' ? to : null) } };   // no ASSETS: old addresses never reach the site's files
  let r = await mod.default.fetch(new Request('https://jamatfinder.com/posters/old-one.jpg'), env);
  check('an old poster that was moved: sent to its new address (302, not kept)', r.status === 302 && r.headers.get('location') === '/' + to && r.headers.get('cache-control') === 'no-store');
  r = await mod.default.fetch(new Request('https://jamatfinder.com/posters/never-was.jpg'), env);
  check('an old poster that was never moved: 404', r.status === 404);

  // ---- 12. Emails to the admins (POST /api/notify { kind }): only right after the phone's own send to the admins, once ----
  const kv = new Map(), kvTtl = new Map(), mails = [];
  let refuse = 0;   // the next n emails fail, as Cloudflare would for an address that is not verified
  const FILES = { get: async k => (kv.has(k) ? kv.get(k) : null), put: async (k, v, o) => { kv.set(k, v); kvTtl.set(k, o && o.expirationTtl); }, delete: async k => { kv.delete(k); } };
  const EMAIL = { send: async m => { if (refuse > 0) { refuse--; const e = new Error('not verified'); e.code = 'E_RECIPIENT_PLAN_RESTRICTED'; throw e; } mails.push(m); return { messageId: 'm' + mails.length }; } };
  const mailEnv = { AUTH_EMULATOR: '1', FIREBASE_URL: 'http://' + DB_HOST, FIREBASE_NS: EMU.NS, FIREBASE_PROJECT_ID: PROJECT, APP_CHECK: 'optional', FILES, EMAIL,
    MAIL_FROM: 'notify@example.com', ADMIN_EMAILS: 'admin1@example.com, admin2@example.com; not-an-address, admin1@example.com' };
  const notify = (who, body, e, method) => mod.default.fetch(new Request('https://jamatfinder.com/api/notify', { method: method || 'POST',
    headers: Object.assign({ 'content-type': 'application/json' }, who ? { authorization: 'Bearer ' + who.token } : {}), body: method === 'GET' ? undefined : JSON.stringify(body) }), e || mailEnv);
  const sender = await EMU.signUp(), who = { name: 'Ahmed', phone: '9876543210', email: 'ahmed@example.com' }, NOW = { '.sv': 'timestamp' };
  // a request to remove a masjid, as the app sends it: the request, its history row (the same id) and the phone's count, in one save
  const sendRemoval = async n => { const rq = uuid(); return (await EMU.req('PATCH', '/', { ['requests/' + rq]: { type: 'removeMasjid', masjid: A, reason: 'Closed for good', submitter: who, createdAt: NOW },
    ['history/' + rq]: { at: NOW, by: sender.uid, role: 'public', action: 'submit', section: 'request', masjid: A, name: 'Masjid A', who, note: 'Asked to remove the masjid: Closed for good' },
    ['submitTries/' + sender.uid]: n === 1 ? { count: 1, since: NOW, last: NOW } : { count: n, since: (await EMU.owner('GET', '/submitTries/' + sender.uid)).since, last: NOW } }, sender)).ok; };
  r = await notify(null, { kind: 'removal' });
  check('notify: without signing in 401', r.status === 401);
  check('notify: only POST', (await notify(sender, null, null, 'GET')).status === 405);
  r = await notify(sender, { kind: 'party' });
  check('notify: an unknown kind is refused (400)', r.status === 400);
  r = await notify(sender, { kind: 'removal' });
  check('notify: a phone that has sent nothing: no email (409)', r.status === 409 && (await r.json()).error === 'nothing-sent' && mails.length === 0);
  check('...a real send to the admins (a request to remove a masjid, counted)', await sendRemoval(1));
  r = await notify(sender, { kind: 'removal' }, Object.assign({}, mailEnv, { ADMIN_EMAILS: '' }));
  check('notify: no admin addresses set up: 503, nothing sent', r.status === 503 && mails.length === 0);
  r = await notify(sender, { kind: 'removal' }, Object.assign({}, mailEnv, { EMAIL: undefined }));
  check('notify: no email binding: 503', r.status === 503);
  r = await notify(sender, { kind: 'removal' });
  const j12 = await r.json(), m0 = mails[0] || {};
  check('notify right after the send: one email to each admin address (the wrong one and the repeat left out)', r.status === 200 && j12.sent === 2 && mails.map(m => m.to).join() === 'admin1@example.com,admin2@example.com', JSON.stringify(j12));
  check('...from the site\'s address, named Jamat Finder; the subject says what waits', m0.from && m0.from.email === 'notify@example.com' && m0.from.name === 'Jamat Finder' &&
    m0.subject === 'Jamat Finder: A request to remove a masjid is waiting', JSON.stringify(m0.from) + ' ' + m0.subject);
  check('...the text links the admin page and names nobody (no sender name, phone or email, no reason)', /https:\/\/jamatfinder\.com\/admin\b/.test(m0.text) && /India time/.test(m0.text) &&
    !/Ahmed|9876543210|ahmed@example\.com|Closed for good/.test(m0.text) && !m0.html, m0.text);
  r = await notify(sender, { kind: 'removal' });
  check('notify again for the same send: no second email', r.status === 200 && (await r.json()).sent === 0 && mails.length === 2);
  check('...a second send is told about too', await sendRemoval(2) && (await (await notify(sender, { kind: 'removal' })).json()).sent === 2 && mails.length === 4);
  await EMU.owner('PATCH', '/submitTries/' + sender.uid, { last: Date.now() - 11 * 6e4 });
  r = await notify(sender, { kind: 'removal' });
  check('notify about a send older than 10 minutes: refused (409)', r.status === 409 && mails.length === 4);
  check('...another send', await sendRemoval(3));
  refuse = 2;
  r = await notify(sender, { kind: 'masjid' });
  check('the email fails for every admin: 502, and the send can be told about again', r.status === 502 && (await r.json()).code === 'E_RECIPIENT_PLAN_RESTRICTED' && mails.length === 4);
  r = await notify(sender, { kind: 'masjid' });
  check('...then it goes', r.status === 200 && (await r.json()).sent === 2 && mails[4].subject === 'Jamat Finder: A new masjid is waiting for approval');
  check('...a send is marked as told (in KV, for a day only)', kv.size === 3 && [...kv.keys()].every(k => /^notified\/[^/]+\/\d+$/.test(k) && k.startsWith('notified/' + sender.uid + '/') && kvTtl.get(k) === 86400), JSON.stringify([...kvTtl]));
  const other = await EMU.signUp();
  r = await notify(other, { kind: 'program' });
  check('another phone cannot use this phone\'s send (409)', r.status === 409 && mails.length === 6);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
