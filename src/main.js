// Radio Passport: game orchestration (screens, trips, stamping, miles, sets, shop, settings).
import { CONFIG, UPGRADES, REGIONS, REGION_UNLOCK_COSTS, COVERS, INKS } from './config.js';
import * as store from './store.js';
import * as api from './api.js';
import { audio } from './audio.js';
import { WorldMap, byCC, isNightAt } from './map.js';
import { Tuner, assignFrequencies } from './tuner.js';
import { SETS, setProgress, setsWanting, newlyCompleted, canonGenres, canonLanguages, GENRE_LABEL, cap } from './sets.js';
import { h, $, fmt, flag, toast, modal, confirmBox, todayStr, hashStr, temp, setTempUnit, icon } from './ui.js';
import { openAlbum, postcardCard, renderPostcardFull, heart, rarityWhy, artBlock } from './album.js';
import { COUNTRIES } from './worlddata.js';
import * as sync from './sync.js';

let S = store.getState();
const app = { map: null, tuner: null, holidaysToday: {}, replaying: null, tab: 'radio' };
window.radioPassport = app; // handy for debugging in the console
app.audio = audio;

// ── helpers ──────────────────────────────────────────────────
const regionCost = () => REGION_UNLOCK_COSTS[Math.min(REGION_UNLOCK_COSTS.length - 1, S.regions.length - 2)] || 3000;
const collectedSet = () => new Set(S.postcards.map(p => p.uuid));
function visitedCounts() { const m = {}; for (const p of S.postcards) m[p.cc] = (m[p.cc] || 0) + 1; return m; }
const stopsText = n => `${n} stop${n === 1 ? '' : 's'}`;
const bigTrip = t => t && t.legs.length >= CONFIG.SUGGEST_HOME_AFTER;
function noteVisit(cc) { const v = S.visits[cc] || (S.visits[cc] = { last: null, count: 0 }); v.last = new Date().toISOString(); v.count++; }
function sinceText(iso) {
  const days = Math.floor((Date.now() - new Date(iso)) / 864e5);
  return days < 1 ? 'today' : days < 2 ? 'yesterday' : days < 14 ? `${days} days ago` : days < 60 ? `${Math.round(days / 7)} weeks ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}
function addMiles(n) { S.miles += n; S.milesLifetime += n; if (S.trip) S.trip.miles += n; renderHeader(); }

function dailyCountry() {
  const d = todayStr();
  if (S.dailyPick && S.dailyPick.date === d) return S.dailyPick.cc;
  const pool = COUNTRIES.filter(c => S.regions.includes(c.region) && c.area > 2000).map(c => c.cc).sort();
  const cc = pool[hashStr('radio-passport:' + d) % pool.length];
  S.dailyPick = { date: d, cc }; store.save();
  return cc;
}

// ── theme ────────────────────────────────────────────────────
// Two looks: the dark receiver and the light air-mail. "auto" follows the device.
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
const themeNow = () => S.settings.theme === 'dark' || S.settings.theme === 'light' ? S.settings.theme : (darkMQ.matches ? 'dark' : 'light');
function applyTheme() {
  const t = themeNow();
  document.documentElement.dataset.theme = t;
  document.body.classList.toggle('dial-right', S.settings.dialSide !== 'left');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t === 'dark' ? '#15120d' : '#f3f1eb'; // same as the header, so the top edge is one clean colour
  if (app.themeBtn) { app.themeBtn.innerHTML = ''; app.themeBtn.append(icon(t === 'dark' ? 'sun' : 'moon')); app.themeBtn.title = t === 'dark' ? 'Light mode' : 'Dark mode'; }
}
darkMQ.addEventListener && darkMQ.addEventListener('change', applyTheme);
function toggleTheme() { S.settings.theme = themeNow() === 'dark' ? 'light' : 'dark'; store.save(); applyTheme(); }

// ── layout ───────────────────────────────────────────────────
// One console: the band across the top, the display, the map, the deck (knob and stamp) and the
// dial's presets. On phones it becomes tabs: Radio (upright band) and Map, with Passport and
// Duty Free as sheets.
const phoneMQ = matchMedia('(max-width: 899px)');
const isPhone = () => phoneMQ.matches;

function buildLayout() {
  setTempUnit(S.settings.units);
  const root = $('#app');
  root.innerHTML = '';
  app.milesEl = h('span.miles-val');
  app.ticketsEl = h('span.trip-stops');
  app.themeBtn = h('button.btn.icon.ghost', { on: { click: toggleTheme } });
  app.destHead = h('div.dest-head');
  const header = h('header.top',
    h('div.brand', h('span.brand-name', 'Radio Passport')),
    app.destHead,
    h('nav.menu',
      h('button.btn.ghost', { on: { click: () => openAlbum(app) } }, 'Passport'),
      h('button.btn.ghost', { on: { click: openShop } }, 'Duty Free'),
      h('button.btn.icon.ghost', { title: 'Settings & backup', 'aria-label': 'Settings & backup', on: { click: openSettings } }, icon('gear')),
      app.themeBtn),
    h('div.top-right',
      h('div.tickets-wrap', h('span.label', 'Trip'), app.ticketsEl),
      h('button.miles', { title: 'Miles: spend them in Duty Free', on: { click: () => openShop() } }, app.milesEl, h('span.miles-unit', 'mi')),
      h('button.btn.icon.ghost.phone-only', { title: 'Settings & backup', 'aria-label': 'Settings & backup', on: { click: openSettings } }, icon('gear'))));
  app.bandSlot = h('section.c-band');
  app.lcdSlot = h('div.lcd-slot');
  app.todaySlot = h('div.today-slot');
  app.mapPanel = h('section.c-map');
  app.deckSlot = h('div.deck-slot');
  app.info = h('div.info');
  app.presetSlot = h('section.c-presets');
  app.nowBar = buildNowBar();
  const tab = (id, label, ic, fn) => h('button.tab-btn', { 'data-tab': id, on: { click: fn || (() => setTab(id)) } }, icon(ic), h('span', label));
  app.tabs = h('nav.tabs',
    tab('radio', 'Radio', 'radio'), tab('map', 'Map', 'map'),
    tab('passport', 'Passport', 'passport', () => openAlbum(app)), tab('shop', 'Shop', 'shop', openShop));
  root.append(header, h('div.console', app.bandSlot, h('section.c-lcd', app.lcdSlot, app.todaySlot), app.mapPanel, h('aside.c-side', app.deckSlot, app.info), app.presetSlot), app.nowBar, app.tabs);
  applyTheme();
  buildMapPanel();
  renderHeader();
  setTab(S.trip && S.trip.current ? 'radio' : 'map');
  if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
  if (S.trip && S.trip.current) buildTuner(); else renderIdle();
}

function setTab(t) {
  app.tab = t;
  document.body.dataset.tab = t;
  for (const b of app.tabs.children) b.classList.toggle('on', b.dataset.tab === t);
  if (app.tuner) app.tuner.setActive(!isPhone() || t === 'radio');
  if (t === 'map' && app.map) requestAnimationFrame(() => app.map._scaleMarks());
  if (t === 'radio') tuneHint();
}

/** First time on a phone's radio tab: a note beside the upright band saying how to tune.
 *  Goes away for good at the first tap anywhere (dragging the band, Got it, or anything else). */
function tuneHint() {
  if (S.settings.tuneHintSeen || !isPhone() || !app.tuner || app.tab !== 'radio' || document.querySelector('.tune-hint')) return;
  const done = () => { S.settings.tuneHintSeen = true; store.save(); hint.remove(); document.removeEventListener('pointerdown', done, true); };
  const hint = h('div.tune-hint', { role: 'note' },
    h('b', 'Drag the band to tune'),
    h('p', 'Slide your thumb up or down the scale. Go slowly: the static thins and a whistle rises as you get close to a station. Once you\'re on one, the lock keeps filling even while you look at the map.'),
    h('button.btn.small-btn', 'Got it'));
  app.bandSlot.closest('.console').append(hint);
  setTimeout(() => document.addEventListener('pointerdown', done, true), 300); // not the tap that opened the tab
}
phoneMQ.addEventListener && phoneMQ.addEventListener('change', () => setTab(app.tab));

/** First landing on a computer: three short notes pointing at the band, the lock meter and the
 *  stamp button. Skippable, shown once. Players who already have stamps just hear the news about
 *  the lock filling in the background. */
function deskTour() {
  if (isPhone() || !app.tuner || S.settings.deskTourSeen || document.querySelector('.tour')) return;
  if (S.postcards.length) {
    S.settings.deskTourSeen = true; store.save();
    if (!S.settings.bgLockNews) { S.settings.bgLockNews = true; store.save(); setTimeout(() => toast('New: once you\'re on a station, the lock keeps filling while you look around the map or your passport.', { ms: 7000 }), 1500); }
    return;
  }
  const steps = [
    { el: '.c-band .band', title: 'Tune the band', text: 'Stations are hidden somewhere on this scale. Drag it, turn the knob, scroll, or use ← and →. Go slowly: the static thins and a whistle rises as you get close.' },
    { el: '.display .meters', title: 'Hold it to lock', text: `Stay on a station for ${CONFIG.LOCK_SECONDS} seconds of real listening and the lock fills. It keeps filling while you look around the map or your passport.` },
    { el: '.deck .stamp-btn', title: 'Stamp it', text: 'When the lock is full, stamp the station into your passport. Then fly anywhere you like: there\'s no limit.' },
  ];
  let i = 0;
  const box = h('div.tour', { role: 'dialog', 'aria-label': 'Quick tour' });
  const finish = () => { S.settings.deskTourSeen = true; S.settings.bgLockNews = true; store.save(); box.remove(); window.removeEventListener('resize', place); };
  const place = () => {
    const t = document.querySelector(steps[i].el); if (!t) return finish();
    const r = t.getBoundingClientRect(), w = Math.min(320, innerWidth - 24);
    const below = r.bottom + 14 + 170 < innerHeight;
    box.style.width = w + 'px';
    box.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + 'px';
    box.style.top = below ? (r.bottom + 12) + 'px' : '';
    box.style.bottom = below ? '' : (innerHeight - r.top + 12) + 'px';
    box.classList.toggle('above', !below);
    box.style.setProperty('--arrow', Math.max(16, Math.min(w - 16, r.left + r.width / 2 - parseFloat(box.style.left))) + 'px');
    document.querySelectorAll('.tour-target').forEach(e => e.classList.remove('tour-target'));
    t.classList.add('tour-target');
  };
  const show = () => {
    const s = steps[i], last = i === steps.length - 1;
    box.replaceChildren(h('div.tour-step', `${i + 1} of ${steps.length}`), h('b', s.title), h('p', s.text),
      h('div.tour-btns',
        last ? null : h('button.btn.ghost.small-btn', { on: { click: () => { document.querySelectorAll('.tour-target').forEach(e => e.classList.remove('tour-target')); finish(); } } }, 'Skip'),
        h('button.btn.primary.small-btn', { on: { click: () => { if (last) { document.querySelectorAll('.tour-target').forEach(e => e.classList.remove('tour-target')); finish(); } else { i++; show(); } } } }, last ? 'Got it' : 'Next')));
    place();
  };
  document.body.append(box);
  window.addEventListener('resize', place);
  show();
}

function renderHeader() {
  app.milesEl.textContent = fmt(S.miles);
  app.ticketsEl.textContent = S.trip ? `#${S.trip.number} · ${stopsText(S.trip.legs.length)}` : 'None yet';
  document.documentElement.style.setProperty('--cover', COVERS[S.cosmetics.cover].color);
  document.documentElement.style.setProperty('--cover-accent', COVERS[S.cosmetics.cover].accent);
  document.documentElement.style.setProperty('--ink', INKS[S.cosmetics.ink].color);
  renderDest();
}

/** Before there's a station to tune: an empty band, a standby display and an idle deck. */
function renderIdle() {
  const t = S.trip;
  const scale = h('div.scale.idle');
  for (let f = 88; f <= 108; f += 0.5) scale.append(h('div.tick' + (f % 2 === 0 ? '.major' : ''), { style: { '--p': ((f - 87.5) / 20.5 * 100) + '%' } }, f % 2 === 0 ? h('span', String(f)) : null));
  scale.append(h('div.band-msg', 'No signal · choose a destination'));
  app.bandSlot.replaceChildren(h('div.band', scale));
  const go = !t
    ? h('button.btn.primary', { on: { click: () => { audio.unlock(); startTrip(); setTab('map'); toast('Bon voyage! Pick a country on the map.'); } } }, 'Start a new trip')
    : h('button.btn.primary', { on: { click: () => { setTab('map'); toast('Pick a country on the map.'); } } }, 'Choose a destination');
  app.lcdSlot.replaceChildren(h('div.display.standby',
    h('div.disp-top', h('span.onair', h('span.lamp'), h('span.lamp-text', 'Standby')), h('span.found-count', t ? `Trip ${t.number}` : '')),
    h('div.freq', h('span.freq-num', '– –.–'), h('span.freq-unit', 'MHz')),
    h('div.disp-name', t ? 'Ready for take-off' : 'Welcome aboard'),
    h('div.disp-meta', t ? `${stopsText(t.legs.length)} so far. Fly anywhere, then tune the band to find live stations.` : 'Fly to a country, tune in, and stamp what you hear. Go as far as you like.'),
    h('div.standby-go', go)));
  app.deckSlot.replaceChildren(h('div.deck.idle', h('div.knob-wrap', h('div.knob', h('div.knob-grip'), h('div.knob-dot')), h('div.knob-label', 'Tuning')),
    h('button.btn.stamp-btn', { disabled: true }, h('span.stamp-label', 'Stamp'), h('span.stamp-sub'))));
  app.presetSlot.replaceChildren(h('div.presets', h('div.presets-head', h('span', 'On this dial'), h('span', '')),
    h('div.preset-list', Array.from({ length: store.stationsPerDial() }, () => h('button.preset.unfound', { disabled: true }, h('span.p-freq', '— —'), h('span.p-name', 'Empty'), h('span.p-state', ''))))));
  renderInfo();
}

// ── locking while you look around ────────────────────────────
// The lock keeps filling while the station plays and you browse the map or the passport. Show it:
// a bar under the Radio tab on phones, a chip in the now-playing bar, and a note when it's ready.
let lockPrev = '';
function lockAway(st) {
  const cur = S.trip && S.trip.current;
  let state = 'none', sec = 0;
  if (st && cur && !cur.stamped.includes(st.uuid)) {
    sec = cur.lock[st.uuid] || 0;
    state = sec >= CONFIG.LOCK_SECONDS ? 'ready' : sec > 0 ? 'locking' : 'none';
  }
  const key = st ? st.uuid + ':' + state : '';
  const tab = app.tabs && app.tabs.querySelector('[data-tab=radio]');
  document.body.classList.toggle('lock-away', state !== 'none');
  if (tab) { tab.dataset.lock = state; tab.style.setProperty('--lock', Math.min(1, sec / CONFIG.LOCK_SECONDS)); }
  if (app.lockChip) {
    app.lockChip.classList.toggle('hidden', state === 'none');
    app.lockChip.classList.toggle('ready', state === 'ready');
    app.lockChip.textContent = state === 'ready' ? (isPhone() ? 'Ready to stamp' : 'Locked · ready to stamp') : isPhone() ? `Lock ${Math.floor(sec)}/${CONFIG.LOCK_SECONDS}s` : `Locking ${Math.floor(sec)} / ${CONFIG.LOCK_SECONDS} s`;
  }
  if (key === lockPrev) return;
  const away = isPhone() ? app.tab !== 'radio' : !!document.querySelector('.modal-back');
  if (state === 'ready' && st && lockPrev === st.uuid + ':locking' && away) {
    const hidden = cur.mystery && !cur.revealed;
    toast(`${hidden ? 'The mystery station' : st.name} is locked in. Stamp it when you're back at the radio.`, { ms: 5000 });
  }
  lockPrev = key;
}

// ── now playing bar ──────────────────────────────────────────
function buildNowBar() {
  const name = h('div.np-name', 'Nothing playing');
  const sub = h('div.np-sub', 'Pick a country on the map to start');
  const flagBox = h('div.np-flag');
  const lamp = h('div.lamp');
  const vol = h('input.np-vol', { type: 'range', min: 0, max: 1, step: 0.01, value: S.settings.volume, 'aria-label': 'Volume' });
  const mute = h('button.btn.ghost.icon', { title: 'Mute (M)', 'aria-label': 'Mute' }, icon(S.settings.muted ? 'mute' : 'speaker'));
  const stop = h('button.btn.ghost.icon.np-stop.hidden', { title: 'Stop replay', 'aria-label': 'Stop replay' }, icon('stop'));
  audio.setVolume(S.settings.volume); audio.setMuted(S.settings.muted);
  vol.addEventListener('input', () => { audio.unlock(); audio.setVolume(+vol.value); S.settings.volume = +vol.value; if (S.settings.muted && +vol.value > 0) toggleMute(false); store.save(); });
  const toggleMute = (v = !S.settings.muted) => { S.settings.muted = v; audio.setMuted(v); mute.replaceChildren(icon(v ? 'mute' : 'speaker')); store.save(); };
  mute.addEventListener('click', () => { audio.unlock(); toggleMute(); });
  window.addEventListener('keydown', e => { if ((e.key === 'm' || e.key === 'M') && !e.target.closest('input,textarea')) toggleMute(); });
  stop.addEventListener('click', () => stopReplay());
  audio.on(ev => {
    const st = ev.station || audio.station;
    const hideName = app.tuner && S.trip && S.trip.current && S.trip.current.mystery && !S.trip.current.revealed && st && !app.replaying;
    lamp.className = 'lamp ' + ev.status;
    flagBox.innerHTML = '';
    if (st && !hideName) flagBox.append(flag(st.cc, 28));
    const label = { connecting: 'tuning in…', live: 'on air', buffering: 'buffering…', dead: 'dead signal', lost: 'signal lost', blocked: 'click to allow audio', paused: 'paused', idle: '', static: 'static' }[ev.status] || '';
    lockScreen(st, hideName, ev.status);
    if (st) {
      name.textContent = hideName ? 'Mystery station' : st.name;
      sub.textContent = [hideName ? null : (st.state || (byCC[st.cc] || {}).name), label].filter(Boolean).join(' · ');
    } else { name.textContent = app.tuner ? 'Static' : 'Nothing playing'; sub.textContent = app.tuner ? 'Between stations' : ''; }
    stop.classList.toggle('hidden', !app.replaying);
    document.body.classList.toggle('replaying', !!app.replaying);
    if (app.replaying && (ev.status === 'dead' || ev.status === 'lost')) {
      toast(`${app.replaying.name} is off the air right now. Try again later.`);
      setTimeout(() => { if (app.replaying) stopReplay(); }, 1200);
    }
  });
  const sources = h('button.linkish.np-sources', { on: { click: openCredits } }, 'Sources');
  app.lockChip = h('span.np-lock.hidden');
  return h('footer.nowbar', { on: { click: e => { if (isPhone() && app.tab !== 'radio' && !e.target.closest('button,input')) setTab('radio'); } } }, lamp, flagBox, h('div.np-text', name, sub), app.lockChip, h('div.np-controls', stop, mute, vol, sources));
}
function openCredits() {
  const a = (href, t) => h('a', { href, target: '_blank', rel: 'noopener' }, t);
  modal([h('h2', 'Sources'),
    h('p', 'Live radio from ', a('https://www.radio-browser.info', 'Radio Browser'), ', a community-run directory. Every station is a real live stream.'),
    h('p', 'Places from ', a('https://www.wikipedia.org', 'Wikipedia'), '. Art from the ', a('https://www.artic.edu', 'Art Institute of Chicago'), ' and ', a('https://www.metmuseum.org', 'The Met'), '. Weather and geocoding by ', a('https://open-meteo.com', 'Open-Meteo'), '. Holidays by ', a('https://date.nager.at', 'Nager.Date'), '.'),
    h('p', 'Country facts from ', a('https://github.com/mledoze/countries', 'world-countries'), ' (the open dataset behind REST Countries). Map: Natural Earth.')], { cls: 'small' });
}

// ── lock screen & headphone controls ─────────────────────────
// What's playing shows on the lock screen / Control Center, with play-pause and skip (to the
// previous / next station you've found on this dial).
const MS = 'mediaSession' in navigator ? navigator.mediaSession : null;
let lockKey = '';
function lockScreen(st, hidden, status) {
  if (!MS) return;
  const playing = status === 'live' || status === 'buffering' || status === 'connecting';
  try { MS.playbackState = playing ? 'playing' : status === 'paused' ? 'paused' : 'none'; } catch { /* ignore */ }
  const c = st && byCC[st.cc];
  const title = !st ? 'Radio Passport' : hidden ? 'Mystery station' : st.name;
  const artist = !st ? '' : hidden ? 'Somewhere in the world' : [st.state, c && c.name].filter(Boolean).join(', ');
  const key = title + '|' + artist;
  if (key === lockKey || typeof MediaMetadata === 'undefined') return;
  lockKey = key;
  const art = new URL('icons/icon-512.png', location.href).href;
  MS.metadata = new MediaMetadata({ title, artist, album: 'Radio Passport', artwork: [{ src: art, sizes: '512x512', type: 'image/png' }] });
}
if (MS) {
  const set = (a, fn) => { try { MS.setActionHandler(a, fn); } catch { /* not supported here */ } };
  set('play', () => { if (!audio.resume() && app.tuner) app.tuner.resume(); });
  set('pause', () => audio.pause());
  set('stop', () => audio.pause());
  set('nexttrack', () => { if (app.tuner && !app.replaying) app.tuner.seek(1); });
  set('previoustrack', () => { if (app.tuner && !app.replaying) app.tuner.seek(-1); });
}

/** Replay a stamped station from the album. */
export function replayPostcard(p) {
  audio.unlock();
  if (app.tuner) app.tuner.suspend();
  app.replaying = p;
  const st = { uuid: p.uuid, name: p.name, url: p.url, cc: p.cc, state: p.state };
  audio.setStatic(0.5);
  audio.tune(st, { liveStatic: 0 });
}
function stopReplay() {
  app.replaying = null;
  audio.stopStream();
  audio.setStatic(0);
  audio.status = 'idle'; audio._emit({});
  if (app.tuner && (!isPhone() || app.tab === 'radio')) app.tuner.resume();
}
app.replay = replayPostcard;

// ── sharing a station ────────────────────────────────────────
// A link to the game that opens on one live station: a postcard from a friend, and the way in.
const shareUrl = uuid => `${location.origin}${location.pathname}?s=${uuid}`;
async function shareStation(st) {
  const c = byCC[st.cc] || {};
  const where = [st.state, c.name].filter(Boolean).join(', ');
  const url = shareUrl(st.uuid);
  const text = `${st.name}, live from ${where || 'somewhere far away'}. Tune in on Radio Passport:`;
  if (navigator.share) {
    try { await navigator.share({ title: st.name, text, url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Link copied. Send it to a friend.'); return; }
  catch { /* no clipboard: show the link to copy by hand */ }
  const input = h('input.text-input', { value: url, readonly: true, on: { focus: e => e.target.select() } });
  modal([h('h2', 'Share this station'), h('p.dim.small', 'Copy this link and send it to a friend.'), input], { cls: 'small' });
  setTimeout(() => input.focus(), 50);
}
app.shareStation = shareStation;

/** Opened from a shared link: show the friend's station, ready to play. */
async function sharedLanding(uuid) {
  const box = h('div.shared', h('p.dim', 'Tuning in to your friend\'s station…'));
  const m = modal(box, { cls: 'small shared-modal' });
  const st = await api.getStationByUuid(uuid).catch(() => null);
  const c = st && byCC[st.cc];
  if (!st || !c) {
    box.replaceChildren(h('h2', 'That station has gone quiet'),
      h('p', 'The station from this link isn\'t in the radio directory any more. Stations come and go. Plenty more are on the air.'),
      h('div.row.end', h('button.btn.primary', { on: { click: () => { m.close(); welcome(); } } }, S.postcards.length ? 'Back to my passport' : 'Start your own passport')));
    return;
  }
  const where = [st.state, c.name].filter(Boolean).join(', ');
  const art = h('div.shared-art', artBlock({ cc: st.cc, country: c.name }));
  api.getArtwork(c.name, st.uuid, st.state).then(a => { if (a && a.image) art.replaceChildren(artBlock({ cc: st.cc, country: c.name, art: a })); }).catch(() => {});
  const play = h('button.btn.primary', { on: { click: () => {
    if (app.replaying && app.replaying.uuid === st.uuid) { stopReplay(); play.textContent = '▶ Play live'; return; }
    replayPostcard(st); play.textContent = '■ Stop';
  } } }, '▶ Play live');
  const locked = !S.regions.includes(c.region);
  const go = h('button.btn', { on: { click: () => { audio.unlock(); if (app.replaying) stopReplay(); m.close(); flyTo(st.cc); } } }, S.postcards.length || S.trip ? `Fly to ${c.name}` : 'Start your own passport');
  box.replaceChildren(
    h('div.shared-label', 'A postcard from a friend'),
    art,
    h('div.fly-head', flag(st.cc, 44, c.flag), h('div', h('h2', st.name), h('div.dim', where))),
    h('p.dim.small', `Live radio, right now, from ${c.name}. ${locked ? 'A friend\'s invitation gets you there even before that region is on your route map. ' : ''}Fly there to tune the dial, find more stations and stamp them into a passport of your own.`),
    h('div.shared-actions', play, go, heart('stations', () => stationFav(st))));
}

// iPhone and iPad start sound only from a complete tap (finger down and up), not from the press
// that begins a drag. Wake the audio on every tap until it's running, so static is there from
// the first turn of the dial instead of appearing with the first station.
const wakeAudio = () => {
  audio.unlock();
  if (audio.ctx && audio.ctx.state === 'running') for (const ev of ['touchend', 'click', 'keydown']) document.removeEventListener(ev, wakeAudio, true);
};
for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, wakeAudio, true);

// ── art earned by listening ──────────────────────────────────
// Every CONFIG.ART_EVERY_MIN minutes of live radio from one country earns another artwork from there.
const ownedArt = () => new Set([...S.postcards, ...(S.gallery || [])].map(x => x.art && x.art.link).filter(Boolean));

// Keep every owned artwork's picture stored for offline use (sw.js does the fetching). Sent after
// saves, only when the list of pictures changed.
let artListSent = '', artTimer = null;
function cacheArt() {
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!sw) return;
  const urls = [...new Set([...S.postcards, ...(S.gallery || []), ...S.favorites.art].map(x => x.art && x.art.image).filter(Boolean))];
  const key = urls.join('|');
  if (key === artListSent) return;
  artListSent = key;
  sw.postMessage({ type: 'cache-art', urls });
}
store.onSave(() => { clearTimeout(artTimer); artTimer = setTimeout(cacheArt, 4000); });
if (navigator.serviceWorker) {
  navigator.serviceWorker.ready.then(() => setTimeout(cacheArt, 3000)).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { artListSent = ''; setTimeout(cacheArt, 1000); });
}
let lastTick = Date.now(), lastListenSave = 0, earning = false;
const artRetry = {};
setInterval(() => {
  const now = Date.now(), dt = Math.min(60, (now - lastTick) / 1000); lastTick = now;
  const st = audio.station;
  if (audio.status !== 'live' || !st || !byCC[st.cc]) return;
  const cc = st.cc;
  S.listen[cc] = (S.listen[cc] || 0) + dt;
  const cur = S.trip && S.trip.current;
  const mystery = !app.replaying && cur && cur.mystery && !cur.revealed; // would give the country away
  const due = ((S.listenArt[cc] || 0) + 1) * CONFIG.ART_EVERY_MIN * 60;
  if (S.listen[cc] >= due && !mystery && !earning && !(artRetry[cc] > now)) earnArt(cc, st);
  if (now - lastListenSave > 30e3) { lastListenSave = now; store.save(); }
}, 5000);
async function earnArt(cc, st) {
  earning = true;
  try {
    const info = await api.getCountryInfo(cc), country = info.name || byCC[cc].name;
    const n = (S.listenArt[cc] || 0) + 1;
    const art = await withTimeout(api.getArtwork(country, `${cc}:listen:${n}`, '', { exclude: ownedArt(), pages: 3 }), 15000);
    if (!art) { artRetry[cc] = Date.now() + 10 * 60e3; return; } // offline, or no new pieces left: try again later
    S.gallery.push({ id: 'g' + Date.now().toString(36), cc, country, art, at: new Date().toISOString(), station: st.name, minutes: Math.round(S.listen[cc] / 60), listened: true });
    S.listenArt[cc] = n;
    store.save();
    toast(`New artwork for your gallery: “${art.title || 'Untitled'}” from ${country}`, { ms: 5000 });
  } catch { artRetry[cc] = Date.now() + 10 * 60e3; }
  finally { earning = false; }
}
app.showPlace = cc => { showMap(); app.map.focusCountry(cc); setTimeout(() => onMapPick(cc), 650); };
app.showMap = () => showMap();
// Closing the passport / postcard after a replay hands the radio back to the station on your dial.
document.addEventListener('rp:modals-closed', () => { if (app.replaying && app.tuner) stopReplay(); });

// ── favorites ───────────────────────────────────────────────
// kinds: stations {id: uuid, name, url, cc, state, homepage}, art {id: postcard id, art, cc, country, station},
//        places {id: cc, name}
app.fav = {
  has: (kind, id) => S.favorites[kind].some(x => x.id === id),
  toggle(kind, item) {
    const L = S.favorites[kind], i = L.findIndex(x => x.id === item.id);
    if (i >= 0) L.splice(i, 1); else L.unshift({ ...item, savedAt: new Date().toISOString() });
    store.save();
    toast(i >= 0 ? `Removed from favorites` : `Saved to favorites: ${item.name || (item.art && item.art.title) || ''}`, { ms: 2200 });
    if (kind === 'places') { renderInfo(); renderDest(); }
    return i < 0;
  },
};
const stationFav = st => ({ id: st.uuid, name: st.name, url: st.url, cc: st.cc, state: st.state, homepage: st.homepage || '' });

// ── song log ─────────────────────────────────────────────────
// There's no free, key-less song recognition service, and browsers can't read the audio of other
// sites' streams, so this logs the moment and points to the places most likely to name the song.
function songMoment(st) {
  const cur = S.trip && S.trip.current;
  const hidden = cur && cur.mystery && !cur.revealed;
  const lt = app.place && !hidden ? api.localTime(app.place.wx, app.place.info) : null;
  const entry = { id: 's' + Date.now().toString(36), at: new Date().toISOString(), localLabel: lt ? lt.label : null,
    uuid: st.uuid, name: st.name, url: st.url, cc: st.cc, state: st.state, homepage: st.homepage || '', note: '' };
  S.songLog.unshift(entry); store.save();
  openSongEntry(entry, { fresh: true, hidden });
}
export function openSongEntry(e, { fresh = false, hidden = false } = {}) {
  const when = new Date(e.at);
  const day = when.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const time = when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const q = encodeURIComponent(`"${e.name}" playlist ${when.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`);
  const note = h('textarea.song-note', { rows: 2, placeholder: 'Notes: a lyric you caught, the mood, the language…' });
  note.value = e.note || '';
  note.addEventListener('input', () => { e.note = note.value; store.save(); });
  modal([
    h('h2', 'What\'s this song?'),
    fresh ? h('p', hidden ? 'Saved to the Song log in your passport (the station name will show once you\'ve revealed the country).' : 'Saved to the Song log in your passport, with the exact time you heard it.') : null,
    h('div.song-card', h('b', hidden ? 'Mystery station' : e.name), h('div.dim', `${day} · ${time} your time${e.localLabel ? ` · ${e.localLabel} there` : ''}`)),
    h('p.dim.small', 'Radio Passport can\'t identify songs itself: there\'s no free song-recognition service it could use without an account key, and browsers don\'t let a page read the audio of other sites\' streams. These are the best ways to find it:'),
    h('ol.song-tips',
      h('li', h('b', 'Right now: '), 'hold your phone up to the speakers with Shazam or SoundHound (or ask your phone\'s assistant “what song is this?”).'),
      !hidden && e.homepage ? h('li', h('a', { href: e.homepage, target: '_blank', rel: 'noopener' }, 'Open the station\'s website'), ': many show “now playing” or a playlist history.') : null,
      !hidden ? h('li', h('a', { href: `https://www.google.com/search?q=${q}`, target: '_blank', rel: 'noopener' }, 'Search for the station\'s playlist for that day'), '. Some stations publish what they played, hour by hour.') : null),
    note,
    h('div.row.end', h('button.btn', { on: { click: e2 => e2.target.closest('.modal').querySelector('.modal-x').click() } }, 'Done')),
  ], { cls: 'small song-modal' });
}
app.openSongEntry = openSongEntry;

// ── map panel ────────────────────────────────────────────────
function buildMapPanel() {
  const mapBox = h('div.map-box');
  app.guessBanner = h('div.guess-banner.hidden');
  app.destBox = h('div.dest');
  const zoomBtns = h('div.map-zoom',
    h('button.btn.icon', { title: 'Zoom in', 'aria-label': 'Zoom in', on: { click: () => app.map.zoomBy(0.6) } }, icon('plus')),
    h('button.btn.icon', { title: 'Zoom out', 'aria-label': 'Zoom out', on: { click: () => app.map.zoomBy(1.6) } }, icon('minus')),
    h('button.btn.icon', { title: 'Whole world', 'aria-label': 'Whole world', on: { click: () => app.map.zoomToRegion(null) } }, icon('globe')));
  app.regionBar = h('div.region-bar');
  mapBox.append(app.guessBanner, app.destBox, zoomBtns, h('div.map-legend', h('span.lg.lg-visited', 'Visited'), h('span.lg.lg-current', 'You are here'), h('span.lg.lg-locked', 'Locked')));
  app.mapPanel.append(h('div.map-tools', buildSearch(), app.regionBar), mapBox);
  app.map = new WorldMap(mapBox, { onPick: onMapPick, onHover: mapTipInfo });
  renderMap();
  app.map.zoomToRegion('europe');
  setInterval(() => renderMap(), 60e3); // night shading drifts
  api.getHolidaysWorldwide(todayStr()).then(m => { app.holidaysToday = m || {}; renderMap(); renderInfo(); });
}

/** Find a country by typing: the surest way to reach the tiny ones. */
function buildSearch() {
  const input = h('input.search-input', { type: 'search', placeholder: 'Find a country', 'aria-label': 'Find a country', autocomplete: 'off', spellcheck: false });
  const list = h('div.search-list.hidden', { role: 'listbox' });
  let hits = [], sel = 0;
  const norm = x => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const go = c => { input.value = ''; list.classList.add('hidden'); input.blur(); showMap(); app.map.focusCountry(c.cc); setTimeout(() => onMapPick(c.cc), 700); };
  const draw = () => {
    list.innerHTML = '';
    hits.forEach((c, i) => list.append(h('button.search-hit' + (i === sel ? '.on' : ''), { role: 'option', on: { pointerdown: e => e.preventDefault(), click: () => go(c) } },
      flag(c.cc, 20, c.flag), h('span', c.name), h('span.dim', S.regions.includes(c.region) ? (c.capital || '') : 'Locked'))));
    list.classList.toggle('hidden', !hits.length);
  };
  input.addEventListener('input', () => {
    const q = norm(input.value.trim()); sel = 0;
    if (!q) { hits = []; return draw(); }
    const score = c => { const n = norm(c.name); return n.startsWith(q) ? 0 : n.includes(' ' + q) ? 1 : n.includes(q) ? 2 : c.capital && norm(c.capital).startsWith(q) ? 3 : 9; };
    hits = COUNTRIES.map(c => [score(c), c]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, 7).map(x => x[1]);
    draw();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length); draw(); }
    else if (e.key === 'Enter' && hits[sel]) go(hits[sel]);
    else if (e.key === 'Escape') { input.value = ''; hits = []; draw(); input.blur(); }
  });
  input.addEventListener('blur', () => setTimeout(() => list.classList.add('hidden'), 150));
  return h('div.search', icon('search'), input, list);
}

function renderMap(extra = {}) {
  if (!app.map) return;
  app.map.update({
    regions: S.regions, visited: visitedCounts(), featured: dailyCountry(), holidays: app.holidaysToday,
    night: S.upgrades.ferry > 0, wanted: app.showWanted ? wantedSet() : null, current: S.trip && S.trip.current && (!S.trip.current.mystery || S.trip.current.revealed) ? S.trip.current.cc : null,
    ...extra,
  });
  app.regionBar.innerHTML = '';
  app.regionBar.append(h('button.region-chip.sets-chip' + (app.showWanted ? '.on' : ''), { 'aria-pressed': String(!!app.showWanted), title: 'Light up countries your unfinished sets still want', on: { click: toggleWanted } }, 'Sets'));
  for (const [id, r] of Object.entries(REGIONS)) {
    const open = S.regions.includes(id);
    app.regionBar.append(h('button.region-chip' + (open ? '' : '.locked'), { on: { click: () => app.map.zoomToRegion(id) }, title: open ? r.name : `${r.name}: locked. Unlock in Duty Free` }, r.name));
  }
}

/** Countries that particular unfinished sets still want (named lists, island nations). */
function wantedSet() {
  const want = setsWanting(S.postcards, { spotOnly: true });
  return new Set(COUNTRIES.filter(c => S.regions.includes(c.region) && want(c.cc, c.region).length).map(c => c.cc));
}
function toggleWanted() {
  app.showWanted = !app.showWanted;
  renderMap();
  if (app.showWanted) {
    const n = app.map.opts.wanted.size;
    toast(n ? `${n} ${n === 1 ? 'country' : 'countries'} on your open routes are wanted by your sets.` : 'None of your open sets need a particular country right now.', { ms: 4000 });
  }
}

function mapTipInfo(cc) {
  const c = byCC[cc]; if (!c) return null;
  const lines = [];
  const n = visitedCounts()[cc];
  if (!S.regions.includes(c.region)) lines.push(h('div.tip-line.lock', `${REGIONS[c.region].name} is locked`));
  if (dailyCountry() === cc) lines.push(h('div.tip-line.gold', `★ Featured today (+${CONFIG.BONUS_DAILY_COUNTRY} mi)`));
  if (app.holidaysToday[cc]) lines.push(h('div.tip-line', `Holiday today: ${app.holidaysToday[cc]}`));
  if (S.upgrades.ferry && isNightAt(c.lat, c.lng)) lines.push(h('div.tip-line', 'Night there now'));
  lines.push(h('div.tip-line.dim', n ? `${n} stamp${n > 1 ? 's' : ''} collected` : 'Not visited yet'));
  return h('div', lines);
}

/** Where you are: over the map on big screens, in the header on phones. */
function renderDest() {
  if (!app.destBox) return;
  const t = S.trip, cur = t && t.current;
  const hidden = cur && cur.mystery && !cur.revealed;
  const p = app.place || {};
  let label, name, sub, extra = [];
  if (!cur) {
    label = t ? `Trip ${t.number}` : 'No trip';
    name = t ? 'Where to?' : 'Radio Passport';
    sub = t ? `${stopsText(t.legs.length)} so far · pick a country` : 'Tune in · travel · collect';
  } else if (hidden) {
    label = 'Mystery flight'; name = 'Somewhere…';
    const left = 3 - cur.guesses.length;
    sub = `Listen closely${left > 0 ? ` · ${left} bonus guess${left > 1 ? 'es' : ''}` : ''}`;
    extra.push(h('button.btn.small', { on: { click: startGuess } }, 'Guess the country'));
  } else {
    const c = byCC[cur.cc], info = p.info && S.trip.current === cur ? p.info : null;
    const lt = info ? api.localTime(p.wx, info) : null;
    label = 'Destination'; name = c.name;
    sub = [lt ? `${lt.label} local` : null, p.wx ? `${temp(p.wx.temp)} ${p.wx.desc.toLowerCase()}` : null, info && info.capital ? `Capital ${info.capital}` : null].filter(Boolean).join(' · ');
    if (dailyCountry() === cur.cc && !S.dailyVisits.includes(todayStr())) extra.push(h('span.badge.gold', `★ Featured · +${CONFIG.BONUS_DAILY_COUNTRY} mi`));
    if (p.holiday) extra.push(h('span.badge', `Holiday: ${p.holiday.name}`));
    if (cur.guessedRight) extra.push(h('span.badge.gold', 'Guessed it'));
  }
  const heartBtn = cur && !hidden ? heart('places', () => ({ id: cur.cc, name: byCC[cur.cc].name })) : null;
  app.destBox.replaceChildren(...[h('div.dest-label', label), h('div.dest-name', name, heartBtn), h('div.dest-sub', sub), extra.length ? h('div.badges', extra) : null].filter(Boolean));
  const phoneSub = cur ? [sub, `Stop ${t.legs.length}`].filter(Boolean).join(' · ') : sub;
  app.destHead.replaceChildren(h('div.dh-name', name), h('div.dh-sub', phoneSub));
}

/** Trip, today and passport: under the deck on big screens, under the map on phones. */
function renderInfo() {
  const s = app.info; if (!s) return; s.innerHTML = '';
  const t = S.trip;
  const trip = h('div.block.trip-block');
  if (!t) {
    trip.append(h('div.block-head', 'Next trip'),
      h('p', 'Fly anywhere, as often as you like, then tune the band to find live broadcasts. Head home whenever you want to see the trip together.'),
      h('button.btn.primary.wide', { on: { click: () => { audio.unlock(); startTrip(); toast('Bon voyage! Pick a country on the map.'); if (isPhone()) setTab('map'); } } }, 'Start a new trip'));
  } else {
    const cur = t.current;
    trip.append(h('div.block-head', `Trip ${t.number}`, h('span', stopsText(t.legs.length))),
      h('div.stats3', h('div', h('b', t.stamps.length), h('span', 'stamps')), h('div', h('b', t.legs.length), h('span', 'flights')), h('div', h('b', fmt(t.miles)), h('span', 'miles'))));
    if (cur && isPhone()) trip.append(h('button.btn.wide', { on: { click: () => setTab('radio') } }, cur.mystery && !cur.revealed ? 'Back to the mystery dial' : `Back to the radio in ${byCC[cur.cc].name}`));
    if (bigTrip(t)) trip.append(h('p.dim.small.suggest-home', `That's quite a journey. Head home whenever you like to see the whole trip together, or keep going: there's no limit.`));
    else trip.append(h('p.dim.small', cur ? 'Pick another country on the map to fly onward.' : 'Pick any unlocked country on the map.'));
    if (S.settings.explorer) trip.append(h('button.btn.wide', { on: { click: mysteryFlight } }, 'Mystery flight'));
    trip.append(h('button.btn.wide' + (bigTrip(t) ? '' : '.ghost'), { on: { click: endTripPrompt } }, 'Head home & end trip'));
  }
  s.append(trip);

  const today = todayBlock();
  today.classList.add('today-phone');
  s.append(today);
  if (app.todaySlot) app.todaySlot.replaceChildren(todayBlock());

  const done = Object.keys(S.completedSets).length;
  const countries = new Set(S.postcards.map(p => p.cc)).size;
  s.append(h('div.block', h('div.block-head', 'Passport'),
    h('div.stats3', h('div', h('b', S.postcards.length), h('span', 'stamps')), h('div', h('b', countries), h('span', 'countries')), h('div', h('b', `${done}/${SETS.length}`), h('span', 'sets'))),
    h('button.btn.ghost.wide', { on: { click: () => openAlbum(app) } }, 'Open passport')));
  // one quiet offer to sign in, once there's a passport worth keeping; dismissed means gone for good
  if (sync.enabled() && !sync.signedIn() && S.postcards.length >= 5 && !S.settings.syncHintDismissed) {
    s.append(h('div.block.install-card.sync-card',
      h('button.modal-x', { title: 'No thanks', 'aria-label': 'No thanks', on: { click: () => { S.settings.syncHintDismissed = true; store.save(); renderInfo(); } } }, '✕'),
      h('div.block-head', 'Play on more than one device?'),
      h('p.dim.small', 'Optional: sign in with your email to keep this passport in step on your phone and computer. Everything works the same without it.'),
      h('button.btn.wide', { on: { click: () => openSettings('sync') } }, 'Set up sync')));
  }
  const how = installMode();
  if (S.postcards.length && !S.settings.installHintDismissed && (how === 'prompt' || how === 'ios')) {
    s.append(h('div.block.install-card',
      h('button.modal-x', { title: 'Not now', 'aria-label': 'Not now', on: { click: () => { S.settings.installHintDismissed = true; store.save(); renderInfo(); } } }, '✕'),
      h('div.block-head', 'Get the app'),
      h('p.dim.small', 'Put Radio Passport on your home screen: its own icon, full screen, no browser bars.'),
      h('button.btn.wide', { on: { click: installApp } }, how === 'ios' ? 'Show me how' : 'Install Radio Passport')));
  }
}

function todayBlock() {
  const d = dailyCountry(), dc = byCC[d];
  const doneToday = S.dailyVisits.includes(todayStr());
  const today = h('div.block.today-block', h('div.block-head', 'Today', h('span', new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))),
    h('button.featured', { on: { click: () => { app.map.focusCountry(d); showMap(); onMapPick(d); } } },
      flag(d, 40, dc.flag), h('div', h('div.feat-label', '★ Featured country'), h('div.feat-name', dc.name),
        h('div.dim.small', doneToday ? 'Bonus collected today' : `+${CONFIG.BONUS_DAILY_COUNTRY} miles for a stamp here today`))));
  const hol = Object.entries(app.holidaysToday);
  if (hol.length) {
    const ul = h('div.hol-list');
    for (const [cc, name] of hol.slice(0, 12)) {
      const c = byCC[cc]; if (!c) continue;
      ul.append(h('button.hol', { title: name, on: { click: () => { showMap(); app.map.focusCountry(cc); onMapPick(cc); } } }, flag(cc, 20, c.flag), h('span', c.name), h('span.dim', name)));
    }
    today.append(h('div.sub-head', 'Holidays today'), ul);
  }
  return today;
}

// ── installable app ──────────────────────────────────────────
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installMode() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return 'installed';
  if (location.protocol === 'file:') return 'file';
  if (window.rpInstallPrompt) return 'prompt';
  if (isIOS()) return 'ios';
  return 'menu';
}
async function installApp() {
  const how = installMode();
  if (how === 'prompt') {
    const p = window.rpInstallPrompt; window.rpInstallPrompt = null;
    p.prompt();
    const { outcome } = await p.userChoice;
    if (outcome === 'accepted') toast('Installed! Look for the radio on your home screen.', { ms: 5000 });
    renderInfo();
    return;
  }
  modal(installHelp(how), { cls: 'small' });
}
function installHelp(how) {
  const iosSave = 'On iPhone and iPad the home-screen app keeps its own save, separate from Safari. If you have already played in Safari, export your passport there first (⚙ Settings), then import it in the app.';
  if (how === 'installed') return [h('h2', '📲 Installed'), h('p', 'You\'re using the Radio Passport app. 🎉')];
  if (how === 'file') return [h('h2', '📲 Install the app'),
    h('p', 'Installing works from the website, not from a file on your computer. Open the online version and install it from there:'),
    h('p', h('a', { href: 'https://jdm-ux.github.io/radio-passport/', target: '_blank', rel: 'noopener' }, 'jdm-ux.github.io/radio-passport')),
    h('p.dim.small', 'The website keeps its own save, so export your passport here first and import it there.')];
  if (how === 'ios') return [h('h2', '📲 Add to your home screen'),
    h('ol.install-steps',
      h('li', 'Open this page in ', h('b', 'Safari'), '.'),
      h('li', 'Tap the ', h('b', 'Share'), ' button (the square with an arrow ⬆︎).'),
      h('li', 'Scroll down and tap ', h('b', 'Add to Home Screen'), ', then ', h('b', 'Add'), '.')),
    h('p.dim.small', iosSave)];
  return [h('h2', '📲 Install the app'),
    h('p', 'Open your browser\'s menu and choose ', h('b', 'Install app'), ' or ', h('b', 'Add to Home screen'), '. In Chrome and Edge on a computer there\'s also an install icon at the right end of the address bar.'),
    h('p.dim.small', 'Firefox on computers can\'t install web apps; Chrome, Edge, Safari (Mac) and every phone browser can.')];
}
document.addEventListener('rp:installable', () => renderInfo());

function onMapPick(cc) {
  audio.unlock();
  if (app.guessing) return app.guessing(cc);
  const c = byCC[cc]; if (!c) return;
  const t = S.trip;
  const locked = !S.regions.includes(c.region);
  const isCurrent = t && t.current && t.current.cc === cc && (!t.current.mystery || t.current.revealed);
  app.map.pick(cc);
  const body = [h('div.fly-head', flag(cc, 56, c.flag), h('div', h('h2', c.name, ' ', heart('places', () => ({ id: cc, name: c.name }))), h('div.dim', `${c.capital ? c.capital + ' · ' : ''}${REGIONS[c.region].name}`)))];
  const badges = h('div.badges');
  if (dailyCountry() === cc) badges.append(h('span.badge.gold', `★ Featured today +${CONFIG.BONUS_DAILY_COUNTRY} mi`));
  if (app.holidaysToday[cc]) badges.append(h('span.badge', `Holiday: ${app.holidaysToday[cc]}`));
  const n = visitedCounts()[cc]; if (n) badges.append(h('span.badge', `${n} stamp${n > 1 ? 's' : ''} here`));
  const v = S.visits[cc]; if (v && v.last) badges.append(h('span.badge', `Last visit ${sinceText(v.last)}`));
  if (S.upgrades.ferry && isNightAt(c.lat, c.lng)) badges.append(h('span.badge.night', 'Night-time'));
  body.push(badges);
  const wants = setsWanting(S.postcards)(cc, c.region);
  if (wants.length) body.push(h('div.fly-sets', h('div.sub-head', 'Your sets want a stamp here'),
    h('div.fly-set-list', wants.map(set => h('span.fly-set', h('span.set-icon', set.icon), set.name)))));
  let m;
  const actions = h('div.row.end');
  if (locked) {
    const cost = regionCost();
    body.push(h('p', `${REGIONS[c.region].name} isn't on your route map yet.`));
    actions.append(h('button.btn' + (S.miles >= cost ? '' : '.disabled'), { disabled: S.miles < cost, on: { click: () => { buyRegion(c.region); m.close(); onMapPick(cc); } } }, `Unlock ${REGIONS[c.region].name} · ${fmt(cost)} mi`));
  } else if (isCurrent) {
    actions.append(h('button.btn.primary', { on: { click: () => { m.close(); showTuner(); } } }, 'Back to the radio'));
  } else {
    if (!t) body.push(h('p.dim', 'This starts a new trip.'));
    actions.append(h('button.btn.primary', { on: { click: () => { m.close(); flyTo(cc); } } }, 'Fly here'));
  }
  body.push(actions);
  m = modal(body, { cls: 'small fly-modal', onClose: () => app.map.pick(null) });
}

// ── trips ────────────────────────────────────────────────────
function startTrip() {
  S.tripCount += 1;
  const before = {}; for (const set of SETS) before[set.id] = setProgress(set, S.postcards).have;
  S.trip = { id: 't' + Date.now(), number: S.tripCount, startedAt: new Date().toISOString(), stamps: [], miles: 0, legs: [], setsBefore: before, setsCompleted: [], current: null };
  store.save(); renderHeader(); if (!app.tuner) renderIdle(); else renderInfo();
}

async function flyTo(cc, { mystery = false } = {}) {
  if (!S.trip) startTrip();
  const c = byCC[cc];
  toast(mystery ? 'Checking the airwaves at a secret destination…' : `Checking the airwaves over ${c.name}…`, { ms: 2500 });
  const list = await api.getStations(cc);
  if (list === null) { toast('The radio directory is unreachable right now. Try again in a moment.', { ms: 5000 }); return false; }
  if (!list.length) { if (!mystery) toast(`No playable live streams in ${c.name} right now. Try somewhere else, or come back later.`, { ms: 4500 }); return false; }
  const n = store.stationsPerDial();
  const stations = api.pickStations(list, n, collectedSet());
  const from = S.trip.current ? S.trip.current.cc : (S.trip.legs[S.trip.legs.length - 1] || null);
  S.trip.legs.push(cc);
  if (!mystery) noteVisit(cc);
  S.trip.current = { cc, mystery, revealed: !mystery, guesses: [], guessedRight: false, stations, freqs: assignFrequencies(stations.length), lock: {}, dead: {}, found: {}, stamped: [], landedAt: new Date().toISOString() };
  store.save();
  if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
  app.place = {};
  audio.stopStream(); audio.setStatic(0);
  renderHeader(); renderMap();
  if (!mystery && (!isPhone() || app.tab === 'map')) await app.map.flight(from, cc);
  showTuner();
  if (S.trip.legs.length === CONFIG.SUGGEST_HOME_AFTER) setTimeout(() => toast(`${CONFIG.SUGGEST_HOME_AFTER} stops on this trip! Head home whenever you like to see it all together. Or keep going.`, { ms: 6000 }), 2500);
  return true;
}

async function mysteryFlight() {
  const visited = visitedCounts();
  const pool = COUNTRIES.filter(c => S.regions.includes(c.region) && c.d && c.area > 8000 && (!S.trip.current || c.cc !== S.trip.current.cc));
  const fresh = pool.filter(c => !visited[c.cc]);
  for (let i = 0; i < 6; i++) {
    const pickFrom = fresh.length && Math.random() < 0.75 ? fresh : pool;
    const c = pickFrom[Math.floor(Math.random() * pickFrom.length)];
    const ok = await flyTo(c.cc, { mystery: true });
    if (ok !== false) return;
  }
  toast('The mystery airline is grounded right now. Try again soon.');
}

function endTripPrompt() {
  const t = S.trip; if (!t) return;
  if (!t.legs.length) return endTrip();
  confirmBox('Head home?', `This wraps up trip ${t.number} (${stopsText(t.legs.length)}) and shows what you collected. Everything you stamped stays in your passport.`, 'Head home', 'Keep traveling')
    .then(ok => ok && endTrip());
}

function endTrip() {
  const t = S.trip; if (!t) return;
  if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
  audio.stopAll(); app.replaying = null;
  const cards = S.postcards.filter(p => t.stamps.includes(p.id));
  const progressed = SETS.map(set => ({ set, before: t.setsBefore[set.id] || 0, now: setProgress(set, S.postcards) }))
    .filter(x => x.now.have > x.before)
    .sort((a, b) => (b.now.done - a.now.done) || (b.now.have / b.now.need - a.now.have / a.now.need))
    .slice(0, 8);
  const countries = [...new Set(cards.map(p => p.cc))];
  S.lastTripSummary = { number: t.number, stamps: cards.length, miles: t.miles, countries, sets: progressed.map(x => x.set.id) };
  S.trip = null; store.save();
  renderIdle(); showMap(); renderHeader();

  const body = [
    h('div.summary-head', h('div.summary-stamp', 'TRIP', h('br'), `#${t.number}`, h('br'), 'COMPLETE'),
      h('div', h('h2', 'Welcome home'), h('p.dim', `${new Date(t.startedAt).toLocaleDateString()}: ${t.legs.length} flight${t.legs.length === 1 ? '' : 's'}`))),
    h('div.summary-stats',
      h('div', h('b', cards.length), h('span', 'stamps')),
      h('div', h('b', countries.length), h('span', 'countries')),
      h('div', h('b', fmt(t.miles)), h('span', 'miles earned')),
      h('div', h('b', t.setsCompleted.length), h('span', 'sets completed'))),
  ];
  if (cards.length) body.push(h('div.summary-cards', cards.map(p => postcardCard(p, { mini: true }))));
  else body.push(h('p.dim.center', 'No stamps this time. Sometimes a trip is just for listening.'));
  if (progressed.length) {
    body.push(h('h3', 'Sets progressed'));
    body.push(h('div.summary-sets', progressed.map(({ set, before, now }) => h('div.sum-set' + (now.done ? '.done' : ''),
      h('span.set-icon', set.icon), h('span.sum-name', set.name),
      h('div.progress', h('div.progress-fill', { style: { width: (now.have / now.need * 100) + '%' } })),
      h('span.dim', `${before} → ${now.have}/${now.need}`)))));
  }
  body.push(h('div.row.end', h('button.btn', { on: { click: () => m.close() } }, 'Lovely')));
  const m = modal(body, { cls: 'summary' });
}

// ── screens ──────────────────────────────────────────────────
function showMap() {
  setTab('map');
  renderMap(); renderInfo();
}

function showTuner() {
  const cur = S.trip && S.trip.current;
  if (!cur) { renderIdle(); return showMap(); }
  if (!app.tuner) buildTuner(); else app.tuner.setExplorer(cur.mystery && !cur.revealed);
  setTab('radio');
  renderDest();
}

function buildTuner() {
  const cur = S.trip.current;
  app.tuner = new Tuner({
    stations: cur.stations, freqs: cur.freqs, lock: cur.lock, dead: cur.dead, found: cur.found || (cur.found = {}),
    stamped: new Set(cur.stamped), collected: collectedSet(),
    scanner: S.upgrades.scanner > 0, explorer: cur.mystery && !cur.revealed,
    onStamp: st => stamp(st),
    isFav: st => app.fav.has('stations', st.uuid),
    onFav: st => app.fav.toggle('stations', stationFav(st)),
    onSong: st => songMoment(st),
    onShare: st => shareStation(st),
    onLockTick: st => lockAway(st),
    onTuned: () => {},
    onDead: async (st, idx) => {
      api.markOffAir(st.uuid);
      cur.swaps = cur.swaps || {};
      if ((cur.swaps[idx] || 0) >= CONFIG.SPARE_STATIONS_PER_SLOT) return null;
      const list = await api.getStations(cur.cc).catch(() => null);
      if (!list || S.trip?.current !== cur) return null;
      const [rep] = api.pickStations(list, 1, collectedSet(), new Set(cur.stations.map(s => s.uuid)));
      if (!rep) return null;
      cur.swaps[idx] = (cur.swaps[idx] || 0) + 1;
      return rep;
    },
    onChange: () => store.save(),
  });
  app.bandSlot.replaceChildren(app.tuner.band);
  app.lcdSlot.replaceChildren(app.tuner.display);
  app.deckSlot.replaceChildren(app.tuner.deck);
  app.presetSlot.replaceChildren(app.tuner.presets);
  app.tuner.setActive(!isPhone() || app.tab === 'radio');
  renderInfo();
  tuneHint();
  setTimeout(deskTour, 2600); // after the landing flight and the first toasts
  // persist lock progress now and then
  clearInterval(app._saveLoop);
  app._saveLoop = setInterval(() => { if (S.trip && S.trip.current) store.save(); }, 5000);
  loadPlace(cur);
}

async function loadPlace(cur) {
  app.place = {};
  renderDest();
  const info = await api.getCountryInfo(cur.cc);
  if (S.trip?.current !== cur) return;
  app.place = { info };
  renderDest();
  const wx = await api.getWeather(info.capLat, info.capLng);
  if (S.trip?.current !== cur) return;
  app.place.wx = wx;
  const lt = api.localTime(wx, info);
  app.place.holiday = lt ? await api.holidayOn(cur.cc, lt.date) : null;
  if (S.trip?.current !== cur) return;
  renderDest();
}

// ── Explorer mode guessing ───────────────────────────────────
function startGuess() {
  const cur = S.trip.current;
  setTab('map');
  app.guessBanner.classList.remove('hidden');
  document.body.classList.add('guessing');
  const left = () => 3 - cur.guesses.length;
  const banner = () => {
    app.guessBanner.innerHTML = '';
    app.guessBanner.append(h('span', `Where is this broadcast from? Pick a country.${left() > 0 ? ` ${left()} bonus guess${left() > 1 ? 'es' : ''} left.` : ''}`),
      h('button.btn.ghost', { on: { click: finish } }, 'Back to the radio'));
  };
  const finish = () => {
    app.guessing = null;
    app.guessBanner.classList.add('hidden');
    document.body.classList.remove('guessing');
    renderMap({ mode: 'fly', guessed: [] });
    showTuner();
  };
  renderMap({ mode: 'guess', guessed: cur.guesses });
  app.map.zoomToRegion(null);
  banner();
  app.guessing = cc => {
    if (cur.guesses.includes(cc)) return;
    if (cc === cur.cc) {
      const bonus = CONFIG.BONUS_EXPLORER_GUESS[cur.guesses.length] || 0;
      cur.revealed = true; cur.guessedRight = true;
      if (bonus) addMiles(bonus);
      store.save();
      toast(`Yes! It's ${byCC[cc].name}.${bonus ? ` +${bonus} miles` : ''}`, { ms: 4000 });
      reveal(); finish();
      return;
    }
    cur.guesses.push(cc);
    store.save();
    renderMap({ mode: 'guess', guessed: cur.guesses });
    if (cur.guesses.length >= 3) {
      cur.revealed = true; store.save();
      toast(`Not quite: it was ${byCC[cur.cc].name}. Still yours to stamp!`, { ms: 4500 });
      reveal(); finish();
    } else { toast(`Not ${byCC[cc].name}. Listen again and try once more.`); banner(); renderDest(); }
  };
}
function reveal() {
  noteVisit(S.trip.current.cc);
  if (app.tuner) app.tuner.setExplorer(false);
  loadPlace(S.trip.current);
  renderInfo();
}

// ── stamping ─────────────────────────────────────────────────
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

async function stamp(st) {
  const cur = S.trip.current, t = S.trip;
  if (cur.stamped.includes(st.uuid)) return;
  cur.stamped.push(st.uuid);
  app.tuner.markStamped(st);
  const wasMystery = cur.mystery && !cur.revealed;
  if (wasMystery) { cur.revealed = true; reveal(); }
  api.registerClick(st.uuid);

  const c = byCC[cur.cc];
  // developing modal
  const dev = modal(h('div.developing', h('div.dev-stamp'), h('p', 'Developing your postcard…')), { cls: 'small', dismissable: false });
  const info = await api.getCountryInfo(cur.cc);
  const lat = st.geo ? st.geo[0] : info.capLat, lng = st.geo ? st.geo[1] : info.capLng;
  const [wx, wiki, art] = await Promise.all([
    withTimeout(api.getWeather(lat, lng), 8000),
    withTimeout(api.getWiki(st.state, info.name || c.name), 8000),
    withTimeout(api.getArtwork(info.name || c.name, st.uuid, st.state, { exclude: ownedArt() }), 12000),
  ]);
  const lt = api.localTime(wx, info);
  const holiday = lt ? await withTimeout(api.holidayOn(cur.cc, lt.date), 5000) : null;

  // miles
  const before = S.postcards;
  const knownLangs = new Set(before.flatMap(p => p.languages));
  const knownGenres = new Set(before.flatMap(p => p.genres));
  const languages = canonLanguages(st.languages, info.languages || c.langs);
  const genres = canonGenres(st.tags);
  const newLangs = languages.filter(l => !knownLangs.has(l));
  const newGenres = genres.filter(g => !knownGenres.has(g));
  const newCountry = !before.some(p => p.cc === cur.cc);
  const isDaily = dailyCountry() === cur.cc && !S.dailyVisits.includes(todayStr());
  const lines = [[`${cap(st.rarity)} station (${rarityWhy(st.rarity, true)})`, CONFIG.MILES_BY_RARITY[st.rarity]]];
  if (newCountry) lines.push([`New country: ${c.name}`, CONFIG.BONUS_NEW_COUNTRY]);
  if (newLangs.length) lines.push([`New language${newLangs.length > 1 ? 's' : ''}: ${newLangs.map(cap).join(', ')}`, CONFIG.BONUS_NEW_LANGUAGE * newLangs.length]);
  if (newGenres.length) lines.push([`New genre${newGenres.length > 1 ? 's' : ''}: ${newGenres.map(g => GENRE_LABEL[g]).join(', ')}`, Math.min(CONFIG.BONUS_NEW_GENRE_CAP, CONFIG.BONUS_NEW_GENRE * newGenres.length)]);
  if (isDaily) lines.push(['Featured country of the day', CONFIG.BONUS_DAILY_COUNTRY]);
  if (holiday) lines.push([`Holiday crasher: ${holiday.name}`, CONFIG.BONUS_HOLIDAY]);
  if (S.upgrades.charm) {
    const sub = lines.reduce((a, l) => a + l[1], 0);
    lines.push([`Lucky Postmark +${S.upgrades.charm * 10}%`, Math.round(sub * S.upgrades.charm * 0.1)]);
  }
  const miles = lines.reduce((a, l) => a + l[1], 0);

  const p = {
    id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    uuid: st.uuid, name: st.name, url: st.url, homepage: st.homepage, favicon: st.favicon,
    tags: st.tags, genres, languages, cc: cur.cc, country: info.name || c.name, region: c.region, state: st.state,
    votes: st.votes, clicks: st.clicks, rarity: st.rarity, codec: st.codec, bitrate: st.bitrate,
    heardAt: new Date().toISOString(), localHour: lt ? lt.hour : null, localLabel: lt ? lt.label : null, localDate: lt ? lt.date : null,
    wxKind: wx ? wx.kind : null, wxDesc: wx ? wx.desc : null, temp: wx ? Math.round(wx.temp) : null, isDay: wx ? wx.isDay : null,
    holiday: holiday ? holiday.name : null, daily: isDaily, guessed: cur.guessedRight && !cur._guessCredited,
    wiki: wiki ? { title: wiki.title, extract: wiki.extract, url: wiki.url, thumb: wiki.thumb } : null,
    art: art || null, miles, ink: S.cosmetics.ink, tripId: t.id,
  };
  if (cur.guessedRight) cur._guessCredited = true;
  S.postcards.push(p);
  t.stamps.push(p.id);
  if (isDaily) S.dailyVisits.push(todayStr());
  addMiles(miles);

  // sets
  const done = newlyCompleted(S.postcards, S.completedSets);
  for (const set of done) { S.completedSets[set.id] = new Date().toISOString(); t.setsCompleted.push(set.id); addMiles(set.reward); }
  store.save();
  dev.close();
  renderHeader(); renderDest();

  // touched sets (progress changed by this card)
  const touched = SETS.filter(set => {
    const a = setProgress(set, before).have, b = setProgress(set, S.postcards).have;
    return b > a;
  });
  showStampModal(p, lines, done, touched);
}

function showStampModal(p, lines, done, touched) {
  const card = renderPostcardFull(p, { animateStamp: true });
  const body = [
    card,
    h('div.stamp-side',
      h('h3', `+${fmt(p.miles)} miles`),
      h('div.mile-lines', lines.map(([k, v]) => h('div.mile-line', h('span', k), h('b', `+${v}`)))),
      done.length ? h('div.set-done-list', done.map(s => h('div.set-done', h('div.special-stamp', s.icon), h('div', h('b', `Set complete: ${s.name}`), h('div.dim', `+${fmt(s.reward)} miles · special stamp added`))))) : null,
      touched.filter(s => !done.includes(s)).length ? h('div.touched', h('div.dim.small', 'Sets progressed'), touched.filter(s => !done.includes(s)).slice(0, 5).map(s => {
        const pr = setProgress(s, S.postcards);
        return h('div.sum-set', h('span.set-icon', s.icon), h('span.sum-name', s.name), h('div.progress', h('div.progress-fill', { style: { width: (pr.have / pr.need * 100) + '%' } })), h('span.dim', `${pr.have}/${pr.need}`));
      })) : null,
      h('div.row.end', h('button.btn', { on: { click: () => m.close() } }, 'Back to the dial'))),
  ];
  const m = modal(body, { cls: 'stamp-modal' });
  if (done.length) setTimeout(() => done.forEach((s, i) => setTimeout(() => toast(`Set complete: ${s.name}! +${s.reward} mi`, { ms: 5000 }), i * 600)), 900);
}

// ── shop ─────────────────────────────────────────────────────
function buyRegion(r) {
  const cost = regionCost();
  if (S.miles < cost || S.regions.includes(r)) return;
  S.miles -= cost; S.regions.push(r); store.save();
  toast(`${REGIONS[r].name} added to your route map!`);
  renderHeader(); renderMap(); renderInfo();
}

function openShop() {
  let m;
  const body = h('div.shop');
  const render = () => {
    body.innerHTML = '';
    body.append(h('div.shop-head', h('h2', 'Duty Free'), h('div.miles.big', fmt(S.miles), h('span.miles-unit', 'mi'))));
    const item = (icon, name, desc, cost, owned, onBuy, extra) => h('div.shop-item' + (owned ? '.owned' : ''),
      h('div.shop-icon', icon), h('div.shop-text', h('b', name), h('div.dim', desc), extra || null),
      owned ? h('span.owned-tag', owned === true ? 'Owned' : owned)
        : h('button.btn' + (S.miles >= cost ? '' : '.disabled'), { disabled: S.miles < cost, on: { click: () => { if (S.miles < cost) return; S.miles -= cost; onBuy(); store.save(); renderHeader(); renderInfo(); renderMap(); render(); } } }, `${fmt(cost)} mi`));

    body.append(h('h3', 'Upgrades'));
    for (const [id, u] of Object.entries(UPGRADES)) {
      const lvl = S.upgrades[id], max = u.costs.length;
      const pips = max > 1 ? h('div.pips', Array.from({ length: max }, (_, i) => h('span.pip' + (i < lvl ? '.on' : '')))) : null;
      body.append(item(u.icon, u.name, u.desc, u.costs[lvl], lvl >= max ? (max > 1 ? 'Maxed' : true) : false, () => {
        S.upgrades[id]++; toast(`${u.name} acquired!`, {});
        if (app.tuner && id === 'scanner') app.tuner.o.scanner = true;
      }, pips));
    }
    body.append(h('h3', 'Route map'), h('p.dim.small', 'Each new region costs a little more than the last.'));
    for (const [id, r] of Object.entries(REGIONS)) {
      const n = COUNTRIES.filter(c => c.region === id).length;
      body.append(item('🗺', r.name, `${n} countries & territories`, regionCost(), S.regions.includes(id) ? (r.start ? 'Starter' : true) : false, () => { S.miles += regionCost(); buyRegion(id); }));
    }
    body.append(h('h3', 'Passport covers'));
    const covers = h('div.swatches');
    for (const [id, c] of Object.entries(COVERS)) {
      const own = S.cosmetics.ownedCovers.includes(id), sel = S.cosmetics.cover === id;
      covers.append(h('button.swatch' + (sel ? '.selected' : ''), { title: c.name, on: { click: () => {
        if (own) { S.cosmetics.cover = id; } else if (S.miles >= c.cost) { S.miles -= c.cost; S.cosmetics.ownedCovers.push(id); S.cosmetics.cover = id; toast(`New cover: ${c.name}`); } else return;
        store.save(); renderHeader(); render();
      } } }, h('div.mini-cover', { style: { background: c.color, color: c.accent } }, '✈'), h('div.sw-name', c.name), h('div.dim.small', own ? (sel ? 'In use' : 'Owned') : `${fmt(c.cost)} mi`)));
    }
    body.append(covers, h('h3', 'Stamp inks'));
    const inks = h('div.swatches');
    for (const [id, c] of Object.entries(INKS)) {
      const own = S.cosmetics.ownedInks.includes(id), sel = S.cosmetics.ink === id;
      inks.append(h('button.swatch' + (sel ? '.selected' : ''), { title: c.name, on: { click: () => {
        if (own) { S.cosmetics.ink = id; } else if (S.miles >= c.cost) { S.miles -= c.cost; S.cosmetics.ownedInks.push(id); S.cosmetics.ink = id; toast(`New ink: ${c.name}`); } else return;
        store.save(); renderHeader(); render();
      } } }, h('div.mini-ink' + (c.foil ? '.foil' : ''), { style: { color: c.color, borderColor: c.color } }, 'PAR AVION'), h('div.sw-name', c.name), h('div.dim.small', own ? (sel ? 'In use' : 'Owned') : `${fmt(c.cost)} mi`)));
    }
    body.append(inks);
  };
  render();
  m = modal(body, { cls: 'shop-modal' });
}

// ── settings ─────────────────────────────────────────────────
function openSettings() {
  const file = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    try {
      if (!await confirmBox('Import passport?', 'This replaces the passport in this browser with the one in the file.', 'Import')) return;
      if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
      audio.stopAll();
      S = await store.importPassport(f);
      m.close(); buildLayout(); toast(`Passport imported: ${S.postcards.length} stamps.`);
    } catch (e) { toast('Import failed: ' + e.message, { ms: 5000 }); }
  });
  const explorer = h('input', { type: 'checkbox', checked: S.settings.explorer });
  explorer.addEventListener('change', () => { S.settings.explorer = explorer.checked; store.save(); renderInfo(); });
  const units = h('select', { on: { change: e => { S.settings.units = e.target.value; setTempUnit(S.settings.units); store.save(); renderDest(); } } },
    h('option', { value: 'F', selected: S.settings.units !== 'C' }, '°F (Fahrenheit)'), h('option', { value: 'C', selected: S.settings.units === 'C' }, '°C (Celsius)'));
  const theme = h('select', { on: { change: e => { S.settings.theme = e.target.value; store.save(); applyTheme(); } } },
    ...[['auto', 'Match my device'], ['dark', 'Dark: receiver'], ['light', 'Light: air mail']].map(([v, t]) => h('option', { value: v, selected: (S.settings.theme || 'auto') === v }, t)));
  const dialSide = h('select', { on: { change: e => { S.settings.dialSide = e.target.value; store.save(); applyTheme(); } } },
    ...[['right', 'Right (right thumb)'], ['left', 'Left (left thumb)']].map(([v, t]) => h('option', { value: v, selected: (S.settings.dialSide || 'right') === v }, t)));
  const m = modal([
    h('h2', 'Settings & backup'),
    h('label.toggle.units', h('div', h('b', 'Look'), h('div.dim', 'Dark amber or light air mail.')), theme),
    isPhone() ? h('label.toggle.units', h('div', h('b', 'Dial side'), h('div.dim', 'Which edge of the screen the tuning band sits on.')), dialSide) : null,
    h('label.toggle.units', h('div', h('b', 'Temperature'), h('div.dim', 'For weather on the radio and on your postcards.')), units),
    h('label.toggle', explorer, h('div', h('b', 'Explorer Mode'), h('div.dim', 'Adds “Mystery flights”: you land somewhere unknown, listen, and guess the country on the map for bonus miles before stamping.'))),
    h('h3', 'App'),
    (() => { const how = installMode(); return h('div.row',
      how === 'installed' ? h('span.dim', 'You\'re using the installed app. ✓')
        : h('button.btn', { on: { click: () => { if (installMode() !== 'prompt') m.close(); installApp(); } } }, 'Install Radio Passport'),
      how === 'installed' ? null : h('span.dim.small', 'Its own icon, full screen, opens even without a connection.')); })(),
    h('h3', 'Backup & other devices'),
    h('p.dim', 'Your passport saves itself automatically after every change, in this browser\'s own storage for this site (localStorage, not cookies). It stays put between visits and restarts. You do not need to export after every session.'),
    h('p.dim', 'It can be lost if you clear this site\'s data or browsing history, use a private/incognito window, or switch browser or device. Each copy of the game (the website, or index.html on your computer) also keeps its own separate save. An exported file is your safety net, and how you move a passport between them.'),
    h('p.dim.small', 'To carry on somewhere else: tap Send to another device and pick AirDrop, Messages or Mail (or save the file), then on the other device open Settings → Import passport and choose that file. Importing replaces the passport there, so send from whichever device has your latest progress.'),
    h('p.small', storageLine()),
    h('div.row',
      h('button.btn.primary', { on: { click: async () => { const r = await store.sharePassport(); if (r !== 'cancelled') toast(r === 'shared' ? 'Passport sent. Open it on the other device with Import passport.' : 'Passport saved as a file.'); } } }, 'Send to another device'),
      h('button.btn', { on: { click: () => { store.exportPassport(); toast('Passport exported.'); } } }, 'Export passport'),
      h('button.btn.ghost', { on: { click: () => file.click() } }, 'Import passport'), file),
    syncSection(() => m),
    replacedSection(() => m),
    h('h3', 'Housekeeping'),
    h('div.row',
      h('button.btn.ghost', { on: { click: () => { api.purgeCache(); toast('API cache cleared.'); } } }, 'Clear API cache'),
      h('button.btn.ghost.danger', { on: { click: async () => {
        if (!await confirmBox('Reset passport?', 'This erases every stamp, mile and upgrade in this browser. A copy stays in Settings → Replaced copies for 30 days.', 'Erase everything')) return;
        if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
        audio.stopAll(); S = store.resetPassport(); m.close(); buildLayout();
      } } }, 'Reset passport')),
    h('h3', 'About'),
    h('p.dim.small', 'Every station is a real live stream listed in the community-run Radio Browser directory. Streams that don\'t start become “dead signals” and play static. Nothing is simulated.'),
  ], { cls: 'settings' });
  if (focus === 'sync') { const sb = m.el.querySelector('.sync-box'); if (sb) setTimeout(() => { sb.scrollIntoView({ block: 'start' }); const i = sb.querySelector('input'); if (i) i.focus({ preventScroll: true }); }, 50); }
}

// ── optional sign-in & sync ──────────────────────────────────
/** Load a passport that came from another device. */
function loadPassport(data) {
  if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
  audio.stopAll();
  S = store.replaceState(data);
  setTempUnit(S.settings.units); applyTheme();
  buildLayout();
  noticeRefund();
  return S;
}
sync.hooks({
  onRemote: data => { const s = loadPassport(data); toast(`Updated from your other device: ${s.postcards.length} stamps.`); return s; },
  onConflict: ({ here, there, thereAt, first }) => new Promise(res => {
    let done = false;
    const pick = v => { done = true; m.close(); res(v); };
    const card = (title, x, when) => h('div.sync-copy', h('b', title),
      h('div.stats3', h('div', h('b', x.stamps), h('span', 'stamps')), h('div', h('b', x.countries), h('span', 'countries')), h('div', h('b', fmt(x.miles)), h('span', 'miles'))),
      h('div.dim.small', when));
    const m = modal([
      h('h2', first ? 'Which passport do you want to keep?' : 'Your passport changed in two places'),
      h('p.dim', first ? 'This device and your account each have a passport. Pick the one to keep on both. The other one is replaced.'
        : 'You played here and on another device since the last sync. Pick the one to keep on both. The other one is replaced.'),
      h('div.sync-choice', card('This device', here, 'On this device now'), card('Your account', there, 'Last synced ' + new Date(thereAt).toLocaleString())),
      h('p.dim.small', 'The one you don\'t pick is kept on this device for 30 days: Settings → Replaced copies can bring it back.'),
      h('div.row.end',
        h('button.btn', { on: { click: () => pick('there') } }, 'Keep the account\'s'),
        h('button.btn.primary', { on: { click: () => pick('here') } }, 'Keep this device\'s')),
    ], { cls: 'small', onClose: () => { if (!done) res(null); } });
  }),
});

sync.on(() => { if (sync.signedIn() && document.querySelector('.sync-card')) renderInfo(); });

const SYNC_TEXT = { synced: 'Up to date', syncing: 'Syncing…', offline: 'Offline: will sync when you\'re back online', error: 'Sync hit a problem; it will keep trying', choose: 'Waiting for you to pick a passport', idle: '', off: '' };
function syncSection(getModal) {
  if (!sync.enabled()) return null;
  const box = h('div.sync-box');
  const draw = () => {
    if (sync.signedIn()) {
      const last = sync.lastSynced();
      box.replaceChildren(...[
        h('h3', 'Sync across devices'),
        h('p.dim', 'Signed in as ', h('b', sync.account()), '. This passport is kept in step on every device where you sign in with this email.'),
        h('p.small.sync-status', [SYNC_TEXT[sync.getStatus()], last ? 'last synced ' + last.toLocaleString() : ''].filter(Boolean).join(' · ')),
        sync.getError() ? h('p.small.dim.sync-err', 'Server said: ', h('code', sync.getError())) : null,
        h('div.row',
          h('button.btn', { on: { click: async () => { await sync.syncNow(); draw(); } } }, 'Sync now'),
          h('button.btn.ghost', { on: { click: async () => {
            if (!await confirmBox('Sign out?', 'Your passport stays on this device. It just stops syncing.', 'Sign out')) return;
            await sync.signOut(); draw(); } } }, 'Sign out')),
      ].filter(Boolean));
      return;
    }
    const email = h('input.text-input', { type: 'email', placeholder: 'Email', autocomplete: 'email', inputmode: 'email', name: 'email' });
    const pass = h('input.text-input', { type: 'password', placeholder: 'Password (8+ characters)', autocomplete: 'current-password', name: 'password' });
    const msg = h('p.small.dim.sync-msg');
    const signInBtn = h('button.btn.primary', { type: 'submit' }, 'Sign in');
    const signUpBtn = h('button.btn', { type: 'button', on: { click: () => go('up') } }, 'Create account');
    const forgot = h('button.linkish.small', { type: 'button', on: { click: () => go('forgot') } }, 'Forgot password?');
    const nice = e => /invalid login/i.test(e.message) ? 'That email and password don\'t match. Try again, or create an account.'
      : /not confirmed/i.test(e.message) ? 'Confirm your email first: open the link we sent, then sign in.'
      : /rate|security purposes/i.test(e.message) ? 'Too many tries. Wait a minute and try again.' : e.message;
    async function go(kind) {
      const v = email.value.trim(), pw = pass.value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { msg.textContent = 'That email address doesn\'t look right.'; return; }
      if (kind !== 'forgot' && pw.length < 8) { msg.textContent = 'Passwords need at least 8 characters.'; return; }
      for (const b of [signInBtn, signUpBtn]) b.disabled = true;
      msg.textContent = kind === 'forgot' ? 'Sending…' : 'Signing in…';
      try {
        if (kind === 'in') { await sync.signIn(v, pw); toast('Signed in. Your passport now syncs.'); }
        else if (kind === 'up') {
          if (await sync.signUp(v, pw) === 'confirm') { msg.textContent = `Almost done: open the link we emailed to ${v}, then sign in here.`; return; }
          toast('Account created. Your passport now syncs.');
        } else { await sync.forgotPassword(v); msg.textContent = `If ${v} has an account, a link to choose a new password is on its way.`; return; }
        if (box.isConnected) draw();
      } catch (e) { msg.textContent = nice(e); }
      finally { for (const b of [signInBtn, signUpBtn]) b.disabled = false; }
    }
    const form = h('form.sync-form', { on: { submit: e => { e.preventDefault(); go('in'); } } },
      h('div.row', email), h('div.row', pass), h('div.row', signInBtn, signUpBtn, forgot));
    box.replaceChildren(
      h('h3', 'Sync across devices (optional)'),
      h('p.dim', 'Sign in to keep one passport on your phone, tablet and computer. You never need an account to play.'),
      form, msg);
  };
  draw();
  sync.on(() => { if (box.isConnected && sync.signedIn()) draw(); });
  return box;
}

/** Passports that were swapped out in the last 30 days, ready to bring back. */
function replacedSection(getModal) {
  const L = store.listReplaced();
  if (!L.length) return null;
  const box = h('div.replaced-box', h('h3', 'Replaced copies'),
    h('p.dim.small', 'When a whole passport gets replaced (by sync, an import or a reset), the old one waits here for 30 days.'));
  for (const it of L) {
    const s = it.state, n = (s.postcards || []).length, c = new Set((s.postcards || []).map(p => p.cc)).size;
    box.append(h('div.replaced-row',
      h('div', h('b', it.why), h('div.dim.small', `${new Date(it.at).toLocaleString()} · ${n} stamp${n === 1 ? '' : 's'} · ${c} countr${c === 1 ? 'y' : 'ies'} · ${fmt(s.miles || 0)} mi`)),
      h('button.btn', { on: { click: async () => {
        if (!await confirmBox('Restore this copy?', 'It replaces the passport you have now. The one you have now is kept here too, so you can switch back.', 'Restore')) return;
        store.keepReplaced(S, 'Before restoring an older copy');
        store.dropReplaced(it.at);
        const m = getModal(); if (m) m.close();
        loadPassport(it.state);
        toast(`Restored: ${n} stamps.`);
      } } }, 'Restore')));
  }
  return box;
}

function storageLine() {
  const last = S.lastExport ? new Date(S.lastExport) : null;
  const since = S.postcards.length - (S.stampsAtExport || 0);
  return last ? `Last backup: ${last.toLocaleDateString()} (${since} new stamp${since === 1 ? '' : 's'} since).` : 'No backup exported yet.';
}

// ── boot ─────────────────────────────────────────────────────
/** Once, for anyone who had bought the Frequent Flyer Card before tickets went away. */
function noticeRefund() {
  if (!S.ticketRefund) return;
  const n = S.ticketRefund; delete S.ticketRefund; store.save(); renderHeader();
  setTimeout(() => toast(`Travel tickets are gone: fly as much as you like. Your Frequent Flyer Card is refunded: +${fmt(n)} mi.`, { ms: 7000 }), 1200);
}
function boot() {
  buildLayout();
  noticeRefund();
  sync.check();
  const rec = sync.recoveryFromUrl();
  if (rec) setTimeout(() => {
    const pw = h('input.text-input', { type: 'password', placeholder: 'New password (8+ characters)', autocomplete: 'new-password' });
    const msg = h('p.small.dim.sync-msg');
    const m = modal([h('h2', 'Choose a new password'), h('form.sync-box', { on: { submit: async e => {
      e.preventDefault();
      if (pw.value.length < 8) { msg.textContent = 'Passwords need at least 8 characters.'; return; }
      try { await sync.setNewPassword(rec, pw.value); m.close(); toast('Password changed. You\'re signed in.'); }
      catch (err) { msg.textContent = err.message; }
    } } }, h('div.row', pw, h('button.btn.primary', { type: 'submit' }, 'Save')), msg)], { cls: 'small' });
  }, 600);
  // resume a trip in progress
  if (S.trip && S.trip.current) {
    toast(`Welcome back! Your trip is still on.`);
  }
  // gentle backup reminder: only when there's something new worth saving
  const since = S.postcards.length - (S.stampsAtExport || 0);
  const age = S.lastExport ? (Date.now() - new Date(S.lastExport)) / 864e5 : Infinity;
  if (since >= 5 && age > CONFIG.BACKUP_REMINDER_DAYS) {
    setTimeout(() => toast(`${since} stamps since your last backup. Settings → Export passport keeps them safe.`, { ms: 6000 }), 1500);
  }
  // opened from a friend's shared station
  const shared = new URLSearchParams(location.search).get('s');
  if (shared) {
    history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => sharedLanding(shared), 300);
    return;
  }
  welcome();
}
/** First-time hint. */
function welcome() {
  if (!S.postcards.length && !S.trip) {
    setTimeout(() => {
      const m = modal([
        h('div.welcome-stamp', 'RADIO', h('br'), 'PASSPORT'),
        h('h2', 'Welcome aboard'),
        h('p', 'Travel the world by tuning into real live radio. Fly to a country, turn the dial through the static, and when a broadcast catches your ear, stay a while. Once the signal locks, stamp it into your passport.'),
        h('p.dim', 'No timers, no way to lose. Collect postcards, complete album pages, earn miles for upgrades and new regions.'),
        h('div.row.end', h('button.btn.big', { on: { click: () => { audio.unlock(); m.close(); startTrip(); } } }, 'Start my first trip')),
      ], { cls: 'small welcome' });
    }, 300);
  }
}
document.addEventListener('pointerdown', () => { audio.unlock(); store.askPersistentStorage(); }, { once: true });
boot();

export { app };
