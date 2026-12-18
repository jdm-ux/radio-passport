// Optional sign-in that keeps one passport on several devices. Off unless js/config.js has a
// Supabase project in SYNC. Sign-in is email + password. The passport itself is one row per
// player in a `passports` table that only its owner can read or write (row-level security).
import { SYNC } from './config.js';
import * as store from './store.js';
import { hashStr } from './ui.js';

const LS = 'rp.sync';
const PUSH_EVERY_MS = 30e3;   // at most one upload per 30 s while playing (plus one when you leave)
let sess = load();
let pushTimer = null, lastPushAt = 0, busy = false;
let hold = false;   // both copies changed and the player hasn't picked one yet: upload nothing
const listeners = [];
let status = sess ? 'idle' : 'off';
let lastError = '';

function load() { try { return JSON.parse(localStorage.getItem(LS)) || null; } catch { return null; } }
function keep() { if (sess) localStorage.setItem(LS, JSON.stringify(sess)); else localStorage.removeItem(LS); }
function setStatus(s, extra = {}) { status = s; lastError = s === 'error' ? (extra.message || '') : ''; for (const fn of listeners) fn({ status: s, ...extra }); }

export const enabled = () => !!(SYNC && SYNC.URL && SYNC.KEY);
export const signedIn = () => enabled() && !!sess;
export const account = () => sess && sess.user ? sess.user.email : '';
export const lastSynced = () => sess && sess.syncedAt ? new Date(sess.syncedAt) : null;
export const getStatus = () => status;
export const getError = () => lastError;
export const on = fn => listeners.push(fn);
let onRemote = null, onConflict = null;
/** The game tells sync how to load a passport from elsewhere, and how to ask which copy to keep. */
export function hooks(h) { onRemote = h.onRemote; onConflict = h.onConflict; }

async function call(path, { method = 'GET', body, auth = true, headers = {}, keepalive = false } = {}) {
  const h = { apikey: SYNC.KEY, 'Content-Type': 'application/json', ...headers };
  if (auth) h.Authorization = 'Bearer ' + (await token());
  const res = await fetch(SYNC.URL.replace(/\/$/, '') + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, keepalive });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.msg || data.message || data.error_description || data.error)) || `HTTP ${res.status}`;
    const err = new Error(`${msg} (${res.status}${data && data.code ? ', ' + data.code : ''})`); err.status = res.status; throw err;
  }
  return data;
}
function takeSession(d) {
  const old = sess || {};
  sess = { ...old, access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, user: { id: d.user.id, email: d.user.email } };
  keep();
}
async function token() {
  if (!sess) throw new Error('Not signed in');
  if (Date.now() < sess.expires_at - 60e3) return sess.access_token;
  try {
    takeSession(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: sess.refresh_token }, auth: false }));
  } catch (e) {
    if (e.status === 400 || e.status === 401) { sess = null; keep(); setStatus('off', { message: 'Your sign-in expired. Sign in again to keep syncing.' }); }
    throw e;
  }
  return sess.access_token;
}

// ── signing in & out ─────────────────────────────────────────
async function started(d) {
  takeSession(d);
  sess.syncedAt = null; sess.remoteAt = null; sess.hash = null; keep();
  try { await firstSync(); }   // signed in either way; a sync problem shows in Settings and retries later
  catch (e) { setStatus(navigator.onLine === false ? 'offline' : 'error', { message: e.message }); }
}
export async function signIn(email, password) {
  await started(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password }, auth: false }));
}
/** Returns 'signed-in', or 'confirm' when the project wants the email confirmed first. */
export async function signUp(email, password) {
  const d = await call('/auth/v1/signup', { method: 'POST', body: { email, password }, auth: false });
  if (d && d.access_token) { await started(d); return 'signed-in'; }
  if (d && Array.isArray(d.identities) && !d.identities.length) { const e = new Error('An account with this email already exists. Sign in instead.'); throw e; }
  return 'confirm';
}
/** Emails a link that comes back here to choose a new password. */
export async function forgotPassword(email) {
  const back = location.origin + location.pathname;
  await call('/auth/v1/recover?redirect_to=' + encodeURIComponent(back), { method: 'POST', body: { email }, auth: false });
}
/** If this page was opened from a password-reset email, the session it carries (and clears the URL). */
export function recoveryFromUrl() {
  if (!enabled() || !/type=recovery/.test(location.hash)) return null;
  const q = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  return q.get('access_token') ? { access_token: q.get('access_token'), refresh_token: q.get('refresh_token'), expires_in: +q.get('expires_in') || 3600 } : null;
}
export async function setNewPassword(rec, password) {
  const h = { apikey: SYNC.KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + rec.access_token };
  const res = await fetch(SYNC.URL.replace(/\/$/, '') + '/auth/v1/user', { method: 'PUT', headers: h, body: JSON.stringify({ password }) });
  const user = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(user.msg || user.message || `HTTP ${res.status}`);
  await started({ ...rec, user });
}
export async function signOut() {
  try { await call('/auth/v1/logout', { method: 'POST' }); } catch { /* signing out locally is what matters */ }
  sess = null; hold = false; keep(); setStatus('off');
}

// ── syncing ──────────────────────────────────────────────────
const summary = s => ({ stamps: (s.postcards || []).length, countries: new Set((s.postcards || []).map(p => p.cc)).size, miles: s.miles || 0 });
const isBlank = s => !(s.postcards || []).length && !s.milesLifetime && !s.trip;

async function getRemote() {
  const rows = await call(`/rest/v1/passports?select=data,updated_at&user_id=eq.${sess.user.id}`);
  return rows && rows[0] ? rows[0] : null;
}
async function push({ leaving = false } = {}) {
  if (!signedIn() || busy || hold) return;
  const json = JSON.stringify(store.getState()), h = hashStr(json);
  if (h === sess.hash) return;
  busy = true; setStatus('syncing');
  try {
    const at = new Date().toISOString();
    const rows = await call('/rest/v1/passports?on_conflict=user_id', {
      method: 'POST', keepalive: leaving && json.length < 60000,
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: [{ user_id: sess.user.id, data: JSON.parse(json), updated_at: at }],
    });
    sess.remoteAt = rows && rows[0] ? rows[0].updated_at : at; sess.hash = h; sess.syncedAt = Date.now(); keep();
    lastPushAt = Date.now();
    setStatus('synced');
  } catch (e) { setStatus(navigator.onLine === false ? 'offline' : 'error', { message: e.message }); }
  finally { busy = false; }
}
function adopt(row) {
  const s = onRemote ? onRemote(row.data) : store.replaceState(row.data);
  sess.remoteAt = row.updated_at; sess.hash = hashStr(JSON.stringify(s || store.getState())); sess.syncedAt = Date.now(); keep();
  setStatus('synced');
}

/** Right after signing in: one copy on each side. Empty side → take the other; both full → ask. */
async function firstSync() {
  setStatus('syncing');
  const remote = await getRemote();
  const local = store.getState();
  if (!remote) return push();
  if (isBlank(local)) return adopt(remote);
  if (JSON.stringify(remote.data) === JSON.stringify(local)) { sess.remoteAt = remote.updated_at; sess.hash = hashStr(JSON.stringify(local)); sess.syncedAt = Date.now(); keep(); return setStatus('synced'); }
  return resolve(remote, true);
}
async function resolve(remote, first) {
  hold = true; setStatus('choose');
  const choice = onConflict ? await onConflict({ here: summary(store.getState()), there: summary(remote.data), thereAt: remote.updated_at, first }) : 'here';
  if (!choice) return;            // closed without choosing: keep both as they are, ask again next time
  hold = false;
  if (choice === 'there') { store.keepReplaced(store.getState(), 'This device\'s copy, replaced by your account\'s'); adopt(remote); }
  else { store.keepReplaced(remote.data, 'Your account\'s copy, replaced by this device\'s'); sess.hash = null; keep(); await push(); }
}

/** Opening the game, or coming back to it: has the other device moved on? */
export async function check() {
  if (!signedIn() || busy) return;
  try {
    busy = true; setStatus('syncing');
    const remote = await getRemote();
    busy = false;
    const localChanged = hashStr(JSON.stringify(store.getState())) !== sess.hash;
    if (!remote) return push();
    if (remote.updated_at === sess.remoteAt) { setStatus('synced'); return localChanged ? push() : undefined; }
    if (!localChanged) return adopt(remote);          // only the other device changed: take it
    return resolve(remote, false);                    // both changed since the last sync: ask
  } catch (e) { busy = false; setStatus(navigator.onLine === false ? 'offline' : 'error', { message: e.message }); }
}
export const syncNow = async () => { await check(); await push(); };

// every save schedules an upload (throttled); leaving the page sends it straight away
store.onSave(() => {
  if (!signedIn() || pushTimer) return;
  pushTimer = setTimeout(() => { pushTimer = null; push(); }, Math.max(3000, PUSH_EVERY_MS - (Date.now() - lastPushAt)));
});
document.addEventListener('visibilitychange', () => {
  if (!signedIn()) return;
  if (document.visibilityState === 'hidden') { clearTimeout(pushTimer); pushTimer = null; push({ leaving: true }); }
  else check();
});
window.addEventListener('online', () => signedIn() && check());
