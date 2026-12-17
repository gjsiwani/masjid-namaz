// Programs & Gatherings: the Programs tab (#programs), its day-by-day list, the poster popup, "Show this masjid",
// the rule that a programme shows only for a masjid in the list that has namaz times, and the full message page.
const { chromium } = require('playwright');
const { serve, fbMock, pick } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8796, BASE = `http://localhost:${PORT}/`;
const FULL = 'programs/jalsa-siddiq-e-akbar-2026-12-06.html';
// The tests below are about the feature, so they run on these two fixed programmes and not on the real list,
// which grows all the time (opts.real: true uses the real PROGRAMS of index.html).
const FIXED = "  var PROGRAMS = [\n" +
  "    { masjid: 'Masjid-E-Ilahi', city: 'Nanded', title: 'Halqa-e-Zikr-e-Ilahi', date: '2026-12-03', every: 14, time: 'After Isha, 7:30 PM',\n" +
  "      note: 'A gathering of remembrance of Allah. Held every other Thursday. Everyone is welcome.', image: 'posters/halqa-zikr-e-ilahi-2026-12-17.jpg' },\n" +
  "    { masjid: 'Masjid-E-Ghousiya', city: 'Nanded', title: 'Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar', date: '2026-12-06', time: 'After Isha',\n" +
  "      note: 'A grand jalsa on the Yaum-e-Wisal of Hazrat Abu Bakr Siddiq (RA). Speaker: Hazrat Allama Maulana Hafiz Qari Aarif Raza Sahab (Barahli). Niyaz after the jalsa. Everyone is invited.',\n" +
  "      full: 'programs/jalsa-siddiq-e-akbar-2026-12-06.html' }\n  ];";
const pin = (html, real) => real ? html : html.replace(/  var PROGRAMS = \[\n[\s\S]*?\n  \];/, () => FIXED);
(async () => {
  const srv = await serve(PORT); const b = await chromium.launch();
  // The page at an IST moment. opts: lang, w, h, hash ('#programs'), city, db (fb.html), edit (changes the served index.html)
  async function run(iso, opts = {}) {
    const ctx = await b.newContext({ viewport: { width: opts.w || 400, height: opts.h || 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(o => { try { localStorage.setItem('mjt-lang', o.lang); if (o.city) localStorage.setItem('mjt-city', o.city); } catch (e) {} }, { lang: opts.lang || 'en', city: opts.city || '' });
    if (opts.db) await ctx.route('https://fb.example.com/**', fbMock);
    await ctx.route(BASE, async route => { const r = await route.fetch(); const html = pin(await r.text(), opts.real); route.fulfill({ response: r, body: opts.edit ? opts.edit(html) : html }); });
    const pg = await ctx.newPage(); pg.errs = []; pg.warns = [];
    pg.on('pageerror', e => pg.errs.push(e.message));
    pg.on('console', m => { if (m.type() === 'warning') pg.warns.push(m.text()); });
    await pg.clock.install({ time: new Date(iso) });
    await pg.goto(BASE + (opts.db ? 'fb.html' : '') + (opts.hash || '')); await pg.waitForTimeout(400);
    return pg;
  }
  const navSel = pg => pg.evaluate(() => innerWidth >= 1024 ? '.tabs-top' : '.tabs-bottom');
  const tab = async (pg, v) => `${await navSel(pg)} .tab[data-view="${v}"]`;
  // what the two views and the Programs view show right now
  const view = pg => pg.evaluate(() => {
    const $ = id => document.getElementById(id), txt = el => el ? el.textContent.replace(/\s+/g, ' ').trim() : '', itxt = el => el ? el.innerText.replace(/\s+/g, ' ').trim() : '';
    const vis = el => !!el && !el.hidden && el.offsetParent !== null;
    const nav = innerWidth >= 1024 ? '.tabs-top' : '.tabs-bottom', badge = document.querySelector(nav + ' .tab-badge');
    return {
      hash: location.hash, title: document.title, focus: document.activeElement && (document.activeElement.id || document.activeElement.className),
      namaz: !$('viewNamaz').hidden, progs: !$('viewProgs').hidden, oldStrip: !!$('programs'),
      current: [...document.querySelectorAll('.tab[aria-current="page"]')].map(a => a.getAttribute('data-view')),
      badge: badge && !badge.hidden ? txt(badge.querySelector('[aria-hidden="true"]')) : '', badgeSr: badge && !badge.hidden ? txt(badge.querySelector('.vh')) : '',
      tabs: [...document.querySelectorAll(nav + ' .tab')].map(a => ({ name: txt(a.querySelector('.tab-name')), cut: a.querySelector('.tab-name').scrollWidth > a.querySelector('.tab-name').clientWidth + 1, h: Math.round(a.getBoundingClientRect().height) })),
      lead: txt($('pvLead')), count: txt($('pvCount')), empty: vis($('pvEmpty')) ? itxt($('pvEmpty')) : '',
      days: [...document.querySelectorAll('#pvList .pv-day')].map(d => ({
        today: d.classList.contains('today'), h2: txt(d.querySelector('.pv-dh')), tile: [...d.querySelectorAll('.pv-tile span')].map(txt).join(' '), hijri: txt(d.querySelector('.pv-hijri')),
        cards: [...d.querySelectorAll('.pc')].map(c => ({
          now: c.classList.contains('now'), title: txt(c.querySelector('.pc-title')), time: txt(c.querySelector('.pc-time')), place: itxt(c.querySelector('.pc-place')),
          every: txt(c.querySelector('.pc-rep')), full: c.querySelector('.pc-link') && { href: c.querySelector('.pc-link').getAttribute('href'), target: c.querySelector('.pc-link').getAttribute('target'), text: txt(c.querySelector('.pc-link')) },
          poster: c.querySelector('.pc-media img') && { src: c.querySelector('.pc-media img').getAttribute('src'), loaded: c.querySelector('.pc-media img').complete && c.querySelector('.pc-media img').naturalWidth > 0, label: c.querySelector('.pc-media').getAttribute('aria-label') },
          dir: c.querySelector('.btn.dir') && { href: c.querySelector('.btn.dir').getAttribute('href'), target: c.querySelector('.btn.dir').getAttribute('target') },
          go: c.querySelector('button[data-go]') && c.querySelector('button[data-go]').getAttribute('data-go')
        }))
      })),
      sideways: document.documentElement.scrollWidth > innerWidth
    };
  });
  // the masjid card for a key in the Namaz list (if it is on the page shown)
  const card = (pg, key) => pg.evaluate(k => {
    const c = [...document.querySelectorAll('#list .card')].find(x => x.getAttribute('data-key') === k);
    if (!c) return null;
    const r = c.getBoundingClientRect(), pager = document.querySelector('#pager .pager-info');
    return { flash: c.classList.contains('flash'), focused: document.activeElement === c, onScreen: r.bottom > 0 && r.top < innerHeight, page: pager ? pager.textContent.trim() : '' };
  }, key);
  const ILAHI = 'masjid-e-ilahi-hyder-bagh-degloor-naka', GHOUSIYA = 'masjid-e-ghousiya-waghi-road';

  // 1. Thu 3 Dec 2026, 3:30 PM IST: the Halqa is today, the Jalsa on Sunday
  let pg = await run('2026-12-03T10:00:00Z'), v = await view(pg);
  const tagText = await pg.evaluate(() => [...document.querySelectorAll('#list .card .tags')].map(t => t.textContent).join(' '));
  const strips = await pg.evaluate(() => [...document.querySelectorAll('#list .card .prog-strip')].map(x => x.closest('.card').querySelector('h2').textContent.trim() + ' = ' + x.querySelector('.ps-when').textContent + ' | ' + x.querySelector('.ps-title').textContent));
  chk('opens on Namaz; the Programs tab shows 2 programmes in the next 7 days; the masjid card with a programme says when and what in the card (Masjid-E-Ilahi: Program today), not as a tag; no old programme strip',
    v.namaz && !v.progs && v.hash === '' && v.current.join() === 'namaz,namaz' && v.badge === '2' && v.badgeSr === ', 2 in the next 7 days' && !v.oldStrip && !/Program today/.test(tagText) &&
    strips.length === 1 && /^Masjid-E-Ilahi = Program today/.test(strips[0]), { v, tagText, strips });
  await pg.click(await tab(pg, 'programs')); await pg.waitForTimeout(200); v = await view(pg);
  chk('Programs tab: address #programs, only the Programs view shown, both tab bars mark it, title and focus move to it',
    v.hash === '#programs' && v.progs && !v.namaz && v.current.join() === 'programs,programs' && /^Programs & Gatherings - Jamat Finder - Nanded$/.test(v.title) && v.focus === 'viewProgs', v);
  chk('Programs view: lead names the city, "2 upcoming", grouped by day: Today (Thu 3 Dec) and Sunday 6 Dec "in 3 days", each with its Islamic date',
    /masajid of Nanded/.test(v.lead) && v.count === '2 upcoming' && v.days.length === 2 &&
    v.days[0].today && /^Today, Thursday, 3 December 2026$/.test(v.days[0].h2) && v.days[0].tile === 'Dec 3' && /1448 AH$/.test(v.days[0].hijri) &&
    !v.days[1].today && /^Sunday, in 3 days, 6 December 2026$/.test(v.days[1].h2) && v.days[1].tile === 'Dec 6' && /1448 AH$/.test(v.days[1].hijri), v);
  const halqa = v.days[0].cards[0], jalsa = v.days[1].cards[0];
  chk('Halqa card: lit for today, time, masjid and area, "Every 2 weeks", poster loads, Directions opens maps in a new tab, "Show this masjid" names it',
    v.days[0].cards.length === 1 && halqa.now && halqa.title === 'Halqa-e-Zikr-e-Ilahi' && halqa.time === 'After Isha, 7:30 PM' && halqa.place === 'Masjid-E-Ilahi Hyder Bagh, Degloor Naka' &&
    halqa.every === 'Every 2 weeks' && !!halqa.poster && halqa.poster.loaded && halqa.poster.src === 'posters/halqa-zikr-e-ilahi-2026-12-17.jpg' && halqa.poster.label === 'View full poster: Halqa-e-Zikr-e-Ilahi' &&
    /google\.com\/maps\/dir/.test(halqa.dir.href) && halqa.dir.target === '_blank' && halqa.go === ILAHI, halqa);
  chk('Jalsa card: one-off (no repeat line, no poster), "Read the full message" opens its page in the same tab',
    !jalsa.now && /^Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar$/.test(jalsa.title) && jalsa.place === 'Masjid-E-Ghousiya Waghi Road' && !jalsa.every && !jalsa.poster &&
    !!jalsa.full && jalsa.full.href === FULL && !jalsa.full.target && jalsa.full.text === 'Read the full message' && jalsa.go === GHOUSIYA, jalsa);
  // the poster popup
  await pg.click('.pc-media'); await pg.waitForTimeout(150);
  const pop = await pg.evaluate(() => ({ open: !document.getElementById('posterBox').hidden, title: document.getElementById('posterTitle').textContent, where: document.getElementById('posterWhere').textContent.replace(/\u00a0/g, ' '),
    img: document.getElementById('posterImg').getAttribute('src'), loaded: document.getElementById('posterImg').naturalWidth > 0, full: document.getElementById('posterOpen').getAttribute('href'),
    focus: document.activeElement.id, inert: document.querySelector('main').inert && document.querySelector('.tabs-bottom').inert }));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  const popShut = await pg.evaluate(() => ({ open: !document.getElementById('posterBox').hidden, back: document.activeElement.classList.contains('pc-media'), inert: document.querySelector('main').inert }));
  chk('poster popup: title, "masjid · date", the full poster and "Open full size"; focus on Close, page behind inert; Escape closes it and focus returns to the poster',
    pop.open && pop.title === 'Halqa-e-Zikr-e-Ilahi' && pop.where === 'Masjid-E-Ilahi · Thursday, 3 December 2026' && pop.img === 'posters/halqa-zikr-e-ilahi-2026-12-17.jpg' && pop.loaded && pop.full === pop.img &&
    pop.focus === 'posterClose' && pop.inert && !popShut.open && popShut.back && !popShut.inert, { pop, popShut });
  await pg.click('.pc-media'); await pg.waitForTimeout(100); await pg.mouse.click(5, 5); await pg.waitForTimeout(100);
  chk('poster popup closes on a tap outside it', await pg.evaluate(() => document.getElementById('posterBox').hidden));
  // browser Back / Forward between the two views
  await pg.goBack(); await pg.waitForTimeout(150); const back = await view(pg);
  await pg.goForward(); await pg.waitForTimeout(150); const fwd = await view(pg);
  chk('Back returns to Namaz, Forward to Programs', back.namaz && !back.progs && back.hash === '' && back.current[0] === 'namaz' && /^Jamat Finder - Nanded$/.test(back.title) &&
    fwd.progs && fwd.hash === '#programs' && fwd.current[0] === 'programs', { back, fwd });
  // tapping the open tab again goes to the top, without a new history entry
  await pg.evaluate(() => window.scrollTo(0, 700)); const hl = await pg.evaluate(() => history.length);
  await pg.click(await tab(pg, 'programs')); await pg.waitForTimeout(150);
  chk('tapping the open tab again scrolls to the top and adds no history entry', await pg.evaluate(h => scrollY === 0 && history.length === h && location.hash === '#programs', hl));
  chk('no page errors, no sideways scroll (3 Dec)', !pg.errs.length && !v.sideways, pg.errs);

  // 2. "Show this masjid": back to the Namaz list, the search that hid the masjid is cleared, its page opens, the card lights up and gets focus
  await pg.click(await tab(pg, 'namaz')); await pg.fill('#q', 'Suleman'); await pg.waitForTimeout(100);
  await pg.click(await tab(pg, 'programs')); await pg.waitForTimeout(100);
  await pg.click(`.pc button[data-go="${GHOUSIYA}"]`); await pg.waitForTimeout(200);
  v = await view(pg); let c = await card(pg, GHOUSIYA);
  chk('"Show this masjid" (Masjid-E-Ghousiya, #16): Namaz view, search cleared, page 3 of 5 opened, card on screen, lit and focused',
    v.namaz && !v.progs && v.hash === '' && await pg.inputValue('#q') === '' && !!c && c.page === 'Page 3 of 5' && c.onScreen && c.flash && c.focused, { v, c });
  await pg.clock.runFor(61000); c = await card(pg, GHOUSIYA);
  chk('the minute refresh keeps the focus on that card', !!c && c.focused, c);
  await pg.goBack(); await pg.waitForTimeout(150);
  await pg.click(`.pc button[data-go="${ILAHI}"]`); await pg.waitForTimeout(200); c = await card(pg, ILAHI);
  chk('"Show this masjid" for Masjid-E-Ilahi (#1): page 1, lit and focused', !!c && c.page === 'Page 1 of 5' && c.flash && c.focused && !pg.errs.length, { c, errs: pg.errs });
  // a Ctrl / Cmd click opens the tab in a new browser tab and leaves this one as it is
  const [np] = await Promise.all([pg.context().waitForEvent('page'), pg.click(await tab(pg, 'programs'), { modifiers: ['ControlOrMeta'] })]);
  await np.waitForLoadState(); await pg.waitForTimeout(150);
  chk('Ctrl / Cmd click on the Programs tab opens #programs in a new tab, this one stays on Namaz', /#programs$/.test(np.url()) && (await view(pg)).namaz, np.url());
  await pg.context().close();

  // 3. the full message page: the message exactly as sent, in the site's design, with links back to Programs
  pg = await run('2026-12-05T10:00:00Z', { lang: 'ur', w: 320 });
  const pp = await pg.context().newPage(), errs2 = []; pp.on('pageerror', e => errs2.push(e.message));
  const resp = await pp.goto(BASE + FULL); await pp.waitForTimeout(200);
  const txt = await pp.textContent('.msg');
  chk('full message page opens and keeps the original text (Roman Urdu, Urdu, emoji)', resp.ok() && /JALSA/.test(txt) && /MASJIDE GAUSIYA WAGHI ROAD NANDED/.test(txt) && /انتظامی کمیٹی/.test(txt) && /6️⃣/.test(txt) && (await pp.locator('.msg strong').count()) >= 8, txt.slice(0, 80));
  const fp = await pp.evaluate(() => ({ h1: document.querySelector('h1').textContent, theme: document.querySelector('meta[name="theme-color"]').content, look: document.documentElement.dataset.theme + '/' + document.documentElement.dataset.mode, icon: !!document.querySelector('link[rel="icon"][href="../icons/icon-green.svg"]'),
    logo: document.querySelector('.brand img').naturalWidth > 0, home: document.querySelector('.brand').getAttribute('href'),
    backs: [...document.querySelectorAll('a.back')].map(a => a.getAttribute('href') + ' ' + a.textContent.trim()), font: getComputedStyle(document.querySelector('.msg')).fontFamily, sideways: document.documentElement.scrollWidth > innerWidth }));
  chk('full message page: heading, site colours (Green theme by day, 3:30 PM: the day sky, no sunset colours yet) and icons, logo links home, two "Programs" links back (in the chosen language), no sideways scroll at 320 px',
    fp.h1 === 'Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar' && fp.look === 'green/day' && fp.theme === '#abc4b5' && fp.icon && fp.logo && fp.home === '../' && fp.backs.length === 2 && fp.backs.every(x => x === '../#programs پروگرام') &&
    /Source Sans 3/.test(fp.font) && !fp.sideways && !errs2.length, { fp, errs2 });
  await pp.evaluate(() => localStorage.setItem('mjt-theme', 'classic')); await pp.reload(); await pp.waitForTimeout(200);
  const fc = await pp.evaluate(() => ({ look: document.documentElement.dataset.theme + '/' + document.documentElement.dataset.mode, theme: document.querySelector('meta[name="theme-color"]').content,
    logo: [...document.querySelectorAll('.brand img')].filter(i => getComputedStyle(i).display !== 'none').map(i => i.getAttribute('src')).join(), tab: document.querySelector('link[rel="icon"][type="image/svg+xml"]').getAttribute('href') }));
  chk('full message page follows the theme chosen on the site (Classic: navy logo, tab icon and colours)', fc.look === 'classic/day' && fc.theme === '#a3b6d1' && fc.logo === '../icons/icon.svg' && fc.tab === '../icons/icon.svg', fc);
  await pp.click('.top a.back'); await pp.waitForTimeout(400);
  chk('"Programs" on the message page opens the site on the Programs view', /\/#programs$/.test(pp.url()) && await pp.evaluate(() => !document.getElementById('viewProgs').hidden && document.getElementById('viewNamaz').hidden), pp.url());
  await pg.context().close();

  // 3b. the message page has the site's sky (sky.js): Sat 5 Dec, 6:20 AM (sunrise 6:39 AM): night colours under a dawn sky; 30 minutes later, by itself: day colours
  pg = await run('2026-12-05T00:50:00Z');
  const pd = await pg.context().newPage(), errs3 = []; pd.on('pageerror', e => errs3.push(e.message));
  await pd.goto(BASE + FULL); await pd.waitForTimeout(200);
  const sun = () => pd.evaluate(() => { const v = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    return { mode: document.documentElement.dataset.mode, night: +v('--night'), text: v('--text'), sky: v('--sky'), meta: document.querySelector('meta[name="theme-color"]').content }; });
  const dawn = await sun(); await pd.clock.runFor(30 * 60000); const morning = await sun();
  const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
  const lum = h => rgb(h).reduce((a, v, i) => a + [.2126, .7152, .0722][i] * ((v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 0);
  const top = x => (/#[0-9a-f]{6}/i.exec(x.sky) || [''])[0].toLowerCase();
  chk('message page: the site\'s sky by itself (6:20 AM: night colours, a rose dawn at the top, stars fading; 6:50 AM: day colours, a light morning sky), browser bar the colour of its top',
    dawn.mode === 'night' && dawn.text === '#EEF5F0' && dawn.night > 0 && dawn.night < 1 && rgb(dawn.meta)[0] > rgb(dawn.meta)[1] && lum(dawn.meta) < .06 && dawn.meta === top(dawn) &&
    morning.mode === 'day' && morning.text === '#0D1F18' && morning.night === 0 && lum(morning.meta) > .45 && morning.meta === top(morning) && !errs3.length, { dawn, morning, errs3 });
  await pg.context().close();

  // 4. dates: tomorrow, the next time a repeating programme comes, and the day it is on again
  pg = await run('2026-12-05T10:00:00Z', { hash: '#programs' }); v = await view(pg);   // Sat 5 Dec: Jalsa tomorrow, Halqa next on Thu 17 Dec
  chk('opening #programs shows the Programs view; Sat 5 Dec: Jalsa "Tomorrow", Halqa next on Thursday 17 Dec "in 12 days"; tab badge 1',
    v.progs && !v.namaz && v.current[0] === 'programs' && v.days.length === 2 && /^Tomorrow, Sunday, 6 December 2026$/.test(v.days[0].h2) && v.days[0].cards[0].go === GHOUSIYA &&
    /^Thursday, in 12 days, 17 December 2026$/.test(v.days[1].h2) && v.days[1].cards[0].title === 'Halqa-e-Zikr-e-Ilahi' && v.badge === '1' && v.badgeSr === ', 1 in the next 7 days' && !pg.errs.length, v);
  await pg.context().close();
  pg = await run('2026-12-08T10:00:00Z', { hash: '#programs' }); v = await view(pg);   // Tue 8 Dec: the Jalsa is over, the Halqa is 9 days away
  chk('Tue 8 Dec: the Jalsa is gone; only the Halqa (17 Dec, in 9 days); nothing in the next 7 days, so no tab badge',
    v.days.length === 1 && /^Thursday, in 9 days, 17 December 2026$/.test(v.days[0].h2) && v.count === '1 upcoming' && v.badge === '', v);
  await pg.context().close();
  pg = await run('2026-12-17T10:00:00Z', { hash: '#programs' }); v = await view(pg);   // Thu 17 Dec: the Halqa again
  chk('Thu 17 Dec: the Halqa is "Today" again', v.days.length === 1 && v.days[0].today && /^Today, Thursday, 17 December 2026$/.test(v.days[0].h2) && v.days[0].cards[0].now && v.badge === '1', v);
  await pg.context().close();
  pg = await run('2026-12-02T18:29:00Z', { hash: '#programs' }); v = await view(pg);   // Wed 2 Dec, 11:59 PM IST
  await pg.clock.runFor(61000); const v2 = await view(pg);
  chk('at midnight the list moves on by itself: the Halqa goes from "Tomorrow" to "Today"',
    /^Tomorrow, Thursday, 3 December 2026$/.test(v.days[0].h2) && /^Today, Thursday, 3 December 2026$/.test(v2.days[0].h2) && v2.days[0].today && v.badge === '2' && v2.badge === '2' && !pg.errs.length, { a: v.days[0], b: v2.days[0] });
  await pg.context().close();

  // 5. a city with no programmes: a clear message and a way to the city that has them
  pg = await run('2026-12-03T10:00:00Z', { city: 'Mumbra', hash: '#programs' }); v = await view(pg);
  chk('Mumbra: no list, "No upcoming programs in Mumbra", a button to Nanded with its 2 programmes, no tab badge',
    !v.days.length && /^No upcoming programs in Mumbra When a masjid announces a program, it will show here\. Programs in other cities Nanded 2$/i.test(v.empty) && v.count === '' && v.badge === '' &&
    /masajid of Mumbra/.test(v.lead) && /Mumbra$/.test(v.title), v);
  await pg.click('#pvEmpty button[data-city="Nanded"]'); await pg.waitForTimeout(150); v = await view(pg);
  chk('the Nanded button shows Nanded\'s programmes, the Namaz city picker follows, focus goes to the city picker',
    v.days.length === 2 && !v.empty && await pg.inputValue('#pvCity') === 'Nanded' && await pg.inputValue('#city') === 'Nanded' && v.focus === 'pvCityPick' && /Nanded$/.test(v.title) && v.badge === '2', v);
  await pick(pg, 'pvCity', 'Mumbra');
  chk('the city picker on the Programs view changes the city everywhere', await pg.inputValue('#city') === 'Mumbra' && (await pg.title()).endsWith(' - Mumbra') && !!(await view(pg)).empty && !pg.errs.length, pg.errs);
  await pg.context().close();

  // 6. the rule: a programme shows only for a masjid in the list that has namaz times (same name and city)
  const edit = html => {
    const city = "  C('Nanded', 'Nanded', [\n", list = '  var PROGRAMS = [\n';
    if (!html.includes(city) || !html.includes(list)) throw new Error('Nanded block or PROGRAMS not found in index.html');
    return html.replace(city, city + "    M('Test Masjid Bina Waqt', 'Test Area'),\n").replace(list, list +
      "    { masjid: 'Test Masjid Bina Waqt', city: 'Nanded', title: 'NO-TIMES', date: '2026-12-04', time: 'After Isha' },\n" +
      "    { masjid: 'No Such Masjid', city: 'Nanded', title: 'NOT-IN-LIST', date: '2026-12-04', time: 'After Isha' },\n" +
      "    { masjid: 'Masjid-E-Ilahi', city: 'Mumbra', title: 'WRONG-CITY', date: '2026-12-04', time: 'After Isha' },\n" +
      "    { masjid: 'Masjid E Suleman', city: 'Nanded', title: 'PAST', date: '2026-12-01', time: 'After Isha' },\n" +
      "    { masjid: 'Masjid E Suleman', city: 'Nanded', title: 'ENDED', date: '2026-11-05', every: 7, until: '2026-11-30', time: 'After Isha' },\n" +
      "    { masjid: 'Masjid E Suleman', city: 'Nanded', title: 'WEEKLY', date: '2026-11-06', every: 7, time: 'After Juma' },\n");
  };
  pg = await run('2026-12-03T10:00:00Z', { edit, hash: '#programs' }); v = await view(pg);
  const titles = v.days.map(d => d.cards.map(x => x.title)).flat();
  const noTimes = await pg.evaluate(() => [...document.querySelectorAll('#list .card')].some(c => /Test Masjid Bina Waqt/.test(c.textContent)) || null);
  chk('not shown: a masjid without namaz times, a masjid not in the list, the wrong city, a past one-off, a repeat after its last date; shown: a weekly one on its next day',
    noTimes && titles.join() === 'Halqa-e-Zikr-e-Ilahi,WEEKLY,Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar' && /^Friday, 4 December 2026$/.test(v.days[1].h2.replace(/^Tomorrow, /, '')) &&
    v.days[1].cards[0].every === 'Every week' && v.count === '3 upcoming' && v.badge === '3', { noTimes, titles, days: v.days.map(d => d.h2) });
  chk('each programme that cannot be shown is named in the browser console', ['NO-TIMES', 'NOT-IN-LIST', 'WRONG-CITY'].every(t => pg.warns.some(w => w.includes('"' + t + '"'))) &&
    !pg.warns.some(w => /PAST|ENDED|WEEKLY/.test(w)) && !pg.errs.length, { warns: pg.warns, errs: pg.errs });
  await pg.context().close();

  // 7. languages and small phones: the tab names fit, nothing goes sideways
  for (const [lang, w, head, today] of [['hing', 360, 'Program aur Ijtima', 'Aaj'], ['ur', 360, 'پروگرام اور اجتماعات', 'آج'], ['gu', 320, 'કાર્યક્રમો અને મેળાવડા', 'આજે'], ['en', 320, 'Programs & Gatherings', 'Today']]) {
    pg = await run('2026-12-03T10:00:00Z', { lang, w, h: 700, hash: '#programs' }); v = await view(pg);
    const dir = await pg.evaluate(() => document.documentElement.dir), h1 = await pg.textContent('#pvTitle');
    chk(`${lang} ${w} px: Programs view in the language, tab names not cut off, tap targets at least 48 px, no sideways scroll`,
      h1 === head && v.days[0].h2.startsWith(today) && !/prog[A-Z]|tab[A-Z]/.test(JSON.stringify(v)) && v.tabs.every(x => !x.cut && x.h >= 48) &&
      dir === (lang === 'ur' ? 'rtl' : 'ltr') && !v.sideways && !pg.errs.length, { h1, v: { tabs: v.tabs, h2: v.days.map(d => d.h2), sideways: v.sideways }, dir, errs: pg.errs });
    await pg.context().close();
  }
  // the longest tab name (English "Programs") with a 2-digit count fits at every phone width; tab icons show from 360 px
  const many = html => html.replace('  var PROGRAMS = [\n', '  var PROGRAMS = [\n' + Array.from({ length: 10 }, (_, i) =>
    `    { masjid: 'Masjid E Suleman', city: 'Nanded', title: 'EXTRA ${i}', date: '2026-12-0${4 + i % 6}', time: 'After Isha' },\n`).join(''));
  pg = await run('2026-12-03T10:00:00Z', { w: 320, h: 700, hash: '#programs', edit: many });
  const fit = [];
  for (const w of [320, 340, 359, 360, 375, 390, 399, 400, 412, 430, 768]) {
    await pg.setViewportSize({ width: w, height: 700 }); await pg.waitForTimeout(50); v = await view(pg);
    const icon = await pg.evaluate(() => getComputedStyle(document.querySelector('.tabs-bottom .tab svg')).display !== 'none');
    fit.push({ w, badge: v.badge, cut: v.tabs.filter(x => x.cut).map(x => x.name), icon, sideways: v.sideways });
  }
  chk('English with a 2-digit count (12): tab names not cut off from 320 to 768 px, tab icons from 360 px, no sideways scroll',
    fit.every(f => f.badge === '12' && !f.cut.length && f.icon === (f.w >= 360) && !f.sideways) && !pg.errs.length, { fit, errs: pg.errs });
  await pg.context().close();

  // 8. laptop: tabs in the top bar, the date in its own column, the poster beside the details
  pg = await run('2026-12-03T10:00:00Z', { w: 1440, hash: '#programs' }); v = await view(pg);
  const lay = await pg.evaluate(() => ({ top: getComputedStyle(document.querySelector('.tabs-top')).display, bottom: getComputedStyle(document.querySelector('.tabs-bottom')).display,
    cols: getComputedStyle(document.querySelector('.pv-day')).gridTemplateColumns.split(' ').length, sticky: getComputedStyle(document.querySelector('.pv-date')).position,
    poster: getComputedStyle(document.querySelector('.pc.has-poster')).gridTemplateColumns.split(' ').length }));
  chk('laptop: tabs in the top bar (none at the bottom), the date column beside the cards (stays in view), poster beside the details',
    lay.top === 'grid' && lay.bottom === 'none' && lay.cols === 2 && lay.sticky === 'sticky' && lay.poster === 2 && v.tabs.every(x => !x.cut) && !v.sideways && !pg.errs.length, { lay, tabs: v.tabs });
  await pg.context().close();

  // 9. a masjid is updated only from its own card on the Namaz view: nothing to edit on the Programs view or in the top bar
  pg = await run('2026-12-03T10:00:00Z', { db: true, hash: '#programs' });
  const ed = await pg.evaluate(() => ({ progs: document.querySelectorAll('#viewProgs [data-upd]').length, top: !!document.getElementById('adminBtn'), namaz: document.querySelectorAll('#viewNamaz [data-upd]').length }));
  chk('no edit button on the Programs view or in the top bar; every masjid card on the Namaz view has one', ed.progs === 0 && !ed.top && ed.namaz > 0 && !pg.errs.length, { ed, errs: pg.errs });
  await pg.context().close();

  // 10. the Program Calendar: gold dots on the days with a program, tap a day to see its programs, "View details" goes to the card
  const cal = pg => pg.evaluate(() => {
    const $ = id => document.getElementById(id), box = $('pcalBox'), sel = box.querySelector('.cd[aria-pressed="true"]'), a = document.activeElement;
    const txt = el => el ? el.textContent.replace(/\s+/g, ' ').trim() : '', marked = [...box.querySelectorAll('button.cd.has-prog')];
    const dlg = box.querySelector('.dialog').getBoundingClientRect(), row = box.querySelector('.btn-row').getBoundingClientRect();
    return {
      open: !box.hidden, title: txt($('pcalTitle')), month: txt($('pcalMonth')), prevOff: $('pcalPrev').disabled, nextOff: $('pcalNext').disabled,
      marked: marked.map(c => +c.dataset.d), dots: Object.fromEntries(marked.map(c => [c.dataset.d, c.querySelectorAll('.cd-dots i').length])),
      past: [...box.querySelectorAll('.cd.past')].map(c => +txt(c.querySelector('.cd-g'))), sel: sel ? +sel.dataset.d : 0, label: sel ? sel.getAttribute('aria-label') : '',
      focus: a ? (a.dataset.d ? 'day ' + a.dataset.d : a.id || a.className) : '', day: txt(box.querySelector('.pcal-dh .cal-g')), rel: txt(box.querySelector('.pcal-dh .pv-in')), hijri: txt(box.querySelector('.pcal-day .cal-h')),
      items: [...box.querySelectorAll('.pcal-item')].map(i => ({ time: txt(i.querySelector('.pc-time')), title: txt(i.querySelector('.pcal-title')), place: [...i.querySelectorAll('.pc-place [dir]')].map(txt).join(' / '),
        every: txt(i.querySelector('.pc-rep')), thumb: !!i.querySelector('.pcal-thumb'), go: txt(i.querySelector('.pcal-go')) })),
      none: txt(box.querySelector('.pcal-none')), next: txt(box.querySelector('.pcal-next')), raw: (box.innerText.match(/prog[A-Z]\w+|calBtn|\{[a-z]\}/) || [''])[0],
      fits: dlg.left >= -1 && dlg.right <= innerWidth + 1 && box.scrollWidth <= box.clientWidth && row.bottom <= innerHeight + 1, sideways: document.documentElement.scrollWidth > innerWidth
    };
  });
  const day = (pg, d) => pg.click(`#pcalGrid button.cd[data-d="${d}"]`);
  pg = await run('2026-12-03T10:00:00Z', { hash: '#programs' });
  const btn = await pg.evaluate(() => { const b = document.getElementById('pvCalBtn'); return { shown: !b.hidden && b.offsetWidth > 0, text: b.textContent.trim() }; });
  await pg.click('#pvCalBtn'); await pg.waitForTimeout(250); let k = await cal(pg);
  chk('Calendar button opens the Program Calendar on the next program (today, 3 Dec); 3, 6, 17 and 31 Dec have a gold dot; past days and earlier months are closed',
    btn.shown && btn.text === 'Calendar' && k.open && k.title === 'Program Calendar Nanded' && k.month === 'December 2026' && k.marked.join() === '3,6,17,31' &&
    k.past.join() === '1,2' && k.sel === 3 && k.focus === 'day 3' && k.prevOff && !k.nextOff && !pg.errs.length, { btn, k, errs: pg.errs });
  chk('the chosen day shows its program (time, title, masjid and area, repeat, poster) with "View details", and the day is read out with the program name',
    k.day === 'Thursday, 3 December 2026' && k.rel === 'Today' && k.hijri === '22 Jumada al-Akhirah 1448 AH' && k.items.length === 1 && k.items[0].time === 'After Isha, 7:30 PM' &&
    k.items[0].title === 'Halqa-e-Zikr-e-Ilahi' && k.items[0].place === 'Masjid-E-Ilahi / Hyder Bagh, Degloor Naka' && k.items[0].every === 'Every 2 weeks' && k.items[0].thumb &&
    k.items[0].go === 'View details' && /Thursday, 3 December 2026, 22 Jumada al-Akhirah 1448 AH, Program: Halqa-e-Zikr-e-Ilahi$/.test(k.label), { day: k.day, rel: k.rel, hijri: k.hijri, items: k.items, label: k.label });
  await day(pg, 10); await pg.waitForTimeout(150); const k10 = await cal(pg);
  await pg.click('#pcalDay .pcal-next'); await pg.waitForTimeout(150); k = await cal(pg);
  chk('a day without a program says so and offers the next program day; tapping it opens that day',
    k10.sel === 10 && k10.focus === 'day 10' && k10.none === 'No program on this day.' && k10.next === 'Next program: Thursday, 17 December' && !k10.items.length &&
    k10.rel === 'in 7 days' && k.sel === 17 && k.focus === 'day 17' && k.items.length === 1 && k.items[0].title === 'Halqa-e-Zikr-e-Ilahi', { k10, k: { sel: k.sel, items: k.items } });
  await pg.click('#pcalNext'); await pg.waitForTimeout(150); k = await cal(pg);
  chk('next month (January 2027): the repeating program on 14 and 28 Jan, no closed days, both arrows open',
    k.month === 'January 2027' && k.marked.join() === '14,28' && !k.past.length && k.sel === 17 && !k.prevOff && !k.nextOff, { k });
  await pg.click('#pcalToday'); await pg.waitForTimeout(150);
  await pg.focus('#pcalGrid button.cd[data-d="3"]');
  const keys = [];
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'PageDown', 'PageUp']) { await pg.keyboard.press(key); await pg.waitForTimeout(60); k = await cal(pg); keys.push(key + ':' + k.month + ' ' + k.sel + ' ' + k.focus); }
  for (let i = 0; i < 15; i++) { await pg.keyboard.press('PageDown'); await pg.waitForTimeout(25); }
  k = await cal(pg);
  chk('keys: arrows move the day (not before today), Page Down / Up the month; it stops 12 months ahead (November 2027)',
    keys.join('|') === 'ArrowLeft:December 2026 3 day 3|ArrowRight:December 2026 4 day 4|ArrowDown:December 2026 11 day 11|PageDown:January 2027 11 day 11|PageUp:December 2026 11 day 11' &&
    k.month === 'November 2027' && k.nextOff && !k.prevOff && k.focus === 'day 11', { keys, k: { month: k.month, nextOff: k.nextOff, focus: k.focus } });
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(150); k = await cal(pg);
  chk('Escape closes the calendar and focus goes back to the Calendar button', !k.open && k.focus === 'pvCalBtn', { k: { open: k.open, focus: k.focus } });
  await pg.click('#pvCalBtn'); await pg.waitForTimeout(250); await day(pg, 6); await pg.waitForTimeout(150);
  await pg.click('#pcalDay .pcal-go'); await pg.waitForTimeout(700);
  const went = await pg.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect();
    return { closed: document.getElementById('pcalBox').hidden, isCard: a.classList.contains('pc'), flash: a.classList.contains('flash'), title: (a.querySelector('.pc-title') || {}).textContent, onScreen: r.top >= 0 && r.top < innerHeight }; });
  chk('"View details" closes the calendar and lights up that program in the list (with focus, on screen)', went.closed && went.isCard && went.flash && went.title === 'Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar' && went.onScreen && !pg.errs.length, { went, errs: pg.errs });
  await pg.context().close();
  pg = await run('2026-12-03T10:00:00Z', { hash: '#programs', city: 'Mumbra' });
  const mumbraBtn = await pg.evaluate(() => document.getElementById('pvCalBtn').hidden);
  chk('no Calendar button for a city with no programs (Mumbra)', mumbraBtn && !pg.errs.length, { mumbraBtn });
  await pg.context().close();
  // the calendar keeps the list's rule: a masjid without times, not in the list, or in another city never shows; a weekly one shows every week
  pg = await run('2026-12-03T10:00:00Z', { edit, hash: '#programs' });
  await pg.click('#pvCalBtn'); await pg.waitForTimeout(250); await day(pg, 4); await pg.waitForTimeout(150); k = await cal(pg);
  chk('calendar uses the same rule as the list: only the weekly program on 4 Dec (not the masjid without times, not in the list or in another city), and on every week after',
    k.marked.join() === '3,4,6,11,17,18,25,31' && k.items.map(x => x.title).join() === 'WEEKLY' && k.items[0].every === 'Every week', { marked: k.marked, items: k.items });
  await pg.context().close();
  pg = await run('2026-12-03T10:00:00Z', { edit: many, hash: '#programs' });
  await pg.click('#pvCalBtn'); await pg.waitForTimeout(250); await day(pg, 6); await pg.waitForTimeout(150); k = await cal(pg);
  chk('a busy day: one dot for each program (3 on 6 Dec), and all its programs listed in list order',
    JSON.stringify(k.dots) === JSON.stringify({ 3: 1, 4: 2, 5: 2, 6: 3, 7: 2, 8: 1, 9: 1, 17: 1, 31: 1 }) && k.items.map(x => x.title).join() === 'EXTRA 2,EXTRA 8,Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar', { dots: k.dots, items: k.items.map(x => x.title) });
  await pg.context().close();
  for (const [lang, w, h, title, next] of [['ur', 360, 740, 'پروگرام کیلنڈر Nanded', 4], ['gu', 320, 568, 'કાર્યક્રમ કેલેન્ડર Nanded', 4], ['hing', 360, 640, 'Program Calendar Nanded', 4]]) {
    pg = await run('2026-12-03T10:00:00Z', { lang, w, h, hash: '#programs' });
    await pg.click('#pvCalBtn'); await pg.waitForTimeout(250);
    await pg.keyboard.press(lang === 'ur' ? 'ArrowLeft' : 'ArrowRight'); await pg.waitForTimeout(80); k = await cal(pg);   /* Urdu: right to left, so the next day is to the left */
    chk(`${lang} ${w}x${h}: calendar in the language (no missing text), next day by arrow in the reading direction, fits the screen with Today / Close in view`,
      k.title === title && !k.raw && k.sel === next && k.focus === 'day ' + next && k.fits && !k.sideways && !pg.errs.length, { k: { title: k.title, raw: k.raw, sel: k.sel, focus: k.focus, fits: k.fits }, errs: pg.errs });
    await pg.context().close();
  }
  // small phone: tapping a day brings its program above the Today / Close buttons, and the tapped day stays in view
  pg = await run('2026-12-06T13:30:00Z', { w: 375, h: 667, hash: '#programs' });
  await pg.click('#pvCalBtn'); await pg.waitForTimeout(250); await day(pg, 17); await pg.waitForTimeout(150);
  const rv = await pg.evaluate(() => {
    const box = document.getElementById('pcalBox'), bar = box.querySelector('.btn-row').getBoundingClientRect().top, r = s => box.querySelector(s).getBoundingClientRect();
    const t = r('.pcal-title'), f = r('.pcal-foot'), s = r('.cd[aria-pressed="true"]');
    return { scrolled: box.scrollTop > 0, title: t.top >= 0 && t.bottom <= bar, details: f.bottom <= bar + 1, day: s.top >= 0 && s.bottom <= bar };
  });
  chk('small phone (375 x 667): tapping a day brings its program (title to "View details") above the Today / Close buttons, the tapped day stays in view',
    rv.scrolled && rv.title && rv.details && rv.day && !pg.errs.length, { rv, errs: pg.errs });
  await pg.context().close();

  // 9. the real list: the Urs of Khwaja Gareeb Nawaz at Masjid-E-Ilahi (13 Dec 2026) with its poster
  pg = await run('2026-12-13T14:00:00Z', { real: true, hash: '#programs' }); v = await view(pg);
  const urs = v.days.flatMap(d => d.cards.map(c => Object.assign({ today: d.today }, c))).find(c => /Khwaja Gareeb Nawaz/.test(c.title));
  chk('real list, Sun 13 Dec: the Urs of Khwaja Gareeb Nawaz is today at Masjid-E-Ilahi, After Isha 7:30 PM, with its poster',
    !!urs && urs.today && /Masjid-E-Ilahi/.test(urs.place) && /7:30 PM/.test(urs.time) && !!urs.poster && urs.poster.loaded && /urs-khwaja-gareeb-nawaz/.test(urs.poster.src) && !pg.errs.length, { urs, errs: pg.errs });
  await pg.context().close();

  // 10. a venue programme (no masjid), the programme strip on the masjid card, no banner, and Share
  const LIST10 = "  var PROGRAMS = [\n" +
    "    { venue: 'BK Function Hall', venueArea: 'Near Maltekdi Railway Bridge', city: 'Nanded', title: 'Test Conference', date: '2026-12-03', time: 'After Isha', note: 'A venue programme.', image: 'posters/halqa-zikr-e-ilahi-2026-12-17.jpg' },\n" +
    "    { masjid: 'Masjid-E-Ilahi', city: 'Nanded', title: 'Test Masjid Programme', date: '2026-12-04', time: 'After Isha' }\n  ];";
  pg = await run('2026-12-03T13:30:00Z', { edit: h => h.replace(/  var PROGRAMS = \[\n[\s\S]*?\n  \];/, () => LIST10) });
  const n10 = await pg.evaluate(() => ({ banner: !!document.getElementById('progBanner') || !!document.querySelector('.prog-banner'),
    strips: [...document.querySelectorAll('#list .prog-strip')].map(x => x.closest('.card').querySelector('h2').textContent.trim() + ' = ' + x.querySelector('.ps-when').textContent + ' | ' + x.querySelector('.ps-title').textContent) }));
  chk('venue programme today: no "programs today" banner; only the masjid with a programme (tomorrow) shows a strip, with when and what; the venue none',
    !n10.banner && n10.strips.length === 1 && n10.strips[0] === 'Masjid-E-Ilahi = Program tomorrow\u00a0· After Isha | Test Masjid Programme' && !pg.errs.length, { n10, errs: pg.errs });
  await pg.locator('.tab[data-view="programs"]:visible').first().click(); await pg.waitForTimeout(300);
  const vc = await pg.evaluate(() => {
    const c = [...document.querySelectorAll('#pvList .pc')].find(x => /Test Conference/.test(x.textContent)), dir = c && c.querySelector('.btn.dir');
    return { progs: !document.getElementById('viewProgs').hidden, hash: location.hash, place: c && c.querySelector('.pc-place').innerText.replace(/\s+/g, ' ').trim(), go: c && !!c.querySelector('[data-go]'), share: c && !!c.querySelector('[data-share]'),
      dir: dir && decodeURIComponent(dir.getAttribute('href')), pin: c && !!c.querySelector('.pc-place svg') };
  });
  chk('the Programs view: the venue card shows the hall and its address, a pin, Directions to the hall, Share, and no "Show this masjid"',
    vc.progs && vc.hash === '#programs' && /BK Function Hall Near Maltekdi Railway Bridge/.test(vc.place) && vc.go === false && vc.share && /destination=BK Function Hall Near Maltekdi Railway Bridge Nanded/.test(vc.dir) && vc.pin && !pg.errs.length, { vc, errs: pg.errs });
  // Share: the phone's share sheet when there is one (title, date, place and the site link), otherwise WhatsApp
  await pg.evaluate(() => { window.__sh = []; Object.defineProperty(navigator, 'share', { value: d => { window.__sh.push(d); return Promise.resolve(); }, configurable: true }); Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true }); });
  await pg.click('#pvList .pc[data-prog="0"] [data-share]'); await pg.waitForTimeout(300);
  const sh1 = await pg.evaluate(() => window.__sh);
  await pg.evaluate(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); window.__open = []; window.open = u => { window.__open.push(u); return null; }; });
  await pg.click('#pvList .pc[data-prog="0"] [data-share]'); await pg.waitForTimeout(200);
  const sh2 = await pg.evaluate(() => window.__open);
  chk('Share: the share sheet gets the title, date, place and the programme link; with no share sheet it opens WhatsApp with the same text',
    sh1.length === 1 && sh1[0].title === 'Test Conference' && /Thursday, 3 December 2026/.test(sh1[0].text) && /BK Function Hall/.test(sh1[0].text) && /Jamat Finder\nhttps:\/\/jamatfinder\.com\/#p-nanded-2026-12-03-bk-function-hall$/.test(sh1[0].text) &&
    sh2.length === 1 && /^https:\/\/wa\.me\/\?text=/.test(sh2[0]) && /jamatfinder\.com\/#p-nanded-2026-12-03-bk-function-hall/.test(decodeURIComponent(sh2[0])) && !pg.errs.length, { sh1, sh2, errs: pg.errs });
  // the strip on the masjid card jumps to that programme
  await pg.evaluate(() => { location.hash = ''; }); await pg.waitForTimeout(300);
  await pg.click('#list .prog-strip'); await pg.waitForTimeout(500);
  const jb = await pg.evaluate(() => ({ progs: !document.getElementById('viewProgs').hidden, flash: !!document.querySelector('#pvList .pc.flash'), title: (document.querySelector('#pvList .pc.flash .pc-title') || {}).textContent }));
  chk('tapping the strip on the masjid card opens Programs at that programme', jb.progs && jb.flash && jb.title === 'Test Masjid Programme' && !pg.errs.length, { jb, errs: pg.errs });
  await pg.context().close();

  await b.close(); srv.close(); console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
