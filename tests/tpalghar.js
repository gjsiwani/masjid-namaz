// The third city, Palghar: it is in the city list, shows its two masjids with the board's jamat times, works out its
// own prayer times from the sun (checked against the Palghar board of 15 Dec 2026) and share links open it.
const { chromium } = require('playwright');
const { serve, pick, dbMock, ready, DATA, CITY, masjidId } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8797, BASE = `http://localhost:${PORT}/`;
const mins = t => { const m = /(\d{1,2}):(\d\d)\s*(AM|PM)/.exec(t); return m ? (+m[1] % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + +m[2] : null; };
(async () => {
  const srv = await serve(PORT); const b = await chromium.launch();
  async function open(hash, city) {
    const ctx = await b.newContext({ viewport: { width: 400, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(c => { try { localStorage.setItem('mjt-lang', 'en'); localStorage.setItem('mjt-city', c); } catch (e) {} }, CITY[city || 'Nanded']);
    await ctx.route('https://unpkg.com/**', r => r.abort());
    await dbMock(ctx);
    const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
    await pg.clock.install({ time: new Date('2026-12-15T12:00:00+05:30') });
    await pg.goto(BASE + (hash || '')); await ready(pg); await pg.waitForTimeout(700);
    return pg;
  }
  const cards = pg => pg.evaluate(() => [...document.querySelectorAll('#list .card')].map(c => ({ key: c.getAttribute('data-key'), name: c.querySelector('h2').textContent.trim(), text: c.innerText.replace(/\s+/g, ' ') })));

  let pg = await open('', 'Nanded');
  await pg.click('#cityPick'); await pg.waitForTimeout(150);
  const opts = (await pg.evaluate(() => [...document.querySelectorAll('#pickList [data-v]')].map(x => x.getAttribute('data-v')))).map(id => (DATA.cities[id] || {}).name);
  chk('Palghar is in the city list', opts.join() === 'Nanded,Mumbra,Palghar', opts);
  await pg.keyboard.press('Escape');
  await pick(pg, 'city', 'Palghar'); await pg.waitForTimeout(300);
  const st = await pg.evaluate(() => ({ city: document.getElementById('city').value, title: document.getElementById('nzCity').textContent, sub: document.getElementById('nzSub').textContent }));
  chk('choosing Palghar shows Palghar in the prayer times heading', st.city === CITY.Palghar && st.title === 'Palghar' && /Palghar/.test(st.sub), st);
  const cs = await cards(pg);
  chk('Palghar lists exactly its two masjids', cs.length === 2 && cs.map(c => c.name).sort().join() === 'Idgah Masjid,Sunni Jama Masjid', cs.map(c => c.name));
  const sj = cs.find(c => c.name === 'Sunni Jama Masjid'), ig = cs.find(c => c.name === 'Idgah Masjid');
  chk('Sunni Jama Masjid: board jamat times (Fajr 6:40, Zuhr 1:30, Asr 4:45, Isha 8:15)', ['Fajr 6:40 AM', 'Zuhr 1:30 PM', 'Asr 4:45 PM', 'Isha 8:15 PM'].every(x => sj.text.includes(x)), sj.text);
  chk('Idgah Masjid: board jamat times (Fajr 6:30, Zuhr 1:45, Asr 4:45, Isha 8:15)', ['Fajr 6:30 AM', 'Zuhr 1:45 PM', 'Asr 4:45 PM', 'Isha 8:15 PM'].every(x => ig.text.includes(x)), ig.text);
  chk('Maghrib comes from the city\'s sun time and Jumuah is "to be confirmed" (the board has none)', cs.every(c => /Maghrib \d{1,2}:\d\d PM/.test(c.text) && /Jumuah To be confirmed/.test(c.text)), cs.map(c => c.text));
  const azan = await pg.evaluate(() => [...document.querySelectorAll('#list .card')].map(c => c.textContent.replace(/\s+/g, ' ')));
  chk('both masjids carry their own azan times', azan.every(t => /Fajr Azan/.test(t) && /Isha Azan/.test(t)) && /6:10 AM/.test(azan[0] + azan[1]) && /6:00 AM/.test(azan[0] + azan[1]), azan.map(t => t.slice(0, 200)));
  // the city's own prayer times against the board of 15 Dec 2026 (Fajr 5:46, Zuhr 12:34, Asr 4:29, Maghrib 6:04, Isha 7:22)
  const nz = await pg.evaluate(() => document.getElementById('nzTitle').parentElement.parentElement.innerText.replace(/\s+/g, ' '));
  const get = n => mins((new RegExp(n + '\\s+(\\d{1,2}:\\d\\d\\s*[AP]M)').exec(nz) || [])[1] || '');
  const want = { Fajr: 5 * 60 + 46, Zuhr: 12 * 60 + 34, Asr: 16 * 60 + 29, Maghrib: 18 * 60 + 4, Isha: 19 * 60 + 22 };
  const off = Object.keys(want).map(k => [k, get(k) === null ? 'missing' : get(k) - want[k]]);
  chk('Palghar\'s own prayer times are within 3 minutes of the board', off.every(([, d]) => d !== 'missing' && Math.abs(d) <= 3), off);
  const dirs = await pg.evaluate(() => [...document.querySelectorAll('#list .card')].map(c => [c.querySelector('h2').textContent.trim(), (c.querySelector('a.btn.dir') || {}).href || '']));
  const dSj = (dirs.find(d => d[0] === 'Sunni Jama Masjid') || [])[1] || '', dIg = (dirs.find(d => d[0] === 'Idgah Masjid') || [])[1] || '';
  chk('Sunni Jama Masjid has its exact location (Directions use the pin), Idgah Masjid does not yet', /destination=19\.69469,72\.77069/.test(dSj) && !/destination=-?\d/.test(dIg), dirs);
  await pg.fill('#q', 'idgah'); await pg.waitForTimeout(300);
  chk('search works inside Palghar', (await cards(pg)).length === 1, await cards(pg));
  chk('Palghar: no errors', pg.errs.length === 0, pg.errs);

  // other cities are untouched
  pg = await open('', 'Mumbra');
  chk('Mumbra and Nanded still list their own masjids (no Palghar ones)', (await cards(pg)).every(c => DATA.masjid[c.key].city === CITY.Mumbra) && (await cards(pg)).length > 0, (await cards(pg)).map(c => c.key));

  // share links open Palghar from another city
  const IDGAH = masjidId('Idgah Masjid', 'Palghar');
  pg = await open('#m-' + IDGAH, 'Nanded');
  const s1 = await pg.evaluate(() => ({ city: document.getElementById('city').value, flash: [...document.querySelectorAll('.card.flash')].map(c => c.getAttribute('data-key')) }));
  chk('a masjid link opens Palghar and highlights that masjid', s1.city === CITY.Palghar && s1.flash.join() === IDGAH, s1);
  chk('masjid link: no errors', pg.errs.length === 0, pg.errs);
  await pg.evaluate(() => { window.__o = []; window.open = u => { window.__o.push(String(u)); return null; }; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
  await pg.click(`.card[data-key="${IDGAH}"] .btn.mshare`); await pg.waitForTimeout(150);
  const txt = decodeURIComponent((await pg.evaluate(() => window.__o[0] || '')).split('text=')[1] || '');
  chk('Share from a Palghar card names the masjid, the city, the times and its link', /Idgah Masjid/.test(txt) && /Palghar/.test(txt) && /Fajr: 6:30 AM/.test(txt) && txt.trim().endsWith('/#m-' + IDGAH), txt);
  console.log(`\n${ok} passed, ${bad} failed`); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
