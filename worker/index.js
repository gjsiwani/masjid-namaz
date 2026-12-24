/* Jamat Finder on Cloudflare. The site's own files are served by Cloudflare as they are; this code only answers
   /api/*, /posters/* and /proofs/* (run_worker_first in wrangler.jsonc).

   Images are kept in Workers KV (binding FILES), in one folder per programme or masjid:
     posters/<programme id>/<date>-<random>.jpg   a programme's posters (up to 3); anyone can see them
     proofs/<masjid id>/<date>-<random>.jpg       photos sent with a new masjid or a change; only admins see them, never deleted
     moved/posters/<old name>.jpg                 where an old poster of the repository's former posters/ folder was moved to
                                                  (December 2026): its old address sends phones there
   Each file has a label (KV metadata): w, h (pixels), s (bytes), d (upload time), t (programme or masjid name),
   by (who sent a proof), u (the uploader's sign-in), from (a moved poster's old file name).

   API, in JSON. Every call needs a Firebase ID token (Authorization: Bearer ...): a phone's anonymous sign-in, or an admin's
   Google sign-in. The App Check pass (X-Firebase-AppCheck) is checked when APP_CHECK is "required".
     POST /api/upload?kind=poster|proof&for=<programme or masjid id>   body: the JPEG   ->  { path, width, height }
          headers X-Label (programme or masjid name) and X-Sender (who sends a proof), URL-encoded; at most 20 a day per phone
     POST /api/delete  { paths }              deletes posters their programme does not show; proofs are never deleted
     GET  /api/files?in=posters|proofs        every file with its label (admins)
     POST /api/notify  { kind }               emails the admins that something waits for them (see notify below), and
                                              alerts the admin devices that turned alerts on
   Notifications (worker/notify.js, Firebase Cloud Messaging):
     GET  /api/notify/config                  { on, vapid }: whether the site can send notifications (no sign-in needed)
     POST /api/notify/topics { token, topics } this phone's notification topics become exactly these
     POST /api/notify/admin  { token, on }     an admin's device gets (or stops getting) the admins' alerts
   and the every-minute job (scheduled, wrangler.jsonc "triggers"), which sends the alerts.

   Emails (binding EMAIL, Cloudflare Email Service): sent from MAIL_FROM to the addresses in the secret ADMIN_EMAILS, which
   must be verified destination addresses in the Cloudflare account (the free plan sends only to those). */

import { notifyReady, notifyConfig, apiTopics, apiAdmin, pushAdmins, tick } from './notify.js';

const MAX_BYTES = 2 * 1024 * 1024;   // the app sends about 150-400 KB (it shrinks photos first)
const MAX_SIDE = 5000;
const UPLOADS_A_DAY = 20;            // per phone, counted in the database (uploadTries), like the 10 sends a day
const ID_RE = /^[A-Za-z0-9-]{8,40}$/;   // a row's key, as in the database rules
const FILE_RE = /^(posters|proofs)\/([A-Za-z0-9-]{8,40})\/(20\d\d-[01]\d-[0-3]\d-[a-z0-9]{8})\.jpg$/;
const OLD_RE = /^posters\/[A-Za-z0-9_-][A-Za-z0-9._-]*\.jpg$/;   // an old poster's address: posters/<name>.jpg
const ID_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const APP_CHECK_KEYS = 'https://firebaseappcheck.googleapis.com/v1/jwks';
const IMMUTABLE = 'public, max-age=31536000, immutable';   // a file's name never changes, a new photo gets a new name
const NOTIFY = {   // what waits for the admins: the email's subject
  masjid: 'A new masjid is waiting for approval',
  program: 'A new programme is waiting for approval',
  masjidEdit: 'Changes to a masjid are waiting for approval',
  programEdit: 'Changes to a programme are waiting for approval',
  removal: 'A request to remove a masjid is waiting'
};
const NOTIFY_WITHIN = 10 * 60000;   // a send this recent can be told about

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    try {
      if (p.startsWith('/api/')) return await api(req, env, url);
      if (p.startsWith('/posters/')) return await poster(req, env, url);
      if (p.startsWith('/proofs/')) return await proof(req, env, url);
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error('failed', req.method, p, e && e.message);
      return p.startsWith('/api/') ? json({ error: 'server' }, 500) : new Response('Something went wrong', { status: 500, headers: { 'cache-control': 'no-store' } });
    }
  },
  // Every minute (wrangler.jsonc "triggers"): the notifications that are due (worker/notify.js)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env, event.scheduledTime).catch(function (e) { console.error('notifications', e && e.message); }));
  }
};

/* ---- Images ---- */
function image(body, cache, etag) {
  const h = { 'content-type': 'image/jpeg', 'cache-control': cache, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" };
  if (etag) h.etag = etag;
  return new Response(body, { headers: h });
}
function notFound() { return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' } }); }
function onlyGet(req) { return req.method === 'GET' || req.method === 'HEAD' ? null : new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } }); }

async function poster(req, env, url) {
  const bad = onlyGet(req);
  if (bad) return bad;
  const key = url.pathname.slice(1), f = FILE_RE.exec(key);
  if (f && f[1] === 'posters') {
    const etag = '"' + f[3] + '"';
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { etag, 'cache-control': IMMUTABLE } });
    const v = await env.FILES.get(key, { type: 'arrayBuffer' });
    if (!v) return notFound();
    return image(req.method === 'HEAD' ? null : v, IMMUTABLE, etag);
  }
  if (OLD_RE.test(key)) {   // an old poster (a phone with data from before the move): send it to the copy
    const to = await env.FILES.get('moved/' + key);
    if (to && FILE_RE.test(to)) return new Response(null, { status: 302, headers: { location: '/' + to, 'cache-control': 'no-store' } });
  }
  return notFound();
}

async function proof(req, env, url) {
  const bad = onlyGet(req);
  if (bad) return bad;
  const key = url.pathname.slice(1), f = FILE_RE.exec(key);
  if (!f || f[1] !== 'proofs') return notFound();
  const user = await signedIn(req, env);
  if (!user) return new Response(null, { status: 401, headers: { 'cache-control': 'no-store' } });
  if (!(await appCheckOk(req, env)) || !(await isAdmin(env, user))) return new Response(null, { status: 403, headers: { 'cache-control': 'no-store' } });
  const v = await env.FILES.get(key, { type: 'arrayBuffer' });
  if (!v) return notFound();
  return image(req.method === 'HEAD' ? null : v, 'private, no-store');
}

/* ---- API ---- */
function json(body, status, extra) {
  return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, extra) });
}
const TOOLS = { json: json, readJson: readJson, isAdmin: isAdmin };   // for worker/notify.js
const ROUTES = {
  '/api/upload': ['POST', upload],
  '/api/delete': ['POST', remove],
  '/api/files': ['GET', files],
  '/api/notify': ['POST', notify],
  '/api/notify/topics': ['POST', function (req, env) { return apiTopics(req, env, TOOLS); }],
  '/api/notify/admin': ['POST', function (req, env, url, user) { return apiAdmin(req, env, user, TOOLS); }]
};
async function api(req, env, url) {
  if (url.pathname === '/api/notify/config') {   // public: the app asks before it offers notifications
    if (req.method !== 'GET') return json({ error: 'method' }, 405, { allow: 'GET' });
    return json(notifyConfig(env), 200, { 'cache-control': 'public, max-age=300' });
  }
  const r = ROUTES[url.pathname];
  if (!r) return json({ error: 'not-found' }, 404);
  if (req.method !== r[0]) return json({ error: 'method' }, 405, { allow: r[0] });
  const user = await signedIn(req, env);
  if (!user) return json({ error: 'sign-in' }, 401);
  if (!(await appCheckOk(req, env))) return json({ error: 'app-check' }, 401);
  return r[1](req, env, url, user);
}

async function upload(req, env, url, user) {
  const kind = url.searchParams.get('kind'), id = url.searchParams.get('for') || '';
  if ((kind !== 'poster' && kind !== 'proof') || !ID_RE.test(id)) return json({ error: 'bad-request' }, 400);
  if ((req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() !== 'image/jpeg') return json({ error: 'not-jpeg' }, 415);
  const bytes = await readBody(req, MAX_BYTES);
  if (!bytes) return json({ error: 'too-big' }, 413);
  const size = jpegSize(bytes);
  if (!size) return json({ error: 'not-jpeg' }, 415);
  if (size.w > MAX_SIDE || size.h > MAX_SIDE) return json({ error: 'too-big' }, 413);
  const count = await countUpload(env, user);
  if (count === 'setup') return json({ error: 'not-ready' }, 503);
  if (!count) return json({ error: 'limit' }, 429);
  const key = (kind === 'poster' ? 'posters/' : 'proofs/') + id + '/' + today() + '-' + random(8) + '.jpg';
  const meta = { w: size.w, h: size.h, s: bytes.length, d: Date.now(), u: user.uid };
  const t = text(req.headers.get('x-label'), 100), by = kind === 'proof' ? text(req.headers.get('x-sender'), 80) : '';
  if (t) meta.t = t;
  if (by) meta.by = by;
  await env.FILES.put(key, bytes, { metadata: fit(meta) });
  return json({ path: key, width: size.w, height: size.h });
}

/* Deletes posters (never proofs) that their programme does not show. The rest of a request's paths are returned as "kept". */
async function remove(req, env, url, user) {
  const b = await readJson(req, 8192), paths = b && Array.isArray(b.paths) ? b.paths : null;
  if (!paths || !paths.length || paths.length > 20 || paths.some(function (p) { return typeof p !== 'string'; })) return json({ error: 'bad-request' }, 400);
  const shown = new Map(), deleted = [], kept = [];
  for (const p of new Set(paths)) {
    const f = FILE_RE.exec(p);
    if (!f || f[1] !== 'posters') { kept.push(p); continue; }
    if (!shown.has(f[2])) {
      const r = await db(env, 'GET', '/programs/' + f[2] + '/posters', user);
      shown.set(f[2], r.denied ? null : new Set(Object.values(r.value || {}).map(function (x) { return x && x.path; })));
    }
    const s = shown.get(f[2]);
    if (!s || s.has(p)) { kept.push(p); continue; }
    await env.FILES.delete(p);
    deleted.push(p);
  }
  return json({ deleted, kept });
}

async function files(req, env, url, user) {
  if (!(await isAdmin(env, user))) return json({ error: 'not-admin' }, 403);
  const what = url.searchParams.get('in');
  if (what !== 'posters' && what !== 'proofs') return json({ error: 'bad-request' }, 400);
  const out = [];
  let cursor;
  for (let i = 0; i < 20; i++) {   // 1,000 a page
    const r = await env.FILES.list({ prefix: what + '/', cursor });
    r.keys.forEach(function (k) {
      if (!FILE_RE.test(k.name)) return;
      const m = k.metadata || {}, row = { path: k.name };
      ['w', 'h', 's', 'd', 't', 'by', 'from'].forEach(function (x) { if (m[x] !== undefined) row[x] = m[x]; });
      out.push(row);
    });
    if (r.list_complete) break;
    cursor = r.cursor;
  }
  return json({ files: out });
}

/* Emails the admins that something waits for them on the admin page, and alerts the admin devices that turned alerts on (when
   notifications are set up). Only right after this phone's own send to the admins (every such send writes
   submitTries/<uid>/last, as the database rules ask), and once for each send. The email and the alert say only what kind of
   thing it is: what was sent, and who sent it, is on the admin page. */
async function notify(req, env, url, user) {
  const b = await readJson(req, 1024), kind = b && b.kind;
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(NOTIFY, kind)) return json({ error: 'bad-request' }, 400);
  const to = adminEmails(env), mail = !!(env.EMAIL && env.MAIL_FROM && to.length), push = notifyReady(env);
  if (!mail && !push) return json({ error: 'not-set-up' }, 503);
  const r = await db(env, 'GET', '/submitTries/' + encodeURIComponent(user.uid), user);
  const last = !r.denied && r.value && typeof r.value.last === 'number' ? r.value.last : 0, age = Date.now() - last;
  if (!last || age > NOTIFY_WITHIN || age < -60000) return json({ error: 'nothing-sent' }, 409);
  const key = 'notified/' + user.uid + '/' + last;
  if (await env.FILES.get(key)) return json({ sent: 0 });   // already told about this send
  await env.FILES.put(key, kind, { expirationTtl: 86400 });
  let pushed = false;
  if (push) {
    try { pushed = await pushAdmins(env, kind); } catch (e) { console.error('admin alert failed', e && e.message); }
  }
  if (!mail) return json({ sent: 0, pushed: pushed });
  const when = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(last);
  const admin = new URL('/admin', url).href, subject = NOTIFY[kind];
  const textBody = 'Assalamu alaikum,\n\n' + subject + ' on Jamat Finder (sent from the app on ' + when + ', India time).\n\n' +
    'Open the admin page to see it and decide: ' + admin + '\n\nThis email is sent by the site when something needs an admin.\n';
  let sent = 0, failed = null;
  for (const addr of to) {   // one email each: an address that cannot get it does not stop the others
    try {
      await env.EMAIL.send({ from: { email: env.MAIL_FROM, name: 'Jamat Finder' }, to: addr, subject: 'Jamat Finder: ' + subject, text: textBody });
      sent++;
    } catch (e) {
      failed = (e && e.code) || (e && e.message) || 'error';
      console.error('email failed', failed);
    }
  }
  if (!sent && !pushed) {   // nobody got it: this send can be told about again
    await env.FILES.delete(key);
    return json({ error: 'email', code: String(failed).slice(0, 80) }, 502);
  }
  return json(push ? { sent: sent, pushed: pushed } : { sent });
}
function adminEmails(env) {   // the secret ADMIN_EMAILS: addresses separated by commas, spaces or semicolons
  return Array.from(new Set(String(env.ADMIN_EMAILS || '').split(/[\s,;]+/).filter(function (a) { return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(a) && a.length <= 254; }))).slice(0, 20);
}

/* ---- Who is asking: the Firebase ID token, checked with Google's public keys ---- */
// Tests only (never in wrangler.jsonc): AUTH_EMULATOR = "1" with FIREBASE_URL on this computer takes the Auth emulator's
// unsigned tokens; ID_KEYS / APP_CHECK_KEYS point the key checks to a test server.
function local(env) { return env.AUTH_EMULATOR === '1' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.FIREBASE_URL || ''); }

async function signedIn(req, env) {
  const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(req.headers.get('authorization') || '');
  if (!m) return null;
  const tk = m[1], j = jwt(tk), pid = env.FIREBASE_PROJECT_ID;
  if (!j) return null;
  const p = local(env) && j.header.alg === 'none' ? j.payload : await verified(j, (local(env) && env.ID_KEYS) || ID_KEYS);
  const now = Date.now() / 1000;
  if (!p || p.aud !== pid || p.iss !== 'https://securetoken.google.com/' + pid) return null;
  if (typeof p.exp !== 'number' || p.exp <= now || typeof p.iat !== 'number' || p.iat > now + 300) return null;
  if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 128) return null;
  return { uid: p.sub, token: tk, pass: req.headers.get('x-firebase-appcheck') || '' };
}

/* App Check: until APP_CHECK is "required", calls without a pass still work (like the database before "Enforce") */
async function appCheckOk(req, env) {
  if (env.APP_CHECK !== 'required') return true;
  const j = jwt(req.headers.get('x-firebase-appcheck') || ''), num = env.FIREBASE_PROJECT_NUMBER;
  const p = j && await verified(j, (local(env) && env.APP_CHECK_KEYS) || APP_CHECK_KEYS);
  return !!p && p.iss === 'https://firebaseappcheck.googleapis.com/' + num && Array.isArray(p.aud) && p.aud.indexOf('projects/' + num) > -1 &&
    typeof p.exp === 'number' && p.exp > Date.now() / 1000;
}

function b64url(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - s.length % 4) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function jwt(tk) {
  if (typeof tk !== 'string' || tk.length > 8192) return null;
  const parts = tk.split('.');
  if (parts.length !== 3) return null;
  try {
    const dec = new TextDecoder();
    const header = JSON.parse(dec.decode(b64url(parts[0]))), payload = JSON.parse(dec.decode(b64url(parts[1])));
    if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') return null;
    return { header, payload, signed: new TextEncoder().encode(parts[0] + '.' + parts[1]), sig: b64url(parts[2]) };
  } catch (e) {
    return null;
  }
}
const keySets = new Map();   // keys address -> { until, at, keys: Map(kid -> CryptoKey) }
async function signingKey(src, kid) {
  let c = keySets.get(src);
  if (!c || c.until < Date.now() || (!c.keys.has(kid) && Date.now() - c.at > 60000)) {   // a new key: look again, at most once a minute
    const r = await fetch(src);
    if (!r.ok) throw new Error('keys ' + r.status);
    const j = await r.json(), keys = new Map();
    for (const k of (j && j.keys) || []) {
      if (k && k.kty === 'RSA' && typeof k.kid === 'string' && k.n && k.e) {
        keys.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
      }
    }
    const age = /max-age=(\d+)/.exec(r.headers.get('cache-control') || '');
    c = { until: Date.now() + Math.min(age ? +age[1] : 3600, 21600) * 1000, at: Date.now(), keys };
    keySets.set(src, c);
  }
  return c.keys.get(kid) || null;
}
async function verified(j, src) {
  if (j.header.alg !== 'RS256' || typeof j.header.kid !== 'string') return null;
  const key = await signingKey(src, j.header.kid);
  if (!key) return null;
  return (await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, j.sig, j.signed)) ? j.payload : null;
}

/* ---- The database (REST), as the person asking: the rules decide what they may read and write ---- */
async function db(env, method, path, user, body) {
  const q = new URLSearchParams({ auth: user.token });
  if (env.FIREBASE_NS) q.set('ns', env.FIREBASE_NS);   // the emulator, in tests
  const headers = {};
  if (user.pass) headers['X-Firebase-AppCheck'] = user.pass;
  const r = await fetch(env.FIREBASE_URL + path + '.json?' + q.toString(), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401 || r.status === 403) return { denied: true };
  if (!r.ok) throw new Error('database ' + r.status);
  return { value: await r.json() };
}
async function isAdmin(env, user) {
  if (user.admin === undefined) {
    const r = await db(env, 'GET', '/admins/' + encodeURIComponent(user.uid), user);
    user.admin = !r.denied && r.value === true;
  }
  return user.admin;
}
/* One more upload today for this phone: true; the day's uploads are used up: false; the database rules for it are not
   published yet: 'setup'. The rules accept only "one more" (or a new day), so the count cannot be lowered. */
async function countUpload(env, user) {
  const path = '/uploadTries/' + encodeURIComponent(user.uid), SV = { '.sv': 'timestamp' };
  for (let i = 0; i < 3; i++) {   // another upload from this phone may have counted in between: read again
    const cur = await db(env, 'GET', path, user);
    if (cur.denied) return 'setup';
    const c = cur.value, has = !!c && typeof c.count === 'number' && typeof c.since === 'number';
    const open = has && Date.now() - c.since < 86400000;
    if (open && c.count >= UPLOADS_A_DAY) return false;
    const more = has && c.count < UPLOADS_A_DAY ? { count: c.count + 1, since: c.since, last: SV } : null, fresh = { count: 1, since: SV, last: SV };
    const tries = open ? [more, fresh] : [fresh, more];   // the other one too, for the moment the day ends (clocks differ a little)
    for (const body of tries) if (body && !(await db(env, 'PUT', path, user, body)).denied) return true;
  }
  return false;
}

/* ---- Small helpers ---- */
async function readBody(req, max) {   // the body, or null when it is bigger than max
  const len = Number(req.headers.get('content-length'));
  if (len > max) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader(), chunks = [];
  let n = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    n += r.value.byteLength;
    if (n > max) { await reader.cancel(); return null; }
    chunks.push(r.value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  chunks.forEach(function (c) { out.set(c, at); at += c.byteLength; });
  return out;
}
async function readJson(req, max) {
  if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) return null;
  const b = await readBody(req, max);
  if (!b) return null;
  try { return JSON.parse(new TextDecoder().decode(b)); } catch (e) { return null; }
}
/* A whole JPEG (from its start to its end marker): its size in pixels, or null */
function jpegSize(b) {
  if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8 || b[b.length - 2] !== 0xFF || b[b.length - 1] !== 0xD9) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xFF) return null;
    const m = b[i + 1];
    if (m === 0xFF) { i++; continue; }
    if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }
    if (m === 0xD9 || m === 0xDA) return null;   // the image data comes before its size: not a JPEG we take
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      const h = (b[i + 5] << 8) | b[i + 6], w = (b[i + 7] << 8) | b[i + 8];
      return w && h ? { w, h } : null;
    }
    i += 2 + len;
  }
  return null;
}
function today() { return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); }   // India's date
function random(n) {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789', b = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (let i = 0; i < n; i++) s += abc[b[i] % 36];
  return s;
}
function text(v, max) {   // a label from a header (URL-encoded) or JSON: plain text, one line, at most max letters
  if (typeof v !== 'string' || !v) return '';
  try { v = decodeURIComponent(v); } catch (e) { /* not encoded */ }
  return Array.from(v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()).slice(0, max).join('');
}
function fit(meta) {   // KV keeps at most 1,024 bytes of label: shorten the names if needed
  const size = function () { return new TextEncoder().encode(JSON.stringify(meta)).length; };
  while (size() > 1000 && (meta.t || meta.by)) {
    if (meta.by) meta.by = Array.from(meta.by).slice(0, -10).join('') || undefined;
    else meta.t = Array.from(meta.t).slice(0, -10).join('') || undefined;
  }
  return meta;
}
