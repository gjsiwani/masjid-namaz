// Masjid list pages (10 masjids at a time, 9 when there are three columns, so the last row is full) and same-size cards when
// the list has more than one column.
const { chromium } = require('playwright'); const fs = require('fs'); const vm = require('vm');
const { INDEX, serve, dbMock, ready, data, CITY, pick, listOrder, setTime } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
// page buttons for a long list: first and last always, "…" for the ones left out, at most 7 in all (read from index.html)
const html = fs.readFileSync(INDEX, 'utf8'), from = html.indexOf('  function pageSlots('), to = html.indexOf('\n  }\n', from);
if (from < 0 || to < from) throw new Error('pageSlots not found in index.html');
const slots = vm.runInNewContext(html.slice(from, to + 4) + '; pageSlots;'), show = (cur, total) => slots(cur, total, 7).map(p => p === '…' ? p : p + 1).join(' ');
const slotCases = [[0, 5, '1 2 3 4 5'], [0, 7, '1 2 3 4 5 6 7'], [0, 9, '1 2 3 4 5 … 9'], [3, 9, '1 2 3 4 5 … 9'], [4, 9, '1 … 4 5 6 … 9'], [5, 9, '1 … 5 6 7 8 9'],
  [8, 9, '1 … 5 6 7 8 9'], [10, 20, '1 … 10 11 12 … 20']].filter(([cur, total, want]) => show(cur, total) !== want).map(([cur, total, want]) => ({ cur, total, want, got: show(cur, total) }));
// These tests are about the pager, so they run on the first 27 masjids of Nanded and the first 17 of Mumbra (by their place in
// the list): new masjids are added at the end of each list and must not change the page counts below. No programmes either
// (a badge on a card would change the tag strip).
const PAGED = (() => {
  const d = data(), keep = { [CITY.Nanded]: 27, [CITY.Mumbra]: 17 };
  Object.keys(d.masjid).forEach(id => { const m = d.masjid[id]; if (keep[m.city] && m.order > keep[m.city]) { delete d.masjid[id]; delete d.namaz[id]; } });
  d.programs = {};
  return d;
})();
(async () => {
  const srv = await serve(8797); const b = await chromium.launch();
  chk('page buttons for long lists: first and last always, "…" in between, never more than 7', !slotCases.length, slotCases);
  // the page on Wed 2 Dec 2026, 10 AM IST (or opts.time), in Nanded (27 masjids). Reduced motion unless asked, so the cards can be measured.
  // opts.save: the database accepts saves (any PIN). The list in list order, unless opts.nearest (the default: nearest time first).
  // opts.data: other data in place of PAGED.
  async function at(w, h, opts = {}) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: opts.motion ? 'no-preference' : 'reduce' });
    await ctx.addInitScript(l => { try { localStorage.setItem('mjt-lang', l); } catch (e) {} }, opts.lang || 'en');
    await dbMock(ctx, JSON.parse(JSON.stringify(opts.data || PAGED)), { writes: !!opts.save });
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
    await pg.clock.install({ time: new Date(opts.time || '2026-12-02T04:30:00Z') });
    await pg.goto('http://localhost:8797/'); await ready(pg);
    if (!opts.nearest) await listOrder(pg);
    return pg;
  }
  // what the list and the pager show right now
  const state = pg => pg.evaluate(() => {
    const list = document.getElementById('list'), pager = document.getElementById('pager'), box = el => el.getBoundingClientRect();
    const cards = [...list.querySelectorAll('.card')], rows = {};
    cards.forEach(c => { const k = Math.round(box(c).top); (rows[k] = rows[k] || []).push(c); });
    const inLine = (cs, sel, side) => new Set(cs.map(c => c.querySelector(sel)).filter(Boolean).map(e => Math.round(box(e)[side]))).size <= 1;
    const btn = sel => { const x = pager.querySelector(sel); return x && { off: x.disabled, name: x.textContent.trim(), w: Math.round(box(x).width), flip: getComputedStyle(x.querySelector('svg')).transform }; };
    const cur = pager.querySelector('[aria-current="page"]');
    return {
      count: document.getElementById('count').textContent.replace(/\u00a0/g, ' ').trim(), keys: cards.map(c => c.getAttribute('data-key')),
      nums: cards.map(c => c.querySelector('.num').textContent.trim()),
      pager: !pager.hidden, label: pager.getAttribute('aria-label'), compact: pager.classList.contains('compact'),
      buttons: [...pager.querySelectorAll('.pager-num')].map(x => x.textContent.trim()), cur: cur ? cur.textContent.trim() : '',
      curLabel: cur ? cur.getAttribute('aria-label') : '', info: ((pager.querySelector('.pager-info') || {}).textContent || '').trim(),
      prev: btn('.pager-prev'), next: btn('.pager-next'), focus: document.activeElement.id,
      multi: list.classList.contains('multi'), cols: getComputedStyle(list).gridTemplateColumns.split(' ').length,
      heights: cards.map(c => Math.round(box(c).height)), rows: Object.keys(rows).length,
      tagged: cards.filter(c => c.querySelector('.tags > :not(.num)')).length, tagRows: cards.filter(c => getComputedStyle(c.querySelector('.tags')).display !== 'contents').length,
      aligned: Object.values(rows).every(cs => inLine(cs, 'h2', 'top') && inLine(cs, '.more', 'top') && inLine(cs, '.btn.dir', 'top') && inLine(cs, '.card-foot', 'bottom')),
      sideways: document.documentElement.scrollWidth > innerWidth,
      pagerFits: [...pager.querySelectorAll('button, .pager-info')].every(e => box(e).left >= 0 && box(e).right <= innerWidth)
    };
  });
  const same = a => a.length > 0 && new Set(a).size === 1;
  const NUMS = n => Array.from({ length: n }, (_, i) => '#' + (i + 1)).join();

  // 1. laptop: three columns, 9 at a time (three full rows), cards all the same size
  let pg = await at(1440, 900), s = await state(pg);
  chk('laptop: 9 masjids, "Showing 1–9 of 27 masjids", page buttons 1 2 3 with 1 current and Previous off',
    s.keys.length === 9 && s.count === 'Showing 1–9 of 27 masjids' && s.pager && !s.compact && s.label === 'Masjid list pages' && s.buttons.join() === '1,2,3' &&
    s.cur === '1' && s.curLabel === 'Page 1' && s.prev.off && !s.next.off && s.prev.name === 'Previous' && s.next.name === 'Next' && s.pagerFits, s);
  chk('laptop: all 9 cards the same size, in 3 full rows (no card alone in the last row); names, Full Details, buttons and Last Updated in line across each row (no tags at 10 AM, so no empty tag strip)',
    s.multi && s.cols === 3 && same(s.heights) && s.rows === 3 && s.aligned && !s.tagged && !s.tagRows, { heights: s.heights, rows: s.rows, aligned: s.aligned, tagged: s.tagged, tagRows: s.tagRows });
  const nums = [...s.nums], keys = [...s.keys];
  await pg.click('#pager .pager-next'); s = await state(pg); nums.push(...s.nums); keys.push(...s.keys);
  chk('Next: masjids 10–18 on page 2, focus moves to the count above the list; no tag on this page, so no empty tag strip',
    s.count === 'Showing 10–18 of 27 masjids' && s.cur === '2' && !s.prev.off && !s.next.off && s.focus === 'count' && same(s.heights) && s.aligned && !s.tagged && !s.tagRows, s);
  await pg.click('#pager .pager-num[data-page="2"]'); s = await state(pg); nums.push(...s.nums); keys.push(...s.keys);
  chk('page 3: masjids 19–27, Next off; the 3 pages show all 27 masjids once each, in list order',
    s.count === 'Showing 19–27 of 27 masjids' && s.cur === '3' && s.next.off && !s.prev.off && nums.join() === NUMS(27) && new Set(keys).size === 27, { s, nums });
  await pg.clock.runFor(60000); s = await state(pg);
  chk('the list refreshes every minute and stays on page 3', s.cur === '3' && s.count === 'Showing 19–27 of 27 masjids' && s.keys.join() === keys.slice(18).join(), s);
  // opening Full Details makes only that row taller; closing it makes all cards the same size again
  const h0 = s.heights;
  await pg.locator('#list .card').first().locator('summary').click(); await pg.waitForTimeout(100);
  const h1 = (await state(pg)).heights;
  await pg.locator('#list .card').first().locator('summary').click(); await pg.waitForTimeout(100);
  const h2 = (await state(pg)).heights;
  chk('Full Details open: only its row grows, the other rows do not stretch; closed: all the same again',
    h1[0] > h0[0] && h1[1] === h1[0] && h1[2] === h1[0] && h1.slice(3).every(h => h <= h0[3] && h < h1[0]) && same(h2) && h2[0] === h0[0], { h0, h1, h2 });
  // anything that changes the list goes back to page 1
  await pg.click('.chip[data-p="isha"]'); s = await state(pg);
  chk('a namaz filter goes back to page 1', s.cur === '1' && s.count === 'Showing 1–9 of 27 masjids · Isha jamat', s);
  await pg.click('.chip[data-p="all"]'); await pg.click('#pager .pager-next');
  await pick(pg, 'sort', 'name'); s = await state(pg);
  chk('a new sort goes back to page 1', s.cur === '1' && s.count === 'Showing 1–9 of 27 masjids', s);
  await pick(pg, 'sort', 'order'); await pg.click('#pager .pager-next');
  await pg.fill('#q', 'hyder bagh'); s = await state(pg);
  chk('a search with 9 or fewer results: no pages, "Showing N masjids"', s.keys.length > 0 && s.keys.length <= 9 && !s.pager && s.count === `Showing ${s.keys.length} masjids`, s);
  await pg.fill('#q', ''); s = await state(pg);
  chk('clearing the search shows page 1 of all 27 again', s.pager && s.cur === '1' && s.count === 'Showing 1–9 of 27 masjids', s);
  await pg.click('#pager .pager-next'); await pick(pg, 'city', 'Mumbra'); s = await state(pg);
  chk('another city starts on page 1 (Mumbra: 17 masjids, pages 1 and 2)', s.cur === '1' && s.buttons.join() === '1,2' && s.count === 'Showing 1–9 of 17 masjids', s);
  await pick(pg, 'city', 'Nanded');
  // keyboard: Enter on Next turns the page and puts focus on the count
  await pg.focus('#pager .pager-next'); await pg.keyboard.press('Enter'); s = await state(pg);
  chk('keyboard: Enter on Next goes to page 2, focus on the count', s.cur === '2' && s.focus === 'count', s);
  // a smaller window: 10 at a time again (one or two columns); the first masjid on screen (#10) stays on the page
  await pg.setViewportSize({ width: 1024, height: 800 }); await pg.waitForTimeout(150); s = await state(pg);
  chk('1024 px: two columns, 10 at a time (5 full rows), the page with masjid #10 (1–10), cards the same size',
    s.cols === 2 && s.multi && s.keys.length === 10 && s.count === 'Showing 1–10 of 27 masjids' && s.cur === '1' && s.nums.includes('#10') && same(s.heights) && s.rows === 5 && s.aligned && s.pagerFits, s);
  await pg.setViewportSize({ width: 600, height: 800 }); await pg.waitForTimeout(150); s = await state(pg);
  chk('600 px: one column, 10 at a time, short pager "Page 1 of 3", still masjid #10; each card keeps its own height (#9 is taller, the others are not stretched to it)',
    s.cols === 1 && !s.multi && s.compact && s.info === 'Page 1 of 3' && s.count === 'Showing 1–10 of 27 masjids' && s.nums.includes('#10') && !same(s.heights) && s.pagerFits && !s.sideways, s);
  await pg.setViewportSize({ width: 1440, height: 900 }); await pg.waitForTimeout(150); s = await state(pg);
  chk('back to 1440 px: three columns, 9 at a time, page 2 again (masjids 10–18)',
    s.cols === 3 && s.multi && s.count === 'Showing 10–18 of 27 masjids' && s.cur === '2' && s.keys.length === 9 && same(s.heights) && s.rows === 3 && s.pagerFits, s);
  chk('no page errors (laptop)', !pg.errs.length, pg.errs);
  await pg.context().close();

  // 1:10 PM: most cards say "Zuhr jamaat in ... min", one does not; all keep the tag strip so the names stay in line
  pg = await at(1440, 900, { time: '2026-12-02T07:40:00Z' }); s = await state(pg);
  chk('some cards with a tag, some without: same size, names and buttons still in line',
    s.tagged > 0 && s.tagged < s.keys.length && s.tagRows === s.keys.length && same(s.heights) && s.aligned && !pg.errs.length, { tagged: s.tagged, tagRows: s.tagRows, heights: s.heights, aligned: s.aligned, errs: pg.errs });
  await pg.context().close();

  // 2. phones: "Page 1 of 3" between two round arrow buttons that still have a name for screen readers
  for (const [w, h, lang, info, prevName, nextName] of [[360, 800, 'en', 'Page 1 of 3', 'Previous', 'Next'], [320, 640, 'en', 'Page 1 of 3', 'Previous', 'Next'],
    [360, 800, 'ur', 'صفحہ 1 از 3', 'پچھلا', 'اگلا'], [320, 640, 'gu', 'પાનું 1 / 3', 'પાછળ', 'આગળ'], [320, 640, 'hing', 'Page 1 / 3', 'Pichhla', 'Agla']]) {
    pg = await at(w, h, { lang }); s = await state(pg);
    const okPage1 = s.keys.length === 10 && s.compact && !s.multi && s.info === info && s.prev.name === prevName && s.next.name === nextName &&
      s.prev.w === 48 && s.next.w === 48 && s.prev.off && !s.next.off && !s.buttons.length && s.pagerFits && !s.sideways;
    await pg.click('#pager .pager-next'); const s2 = await state(pg);
    chk(`${lang} ${w} px: 10 masjids, "${info}", arrow buttons, nothing off screen; Next shows the next 10`,
      okPage1 && s2.nums.join() === '#11,#12,#13,#14,#15,#16,#17,#18,#19,#20' && s2.focus === 'count' && !s2.prev.off && s2.pagerFits && !s2.sideways && !pg.errs.length, { s, s2, errs: pg.errs });
    await pg.context().close();
  }

  // 3. Urdu on a laptop: labels, count and the arrows turned for right-to-left
  pg = await at(1440, 900, { lang: 'ur' }); s = await state(pg);
  chk('Urdu: count, page labels and Previous / Next in Urdu, arrows point the right way',
    s.count === '27 میں سے 1 تا 9 مساجد نظر آ رہی ہیں' && s.label === 'مساجد کی فہرست کے صفحات' && s.curLabel === 'صفحہ 1' && s.prev.name === 'پچھلا' && s.next.name === 'اگلا' &&
    s.prev.flip === 'matrix(-1, 0, 0, 1, 0, 0)' && s.next.flip === 'matrix(-1, 0, 0, 1, 0, 0)' && s.pagerFits && !s.sideways, s);
  await pg.click('#pager .pager-next');
  await pg.click('#langBtn'); await pg.waitForTimeout(60); await pg.click('.lang-opt[data-l="en"]'); await pg.waitForTimeout(150); s = await state(pg);
  chk('changing the language keeps the page and changes the labels',
    s.cur === '2' && s.count === 'Showing 10–18 of 27 masjids' && s.label === 'Masjid list pages' && s.prev.name === 'Previous' && s.prev.flip === 'none' && !pg.errs.length, { s, errs: pg.errs });
  await pg.context().close();

  // 4. motion: a new page brings its cards in from the first one again; the minute refresh does not animate
  //    (only the cards' own entrance animations count, not hover transitions)
  pg = await at(1440, 900, { motion: true }); await pg.waitForTimeout(1500);
  const cardAnims = () => pg.evaluate(() => document.getAnimations().filter(a => a instanceof CSSAnimation && a.effect && a.effect.target && a.effect.target.matches('#list .card')).length);
  await pg.click('#pager .pager-next');
  const mo = { anims: await cardAnims(), i: await pg.evaluate(() => [...document.querySelectorAll('#list .card')].map(c => c.style.getPropertyValue('--i')).join()) };
  await pg.mouse.move(1, 1); await pg.waitForTimeout(1600); await pg.clock.runFor(60000);
  const tickAnims = await cardAnims();
  chk('page 2 cards animate in order from the first (delay steps 0 to 8), not on the minute refresh', mo.anims === 9 && mo.i === '0,1,2,3,4,5,6,7,8' && tickAnims === 0 && !pg.errs.length, { mo, tickAnims, errs: pg.errs });
  await pg.context().close();

  // 5. saving timings for a masjid on a later page keeps that page and lights up its card (with the focus on it)
  pg = await at(1440, 900, { save: true });
  await pg.click('#pager .pager-num[data-page="2"]'); const target = (await state(pg)).keys[4];
  await pg.click(`#list [data-upd="${target}"]`); await pg.waitForSelector('#updBox:not([hidden])');
  await setTime(pg, 'fajr', '05:55'); await pg.fill('#u-pin', '123456'); await pg.click('#uSave');
  await pg.waitForSelector('#updBox', { state: 'hidden', timeout: 10000 }).catch(() => {}); await pg.waitForTimeout(300);
  s = await state(pg);
  const lit = await pg.evaluate(k => { const c = [...document.querySelectorAll('#list .card')].find(x => x.getAttribute('data-key') === k); return c ? { flash: c.classList.contains('flash'), fajr: c.textContent.includes('5:55'), focus: document.activeElement === c } : null; }, target);
  chk('after saving timings the list stays on the page of that masjid and lights up its card',
    s.cur === '3' && s.keys.includes(target) && !!lit && lit.flash && lit.fajr && lit.focus && await pg.evaluate(() => document.getElementById('updBox').hidden) && !pg.errs.length, { s, lit, errs: pg.errs });
  await pg.context().close();

  // 6. "Clear filters": shows only while a search, namaz or area filter is on, and clears all three at once
  pg = await at(390, 844);
  const filt = () => pg.evaluate(() => ({ clear: !document.getElementById('clearAll').hidden, q: document.getElementById('q').value, area: document.getElementById('area').value,
    chip: document.querySelector('.chip[aria-pressed="true"]').getAttribute('data-p'), sort: document.getElementById('sort').value, count: document.getElementById('count').textContent.replace(/\u00a0/g, ' ').trim(), focus: document.activeElement.getAttribute('data-p') || document.activeElement.id }));
  const f0 = await filt();
  await pg.fill('#q', 'masjid'); const f1 = await filt(); await pg.fill('#q', '');
  await pg.click('.chip[data-p="isha"]'); const f2 = await filt(); await pg.click('.chip[data-p="all"]');
  const area = await pg.evaluate(() => document.querySelector('#area option:nth-child(2)').value);
  await pick(pg, 'area', area); const f3 = await filt(); await pick(pg, 'area', 'all');
  await pick(pg, 'sort', 'name'); const f4 = await filt();
  chk('"Clear filters" is hidden with no filter on, shows for a search, a namaz or an area, but not for the sort order',
    !f0.clear && f1.clear && f2.clear && f3.clear && !f4.clear, { f0, f1, f2, f3, f4 });
  await pg.fill('#q', 'masjid'); await pg.click('.chip[data-p="isha"]'); await pick(pg, 'area', area);
  await pg.click('#clearAll'); await pg.waitForTimeout(100); const f5 = await filt();
  chk('"Clear filters" clears the search, the namaz and the area (not the sort), hides itself and puts the focus on "All"',
    !f5.clear && f5.q === '' && f5.area === 'all' && f5.chip === 'all' && f5.sort === 'name' && f5.focus === 'all' && /^Showing 1–10 of 27 masjids$/.test(f5.count) && !pg.errs.length, { f5, errs: pg.errs });
  await pg.context().close();

  // 7. the page's own dropdowns (city, sort, area, Programs city) instead of the browser's list
  pg = await at(390, 844, { nearest: true });
  const btns = () => pg.evaluate(() => ['city', 'sort', 'area', 'pvCity'].map(id => document.getElementById(id + 'Pick').textContent));
  const d0 = { btns: await btns(), sort: await pg.evaluate(() => document.getElementById('sort').value), hidden: await pg.evaluate(() => ['city', 'sort', 'area', 'pvCity'].every(id => document.getElementById(id).hidden)) };
  await pg.click('#cityPick'); await pg.waitForTimeout(150);
  const d1 = await pg.evaluate(() => ({ open: !document.getElementById('pickBox').hidden, title: document.getElementById('pickTitle').textContent, search: !document.getElementById('pickQ').hidden,
    opts: [...document.querySelectorAll('#pickList [data-v]')].map(x => [x.getAttribute('data-v'), x.getAttribute('aria-pressed') === 'true']), focus: document.activeElement.getAttribute('data-v') }));
  const NAME = id => Object.keys(CITY).find(n => CITY[n] === id) || id;
  d1.opts = d1.opts.map(([v, on]) => NAME(v) + (on ? '*' : '')).join(); d1.focus = NAME(d1.focus);
  chk('dropdowns are the page\'s own buttons (the browser lists stay hidden; the list is sorted by the nearest time unless another order is picked); city opens a popup with all three cities, the chosen one ticked and focused',
    JSON.stringify(d0.btns) === '["Nanded","Nearest Time","All Areas","Nanded"]' && d0.sort === 'time' && d0.hidden && d1.open && d1.title === 'Choose your city' && !d1.search && d1.opts === 'Nanded*,Mumbra,Palghar' && d1.focus === 'Nanded', { d0, d1 });
  await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(250);
  const d2 = await pg.evaluate(() => ({ open: !document.getElementById('pickBox').hidden, focus: document.activeElement.id, city: document.getElementById('city').value, nz: document.getElementById('nzCity').textContent }));
  chk('arrow key and Enter choose Mumbra: the popup closes, focus is back on the button, the page changes city (Programs city too)',
    !d2.open && d2.focus === 'cityPick' && d2.city === CITY.Mumbra && d2.nz === 'Mumbra' && JSON.stringify(await btns()) === '["Mumbra, Thane","Nearest Time","All Areas","Mumbra, Thane"]', { d2, btns: await btns() });
  await pg.click('#areaPick'); await pg.waitForTimeout(150);
  const many = await pg.evaluate(() => ({ search: !document.getElementById('pickQ').hidden, n: document.querySelectorAll('#pickList [data-v]').length }));
  await pg.fill('#pickQ', 'kausa'); await pg.waitForTimeout(80);
  const hits = await pg.evaluate(() => [...document.querySelectorAll('#pickList [data-v]')].filter(x => !x.hidden).map(x => x.getAttribute('data-v')));
  await pg.fill('#pickQ', 'zzzz'); await pg.waitForTimeout(80);
  const none = await pg.isVisible('#pickNone');
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(120);
  const d3 = await pg.evaluate(() => ({ open: !document.getElementById('pickBox').hidden, focus: document.activeElement.id }));
  chk('a long list (areas) has a search box that filters, says when nothing matches; Escape closes with the focus back on the button',
    many.search && many.n > 10 && hits.length > 0 && hits.every(v => /kausa/i.test(v)) && none && !d3.open && d3.focus === 'areaPick' && !pg.errs.length, { many, hits, none, d3, errs: pg.errs });
  await pg.context().close();

  // 8. Facilities: only what the city's masajid have (in the usual order); a facility shows only the masajid that have it; "Clear
  // filters", "Clear search and filters" and a new city reset it; a city where no masjid has a facility shows no Facilities picker
  const FACD = JSON.parse(JSON.stringify(PAGED));
  const nk = Object.keys(FACD.masjid).filter(k => FACD.masjid[k].city === CITY.Nanded).sort((x, y) => FACD.masjid[x].order - FACD.masjid[y].order);
  FACD.masjid[nk[0]].facilities = { women: true, parking: true }; FACD.masjid[nk[1]].facilities = { parking: true, ac: true }; FACD.masjid[nk[2]].facilities = { wudu: true, women: false };
  const fx = () => pg.evaluate(() => ({ shown: !document.querySelector('.sel-fac').hidden, lbl: document.getElementById('facLbl').textContent, btn: document.getElementById('facPick').textContent,
    opts: [...document.getElementById('fac').options].map(o => o.value + '=' + o.textContent), keys: [...document.querySelectorAll('#list .card')].map(c => c.getAttribute('data-key')),
    count: document.getElementById('count').textContent.replace(/\u00a0/g, ' ').trim(), clear: !document.getElementById('clearAll').hidden }));
  pg = await at(390, 844, { data: FACD });
  const x0 = await fx();
  chk('Facilities: a third picker, on "All Facilities", listing only what the city\'s masajid have, in the usual order',
    x0.shown && x0.lbl === 'Facilities' && x0.btn === 'All Facilities' && x0.opts.join() === 'all=All Facilities,women=Place for women,wudu=Wudu area,parking=Parking,ac=AC' && !x0.clear, x0);
  await pick(pg, 'fac', 'parking'); const x1 = await fx();
  chk('...choosing one shows only the masajid that have it, and "Clear filters" appears',
    x1.btn === 'Parking' && x1.keys.slice().sort().join() === [nk[0], nk[1]].sort().join() && x1.count === 'Showing 2 masjids' && x1.clear, x1);
  await pg.click('#clearAll'); await pg.waitForTimeout(100); const x2 = await fx();
  chk('..."Clear filters" puts it back on All Facilities', x2.btn === 'All Facilities' && /of 27 masjids$/.test(x2.count) && !x2.clear, x2);
  await pick(pg, 'fac', 'women'); await pg.fill('#q', 'zzzz'); await pg.waitForTimeout(150);
  const clearTxt = await pg.textContent('#clear'); await pg.click('#clear'); await pg.waitForTimeout(100); const x3 = await fx();
  chk('...nothing found: "Clear search and filters" clears the facility too', clearTxt === 'Clear search and filters' && x3.btn === 'All Facilities' && /of 27 masjids$/.test(x3.count), { clearTxt, x3 });
  await pick(pg, 'fac', 'wudu'); await pick(pg, 'city', 'Mumbra'); const x4 = await fx();
  chk('...a city where no masjid has a facility: no Facilities picker, and the filter is off', !x4.shown && x4.opts.join() === 'all=All Facilities' && /of 17 masjids$/.test(x4.count), x4);
  await pick(pg, 'city', 'Nanded'); const x5 = await fx();
  chk('...back in Nanded: the picker again, on All Facilities', x5.shown && x5.btn === 'All Facilities' && !pg.errs.length, { x5, errs: pg.errs });
  await pg.context().close();
  pg = await at(390, 844, { data: FACD, lang: 'ur' });
  const xu = await fx();
  chk('...in Urdu: the label, "all" and every facility in Urdu', xu.lbl === 'سہولیات' && xu.btn === 'تمام سہولیات' &&
    xu.opts.join() === 'all=تمام سہولیات,women=خواتین کے لیے جگہ,wudu=وضو خانہ,parking=پارکنگ,ac=اے سی', xu);
  await pg.context().close();
  pg = await at(1280, 900, { data: FACD });
  const lay = () => pg.evaluate(() => ({ chips: Math.round(document.querySelector('.filters').getBoundingClientRect().bottom),
    sels: [...document.querySelectorAll('.selects > .sel')].filter(e => !e.hidden).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.width)]; }) }));
  const l1 = await lay(); await pick(pg, 'city', 'Mumbra'); const l2 = await lay();
  chk('laptop: Sort, Area and Facilities side by side under the namaz buttons; without facilities Sort and Area share the row',
    l1.sels.length === 3 && new Set(l1.sels.map(x => x[0])).size === 1 && l1.sels[0][0] > l1.chips && Math.abs(l1.sels[0][1] - l1.sels[2][1]) <= 1 &&
    l2.sels.length === 2 && new Set(l2.sels.map(x => x[0])).size === 1 && l2.sels[0][1] > l1.sels[0][1] * 1.3, { l1, l2 });
  await pg.context().close();

  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
