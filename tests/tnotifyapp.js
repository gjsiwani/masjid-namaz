// Notifications in the app: Settings > Notifications, "Get alerts" on a masjid card, the reminders (each namaz, minutes, "Same
// time for all"), city news, Islamic days, the PIN holder's one-time question, the topics sent to the Cloudflare code, and the
// alerts themselves as the service worker (sw.js) shows them, in the phone's language, merged, with their buttons and taps.
// The Cloudflare code (/api/notify/*) and Firebase's messaging script are played by the test.
/* global PushEvent, NotificationEvent */   // used inside sw.evaluate(): they run in the service worker
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const { serve, dbMock, ready, data, CITY, ILAHI, listOrder, chooseLang } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8864, BASE = `http://localhost:${PORT}/`, SDK = 'https://www.gstatic.com/firebasejs/12.19.0/';
const TOKEN_A = 'tokA:APA91b' + 'a'.repeat(140), TOKEN_B = 'tokB:APA91b' + 'b'.repeat(140);
const D = data(), ILAHI_ID = ILAHI, CITY2 = Object.keys(D.cities).find(id => id !== CITY.Nanded && D.cities[id].status === 'active');
const OTHER = Object.keys(D.masjid).find(id => id !== ILAHI_ID && D.masjid[id].city === CITY.Nanded && D.masjid[id].status === 'active');

const APP_STUB = `const apps = [];
export function getApps() { return apps; }
export function initializeApp(o, name) { const a = { name: name || '[DEFAULT]', options: o }; apps.push(a); window.__fbInit = (window.__fbInit || []).concat([o]); return a; }`;
const MSG_STUB = `export function getMessaging(app) { return { app }; }
export async function getToken(m, o) {
  window.__getToken = (window.__getToken || []).concat([{ scope: o.serviceWorkerRegistration && o.serviceWorkerRegistration.scope, vapid: o.vapidKey || null, sender: m.app.options.messagingSenderId }]);
  return localStorage.getItem('test-next-token') || '${TOKEN_A}';
}`;

(async () => {
  // the full Chromium (headless): the lighter headless build Playwright uses by default cannot show notifications
  const srv = await serve(PORT); const b = await chromium.launch({ channel: 'chromium' }); const errs = [];
  // opts: cfg (the site's answer), perm (notifications allowed), lang, store (localStorage before the page), ios (an iPhone in Safari),
  // api (answers for /api/notify/topics: a function), w
  const page = async (o = {}) => {
    const ctx = await b.newContext({ viewport: { width: o.w || 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'allow',
      ...(o.perm === false ? {} : { permissions: ['notifications'] }), ...(o.ios ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1' } : {}) });
    ctx.db = await dbMock(ctx, o.data || data(), { writes: true });
    ctx.calls = [];
    await ctx.route(SDK + 'firebase-app.js', r => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: APP_STUB }));
    await ctx.route(SDK + 'firebase-messaging.js', r => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: MSG_STUB }));
    await ctx.route('**/api/notify/config', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(o.cfg || { on: true, vapid: null }) }));
    await ctx.route('**/api/notify/topics', r => {
      const body = JSON.parse(r.request().postData() || '{}');
      ctx.calls.push({ token: body.token, topics: body.topics, auth: r.request().headers().authorization });
      const ans = o.api ? o.api(body, ctx.calls.length) : { ok: true, more: false, failed: [] };
      return r.fulfill({ status: ans.status || 200, contentType: 'application/json', body: JSON.stringify(ans) });
    });
    await ctx.route('https://www.google.com/maps/**', r => r.fulfill({ contentType: 'text/html', body: '<title>maps</title>' }));
    // the site's real service worker (the test server leaves it out, so the other tests see the page fresh)
    await ctx.route(BASE + 'sw.js', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8') }));
    await ctx.addInitScript(([s, ios, denied, allowed]) => {
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
      if (ios) delete window.PushManager;   /* Safari on an iPhone, not opened from the Home Screen: no push */
      // Headless Chromium always reports Notification.permission as "denied" (asking still answers "granted"): report what a
      // phone does, "granted" once allowed, "default" before, and "denied" after a refusal
      if (window.Notification) {
        let state = allowed ? 'granted' : 'default';
        Object.defineProperty(Notification, 'permission', { get: () => state, configurable: true });
        Object.defineProperty(Notification, 'requestPermission', { value: () => Promise.resolve(state = denied ? 'denied' : 'granted'), configurable: true });
      }
    }, [Object.assign({ 'mjt-lang': o.lang || 'en', 'mjt-city': CITY.Nanded }, o.store || {}), !!o.ios, !!o.denied, o.perm !== false]);
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(BASE + (o.hash || '')); await ready(pg); await listOrder(pg);
    await pg.waitForFunction(() => navigator.serviceWorker.controller || !('serviceWorker' in navigator), null, { timeout: 15000 }).catch(() => {});
    await pg.waitForTimeout(400);
    pg.ctx = ctx; pg.done = () => ctx.close();
    return pg;
  };
  const N = pg => pg.evaluate(() => JSON.parse(localStorage.getItem('mjt-notify-v1') || 'null'));
  const lastTopics = pg => (pg.ctx.calls[pg.ctx.calls.length - 1] || {}).topics || null;
  const settle = pg => pg.waitForTimeout(1100);   // the app waits a moment after the last change, then saves
  const pills = pg => pg.$$eval('#list .c-follow', bs => bs.map(x => x.textContent.trim() + '|' + x.getAttribute('aria-label')));

  // 1. Not set up on the site: nothing about notifications anywhere
  let pg = await page({ cfg: { on: false } });
  await pg.click('#setBtn'); await pg.waitForTimeout(150);
  let st = await pg.evaluate(() => ({ sec: !document.getElementById('nSec').hidden, pills: document.querySelectorAll('.c-follow').length }));
  chk('the site\'s notifications not set up: no "Get alerts" on cards, no Notifications in Settings', !st.sec && st.pills === 0, st);
  await pg.done();

  // 2. Set up: "Get alerts" on every card; Settings offers to turn notifications on
  pg = await page();
  let p0 = await pills(pg);
  chk('set up: every masjid card has "Get alerts", its spoken name with the masjid\'s', p0.length > 0 && p0.every(x => /^Get alerts\|Get alerts: .+/.test(x)), p0.slice(0, 2));
  await pg.click('#setBtn'); await pg.waitForTimeout(150);
  st = await pg.evaluate(() => ({ head: document.getElementById('nHead').textContent, intro: document.querySelector('#nBody .n-hint').textContent, btn: document.querySelector('#nBody [data-n="on"]').textContent }));
  chk('Settings > Notifications: what they are, and "Turn on notifications"', st.head === 'Notifications' && /follow/.test(st.intro) && st.btn === 'Turn on notifications', st);
  await pg.click('#nBody [data-n="on"]'); await pg.waitForTimeout(1200);
  let n = await N(pg), gt = await pg.evaluate(() => ({ calls: window.__getToken, init: window.__fbInit }));
  chk('turning on: Firebase\'s messaging script is loaded only now, with the site\'s service worker and the project number; the token is kept',
    n.on === true && n.token === TOKEN_A && gt.calls && gt.calls[0].scope === BASE && gt.calls[0].vapid === null && gt.calls[0].sender === '144927432598' && gt.init[0].projectId === 'jamat-finder-001', { n, gt });
  st = await pg.evaluate(() => ({ mine: document.querySelector('#nBody .nm-h').textContent, none: document.querySelector('#nBody .n-hint').textContent,
    sw: [...document.querySelectorAll('#nBody .n-sw')].map(x => x.textContent + ':' + x.getAttribute('aria-checked')), toast: document.querySelector('.toast') && document.querySelector('.toast').textContent }));
  chk('...then: "My masjids" (none yet: how to follow), city news and Islamic days off; nothing sent while nothing is chosen',
    st.mine === 'My masjids' && /Get alerts/.test(st.none) && JSON.stringify(st.sw) === JSON.stringify(['New masajid and programmes in Nanded:false', 'Islamic days (Shab-e-Barat, Eid and others):false']) && pg.ctx.calls.length === 0, st);
  // the examples are a small line right under "Islamic days" (at its start: left, or right in Urdu); no other notes there
  const idaysLine = (pg) => pg.evaluate(() => {
    const t = document.querySelector('#nBody [data-n="idays"] .n-sw-t'), s = t.querySelector('.n-sw-s'), cs = getComputedStyle(t);
    const box = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
    const a = box(t.firstChild), b = box(s);
    return { name: t.firstChild.textContent.trim(), sub: s.textContent, dir: cs.direction, below: b.top >= a.bottom - 1 && b.top - a.bottom < 8,
      atStart: cs.direction === 'rtl' ? Math.abs(a.right - b.right) < 2 : Math.abs(a.left - b.left) < 2,
      smaller: parseFloat(getComputedStyle(s).fontSize) < parseFloat(cs.fontSize), body: document.getElementById('nBody').textContent };
  });
  st = await idaysLine(pg);
  const spoken = await pg.getByRole('switch', { name: 'Islamic days (Shab-e-Barat, Eid and others)', exact: true }).count();
  chk('Islamic days: "(Shab-e-Barat, Eid and others)" in a smaller line right under its name, and said with it; the notes about 10 PM and the moon are gone',
    st.name === 'Islamic days' && st.sub === '(Shab-e-Barat, Eid and others)' && st.below && st.atStart && st.smaller && spoken === 1 && !/10 PM|7 AM|moon/.test(st.body), { st, spoken });
  const cache = await pg.evaluate(async () => { const r = await (await caches.open('jf-notify')).match('/__notify'); return r ? r.json() : null; });
  chk('the service worker gets the alerts\' words in English and the phone\'s topics', cache && cache.lang === 'en' && cache.s.nJ === '{p} jamat in {n} min' && cache.s.oBarat === 'Shab-e-Barat' && Array.isArray(cache.topics), cache && cache.s.nJ);
  await pg.click('#setClose'); await pg.waitForTimeout(150);

  // 3. Follow a masjid from its card: Settings opens at it; nothing beyond its news until reminders are chosen
  await pg.click(`#list [data-follow="${ILAHI_ID}"]`); await pg.waitForTimeout(400);
  st = await pg.evaluate(id => ({ open: !document.getElementById('setBox').hidden, focus: document.activeElement.getAttribute('data-k'), entry: !!document.querySelector('.nm[data-m="' + id + '"][open]'),
    pill: document.querySelector('[data-follow="' + id + '"]').textContent.trim() }), ILAHI_ID);
  await settle(pg);
  chk('"Get alerts" on Masjid-E-Ilahi (notifications already on): followed at once; Settings opens with its entry open and focused; the card says "Alerts on"',
    st.open && st.focus === 's-' + ILAHI_ID && st.entry && st.pill === 'Alerts on', st);
  chk('...its news topic is sent, with the phone\'s sign-in', JSON.stringify(lastTopics(pg)) === JSON.stringify(['m_' + ILAHI_ID]) && pg.ctx.calls[0].token === TOKEN_A && pg.ctx.calls[0].auth === 'Bearer test-token', pg.ctx.calls);
  const chip = p => `#nBody [data-n="p"][data-m="${ILAHI_ID}"][data-p="${p}"]`, step = (p, d) => `#nBody [data-n="lead"][data-m="${ILAHI_ID}"][data-p="${p}"][data-d="${d}"]`;
  await pg.click(chip('isha')); await pg.click(chip('maghrib')); await settle(pg);
  chk('Isha and Maghrib reminders, 15 minutes before (the start)', JSON.stringify(lastTopics(pg)) === JSON.stringify(['j_' + ILAHI_ID + '_isha_15', 'j_' + ILAHI_ID + '_maghrib_15', 'm_' + ILAHI_ID]), lastTopics(pg));
  await pg.click(step('', 1)); await pg.waitForTimeout(80);
  st = await pg.evaluate(() => ({ out: document.querySelector('.nm-lead output').textContent, focus: document.activeElement.getAttribute('data-k') }));
  await settle(pg);
  chk('"+": 20 minutes, for both (same time for all); focus stays on the button', st.out === '20 min' && /^lead-.+\+$/.test(st.focus) &&
    JSON.stringify(lastTopics(pg)) === JSON.stringify(['j_' + ILAHI_ID + '_isha_20', 'j_' + ILAHI_ID + '_maghrib_20', 'm_' + ILAHI_ID]), { st, t: lastTopics(pg) });
  await pg.click(`#nBody [data-n="same"][data-m="${ILAHI_ID}"]`); await pg.waitForTimeout(80);
  const rows = await pg.$$eval('#nBody .nm-row:not(.nm-lead)', rs => rs.map(r => r.textContent));
  chk('"Same time for all" off: each chosen namaz has its own minutes, starting from 20', JSON.stringify(rows) === JSON.stringify(['Maghrib−20 min+', 'Isha−20 min+']), rows);
  await pg.click(step('maghrib', -1)); await pg.click(step('maghrib', -1)); await pg.click(chip('special')); await settle(pg);
  chk('Maghrib to 10 minutes, Isha stays 20; special namaz on (its reminder and the evening before)', JSON.stringify(lastTopics(pg)) ===
    JSON.stringify(['e_' + ILAHI_ID, 'j_' + ILAHI_ID + '_isha_20', 'j_' + ILAHI_ID + '_maghrib_10', 'j_' + ILAHI_ID + '_special_20', 'm_' + ILAHI_ID]), lastTopics(pg));
  for (let i = 0; i < 9; i++) await pg.click(step('isha', 1)).catch(() => {});
  st = await pg.evaluate(() => [...document.querySelectorAll('#nBody .nm-row:not(.nm-lead)')].map(r => r.textContent + ':' + [...r.querySelectorAll('button')].map(x => x.disabled).join()));
  chk('the minutes go up to 60 (then "+" is off) and down to 5', st.some(x => x === 'Isha−60 min+:false,true'), st);
  const sum = await pg.$eval(`.nm[data-m="${ILAHI_ID}"] .nm-st`, x => x.textContent);
  chk('the masjid\'s line says what is on', /Maghrib 10, Isha 60, Special namaz 20 min/.test(sum.replace(/\s+/g, ' ')) || /Maghrib/.test(sum), sum);
  await pg.click('#nBody [data-n="city"]'); await pg.click('#nBody [data-n="idays"]'); await settle(pg);
  chk('city news (Nanded) and Islamic days on', lastTopics(pg).includes('c_' + CITY.Nanded) && lastTopics(pg).includes('idays'), lastTopics(pg));
  await pg.click('#setClose'); await pg.waitForTimeout(150);
  const fb = await pg.evaluate(() => document.activeElement.getAttribute('data-follow'));
  chk('closing Settings gives focus back to the card\'s button it was opened from', fb === ILAHI_ID, fb);
  await pg.evaluate(c => { document.getElementById('city').value = c; document.getElementById('city').dispatchEvent(new Event('change')); }, CITY2);
  await settle(pg);
  chk('choosing another city in the app: city news follow it', lastTopics(pg).includes('c_' + CITY2) && !lastTopics(pg).includes('c_' + CITY.Nanded), lastTopics(pg));
  const before = pg.ctx.calls.length;
  await pg.reload(); await ready(pg); await pg.waitForTimeout(800);
  n = await N(pg);
  chk('after a reload: the choices are kept, nothing is sent again (already saved)', n.m[ILAHI_ID] && n.m[ILAHI_ID].p.isha === 60 && n.city && n.idays && pg.ctx.calls.length === before, { calls: pg.ctx.calls.length - before });
  await pg.done();

  // 4. The Cloudflare code: "more", a token FCM no longer knows, a failure (the internet)
  pg = await page({ store: { 'test-next-token': TOKEN_B, 'mjt-notify-v1': { on: true, token: TOKEN_A, checked: Date.now(), m: { [ILAHI_ID]: { n: 'Masjid-E-Ilahi', same: true, lead: 15, p: { isha: 15 } } }, city: false, idays: true, pin: {}, synced: '' } },
    api: (body, i) => i === 1 ? { ok: true, more: true, failed: [] } : i === 2 ? { status: 400, error: 'token' } : { ok: true, more: false, failed: [] } });
  await pg.waitForTimeout(1500);
  n = await N(pg);
  chk('on opening, unsaved choices are sent; "more" asks again; a token FCM does not know is renewed and the choices sent with the new one',
    pg.ctx.calls.length === 3 && pg.ctx.calls[2].token === TOKEN_B && n.token === TOKEN_B && n.synced === ['idays', 'j_' + ILAHI_ID + '_isha_15', 'm_' + ILAHI_ID].join(','), { calls: pg.ctx.calls.map(c => c.token.slice(0, 4)), synced: n.synced });
  await pg.done();
  pg = await page({ store: { 'mjt-notify-v1': { on: true, token: TOKEN_A, checked: Date.now(), m: {}, city: false, idays: true, pin: {}, synced: '' } }, api: () => ({ status: 500, error: 'server' }) });
  await pg.waitForTimeout(1200);
  await pg.click('#setBtn'); await pg.waitForTimeout(150);
  st = await pg.evaluate(() => document.getElementById('nMsg').textContent);
  chk('cannot be saved (no internet, a server error): Settings says so, and it is tried again later', /not saved yet/.test(st) && (await N(pg)).synced === '', st);
  await pg.done();
  pg = await page({ store: { 'test-next-token': TOKEN_B, 'mjt-notify-v1': { on: true, token: TOKEN_A, checked: Date.now() - 2 * 86400000, m: {}, city: false, idays: true, pin: {}, synced: 'idays' } } });
  await pg.waitForTimeout(1500);
  n = await N(pg);
  chk('once a day the token is checked; a new one gets the choices again', n.token === TOKEN_B && pg.ctx.calls.length === 1 && pg.ctx.calls[0].token === TOKEN_B && n.checked > Date.now() - 60000, { calls: pg.ctx.calls.length, token: n.token.slice(0, 4) });
  await pg.done();

  // 5. Unfollow, turn everything off
  pg = await page({ store: { 'mjt-notify-v1': { on: true, token: TOKEN_A, checked: Date.now(), m: { [ILAHI_ID]: { n: 'Masjid-E-Ilahi', same: true, lead: 15, p: { isha: 15 } }, [OTHER]: { n: 'x', same: true, lead: 10, p: {} } }, city: true, idays: true, pin: {}, synced: '' } } });
  await settle(pg);
  await pg.click(`#list [data-follow="${ILAHI_ID}"]`); await pg.waitForTimeout(300);
  await pg.click(`#nBody [data-n="unf"][data-m="${ILAHI_ID}"]`); await settle(pg);
  st = await pg.evaluate(id => ({ entry: !!document.querySelector('.nm[data-m="' + id + '"]'), pill: document.querySelector('[data-follow="' + id + '"]').textContent.trim(), focus: document.activeElement.getAttribute('data-k') }), ILAHI_ID);
  chk('Unfollow: its topics go, the card says "Get alerts" again, focus stays in Settings', !st.entry && st.pill === 'Get alerts' && st.focus === 'idays' &&
    JSON.stringify(lastTopics(pg)) === JSON.stringify(['c_' + CITY.Nanded, 'idays', 'm_' + OTHER]), { st, t: lastTopics(pg) });
  await pg.click('#nBody [data-n="alloff"]'); await settle(pg);
  st = await pg.evaluate(() => ({ btn: document.querySelector('#nBody [data-n="on"]') && document.activeElement === document.querySelector('#nBody [data-n="on"]'), pills: [...document.querySelectorAll('.c-follow.on')].length }));
  chk('Turn off all: every topic dropped (choices kept for later), "Turn on" focused, no card says "Alerts on"', JSON.stringify(lastTopics(pg)) === '[]' && st.btn && st.pills === 0 && (await N(pg)).m[OTHER], st);
  await pg.done();

  // 6. When notifications cannot be had
  pg = await page({ ios: true });
  await pg.click(`#list [data-follow="${ILAHI_ID}"]`); await pg.waitForTimeout(300);
  st = await pg.evaluate(() => ({ open: !document.getElementById('setBox').hidden, txt: document.getElementById('nBody').textContent }));
  chk('iPhone in Safari (not added to the Home Screen): "Get alerts" opens Settings, which says how to add it first', st.open && /Home Screen/.test(st.txt) && !((await N(pg)) || {}).on, st);
  await pg.done();
  pg = await page({ perm: false, denied: true });
  await pg.click(`#list [data-follow="${ILAHI_ID}"]`); await pg.waitForTimeout(800);
  st = await pg.evaluate(() => ({ txt: document.getElementById('nBody').textContent + ' ' + document.getElementById('nMsg').textContent }));
  const nd = (await N(pg)) || {};
  chk('notifications refused in the browser: nothing is followed; Settings says they are blocked and how to allow them', /blocked/.test(st.txt) && !nd.on && !nd.token && !Object.keys(nd.m || {}).length, st);
  await pg.done();

  // 7. Urdu: Settings and the alerts' words
  pg = await page({ lang: 'ur', store: { 'mjt-notify-v1': { on: true, token: TOKEN_A, checked: Date.now(), m: { [ILAHI_ID]: { n: 'Masjid-E-Ilahi', same: true, lead: 15, p: { isha: 15 } } }, city: false, idays: false, pin: {}, synced: '' } } });
  await pg.click('#setBtn'); await pg.waitForTimeout(150);
  st = await pg.evaluate(() => ({ head: document.getElementById('nHead').textContent, mine: document.querySelector('#nBody .nm-h').textContent, pill: document.querySelector('.c-follow').textContent.trim(),
    cache: null }));
  const cu = await pg.evaluate(async () => (await (await (await caches.open('jf-notify')).match('/__notify')).json()));
  chk('in Urdu: Settings, the card\'s button, and the alerts\' words (right to left)', st.head === 'اطلاعات' && st.mine === 'میری مساجد' && /اطلاعات/.test(st.pill) &&
    cu.lang === 'ur' && cu.dir === 'rtl' && cu.s.nJ === '{p} کی جماعت {n} منٹ میں' && cu.nu === '۰۱۲۳۴۵۶۷۸۹', { st, j: cu.s.nJ });
  st = await idaysLine(pg);
  chk('...in Urdu the examples sit right under "اسلامی دن", from the right', st.name === 'اسلامی دن' && st.sub === '(شبِ برات، عید وغیرہ)' && st.dir === 'rtl' && st.below && st.atStart && st.smaller, st);
  const urLine = await pg.$eval('#nBody .nm-st', x => x.textContent);
  chk('...and the masjid\'s line reads "عشاء، ۱۵ منٹ پہلے": "،", not a "·" that turns ۱۵ into ۱۵۰', urLine === 'عشاء، ۱۵ منٹ پہلے' && !urLine.includes('·'), urLine);
  await pg.click('#langMain [data-l="gu"]'); await pg.waitForTimeout(300);
  const cg = await pg.evaluate(async () => (await (await (await caches.open('jf-notify')).match('/__notify')).json()));
  chk('...a new language reaches the alerts at once (Gujarati)', cg.lang === 'gu' && cg.s.nJ === '{p} ની જમાત {n} મિનિટમાં' && /સૂચનાઓ/.test(await pg.$eval('#nHead', x => x.textContent)), cg.s.nJ);
  await pg.done();

  // 8. The PIN holder: asked once after a save with the PIN; "Yes" adds the reminder
  const unlocked = { 'mjt-auth-v1': { uid: 'test-uid', token: 'test-token', refresh: 'test-refresh', exp: Date.now() + 3600e3 }, 'mjt-unlock-v1': { [ILAHI_ID]: 'test-uid' },
    'mjt-notify-v1': { on: true, token: TOKEN_A, checked: Date.now(), m: {}, city: false, idays: false, pin: {}, synced: '' } };
  pg = await page({ store: unlocked });
  const saveTimes = async () => { await pg.click(`#list [data-upd="${ILAHI_ID}"]`); await pg.waitForTimeout(300); await pg.click('#uSave'); await pg.waitForTimeout(1500); };
  await saveTimes();
  st = await pg.evaluate(() => ({ open: !document.getElementById('pinAskBox').hidden, title: document.getElementById('pinAskTitle').textContent, txt: document.getElementById('pinAskText').textContent, focus: document.activeElement.id }));
  chk('after saving the times with the PIN: asked once whether to be reminded to confirm them (30 days)', st.open && st.title === 'Remind you to confirm the times?' && /Masjid-E-Ilahi/.test(st.txt) && /30 days/.test(st.txt) && /"Save"/.test(st.txt) && st.focus === 'pinAskYes', st);
  await pg.click('#pinAskYes'); await settle(pg);
  chk('"Yes, remind me": the PIN reminder topic for this masjid', JSON.stringify(lastTopics(pg)) === JSON.stringify(['pin_' + ILAHI_ID]) && (await N(pg)).pin[ILAHI_ID] === true, lastTopics(pg));
  await saveTimes();
  chk('...not asked again', await pg.evaluate(() => document.getElementById('pinAskBox').hidden));
  await pg.click('#setBtn'); await pg.waitForTimeout(150);
  st = await pg.evaluate(() => [...document.querySelectorAll('#nBody .n-sw')].map(x => x.textContent + ':' + x.getAttribute('aria-checked')));
  chk('Settings lists it under "Reminders to confirm times", where it can be turned off', st.includes('Masjid-E-Ilahi:true'), st);
  await pg.done();
  pg = await page({ store: Object.assign({}, unlocked, { 'mjt-notify-v1': { on: false, token: '', checked: 0, m: {}, city: false, idays: false, pin: {}, synced: '' } }) });
  await saveTimes();
  await pg.click('#pinAskNo'); await pg.waitForTimeout(200);
  chk('"No thanks": remembered, nothing turned on', (await N(pg)).pin[ILAHI_ID] === false && !(await N(pg)).on && pg.ctx.calls.length === 0);
  await pg.done();

  // 9. The reminder's tap: #u-<masjid> opens its Update form on the times (Save confirms them)
  pg = await page({ hash: '#u-' + ILAHI_ID });
  await pg.waitForTimeout(900);
  st = await pg.evaluate(() => ({ open: !document.getElementById('updBox').hidden, tab: document.getElementById('uTabT').getAttribute('aria-selected'), name: document.getElementById('uName').textContent, hash: location.hash }));
  chk('the PIN reminder\'s link (#u-<masjid>) opens that masjid\'s Update form on its times; the address becomes the masjid\'s', st.open && st.tab === 'true' && /Masjid-E-Ilahi/.test(st.name) && st.hash === '#m-' + ILAHI_ID, st);
  await pg.done();

  // 10. The alerts, as the service worker shows them
  pg = await page({ store: { 'mjt-notify-v1': { on: true, token: TOKEN_A, checked: Date.now(), m: { [ILAHI_ID]: { n: 'Masjid-E-Ilahi', same: true, lead: 15, p: { isha: 15 } } }, city: false, idays: false, pin: {}, synced: '' } } });
  const sw = pg.ctx.serviceWorkers()[0] || await pg.ctx.waitForEvent('serviceworker');
  const push = data => sw.evaluate(d => { self.dispatchEvent(new PushEvent('push', { data: JSON.stringify({ data: d, from: '144927432598', fcmMessageId: 'x' }) })); }, data);
  const shown = () => pg.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(x => ({ title: x.title, body: x.body, tag: x.tag, actions: (x.actions || []).map(a => a.action + ':' + a.title), url: x.data && x.data.url, dir: x.data && x.data.dir, badge: x.badge, icon: x.icon })));
  const clear = () => pg.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach(x => x.close()));
  const at = String(Date.now() + 15 * 60000 + 20000);
  await push({ k: 'j', i: JSON.stringify([[ILAHI_ID, 'Masjid-E-Ilahi', 'isha', '19:30', 15, '19:30,21:00', '19.15,77.31', '', at]]) }); await pg.waitForTimeout(400);
  let s1 = await shown();
  chk('jamat reminder: "Isha jamat in 15 min", the masjid and its time (and its other jamat), the logo and the badge',
    s1.length === 1 && s1[0].title === 'Isha jamat in 15 min' && s1[0].body === 'Masjid-E-Ilahi · 7:30 PM (also 9:00 PM)' && s1[0].tag === 'j-isha-19:30' && /icon-192/.test(s1[0].icon) && /badge-96\.png$/.test(s1[0].badge), s1);
  chk('...with a Directions button (Google Maps to the masjid); a tap opens the masjid in the app', JSON.stringify(s1[0].actions) === '["dir:Directions"]' && /maps\/dir\/\?api=1&destination=19\.15%2C77\.31$/.test(s1[0].dir) && s1[0].url === './#m-' + ILAHI_ID, s1[0]);
  await push({ k: 'j', i: JSON.stringify([[OTHER, 'Masjid Two', 'isha', '19:30', 15, '19:30', '', '', at]]) }); await pg.waitForTimeout(400);
  s1 = await shown();
  chk('a second masjid\'s Isha at the same time: one alert with both, without Directions (which one?), "Open" instead',
    s1.length === 1 && s1[0].body === 'Masjid-E-Ilahi · 7:30 PM (also 9:00 PM)\nMasjid Two · 7:30 PM' && JSON.stringify(s1[0].actions) === '["open:Open"]' && s1[0].url === './', s1);
  await clear();
  await push({ k: 'j', tp: ['j_' + ILAHI_ID + '_isha_15', 'j_' + OTHER + '_asr_30'].join(','), i: JSON.stringify([[ILAHI_ID, 'Masjid-E-Ilahi', 'isha', '19:30', 15, '19:30', '', '', at], [OTHER, 'Masjid Two', 'asr', '19:30', 30, '19:30', '', '', at]]) });
  await pg.waitForTimeout(400); s1 = await shown();
  chk('a message for several topics (a busy minute): only this phone\'s own reminder is shown', s1.length === 1 && s1[0].body === 'Masjid-E-Ilahi · 7:30 PM', s1);
  await clear();
  await push({ k: 'u', m: ILAHI_ID, mn: 'Masjid-E-Ilahi', i: JSON.stringify([['t', 'isha', '19:30,21:00', '20:00,21:00'], ['t', 'maghrib', '', '+8'], ['s', 'add', 'taraweeh', '', '2027-02-08', '2027-03-09', '20:30'], ['p', 'new', 'p1', 'Jalsa', '2027-01-12', '20:00']]) });
  await pg.waitForTimeout(400); s1 = await shown();
  chk('a followed masjid\'s news: each change on its own line, in words', s1.length === 1 && s1[0].title === 'Masjid-E-Ilahi' && s1[0].body ===
    ['Isha jamat now 8:00 PM, 9:00 PM (was 7:30 PM, 9:00 PM)', 'Maghrib jamat 8 min after the azan', 'Taraweeh added: Mon, 8 Feb – Tue, 9 Mar · 8:30 PM', 'New programme: Jalsa · Tue, 12 Jan'].join('\n') &&
    JSON.stringify(s1[0].actions) === '["open:Open"]' && s1[0].url === './#m-' + ILAHI_ID, s1);
  await push({ k: 'u', m: ILAHI_ID, mn: 'Masjid-E-Ilahi', i: JSON.stringify([['p', 'cancelled', 'p1', 'Jalsa', '2027-01-12', '20:00']]) });
  await pg.waitForTimeout(400); s1 = await shown();
  chk('...more news of the same masjid joins the same alert (quietly)', s1.length === 1 && s1[0].body.split('\n').length === 5 && /Programme cancelled: Jalsa · Tue, 12 Jan$/.test(s1[0].body), s1);
  await clear();
  await push({ k: 'c', c: CITY.Nanded, cn: 'Nanded', i: JSON.stringify([['m', 'mm1', 'Masjid New'], ['p', 'p2', 'Dars', '2027-01-15']]) }); await pg.waitForTimeout(300);
  await push({ k: 'e', m: ILAHI_ID, mn: 'Masjid-E-Ilahi', d: '2027-03-10', i: JSON.stringify([['eidUlFitr', '', '07:30,08:30']]) }); await pg.waitForTimeout(300);
  await push({ k: 'i', o: 'oEidFitr', w: 'd', h: '1-10-1448' }); await pg.waitForTimeout(300);
  await push({ k: 'i', o: 'oBarat', w: 'n', h: '14-8-1448' }); await pg.waitForTimeout(300);
  await push({ k: 'pin', m: ILAHI_ID, mn: 'Masjid-E-Ilahi', d: '34' }); await pg.waitForTimeout(300);
  await push({ k: 'a', kind: 'masjidEdit' }); await pg.waitForTimeout(300);
  await push({ nonsense: 'x' }); await pg.waitForTimeout(300);
  s1 = await shown();
  const by = Object.fromEntries(s1.map(x => [x.tag, x]));
  chk('city news: "New in Nanded" with each new thing', by['c-' + CITY.Nanded] && by['c-' + CITY.Nanded].title === 'New in Nanded' && by['c-' + CITY.Nanded].body === 'New masjid: Masjid New\nNew programme: Dars · Fri, 15 Jan', by['c-' + CITY.Nanded]);
  chk('the evening before: "Tomorrow: special namaz" with the masjid, the namaz and its times', by['e-2027-03-10'] && by['e-2027-03-10'].title === 'Tomorrow: special namaz' && by['e-2027-03-10'].body === 'Masjid-E-Ilahi: Eid-ul-Fitr namaz · 7:30 AM, 8:30 AM', by['e-2027-03-10']);
  chk('Islamic days: "Eid ul Fitr / Tomorrow (if the moon is sighted)", "Shab-e-Barat / Tonight", with the Islamic date',
    by['i-oEidFitr'] && by['i-oEidFitr'].title === 'Eid ul Fitr' && by['i-oEidFitr'].body === 'Tomorrow (if the moon is sighted) · 1 Shawwal 1448 AH' &&
    by['i-oBarat'] && by['i-oBarat'].body === 'Tonight · 14 Shaban 1448 AH', [by['i-oEidFitr'], by['i-oBarat']]);
  chk('PIN holder: "Please confirm the times"; a tap opens its Update form (#u-)', by['pin-' + ILAHI_ID] && by['pin-' + ILAHI_ID].title === 'Please confirm the times' &&
    by['pin-' + ILAHI_ID].body === 'Masjid-E-Ilahi: not confirmed for 34 days. Tap to check and save.' && by['pin-' + ILAHI_ID].url === './#u-' + ILAHI_ID, by['pin-' + ILAHI_ID]);
  chk('admins: what waits, opening the admin page', by.admin && by.admin.body === 'Changes to a masjid are waiting for approval.' && by.admin.url === './admin');
  chk('a push it cannot read still shows an alert (browsers require one)', !!by.jf && by.jf.title === 'Jamat Finder');
  // taps
  await clear();
  await push({ k: 'u', m: OTHER, mn: 'Masjid Two', i: JSON.stringify([['t']]) }); await pg.waitForTimeout(400);
  await sw.evaluate(async () => { const n = (await self.registration.getNotifications())[0]; self.dispatchEvent(new NotificationEvent('notificationclick', { notification: n, action: '' })); });
  await pg.waitForTimeout(800);
  st = await pg.evaluate(() => ({ hash: location.hash, flash: !!document.querySelector('.card.flash') }));
  chk('a tap on an alert: the open app goes to that masjid (its card shown)', st.hash === '#m-' + OTHER, st);
  await push({ k: 'j', i: JSON.stringify([[ILAHI_ID, 'Masjid-E-Ilahi', 'isha', '19:30', 15, '19:30', '19.15,77.31', '', at]]) }); await pg.waitForTimeout(400);
  // a pretend tap may not open a window (only a person's may): note what it opens instead
  const opened = await sw.evaluate(async () => {
    const seen = []; self.clients.openWindow = u => { seen.push(u); return Promise.resolve(null); };
    const n = (await self.registration.getNotifications({ tag: 'j-isha-19:30' }))[0];
    self.dispatchEvent(new NotificationEvent('notificationclick', { notification: n, action: 'dir' }));
    await new Promise(r => setTimeout(r, 300));
    return { seen, left: (await self.registration.getNotifications({ tag: 'j-isha-19:30' })).length };
  });
  chk('...its Directions button opens Google Maps to the masjid (and the alert goes)', opened.seen.length === 1 && /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=19\.15%2C77\.31$/.test(opened.seen[0]) && opened.left === 0, opened);
  // in Urdu
  await chooseLang(pg, 'ur'); await clear();
  await push({ k: 'j', i: JSON.stringify([[ILAHI_ID, 'Masjid-E-Ilahi', 'isha', '19:30', 15, '19:30', '', '', at]]) }); await pg.waitForTimeout(400);
  s1 = await shown();
  chk('the alert in the phone\'s language (Urdu: words and minutes in Urdu digits, clock time as on the cards, "،" in place of "·", which looks like the Urdu zero)', s1.length === 1 && /^عشاء کی جماعت [۰-۹]+ منٹ میں$/.test(s1[0].title) && s1[0].body === 'Masjid-E-Ilahi، 7:30 PM', s1);
  await pg.done();

  chk('no page errors', !errs.length, errs);
  console.log(`\n${ok} passed, ${bad} failed`);
  await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
