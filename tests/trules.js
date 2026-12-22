// Database rules (database.rules.json) on Firebase's local emulator: who can read and write what,
// the PIN check (5 tries a day per phone), new masjids / programmes and changes without a PIN waiting for approval, and the data checks.
// Run from the repository root: npx firebase emulators:exec --only database,auth --project demo-jamat "node tests/trules.js"
const crypto = require('crypto');
const { EMU } = require('./emu');

let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  -> ' + info));
}
const NOW = { '.sv': 'timestamp' };
const uuid = () => crypto.randomUUID();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

async function expect(name, want, method, path, body, who) {
  const r = await EMU.req(method, path, body, who);
  check(name + (want ? ' (allowed)' : ' (refused)'), want ? r.ok : r.status === 401 || r.status === 403, r.status + ' ' + r.text.slice(0, 160));
  return r;
}

(async () => {
  await EMU.reset();
  const CITY = uuid(), CITY2 = uuid(), A = uuid(), B = uuid(), PA = uuid(), PV = uuid();
  const day = 864e5, t0 = Date.now() - 10 * day;
  await EMU.owner('PUT', '/', {
    cities: {
      [CITY]: { name: 'Nanded', label: 'Nanded', location: { lat: 19.1383, lng: 77.321 }, order: 1, status: 'active', createdAt: t0, updatedAt: t0 },
      [CITY2]: { name: 'Mumbra', label: 'Mumbra, Thane', location: { lat: 19.1859, lng: 73.0205 }, order: 2, status: 'active', createdAt: t0, updatedAt: t0 }
    },
    masjid: {
      [A]: { name: 'Masjid A', city: CITY, order: 1, area: 'Area A', location: { lat: 19.14, lng: 77.32 }, status: 'active', createdAt: t0, updatedAt: t0 },
      [B]: { name: 'Masjid B', city: CITY2, order: 1, area: 'Area B', status: 'active', createdAt: t0, updatedAt: t0 }
    },
    namaz: {
      [A]: { prayers: { fajr: { jamaats: { j1: '06:15' } } }, confirmedAt: t0, createdAt: t0, updatedAt: t0 },
      [B]: { prayers: { zuhr: { jamaats: { j1: '13:30' } } }, confirmedAt: t0, createdAt: t0, updatedAt: t0 }
    },
    programs: {
      [PA]: { title: 'Jalsa', city: CITY, masjid: A, date: '2026-12-20', status: 'scheduled', posters: { p1: { path: 'posters/a.jpg' } }, createdAt: t0, updatedAt: t0 },
      [PV]: { title: 'Mehfil', city: CITY, venue: { name: 'Hall', area: 'Chowk' }, date: '2026-12-21', status: 'scheduled', createdAt: t0, updatedAt: t0 }
    },
    meta: { schemaVersion: 1 },
    pins: { [A]: sha(A + ':123456') }
  });
  const anon = await EMU.signUp(), d1 = await EMU.signUp(), d2 = await EMU.signUp(), d3 = await EMU.signUp(), admin = await EMU.signUp();
  await EMU.owner('PUT', '/admins/' + admin.uid, true);

  // ---- 1. Reading ----
  for (const p of ['/cities', '/masjid', '/namaz', '/programs', '/masjidIndex', '/meta']) await expect('anyone reads ' + p, true, 'GET', p);
  for (const p of ['/pendingMasjid', '/pendingPrograms', '/requests', '/pins', '/pinTries', '/pinChecks', '/submitTries', '/uploadTries', '/admins', '/']) await expect('nobody reads ' + p, false, 'GET', p, undefined, anon);
  await expect('a phone cannot read the PIN hashes even of its own masjid', false, 'GET', '/pins/' + A, undefined, d1);
  await expect('an admin reads new masjids waiting for approval', true, 'GET', '/pendingMasjid', undefined, admin);
  await expect('an admin reads requests', true, 'GET', '/requests', undefined, admin);
  await expect('an admin still cannot read PIN hashes', false, 'GET', '/pins', undefined, admin);
  await expect('each admin can see their own admin entry', true, 'GET', '/admins/' + admin.uid, undefined, admin);
  await expect('...but not anyone else\'s', false, 'GET', '/admins/' + admin.uid, undefined, d1);

  // ---- 2. PIN: 5 tries in 24 hours per phone, and a save only with the right PIN ----
  const goodNamaz = { prayers: { fajr: { azan: '05:45', jamaats: { j1: '06:20', j2: '06:50' } }, maghrib: { jamaatAfterStart: 3 }, jumuah: { azan: '13:00', bayan: '13:05', khutbah: '13:20', jamaats: { j1: '13:30' } } }, confirmedAt: NOW, createdAt: t0, updatedAt: NOW };
  await expect('times cannot be saved without any PIN try', false, 'PUT', '/namaz/' + A, goodNamaz, d1);
  await expect('times cannot be saved without signing in', false, 'PUT', '/namaz/' + A, goodNamaz);
  const wrong = sha(A + ':000000');
  await expect('try 1 (wrong PIN) is recorded', true, 'PUT', `/pinTries/${A}/${d1.uid}`, { guess: wrong, count: 1, since: NOW }, d1);
  await expect('the wrong PIN does not pass the check', false, 'PUT', `/pinChecks/${A}/${d1.uid}`, NOW, d1);
  await expect('the wrong PIN does not save times', false, 'PUT', '/namaz/' + A, goodNamaz, d1);
  const since = JSON.parse((await EMU.req('GET', `/pinTries/${A}/${d1.uid}`, undefined, d1)).text).since;
  await expect('a phone reads its own tries', true, 'GET', `/pinTries/${A}/${d1.uid}`, undefined, d1);
  await expect('...but not another phone\'s', false, 'GET', `/pinTries/${A}/${d1.uid}`, undefined, d2);
  for (let n = 2; n <= 5; n++) await expect('try ' + n, true, 'PUT', `/pinTries/${A}/${d1.uid}`, { guess: sha(A + ':00000' + n), count: n, since }, d1);
  await expect('try 6 in the same 24 hours', false, 'PUT', `/pinTries/${A}/${d1.uid}`, { guess: sha(A + ':123456'), count: 6, since }, d1);
  await expect('starting the count again early', false, 'PUT', `/pinTries/${A}/${d1.uid}`, { guess: sha(A + ':123456'), count: 1, since: NOW }, d1);
  await expect('deleting its own tries', false, 'DELETE', `/pinTries/${A}/${d1.uid}`, undefined, d1);
  await expect('skipping a number', false, 'PUT', `/pinTries/${A}/${d2.uid}`, { guess: wrong, count: 2, since: NOW }, d2);
  await expect('writing another phone\'s tries', false, 'PUT', `/pinTries/${A}/${d2.uid}`, { guess: wrong, count: 1, since: NOW }, d1);
  await expect('tries for a masjid that does not exist', false, 'PUT', `/pinTries/${uuid()}/${d2.uid}`, { guess: wrong, count: 1, since: NOW }, d2);
  await EMU.owner('PUT', `/pinTries/${A}/${d3.uid}`, { guess: wrong, count: 5, since: Date.now() - day - 1000 });
  await expect('after 24 hours the count starts again', true, 'PUT', `/pinTries/${A}/${d3.uid}`, { guess: wrong, count: 1, since: NOW }, d3);

  await expect('right PIN: try 1 recorded', true, 'PUT', `/pinTries/${A}/${d2.uid}`, { guess: sha(A + ':123456'), count: 1, since: NOW }, d2);
  await expect('right PIN passes the check', true, 'PUT', `/pinChecks/${A}/${d2.uid}`, NOW, d2);
  await expect('right PIN saves times', true, 'PUT', '/namaz/' + A, goodNamaz, d2);
  await expect('...but not for another masjid', false, 'PUT', '/namaz/' + B, goodNamaz, d2);
  await expect('...and not with a changed createdAt', false, 'PUT', '/namaz/' + A, Object.assign({}, goodNamaz, { createdAt: 5 }), d2);
  await expect('...and not with an old updatedAt', false, 'PUT', '/namaz/' + A, Object.assign({}, goodNamaz, { updatedAt: 5 }), d2);
  await expect('...and not by deleting the times', false, 'DELETE', '/namaz/' + A, undefined, d2);
  await expect('the PIN holder updates details', true, 'PATCH', '/masjid/' + A, { area: 'New Area', address: 'Road 1', hours: { open: '04:30', close: '22:30', note: 'Closed after Isha' }, facilities: { women: true, wudu: true }, contacts: { c1: { name: 'Haji Sahab', role: 'trustee', phone: '+91 98765 43210' } }, names: { ur: 'مسجد' }, location: { lat: 19.15, lng: 77.33 }, mapUrl: 'https://maps.app.goo.gl/x', updatedAt: NOW }, d2);
  await expect('...but not without updatedAt', false, 'PATCH', '/masjid/' + A, { area: 'Other' }, d2);
  await expect('...and not the city', false, 'PATCH', '/masjid/' + A, { city: CITY2, updatedAt: NOW }, d2);
  await expect('...and not the list number', false, 'PATCH', '/masjid/' + A, { order: 7, updatedAt: NOW }, d2);
  await expect('...and not the status (closing needs an admin)', false, 'PATCH', '/masjid/' + A, { status: 'deleted', updatedAt: NOW }, d2);
  await expect('...and not photos (they are files in the repo)', false, 'PATCH', '/masjid/' + A, { photos: { p1: { path: 'photos/a.jpg' } }, updatedAt: NOW }, d2);
  await expect('...and not by removing the name', false, 'PATCH', '/masjid/' + A, { name: null, updatedAt: NOW }, d2);
  await expect('...and not a field that does not exist', false, 'PATCH', '/masjid/' + A, { wifi: true, updatedAt: NOW }, d2);
  await expect('...and not the whole row in one PUT', false, 'PUT', '/masjid/' + A, { name: 'X', city: CITY, order: 1, area: 'Y', status: 'active', createdAt: t0, updatedAt: NOW }, d2);
  await expect('a phone without the PIN cannot change details', false, 'PATCH', '/masjid/' + A, { area: 'Hacked', updatedAt: NOW }, d1);
  await expect('a masjid without a PIN cannot be changed by anyone but an admin', false, 'PATCH', '/masjid/' + B, { area: 'X', updatedAt: NOW }, d2);

  // ---- 3. Programmes at the PIN holder's masjid ----
  const P1 = uuid(), prog = { title: 'Dars', type: 'dars', city: CITY, masjid: A, date: '2026-12-25', afterPrayer: 'isha', startTime: '20:00', speakers: { s1: { name: 'Maulana Sahab', from: 'Nagpur' } }, status: 'scheduled', createdAt: NOW, updatedAt: NOW };
  await expect('the PIN holder adds a programme at their masjid', true, 'PATCH', '/programs/' + P1, prog, d2);
  await expect('...edits it', true, 'PATCH', '/programs/' + P1, { title: 'Dars-e-Quran', updatedAt: NOW }, d2);
  await expect('...edits the older programme at their masjid', true, 'PATCH', '/programs/' + PA, { note: 'Everyone is welcome', updatedAt: NOW }, d2);
  await expect('...cancels it', true, 'PATCH', '/programs/' + PA, { status: 'cancelled', updatedAt: NOW }, d2);
  await expect('...but cannot move it to another masjid', false, 'PATCH', '/programs/' + PA, { masjid: B, city: CITY2, updatedAt: NOW }, d2);
  await expect('...or point its poster at another old file of the posters folder', false, 'PATCH', '/programs/' + PA, { posters: { p1: { path: 'posters/b.jpg' } }, updatedAt: NOW }, d2);
  await expect('...or edit a programme at a venue', false, 'PATCH', '/programs/' + PV, { title: 'X', updatedAt: NOW }, d2);
  await expect('...or add a programme at a venue', false, 'PATCH', '/programs/' + uuid(), Object.assign({}, prog, { masjid: null, venue: { name: 'Hall' } }), d2);
  await expect('...or add one at a masjid without their PIN', false, 'PATCH', '/programs/' + uuid(), Object.assign({}, prog, { masjid: B, city: CITY2 }), d2);
  await expect('...or one whose city is not the masjid\'s', false, 'PATCH', '/programs/' + uuid(), Object.assign({}, prog, { city: CITY2 }), d2);
  await expect('a phone without the PIN cannot add a programme', false, 'PATCH', '/programs/' + uuid(), prog, d1);
  await expect('the PIN holder asks to remove the masjid', true, 'PUT', '/requests/' + uuid(), { type: 'removeMasjid', masjid: A, reason: 'The masjid is being rebuilt', createdAt: NOW }, d2);
  await expect('...but not another masjid', false, 'PUT', '/requests/' + uuid(), { type: 'removeMasjid', masjid: B, reason: 'x', createdAt: NOW }, d2);

  // ---- 4. New masjids and programmes from anyone: waiting for approval, 5 a day per phone ----
  const pm = (city, extra) => Object.assign({
    masjid: Object.assign({ name: 'Masjid Noor', area: 'Station Road', location: { lat: 19.13, lng: 77.31 } }, city ? { city } : {}),
    namaz: { prayers: { fajr: { jamaats: { j1: '06:00' } }, zuhr: { jamaats: { j1: '13:30' } }, asr: { jamaats: { j1: '16:45' } }, isha: { azan: '19:45', jamaats: { j1: '20:00' } }, jumuah: { jamaats: { j1: '13:30' } } } },
    submitter: { name: 'Ahmed', phone: '9876543210', email: 'ahmed@example.com' },
    createdAt: NOW
  }, extra || {});
  const tries = n => ({ count: n, since: n === 1 ? NOW : undefined, last: NOW });
  const N1 = uuid(), key1 = 'masjidnoor~stationroad';
  await expect('a new masjid without counting the phone', false, 'PATCH', '/', { ['pendingMasjid/' + N1]: pm(CITY) }, d3);
  await expect('a new masjid without signing in', false, 'PATCH', '/', { ['pendingMasjid/' + N1]: pm(CITY), [`masjidIndex/${CITY}/${key1}`]: N1 });
  await expect('a new masjid (counted, with its name in the index)', true, 'PATCH', '/', { ['pendingMasjid/' + N1]: pm(CITY), [`masjidIndex/${CITY}/${key1}`]: N1, ['submitTries/' + d3.uid]: tries(1) }, d3);
  const s3 = JSON.parse((await EMU.req('GET', '/submitTries/' + d3.uid, undefined, d3)).text).since;
  const tries2 = n => ({ count: n, since: s3, last: NOW });
  await expect('the same masjid again (same name and area)', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: pm(CITY), [`masjidIndex/${CITY}/${key1}`]: uuid(), ['submitTries/' + d3.uid]: tries2(2) }, d3);
  await expect('changing a masjid already sent', false, 'PATCH', '/', { ['pendingMasjid/' + N1]: pm(CITY, { note: 'x' }), ['submitTries/' + d3.uid]: tries2(2) }, d3);
  await expect('an index entry without a new masjid', false, 'PUT', `/masjidIndex/${CITY}/other`, N1, d3);
  await expect('a new masjid without its area', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: Object.assign(pm(CITY), { masjid: { name: 'X', city: CITY } }), ['submitTries/' + d3.uid]: tries2(2) }, d3);
  await expect('a new masjid with a time that is not a time', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: Object.assign(pm(CITY), { namaz: { prayers: { fajr: { jamaats: { j1: '25:00' } } } } }), ['submitTries/' + d3.uid]: tries2(2) }, d3);
  await expect('a new masjid without the submitter\'s email', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: Object.assign(pm(CITY), { submitter: { name: 'A', phone: '9876543210' } }), ['submitTries/' + d3.uid]: tries2(2) }, d3);
  await expect('a new masjid with a city and a new city', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: pm(CITY, { newCity: { name: 'Pune' } }), ['submitTries/' + d3.uid]: tries2(2) }, d3);
  await expect('a new masjid in a city that is not listed', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: pm(uuid()), ['submitTries/' + d3.uid]: tries2(2) }, d3);
  const N2 = uuid();
  await expect('a new masjid in a new city (request)', true, 'PATCH', '/', { ['pendingMasjid/' + N2]: pm(null, { newCity: { name: 'Pune', state: 'Maharashtra' } }), ['masjidIndex/new-pune/masjidnoor~stationroad']: N2, ['submitTries/' + d3.uid]: tries2(2) }, d3);
  // the map pin and the times are optional (another phone, so the counts above stay as they are); a new city still needs the pin
  const d4 = await EMU.signUp(), N4 = uuid();
  const bare = (city, extra) => Object.assign({ masjid: Object.assign({ name: 'Masjid Umar', area: 'Deglur Naka' }, city ? { city } : {}), submitter: { name: 'Ahmed', phone: '9876543210', email: 'ahmed@example.com' }, createdAt: NOW }, extra || {});
  await expect('a new masjid with only its name, area and city (no map pin, no times)', true, 'PATCH', '/', { ['pendingMasjid/' + N4]: bare(CITY), ['submitTries/' + d4.uid]: tries(1) }, d4);
  const s4 = JSON.parse((await EMU.req('GET', '/submitTries/' + d4.uid, undefined, d4)).text).since;
  await expect('a new masjid with only some times (an azan without its jamat too)', true, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: bare(CITY, { namaz: { prayers: { fajr: { azan: '05:40' }, isha: { jamaats: { j1: '20:15' } } } } }), ['submitTries/' + d4.uid]: { count: 2, since: s4, last: NOW } }, d4);
  await expect('times sent without any namaz in them', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: bare(CITY, { namaz: { note: 'x' } }), ['submitTries/' + d4.uid]: { count: 3, since: s4, last: NOW } }, d4);
  await expect('a new city without the map pin (the city\'s prayer times are worked out from it)', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: bare(null, { newCity: { name: 'Latur' } }), ['submitTries/' + d4.uid]: { count: 3, since: s4, last: NOW } }, d4);
  await expect('a new city with the map pin', true, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: bare(null, { newCity: { name: 'Latur' }, masjid: { name: 'Jama Masjid', area: 'Gandhi Chowk', location: { lat: 18.4, lng: 76.57 } } }), ['submitTries/' + d4.uid]: { count: 3, since: s4, last: NOW } }, d4);
  const NP = uuid(), pp = { program: { title: 'Mehfil-e-Naat', city: CITY, venue: { name: 'Community Hall', area: 'Chowk' }, date: '2026-12-28', timeText: 'After Isha', note: 'Everyone is welcome' }, submitter: { name: 'Bilal', phone: '+91 99999 11111', email: 'bilal@example.com' }, note: 'I will send the poster on WhatsApp', createdAt: NOW };
  await expect('a new programme at a venue', true, 'PATCH', '/', { ['pendingPrograms/' + NP]: pp, ['submitTries/' + d3.uid]: tries2(3) }, d3);
  await expect('a new programme pointing at an old file of the posters folder', false, 'PATCH', '/',{ ['pendingPrograms/' + uuid()]: Object.assign({}, pp, { program: Object.assign({}, pp.program, { posters: { p1: { path: 'posters/x.jpg' } } }) }), ['submitTries/' + d3.uid]: tries2(4) }, d3);
  await expect('submission 4', true, 'PATCH', '/', { ['pendingPrograms/' + uuid()]: pp, ['submitTries/' + d3.uid]: tries2(4) }, d3);
  await expect('submission 5', true, 'PATCH', '/', { ['pendingPrograms/' + uuid()]: pp, ['submitTries/' + d3.uid]: tries2(5) }, d3);
  await expect('submission 6 in the same 24 hours', false, 'PATCH', '/', { ['pendingPrograms/' + uuid()]: pp, ['submitTries/' + d3.uid]: tries2(6) }, d3);
  await expect('nobody but admins can read what was sent', false, 'GET', '/pendingPrograms/' + NP, undefined, d3);

  // ---- 4b. Changes without a PIN (Edit on a masjid or programme card): only what changed, waiting for an admin; counted like new ones ----
  const d5 = await EMU.signUp(), E1 = uuid(), E2 = uuid(), who = { name: 'Ahmed', phone: '9876543210', email: 'ahmed@example.com' };
  const me = extra => Object.assign({ masjid: A, changes: { imam: 'Maulana Yusuf', prayers: { fajr: { jamaats: { j1: '06:25' } } } }, cleared: { landmark: true }, submitter: who, note: 'From Monday', createdAt: NOW }, extra || {});
  const pe = extra => Object.assign({ program: PA, changes: { title: 'Jalsa-e-Seerat', status: 'postponed' }, cleared: { note: true, timeText: true }, submitter: who, createdAt: NOW }, extra || {});
  await expect('a change to a masjid without counting the phone', false, 'PATCH', '/', { ['masjidEdits/' + E1]: me() }, d5);
  await expect('a change to a masjid (counted)', true, 'PATCH', '/', { ['masjidEdits/' + E1]: me(), ['submitTries/' + d5.uid]: tries(1) }, d5);
  const s5 = JSON.parse((await EMU.req('GET', '/submitTries/' + d5.uid, undefined, d5)).text).since, tries5 = n => ({ count: n, since: s5, last: NOW });
  await expect('changing a change already sent', false, 'PATCH', '/', { ['masjidEdits/' + E1]: me({ note: 'x' }), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change with nothing in it', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ changes: null, cleared: null }), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change to a masjid that is not listed', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ masjid: uuid() }), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change to something the form does not have (status)', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ changes: { status: 'deleted' } }), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change that empties the masjid\'s name', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ cleared: { name: true } }), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change with a time that is not a time', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ changes: { prayers: { fajr: { jamaats: { j1: '6:25' } } } } }), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change without the sender\'s email', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ submitter: { name: 'A', phone: '9876543210' } }), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change to a programme (counted)', true, 'PATCH', '/', { ['programEdits/' + E2]: pe(), ['submitTries/' + d5.uid]: tries5(2) }, d5);
  await expect('a change that moves a programme from its masjid to a hall', true, 'PATCH', '/', { ['programEdits/' + uuid()]: pe({ changes: { venue: { name: 'Hall', area: 'Chowk' } }, cleared: { masjid: true } }), ['submitTries/' + d5.uid]: tries5(3) }, d5);
  await expect('a change to a programme that is not listed', false, 'PATCH', '/', { ['programEdits/' + uuid()]: pe({ program: uuid() }), ['submitTries/' + d5.uid]: tries5(4) }, d5);
  await expect('a change that points a programme\'s poster at another old file', false, 'PATCH', '/', { ['programEdits/' + uuid()]: pe({ changes: { posters: { p1: { path: 'posters/b.jpg' } } } }), ['submitTries/' + d5.uid]: tries5(4) }, d5);
  await expect('a change that deletes a programme', false, 'PATCH', '/', { ['programEdits/' + uuid()]: pe({ changes: { status: 'deleted' } }), ['submitTries/' + d5.uid]: tries5(4) }, d5);
  await expect('a change to a city that is not listed', false, 'PATCH', '/', { ['programEdits/' + uuid()]: pe({ changes: { city: uuid() } }), ['submitTries/' + d5.uid]: tries5(4) }, d5);
  await expect('asking to remove a masjid without its PIN, with the sender\'s details (counted)', true, 'PATCH', '/', { ['requests/' + uuid()]: { type: 'removeMasjid', masjid: B, reason: 'Closed for good', submitter: who, createdAt: NOW }, ['submitTries/' + d5.uid]: tries5(4) }, d5);
  await expect('...without the PIN and without the sender\'s details', false, 'PATCH', '/', { ['requests/' + uuid()]: { type: 'removeMasjid', masjid: B, reason: 'x', createdAt: NOW }, ['submitTries/' + d5.uid]: tries5(5) }, d5);
  await expect('...without the PIN, not counted', false, 'PUT', '/requests/' + uuid(), { type: 'removeMasjid', masjid: B, reason: 'x', submitter: who, createdAt: NOW }, d5);
  await expect('the 6th thing sent by a phone in 24 hours (a change)', true, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me(), ['submitTries/' + d5.uid]: tries5(5) }, d5);
  await expect('...and the 7th', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me(), ['submitTries/' + d5.uid]: tries5(6) }, d5);
  for (const c of ['/masjidEdits', '/programEdits']) {
    await expect('nobody but admins can read ' + c, false, 'GET', c, undefined, d5);
    await expect('an admin reads ' + c, true, 'GET', c, undefined, admin);
  }
  await expect('an admin applies a masjid change in one save', true, 'PATCH', '/', {
    ['masjid/' + A + '/imam']: 'Maulana Yusuf', ['masjid/' + A + '/landmark']: null, ['masjid/' + A + '/updatedAt']: NOW,
    ['namaz/' + A + '/prayers']: me().changes.prayers, ['namaz/' + A + '/confirmedAt']: NOW, ['namaz/' + A + '/updatedAt']: NOW, ['masjidEdits/' + E1]: null }, admin);
  await expect('an admin applies a programme change in one save', true, 'PATCH', '/', {
    ['programs/' + PA + '/title']: 'Jalsa-e-Seerat', ['programs/' + PA + '/status']: 'postponed', ['programs/' + PA + '/note']: null, ['programs/' + PA + '/updatedAt']: NOW, ['programEdits/' + E2]: null }, admin);
  await expect('a phone cannot apply a change itself', false, 'PATCH', '/masjid/' + A, { imam: 'X', updatedAt: NOW }, d5);

  // ---- 4c. Photos kept by the site's Cloudflare code: posters in their programme's folder (up to 3), proofs in their masjid's
  // folder, and each phone's count of photos (20 a day) ----
  const img = (folder, id, n) => ({ path: `${folder}/${id}/2026-12-20-test${n || 1}abc.jpg`, width: 600, height: 800 });
  const d6 = await EMU.signUp(), NP2 = uuid(), PO = uuid(), N5 = uuid();
  await EMU.owner('PATCH', '/programs/' + PO, { title: 'Urs', city: CITY2, masjid: B, date: '2026-12-22', status: 'scheduled', posters: { p1: { path: 'posters/o.jpg', width: 900, height: 1300 } }, createdAt: t0, updatedAt: t0 });
  const withPosters = (id, posters) => Object.assign({}, pp, { program: Object.assign({}, pp.program, { posters }) });
  await expect('a new programme with 3 posters in its own folder', true, 'PATCH', '/', { ['pendingPrograms/' + NP2]: withPosters(NP2, { p1: img('posters', NP2, 1), p2: img('posters', NP2, 2), p3: img('posters', NP2, 3) }), ['submitTries/' + d6.uid]: tries(1) }, d6);
  const s6 = JSON.parse((await EMU.req('GET', '/submitTries/' + d6.uid, undefined, d6)).text).since, tries6 = n => ({ count: n, since: s6, last: NOW });
  const NP3 = uuid();
  await expect('a new programme with a 4th poster', false, 'PATCH', '/', { ['pendingPrograms/' + NP3]: withPosters(NP3, { p1: img('posters', NP3, 1), p2: img('posters', NP3, 2), p3: img('posters', NP3, 3), p4: img('posters', NP3, 4) }), ['submitTries/' + d6.uid]: tries6(2) }, d6);
  await expect('a new programme with a poster in another programme\'s folder', false, 'PATCH', '/', { ['pendingPrograms/' + NP3]: withPosters(NP3, { p1: img('posters', PO) }), ['submitTries/' + d6.uid]: tries6(2) }, d6);
  await expect('a new programme with a poster that is not a JPEG name', false, 'PATCH', '/', { ['pendingPrograms/' + NP3]: withPosters(NP3, { p1: { path: `posters/${NP3}/2026-12-20-test1abc.png` } }), ['submitTries/' + d6.uid]: tries6(2) }, d6);
  await expect('a new programme with a proof photo as its poster', false, 'PATCH', '/', { ['pendingPrograms/' + NP3]: withPosters(NP3, { p1: img('proofs', NP3) }), ['submitTries/' + d6.uid]: tries6(2) }, d6);
  // the PIN holder of masjid A (phone d2) and the programme PA, whose poster is the old file posters/a.jpg
  await expect('the PIN holder keeps the old poster and adds a new one in the programme\'s folder', true, 'PATCH', '/programs/' + PA, { posters: { p1: { path: 'posters/a.jpg' }, p2: img('posters', PA) }, updatedAt: NOW }, d2);
  await expect('...but cannot move the old poster to another place in the list', false, 'PATCH', '/programs/' + PA, { posters: { p1: img('posters', PA), p2: { path: 'posters/a.jpg' } }, updatedAt: NOW }, d2);
  await expect('...or add a poster from another programme\'s folder', false, 'PATCH', '/programs/' + PA, { posters: { p1: img('posters', PO) }, updatedAt: NOW }, d2);
  await expect('...replaces them all with new ones', true, 'PATCH', '/programs/' + PA, { posters: { p1: img('posters', PA, 2), p2: img('posters', PA, 3), p3: img('posters', PA, 4) }, updatedAt: NOW }, d2);
  await expect('...removes them', true, 'PATCH', '/programs/' + PA, { posters: null, updatedAt: NOW }, d2);
  await expect('a phone without the PIN cannot change posters', false, 'PATCH', '/programs/' + PA, { posters: { p1: img('posters', PA) }, updatedAt: NOW }, d6);
  // changes without a PIN to the programme PO (masjid B, no PIN holder here), whose poster is the old file posters/o.jpg
  const pe6 = changes => ({ program: PO, changes, submitter: who, createdAt: NOW });
  await expect('a change that keeps the old poster and adds a new one', true, 'PATCH', '/', { ['programEdits/' + uuid()]: pe6({ posters: { p1: { path: 'posters/o.jpg' }, p2: img('posters', PO) } }), ['submitTries/' + d6.uid]: tries6(2) }, d6);
  await expect('...or moves the old poster to another place in the list', false, 'PATCH', '/', { ['programEdits/' + uuid()]: pe6({ posters: { p2: { path: 'posters/o.jpg' } } }), ['submitTries/' + d6.uid]: tries6(3) }, d6);
  await expect('...or has a poster in another programme\'s folder', false, 'PATCH', '/', { ['programEdits/' + uuid()]: pe6({ posters: { p1: img('posters', PA) } }), ['submitTries/' + d6.uid]: tries6(3) }, d6);
  await expect('a change that removes all posters', true, 'PATCH', '/', { ['programEdits/' + uuid()]: { program: PO, cleared: { posters: true }, submitter: who, createdAt: NOW }, ['submitTries/' + d6.uid]: tries6(3) }, d6);
  await expect('a new masjid with a proof photo in its own folder', true, 'PATCH', '/', { ['pendingMasjid/' + N5]: bare(CITY, { masjid: { name: 'Masjid Bilal', area: 'Old Ganj', city: CITY }, proof: img('proofs', N5) }), ['submitTries/' + d6.uid]: tries6(4) }, d6);
  await expect('a new masjid with a proof photo in another masjid\'s folder', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: bare(CITY, { masjid: { name: 'Masjid Hamza', area: 'Old Ganj', city: CITY }, proof: img('proofs', A) }), ['submitTries/' + d6.uid]: tries6(5) }, d6);
  await expect('a new masjid with a poster as its proof photo', false, 'PATCH', '/', { ['pendingMasjid/' + uuid()]: bare(CITY, { masjid: { name: 'Masjid Hamza', area: 'Old Ganj', city: CITY }, proof: img('posters', N5) }), ['submitTries/' + d6.uid]: tries6(5) }, d6);
  await expect('a change to a masjid with a proof photo of that masjid', true, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ proof: img('proofs', A) }), ['submitTries/' + d6.uid]: tries6(5) }, d6);
  const d7 = await EMU.signUp(), d8 = await EMU.signUp();
  await expect('a change to a masjid with a proof photo of another masjid', false, 'PATCH', '/', { ['masjidEdits/' + uuid()]: me({ proof: img('proofs', B) }), ['submitTries/' + d7.uid]: tries(1) }, d7);
  // how many photos a phone sent (the Cloudflare code writes it with the phone's own sign-in)
  const up = '/uploadTries/' + d7.uid;
  await expect('a phone counts its first photo of the day', true, 'PUT', up, { count: 1, since: NOW, last: NOW }, d7);
  const s7 = JSON.parse((await EMU.req('GET', up, undefined, d7)).text).since, ups = n => ({ count: n, since: s7, last: NOW });
  await expect('...and one more', true, 'PUT', up, ups(2), d7);
  await expect('...but cannot lower the count', false, 'PUT', up, ups(1), d7);
  await expect('...or skip ahead', false, 'PUT', up, ups(5), d7);
  await expect('...or start a new day early', false, 'PUT', up, { count: 1, since: NOW, last: NOW }, d7);
  await expect('...or count without Firebase\'s time', false, 'PUT', up, { count: 3, since: s7, last: 123 }, d7);
  await expect('...or delete the count', false, 'PUT', up, null, d7);
  await expect('another phone cannot write it', false, 'PUT', up, ups(3), d8);
  await expect('another phone cannot read it', false, 'GET', up, undefined, d8);
  let upTo = true;
  for (let n = 3; n <= 20; n++) upTo = upTo && (await EMU.req('PUT', up, ups(n), d7)).ok;
  check('photos 3 to 20 of the day (allowed)', upTo);
  await expect('the 21st photo in 24 hours', false, 'PUT', up, ups(21), d7);

  // ---- 5. Admins ----
  const pinHash = sha(N1 + ':482913');
  await expect('an admin approves a new masjid in one save', true, 'PATCH', '/', {
    ['masjid/' + N1]: { name: 'Masjid Noor', city: CITY, order: 2, area: 'Station Road', location: { lat: 19.13, lng: 77.31 }, status: 'active', createdAt: NOW, updatedAt: NOW },
    ['namaz/' + N1]: { prayers: pm(CITY).namaz.prayers, confirmedAt: NOW, createdAt: NOW, updatedAt: NOW },
    ['pins/' + N1]: pinHash,
    ['pendingMasjid/' + N1]: null,
    [`masjidIndex/${CITY}/${key1}`]: null
  }, admin);
  await expect('an admin approves a masjid sent without map pin or times (listed with no location, a times row with none yet)', true, 'PATCH', '/', {
    ['masjid/' + N4]: { name: 'Masjid Umar', city: CITY, order: 3, area: 'Deglur Naka', status: 'active', createdAt: NOW, updatedAt: NOW },
    ['namaz/' + N4]: { confirmedAt: NOW, createdAt: NOW, updatedAt: NOW },
    ['pins/' + N4]: sha(N4 + ':551177'),
    ['pendingMasjid/' + N4]: null
  }, admin);
  const C3 = uuid(), N3 = uuid();
  await expect('an admin approves a masjid in a new city (the city is made in the same save)', true, 'PATCH', '/', {
    ['cities/' + C3]: { name: 'Pune', label: 'Pune, Maharashtra', location: { lat: 18.52, lng: 73.85 }, order: 3, status: 'active', createdAt: NOW, updatedAt: NOW },
    ['masjid/' + N3]: { name: 'Masjid Noor', city: C3, order: 1, area: 'Station Road', location: { lat: 18.52, lng: 73.85 }, status: 'active', createdAt: NOW, updatedAt: NOW },
    ['namaz/' + N3]: { prayers: pm(CITY).namaz.prayers, confirmedAt: NOW, createdAt: NOW, updatedAt: NOW },
    ['pendingMasjid/' + N2]: null,
    ['masjidIndex/new-pune/masjidnoor~stationroad']: null
  }, admin);
  await expect('an admin approves a programme with its poster', true, 'PATCH', '/', { ['programs/' + NP]: Object.assign({}, pp.program, { posters: { p1: { path: 'posters/naat.jpg', width: 1080, height: 1350 } }, status: 'scheduled', createdAt: NOW, updatedAt: NOW }), ['pendingPrograms/' + NP]: null }, admin);
  await expect('an admin closes a masjid', true, 'PATCH', '/masjid/' + B, { status: 'closed', updatedAt: NOW }, admin);
  await expect('an admin gives a masjid a new PIN', true, 'PUT', '/pins/' + B, sha(B + ':111222'), admin);
  await expect('an admin clears a phone\'s PIN tries', true, 'DELETE', `/pinTries/${A}/${d1.uid}`, undefined, admin);
  await expect('an admin sets the schema version', true, 'PUT', '/meta/schemaVersion', 2, admin);
  await expect('an admin cannot add admins (console only)', false, 'PUT', '/admins/' + d1.uid, true, admin);
  await expect('a non-admin cannot add a city', false, 'PUT', '/cities/' + uuid(), { name: 'X', label: 'X', location: { lat: 19, lng: 77 }, order: 9, status: 'active', createdAt: NOW, updatedAt: NOW }, d2);
  await expect('a non-admin cannot set a PIN', false, 'PUT', '/pins/' + A, sha(A + ':999999'), d2);
  await expect('a non-admin cannot remove a request', false, 'DELETE', '/requests', undefined, d2);
  await expect('the new masjid\'s PIN works', true, 'PUT', `/pinTries/${N1}/${d1.uid}`, { guess: pinHash, count: 1, since: NOW }, d1);
  await expect('...and saves its times', true, 'PUT', '/namaz/' + N1, Object.assign({}, goodNamaz, { createdAt: JSON.parse((await EMU.req('GET', '/namaz/' + N1)).text).createdAt }), d1);

  // ---- 6. Data checks (admin writes, so only the shape is tested) ----
  const base = JSON.parse((await EMU.req('GET', '/namaz/' + A)).text);
  const row = p => Object.assign({}, base, { prayers: p, confirmedAt: NOW, updatedAt: NOW });
  await expect('a time like 7:30 (not HH:MM)', false, 'PUT', '/namaz/' + A, row({ fajr: { jamaats: { j1: '7:30' } } }), admin);
  await expect('jamaat keys 1, 2 instead of j1, j2', false, 'PUT', '/namaz/' + A, row({ fajr: { jamaats: { 1: '07:30' } } }), admin);
  await expect('an unknown prayer', false, 'PUT', '/namaz/' + A, row({ duha: { jamaats: { j1: '09:00' } } }), admin);
  await expect('Maghrib more than an hour after it starts', false, 'PUT', '/namaz/' + A, row({ maghrib: { jamaatAfterStart: 70 } }), admin);
  await expect('special namaz: Taraweeh every night, Eid with two jamats, a named nafil and another with its name', true, 'PUT', '/namaz/' + A, Object.assign(row({ fajr: { jamaats: { j1: '06:15' } } }), { special: {
    [uuid()]: { type: 'taraweeh', date: '2027-02-08', until: '2027-03-09', jamaats: { j1: '20:45' }, note: '20 rakat' },
    [uuid()]: { type: 'eidUlFitr', date: '2027-03-10', jamaats: { j1: '07:30', j2: '08:30' }, note: 'Eidgah' },
    [uuid()]: { type: 'nafil', title: 'Shab-e-Barat', date: '2027-01-24', jamaats: { j1: '21:30' } },
    [uuid()]: { type: 'other', title: 'Salatul Tasbeeh', date: '2027-01-26', jamaats: { j1: '22:00' } }
  } }), admin);
  const sp = x => Object.assign(row({}), { special: { [uuid()]: x } });
  await expect('a special namaz whose last day is before its first', false, 'PUT', '/namaz/' + A, sp({ type: 'taraweeh', date: '2027-03-10', until: '2027-03-01', jamaats: { j1: '20:45' } }), admin);
  await expect('"other" special namaz without a name', false, 'PUT', '/namaz/' + A, sp({ type: 'other', date: '2027-01-26', jamaats: { j1: '22:00' } }), admin);
  await expect('a special namaz without a time', false, 'PUT', '/namaz/' + A, sp({ type: 'nafil', date: '2027-01-26', note: 'After Isha' }), admin);
  await expect('the old Ramzan timetable shape', false, 'PUT', '/namaz/' + A, sp({ type: 'ramzan', from: '2027-02-08', to: '2027-03-09', prayers: { isha: { jamaats: { j1: '20:15' } } } }), admin);
  await expect('Taraweeh as a daily prayer', false, 'PUT', '/namaz/' + A, row({ taraweeh: { jamaats: { j1: '20:45' } } }), admin);
  await expect('a date like 10-03-2027', false, 'PUT', '/namaz/' + A, sp({ type: 'nafil', date: '10-03-2027', jamaats: { j1: '20:15' } }), admin);
  await expect('a contact phone with letters', false, 'PATCH', '/masjid/' + A, { contacts: { c1: { name: 'X', phone: 'call me' } }, updatedAt: NOW }, admin);
  await expect('the "Namaz without mic" facility', true, 'PATCH', '/masjid/' + A, { facilities: { noMic: true }, updatedAt: NOW }, admin);
  await expect('a facility that is not on the list', false, 'PATCH', '/masjid/' + A, { facilities: { pool: true }, updatedAt: NOW }, admin);
  await expect('a photo outside the photos folder', false, 'PATCH', '/masjid/' + A, { photos: { p1: { path: '../index.html' } }, updatedAt: NOW }, admin);
  await expect('a photo in the photos folder', true, 'PATCH', '/masjid/' + A, { photos: { p1: { path: 'photos/masjid-a-1.jpg', caption: 'Front', width: 1200, height: 800 } }, updatedAt: NOW }, admin);
  await expect('a map link that is not https', false, 'PATCH', '/masjid/' + A, { mapUrl: 'javascript:alert(1)', updatedAt: NOW }, admin);
  await expect('a location outside India', false, 'PATCH', '/masjid/' + A, { location: { lat: 51.5, lng: -0.1 }, updatedAt: NOW }, admin);
  await expect('a masjid whose city does not exist', false, 'PATCH', '/masjid/' + A, { city: uuid(), updatedAt: NOW }, admin);
  await expect('a programme at both a masjid and a venue', false, 'PATCH', '/programs/' + PA, { venue: { name: 'Hall' }, updatedAt: NOW }, admin);
  await expect('a programme that ends before it starts', false, 'PATCH', '/programs/' + PA, { endDate: '2026-12-01', updatedAt: NOW }, admin);
  await expect('a row id that is not a UUID-like id', false, 'PUT', '/cities/x', { name: 'X', label: 'X', location: { lat: 19, lng: 77 }, order: 9, status: 'active', createdAt: NOW, updatedAt: NOW }, admin);
  await expect('old data paths are closed', false, 'PUT', '/jamaat/x', { a: 1 }, admin);

  // ---- 7. Today's data (tests/fixtures/db.json, the same as the import) fits the rules ----
  // Loaded as the owner (like the import in the Firebase console), then every row saved once more through the rules.
  const DATA = require('./fixtures/db.json');
  await EMU.reset();
  await EMU.owner('PUT', '/', DATA);
  const adm2 = await EMU.signUp();
  await EMU.owner('PUT', '/admins/' + adm2.uid, true);
  for (const col of ['cities', 'masjid', 'namaz', 'programs']) {
    const bad = [];
    for (const id of Object.keys(DATA[col])) {
      const r = await EMU.req('PATCH', '/' + col + '/' + id, { updatedAt: NOW }, adm2);
      if (!r.ok) bad.push((DATA[col][id].name || DATA[col][id].title || id) + ' ' + r.status);
    }
    check(`every row of ${col} fits the rules (${Object.keys(DATA[col]).length})`, !bad.length, bad.join(', '));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
