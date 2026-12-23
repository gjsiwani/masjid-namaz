// Islamic date, today's namaz times, full-year timetable and calendar.
const { chromium } = require('playwright');
const { INDEX, serve, eachPage, pick, listOrder, dbMock, ready, data, CITY, ILAHI } = require('./helpers');
const fs = require('fs');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
(async () => {
  const srv = await serve(8793); const b = await chromium.launch();
  // the page at a fixed moment, optionally in another language / city / screen size
  async function at(iso, lang, city, ctxOpts) {
    const ctx = await b.newContext(Object.assign({ viewport: { width: 400, height: 900 } }, ctxOpts || {}));
    await dbMock(ctx);
    await ctx.addInitScript(([l, c]) => { try { if (l) localStorage.setItem('mjt-lang', l); if (c) localStorage.setItem('mjt-city', c); } catch (e) {} }, [lang || '', CITY[city] || '']);
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
    await pg.clock.install({ time: new Date(iso) });
    await pg.goto('http://localhost:8793/'); await ready(pg);
    return pg;
  }

  // 1. Islamic date: India is usually one day after Saudi (Umm al-Qura), so HIJRI_ADJUST = -1
  for (const [iso, want, what] of [
    ['2026-12-01T04:30:00Z', '20 Jumada al-Akhirah 1448 AH', 'on 1 Dec 2026'],
    ['2025-03-02T04:30:00Z', '1 Ramadan 1446 AH', 'India 1st Ramadan 1446 (2 Mar 2025)'],
    ['2025-03-31T04:30:00Z', '1 Shawwal 1446 AH', 'India Eid ul-Fitr 1446 (31 Mar 2025)'],
    ['2025-06-07T04:30:00Z', '10 Dhul Hijjah 1446 AH', 'India Eid ul-Adha 1446 (7 Jun 2025)']]) {
    const pg = await at(iso);
    const got = (await pg.textContent('#hijri')).trim();
    chk(`Islamic date ${what}: ${want}`, got === want && !pg.errs.length, { got, errs: pg.errs });
    await pg.context().close();
  }
  const ur = await at('2026-12-01T04:30:00Z', 'ur');
  const urTxt = (await ur.textContent('#hijri')).trim();
  chk('Islamic date in Urdu, in Urdu digits', urTxt === '۲۰ جمادی الثانی ۱۴۴۸ ہجری', urTxt);
  await ur.context().close();

  // 2. Today's namaz start times: within 1 minute of a reference
  //    (api.aladhan.com, method 1 = University of Islamic Sciences Karachi, school 1 = Hanafi, Asia/Kolkata)
  const REF = {
    Nanded: { '2026-11-26': ['05:18', '06:35', '12:08', '16:06', '17:41', '18:58'], '2026-06-21': ['04:21', '05:44', '12:22', '17:00', '19:01', '20:24'] },
    Mumbra: { '2026-11-26': ['05:35', '06:52', '12:25', '16:23', '17:58', '19:15'], '2026-06-21': ['04:38', '06:01', '12:40', '17:18', '19:18', '20:42'] }
  };
  const toMin = s => { const m = /(\d+):(\d+)\s*(AM|PM)?/.exec(s); let h = +m[1]; if (m[3]) h = h % 12 + (m[3] === 'PM' ? 12 : 0); return h * 60 + +m[2]; };
  for (const city of Object.keys(REF)) for (const day of Object.keys(REF[city])) {
    const pg = await at(day + 'T04:30:00Z', '', city);   // 10:00 AM IST
    const got = await pg.$$eval('#nzTimes .wq-t', els => els.map(e => e.textContent.trim()));
    const diffs = got.map((g, i) => toMin(g) - toMin(REF[city][day][i]));
    const title = (await pg.textContent('#nzCity')).trim();
    chk(`${city} ${day}: 6 start times within 1 min of reference`, got.length === 6 && diffs.every(d => Math.abs(d) <= 1) && title === city && !pg.errs.length, { got, diffs, title, errs: pg.errs });
    const next = await pg.$$eval('#nzTimes .wq.next', els => els.map(e => e.textContent));
    chk(`${city} ${day} 10 AM: next is Zuhr with a countdown`, next.length === 1 && /Zuhr/.test(next[0]) && /in \d/.test(next[0]), next);
    await pg.context().close();
  }
  const late = await at('2026-11-26T17:30:00Z');   // 11 PM IST, after Isha
  chk('after Isha nothing is marked next', (await late.$$('#nzTimes .wq.next')).length === 0 && (await late.$$('#nzTimes .wq')).length === 6);
  chk('the line under the heading names the city', (await late.textContent('#nzSub')) === 'Namaz start times for today in Nanded. See the masjids below for jamat times.', await late.textContent('#nzSub'));
  await pick(late, 'city', 'Mumbra');
  chk('city change updates the card and its line', (await late.textContent('#nzCity')).trim() === 'Mumbra' && (await late.textContent('#nzSub')) === 'Namaz start times for today in Mumbra. See the masjids below for jamat times.', await late.textContent('#nzSub'));
  await late.context().close();
  const subs = {};
  for (const lang of ['hing', 'ur', 'gu']) { const p = await at('2026-11-26T04:30:00Z', lang, 'Mumbra'); subs[lang] = await p.textContent('#nzSub'); await p.context().close(); }
  chk('the line in Hinglish, Urdu and Gujarati, with the chosen city', subs.hing === 'Aaj Mumbra mein namaz shuru hone ka waqt. Jamat ka waqt neeche masjidon mein dekhein.' &&
    subs.ur === 'آج Mumbra میں نماز شروع ہونے کا وقت۔ جماعت کا وقت نیچے مساجد میں دیکھیں۔' && subs.gu === 'આજે Mumbraમાં નમાજ શરૂ થવાનો સમય. જમાતનો સમય નીચે મસ્જિદોમાં જુઓ.', subs);
  const ten = await at('2026-11-26T04:30:00Z');   // 10 AM: Fajr and sunrise have started, Zuhr is next
  const tk = await ten.evaluate(() => [...document.querySelectorAll('#nzTimes .wq')].map(w => ({ k: w.dataset.k, past: w.classList.contains('past'), tick: !!w.querySelector('.wq-ck'), icon: !!w.querySelector('.wq-n > svg'),
    faded: getComputedStyle(w.querySelector('.wq-t')).opacity !== '1', bg: getComputedStyle(w).backgroundImage })));
  chk('started times get a tick instead of their sign and are not faded; the card is solid (no see-through tiles)',
    tk.filter(x => x.past).map(x => x.k).join() === 'fajr,sunrise' && tk.every(x => x.tick === x.past && x.icon === !x.past && !x.faded) && tk.filter(x => !x.past && x.k !== 'zuhr').every(x => x.bg === 'none'), tk);
  await ten.context().close();

  // 3. Full-year timetable popup (month by month)
  const yr = await at('2026-11-26T04:30:00Z');   // Thursday 26 Nov 2026, 10:00 AM IST, Nanded
  await yr.click('#yearBtn'); await yr.waitForTimeout(300);
  const info = () => yr.evaluate(() => {
    const wrap = document.getElementById('yearTable'), today = wrap.querySelector('tr[aria-current="date"]');
    const rows = [...wrap.querySelectorAll('tbody tr:not(.tt-hm)')];
    return {
      open: !document.getElementById('yearBox').hidden, month: document.getElementById('yearMonth').textContent,
      hijri: document.getElementById('yearHijri').textContent, city: document.getElementById('yearCity').textContent,
      days: rows.length, fri: wrap.querySelectorAll('tbody tr.fri').length,
      hm: [...wrap.querySelectorAll('tr.tt-hm')].map(r => [r.textContent, r.nextElementSibling.querySelector('b').textContent]),
      today: today && { day: today.querySelector('b').textContent, sr: today.querySelector('.vh').textContent, times: [...today.querySelectorAll('td')].map(td => td.textContent) },
      todayShown: !!today && today.getBoundingClientRect().top >= wrap.getBoundingClientRect().top + wrap.querySelector('thead').offsetHeight - 2 && today.getBoundingClientRect().bottom <= wrap.getBoundingClientRect().bottom + 1,
      scrollTop: wrap.scrollTop, focus: document.activeElement.id,
      sideways: wrap.scrollWidth > wrap.clientWidth, page: document.documentElement.scrollWidth > innerWidth
    };
  });
  let y = await info();
  const card = await yr.$$eval('#nzTimes .wq-t', els => els.map(e => e.textContent.replace(/\s*(AM|PM)$/, '').trim()));
  chk('timetable opens on this month for the city', y.open && y.month === 'November 2026' && y.city === 'Nanded' && y.days === 30 && y.focus === 'yearTable', y);
  chk('timetable shows the Islamic months of the month', y.hijri === 'Jumada al-Ula – Jumada al-Akhirah 1448 AH' && JSON.stringify(y.hm) === JSON.stringify([['Jumada al-Ula 1448 AH', '1'], ['Jumada al-Akhirah 1448 AH', '12']]), { hijri: y.hijri, hm: y.hm });
  chk("today's row is marked, scrolled into view and matches the card", y.today && y.today.day === '26' && y.todayShown && JSON.stringify(y.today.times) === JSON.stringify(card), { today: y.today, card, shown: y.todayShown });
  chk('screen readers get the full English and Islamic date of a row', /26 November,? 2026/.test(y.today.sr) && /Thursday/.test(y.today.sr) && y.today.sr.endsWith('15 Jumada al-Akhirah 1448 AH'), y.today.sr);
  chk('Fridays are marked (4 in November 2026)', y.fri === 4, y.fri);
  await yr.click('#yearNext'); y = await info();
  chk('next month: December 2026, 31 days, starts at the top', y.month === 'December 2026' && y.days === 31 && !y.today && y.scrollTop === 0 && y.hijri === 'Jumada al-Akhirah – Rajab 1448 AH', y);
  for (let i = 0; i < 14; i++) await yr.click('#yearNext');
  y = await info();
  chk('across years to February 2028 (leap year, 29 days)', y.month === 'February 2028' && y.days === 29, { month: y.month, days: y.days });
  await yr.click('#yearPrev'); y = await info();
  chk('previous month: January 2028', y.month === 'January 2028' && y.days === 31, y.month);
  await yr.click('#yearToday'); y = await info();
  chk('Today button goes back to this month and today', y.month === 'November 2026' && y.today && y.today.day === '26' && y.todayShown, y);
  await yr.keyboard.press('Escape'); await yr.waitForTimeout(100);
  chk('Escape closes it and focus goes back to the button', await yr.isHidden('#yearBox') && await yr.evaluate(() => document.activeElement.id) === 'yearBtn');
  await pick(yr, 'city', 'Mumbra');
  await yr.click('#yearBtn'); await yr.waitForTimeout(200); y = await info();
  const diffs = y.today.times.map((g, i) => toMin(g) % 720 - toMin(REF.Mumbra['2026-11-26'][i]) % 720);
  chk('timetable follows the selected city (Mumbra)', y.city === 'Mumbra' && diffs.every(d => Math.abs(d) <= 1), { city: y.city, times: y.today.times, diffs });
  await yr.mouse.click(5, 5); await yr.waitForTimeout(100);
  chk('tapping outside closes it', await yr.isHidden('#yearBox') && !yr.errs.length, yr.errs);
  await yr.context().close();
  for (const lang of ['en', 'hing', 'ur', 'gu']) for (const w of [320, 360]) {
    const pg = await at('2026-11-26T04:30:00Z', lang, '', { viewport: { width: w, height: 740 } });
    await pg.click('#yearBtn'); await pg.waitForTimeout(200);
    const o = await pg.evaluate(() => { document.getElementById('yearBox').getAnimations({ subtree: true }).forEach(a => a.finish());   // measure where the popup ends up
      const wrap = document.getElementById('yearTable'), d = document.querySelector('#yearBox .dialog');
      return { sideways: wrap.scrollWidth > wrap.clientWidth, dlg: d.scrollWidth > d.clientWidth, page: document.documentElement.scrollWidth > innerWidth,
        fits: d.getBoundingClientRect().bottom <= innerHeight + 1, empty: [...d.querySelectorAll('[data-i]')].filter(e => !e.textContent.trim()).length, rtl: document.documentElement.dir }; });
    chk(`timetable ${lang} ${w}px: no sideways scrolling, fits the screen, no empty labels`, !o.sideways && !o.dlg && !o.page && o.fits && !o.empty && (lang === 'ur') === (o.rtl === 'rtl') && !pg.errs.length, { o, errs: pg.errs });
    await pg.context().close();
  }

  // 4. Calendar popup: English and Islamic date of every day, details of the chosen day
  const cal = await at('2026-12-01T04:30:00Z');   // Tuesday 1 Dec 2026, 10:00 AM IST, Nanded
  await cal.click('#calBtn'); await cal.waitForTimeout(300);
  const ci = () => cal.evaluate(() => {
    const g = document.getElementById('calGrid'), sel = g.querySelector('[aria-pressed="true"]'), a = document.activeElement;
    const tiles = el => [...el.querySelectorAll('.wq-t')].map(e => e.textContent.trim());
    return {
      open: !document.getElementById('calBox').hidden, month: document.getElementById('calMonth').textContent, hijri: document.getElementById('calHijri').textContent,
      days: g.querySelectorAll('.cd').length, blanks: [...g.querySelector('tbody tr').children].filter(td => !td.firstChild).length,
      fri: [...g.querySelectorAll('.cd.fri')].map(x => x.dataset.d).join(), h1: [...g.querySelectorAll('.cd.h1')].map(x => x.getAttribute('aria-label')),
      todayBtn: (g.querySelector('[aria-current="date"]') || {}).dataset, pressed: g.querySelectorAll('[aria-pressed="true"]').length,
      sel: sel && sel.dataset.d, focus: a === sel, focusId: a.id, label: sel && sel.getAttribute('aria-label'), tab0: g.querySelectorAll('[tabindex="0"]').length,
      dayG: document.getElementById('calDayG').textContent, dayH: document.getElementById('calDayH').textContent,
      city: document.getElementById('calCity').textContent, times: tiles(document.getElementById('calTimes')), card: tiles(document.getElementById('nzTimes'))
    };
  });
  let c = await ci();
  chk('calendar opens on today, focused and marked', c.open && c.month === 'December 2026' && c.days === 31 && c.blanks === 2 && c.sel === '1' && c.focus && c.todayBtn && c.todayBtn.d === '1' && c.pressed === 1 && c.tab0 === 1, c);
  chk('each day has its English and Islamic date', c.label === 'Tuesday, 1 December 2026, 20 Jumada al-Akhirah 1448 AH' && c.hijri === 'Jumada al-Akhirah – Rajab 1448 AH' && JSON.stringify(c.h1) === JSON.stringify(['Friday, 11 December 2026, 1 Rajab 1448 AH']), { label: c.label, hijri: c.hijri, h1: c.h1 });
  chk('Fridays are marked', c.fri === '4,11,18,25', c.fri);
  chk("chosen day: both dates and that day's prayer times", c.dayG === 'Tuesday, 1 December 2026' && c.dayH === '20 Jumada al-Akhirah 1448 AH' && c.city === 'Nanded' && c.times.length === 6 && JSON.stringify(c.times) === JSON.stringify(c.card), c);
  await cal.click('#calGrid .cd[data-d="25"]'); c = await ci();
  chk('tapping a day shows that day', c.sel === '25' && c.focus && c.pressed === 1 && c.tab0 === 1 && c.dayG === 'Friday, 25 December 2026' && c.dayH === '15 Rajab 1448 AH' && c.times.length === 6, c);
  const dec25 = c.times.map(x => x.replace(/\s*(AM|PM)$/, ''));
  const keys = [['ArrowRight', 'December 2026', '26'], ['ArrowDown', 'January 2027', '2'], ['ArrowUp', 'December 2026', '26'], ['ArrowLeft', 'December 2026', '25'],
    ['PageDown', 'January 2027', '25'], ['PageUp', 'December 2026', '25']];
  const keyBad = [];
  for (const [k, month, d] of keys) { await cal.keyboard.press(k); c = await ci(); if (c.month !== month || c.sel !== d || !c.focus) keyBad.push([k, c.month, c.sel, c.focus]); }
  chk('arrow keys move by day / week, Page Up / Down by month (focus follows)', !keyBad.length, keyBad);
  await cal.click('#calNext'); c = await ci();
  chk('next month keeps the date (25 January 2027), focus stays on the button', c.month === 'January 2027' && c.sel === '25' && c.focusId === 'calNext', c);
  await cal.click('#calGrid .cd[data-d="31"]'); await cal.click('#calNext'); c = await ci();
  chk('31 January -> February 2027 picks the last day (28)', c.month === 'February 2027' && c.sel === '28' && c.days === 28, { month: c.month, sel: c.sel, days: c.days });
  await cal.click('#calPrev'); await cal.click('#calPrev'); c = await ci();
  chk('previous month goes back across the year', c.month === 'December 2026' && c.sel === '28', { month: c.month, sel: c.sel });
  await cal.click('#calToday'); c = await ci();
  chk('Today button goes back to today', c.month === 'December 2026' && c.sel === '1' && c.dayG === 'Tuesday, 1 December 2026', c);
  await cal.keyboard.press('Escape'); await cal.waitForTimeout(100);
  chk('Escape closes the calendar and focus goes back to its button', await cal.isHidden('#calBox') && await cal.evaluate(() => document.activeElement.id) === 'calBtn');
  // the calendar and the timetable give the same times for a day
  await cal.click('#yearBtn'); await cal.waitForTimeout(150);   // opens on this month, December 2026
  const row25 = await cal.$$eval('#yearTable tbody tr:not(.tt-hm)', rs => [...rs[24].querySelectorAll('td')].map(td => td.textContent));
  chk('calendar and timetable agree (25 December 2026)', JSON.stringify(row25) === JSON.stringify(dec25), { row25, dec25 });
  await cal.keyboard.press('Escape');
  await cal.click('#calBtn'); await cal.waitForTimeout(100); await cal.mouse.click(5, 5); await cal.waitForTimeout(100);
  chk('tapping outside closes the calendar', await cal.isHidden('#calBox') && !cal.errs.length, cal.errs);
  await cal.context().close();
  // Islamic days: marked on the month (and the day's name says which), and the month's ones listed under the chosen day's box;
  // a listed day opens when tapped. A year of months, against Umm al-Qura worked out here as the app does it (India: HIJRI_ADJUST).
  const ADJ = +(fs.readFileSync(INDEX, 'utf8').match(/var HIJRI_ADJUST = (-?\d+)/) || [])[1];
  const hf = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric' });
  const hij = (y, m, d) => { const o = {}; hf.formatToParts(new Date(Date.UTC(y, m - 1, d, 6, 30) + ADJ * 864e5)).forEach(p => { o[p.type] = p.value; }); return { d: +o.day, m: +o.month }; };
  const OCC = { '1-1': 'Islamic New Year', '1-10': 'Ashura', '3-12': 'Eid Milad-un-Nabi', '7-26': 'Shab-e-Meraj', '8-14': 'Shab-e-Barat', '9-1': 'Ramadan begins',
    '9-26': 'Shab-e-Qadr', '10-1': 'Eid ul Fitr', '12-9': 'Day of Arafah', '12-10': 'Eid ul Adha' };
  const HM = 'Muharram|Safar|Rabi al-Awwal|Rabi al-Thani|Jumada al-Ula|Jumada al-Akhirah|Rajab|Shaban|Ramadan|Shawwal|Dhul Qadah|Dhul Hijjah'.split('|');
  const MO = 'January February March April May June July August September October November December'.split(' ');
  const occ = await at('2026-12-01T04:30:00Z');
  await occ.click('#calBtn'); await occ.waitForTimeout(200);
  const seen = {}, occBad = [];
  for (let i = 0; i < 13; i++) {   // December 2026 to December 2027
    const g = await occ.evaluate(() => ({ month: document.getElementById('calMonth').textContent,
      marked: [...document.querySelectorAll('#calGrid .cd.occ')].map(b => [b.dataset.d, b.getAttribute('aria-label')]),
      list: document.getElementById('calOcc').hidden ? null : [...document.querySelectorAll('#calOcc .co')].map(b => [b.dataset.d, b.querySelector('.co-n').textContent, b.querySelector('.co-d').textContent.replace(/\u00a0/g, ' ')]) }));
    const [mn, yr] = g.month.split(' '), mo = MO.indexOf(mn) + 1, y = +yr, want = [];
    for (let d = 1; d <= new Date(Date.UTC(y, mo, 0)).getUTCDate(); d++) { const h = hij(y, mo, d), name = OCC[h.m + '-' + h.d]; if (name) want.push([String(d), name, h]); }
    const okGrid = JSON.stringify(g.marked.map(x => x[0])) === JSON.stringify(want.map(x => x[0])) && g.marked.every((x, k) => x[1].endsWith(', ' + want[k][1]));
    const okList = want.length ? !!g.list && JSON.stringify(g.list.map(x => [x[0], x[1]])) === JSON.stringify(want.map(x => [x[0], x[1]])) &&
      g.list.every((x, k) => x[2].endsWith(' · ' + want[k][2].d + ' ' + HM[want[k][2].m - 1])) : g.list === null;
    if (!okGrid || !okList) occBad.push({ month: g.month, got: g, want });
    want.forEach(x => { seen[x[1]] = (seen[x[1]] || 0) + 1; });
    await occ.click('#calNext'); await occ.waitForTimeout(80);
  }
  chk('Islamic days are marked on the month (the day\'s name says which) and listed under the chosen day, on their Islamic dates, December 2026 to December 2027; none listed in a month without one',
    !occBad.length && Object.values(OCC).every(n => seen[n] >= 1), { occBad, seen });
  await occ.click('#calToday'); await occ.click('#calNext'); await occ.waitForTimeout(100);   // January 2027: Shab-e-Meraj and Shab-e-Barat
  const firstOcc = await occ.$eval('#calOcc .co', b => b.dataset.d);
  await occ.click('#calOcc .co'); await occ.waitForTimeout(100);
  const tap = await occ.evaluate(() => ({ sel: document.querySelector('#calGrid [aria-pressed="true"]').dataset.d, dayG: document.getElementById('calDayG').textContent,
    pressed: [...document.querySelectorAll('#calOcc .co')].map(b => b.getAttribute('aria-pressed')).join(), focus: document.activeElement.classList.contains('co') && document.activeElement.dataset.d,
    label: document.getElementById('calOcc').getAttribute('aria-label') }));
  chk('tapping a listed Islamic day opens that day (marked in the list too) and the focus stays on it; the list is named for screen readers',
    tap.sel === firstOcc && /January 2027$/.test(tap.dayG) && tap.pressed === 'true,false' && tap.focus === firstOcc && tap.label === 'Islamic days this month' && !occ.errs.length, { tap, errs: occ.errs });
  await occ.context().close();
  const occUr = await at('2026-12-01T04:30:00Z', 'ur');
  await occUr.click('#calBtn'); await occUr.click('#calNext'); await occUr.waitForTimeout(150);
  const urNames = await occUr.$$eval('#calOcc .co-n', xs => xs.map(x => x.textContent));
  chk('in Urdu the Islamic days have their Urdu names', JSON.stringify(urNames) === JSON.stringify(['شبِ معراج', 'شبِ برات']), urNames);
  await occUr.context().close();
  // Urdu (right to left): the left arrow key goes to the next day
  const calUr = await at('2026-12-01T04:30:00Z', 'ur');
  await calUr.click('#calBtn'); await calUr.waitForTimeout(150); await calUr.keyboard.press('ArrowLeft');
  const ur2 = await calUr.evaluate(() => ({ d: document.activeElement.dataset.d, label: document.activeElement.getAttribute('aria-label'), dir: document.documentElement.dir }));
  chk('Urdu calendar: right to left, left arrow = next day, Urdu comma between the dates, Urdu digits', ur2.dir === 'rtl' && ur2.d === '2' && ur2.label === 'بدھ، ۲ دسمبر، ۲۰۲۶، ۲۱ جمادی الثانی ۱۴۴۸ ہجری', ur2);
  await calUr.context().close();
  // changing the language with the language button: every date follows it (Urdu ۶, Gujarati ૬, English and Hinglish 0-9); clock times stay 0-9
  const sw = await at('2026-12-01T04:30:00Z', 'en');
  const dates = () => sw.evaluate(async () => {
    const $ = id => document.getElementById(id), txt = el => el.textContent.replace(/\s+/g, ' ').trim(), wait = ms => new Promise(r => setTimeout(r, ms));
    const out = { header: txt($('date')) + ' | ' + txt($('hijri')) };
    $('calBtn').click(); await wait(80);
    out.cal = [txt($('calMonth')), txt($('calHijri')), [...document.querySelector('#calGrid .cd').children].map(e => txt(e) || e.dataset.h || '').join(' '), txt($('calDayG')), txt($('calDayH'))].join(' | '); $('calClose').click(); await wait(50);
    $('yearBtn').click(); await wait(80);
    const row = document.querySelector('#yearTable tbody tr:not(.tt-hm)');
    out.year = [txt($('yearMonth')), [...row.querySelectorAll('.tt-dd > *')].map(txt).join(' ')].join(' | '); out.times = [...row.querySelectorAll('td')].map(txt).join(' '); $('yearClose').click(); await wait(50);
    return out;
  });
  const switchTo = async l => { await sw.click('#langBtn'); await sw.waitForTimeout(150); await sw.click(`.lang-opt[data-l="${l}"]`); await sw.waitForTimeout(300); return dates(); };
  const dEn = await dates(), dUr = await switchTo('ur'), dGu = await switchTo('gu'), dHi = await switchTo('hing'), dEn2 = await switchTo('en');
  const only = (o, re) => Object.entries(o).filter(([k]) => k !== 'times').every(([, v]) => !re.test(v));
  chk('after changing the language, dates in the header, calendar and timetable use its digits (Urdu ۲۰۲۶, Gujarati ૨૦૨૬; English and Hinglish 2026); clock times stay 0-9',
    dUr.cal.startsWith('دسمبر ۲۰۲۶ | جمادی الثانی – رجب ۱۴۴۸ ہجری | ۱ ۲۰ | منگل، ۱ دسمبر، ۲۰۲۶ | ۲۰ جمادی الثانی ۱۴۴۸ ہجری') && only(dUr, /[0-9૦-૯]/) &&
    dGu.cal.startsWith('ડિસેમ્બર ૨૦૨૬ | ') && dGu.year.startsWith('ડિસેમ્બર ૨૦૨૬ | ૧ ') && only(dGu, /[0-9۰-۹]/) &&
    dHi.cal.startsWith('December 2026 | Jamadi us Sani – Rajab 1448 Hijri | 1 20 | Tuesday, 1 December 2026') && only(dHi, /[۰-۹૦-૯]/) &&
    JSON.stringify(dEn2) === JSON.stringify(dEn) && only(dEn, /[۰-۹૦-૯]/) && [dEn, dUr, dGu, dHi].every(d => /^(\d{1,2}:\d{2} ){5}\d{1,2}:\d{2}$/.test(d.times)) && !sw.errs.length,
    { dEn, dUr, dGu, dHi, errs: sw.errs });
  await sw.context().close();
  // phones: nothing cut off, and Today / Close always on screen (a 6-row month: January 2027)
  const calLayout = () => { document.getElementById('calBox').getAnimations({ subtree: true }).forEach(a => a.finish());
    const d = document.querySelector('#calBox .dialog'), on = el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; };
    return { dlg: d.scrollWidth > d.clientWidth, page: document.documentElement.scrollWidth > innerWidth, height: Math.round(d.getBoundingClientRect().height),
      cut: [...d.querySelectorAll('th, .cd, .wq')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
      empty: [...d.querySelectorAll('[data-i]')].filter(e => !e.textContent.trim()).length, buttons: on(document.getElementById('calToday')) && on(document.getElementById('calClose')) }; };
  for (const lang of ['en', 'hing', 'ur', 'gu']) for (const [w, h] of [[320, 568], [360, 740]]) {
    const pg = await at('2027-01-02T04:30:00Z', lang, '', { viewport: { width: w, height: h } });
    await pg.click('#calBtn'); await pg.waitForTimeout(200);
    const o = await pg.evaluate(calLayout);
    chk(`calendar ${lang} ${w}x${h}: nothing cut off, no sideways scrolling, Today and Close on screen`, !o.dlg && !o.page && !o.cut.length && !o.empty && o.buttons && !pg.errs.length, { o, errs: pg.errs });
    await pg.context().close();
  }
  const tall = await at('2027-01-02T04:30:00Z', '', '', { viewport: { width: 390, height: 844 } });
  await tall.click('#calBtn'); await tall.waitForTimeout(200);
  const to = await tall.evaluate(calLayout);
  const occN = await tall.evaluate(() => document.querySelectorAll('#calOcc:not([hidden]) .co').length);
  await tall.evaluate(() => { document.getElementById('calOcc').hidden = true; });
  const toBare = await tall.evaluate(calLayout);   // the calendar without the list of Islamic days
  await tall.evaluate(() => { document.getElementById('calOcc').hidden = false; });
  chk('on a 390 x 844 phone the whole calendar fits the screen, even a 6-row month; the month\'s Islamic days come below it', toBare.height <= 844 - 16 && occN === 2 && to.buttons, { to, toBare, occN });
  await tall.focus('#calOcc li:last-child .co'); await tall.waitForTimeout(150);
  const vis = await tall.evaluate(() => ({ item: document.querySelector('#calOcc li:last-child .co').getBoundingClientRect().bottom, bar: document.querySelector('#calBox .btn-row').getBoundingClientRect().top }));
  chk('...a scroll away: the last one, reached with Tab, shows above Today and Close', vis.item <= vis.bar + 1, vis);
  await tall.context().close();

  // 5. Maghrib: no masjid has its own time. At every masjid the jamat is the city's Maghrib (azaan) + 6 minutes,
  //    for that day (26 Nov 2026 in Nanded: Maghrib about 5:42 PM, so the jamat about 5:44 PM).
  const istIso = (day, min) => new Date(Date.parse(day + 'T00:00:00+05:30') + min * 60000).toISOString();
  const fmt12 = v => `${(Math.floor(v / 60) + 11) % 12 + 1}:${String(v % 60).padStart(2, '0')} ${v >= 720 ? 'PM' : 'AM'}`;
  const maghrib = async (day, min, city, opts) => {   // the city's Maghrib start, and every card's Maghrib cell and next jamat
    opts = opts || {};
    let pg;
    if (opts.db) {   // other data, and timings saved on this phone before the database (they are no longer used)
      const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
      await dbMock(ctx, opts.db);
      await ctx.addInitScript(([c, u]) => { try { localStorage.setItem('mjt-city', c); if (u) localStorage.setItem('mjt-nanded-updates-v2', JSON.stringify(u)); } catch (e) {} }, [CITY[city], opts.saved || null]);
      pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
      await pg.clock.install({ time: new Date(istIso(day, min)) });
      await pg.goto('http://localhost:8793/'); await ready(pg);
      pg.oldGone = await pg.evaluate(() => localStorage.getItem('mjt-nanded-updates-v2') === null);
    } else pg = await at(istIso(day, min), '', city);
    if (opts.chip) { await pg.click(`.chip[data-p="${opts.chip}"]`); await pg.waitForTimeout(150); }
    const start = toMin((await pg.$$eval('#nzTimes .wq-t', els => els.map(e => e.textContent.trim())))[4]);   // Fajr, Sunrise, Zuhr, Asr, Maghrib, Isha
    const r = (await eachPage(pg, p => p.$$eval('#list .card', cs => cs.map(c => {   // every page of the list
      const cell = n => [...c.querySelectorAll('.cell')].find(x => x.querySelector('.n').textContent.endsWith(n));
      const mg = cell('Maghrib'), fajr = cell('Fajr'), val = x => x ? [...x.querySelectorAll('.t')].map(e => e.textContent.trim()).join(' ') : '';
      return { key: c.dataset.key, name: c.querySelector('h2').textContent.trim(), mg: val(mg), fajr: val(fajr), note: ((mg.querySelector('.note') || {}).textContent || '').trim(),
        big: c.querySelector('.next .big').textContent, sub: c.querySelector('.next .sub').textContent.replace(/ /g, ' '), pill: (c.querySelector('.pill') || {}).textContent || '',
        next: mg.classList.contains('next'), done: mg.classList.contains('done') && !!mg.querySelector('.ico.ck') };
    })))).flat();
    const errs = pg.errs, oldGone = pg.oldGone; await pg.context().close();
    return { start, jamat: fmt12(start + 6), r, errs, oldGone };
  };
  for (const [day, city] of [['2026-11-26', 'Nanded'], ['2026-11-26', 'Mumbra'], ['2026-06-21', 'Nanded'], ['2026-06-21', 'Mumbra']]) {
    const x = await maghrib(day, 10 * 60, city);
    chk(`${city} ${day}: every masjid's Maghrib jamat is the city's Maghrib + 6 min (${x.jamat})`, x.r.length > 0 && x.r.every(c => c.mg === x.jamat) && !x.errs.length,
      { jamat: x.jamat, odd: x.r.filter(c => c.mg !== x.jamat).map(c => c.name + ': ' + c.mg), errs: x.errs });
  }
  // the countdown, the label and the tick follow the jamat, not the azaan. The checks run between the azaan and the jamat
  // (and just after), when Asr is over everywhere, so they hold whatever the other times in the list are.
  const nd = await maghrib('2026-11-26', 10 * 60, 'Nanded'), J = nd.start + 6;   // Thursday: no Jumuah
  let mb = await maghrib('2026-11-26', nd.start, 'Nanded');   // at the azaan: 6 min to the jamat
  chk(`at the azaan (${fmt12(nd.start)}) every masjid's next jamat is Maghrib in 6 min, at ${nd.jamat}, with the green label`, mb.r.length > 0 && mb.r.every(c => c.next && !c.done &&
    c.big === 'Maghrib in 6 min' && c.sub === `${nd.jamat} · today` && c.pill === 'Maghrib jamat in 6 min') && !mb.errs.length, mb.r.filter(c => !(c.next && c.big === 'Maghrib in 6 min')).slice(0, 3));
  const before = await maghrib('2026-11-26', J - 1, 'Nanded'), after = await maghrib('2026-11-26', J + 1, 'Nanded');
  chk('no tick a minute before the jamat; a tick a minute after it, and the next jamat moves on', before.r.length > 0 && before.r.every(c => !c.done && c.next && c.big === 'Maghrib in 1 min') &&
    after.r.length > 0 && after.r.every(c => c.done && !c.next && !/Maghrib/.test(c.big)) && !before.errs.length && !after.errs.length, { before: before.r.map(c => c.big), after: after.r.map(c => c.big) });
  // after today's jamat, tomorrow's Maghrib shows tomorrow's own time (16 Jan 2027: 6:04 PM, 17 Jan: 6:05 PM)
  const tom = await maghrib('2027-01-17', 10 * 60, 'Nanded');
  mb = await maghrib('2027-01-16', 20 * 60, 'Nanded', { chip: 'maghrib' });
  chk(`after the jamat, the next one is tomorrow's: ${tom.jamat} (not today's ${mb.jamat})`, tom.start !== mb.start && mb.r.length > 0 && mb.r.every(c => c.next && c.mg === tom.jamat && c.note === 'Tomorrow' &&
    c.sub === `${tom.jamat} · tomorrow`) && !mb.errs.length && !tom.errs.length, { today: mb.jamat, tomorrow: tom.jamat, cards: mb.r.slice(0, 3) });
  // a masjid can set its own gap (the Maghrib - / + on the Update form): Masjid-E-Ilahi 5 minutes after the azaan, the rest 2.
  // Timings saved on a phone before the database (mjt-nanded-updates-v2) are not used any more, and are removed.
  const d5 = data(); d5.namaz[ILAHI].prayers.maghrib = { jamaatAfterStart: 5 };
  const old = { [ILAHI]: { name: 'Masjid-E-Ilahi', t: { fajr: '05:55', zuhr: '13:30', asr: '16:30', isha: '19:30' }, area: 'Hyder Bagh, Degloor Naka', at: Date.parse('2026-11-25T10:00:00+05:30') } };
  mb = await maghrib('2026-11-26', 10 * 60, 'Nanded', { db: d5, saved: old });
  const il = mb.r.find(c => c.key === ILAHI), rest = mb.r.filter(c => c.key !== ILAHI);
  chk('a masjid\'s own Maghrib gap (5 min) shows on its card, the others stay at 6 min; old timings saved on the phone are not used and are removed',
    il && il.mg === fmt12(mb.start + 5) && il.fajr !== '5:55 AM' && rest.length > 0 && rest.every(c => c.mg === mb.jamat) && mb.oldGone && !mb.errs.length, { il, jamat: mb.jamat, oldGone: mb.oldGone, errs: mb.errs });

  // 6. After each namaz's last jamaat in the city: one message above the list (no box repeated on every card).
  //    The expected next jamaat is read from the cards, so this does not depend on the masjid list.
  const t12 = x => { const m = /(\d+):(\d+)\s*(AM|PM)/.exec(x); return m ? (+m[1] % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + +m[2] : null; };
  const look = async (iso, city, chip) => {
    const pg = await at(iso, '', city);
    if (chip) { await pg.click(`.chip[data-p="${chip}"]`); await pg.waitForTimeout(150); }
    const r = await pg.evaluate(() => ({
      shown: !document.getElementById('allDone').hidden,
      title: ((document.querySelector('#allDone .ad-t') || {}).textContent || '').trim(), next: ((document.querySelector('#allDone .ad-n') || {}).textContent || '').replace(/\u00a0/g, ' ').trim()
    }));
    await listOrder(pg);   // the list opens sorted by the nearest time: read it in list order, as the message picks
    const pages = await eachPage(pg, p => p.evaluate(() => ({   // every page of the list, in list order
      boxes: document.querySelectorAll('#list .missed').length,
      cards: [...document.querySelectorAll('#list .card')].map(c => ({ name: c.querySelector('h2').textContent.trim(),
        cells: [...c.querySelectorAll('.cell')].map(x => ({ n: x.querySelector('.n').textContent.trim(), t: [...x.querySelectorAll('.t, .t2')].map(e => e.textContent.trim()) })) }))
    })));
    r.boxes = pages.reduce((n, x) => n + x.boxes, 0); r.cards = pages.flatMap(x => x.cards);
    r.errs = pg.errs; await pg.context().close(); return r;
  };
  const earliest = (cards, p) => {   // first masjid in list order with the earliest jamat of prayer p
    let best = null;
    cards.forEach(c => c.cells.filter(x => x.n === p).forEach(x => x.t.forEach(tx => { const v = t12(tx); if (v !== null && (!best || v < best.v)) best = { v, tx: tx.replace(/^\S+\s(?=\d)/, ''), name: c.name }; })));
    return best;
  };
  const banBad = [];
  const want = (what, r, title, p, tomorrow) => {
    const e = earliest(r.cards, p), next = e && `Next Jamat: ${p} · ${e.tx}${tomorrow ? ' · tomorrow' : ''} · ${e.name}`;
    if (!r.shown || r.title !== title || r.next !== next || r.boxes || r.errs.length) banBad.push({ what, title: r.title, next: r.next, expected: next, boxes: r.boxes, errs: r.errs });
  };
  let r = await look(istIso('2026-12-02', 11 * 60), 'Nanded');   // Wednesday 11 AM
  want('after Fajr', r, 'Fajr jamat is over at all masjids', 'Zuhr', false);
  const zuhr = r.cards.flatMap(c => c.cells.filter(x => x.n === 'Zuhr').flatMap(x => x.t.map(t12))).filter(v => v !== null);
  if (Math.max(...zuhr) > Math.min(...zuhr)) {   // one minute after the first Zuhr jamat, others still to come
    r = await look(istIso('2026-12-02', Math.min(...zuhr) + 1), 'Nanded');
    if (r.shown || r.errs.length) banBad.push({ what: 'shown while Zuhr is still on at some masjid', r: r.title });
  }
  want('after Isha', await look(istIso('2026-12-02', 23 * 60 + 30), 'Nanded'), 'Isha jamat is over at all masjids', 'Fajr', true);
  r = await look(istIso('2026-12-03', 30), 'Nanded');   // 12:30 AM: nothing is over yet today
  if (r.shown || r.errs.length) banBad.push({ what: 'shown after midnight', r: r.title });
  want('Friday after Jumuah', await look(istIso('2026-12-04', 15 * 60 + 30), 'Nanded'), 'Jumuah jamat is over at all masjids', 'Asr', false);
  want('with the Fajr filter', await look(istIso('2026-12-02', 14 * 60), 'Nanded', 'fajr'), 'Fajr jamat is over at all masjids', 'Fajr', true);
  want('Mumbra after Maghrib', await look(istIso('2026-12-02', 19 * 60), 'Mumbra'), 'Maghrib jamat is over at all masjids', 'Isha', false);
  chk('one "jamat is over at all masjids" message after each namaz, with the next jamat', !banBad.length, banBad);

  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
