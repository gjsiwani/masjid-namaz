const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 }, deviceScaleFactor: 1 });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await pg.goto('file://' + process.cwd() + '/PrayNamazWithJamat.html');
  await pg.waitForTimeout(500);
  const st = async () => ({
    brand: await pg.textContent('.brand-name'), title: await pg.title(),
    total: await pg.textContent('#total'), mix: await pg.textContent('#mix'),
    cards: await pg.locator('#list > *').count(),
    overflow: await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    zero: (await pg.textContent('#list')).includes('0:00'),
    opts: await pg.locator('#city option').allTextContents()
  });
  console.log('NANDED', JSON.stringify(await st()));
  await pg.screenshot({ path: 'c_nanded.png' });
  await pg.selectOption('#city', 'Mumbra');
  await pg.waitForTimeout(300);
  console.log('MUMBRA', JSON.stringify(await st()));
  const txt = await pg.textContent('#list');
  console.log('AfterAzaan x', (txt.match(/After Azaan/g) || []).length, '| Confirm Karein x', (txt.match(/Confirm Karein/g) || []).length, '| 1st', txt.includes('1st'), '2nd', txt.includes('2nd'));
  await pg.screenshot({ path: 'c_mumbra.png', fullPage: false });
  await pg.reload(); await pg.waitForTimeout(300);
  console.log('RELOAD remembers', (await pg.textContent('.brand-name')));
  await pg.selectOption('#city', 'Nanded'); await pg.waitForTimeout(200);
  await pg.click('#adminBtn'); await pg.waitForTimeout(200);
  console.log('ERRORS', JSON.stringify(errs));
  await b.close();
})();
