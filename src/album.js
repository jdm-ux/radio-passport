// The passport album: a browsable book of ID page, honors, set pages and postcards.
import { SETS, setProgress, GENRE_LABEL, cap } from './sets.js';
import { INKS, COVERS, REGIONS, CONFIG } from './config.js';
import { getState } from './store.js';
import { h, fmt, flag, modal, temp, icon } from './ui.js';
import { audio } from './audio.js';
import { byCC } from './map.js';
import { COUNTRIES } from './worlddata.js';

const RARITY_MARK = { common: '●', uncommon: '◆', rare: '★', legendary: '✶' };

/** What a rarity means. It comes from how many people have voted for or played the station in the
 *  Radio Browser directory: the fewer, the rarer. */
export function rarityWhy(r, short = false) {
  const R = CONFIG.RARITY;
  const n = { common: `${R.uncommon} or more`, uncommon: `${R.rare} to ${R.uncommon - 1}`, rare: `${R.legendary} to ${R.rare - 1}`, legendary: `fewer than ${R.legendary}` }[r];
  if (short) return `${n} plays & votes`;
  const lead = { common: 'A well-loved station.', uncommon: 'Known to some.', rare: 'Off the beaten path.', legendary: 'A hidden gem: almost nobody has found it yet.' }[r] || '';
  return `${cap(r)}: ${lead} Rarity counts how often people have played or voted for a station in the Radio Browser directory. This one has ${n}. Rarer stations are a little harder to tune and earn more miles.`;
}

/** ♥ toggle. itemFn builds the saved record (see app.fav in main.js). */
export function heart(kind, itemFn, label = '') {
  const app = window.radioPassport;
  const b = h('button.heart', { type: 'button' });
  const paint = on => { b.textContent = (on ? '♥' : '♡') + (label ? ' ' + label : ''); b.classList.toggle('on', on); b.title = on ? 'Remove from favorites' : 'Add to favorites'; };
  paint(app && app.fav.has(kind, itemFn().id));
  b.addEventListener('click', e => { e.stopPropagation(); paint(app.fav.toggle(kind, itemFn())); });
  return b;
}

export function momentLine(p) {
  const bits = [];
  if (p.localLabel) bits.push(`Heard ${p.localLabel} local`);
  else bits.push(`Heard ${new Date(p.heardAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`);
  if (p.wxDesc) bits.push(p.wxDesc);
  if (p.temp !== null && p.temp !== undefined) bits.push(temp(p.temp));
  return bits.join(' · ');
}

function placeholderArt(p) {
  const c = byCC[p.cc] || {};
  return h('div.art-placeholder', { style: { '--hue': (p.cc.charCodeAt(0) * 37 + p.cc.charCodeAt(1) * 11) % 360 } },
    h('div.ph-sun'), h('div.ph-hills'), h('div.ph-title', 'Greetings from'), h('div.ph-country', p.country || c.name || p.cc));
}

export function artBlock(p, cls = '') {
  if (!p.art || !p.art.image) return placeholderArt(p);
  const img = h('img.art-img' + cls, { src: p.art.image, alt: p.art.title || 'Artwork', loading: 'lazy' });
  img.onerror = () => img.replaceWith(placeholderArt(p));
  return img;
}

function stampEl(p, { big = false } = {}) {
  const ink = INKS[p.ink] || INKS.red;
  const d = new Date(p.heardAt);
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  const name = p.name.length > 22 ? p.name.slice(0, 21) + '…' : p.name;
  // circular text around the stamp
  const id = 'arc' + p.id + (big ? 'b' : '');
  const svg = `<svg viewBox="0 0 120 120" class="stamp-svg">
    <defs><path id="${id}" d="M60,60 m-44,0 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0"/></defs>
    <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" stroke-width="3"/>
    <circle cx="60" cy="60" r="33" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 2"/>
    <text font-size="10.5" font-weight="700" letter-spacing="1.2" fill="currentColor"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${escapeXml(name.toUpperCase())}</textPath></text>
    <text x="60" y="56" text-anchor="middle" font-size="20" font-weight="800" fill="currentColor">${p.cc}</text>
    <text x="60" y="70" text-anchor="middle" font-size="7.5" fill="currentColor">${date}</text>
    <text x="60" y="82" text-anchor="middle" font-size="9" fill="currentColor">${RARITY_MARK[p.rarity] || ''}</text>
  </svg>`;
  const el = h('div.stamp' + (ink.foil ? '.foil' : ''), { html: svg, style: { color: ink.color }, title: `${cap(p.rarity)} · ${p.name}` });
  el.style.setProperty('--rot', ((parseInt(p.id.slice(-3), 36) % 24) - 12) + 'deg');
  return el;
}
function escapeXml(s) { return s.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c])); }

/** Small postcard for album grids & trip summary. */
export function postcardCard(p, { mini = false, onOpen } = {}) {
  const el = h('div.pc' + (mini ? '.mini' : ''), { tabindex: 0, title: 'Open postcard and play live' },
    h('div.pc-art', artBlock(p), h('div.pc-flag', flag(p.cc, 28, (byCC[p.cc] || {}).flag))),
    h('div.pc-body',
      h('div.pc-name', p.name),
      h('div.pc-place', [p.state, p.country].filter(Boolean).join(', ')),
      mini ? null : h('div.pc-moment', momentLine(p))),
    stampEl(p),
    h('div.pc-rarity.r-' + p.rarity, { title: rarityWhy(p.rarity) }, cap(p.rarity)));
  const open = () => (onOpen ? onOpen(p) : openPostcard(p));
  el.addEventListener('click', open);
  el.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
  return el;
}

/** Why this artwork ended up on this postcard. */
export function artWhy(p) {
  const w = p.art && p.art.why, n = w && w.total ? w.total.toLocaleString('en-US') : 'several';
  const pick = p.listened ? 'Picked at random from the pieces you don\'t have yet.' : 'The station\'s ID picks which one, so each station gets its own piece and keeps it. Pieces you already have are skipped.';
  if (!w) return `Chosen from public-domain artworks connected to ${p.country}. Which one is picked comes from the station's ID: random, but always the same for this station.`;
  return {
    city: `Made in ${w.place}, where this station is based. The Art Institute of Chicago has ${n} public-domain piece${w.total === 1 ? '' : 's'} with images from there. ${pick}`,
    origin: `The Art Institute of Chicago lists ${w.place} as this piece's place of origin. It's one of ${n} such public-domain works with images. ${pick}`,
    keyword: `No works in the Art Institute's catalog list ${w.place} as their place of origin, so this one came from a keyword search for “${w.place}” (${n} results). The connection may be loose.`,
    'met-geo': `The Met links this piece to ${w.place} geographically. It's one of ${n} public-domain works with images tied to it. ${pick}`,
    'met-keyword': `This came from a keyword search of The Met's collection for “${w.place}” (${n} results), so the connection may be loose. ${pick}`,
  }[w.kind] || '';
}

export function artInfoPanel(p) {
  const a = p.art;
  const row = (k, v) => v ? h('div.ai-row', h('span', k), h('b', v)) : null;
  return h('div.art-info',
    h('div.ai-title', a.title || 'Untitled'),
    a.artistBio || a.artist ? h('div.ai-artist', a.artistBio || a.artist) : null,
    row('Date', a.date), row('Place of origin', a.origin), row('Medium', a.medium), row('Dimensions', a.dimensions),
    row('Type', [a.classification, a.style].filter(Boolean).map(cap).join(' · ')), row('Department', a.department),
    a.description ? h('p.ai-desc', a.description) : null,
    h('div.ai-why', h('b', 'Why this piece? '), artWhy(p)),
    a.credit ? h('div.ai-credit', a.credit) : null,
    h('a', { href: a.link, target: '_blank', rel: 'noopener' }, `See it at ${a.source} →`));
}

/** The big two-sided postcard (front art + back with details). */
export function renderPostcardFull(p, { animateStamp = false } = {}) {
  const app = window.radioPassport;
  let info = null;
  const toggle = p.art ? h('button.ai-toggle', { on: { click: () => {
    if (!info) { info = artInfoPanel(p); art.insertBefore(info, art.lastChild); }
    const open = art.classList.toggle('info-open');
    toggle.textContent = open ? '✕ Back to the picture' : 'ⓘ About this artwork';
  } } }, 'ⓘ About this artwork') : null;
  const art = h('div.pf-front', artBlock(p),
    p.art ? h('div.art-caption', h('div', h('i', p.art.title || 'Untitled'), p.art.artist ? `, ${p.art.artist}` : '', p.art.date ? ` (${p.art.date})` : ''),
      h('div.cap-row', h('a', { href: p.art.link, target: '_blank', rel: 'noopener' }, p.art.source),
        h('span.cap-btns', heart('art', () => ({ id: p.id, art: p.art, cc: p.cc, country: p.country, station: p.name, name: p.art.title })), toggle)))
      : h('div.art-caption', 'No public-domain artwork found for this postcard.'));
  const stamp = stampEl(p, { big: true });
  if (animateStamp) { stamp.classList.add('thunk'); setTimeout(() => audio.thunk && audio.thunk(), 520); }
  const blurb = p.wiki && p.wiki.extract ? (p.wiki.extract.length > 360 ? p.wiki.extract.slice(0, 350).replace(/\s+\S*$/, '') + '…' : p.wiki.extract) : '';
  const back = h('div.pf-back',
    h('div.pf-corner', stamp, h('div.postage', flag(p.cc, 40, (byCC[p.cc] || {}).flag), h('span', cap(p.rarity)))),
    h('div.pf-to', 'Greetings from'),
    h('div.pf-name', p.name),
    h('div.pf-place', [p.state, p.country].filter(Boolean).join(', ')),
    h('div.pf-moment', momentLine(p), p.holiday ? ` · 🎉 ${p.holiday}` : ''),
    blurb ? h('div.pf-blurb', blurb, ' ', p.wiki.url ? h('a', { href: p.wiki.url, target: '_blank', rel: 'noopener' }, 'Wikipedia →') : null) : null,
    h('div.pf-tags', (p.genres || []).map(g => h('span.tag', GENRE_LABEL[g] || g)), (p.languages || []).map(l => h('span.tag.lang', cap(l)))),
    h('p.pf-rarity', h('span.rarity-mark', RARITY_MARK[p.rarity] || ''), ' ', rarityWhy(p.rarity)),
    h('div.pf-actions',
      h('button.btn', { on: { click: () => app && app.replay(p) } }, '▶ Play live'),
      heart('stations', () => ({ id: p.uuid, name: p.name, url: p.url, cc: p.cc, state: p.state, homepage: p.homepage || '' }), 'Favorite'),
      h('button.btn.ghost', { on: { click: () => app && app.shareStation(p) } }, icon('share'), ' Share'),
      p.homepage ? h('a.btn.ghost', { href: p.homepage, target: '_blank', rel: 'noopener' }, 'Station website') : null,
      h('span.dim.small', `✦ ${p.miles} mi`)),
  );
  return h('div.postcard-full', art, back);
}

export function openPostcard(p) {
  const app = window.radioPassport;
  if (app) app.replay(p);
  modal(renderPostcardFull(p), { cls: 'postcard-modal' });
}

// ── album book ───────────────────────────────────────────────
const TABS = [['id', 'Identity'], ['sets', 'Sets'], ['places', 'Countries'], ['cards', 'Postcards'], ['art', 'Gallery'], ['favs', 'Favorites']];
export function openAlbum() {
  const S = getState();
  const single = () => window.innerWidth < 900;
  const pages = buildPages(S, !single());
  let idx = 0; // index of the left page in the spread
  const left = h('div.page.pg-left'), right = h('div.page.pg-right');
  const book = h('div.book', left, h('div.spine'), right);
  const pageNo = h('span.page-no');
  const prev = h('button.btn.ghost', { on: { click: () => go(-1) } }, '◀');
  const next = h('button.btn.ghost', { on: { click: () => go(1) } }, '▶');
  const firstOf = kind => pages.findIndex(p => p.kind === kind);
  const tabs = h('div.album-tabs',
    TABS.map(([k, label]) =>
      h('button.tab', { on: { click: () => { const i = firstOf(k); if (i >= 0) jump(i); } } }, label)));
  const cover = COVERS[S.cosmetics.cover];
  const wrap = h('div.album', { style: { '--cover': cover.color, '--cover-accent': cover.accent } }, tabs, book, h('div.album-nav', prev, pageNo, next));

  const render = () => {
    const step = single() ? 1 : 2;
    if (!single() && idx % 2) idx--;
    left.innerHTML = ''; right.innerHTML = '';
    left.append(pages[idx] ? pages[idx].render() : blank());
    right.classList.toggle('hidden', single());
    if (!single()) right.append(pages[idx + 1] ? pages[idx + 1].render() : blank());
    pageNo.textContent = single() ? `${idx + 1} / ${pages.length}` : `${idx + 1}–${Math.min(idx + 2, pages.length)} / ${pages.length}`;
    prev.disabled = idx === 0; next.disabled = idx + step >= pages.length;
    tabs.querySelectorAll('.tab').forEach((t, i) => t.classList.toggle('on', pages[idx] && pages[idx].kind === TABS[i][0]));
  };
  const go = dir => {
    const step = single() ? 1 : 2, n = idx + dir * step;
    if (n < 0 || n >= pages.length) return;
    flip(dir, () => { idx = n; render(); });
  };
  const jump = i => { flip(i > idx ? 1 : -1, () => { idx = single() ? i : i - (i % 2); render(); }); };
  const flip = (dir, swap) => {
    book.classList.remove('flip-next', 'flip-prev'); void book.offsetWidth;
    book.classList.add(dir > 0 ? 'flip-next' : 'flip-prev');
    audio.pageTurn && audio.pageTurn();
    setTimeout(swap, 180);
    setTimeout(() => book.classList.remove('flip-next', 'flip-prev'), 420);
  };
  // swipe to turn pages on touch screens
  let sw = null;
  book.addEventListener('touchstart', e => { const t = e.touches[0]; sw = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; }, { passive: true });
  book.addEventListener('touchend', e => {
    if (!sw) return; const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y; sw = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  }, { passive: true });
  const key = e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
  window.addEventListener('keydown', key);
  window.addEventListener('resize', render);
  render();
  modal(wrap, { cls: 'album-modal', onClose: () => { window.removeEventListener('keydown', key); window.removeEventListener('resize', render); } });
}

function blank() { return h('div.page-inner.blank', h('div.watermark', '✈')); }

/** With spreads (two pages side by side), each section starts on a left page, so its tab opens on it. */
function buildPages(S, spreads = false) {
  const list = [];
  const pages = { push: pg => { const last = list[list.length - 1]; if (spreads && last && last.kind !== pg.kind && list.length % 2) list.push({ kind: last.kind, render: blank }); list.push(pg); } };
  pages.push({ kind: 'id', render: () => idPage(S) });
  pages.push({ kind: 'id', render: () => honorsPage(S) });
  // set pages: 3 per page, grouped
  const perPage = 3;
  for (let i = 0; i < SETS.length; i += perPage) {
    const chunk = SETS.slice(i, i + perPage);
    pages.push({ kind: 'sets', render: () => setsPage(S, chunk, i / perPage + 1, Math.ceil(SETS.length / perPage)) });
  }
  // countries: where you've been (latest first), then where your unfinished sets still want you
  const places = countryRows(S), perPlaces = 8;
  for (let i = 0; i < Math.max(1, places.length); i += perPlaces) {
    pages.push({ kind: 'places', render: () => countriesPage(S, places.slice(i, i + perPlaces), i / perPlaces, Math.max(1, Math.ceil(places.length / perPlaces)), places.length) });
  }
  pages.push({ kind: 'places', render: () => wantedPage(S) });
  // postcard pages, newest first, 4 per page
  const cards = [...S.postcards].reverse();
  if (!cards.length) pages.push({ kind: 'cards', render: () => h('div.page-inner', h('h2.page-title', 'Postcards'), h('p.dim.center.empty', 'Your postcards will gather here. Fly somewhere, find a broadcast, and stamp it.')) });
  for (let i = 0; i < cards.length; i += 4) {
    const chunk = cards.slice(i, i + 4);
    pages.push({ kind: 'cards', render: () => h('div.page-inner', h('h2.page-title', 'Postcards', h('span.dim', ` · ${S.postcards.length - i} to ${S.postcards.length - i - chunk.length + 1}`)), h('div.pc-grid', chunk.map(p => postcardCard(p)))) });
  }
  // the art gallery: every postcard's artwork plus the ones earned by listening, newest first
  const art = [
    ...S.postcards.filter(p => p.art && p.art.image).map(p => ({ id: p.id, art: p.art, cc: p.cc, country: p.country, at: p.heardAt, from: `On your postcard from ${p.name}` })),
    ...(S.gallery || []).map(g => ({ ...g, from: `Earned by listening: ${g.minutes} min of radio from ${g.country}` })),
  ].sort((a, b) => (b.at > a.at ? 1 : -1));
  const per = 6;
  if (!art.length) pages.push({ kind: 'art', render: () => galleryPage(S, [], 0, 1) });
  for (let i = 0; i < art.length; i += per) pages.push({ kind: 'art', render: () => galleryPage(S, art.slice(i, i + per), i / per, Math.ceil(art.length / per), art.length) });
  pages.push({ kind: 'favs', render: () => favStationsPage(S) });
  pages.push({ kind: 'favs', render: () => favArtPage(S) });
  pages.push({ kind: 'favs', render: () => favPlacesPage(S) });
  pages.push({ kind: 'favs', render: () => songLogPage(S) });
  return list;
}

// ── countries pages ─────────────────────────────────────────
// Deliberately says nothing about how many stations a country has: what's left to find stays a surprise.
function sinceText(iso) {
  const days = Math.floor((Date.now() - new Date(iso)) / 864e5);
  return days < 1 ? 'today' : days < 2 ? 'yesterday' : days < 14 ? `${days} days ago` : days < 60 ? `${Math.round(days / 7)} weeks ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}
function countryRows(S) {
  const stamps = {}; for (const p of S.postcards) stamps[p.cc] = (stamps[p.cc] || 0) + 1;
  return Object.entries(S.visits || {}).filter(([cc, v]) => byCC[cc] && v.last)
    .map(([cc, v]) => ({ cc, last: v.last, stamps: stamps[cc] || 0, min: Math.round(((S.listen || {})[cc] || 0) / 60) }))
    .sort((a, b) => (b.last > a.last ? 1 : -1));
}
const toMap = (e, cc) => { const app = window.radioPassport; e.target.closest('.modal').querySelector('.modal-x').click(); app.showPlace(cc); };
function countriesPage(S, rows, n, total, count) {
  return h('div.page-inner', h('h2.page-title', 'Countries', h('span.dim', count ? ` · ${count} visited${total > 1 ? ` · page ${n + 1} of ${total}` : ''}` : '')),
    rows.length ? h('div.fav-list', rows.map(r => h('button.fav-row.country-row', { on: { click: e => toMap(e, r.cc) } },
      flag(r.cc, 28, byCC[r.cc].flag),
      h('div.fav-text', h('b', byCC[r.cc].name), h('div.dim.small', [`${r.stamps} stamp${r.stamps === 1 ? '' : 's'}`, r.min ? `${r.min} min heard` : null, `last visit ${sinceText(r.last)}`].filter(Boolean).join(' · '))),
      h('span.dim', '›'))))
      : empty('Every country you fly to lands here, with when you were last there.'));
}
function wantedPage(S) {
  const open = SETS.filter(set => (set.kind === 'countries' || set.place) && set.id !== 'fifty' && !setProgress(set, S.postcards).done);
  const got = new Set(S.postcards.map(p => p.cc));
  const chip = cc => byCC[cc] ? h('button.want-chip', { title: byCC[cc].name, on: { click: e => toMap(e, cc) } }, flag(cc, 20, byCC[cc].flag), h('span', byCC[cc].name)) : null;
  return h('div.page-inner', h('h2.page-title', 'Still wanted'),
    h('p.dim.small', 'Where your unfinished sets would like a stamp. On the map, the Sets filter lights these up.'),
    open.length ? h('div.want-list', open.map(set => {
      let what;
      if (set.kind === 'countries') what = h('div.want-chips', set.list.filter(cc => !got.has(cc)).map(chip));
      else if (set.place === 'spot') {
        const left = COUNTRIES.filter(c => set.values({ cc: c.cc, region: c.region }).length && !got.has(c.cc)).map(c => c.cc);
        what = h('div.want-chips', left.slice(0, 10).map(chip), left.length > 10 ? h('span.dim.small', `and ${left.length - 10} more`) : null);
      } else what = h('div.dim.small', set.desc);
      return h('div.want', h('div.want-head', h('span.set-icon', set.icon), h('b', set.name)), what);
    })) : empty('Every set that needs particular places is complete. Wonderful.'));
}

// ── favorites pages ─────────────────────────────────────────
const empty = t => h('p.dim.center.empty-small', t);
function favStationsPage(S) {
  const app = window.radioPassport;
  const L = S.favorites.stations;
  return h('div.page-inner', h('h2.page-title', '♥ Favorite stations'),
    L.length ? h('div.fav-list', L.map(st => h('div.fav-row',
      flag(st.cc, 28, (byCC[st.cc] || {}).flag),
      h('div.fav-text', h('b', st.name), h('div.dim.small', [st.state, (byCC[st.cc] || {}).name].filter(Boolean).join(', '))),
      h('button.btn.small-btn', { on: { click: () => app.replay(st) } }, '▶ Play'),
      heart('stations', () => st))))
      : empty('Tap ♡ on the radio while a station plays, or on a postcard, to keep it here. They stay playable any time.'));
}
function favArtPage(S) {
  const L = S.favorites.art;
  return h('div.page-inner', h('h2.page-title', '♥ Favorite artworks'),
    L.length ? h('div.fav-art-grid', L.map(f => h('button.fav-art', { title: f.art.title, on: { click: () => openArtwork(f) } },
      h('div.fav-art-img', artBlock(f)), h('div.fav-art-title', f.art.title || 'Untitled'), h('div.dim.small', f.country))))
      : empty('Tap ♡ next to an artwork on a postcard to hang it here.'));
}
function favPlacesPage(S) {
  const app = window.radioPassport;
  const L = S.favorites.places;
  const n = cc => S.postcards.filter(p => p.cc === cc).length;
  return h('div.page-inner', h('h2.page-title', '♥ Favorite places'),
    L.length ? h('div.fav-list', L.map(pl => h('div.fav-row',
      flag(pl.id, 28, (byCC[pl.id] || {}).flag), h('div.fav-text', h('b', pl.name), h('div.dim.small', `${n(pl.id)} stamp${n(pl.id) === 1 ? '' : 's'}`)),
      h('button.btn.ghost.small-btn', { on: { click: e => { e.target.closest('.modal').querySelector('.modal-x').click(); app.showPlace(pl.id); } } }, '🗺 On the map'),
      heart('places', () => pl))))
      : empty('Tap ♡ next to a country\'s name (on the map or the radio screen) to keep it here.'));
}
function songLogPage(S) {
  const app = window.radioPassport;
  const L = S.songLog;
  return h('div.page-inner', h('h2.page-title', '🎵 Song log'),
    L.length ? h('div.fav-list', L.map(e => h('button.fav-row.song-row', { on: { click: () => app.openSongEntry(e) } },
      flag(e.cc, 28, (byCC[e.cc] || {}).flag),
      h('div.fav-text', h('b', e.name), h('div.dim.small', new Date(e.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + (e.note ? ` · “${e.note.slice(0, 50)}”` : ''))),
      h('span.dim', '›'))))
      : empty('Hear something great? Press 🎵 on the radio to log the moment and get tips for finding the song.'));
}
function openArtwork(f) {
  const panel = artInfoPanel(f);
  if (f.from) panel.prepend(h('div.ai-from', f.from));
  modal(h('div.art-modal', h('div.art-modal-img', artBlock(f)), panel), { cls: 'art-view' });
}
function listeningProgress(S, every) {
  const top = Object.entries(S.listen || {}).filter(([cc, sec]) => byCC[cc] && sec >= 60).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (!top.length) return null;
  return h('div.listen-list', top.map(([cc, sec]) => {
    const got = (S.listenArt || {})[cc] || 0, left = Math.max(1, Math.ceil((got + 1) * every - sec / 60));
    return h('div.listen-row', flag(cc, 20, byCC[cc].flag), h('span', byCC[cc].name), h('span.dim.small', `${Math.round(sec / 60)} min heard · next piece in ${left} min`));
  }));
}
function galleryPage(S, items, n, total, count = 0) {
  const every = CONFIG.ART_EVERY_MIN;
  return h('div.page-inner', h('h2.page-title', 'Gallery', h('span.dim', count ? ` · ${count} piece${count === 1 ? '' : 's'}${total > 1 ? ` · page ${n + 1} of ${total}` : ''}` : '')),
    n === 0 ? h('p.dim.small', `Every stamp brings a public-domain artwork from that country. Listening brings more: every ${every} minutes of live radio from one country adds another piece from there, for as long as the museums have new ones. You never get the same piece twice.`) : null,
    n === 0 ? listeningProgress(S, every) : null,
    items.length ? h('div.fav-art-grid', items.map(f => h('button.fav-art', { title: f.art.title, on: { click: () => openArtwork(f) } },
      h('div.fav-art-img', artBlock(f)), h('div.fav-art-title', f.art.title || 'Untitled'), h('div.dim.small', f.country))))
      : empty('Your first stamp hangs the first picture here.'));
}

function idPage(S) {
  const countries = new Set(S.postcards.map(p => p.cc));
  const langs = new Set(S.postcards.flatMap(p => p.languages));
  const genres = new Set(S.postcards.flatMap(p => p.genres));
  const regions = new Set(S.postcards.map(p => p.region));
  const legend = S.postcards.filter(p => p.rarity === 'legendary').length;
  const row = (k, v) => h('div.id-row', h('span', k), h('b', v));
  const recent = [...new Set([...S.postcards].reverse().map(p => p.cc))].slice(0, 24);
  return h('div.page-inner.id-page',
    h('div.id-head', h('div.id-photo', '📻'), h('div', h('div.id-label', 'PASSPORT · PASSEPORT · PASAPORTE'), h('div.id-name', 'Radio Traveler'),
      h('div.dim.small', `Issued ${new Date(S.createdAt).toLocaleDateString()}`))),
    row('Stamps', S.postcards.length), row('Countries', countries.size), row('Regions heard', `${regions.size} / ${Object.keys(REGIONS).length}`),
    row('Languages', langs.size), row('Genres', genres.size), row('Legendary finds', legend),
    row('Trips', S.tripCount), row('Miles earned (lifetime)', fmt(S.milesLifetime)), row('Sets complete', `${Object.keys(S.completedSets).length} / ${SETS.length}`),
    recent.length ? h('div.id-flags', recent.map(cc => flag(cc, 24, (byCC[cc] || {}).flag))) : null,
    h('div.mrz', 'P<RADIO<<TRAVELER<<<<<<<<<<<<<<<<<<<<<<<<<<', h('br'), `${String(S.postcards.length).padStart(4, '0')}<<${String(countries.size).padStart(3, '0')}<<${S.createdAt.slice(0, 10).replace(/-/g, '')}<<<<<<<<<<<<<<<<`));
}

function honorsPage(S) {
  const done = SETS.filter(s => S.completedSets[s.id]);
  return h('div.page-inner',
    h('h2.page-title', 'Honors'),
    h('p.dim.small', 'A special stamp for every completed album page.'),
    h('div.honors', SETS.map(s => {
      const got = !!S.completedSets[s.id];
      return h('div.honor' + (got ? '.got' : ''), { title: got ? `${s.name}: completed ${new Date(S.completedSets[s.id]).toLocaleDateString()}` : `${s.name}: ${s.desc}` },
        h('div.special-stamp', got ? s.icon : '?'), h('div.honor-name', got ? s.name : '· · ·'));
    })),
    h('div.dim.small.center', `${done.length} of ${SETS.length} honors`));
}

function setsPage(S, sets, n, total) {
  return h('div.page-inner',
    h('h2.page-title', 'Collection sets', h('span.dim', ` · page ${n} of ${total}`)),
    sets.map(set => {
      const pr = setProgress(set, S.postcards);
      const done = !!S.completedSets[set.id];
      return h('div.set' + (done ? '.done' : ''),
        h('div.set-head', h('span.set-icon', set.icon), h('div', h('b', set.name), h('div.dim.small', set.desc)),
          h('div.set-reward', done ? h('span.special-stamp.small', set.icon) : `+${fmt(set.reward)} mi`)),
        h('div.slots' + (pr.slots.length > 12 ? '.dense' : ''), pr.slots.map(sl => h('div.slot' + (sl.filled ? '.filled' : ''),
          sl.filled ? (sl.cc && byCC[sl.cc] ? flag(sl.cc, 24, byCC[sl.cc].flag) : h('span.slot-label', sl.label)) : (set.kind === 'countries' ? h('span.slot-label.ghost', sl.label) : '')))),
        h('div.progress', h('div.progress-fill', { style: { width: (pr.have / pr.need * 100) + '%' } })),
        h('div.dim.small.right', `${pr.have} / ${pr.need}`));
    }));
}
