// App Check (reCAPTCHA Enterprise): every database request carries the pass, the pass is kept on the phone and used again,
// and the site still works when reCAPTCHA cannot load, never gets ready or is turned down. Also the reCAPTCHA notice in every
// language and the admin page. reCAPTCHA and Firebase's pass exchange are stand-ins (appCheckMock in emu.js).
const { chromium } = require('playwright');
const { serve, dbMock, ready, listOrder, data, ILAHI, TEST_PIN, setTime } = require('./helpers');
const { APP_CHECK, firebaseAuthMock } = require('./emu');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const STORE = 'mjt-appcheck-v1', SITE_KEY = '6LdEQ0ouAAAAAKtrvLfryzfe8er7P3WORJuAuQD0';
(async () => {
  const srv = await serve(8840); const b = await chromium.launch();
  // a phone (browser context) with the stand-in database; opts.mode: appCheckMock's mode, opts.pass: a pass already on the phone
  async function phone(opts = {}) {
    const ctx = await b.newContext({ viewport: { width: 400, height: 860 } });
    ctx.db = await dbMock(ctx, opts.data, { writes: !!opts.writes, appCheck: opts.mode });
    ctx.scripts = [];
    ctx.on('request', r => { if (/recaptcha\/enterprise\.js/.test(r.url())) ctx.scripts.push(r.url()); });
    if (opts.pass) await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (e) {} }, [STORE, JSON.stringify(opts.pass)]);
    return ctx;
  }
  async function open(ctx, path) {
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
    const t0 = Date.now();
    await pg.goto('http://localhost:8840' + (path || '/'));
    if (!path) await ready(pg);
    pg.took = Date.now() - t0;
    if (!path) await listOrder(pg);   /* Masjid-E-Ilahi on the first page */
    return pg;
  }
  const passes = ctx => ctx.db.appCheck.passes;
  const all = (list, pass) => list.length > 0 && list.every(p => p[2] === pass);
  const stored = pg => pg.evaluate(k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, STORE);

  // 1. a new phone: reCAPTCHA loads once, one pass is asked for, and every database read carries it; it is kept on the phone
  let ctx = await phone(), pg = await open(ctx);
  let st = await stored(pg);
  chk('first visit: reCAPTCHA (this site\'s key) loads once, one pass is asked for, and every database read carries it',
    ctx.scripts.length === 1 && ctx.scripts[0].includes('render=' + SITE_KEY) && ctx.db.appCheck.exchanges === 1 && passes(ctx).length >= 4 && all(passes(ctx), APP_CHECK) && !pg.errs.length,
    { scripts: ctx.scripts, exchanges: ctx.db.appCheck.exchanges, passes: passes(ctx), errs: pg.errs });
  chk('the pass is kept on the phone for as long as Firebase says (1 day here)', st && st.token === APP_CHECK && Math.abs(st.exp - Date.now() - 864e5) < 6e4, st);
  // 2. the same phone again: the kept pass is used, reCAPTCHA is not even loaded
  ctx.db.appCheck.passes.length = 0; ctx.scripts.length = 0;
  await pg.close(); pg = await open(ctx);
  chk('next visit: the kept pass is used again, no reCAPTCHA and no new pass', !ctx.scripts.length && ctx.db.appCheck.exchanges === 1 && all(passes(ctx), APP_CHECK) && !pg.errs.length,
    { scripts: ctx.scripts, exchanges: ctx.db.appCheck.exchanges, passes: passes(ctx) });
  await ctx.close();

  // 3. saving (PIN tries, the PIN check, the masjid's times): every write carries the pass too
  ctx = await phone({ writes: true }); pg = await open(ctx);
  await pg.click(`#list [data-upd="${ILAHI}"]`); await pg.waitForSelector('#updBox:not([hidden])');
  await setTime(pg, 'fajr', '05:55'); await pg.fill('#u-pin', TEST_PIN); await pg.click('#uSave');
  await pg.waitForSelector('#updBox', { state: 'hidden', timeout: 10000 }).catch(() => {});
  const writes = passes(ctx).filter(p => p[0] !== 'GET');
  chk('saving with the PIN: the PIN try, the PIN check and the new times (one save with their history entry) all carry the pass',
    writes.some(p => /^\/pinTries\//.test(p[1])) && writes.some(p => /^\/pinChecks\//.test(p[1])) && writes.some(p => p[0] === 'PATCH' && p[1] === '/.json') && all(writes, APP_CHECK) && !pg.errs.length,
    { writes, errs: pg.errs });
  await ctx.close();

  // 4. a pass about to run out is replaced; a good one is used as it is
  ctx = await phone({ pass: { token: 'old-pass', exp: Date.now() + 60000 } }); pg = await open(ctx); st = await stored(pg);
  chk('a kept pass with less than 5 minutes left: a new one is asked for, and only the new one is sent',
    ctx.db.appCheck.exchanges === 1 && all(passes(ctx), APP_CHECK) && st && st.token === APP_CHECK, { exchanges: ctx.db.appCheck.exchanges, passes: passes(ctx), st });
  await ctx.close();
  ctx = await phone({ pass: { token: 'kept-pass', exp: Date.now() + 7200000 } }); pg = await open(ctx);
  chk('a kept pass with 2 hours left: used as it is, nothing asked for', ctx.db.appCheck.exchanges === 0 && !ctx.scripts.length && all(passes(ctx), 'kept-pass'),
    { exchanges: ctx.db.appCheck.exchanges, passes: passes(ctx) });
  await ctx.close();

  // 5. no pass to be had: the site works as before (until App Check is enforced), and does not keep trying on every request
  for (const [mode, name] of [['blocked', 'reCAPTCHA cannot load'], ['refused', 'Firebase turns the token down']]) {
    ctx = await phone({ mode }); pg = await open(ctx);
    const n1 = passes(ctx).length, x1 = ctx.db.appCheck.exchanges, s1 = ctx.scripts.length;
    await pg.click('.tab[data-view="programs"] >> visible=true'); await pg.waitForTimeout(300);
    await pg.reload(); await ready(pg);
    chk(`${name}: the masjids load at once without a pass, no page errors, and no new try within the minute on this page`,
      n1 >= 4 && all(passes(ctx), '') && pg.took < 4000 && x1 === (mode === 'refused' ? 1 : 0) && s1 === 1 && !pg.errs.length,
      { took: pg.took, n1, x1, s1, passes: passes(ctx).slice(0, 4), errs: pg.errs });
    await ctx.close();
  }
  ctx = await phone({ mode: 'hang' }); pg = await open(ctx);
  chk('reCAPTCHA never gets ready: the masjids load after a 5-second wait, without a pass, no page errors',
    pg.took >= 4500 && pg.took < 12000 && all(passes(ctx), '') && !pg.errs.length, { took: pg.took, passes: passes(ctx).slice(0, 4), errs: pg.errs });
  await ctx.close();

  // 6. the notice Google asks for (its floating badge is hidden), in every language, with both links
  ctx = await phone();
  const notes = {};
  for (const lang of ['en', 'hing', 'ur', 'gu']) {
    await ctx.addInitScript(l => { try { localStorage.setItem('mjt-lang', l); } catch (e) {} }, lang);
    pg = await open(ctx);
    notes[lang] = await pg.evaluate(() => {
      const n = document.getElementById('rcNote'), links = [...n.querySelectorAll('a')], badge = document.createElement('div');
      badge.className = 'grecaptcha-badge'; document.body.appendChild(badge);
      return { text: n.textContent, links: links.map(a => a.href + ' ' + a.target), shown: n.offsetParent !== null, badge: getComputedStyle(badge).visibility };
    });
    await pg.close();
  }
  const want = { en: /This site is protected by reCAPTCHA and the Google Privacy Policy and Terms of Service apply/, hing: /reCAPTCHA se mehfooz/, ur: /reCAPTCHA سے محفوظ/, gu: /reCAPTCHA થી સુરક્ષિત/ };
  chk('the reCAPTCHA notice at the bottom of the page in all 4 languages, with Google\'s Privacy Policy and Terms links (new tab); the floating badge is hidden',
    Object.keys(want).every(l => notes[l] && want[l].test(notes[l].text) && !/\{\w\}/.test(notes[l].text) && notes[l].shown && notes[l].badge === 'hidden' &&
      notes[l].links.join() === 'https://policies.google.com/privacy _blank,https://policies.google.com/terms _blank'), notes);
  await ctx.close();

  // 7. the admin page: its database requests carry the pass too, and it shows the notice
  const d = data(); d.admins = { 'test-uid': true };
  ctx = await phone({ data: d });
  await firebaseAuthMock(ctx, { uid: 'test-uid', email: 'admin@example.com', token: 'test-token' });
  pg = await open(ctx, '/admin');
  await pg.waitForSelector('#signin:not([hidden])'); await pg.click('#google'); await pg.waitForSelector('#panel:not([hidden])', { timeout: 15000 });
  const adm = await pg.evaluate(() => ({ note: (document.querySelector('.rc-note') || {}).textContent || '', who: document.getElementById('who').textContent }));
  chk('admin page: every database request carries the pass, and the reCAPTCHA notice is shown',
    passes(ctx).length >= 2 && all(passes(ctx), APP_CHECK) && /protected by reCAPTCHA/.test(adm.note) && !pg.errs.length, { passes: passes(ctx).slice(0, 6), adm, errs: pg.errs });
  await ctx.close();

  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error(e); process.exit(1); });
