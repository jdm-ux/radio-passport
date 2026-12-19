import { REGIONS } from './config.js';

// Collection sets — the sticker-album pages. Each set inspects the list of postcards.
// A postcard carries: cc, region, languages[], genres[], localHour, wxKind, temp, votes,
// rarity, holiday (name|null), daily (bool), heardAt (ISO).

// ── genre & language normalization ───────────────────────────
const GENRES = [
  ['jazz', /jazz|swing|bebop|bossa/],
  ['classical', /classical|klassik|baroque|opera|symphon|orchestr|chamber/],
  ['news', /news|talk|info|actualit|nachrichten|noticias|current affairs|politic|public radio/],
  ['electronic', /electro|techno|house|trance|dance|edm|drum and bass|dnb|dubstep|club|synth/],
  ['rock', /rock|punk|grunge|indie|alternative/],
  ['metal', /metal/],
  ['folk', /folk|traditional|tradition|folklore|ethnic|celtic|bluegrass|world music/],
  ['pop', /\bpop\b|top ?40|hits|chart|top 100|contemporary/],
  ['oldies', /oldies|classic hits|\b[5-9]0s\b|\b[5-9]0'?s|retro|nostalg|gold|evergreen/],
  ['hiphop', /hip ?hop|rap|r&b|rnb|urban|trap/],
  ['latin', /latin|salsa|cumbia|reggaeton|bachata|merengue|tango|samba|mpb|ranchera|banda/],
  ['reggae', /reggae|ska|dancehall|dub\b/],
  ['country', /\bcountry\b|americana/],
  ['blues', /blues|soul|funk|motown/],
  ['chill', /chill|lounge|ambient|relax|easy listening|smooth|downtempo|meditat/],
  ['religious', /christian|gospel|catholic|church|religio|islam|quran|bible|worship|sufi|spiritual/],
  ['sports', /sport|football|soccer/],
  ['community', /community|local|student|college|university|campus/],
  ['schlager', /schlager|volksmusik|chanson|canzone|enka|kayokyoku|turbo ?folk|manele|laïko|laiko/],
  ['kids', /kids|children|child/],
  ['regional', /regional|province|provincial/],
];
export function canonGenres(tags) {
  const out = new Set();
  for (const t of tags || []) for (const [g, re] of GENRES) if (re.test(t)) out.add(g);
  return [...out];
}
export const GENRE_LABEL = {
  jazz: 'Jazz', classical: 'Classical', news: 'News & Talk', electronic: 'Electronic', rock: 'Rock', metal: 'Metal',
  folk: 'Folk', pop: 'Pop', oldies: 'Oldies', hiphop: 'Hip-hop', latin: 'Latin', reggae: 'Reggae', country: 'Country',
  blues: 'Blues & Soul', chill: 'Chill', religious: 'Spiritual', sports: 'Sports', community: 'Community',
  schlager: 'Schlager & Chanson', kids: 'Kids', regional: 'Regional',
};

const LANG_ALIAS = {
  en: 'english', eng: 'english', 'american english': 'english', 'british english': 'english',
  de: 'german', deutsch: 'german', fr: 'french', français: 'french', es: 'spanish', español: 'spanish', castellano: 'spanish',
  it: 'italian', italiano: 'italian', pt: 'portuguese', português: 'portuguese', 'brazilian portuguese': 'portuguese',
  nl: 'dutch', nederlands: 'dutch', ru: 'russian', pl: 'polish', polski: 'polish', ja: 'japanese', zh: 'chinese',
  mandarin: 'chinese', 'chinese mandarin': 'chinese', ko: 'korean', el: 'greek', ro: 'romanian', sv: 'swedish',
  no: 'norwegian', 'norwegian bokmål': 'norwegian', da: 'danish', fi: 'finnish', tr: 'turkish', ar: 'arabic',
};
export function canonLanguages(list, countryLangs = []) {
  const out = new Set();
  for (let l of list || []) {
    l = l.toLowerCase().trim();
    if (!l || l === 'multilingual' || l === 'multiple' || l.length > 30) continue;
    out.add(LANG_ALIAS[l] || l);
  }
  if (!out.size && countryLangs.length) out.add(countryLangs[0].toLowerCase());
  return [...out];
}
export const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

// ── set helpers ──────────────────────────────────────────────
const countries = list => ({ kind: 'countries', list });
const count = (need, test) => ({ kind: 'count', need, test });
const distinct = (need, values, label) => ({ kind: 'distinct', need, values, label });

const ISLANDS = ['IS', 'MT', 'CY', 'IE', 'GB', 'JP', 'TW', 'PH', 'ID', 'LK', 'MG', 'MU', 'CV', 'NZ', 'FJ', 'JM', 'CU', 'DO', 'HT',
  'BS', 'BB', 'TT', 'SG', 'BH', 'MV', 'SC', 'KM', 'ST', 'PR', 'FO', 'TO', 'WS', 'VU', 'PG', 'SB', 'BN', 'TL', 'LC', 'GD', 'AG', 'KN', 'VC', 'DM', 'CW', 'AW', 'RE', 'GP', 'MQ'];

export const SETS = [
  // Time of day
  { id: 'night-owl', name: 'Night Owl', icon: '🦉', group: 'Clock', reward: 300, desc: '5 stations heard between 2 and 4 a.m. local time', ...count(5, p => p.localHour === 2 || p.localHour === 3) },
  { id: 'early-bird', name: 'Early Bird', icon: '🐦', group: 'Clock', reward: 250, desc: '5 stations heard between 5 and 7 a.m. local time', ...count(5, p => p.localHour === 5 || p.localHour === 6) },
  { id: 'round-the-clock', name: 'Round the Clock', icon: '🕰️', group: 'Clock', reward: 800, desc: 'A station in every one of the 24 local hours', ...distinct(24, p => [p.localHour], h => `${((h + 11) % 12) + 1}${h < 12 ? 'a' : 'p'}`) },

  // Languages
  { id: 'polyglot', name: 'Polyglot', icon: '🗣️', group: 'Languages', reward: 400, desc: '10 broadcast languages', ...distinct(10, p => p.languages, cap) },
  { id: 'babel', name: 'Tower of Babel', icon: '🏛️', group: 'Languages', reward: 900, desc: '25 broadcast languages', ...distinct(25, p => p.languages, cap) },

  // Routes
  { id: 'balkan', name: 'Balkan Circuit', icon: '🚂', group: 'Routes', reward: 300, desc: 'Romania, Serbia, Bulgaria and Greece', ...countries(['RO', 'RS', 'BG', 'GR']) },
  { id: 'nordic', name: 'Nordic Lights', icon: '🌌', group: 'Routes', reward: 350, desc: 'Norway, Sweden, Finland, Denmark and Iceland', ...countries(['NO', 'SE', 'FI', 'DK', 'IS']) },
  { id: 'baltic', name: 'Amber Road', icon: '🟠', group: 'Routes', reward: 300, desc: 'Estonia, Latvia, Lithuania and Poland', ...countries(['EE', 'LV', 'LT', 'PL']) },
  { id: 'benelux', name: 'Low Countries', icon: '🌷', group: 'Routes', reward: 200, desc: 'Belgium, the Netherlands and Luxembourg', ...countries(['BE', 'NL', 'LU']) },
  { id: 'alpine', name: 'Alpine Echo', icon: '🏔️', group: 'Routes', reward: 300, desc: 'Switzerland, Austria, Slovenia and Liechtenstein', ...countries(['CH', 'AT', 'SI', 'LI']) },
  { id: 'med', name: 'Mediterranean Arc', icon: '⛵', group: 'Routes', reward: 450, desc: 'Spain, France, Italy, Greece, Croatia, Malta and Cyprus', ...countries(['ES', 'FR', 'IT', 'GR', 'HR', 'MT', 'CY']) },
  { id: 'east-asia', name: 'East Asia Loop', icon: '🏮', group: 'Routes', reward: 400, desc: 'Japan, South Korea, China, Taiwan and Mongolia', ...countries(['JP', 'KR', 'CN', 'TW', 'MN']) },
  { id: 'silk-road', name: 'Silk Road', icon: '🐫', group: 'Routes', reward: 500, desc: 'Türkiye, Iran, Uzbekistan, Kazakhstan and China', ...countries(['TR', 'IR', 'UZ', 'KZ', 'CN']) },
  { id: 'island-hopper', place: 'spot', name: 'Island Hopper', icon: '🏝️', group: 'Routes', reward: 400, desc: '6 island nations', ...distinct(6, p => ISLANDS.includes(p.cc) ? [p.cc] : [], cc => cc) },

  // Regions
  { id: 'grand-tour', place: 'area', name: 'The Grand Tour', icon: '🎩', group: 'Regions', reward: 600, desc: '15 European countries', ...distinct(15, p => p.region === 'europe' ? [p.cc] : [], cc => cc) },
  { id: 'latin-rhythms', place: 'area', name: 'Latin Rhythms', icon: '💃', group: 'Regions', reward: 450, desc: '5 South American countries', ...distinct(5, p => p.region === 'southamerica' ? [p.cc] : [], cc => cc) },
  { id: 'africa', place: 'area', name: 'Savanna Skywave', icon: '🦒', group: 'Regions', reward: 450, desc: '5 African countries', ...distinct(5, p => p.region === 'africa' ? [p.cc] : [], cc => cc) },
  { id: 'oceania', place: 'area', name: 'Pacific Drift', icon: '🌊', group: 'Regions', reward: 350, desc: '3 countries in Oceania', ...distinct(3, p => p.region === 'oceania' ? [p.cc] : [], cc => cc) },
  { id: 'world', place: 'area', name: 'Around the World', icon: '🌍', group: 'Regions', reward: 1000, desc: 'Stamps from 7 different world regions', ...distinct(7, p => [p.region], r => (REGIONS[r] || {}).name || r) },
  { id: 'fifty', name: 'Fifty Flags', icon: '🚩', group: 'Regions', reward: 1500, desc: 'Stations from 50 countries', ...distinct(50, p => [p.cc], cc => cc) },

  // Specials
  { id: 'holiday', name: 'Holiday Crasher', icon: '🎉', group: 'Specials', reward: 250, desc: 'A station from a country on its public holiday', ...count(1, p => !!p.holiday) },
  { id: 'deep-cut', name: 'Deep Cut', icon: '💿', group: 'Specials', reward: 150, desc: 'A station with under 5 votes', ...count(1, p => p.votes < 5) },
  { id: 'crate-digger', name: 'Crate Digger', icon: '📦', group: 'Specials', reward: 600, desc: '10 legendary-rarity stations', ...count(10, p => p.rarity === 'legendary') },
  { id: 'daily', name: 'Daily Special', icon: '⭐', group: 'Specials', reward: 500, desc: 'Visit the featured country on 5 different days', ...distinct(5, p => p.daily ? [p.heardAt.slice(0, 10)] : [], d => d.slice(5)) },
  { id: 'explorer', name: 'Sharp Ears', icon: '👂', group: 'Specials', reward: 400, desc: 'Guess 5 mystery countries correctly (Explorer Mode)', ...count(5, p => !!p.guessed) },

  // Weather
  { id: 'snow', name: 'Snow Globe', icon: '❄️', group: 'Weather', reward: 200, desc: 'Heard while it was snowing there', ...count(1, p => p.wxKind === 'snow') },
  { id: 'rain', name: 'Rain on the Roof', icon: '🌧️', group: 'Weather', reward: 200, desc: '3 stations heard while it was raining there', ...count(3, p => p.wxKind === 'rain') },
  { id: 'fog', name: 'Foghorn', icon: '🌫️', group: 'Weather', reward: 200, desc: 'Heard while fog lay over the town', ...count(1, p => p.wxKind === 'fog') },
  { id: 'storm', name: 'Storm Chaser', icon: '⛈️', group: 'Weather', reward: 300, desc: 'Heard during a thunderstorm', ...count(1, p => p.wxKind === 'storm') },
  { id: 'heat', name: 'Heatwave', icon: '🌡️', group: 'Weather', reward: 200, desc: 'Heard while it was 86 °F (30 °C) or hotter there', ...count(1, p => p.temp >= 30) },
  { id: 'freeze', name: 'Deep Freeze', icon: '🧊', group: 'Weather', reward: 250, desc: 'Heard while it was 14 °F (−10 °C) or colder there', ...count(1, p => p.temp <= -10) },

  // Genres
  { id: 'jazz', name: 'Jazz Club', icon: '🎷', group: 'Genres', reward: 250, desc: '5 jazz stations', ...count(5, p => p.genres.includes('jazz')) },
  { id: 'classical', name: 'Concert Hall', icon: '🎻', group: 'Genres', reward: 250, desc: '5 classical stations', ...count(5, p => p.genres.includes('classical')) },
  { id: 'news', name: 'News Desk', icon: '📰', group: 'Genres', reward: 250, desc: '5 news & talk stations', ...count(5, p => p.genres.includes('news')) },
  { id: 'folk', name: 'Folk Roads', icon: '🪕', group: 'Genres', reward: 300, desc: '5 folk & traditional stations', ...count(5, p => p.genres.includes('folk')) },
  { id: 'rock', name: 'Rock Garden', icon: '🎸', group: 'Genres', reward: 250, desc: '5 rock stations', ...count(5, p => p.genres.includes('rock')) },
  { id: 'electronic', name: 'Electronic Nights', icon: '🎛️', group: 'Genres', reward: 250, desc: '5 electronic & dance stations', ...count(5, p => p.genres.includes('electronic')) },
  { id: 'sampler', name: 'Genre Sampler', icon: '🎚️', group: 'Genres', reward: 500, desc: '12 different genres', ...distinct(12, p => p.genres, g => GENRE_LABEL[g] || g) },
];

/** Progress for one set: { have, need, slots: [{filled, label, cc?}] , done } */
export function setProgress(set, postcards) {
  if (set.kind === 'countries') {
    const got = new Set(postcards.map(p => p.cc));
    const slots = set.list.map(cc => ({ filled: got.has(cc), cc, label: cc }));
    const have = slots.filter(s => s.filled).length;
    return { have, need: set.list.length, slots, done: have === set.list.length };
  }
  if (set.kind === 'count') {
    const hits = postcards.filter(set.test);
    const have = Math.min(hits.length, set.need);
    const slots = Array.from({ length: set.need }, (_, i) => hits[i]
      ? { filled: true, cc: hits[i].cc, label: hits[i].cc }
      : { filled: false });
    return { have, need: set.need, slots, done: have >= set.need };
  }
  // distinct
  const seen = new Map();
  for (const p of postcards) for (const v of set.values(p)) if (v !== undefined && v !== null && !seen.has(v)) seen.set(v, p);
  const vals = [...seen.keys()];
  const have = Math.min(vals.length, set.need);
  const slots = Array.from({ length: set.need }, (_, i) => i < vals.length
    ? { filled: true, label: set.label ? set.label(vals[i]) : String(vals[i]), cc: /^[A-Z]{2}$/.test(vals[i]) ? vals[i] : null }
    : { filled: false });
  return { have, need: set.need, slots, done: vals.length >= set.need };
}

/** Unfinished sets that a stamp from this country would move on. A list of named countries counts only
 *  while this country is still an empty slot; a set of distinct countries or regions counts only when
 *  this country (or its region) is new to it. Fifty Flags is left out: every new country helps it.
 *  With spotOnly, only sets that point at particular countries (named lists, island nations), which
 *  is what the map's Sets filter shows. Says nothing about how many stations a country has. */
export function setsWanting(postcards, { spotOnly = false } = {}) {
  const open = SETS.filter(set => set.id !== 'fifty' && (set.kind === 'countries' || (set.place && (!spotOnly || set.place === 'spot'))) && !setProgress(set, postcards).done);
  const seen = new Map(open.map(set => [set.id, new Set(set.kind === 'countries' ? postcards.map(p => p.cc) : postcards.flatMap(p => set.values(p)))]));
  return (cc, region) => open.filter(set => {
    const got = seen.get(set.id);
    if (set.kind === 'countries') return set.list.includes(cc) && !got.has(cc);
    const vals = set.values({ cc, region, languages: [], genres: [] });
    return vals.length > 0 && vals.some(v => !got.has(v));
  });
}

/** Sets that are now complete but weren't recorded yet. */
export function newlyCompleted(postcards, completed) {
  return SETS.filter(s => !completed[s.id] && setProgress(s, postcards).done);
}
