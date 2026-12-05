// Programs & Gatherings: the strip above the filters and the "Program today" tag on a card.
const { chromium } = require('playwright');
const { serve, eachPage } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
(async () => {
  const srv = await serve(8796); const b = await chromium.launch();
  async function run(iso, lang, w) {
    const ctx = await b.newContext({ viewport: { width: w || 400, height: 900 } });
    await ctx.addInitScript(l => { try { localStorage.setItem('mjt-lang', l); } catch (e) {} }, lang || 'en');
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
    await pg.clock.install({ time: new Date(iso) });
    await pg.goto('http://localhost:8796/'); await pg.waitForTimeout(400);
    return pg;
  }
  const info = async pg => {
    const o = await pg.evaluate(() => { const el = document.getElementById('programs');
      return { hidden: el.hidden, text: el.innerText, over: document.documentElement.scrollWidth > innerWidth }; });
    o.tags = (await eachPage(pg, p => p.evaluate(() =>   // the tags on every page of the list
      [...document.querySelectorAll('.pill.prog')].map(e => e.textContent + ' @ ' + e.closest('.card').querySelector('h2').textContent)))).flat();
    return o;
  };
  let pg = await run('2026-12-03T10:00:00Z'), o = await info(pg);   // Thu 3 Dec 2026, 3:30 PM IST
  chk('program day: strip shows Today, title, masjid and time', !o.hidden && /Today/.test(o.text) && /Halqa-e-Zikr-e-Ilahi/.test(o.text) && /Masjid-E-Ilahi/.test(o.text) && /7:30 PM/.test(o.text), o.text);
  const img = await pg.evaluate(() => { const i = document.querySelector('#programs .pg-img img'); return i ? { src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, link: document.querySelector('#programs .pg-img').getAttribute('href') } : null; });
  chk('poster is shown, loads, and links to the full image', !!img && img.ok && img.src === img.link && /^posters\//.test(img.src), img);
  chk('program day: the masjid card has a "Program today" tag', o.tags.length === 1 && /Program today @ Masjid-E-Ilahi/.test(o.tags[0]), o.tags);
  await pg.click('.pg-go'); await pg.waitForTimeout(300);
  chk('"Show this masjid" filters the list to that masjid', (await pg.locator('#list .card').count()) === 1 && /Ilahi/.test(await pg.textContent('#list .card h2')));
  chk('no page errors, no sideways scroll', !pg.errs.length && !o.over, pg.errs); await pg.context().close();
  pg = await run('2026-12-05T10:00:00Z'); o = await info(pg);       // Sat 5 Dec: Jalsa is tomorrow
  const full = await pg.evaluate(() => { const a = [...document.querySelectorAll('#programs .pg-pl')].find(x => /full message/i.test(x.textContent)); return a && a.getAttribute('href'); });
  chk('Jalsa tomorrow: strip and card tag shown, with a link to the full message', !o.hidden && /Jalsa/.test(o.text) && /Tomorrow/.test(o.text) && o.tags.some(x => /Program tomorrow @ Masjid-E-Ghousiya/.test(x)) && /^programs\/.+\.html$/.test(full), { o, full });
  const pp = await pg.context().newPage(); const resp = await pp.goto('http://localhost:8796/' + full); const txt = await pp.textContent('body');
  chk('full message page opens and keeps the original text (Roman Urdu, Urdu, emoji)', resp.ok() && /JALSA/.test(txt) && /MASJIDE GAUSIYA WAGHI ROAD NANDED/.test(txt) && /انتظامی کمیٹی/.test(txt) && /6️⃣/.test(txt) && (await pp.locator('strong').count()) >= 8, txt.slice(0, 80));
  await pg.context().close();
  pg = await run('2026-12-02T10:00:00Z'); o = await info(pg);       // day before the first one
  chk('day before: strip says Tomorrow and the card says "Program tomorrow"', !o.hidden && /Tomorrow/.test(o.text) && o.tags.length === 1 && /Program tomorrow/.test(o.tags[0]), o); await pg.context().close();
  pg = await run('2026-12-08T10:00:00Z'); o = await info(pg);       // after the Jalsa: the next programme is 17 Dec, 9 days away
  chk('between programmes: strip and tag are gone (next one is more than 7 days away)', o.hidden && !o.tags.length, o); await pg.context().close();
  pg = await run('2026-12-11T10:00:00Z'); o = await info(pg);       // 6 days before 17 Dec
  chk('within 7 days: shows the weekday and date, no tag on the card yet', !o.hidden && /Thu, 17 Dec/.test(o.text) && !o.tags.length, o); await pg.context().close();
  pg = await run('2026-12-16T10:00:00Z'); o = await info(pg);       // day before the next one
  chk('day before the next one: tag says "Program tomorrow"', !o.hidden && /Tomorrow/.test(o.text) && o.tags.length === 1 && /Program tomorrow/.test(o.tags[0]), o); await pg.context().close();
  pg = await run('2026-12-03T10:00:00Z'); await pg.selectOption('#city', 'Mumbra'); await pg.waitForTimeout(300); o = await info(pg);
  chk('other city: strip is hidden', o.hidden, o); await pg.context().close();
  for (const [lang, w] of [['hing', 360], ['ur', 360], ['gu', 320]]) {
    pg = await run('2026-12-03T10:00:00Z', lang, w); o = await info(pg);
    chk(`${lang} ${w}px: strip shown in the language, no sideways scroll`, !o.hidden && !o.over && !/progHead|progToday/.test(o.text) && !pg.errs.length, { o, errs: pg.errs }); await pg.context().close();
  }
  await b.close(); srv.close(); console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
