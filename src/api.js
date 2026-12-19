// All network access lives here. Every function caches and never throws to callers:
// on failure it resolves to null / [] so one API being down never breaks the game.
import { CONFIG } from './config.js';
import { COUNTRIES } from './worlddata.js';

const mem = new Map();
const LS_PREFIX = 'rp.c:';
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

// ── cache ────────────────────────────────────────────────────
function cacheGet(key) {
  if (mem.has(key)) {
    const e = mem.get(key);
    if (e.t > Date.now()) return e.v;
  }
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return undefined;
    const e = JSON.parse(raw);
    if (e.t > Date.now()) { mem.set(key, e); return e.v; }
    localStorage.removeItem(LS_PREFIX + key);
  } catch { /* ignore */ }
  return undefined;
}
function cacheSet(key, v, ttl, persist = true) {
  const e = { t: Date.now() + ttl, v };
  mem.set(key, e);
  if (!persist) return;
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(e)); }
  catch {
    // storage full: drop all cached API data (never the save) and try once more
    purgeCache();
    try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(e)); } catch { /* memory only */ }
  }
}
export function purgeCache() {
  Object.keys(localStorage).filter(k => k.startsWith(LS_PREFIX)).forEach(k => localStorage.removeItem(k));
}
// de-duplicate in-flight requests
const inflight = new Map();
function once(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function getJSON(url, { timeout = 9000, headers } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers });
    if (r.status === 204) return null;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

// ── Radio Browser ────────────────────────────────────────────
let mirror = 0;
let mirrors = [...CONFIG.RADIO_MIRRORS];
let discovered = false;
/** Radio Browser publishes its live server list at /json/servers; merge it in once per session. */
async function discoverMirrors() {
  if (discovered) return; discovered = true;
  for (const base of CONFIG.RADIO_MIRRORS) {
    try {
      const list = await getJSON(base + '/json/servers', { timeout: 6000 });
      const names = [...new Set((list || []).map(s => s.name).filter(n => /^[a-z0-9.-]+\.radio-browser\.info$/.test(n)))];
      if (!names.length) return;
      const live = u => names.some(n => u === 'https://' + n);
      // configured mirrors that are live first, then newly discovered ones, then the rest as a last resort
      mirrors = [...new Set([...CONFIG.RADIO_MIRRORS.filter(live), ...names.map(n => 'https://' + n), ...CONFIG.RADIO_MIRRORS])];
      mirror = 0;
      return;
    } catch { /* try next */ }
  }
}
async function rb(path) {
  await discoverMirrors();
  let lastErr;
  for (let i = 0; i < mirrors.length; i++) {
    const base = mirrors[(mirror + i) % mirrors.length];
    try {
      const data = await getJSON(base + path, { timeout: 10000 });
      mirror = (mirror + i) % mirrors.length; // stick with the mirror that worked
      return data;
    } catch (e) { lastErr = e; console.warn('Radio Browser mirror failed:', base, e.message); }
  }
  throw lastErr || new Error('All Radio Browser mirrors failed');
}

/** One station by its Radio Browser id (for shared links). null if it's gone or the id is bad. */
export async function getStationByUuid(uuid) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid || '')) return null;
  const list = await rb('/json/stations/byuuid/' + uuid);
  const s = (list || [])[0];
  return s && s.url_resolved ? normStation(s) : null;
}

const PLAYLIST_EXT = /\.(m3u8|m3u|pls|asx|xspf|ram|smil)(\?|$)/i;
const probe = typeof Audio !== 'undefined' ? new Audio() : null;
function codecPlayable(codec) {
  if (!probe) return true;
  const c = (codec || '').toUpperCase();
  if (!c || c === 'UNKNOWN') return true; // unknown: let the dead-signal check decide
  if (c.includes('HLS')) return false;
  const types = {
    'MP3': 'audio/mpeg', 'AAC': 'audio/aac', 'AAC+': 'audio/aac', 'AACP': 'audio/aac',
    'OGG': 'audio/ogg', 'VORBIS': 'audio/ogg; codecs="vorbis"', 'OPUS': 'audio/ogg; codecs="opus"',
    'FLAC': 'audio/flac', 'WAV': 'audio/wav',
  };
  const t = types[c] || (c.includes('AAC') ? 'audio/aac' : c.includes('MP3') ? 'audio/mpeg' : null);
  if (!t) return false; // WMA, RealAudio, etc.
  return probe.canPlayType(t) !== '';
}

export function rarityOf(votes, clicks) {
  const score = (votes || 0) + (clicks || 0);
  if (score < CONFIG.RARITY.legendary) return 'legendary';
  if (score < CONFIG.RARITY.rare) return 'rare';
  if (score < CONFIG.RARITY.uncommon) return 'uncommon';
  return 'common';
}

function normStation(s) {
  const lat = parseFloat(s.geo_lat), lng = parseFloat(s.geo_long);
  return {
    uuid: s.stationuuid,
    name: (s.name || 'Unnamed station').trim().replace(/\s+/g, ' ').slice(0, 80),
    url: s.url_resolved,
    homepage: s.homepage || '',
    favicon: s.favicon || '',
    tags: (s.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean).slice(0, 8),
    languages: (s.language || '').split(/[,;/]/).map(t => t.trim().toLowerCase()).filter(Boolean),
    cc: (s.countrycode || '').toUpperCase(),
    state: (s.state || '').trim(),
    geo: (isFinite(lat) && isFinite(lng) && (lat || lng)) ? [lat, lng] : null,
    votes: s.votes || 0,
    clicks: s.clickcount || 0,
    codec: s.codec || '',
    bitrate: s.bitrate || 0,
    https: /^https:/i.test(s.url_resolved || ''),
    rarity: rarityOf(s.votes, s.clickcount),
    // someone really listened in the past week: a good sign it plays for real listeners too
    recent: !!s.clicktimestamp_iso8601 && (Date.now() - Date.parse(s.clicktimestamp_iso8601)) < 7 * 864e5,
  };
}

function validStation(s) {
  if (s.lastcheckok !== 1) return false;
  if (s.hls === 1) return false;
  const u = s.url_resolved;
  if (!u || !/^https?:\/\//i.test(u)) return false;
  if (PLAYLIST_EXT.test(u)) return false;
  // On an https page, http streams are blocked as mixed content.
  if (location.protocol === 'https:' && (!/^https:/i.test(u) || s.ssl_error === 1)) return false;
  return codecPlayable(s.codec);
}

/** All playable stations for a country (cached). Returns [] if nothing works. */
export function getStations(cc) {
  const key = 'st2:' + cc;
  const hit = cacheGet(key);
  if (hit) return Promise.resolve(hit);
  return once(key, async () => {
    const q = `countrycode=${encodeURIComponent(cc)}&hidebroken=true&limit=300`;
    // popular + a random sample, so dials mix well-known and obscure stations
    const [pop, rnd] = await Promise.allSettled([
      rb(`/json/stations/search?${q}&order=clickcount&reverse=true`),
      rb(`/json/stations/search?${q}&order=random`),
    ]);
    if (pop.status === 'rejected' && rnd.status === 'rejected') return null; // signal "API down"
    const seen = new Set(), out = [];
    for (const r of [pop, rnd]) {
      if (r.status !== 'fulfilled' || !Array.isArray(r.value)) continue;
      for (const s of r.value) {
        if (seen.has(s.stationuuid) || !validStation(s)) continue;
        seen.add(s.stationuuid); out.push(normStation(s));
      }
    }
    rememberCountryList(cc);
    cacheSet(key, out, CONFIG.STATION_CACHE_HOURS * HOUR);
    return out;
  }).catch(() => null);
}

function rememberCountryList(cc) {
  // keep only the N most recent station lists in localStorage
  try {
    const k = LS_PREFIX + 'st-lru';
    let lru = JSON.parse(localStorage.getItem(k) || '[]').filter(x => x !== cc);
    lru.unshift(cc);
    for (const old of lru.slice(CONFIG.MAX_CACHED_COUNTRIES)) localStorage.removeItem(LS_PREFIX + 'st:' + old);
    lru = lru.slice(0, CONFIG.MAX_CACHED_COUNTRIES);
    localStorage.setItem(k, JSON.stringify(lru));
  } catch { /* ignore */ }
}

/** Pick n stations at random, preferring https streams and stations not yet collected. */
export function pickStations(list, n, collected = new Set(), exclude = new Set()) {
  const off = offAirSet();
  // skip stations that recently failed for this player, unless that leaves too few
  let pool = list.filter(s => !exclude.has(s.uuid) && !off.has(s.uuid));
  if (pool.length < n) pool = list.filter(s => !exclude.has(s.uuid));
  const score = s => (s.https ? 0 : 2) + (collected.has(s.uuid) ? 4 : 0) + (s.recent ? 0 : 1.2) + Math.random() * 1.5;
  return [...pool].sort(() => Math.random() - 0.5).sort((a, b) => score(a) - score(b)).slice(0, n);
}

// ── stations that were off the air for this player ──────────
const OFF_KEY = 'rp.offair';
function offAirMap() {
  try {
    const m = JSON.parse(localStorage.getItem(OFF_KEY) || '{}'), keep = CONFIG.OFF_AIR_MEMORY_DAYS * 864e5, now = Date.now();
    for (const k in m) if (now - m[k] > keep) delete m[k];
    return m;
  } catch { return {}; }
}
const offAirSet = () => new Set(Object.keys(offAirMap()));
export function markOffAir(uuid) {
  const m = offAirMap(); m[uuid] = Date.now();
  try { localStorage.setItem(OFF_KEY, JSON.stringify(m)); } catch { /* storage full: not important */ }
}
export function clearOffAir(uuid) {
  const m = offAirMap(); delete m[uuid];
  try { localStorage.setItem(OFF_KEY, JSON.stringify(m)); } catch { /* ignore */ }
}

/** Tell Radio Browser we played a station (counts a "click"). Fire and forget. */
export function registerClick(uuid) {
  rb(`/json/url/${encodeURIComponent(uuid)}`).catch(() => {});
}

// ── Country facts ────────────────────────────────────────────
// REST Countries retired its keyless API (v1–v4) in 2026; v5 needs an account key.
// So country facts come from the bundled world-countries dataset (the same open data REST
// Countries was built on), and capital coordinates come from Open-Meteo's keyless geocoder.
const baked = Object.fromEntries(COUNTRIES.map(c => [c.cc, c]));
export const bakedCountry = cc => baked[cc];

export function getCountryInfo(cc) {
  const key = 'ci:' + cc;
  const hit = cacheGet(key);
  if (hit) return Promise.resolve(hit);
  const b = baked[cc] || { name: cc, capital: '', lat: 0, lng: 0, langs: [], sub: '', flag: '' };
  const info = {
    cc, name: b.name, capital: b.capital, capLat: b.lat, capLng: b.lng, capExact: false, languages: b.langs,
    region: b.sub || '', flagEmoji: b.flag, flagPng: `https://flagcdn.com/w160/${cc.toLowerCase()}.png`,
  };
  return once(key, async () => {
    if (b.capital) {
      try {
        const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(b.capital)}&count=10&language=en&format=json&countryCode=${cc}`);
        const rs = (d && d.results) || [];
        const r = rs.find(x => x.feature_code === 'PPLC') || rs.find(x => /^PPL/.test(x.feature_code || '')) || rs[0];
        if (r) Object.assign(info, { capLat: r.latitude, capLng: r.longitude, capExact: true, timezone: r.timezone });
      } catch (e) { console.warn('Geocoding unavailable, using country center', e.message); }
    }
    cacheSet(key, info, info.capExact ? CONFIG.INFO_CACHE_DAYS * DAY : 30 * MIN, info.capExact);
    return info;
  });
}

// ── Open-Meteo ───────────────────────────────────────────────
const WMO = {
  0: ['clear sky', 'clear'], 1: ['mostly clear', 'clear'], 2: ['partly cloudy', 'cloud'], 3: ['overcast', 'cloud'],
  45: ['fog', 'fog'], 48: ['freezing fog', 'fog'],
  51: ['light drizzle', 'rain'], 53: ['drizzle', 'rain'], 55: ['heavy drizzle', 'rain'], 56: ['freezing drizzle', 'rain'], 57: ['freezing drizzle', 'rain'],
  61: ['light rain', 'rain'], 63: ['rain', 'rain'], 65: ['heavy rain', 'rain'], 66: ['freezing rain', 'rain'], 67: ['freezing rain', 'rain'],
  71: ['light snow', 'snow'], 73: ['snow', 'snow'], 75: ['heavy snow', 'snow'], 77: ['snow grains', 'snow'],
  80: ['rain showers', 'rain'], 81: ['rain showers', 'rain'], 82: ['violent showers', 'rain'],
  85: ['snow showers', 'snow'], 86: ['heavy snow showers', 'snow'],
  95: ['thunderstorm', 'storm'], 96: ['thunderstorm & hail', 'storm'], 99: ['thunderstorm & hail', 'storm'],
};
export const WEATHER_ICON = { clear: '☀️', clearNight: '🌙', cloud: '☁️', fog: '🌫️', rain: '🌧️', snow: '❄️', storm: '⛈️' };

export function getWeather(lat, lng) {
  if (!isFinite(lat) || !isFinite(lng)) return Promise.resolve(null);
  const key = `wx:${lat.toFixed(1)},${lng.toFixed(1)}`;
  const hit = cacheGet(key);
  if (hit) return Promise.resolve(hit);
  return once(key, async () => {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}` +
        `&current=temperature_2m,weather_code,is_day,wind_speed_10m&timezone=auto`;
      const d = await getJSON(url).catch(() => getJSON(url)); // one retry
      const c = d.current || {};
      const [desc, kind] = WMO[c.weather_code] || ['fair weather', 'clear'];
      const wx = {
        temp: c.temperature_2m, code: c.weather_code, desc, kind, isDay: c.is_day === 1, wind: c.wind_speed_10m,
        utcOffset: d.utc_offset_seconds, tz: d.timezone, tzAbbr: d.timezone_abbreviation, fetchedAt: Date.now(),
      };
      cacheSet(key, wx, CONFIG.WEATHER_CACHE_MINUTES * MIN);
      return wx;
    } catch (e) { console.warn('Open-Meteo unavailable', e.message); return null; }
  });
}

/** Local time at a place. Uses Open-Meteo's offset, else a country timezone string like "UTC+05:30". */
export function localTime(wx, info, now = new Date()) {
  let offsetSec = wx && isFinite(wx.utcOffset) ? wx.utcOffset : null;
  let approx = false;
  if (offsetSec === null && info && info.timezone) {
    // IANA zone from the geocoder: let the browser work out the offset
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: info.timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now);
      const g = t => +parts.find(p => p.type === t).value;
      const asUTC = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
      offsetSec = Math.round((asUTC - Math.floor(now.getTime() / 60000) * 60000) / 1000);
    } catch { /* unknown zone */ }
  }
  if (offsetSec === null && info && isFinite(info.capLng)) { offsetSec = Math.round(info.capLng / 15) * 3600; approx = true; }
  if (offsetSec === null) return null;
  const d = new Date(now.getTime() + offsetSec * 1000); // read with getUTC*
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  const h12 = ((h + 11) % 12) + 1;
  return {
    hour: h, minute: m, offsetSec,
    date: d.toISOString().slice(0, 10),
    label: `${approx ? '≈' : ''}${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a.m.' : 'p.m.'}`, approx,
  };
}

// ── Wikipedia ────────────────────────────────────────────────
async function wikiOne(title) {
  const key = 'wk:' + title.toLowerCase();
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;
  return once(key, async () => {
    try {
      const d = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
        { headers: { 'Api-User-Agent': 'RadioPassport/1.0 (personal browser game)' } });
      const ok = d && d.extract && d.type !== 'disambiguation';
      const v = ok ? {
        title: d.title, extract: d.extract, thumb: d.thumbnail && d.thumbnail.source,
        url: d.content_urls && d.content_urls.desktop && d.content_urls.desktop.page,
      } : null;
      cacheSet(key, v, CONFIG.INFO_CACHE_DAYS * DAY);
      return v;
    } catch { return null; } // 404 or offline: don't cache, so it can recover
  });
}

/** Blurb about the station's city/state if known, else the country. */
export async function getWiki(place, countryName) {
  const tries = [];
  if (place && place.toLowerCase() !== countryName.toLowerCase()) tries.push(`${place}, ${countryName}`, place);
  tries.push(countryName);
  for (const t of tries) {
    const w = await wikiOne(t);
    if (w) return w;
  }
  return null;
}

// ── Artworks: Art Institute of Chicago, then The Met ─────────
// Search order: works made in the station's city → works whose place of origin is the country →
// a keyword search for the country → The Met (geographic location, then keyword).
// Which piece from the results a station gets is picked from its station ID: random-looking,
// but always the same piece for the same station. `why` records how it was found.
function seedPick(arr, seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return arr[Math.abs(h) % arr.length];
}
const plain = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const clip = (t, n) => t && t.length > n ? t.slice(0, n - 10).replace(/\s+\S*$/, '') + '…' : t;

const AIC_FIELDS = 'id,title,image_id,artist_title,artist_display,date_display,place_of_origin,medium_display,dimensions,credit_line,description,short_description,classification_title,department_title,style_title';

async function aicSearch(kind, term, page = 1) {
  const key = `aic2:${kind}:${term.toLowerCase()}${page > 1 ? ':' + page : ''}`;
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;
  const pd = { term: { is_public_domain: true } }, img = { exists: { field: 'image_id' } };
  const q = kind === 'keyword'
    ? { q: term, query: { bool: { must: [pd, img] } }, fields: AIC_FIELDS, limit: 40, page }
    : { query: { bool: { must: [{ match: { place_of_origin: term } }, pd, img] } }, fields: AIC_FIELDS, limit: 40, page };
  try {
    const d = await getJSON(`https://api.artic.edu/api/v1/artworks/search?params=${encodeURIComponent(JSON.stringify(q))}`);
    const iiif = (d.config && d.config.iiif_url) || 'https://www.artic.edu/iiif/2';
    const list = (d.data || []).filter(a => a.image_id).map(a => ({
      title: a.title, artist: a.artist_title || (a.artist_display || '').split('\n')[0],
      artistBio: (a.artist_display || '').replace(/\n/g, ' · '), date: a.date_display, origin: a.place_of_origin,
      medium: a.medium_display, dimensions: a.dimensions, credit: a.credit_line,
      department: a.department_title, classification: a.classification_title, style: a.style_title,
      description: clip(plain(a.description || a.short_description), 700),
      image: `${iiif}/${a.image_id}/full/600,/0/default.jpg`,
      link: `https://www.artic.edu/artworks/${a.id}`, source: 'Art Institute of Chicago',
    }));
    const v = { list, total: (d.pagination && d.pagination.total) || list.length };
    cacheSet(key, v, CONFIG.INFO_CACHE_DAYS * DAY);
    return v;
  } catch (e) { console.warn('AIC search failed', e.message); return null; } // not cached: may recover
}

async function metSearch(kind, country, seed, exclude = new Set()) {
  try {
    const key = `met2:${kind}:${country}`;
    let found = cacheGet(key);
    if (found === undefined) {
      // /v1/search was retired on 2026-10-01; /v1.1/search is paginated with offset & limit.
      const base = 'https://collectionapi.metmuseum.org/public/collection/v1.1/search?hasImages=true&isPublicDomain=true&limit=80&offset=0';
      const d = await getJSON(kind === 'geo' ? `${base}&geoLocation=${encodeURIComponent(country)}&q=${encodeURIComponent(country)}` : `${base}&q=${encodeURIComponent(country)}`);
      found = { ids: ((d && d.objectIDs) || []).slice(0, 80), total: (d && d.total) || 0 };
      cacheSet(key, found, CONFIG.INFO_CACHE_DAYS * DAY);
    }
    if (!found.ids.length) return null;
    const ids = found.ids.filter(id => !exclude.has(`met:${id}`));
    for (let i = 0; i < 4 && ids.length; i++) {
      const id = seedPick(ids, seed + ':' + i);
      const ok = 'meto2:' + id;
      let o = cacheGet(ok);
      if (o === undefined) {
        const d = await getJSON(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`);
        o = d && d.isPublicDomain && d.primaryImageSmall ? {
          title: d.title, artist: d.artistDisplayName || d.culture || '', artistBio: d.artistDisplayBio || '',
          date: d.objectDate, origin: [d.city, d.region, d.country].filter(Boolean).join(', ') || d.culture || '',
          medium: d.medium, dimensions: d.dimensions, credit: d.creditLine, department: d.department,
          classification: d.classification || d.objectName, style: d.period || d.dynasty || '',
          description: '', image: d.primaryImageSmall, link: d.objectURL, source: 'The Metropolitan Museum of Art',
        } : null;
        cacheSet(ok, o, CONFIG.INFO_CACHE_DAYS * DAY);
      }
      if (o && !exclude.has(o.link)) return { ...o, why: { kind: 'met-' + kind, place: country, total: found.total } };
    }
  } catch (e) { console.warn('Met search failed', e.message); }
  return null;
}

/** A public-domain artwork connected to the station's city or country, with a `why`.
 *  `exclude` holds links of artworks the player already has, so nobody gets the same piece twice;
 *  `pages` lets the gallery dig further into big collections (40 works per page). */
export async function getArtwork(countryName, seed, city = '', { exclude = new Set(), pages = 1 } = {}) {
  const tries = [];
  if (city && city.toLowerCase() !== countryName.toLowerCase()) tries.push(['city', city, 1]);
  for (let pg = 1; pg <= pages; pg++) tries.push(['origin', countryName, pg]);
  tries.push(['keyword', countryName, 1]);
  for (let i = 0; i < tries.length; i++) {
    const [kind, term, pg] = tries[i];
    const r = await aicSearch(kind, term, pg);
    if (r === null) break; // AIC unreachable: go to The Met
    const fresh = r.list.filter(a => !exclude.has(a.link));
    if (fresh.length) return { ...seedPick(fresh, seed), why: { kind, place: term, total: r.total } };
    if (kind === 'origin' && r.list.length < 40) while (tries[i + 1] && tries[i + 1][0] === 'origin') i++; // no more pages
  }
  const ex = new Set(exclude);
  for (const l of exclude) { const m = /metmuseum\.org\/art\/collection\/search\/(\d+)/.exec(l); if (m) ex.add('met:' + m[1]); }
  return (await metSearch('geo', countryName, seed, ex)) || (await metSearch('keyword', countryName, seed, ex)) || null;
}

// ── Nager.Date ───────────────────────────────────────────────
export function getHolidays(year, cc) {
  const key = `hol:${year}:${cc}`;
  const hit = cacheGet(key);
  if (hit !== undefined) return Promise.resolve(hit);
  return once(key, async () => {
    try {
      const d = await getJSON(`https://date.nager.at/api/v3/PublicHolidays/${year}/${cc}`);
      const list = Array.isArray(d) ? d.filter(h => !h.types || h.types.includes('Public')).map(h => ({ date: h.date, name: h.localName || h.name, en: h.name, global: h.global !== false })) : [];
      cacheSet(key, list, 7 * DAY);
      return list;
    } catch { cacheSet(key, [], 30 * MIN, false); return []; } // unsupported country → 404 → []
  });
}

/** Holiday object if `dateStr` (YYYY-MM-DD) is a nationwide public holiday in cc. */
export async function holidayOn(cc, dateStr) {
  const list = await getHolidays(dateStr.slice(0, 4), cc);
  return list.find(h => h.date === dateStr && h.global) || list.find(h => h.date === dateStr) || null;
}

/** Countries with a public holiday on dateStr, for the map. */
export function getHolidaysWorldwide(dateStr) {
  const key = 'holw:' + dateStr;
  const hit = cacheGet(key);
  if (hit !== undefined) return Promise.resolve(hit);
  return once(key, async () => {
    try {
      const d = await getJSON('https://date.nager.at/api/v3/NextPublicHolidaysWorldwide');
      const map = {};
      for (const h of d || []) if (h.date === dateStr && h.countryCode && !map[h.countryCode]) map[h.countryCode] = h.localName || h.name;
      cacheSet(key, map, 6 * HOUR);
      return map;
    } catch { return {}; }
  });
}
