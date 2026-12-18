// Audio: Web Audio static (generated noise) + an <audio> element for the real stream.
// Streams are NOT routed through Web Audio (cross-origin streams would be silenced),
// so crossfades are done by ramping the element's volume against the static gain.
import { CONFIG } from './config.js';

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.muted = false;
    this.staticLevel = 0;        // 0..1 desired static amount
    this.streamLevel = 0;        // 0..1 desired stream amount (before master volume)
    this.el = null;              // current HTMLAudioElement
    this.token = 0;              // increments on each tune; stale callbacks are ignored
    this.status = 'idle';        // idle | static | connecting | live | dead | lost
    this.listeners = new Set();
    this._fade = null;
    this._streamFade = 1;        // crossfade multiplier for the stream (0..1)
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(extra = {}) { for (const fn of this.listeners) fn({ status: this.status, ...extra }); }

  /** Must be called from a user gesture (click / key / drag). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this._buildStatic();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  _buildStatic() {
    const ctx = this.ctx, sr = ctx.sampleRate, len = sr * 3;
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      brown = (brown + 0.02 * w) / 1.02;
      d[i] = w * 0.55 + brown * 2.2;
      if (Math.random() < 0.00035) { // crackle pops
        const n = 20 + Math.random() * 120;
        for (let k = 0; k < n && i + k < len; k++) d[i + k] += (Math.random() * 2 - 1) * (1 - k / n) * 0.9;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1600; bp.Q.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 600;
    lfo.connect(lfoGain).connect(bp.frequency);
    // heterodyne whistle you hear when close to (but not on) a station
    this.whistle = ctx.createOscillator(); this.whistle.type = 'sine'; this.whistle.frequency.value = 900;
    this.whistleGain = ctx.createGain(); this.whistleGain.gain.value = 0;
    this.staticGain = ctx.createGain(); this.staticGain.gain.value = 0;
    this.master = ctx.createGain(); this.master.gain.value = this._masterVal();
    src.connect(bp).connect(this.staticGain);
    this.whistle.connect(this.whistleGain).connect(this.staticGain);
    this.staticGain.connect(this.master).connect(ctx.destination);
    src.start(); lfo.start(); this.whistle.start();
  }

  _masterVal() { return this.muted ? 0 : this.volume; }

  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this._apply(); }
  setMuted(m) { this.muted = !!m; this._apply(); }

  _apply(rampSec = 0.08) {
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this._masterVal(), t, 0.03);
      this.staticGain.gain.setTargetAtTime(this.staticLevel * CONFIG.STATIC_LEVEL * 2.2, t, rampSec);
    }
    if (this.el) {
      this.el.muted = this.muted;
      this.el.volume = Math.max(0, Math.min(1, this.volume * this.streamLevel * this._streamFade));
    }
  }

  /** How much static to play (0..1) and, near a station, how strong the whistle is (0..1). */
  setStatic(level, whistle = 0, whistleHz = 900) {
    this.staticLevel = Math.max(0, Math.min(1, level));
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.whistleGain.gain.setTargetAtTime(whistle * 0.05, t, 0.05);
      this.whistle.frequency.setTargetAtTime(whistleHz, t, 0.05);
    }
    this._apply();
  }
  setStreamLevel(level) { this.streamLevel = Math.max(0, Math.min(1, level)); this._apply(); }

  /** Start a real stream. Calls back via on() listeners with status changes. */
  tune(station, { liveStatic = 0 } = {}) {
    this.stopStream();
    const token = ++this.token;
    this.station = station;
    this.status = 'connecting';
    this._emit({ station });
    const el = new Audio();
    el.preload = 'none';
    el.crossOrigin = null; // plain playback; no CORS needed
    this.el = el;
    this._streamFade = 0;
    this._apply();
    let started = false;
    const dead = (why) => {
      if (token !== this.token) return;
      clearTimeout(timer);
      this._killEl(el);
      if (this.el === el) this.el = null;
      this.status = started ? 'lost' : 'dead';
      this.setStatic(1);
      this._emit({ station, why });
    };
    const timer = setTimeout(() => { if (!started) dead('timeout'); }, CONFIG.DEAD_STREAM_SECONDS * 1000);
    el.addEventListener('playing', () => {
      if (token !== this.token) return;
      if (!started) {
        started = true; clearTimeout(timer);
        this.status = 'live';
        this._crossfadeIn(token, liveStatic);
        this._emit({ station });
      } else if (this.status === 'buffering') { this.status = 'live'; this._emit({ station }); }
    });
    el.addEventListener('waiting', () => {
      if (token !== this.token || !started) return;
      this.status = 'buffering'; this._emit({ station });
    });
    el.addEventListener('error', () => dead('error'));
    el.addEventListener('ended', () => dead('ended'));
    el.src = station.url;
    const p = el.play();
    if (p && p.catch) p.catch(err => { if (err && err.name === 'NotAllowedError') { this.status = 'blocked'; this._emit({ station }); } else dead('play-failed'); });
    return token;
  }

  _crossfadeIn(token, liveStatic) {
    const start = performance.now(), dur = CONFIG.CROSSFADE_MS, from = this.staticLevel;
    cancelAnimationFrame(this._fade);
    const step = () => {
      if (token !== this.token) return;
      const k = Math.min(1, (performance.now() - start) / dur);
      const e = k * k * (3 - 2 * k);
      this._streamFade = e;
      this.staticLevel = from + (liveStatic - from) * e;
      this._apply(0.02);
      if (k < 1) this._fade = requestAnimationFrame(step);
    };
    step();
  }

  _killEl(el) {
    try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* ignore */ }
  }

  /** Stop the stream (static keeps running). */
  stopStream() {
    this.token++;
    cancelAnimationFrame(this._fade);
    if (this.el) {
      const el = this.el, v0 = el.volume, t0 = performance.now();
      this.el = null;
      const fade = () => { // quick fade out so it doesn't click
        const k = Math.min(1, (performance.now() - t0) / 250);
        try { el.volume = v0 * (1 - k); } catch { /* ignore */ }
        if (k < 1) requestAnimationFrame(fade); else this._killEl(el);
      };
      fade();
    }
    this.station = null;
    if (this.status !== 'idle') { this.status = 'static'; this._emit({}); }
  }

  /** Silence everything. */
  stopAll() {
    this.stopStream();
    this.setStatic(0);
    this.status = 'idle';
    this._emit({});
  }

  /** A soft rubber-stamp "thunk". */
  thunk() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.16);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9 * this.volume + 0.05, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.25);
    this._noiseBurst(0.06, 900, 0.35);
  }
  /** Paper rustle for album pages. */
  pageTurn() { if (this.ctx && !this.muted) this._noiseBurst(0.18, 3500, 0.12); }
  _noiseBurst(dur, freq, amp) {
    const ctx = this.ctx, t = ctx.currentTime, n = Math.floor(ctx.sampleRate * dur);
    const b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    const s = ctx.createBufferSource(); s.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.value = amp * this.volume;
    s.connect(f).connect(g).connect(ctx.destination); s.start(t);
  }

  isPlaying() { return this.status === 'live' || this.status === 'buffering'; }
  /** Seconds of media actually played (used to fill the lock meter only while audio flows). */
  mediaTime() { return this.el ? this.el.currentTime : 0; }
}

export const audio = new AudioEngine();
