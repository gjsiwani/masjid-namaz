// Programs & Gatherings: the Programs tab (#programs), its day-by-day list, the poster popup, "Show this masjid",
// the rule that a programme shows only for a masjid in the list that has namaz times, and the full message page.
const { chromium } = require('playwright');
const { serve, fbMock } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8796, BASE = `http://localhost:${PORT}/`;
const FULL = 'programs/jalsa-siddiq-e-akbar-2026-12-06.html';
(async () => {
  const srv = await serve(PORT); const b = await chromium.launch();
  // The page at an IST moment. opts: lang, w, h, hash ('#programs'), city, db (fb.html), edit (changes the served index.html)
  async function run(iso, opts = {}) {
    const ctx = await b.newContext({ viewport: { width: opts.w || 400, height: opts.h || 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(o => { try { localStorage.setItem('mjt-lang', o.lang); if (o.city) localStorage.setItem('mjt-city', o.city); } catch (e) {} }, { lang: opts.lang || 'en', city: opts.city || '' });
    if (opts.db) await ctx.route('https://fb.example.com/**', fbMock);
    if (opts.edit) await ctx.route(BASE, async route => { const r = await route.fetch(); route.fulfill({ response: r, body: opts.edit(await r.text()) }); });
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
  chk('opens on Namaz; the Programs tab shows 2 programmes in the next 7 days; no programme strip or tags on the masjid cards',
    v.namaz && !v.progs && v.hash === '' && v.current.join() === 'namaz,namaz' && v.badge === '2' && v.badgeSr === ', 2 in the next 7 days' && !v.oldStrip && !/Program (today|tomorrow)/.test(tagText), { v, tagText });
  await pg.click(await tab(pg, 'programs')); await pg.waitForTimeout(200); v = await view(pg);
  chk('Programs tab: address #programs, only the Programs view shown, both tab bars mark it, title and focus move to it',
    v.hash === '#programs' && v.progs && !v.namaz && v.current.join() === 'programs,programs' && /^Programs & Gatherings - Masjid Jamaat Times - Nanded$/.test(v.title) && v.focus === 'viewProgs', v);
  chk('Programs view: lead names the city, "2 upcoming", grouped by day: Today (Thu 3 Dec) and Sunday 6 Dec "in 3 days", each with its Islamic date',
    /masajid of Nanded/.test(v.lead) && v.count === '2 upcoming' && v.days.length === 2 &&
    v.days[0].today && /^Today, Thursday, 3 December 2026$/.test(v.days[0].h2) && v.days[0].tile === 'Dec 3' && /1448 AH$/.test(v.days[0].hijri) &&
    !v.days[1].today && /^Sunday, in 3 days, 6 December 2026$/.test(v.days[1].h2) && v.days[1].tile === 'Dec 6' && /1448 AH$/.test(v.days[1].hijri), v);
  const halqa = v.days[0].cards[0], jalsa = v.days[1].cards[0];
  chk('Halqa card: lit for today, time, masjid and area, "Every 2 weeks", poster loads, Directions opens maps in a new tab, "Show this masjid" names it',
    v.days[0].cards.length === 1 && halqa.now && halqa.title === 'Halqa-e-Zikr-e-Ilahi' && halqa.time === 'After Isha, 7:30 PM' && halqa.place === 'Masjid-E-Ilahi Hyder Bagh, Degloor Naka' &&
    halqa.every === 'Every 2 weeks' && !!halqa.poster && halqa.poster.loaded && halqa.poster.src === 'posters/halqa-zikr-e-ilahi.jpg' && halqa.poster.label === 'View full poster: Halqa-e-Zikr-e-Ilahi' &&
    /google\.com\/maps\/dir/.test(halqa.dir.href) && halqa.dir.target === '_blank' && halqa.go === ILAHI, halqa);
  chk('Jalsa card: one-off (no repeat line, no poster), "Read the full message" opens its page in the same tab',
    !jalsa.now && /^Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar$/.test(jalsa.title) && jalsa.place === 'Masjid-E-Ghousiya Waghi Road' && !jalsa.every && !jalsa.poster &&
    !!jalsa.full && jalsa.full.href === FULL && !jalsa.full.target && jalsa.full.text === 'Read the full message' && jalsa.go === GHOUSIYA, jalsa);
  // the poster popup
  await pg.click('.pc-media'); await pg.waitForTimeout(150);
  const pop = await pg.evaluate(() => ({ open: !document.getElementById('posterBox').hidden, title: document.getElementById('posterTitle').textContent, where: document.getElementById('posterWhere').textContent,
    img: document.getElementById('posterImg').getAttribute('src'), loaded: document.getElementById('posterImg').naturalWidth > 0, full: document.getElementById('posterOpen').getAttribute('href'),
    focus: document.activeElement.id, inert: document.querySelector('main').inert && document.querySelector('.tabs-bottom').inert }));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  const popShut = await pg.evaluate(() => ({ open: !document.getElementById('posterBox').hidden, back: document.activeElement.classList.contains('pc-media'), inert: document.querySelector('main').inert }));
  chk('poster popup: title, "masjid · date", the full poster and "Open full size"; focus on Close, page behind inert; Escape closes it and focus returns to the poster',
    pop.open && pop.title === 'Halqa-e-Zikr-e-Ilahi' && pop.where === 'Masjid-E-Ilahi · Thursday, 3 December 2026' && pop.img === 'posters/halqa-zikr-e-ilahi.jpg' && pop.loaded && pop.full === pop.img &&
    pop.focus === 'posterClose' && pop.inert && !popShut.open && popShut.back && !popShut.inert, { pop, popShut });
  await pg.click('.pc-media'); await pg.waitForTimeout(100); await pg.mouse.click(5, 5); await pg.waitForTimeout(100);
  chk('poster popup closes on a tap outside it', await pg.evaluate(() => document.getElementById('posterBox').hidden));
  // browser Back / Forward between the two views
  await pg.goBack(); await pg.waitForTimeout(150); const back = await view(pg);
  await pg.goForward(); await pg.waitForTimeout(150); const fwd = await view(pg);
  chk('Back returns to Namaz, Forward to Programs', back.namaz && !back.progs && back.hash === '' && back.current[0] === 'namaz' && /^Masjid Jamaat Times - Nanded$/.test(back.title) &&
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
  const fp = await pp.evaluate(() => ({ h1: document.querySelector('h1').textContent, theme: document.querySelector('meta[name="theme-color"]').content, icon: !!document.querySelector('link[rel="icon"][href="../icons/icon.svg"]'),
    logo: document.querySelector('.brand img').naturalWidth > 0, home: document.querySelector('.brand').getAttribute('href'),
    backs: [...document.querySelectorAll('a.back')].map(a => a.getAttribute('href') + ' ' + a.textContent.trim()), font: getComputedStyle(document.querySelector('.msg')).fontFamily, sideways: document.documentElement.scrollWidth > innerWidth }));
  chk('full message page: heading, site colours and icons, logo links home, two "Programs" links back (in the chosen language), no sideways scroll at 320 px',
    fp.h1 === 'Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar' && fp.theme === '#0D1238' && fp.icon && fp.logo && fp.home === '../' && fp.backs.length === 2 && fp.backs.every(x => x === '../#programs پروگرام') &&
    /Atkinson Hyperlegible Next/.test(fp.font) && !fp.sideways && !errs2.length, { fp, errs2 });
  await pp.click('.top a.back'); await pp.waitForTimeout(400);
  chk('"Programs" on the message page opens the site on the Programs view', /\/#programs$/.test(pp.url()) && await pp.evaluate(() => !document.getElementById('viewProgs').hidden && document.getElementById('viewNamaz').hidden), pp.url());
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
    v.days.length === 2 && !v.empty && await pg.inputValue('#pvCity') === 'Nanded' && await pg.inputValue('#city') === 'Nanded' && v.focus === 'pvCity' && /Nanded$/.test(v.title) && v.badge === '2', v);
  await pg.selectOption('#pvCity', 'Mumbra'); await pg.waitForTimeout(100);
  chk('the city picker on the Programs view changes the city everywhere', await pg.inputValue('#city') === 'Mumbra' && (await pg.textContent('#cityName')) === 'Mumbra' && !!(await view(pg)).empty && !pg.errs.length, pg.errs);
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

  // 9. saving timings while on the Programs view shows the saved masjid in the Namaz list
  pg = await run('2026-12-03T10:00:00Z', { db: true, hash: '#programs' });
  await pg.click('#adminBtn'); await pg.waitForTimeout(100);
  await pg.selectOption('#uMasjid', ILAHI); await pg.fill('#u-fajr', '5:55 AM'); await pg.click('#uSave'); await pg.waitForTimeout(300);
  v = await view(pg); c = await card(pg, ILAHI);
  chk('saving timings from the Programs view opens the Namaz view and lights up the masjid card', v.namaz && !v.progs && v.hash === '' && !!c && c.flash && !pg.errs.length, { v: { namaz: v.namaz, hash: v.hash }, c, errs: pg.errs });
  await pg.context().close();

  await b.close(); srv.close(); console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
