const { chromium } = require('playwright');
const { PAGE_URL, out } = require('./helpers');
(async () => {
  const b = await chromium.launch();
  const errs = [];
  async function page(w, iso, init) {
    const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
    if (init) await ctx.addInitScript(init);
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
    await pg.clock.install({ time: new Date(iso) });
    await pg.goto(PAGE_URL); await pg.waitForTimeout(400);
    return pg;
  }
  const ov = pg => pg.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  // evening (7:40 PM): done cards + missed box
  let pg = await page(400, '2026-11-26T14:10:00Z');
  await pg.locator('#list > *').nth(0).screenshot({ path: out('u_done.png') });
  await pg.locator('#list > *').nth(2).screenshot({ path: out('u_card3.png') });
  // more details open
  await pg.locator('#list > *').nth(2).locator('summary').click();
  await pg.locator('#list > *').nth(2).screenshot({ path: out('u_card3_open.png') });
  // empty
  await pg.fill('#q','zzzz'); await pg.waitForTimeout(100);
  await pg.screenshot({ path: out('u_empty.png'), clip:{x:0,y:900,width:400,height:700}, fullPage:true });
  await pg.fill('#q','');
  // popups
  await pg.click('#langBtn'); await pg.waitForTimeout(100); await pg.screenshot({ path: out('u_lang.png') });
  await pg.click('#langClose');
  await pg.evaluate(() => document.getElementById('adminBtn').click()); await pg.waitForTimeout(150);   // the button is hidden until the shared database is set up
  await pg.screenshot({ path: out('u_form.png') });
  console.log('400 overflow', await ov(pg));
  // Mumbra Friday noon, Urdu
  pg = await page(400, '2026-11-27T06:30:00Z', () => { try { localStorage.setItem('mjt-city','Mumbra'); localStorage.setItem('mjt-lang','ur'); } catch(e){} });
  await pg.screenshot({ path: out('u_ur_top.png') });
  await pg.locator('#list > *').nth(2).screenshot({ path: out('u_ur_card3.png') });
  console.log('ur overflow', await ov(pg));
  // narrow + wide
  pg = await page(360, '2026-11-27T07:30:00Z'); console.log('360 overflow', await ov(pg)); await pg.locator('#list > *').first().screenshot({ path: out('u_360.png') });
  pg = await page(900, '2026-11-27T07:30:00Z'); console.log('900 overflow', await ov(pg)); await pg.screenshot({ path: out('u_900.png') });
  console.log('ERR', JSON.stringify(errs));
  process.exitCode = errs.length ? 1 : 0;
  await b.close();
})();
