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

let toastWrap;
export function toast(msg, { icon = '', ms = 3200, kind = '' } = {}) {
  if (!toastWrap) { toastWrap = h('div.toasts'); document.body.appendChild(toastWrap); }
  const t = h('div.toast' + (kind ? '.' + kind : ''), icon ? h('span.toast-icon', icon) : null, h('span', msg));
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
    box.prepend(h('button.modal-x', { title: 'Close', 'aria-label': 'Close', on: { click: close } }, '×'));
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
