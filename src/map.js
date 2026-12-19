// The world map: SVG, pan/zoom, region locks, markers, night shading, pick mode.
import { COUNTRIES, MAP_W, MAP_H, LAT_TOP, LAT_BOT, BORDERS } from './worlddata.js';
import { REGIONS } from './config.js';
import { h, flag } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const MIN_W = 16; // closest zoom (map units across), enough to pick out the Vatican
const px = lng => (lng + 180) / 360 * MAP_W;
// Miller cylindrical, as in tools/gen-world.js
const miller = lat => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * Math.max(-89, Math.min(89, lat)) * Math.PI / 180));
const py = lat => (miller(LAT_TOP) - miller(lat)) * MAP_W / (2 * Math.PI);
export const byCC = Object.fromEntries(COUNTRIES.map(c => [c.cc, c]));

// ── sun ──────────────────────────────────────────────────────
function sun(now = new Date()) {
  const start = Date.UTC(now.getUTCFullYear(), 0, 0);
  const doy = (now - start) / 864e5;
  const decl = -23.44 * Math.cos(2 * Math.PI / 365 * (doy + 10));
  const hours = now.getUTCHours() + now.getUTCMinutes() / 60;
  const lng = -15 * (hours - 12);
  return { decl, lng };
}
export function isNightAt(lat, lng, now = new Date()) {
  const { decl, lng: sl } = sun(now), r = Math.PI / 180;
  const sinH = Math.sin(lat * r) * Math.sin(decl * r) + Math.cos(lat * r) * Math.cos(decl * r) * Math.cos((lng - sl) * r);
  return sinH < -0.0145; // sun more than ~0.83° below horizon
}
function nightPath(now = new Date()) {
  let { decl, lng: sl } = sun(now);
  if (Math.abs(decl) < 0.2) decl = decl < 0 ? -0.2 : 0.2;
  const r = Math.PI / 180, pts = [];
  for (let lng = -180; lng <= 180; lng += 2) {
    const lat = Math.atan(-Math.cos((lng - sl) * r) / Math.tan(decl * r)) / r;
    pts.push(`${px(lng).toFixed(1)},${py(lat).toFixed(1)}`);
  }
  const edge = decl < 0 ? -20 : MAP_H + 20; // the dark pole
  return `M${pts.join('L')}L${MAP_W},${edge}L0,${edge}Z`;
}

// ── map ──────────────────────────────────────────────────────
export class WorldMap {
  constructor(root, { onPick, onHover } = {}) {
    this.root = root; this.onPick = onPick;
    this.opts = { regions: [], visited: {}, featured: null, holidays: {}, night: false, current: null, mode: 'fly', guessed: [] };
    this.vb = { x: 0, y: 0, w: MAP_W, h: MAP_H };
    this.svg = s('svg', { class: 'worldmap', viewBox: `0 0 ${MAP_W} ${MAP_H}`, preserveAspectRatio: 'xMidYMid meet' });
    this.svg.append(s('rect', { x: -4000, y: -4000, width: MAP_W + 8000, height: MAP_H + 8000, class: 'sea' }));
    // graticule
    const grat = s('g', { class: 'graticule' });
    for (let lng = -150; lng <= 150; lng += 30) grat.append(s('line', { x1: px(lng), y1: 0, x2: px(lng), y2: MAP_H }));
    for (let lat = -30; lat <= 60; lat += 30) grat.append(s('line', { x1: 0, y1: py(lat), x2: MAP_W, y2: py(lat) }));
    this.gCountries = s('g', { class: 'countries' });
    this.gNight = s('path', { class: 'night', id: 'rp-night' });
    this.gDots = s('g', { class: 'dots' });
    this.gMarks = s('g', { class: 'marks', id: 'rp-marks' });
    this.gLabels = s('g', { class: 'labels' });
    this.gFlight = s('g', { class: 'flight' });
    this.gBorders = s('path', { class: 'borders', d: BORDERS });  // each border drawn once
    this.svg.append(grat, this.gCountries, this.gBorders, this.gNight, this.gDots, this.gMarks);

    this.els = {};
    for (const c of COUNTRIES) {
      const small = !c.d || c.area < 2600;
      if (c.d) {
        const p = s('path', { d: c.d, 'data-cc': c.cc, class: 'country' });
        this.gCountries.append(p);
        this.els[c.cc] = [p];
      }
      if (small) {
        // tiny places (the Vatican, Monaco, island nations) get a ring that stays the same size on
        // screen at every zoom, plus a wider invisible target that's easy to tap
        const dot = s('circle', { cx: c.x, cy: c.y, r: 2.2, 'data-cc': c.cc, class: 'country dot' });
        const hit = s('circle', { cx: c.x, cy: c.y, r: 6, 'data-cc': c.cc, class: 'dot-hit' });
        this.gDots.append(dot, hit);
        (this.els[c.cc] = this.els[c.cc] || []).push(dot);
      }
    }
    // The world wraps sideways: a copy each side of the main map, so you can pan (and fly) across
    // the Pacific. Countries and dots are real clones (clickable, tracked in this.els); the night
    // shading and markers are mirrored with <use>.
    this.allDots = [...this.gDots.children];
    this.paths = Object.fromEntries(Object.entries(this.els).map(([cc, l]) => [cc, l[0]]));
    for (const off of [-MAP_W, MAP_W]) {
      const g = s('g', { class: 'world-copy', transform: `translate(${off},0)` });
      const cs = this.gCountries.cloneNode(true), ds = this.gDots.cloneNode(true);
      for (const e of [...cs.children, ...ds.children]) if (!e.classList.contains('dot-hit')) this.els[e.dataset.cc].push(e);
      this.allDots.push(...ds.children);
      g.append(grat.cloneNode(true), cs, this.gBorders.cloneNode(), s('use', { href: '#rp-night' }), ds, s('use', { href: '#rp-marks' }));
      this.svg.append(g);
    }
    this.svg.append(this.gLabels, this.gFlight);
    this.tip = h('div.map-tip');
    root.append(this.svg, this.tip);
    this._bindPanZoom();
    // keep the view's shape matched to the box (no letterboxing), centred on the same spot
    let first = true;
    new ResizeObserver(() => {
      const r = this.svg.getBoundingClientRect(); if (!r.width || !r.height) return;
      const cx = this.vb.x + this.vb.w / 2, cy = this.vb.y + this.vb.h / 2;
      this._setVB(cx - this.vb.w / 2, cy - this.vb.w * this._aspect() / 2, this.vb.w);
      if (first && this._pendingRegion !== undefined) { first = false; this.zoomToRegion(this._pendingRegion); }
    }).observe(this.svg);
    this._bindHover(onHover);
  }

  update(o) {
    Object.assign(this.opts, o);
    const { regions, visited, featured, holidays, night, current, mode, wanted } = this.opts;
    this.svg.classList.toggle('guess-mode', mode === 'guess');
    const now = new Date();
    for (const c of COUNTRIES) {
      const locked = mode !== 'guess' && !regions.includes(c.region);
      for (const e of this.els[c.cc] || []) {
        e.classList.toggle('locked', locked);
        e.classList.toggle('visited', !!visited[c.cc] && mode !== 'guess');
        e.classList.toggle('featured', featured === c.cc && mode !== 'guess');
        e.classList.toggle('holiday', !!holidays[c.cc] && mode !== 'guess');
        e.classList.toggle('current', current === c.cc && mode !== 'guess');
        e.classList.toggle('is-night', night && mode !== 'guess' && isNightAt(c.lat, c.lng, now));
        e.classList.toggle('wrong', mode === 'guess' && this.opts.guessed.includes(c.cc));
        e.classList.toggle('picked', this.opts.picked === c.cc);
        e.classList.toggle('wanted', !!wanted && wanted.has(c.cc) && mode !== 'guess');
      }
    }
    this.gNight.setAttribute('d', night && mode !== 'guess' ? nightPath(now) : '');
    // markers: rebuilt only when they change, and born at the right size. (Rebuilding them on every
    // update made the star flash big for a frame on iPhone, where the mirrored copies lag a frame.)
    const key = mode === 'guess' ? 'guess' : [featured, current, Object.keys(holidays).sort().join()].join('|');
    if (key !== this._marksKey) {
      this._marksKey = key;
      const u = this._upp(), frag = document.createDocumentFragment();
      if (mode !== 'guess') {
        const mark = (cc, txt, cls) => {
          const c = byCC[cc]; if (!c) return;
          const t = s('text', { x: c.x, y: c.y, class: 'mark ' + cls, 'font-size': 14 * u, 'stroke-width': 2.5 * u }); t.textContent = txt;
          frag.append(t);
        };
        for (const cc of Object.keys(holidays)) if (cc !== featured) mark(cc, '◆', 'm-holiday');
        if (featured) mark(featured, '★', 'm-featured');
        const c = current && byCC[current];
        if (c) { const pin = s('g', { class: 'pin', transform: `translate(${c.x},${c.y}) scale(${u})` }); pin.innerHTML = '<circle class="pin-ring" r="9"/><circle class="pin-dot" r="3.5"/>'; frag.append(pin); }
      }
      this.gMarks.replaceChildren(frag);
    }
    this._scaleMarks();
  }
  /** Highlight one country (the one whose card is open). */
  pick(cc) { this.update({ picked: cc || null }); }

  /** Animated dashed flight path between two countries; resolves when done. */
  flight(fromCC, toCC) {
    return new Promise(res => {
      const a = byCC[fromCC], b = byCC[toCC];
      if (!b) return res();
      let ax = a ? a.x : b.x - 60, ay = a ? a.y : b.y + 40;
      // take the shorter way round the globe (e.g. Tokyo → Los Angeles crosses the Pacific)
      if (b.x - ax > MAP_W / 2) ax += MAP_W; else if (ax - b.x > MAP_W / 2) ax -= MAP_W;
      const mx = (ax + b.x) / 2, my = Math.min(ay, b.y) - Math.max(25, Math.hypot(b.x - ax, b.y - ay) * 0.3);
      const d = `M${ax},${ay} Q${mx},${my} ${b.x},${b.y}`;
      const path = s('path', { d, class: 'flight-path' });
      const plane = s('path', { class: 'plane', d: 'M-9,-1.5 L3,-1.5 L-2,-8 L1,-8 L8,-1.5 L11,-1.5 Q13,0 11,1.5 L8,1.5 L1,8 L-2,8 L3,1.5 L-9,1.5 L-11,4 L-13,4 L-11,0 L-13,-4 L-11,-4Z' });
      this.gFlight.innerHTML = ''; this.gFlight.append(path, plane);
      const len = path.getTotalLength();
      // frame both ends if either is off screen
      const v = this.vb, pad = 40;
      const inView = (x, y) => x > v.x && x < v.x + v.w && y > v.y && y < v.y + v.h;
      let wait = 0;
      if (!inView(ax, ay) || !inView(b.x, b.y)) {
        const x0 = Math.min(ax, b.x) - pad, x1 = Math.max(ax, b.x) + pad, y0 = Math.min(ay, b.y, my) - pad, y1 = Math.max(ay, b.y) + pad;
        const a = this._aspect(), w = Math.max(v.w, x1 - x0, (y1 - y0) / a);
        this._animateTo((x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - w * a / 2, w, true);
        wait = 650;
      }
      let t0, dur = 1500, sc;
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / dur), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const p = path.getPointAtLength(len * e), p2 = path.getPointAtLength(Math.min(len, len * e + 1));
        const ang = Math.atan2(p2.y - p.y, p2.x - p.x) * 180 / Math.PI;
        plane.setAttribute('transform', `translate(${p.x},${p.y}) rotate(${ang}) scale(${sc})`);
        // reveal path progressively
        path.style.strokeDasharray = `${len * e} ${len}`;
        if (k < 1) requestAnimationFrame(step); else setTimeout(() => { this.gFlight.innerHTML = ''; res(); }, 250);
      };
      // the flight layer isn't mirrored, so keep the camera in the copy that holds the path
      setTimeout(() => { t0 = performance.now(); sc = this._upp(); step(); }, wait);
    });
  }

  // ── pan & zoom ─────────────────────────────────────────────
  _aspect() { const r = this.svg.getBoundingClientRect(); return r.width && r.height ? r.height / r.width : MAP_H / MAP_W; }
  _setVB(x, y, w, noWrap = false) {
    w = Math.max(MIN_W, Math.min(MAP_W, w));
    const hh = w * this._aspect();
    if (!noWrap) x = ((x % MAP_W) + MAP_W * 1.5) % MAP_W - MAP_W / 2; // endless sideways
    y = hh >= MAP_H ? (MAP_H - hh) / 2 : Math.max(-hh * 0.08, Math.min(MAP_H - hh * 0.92, y));
    this.vb = { x, y, w, h: hh };
    this.svg.setAttribute('viewBox', `${x} ${y} ${w} ${hh}`);
    this._scaleMarks();
  }
  /** Map units per screen pixel. */
  _upp() { const r = this.svg.getBoundingClientRect(); return r.width ? this.vb.w / r.width : this.vb.w / 800; }
  _scaleMarks() {
    const u = this._upp();
    if (u === this._lastU) { cancelAnimationFrame(this._lblRaf); this._lblRaf = requestAnimationFrame(() => this._labels()); return; }
    this._lastU = u;
    this.svg.style.setProperty('--k', this.vb.w / MAP_W);
    for (const d of this.allDots) d.setAttribute('r', (d.classList.contains('dot-hit') ? 9 : 3.2) * u);
    for (const t of this.gMarks.querySelectorAll('text')) { t.setAttribute('font-size', 14 * u); t.setAttribute('stroke-width', 2.5 * u); }
    for (const p of this.gMarks.querySelectorAll('.pin')) {
      const tr = p.getAttribute('transform').replace(/ scale\(.*\)/, '');
      p.setAttribute('transform', `${tr} scale(${u})`);
    }
    cancelAnimationFrame(this._lblRaf);
    this._lblRaf = requestAnimationFrame(() => this._labels());
  }

  /** Country names, placed when they fit, biggest first, never overlapping. Off in guess mode. */
  _labels() {
    const g = this.gLabels; g.innerHTML = '';
    if (this.opts.mode === 'guess') return;
    const u = this._upp(), v = this.vb;
    if (!this._bb) { this._bb = {}; for (const c of COUNTRIES) { const p = this.paths[c.cc]; this._bb[c.cc] = c.d && p && p.getBBox ? p.getBBox() : null; } }
    const fs = 11 * u, cw = 6.1 * u; // font size and rough uppercase glyph width (map units)
    const placed = [];
    const order = COUNTRIES.slice().sort((a, b) => (b.area || 0) - (a.area || 0));
    let n = 0;
    for (const c of order) {
      const bb = this._bb[c.cc];
      const tiny = !bb || c.area < 2600;
      const name = (c.name.length > 22 ? c.name.replace(/ and /, ' & ').split(',')[0] : c.name).toUpperCase();
      const lw = name.length * cw;
      if (!tiny && bb.width < lw * 0.85 && bb.height < fs * 3.2) continue; // doesn't fit yet
      if (tiny && v.w > 260) continue;                                      // micro-states once zoomed in
      // the copy of this country that's on screen
      const x = c.x + Math.round((v.x + v.w / 2 - c.x) / MAP_W) * MAP_W, y = tiny ? c.y + 9 * u + fs * 0.5 : c.y;
      if (x - lw / 2 < v.x + 4 * u || x + lw / 2 > v.x + v.w - 4 * u || y < v.y + fs || y > v.y + v.h - fs) continue;
      const box = [x - lw / 2 - 2 * u, y - fs * 0.6, x + lw / 2 + 2 * u, y + fs * 0.6];
      if (placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      placed.push(box);
      const t = s('text', { x, y, class: 'clabel' + (tiny ? ' tiny' : '') + (this.opts.regions.includes(c.region) ? '' : ' off'), 'font-size': fs, 'stroke-width': 3 * u });
      t.textContent = name;
      g.append(t);
      if (++n > 90) break;
    }
  }
  _svgPoint(cx, cy) {
    const r = this.svg.getBoundingClientRect();
    // account for preserveAspectRatio meet letterboxing
    const scale = Math.min(r.width / this.vb.w, r.height / this.vb.h);
    const ox = (r.width - this.vb.w * scale) / 2, oy = (r.height - this.vb.h * scale) / 2;
    return { x: this.vb.x + (cx - r.left - ox) / scale, y: this.vb.y + (cy - r.top - oy) / scale, scale };
  }
  zoomBy(f, cx, cy) {
    const r = this.svg.getBoundingClientRect();
    if (cx === undefined) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
    const p = this._svgPoint(cx, cy);
    const nw = Math.max(MIN_W, Math.min(MAP_W, this.vb.w * f));
    const k = nw / this.vb.w;
    this._setVB(p.x - (p.x - this.vb.x) * k, p.y - (p.y - this.vb.y) * k, nw);
  }
  zoomToRegion(region) {
    this._pendingRegion = region;
    const a = this._aspect();
    if (!region) return this._animateTo(0, 0, Math.min(MAP_W, Math.max(MAP_W * 0.62, MAP_H * 1.06 / a)));
    const list = COUNTRIES.filter(c => c.region === region && c.area > 3000);
    // robust bbox (ignore far-flung territories)
    const xs = list.map(c => c.x).sort((a, b) => a - b), ys = list.map(c => c.y).sort((a, b) => a - b);
    const q = (arr, t) => arr[Math.floor((arr.length - 1) * t)];
    let x0 = q(xs, .04), x1 = q(xs, .96), y0 = q(ys, .04), y1 = q(ys, .96);
    const pad = 30; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    let w = Math.max(x1 - x0, (y1 - y0) / a);
    this._animateTo((x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - w * a / 2, w);
  }
  focusCountry(cc, w) {
    const c = byCC[cc]; if (!c) return;
    if (!w) { // close enough to see it and its neighbours
      const p = this.paths[cc], bb = c.d && p ? p.getBBox() : null;
      w = !bb || c.area < 2600 ? 30 : Math.max(60, Math.min(420, Math.max(bb.width, bb.height / this._aspect()) * 3));
    }
    this._animateTo(c.x - w / 2, c.y - w * this._aspect() / 2, w);
  }
  _animateTo(x, y, w, noWrap = false) {
    const a = { ...this.vb }, t0 = performance.now(), dur = 600;
    // head for whichever copy of the target is nearest (so going to Fiji from Hawaii doesn't cross Africa)
    if (!noWrap) { const cx = a.x + a.w / 2, tx = x + w / 2; x += Math.round((cx - tx) / MAP_W) * MAP_W; }
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      this._setVB(a.x + (x - a.x) * e, a.y + (y - a.y) * e, a.w + (w - a.w) * e, noWrap);
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }
  _bindPanZoom() {
    const svg = this.svg;
    svg.addEventListener('wheel', e => { e.preventDefault(); this.zoomBy(Math.pow(1.0018, e.deltaY), e.clientX, e.clientY); }, { passive: false });
    let drag = null;
    const pts = new Map();
    svg.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const [p1, p2] = [...pts.values()]; drag = { pinch: Math.hypot(p1.x - p2.x, p1.y - p2.y), moved: true }; return; }
      drag = { x: e.clientX, y: e.clientY, vb: { ...this.vb }, moved: false, target: e.target };
    });
    window.addEventListener('pointermove', e => {
      if (!drag) return;
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (drag.pinch && pts.size === 2) {
        const [p1, p2] = [...pts.values()], d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        this.zoomBy(drag.pinch / d, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2); drag.pinch = d; return;
      }
      if (drag.pinch) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true; svg.classList.add('dragging');
      const { scale } = this._svgPoint(e.clientX, e.clientY);
      this._setVB(drag.vb.x - dx / scale, drag.vb.y - dy / scale, drag.vb.w);
    });
    const up = e => {
      pts.delete(e.pointerId);
      if (!drag) return;
      const d = drag; if (pts.size === 0) drag = null;
      svg.classList.remove('dragging');
      if (!d.moved && d.target && d.target.dataset && d.target.dataset.cc && e.type === 'pointerup') {
        this.onPick && this.onPick(d.target.dataset.cc, e);
      }
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  _bindHover(onHover) {
    this.svg.addEventListener('pointermove', e => {
      const cc = e.target.dataset && e.target.dataset.cc;
      if (!cc) { this.tip.style.opacity = 0; this._hover = null; return; }
      if (this._hover !== cc) {
        this._hover = cc;
        this.tip.innerHTML = '';
        const c = byCC[cc];
        const info = onHover ? onHover(cc) : null;
        if (this.opts.mode === 'guess') this.tip.append(h('div.tip-title', c.name));
        else this.tip.append(h('div.tip-title', flag(cc, 24, c.flag), ' ', c.name), info);
      }
      const r = this.root.getBoundingClientRect();
      this.tip.style.opacity = 1;
      this.tip.style.left = Math.min(r.width - 220, e.clientX - r.left + 14) + 'px';
      this.tip.style.top = (e.clientY - r.top + 14) + 'px';
    });
    this.svg.addEventListener('pointerleave', () => { this.tip.style.opacity = 0; this._hover = null; });
  }
  refreshTip() { this._hover = null; }
}

export { REGIONS };
