// Persistent game state (localStorage) + JSON export / import.
import { CONFIG, REGIONS } from './config.js';

const KEY = 'radioPassport.v1';
const SAVE_VERSION = 1;
// Travel tickets are gone (fly as much as you like). Anyone who bought the Frequent Flyer Card gets
// back every mile they spent on it.
const FREQUENT_FLYER_COSTS = [300, 650, 1100, 1700, 2600];


function defaults() {
  return {
    version: SAVE_VERSION,
    createdAt: new Date().toISOString(),
    miles: 0,
    milesLifetime: 0,
    postcards: [],                 // every stamp ever (see makePostcard in main.js)
    completedSets: {},             // setId -> ISO date completed
    upgrades: { dial: 0, scanner: 0, ferry: 0, charm: 0 },
    regions: Object.keys(REGIONS).filter(r => REGIONS[r].start),
    cosmetics: { cover: 'navy', ink: 'red', ownedCovers: ['navy'], ownedInks: ['red'] },
    settings: { volume: 0.7, muted: false, explorer: false, units: 'F', installHintDismissed: false, theme: 'auto', syncHintDismissed: false, dialSide: 'right', tuneHintSeen: false, deskTourSeen: false, bgLockNews: false },
    dailyVisits: [],               // dates (YYYY-MM-DD) on which the featured country was stamped
    trip: null,                    // current trip (see main.js)
    favorites: { stations: [], art: [], places: [] }, // ♥ saved things (see main.js)
    songLog: [],                   // "What's this song?" moments
    gallery: [],                   // artworks earned by listening (see earnArt in main.js)
    listen: {},                    // cc -> seconds of live radio heard from that country
    listenArt: {},
    visits: {},                    // cc -> { last: ISO date, count } for every country you've flown to                 // cc -> artworks earned there by listening
    lastExport: null,              // ISO date of the last backup file
    stampsAtExport: 0,
    tripCount: 0,
    lastTripSummary: null,
  };
}

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    return migrate(JSON.parse(raw));
  } catch (e) {
    console.warn('Could not read save, starting fresh', e);
    return defaults();
  }
}

function migrate(s) {
  const d = defaults();
  if (s.upgrades && s.upgrades.tickets !== undefined) {
    const refund = FREQUENT_FLYER_COSTS.slice(0, s.upgrades.tickets).reduce((a, b) => a + b, 0);
    if (refund) { s.miles = (s.miles || 0) + refund; s.ticketRefund = refund; }
    delete s.upgrades.tickets;
  }
  if (s.trip) { delete s.trip.tickets; delete s.trip.ticketsMax; }
  if (!s.visits) { // older saves: rebuild from the stamps
    s.visits = {};
    for (const p of s.postcards || []) {
      const v = s.visits[p.cc] || (s.visits[p.cc] = { last: p.heardAt, count: 0 });
      v.count++; if (p.heardAt > v.last) v.last = p.heardAt;
    }
  }
  // shallow-fill any keys added in later versions
  for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
  for (const k of Object.keys(d.upgrades)) if (s.upgrades[k] === undefined) s.upgrades[k] = 0;
  for (const k of Object.keys(d.settings)) if (s.settings[k] === undefined) s.settings[k] = d.settings[k];
  for (const k of Object.keys(d.cosmetics)) if (s.cosmetics[k] === undefined) s.cosmetics[k] = d.cosmetics[k];
  for (const k of Object.keys(d.favorites)) if (!Array.isArray(s.favorites[k])) s.favorites[k] = [];
  s.version = SAVE_VERSION;
  return s;
}

export function getState() { return state; }

const saveListeners = [];
/** Called with the saved JSON after every save (used by the optional sync). */
export const onSave = fn => saveListeners.push(fn);
export function save() {
  let json;
  try { json = JSON.stringify(state); localStorage.setItem(KEY, json); }
  catch (e) { console.warn('Save failed (storage full?)', e); }
  if (json) for (const fn of saveListeners) fn(json);
}
/** Swap in a whole passport (from another device). */
export function replaceState(s) {
  state = migrate(JSON.parse(JSON.stringify(s)));
  save();
  return state;
}

export function exportPassport() {
  state.lastExport = new Date().toISOString();
  state.stampsAtExport = state.postcards.length;
  save();
  const blob = new Blob([JSON.stringify({ app: 'radio-passport', exportedAt: new Date().toISOString(), state }, null, 2)],
    { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `radio-passport-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Hand the passport file to the phone's share sheet (AirDrop, Messages, Mail, Files…), so it can go
 *  straight to another device. Falls back to a normal download where sharing files isn't supported. */
export async function sharePassport() {
  const name = `radio-passport-${new Date().toISOString().slice(0, 10)}.json`;
  const body = JSON.stringify({ app: 'radio-passport', exportedAt: new Date().toISOString(), state }, null, 2);
  let file = null;
  try { file = new File([body], name, { type: 'application/json' }); } catch { /* old browser */ }
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My Radio Passport' });
      state.lastExport = new Date().toISOString(); state.stampsAtExport = state.postcards.length; save();
      return 'shared';
    } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  exportPassport();
  return 'downloaded';
}

// ── replaced copies ──────────────────────────────────────────
// Whenever a whole passport is swapped out (sync picked the other copy, a file was imported, a
// reset), the old one is kept here for 30 days so it can be restored. Up to 3, newest first.
const KEEP_KEY = 'rp.replaced', KEEP_DAYS = 30, KEEP_MAX = 3;
const fresh = x => x && Date.now() - Date.parse(x.at) < KEEP_DAYS * 864e5;
export function listReplaced() {
  try { return (JSON.parse(localStorage.getItem(KEEP_KEY)) || []).filter(fresh); } catch { return []; }
}
const worthKeeping = s => s && ((s.postcards || []).length || s.milesLifetime || s.miles);
export function keepReplaced(s, why) {
  if (!worthKeeping(s)) return;
  const item = { at: new Date().toISOString(), why, state: JSON.parse(JSON.stringify(s)) };
  const tries = [[item, ...listReplaced()].slice(0, KEEP_MAX), [item]];  // if storage is full, keep just the newest
  for (const L of tries) { try { localStorage.setItem(KEEP_KEY, JSON.stringify(L)); return; } catch { /* next */ } }
}
export function dropReplaced(at) {
  try { localStorage.setItem(KEEP_KEY, JSON.stringify(listReplaced().filter(x => x.at !== at))); } catch { /* ignore */ }
}

export async function importPassport(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  const s = data && data.app === 'radio-passport' ? data.state : data;
  if (!s || !Array.isArray(s.postcards) || typeof s.miles !== 'number') throw new Error('This file does not look like a Radio Passport backup.');
  keepReplaced(state, 'Before importing a file');
  state = migrate(s);
  save();
  return state;
}

/** Ask the browser not to clear our storage when space runs low (and Safari's 7-day rule). */
export async function askPersistentStorage() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return null; }
}

export function resetPassport() {
  keepReplaced(state, 'Before the reset');
  state = defaults();
  save();
  return state;
}

// Derived helpers
export const stationsPerDial = () => CONFIG.BASE_STATIONS_PER_DIAL + state.upgrades.dial;
export const hasRegion = r => state.regions.includes(r);
