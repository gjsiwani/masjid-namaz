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

  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
