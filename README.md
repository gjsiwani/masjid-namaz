# Masjid Jamaat Times

A simple website that shows **jamaat (congregational prayer) timings of masajid**, city by city. It is one HTML file, built mobile first with a green and gold theme and large, easy-to-read text so that elders can use it comfortably.

Live cities: **Nanded** and **Mumbra, Thane**. The default language is **English**.

## Quick start

There is no build step and no dependency to install.

1. Open `index.html` in a browser, or
2. Host the file as it is (Netlify, GitHub Pages, any static host).

> Map, GPS and place search need **https**. They work on a hosted site but not from a sandboxed preview.

## Features

- **Masjid cards** per city: next jamaat with a live countdown, Fajr / Zuhr / Asr / Maghrib / Isha / Jumuah, area, imam, contact, facilities.
- **Colour status**: green when the jamaat is within 15 minutes, yellow within 30, grey when it is over. If a jamaat is missed, nearby alternatives are suggested.
- **12 languages** with a language button (default English): English, Hinglish, Urdu (right-to-left), Gujarati, Hindi, Marathi, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi.
- **Search, prayer filter, sort and area filter.**
- **Show Mosques Near Me**: uses the phone's GPS and lists masajid nearest first, with the distance and the next jamaat. The location stays in memory only and is never saved.
- **Update masjid location**: a namazi can set the exact location of a masjid by
  - GPS ("I am at the masjid"),
  - tapping or dragging a pin on the map, or searching a place,
  - picking a masjid already mapped on OpenStreetMap, or
  - pasting a WhatsApp / Google Maps link or plain `lat, lng`.
- **Update the timings** button on every card (sends a WhatsApp message to the admin) and a password-protected form where the admin edits a masjid's timings.
- Real vs. dummy data is clearly marked, and old timings show a "may be outdated" warning (after 30 days).
- Optional shared database so that updates are visible to everyone (see below).

## Settings

All settings are at the top of the `<script>` in `index.html`.

| Setting | What it does |
|---|---|
| `DEFAULT_CITY` / `DEFAULT_LANG` | City and language shown first |
| `SHOW_DUMMY` | `true` shows every masjid including placeholder data; set `false` at public launch to show only masajid with real timings |
| `STALE_DAYS` | Days after which timings are flagged as possibly outdated |
| `FIREBASE_URL` | Realtime Database URL; empty means data is saved on the user's phone only |
| `REPORT_NUMBER` | Admin WhatsApp number with country code, no `+` (for example `919876543210`) |
| `ADMIN_PASSWORD` | Password of the timings form. It is only a light lock: anyone can read it in the page source |

## Updating the data

### Timings
- **Quickest**: open the page, tap **Timings Update Karo**, enter the password, pick the masjid and save.
- **Permanent**: edit the masjid in the source (`M(...)`, see below) and commit.

### Add or edit a masjid
Each city is a block `C('Nanded', 'Nanded', [ ... ])` and each masjid is one `M(...)` entry:

```js
M('Masjid E Younus', 'Opp Railway Station', {
  times: ['06:10', '13:45', '16:30', '18:51', '19:30', '13:10'],   // Fajr, Zuhr, Asr, Maghrib, Isha, Jumuah
  updated: '2026-11-30',
  imam: 'Imam Sahab', contact: '98765 43210',
  facilities: ['Wudu Khana', 'Parking'],
  lat: 19.1383, lng: 77.3210                                       // optional exact location
}),
```

- A masjid without `times` is shown as dummy data.
- Maghrib can be `'After Azaan'`; Jumuah can be a list for two jamaats, for example `['13:10', '14:30']`.
- Keep each masjid's name and area unchanged, because the saved data key is built from them.

### Add a city
Add another `C('City', 'Label', [ ... ])` block and set its map start point in `CITY_CENTER`.

## Shared database (optional)

Without a database, edits live only in that phone's browser. To share them with everyone:

1. Create a Firebase **Realtime Database** and paste its URL into `FIREBASE_URL`.
2. Data is stored under `/jamaat/<masjid-key>` (timings) and `/location/<masjid-key>` (coordinates).
3. Set the database rules deliberately. The page has no real login, so anyone who can reach the database can write to it unless the rules restrict it.

## Deploying

- **Netlify**: link this repository (Site configuration → Build & deploy → Link repository) so every push to `main` is published, or drag and drop `index.html` into the Deploys tab.
- No build command and no publish directory settings are needed (the file is at the repository root).

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole website: HTML, CSS, JavaScript and data |
| `loc_i18n.js`, `map_i18n.js` | Source of the nearby / map translations (already merged into `index.html`) |
| `tests/tlang.js`, `tests/tcity*.js`, `tests/tui.js`, `tests/tnear.js`, `tests/tmore.js` | Playwright test scripts (languages, cities, UI, nearby and map, database sync) |
| `tests/leaflet-stub.js` | Tiny fake Leaflet used by the offline tests |
| `tests/helpers.js` | Shared paths and the small local server used by the tests |

## Tests

The tests need Node.js and Playwright. Install Playwright once (nothing is added to the repository), then run any script from the repository root:

```sh
npm install --no-save playwright
npx playwright install chromium
node tests/tnear.js
```

`tnear.js` and `tmore.js` print PASS / FAIL for each check. The other scripts print values and save screenshots to `tests/output/` (ignored by git). Every script exits with an error code if something fails.

## Data sources and credits

- Map tiles and data: **OpenStreetMap contributors** (© OpenStreetMap), shown on the map as required.
- Map library: **Leaflet** 1.9.4. Place search: **Nominatim**. Nearby masajid: **Overpass API**. None of them needs a key or an email.
- Please follow the usage policies of [OSM tiles](https://operations.osmfoundation.org/policies/tiles/) and [Nominatim](https://operations.osmfoundation.org/policies/nominatim/). If traffic grows a lot, move to a hosted tile provider.
- Fonts: Amiri, Atkinson Hyperlegible and Noto (Google Fonts).

## Known limits

- No masjid coordinates are bundled. "Near Me" fills up as locations are added.
- Short Google links such as `maps.app.goo.gl/...` cannot be read; open them in Maps and paste the full link.
- Distances are straight-line, not road distance.
- Always confirm the timing with the masjid before the prayer.
