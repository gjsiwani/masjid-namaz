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

  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
