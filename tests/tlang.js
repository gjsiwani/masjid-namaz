const { chromium } = require('playwright');
const { PAGE_URL, out, pick, dbMock, ready } = require('./helpers');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  await dbMock(ctx);
  const pg = await ctx.newPage(); const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  await pg.clock.install({ time: new Date('2026-11-27T07:30:00Z') }); // Friday 1:00 PM IST
  await pg.goto(PAGE_URL); await ready(pg);
  console.log('DEFAULT', await pg.textContent('.intro h1'), '| dir', await pg.evaluate(() => document.documentElement.dir));
  const ids = ['hing','en','ur','gu'];
  const hinglishWords = /Karein|Dekho|Galat|Jamaa?t|Waqt|Abhi|Masjid ya|Peela|Hara|dikh|mein\b/;
  for (const id of ids) {
    await pg.click('#langBtn'); await pg.waitForTimeout(80);
    await pg.click(`.lang-opt[data-l="${id}"]`); await pg.waitForTimeout(150);
    const body = await pg.evaluate(() => document.body.innerText);
    const ov = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    const raw = (body.match(/\{\w+\}/g) || []);
    const hing = id==='hing' ? '-' : (body.match(hinglishWords) || []).join(',');
    console.log(id.padEnd(4), 'dir', await pg.evaluate(() => document.documentElement.dir), '| overflow', ov, '| rawPlaceholders', raw.length, '| leftoverHinglish', hing || 'none', '| h1:', (await pg.textContent('.intro h1')).slice(0,30));
    if (id==='ur'||id==='gu') await pg.screenshot({ path: out(`l_${id}.png`) });
  }
  // persistence + Mumbra cards in Urdu
  await pg.click('#langBtn'); await pg.click('.lang-opt[data-l="ur"]'); await pg.waitForTimeout(100);
  await pick(pg, 'city', 'Mumbra');
  await pg.locator('#list > *').first().screenshot({ path: out('l_ur_card.png') });
  await pg.reload(); await ready(pg);
  console.log('RELOAD h1', await pg.textContent('.intro h1'));
  console.log('ERR', JSON.stringify(errs));
  process.exitCode = errs.length ? 1 : 0;
  await b.close();
})();
