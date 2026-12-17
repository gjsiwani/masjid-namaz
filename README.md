# Jamat Finder

*Pray namaz with jamat.* Live at [jamatfinder.com](https://jamatfinder.com/).

A simple website that shows **jamat (congregational prayer) timings of masajid**, city by city. It is one HTML page (plus its icons and `sky.js`, which colours it with the sun) designed as a living sky over a masjid for phones and laptops, with large, easy-to-read text so that elders can use it comfortably, and animations that turn off when the device is set to reduce motion.

Live cities: **Nanded**, **Mumbra, Thane** and **Palghar**. The default language is **English**.

## Quick start

There is no build step and no dependency to install.

1. Open `index.html` in a browser, or
2. Host the folder as it is (Netlify, GitHub Pages, any static host). The page uses `favicon.ico`, `manifest.webmanifest` and the `icons/` folder next to it.

> Map, GPS and place search need **https**. They work on a hosted site but not from a sandboxed preview.

## Features

- **Masjid cards** per city: next jamat with a live countdown, Fajr / Zuhr / Asr / Maghrib / Isha / Jumuah, area, and imam, contact and facilities when known. Maghrib is the same at every masjid: 2 minutes after the city's Maghrib time (the azaan), worked out for each day.
- **Colour status**: green when the jamat is within 15 minutes, yellow within 30, grey when it is over. If a jamat is missed, nearby alternatives are suggested. When a namaz's jamat is over at every masjid, one message above the list says so and shows the next jamat.
- **Masjid clock**: the top of the page is a masjid with the clock inside its dome. The dome is the sun's path for the chosen city: the sun (the moon at night) moves along it, every waqt has a mark on it, and the lamps on the two minarets stand for Fajr and Isha. The sky behind the page changes colour with the time of day (night with stars, Fajr, sunrise, day, Asr, Maghrib, Isha).
- **Two colour themes, with a sky that follows the sun**: Green (the default) and Classic (night blue), both with gold buttons and highlights. The palette button in the top bar switches between them, and the choice is saved on the phone. From sunrise to Maghrib the page is light (light tints of the theme, not white), the rest of the time dark, so text is always clear. The sky behind it tells the time of day for the chosen city: after Fajr it slowly brightens with a rose horizon before sunrise, a soft peach morning fades into the plain day sky within the first hour, the warm colours come back only in the last hour before Maghrib (golden, then coral and rose), and after Maghrib a rose dusk fades into the night sky with its stars. In the Green theme the sky stays mostly green, with the warm colour at the horizon. At sunrise and Maghrib an open page fades softly from one look to the other. The programme pages follow the same choice and colours. One clear font, Source Sans 3, is used for all text (capital I and small l look different, so names like "Ilahi" read right).
- **Islamic (Hijri) date** under the English date, following the usual Indian moon sighting (see `HIJRI_ADJUST`).
- **Today's prayer times** for the chosen city, on their own card: start times of Fajr, Sunrise, Zuhr, Asr, Maghrib and Isha, with the next one highlighted and a countdown, and a ✓ on the ones that have already started. They are calculated in the page (Karachi method: Fajr and Isha at 18°, Hanafi Asr), so no internet is needed.
- **Full year timetable**: the prayer start times of the chosen city month by month, with Islamic dates, Fridays and today marked.
- **Calendar**: the English and Islamic date of every day. Choosing a day shows its full dates and its prayer times.
- **4 languages** with a language button (default English): English, Hinglish, Urdu (right-to-left), Gujarati. In Urdu and Gujarati the dates use their own digits (۶ / ૬); clock times stay in 0-9.
- **Two sections, Namaz and Programs**: tabs at the bottom of a phone or tablet screen and in the top bar of a laptop. The Programs section has its own address (`#programs`), so it can be shared, and the browser's Back button moves between the two.
- **Programs & Gatherings**: special programmes at the masajid (a zikr gathering, a bayan, a jalsa), day by day: Today, Tomorrow, then the weekday and date with the Islamic date. Each shows the time, the masjid and area, a note, the poster (tap to see it in full), a link to the full message, Directions, and "Show this masjid", which opens the masjid's card in the Namaz section. The Programs tab shows how many programmes are in the next 7 days. A programme can repeat (for example every other Thursday) and disappears by itself once it is over. Only masajid in the list whose namaz times are added can have programmes. A masjid card with a programme in the next 7 days shows a strip saying when and what it is (for example "Program today · After Isha" and the title); tapping it opens that programme.
- **Program Calendar**: the Calendar button in the Programs section opens a month calendar (English and Islamic dates) where a gold dot marks each day with a programme, repeating ones included. Tap a day to see its programmes (time, title, masjid) and "View details" to go to the programme in the list. It covers today and the next 12 months.
- **Search, prayer filter, sort and area filter**, with a "Clear filters" button that appears while a search, prayer or area filter is on. The city, sort and area pickers are the page's own (not the browser's list), in both themes, with a search box for the long list of areas.
- **Pages**: the list shows a few masajid at a time, 6 on a phone, 8 on a tablet and 9 on a laptop, with page buttons below it ("Page 2 of 5" on a phone). A new search, filter, sort or city starts again from page 1. On a tablet or laptop every card is the same size, so the buttons of the cards line up.
- **Show Mosques Near Me**: uses the phone's GPS and lists masajid nearest first, with the distance and the next jamat. The location stays in memory only and is never saved.
- **Update masjid** (shown once the shared database is set up, because until then an edit would stay on that one phone): each masjid card has one Update button. It opens one form with two parts:
  - **Times**: each jamat time is picked, not typed: the hour, the minute in 5-minute steps, ±1 minute, or "Not known". Only times inside that namaz's own time can be picked (for example Fajr before sunrise), and the 2nd Jumuah must be after the 1st. Maghrib is automatic.
  - **Location**: the area / address, and the exact location by GPS ("I am at the masjid"), tapping or dragging a pin on the map or searching a place, picking a masjid already mapped on OpenStreetMap, or pasting a Google Maps link or plain `lat, lng`.

  Saving needs the masjid's 6-digit PIN, asked once per phone. Changing only the location keeps the date the times were last updated.
- **Share links that open the right thing**: the Share button on a masjid card sends that masjid's jamat times with a link (`#m-<masjid>`), and the Share button on a programme sends the programme with its own link (`#p-<city>-<date>-<place>`). Opening a link goes to that masjid's card or that programme in its own city, with a short highlight. A programme that is already over opens the Programs tab and says so. Tests: `tests/tshare.js`.
- **Installable app that works without internet**: an Install button in the top bar (shown when the browser can install the site; on iPhone it explains Share → Add to Home Screen) adds it to the phone like an app, with its own icon and window. Once opened, it also works offline: timings, prayer times, calendars and programmes (with posters and full messages) open from the copy saved on the phone, with a short note that there is no internet. See Install and offline below.
- **App icon and link preview**: the site can be added to a phone's home screen with its own icon, and a shared link shows the logo, name and a short description.
- Only real data is shown, and old timings show a "may be outdated" warning (after 30 days).
- Optional shared database so that updates are visible to everyone (see below).

## Settings

All settings are at the top of the `<script>` in `index.html`.

| Setting | What it does |
|---|---|
| `DEFAULT_CITY` / `DEFAULT_LANG` | City and language shown first |
| `STALE_DAYS` | Days after which timings are flagged as possibly outdated |
| `HIJRI_ADJUST` | Days added to the Saudi (Umm al-Qura) Islamic date. `-1` matches the usual Indian moon sighting; change it (-2 to +2) if the local moon committee announces a different date |
| `FIREBASE_URL` | Realtime Database URL. While it is empty, the Update buttons on the masjid cards are hidden, because an edit would stay on one phone |

## Updating the data

### Timings
- **Quickest** (once the shared database is set up): tap **Update masjid** on the masjid's card, pick the times and save with the masjid's PIN.
- **Permanent**: edit the masjid in the source (`M(...)`, see below) and commit.

### Add or edit a masjid
Each city is a block `C('Nanded', 'Nanded', [ ... ])` and each masjid is one `M(...)` entry:

```js
M('Masjid E Younus', 'Opp Railway Station', {
  times: ['06:10', '13:45', '16:30', '19:30', '13:10'],            // Fajr, Zuhr, Asr, Isha, Jumuah (no Maghrib)
  updated: '2026-11-30',
  imam: 'Imam Sahab', contact: '98765 43210',
  facilities: ['Wudu Khana', 'Parking'],
  lat: 19.1383, lng: 77.3210                                       // optional exact location
}),
```

- Fill in only what you know. Nothing is filled with placeholder values: a namaz without a time shows "To be confirmed", and imam, contact and facilities appear only when given.
- Maghrib is never written or saved for a masjid: at every masjid its jamat is 2 minutes after the city's Maghrib time (the azaan), worked out for each day (`MAGHRIB_GAP` in `index.html`). The Update form has no Maghrib time either.
- Jumuah can be a list for two jamats, for example `['13:10', '14:30']`.
- `extras` (optional) holds only the masjid's own azan times, for example `[['Fajr Azan', '5:45 AM'], ['Zuhr Azan', '1:15 PM']]`. Do not add sunrise, zawal, sahr, iftar, tahajjud or Maghrib azan times: a board's time for these goes wrong within days, and the app works them out for the city every day.
- Keep each masjid's name and area unchanged, because the saved data key is built from them.

### Add a programme
Programmes are listed in `PROGRAMS`, just below the city blocks in `index.html`. Add one line per programme:

```js
{ masjid: 'Masjid-E-Ilahi', city: 'Nanded', title: 'Halqa-e-Zikr-e-Ilahi',
  date: '2026-12-03', every: 14, time: 'After Isha, 7:30 PM',
  note: 'A gathering of remembrance of Allah. Held every other Thursday.' }
```

- `masjid` and `city` must match the masjid's name and the city exactly as written in its `M(...)` and `C(...)`, and the masjid must have its namaz times added. Otherwise the programme is not shown, and the browser console says which one and why.
- `date` is the first date. `every` (optional) repeats it every that many days (`14` is every other week). `until` (optional) is the last date.
- `time` and `note` are shown as written (they are not translated). Every upcoming programme is listed in the Programs section and marked in its calendar; the Programs tab counts the ones in the next 7 days (`PROGRAM_DAYS_AHEAD`).
- `image` (optional) is the poster, for example `'posters/halqa-zikr-e-ilahi-2026-12-17.jpg'`. Save the file in the `posters` folder (crop out any phone screenshot borders, about 900 px wide keeps it light). Visitors see a preview and tap it to open the full poster.
- `full` (optional) is a long message shown exactly as it was sent, as its own page, for example `'programs/jalsa-siddiq-e-akbar-2026-12-06.html'`. Save the page in the `programs` folder: copy an existing page (keep the small script at its top, which gives the page the visitor's theme, and the `sky.js` line under its style, which gives it the colours of the moment) and replace the `<title>`, the heading, the date and place under it, and the message (`*bold*` from WhatsApp becomes `<strong>`, an empty line is `<p class="gap"></p>`). The card shows a "Read the full message" link, and the page has links back to the Programs section.
- There is no form for programmes yet. Like the timings form, it needs the shared database first.

### Add a city
Add another `C('City', 'Label', [ ... ])` block and set the city's centre (`[lat, lng]`) in `CITY_CENTER`. The centre is the map's start point and is also used to calculate the city's prayer times; a city without it shows no prayer times. Add the same centre to `CITY` at the top of `sky.js`, so the page opens straight away in the colours of that city's time of day.

## Shared database (optional)

Without a database, the Update buttons on the masjid cards are hidden, because an edit would stay on that one phone. With one, nothing extra is shown while it works; if it cannot be reached, a short note says so and the last saved timings are shown. To share edits with everyone:

1. Create a Firebase **Realtime Database** and paste its URL into `FIREBASE_URL`.
2. Data is stored under `/jamaat/<masjid-key>` (timings) and `/location/<masjid-key>` (coordinates).
3. Set the database rules deliberately. The page has no real login, so anyone who can reach the database can write to it unless the rules restrict it.

## Logo and icons

The logo is a masjid with a clock in two colours: `icons/icon-green.svg` (the Green theme, everyone's first look) and `icons/icon.svg` (Classic). The page, its tab icon and the programme pages show the one for the chosen theme. The app icons, `favicon.ico` and the link preview image are built from the green one: after changing it or the site name, rebuild them with `node icons/make.js` (it needs Playwright, see Tests). Then raise the `?v=` number on the app icon addresses (in `manifest.webmanifest`, the `apple-touch-icon` link of `index.html` and the programme pages, and the `CORE` list and `VERSION` in `sw.js`), so phones fetch the new icon instead of a saved one; installed Android apps then update their icon on their own, while on an iPhone the home screen icon only changes after removing it and adding it again. The site name on the preview image is set at the top of `icons/make.js`.

## Colours through the day

Each page defines its colours only in its CSS: the night colours in `:root`, the day colours in `:root[data-mode="day"]`, and the same two for Classic under `[data-theme="classic"]`. Cards, popups and text always use exactly one of these (the day ones from sunrise to Maghrib), never a mix of the two. `sky.js` (loaded right after the page's style, so the page never shows the wrong colours first) switches between them and paints the sky for the time of day: `--sky-1` (top), `--sky-2`, `--sky-3` (the horizon), `--sky-glow` and `--night` (the stars). It blends a few designed moments for each theme, in `SKY` at the top of `sky.js`: dawn, the first minutes of the morning, the last hour before Maghrib, and dusk. The night and day skies there must be the ones in the CSS. The dawn and dusk skies stay dark enough for light text and the morning and evening skies light enough for dark text (WCAG AA); `tests/ttheme.js` checks both.

## Install and offline

`sw.js` (the service worker) makes the site installable and lets it open without internet. It must sit next to `index.html`; hosting it as it is (Netlify, Cloudflare Pages, GitHub Pages) is enough, over HTTPS.

- **The page** (`index.html`, the programme pages) comes from the internet first, so changed timings show at once. Without internet, or when the internet takes more than 4 seconds, the copy saved on the phone opens.
- **Icons, posters, fonts and `sky.js`** open from the saved copy and are refreshed in the background (after `sky.js` changes, phones use the new copy from their next visit).
- **Not saved, always from the internet**: the shared database, the map and the place search.
- On each visit the page asks for the current programmes' posters and full messages to be saved, so they also open offline.
- When you change `sw.js` itself (for example its `CORE` list), raise `VERSION` at its top so phones replace the old saved files. Changing `index.html`, posters or programme pages does not need this.

## Deploying

- **Netlify**: link this repository (Site configuration → Build & deploy → Link repository) so every push to `main` is published, or drag and drop the project folder into the Deploys tab.
- No build command and no publish directory settings are needed (the site is the repository root).
- The link preview needs the site's full address in `index.html` (`og:url` and `og:image`). Update both if the address changes.

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole website: HTML, CSS, JavaScript, data and translations |
| `favicon.ico`, `manifest.webmanifest` | Browser tab icon, and the app details used by "Add to Home Screen" |
| `sky.js` | Day or night colours and the sky through the day (dawn, sunrise, sunset, dusk), for `index.html` and the programme pages (see Colours through the day) |
| `sw.js` | Service worker: installable app and offline use (see Install and offline) |
| `icons/` | The logo in two colours (`icon-green.svg` for the Green theme, `icon.svg` for Classic), app icons, the link preview image (`og-image.jpg`) and `make.js`, which builds them from the green logo |
| `posters/` | Programme posters (see Add a programme) |
| `programs/` | Full programme messages, one page each (see Add a programme) |
| `tests/tlang.js`, `tests/tcity*.js`, `tests/tui.js`, `tests/tnear.js`, `tests/tmore.js`, `tests/tnamaz.js`, `tests/tprog.js`, `tests/tpage.js`, `tests/tapp.js`, `tests/tpolish.js`, `tests/ttheme.js`, `tests/tpin.js` | Playwright test scripts (languages, cities, UI, nearby and map, database sync and the Update form, Islamic date, prayer times, timetable and calendar, programmes, list pages and dropdowns, the app, finishing details, themes, the masjid PIN) |
| `tests/leaflet-stub.js` | Tiny fake Leaflet used by the offline tests |
| `tests/helpers.js` | Shared paths, the small local server used by the tests, and helpers that pick from the page's own dropdowns and its time picker |

## Tests

The tests need Node.js and Playwright. Install Playwright once (nothing is added to the repository), then run any script from the repository root:

```sh
npm install --no-save playwright
npx playwright install chromium
node tests/tnear.js
```

`tnear.js`, `tmore.js`, `tnamaz.js`, `tprog.js`, `tpage.js`, `tapp.js`, `tpolish.js` and `ttheme.js` print PASS / FAIL for each check. The other scripts print values and save screenshots to `tests/output/` (ignored by git). Every script exits with an error code if something fails.

## Data sources and credits

- Map tiles and data: **OpenStreetMap contributors** (© OpenStreetMap), shown on the map as required.
- Map library: **Leaflet** 1.9.4. Place search: **Nominatim**. Nearby masajid: **Overpass API**. None of them needs a key or an email.
- Please follow the usage policies of [OSM tiles](https://operations.osmfoundation.org/policies/tiles/) and [Nominatim](https://operations.osmfoundation.org/policies/nominatim/). If traffic grows a lot, move to a hosted tile provider.
- Fonts (Google Fonts): Source Sans 3 (all text: headings, times and reading), Noto Naskh Arabic and Noto Sans Gujarati (Urdu and Gujarati), and Amiri (the Arabic line at the bottom of the page, downloaded for just those letters).

## Known limits

- Only a few masjid coordinates are bundled (the ones with `lat` / `lng` in `index.html`). "Near Me" fills up as locations are added.
- Short Google links such as `maps.app.goo.gl/...` cannot be read; open them in Maps and paste the full link.
- Distances are straight-line, not road distance.
- Prayer times are calculated for the city centre and can differ by a minute or so across the city. The Islamic date can differ by a day from the local moon sighting announcement.
- Offline, the site shows the timings saved on the phone at the last visit; changes made since then appear once it is back online. The map for setting a masjid's location needs internet.
- Always confirm the timing with the masjid before the prayer.
