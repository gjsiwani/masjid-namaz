// Islamic date, today's namaz times, full-year timetable and calendar.
const { chromium } = require('playwright');
const { serve } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
(async () => {
  const srv = await serve(8793); const b = await chromium.launch();
  // the page at a fixed moment, optionally in another language / city / screen size
  async function at(iso, lang, city, ctxOpts) {
    const ctx = await b.newContext(Object.assign({ viewport: { width: 400, height: 900 } }, ctxOpts || {}));
    await ctx.addInitScript(([l, c]) => { try { if (l) localStorage.setItem('mjt-lang', l); if (c) localStorage.setItem('mjt-city', c); } catch (e) {} }, [lang || '', city || '']);
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
    await pg.clock.install({ time: new Date(iso) });
    await pg.goto('http://localhost:8793/'); await pg.waitForTimeout(400);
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
  chk('Islamic date in Urdu', urTxt === '20 جمادی الثانی 1448 ہجری', urTxt);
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
  await late.selectOption('#city', 'Mumbra'); await late.waitForTimeout(150);
  chk('city change updates the card', (await late.textContent('#nzCity')).trim() === 'Mumbra');
  await late.context().close();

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
  await yr.selectOption('#city', 'Mumbra'); await yr.waitForTimeout(150);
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

  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
