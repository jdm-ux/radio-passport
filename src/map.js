// The world map: SVG, pan/zoom, region locks, markers, night shading, pick mode.
import { COUNTRIES, MAP_W, MAP_H, LAT_TOP, LAT_BOT } from './worlddata.js';
import { REGIONS } from './config.js';
import { h, flag } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
const px = lng => (lng + 180) / 360 * MAP_W;
const py = lat => (LAT_TOP - lat) / (LAT_TOP - LAT_BOT) * MAP_H;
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
    const defs = s('defs');
    defs.innerHTML = `
      <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(90,65,40,.25)" stroke-width="2"/></pattern>
      <radialGradient id="sea" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#cfe0da"/><stop offset="1" stop-color="#a9c4bf"/></radialGradient>`;
    this.svg.append(defs);
    this.svg.append(s('rect', { x: -2000, y: -2000, width: MAP_W + 4000, height: MAP_H + 4000, fill: 'url(#sea)', class: 'sea' }));
    // graticule
    const grat = s('g', { class: 'graticule' });
    for (let lng = -150; lng <= 150; lng += 30) grat.append(s('line', { x1: px(lng), y1: 0, x2: px(lng), y2: MAP_H }));
    for (let lat = -30; lat <= 60; lat += 30) grat.append(s('line', { x1: 0, y1: py(lat), x2: MAP_W, y2: py(lat) }));
    this.svg.append(grat);
    this.gCountries = s('g', { class: 'countries' });
    this.gNight = s('path', { class: 'night' });
    this.gDots = s('g', { class: 'dots' });
    this.gMarks = s('g', { class: 'marks' });
    this.gFlight = s('g', { class: 'flight' });
    this.svg.append(this.gCountries, this.gNight, this.gDots, this.gMarks, this.gFlight);

    this.els = {};
    for (const c of COUNTRIES) {
      const small = !c.d || c.area < 2600;
      if (c.d) {
        const p = s('path', { d: c.d, 'data-cc': c.cc, class: 'country' });
        this.gCountries.append(p);
        this.els[c.cc] = [p];
      }
      if (small) {
        const dot = s('circle', { cx: c.x, cy: c.y, r: 2.2, 'data-cc': c.cc, class: 'country dot' });
        this.gDots.append(dot);
        (this.els[c.cc] = this.els[c.cc] || []).push(dot);
      }
    }
    this.tip = h('div.map-tip');
    root.append(this.svg, this.tip);
    this._bindPanZoom();
    this._bindHover(onHover);
  }

  update(o) {
    Object.assign(this.opts, o);
    const { regions, visited, featured, holidays, night, current, mode } = this.opts;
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
      }
    }
    this.gNight.setAttribute('d', night && mode !== 'guess' ? nightPath(now) : '');
    // markers
    this.gMarks.innerHTML = '';
    if (mode !== 'guess') {
      const mark = (cc, txt, cls, dy = 0) => {
        const c = byCC[cc]; if (!c) return;
        const t = s('text', { x: c.x, y: c.y + dy, class: 'mark ' + cls }); t.textContent = txt;
        this.gMarks.append(t);
      };
      for (const cc of Object.keys(holidays)) if (cc !== featured) mark(cc, '🎉', 'm-holiday');
      if (featured) mark(featured, '★', 'm-featured');
      if (current) {
        const c = byCC[current];
        if (c) { const pin = s('g', { class: 'pin', transform: `translate(${c.x},${c.y})` }); pin.innerHTML = '<path d="M0,0 C-4,-6 -6,-9 -6,-12 A6,6 0 1 1 6,-12 C6,-9 4,-6 0,0Z"/><circle cy="-12" r="2.2" fill="#f6ecd7"/>'; this.gMarks.append(pin); }
      }
    }
    this._scaleMarks();
  }

  /** Animated dashed flight path between two countries; resolves when done. */
  flight(fromCC, toCC) {
    return new Promise(res => {
      const a = byCC[fromCC], b = byCC[toCC];
      if (!b) return res();
      const ax = a ? a.x : b.x - 60, ay = a ? a.y : b.y + 40;
      const mx = (ax + b.x) / 2, my = Math.min(ay, b.y) - Math.max(25, Math.hypot(b.x - ax, b.y - ay) * 0.3);
      const d = `M${ax},${ay} Q${mx},${my} ${b.x},${b.y}`;
      const path = s('path', { d, class: 'flight-path' });
      const plane = s('text', { class: 'plane' }); plane.textContent = '✈';
      this.gFlight.innerHTML = ''; this.gFlight.append(path, plane);
      const len = path.getTotalLength();
      const t0 = performance.now(), dur = 1500;
      const sc = this.vb.w / MAP_W;
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / dur), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const p = path.getPointAtLength(len * e), p2 = path.getPointAtLength(Math.min(len, len * e + 1));
        const ang = Math.atan2(p2.y - p.y, p2.x - p.x) * 180 / Math.PI;
        plane.setAttribute('transform', `translate(${p.x},${p.y}) rotate(${ang}) scale(${Math.max(.35, sc)})`);
        path.style.strokeWidth = Math.max(.6, 1.6 * sc);
        // reveal path progressively
        path.style.strokeDasharray = `${len * e} ${len}`;
        if (k < 1) requestAnimationFrame(step); else setTimeout(() => { this.gFlight.innerHTML = ''; res(); }, 250);
      };
      step();
    });
  }

  // ── pan & zoom ─────────────────────────────────────────────
  _setVB(x, y, w) {
    w = Math.max(70, Math.min(MAP_W, w));
    const hh = w * MAP_H / MAP_W;
    x = Math.max(-w * 0.1, Math.min(MAP_W - w * 0.9, x));
    y = Math.max(-hh * 0.1, Math.min(MAP_H - hh * 0.9, y));
    this.vb = { x, y, w, h: hh };
    this.svg.setAttribute('viewBox', `${x} ${y} ${w} ${hh}`);
    this._scaleMarks();
  }
  _scaleMarks() {
    const k = this.vb.w / MAP_W;
    this.svg.style.setProperty('--k', k);
    for (const d of this.gDots.children) d.setAttribute('r', Math.max(0.9, 3.2 * k));
    for (const t of this.gMarks.querySelectorAll('text')) t.setAttribute('font-size', Math.max(5, 16 * k));
    for (const p of this.gMarks.querySelectorAll('.pin')) {
      const tr = p.getAttribute('transform').replace(/ scale\(.*\)/, '');
      p.setAttribute('transform', `${tr} scale(${Math.max(.3, 1.3 * k)})`);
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
    const nw = Math.max(70, Math.min(MAP_W, this.vb.w * f));
    const k = nw / this.vb.w;
    this._setVB(p.x - (p.x - this.vb.x) * k, p.y - (p.y - this.vb.y) * k, nw);
  }
  zoomToRegion(region) {
    if (!region) return this._animateTo(0, 0, MAP_W);
    const list = COUNTRIES.filter(c => c.region === region && c.area > 3000);
    // robust bbox (ignore far-flung territories)
    const xs = list.map(c => c.x).sort((a, b) => a - b), ys = list.map(c => c.y).sort((a, b) => a - b);
    const q = (arr, t) => arr[Math.floor((arr.length - 1) * t)];
    let x0 = q(xs, .04), x1 = q(xs, .96), y0 = q(ys, .04), y1 = q(ys, .96);
    const pad = 30; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    let w = Math.max(x1 - x0, (y1 - y0) * MAP_W / MAP_H);
    this._animateTo((x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - w * MAP_H / MAP_W / 2, w);
  }
  focusCountry(cc, w = 260) {
    const c = byCC[cc]; if (!c) return;
    this._animateTo(c.x - w / 2, c.y - w * MAP_H / MAP_W / 2, w);
  }
  _animateTo(x, y, w) {
    const a = { ...this.vb }, t0 = performance.now(), dur = 600;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      this._setVB(a.x + (x - a.x) * e, a.y + (y - a.y) * e, a.w + (w - a.w) * e);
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
