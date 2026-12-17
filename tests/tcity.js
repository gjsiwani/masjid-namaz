const { chromium } = require('playwright');
const { PAGE_URL, out, eachPage, pick, dbMock, ready, DATA } = require('./helpers');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 }, deviceScaleFactor: 1 });
  await dbMock(ctx);
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await pg.goto(PAGE_URL);
  await ready(pg);
  const listText = async () => (await eachPage(pg, p => p.textContent('#list'))).join('\n');   // every page of the list
  const st = async () => ({
    brand: await pg.textContent('.brand-name'), city: DATA.cities[await pg.inputValue('#city')].name, title: await pg.title(),
    total: await pg.textContent('#total'),
    cards: (await eachPage(pg, p => p.locator('#list > *').count())).reduce((n, c) => n + c, 0),
    overflow: await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    zero: (await listText()).includes('0:00'),
    opts: await pg.locator('#city option').allTextContents()
  });
  console.log('NANDED', JSON.stringify(await st()));
  await pg.screenshot({ path: out('c_nanded.png') });
  await pick(pg, 'city', 'Mumbra');
  await pg.waitForTimeout(150);
  console.log('MUMBRA', JSON.stringify(await st()));
  const txt = await listText();
  console.log('To be confirmed x', (txt.match(/To be confirmed/g) || []).length, '| 1st', txt.includes('1st'), '2nd', txt.includes('2nd'));
  await pg.screenshot({ path: out('c_mumbra.png'), fullPage: false });
  await pg.reload(); await ready(pg);
  console.log('RELOAD remembers', DATA.cities[await pg.inputValue('#city')].name);
  await pick(pg, 'city', 'Nanded');
  console.log('ERRORS', JSON.stringify(errs));
  process.exitCode = errs.length ? 1 : 0;
  await b.close();
})();
