// Themes: Green (the default) and Classic, each light from sunrise to Maghrib and dark at night, with the sky telling the time
// of day (sky.js: dawn, morning, golden afternoon, sunset, dusk); the theme popup, the saved choice, the logo, gold accents in
// both themes, tinted (not white) day colours, readable text at every time of day, and every colour token defined in every theme.
// Nanded on Thursday 3 December 2026: Fajr 5:22 AM, sunrise 6:38 AM, Zuhr 12:11 PM, Maghrib 5:42 PM, Isha 7:00 PM.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const { serve, dbMock, ready, DATA, CITY } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8800, BASE = `http://localhost:${PORT}/`;
const IST = hm => { const [h, m] = hm.split(':').map(Number); return new Date(Date.UTC(2026, 11, 3, h, m) - 330 * 60000).toISOString(); };

(async () => {
  const srv = await serve(PORT); const b = await chromium.launch(); const errs = [];
  const page = async ({ at = IST('23:00'), theme = null, w = 390, lang = 'en', city = 'Nanded' } = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: 844 }, reducedMotion: 'reduce' });
    await dbMock(ctx);
    await ctx.addInitScript(([l, t, c]) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('mjt-lang', l); localStorage.setItem('mjt-city', c); if (t) localStorage.setItem('mjt-theme', t); }, [lang, theme, CITY[city]]);
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
    await pg.clock.install({ time: new Date(at) });
    await pg.goto(BASE); await ready(pg);
    pg.done = () => ctx.close();
    return pg;
  };
  const look = pg => pg.evaluate(() => {
    const r = document.documentElement, v = n => getComputedStyle(r).getPropertyValue(n).trim();
    return { theme: r.dataset.theme, mode: r.dataset.mode, meta: document.querySelector('meta[name="theme-color"]').content.toLowerCase(), sky: v('--sky-1'),
      logo: [...document.querySelectorAll('.brand .logo')].filter(i => getComputedStyle(i).display !== 'none').map(i => i.getAttribute('src')).join(),
      tab: document.querySelector('link[rel="icon"][type="image/svg+xml"]').getAttribute('href'),
      fill: v('--accent-fill').toUpperCase(), card: v('--card-1').toUpperCase(), dlg: v('--dlg').toUpperCase(), facade: v('--facade').toUpperCase(),
      saved: localStorage.getItem('mjt-theme'), sideways: document.documentElement.scrollWidth > innerWidth };
  });

  // 1. Green is the default; night at 11 PM; the green logo; the browser bar follows the sky
  let pg = await page(); let l = await look(pg);
  chk('Green is the default theme for everyone (nothing saved), dark at night, green logo and tab icon, browser bar the colour of the sky',
    l.theme === 'green' && l.mode === 'night' && l.saved === null && l.logo === 'icons/icon-green.svg' && l.tab === 'icons/icon-green.svg' && /^#[0-9a-f]{6}$/.test(l.meta) && l.meta !== '#0d1238' && !l.sideways, l);
  const greenNight = l; await pg.done();

  // 2. day and night follow the sun for the city: just before / after sunrise and Maghrib
  const modes = {};
  for (const t of ['06:37', '06:39', '13:00', '17:41', '17:43']) { pg = await page({ at: IST(t) }); modes[t] = (await look(pg)).mode; await pg.done(); }
  chk('day from sunrise (6:38 AM) to Maghrib (5:42 PM), night otherwise', JSON.stringify(modes) === JSON.stringify({ '06:37': 'night', '06:39': 'day', '13:00': 'day', '17:41': 'day', '17:43': 'night' }), modes);
  pg = await page({ at: IST('17:41') }); const before = (await look(pg)).mode; await pg.clock.runFor(150000); const after = await look(pg);
  chk('an open page turns to night colours at Maghrib by itself (no reload)', before === 'day' && after.mode === 'night' && after.sky !== '' && after.meta !== '', { before, after: after.mode });
  await pg.done();

  // 3. day colours are light tints of the theme, not white; gold buttons in both themes
  const days = {};
  for (const th of ['green', 'classic']) { pg = await page({ at: IST('13:00'), theme: th }); days[th] = await look(pg); await pg.done(); }
  const white = x => /^#F[EF]F[EF]F[EF]$/.test(x) || x === '#FFF' || x === 'WHITE';
  chk('by day the cards, popups and masjid wall are a light tint of the theme (not white)',
    ['green', 'classic'].every(th => ![days[th].card, days[th].dlg, days[th].facade].some(white) && days[th].mode === 'day') && days.green.card !== days.classic.card, days);
  pg = await page({ theme: 'classic' }); const classicNight = await look(pg); await pg.done();
  chk('Green uses the same gold as Classic for buttons and highlights (night and day)', greenNight.fill === classicNight.fill && greenNight.fill === '#F4C35A' && days.green.fill === days.classic.fill, { gn: greenNight.fill, cn: classicNight.fill, gd: days.green.fill, cd: days.classic.fill });
  const [cr, cg, cb] = [1, 3, 5].map(i => parseInt(classicNight.card.slice(i, i + 2), 16));   /* dark navy: blue strongest, still dark */
  chk('Classic at night stays night blue (navy cards) with the navy logo', classicNight.theme === 'classic' && classicNight.mode === 'night' && cb > cg && cg >= cr && cb < 110 && classicNight.logo === 'icons/icon.svg', classicNight);

  // 4. the theme popup: two choices, saved, follows on reload, keyboard friendly
  pg = await page();
  await pg.click('#themeBtn'); await pg.waitForTimeout(150);
  const pop = await pg.evaluate(() => ({ open: !document.getElementById('themeBox').hidden, opts: [...document.querySelectorAll('#themeMain .theme-opt')].map(x => x.dataset.th + ':' + x.getAttribute('aria-pressed')),
    focus: document.activeElement.dataset.th, label: document.getElementById('themeBtn').getAttribute('aria-label') }));
  chk('the palette button opens "Choose a theme" with Green (chosen) and Classic; focus on the chosen one', pop.open && JSON.stringify(pop.opts) === '["green:true","classic:false"]' && pop.focus === 'green' && pop.label === 'Theme: Green', pop);
  for (let i = 0; i < 6; i++) await pg.keyboard.press('Tab');
  const trapped = await pg.evaluate(() => document.getElementById('themeBox').contains(document.activeElement));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  const esc = await pg.evaluate(() => ({ closed: document.getElementById('themeBox').hidden, focus: document.activeElement.id }));
  chk('Tab stays inside the popup; Escape closes it and returns focus to the button', trapped && esc.closed && esc.focus === 'themeBtn', { trapped, esc });
  await pg.click('#themeBtn'); await pg.click('.theme-opt[data-th="classic"]'); await pg.waitForTimeout(150);
  l = await look(pg);
  const after2 = await pg.evaluate(() => ({ closed: document.getElementById('themeBox').hidden, focus: document.activeElement.id, label: document.getElementById('themeBtn').getAttribute('aria-label') }));
  chk('choosing Classic switches at once (colours, sky, browser bar, logo, tab icon), saves it and closes the popup',
    l.theme === 'classic' && l.saved === 'classic' && l.logo === 'icons/icon.svg' && l.tab === 'icons/icon.svg' && l.meta !== greenNight.meta && l.sky !== greenNight.sky && after2.closed && after2.focus === 'themeBtn' && after2.label === 'Theme: Classic', { l, after2 });
  await pg.reload(); await pg.waitForTimeout(300); l = await look(pg);
  chk('the choice is remembered after a reload (set before the page shows, no flash of the other theme)', l.theme === 'classic' && l.mode === 'night' && l.tab === 'icons/icon.svg', l);
  await pg.click('#themeBtn'); await pg.click('.theme-opt[data-th="green"]'); await pg.waitForTimeout(150); l = await look(pg);
  chk('back to Green', l.theme === 'green' && l.saved === 'green' && l.logo === 'icons/icon-green.svg' && l.tab === 'icons/icon-green.svg', l);
  await pg.done();

  // 5. the popup in Urdu, and nothing pushes the page sideways on a small phone in any of the four looks
  pg = await page({ lang: 'ur', w: 320 }); await pg.click('#themeBtn'); await pg.waitForTimeout(150);
  const ur = await pg.evaluate(() => ({ title: document.getElementById('themeTitle').textContent, names: [...document.querySelectorAll('#themeMain .theme-opt')].map(x => x.textContent), label: document.getElementById('themeBtn').getAttribute('aria-label') }));
  chk('theme popup and button label in the chosen language (Urdu)', ur.title === 'تھیم منتخب کریں' && /سبز/.test(ur.names[0]) && /کلاسک/.test(ur.names[1]) && ur.label === 'تھیم: سبز', ur);
  await pg.done();
  const side = [];
  for (const th of ['green', 'classic']) for (const t of ['13:00', '23:00']) { pg = await page({ theme: th, at: IST(t), w: 320 }); if ((await look(pg)).sideways) side.push(th + ' ' + t); await pg.done(); }
  chk('no sideways scroll at 320 px in Green and Classic, by day and at night', !side.length, side);

  // 6. every theme block defines the same colour tokens, and every token the page uses is defined
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), css = html.slice(0, html.indexOf('</style>'));
  const block = sel => { const i = css.indexOf(sel + ' {\n'), j = css.indexOf('\n}\n', i); return [...css.slice(i, j).matchAll(/^\s+(--[\w-]+):/gm)].map(m => m[1]); };
  const root = block(':root'), day = block(':root[data-mode="day"]'), cl = block(':root[data-theme="classic"]'), cld = block(':root[data-theme="classic"][data-mode="day"]');
  const mode = new Set(day.filter(n => !cl.includes(n))), theme = x => x.filter(n => cl.includes(n)).sort().join();
  const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map(m => m[1])), defined = new Set([...root, ...day, ...cl, ...cld, '--p', '--i', '--k', '--d', '--mx', '--my']);
  chk('Green (night, day) and Classic (night, day) each define all ' + cl.length + ' colour tokens; every token used is defined',
    cl.length > 80 && theme(root) === theme(cl) && theme(day) === theme(cl) && cld.slice().sort().join() === cl.slice().sort().join() && [...mode].every(n => root.includes(n)) && [...used].every(n => defined.has(n)),
    { missingGreenNight: cl.filter(n => !root.includes(n)), missingGreenDay: cl.filter(n => !day.includes(n)), missingClassicDay: cl.filter(n => !cld.includes(n)), undefinedUsed: [...used].filter(n => !defined.has(n)) });

  // 7. the time of day is in the sky (sky.js): cards, popups and text keep exactly the night or day colours (never a muddy mix),
  //    the sky goes from night through dawn, a warm morning, the day sky, golden afternoon and sunset to dusk and night
  const rgbOf = s => { s = s.trim(); const h = /^#([0-9a-f]{6})$/i.exec(s); if (h) { const n = parseInt(h[1], 16); return [n >> 16, n >> 8 & 255, n & 255]; } return /rgba?\(([^)]+)\)/.exec(s)[1].split(/[\s,/]+/).slice(0, 3).map(Number); };
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const Y = s => { const c = rgbOf(s); return .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]); };
  const ratio = (a, b) => { const x = Y(a), y = Y(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const same = (a, b) => rgbOf(a).join() === rgbOf(b).join(), near = (a, b) => rgbOf(a).every((v, i) => Math.abs(v - rgbOf(b)[i]) <= 2);
  const tok = (sel, n) => { const i = css.indexOf(sel + ' {\n'), blk = css.slice(i, css.indexOf('\n}\n', i)); return (blk.match(new RegExp('\n\\s+' + n + ': ([^;]+);')) || [])[1]; };
  const SEL = { green: { night: ':root', day: ':root[data-mode="day"]' }, classic: { night: ':root[data-theme="classic"]', day: ':root[data-theme="classic"][data-mode="day"]' } };
  const TOK = { card: '--card-1', dlg: '--dlg', text: '--text', text2: '--text-2', text3: '--text-3', acc: '--accent-2', sky1: '--sky-1', sky2: '--sky-2', sky3: '--sky-3' };
  const PAL = {}; for (const th in SEL) { PAL[th] = {}; for (const side in SEL[th]) { PAL[th][side] = {}; for (const [k, n] of Object.entries(TOK)) PAL[th][side][k] = tok(SEL[th][side], n); } }
  const look2 = p => p.evaluate(TOK => { const cs = getComputedStyle(document.documentElement), o = { mode: document.documentElement.dataset.mode, night: +cs.getPropertyValue('--night'), meta: document.querySelector('meta[name="theme-color"]').content };
    for (const [k, n] of Object.entries(TOK)) o[k] = cs.getPropertyValue(n).trim(); return o; }, TOK);
  const DAY = ['19:30', '05:10', '05:45', '06:10', '06:30', '06:37', '06:39', '07:10', '08:30', '10:00', '13:00', '16:30', '17:20', '17:41', '17:43', '18:00', '18:20', '18:40', '19:30'];
  const days2 = {};
  for (const th of ['green', 'classic']) { days2[th] = []; for (const t of DAY) { pg = await page({ theme: th, at: IST(t) }); days2[th].push(Object.assign({ t }, await look2(pg))); await pg.done(); } }
  const at = (th, t) => days2[th].find(x => x.t === t), sideOf = x => x.mode === 'day' ? 'day' : 'night';
  const mixed = [];
  for (const th of ['green', 'classic']) for (const x of days2[th]) for (const k of ['card', 'dlg', 'text', 'text2', 'text3', 'acc']) if (!same(x[k], PAL[th][sideOf(x)][k])) mixed.push(`${th} ${x.t} ${k} ${x[k]}`);
  chk('cards, popups and text are always exactly the night colours, or from sunrise to Maghrib exactly the day colours (never a muddy mix)', !mixed.length, mixed.slice(0, 8));
  chk('Isha to Fajr: exactly today\'s night sky; from mid-morning until an hour before Maghrib: exactly today\'s day sky (not white, no orange)', ['green', 'classic'].every(th => ['19:30', '05:10'].every(t => ['sky1', 'sky2', 'sky3'].every(k => same(at(th, t)[k], PAL[th].night[k])) && at(th, t).night === 1) &&
    ['08:30', '10:00', '13:00', '16:30'].every(t => ['sky1', 'sky2', 'sky3'].every(k => same(at(th, t)[k], PAL[th].day[k])) && at(th, t).night === 0)), ['green', 'classic'].map(th => days2[th].map(x => x.t + ' ' + x.sky3).join(', ')));
  const warm = s => { const c = rgbOf(s); return c[0] > c[2] && c[0] > c[1]; }, dark = s => Y(s) < .06, light = s => Y(s) > .44;
  chk('the sky tells the time: a rose horizon just before sunrise, a warm morning just after it, sunset colours in the last minutes before Maghrib, a rose dusk after it (light text on a dark sky, dark text on a light one)',
    ['green', 'classic'].every(th => warm(at(th, '06:30').sky3) && dark(at(th, '06:30').sky3) && warm(at(th, '06:39').sky3) && light(at(th, '06:39').sky3) && warm(at(th, '17:20').sky3) && light(at(th, '17:20').sky3) &&
      warm(at(th, '17:41').sky3) && light(at(th, '17:41').sky1) && warm(at(th, '17:43').sky3) && dark(at(th, '17:43').sky3) && days2[th].every(x => /^#[0-9a-f]{6}$/.test(x.meta) && same(x.meta, x.sky1))) &&
    new Set(days2.green.map(x => x.sky3)).size >= 12, ['green', 'classic'].map(th => days2[th].map(x => x.t + ' ' + x.sky1 + ' ' + x.sky3).join(', ')));
  const green = s => { const c = rgbOf(s); return c[1] > c[0] && c[1] >= c[2] - 4; };
  chk('Green theme at sunrise and sunset: the upper sky stays green, the warm colour only at the horizon',
    ['06:10', '06:30', '06:37', '06:39', '07:10', '17:20', '17:41', '17:43', '18:00', '18:20'].every(t => green(at('green', t).sky1) && green(at('green', t).sky2)), ['06:30', '06:39', '17:41', '17:43'].map(t => t + ' ' + at('green', t).sky1 + ' ' + at('green', t).sky2 + ' ' + at('green', t).sky3));
  const weak = [];
  for (const th of ['green', 'classic']) for (const x of days2[th]) for (const ink of ['text', 'text2', 'text3', 'acc']) for (const bg of ['card', 'dlg', 'sky1', 'sky2', 'sky3']) { const r = ratio(x[ink], x[bg]); if (r < 4.5) weak.push(`${th} ${x.t} ${ink} on ${bg}: ${r.toFixed(2)}`); }
  chk('text stays readable on cards, popups and every colour of the sky at every time of day (WCAG AA, 4.5:1)', !weak.length, weak.slice(0, 8));
  chk('stars fade out before sunrise and come back after Maghrib; the page turns light at sunrise and dark at Maghrib', ['green', 'classic'].every(th => at(th, '06:10').night > 0 && at(th, '06:10').night < 1 &&
    at(th, '18:20').night > 0 && at(th, '18:20').night < 1 && at(th, '06:39').night === 0 && at(th, '17:41').night === 0 && at(th, '06:37').mode === 'night' && at(th, '06:39').mode === 'day' && at(th, '17:41').mode === 'day' && at(th, '17:43').mode === 'night'),
    days2.green.map(x => x.t + ' ' + x.mode + ' ' + x.night));
  pg = await page({ at: IST('06:10') }); const c1 = await look2(pg); await pg.clock.runFor(300000); const c2 = await look2(pg);
  await pg.click('#themeBtn'); await pg.click('.theme-opt[data-th="classic"]'); await pg.waitForTimeout(150); const c3 = await look2(pg); await pg.done();
  pg = await page({ theme: 'classic', at: IST('06:15') }); const c4 = await look2(pg); await pg.done();
  chk('an open page keeps its sky in step by itself (no reload), and switching theme shows that theme\'s sky for the moment',
    !same(c2.sky3, c1.sky3) && same(c2.card, c1.card) && near(c3.sky1, c4.sky1) && near(c3.sky3, c4.sky3) && same(c3.card, PAL.classic.night.card) && !same(c3.sky3, PAL.classic.night.sky3), { c1: c1.sky3, c2: c2.sky3, c3: c3.sky3, c4: c4.sky3 });
  const sky = fs.readFileSync(path.join(__dirname, '..', 'sky.js'), 'utf8');
  const ends = th => { const m = new RegExp(th + ": \\{\\s*night: \\['([^']+)', '([^']+)', '([^']+)'[^\\n]*\\n\\s*day: \\['([^']+)', '([^']+)', '([^']+)'").exec(sky); return m ? m.slice(1) : []; };
  pg = await page({ city: 'Mumbra' }); const ll = await pg.evaluate(() => localStorage.getItem('mjt-city-ll')); await pg.done();
  const mc = DATA.cities[CITY.Mumbra].location;
  chk('sky.js colours the page for the chosen city (its place comes from the database, saved by the page), and its night and day skies are the ones in the CSS',
    ll === mc.lat + ',' + mc.lng && /mjt-city-ll/.test(sky) && !/Mumbra|Palghar/.test(sky) &&
    ['green', 'classic'].every(th => ends(th).join() === [PAL[th].night.sky1, PAL[th].night.sky2, PAL[th].night.sky3, PAL[th].day.sky1, PAL[th].day.sky2, PAL[th].day.sky3].join()), { green: ends('green'), classic: ends('classic') });

  chk('no script errors', !errs.length, errs);
  console.log(`\n${ok} passed, ${bad} failed`);
  process.exitCode = bad ? 1 : 0;
  await b.close(); srv.close();
})();
