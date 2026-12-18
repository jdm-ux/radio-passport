// ─────────────────────────────────────────────────────────────
//  Radio Passport — tuning knobs
//  Change these freely and reload the page. No rebuild needed.
// ─────────────────────────────────────────────────────────────
const CONFIG = {
  // Trips
  BASE_TICKETS: 5,            // tickets per trip before upgrades
  BASE_STATIONS_PER_DIAL: 8,  // stations on the dial before upgrades (each visit draws a fresh set)

  // Tuner
  LOCK_SECONDS: 30,           // seconds of live audio needed before you can stamp
  DEAD_STREAM_SECONDS: 10,     // a stream that hasn't started by then becomes a "dead signal"
  STREAM_RETRIES: 1,          // extra tries for a stream that fails to start, before it counts as dead
  SPARE_STATIONS_PER_SLOT: 2, // when a station is off the air, swap in up to this many others on the same frequency
  OFF_AIR_MEMORY_DAYS: 3,     // dead stations are skipped when drawing dials for this long
  TUNE_SETTLE_MS: 380,        // how long the needle must rest on a station before the stream is opened
  // Difficulty: stations are hidden until you find them, and rarer ones have narrower signals.
  CAPTURE_BY_RARITY: { common: 0.3, uncommon: 0.22, rare: 0.16, legendary: 0.12 }, // MHz either side where you hear it
  HINT_RANGE_MHZ: 1.0,        // from this far away, static thins and a whistle starts ("warmer")
  LOCK_MIN_SIGNAL: 0.55,      // 0–1: how precisely you must be tuned for the lock meter to fill
  KNOB_MHZ_PER_TURN: 1.5,     // one full turn of the knob (lower = finer control)
  TOUCH_BAND_SPEED: 0.45,     // finger drags on the band move the needle this fraction of the distance (lower = finer)
  SHOW_UNFOUND_STATIONS: false, // true = show every station on the dial from the start (easy mode)
  CROSSFADE_MS: 1400,         // static → broadcast crossfade length
  STATIC_LEVEL: 0.22,         // static loudness relative to the master volume
  STATIC_LEVEL_TOUCH: 0.55,   // extra factor on phones & tablets, whose speakers make hiss sound louder

  // Miles
  ART_EVERY_MIN: 10,            // minutes of live listening in one country that earn another artwork from there
  MILES_BY_RARITY: { common: 10, uncommon: 20, rare: 40, legendary: 80 },
  BONUS_NEW_COUNTRY: 50,
  BONUS_NEW_LANGUAGE: 30,     // per new language
  BONUS_NEW_GENRE: 10,        // per new genre tag (capped below)
  BONUS_NEW_GENRE_CAP: 40,
  BONUS_DAILY_COUNTRY: 100,   // first stamp in today's featured country
  BONUS_HOLIDAY: 40,          // stamp while the country is on a public holiday
  BACKUP_REMINDER_DAYS: 14,   // gentle "export a backup" reminder after this many days (and some new stamps)
  BONUS_EXPLORER_GUESS: [90, 60, 30], // explorer mode: bonus for a correct 1st / 2nd / 3rd guess

  // Rarity thresholds, scored as votes + clickcount (lower = rarer)
  RARITY: { legendary: 8, rare: 40, uncommon: 200 }, // below 8 → legendary, below 40 → rare, …

  // Caches
  STATION_CACHE_HOURS: 12,
  INFO_CACHE_DAYS: 14,        // countries, wikipedia, artworks
  WEATHER_CACHE_MINUTES: 20,
  MAX_CACHED_COUNTRIES: 14,   // station lists kept in localStorage

  // Radio Browser mirrors, tried in order (rotates on failure)
  RADIO_MIRRORS: [
    'https://de1.api.radio-browser.info',
    'https://nl1.api.radio-browser.info',
    'https://at1.api.radio-browser.info',
  ],
};

// Upgrades bought with miles. `costs` has one entry per level.
const UPGRADES = {
  tickets:  { name: 'Frequent Flyer Card', desc: '+1 travel ticket per trip', icon: '🎫', costs: [300, 650, 1100, 1700, 2600] },
  dial:     { name: 'Wider Dial',          desc: '+1 station on every dial', icon: '📻', costs: [250, 550, 950, 1500] },
  scanner:  { name: 'Band Scanner',        desc: 'Faint marks show where unfound stations sit on the dial, with their genre tags', icon: '🔍', costs: [500] },
  ferry:    { name: 'Night Ferry',         desc: 'Shades the map where it is currently night, and marks night-time countries', icon: '🌙', costs: [350] },
  charm:    { name: 'Lucky Postmark',      desc: '+10% miles on every stamp', icon: '🍀', costs: [800, 1800] },
};

// Regions: Europe and East Asia start unlocked. The rest cost miles; each unlock costs more.
const REGIONS = {
  europe:       { name: 'Europe',                    start: true },
  eastasia:     { name: 'East Asia',                 start: true },
  seasia:       { name: 'Southeast Asia' },
  southasia:    { name: 'South & Central Asia' },
  mideast:      { name: 'Middle East' },
  africa:       { name: 'Africa' },
  northamerica: { name: 'North America' },
  caribbean:    { name: 'Central America & Caribbean' },
  southamerica: { name: 'South America' },
  oceania:      { name: 'Oceania' },
};
const REGION_UNLOCK_COSTS = [450, 650, 900, 1200, 1500, 1850, 2250, 2700];

const COVERS = {
  navy:     { name: 'Navy',          cost: 0,    color: '#1f2f4d', accent: '#d8b75c' },
  burgundy: { name: 'Burgundy',      cost: 300,  color: '#5c1f2a', accent: '#e2c27a' },
  forest:   { name: 'Forest',        cost: 300,  color: '#21402f', accent: '#e0c780' },
  saffron:  { name: 'Saffron',       cost: 500,  color: '#b9771f', accent: '#3b2610' },
  midnight: { name: 'Midnight',      cost: 700,  color: '#111522', accent: '#9fb7ff' },
  rose:     { name: 'Rosewood',      cost: 700,  color: '#7a3d45', accent: '#f4d7c4' },
  linen:    { name: 'Linen Atlas',   cost: 1200, color: '#d9ccb0', accent: '#5a4128' },
};

const INKS = {
  red:     { name: 'Customs Red',  cost: 0,    color: '#b3322b' },
  indigo:  { name: 'Indigo',       cost: 150,  color: '#2f3f8f' },
  emerald: { name: 'Emerald',      cost: 250,  color: '#1d7a52' },
  violet:  { name: 'Violet',       cost: 350,  color: '#6b3aa0' },
  sepia:   { name: 'Sepia',        cost: 350,  color: '#7a4a22' },
  gold:    { name: 'Gold Foil',    cost: 900,  color: '#b8891c', foil: true },
};

// Optional sign-in, to keep one passport on several devices. It uses a free Supabase project (see
// "Sync across devices" in the README). Leave these empty and the game never mentions signing in.
// The key is the project's public (anon / publishable) key: it is meant to sit in web pages.
const SYNC = {
  URL: 'https://youovzrihkosdwzgrlcz.supabase.co',
  KEY: 'sb_publishable_AW7sGmvlEe_nyI_L8h3DcQ_dko7AFjr',   // public by design: row-level security protects the data
};

// Handed to the game code (src/ → js/game.js).
window.RP_SETTINGS = { CONFIG, UPGRADES, REGIONS, REGION_UNLOCK_COSTS, COVERS, INKS, SYNC };
