// Tiny DOM helpers, modal and toast.

/** h('div.card#id', {attrs, on:{click}}, ...children) */
export function h(sel, attrs, ...kids) {
  if (attrs === null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) { kids.unshift(attrs); attrs = {}; }
  const [, tag = 'div', rest = ''] = /^([a-z0-9-]*)(.*)$/i.exec(sel);
  const el = document.createElement(tag || 'div');
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) m[1] === '.' ? el.classList.add(m[2]) : (el.id = m[2]);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv); }
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'class') el.className += ' ' + v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (s, r = document) => r.querySelector(s);
// temperature in the player's chosen unit (°F by default)
let tempUnit = 'F';
export const setTempUnit = u => { tempUnit = u === 'C' ? 'C' : 'F'; };
export const temp = c => (c === null || c === undefined) ? '' : tempUnit === 'C' ? `${Math.round(c)}°C` : `${Math.round(c * 9 / 5 + 32)}°F`;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = n => Math.round(n).toLocaleString('en-US');

/** Flag image (flagcdn, what REST Countries itself links to) with emoji fallback. */
export function flag(cc, size = 40, emoji = '') {
  const img = h('img.flag', { src: `https://flagcdn.com/w${size <= 40 ? 40 : 80}/${cc.toLowerCase()}.png`, alt: emoji || cc, loading: 'lazy', width: size, height: Math.round(size * 0.67) });
  img.onerror = () => { const s = h('span.flag-emoji', emoji || cc); img.replaceWith(s); };
  return img;
}

// Line icons (24px grid, drawn with currentColor). A fresh element per call.
const ICONS = {
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  prev: '<path d="M11 6l-6 6 6 6M19 6l-6 6 6 6"/>',
  next: '<path d="M13 6l6 6-6 6M5 6l6 6-6 6"/>',
  radio: '<rect x="3" y="8" width="18" height="12"/><path d="M7 8l10-5"/><circle cx="15.5" cy="14" r="2.5"/><path d="M6 12h4M6 16h4"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  passport: '<rect x="5" y="3" width="14" height="18"/><circle cx="12" cy="10" r="3"/><path d="M9 16h6"/>',
  shop: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  gear: '<path d="M10.3 3h3.4l.5 2.6 1.8.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.8 2.6.5v3.4l-2.6.5-.8 1.8 1.5 2.2-2.4 2.4-2.2-1.5-1.8.8-.5 2.6h-3.4l-.5-2.6-1.8-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.8L2 13.7v-3.4l2.6-.5.8-1.8-1.5-2.2 2.4-2.4 2.2 1.5 1.8-.8z"/><circle cx="12" cy="12" r="3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  plane: '<path d="M10.5 3.5l1.5-1.5 1.5 1.5V9l7 4v2l-7-2v5l2 1.5V21l-3.5-1-3.5 1v-1.5l2-1.5v-5l-7 2v-2l7-4z"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  stop: '<rect x="6" y="6" width="12" height="12"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
};
export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ic ic-${name}" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return t.content.firstChild;
}

let toastWrap;
export function toast(msg, { ms = 3200, kind = '' } = {}) {
  if (!toastWrap) { toastWrap = h('div.toasts'); document.body.appendChild(toastWrap); }
  const t = h('div.toast' + (kind ? '.' + kind : ''), h('span', msg));
  toastWrap.appendChild(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 500);
}

const stack = [];
/** Open a modal. Returns {el, close}. */
export function modal(content, { cls = '', onClose, dismissable = true } = {}) {
  const box = h('div.modal' + (cls ? '.' + cls.split(' ').join('.') : ''), content);
  const back = h('div.modal-back', box);
  const close = () => {
    if (!back.isConnected) return;
    back.classList.add('closing');
    setTimeout(() => back.remove(), 220);
    const i = stack.indexOf(close); if (i >= 0) stack.splice(i, 1);
    onClose && onClose();
    if (!stack.length) document.dispatchEvent(new Event('rp:modals-closed'));
  };
  if (dismissable) {
    back.addEventListener('pointerdown', e => { if (e.target === back) back._down = true; });
    back.addEventListener('click', e => { if (e.target === back && back._down) close(); back._down = false; });
    box.prepend(h('button.modal-x', { title: 'Close', 'aria-label': 'Close', on: { click: close } }, '✕'));
  }
  document.body.appendChild(back);
  stack.push(close);
  return { el: box, back, close };
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && stack.length) stack[stack.length - 1](); });
export const modalOpen = () => stack.length > 0;

export function confirmBox(title, text, okLabel = 'OK', cancelLabel = 'Cancel') {
  return new Promise(res => {
    let done = false;
    const m = modal([
      h('h2', title), h('p', text),
      h('div.row.end',
        h('button.btn.ghost', { on: { click: () => { done = true; m.close(); res(false); } } }, cancelLabel),
        h('button.btn', { on: { click: () => { done = true; m.close(); res(true); } } }, okLabel)),
    ], { cls: 'small', onClose: () => { if (!done) res(false); } });
  });
}

export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function hashStr(s) {
  let x = 2166136261;
  for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  return x >>> 0;
}
