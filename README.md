# Jamat Finder

*Pray namaz with jamat.* Live at [jamatfinder.com](https://jamatfinder.com/).

A simple website that shows **jamat (congregational prayer) timings of masajid**, city by city. It is one HTML page (plus its icons and `sky.js`, which colours it with the sun) designed as a living sky over a masjid for phones and laptops, with large, easy-to-read text so that elders can use it comfortably, and animations that turn off when the device is set to reduce motion. All the data (cities, masajid, their times and programmes) lives in a Firebase Realtime Database; the page keeps a copy on the phone, so it opens at once and works without internet.

Live cities: **Nanded**, **Mumbra, Thane** and **Palghar**. A first visit is in the phone's language when it is one of the four (a phone set to Hindi gets Hinglish), otherwise in **English**.

## Quick start

There is no build step and no dependency to install.

1. Open `index.html` in a browser, or
2. Host the folder as it is (Cloudflare, Netlify, GitHub Pages, any static host). The page uses `favicon.ico`, `manifest.webmanifest` and the `icons/` folder next to it, and reads its data from the database set in `FIREBASE_URL`.

> Map, GPS and place search need **https**. They work on a hosted site but not from a sandboxed preview.

## Features

- **Masjid cards** per city: next jamat with a live countdown, Fajr / Zuhr / Asr / Maghrib / Isha / Jumuah (a second jamat too, when there is one), area, and "Full Details": address, landmark, open hours, the masjid's own azan times, Jumuah bayan and khutbah, imam, contact numbers (tap to call), facilities and photos, when known. Maghrib is worked out for each day: the city's Maghrib time (the azaan) plus the masjid's gap, 2 minutes unless the masjid sets another.
- **Special namaz**: a masjid can add a namaz held on a particular day: Taraweeh, the Eid-ul-Fitr or Eid-ul-Adha namaz, a nafil namaz (for example after Isha on Shab-e-Barat) or any other, with its name. The name box starts with the button's name: for a nafil, "Nafil namaz - ", to add the occasion ("Nafil namaz - Shab-e-Barat"); for any other, empty, as its name is needed. The card shows that name; a name left as the button's shows in each reader's language. Each has its date (all but Eid can also be every day till a last day, like Taraweeh in Ramzan), its jamat time (and a 2nd jamat), and a note if needed. The card shows it in a strip from the time it is added until its last day is over, lit from its first day. The masjid's usual times are not changed by it: if they change (in Ramzan, for example), they are updated in Times as on any other day.
- **Colour status**: green when the jamat is within 15 minutes, yellow within 30, grey when it is over. If a jamat is missed, nearby alternatives are suggested. When a namaz's jamat is over at every masjid, one message above the list says so and shows the next jamat.
- **Masjid clock**: the top of the page is a masjid with the clock inside its dome. The dome is the sun's path for the chosen city: the sun (the moon at night) moves along it, every waqt has a mark on it, and the lamps on the two minarets stand for Fajr and Isha. The sky behind the page changes colour with the time of day (night with stars, Fajr, sunrise, day, Asr, Maghrib, Isha).
- **Two colour themes, with a sky that follows the sun**: Green (the default) and Classic (night blue), both with gold buttons and highlights. Settings (the gear in the top bar) switches between them, and the choice is saved on the phone. From sunrise to Maghrib the page is light (light tints of the theme, not white), the rest of the time dark, so text is always clear. The sky behind it tells the time of day for the chosen city: after Fajr it slowly brightens with a rose horizon before sunrise, a soft peach morning fades into the plain day sky within the first hour, the warm colours come back only in the last hour before Maghrib (golden, then coral and rose), and after Maghrib a rose dusk fades into the night sky with its stars. In the Green theme the sky stays mostly green, with the warm colour at the horizon. At sunrise and Maghrib an open page fades softly from one look to the other. One clear font, Source Sans 3, is used for all text (capital I and small l look different, so names like "Ilahi" read right).
- **Islamic (Hijri) date** under the English date, following the usual Indian moon sighting (see `HIJRI_ADJUST`).
- **Today's prayer times** for the chosen city, on their own card: start times of Fajr, Sunrise, Zuhr, Asr, Maghrib and Isha, with the next one highlighted and a countdown, and a ✓ on the ones that have already started. They are calculated in the page (Karachi method: Fajr and Isha at 18°, Hanafi Asr) from the city's place, so no internet is needed.
- **Full year timetable**: the prayer start times of the chosen city month by month, with Islamic dates, Fridays and today marked.
- **Calendar**: the English and Islamic date of every day. Choosing a day shows its full dates and its prayer times. The main Islamic days are marked in green with a small moon, and the month's ones are listed under the chosen day (tap one to open it): Islamic New Year (1 Muharram), Ashura (10 Muharram), Eid Milad-un-Nabi (12 Rabi ul Awwal), Shab-e-Meraj, Shab-e-Barat and Shab-e-Qadr (on the day whose evening begins the night: 26 Rajab, 14 Shaban, 26 Ramzan), Ramzan's first day, Eid ul Fitr (1 Shawwal), the Day of Arafah (9 Zil Hijja) and Eid ul Adha (10 Zil Hijja). They follow the calculated Islamic date, which can differ by a day from the local moon sighting; the list is `OCCASIONS` in `index.html`.
- **Settings**: the gear in the top bar opens Settings, with the language and the theme (Install stays in the top bar). A choice applies at once and is saved on the phone; Settings stays open, already in the new language.
- **Notifications** (Settings → Notifications, or "Get alerts" on a masjid card; see Notifications): news of the masajid you follow (jamat times changed, special namaz, programmes), reminders before their jamats (each namaz on or off, minutes before, the same for all or each its own), new masajid and programmes in your city, and Islamic days. Admins can get "something is waiting" alerts on their devices, and a PIN holder a reminder to confirm the times.
- **4 languages**, chosen in Settings: English, Hinglish, Urdu (right-to-left), Gujarati. A first visit uses the phone's language when it is one of these (Hindi gets Hinglish), otherwise English. In Urdu and Gujarati the dates use their own digits (۶ / ૬); clock times stay in 0-9.
- **Two sections, Namaz and Programs**: tabs at the bottom of a phone or tablet screen and in the top bar of a laptop. The Programs section has its own address (`#programs`), so it can be shared, and the browser's Back button moves between the two.
- **Programs & Gatherings**: special programmes at the masajid or at another place (a hall, a madrasa), day by day: Today, Tomorrow, then the weekday and date with the Islamic date. Each shows the time (after which namaz, and / or a clock time), the place, speakers, organiser, who it is for, a contact number, a note, its posters (up to 3; tap to see them in full, one at a time with ‹ ›), the full message as it was sent (folded, under "Read the full message"; `*bold*` from WhatsApp shows in bold), "Show this masjid" under the masjid's name, and the same buttons as a masjid card in one row: Map, Directions, Edit and Share. A programme can be cancelled or postponed (shown on the card), can run over several days, or repeat (for example every other Thursday), and disappears by itself once it is over. The Programs tab shows how many programmes are in the next 7 days. A masjid card with a programme in the next 7 days shows a strip saying when and what it is; tapping it opens that programme.
- **Program Calendar**: the Calendar button in the Programs section opens a month calendar (English and Islamic dates) where a gold dot marks each day with a programme, repeating ones included. Tap a day to see its programmes and "View details" to go to the programme in the list. It covers today and the next 12 months.
- **Search, prayer filter, sort, area and facilities filters**: the list is sorted by the nearest jamat time unless another order (list order, name or area) is picked. The Facilities filter lists only what the city's masajid have (a place for women, wudu area, parking and so on) and shows only the masajid with the one chosen, in Near me too; it is not shown in a city where no masjid has a facility yet. A "Clear filters" button appears while a search, prayer, area or facility filter is on. The city, sort and area pickers are the page's own (not the browser's list), in both themes, with a search box for the long list of areas.
- **Pages**: the list shows 10 masajid at a time (9 on a laptop, where the cards are three to a row, so the last row is never one card on its own), with page buttons below it ("Page 2 of 3" on a phone). A new search, filter, sort or city starts again from page 1. On a tablet or laptop every card is the same size, so the buttons of the cards line up.
- **Show Mosques Near Me**: uses the phone's GPS and lists the masajid that have a map pin, nearest first, with the distance and the next jamat. The location stays in memory only and is never saved.
- **Edit masjid**: each masjid card has four buttons in one row: Map, Directions, Edit and Share. Edit opens one form with four parts, saved together. With the masjid's PIN (8 digits; PINs made earlier have 6 and still work; asked once per phone) the changes show at once; the PIN is optional, and without it the changes go to the admin with the sender's name and a phone number or an email (one is enough), and a proof photo if they have one (for example of the masjid's timing board; optional), and show once approved (only what changed is sent):
  - **Times**: azan, jamat and a 2nd jamat for Fajr, Zuhr, Asr and Isha; Jumuah with its bayan and khutbah; Maghrib as minutes after the azan (− / +). Each time is picked, not typed: the hour, the minute in 5-minute steps, ±1 minute, or "Not known". Only times inside that namaz's own time can be picked, and a 2nd jamat must be after the 1st. Saving without a change confirms that the times are still right (the "updated" date moves on).
  - **Special namaz**: the masjid's special namaz (see above): add, change or remove them.
  - **Location**: the area, address and landmark, and the map pin by GPS ("I am at the masjid"), tapping or dragging a pin on the map or searching a place, picking a masjid already mapped on OpenStreetMap, or pasting a Google Maps link or plain `lat, lng`. Changing only the location keeps the date the times were confirmed.
  - **Details**: the masjid's name, imam, open and close hours, facilities and contact numbers, and a request to remove the masjid (an admin checks it first; without the PIN it goes with the sender's details).

  The PIN is checked by the database, never on the phone: each phone gets 10 tries a day per masjid, then waits until the same time the next day.
- **Add a masjid** (at the top of the Namaz page): five short steps (name, city and area; map pin; namaz times; more details; the sender's name and a phone number or an email, and a summary to check). A proof photo can be added in the last step (optional). Only the name, city, area and the sender's details are needed: the map pin, the times and the details can be skipped (and added later with the masjid's PIN), except that a new city needs the map pin, as its prayer times are worked out from it. A masjid already in the list, or already sent and waiting, is caught. It goes to the admin, and shows in the app once approved; another city can be asked for too.
- **Add a programme** (at the top of the Programs page): five short steps (name and type; at a masjid or another place; date and time, repeat; posters and more details; how to send). Up to 3 posters (photos or screenshots) are picked in the form itself and sent with it. At a masjid, its PIN publishes it at once; otherwise it goes to the admin.
- **Edit a programme**: the Edit button on a programme card opens the same form, filled in, and asks whether it is still on, postponed or cancelled. Posters can be added, replaced or taken out in the same form. With the masjid's PIN the changes show at once, and the posters taken out are deleted from storage; otherwise (and always for a programme at another place, or one moved to another place) they go to the admin. Only what changed is sent; a time written in words is kept unless the time is changed.
- Each phone can send 10 things a day without a PIN: new masajid or programmes, changes and removal requests.
- **Admin page** at `/admin` (there is no link to it in the app), for admins signed in with their Google account: new masajid (approve, with a new 8-digit PIN made and shown once, or reject; a new city is made when one was asked for), new programmes (with their posters), changes sent without a PIN (what the app shows now next to what was sent, posters included, and the proof photo; approve or reject), removal requests, and every masjid with "New PIN", "Remove" and "Bring back" and its proof photos ("Proof photos"); and **History**, a record of everything done in the app and on the admin page (who, when, and each change before and after). See The database, Photos and History below.
- **Share links that open the right thing**: the Share button on a masjid card sends that masjid's jamat times with a link (`#m-<masjid id>`), and the Share button on a programme sends the programme with its own link (`#p-<programme id>`). Opening a link goes to that masjid's card or that programme in its own city, with a short highlight. A programme that is already over opens the Programs tab and says so. Tests: `tests/tshare.js`.
- **Installable app that works without internet**: an Install button in the top bar (shown when the browser can install the site; on iPhone it explains Share → Add to Home Screen) adds it to the phone like an app, with its own icon and window. Once opened, it also works offline: timings, prayer times, calendars and programmes (with posters and messages) open from the copy saved on the phone, with a short note that there is no internet. See Install and offline below.
- **App icon and link preview**: the site can be added to a phone's home screen with its own icon, and a shared link shows the logo, name and a short description.
- Only real data is shown, and old timings show a "may be outdated" warning (after 30 days).

## Settings

All settings are at the top of the `<script>` in `index.html`.

| Setting | What it does |
|---|---|
| `DEFAULT_LANG` | Language of a first visit when the phone's language is not one of the four (the first city is the first one in the database's order) |
| `STALE_DAYS` | Days after which timings are flagged as possibly outdated |
| `PROGRAM_DAYS_AHEAD` | Days ahead counted on the Programs tab |
| `HIJRI_ADJUST` | Days added to the Saudi (Umm al-Qura) Islamic date. `-1` matches the usual Indian moon sighting; change it (-2 to +2) if the local moon committee announces a different date |
| `FIREBASE_URL`, `FIREBASE_API_KEY` | The Realtime Database, and the project's web API key (Firebase console → Project settings → General). The key only lets each phone sign in anonymously; it is not a secret. `admin.html` has the same two |
| `FIREBASE_SDK`, `FIREBASE_AUTH_DOMAIN` (only in `admin.html`) | Firebase's sign-in library for the admins' Google sign-in (a fixed version on www.gstatic.com), and the project's sign-in address (`<project>.firebaseapp.com`) |
| `APP_CHECK_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID` | App Check (see The database): the reCAPTCHA Enterprise site key (Google Cloud → Security → reCAPTCHA, for jamatfinder.com and www.jamatfinder.com), the project ID and the web app's ID (Project settings → General → Your apps). None is a secret. `admin.html` has the same three |

## The database

Everything is in one Firebase **Realtime Database**. Its shape is checked by the rules in `database.rules.json`: a save that does not fit is refused. Row keys are UUIDs, dates are `YYYY-MM-DD`, clock times `HH:MM` (24 hours), and `createdAt` / `updatedAt` / `confirmedAt` are Firebase's own time (milliseconds). Lists inside a row use short keys (`j1`, `j2` for jamats, `c1` for contacts, `s1` for speakers, `p1` for photos and posters).

| Path | Who can read / write | What is in it |
|---|---|---|
| `cities/<id>` | everyone / admins | `name`, `label` (as shown, for example "Mumbra, Thane"), `location {lat, lng}` (the centre, for prayer times and the map), `order`, `status` (`active` / `hidden`) |
| `masjid/<id>` | everyone / admins; the masjid's PIN holder for its details | `h` (the history row of the last save with the PIN), `name`, `area`, `city`, `order`, `status` (`active` / `closed` / `deleted`), and when known `address`, `landmark`, `location {lat, lng}`, `mapUrl`, `hours {open, close, note}`, `imam`, `contacts`, `facilities` (`women`, `wudu`, `washroom`, `parking`, `wheelchair`, `ac`, `janazah`, `madrasa`, `noMic`), `names {ur, gu, hi}`, `photos` (files in `photos/`) |
| `namaz/<masjid id>` | everyone / admins and the PIN holder | `prayers`: `fajr`, `zuhr`, `asr`, `isha`, `jumuah`, each `{azan, jamaats {j1, j2}, bayan, khutbah}`, and `maghrib {jamaatAfterStart}` (minutes after the azan); `special`: special namaz `{type, title, date, until, jamaats {j1, j2}, note}`, where `type` is `taraweeh`, `eidUlFitr`, `eidUlAdha`, `nafil` or `other` (`title`, the name shown, is saved only when it is more than the button's name; `other` needs it) and `until`, when there is one, is after `date`; `confirmedAt`; `h` (as for `masjid`) |
| `programs/<id>` | everyone / admins; a masjid's PIN holder for its own programmes | `title`, `type`, `city`, `masjid` (or `venue {name, area, mapUrl}`), `date`, `endDate`, `startTime`, `endTime`, `afterPrayer`, `timeText`, `repeat {everyDays, until}`, `note`, `message`, `speakers`, `organiser`, `audience`, `contact`, `posters` (up to 3, `p1` to `p3`: `{path, width, height}`, files in Cloudflare's storage, see Photos), `status` (`scheduled` / `cancelled` / `postponed` / `deleted`), `h` (as for `masjid`) |
| `pendingMasjid`, `pendingPrograms` | admins / anyone, once (as a new row, with its history row) | What was sent from the app, with the sender's name and a phone number or an email, or both (and a new masjid's `proof` photo, a new programme's `posters`): private until an admin approves it |
| `masjidEdits`, `programEdits` | admins / anyone, once (as a new row, with its history row) | Changes to a listed masjid or programme sent without the PIN: only what changed (`changes`, and `cleared` for what was emptied; posters too), with the sender's name and a phone number or an email, and for a masjid a `proof` photo if one was sent; private until an admin approves them |
| `requests` | admins / the masjid's PIN holder, or anyone with their details (with its history row) | Requests to remove a masjid |
| `masjidIndex` | everyone / added with a new masjid, removed by admins | Names of masajid waiting for approval, so the same one is not sent twice |
| `pins/<masjid id>` | nobody / admins | SHA-256 of `<masjid id>:<PIN>`; the PINs themselves are never stored anywhere |
| `pinTries`, `pinChecks`, `submitTries` | each phone its own | Each phone's PIN tries (10 a day per masjid) and how much it sent today (10 a day; the site's Cloudflare code reads it before emailing the admins) |
| `uploadTries` | each phone its own (written by the site's Cloudflare code, with the phone's own sign-in) | How many photos (posters, proofs) the phone sent today: 20 a day |
| `history/<id>` | admins / added with each change (never changed or removed) | What happened: `at` (Firebase's time), `by` (the account's ID), `role` (`admin`, `pin` or `public`), `action`, `section`, the `masjid`, `program` or `city` it is about, `name`, `isNew`, `who {name, email, phone}`, `changes {field: {b, a}}` (before and after, as JSON) and `note`. See History |
| `admins/<uid>` | each admin its own / only in the Firebase console | `true` for each admin's Google account (its ID) |

How data gets in:

- **From the app**: Edit on a masjid or programme card (at once with the masjid's PIN, otherwise sent to the admin), Add a masjid and Add a programme (sent to the admin, or published with a masjid's PIN).
- **The admin page** (`/admin`): approve or reject what was sent, remove a masjid or bring it back, make a new PIN. Admins sign in with their Google account ("Sign in with Google", Firebase Authentication). The page then shows the account's ID, which is the same on every phone or computer; the account becomes an admin once that ID is added under `admins` with the value `true` in the Firebase console (Realtime Database → Data). It stays signed in on that device until "Sign out". A PIN is made when a masjid is approved (or with "New PIN") and is shown only once, with buttons to copy it, email it or call the sender.
- **The Firebase console** (Realtime Database → Data): any change by hand, for example a city's name or order, or a masjid photo (`photos/p1/path`, the file in the `photos` folder). Posters are added in the app, not by hand (see Photos). Set `updatedAt` to the current time in milliseconds on a changed row, so phones pick it up at once (otherwise within a day). Changes made in the console are not in the History.
- **A new city**: approve a masjid sent with a new city (its map pin becomes the city's centre), or add a row under `cities`.

Phones keep a copy of the data. They read only what changed since their last visit (rows by `updatedAt`), and all of it once a day, so rows deleted in the console also go away.

**App Check** keeps the database for the real site. The page (and `/admin`) quietly gets a pass from reCAPTCHA Enterprise (no puzzle for the visitor) and sends it with every database request (the `X-Firebase-AppCheck` header). The pass is kept on the phone until it runs out (its length is App Check's token time to live, set in the console), so reCAPTCHA loads only now and then. Without a pass (no internet, a blocker) a request goes without one, after at most 5 seconds. While App Check is not enforced, such requests still work, and Firebase console → App Check shows how many requests came with a valid pass. Once nearly all do, turn on **Enforce** for the Realtime Database (App Check → APIs): from then on the database refuses requests without a pass. The floating reCAPTCHA badge is hidden; the notice Google asks for is at the bottom of the page.

Setting up a database (once): create a Realtime Database, turn on **Anonymous** sign-in (for the phones) and **Google** sign-in (for the admins) under Authentication → Sign-in method, add the site's domains (jamatfinder.com, www.jamatfinder.com) under Authentication → Settings → Authorized domains, publish `database.rules.json` (Realtime Database → Rules), and put its address and the web API key in `FIREBASE_URL` and `FIREBASE_API_KEY` in `index.html` and `admin.html`.

## Photos (posters and proof photos)

Posters and proof photos are kept in **Cloudflare Workers KV** (the free plan, no card), next to the site, by the site's Cloudflare code (`worker/index.js`). Each programme and masjid has its own folder:

| In storage | What | Who sees it |
|---|---|---|
| `posters/<programme id>/<date>-<random>.jpg` | A programme's posters (up to 3) | Everyone, at `jamatfinder.com/posters/...` |
| `proofs/<masjid id>/<date>-<random>.jpg` | Photos sent as proof with a new masjid or a change sent without the PIN | Admins only (the admin page) |

- **Sending**: the phone makes the photo smaller first (the long side at most 1600 px, JPEG, usually 150 to 400 KB), which also leaves out its hidden details such as the GPS location. It is sent when Send or Save is pressed, with the phone's sign-in. The Cloudflare code keeps it only when the sign-in is real (checked with Google's keys), it is a whole JPEG of at most 2 MB and 5000 px, and the phone has sent fewer than 20 photos that day (`uploadTries`). Each file is labelled with its size, upload time, the programme or masjid name and, for a proof, who sent it.
- **No separate approval for photos**: a poster shows when its programme does (at once with the masjid's PIN, or when the admin approves the programme or the change).
- **Deleted**: the posters taken out of a programme (with the PIN at once, otherwise when the admin approves the change); the posters of a programme or change the admin rejects; and, when the admin page opens, posters that nothing uses and were uploaded over a day ago (a send that failed half way). A poster a programme shows is never deleted. **Proof photos are never deleted**: the admin page lists each masjid's proof photos under All masjids.
- **The old posters**, once files in the repository's `posters/` folder, were moved into storage in December 2026 (each programme got its own copy). Their old addresses (`posters/<name>.jpg`) send phones to the copies. New posters are added only in the app (the Posters field of Add or Edit programme): a file put in a `posters/` folder of the repository is not shown.
- **Free limits**: 1 GB in all (thousands of posters), and each day (reset at 5:30 am India time) 1,000 writes and 100,000 reads; a poster is read once per phone, as phones keep it. Past a daily limit, only photos stop until the reset; the rest of the app keeps working.
- **App Check**: with `APP_CHECK` set to `"required"` in `wrangler.jsonc`, uploads need the App Check pass too (turn it on together with the database's Enforce).
- **To look at the files**: Cloudflare dashboard → Storage & databases → Workers KV → `jamat_finder_posters`.

## History

The admin page's **History** tab is a record of everything done in the app and on the admin page, newest first, grouped by day.

- **What is recorded**: from the app, each save with a masjid's PIN (namaz times, special namaz, masjid details, a programme added or changed) and each thing sent for approval (a new masjid or programme, changes, a request to remove a masjid); from the admin page, each approval and rejection (with who sent it, when, and their note), a city made for a new masjid, a masjid removed or brought back, a request turned down, a new PIN (never the PIN itself) and posters deleted by the tidy-up. Each entry has what was done, to which masjid or programme, by whom (the admin's Google account; for a PIN holder the masjid and the phone; for a sender their name and phone number or email), when (Firebase's own time) and each changed field before and after.
- **Reliable**: an entry is written in the same save as the change it records, so both are saved or neither is. The database rules check each one: only admins can read the history; an entry can be added but never changed or removed (only by hand in the Firebase console); its time is Firebase's and its account the one signed in; an admin's entry carries that admin's own Google email; a save with a PIN is refused without its entry, and the entry must point at a change saved with it (the row's `h` names it); a thing sent for approval and its entry are saved together with the same ID.
- **The tab**: search (every word must match: names, people, notes, and the values before and after), dates (today, the last 7, 30 or 90 days, a year, all time, or chosen dates), Section (masajid, namaz times, programmes, cities, removal requests, photos), Person (by group: admins, PIN holders, from the app), and a coloured chip for each kind of action with its count (tap to show only those). 25 entries a page. The chosen dates load up to 2,000 entries at a time ("Load older entries" for more). Tap an entry for all its details, with a before and after table (or the values sent, for something new).
- **Not recorded**: changes made by hand in the Firebase console (the console skips the rules), and anything done before the History was added.

## Emails to the admins

When something is sent to the admins (a new masjid or programme, changes sent without the PIN, or a request to remove a masjid), the app asks the site's Cloudflare code (`POST /api/notify`) to email them.

- **Checked first**: the code emails only right after this phone's own send to the admins (each such send writes the phone's `submitTries`, as the database rules ask), and once for each send. A request to remove a masjid with its PIN is counted in `submitTries` too, so it is emailed as well.
- **What it says**: the subject says what waits ("A new programme is waiting for approval"), with the time and a link to the admin page. Nothing that was sent (names, phone numbers, emails, reasons) is in it: that is on the admin page.
- **If it cannot go**: nothing else changes; the admin page shows everything as before.
- **Sending**: Cloudflare Email Service, from `MAIL_FROM` in `wrangler.jsonc` (`notify@jamatfinder.com`), one email to each address in the secret `ADMIN_EMAILS`. On the free plan it sends only to verified addresses, and those emails are free.

Setting it up (once):

1. Cloudflare dashboard → Compute → Email Service → Email Sending → Onboard Domain → `jamatfinder.com`. Cloudflare adds the DNS records itself (for bounces, SPF, DKIM and DMARC); they take about 5 to 15 minutes.
2. Email Service → Email Routing → Destination Addresses: add each admin's email address. Each admin opens the email from Cloudflare and presses "Verify email address".
3. Workers & Pages → `masjid-namaz` → Settings → Variables and Secrets → Add: type Secret, name `ADMIN_EMAILS`, value the admins' addresses separated by commas; save it.

A new admin: add their address in steps 2 and 3.

## Notifications

Phones can get alerts from the site even when it is closed, with Firebase Cloud Messaging (FCM, free). Everything is chosen in Settings → Notifications (the gear in the top bar); "Get alerts" on a masjid card follows that masjid and opens its choices there.

- **My masjids**: a followed masjid's news (jamat times changed, a special namaz added, changed or removed, a programme added, changed, postponed or cancelled), and reminders before its jamats: each namaz on or off (Fajr, Zuhr, Asr, Maghrib, Isha, Jumuah, special namaz) and how many minutes before (5 to 60), with "Same time for all" or each namaz its own. Nothing is reminded until it is chosen. On Fridays Jumuah comes in place of Zuhr. Maghrib's jamat is worked out from the sun, as in the app. A special namaz (Eid, Taraweeh ...) is also told the evening before at 9 PM ("Tomorrow: special namaz"), several masajid in one alert.
- **My city**: new masajid and programmes in the city chosen in the app (it follows a change of city).
- **Islamic days**: the days marked in the calendar, the day before at 8 PM ("Eid ul Fitr / Tomorrow", with "if the moon is sighted" for the first day of a month), and a night (Meraj, Barat, Qadr) on its day at 10 AM ("Tonight"). The dates follow the app's Islamic calendar (`HIJRI_ADJUST`), which can differ by a day from the local moon sighting.
- **PIN holders**: after a save with a masjid's PIN, the phone is asked once whether to be reminded to confirm the times. If so, when the times have not been confirmed for 30 days it gets "Please confirm the times" at 10:30 AM (then once a week); a tap opens the masjid's Update form (`#u-<masjid>`), where Save with nothing changed confirms them.
- **Admins**: "Alerts on this device" in the admin page's top bar adds the device to "something is waiting for approval" alerts (the emails go on). It stays on that device until turned off there.
- **No spam**: city news and Islamic days that would come between 10 PM and 7 AM arrive at 7 AM; jamat reminders and a followed masjid's news always come at once. Alerts about the same thing join into one while it is still on the phone (several masajid's Isha at the same time, several pieces of news from one masjid, new things in the city); a joined alert does not ring again. Each choice can be turned off, a masjid unfollowed, or everything turned off (the choices are kept for later).
- **On time**: every alert is sent as urgent, so a sleeping phone shows it at once (Android holds a "normal" one back until the phone wakes up or the app is opened). Some phones still hold alerts back to save battery. There, in the phone's settings, set Battery to "Unrestricted" for the browser (Chrome receives the alerts) and for the installed app (it shows them); on Samsung, keep both out of "Sleeping apps".
- **Buttons**: a jamat reminder has Directions (Google Maps to the masjid); the others have Open. A tap opens the app at that masjid or programme. (iPhones show no buttons; a tap opens the app.)
- **Language**: the alerts are written on the phone in its chosen language (the page leaves the words for `sw.js`).
- **Privacy**: no name, number or email is asked for. The phone's FCM token and its topics are with Google's FCM; the database keeps only which topics have phones, under a hash of the token (`notify/subs`).
- **iPhone**: notifications work on iOS 16.4 or later only in the app added to the Home Screen; in Safari, Settings says how to add it. Android and computers work in the browser.

How it works:

- The phone's choices are kept on the phone (`mjt-notify-v1`) and become FCM topics: `m_<masjid>` (its news), `j_<masjid>_<namaz>_<minutes>` (a reminder), `e_<masjid>` (the evening before a special namaz), `c_<city>`, `idays`, `pin_<masjid>` and `admins`. The app sends the whole list to `POST /api/notify/topics`; the Cloudflare code (`worker/notify.js`) subscribes and unsubscribes the phone in FCM to match. Firebase's messaging script is loaded only when notifications are turned on, and checks the token once a day.
- An every-minute job (`triggers` in `wrangler.jsonc`) reads the new History rows (see History: every change writes one) for a followed masjid's news and the city news, keeps the day's jamat times by minute (`notify/plan`, built again each day, after a change and every 6 hours), and sends what is due, only to topics that have phones. A run claims its minute in the database first, so nothing is sent twice; a missed run is made up within 5 minutes. When more reminders are due in one minute than Cloudflare's free plan allows requests for (about 40), up to 5 topics share one message.
- The messages carry data only; `sw.js` turns it into the alert. Its records are under `notify/` in the database, which only the service account can read or write (the rules give the apps no access).

Setting it up (once; until then the site shows nothing about notifications):

1. **The key**: Firebase console → Project settings (the gear) → Service accounts → Firebase Admin SDK → "Generate new private key" → Generate key. A JSON file downloads: it is a password, so share it with no one and keep it out of the repository.
2. **Its permission**: Google Cloud console (console.cloud.google.com, project `jamat-finder-001`) → IAM & Admin → IAM → the account `firebase-adminsdk-…@jamat-finder-001.iam.gserviceaccount.com` → Edit (the pencil) → Add another role → "Firebase Cloud Messaging API Admin" → Save. This lets the site add phones to topics (without it, turning notifications on fails).
3. **The APIs**: Google Cloud console → APIs & Services → Library: make sure "Firebase Cloud Messaging API", "FCM Registration API" and "Firebase Installations API" are enabled. If the site's browser key has API restrictions (APIs & Services → Credentials → the Browser key), add "FCM Registration API" and "Firebase Installations API" to it.
4. **The Web Push key** (recommended): Firebase console → Project settings → Cloud Messaging → Web configuration → Web Push certificates → "Generate key pair", then copy the key it shows.
5. **Cloudflare**: Workers & Pages → `masjid-namaz` → Settings → Variables and Secrets → Add: type Secret, name `FIREBASE_SERVICE_ACCOUNT`, value the whole content of the JSON file (open it in a text editor and copy all of it); and type Secret, name `FCM_VAPID_KEY`, value the key from step 4. Save.
6. **Check**: within 5 minutes, open the site → ⚙ → Notifications → "Turn on notifications", allow, and follow a masjid with "Get alerts". The every-minute job runs from the deploy that includes it.

## Logo and icons

The logo is a masjid with a clock in two colours: `icons/icon-green.svg` (the Green theme, everyone's first look) and `icons/icon.svg` (Classic). The page and its tab icon show the one for the chosen theme. The app icons, `favicon.ico` and the link preview image are built from the green one: after changing it or the site name, rebuild them with `node icons/make.js` (it needs Playwright, see Tests). Then raise the `?v=` number on the app icon addresses (in `manifest.webmanifest`, the `apple-touch-icon` link of `index.html`, and the `CORE` list and `VERSION` in `sw.js`), so phones fetch the new icon instead of a saved one; installed Android apps then update their icon on their own, while on an iPhone the home screen icon only changes after removing it and adding it again. The site name on the preview image is set at the top of `icons/make.js`.

## Colours through the day

Each page defines its colours only in its CSS: the night colours in `:root`, the day colours in `:root[data-mode="day"]`, and the same two for Classic under `[data-theme="classic"]`. Cards, popups and text always use exactly one of these (the day ones from sunrise to Maghrib), never a mix of the two. `sky.js` (loaded right after the page's style, so the page never shows the wrong colours first) switches between them and paints the sky for the time of day: `--sky-1` (top), `--sky-2`, `--sky-3` (the horizon), `--sky-glow` and `--night` (the stars). It blends a few designed moments for each theme, in `SKY` at the top of `sky.js`: dawn, the first minutes of the morning, the last hour before Maghrib, and dusk. The night and day skies there must be the ones in the CSS. The sun times come from the chosen city's place, which the page saves on the phone (`mjt-city-ll`) from the database. The dawn and dusk skies stay dark enough for light text and the morning and evening skies light enough for dark text (WCAG AA); `tests/ttheme.js` checks both.

## Install and offline

`sw.js` (the service worker) makes the site installable and lets it open without internet. It must sit next to `index.html`; hosting it as it is (Cloudflare, Netlify, GitHub Pages) is enough, over HTTPS.

- **The page** (`index.html`, `admin.html`) comes from the internet first, so changes show at once. Without internet, or when the internet takes more than 4 seconds, the copy saved on the phone opens.
- **The data** is kept on the phone by the page itself (`mjt-db-v1` in the browser's storage) and brought up to date whenever there is internet.
- **Icons, fonts and `sky.js`** open from the saved copy and are refreshed in the background (after `sky.js` changes, phones use the new copy from their next visit). **Posters** are saved once: a poster's name never changes (a new poster gets a new name), so the saved copy is used as it is.
- **Not saved, always from the internet**: saving to the database, sending photos (`/api/`), proof photos (`/proofs/`, admins only), the map and the place search.
- On each visit, and when new data arrives, the page asks for the current programmes' posters to be saved, so they also open offline.
- When you change `sw.js` itself (for example its `CORE` list), raise `VERSION` at its top so phones replace the old saved files. Changing `index.html` or posters does not need this.
- `sw.js` also shows the notifications (see Notifications).

## Deploying

- The site is the Cloudflare Worker `masjid-namaz` (Workers Builds publishes every push to `main`). `wrangler.jsonc` holds its settings: the site's files are the repository root, served as they are; `worker/index.js` answers only `/api/*`, `/posters/*` and `/proofs/*`; `FILES` is the Workers KV namespace for the photos; `EMAIL` sends the emails to the admins (see Emails to the admins); `triggers` runs the notifications' every-minute job, which needs the secret `FIREBASE_SERVICE_ACCOUNT` (see Notifications). No build command is needed. `/admin` opens `admin.html`.
- Other static hosts (Netlify, GitHub Pages) still show the site, but without sending photos or the photos kept by Cloudflare.
- Publish the database rules (`database.rules.json`) before a change that needs them goes live. When the new rules and the new code depend on each other (as for the History: the new rules refuse saves with a PIN that have no history entry, and the old rules refuse the entries), publish the rules and merge straight after.
- The link preview needs the site's full address in `index.html` (`og:url` and `og:image`). Update both if the address changes.
- `.assetsignore` keeps the repository's own files (README, tests, Firebase and Cloudflare settings, the Worker's code, `.git`) off the site.

## Files

| File | Purpose |
|---|---|
| `index.html` | The whole website: HTML, CSS, JavaScript and translations (the data comes from the database) |
| `admin.html` | The admin page (`/admin`) |
| `database.rules.json` | The database rules: who can read and write what, and the shape of every row |
| `firebase.json` | Settings for Firebase's local emulator (the tests that use the real rules) |
| `favicon.ico`, `manifest.webmanifest` | Browser tab icon, and the app details used by "Add to Home Screen" |
| `sky.js` | Day or night colours and the sky through the day (dawn, sunrise, sunset, dusk), for `index.html` (see Colours through the day) |
| `sw.js` | Service worker: installable app and offline use (see Install and offline) |
| `worker/index.js` | The site's Cloudflare code: sending, showing and deleting photos (see Photos), and the emails to the admins |
| `worker/notify.js` | The notifications: phones' topics in FCM, and the every-minute job that sends them (see Notifications) |
| `wrangler.jsonc` | Cloudflare settings: the Worker's name, the site's files, the Workers KV namespace, the Firebase project and the every-minute job |
| `icons/` | The logo in two colours (`icon-green.svg` for the Green theme, `icon.svg` for Classic), app icons, the link preview image (`og-image.jpg`) the notifications' badge (`badge-96.png`) and `make.js`, which builds them from the green logo |
| `tests/fixtures/db.json` | The data the tests use (cities, masajid, times and programmes; no PINs) |
| `tests/helpers.js` | Shared paths, the small local server, a stand-in for the database, and helpers that pick from the page's own dropdowns and its time picker |
| `tests/emu.js` | Firebase's local emulator for the tests that need the real rules |
| `tests/worker.js` | The site's Cloudflare code on this computer (`wrangler dev`, with a local Workers KV) for the photo tests |
| `tests/fixtures/poster.jpg` | A small test poster (600 × 800) |
| `tests/leaflet-stub.js` | Tiny fake Leaflet used by the map tests |
| `tests/t*.js` | Playwright test scripts (see Tests) |

## Tests

The tests need Node.js and Playwright. Install Playwright once (nothing is added to the repository), then run any script from the repository root:

```sh
npm install --no-save playwright
npx playwright install chromium
node tests/tnear.js
```

Most scripts use a stand-in for the database that serves `tests/fixtures/db.json`: `tlang.js`, `tcity.js`, `tcity2.js`, `tui.js` (languages, cities, UI), `tnear.js` (Near me and the map), `tmore.js` (strings, the Edit form, special namaz, popups, icons), `tnamaz.js` (Islamic date, prayer times, timetable and calendar), `tprog.js` (programmes and their calendar), `tpage.js` (list pages and dropdowns), `tapp.js` (the app and offline), `tappcheck.js` (App Check), `tpolish.js` (finishing details), `ttheme.js` (themes and the sky), `tshare.js` (share links), `tpalghar.js` (the third city), `tsettings.js` (Settings and the first visit's language) and `tnotifyapp.js` (notifications in the app, and the alerts as the service worker shows them; it uses Playwright's full Chromium, as the lighter headless one cannot show notifications).

The ones about saving use Firebase's local emulator with the real rules (it needs Java): `trules.js` (the rules, the History's included), `tpin.js` (the masjid PIN, its tries, and changes sent without it), `tcity3.js` (an update from a card), `tadd.js` (Add a masjid, Add a programme and Edit a programme) and `tadmin.js` (the admin page, its Google sign-in, the History tab and the alerts switch); each checks the history entries its saves write. `tnotify.js` (the notifications' Cloudflare code: phones' topics, the admins' alert and the every-minute job, with Google's sign-in and FCM played by a test server) runs on the emulator too. `tworker.js` (the Cloudflare code: uploads, signatures, App Check, limits, who may see and delete what) and `tposter.js` (posters and proof photos from the app to the admin page) also run the Cloudflare code with `wrangler dev` (npx fetches Wrangler the first time). Run each like this:

```sh
npx firebase emulators:exec --only database,auth --project demo-jamat "node tests/tpin.js"
```

Most scripts print PASS / FAIL for each check; `tlang.js`, `tcity.js`, `tcity2.js`, `tcity3.js` and `tui.js` print values and save screenshots to `tests/output/` (ignored by git). Every script exits with an error code if something fails.

## Data sources and credits

- Map tiles and data: **OpenStreetMap contributors** (© OpenStreetMap), shown on the map as required.
- Map library: **Leaflet** 1.9.4. Place search: **Nominatim**. Nearby masajid: **Overpass API**. None of them needs a key or an email.
- Please follow the usage policies of [OSM tiles](https://operations.osmfoundation.org/policies/tiles/) and [Nominatim](https://operations.osmfoundation.org/policies/nominatim/). If traffic grows a lot, move to a hosted tile provider.
- Fonts (Google Fonts): Source Sans 3 (all text: headings, times and reading), Noto Naskh Arabic and Noto Sans Gujarati (Urdu and Gujarati), and Amiri (the Arabic line at the bottom of the page, downloaded for just those letters).

## Known limits

- "Near Me" lists only the masajid that have a map pin; it fills up as pins are added.
- Short Google links such as `maps.app.goo.gl/...` cannot be read; open them in Maps and paste the full link.
- Distances are straight-line, not road distance.
- Prayer times are calculated for the city centre and can differ by a minute or so across the city. The Islamic date can differ by a day from the local moon sighting announcement.
- Offline, the site shows the data saved on the phone at the last visit; changes made since then appear once it is back online. Saving, sending photos, the map for setting a masjid's location, and the admin page need internet.
- A photo the phone's browser cannot open (for example an iPhone HEIC photo on an Android phone) cannot be sent: choose a JPG or PNG photo or a screenshot.
- Notifications need the app added to the Home Screen on an iPhone. A reminder is about the first jamat of the namaz (the others are in its text). The Islamic days are told by the calculated calendar, not the moon committee's announcement.
- Always confirm the timing with the masjid before the prayer.
