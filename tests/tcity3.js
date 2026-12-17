// Smoke check (needs the Firebase emulator, see emu.js): update a Mumbra masjid (Taiba Masjid) from its own card, picking
// the times, with its PIN, and see the card change. Prints what it finds; fails on page errors or when the save is missing.
const { chromium } = require('playwright');
const { serve, eachPage, pick, setTime, ready, data, masjidId, pinHash } = require('./helpers');
const { EMU } = require('./emu');
(async () => {
  const TAIBA = masjidId('Taiba Masjid', 'Mumbra'), PIN = '654321';
  await EMU.reset();
  await EMU.owner('PUT', '/', Object.assign(data(), { pins: { [TAIBA]: pinHash(TAIBA, PIN) } }));
  const srv = await serve(8853); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 900 } });
  await ctx.route('https://unpkg.com/**', r => r.abort());
  await EMU.route(ctx);
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.clock.install({ time: new Date('2026-12-02T04:30:00Z') });   // the picker offers that day's times
  await pg.goto('http://localhost:8853/'); await ready(pg);
  await pick(pg, 'city', 'Mumbra');
  const keys = (await eachPage(pg, p => p.$$eval('#list .card', cs => cs.map(c => c.getAttribute('data-key'))))).flat();
  console.log('Mumbra masjids', keys.length, '| Taiba listed:', keys.includes(TAIBA));
  for (let i = 0; !(await pg.$(`#list [data-upd="${TAIBA}"]`)) && i < 10; i++) await pg.click('#pager .pager-next');   // its page
  await pg.click(`#list [data-upd="${TAIBA}"]`); await pg.waitForSelector('#updBox:not([hidden])');
  console.log('form for:', await pg.textContent('#uName'), '| fajr:', await pg.textContent('.tc[data-tk="u:fajr.j1"] .tc-v'), '| PIN asked:', await pg.isVisible('#pinRow'));
  await setTime(pg, 'fajr', '06:15'); await setTime(pg, 'jumuah2', '14:30');
  await pg.fill('#u-pin', PIN); await pg.click('#uSave');
  await pg.waitForSelector('#updBox', { state: 'hidden', timeout: 10000 }).catch(() => {});
  console.log('msg:', JSON.stringify(await pg.textContent('#uMsg')), '| form open:', await pg.isVisible('#updBox'));
  const saved = (await EMU.owner('GET', '/namaz/' + TAIBA)).prayers;
  const ok = saved.fajr.jamaats.j1 === '06:15' && saved.jumuah.jamaats.j2 === '14:30';
  console.log('saved:', JSON.stringify({ fajr: saved.fajr, jumuah: saved.jumuah }));
  const t = await pg.locator(`#list [data-key="${TAIBA}"]`).first().textContent();
  console.log('card has 6:15:', t.includes('6:15'), '| 2nd Jumuah 2:30:', t.includes('2:30'));
  console.log('ERR', JSON.stringify(errs));
  process.exitCode = errs.length || !ok ? 1 : 0;
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
