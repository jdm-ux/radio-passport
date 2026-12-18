// Radio Passport: game orchestration (screens, trips, stamping, miles, sets, shop, settings).
import { CONFIG, UPGRADES, REGIONS, REGION_UNLOCK_COSTS, COVERS, INKS } from './config.js';
import * as store from './store.js';
import * as api from './api.js';
import { audio } from './audio.js';
import { WorldMap, byCC, isNightAt } from './map.js';
import { Tuner, assignFrequencies } from './tuner.js';
import { SETS, setProgress, newlyCompleted, canonGenres, canonLanguages, GENRE_LABEL, cap } from './sets.js';
import { h, $, fmt, flag, toast, modal, confirmBox, todayStr, hashStr, temp, setTempUnit } from './ui.js';
import { openAlbum, postcardCard, renderPostcardFull, heart } from './album.js';
import { COUNTRIES } from './worlddata.js';

let S = store.getState();
const app = { map: null, tuner: null, holidaysToday: {}, replaying: null };
window.radioPassport = app; // handy for debugging in the console

// ── helpers ──────────────────────────────────────────────────
const regionCost = () => REGION_UNLOCK_COSTS[Math.min(REGION_UNLOCK_COSTS.length - 1, S.regions.length - 2)] || 3000;
const collectedSet = () => new Set(S.postcards.map(p => p.uuid));
function visitedCounts() { const m = {}; for (const p of S.postcards) m[p.cc] = (m[p.cc] || 0) + 1; return m; }
function addMiles(n) { S.miles += n; S.milesLifetime += n; if (S.trip) S.trip.miles += n; renderHeader(); }

function dailyCountry() {
  const d = todayStr();
  if (S.dailyPick && S.dailyPick.date === d) return S.dailyPick.cc;
  const pool = COUNTRIES.filter(c => S.regions.includes(c.region) && c.area > 2000).map(c => c.cc).sort();
  const cc = pool[hashStr('radio-passport:' + d) % pool.length];
  S.dailyPick = { date: d, cc }; store.save();
  return cc;
}

// ── layout ───────────────────────────────────────────────────
function buildLayout() {
  setTempUnit(S.settings.units);
  const root = $('#app');
  root.innerHTML = '';
  app.milesEl = h('span.miles-val');
  app.ticketsEl = h('div.tickets');
  const header = h('header.topbar',
    h('div.brand', h('span.brand-mark', '✈'), h('div', h('div.brand-name', 'Radio Passport'), h('div.brand-sub', 'tune in · travel · collect'))),
    app.ticketsEl,
    h('button.miles', { title: 'Miles: click to spend them in Duty Free', on: { click: () => openShop() } }, h('span.miles-icon', '✦'), app.milesEl, h('span.miles-unit', 'mi')),
    h('nav.nav',
      h('button.btn.ghost', { on: { click: () => openAlbum(app) } }, '📔', h('span.nav-label', ' Passport')),
      h('button.btn.ghost', { on: { click: openShop } }, '🛍', h('span.nav-label', ' Duty Free')),
      h('button.btn.ghost.icon', { title: 'Settings & backup', on: { click: openSettings } }, '⚙')),
  );
  app.mapScreen = h('section.screen.map-screen');
  app.tunerScreen = h('section.screen.tuner-screen.hidden');
  app.nowBar = buildNowBar();
  const credits = h('footer.credits', 'Live radio from ', h('a', { href: 'https://www.radio-browser.info', target: '_blank' }, 'Radio Browser'),
    ' · places from ', h('a', { href: 'https://www.wikipedia.org', target: '_blank' }, 'Wikipedia'),
    ' · art from the ', h('a', { href: 'https://www.artic.edu', target: '_blank' }, 'Art Institute of Chicago'), ' & ', h('a', { href: 'https://www.metmuseum.org', target: '_blank' }, 'The Met'),
    ' · weather by ', h('a', { href: 'https://open-meteo.com', target: '_blank' }, 'Open-Meteo'),
    ' · geocoding by Open-Meteo · country facts from ', h('a', { href: 'https://github.com/mledoze/countries', target: '_blank' }, 'world-countries'),
    ' (the open dataset behind REST Countries)',
    ' · holidays by ', h('a', { href: 'https://date.nager.at', target: '_blank' }, 'Nager.Date'),
    ' · map: Natural Earth');
  root.append(header, h('main', app.mapScreen, app.tunerScreen), credits, app.nowBar);
  buildMapScreen();
  renderHeader();
}

function renderHeader() {
  app.milesEl.textContent = fmt(S.miles);
  app.ticketsEl.innerHTML = '';
  if (S.trip) {
    for (let i = 0; i < S.trip.ticketsMax; i++) app.ticketsEl.append(h('span.ticket' + (i < S.trip.tickets ? '' : '.used'), { title: i < S.trip.tickets ? 'Travel ticket' : 'Used' }, '🎫'));
  } else app.ticketsEl.append(h('span.no-trip', 'No trip in progress'));
  document.documentElement.style.setProperty('--cover', COVERS[S.cosmetics.cover].color);
  document.documentElement.style.setProperty('--cover-accent', COVERS[S.cosmetics.cover].accent);
  document.documentElement.style.setProperty('--ink', INKS[S.cosmetics.ink].color);
}

// ── now playing bar ──────────────────────────────────────────
function buildNowBar() {
  const name = h('div.np-name', 'Nothing playing');
  const sub = h('div.np-sub', 'Pick a country on the map to start');
  const flagBox = h('div.np-flag');
  const lamp = h('div.lamp');
  const vol = h('input.np-vol', { type: 'range', min: 0, max: 1, step: 0.01, value: S.settings.volume, 'aria-label': 'Volume' });
  const mute = h('button.btn.ghost.icon', { title: 'Mute (M)' }, S.settings.muted ? '🔇' : '🔊');
  const stop = h('button.btn.ghost.icon.np-stop.hidden', { title: 'Stop replay' }, '■');
  audio.setVolume(S.settings.volume); audio.setMuted(S.settings.muted);
  vol.addEventListener('input', () => { audio.unlock(); audio.setVolume(+vol.value); S.settings.volume = +vol.value; if (S.settings.muted && +vol.value > 0) toggleMute(false); store.save(); });
  const toggleMute = (v = !S.settings.muted) => { S.settings.muted = v; audio.setMuted(v); mute.textContent = v ? '🔇' : '🔊'; store.save(); };
  mute.addEventListener('click', () => { audio.unlock(); toggleMute(); });
  window.addEventListener('keydown', e => { if ((e.key === 'm' || e.key === 'M') && !e.target.closest('input,textarea')) toggleMute(); });
  stop.addEventListener('click', () => stopReplay());
  audio.on(ev => {
    const st = ev.station || audio.station;
    const hideName = app.tuner && S.trip && S.trip.current && S.trip.current.mystery && !S.trip.current.revealed && st && !app.replaying;
    lamp.className = 'lamp ' + ev.status;
    flagBox.innerHTML = '';
    if (st && !hideName) flagBox.append(flag(st.cc, 28));
    const label = { connecting: 'tuning in…', live: 'on air', buffering: 'buffering…', dead: 'dead signal', lost: 'signal lost', blocked: 'click to allow audio', idle: '', static: 'static' }[ev.status] || '';
    if (st) {
      name.textContent = hideName ? 'Mystery station' : st.name;
      sub.textContent = [hideName ? null : (st.state || (byCC[st.cc] || {}).name), label].filter(Boolean).join(' · ');
    } else { name.textContent = app.tuner ? 'Static' : 'Nothing playing'; sub.textContent = app.tuner ? 'Between stations' : ''; }
    stop.classList.toggle('hidden', !app.replaying);
    if (app.replaying && (ev.status === 'dead' || ev.status === 'lost')) {
      toast(`${app.replaying.name} is off the air right now. Try again later.`, { icon: '📻' });
      setTimeout(() => { if (app.replaying) stopReplay(); }, 1200);
    }
  });
  return h('div.nowbar', lamp, flagBox, h('div.np-text', name, sub), h('div.np-controls', stop, mute, vol));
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
  if (app.tuner && !app.tunerScreen.classList.contains('hidden')) app.tuner.resume();
}
app.replay = replayPostcard;
app.showPlace = cc => { showMap(); app.map.focusCountry(cc); setTimeout(() => onMapPick(cc), 650); };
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
    toast(i >= 0 ? `Removed from favorites` : `♥ Saved to favorites: ${item.name || (item.art && item.art.title) || ''}`, { icon: i >= 0 ? '♡' : '♥', ms: 2200 });
    if (kind === 'places') { renderSide(); }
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
    h('h2', '🎵 What\'s this song?'),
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

// ── map screen ───────────────────────────────────────────────
function buildMapScreen() {
  const mapBox = h('div.map-box');
  app.side = h('aside.side');
  app.guessBanner = h('div.guess-banner.hidden');
  const zoomBtns = h('div.map-zoom',
    h('button.btn.ghost.icon', { title: 'Zoom in', on: { click: () => app.map.zoomBy(0.7) } }, '+'),
    h('button.btn.ghost.icon', { title: 'Zoom out', on: { click: () => app.map.zoomBy(1.4) } }, '−'),
    h('button.btn.ghost.icon', { title: 'Whole world', on: { click: () => app.map.zoomToRegion(null) } }, '◎'));
  app.regionBar = h('div.region-bar');
  mapBox.append(app.guessBanner, zoomBtns);
  app.mapScreen.append(h('div.map-col', app.regionBar, mapBox), app.side);
  app.map = new WorldMap(mapBox, { onPick: onMapPick, onHover: mapTipInfo });
  renderMap();
  renderSide();
  app.map.zoomToRegion('europe');
  // refresh night shading / holiday list occasionally
  setInterval(() => { if (!app.mapScreen.classList.contains('hidden')) renderMap(); }, 60e3);
  api.getHolidaysWorldwide(todayStr()).then(m => { app.holidaysToday = m || {}; renderMap(); renderSide(); });
}

function renderMap(extra = {}) {
  app.map.update({
    regions: S.regions, visited: visitedCounts(), featured: dailyCountry(), holidays: app.holidaysToday,
    night: S.upgrades.ferry > 0, current: S.trip && S.trip.current && (!S.trip.current.mystery || S.trip.current.revealed) ? S.trip.current.cc : null,
    ...extra,
  });
  app.regionBar.innerHTML = '';
  for (const [id, r] of Object.entries(REGIONS)) {
    const open = S.regions.includes(id);
    app.regionBar.append(h('button.region-chip' + (open ? '' : '.locked'), { on: { click: () => app.map.zoomToRegion(id) }, title: open ? r.name : `${r.name}: locked. Unlock in Duty Free` }, open ? '' : '🔒 ', r.name));
  }
}

function mapTipInfo(cc) {
  const c = byCC[cc]; if (!c) return null;
  const lines = [];
  const n = visitedCounts()[cc];
  if (!S.regions.includes(c.region)) lines.push(h('div.tip-line.lock', `🔒 ${REGIONS[c.region].name} is locked`));
  if (dailyCountry() === cc) lines.push(h('div.tip-line.gold', `★ Today's featured country (+${CONFIG.BONUS_DAILY_COUNTRY} mi)`));
  if (app.holidaysToday[cc]) lines.push(h('div.tip-line', `🎉 Holiday today: ${app.holidaysToday[cc]}`));
  if (S.upgrades.ferry && isNightAt(c.lat, c.lng)) lines.push(h('div.tip-line', '🌙 Night there now'));
  lines.push(h('div.tip-line.dim', n ? `${n} stamp${n > 1 ? 's' : ''} collected` : 'Not visited yet'));
  return h('div', lines);
}

function renderSide() {
  const s = app.side; s.innerHTML = '';
  const t = S.trip;
  // Trip card
  const trip = h('div.card.trip-card');
  if (!t) {
    trip.append(h('h3', 'Ready for a trip?'),
      h('p', `Each trip comes with ${store.ticketsPerTrip()} travel tickets. Spend one to fly somewhere, then turn the dial to find live broadcasts.`),
      h('button.btn.big', { on: { click: () => { startTrip(); toast('Bon voyage! Pick a country on the map.', { icon: '🧳' }); } } }, '🧳 Start a new trip'));
  } else {
    const cur = t.current;
    trip.append(h('h3', `Trip #${t.number}`),
      h('div.trip-stats', h('span', `🎫 ${t.tickets}/${t.ticketsMax} tickets`), h('span', `🖃 ${t.stamps.length} stamps`), h('span', `✦ ${fmt(t.miles)} mi`)));
    if (cur) {
      const hidden = cur.mystery && !cur.revealed;
      trip.append(h('button.btn.big', { on: { click: () => showTuner() } }, hidden ? '📻 Back to the mystery dial' : ['📻 Back to the dial in ', (byCC[cur.cc] || {}).name]));
    }
    trip.append(h('p.dim', t.tickets > 0 ? 'Click any unlocked country to fly there.' : 'Out of tickets. Finish listening, then head home to wrap up the trip.'));
    if (S.settings.explorer && t.tickets > 0) trip.append(h('button.btn.ghost.wide', { on: { click: mysteryFlight } }, '❓ Mystery flight (Explorer Mode)'));
    trip.append(h('button.btn.ghost.wide', { on: { click: endTripPrompt } }, '🏠 Head home & end trip'));
  }
  s.append(trip);

  // Today card
  const d = dailyCountry(), dc = byCC[d];
  const today = h('div.card.today-card', h('h3', 'Today'), h('div.dim', new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })));
  const doneToday = S.dailyVisits.includes(todayStr());
  today.append(h('div.featured', { on: { click: () => { app.map.focusCountry(d); onMapPick(d); } } },
    flag(d, 40, dc.flag), h('div', h('div.feat-label', '★ Featured country'), h('div.feat-name', dc.name),
      h('div.dim', doneToday ? '✓ Bonus collected today' : `+${CONFIG.BONUS_DAILY_COUNTRY} miles for a stamp here today`))));
  const hol = Object.entries(app.holidaysToday);
  if (hol.length) {
    today.append(h('div.hol-title', '🎉 Public holidays today'));
    const ul = h('div.hol-list');
    for (const [cc, name] of hol.slice(0, 12)) {
      const c = byCC[cc]; if (!c) continue;
      ul.append(h('button.hol', { title: name, on: { click: () => { app.map.focusCountry(cc); onMapPick(cc); } } }, flag(cc, 20, c.flag), ' ', c.name, h('span.dim', ` · ${name}`)));
    }
    today.append(ul);
  } else today.append(h('div.dim.small', 'No public holidays found for today.'));
  s.append(today);

  // Collection snapshot
  const done = Object.keys(S.completedSets).length;
  const countries = new Set(S.postcards.map(p => p.cc)).size;
  s.append(h('div.card.snap-card', h('h3', 'Your passport'),
    h('div.snap', h('div', h('b', S.postcards.length), h('span', 'stamps')), h('div', h('b', countries), h('span', 'countries')), h('div', h('b', `${done}/${SETS.length}`), h('span', 'sets'))),
    h('button.btn.ghost.wide', { on: { click: () => openAlbum(app) } }, '📔 Open passport')));
  // offer the app, once there's a reason to come back to it
  const how = installMode();
  if (S.postcards.length && !S.settings.installHintDismissed && (how === 'prompt' || how === 'ios')) {
    s.append(h('div.card.install-card',
      h('button.modal-x', { title: 'Not now', 'aria-label': 'Not now', on: { click: () => { S.settings.installHintDismissed = true; store.save(); renderSide(); } } }, '×'),
      h('h3', '📲 Get the app'),
      h('p.dim.small', 'Put Radio Passport on your home screen: its own icon, full screen, no browser bars.'),
      h('button.btn.wide', { on: { click: installApp } }, how === 'ios' ? 'Show me how' : 'Install Radio Passport')));
  }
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
    if (outcome === 'accepted') toast('Installed! Look for the radio on your home screen.', { icon: '📲', ms: 5000 });
    renderSide();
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
document.addEventListener('rp:installable', () => { if (app.side) renderSide(); });

function onMapPick(cc) {
  audio.unlock();
  if (app.guessing) return app.guessing(cc);
  const c = byCC[cc]; if (!c) return;
  const t = S.trip;
  const locked = !S.regions.includes(c.region);
  const isCurrent = t && t.current && t.current.cc === cc && (!t.current.mystery || t.current.revealed);
  const body = [h('div.fly-head', flag(cc, 56, c.flag), h('div', h('h2', c.name, ' ', heart('places', () => ({ id: cc, name: c.name }))), h('div.dim', `${c.capital ? c.capital + ' · ' : ''}${REGIONS[c.region].name}`)))];
  const badges = h('div.badges');
  if (dailyCountry() === cc) badges.append(h('span.badge.gold', `★ Featured today +${CONFIG.BONUS_DAILY_COUNTRY} mi`));
  if (app.holidaysToday[cc]) badges.append(h('span.badge', `🎉 ${app.holidaysToday[cc]}`));
  const n = visitedCounts()[cc]; if (n) badges.append(h('span.badge', `🖃 ${n} collected`));
  if (S.upgrades.ferry && isNightAt(c.lat, c.lng)) badges.append(h('span.badge.night', '🌙 Night-time'));
  body.push(badges);
  let m;
  const actions = h('div.row.end');
  if (locked) {
    const cost = regionCost();
    body.push(h('p', `${REGIONS[c.region].name} isn't on your route map yet.`));
    actions.append(h('button.btn' + (S.miles >= cost ? '' : '.disabled'), { disabled: S.miles < cost, on: { click: () => { buyRegion(c.region); m.close(); onMapPick(cc); } } }, `🔓 Unlock ${REGIONS[c.region].name} · ${fmt(cost)} mi`));
  } else if (isCurrent) {
    actions.append(h('button.btn', { on: { click: () => { m.close(); showTuner(); } } }, '📻 Back to the dial'));
  } else if (t && t.tickets <= 0) {
    body.push(h('p', 'You are out of tickets for this trip. Head home to finish it and start a fresh one.'));
    actions.append(h('button.btn', { on: { click: () => { m.close(); endTripPrompt(); } } }, '🏠 Head home'));
  } else {
    if (!t) body.push(h('p.dim', `This starts a new trip with ${store.ticketsPerTrip()} tickets.`));
    actions.append(h('button.btn', { on: { click: () => { m.close(); flyTo(cc); } } }, `✈ Fly here · 1 ticket`));
  }
  body.push(actions);
  m = modal(body, { cls: 'small fly-modal' });
}

// ── trips ────────────────────────────────────────────────────
function startTrip() {
  S.tripCount += 1;
  const before = {}; for (const set of SETS) before[set.id] = setProgress(set, S.postcards).have;
  S.trip = { id: 't' + Date.now(), number: S.tripCount, startedAt: new Date().toISOString(), tickets: store.ticketsPerTrip(), ticketsMax: store.ticketsPerTrip(), stamps: [], miles: 0, legs: [], setsBefore: before, setsCompleted: [], current: null };
  store.save(); renderHeader(); renderSide();
}

async function flyTo(cc, { mystery = false } = {}) {
  if (!S.trip) startTrip();
  if (S.trip.tickets <= 0) return;
  const c = byCC[cc];
  const wait = toast(mystery ? 'Checking the airwaves at a secret destination…' : `Checking the airwaves over ${c.name}…`, { icon: '📡', ms: 2500 });
  const list = await api.getStations(cc);
  if (list === null) { toast('The radio directory is unreachable right now. Your ticket is safe. Try again in a moment.', { icon: '📵', ms: 5000 }); return false; }
  if (!list.length) { if (!mystery) toast(`No playable live streams in ${c.name} right now. Ticket not used.`, { icon: '📻', ms: 4500 }); return false; }
  const n = store.stationsPerDial();
  const stations = api.pickStations(list, n, collectedSet());
  const from = S.trip.current ? S.trip.current.cc : (S.trip.legs[S.trip.legs.length - 1] || null);
  S.trip.tickets -= 1;
  S.trip.legs.push(cc);
  S.trip.current = { cc, mystery, revealed: !mystery, guesses: [], guessedRight: false, stations, freqs: assignFrequencies(stations.length), lock: {}, dead: {}, found: {}, stamped: [], landedAt: new Date().toISOString() };
  store.save(); renderHeader(); renderSide();
  if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
  audio.stopStream(); audio.setStatic(0);
  if (!mystery) await app.map.flight(from, cc);
  showTuner();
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
  toast('The mystery airline is grounded right now. Try again soon.', { icon: '🛬' });
}

function endTripPrompt() {
  const t = S.trip; if (!t) return;
  if (t.tickets > 0) {
    confirmBox('Head home?', `You still have ${t.tickets} unused ticket${t.tickets > 1 ? 's' : ''}. Everything you stamped stays in your passport either way.`, 'Head home', 'Keep traveling')
      .then(ok => ok && endTrip());
  } else endTrip();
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
  showMap(); renderHeader(); renderSide(); renderMap();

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

// ── tuner screen ─────────────────────────────────────────────
function showMap() {
  app.mapScreen.classList.remove('hidden');
  app.tunerScreen.classList.add('hidden');
  if (app.tuner) app.tuner.setActive(false);
  renderMap(); renderSide();
}

function showTuner() {
  const cur = S.trip && S.trip.current;
  if (!cur) return showMap();
  app.mapScreen.classList.add('hidden');
  app.tunerScreen.classList.remove('hidden');
  if (!app.tuner) buildTuner(); else { app.tuner.setActive(true); app.tuner.setExplorer(cur.mystery && !cur.revealed); }
  renderPlaceCard();
}

function buildTuner() {
  const cur = S.trip.current;
  app.tunerScreen.innerHTML = '';
  app.placeCard = h('div.place-card');
  const back = h('button.btn.ghost', { on: { click: showMap } }, '🗺 Map');
  const radioBox = h('div.radio-box');
  app.tunerScreen.append(h('div.tuner-top', back, app.placeCard), radioBox);
  app.tuner = new Tuner(radioBox, {
    stations: cur.stations, freqs: cur.freqs, lock: cur.lock, dead: cur.dead, found: cur.found || (cur.found = {}),
    stamped: new Set(cur.stamped), collected: collectedSet(),
    scanner: S.upgrades.scanner > 0, explorer: cur.mystery && !cur.revealed,
    onStamp: st => stamp(st),
    isFav: st => app.fav.has('stations', st.uuid),
    onFav: st => app.fav.toggle('stations', stationFav(st)),
    onSong: st => songMoment(st),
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
  // persist lock progress now and then
  clearInterval(app._saveLoop);
  app._saveLoop = setInterval(() => { if (S.trip && S.trip.current) store.save(); }, 5000);
  // place info (async; each part optional)
  loadPlace(cur);
}

async function loadPlace(cur) {
  cur.info = null;
  const info = await api.getCountryInfo(cur.cc);
  if (S.trip.current !== cur) return;
  app.place = { info };
  renderPlaceCard();
  const [wx, ] = await Promise.all([api.getWeather(info.capLat, info.capLng)]);
  if (S.trip.current !== cur) return;
  app.place.wx = wx;
  const lt = api.localTime(wx, info);
  app.place.holiday = lt ? await api.holidayOn(cur.cc, lt.date) : null;
  if (S.trip.current !== cur) return;
  renderPlaceCard();
}

function renderPlaceCard() {
  const cur = S.trip && S.trip.current; if (!cur || !app.placeCard) return;
  const c = byCC[cur.cc];
  const pc = app.placeCard; pc.innerHTML = '';
  const hidden = cur.mystery && !cur.revealed;
  const t = S.trip;
  if (hidden) {
    pc.append(h('div.place-flag.mystery', '?'), h('div.place-main', h('div.place-name', 'Somewhere…'),
      h('div.place-sub', `Listen closely. ${3 - cur.guesses.length > 0 ? `${3 - cur.guesses.length} guess${3 - cur.guesses.length > 1 ? 'es' : ''} for bonus miles` : ''}`)),
      h('button.btn', { on: { click: startGuess } }, '🧭 Guess the country'));
  } else {
    const p = app.place || {};
    const info = p.info;
    const lt = api.localTime(p.wx, info);
    const wxIcon = p.wx ? (p.wx.kind === 'clear' && !p.wx.isDay ? api.WEATHER_ICON.clearNight : api.WEATHER_ICON[p.wx.kind]) : '';
    pc.append(h('div.place-flag', flag(cur.cc, 64, c.flag)),
      h('div.place-main',
        h('div.place-name', c.name, heart('places', () => ({ id: cur.cc, name: c.name })), cur.guessedRight ? h('span.badge.gold', '👂 guessed!') : null),
        h('div.place-sub', [info && info.capital ? `Capital: ${info.capital}` : null, lt ? `🕰 ${lt.label} local` : null,
          p.wx ? `${wxIcon} ${p.wx.desc}, ${temp(p.wx.temp)}` : null].filter(Boolean).join('  ·  ')),
        h('div.badges',
          dailyCountry() === cur.cc && !S.dailyVisits.includes(todayStr()) ? h('span.badge.gold', `★ Featured today: +${CONFIG.BONUS_DAILY_COUNTRY} mi on your first stamp`) : null,
          p.holiday ? h('span.badge', `🎉 Holiday: ${p.holiday.name}`) : null)));
  }
  pc.append(h('div.place-trip', h('div.dim', `🎫 ${t.tickets} left`),
    t.tickets > 0 ? h('button.btn.ghost', { on: { click: showMap } }, '✈ Fly onward') : h('button.btn.ghost', { on: { click: endTripPrompt } }, '🏠 Head home')));
}

// ── Explorer mode guessing ───────────────────────────────────
function startGuess() {
  const cur = S.trip.current;
  app.mapScreen.classList.remove('hidden');
  app.tunerScreen.classList.add('hidden');
  if (app.tuner) app.tuner.setActive(false, { keepStatic: false });
  app.guessBanner.classList.remove('hidden');
  const left = () => 3 - cur.guesses.length;
  const banner = () => {
    app.guessBanner.innerHTML = '';
    app.guessBanner.append(h('span', `🧭 Where is this broadcast from? Click a country. ${left() > 0 ? `(${left()} bonus guess${left() > 1 ? 'es' : ''} left)` : ''}`),
      h('button.btn.ghost', { on: { click: finish } }, 'Back to the radio'));
  };
  const finish = () => {
    app.guessing = null;
    app.guessBanner.classList.add('hidden');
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
      toast(`Yes! It's ${byCC[cc].name}.${bonus ? ` +${bonus} miles` : ''}`, { icon: '🎯', ms: 4000 });
      reveal(); finish();
      return;
    }
    cur.guesses.push(cc);
    store.save();
    renderMap({ mode: 'guess', guessed: cur.guesses });
    if (cur.guesses.length >= 3) {
      cur.revealed = true; store.save();
      toast(`Not quite: it was ${byCC[cur.cc].name}. Still yours to stamp!`, { icon: '🗺', ms: 4500 });
      reveal(); finish();
    } else { toast(`Not ${byCC[cc].name}. Listen again and try once more.`, { icon: '👂' }); banner(); }
  };
}
function reveal() {
  if (app.tuner) app.tuner.setExplorer(false);
  loadPlace(S.trip.current);
  renderSide();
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
  const dev = modal(h('div.developing', h('div.dev-stamp', '🖃'), h('p', 'Developing your postcard…')), { cls: 'small', dismissable: false });
  const info = await api.getCountryInfo(cur.cc);
  const lat = st.geo ? st.geo[0] : info.capLat, lng = st.geo ? st.geo[1] : info.capLng;
  const [wx, wiki, art] = await Promise.all([
    withTimeout(api.getWeather(lat, lng), 8000),
    withTimeout(api.getWiki(st.state, info.name || c.name), 8000),
    withTimeout(api.getArtwork(info.name || c.name, st.uuid, st.state), 12000),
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
  const lines = [[`${cap(st.rarity)} station`, CONFIG.MILES_BY_RARITY[st.rarity]]];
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
  renderHeader(); renderPlaceCard();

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
  if (done.length) setTimeout(() => done.forEach((s, i) => setTimeout(() => toast(`Set complete: ${s.name}! +${s.reward} mi`, { icon: s.icon, ms: 5000 }), i * 600)), 900);
}

// ── shop ─────────────────────────────────────────────────────
function buyRegion(r) {
  const cost = regionCost();
  if (S.miles < cost || S.regions.includes(r)) return;
  S.miles -= cost; S.regions.push(r); store.save();
  toast(`${REGIONS[r].name} added to your route map!`, { icon: '🗺' });
  renderHeader(); renderMap(); renderSide();
}

function openShop() {
  let m;
  const body = h('div.shop');
  const render = () => {
    body.innerHTML = '';
    body.append(h('div.shop-head', h('h2', '🛍 Duty Free'), h('div.miles.big', h('span.miles-icon', '✦'), fmt(S.miles), h('span.miles-unit', 'mi'))));
    const item = (icon, name, desc, cost, owned, onBuy, extra) => h('div.shop-item' + (owned ? '.owned' : ''),
      h('div.shop-icon', icon), h('div.shop-text', h('b', name), h('div.dim', desc), extra || null),
      owned ? h('span.owned-tag', owned === true ? 'Owned' : owned)
        : h('button.btn' + (S.miles >= cost ? '' : '.disabled'), { disabled: S.miles < cost, on: { click: () => { if (S.miles < cost) return; S.miles -= cost; onBuy(); store.save(); renderHeader(); renderSide(); renderMap(); render(); } } }, `${fmt(cost)} mi`));

    body.append(h('h3', 'Upgrades'));
    for (const [id, u] of Object.entries(UPGRADES)) {
      const lvl = S.upgrades[id], max = u.costs.length;
      const pips = max > 1 ? h('div.pips', Array.from({ length: max }, (_, i) => h('span.pip' + (i < lvl ? '.on' : '')))) : null;
      body.append(item(u.icon, u.name, u.desc, u.costs[lvl], lvl >= max ? (max > 1 ? 'Maxed' : true) : false, () => {
        S.upgrades[id]++; toast(`${u.name} acquired!`, { icon: u.icon });
        if (S.trip && id === 'tickets') { S.trip.tickets++; S.trip.ticketsMax++; }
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
        if (own) { S.cosmetics.cover = id; } else if (S.miles >= c.cost) { S.miles -= c.cost; S.cosmetics.ownedCovers.push(id); S.cosmetics.cover = id; toast(`New cover: ${c.name}`, { icon: '📔' }); } else return;
        store.save(); renderHeader(); render();
      } } }, h('div.mini-cover', { style: { background: c.color, color: c.accent } }, '✈'), h('div.sw-name', c.name), h('div.dim.small', own ? (sel ? 'In use' : 'Owned') : `${fmt(c.cost)} mi`)));
    }
    body.append(covers, h('h3', 'Stamp inks'));
    const inks = h('div.swatches');
    for (const [id, c] of Object.entries(INKS)) {
      const own = S.cosmetics.ownedInks.includes(id), sel = S.cosmetics.ink === id;
      inks.append(h('button.swatch' + (sel ? '.selected' : ''), { title: c.name, on: { click: () => {
        if (own) { S.cosmetics.ink = id; } else if (S.miles >= c.cost) { S.miles -= c.cost; S.cosmetics.ownedInks.push(id); S.cosmetics.ink = id; toast(`New ink: ${c.name}`, { icon: '🖋' }); } else return;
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
      m.close(); buildLayout(); toast(`Passport imported: ${S.postcards.length} stamps.`, { icon: '📥' });
    } catch (e) { toast('Import failed: ' + e.message, { icon: '⚠️', ms: 5000 }); }
  });
  const explorer = h('input', { type: 'checkbox', checked: S.settings.explorer });
  explorer.addEventListener('change', () => { S.settings.explorer = explorer.checked; store.save(); renderSide(); });
  const units = h('select', { on: { change: e => { S.settings.units = e.target.value; setTempUnit(S.settings.units); store.save(); renderPlaceCard(); } } },
    h('option', { value: 'F', selected: S.settings.units !== 'C' }, '°F (Fahrenheit)'), h('option', { value: 'C', selected: S.settings.units === 'C' }, '°C (Celsius)'));
  const m = modal([
    h('h2', '⚙ Settings & backup'),
    h('label.toggle.units', h('div', h('b', 'Temperature'), h('div.dim', 'For weather on the radio and on your postcards.')), units),
    h('label.toggle', explorer, h('div', h('b', 'Explorer Mode'), h('div.dim', 'Adds “Mystery flights”: you land somewhere unknown, listen, and guess the country on the map for bonus miles before stamping.'))),
    h('h3', '📲 App'),
    (() => { const how = installMode(); return h('div.row',
      how === 'installed' ? h('span.dim', 'You\'re using the installed app. ✓')
        : h('button.btn', { on: { click: () => { if (installMode() !== 'prompt') m.close(); installApp(); } } }, '📲 Install Radio Passport'),
      how === 'installed' ? null : h('span.dim.small', 'Its own icon, full screen, opens even without a connection.')); })(),
    h('h3', 'Backup'),
    h('p.dim', 'Your passport saves itself automatically after every change, in this browser\'s own storage for this site (localStorage, not cookies). It stays put between visits and restarts. You do not need to export after every session.'),
    h('p.dim', 'It can be lost if you clear this site\'s data or browsing history, use a private/incognito window, or switch browser or device. Each copy of the game (the website, or index.html on your computer) also keeps its own separate save. An exported file is your safety net, and how you move a passport between them.'),
    h('p.small', storageLine()),
    h('div.row',
      h('button.btn', { on: { click: () => { store.exportPassport(); toast('Passport exported.', { icon: '💾' }); } } }, '💾 Export passport'),
      h('button.btn.ghost', { on: { click: () => file.click() } }, '📥 Import passport'), file),
    h('h3', 'Housekeeping'),
    h('div.row',
      h('button.btn.ghost', { on: { click: () => { api.purgeCache(); toast('API cache cleared.', { icon: '🧹' }); } } }, '🧹 Clear API cache'),
      h('button.btn.ghost.danger', { on: { click: async () => {
        if (!await confirmBox('Reset passport?', 'This erases every stamp, mile and upgrade in this browser. Export first if you want a copy.', 'Erase everything')) return;
        if (!await confirmBox('Really erase?', 'There is no undo.', 'Yes, erase')) return;
        if (app.tuner) { app.tuner.destroy(); app.tuner = null; }
        audio.stopAll(); S = store.resetPassport(); m.close(); buildLayout();
      } } }, 'Reset passport')),
    h('h3', 'About'),
    h('p.dim.small', 'Every station is a real live stream listed in the community-run Radio Browser directory. Streams that don\'t start become “dead signals” and play static. Nothing is simulated.'),
  ], { cls: 'settings' });
}

function storageLine() {
  const last = S.lastExport ? new Date(S.lastExport) : null;
  const since = S.postcards.length - (S.stampsAtExport || 0);
  return last ? `Last backup: ${last.toLocaleDateString()} (${since} new stamp${since === 1 ? '' : 's'} since).` : 'No backup exported yet.';
}

// ── boot ─────────────────────────────────────────────────────
function boot() {
  buildLayout();
  // resume a trip in progress
  if (S.trip && S.trip.current) {
    toast(`Welcome back! Your trip is still on.`, { icon: '🧳' });
  }
  // gentle backup reminder: only when there's something new worth saving
  const since = S.postcards.length - (S.stampsAtExport || 0);
  const age = S.lastExport ? (Date.now() - new Date(S.lastExport)) / 864e5 : Infinity;
  if (since >= 5 && age > CONFIG.BACKUP_REMINDER_DAYS) {
    setTimeout(() => toast(`${since} stamps since your last backup. ⚙ Settings → Export passport keeps them safe.`, { icon: '💾', ms: 6000 }), 1500);
  }
  // first-time hint
  if (!S.postcards.length && !S.trip) {
    setTimeout(() => {
      const m = modal([
        h('div.welcome-stamp', 'RADIO', h('br'), 'PASSPORT'),
        h('h2', 'Welcome aboard'),
        h('p', 'Travel the world by tuning into real live radio. Fly to a country, turn the dial through the static, and when a broadcast catches your ear, stay a while. Once the signal locks, stamp it into your passport.'),
        h('p.dim', 'No timers, no way to lose. Collect postcards, complete album pages, earn miles for upgrades and new regions.'),
        h('div.row.end', h('button.btn.big', { on: { click: () => { audio.unlock(); m.close(); startTrip(); } } }, '🧳 Start my first trip')),
      ], { cls: 'small welcome' });
    }, 300);
  }
}
document.addEventListener('pointerdown', () => { audio.unlock(); store.askPersistentStorage(); }, { once: true });
boot();

export { app };
