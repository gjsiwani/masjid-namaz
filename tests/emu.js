// Firebase's local emulator (Realtime Database + Authentication) for the tests that need the real rules.
// `npx firebase emulators:exec --only database,auth --project demo-jamat "node tests/<script>.js"` starts both,
// with database.rules.json, runs the script and stops them again (it needs Java).
const DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-jamat';
const NS = PROJECT + '-default-rtdb';
// The live addresses the app uses; the tests send these requests to the emulator instead
const LIVE_DB = 'https://jamat-finder-001-default-rtdb.asia-southeast1.firebasedatabase.app';
const LIVE_AUTH = 'https://identitytoolkit.googleapis.com', LIVE_TOKEN = 'https://securetoken.googleapis.com';

function dbUrl(path, query) {
  const q = new URLSearchParams(query || '');
  q.set('ns', NS);
  return 'http://' + DB_HOST + (path || '/') + '.json?' + q.toString();
}

const EMU = {
  NS,
  async req(method, path, body, who, query) {
    const q = new URLSearchParams(query || '');
    if (who && who.token) q.set('auth', who.token);
    const r = await fetch(dbUrl(path, q), { method, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: r.ok, status: r.status, text: await r.text() };
  },
  // As the project owner: skips the rules (to set up test data, like an import in the Firebase console)
  async owner(method, path, body) {
    const r = await fetch(dbUrl(path), { method, headers: { Authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    if (!r.ok) throw new Error(method + ' ' + path + ': ' + r.status + ' ' + text);
    return text ? JSON.parse(text) : null;
  },
  async reset() {
    await EMU.owner('PUT', '/', null);
    await fetch('http://' + AUTH_HOST + '/emulator/v1/projects/' + PROJECT + '/accounts', { method: 'DELETE' });
  },
  // A phone's anonymous sign-in, as the app does it
  async signUp() {
    const r = await fetch('http://' + AUTH_HOST + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"returnSecureToken":true}' });
    const j = await r.json();
    if (!j.idToken) throw new Error('anonymous sign-in failed: ' + JSON.stringify(j));
    return { uid: j.localId, token: j.idToken, refresh: j.refreshToken };
  },
  // A pretend Google account in the Auth emulator (it takes an unsigned Google ID token): how an admin signs in, in the tests.
  // The same email gives the same account (and ID) again.
  async google(email) {
    const postBody = 'id_token=' + encodeURIComponent(JSON.stringify({ sub: 'google-' + email, email, email_verified: true })) + '&providerId=google.com';
    const r = await fetch('http://' + AUTH_HOST + '/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=test', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ postBody, requestUri: 'http://localhost', returnSecureToken: true }) });
    const j = await r.json();
    if (!j.idToken) throw new Error('Google sign-in (emulator) failed: ' + JSON.stringify(j));
    return { uid: j.localId, email: j.email, token: j.idToken };
  },
  // Browser tests: the page talks to the live addresses; send its database and sign-in requests to the emulator, and give it
  // a test App Check pass (the emulator does not check it). Returns appCheckMock's record.
  async route(ctx) {
    const ac = await appCheckMock(ctx);
    const fwd = (to, db) => async route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (db) ac.passes.push([req.method(), new URL(req.url()).pathname, req.headers()['x-firebase-appcheck'] || '']);
      const r = await route.fetch({ url: to(new URL(req.url())) });
      return route.fulfill({ response: r, headers: Object.assign({}, r.headers(), CORS) });
    };
    await ctx.route(LIVE_DB + '/**', fwd(u => { u.searchParams.set('ns', NS); return 'http://' + DB_HOST + u.pathname + '?' + u.searchParams.toString(); }, true));
    await ctx.route(LIVE_AUTH + '/**', fwd(u => 'http://' + AUTH_HOST + '/identitytoolkit.googleapis.com' + u.pathname + u.search));
    await ctx.route(LIVE_TOKEN + '/**', fwd(u => 'http://' + AUTH_HOST + '/securetoken.googleapis.com' + u.pathname + u.search));
    return ac;
  }
};

// App Check in the browser tests: stand-ins for Google's reCAPTCHA script and Firebase's pass exchange, so the page gets the
// pass APP_CHECK. mode 'blocked': reCAPTCHA cannot load (a blocker, no internet); 'refused': Firebase turns the token down;
// 'hang': reCAPTCHA loads but never gets ready.
// Returns { exchanges, passes }: how many passes were asked for, and [method, path, pass sent] for each database request
// (filled in by dbMock and EMU.route).
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' };
const APP_CHECK = 'test-app-check';
async function appCheckMock(ctx, mode) {
  const st = { exchanges: 0, passes: [] };
  await ctx.route('https://www.google.com/recaptcha/**', route => mode === 'blocked' ? route.abort() : route.fulfill({ contentType: 'text/javascript',
    body: 'window.grecaptcha = { enterprise: { ready: function (f) { ' + (mode === 'hang' ? '' : 'setTimeout(f, 0);') + ' }, ' +
      'execute: function (key, o) { return Promise.resolve(o && o.action === "fire_app_check" ? "test-recaptcha" : "wrong-action"); } } };' }));
  await ctx.route('https://content-firebaseappcheck.googleapis.com/**', route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    st.exchanges++;
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* not JSON */ }
    const ok = mode !== 'refused' && req.method() === 'POST' && body.recaptcha_enterprise_token === 'test-recaptcha' &&
      /\/v1\/projects\/jamat-finder-001\/apps\/1:144927432598:web:[0-9a-f]+:exchangeRecaptchaEnterpriseToken\?key=AIza/.test(req.url());
    return route.fulfill({ status: ok ? 200 : 403, headers: CORS, contentType: 'application/json',
      body: JSON.stringify(ok ? { token: APP_CHECK, ttl: '86400s' } : { error: { code: 403, message: 'App attestation failed.', status: 'PERMISSION_DENIED' } }) });
  });
  return st;
}

// The admin page's Google sign-in in the browser tests: stand-ins for Firebase's sign-in library (its pinned files on
// www.gstatic.com). user: { uid, email, token } (EMU.google gives one the emulator accepts). "Sign in with Google" signs it in
// at once, as if it was chosen in Google's window; set window.__authMock.popup to 'blocked' or 'closed' to fail as the real
// library does. Like the real one, it stays signed in on this phone until "Sign out". Returns { urls }: the files asked for.
const FB_APP_STUB = 'export function initializeApp(options) { window.__authMock.options = options; return { options: options }; }';
const FB_AUTH_STUB = `
const M = window.__authMock, KEY = 'test-auth-signed-in', subs = [];
const mk = () => ({ uid: M.user.uid, email: M.user.email, getIdToken: () => Promise.resolve(M.user.token) });
let cur = null;
try { if (localStorage.getItem(KEY) === M.user.uid) cur = mk(); } catch (e) {}
const tell = () => subs.forEach(f => f(cur));
export function getAuth(app) { M.app = app; return { get currentUser() { return cur; } }; }
export function onAuthStateChanged(auth, f) { subs.push(f); setTimeout(() => f(cur), 0); return () => {}; }
export class GoogleAuthProvider { constructor() { this.providerId = 'google.com'; } setCustomParameters(p) { M.params = p; return this; } }
export function signInWithPopup(auth, provider) {
  M.popups++; M.provider = provider.providerId;
  if (M.popup !== 'ok') return Promise.reject(Object.assign(new Error(M.popup), { code: M.popup === 'blocked' ? 'auth/popup-blocked' : 'auth/popup-closed-by-user' }));
  cur = mk(); try { localStorage.setItem(KEY, M.user.uid); } catch (e) {}
  tell(); return Promise.resolve({ user: cur });
}
export function signOut(auth) { cur = null; try { localStorage.removeItem(KEY); } catch (e) {} tell(); return Promise.resolve(); }
`;
async function firebaseAuthMock(ctx, user) {
  const st = { urls: [] };
  await ctx.addInitScript(u => { window.__authMock = { user: u, popup: 'ok', popups: 0 }; }, user);
  await ctx.route('https://www.gstatic.com/firebasejs/**', route => {
    const url = route.request().url(), file = url.split('/').pop();
    st.urls.push(url);
    const body = file === 'firebase-app.js' ? FB_APP_STUB : file === 'firebase-auth.js' ? FB_AUTH_STUB : null;
    return body ? route.fulfill({ status: 200, headers: CORS, contentType: 'text/javascript', body }) : route.abort();
  });
  return st;
}

module.exports = { EMU, LIVE_DB, CORS, APP_CHECK, appCheckMock, firebaseAuthMock, DB_HOST, PROJECT };
