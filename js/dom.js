// 画面まわりの小さな部品
import { esc } from './text.js';
export const $ = s => document.querySelector(s);
export const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
let tt; export const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); };
export const confirmBox = (text, yes = 'はい', bad = false, no = 'やめる') => new Promise(r => { const d = el(`<div class="dlg" role="alertdialog" aria-modal="true"><div><p></p><div class="row"><button class="btn" data-v="">${esc(no)}</button><button class="btn ${bad ? 'ng' : 'go'}" data-v="1">${esc(yes)}</button></div></div></div>`); d.querySelector('p').textContent = text; d.onclick = e => { const b = e.target.closest('button'); if (b || e.target === d) { d.remove(); r(!!b?.dataset.v); } }; document.body.append(d); d.querySelector('.go,.ng').focus(); });
const icon = { more: '<circle cx="5" cy="12" r="1.100"/><circle cx="12" cy="12" r="1.100"/><circle cx="19" cy="12" r="1.100"/>', plus: '<path d="M12 4H7a3 3 0 00-3 3v10a3 3 0 003 3h10a3 3 0 003-3v-5M17.500 3.700a1.950 1.950 0 012.800 2.800L12.800 14l-3.600.8.800-3.600z"/>', gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.600"/><circle cx="8" cy="17" r="2.600"/>', cap: '<path d="M2.500 9.500L12 5l9.500 4.500L12 14zM6.500 11.500V16c1.500 1.600 9.500 1.600 11 0v-4.500M21.500 9.500V15"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>', re: '<path d="M4 12a8 8 0 0114-5.300L20 9M20 4v5h-5M20 12a8 8 0 01-14 5.300L4 15M4 20v-5h5"/>', say: '<path d="M4 10v4h4l5 4V6L8 10zM17 9a4 4 0 010 6"/>', edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', del: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>', share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>' };
export const svg = k => `<svg viewBox="0 0 24 24">${icon[k]}</svg>`;


// 「…」を押した時の小さなメニュー。外側を押すかEscで閉じる
export function popMenu(at, items) {
  document.querySelector('.pop')?.remove(); const p = el('<div class="pop" role="menu"></div>'), r = at.getBoundingClientRect();
  const close = () => { p.remove(); removeEventListener('pointerdown', out, true); removeEventListener('keydown', key, true); }, out = e => { if (!p.contains(e.target)) close(); }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  for (const [k, ic, label, f, bad] of items) { const b = el(`<button role="menuitem" data-a="${k}"${bad ? ' class="ng"' : ''}>${svg(ic)}<span></span></button>`); b.querySelector('span').textContent = label; b.onclick = e => { e.stopPropagation(); close(); f(); }; p.append(b); }
  document.body.append(p); const w = p.offsetWidth, h = p.offsetHeight; p.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px'; p.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  addEventListener('pointerdown', out, true); addEventListener('keydown', key, true); p.firstChild.focus({ preventScroll: true });
}
