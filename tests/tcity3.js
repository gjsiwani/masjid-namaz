const { chromium } = require('playwright');
const { PAGE_URL } = require('./helpers');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  const pg = await ctx.newPage(); const errs=[]; pg.on('pageerror', e => errs.push(e.message));
  await pg.clock.install({ time: new Date('2026-12-02T04:30:00Z') });   // the form checks times against that day's prayer times
  await pg.goto(PAGE_URL); await pg.waitForTimeout(300);
  await pg.evaluate(() => document.getElementById('adminBtn').click()); await pg.waitForTimeout(200);   // the button is hidden until the shared database is set up
  const opts = await pg.locator('#uMasjid option').count();
  const key = await pg.locator('#uMasjid option', {hasText:'Taiba Masjid'}).getAttribute('value');
  await pg.selectOption('#uMasjid', key); await pg.waitForTimeout(100);
  console.log('options', opts, '| prefilled maghrib:', await pg.inputValue('#u-maghrib'), '| fajr:', JSON.stringify(await pg.inputValue('#u-fajr')));
  await pg.fill('#u-fajr','6:15 AM'); await pg.fill('#u-jumuah2','2:30 PM');
  await pg.click('#uSave'); await pg.waitForTimeout(300);
  console.log('msg:', await pg.textContent('#uMsg'));
  console.log('city now:', await pg.textContent('#cityName'));
  const t = await pg.locator('#list > *', {hasText:'Taiba Masjid'}).first().textContent();
  console.log('Taiba has 6:15:', t.includes('6:15'), '2nd 2:30:', t.includes('2:30'), 'After Azaan:', t.includes('After Azaan'));
  console.log('ERR', JSON.stringify(errs));
  process.exitCode = errs.length ? 1 : 0;
  await b.close();
})();
