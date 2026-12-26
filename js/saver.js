// PCを頭脳として開きっぱなしにする時の、待ち受け画面。黒い背景の真ん中に、アバターを画面いっぱいに出すだけ。
// マウス・キー・タッチで戻る。出ている間も、スマホへの回答はそのまま続く。
import { $ } from './dom.js';
const WAIT = 120000; // さわらずに2分たったら出す
export function setupSaver({ app, host, avatar, layout }) {
  let last = Date.now(), on = false, since = 0, x0 = null, y0 = null; const body = document.body, wrap = $('#avatarWrap');
  const fit = () => { if (!on) return; const css = Math.min(innerWidth * 1.4, innerHeight * 2.18); avatar.size(Math.min(1800, Math.round(css * Math.min(2, devicePixelRatio || 1)))); pace(); };
  const pace = () => on && avatar.fps(host.serving || app.duty?.gen ? 12 : 30); // 回答中は、描画を控えてモデルに力を回す
  const enter = full => { if (on) return; on = true; since = Date.now(); x0 = y0 = null; body.classList.add('saver'); wrap.classList.remove('empty', 'top'); fit(); if (full) document.documentElement.requestFullscreen?.().catch(() => {}); };
  const exit = () => { last = Date.now(); if (!on) return; on = false; body.classList.remove('saver'); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); layout(); };
  const touch = e => { // 机の振動ほどの小さな動きでは戻らない
    if (on && Date.now() - since < 900) return; if (on && e.type === 'pointermove') { x0 ??= e.clientX; y0 ??= e.clientY; if (Math.hypot(e.clientX - x0, e.clientY - y0) < 12) return; } if (on && e.type !== 'pointermove') { e.preventDefault(); e.stopPropagation(); } exit(); };
  for (const t of ['pointermove', 'pointerdown', 'click', 'keydown', 'wheel']) addEventListener(t, touch, { capture: true, passive: false });
  addEventListener('resize', fit); document.addEventListener('fullscreenchange', () => { if (on && !document.fullscreenElement && Date.now() - since > 1500) exit(); });
  const ok = () => app.up && !on && app.settings.saver !== false && host.devs.length && !host.q && !app.run && !app.loading && !document.hidden && !$('.dlg') && !$('#input').value;
  setInterval(() => { if (ok() && Date.now() - last > (globalThis.__saverWait || WAIT)) enter(); }, 1000);
  return { enter, exit, pace, get on() { return on; } };
}
