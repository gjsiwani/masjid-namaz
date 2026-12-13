// Smoke check: update a Mumbra masjid (Taiba Masjid) from its own card with the shared database on (a fake one here),
// picking the times, and see the card change. Prints what it finds; fails only on page errors.
const { chromium } = require('playwright');
const { serve, fbMock, eachPage, pick, setTime } = require('./helpers');
(async () => {
  const srv = await serve(8853); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  await ctx.route('https://unpkg.com/**', r => r.abort());
  await ctx.route('https://fb.example.com/**', fbMock);
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.clock.install({ time: new Date('2026-12-02T04:30:00Z') });   // the picker offers that day's times
  await pg.goto('http://localhost:8853/fb.html'); await pg.waitForTimeout(300);
  await pick(pg, 'city', 'Mumbra');
  const keys = (await eachPage(pg, p => p.$$eval('#list .card', cs => cs.map(c => [c.querySelector('h2').textContent.trim(), c.getAttribute('data-key')])))).flat();
  const key = (keys.find(x => x[0] === 'Taiba Masjid') || [])[1];
  console.log('Mumbra masjids', keys.length, '| Taiba key:', key);
  for (let i = 0; key && !(await pg.$(`#list [data-upd="${key}"]`)) && i < 10; i++) await pg.click('#pager .pager-next');   // its page
  await pg.click(`#list [data-upd="${key}"]`); await pg.waitForTimeout(200);
  console.log('form for:', await pg.textContent('#uName'), '| maghrib time:', await pg.locator('#u-maghrib').count(), '| fajr:', await pg.textContent('#u-fajr'));
  await setTime(pg, 'fajr', '06:15'); await setTime(pg, 'jumuah2', '14:30');
  await pg.click('#uSave'); await pg.waitForTimeout(300);
  console.log('msg:', JSON.stringify(await pg.textContent('#uMsg')), '| form open:', await pg.isVisible('#updBox'));
  console.log('city now:', await pg.inputValue('#city'));
  const t = await pg.locator(`#list [data-key="${key}"]`).first().textContent();
  console.log('Taiba has 6:15:', t.includes('6:15'), '2nd 2:30:', t.includes('2:30'));
  console.log('ERR', JSON.stringify(errs));
  process.exitCode = errs.length ? 1 : 0;
  await b.close(); srv.close();
})();
