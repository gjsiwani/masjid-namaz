/* Notifications for Jamat Finder, sent with Firebase Cloud Messaging (FCM). Called from worker/index.js.

   Nothing here runs until the secret FIREBASE_SERVICE_ACCOUNT holds the JSON key of the Firebase project's service account
   (Firebase console: Project settings, Service accounts, "Generate new private key"). That account must also have the role
   "Firebase Cloud Messaging API Admin" (Google Cloud console, IAM), which lets it subscribe phones to topics.
   The optional secret FCM_VAPID_KEY is the Web Push public key (Firebase console: Project settings, Cloud Messaging, Web Push
   certificates); without it the Firebase script in the browser uses its own built-in key.

   Each phone chooses what it wants in Settings, and is subscribed to FCM "topics" (one FCM message reaches every phone on a topic):
     m_<masjid>                     a followed masjid's news: jamat times changed, special namaz added or changed, its programmes
     e_<masjid>                     the evening before that masjid's special namaz (Eid, the first Taraweeh ...), at 9 PM
     j_<masjid>_<namaz>_<minutes>   "jamat in 15 minutes": namaz is fajr, zuhr, asr, maghrib, isha, jumuah or special
     c_<city>                       new masajid and new programmes in a city
     idays                          Islamic days ("Shab-e-Barat is tonight", "Eid ul Fitr is tomorrow")
     pin_<masjid>                   the masjid's PIN holder: "please confirm the times" when they are 30 days old, then weekly
     admins                         the admin page, on devices where an admin turned it on: something waits for approval
   Messages carry data only (no text): the service worker (sw.js) writes the alert in the phone's own language.

   The every-minute job (wrangler.jsonc "triggers") reads new History rows (every change writes one, see database.rules.json),
   works out today's jamat times (the "plan": the masjid's saved times, Maghrib from the sun as in index.html, Jumuah on
   Fridays in place of Zuhr, today's special namaz) and sends what is due. City news and Islamic days wait for the morning
   between 10 PM and 7 AM (India time); jamat reminders always go on time.

   Its own records, which only this code can read or write (the database rules give the apps no access to them):
     notify/state   the minute last done, how far the History was read, what was sent today, city news held for the morning
     notify/plan    today's jamat times by minute (j/t0915 ...), tomorrow's special namaz, each masjid's last confirmed times
     notify/subs    which topics have phones (<topic>/<phone's key>: 1), so nothing is sent to an empty topic */

export const LEADS = [5, 10, 15, 20, 30, 45, 60];   // minutes before a jamat a reminder can come
export const NAMAZ = ['fajr', 'zuhr', 'asr', 'maghrib', 'isha', 'jumuah', 'special'];
const ID = '[A-Za-z0-9-]{8,40}';   // a row's key, as in the database rules
export const TOPIC_RE = new RegExp('^(?:(?:m|e|c|pin)_' + ID + '|j_' + ID + '_(?:' + NAMAZ.join('|') + ')_(?:' + LEADS.join('|') + ')|idays)$');
const TOKEN_RE = /^[A-Za-z0-9:_-]{20,1024}$/;   // an FCM registration token
const MAX_TOPICS = 200;            // one phone (FCM allows 2,000)
const OPS_A_CALL = 32;             // topic changes in one call (one request each): Cloudflare's free plan allows 50 requests a run
const RUN_BUDGET = 46;             // requests the every-minute job may make (the same limit, with room to spare)
const MIN = 60000, DAY = 86400000, IST = 330 * MIN;
const QUIET_FROM = 22 * 60, QUIET_TO = 7 * 60;   // 10 PM to 7 AM: city news and Islamic days wait
const AT = { iTonight: 10 * 60, pin: 10 * 60 + 30, iTomorrow: 20 * 60, eve: 21 * 60 };   // when the day's alerts go (minutes after midnight)
const PLAN_V = 1;                  // the plan's shape; a new number makes every phone's plan be built again
const PLAN_AGE = 6 * 3600000;      // the plan is built again at least this often (changes made outside the apps)
const STALE = 30 * DAY, PIN_AGAIN = 7 * DAY;   // "please confirm" after 30 days, again every 7 days
const OLD_NEWS = 2 * 3600000;      // a History row older than this (the job was stopped for a while) only updates the plan
const ROWS_A_RUN = 6;              // History rows read in one run (each may need two reads); more wait for the next minute

// The same as index.html (a test compares them): Maghrib's jamat after the azan when a masjid did not give its own, the Islamic
// date's adjustment, and the Islamic days. A night (Meraj, Barat, Qadr) is told on its day: it begins at that day's Maghrib.
export const MAGHRIB_GAP = 6;
export const HIJRI_ADJUST = -1;
export const OCCASIONS = [
  { m: 1, d: 1, k: 'oNewYear' }, { m: 1, d: 10, k: 'oAshura' }, { m: 3, d: 12, k: 'oMilad' }, { m: 7, d: 26, k: 'oMeraj' }, { m: 8, d: 14, k: 'oBarat' },
  { m: 9, d: 1, k: 'oRamzan' }, { m: 9, d: 26, k: 'oQadr' }, { m: 10, d: 1, k: 'oEidFitr' }, { m: 12, d: 9, k: 'oArafah' }, { m: 12, d: 10, k: 'oEidAdha' }
];
const NIGHTS = ['oMeraj', 'oBarat', 'oQadr'];

const OAUTH_URL = 'https://oauth2.googleapis.com/token', FCM_URL = 'https://fcm.googleapis.com';
const SCOPES = ['cloud-platform', 'firebase.database', 'firebase.messaging', 'userinfo.email'].map(function (s) { return 'https://www.googleapis.com/auth/' + s; }).join(' ');

/* ---- Set up or not ---- */
let acct, acctSrc;
function account(env) {   // the service account's key, or null
  if (acctSrc !== env.FIREBASE_SERVICE_ACCOUNT || acct === undefined) {
    acctSrc = env.FIREBASE_SERVICE_ACCOUNT;
    try {
      const a = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || 'null');
      acct = a && typeof a.client_email === 'string' && typeof a.private_key === 'string' && /-----BEGIN PRIVATE KEY-----/.test(a.private_key) ? a : null;
    } catch (e) {
      acct = null;
    }
  }
  return acct;
}
export function notifyReady(env) { return !!account(env) && !!env.FIREBASE_PROJECT_ID && !!env.FIREBASE_URL; }
export function notifyConfig(env) {   // GET /api/notify/config: may the app offer notifications, and the Web Push key
  const v = String(env.FCM_VAPID_KEY || '').trim();
  return { on: notifyReady(env), vapid: /^[A-Za-z0-9_-]{80,100}$/.test(v) ? v : null };
}
// Tests only (never in wrangler.jsonc): with the database on this computer (see local() in index.js), GOOGLE_OAUTH_URL and
// FCM_URL point Google's sign-in and FCM to a test server.
function local(env) { return env.AUTH_EMULATOR === '1' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.FIREBASE_URL || ''); }
function oauthUrl(env) { return (local(env) && env.GOOGLE_OAUTH_URL) || OAUTH_URL; }
function fcmUrl(env) { return (local(env) && env.FCM_URL) || FCM_URL; }

/* ---- Requests, counted: a run may make only so many (see RUN_BUDGET) ---- */
function budget(max) { return { used: 0, max: max || RUN_BUDGET }; }
async function call(B, url, init) {
  if (B.used >= B.max) throw new Error('request budget used up');
  B.used++;
  return fetch(url, init);
}

/* ---- Google sign-in as the service account (OAuth 2.0 for server to server), kept until 5 minutes before it ends ---- */
let gtok = null;
function pemBytes(pem) {
  const b64 = pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''), bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64u(bytes) {
  let s = '';
  bytes.forEach(function (x) { s += String.fromCharCode(x); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function googleToken(env, B) {
  const a = account(env), now = Date.now();
  if (gtok && gtok.who === a.client_email && gtok.exp - now > 5 * MIN) return gtok.token;
  const kept = env.FILES ? await env.FILES.get('notify/google-token', { type: 'json' }).catch(function () { return null; }) : null;
  if (kept && kept.who === a.client_email && kept.exp - now > 5 * MIN) { gtok = kept; return kept.token; }
  const enc = new TextEncoder(), iat = Math.floor(now / 1000);
  const head = b64u(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))) + '.' +
    b64u(enc.encode(JSON.stringify({ iss: a.client_email, scope: SCOPES, aud: OAUTH_URL, iat: iat, exp: iat + 3600 })));
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(a.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head)));
  const r = await call(B, oauthUrl(env), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + b64u(sig) });
  const j = await r.json().catch(function () { return null; });
  if (!r.ok || !j || typeof j.access_token !== 'string') throw new Error('Google sign-in ' + r.status + ' ' + ((j && j.error) || ''));
  gtok = { token: j.access_token, exp: now + Math.min(+j.expires_in || 3600, 3600) * 1000, who: a.client_email };
  if (env.FILES) await env.FILES.put('notify/google-token', JSON.stringify(gtok), { expirationTtl: Math.max(60, Math.floor((gtok.exp - now) / 1000) - 300) }).catch(function () {});
  return gtok.token;
}

/* ---- The database as the service account (the rules do not apply to it). o: { body, query, etag (ask for it), ifMatch } ---- */
async function adb(env, B, method, path, o) {
  o = o || {};
  const q = new URLSearchParams(o.query || {});
  if (env.FIREBASE_NS) q.set('ns', env.FIREBASE_NS);   // the emulator, in tests
  const headers = { authorization: 'Bearer ' + await googleToken(env, B) };
  if (o.etag) headers['x-firebase-etag'] = 'true';
  if (o.ifMatch) headers['if-match'] = o.ifMatch;
  const qs = q.toString();
  const r = await call(B, env.FIREBASE_URL + path + '.json' + (qs ? '?' + qs : ''), { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await r.text();
  let value = null;
  try { value = text ? JSON.parse(text) : null; } catch (e) { value = null; }
  if (!r.ok && r.status !== 412) throw new Error('database ' + method + ' ' + path + ' ' + r.status);
  return { ok: r.ok, status: r.status, value, etag: r.headers.get('etag') };
}

/* ---- FCM ---- */
function regUrl(env, token) { return fcmUrl(env) + '/v1/projects/' + env.FIREBASE_PROJECT_ID + '/registrations/' + encodeURIComponent(token) + '/topicSubscriptions'; }
async function fcmHeaders(env, B) { return { authorization: 'Bearer ' + await googleToken(env, B), 'content-type': 'application/json' }; }
function setupError(r) {   // Google refused the service account: its key or its role (Firebase Cloud Messaging API Admin) is missing
  if (r.status !== 401 && r.status !== 403) return;
  const e = new Error('FCM refused the service account (' + r.status + ')');
  e.setup = r.status;
  throw e;
}
async function topicsOf(env, B, token) {   // the topics a phone is on (a Set), or null when FCM does not know the token
  const out = new Set();
  let page = '';
  for (let i = 0; i < 5; i++) {
    const r = await call(B, regUrl(env, token) + (page ? '?pageToken=' + encodeURIComponent(page) : ''), { headers: await fcmHeaders(env, B) });
    setupError(r);
    if (r.status === 400 || r.status === 404) return null;
    if (!r.ok) throw new Error('FCM topics ' + r.status);
    const j = await r.json().catch(function () { return {}; });
    ((j && j.topicSubscriptions) || []).forEach(function (s) { if (s && typeof s.topicName === 'string') out.add(s.topicName.split('/').pop()); });
    page = j && typeof j.nextPageToken === 'string' ? j.nextPageToken : '';
    if (!page) break;
  }
  return out;
}
async function subscribe(env, B, token, topic) {
  const r = await call(B, regUrl(env, token) + '?topicName=' + encodeURIComponent(topic), { method: 'POST', headers: await fcmHeaders(env, B), body: '{}' });
  setupError(r);
  return r.ok || r.status === 409;   // 409: already on it
}
async function unsubscribe(env, B, token, topic) {
  const r = await call(B, regUrl(env, token) + '/' + encodeURIComponent(topic), { method: 'DELETE', headers: await fcmHeaders(env, B), body: '{}' });
  setupError(r);
  return r.ok || r.status === 404;   // 404: was not on it
}
// One message to a topic (or to "condition": up to 5 topics). data: strings only. ttl in seconds. Always high urgency: each one is an
// alert the person asked for, and a sleeping Android phone holds a "normal" message back until it wakes up or the app is opened.
async function send(env, B, to, data, ttl) {
  const message = Object.assign({}, to, { data: data, webpush: { headers: { TTL: String(Math.max(60, Math.round(ttl))), Urgency: 'high' } } });
  const r = await call(B, fcmUrl(env) + '/v1/projects/' + env.FIREBASE_PROJECT_ID + '/messages:send', { method: 'POST', headers: await fcmHeaders(env, B), body: JSON.stringify({ message: message }) });
  if (!r.ok) console.error('FCM send', r.status, JSON.stringify(to));
  return r.ok;
}
async function phoneKey(token) {   // the phone's key in notify/subs: a hash, so the token itself is not stored there
  return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).slice(0, 22);
}

/* ---- POST /api/notify/topics  { token, topics }: this phone's topics become exactly these (the admin page's own topic stays).
   It does the first OPS_A_CALL changes and answers { ok, more: true } when the phone should call again for the rest. ---- */
export async function apiTopics(req, env, tools) {
  try { return await topicsCall(req, env, tools); } catch (e) { if (e && e.setup) return tools.json({ error: 'setup', code: e.setup }, 503); throw e; }
}
async function topicsCall(req, env, tools) {
  if (!notifyReady(env)) return tools.json({ error: 'not-set-up' }, 503);
  const b = await tools.readJson(req, 32768), token = b && b.token, topics = b && b.topics;
  if (typeof token !== 'string' || !TOKEN_RE.test(token) || !Array.isArray(topics) || topics.length > MAX_TOPICS) return tools.json({ error: 'bad-request' }, 400);
  const want = new Set(), lead = {};
  for (const t of topics) {
    if (typeof t !== 'string' || !TOPIC_RE.test(t) || want.has(t)) return tools.json({ error: 'bad-request' }, 400);
    if (t.indexOf('j_') === 0) {   // one reminder time for each namaz of a masjid
      const k = t.slice(0, t.lastIndexOf('_'));
      if (lead[k]) return tools.json({ error: 'bad-request' }, 400);
      lead[k] = true;
    }
    want.add(t);
  }
  const B = budget(48), have = await topicsOf(env, B, token);
  if (!have) return tools.json({ error: 'token' }, 400);
  const ops = [];
  have.forEach(function (t) { if (t !== 'admins' && !want.has(t)) ops.push(['-', t]); });
  want.forEach(function (t) { if (!have.has(t)) ops.push(['+', t]); });
  const now = ops.slice(0, OPS_A_CALL), failed = [], id = await phoneKey(token), reg = {};
  want.forEach(function (t) { if (have.has(t)) reg[t + '/' + id] = 1; });   // keeps notify/subs right even if it was lost
  for (const op of now) {
    const ok = op[0] === '+' ? await subscribe(env, B, token, op[1]) : await unsubscribe(env, B, token, op[1]);
    if (ok) reg[op[1] + '/' + id] = op[0] === '+' ? 1 : null; else failed.push(op[1]);
  }
  if (Object.keys(reg).length) await adb(env, B, 'PATCH', '/notify/subs', { body: reg });
  return tools.json({ ok: !failed.length, more: ops.length > now.length, failed: failed });
}

/* ---- POST /api/notify/admin  { token, on }: an admin's device gets (or stops getting) "something waits for approval" ---- */
export async function apiAdmin(req, env, user, tools) {
  try { return await adminCall(req, env, user, tools); } catch (e) { if (e && e.setup) return tools.json({ error: 'setup', code: e.setup }, 503); throw e; }
}
async function adminCall(req, env, user, tools) {
  if (!notifyReady(env)) return tools.json({ error: 'not-set-up' }, 503);
  if (!(await tools.isAdmin(env, user))) return tools.json({ error: 'not-admin' }, 403);
  const b = await tools.readJson(req, 4096);
  if (!b || typeof b.token !== 'string' || !TOKEN_RE.test(b.token) || typeof b.on !== 'boolean') return tools.json({ error: 'bad-request' }, 400);
  const B = budget(10);
  const ok = b.on ? await subscribe(env, B, b.token, 'admins') : await unsubscribe(env, B, b.token, 'admins');
  if (!ok) return tools.json({ error: 'token' }, 400);
  await adb(env, B, 'PATCH', '/notify/subs', { body: { ['admins/' + await phoneKey(b.token)]: b.on ? 1 : null } });
  return tools.json({ ok: true });
}

/* ---- Something waits for the admins (the same moment as their email): kind as in index.js NOTIFY ---- */
export async function pushAdmins(env, kind) {
  if (!notifyReady(env)) return false;
  const B = budget(6), on = await adb(env, B, 'GET', '/notify/subs/admins', { query: { shallow: 'true' } });
  if (!on.value) return false;   // no admin turned it on
  return send(env, B, { topic: 'admins' }, { k: 'a', kind: kind }, DAY / 1000);
}

/* =====================================================================
   The every-minute job
   ===================================================================== */
function ist(ms) {   // India's date and time: { y, m, d, dow, min (minutes after midnight), ymd 'YYYY-MM-DD' }
  const x = new Date(ms + IST);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), dow: x.getUTCDay(), min: x.getUTCHours() * 60 + x.getUTCMinutes(), ymd: x.toISOString().slice(0, 10) };
}
function pad(n) { return (n < 10 ? '0' : '') + n; }
function hm(min) { return pad(Math.floor(min / 60) % 24) + ':' + pad(min % 60); }
function toMin(s) { return +s.slice(0, 2) * 60 + +s.slice(3, 5); }
function dayStart(T) { return Date.UTC(T.y, T.m - 1, T.d) - IST; }   // the moment India's day T begins
function quiet(min) { return min >= QUIET_FROM || min < QUIET_TO; }
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/, DATE_RE = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
function listOf(o) {   // { j1: x, j2: y } as a list, by number
  if (!o || typeof o !== 'object') return [];
  return Object.keys(o).sort(function (a, b) { return (parseInt(a.slice(1), 10) || 0) - (parseInt(b.slice(1), 10) || 0); }).map(function (k) { return o[k]; });
}
function jams(p) { return p && p.jamaats ? listOf(p.jamaats).filter(function (x) { return TIME_RE.test(x); }) : []; }
function num(x, d) { return typeof x === 'number' && isFinite(x) ? x : d; }
function okLL(lat, lng) { return typeof lat === 'number' && typeof lng === 'number' && isFinite(lat) && isFinite(lng) && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98; }
function parse(s) { try { return typeof s === 'string' ? JSON.parse(s) : null; } catch (e) { return null; } }
function stable(v) {
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  return JSON.stringify(v);
}

/* ---- The sun, for Maghrib: the same formula as index.html (namazTimes), which a test compares ---- */
const D2R = Math.PI / 180;
function sunAt(jd) {
  const d = jd - 2451545, g = (357.529 + 0.98560028 * d) * D2R, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R, e = (23.439 - 0.00000036 * d) * D2R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / D2R / 15, eqt = q / 15 - ra;
  return { decl: Math.asin(Math.sin(e) * Math.sin(L)) / D2R, eqt: eqt - 24 * Math.round(eqt / 24) };
}
function julianDay(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}
export function namazTimes(y, m, d, lat, lng) {   // { fajr: 318, ... }: minutes after midnight, India time
  const jd0 = julianDay(y, m, d) - lng / 360;
  function noon(h) { return 12 - sunAt(jd0 + h / 24).eqt; }
  function altTime(alt, h, before) {
    const s = sunAt(jd0 + h / 24);
    const c = (Math.sin(alt * D2R) - Math.sin(s.decl * D2R) * Math.sin(lat * D2R)) / (Math.cos(s.decl * D2R) * Math.cos(lat * D2R));
    const t = Math.acos(Math.max(-1, Math.min(1, c))) / D2R / 15;
    return noon(h) + (before ? -t : t);
  }
  function asrAlt(h) { const dec = sunAt(jd0 + h / 24).decl; return Math.atan(1 / (2 + Math.tan(Math.abs(lat - dec) * D2R))) / D2R; }
  let w = { fajr: 5, sunrise: 6, zuhr: 12, asr: 13, maghrib: 18, isha: 18 };
  for (let i = 0; i < 2; i++) {
    w = { fajr: altTime(-18, w.fajr, true), sunrise: altTime(-0.833, w.sunrise, true), zuhr: noon(w.zuhr),
          asr: altTime(asrAlt(w.asr), w.asr, false), maghrib: altTime(-0.833, w.maghrib, false), isha: altTime(-18, w.isha, false) };
  }
  const shift = 5.5 - lng / 15, out = {};
  ['fajr', 'sunrise', 'zuhr', 'asr', 'maghrib', 'isha'].forEach(function (k) { const v = (w[k] + shift) * 60; out[k] = k === 'sunrise' ? Math.floor(v) : Math.ceil(v); });
  return out;
}

/* ---- The Islamic date (Umm al-Qura, moved by HIJRI_ADJUST days, as in index.html) and the day's occasions ---- */
let hijriFmt = null;
export function hijriOf(y, m, d) {
  if (!hijriFmt) hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric' });
  const o = {};
  hijriFmt.formatToParts(new Date(Date.UTC(y, m - 1, d, 6, 30) + HIJRI_ADJUST * DAY)).forEach(function (p) { o[p.type] = p.value; });
  const h = { d: parseInt(o.day, 10), m: parseInt(o.month, 10), y: parseInt(o.year, 10) };
  return h.d && h.m >= 1 && h.m <= 12 && h.y ? h : null;
}
function occasionsOf(T) {
  const h = hijriOf(T.y, T.m, T.d);
  return h ? OCCASIONS.filter(function (o) { return o.m === h.m && o.d === h.d; }).map(function (o) { return { k: o.k, h: h }; }) : [];
}

/* ---- The day's plan: every active masjid's jamat times for today, by minute ---- */
function spOn(s, ymd) { return s.date === ymd || (!!s.until && s.date <= ymd && ymd <= s.until); }
function spOk(s) { return s && typeof s === 'object' && typeof s.type === 'string' && DATE_RE.test(s.date || '') && (!s.until || DATE_RE.test(s.until)) && jams(s).length > 0; }
function spName(s) { return String(s.title || s.type || '').slice(0, 80); }
async function buildPlan(env, B, now) {
  const T = ist(now), T2 = ist(now + DAY);
  const got = await Promise.all(['/cities', '/masjid', '/namaz'].map(function (p) { return adb(env, B, 'GET', p); }));
  const cities = got[0].value || {}, masjid = got[1].value || {}, namaz = got[2].value || {};
  const plan = { j: {}, eve: {}, pin: {} };
  Object.keys(masjid).forEach(function (mid) {
    const r = masjid[mid], c = r && cities[r.city];
    if (!r || r.status !== 'active' || !c || c.status !== 'active' || !/^[A-Za-z0-9-]{8,40}$/.test(mid)) return;
    const nz = namaz[mid] || {}, P = nz.prayers || {}, name = String(r.name || '').slice(0, 120);
    const ll = r.location && okLL(r.location.lat, r.location.lng) ? r.location.lat + ',' + r.location.lng : '';
    function add(p, times, key, sp) {   // the first jamat is the one reminded about; the others are shown with it
      if (!times.length) return;
      const slot = 't' + times[0].replace(':', '');
      (plan.j[slot] = plan.j[slot] || {})[mid + '_' + key] = [mid, p, times[0], name, ll, times.join(','), sp || ''];
    }
    ['fajr', 'asr', 'isha'].forEach(function (p) { add(p, jams(P[p]), p); });
    const friday = T.dow === 5, jl = jams(P.jumuah);
    if (friday && jl.length) add('jumuah', jl, 'jumuah'); else add('zuhr', jams(P.zuhr), 'zuhr');   // on Friday Jumuah takes Zuhr's place
    const loc = c.location;
    if (loc && okLL(loc.lat, loc.lng)) {
      const mg = namazTimes(T.y, T.m, T.d, loc.lat, loc.lng).maghrib + num(P.maghrib && P.maghrib.jamaatAfterStart, MAGHRIB_GAP);
      if (mg < 24 * 60) add('maghrib', [hm(mg)], 'maghrib');
    }
    const sp = nz.special || {};
    Object.keys(sp).forEach(function (k) {
      const s = sp[k];
      if (!spOk(s) || !/^[A-Za-z0-9-]{8,40}$/.test(k)) return;
      if (spOn(s, T.ymd)) add('special', jams(s), 'special_' + k, spName(s));
      if (s.date === T2.ymd) (plan.eve[mid] = plan.eve[mid] || [name]).push([s.type, s.title || '', jams(s).join(',')]);   // starts tomorrow
    });
    plan.pin[mid] = [name, num(nz.confirmedAt, 0)];
  });
  await adb(env, B, 'PUT', '/notify/plan', { body: plan });
  return { day: T.ymd, v: PLAN_V, built: now };
}

/* ---- What the new History rows mean for the phones ---- */
const PROG_SHOWN = ['title', 'date', 'endDate', 'startTime', 'endTime', 'afterPrayer', 'timeText', 'venue', 'repeat', 'masjid'];
function timesDiff(ch) {   // [namaz, before, after] for each namaz whose jamat times changed; [] when only the azan etc. did
  const b = parse(ch.b) || {}, a = parse(ch.a) || {}, out = [];
  ['fajr', 'zuhr', 'asr', 'maghrib', 'isha', 'jumuah'].forEach(function (p) {
    let x, y;
    if (p === 'maghrib') {
      x = b.maghrib && typeof b.maghrib.jamaatAfterStart === 'number' ? '+' + b.maghrib.jamaatAfterStart : '';
      y = a.maghrib && typeof a.maghrib.jamaatAfterStart === 'number' ? '+' + a.maghrib.jamaatAfterStart : '';
    } else { x = jams(b[p]).join(','); y = jams(a[p]).join(','); }
    if (x !== y) out.push([p, x, y]);
  });
  return out;
}
function specialDiff(ch, today) {   // special namaz added, changed or removed (only those not over yet)
  const b = parse(ch.b) || {}, a = parse(ch.a) || {}, out = [];
  const row = function (kind, s) { return ['s', kind, s.type, String(s.title || ''), s.date, s.until || '', jams(s).join(',')]; };
  const over = function (s) { return (s.until || s.date) < today; };
  Object.keys(a).forEach(function (k) {
    const s = a[k];
    if (!spOk(s) || over(s)) return;
    if (!b[k]) out.push(row('add', s)); else if (stable(b[k]) !== stable(s)) out.push(row('chg', s));
  });
  Object.keys(b).forEach(function (k) { if (!a[k] && spOk(b[k]) && !over(b[k])) out.push(row('del', b[k])); });
  return out;
}
async function readEvents(env, B, rows, now) {
  const T = ist(now), out = { follow: {}, city: {}, replan: false }, cache = {};
  const get = async function (path) { if (!(path in cache)) cache[path] = (await adb(env, B, 'GET', path)).value; return cache[path]; };
  const follow = async function (mid, item, name) {   // name: the masjid's, when the History row has it
    if (!out.follow[mid]) { const n = name || await get('/masjid/' + mid + '/name'); out.follow[mid] = { name: typeof n === 'string' ? n.slice(0, 120) : '', items: [] }; }
    out.follow[mid].items.push(item);
  };
  const city = async function (cid, item) {
    if (!out.city[cid]) { const c = await get('/cities/' + cid) || {}; out.city[cid] = { name: String(c.label || c.name || ''), items: [] }; }
    out.city[cid].items.push(item);
  };
  for (const row of rows) {
    const r = row[1];
    if (!r || typeof r !== 'object') continue;
    const ch = r.changes || {}, mid = typeof r.masjid === 'string' && /^[A-Za-z0-9-]{8,40}$/.test(r.masjid) ? r.masjid : '';
    if (r.section === 'times' || r.section === 'masjid' || r.section === 'city') out.replan = true;
    if (r.at < Date.now() - OLD_NEWS) continue;   // old news is not sent (by the real clock: the History's times are Firebase's)
    if (r.section === 'times' && mid && (r.action === 'update' || r.action === 'approve')) {
      if (ch.prayers) { const d = timesDiff(ch.prayers); if (d.length) for (const x of d) await follow(mid, ['t'].concat(x), r.name); else await follow(mid, ['t'], r.name); }
      if (ch.special) for (const x of specialDiff(ch.special, T.ymd)) await follow(mid, x, r.name);
    } else if (r.section === 'masjid' && mid && (r.action === 'create' || (r.action === 'approve' && r.isNew))) {
      const m = await get('/masjid/' + mid);
      if (m && m.status === 'active' && typeof m.city === 'string') await city(m.city, ['m', mid, String(m.name || r.name || '')]);
    } else if (r.section === 'programme' && typeof r.program === 'string' && /^[A-Za-z0-9-]{8,40}$/.test(r.program) &&
               (r.action === 'create' || r.action === 'update' || r.action === 'approve')) {
      const p = await get('/programs/' + r.program);
      if (!p || typeof p !== 'object') continue;
      const last = (p.repeat && p.repeat.until) || p.endDate || (p.repeat ? '9999-12-31' : p.date);
      const at = typeof p.masjid === 'string' && /^[A-Za-z0-9-]{8,40}$/.test(p.masjid) ? p.masjid : '';
      const item = ['p', '', r.program, String(p.title || r.name || ''), p.date || '', p.startTime || p.afterPrayer || ''];
      const fresh = r.isNew && (r.action === 'create' || r.action === 'approve');
      if (fresh) {
        if (p.status !== 'scheduled' || !(last >= T.ymd)) continue;
        item[1] = 'new';
        if (at) await follow(at, item);
        if (typeof p.city === 'string') await city(p.city, ['p', r.program, item[3], item[4]]);
      } else {
        const st = ch.status ? parse(ch.status.a) : null;
        if (st === 'postponed' || st === 'cancelled' || st === 'deleted') item[1] = st;
        else if (PROG_SHOWN.some(function (k) { return ch[k]; }) && p.status === 'scheduled') item[1] = 'chg';
        else continue;
        if (!(last >= T.ymd) && item[1] === 'chg') continue;
        if (at) await follow(at, item);
      }
    }
  }
  return out;
}

/* ---- The minute's work ---- */
export async function tick(env, at) {
  if (!notifyReady(env)) return { skipped: 'not-set-up' };
  const B = budget(), now = Math.floor(at / MIN) * MIN, T = ist(now), log = { sent: 0 };
  const st = await adb(env, B, 'GET', '/notify/state', { etag: true });
  const S = st.value && typeof st.value === 'object' ? st.value : {};
  if (typeof S.tick === 'number' && S.tick >= now) return { skipped: 'done' };
  const from = typeof S.tick === 'number' ? Math.max(S.tick + MIN, now - 5 * MIN) : now;   // a missed minute is done late (5 at most)

  // 1. New History rows (the first run starts from now)
  let cur = S.hist && typeof S.hist.at === 'number' ? S.hist : null, rows = [];
  if (cur) {
    const h = await adb(env, B, 'GET', '/history', { query: { orderBy: '"at"', startAt: String(cur.at), limitToFirst: '40' } });
    const seen = new Set(cur.keys || []);
    rows = Object.entries(h.value || {}).filter(function (e) { return e[1] && typeof e[1].at === 'number' && !(e[1].at === cur.at && seen.has(e[0])); })
      .sort(function (a, b) { return a[1].at - b[1].at; }).slice(0, ROWS_A_RUN);
    if (rows.length) {
      const last = rows[rows.length - 1][1].at, keys = rows.filter(function (e) { return e[1].at === last; }).map(function (e) { return e[0]; });
      cur = { at: last, keys: last === cur.at ? Array.from(seen).concat(keys) : keys };
    }
  } else cur = { at: now, keys: [] };
  const ev = rows.length ? await readEvents(env, B, rows, now) : { follow: {}, city: {}, replan: false };

  // 2. Today's plan (built again on a new day, after changes, and every few hours)
  let plan = S.plan && typeof S.plan === 'object' ? S.plan : null;
  if (!plan || plan.day !== T.ymd || plan.v !== PLAN_V || ev.replan || now - plan.built > PLAN_AGE) plan = await buildPlan(env, B, now);

  // 3. Jamat reminders due in these minutes: the jamats LEADS minutes ahead
  const due = {}, start = Math.max(from, dayStart(T));   // a late run after midnight does not look at yesterday's minutes
  const lo = ist(start).min + LEADS[0], hi = Math.min(T.min + LEADS[LEADS.length - 1], 1439);
  const slots = lo > hi ? {} : (await adb(env, B, 'GET', '/notify/plan/j', { query: { orderBy: '"$key"', startAt: '"t' + hm(lo).replace(':', '') + '"', endAt: '"t' + hm(hi).replace(':', '') + '"' } })).value || {};
  for (let m = start; m <= now; m += MIN) {
    const mm = ist(m).min;
    LEADS.forEach(function (n) {
      if (mm + n > 1439) return;   // the plan is today's
      const slot = slots['t' + hm(mm + n).replace(':', '')] || {};
      Object.keys(slot).forEach(function (k) {
        const e = slot[k];
        if (!Array.isArray(e) || e.length < 7) return;
        const topic = 'j_' + e[0] + '_' + e[1] + '_' + n;
        if (!due[topic]) due[topic] = { at: dayStart(T) + toMin(e[2]) * MIN, item: [e[0], e[3], e[1], e[2], n, e[5], e[4], e[6]] };
      });
    });
  }

  // 4. The day's own alerts, each once a day at its time (or the first minute after, before 10 PM)
  const done = Object.assign({}, S.done), daily = [], T2 = ist(now + DAY);
  const due1 = function (k, from2) { return T.min >= from2 && T.min < QUIET_FROM && done[k] !== T.ymd; };
  if (due1('it', AT.iTonight)) { done.it = T.ymd; occasionsOf(T).filter(function (o) { return NIGHTS.indexOf(o.k) > -1; }).forEach(function (o) { daily.push(['idays', { k: 'i', o: o.k, w: 'n', h: o.h.d + '-' + o.h.m + '-' + o.h.y }]); }); }
  if (due1('im', AT.iTomorrow)) { done.im = T.ymd; occasionsOf(T2).filter(function (o) { return NIGHTS.indexOf(o.k) < 0; }).forEach(function (o) { daily.push(['idays', { k: 'i', o: o.k, w: 'd', h: o.h.d + '-' + o.h.m + '-' + o.h.y }]); }); }
  let pinPlan = null, evePlan = null;
  const pinAt = Object.assign({}, S.pinAt);
  if (due1('pin', AT.pin)) { done.pin = T.ymd; pinPlan = true; }
  if (due1('eve', AT.eve)) { done.eve = T.ymd; evePlan = true; }
  if (pinPlan || evePlan) {
    const p2 = { eve: evePlan ? (await adb(env, B, 'GET', '/notify/plan/eve')).value : null, pin: pinPlan ? (await adb(env, B, 'GET', '/notify/plan/pin')).value : null };
    if (evePlan) Object.keys(p2.eve || {}).forEach(function (mid) {
      const e = p2.eve[mid];
      if (Array.isArray(e) && e.length > 1) daily.push(['e_' + mid, { k: 'e', m: mid, mn: String(e[0]), d: T2.ymd, i: JSON.stringify(e.slice(1, 6)) }]);
    });
    if (pinPlan) Object.keys(p2.pin || {}).forEach(function (mid) {
      const e = p2.pin[mid], conf = Array.isArray(e) ? num(e[1], 0) : 0, last = num(pinAt[mid], 0);
      if (conf > 0 && now - conf >= STALE && (last < conf || now - last >= PIN_AGAIN)) daily.push(['pin_' + mid, { k: 'pin', m: mid, mn: String(e[0]), d: String(Math.floor((now - conf) / DAY)) }, mid]);
    });
  }

  // 5. City news: now, or held for the morning
  const queue = {};
  Object.keys(S.queue || {}).forEach(function (c) { if (Array.isArray(S.queue[c].i)) queue[c] = S.queue[c]; });
  Object.keys(ev.city).forEach(function (c) {
    const q = queue[c] || { n: ev.city[c].name, i: [] };
    q.i = q.i.concat(ev.city[c].items).slice(-12);
    queue[c] = q;
  });
  const cityNow = quiet(T.min) ? {} : queue;

  // 6. Only to topics that have phones
  const topics = Object.keys(due).concat(daily.map(function (d) { return d[0]; }), Object.keys(ev.follow).map(function (m) { return 'm_' + m; }), Object.keys(cityNow).map(function (c) { return 'c_' + c; }));
  const subs = topics.length ? (await adb(env, B, 'GET', '/notify/subs', { query: { shallow: 'true' } })).value || {} : {};
  daily.forEach(function (d) { if (d[2] && subs[d[0]]) pinAt[d[2]] = now; });

  // 7. Claim the minute (and what is sent in it): a second run of the same minute stops here, so nothing goes twice
  const S2 = { tick: now, hist: cur, plan: plan, done: done, pinAt: pinAt, queue: quiet(T.min) ? queue : {} };
  const put = await adb(env, B, 'PUT', '/notify/state', { body: S2, ifMatch: st.etag || 'null_etag' });
  if (put.status === 412) return { skipped: 'busy' };

  // 8. Send: reminders first (they cannot wait), then the masajid's news, the day's alerts and city news
  const sendIt = async function (to, data, ttl) { try { if (await send(env, B, to, data, ttl)) log.sent++; } catch (e) { console.error('send', e && e.message); } };
  const jd = Object.keys(due).filter(function (t) { return subs[t]; });
  const room = B.max - B.used - Object.keys(ev.follow).length - daily.length - Object.keys(cityNow).length - 1;
  const groups = jd.length <= room ? jd.map(function (t) { return [t]; }) : chunk(jd, 5);   // too many: up to 5 topics in one message
  for (const g of groups) {
    const items = g.map(function (t) { return due[t].item.concat([String(due[t].at)]); }), soonest = Math.min.apply(null, g.map(function (t) { return due[t].at; }));
    const data = { k: 'j', i: JSON.stringify(items) };
    if (g.length > 1) data.tp = g.join(',');   // the phone shows only the ones it is on
    await sendIt(g.length > 1 ? { condition: g.map(function (t) { return "'" + t + "' in topics"; }).join(' || ') } : { topic: g[0] }, data, (soonest - now) / 1000);
  }
  for (const mid of Object.keys(ev.follow)) {
    if (!subs['m_' + mid]) continue;
    const f = ev.follow[mid];
    await sendIt({ topic: 'm_' + mid }, { k: 'u', m: mid, mn: f.name, i: JSON.stringify(f.items.slice(0, 8)) }, DAY / 1000);
  }
  for (const d of daily) if (subs[d[0]]) await sendIt({ topic: d[0] }, d[1], 12 * 3600);
  for (const c of Object.keys(cityNow)) {
    if (!subs['c_' + c]) continue;
    await sendIt({ topic: 'c_' + c }, { k: 'c', c: c, cn: cityNow[c].n, i: JSON.stringify(cityNow[c].i) }, DAY / 1000);
  }
  log.used = B.used;
  return log;
}
function chunk(list, n) { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; }
