const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('mjt-city','Mumbra'); } catch(e){} });
  const pg = await ctx.newPage();
  const errs=[]; pg.on('pageerror', e => errs.push(e.message));
  // Fake Friday 1:00 PM IST = 07:30 UTC, 27 Nov 2026
  await pg.clock.install({ time: new Date('2026-11-27T07:30:00Z') });
  await pg.goto('file://' + process.cwd() + '/PrayNamazWithJamat.html');
  await pg.waitForTimeout(500);
  const card = pg.locator('#list > *').first();
  await card.scrollIntoViewIfNeeded();
  await card.screenshot({ path: 'c_card1.png' });
  const pb = pg.locator('#list > *').nth(2); await pb.screenshot({ path: 'c_card3.png' });
  console.log('overflow', await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  // update form: save Mumbra masjid with After Azaan + 2 Juma
  await pg.click('#adminBtn'); await pg.waitForTimeout(100);
  await pg.fill('#pw', 'nanded123').catch(()=>{});
  console.log('ERR', JSON.stringify(errs));
  await b.close();
})();
