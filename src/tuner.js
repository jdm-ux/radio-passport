// The vintage radio tuner. Owns the needle/knob UI and drives the audio engine.
import { CONFIG } from './config.js';
import { audio } from './audio.js';
import { h, esc } from './ui.js';
import { canonGenres, GENRE_LABEL, cap } from './sets.js';

const F_MIN = 87.5, F_MAX = 108.0;

/** Spread n stations over the FM band with a little jitter (stable per landing). */
export function assignFrequencies(n) {
  const span = (F_MAX - F_MIN - 1.6) / n;
  return Array.from({ length: n }, (_, i) => {
    const f = F_MIN + 0.8 + span * (i + 0.5) + (Math.random() - 0.5) * span * 0.45;
    return Math.round(f * 10) / 10;
  });
}

export class Tuner {
  /**
   * @param root container element
   * @param o { stations, freqs, lock: {uuid:sec}, dead: {uuid:true}, stamped: Set(uuid), collected: Set(uuid),
   *            scanner, explorer, onStamp(station), onTuned(station|null), onChange() }
   */
  constructor(root, o) {
    this.o = o;
    this.active = true;
    this.f = o.startFreq || F_MIN + 0.3;
    this.target = null;      // station under the needle (within capture)
    this.tuned = null;       // station whose stream is open
    this.settle = null;
    this._lastT = performance.now();
    this._lastMedia = 0;
    this._build(root);
    this._unsub = audio.on(ev => this._onAudio(ev));
    this._loop = setInterval(() => this._tick(), 200);
    this._raf = 0;
    this._render();
    this._apply();
  }

  destroy() {
    clearInterval(this._loop); clearTimeout(this.settle);
    cancelAnimationFrame(this._anim);
    this._unsub();
    window.removeEventListener('keydown', this._key);
    this.root.remove();
  }

  /** Hidden (map screen) tuners keep any live stream playing but drop the static. */
  setActive(on) {
    this.active = on;
    if (on) this.resume(); else if (!audio.isPlaying() || !this.tuned) { audio.setStatic(0, 0); }
  }
  setExplorer(on) { this.o.explorer = on; this._render(); }
  /** Something else (an album replay) took over the audio. */
  suspend() { clearTimeout(this.settle); this.tuned = null; this.target = null; this._render(); }
  resume() {
    if (this._replayActive()) return;
    this._apply(); this._render();
  }
  _replayActive() { return audio.station && !this.o.stations.includes(audio.station) && audio.status !== 'idle'; }

  // ── DOM ────────────────────────────────────────────────────
  _build(root) {
    const o = this.o;
    this.needle = h('div.needle');
    this.scale = h('div.scale', { tabindex: 0, 'aria-label': 'Frequency dial' });
    for (let f = 88; f <= 108; f += 0.5) {
      const major = f % 2 === 0;
      this.scale.append(h('div.tick' + (major ? '.major' : ''), { style: { left: this._pct(f) + '%' } }, major ? h('span', String(f)) : null));
    }
    this.markers = o.stations.map((st, i) => {
      const m = h('div.marker', { style: { left: this._pct(o.freqs[i]) + '%' }, title: '' },
        h('div.marker-notch'), h('div.marker-tags'));
      this.scale.append(m);
      return m;
    });
    this.scale.append(this.needle, h('div.mhz', 'MHz'));

    this.lamp = h('div.lamp');
    this.freqLabel = h('div.freq');
    this.dispName = h('div.disp-name');
    this.dispMeta = h('div.disp-meta');
    this.dispTags = h('div.disp-tags');
    this.dispNote = h('div.disp-note');
    this.retry = h('button.linkish', { on: { click: () => this._retry() } }, 'try again');
    this.foundLabel = h('span.found-count');
    this.display = h('div.display', h('div.disp-top', this.lamp, this.foundLabel, this.freqLabel), this.dispName, this.dispMeta, this.dispTags, this.dispNote);

    // analog signal gauge
    this.gaugeNeedle = h('div.gauge-needle');
    const gauge = h('div.gauge', h('div.gauge-face', h('div.gauge-arc'), h('span.g-lo', 'S'), h('span.g-hi', '9+'), this.gaugeNeedle, h('div.gauge-hub')), h('div.gauge-label', 'SIGNAL'));

    this.lockFill = h('div.lock-fill');
    this.lockText = h('div.lock-text', 'SIGNAL LOCK');
    const lock = h('div.lock', h('div.lock-bar', this.lockFill), this.lockText);

    this.knob = h('div.knob', { tabindex: 0, 'aria-label': 'Tuning knob: drag or scroll' }, h('div.knob-grip'), h('div.knob-dot'));
    this.favBtn = h('button.btn.ghost.seek.fav-btn', { title: 'Favorite this station', on: { click: () => { const st = this.target; if (st) { this.o.onFav(st); this._render(); } } } }, '♡');
    this.songBtn = h('button.btn.ghost.seek', { title: 'What\'s this song? Log the moment', on: { click: () => { const st = this.target; if (st) this.o.onSong(st); } } }, '🎵');
    this.stampBtn = h('button.btn.stamp-btn', { disabled: true, on: { click: () => this._stamp() } }, '🖃 Stamp it');
    this.seekBtns = [];
    const seekL = h('button.btn.ghost.seek', { title: 'Previous found station ( [ )', on: { click: () => this.seek(-1) } }, '◀◀');
    const seekR = h('button.btn.ghost.seek', { title: 'Next found station ( ] )', on: { click: () => this.seek(1) } }, '▶▶');

    this.seekBtns = [seekL, seekR];
    this.root = h('div.radio',
      h('div.radio-top', h('div.dial-window', this.scale), h('div.speaker')),
      h('div.radio-face',
        h('div.face-left', this.display),
        h('div.face-mid', gauge, lock),
        h('div.face-right', this.knob, h('div.knob-label', 'TUNING'))),
      h('div.radio-controls', seekL, this.favBtn, this.stampBtn, this.songBtn, seekR),
      h('div.radio-hint', 'Stations are hidden: turn the knob slowly (drag, scroll or ← →) and listen. The static thins and a whistle rises as you get close. Fine-tune until the needle swings right to lock the signal. ◀◀ ▶▶ hop between stations you\'ve found.'),
    );
    root.append(this.root);
    this._bindInput();
  }

  _pct(f) { return (f - F_MIN) / (F_MAX - F_MIN) * 100; }

  _bindInput() {
    // knob: rotational drag
    let drag = null;
    const center = () => { const r = this.knob.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const unblock = () => { audio.unlock(); if (audio.status === 'blocked' && this.tuned) this._open(this.tuned); };
    this.knob.addEventListener('pointerdown', e => {
      unblock();
      this.knob.setPointerCapture(e.pointerId);
      const [cx, cy] = center();
      drag = { a: Math.atan2(e.clientY - cy, e.clientX - cx) };
      this.knob.classList.add('grab');
    });
    this.knob.addEventListener('pointermove', e => {
      if (!drag) return;
      const [cx, cy] = center();
      const a = Math.atan2(e.clientY - cy, e.clientX - cx);
      let d = a - drag.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      drag.a = a;
      this.setFreq(this.f + d / (2 * Math.PI) * CONFIG.KNOB_MHZ_PER_TURN);
    });
    const end = () => { drag = null; this.knob.classList.remove('grab'); };
    this.knob.addEventListener('pointerup', end);
    this.knob.addEventListener('pointercancel', end);
    const wheel = e => { e.preventDefault(); audio.unlock(); this.setFreq(this.f + (e.deltaY > 0 ? 1 : -1) * (e.shiftKey ? 0.5 : 0.1)); };
    this.knob.addEventListener('wheel', wheel, { passive: false });
    this.scale.addEventListener('wheel', wheel, { passive: false });
    // dial window: click / drag the needle directly
    let sdrag = false;
    const toF = e => { const r = this.scale.getBoundingClientRect(); return F_MIN + (e.clientX - r.left) / r.width * (F_MAX - F_MIN); };
    this.scale.addEventListener('pointerdown', e => { unblock(); sdrag = true; this.scale.setPointerCapture(e.pointerId); this.setFreq(toF(e)); });
    this.scale.addEventListener('pointermove', e => { if (sdrag) this.setFreq(toF(e)); });
    this.scale.addEventListener('pointerup', () => { sdrag = false; });
    this._key = e => {
      if (!this.active || e.target.closest && e.target.closest('input, textarea') || document.querySelector('.modal-back')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { audio.unlock(); e.preventDefault(); this.setFreq(this.f + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.5 : 0.1)); }
      if (e.key === '[' || e.key === ']') { audio.unlock(); this.seek(e.key === ']' ? 1 : -1); }
      if ((e.key === 's' || e.key === 'Enter') && !this.stampBtn.disabled && e.target === document.body) this._stamp();
    };
    window.addEventListener('keydown', this._key);
  }

  // ── tuning ─────────────────────────────────────────────────
  setFreq(f, { fromSeek = false } = {}) {
    if (!fromSeek) cancelAnimationFrame(this._anim);
    this.f = Math.max(F_MIN, Math.min(F_MAX, f));
    this._flash = '';
    this._apply();
    this._render();
  }

  seek(dir) {
    audio.unlock();
    const fs = this.o.freqs.map((f, i) => ({ f, i })).filter(x => this._isFound(this.o.stations[x.i])).sort((a, b) => a.f - b.f);
    if (!fs.length) { this._flash = 'No stations found yet. Turn the dial slowly and listen for the whistle.'; this._render(); return; }
    let next = dir > 0 ? fs.find(x => x.f > this.f + 0.05) : [...fs].reverse().find(x => x.f < this.f - 0.05);
    if (!next) next = dir > 0 ? fs[0] : fs[fs.length - 1];
    const from = this.f, to = next.f, t0 = performance.now(), dur = 300 + Math.abs(to - from) * 55;
    cancelAnimationFrame(this._anim);
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.setFreq(from + (to - from) * e, { fromSeek: true });
      if (k < 1) this._anim = requestAnimationFrame(step);
    };
    step();
  }

  _capture(st) { return (CONFIG.CAPTURE_BY_RARITY || {})[st.rarity] || 0.2; }

  /** Station under the needle (best closeness), plus distance to the nearest one for "warmer" hints. */
  _nearest() {
    let best = null, bc = 0, hintD = Infinity;
    this.o.freqs.forEach((f, i) => {
      const d = Math.abs(f - this.f);
      hintD = Math.min(hintD, d);
      const c = 1 - d / this._capture(this.o.stations[i]);
      if (c > bc) { bc = c; best = i; }
    });
    return { i: best, closeness: bc, hintD };
  }
  _isFound(st) { return !!this.o.found[st.uuid] || CONFIG.SHOW_UNFOUND_STATIONS; }

  /** Recompute which station is under the needle, schedule tuning, set audio levels. */
  _apply() {
    const { i, closeness, hintD } = this._nearest();
    const st = i !== null ? this.o.stations[i] : null;
    this.closeness = closeness; // 1 = dead on
    this.hint = Math.max(0, 1 - hintD / CONFIG.HINT_RANGE_MHZ); // 0..1, rises as you approach any station

    if (st !== this.target) {
      this.target = st;
      clearTimeout(this.settle);
      if (this.tuned && this.tuned !== st) { audio.stopStream(); this.tuned = null; this.o.onTuned && this.o.onTuned(null); }
      if (st && !this.o.dead[st.uuid]) this.settle = setTimeout(() => this._open(st), CONFIG.TUNE_SETTLE_MS);
    }

    const live = this.tuned && this.tuned === st && audio.isPlaying();
    if (this._replayActive()) return;
    if (!this.active) {
      if (live) { audio.setStatic(0, 0); audio.setStreamLevel(1); } else audio.setStatic(0, 0);
      return;
    }
    if (live) {
      audio.setStatic(Math.pow(1 - closeness, 1.5) * 0.7, 0);
      audio.setStreamLevel(0.45 + 0.55 * Math.min(1, closeness * 1.6));
    } else if (st && this.o.dead[st.uuid]) {
      audio.setStatic(1, 0);
    } else {
      // static thins and a whistle grows as you approach a station
      audio.setStatic(1 - 0.3 * this.hint - 0.3 * closeness, this.hint * 0.8, 300 + (1 - this.hint) * 2500);
    }
  }

  _open(st) {
    if (this.target !== st) return;
    this.tuned = st;
    if (!this.o.found[st.uuid]) { this.o.found[st.uuid] = true; this._justFound = st; this.o.onChange && this.o.onChange(); }
    audio.unlock();
    audio.tune(st, { liveStatic: 0 });
    this.o.onTuned && this.o.onTuned(st);
  }

  /** A station that never started is off the air: let another one from the country take its frequency. */
  async _swapIn(old) {
    const idx = this.o.stations.indexOf(old);
    const rep = await this.o.onDead(old, idx);
    if (!rep || this.o.stations[idx] !== old || !this.markers) return;
    this.o.stations[idx] = rep;
    if (this.o.found[old.uuid]) this.o.found[rep.uuid] = true;
    delete this.o.dead[old.uuid];
    this._swapped = rep;
    this.o.onChange && this.o.onChange();
    if (this.target === old) {
      this.target = rep; this.tuned = null;
      this._render();
      setTimeout(() => { if (this.target === rep && !this.tuned) this._open(rep); }, 1400);
    } else this._render();
  }

  _retry() {
    const st = this.target; if (!st) return;
    delete this.o.dead[st.uuid];
    this.markers[this.o.stations.indexOf(st)].classList.remove('dead');
    this._open(st);
    this._render();
  }

  _onAudio(ev) {
    if (!this.tuned || ev.station !== this.tuned) { this._render(); return; }
    this._retrying = ev.retrying ? this.tuned : null;
    if (ev.status === 'dead' || ev.status === 'lost') {
      this.o.dead[this.tuned.uuid] = true;
      this.o.onChange && this.o.onChange();
      if (ev.status === 'dead' && this.o.onDead) this._swapIn(this.tuned);
    }
    if (ev.status === 'live') this._lastMedia = audio.mediaTime();
    this._apply();
    this._render();
  }

  _tick() {
    const now = performance.now(), dt = (now - this._lastT) / 1000;
    this._lastT = now;
    const st = this.tuned;
    if (st && st === this.target && audio.status === 'live' && audio.station === st) {
      const mt = audio.mediaTime();
      const flowing = mt > this._lastMedia + 0.01;
      this._lastMedia = mt;
      if (flowing && this.closeness >= CONFIG.LOCK_MIN_SIGNAL) {
        const before = this.o.lock[st.uuid] || 0;
        this.o.lock[st.uuid] = Math.min(CONFIG.LOCK_SECONDS, before + Math.min(dt, 0.6));
        if (before < CONFIG.LOCK_SECONDS && this.o.lock[st.uuid] >= CONFIG.LOCK_SECONDS) this.o.onChange && this.o.onChange();
      }
    }
    this._render();
  }

  _stamp() {
    const st = this.target;
    if (!st || this.stampBtn.disabled) return;
    this.o.onStamp(st);
  }

  markStamped(st) {
    this.o.stamped.add(st.uuid);
    this._render();
  }

  // ── render ─────────────────────────────────────────────────
  _render() {
    const o = this.o, st = this.target, i = st ? o.stations.indexOf(st) : -1;
    this.needle.style.left = this._pct(this.f) + '%';
    this.knob.style.setProperty('--rot', ((this.f - F_MIN) * 120) + 'deg');
    this.freqLabel.textContent = this.f.toFixed(1) + ' MHz';
    this.markers.forEach((m, j) => {
      const s = o.stations[j];
      m.classList.toggle('dead', !!o.dead[s.uuid]);
      m.classList.toggle('stamped', o.stamped.has(s.uuid));
      m.classList.toggle('active', j === i);
      const found = this._isFound(s);
      m.classList.toggle('unfound', !found && !o.scanner);
      m.classList.toggle('ghost', !found && o.scanner);
      const tags = m.querySelector('.marker-tags');
      const g = canonGenres(s.tags);
      const txt = o.scanner || (found && o.stamped.has(s.uuid)) ? (g.length ? g.slice(0, 2).map(x => GENRE_LABEL[x]).join(' · ') : (s.tags[0] || '—')) : '';
      if (tags.textContent !== txt) tags.textContent = txt;
    });

    const status = st && this.tuned === st ? audio.status : (st && o.dead[st.uuid] ? 'dead' : (st ? 'connecting' : 'static'));
    this.lamp.className = 'lamp ' + status;
    const name = st ? (o.explorer ? `Mystery station №${i + 1}` : st.name) : '';
    const meta = st ? [o.explorer ? null : st.state, o.explorer ? null : st.languages.map(cap).join(', '), st.codec && `${st.codec}${st.bitrate ? ' ' + st.bitrate + 'k' : ''}`].filter(Boolean).join(' · ') : '';
    let note = '';
    this.display.className = 'display ' + status;
    if (!st) {
      this.dispName.textContent = '· · · static · · ·';
      this.dispMeta.textContent = this._flash || (this.hint > 0.6 ? 'Something is very close… turn slowly' : this.hint > 0.25 ? 'A faint carrier wave… warmer' : 'Turn the dial to search the band');
    } else if (status === 'dead' || status === 'lost') {
      this.dispName.textContent = status === 'lost' ? 'Signal lost' : 'Dead signal';
      this.dispMeta.textContent = name;
      note = 'Nothing reaches us on this frequency right now. No harm done.';
    } else if (status === 'connecting') {
      this.dispName.textContent = name;
      this.dispMeta.textContent = this._retrying === st ? 'Faint signal… trying again' : 'Tuning in…';
    } else if (status === 'blocked') {
      this.dispName.textContent = name;
      this.dispMeta.textContent = 'Tap the knob to let your browser play it';
    } else {
      this.dispName.textContent = name;
      this.dispMeta.textContent = meta + (status === 'buffering' ? ' · buffering…' : '');
    }
    // faint genre tags while tuned
    const showTags = st && (status === 'live' || status === 'buffering' || o.scanner);
    const tagHtml = showTags ? st.tags.slice(0, 6).map(t => `<span>${esc(t)}</span>`).join('') : '';
    if (this.dispTags._h !== tagHtml) { this.dispTags.innerHTML = tagHtml; this.dispTags._h = tagHtml; }
    if (st && this._justFound === st && (status === 'live' || status === 'connecting')) note = note || '✦ New signal found!';
    if (st && this._swapped === st && (status === 'live' || status === 'connecting' || status === 'static')) note = '📡 The last station went off the air. Another drifted onto this frequency…';
    this.dispNote.textContent = note;
    const nFound = o.stations.filter(s => o.found[s.uuid]).length;
    this.foundLabel.textContent = `${nFound}/${o.stations.length} found`;
    this.seekBtns.forEach(b => { b.disabled = nFound === 0 && !CONFIG.SHOW_UNFOUND_STATIONS; });
    if ((status === 'dead' || status === 'lost') && !this.dispNote.contains(this.retry)) this.dispNote.append(' ', this.retry);

    // signal gauge
    const sig = !st ? this.hint * 0.3 : status === 'live' ? this.closeness : status === 'buffering' ? this.closeness * 0.5 : 0.3 + this.closeness * 0.2;
    const wobble = (Math.random() - 0.5) * (status === 'live' ? 4 : 10);
    this.gaugeNeedle.style.transform = `rotate(${-50 + sig * 100 + wobble}deg)`;

    // lock meter
    const sec = st ? (o.lock[st.uuid] || 0) : 0;
    const k = Math.min(1, sec / CONFIG.LOCK_SECONDS);
    this.lockFill.style.width = (k * 100) + '%';
    const stamped = st && o.stamped.has(st.uuid);
    const owned = st && !stamped && o.collected.has(st.uuid);
    this.lockText.textContent = !st ? 'SIGNAL LOCK' : stamped ? '✓ STAMPED' : owned ? 'ALREADY IN PASSPORT' : k >= 1 ? 'LOCKED'
      : (status === 'live' && this.closeness < CONFIG.LOCK_MIN_SIGNAL) ? 'WEAK SIGNAL · FINE-TUNE TO LOCK' : `SIGNAL LOCK · ${Math.ceil(CONFIG.LOCK_SECONDS - sec)}s`;
    this.root.classList.toggle('locked', k >= 1 && !stamped && !owned);
    const can = st && k >= 1 && !stamped && !owned && !o.dead[st.uuid];
    this.stampBtn.disabled = !can;
    const playing = st && this.tuned === st && (status === 'live' || status === 'buffering');
    this.songBtn.disabled = !playing;
    this.favBtn.disabled = !playing || o.explorer;
    const fav = st && o.isFav(st);
    this.favBtn.textContent = fav ? '♥' : '♡';
    this.favBtn.classList.toggle('on', !!fav);
    this.stampBtn.textContent = stamped ? '✓ Stamped' : owned ? 'In passport' : '🖃 Stamp it';
  }
}
