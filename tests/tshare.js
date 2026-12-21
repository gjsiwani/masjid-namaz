// Share links. A link opens exactly what was shared: #p-<programme> opens that programme in the Programs tab (in its
// own city), #m-<masjid> opens that masjid's card. The Share button on a masjid card shares that masjid's jamat times
// with its link; the Share button on a programme shares the programme with its own link.
const { chromium } = require('playwright');
const { serve, dbMock, ready, data, CITY, masjidId } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8798, BASE = `http://localhost:${PORT}/`;
const NOW = '2026-12-14T11:00:00+05:30';
// The programmes these checks use (the real ones only in part 7), with known ids: a link is #p-<id>
const P = { halqa: 'aaaaaaaa-0001-4000-8000-000000000001', old: 'aaaaaaaa-0002-4000-8000-000000000002', bazme: 'aaaaaaaa-0003-4000-8000-000000000003', second: 'aaaaaaaa-0004-4000-8000-000000000004' };
const row = o => Object.assign({ status: 'scheduled', createdAt: 1764547200000, updatedAt: 1764547200000 }, o);
const FIXED = data();
FIXED.programs = {
  [P.halqa]: row({ masjid: masjidId('Masjid-E-Ilahi', 'Nanded'), city: CITY.Nanded, title: 'Halqa-e-Zikr-e-Ilahi', date: '2026-12-17', afterPrayer: 'isha', startTime: '19:30', note: 'Remembrance of Allah.' }),
  [P.old]: row({ masjid: masjidId('Masjid-E-Ilahi', 'Nanded'), city: CITY.Nanded, title: 'Old Jalsa', date: '2026-12-01', afterPrayer: 'isha', note: 'Already over.' }),
  [P.bazme]: row({ venue: { name: 'E-206 Ammar Colony', area: 'Near Ayaz Bungalow, Rashid Compound' }, city: CITY.Mumbra, title: 'Bazme Chishtiya', date: '2026-12-15', afterPrayer: 'isha', startTime: '20:45', note: 'Khatm-e-Khwajgaan.', posters: { p1: { path: 'posters/' + P.bazme + '/2026-12-15-bazme001.jpg' } } }),
  [P.second]: row({ venue: { name: 'E-206 Ammar Colony', area: 'Rashid Compound' }, city: CITY.Mumbra, title: 'Second the same day', date: '2026-12-15', afterPrayer: 'isha' })
};
(async () => {
  const srv = await serve(PORT); const b = await chromium.launch();
  async function run(opts = {}) {
    const ctx = await b.newContext({ viewport: { width: opts.w || 400, height: opts.h || 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(o => {
      try { localStorage.setItem('mjt-lang', o.lang); localStorage.setItem('mjt-city', o.city); } catch (e) {}
      window.__opened = []; window.open = u => { window.__opened.push(String(u)); return null; };
      try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) {}
    }, { lang: opts.lang || 'en', city: CITY[opts.city || 'Nanded'] });
    await dbMock(ctx, opts.real ? undefined : FIXED);
    const pg = await ctx.newPage(); pg.errs = [];
    pg.on('pageerror', e => pg.errs.push(e.message));
    await pg.clock.install({ time: new Date(NOW) });
    await pg.goto(BASE + (opts.hash || '')); await ready(pg); await pg.waitForTimeout(opts.wait || 900);
    return pg;
  }
  const state = pg => pg.evaluate(() => ({
    hash: location.hash, namaz: !document.getElementById('viewNamaz').hidden, progs: !document.getElementById('viewProgs').hidden,
    city: document.getElementById('city').value, flashProg: [...document.querySelectorAll('.pc.flash .pc-title')].map(e => e.textContent),
    flashCard: [...document.querySelectorAll('.card.flash')].map(c => c.getAttribute('data-key')),
    toast: (document.getElementById('toast').hidden ? '' : document.getElementById('toastMsg').textContent), over: document.documentElement.scrollWidth > innerWidth
  }));
  const opened = pg => pg.evaluate(() => window.__opened.slice());
  let pg, st;

  // 1. a programme link opens that programme, in its own city (the visitor's saved city is Nanded)
  pg = await run({ hash: '#p-' + P.bazme, city: 'Nanded' }); st = await state(pg);
  chk('programme link opens the Programs tab', st.progs && !st.namaz, st);
  chk('programme link switches to the programme\'s city', st.city === CITY.Mumbra, st.city);
  chk('programme link highlights that programme', st.flashProg.length === 1 && st.flashProg[0] === 'Bazme Chishtiya', st.flashProg);
  chk('programme link: no errors', pg.errs.length === 0, pg.errs);
  // two programmes at one place on one day get different links
  pg = await run({ hash: '#p-' + P.second, city: 'Nanded' }); st = await state(pg);
  chk('second programme at the same place and day has its own link', st.flashProg.length === 1 && st.flashProg[0] === 'Second the same day', st.flashProg);

  // 2. a programme that is already over: Programs tab of its city and a short message
  pg = await run({ hash: '#p-' + P.old, city: 'Mumbra' }); st = await state(pg);
  chk('past programme link opens the Programs tab in its city', st.progs && st.city === CITY.Nanded, st);
  chk('past programme link says it is over', /already taken place/.test(st.toast), st.toast);
  pg = await run({ hash: '#p-no-such-programme' }); st = await state(pg);
  chk('unknown programme link opens the Programs tab without errors', st.progs && pg.errs.length === 0, [st, pg.errs]);

  // 3. a masjid link opens that masjid's card
  pg = await run({ city: 'Mumbra' });
  const mk = await pg.evaluate(() => { const c = document.querySelectorAll('.card')[1]; return { key: c.getAttribute('data-key'), name: c.querySelector('h2').textContent }; });
  pg = await run({ hash: '#m-' + mk.key, city: 'Nanded' }); st = await state(pg);
  chk('masjid link opens the Namaz tab in the masjid\'s city', st.namaz && !st.progs && st.city === CITY.Mumbra, st);
  chk('masjid link highlights that masjid\'s card', st.flashCard.length === 1 && st.flashCard[0] === mk.key, [st.flashCard, mk.key]);
  pg = await run({ hash: '#m-no-such-masjid' }); st = await state(pg);
  chk('unknown masjid link opens the Namaz tab without errors', st.namaz && pg.errs.length === 0, [st, pg.errs]);

  // 4. a link pasted while the site is already open
  pg = await run({ city: 'Nanded' });
  await pg.evaluate(k => { location.hash = '#m-' + k; }, mk.key); await pg.waitForTimeout(900); st = await state(pg);
  chk('link opened inside a running page: right city and card', st.city === CITY.Mumbra && st.flashCard[0] === mk.key, st);
  await pg.evaluate(id => { location.hash = '#p-' + id; }, P.bazme); await pg.waitForTimeout(900); st = await state(pg);
  chk('link opened inside a running page: programme', st.progs && st.flashProg[0] === 'Bazme Chishtiya', st);

  // 5. Share on a programme: its own link at the end
  pg = await run({ hash: '#programs', city: 'Mumbra' });
  await pg.locator('.pc', { hasText: 'Bazme Chishtiya' }).locator('.btn.share').click(); await pg.waitForTimeout(200);
  let o = await opened(pg), txt = o[0] ? decodeURIComponent(o[0].split('text=')[1] || '') : '';
  chk('programme Share opens WhatsApp with the programme', /wa\.me/.test(o[0] || '') && /Bazme Chishtiya/.test(txt), o);
  chk('programme Share ends with the programme\'s own link', txt.trim().endsWith('https://jamatfinder.com/#p-' + P.bazme), txt);

  // 6. Share on a masjid card: that masjid's jamat times + its link
  pg = await run({ city: 'Mumbra' });
  const card = '.card[data-key="' + mk.key + '"]';
  chk('masjid card has a Share button', await pg.locator(card + ' .btn.mshare').count() === 1, 0);
  await pg.click(card + ' .btn.mshare'); await pg.waitForTimeout(200);
  o = await opened(pg); txt = o[0] ? decodeURIComponent(o[0].split('text=')[1] || '') : '';
  chk('masjid Share opens WhatsApp', /^https:\/\/wa\.me\/\?text=/.test(o[0] || ''), o);
  chk('masjid Share has the masjid name and city', txt.includes(mk.name) && /Mumbra/.test(txt), txt);
  chk('masjid Share has all five namaz times', ['Fajr', 'Zuhr', 'Asr', 'Maghrib', 'Isha'].every(n => new RegExp('^' + n + ': \\d{1,2}:\\d\\d (AM|PM)$', 'm').test(txt)), txt);
  chk('masjid Share ends with the masjid\'s own link', txt.trim().endsWith('https://jamatfinder.com/#m-' + mk.key), txt);
  pg = await run({ city: 'Mumbra', lang: 'ur' });
  await pg.click(card + ' .btn.mshare'); await pg.waitForTimeout(200);
  o = await opened(pg); txt = o[0] ? decodeURIComponent(o[0].split('text=')[1] || '') : '';
  chk('masjid Share in Urdu uses Urdu prayer names and the link', /فجر/.test(txt) && txt.includes('#m-' + mk.key), txt);
  chk('masjid Share: no errors', pg.errs.length === 0, pg.errs);

  // 7. every real programme has its own link, and each link opens its programme
  const links = [];
  for (const city of ['Nanded', 'Mumbra']) {
    pg = await run({ real: true, hash: '#programs', city });
    const n = await pg.locator('.pc').count();
    for (let i = 0; i < n; i++) {
      await pg.locator('.pc .btn.share').nth(i).click(); await pg.waitForTimeout(60);
    }
    for (const u of await opened(pg)) { const m = /#p-[a-z0-9-]+$/.exec(decodeURIComponent(u.split('text=')[1] || '').trim()); if (m) links.push({ city, hash: m[0] }); }
    chk('real programmes in ' + city + ': every card has a link', links.filter(l => l.city === city).length === n && n > 0, [n, links.length]);
  }
  chk('all real programme links are different', new Set(links.map(l => l.hash)).size === links.length, links.map(l => l.hash));
  let allOpen = true, bad1 = [];
  for (const l of links.slice(0, 8)) {
    pg = await run({ real: true, hash: l.hash, city: l.city === 'Nanded' ? 'Mumbra' : 'Nanded' }); st = await state(pg);
    if (!(st.progs && st.city === CITY[l.city] && st.flashProg.length === 1)) { allOpen = false; bad1.push([l.hash, st]); }
  }
  chk('real programme links open their programme in the right city', allOpen, bad1);

  // 8. layout: Share sits next to Edit in the card's one row of buttons, even on a 320 px phone; nothing overflows (320 px and 400 px)
  for (const w of [320, 400]) {
    pg = await run({ w, city: 'Nanded' });
    const r = await pg.evaluate(() => {
      const c = document.querySelector('.card'), s = c.querySelector('.btn.mshare').getBoundingClientRect(), u = c.querySelector('.btn.tedit'), ur = u && u.getBoundingClientRect(), cr = c.getBoundingClientRect();
      return { u: !!u, over: document.documentElement.scrollWidth > innerWidth, sIn: s.left >= cr.left - 1 && s.right <= cr.right + 1 && s.width >= 44 && s.height >= 44, sameRow: !!ur && Math.abs(ur.top - s.top) < 2, uIn: !!ur && ur.left >= cr.left - 1 && ur.right <= cr.right + 1 };
    });
    chk(`card buttons fit at ${w}px: Share next to Edit in one row, big enough to tap`, !r.over && r.sIn && r.sameRow && r.uIn && r.u, r);
  }
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
