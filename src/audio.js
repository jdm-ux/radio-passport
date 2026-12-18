// Audio: Web Audio static (generated noise) + an <audio> element for the real stream.
// Streams are NOT routed through Web Audio (cross-origin streams would be silenced),
// so crossfades are done by ramping the element's volume against the static gain.
import { CONFIG } from './config.js';

// a fraction of a second of silence, used to "prime" the players on the first tap
const SILENCE = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';

// Phone speakers are loudest right where the hiss sits, so static is turned down on touch screens.
const STATIC_SCALE = matchMedia('(pointer: coarse)').matches ? (CONFIG.STATIC_LEVEL_TOUCH ?? 0.55) : 1;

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
    // Two reusable players, taken in turn (one can fade out while the next starts). Reusing them
    // matters on iPhone/iPad: Safari only lets a player start without a tap once a tap has started
    // it, so both are "primed" with a moment of silence on the first tap (see unlock()).
    this.players = [new Audio(), new Audio()];
    this.players.forEach(el => { el.preload = 'none'; el.setAttribute('playsinline', ''); });
    this._turn = 0;
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(extra = {}) { for (const fn of this.listeners) fn({ status: this.status, ...extra }); }

  /** Must be called from a user gesture (click / key / drag). */
  unlock() {
    // iPhone: without this, generated sound (the static) obeys the silent switch while streams
    // don't, so static would only appear once the first station started playing.
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this._buildStatic();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    for (const el of this.players) {
      if (el._primed || el._priming || el === this.el) continue;
      el._priming = true;
      el.src = SILENCE; el.muted = true;
      const p = el.play();
      const done = ok => { el._priming = false; if (ok) el._primed = true; if (el !== this.el) { el.pause(); el.muted = false; } };
      if (p && p.then) p.then(() => done(true), () => done(false)); else done(true);
    }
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
      this.staticGain.gain.setTargetAtTime(this.staticLevel * CONFIG.STATIC_LEVEL * 2.2 * STATIC_SCALE, t, rampSec);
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
    const el = this.players[this._turn++ % 2];
    const off = new AbortController(); // drops this tune's listeners when it ends
    el._off && el._off.abort(); el._off = off;
    el._priming = false; el.muted = this.muted;
    el.preload = 'none';
    el.removeAttribute('crossorigin'); // plain playback; no CORS needed
    this.el = el;
    this._streamFade = 0;
    this._apply();
    let started = false, tries = 0, timer, ending = false;
    const begin = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!started) fail('timeout'); }, CONFIG.DEAD_STREAM_SECONDS * 1000);
      el.src = station.url;
      const p = el.play();
      if (p && p.catch) p.catch(err => {
        if (token !== this.token) return;
        if (err && err.name === 'NotAllowedError') { clearTimeout(timer); this.status = 'blocked'; this._emit({ station }); }
        else if (err && err.name !== 'AbortError') fail('play-failed');
      });
    };
    // a stream that hasn't started gets one more try (slow phones, sleepy servers) before it's dead
    const fail = why => {
      if (token !== this.token) return;
      if (!started && tries < CONFIG.STREAM_RETRIES) {
        tries++; clearTimeout(timer);
        this._emit({ station, retrying: tries });
        try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* ignore */ }
        setTimeout(() => { if (token === this.token) begin(); }, 800);
        return;
      }
      dead(why);
    };
    const dead = (why) => {
      if (token !== this.token) return;
      clearTimeout(timer); ending = true;
      if (this.el === el) this.el = null;
      this._killEl(el);
      this.status = started ? 'lost' : 'dead';
      this.setStatic(1);
      this._emit({ station, why });
    };
    const L = { signal: off.signal };
    el.addEventListener('playing', () => {
      if (token !== this.token) return;
      if (!started) {
        started = true; clearTimeout(timer);
        this.status = 'live';
        this._crossfadeIn(token, liveStatic);
        this._emit({ station });
      } else if (this.status === 'buffering') { this.status = 'live'; this._emit({ station }); }
    }, L);
    // paused from outside the game: the lock screen, headphones, a phone call. Live radio can't
    // pick up where it left off, so it waits as "paused" and reopens fresh on play.
    el.addEventListener('pause', () => {
      if (token !== this.token || !started || ending || this.status === 'paused') return;
      clearTimeout(timer); cancelAnimationFrame(this._fade);
      this.status = 'paused'; this.setStatic(0); this._emit({ station });
    }, L);
    el.addEventListener('waiting', () => {
      if (token !== this.token || !started) return;
      this.status = 'buffering'; this._emit({ station });
    }, L);
    el.addEventListener('error', () => { if (el.getAttribute('src')) fail('error'); }, L);
    el.addEventListener('ended', () => dead('ended'), L);
    begin();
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
    if (el === this.el) return; // already reused for the next station
    el._off && el._off.abort();
    try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* ignore */ }
  }

  /** Stop the stream (static keeps running). */
  stopStream() {
    this.token++;
    cancelAnimationFrame(this._fade);
    if (this.el) {
      const el = this.el, v0 = el.volume, t0 = performance.now(), off = el._off;
      this.el = null;
      const fade = () => { // quick fade out so it doesn't click
        if (el._off !== off) return; // this player was already picked up for the next station
        const k = Math.min(1, (performance.now() - t0) / 250);
        try { el.volume = v0 * (1 - k); } catch { /* ignore */ }
        if (k < 1) requestAnimationFrame(fade); else this._killEl(el);
      };
      fade();
    }
    this.station = null;
    if (this.status !== 'idle') { this.status = 'static'; this._emit({}); }
  }

  /** Pause the live station (it restarts fresh on resume: you can't rewind a broadcast). */
  pause() {
    if (!this.station || !this.isPlaying()) return;
    const st = this.station;
    cancelAnimationFrame(this._fade);
    try { this.el && this.el.pause(); } catch { /* ignore */ }
    if (this.status !== 'paused') { this.status = 'paused'; this.setStatic(0); this._emit({ station: st }); }
  }
  resume() {
    if (this.status !== 'paused' || !this.station) return false;
    this.unlock();
    this.tune(this.station);
    return true;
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
