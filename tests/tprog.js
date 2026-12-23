// Programs & Gatherings: the Programs tab (#programs), its day-by-day list, the poster popup, "Show this masjid",
// the rule that a programme shows only for a masjid in the list that has namaz times, and the full message page.
const { chromium } = require('playwright');
const { serve, dbMock, ready, listOrder, data, DATA, CITY, masjidId, pick } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8796, BASE = `http://localhost:${PORT}/`;
const ILAHI = masjidId('Masjid-E-Ilahi', 'Nanded'), GHOUSIYA = masjidId('Masjid-E-Ghousiya', 'Nanded'), SULEMAN = masjidId('Masjid E Suleman', 'Nanded');
const real = re => Object.values(DATA.programs).find(p => re.test(p.title));
const HALQA_POSTER = real(/^Halqa-e-Zikr-e-Ilahi$/).posters.p1.path;   // in Cloudflare's storage (the test server shows the test poster)
// The tests below are about the feature, so they run on these two fixed programmes and not on the real list, which grows
// all the time (opts.real: true uses the real data). opts.data(d) changes the data before the page reads it.
const ID = n => 'bbbbbbbb-' + String(n).padStart(4, '0') + '-4000-8000-000000000000';
const row = o => Object.assign({ status: 'scheduled', createdAt: 1764547200000, updatedAt: 1764547200000 }, o);
const FIXED = () => {
  const d = data();
  d.programs = {
    [ID(1)]: row({ masjid: ILAHI, city: CITY.Nanded, title: 'Halqa-e-Zikr-e-Ilahi', date: '2026-12-03', repeat: { everyDays: 14 }, afterPrayer: 'isha', startTime: '19:30',
      note: 'A gathering of remembrance of Allah. Held every other Thursday. Everyone is welcome.', posters: real(/^Halqa-e-Zikr-e-Ilahi$/).posters }),
    [ID(2)]: row({ masjid: GHOUSIYA, city: CITY.Nanded, title: 'Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar', date: '2026-12-06', afterPrayer: 'isha',
      note: 'A grand jalsa on the Yaum-e-Wisal of Hazrat Abu Bakr Siddiq (RA). Speaker: Hazrat Allama Maulana Hafiz Qari Aarif Raza Sahab (Barahli). Niyaz after the jalsa. Everyone is invited.',
      message: real(/Siddiq-e-Akbar/).message })
  };
  return d;
};
(async () => {
  const srv = await serve(PORT); const b = await chromium.launch();
  // The page at an IST moment. opts: lang, w, h, hash ('#programs'), city, real (the real programmes), data (changes the data)
  async function run(iso, opts = {}) {
    const ctx = await b.newContext({ viewport: { width: opts.w || 400, height: opts.h || 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(o => { try { localStorage.setItem('mjt-lang', o.lang); if (o.city) localStorage.setItem('mjt-city', o.city); } catch (e) {} }, { lang: opts.lang || 'en', city: CITY[opts.city] || '' });
    const d = opts.real ? data() : FIXED();
    if (opts.data) opts.data(d);
    await dbMock(ctx, d);
    const pg = await ctx.newPage(); pg.errs = [];
    pg.on('pageerror', e => pg.errs.push(e.message));
    await pg.clock.install({ time: new Date(iso) });
    await pg.goto(BASE + (opts.hash || '')); await ready(pg);
    await listOrder(pg);   /* the masajid in list order, so each is on the page these checks expect */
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
          now: c.classList.contains('now'), title: txt(c.querySelector('.pc-title')), time: txt(c.querySelector('.pc-time')), place: itxt(c.querySelector('.pc-place > span, .pc-go > span:first-child')),
          goTxt: txt(c.querySelector('.pc-go .go')), acts: [...c.querySelectorAll('.pc-actions .btn')].map(b => txt(b)).join(),
          every: txt(c.querySelector('.pc-rep')), msg: c.querySelector('.pc-msg') && { summary: txt(c.querySelector('.pc-msg summary')), open: c.querySelector('.pc-msg').open },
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
  chk('Halqa card: lit for today, time, masjid and area with "Show this masjid" under them, "Every 2 weeks", poster loads, the buttons Map, Directions, Edit, Share, Directions opens maps in a new tab',
    v.days[0].cards.length === 1 && halqa.now && halqa.title === 'Halqa-e-Zikr-e-Ilahi' && halqa.time === 'After Isha, 7:30 PM' && halqa.place === 'Masjid-E-Ilahi Hyder Bagh, Degloor Naka' &&
    halqa.every === 'Every 2 weeks' && !!halqa.poster && halqa.poster.loaded && halqa.poster.src === HALQA_POSTER && halqa.poster.label === 'View full poster: Halqa-e-Zikr-e-Ilahi' &&
    /google\.com\/maps\/dir/.test(halqa.dir.href) && halqa.dir.target === '_blank' && halqa.go === ILAHI && halqa.goTxt === 'Show this masjid' && halqa.acts === 'Map,Directions,Edit,Share', halqa);
  chk('Jalsa card: one-off (no repeat line, no poster), its full message folded inside the card under "Read the full message"',
    !jalsa.now && /^Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar$/.test(jalsa.title) && jalsa.place === 'Masjid-E-Ghousiya Waghi Road' && !jalsa.every && !jalsa.poster &&
    !!jalsa.msg && jalsa.msg.summary === 'Read the full message' && !jalsa.msg.open && jalsa.go === GHOUSIYA, jalsa);
  // the poster popup
  await pg.click('.pc-media'); await pg.waitForTimeout(150);
  const pop = await pg.evaluate(() => ({ open: !document.getElementById('posterBox').hidden, title: document.getElementById('posterTitle').textContent, where: document.getElementById('posterWhere').textContent.replace(/\u00a0/g, ' '),
    img: document.getElementById('posterImg').getAttribute('src'), loaded: document.getElementById('posterImg').naturalWidth > 0, full: document.getElementById('posterOpen').getAttribute('href'),
    focus: document.activeElement.id, inert: document.querySelector('main').inert && document.querySelector('.tabs-bottom').inert }));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  const popShut = await pg.evaluate(() => ({ open: !document.getElementById('posterBox').hidden, back: document.activeElement.classList.contains('pc-media'), inert: document.querySelector('main').inert }));
  chk('poster popup: title, "masjid · date", the full poster and "Open full size"; focus on Close, page behind inert; Escape closes it and focus returns to the poster',
    pop.open && pop.title === 'Halqa-e-Zikr-e-Ilahi' && pop.where === 'Masjid-E-Ilahi · Thursday, 3 December 2026' && pop.img === HALQA_POSTER && pop.loaded && pop.full === pop.img &&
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
  chk('"Show this masjid" (Masjid-E-Ghousiya, #16): Namaz view, search cleared, page 2 of 3 opened, card on screen, lit and focused',
    v.namaz && !v.progs && v.hash === '' && await pg.inputValue('#q') === '' && !!c && c.page === 'Page 2 of 3' && c.onScreen && c.flash && c.focused, { v, c });
  await pg.clock.runFor(61000); c = await card(pg, GHOUSIYA);
  chk('the minute refresh keeps the focus on that card', !!c && c.focused, c);
  await pg.goBack(); await pg.waitForTimeout(150);
  await pg.click(`.pc button[data-go="${ILAHI}"]`); await pg.waitForTimeout(200); c = await card(pg, ILAHI);
  chk('"Show this masjid" for Masjid-E-Ilahi (#1): page 1, lit and focused', !!c && c.page === 'Page 1 of 3' && c.flash && c.focused && !pg.errs.length, { c, errs: pg.errs });
  // a Ctrl / Cmd click opens the tab in a new browser tab and leaves this one as it is
  const [np] = await Promise.all([pg.context().waitForEvent('page'), pg.click(await tab(pg, 'programs'), { modifiers: ['ControlOrMeta'] })]);
  await np.waitForLoadState(); await pg.waitForTimeout(150);
  chk('Ctrl / Cmd click on the Programs tab opens #programs in a new tab, this one stays on Namaz', /#programs$/.test(np.url()) && (await view(pg)).namaz, np.url());
  await pg.context().close();

  // 3. the full message, folded inside the programme card: exactly as sent (*bold* in bold, its lines kept), in the chosen language
  pg = await run('2026-12-05T10:00:00Z', { lang: 'ur', w: 320, hash: '#programs' });
  const jc = pg.locator('#pvList .pc', { hasText: 'Siddiq-e-Akbar' });
  await jc.locator('.pc-msg summary').click(); await pg.waitForTimeout(150);
  const msg = await jc.locator('.pc-msg').evaluate(d => ({ open: d.open, text: d.querySelector('.pc-msg-t').innerText, strong: d.querySelectorAll('.pc-msg-t strong').length, br: d.querySelectorAll('.pc-msg-t br').length,
    summary: d.querySelector('summary').textContent.trim(), script: !!d.querySelector('.pc-msg-t script, .pc-msg-t img') }));
  chk('the full message opens inside the card and keeps the original text (Roman Urdu, Urdu, emoji), *bold* in bold, its lines; label in Urdu; no sideways scroll at 320 px',
    msg.open && /JALSA/.test(msg.text) && /MASJIDE GAUSIYA WAGHI ROAD NANDED/.test(msg.text) && /انتظامی کمیٹی/.test(msg.text) && /6️⃣/.test(msg.text) && msg.strong >= 8 && msg.br > 10 &&
    msg.summary === 'مکمل پیغام پڑھیں' && !msg.script && !(await view(pg)).sideways && !pg.errs.length, { msg, errs: pg.errs });
  await pg.context().close();
  pg = await run('2026-12-05T10:00:00Z', { hash: '#programs', data: d => { d.programs[ID(2)].message = '<img src=x onerror="window.__x=1">*Bold* line\nnext <b>line</b>'; } });
  await pg.locator('#pvList .pc', { hasText: 'Siddiq-e-Akbar' }).locator('.pc-msg summary').click(); await pg.waitForTimeout(150);
  const safe = await pg.evaluate(() => { const t = document.querySelector('.pc-msg-t'); return { img: !!t.querySelector('img, b'), strong: t.querySelector('strong') && t.querySelector('strong').textContent, text: t.textContent, x: !!window.__x }; });
  chk('the message is shown as text (no HTML from the database is run), only *bold* becomes bold',
    !safe.img && !safe.x && safe.strong === 'Bold' && /<img src=x/.test(safe.text) && /<b>line<\/b>/.test(safe.text), safe);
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
  await pg.click(`#pvEmpty button[data-city="${CITY.Nanded}"]`); await pg.waitForTimeout(150); v = await view(pg);
  chk('the Nanded button shows Nanded\'s programmes, the Namaz city picker follows, focus goes to the city picker',
    v.days.length === 2 && !v.empty && await pg.inputValue('#pvCity') === CITY.Nanded && await pg.inputValue('#city') === CITY.Nanded && v.focus === 'pvCityPick' && /Nanded$/.test(v.title) && v.badge === '2', v);
  await pick(pg, 'pvCity', 'Mumbra');
  chk('the city picker on the Programs view changes the city everywhere', await pg.inputValue('#city') === CITY.Mumbra && (await pg.title()).endsWith(' - Mumbra') && !!(await view(pg)).empty && !pg.errs.length, pg.errs);
  await pg.context().close();

  // 6. the rule: a programme shows only for a masjid in the list that has namaz times (same name and city)
  const TEST_M = 'cccccccc-0001-4000-8000-000000000000';
  const rule = d => {
    Object.keys(d.masjid).forEach(k => { if (d.masjid[k].city === CITY.Nanded) d.masjid[k].order++; });
    d.masjid[TEST_M] = { name: 'Test Masjid Bina Waqt', area: 'Test Area', city: CITY.Nanded, order: 1, status: 'active', createdAt: 1, updatedAt: 1 };   // first in the list, no namaz times
    Object.assign(d.programs, {
      [ID(11)]: row({ masjid: TEST_M, city: CITY.Nanded, title: 'NO-TIMES', date: '2026-12-04', afterPrayer: 'isha' }),
      [ID(12)]: row({ masjid: 'dddddddd-0000-4000-8000-000000000000', city: CITY.Nanded, title: 'NOT-IN-LIST', date: '2026-12-04', afterPrayer: 'isha' }),
      [ID(13)]: row({ masjid: ILAHI, city: CITY.Mumbra, title: 'WRONG-CITY', date: '2026-12-04', afterPrayer: 'isha' }),
      [ID(14)]: row({ masjid: SULEMAN, city: CITY.Nanded, title: 'PAST', date: '2026-12-01', afterPrayer: 'isha' }),
      [ID(15)]: row({ masjid: SULEMAN, city: CITY.Nanded, title: 'ENDED', date: '2026-11-05', repeat: { everyDays: 7, until: '2026-11-30' }, afterPrayer: 'isha' }),
      [ID(16)]: row({ masjid: SULEMAN, city: CITY.Nanded, title: 'WEEKLY', date: '2026-11-06', repeat: { everyDays: 7 }, afterPrayer: 'jumuah' }),
      [ID(17)]: row({ masjid: SULEMAN, city: CITY.Nanded, title: 'DELETED', date: '2026-12-04', afterPrayer: 'isha', status: 'deleted' })
    });
  };
  pg = await run('2026-12-03T10:00:00Z', { data: rule, hash: '#programs' }); v = await view(pg);
  const titles = v.days.map(d => d.cards.map(x => x.title)).flat();
  const noTimes = await pg.evaluate(() => [...document.querySelectorAll('#list .card')].some(c => /Test Masjid Bina Waqt/.test(c.textContent)) || null);
  chk('not shown: a masjid without namaz times, a masjid not in the list, the wrong city, a past one-off, a repeat after its last date, a deleted one; shown: a weekly one on its next day',
    noTimes && titles.join() === 'Halqa-e-Zikr-e-Ilahi,WEEKLY,Jalsa: Faizan-e-Hazrat Siddiq-e-Akbar' && /^Friday, 4 December 2026$/.test(v.days[1].h2.replace(/^Tomorrow, /, '')) &&
    v.days[1].cards[0].every === 'Every week' && v.count === '3 upcoming' && v.badge === '3', { noTimes, titles, days: v.days.map(d => d.h2) });
  chk('no page errors with programmes that cannot be shown', !pg.errs.length, pg.errs);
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
  const many = d => { for (let i = 0; i < 10; i++) d.programs[ID(30 + i)] = row({ masjid: SULEMAN, city: CITY.Nanded, title: 'EXTRA ' + i, date: '2026-12-0' + (4 + i % 6), afterPrayer: 'isha' }); };
  pg = await run('2026-12-03T10:00:00Z', { w: 320, h: 700, hash: '#programs', data: many });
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
  pg = await run('2026-12-03T10:00:00Z', { hash: '#programs' });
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
  pg = await run('2026-12-03T10:00:00Z', { data: rule, hash: '#programs' });
  await pg.click('#pvCalBtn'); await pg.waitForTimeout(250); await day(pg, 4); await pg.waitForTimeout(150); k = await cal(pg);
  chk('calendar uses the same rule as the list: only the weekly program on 4 Dec (not the masjid without times, not in the list or in another city), and on every week after',
    k.marked.join() === '3,4,6,11,17,18,25,31' && k.items.map(x => x.title).join() === 'WEEKLY' && k.items[0].every === 'Every week', { marked: k.marked, items: k.items });
  await pg.context().close();
  pg = await run('2026-12-03T10:00:00Z', { data: many, hash: '#programs' });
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
    !!urs && urs.today && /Masjid-E-Ilahi/.test(urs.place) && /7:30 PM/.test(urs.time) && !!urs.poster && urs.poster.loaded && urs.poster.src === real(/^Urs Hazrat Khwaja Gareeb Nawaz/).posters.p1.path && !pg.errs.length, { urs, errs: pg.errs });
  await pg.context().close();

  // 10. a venue programme (no masjid), the programme strip on the masjid card, no banner, and Share
  const LIST10 = d => { d.programs = {
    [ID(21)]: row({ venue: { name: 'BK Function Hall', area: 'Near Maltekdi Railway Bridge' }, city: CITY.Nanded, title: 'Test Conference', date: '2026-12-03', afterPrayer: 'isha', note: 'A venue programme.', posters: real(/^Halqa-e-Zikr-e-Ilahi$/).posters }),
    [ID(22)]: row({ masjid: ILAHI, city: CITY.Nanded, title: 'Test Masjid Programme', date: '2026-12-04', afterPrayer: 'isha' }) }; };
  pg = await run('2026-12-03T13:30:00Z', { data: LIST10 });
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
    sh1.length === 1 && sh1[0].title === 'Test Conference' && /Thursday, 3 December 2026/.test(sh1[0].text) && /BK Function Hall/.test(sh1[0].text) && sh1[0].text.endsWith('Jamat Finder\nhttps://jamatfinder.com/#p-' + ID(21)) &&
    sh2.length === 1 && /^https:\/\/wa\.me\/\?text=/.test(sh2[0]) && decodeURIComponent(sh2[0]).includes('jamatfinder.com/#p-' + ID(21)) && !pg.errs.length, { sh1, sh2, errs: pg.errs });
  // the strip on the masjid card jumps to that programme
  await pg.evaluate(() => { location.hash = ''; }); await pg.waitForTimeout(300);
  await pg.click('#list .prog-strip'); await pg.waitForTimeout(500);
  const jb = await pg.evaluate(() => ({ progs: !document.getElementById('viewProgs').hidden, flash: !!document.querySelector('#pvList .pc.flash'), title: (document.querySelector('#pvList .pc.flash .pc-title') || {}).textContent }));
  chk('tapping the strip on the masjid card opens Programs at that programme', jb.progs && jb.flash && jb.title === 'Test Masjid Programme' && !pg.errs.length, { jb, errs: pg.errs });
  await pg.context().close();

  await b.close(); srv.close(); console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
