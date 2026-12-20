# 📻 Radio Passport

A cozy collection game: travel the world by tuning into **real live radio**, listen to whatever is
broadcasting right now, and collect stamps and postcards in a passport album. No timers, no fail
states. Everything you collect is saved.

## Play online

**<https://jdm-ux.github.io/radio-passport/>** works on phones, tablets and computers. On a phone,
use your browser's *Add to Home Screen* to open it like an app. The online version has its own save
(see *Back up your passport*). Because the site is https, stations that only stream over plain
`http://` are skipped; there are still plenty in almost every country.

### Install it as an app

Radio Passport installs like an app: its own home-screen icon, full screen, no browser bars, and it
opens even without a connection (you still need internet for the radio itself).

- **iPhone / iPad (Safari):** tap **Share** → **Add to Home Screen** → **Add**.
- **Android (Chrome):** tap **⚙ Settings → 📲 Install Radio Passport**, or the browser menu → *Install app*.
- **Computer (Chrome or Edge):** the install icon at the right end of the address bar, or ⚙ Settings.

The game also offers a **📲 Get the app** card after your first stamp (close it with × and it won't
come back). **Saves:** on Android and computers the app shares its save with the browser. On iPhone
and iPad the home-screen app keeps its **own** save, separate from Safari: if you've already played in
Safari, export there and import in the app.

## Run it from your computer

1. Unzip the folder.
2. Double-click **`index.html`**. It opens in your browser.
3. Click anything once so the browser allows sound, and you're traveling.

That's all: nothing to install. You need an internet connection for the live radio.
Progress is saved in the browser you open it with, so stick to one browser (or export/import, below).

<details><summary>Optional: run it from a local server instead</summary>

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. A local server uses a separate save from double-clicking `index.html`.
</details>

## How to play

1. **Start a trip.** There's no limit on flights: go as far as you like.
2. **Fly.** Click an unlocked country on the map. Its card shows your stamps there, your last visit
   and which unfinished sets want a stamp from it (never how many stations a country has: what's left
   to find stays a surprise).
3. **Search the band.** Stations are hidden. Turn the knob slowly (drag, scroll, or ← / →, Shift for
   bigger steps). As you get close, the static thins, a whistle rises and the signal needle twitches
   ("A faint carrier wave… warmer"). Land on a station and the static crossfades into the live stream.
   Rarer stations have narrower signals, so they're harder to catch. Found stations get a mark on the
   dial, and ◀◀ ▶▶ (`[` / `]`) hop between the ones you've found.
4. **Lock the signal.** Fine-tune until the needle swings right. The lock meter only fills when you're
   tuned in precisely ("Weak signal · fine-tune to lock" means you're close), over ~30 s of real audio.
   The lock keeps filling while the station plays and you look around the map or the passport: a bar
   under the Radio tab (phones) and a chip in the now-playing bar show it, and a note says when it's
   ready to stamp. The first landing on a computer shows a three-step tour (band, lock, stamp); phones
   get a one-time note beside the band.
5. **Stamp it.** You get a postcard with the station, city, a Wikipedia blurb, a public-domain artwork
   and a snapshot of the moment ("Heard 2:14 a.m. local · fog · 39 °F"). Click **ⓘ About this artwork**
   for the artist, date, medium, dimensions, museum notes, and why that piece was chosen.
   You never get the same artwork twice. Every 10 minutes of live radio from one country also adds
   another piece from there to the passport's **Gallery**. Pictures of artworks you own are stored on
   the device, so the passport and gallery show them offline too.
   **Rarity** comes from how many people have played or voted for the station in Radio Browser:
   legendary under 8, rare under 40, uncommon under 200, common above. Rarer stations are a little
   harder to tune and pay more miles.
6. **Dead signals.** A stream gets 10 s to start, and one more try. If it still won't play, it's off
   the air: another station from that country drifts onto the same frequency and starts playing
   (up to twice per frequency). Stations that were dead for you are skipped for the next few days.
   You lose nothing either way.
7. **Head home** whenever you like. You get a trip summary: stamps, miles, set progress. After 8
   stops the trip gently suggests it, but you can keep going.
8. **Share a station.** The share button on the radio (and on postcards) sends a link like
   `…/radio-passport/?s=<station id>`. It opens on a "postcard from a friend": the station, its city,
   an artwork, **Play live**, and a button to fly there and start a passport. A friend's link gets you
   to that country even if its region isn't unlocked yet.

**Progression:** miles (scaled by rarity, plus bonuses for a new country, language, genre,
featured country or holiday) → **Duty Free**: wider dial, Band Scanner (faint marks
where unfound stations sit, with genre tags), Night Ferry (night shading and markers on the map), Lucky Postmark (+miles), new **regions**
(Europe and East Asia are open to start), passport **covers** and stamp **inks**.
**Passport → Countries** lists everywhere you've been, with stamps, minutes heard and your last visit,
then **Still wanted**: the places your unfinished sets need. The **Sets** chip above the map lights
those countries up.
**38 collection sets** (Night Owl, Polyglot, Balkan Circuit, Holiday Crasher, Deep Cut, weather, genre
and region pages…) each pay out a big miles reward and a special stamp on the Honors page.
A **featured country** changes daily (same for everyone, seeded by the date). 🎉 marks countries on a
public holiday today.

**Explorer Mode** (⚙ Settings, off by default) adds *Mystery flights*: you land somewhere unknown, the
station names are hidden, and you guess the country on the map. A right guess earns 90 / 60 / 30 bonus
miles on the 1st / 2nd / 3rd try. After three misses the country is revealed and you can still stamp.

**Favorites & song log.** Tap ♡ on the radio (while a station plays), next to a country's name, on
a postcard's station, or beside its artwork. Everything lands on the **♥ Favorites** pages of your
passport: stations play from there any time, artworks open with their full notes, and places jump back
to the map. Heard a song you love? Press **🎵** on the radio: the station and exact time go into your
**Song log**, with tips for finding the title. Browsers can't read another site's stream audio, and
there's no free keyless recognition service, so the game can't identify songs itself. The tips point
you to your phone's recognizer, the station's own "now playing" page, and its playlist history.

**Stations per visit.** Each country has a pool (often hundreds of stations). Every visit draws a fresh
set of 8 for the dial (Wider Dial adds up to 4), preferring ones you haven't stamped yet. Going back
gives you new channels. On the https website the browser can't play plain-http streams, so these are
left out. That shrinks the pool, not the dial: only very small countries end up with fewer than 8.

Click the **miles** counter to open Duty Free.

**The screen is one receiver.** The tuning band runs across the top, the display sits on the left,
the map in the middle, the knob and **Stamp** on the right, and the stations you've found on this dial
along the bottom (click one to glide back to it).

**Two looks:** dark (amber display) and light (air mail). It follows your device's setting; switch
with the sun/moon button at the top, or in Settings.

**The map:** a Miller projection, so northern countries keep a natural shape; borders are drawn once and stay sharp at any zoom, country names appear as you zoom in, and tiny countries
(the Vatican, Monaco, island nations) show as rings that are easy to tap. Type in **Find a country**
to jump straight to one. The map wraps around like a globe: drag past the edge and you keep going, so
Tokyo → Los Angeles flies east across the Pacific. Temperatures show in °F; switch to °C in Settings.

**On a phone:** the app has tabs at the bottom: **Radio**, **Map**, **Passport**, **Shop**. On the
Radio tab the band stands upright on the right (switch to the left in Settings → Dial side; a one-time note shows how to tune): drag it up and down to tune (finger drags move the
needle finely), and **Stamp** sits right above your thumb. Swipe left or right to turn passport pages,
and use your phone's volume buttons.

**Lock screen:** the station you're listening to shows on the lock screen and in Control Center, with
play/pause and skip (skip hops between stations you've found on this dial). Live radio can't rewind,
so play tunes back in to the broadcast as it is now.

**Keys:** `M` mute · `←` `→` tune · `[` `]` seek · `Esc` close · `←` `→` flip album pages.

## Back up your passport

Progress saves automatically, after every action, in this browser's `localStorage` (not cookies).
It stays when you close the tab or restart the computer, and the game asks the browser to mark the
storage as persistent. **You don't need to export to keep playing.** Exporting is a backup for the
cases where the browser copy is lost or out of reach:

- you clear browsing data or "site data" for the page;
- you play in a private / incognito window, which is wiped when it closes;
- you switch browsers or devices, which each keep their own save;
- you switch copies: the GitHub Pages site and the downloaded `index.html` are different sites to
  the browser, so each keeps its own save.

**Settings → Export passport** downloads `radio-passport-YYYY-MM-DD.json`, and
**Import passport** loads it again (in any browser or on any computer).

**Moving to another device:** Settings → **Send to another device** opens your phone's or computer's
share sheet, so the passport file can go by AirDrop, Messages or Mail. On the other device, open
Settings → **Import passport** and pick the file. Importing replaces the passport there, so send from
whichever device has your latest progress. Settings shows when you last
exported. After 5+ new stamps and 14 days without a backup, the game gives you a gentle reminder.

## Sync across devices (optional sign-in)

Players never have to sign in. If you set this up, Settings gets a "Sync across devices" section where a player can
create an account (email + password) or sign in, and from then on the same passport follows them to every device where
they sign in. Once someone has 5 stamps, the side panel shows one small "Play on more than one device?" card. Closing it
hides it for good.

How it behaves:
- Signing in on a device with an empty passport loads the saved one. Signing in with a passport on both sides asks which to keep.
- Changes upload at most every 30 seconds while playing, and right away when you leave the page.
- Opening the game, or coming back to it, loads newer progress from the other device. If both devices changed, it asks which copy to keep. Nothing is uploaded until you pick.
- Signing out keeps the passport on the device. Export / Import still work as before.
- Whichever copy you don't pick is kept on that device for 30 days (Settings → **Replaced copies**, with a Restore button). Imports and resets keep a copy there too.
- "Forgot password?" emails a link back to the game, which then asks for a new password.

Setting it up (free Supabase project):
1. Create a project at supabase.com.
2. In SQL Editor, run:
   ```sql
   create table public.passports (
     user_id uuid primary key references auth.users(id) on delete cascade,
     data jsonb not null,
     updated_at timestamptz not null default now()
   );
   alter table public.passports enable row level security;
   create policy "own passport: read"   on public.passports for select using (auth.uid() = user_id);
   create policy "own passport: insert" on public.passports for insert with check (auth.uid() = user_id);
   create policy "own passport: update" on public.passports for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
   create policy "own passport: delete" on public.passports for delete using (auth.uid() = user_id);
   ```
3. Authentication → Sign In / Providers → Email: turn **Confirm email** off, so new accounts work at once with no email.
   (Left on, players must click a confirmation email first, and Supabase's built-in mailer only reaches your own team's addresses.)
4. Authentication → URL Configuration: set **Site URL** to where the game lives (e.g. `https://jdm-ux.github.io/radio-passport/`), so password-reset links come back to it.
5. Project Settings → API Keys: copy the **anon / publishable** key into `SYNC.KEY` in `js/config.js` (the URL goes in `SYNC.URL`).
   That key is public by design. The row-level security above keeps each passport private to its owner.
   Never use the `service_role` / secret key here.
6. Password-reset emails use Supabase's built-in mailer, which only reaches your project team and sends a few an hour.
   For other players' resets, add an email service under Authentication → SMTP Settings (Resend, Postmark…).

With `SYNC.URL` or `SYNC.KEY` empty the game never mentions signing in.

## Tuning knobs

All in **`js/config.js`**. Edit it and reload the page; no rebuild needed:

| Knob | Default | What it does |
|---|---|---|
| `SUGGEST_HOME_AFTER` | 8 | stops before a trip gently suggests heading home (never forced) |
| `BASE_STATIONS_PER_DIAL` | 8 | stations on each dial before upgrades |
| `BACKUP_REMINDER_DAYS` | 14 | days since the last export before a backup reminder (after 5+ new stamps) |
| `LOCK_SECONDS` | 30 | seconds of live audio before you can stamp |
| `DEAD_STREAM_SECONDS` | 10 | how long a stream may take to start before it counts as failed |
| `STREAM_RETRIES` | 1 | extra tries for a stream that fails to start, before it's a dead signal |
| `SPARE_STATIONS_PER_SLOT` | 2 | when a station is off the air, swap in up to this many others on the same frequency |
| `OFF_AIR_MEMORY_DAYS` | 3 | stations that were dead for you are skipped when drawing dials for this long |
| `CAPTURE_BY_RARITY` | 0.3 / 0.22 / 0.16 / 0.12 | MHz either side of a station where you hear it (common → legendary). Bigger = easier |
| `HINT_RANGE_MHZ` | 1.0 | how far away the "warmer" hints (thinner static, whistle) start |
| `LOCK_MIN_SIGNAL` | 0.55 | how precisely you must be tuned for the lock to fill (0 = anywhere in range, 1 = dead center) |
| `KNOB_MHZ_PER_TURN` | 1.5 | MHz per full knob turn (lower = finer) |
| `ART_EVERY_MIN` | 10 | Minutes of live radio from one country that earn another artwork from there |
| `TOUCH_BAND_SPEED` | 0.45 | how far the needle moves when you drag the band with a finger (lower = finer) |
| `SHOW_UNFOUND_STATIONS` | false | `true` shows every station on the dial from the start (easy mode) |
| `TUNE_SETTLE_MS` | 380 | how long the needle rests on a station before connecting |
| `STATIC_LEVEL`, `CROSSFADE_MS` | 0.22, 1400 | static loudness and static→broadcast fade |
| `STATIC_LEVEL_TOUCH` | 0.55 | extra static factor on phones and tablets |
| `MILES_BY_RARITY` | 10 / 20 / 40 / 80 | base miles for common / uncommon / rare / legendary |
| `BONUS_*` | see file | new country (50), language (30 each), genre (10 each, max 40), featured (100), holiday (40), explorer guesses |
| `RARITY` | 8 / 40 / 200 | rarity thresholds on `votes + clickcount` (lower = rarer) |
| `UPGRADES[*].costs` | see file | price per upgrade level (add entries for more levels) |
| `REGION_UNLOCK_COSTS` | 450 → 2700 | price of the 1st, 2nd, … region you unlock |
| `COVERS`, `INKS` | see file | cosmetics and their prices |
| `*_CACHE_*` | see file | how long API answers are cached |

Set rewards live in `src/sets.js` (`reward:` on each set). Adding a set there adds it to the album too (rebuild afterwards, see below).

## How it's built

No frameworks. The source is plain ES modules in `src/`. They're bundled into one ordinary script,
`js/game.js`, so the game runs from a double-click (browsers won't load modules from a file page).

```
index.html
css/style.css     vintage paper, walnut radio, stamps, album book
js/config.js      tuning knobs, upgrades, regions, cosmetics (edit freely; no rebuild)
js/game.js        built from src/ (don't edit by hand)
src/api.js        every network call, with caching, timeouts and fallbacks
src/audio.js      Web Audio static, whistle, stamp/page sounds; <audio> element for the live stream
src/tuner.js      dial, knob, signal needle, lock meter
src/map.js        SVG world map: pan/zoom, locks, markers, night terminator, guess mode
src/sets.js       the 38 collection sets, genre/language normalization
src/album.js      passport book, postcards, stamps
src/store.js      save data (localStorage), export / import
sw.js             service worker: offline copy of the game files (installable app)
manifest.webmanifest, icons/   app name and icons (icons drawn by tools/gen-icons.py)
src/main.js       screens, trips, stamping, miles, shop, settings
src/worlddata.js  generated: country outlines (Natural Earth 1:50m) + country facts (world-countries)
```

After changing anything in `src/`, rebuild with Node installed:

```bash
npx esbuild@0.24 src/main.js --bundle --format=iife --target=es2020 --outfile=js/game.js
```

**Data model:** the save holds `miles`, `postcards[]` (one per stamp: station, stream URL, place,
moment, weather, wiki, artwork, rarity, languages, genres), `completedSets`, `upgrades`, `regions`,
`cosmetics`, `settings`, `visits` (last visit per country), and the current `trip` (stops, dial stations,
lock progress, dead slots). Saves from before tickets were removed are refunded the miles spent on the
old Frequent Flyer Card.
Sets are computed from the postcards, so they can't drift out of sync.

**Game loop:** start trip → fly → fetch real stations → random pick of N playable ones on the
dial → tune (static ↔ stream crossfade) → lock → stamp (fetch weather / local time / wiki / art /
holiday, compute miles, check sets) → … → head home → summary.

## Data sources & how they're used

| Source | Used for | Notes |
|---|---|---|
| [Radio Browser](https://www.radio-browser.info) | stations, click counts | `de1` first, then `nl1`/`at1`, plus any servers listed at `/json/servers`. Only `lastcheckok = 1`, no HLS or playlist URLs, codec must be one the browser can play, https preferred. Rarity comes from `votes + clickcount`. Stamping calls `/json/url/{uuid}`. |
| [Open-Meteo](https://open-meteo.com) | weather and local time (`timezone=auto`), capital coordinates (geocoding API) | station geo if present, else the capital |
| [Wikipedia REST](https://en.wikipedia.org/api/rest_v1/) | blurb for the station's city/state, else the country | sends an `Api-User-Agent` header as Wikimedia asks |
| [Art Institute of Chicago](https://api.artic.edu/docs/) | public-domain artwork | tries works made in the station's city, then works whose place of origin is the country, then a keyword search. Falls back to the Met, then a drawn "Greetings from…" placeholder. The piece is picked from the results by the station ID, so it's random-looking but stable. The postcard explains which search found it |
| [The Met](https://metmuseum.github.io/) | artwork fallback | uses `/v1.1/search`; `/v1/search` was retired on 2026‑10‑01 |
| [Nager.Date](https://date.nager.at) | holidays today (map + Holiday Crasher) | |
| world-countries (bundled) | country name, capital, languages, region | see below |
| Natural Earth (bundled) | map outlines | |

**About REST Countries:** while building this (Dec 2026), `restcountries.com/v3.1/...` started returning
a "this API version has been deprecated" error, and the new v5 API needs an account and an API key.
To keep the game key-free, country facts come from the bundled
[world-countries](https://github.com/mledoze/countries) dataset (the open data REST Countries was built
from), and capital coordinates come from Open-Meteo's keyless geocoder.

Every API is cached (localStorage plus memory) and wrapped in timeouts. Any of them can be down and the
game keeps working with less decoration. If Radio Browser itself is unreachable, the flight just
doesn't happen and you can try again.

To regenerate `src/worlddata.js` (run `tools/gen-world.js`) you'd need the `world-atlas`, `world-countries` and `topojson-client`
npm packages. The game doesn't need this.
