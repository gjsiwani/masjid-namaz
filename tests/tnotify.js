// Notifications, the Cloudflare side (worker/notify.js through worker/index.js): the settings the app asks for, a phone's
// topics, an admin's device, the admins' alert, and the every-minute job (jamat reminders, news of followed masajid, city news
// held at night, Islamic days, the evening before a special namaz, PIN holders' reminders), with Google's sign-in and FCM played
// by a test server. The database is Firebase's emulator with the real rules:
// npx firebase emulators:exec --only database,auth --project demo-jamat "node tests/tnotify.js"
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const { EMU, DB_HOST, PROJECT } = require('./emu');

let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  -> ' + (typeof info === 'string' ? info : JSON.stringify(info))));
}
const uuid = () => crypto.randomUUID();
const MIN = 60000, DAY = 86400000, IST = 330 * MIN;
// a moment in India's time: ist('2027-01-07', '19:15')
const ist = (ymd, hm) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10), +hm.slice(0, 2), +hm.slice(3, 5)) - IST;
const ymdOf = ms => new Date(ms + IST).toISOString().slice(0, 10);

// ---- Google, played by a test server: the sign-in (checks the service account's signed JWT) and FCM ----
function googleServer(pub) {
  const st = { tokens: 0, badJwt: [], subs: new Map(), sent: [], every: [], calls: [], refuse: 0, auth: [] };
  const srv = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const u = new URL(req.url, 'http://x'), out = (code, j) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j || {})); };
    st.calls.push(req.method + ' ' + u.pathname);
    if (u.pathname === '/token') {
      const q = new URLSearchParams(body), jwt = (q.get('assertion') || '').split('.');
      const head = JSON.parse(Buffer.from(jwt[0] || '', 'base64url').toString() || '{}'), claims = JSON.parse(Buffer.from(jwt[1] || '', 'base64url').toString() || '{}');
      const ok = q.get('grant_type') === 'urn:ietf:params:oauth:grant-type:jwt-bearer' && head.alg === 'RS256' &&
        crypto.verify('sha256', Buffer.from(jwt[0] + '.' + jwt[1]), pub, Buffer.from(jwt[2] || '', 'base64url')) &&
        claims.iss === 'jf-test@demo-jamat.iam.gserviceaccount.com' && claims.aud === 'https://oauth2.googleapis.com/token' && claims.exp - claims.iat === 3600 &&
        /firebase\.messaging/.test(claims.scope) && /firebase\.database/.test(claims.scope) && /userinfo\.email/.test(claims.scope) && Math.abs(claims.iat - Date.now() / 1000) < 60;
      if (!ok) { st.badJwt.push(claims); return out(400, { error: 'invalid_grant' }); }
      st.tokens++;
      return out(200, { access_token: 'owner', expires_in: 3599, token_type: 'Bearer' });   // "owner": the emulator's admin
    }
    st.auth.push(req.headers.authorization);
    if (req.headers.authorization !== 'Bearer owner') return out(401, { error: { status: 'UNAUTHENTICATED' } });
    if (st.refuse) return out(st.refuse, { error: { status: 'PERMISSION_DENIED' } });
    let m = /^\/v1\/projects\/demo-jamat\/registrations\/([^/]+)\/topicSubscriptions(?:\/([^/]+))?$/.exec(u.pathname);
    if (m) {
      const tk = decodeURIComponent(m[1]);
      if (tk.startsWith('unknown')) return out(404, { error: { status: 'NOT_FOUND' } });
      if (!st.subs.has(tk)) st.subs.set(tk, new Set());
      const set = st.subs.get(tk);
      if (req.method === 'GET') return out(200, set.size ? { topicSubscriptions: [...set].map(t => ({ topicName: t, createTime: '2026-12-23T10:00:00Z' })) } : {});
      if (req.method === 'POST' && !m[2]) { const t = u.searchParams.get('topicName'); if (set.has(t)) return out(409, { error: { status: 'ALREADY_EXISTS' } }); set.add(t); return out(200, { topicName: t }); }
      if (req.method === 'DELETE' && m[2]) { const t = decodeURIComponent(m[2]); if (!set.has(t)) return out(404, {}); set.delete(t); return out(200, {}); }
    }
    if (req.method === 'POST' && u.pathname === '/v1/projects/demo-jamat/messages:send') {
      const msg = JSON.parse(body).message;
      st.sent.push(msg); st.every.push(msg);
      return out(200, { name: 'projects/demo-jamat/messages/' + st.sent.length });
    }
    out(404, { error: 'not here' });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { st.url = 'http://127.0.0.1:' + srv.address().port; st.close = () => new Promise(x => srv.close(x)); r(st); }));
}

(async () => {
  await EMU.reset();
  const mod = await import(path.join(__dirname, '..', 'worker', 'index.js'));
  const N = await import(path.join(__dirname, '..', 'worker', 'notify.js'));
  const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const ACCOUNT = JSON.stringify({ type: 'service_account', project_id: PROJECT, client_email: 'jf-test@demo-jamat.iam.gserviceaccount.com',
    private_key: keys.privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const G = await googleServer(keys.publicKey);
  const kv = new Map(), FILES = { get: async (k, o) => (kv.has(k) ? (o && o.type === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); } };
  const VAPID = 'B' + 'x'.repeat(86);
  const env = { AUTH_EMULATOR: '1', FIREBASE_URL: 'http://' + DB_HOST, FIREBASE_NS: EMU.NS, FIREBASE_PROJECT_ID: PROJECT, APP_CHECK: 'optional', FILES,
    FIREBASE_SERVICE_ACCOUNT: ACCOUNT, FCM_VAPID_KEY: VAPID, GOOGLE_OAUTH_URL: G.url + '/token', FCM_URL: G.url };
  const plain = { AUTH_EMULATOR: '1', FIREBASE_URL: 'http://' + DB_HOST, FIREBASE_NS: EMU.NS, FIREBASE_PROJECT_ID: PROJECT, APP_CHECK: 'optional', FILES };
  const api = async (method, p, who, body, e) => {
    const r = await mod.default.fetch(new Request('https://jamatfinder.com' + p, { method, headers: Object.assign(body !== undefined ? { 'content-type': 'application/json' } : {},
      who ? { authorization: 'Bearer ' + who.token } : {}), body: body === undefined ? undefined : JSON.stringify(body) }), e || env);
    return { status: r.status, h: r.headers, j: await r.json().catch(() => null) };
  };
  const owner = (m, p, b) => EMU.owner(m, p, b);

  // ---- The data: Nanded (Masjid A, B and 60 more with the same Isha), a closed masjid, a city not shown yet ----
  const CITY = uuid(), CITY2 = uuid(), A = uuid(), Bm = uuid(), CLOSED = uuid(), HIDDEN = uuid(), SP = uuid(), t0 = Date.now() - 864e5;
  const loc = { lat: 19.1383, lng: 77.321 };
  const masjid = {
    [A]: { name: 'Masjid A', city: CITY, order: 1, area: 'Area A', status: 'active', location: { lat: 19.15, lng: 77.31 }, createdAt: t0, updatedAt: t0 },
    [Bm]: { name: 'Masjid B', city: CITY, order: 2, area: 'Area B', status: 'active', createdAt: t0, updatedAt: t0 },
    [CLOSED]: { name: 'Closed One', city: CITY, order: 3, area: 'Area C', status: 'closed', createdAt: t0, updatedAt: t0 },
    [HIDDEN]: { name: 'Hidden City Masjid', city: CITY2, order: 1, area: 'Area D', status: 'active', createdAt: t0, updatedAt: t0 }
  };
  const P = { fajr: { jamaats: { j1: '06:20' } }, zuhr: { jamaats: { j1: '13:30' } }, asr: { jamaats: { j1: '16:30' } }, isha: { jamaats: { j1: '19:30', j2: '21:00' } }, jumuah: { jamaats: { j1: '13:30', j2: '14:30' } } };
  const namaz = {
    [A]: { prayers: P, confirmedAt: t0, createdAt: t0, updatedAt: t0, special: { [SP]: { type: 'eidUlFitr', date: '2027-03-10', jamaats: { j1: '07:30', j2: '08:30' } } } },
    [Bm]: { prayers: { isha: { jamaats: { j1: '19:30' } }, maghrib: { jamaatAfterStart: 10 } }, confirmedAt: t0, createdAt: t0, updatedAt: t0 },
    [CLOSED]: { prayers: P, confirmedAt: t0, createdAt: t0, updatedAt: t0 },
    [HIDDEN]: { prayers: P, confirmedAt: t0, createdAt: t0, updatedAt: t0 }
  };
  const many = [];
  for (let i = 0; i < 60; i++) {
    const id = uuid(); many.push(id);
    masjid[id] = { name: 'Masjid ' + (i + 10), city: CITY, order: 10 + i, area: 'Area', status: 'active', createdAt: t0, updatedAt: t0 };
    namaz[id] = { prayers: { asr: { jamaats: { j1: '17:00' } } }, confirmedAt: t0, createdAt: t0, updatedAt: t0 };
  }
  await owner('PUT', '/', {
    cities: { [CITY]: { name: 'Nanded', label: 'Nanded', location: loc, order: 1, status: 'active', createdAt: t0, updatedAt: t0 },
      [CITY2]: { name: 'Later', label: 'Later', location: loc, order: 2, status: 'hidden', createdAt: t0, updatedAt: t0 } },
    masjid, namaz
  });
  const phone = await EMU.signUp(), admin = await EMU.google('admin@example.com');
  await owner('PUT', '/admins/' + admin.uid, true);

  // ---- 1. Settings for the app ----
  let r = await api('GET', '/api/notify/config', null, undefined, plain);
  check('config without the service account: off, no key; no sign-in needed; browsers may keep it 5 minutes',
    r.status === 200 && r.j.on === false && r.j.vapid === null && r.h.get('cache-control') === 'public, max-age=300', r);
  r = await api('GET', '/api/notify/config');
  check('config with it: on, with the Web Push key', r.status === 200 && r.j.on === true && r.j.vapid === VAPID, r.j);
  check('...a broken key or a Web Push key of the wrong shape is not used', (await api('GET', '/api/notify/config', null, undefined, Object.assign({}, env, { FIREBASE_SERVICE_ACCOUNT: '{"client_email":"x"}', FCM_VAPID_KEY: 'short' }))).j.on === false &&
    (await api('GET', '/api/notify/config', null, undefined, Object.assign({}, env, { FCM_VAPID_KEY: 'has spaces ' + 'x'.repeat(80) }))).j.vapid === null);
  check('...only GET', (await api('POST', '/api/notify/config', null, {})).status === 405);

  // ---- 2. A phone's topics ----
  const TK = 'fakeToken:APA91b' + 'x'.repeat(140), tid = crypto.createHash('sha256').update(TK).digest('base64url').slice(0, 22);
  const topicsOf = tk => [...(G.subs.get(tk) || [])].sort().join();
  const subsOf = async () => Object.keys((await owner('GET', '/notify/subs')) || {}).sort().join();
  r = await api('POST', '/api/notify/topics', null, { token: TK, topics: [] });
  check('topics: without signing in 401', r.status === 401);
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: ['m_' + A] }, plain);
  check('topics: not set up: 503', r.status === 503 && r.j.error === 'not-set-up');
  const bad = [{ topics: ['m_' + A] }, { token: 'short', topics: [] }, { token: TK + ' x', topics: [] }, { token: TK, topics: 'm_' + A }, { token: TK, topics: ['admins'] },
    { token: TK, topics: ['x_' + A] }, { token: TK, topics: ['j_' + A + '_isha_7'] }, { token: TK, topics: ['j_' + A + '_tahajjud_15'] }, { token: TK, topics: ['m_' + A, 'm_' + A] },
    { token: TK, topics: ['j_' + A + '_isha_15', 'j_' + A + '_isha_10'] }, { token: TK, topics: Array.from({ length: 201 }, (x, i) => 'm_' + uuid()) }, { token: TK, topics: ['m_a/b'] }];
  const badCodes = [];
  for (const b of bad) badCodes.push((await api('POST', '/api/notify/topics', phone, b)).status);
  check('topics: a missing or odd token, a topic not of ours (or the admins\'), two reminder times for one namaz, too many: 400', badCodes.every(c => c === 400), badCodes);
  r = await api('POST', '/api/notify/topics', phone, { token: 'unknown' + TK, topics: ['m_' + A] });
  check('topics: a token FCM does not know: 400 "token" (the app gets a new one)', r.status === 400 && r.j.error === 'token');
  const T1 = ['m_' + A, 'j_' + A + '_isha_15', 'c_' + CITY, 'idays'];
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: T1 });
  check('topics: a phone\'s first choices are subscribed in FCM', r.status === 200 && r.j.ok === true && r.j.more === false && topicsOf(TK) === [...T1].sort().join(), { r: r.j, fcm: topicsOf(TK) });
  let reg = await owner('GET', '/notify/subs');
  check('...and noted per topic under a hash of the token (the token itself is not stored)', Object.keys(reg).sort().join() === [...T1].sort().join() &&
    T1.every(t => reg[t][tid] === 1 && Object.keys(reg[t]).length === 1) && !JSON.stringify(reg).includes(TK), reg);
  G.subs.get(TK).add('admins');
  const T2 = ['m_' + A, 'j_' + A + '_isha_10', 'idays'];
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: T2 });
  check('topics: a change unsubscribes what was dropped and subscribes what is new; the admin page\'s topic stays',
    r.j.ok && topicsOf(TK) === [...T2, 'admins'].sort().join() && await subsOf() === [...T2].sort().join(), { fcm: topicsOf(TK), reg: await subsOf() });
  await owner('DELETE', '/notify/subs');
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: T2 });
  check('...the same choices again rebuild a lost record of who is on what (nothing changes in FCM)', r.j.ok && await subsOf() === [...T2].sort().join() && topicsOf(TK) === [...T2, 'admins'].sort().join());
  const big = many.slice(0, 40).map(id => 'm_' + id), calls0 = G.calls.length;
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: big });
  const firstCalls = G.calls.length - calls0;
  check('topics: 43 changes: the first 32 in one call (within Cloudflare\'s request limit), "more" for the rest', r.j.ok && r.j.more === true && firstCalls <= 40, { more: r.j.more, firstCalls });
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: big });
  check('...the next call finishes', r.j.ok && r.j.more === false && topicsOf(TK) === [...big, 'admins'].sort().join() && (await subsOf()) === [...big].sort().join());
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: [] });
  const moreToDo = r.j.more;
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: [] });
  check('topics: none (40 to take off: two calls): all gone (but the admins\')', moreToDo === true && r.j.ok && r.j.more === false && topicsOf(TK) === 'admins' && (await subsOf()) === '');
  G.refuse = 403;
  r = await api('POST', '/api/notify/topics', phone, { token: TK, topics: ['idays'] });
  check('topics: FCM refuses the service account (its role is missing): 503 "setup"', r.status === 503 && r.j.error === 'setup' && r.j.code === 403, r);
  G.refuse = 0;

  // ---- 3. An admin's device ----
  const ATK = 'adminToken:APA91b' + 'y'.repeat(140), atid = crypto.createHash('sha256').update(ATK).digest('base64url').slice(0, 22);
  r = await api('POST', '/api/notify/admin', phone, { token: ATK, on: true });
  check('admin alerts: a phone that is not an admin: 403', r.status === 403 && !G.subs.has(ATK));
  r = await api('POST', '/api/notify/admin', admin, { token: ATK, on: 'yes' });
  check('...on must be true or false', r.status === 400);
  r = await api('POST', '/api/notify/admin', admin, { token: ATK, on: true });
  check('admin alerts: an admin turns them on: the device is on "admins"', r.status === 200 && topicsOf(ATK) === 'admins' && (await owner('GET', '/notify/subs/admins/' + atid)) === 1);

  // ---- 4. The admins' alert, with their email ----
  const sender = await EMU.signUp(), NOW = { '.sv': 'timestamp' };
  const rq = uuid(), who = { name: 'X', phone: '9876543210' };   // a request to remove a masjid, as the app sends it (with its history row and the count)
  const sentOk = (await EMU.req('PATCH', '/', { ['requests/' + rq]: { type: 'removeMasjid', masjid: A, reason: 'Closed', submitter: who, createdAt: NOW },
    ['history/' + rq]: { at: NOW, by: sender.uid, role: 'public', action: 'submit', section: 'request', masjid: A, name: 'Masjid A', who, note: 'Asked to remove the masjid: Closed' },
    ['submitTries/' + sender.uid]: { count: 1, since: NOW, last: NOW } }, sender)).ok;
  check('(a phone sends something to the admins)', sentOk);
  G.sent.length = 0;
  r = await api('POST', '/api/notify', sender, { kind: 'removal' });
  check('a send to the admins (no email set up here): their devices get an alert saying only what kind it is', r.status === 200 && r.j.pushed === true && G.sent.length === 1 &&
    G.sent[0].topic === 'admins' && JSON.stringify(G.sent[0].data) === '{"k":"a","kind":"removal"}' && G.sent[0].webpush.headers.Urgency === 'high', { r: r.j, sent: G.sent });
  r = await api('POST', '/api/notify', sender, { kind: 'removal' });
  check('...once for each send', r.status === 200 && r.j.sent === 0 && G.sent.length === 1, r.j);
  r = await api('POST', '/api/notify/admin', admin, { token: ATK, on: false });
  check('admin alerts: turned off', r.status === 200 && topicsOf(ATK) === '' && (await owner('GET', '/notify/subs/admins')) === null);

  // ---- 5. The every-minute job ----
  const RTK = 'reminderPhone:APA91b' + 'z'.repeat(140);
  const want = ['j_' + A + '_isha_15', 'j_' + Bm + '_isha_15', 'j_' + A + '_maghrib_10', 'j_' + Bm + '_maghrib_10', 'j_' + A + '_zuhr_15', 'j_' + A + '_jumuah_15', 'j_' + A + '_special_15',
    'j_' + CLOSED + '_isha_15', 'j_' + HIDDEN + '_isha_15', 'm_' + A, 'e_' + A, 'c_' + CITY, 'idays', 'pin_' + A];
  r = await api('POST', '/api/notify/topics', phone, { token: RTK, topics: want });
  check('a phone on reminders and the other topics', r.j.ok && !r.j.more);
  const tick = async at => { G.sent.length = 0; const out = await N.tick(env, at); return { out, sent: G.sent.slice() }; };
  const byTopic = sent => Object.fromEntries(sent.map(m => [m.topic || m.condition, m]));
  const items = m => JSON.parse(m.data.i);
  const reset = async (at, extra) => { await owner('PUT', '/notify/state', Object.assign({ tick: at - MIN, hist: { at: Date.now(), keys: [] } }, extra)); };

  check('not set up: the job does nothing (no request at all)', (await N.tick(plain, Date.now())).skipped === 'not-set-up');
  // Thursday 7 January 2027
  let x = await tick(ist('2027-01-07', '19:14'));
  const st0 = await owner('GET', '/notify/state'), plan0 = await owner('GET', '/notify/plan');
  check('the first run: starts reading the History from now, builds the day\'s plan (active masajid of shown cities only)',
    st0.tick === ist('2027-01-07', '19:14') && st0.hist.at === ist('2027-01-07', '19:14') && st0.plan.day === '2027-01-07' && plan0.j.t1930 && plan0.j.t1930[A + '_isha'] &&
    !JSON.stringify(plan0).includes(CLOSED) && !JSON.stringify(plan0).includes(HIDDEN), { st0, keys: Object.keys(plan0.j || {}) });
  x = await tick(ist('2027-01-07', '19:15'));
  let t = byTopic(x.sent);
  const ia = t['j_' + A + '_isha_15'] && items(t['j_' + A + '_isha_15']);
  check('19:15: "Isha in 15 minutes" to each masjid\'s Isha topic (Isha at 7:30 PM), nothing to topics nobody is on',
    Object.keys(t).sort().join() === ['j_' + A + '_isha_15', 'j_' + Bm + '_isha_15'].sort().join(), Object.keys(t));
  check('...the message: the masjid, its name, the namaz, the time, the minutes, all its Isha jamats, its place, when',
    ia && ia.length === 1 && ia[0][0] === A && ia[0][1] === 'Masjid A' && ia[0][2] === 'isha' && ia[0][3] === '19:30' && ia[0][4] === 15 && ia[0][5] === '19:30,21:00' &&
    ia[0][6] === '19.15,77.31' && ia[0][7] === '' && ia[0][8] === String(ist('2027-01-07', '19:30')), ia);
  check('...it may wait 15 minutes at most, and goes at once (high urgency); data only, no text', t['j_' + A + '_isha_15'].webpush.headers.TTL === '900' &&
    t['j_' + A + '_isha_15'].webpush.headers.Urgency === 'high' && !t['j_' + A + '_isha_15'].notification && t['j_' + A + '_isha_15'].data.k === 'j');
  x = await tick(ist('2027-01-07', '19:15'));
  check('the same minute again: nothing sent twice', x.out.skipped === 'done' && x.sent.length === 0, x.out);
  const both = await Promise.all([N.tick(env, ist('2027-01-07', '19:16')), N.tick(env, ist('2027-01-07', '19:16'))]);
  check('two runs of one minute at the same time: only one goes on', both.filter(o => o.skipped === 'busy' || o.skipped === 'done').length === 1, both);

  // Maghrib: the city's Maghrib (from the sun) + 6 minutes, or the masjid's own gap (B: 10)
  const sun = N.namazTimes(2027, 1, 7, loc.lat, loc.lng).maghrib, hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  await reset(ist('2027-01-07', hhmm(sun + 6 - 10)));
  x = await tick(ist('2027-01-07', hhmm(sun + 6 - 10)));
  t = byTopic(x.sent);
  check('Maghrib: 10 minutes before the city\'s Maghrib + 6 (Masjid A, ' + hhmm(sun + 6) + ')', t['j_' + A + '_maghrib_10'] && items(t['j_' + A + '_maghrib_10'])[0][3] === hhmm(sun + 6) && !t['j_' + Bm + '_maghrib_10'], Object.keys(t));
  await reset(ist('2027-01-07', hhmm(sun + 10 - 10)));
  x = await tick(ist('2027-01-07', hhmm(sun + 10 - 10)));
  check('...and Masjid B, whose jamat is 10 minutes after the azan', byTopic(x.sent)['j_' + Bm + '_maghrib_10'] && items(byTopic(x.sent)['j_' + Bm + '_maghrib_10'])[0][3] === hhmm(sun + 10));

  // Friday 8 January 2027: Jumuah in place of Zuhr
  await reset(ist('2027-01-08', '13:15'));
  x = await tick(ist('2027-01-08', '13:15'));
  t = byTopic(x.sent);
  check('Friday 1:15 PM: Jumuah (1:30 PM, also 2:30 PM), not Zuhr', t['j_' + A + '_jumuah_15'] && !t['j_' + A + '_zuhr_15'] && items(t['j_' + A + '_jumuah_15'])[0][5] === '13:30,14:30', Object.keys(t));
  await reset(ist('2027-01-07', '13:15'));
  x = await tick(ist('2027-01-07', '13:15'));
  t = byTopic(x.sent);
  check('Thursday 1:15 PM: Zuhr, not Jumuah', t['j_' + A + '_zuhr_15'] && !t['j_' + A + '_jumuah_15'], Object.keys(t));

  // A missed minute is done late (up to 5 minutes), once
  await owner('PUT', '/notify/state/tick', ist('2027-01-07', '19:12'));
  x = await tick(ist('2027-01-07', '19:17'));
  t = byTopic(x.sent);
  check('runs missed between 7:13 and 7:16 PM: their reminders go at 7:17 (Isha at 7:30 was due at 7:15)', t['j_' + A + '_isha_15'] && t['j_' + Bm + '_isha_15'] && x.sent.length === 2, Object.keys(t));

  // A special namaz (Eid ul Fitr, 10 March 2027, 7:30 AM and 8:30 AM)
  await reset(ist('2027-03-10', '07:15'));
  x = await tick(ist('2027-03-10', '07:15'));
  t = byTopic(x.sent);
  check('special namaz: 15 minutes before the Eid namaz (with its name)', t['j_' + A + '_special_15'] && items(t['j_' + A + '_special_15'])[0][7] === 'eidUlFitr' && items(t['j_' + A + '_special_15'])[0][5] === '07:30,08:30', Object.keys(t));
  await reset(ist('2027-03-09', '21:00'));
  x = await tick(ist('2027-03-09', '21:00'));
  t = byTopic(x.sent);
  const eve = t['e_' + A];
  check('the evening before (9 PM): "tomorrow" to the masjid\'s special-namaz topic, with every special namaz of tomorrow',
    eve && eve.data.k === 'e' && eve.data.m === A && eve.data.mn === 'Masjid A' && eve.data.d === '2027-03-10' && eve.data.i === JSON.stringify([['eidUlFitr', '', '07:30,08:30']]), eve);
  x = await tick(ist('2027-03-09', '21:01'));
  check('...once', !byTopic(x.sent)['e_' + A]);

  // Islamic days: find the dates by the same calendar
  const find = (k, from) => { for (let d = Date.UTC(2027, 0, 1); d < Date.UTC(2028, 0, 1); d += DAY) { const y = new Date(d); const h = N.hijriOf(y.getUTCFullYear(), y.getUTCMonth() + 1, y.getUTCDate()); const o = N.OCCASIONS.find(o => o.k === k); if (h && h.m === o.m && h.d === o.d && d >= from) return new Date(d).toISOString().slice(0, 10); } };
  const fitr = find('oEidFitr', 0), barat = find('oBarat', 0), dayBefore = ymd => new Date(Date.parse(ymd) - DAY).toISOString().slice(0, 10);
  await reset(ist(dayBefore(fitr), '20:00'));
  x = await tick(ist(dayBefore(fitr), '20:00'));
  t = byTopic(x.sent);
  check('Islamic days: 8 PM the day before Eid ul Fitr (' + fitr + '): "tomorrow"', t.idays && t.idays.data.k === 'i' && t.idays.data.o === 'oEidFitr' && t.idays.data.w === 'd' && /^1-10-14\d\d$/.test(t.idays.data.h), t.idays);
  x = await tick(ist(dayBefore(fitr), '20:01'));
  check('...once', !byTopic(x.sent).idays);
  await reset(ist(barat, '10:00'));
  x = await tick(ist(barat, '10:00'));
  t = byTopic(x.sent);
  check('a night (Shab-e-Barat, ' + barat + '): at 10 AM on its day, "tonight"', t.idays && t.idays.data.o === 'oBarat' && t.idays.data.w === 'n', t.idays);
  await reset(ist(barat, '09:59'));
  x = await tick(ist(barat, '09:59'));
  check('...not before 10 AM', !byTopic(x.sent).idays);

  // The PIN holder: times not confirmed for 30 days
  const conf = ist('2027-01-07', '12:00') - 31 * DAY;
  await owner('PUT', '/namaz/' + A + '/confirmedAt', conf);
  await reset(ist('2027-01-07', '10:30'));
  x = await tick(ist('2027-01-07', '10:30'));
  t = byTopic(x.sent);
  check('PIN holder: at 10:30 AM when the times are 30 days old: "please confirm", with the days', t['pin_' + A] && t['pin_' + A].data.k === 'pin' && t['pin_' + A].data.d === '30' && t['pin_' + A].data.mn === 'Masjid A', t['pin_' + A]);
  await owner('PATCH', '/notify/state', { tick: ist('2027-01-08', '10:29'), hist: { at: Date.now(), keys: [] } });
  x = await tick(ist('2027-01-08', '10:30'));
  check('...not again the next day', !byTopic(x.sent)['pin_' + A]);
  await owner('PATCH', '/notify/state', { tick: ist('2027-01-14', '10:29') });
  x = await tick(ist('2027-01-14', '10:30'));
  check('...again a week later', !!byTopic(x.sent)['pin_' + A]);
  await owner('PUT', '/namaz/' + A + '/confirmedAt', ist('2027-01-15', '09:00'));
  await owner('PATCH', '/notify/state', { tick: ist('2027-01-21', '10:29'), plan: null });
  x = await tick(ist('2027-01-21', '10:30'));
  check('...not after the times are confirmed', !byTopic(x.sent)['pin_' + A]);

  // News from the History (rows as the app and the admin page write them)
  const hist = async row => {   // one History row (a few ms apart, so they keep their order)
    const id = uuid(); await owner('PUT', '/history/' + id, Object.assign({ at: NOW, by: 'x', role: 'pin', name: 'Masjid A' }, row));
    await new Promise(res => setTimeout(res, 5)); return id;
  };
  const nowMin = Math.floor(Date.now() / MIN) * MIN, before = Date.now() - 1000;
  await owner('PUT', '/notify/state', { tick: nowMin - MIN, hist: { at: before, keys: [] } });
  await owner('PUT', '/namaz/' + A + '/prayers/isha', { jamaats: { j1: '20:00', j2: '21:00' } });   // the save itself, with its row
  await hist({ action: 'update', section: 'times', masjid: A, changes: { prayers: { b: JSON.stringify(P), a: JSON.stringify(Object.assign({}, P, { isha: { jamaats: { j1: '20:00', j2: '21:00' } } })) } } });
  await hist({ action: 'update', section: 'times', masjid: A, changes: { special: { a: JSON.stringify({ [SP]: { type: 'eidUlFitr', date: '2027-03-10', jamaats: { j1: '07:30', j2: '08:30' } }, 'abcdefgh-new1': { type: 'taraweeh', date: '2027-02-08', until: '2027-03-09', jamaats: { j1: '20:30' } } }),
    b: JSON.stringify({ [SP]: { type: 'eidUlFitr', date: '2027-03-10', jamaats: { j1: '07:30', j2: '08:30' } } }) } } });
  await hist({ action: 'update', section: 'times', masjid: A, note: 'Confirmed that the times are still right (nothing changed).' });
  const PR = uuid();
  await owner('PUT', '/programs/' + PR, { title: 'Jalsa', city: CITY, masjid: A, date: ymdOf(Date.now() + 5 * DAY), startTime: '20:00', status: 'scheduled', createdAt: Date.now(), updatedAt: Date.now() });
  await hist({ action: 'create', section: 'programme', masjid: A, program: PR, name: 'Jalsa', isNew: true });
  const NEWM = uuid();
  await owner('PUT', '/masjid/' + NEWM, { name: 'Masjid New', city: CITY, order: 99, area: 'New Area', status: 'active', createdAt: Date.now(), updatedAt: Date.now() });
  await hist({ action: 'approve', section: 'masjid', masjid: NEWM, name: 'Masjid New', isNew: true, role: 'admin' });
  await hist({ action: 'submit', section: 'request', masjid: A, role: 'public', note: 'Asked to remove the masjid' });
  const noon = ist(ymdOf(nowMin), '12:00');   // daytime in India, any date: the job reads the History by its own place in it
  await owner('PATCH', '/notify/state', { tick: noon - MIN });
  x = await tick(noon);
  t = byTopic(x.sent);
  const u = t['m_' + A] && items(t['m_' + A]);
  check('a followed masjid\'s news, in one message: Isha moved from 7:30 to 8:00 PM, Taraweeh added, a new programme; nothing for a mere "still right"',
    u && t['m_' + A].data.k === 'u' && t['m_' + A].data.mn === 'Masjid A' && JSON.stringify(u) === JSON.stringify([['t', 'isha', '19:30,21:00', '20:00,21:00'],
      ['s', 'add', 'taraweeh', '', '2027-02-08', '2027-03-09', '20:30'], ['p', 'new', PR, 'Jalsa', ymdOf(Date.now() + 5 * DAY), '20:00']]), u);
  const cn = t['c_' + CITY] && items(t['c_' + CITY]);
  check('city news in the day: the new masjid and the new programme, in one message', cn && t['c_' + CITY].data.cn === 'Nanded' &&
    JSON.stringify(cn) === JSON.stringify([['p', PR, 'Jalsa', ymdOf(Date.now() + 5 * DAY)], ['m', NEWM, 'Masjid New']]), cn);
  check('...nothing about the request to the admins; the plan was built again for the new Isha time',
    x.sent.length === 2 && (await owner('GET', '/notify/plan/j/t2000/' + A + '_isha')) !== null, x.sent.map(m => m.topic));
  await hist({ action: 'update', section: 'programme', masjid: A, program: PR, name: 'Jalsa', changes: { status: { b: '"scheduled"', a: '"cancelled"' } } });
  await owner('PATCH', '/programs/' + PR, { status: 'cancelled' });
  const night = ist(ymdOf(nowMin), '23:00');
  await owner('PATCH', '/notify/state', { tick: night - MIN });
  const P2 = uuid();
  await owner('PUT', '/programs/' + P2, { title: 'Dars', city: CITY, venue: { name: 'Hall' }, date: ymdOf(Date.now() + 9 * DAY), status: 'scheduled', createdAt: Date.now(), updatedAt: Date.now() });
  await hist({ action: 'approve', section: 'programme', program: P2, name: 'Dars', isNew: true, role: 'admin' });
  x = await tick(night);
  t = byTopic(x.sent);
  check('at 11 PM: the followed masjid\'s news still goes at once (programme cancelled); city news waits for the morning',
    t['m_' + A] && JSON.stringify(items(t['m_' + A])) === JSON.stringify([['p', 'cancelled', PR, 'Jalsa', ymdOf(Date.now() + 5 * DAY), '20:00']]) && !t['c_' + CITY] &&
    JSON.stringify((await owner('GET', '/notify/state/queue/' + CITY)).i) === JSON.stringify([['p', P2, 'Dars', ymdOf(Date.now() + 9 * DAY)]]), x.sent.map(m => m.topic));
  const seven = ist(ymdOf(nowMin + DAY), '07:00');
  await owner('PATCH', '/notify/state', { tick: seven - 2 * MIN });
  x = await tick(seven - MIN);
  check('...still waiting at 6:59 AM', !byTopic(x.sent)['c_' + CITY]);
  x = await tick(seven);
  t = byTopic(x.sent);
  check('...sent at 7 AM, and the queue is empty', t['c_' + CITY] && JSON.stringify(items(t['c_' + CITY])) === JSON.stringify([['p', P2, 'Dars', ymdOf(Date.now() + 9 * DAY)]]) &&
    !(await owner('GET', '/notify/state/queue')), t['c_' + CITY]);

  // Old news (the job was stopped for hours, then runs again): not sent, but the plan still follows it
  await owner('DELETE', '/history');   /* only the old row */
  await owner('PUT', '/notify/state', { tick: noon - MIN, hist: { at: Date.now() - 4 * 3600000, keys: [] }, plan: { day: ymdOf(noon), v: 1, built: noon - MIN } });   /* today's plan, fresh */
  await owner('PUT', '/history/' + uuid(), { at: Date.now() - 3 * 3600000, by: 'x', role: 'pin', action: 'update', section: 'times', masjid: A, name: 'Masjid A',
    changes: { prayers: { b: JSON.stringify(P), a: JSON.stringify(Object.assign({}, P, { asr: { jamaats: { j1: '16:45' } } })) } } });
  x = await tick(noon);
  check('a History row 3 hours old (the job was stopped): no alert about it, the plan is built again all the same', !byTopic(x.sent)['m_' + A] && (await owner('GET', '/notify/state/plan/built')) === noon, x.sent.map(m => m.topic));

  // A burst (8 programmes added at once): 6 History rows a run, the rest the next minute, none lost
  await owner('DELETE', '/history');
  await owner('PUT', '/notify/state', { tick: noon + 9 * MIN, hist: { at: Date.now() - 1000, keys: [] }, plan: { day: ymdOf(noon), v: 1, built: noon } });
  const burst = [];
  for (let i = 0; i < 8; i++) {
    const id = uuid(); burst.push(id);
    await owner('PUT', '/programs/' + id, { title: 'Dars ' + i, city: CITY, masjid: A, date: ymdOf(Date.now() + 3 * DAY), status: 'scheduled', createdAt: Date.now(), updatedAt: Date.now() });
    await hist({ action: 'create', section: 'programme', masjid: A, program: id, name: 'Dars ' + i, isNew: true });
  }
  const b1 = byTopic((await tick(noon + 10 * MIN)).sent), b2 = byTopic((await tick(noon + 11 * MIN)).sent), b3 = await tick(noon + 12 * MIN);
  const names = m => m ? items(m).map(x => x[3]) : [];
  check('8 programmes added at once: 6 in one minute\'s message, the other 2 the next minute, none twice',
    JSON.stringify(names(b1['m_' + A])) === JSON.stringify(['Dars 0', 'Dars 1', 'Dars 2', 'Dars 3', 'Dars 4', 'Dars 5']) && JSON.stringify(names(b2['m_' + A])) === JSON.stringify(['Dars 6', 'Dars 7']) &&
    !b3.sent.some(m => m.topic === 'm_' + A), { b1: names(b1['m_' + A]), b2: names(b2['m_' + A]) });

  // Many reminders in one minute: up to 5 topics in one message, so the run stays within Cloudflare's limit
  const MTK = 'manyPhone:APA91b' + 'w'.repeat(140);
  const manyTopics = many.map(id => 'j_' + id + '_asr_30');
  r = await api('POST', '/api/notify/topics', phone, { token: MTK, topics: manyTopics });
  if (r.j.more) r = await api('POST', '/api/notify/topics', phone, { token: MTK, topics: manyTopics });
  await reset(ist('2027-01-07', '16:30'), { plan: null });
  x = await tick(ist('2027-01-07', '16:30'));
  const cover = new Set(x.sent.flatMap(m => (m.data.tp || m.topic || '').split(',')));
  check('60 reminders due at once (Asr at 5 PM): sent in messages of up to 5 topics, each listing its topics, all covered, within the request limit',
    x.sent.length === 12 && x.sent.every(m => m.condition && m.data.tp.split(',').length === 5 && items(m).length === 5 && m.condition === m.data.tp.split(',').map(t => "'" + t + "' in topics").join(' || ')) &&
    manyTopics.every(t => cover.has(t)) && x.out.used <= 46, { n: x.sent.length, used: x.out.used });

  // Google's sign-in
  check('Google sign-in: the service account\'s JWT is signed right (checked by the test server), and its token is kept (in KV too)',
    G.badJwt.length === 0 && G.tokens === 1 && /"token":"owner"/.test(kv.get('notify/google-token') || ''), { bad: G.badJwt, tokens: G.tokens });
  check('every call to FCM carried that token', G.auth.length > 0 && G.auth.every(a => a === 'Bearer owner'));

  // The same values and the same Maghrib as the app
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const val = re => (re.exec(html) || [])[1];
  check('MAGHRIB_GAP and HIJRI_ADJUST as in index.html', String(N.MAGHRIB_GAP) === val(/var MAGHRIB_GAP = (-?\d+);/) && String(N.HIJRI_ADJUST) === val(/var HIJRI_ADJUST = (-?\d+);/));
  const occ = html.slice(html.indexOf('var OCCASIONS = ['), html.indexOf('];', html.indexOf('var OCCASIONS = [')) + 2);
  check('the Islamic days as in index.html (OCCASIONS)', JSON.stringify(vm.runInNewContext(occ.replace('var OCCASIONS = ', '(') .replace(/;$/, ')'))) === JSON.stringify(N.OCCASIONS));
  const sunSrc = html.slice(html.indexOf('  var D2R = Math.PI / 180;'), html.indexOf('  function cityTimes('));
  const app = vm.runInNewContext(sunSrc + '; ({ namazTimes })', { WAQT: ['fajr', 'sunrise', 'zuhr', 'asr', 'maghrib', 'isha'] });
  const diff = [];
  for (const [lat, lng] of [[19.1383, 77.321], [19.19, 73.02], [19.6967, 72.7699]]) for (let d = Date.UTC(2027, 0, 1); d < Date.UTC(2028, 0, 1); d += 7 * DAY) {
    const y = new Date(d), a1 = JSON.stringify(app.namazTimes(y.getUTCFullYear(), y.getUTCMonth() + 1, y.getUTCDate(), lat, lng)), a2 = JSON.stringify(N.namazTimes(y.getUTCFullYear(), y.getUTCMonth() + 1, y.getUTCDate(), lat, lng));
    if (a1 !== a2) diff.push(y.toISOString().slice(0, 10));
  }
  check('the prayer times (Maghrib among them) as the app works them out, every week of 2027 in all three cities', diff.length === 0, diff.slice(0, 5));

  // In Cloudflare's own runtime (wrangler dev, as deployed): the minute trigger runs the job
  const { startWorker } = require('./worker');
  const W = await startWorker({ port: 8788, vars: { FIREBASE_SERVICE_ACCOUNT: ACCOUNT, GOOGLE_OAUTH_URL: G.url + '/token', FCM_URL: G.url } });
  try {
    await reset(ist('2027-01-07', '19:15'), { plan: null });
    G.sent.length = 0;
    const rr = await fetch(W.url + '/cdn-cgi/handler/scheduled?cron=' + encodeURIComponent('* * * * *') + '&time=' + ist('2027-01-07', '19:15'));
    for (let i = 0; i < 60 && !G.sent.length; i++) await new Promise(res => setTimeout(res, 250));
    const cf = await fetch(W.url + '/api/notify/config').then(x => x.json());
    check('in Cloudflare\'s runtime: the minute trigger sends the due reminder (Masjid B, Isha at 7:30 PM), and the app sees notifications on',
      rr.ok && G.sent.length === 1 && G.sent[0].topic === 'j_' + Bm + '_isha_15' && cf.on === true && (await owner('GET', '/notify/state/tick')) === ist('2027-01-07', '19:15'), { status: rr.status, sent: G.sent.map(m => m.topic), cf, log: W.log().slice(-400) });
  } finally { await W.stop(); }
  check('every kind of alert goes as urgent, so a sleeping phone shows it at once (it holds a "normal" one back)',
    [...new Set(G.every.map(m => m.data.k))].sort().join() === 'a,c,e,i,j,pin,u' && G.every.every(m => m.webpush.headers.Urgency === 'high' && Number(m.webpush.headers.TTL) >= 60),
    G.every.filter(m => m.webpush.headers.Urgency !== 'high').map(m => m.data.k));

  await G.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
