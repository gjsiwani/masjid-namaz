// The site's Cloudflare code (worker/index.js and wrangler.jsonc) on this computer, for the tests: `wrangler dev` serves the
// site's files and the code, with a local copy of Workers KV (a new temporary folder each time) and Firebase's emulator in
// place of the live database (see emu.js). Wrangler is fetched by npx the first time (or set WRANGLER to a wrangler binary).
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { DB_HOST, PROJECT } = require('./emu');

const ROOT = path.join(__dirname, '..');
const WRANGLER = '4.176.0';
const POSTER = fs.readFileSync(path.join(__dirname, 'fixtures', 'poster.jpg'));   // a 600 x 800 JPEG

// opts.port; opts.vars: extra or changed settings (APP_CHECK, ID_KEYS ...). Returns { url, stop }.
async function startWorker(opts) {
  opts = opts || {};
  const port = opts.port || 8787, state = fs.mkdtempSync(path.join(os.tmpdir(), 'jf-kv-'));
  const vars = Object.assign({ AUTH_EMULATOR: '1', FIREBASE_URL: 'http://' + DB_HOST, FIREBASE_NS: PROJECT + '-default-rtdb', FIREBASE_PROJECT_ID: PROJECT }, opts.vars);
  const args = ['dev', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', state, '--log-level', 'error', '--show-interactive-dev-session=false'];
  Object.keys(vars).forEach(k => { if (vars[k] !== null) args.push('--var', k + ':' + vars[k]); });
  const env = Object.assign({}, process.env, { WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' });
  const child = process.env.WRANGLER ? spawn(process.env.WRANGLER, args, { cwd: ROOT, env, detached: true })
    : spawn('npx', ['--yes', 'wrangler@' + WRANGLER].concat(args), { cwd: ROOT, env, detached: true });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const url = 'http://127.0.0.1:' + port;
  const stop = () => new Promise(resolve => {
    if (child.exitCode !== null) { fs.rmSync(state, { recursive: true, force: true }); return resolve(); }
    child.once('exit', () => { fs.rmSync(state, { recursive: true, force: true }); resolve(); });
    try { process.kill(-child.pid, 'SIGTERM'); } catch (e) { resolve(); }
  });
  for (let i = 0; i < 240; i++) {
    if (child.exitCode !== null) throw new Error('wrangler dev stopped:\n' + log);
    try { if ((await fetch(url + '/favicon.ico')).ok) return { url, stop, log: () => log }; } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 250));
  }
  await stop();
  throw new Error('wrangler dev did not start in 60 seconds:\n' + log);
}

// A stand-in for Google's public keys (Firebase ID tokens and App Check passes), with tokens signed by it: for the checks of
// real signatures (the Cloudflare code takes its address from ID_KEYS / APP_CHECK_KEYS in the tests).
async function keyServer() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = Object.assign(publicKey.export({ format: 'jwk' }), { kid: 'test-key', alg: 'RS256', use: 'sig' });
  const srv = http.createServer((req, res) => {
    srv.hits++;
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' });
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  srv.hits = 0;
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
  // a token with these claims, signed by the test key (or by another key: opts.wrongKey; opts.kid; opts.alg)
  const sign = (claims, o) => {
    o = o || {};
    const head = b64({ alg: o.alg || 'RS256', kid: o.kid || 'test-key', typ: 'JWT' }) + '.' + b64(claims);
    return head + '.' + crypto.sign('sha256', Buffer.from(head), o.wrongKey ? other.privateKey : privateKey).toString('base64url');
  };
  const now = () => Math.floor(Date.now() / 1000);
  // A Firebase ID token for uid, as Google signs them (claims as in Firebase's docs); extra changes any claim
  const idToken = (uid, extra, o) => sign(Object.assign({ iss: 'https://securetoken.google.com/' + PROJECT, aud: PROJECT, auth_time: now() - 60, user_id: uid, sub: uid, iat: now() - 60, exp: now() + 3600, firebase: { sign_in_provider: 'anonymous' } }, extra), o);
  // An App Check pass for the project number (the live one in wrangler.jsonc)
  const appCheck = (extra, o) => sign(Object.assign({ iss: 'https://firebaseappcheck.googleapis.com/144927432598', aud: ['projects/144927432598', 'projects/jamat-finder-001'], sub: '1:144927432598:web:108d9a52ad03e7f08c87b7', iat: now() - 60, exp: now() + 3600 }, extra), o);
  return { url: 'http://127.0.0.1:' + srv.address().port + '/keys', srv, idToken, appCheck, close: () => new Promise(r => srv.close(r)) };
}

module.exports = { startWorker, keyServer, POSTER };
