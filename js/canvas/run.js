// 作ったHTMLを、閉じた枠の中で動かす。枠の中から、ゼロの記憶や会話には触れず、通信もできない。
// check() は見えない所で実際に動かして、その結果を文字で返す（ゼロの「目」の代わり）
import { probe } from './probe.js'; import { clip } from '../text.js';

/* ---- 終わらない繰り返しでアプリごと固まらないように、while と for の条件へ見張りを差し込む ---- */
export function guard(js) {
  const n = js.length, ed = [], KW = /^(return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield)$/;
  const scan = (i, end, on) => { // i から、対応する閉じ記号 end までを読む。戻り値は閉じ記号の位置
    let prev = '('; const semi = [];
    while (i < n) {
      const c = js[i];
      if (end && c === end) { on?.(semi); return i; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && js[i + 1] === '/') { const e = js.indexOf('\n', i); i = e < 0 ? n : e; continue; }
      if (c === '/' && js[i + 1] === '*') { const e = js.indexOf('*/', i + 2); if (e < 0) throw 0; i = e + 2; continue; }
      if (c === '"' || c === "'") { let j = i + 1; while (j < n && js[j] !== c) { if (js[j] === '\\') j++; else if (js[j] === '\n') throw 0; j++; } if (j >= n) throw 0; i = j + 1; prev = 'x'; continue; }
      if (c === '`') { let j = i + 1; while (j < n && js[j] !== '`') { if (js[j] === '\\') j += 2; else if (js[j] === '$' && js[j + 1] === '{') j = scan(j + 2, '}') + 1; else j++; } if (j >= n) throw 0; i = j + 1; prev = 'x'; continue; }
      if (c === '/' && (/[({[,;:=!&|?+\-*%~^<>}]/.test(prev) || KW.test(prev))) { let j = i + 1, cls = false; while (j < n && (cls || js[j] !== '/')) { if (js[j] === '\\') j++; else if (js[j] === '[') cls = true; else if (js[j] === ']') cls = false; else if (js[j] === '\n') throw 0; j++; } if (j >= n) throw 0; i = j + 1; while (/[a-z]/i.test(js[i] || '')) i++; prev = 'x'; continue; }
      if (/[A-Za-z_$\u0080-\uffff]/.test(c)) {
        let j = i + 1; while (j < n && /[\w$\u0080-\uffff]/.test(js[j])) j++; const w = js.slice(i, j); i = j;
        if ((w === 'while' || w === 'for') && prev !== '.') { let k = j; while (/\s/.test(js[k] || '')) k++; if (js[k] === '(') { let s = []; const z = scan(k + 1, ')', x => { s = x; }); if (w === 'while') ed.push([k + 1, '(__lg(),('], [z, '))']); else if (s.length === 2) { const [a, b] = s; if (js.slice(a + 1, b).replace(/\/\*[\s\S]*?\*\//g, '').trim()) ed.push([a + 1, '(__lg(),('], [b, '))']); else ed.push([a + 1, '__lg()']); } i = z + 1; prev = ')'; continue; } }
        prev = w; continue;
      }
      if (/\d/.test(c)) { while (i < n && /[\w.]/.test(js[i])) i++; prev = '1'; continue; }
      if (c === '(' || c === '[' || c === '{') { i = scan(i + 1, { '(': ')', '[': ']', '{': '}' }[c]) + 1; prev = c === '{' ? '}' : ')'; continue; }
      if (c === ')' || c === ']' || c === '}') throw 0;
      if (c === ';' && end === ')') semi.push(i); prev = c; i++;
    }
    if (end) throw 0; return n;
  };
  try { scan(0, ''); } catch { return js; }
  let o = '', p = 0; for (const [at, s] of ed.sort((a, b) => a[0] - b[0])) { o += js.slice(p, at) + s; p = at; } return o + js.slice(p);
}
const DIM = 'line' in new Error('x'); // Safari系：枠の中のエラーの中身が伏せられる
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'">`;
export function compose(html, { mode = 'view', store = {}, safe = true } = {}) {
  let h = html; if (safe) h = h.replace(/(<script\b([^>]*)>)([\s\S]*?)(<\/script>)/gi, (m, a, at, js, z) => /\bsrc\s*=/.test(at) || /type\s*=\s*["']?(?!module|text\/javascript|application\/javascript)/i.test(at) ? m : a + guard(js) + z);
  if (DIM) h = h.replace(/(\son(?:click|change|input|submit|keydown|keyup|pointerdown|mousedown|touchstart|load)\s*=\s*)("[^"]*"|'[^']*')/gi, (m, a, v) => `${a}${v[0]}try{${v.slice(1, -1)}}catch(e){__er(e);throw e}${v[0]}`);
  const full = /<head[^>]*>/i.test(h) || /<html[^>]*>/i.test(h), body = `(${probe})(`, lines = body.split('\n').length - 1, cfg = JSON.stringify({ mode, store, lines, dim: DIM }).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, ''), add = `${CSP}<script data-zero="1">${body}${cfg})</script>`;
  return { html: /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, x => x + add) : full ? h.replace(/<html[^>]*>/i, x => `${x}<head>${add}</head>`) : `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${add}</head><body>${h.replace(/^\s*<!doctype[^>]*>/i, '')}</body></html>`, touched: h !== html };
}
// 枠を1つ作って動かす。on(m)：枠の中から届いた知らせ
export function mount(box, html, opt, on) {
  const f = document.createElement('iframe'), c = compose(html, opt); f.title = opt.title || '作った画面'; f.src = 'frame.html'; f.setAttribute('allow', 'fullscreen'); if (opt.hidden) { f.tabIndex = -1; f.setAttribute('aria-hidden', 'true'); }
  const h = e => { if (e.source !== f.contentWindow || e.origin !== location.origin) return; if (e.data?.ready) f.contentWindow.postMessage({ html: c.html, view: opt.mode !== 'check' }, location.origin); else if (e.data?.cv && typeof e.data.cv === 'object') on(e.data.cv); }; addEventListener('message', h); box.append(f); return { el: f, touched: c.touched, close() { removeEventListener('message', h); f.remove(); } };
}
let line = Promise.resolve();
export const check = (html, o = {}) => line = line.catch(() => {}).then(() => once(html, o));
async function once(html, { signal, w = 390, h = 740, ...o } = {}) {
  const box = document.createElement('div'); box.className = 'cvlab'; box.style.cssText = `width:${w}px;height:${h}px`; document.body.append(box);
  const run = safe => new Promise(done => { let alive = false; const m = mount(box, html, { mode: 'check', hidden: true, safe, ...o }, x => { if (x.alive) alive = true; if (x.report) end(x.report); }), end = r => { clearTimeout(t); signal?.removeEventListener('abort', stop); m.close(); done({ ...r, touched: m.touched }); }, stop = () => end({ stopped: true }), t = setTimeout(() => end({ dead: true, alive }), 15000); signal?.addEventListener('abort', stop, { once: true }); if (signal?.aborted) stop(); });
  try { let r = await run(true); if (r.touched && r.errors?.some(e => /SyntaxError/.test(e.m))) { const q = await run(false); if (!q.errors?.some(e => /SyntaxError/.test(e.m))) r = q; } return r; } finally { box.remove(); }
}

/* ---- 結果を言葉にする ---- */
const ja = m => { let x; m = m.replace(/^Uncaught (\(in promise\) )?/, ''); return (x = m.match(/ReferenceError: (?:Can't find variable: )?(\S+?)(?: is not defined)?$/)) ? `「${x[1]}」が、どこにも作られていない` : (x = m.match(/TypeError: Cannot (?:read|set) propert(?:y|ies) of (null|undefined) \((?:reading|setting) '([^']+)'\)/)) ? `中身が無いもの（${x[1]}）の「${x[2]}」を使おうとした` : (x = m.match(/TypeError: (null|undefined) is not an object \(evaluating '(.+?)'\)/)) ? `中身が無いもの（${x[1]}）を使おうとした：${clip(x[2], 60)}` : (x = m.match(/TypeError: (.+?) is not a function/)) ? `「${x[1]}」は呼び出せる関数ではない` : (x = m.match(/TypeError: Assignment to constant variable/)) ? 'constで作った値を書き換えようとした' : (x = m.match(/SyntaxError: (.+)/)) ? `書き方の間違い（${x[1]}）` : m; };
const codeAt = (html, l) => l && clip((html.split('\n')[l - 1] || '').trim(), 120);
// hard：直さないと使えない。そうでないものは、気になる点として見せるだけ
export function problems(r, html = '') {
  const o = [], add = (hard, t, l) => o.push({ hard, t, l }); if (r.stopped) return o; if (r.dead) { add(true, r.alive ? '動かしたら、途中で固まりました' : '画面が開きませんでした'); return o; } if (r.broken) { add(false, '様子を最後まで調べられませんでした（' + r.broken + '）'); return o; }
  const heads = [...html.matchAll(/<script\b[^>]*>/gi)].map(m => html.slice(0, m.index + m[0].length).split('\n').length - 1); // 何番目の<script>の何行目、を、全体の行番号にする
  for (const e0 of r.errors.slice(0, 5)) { const e = e0.si >= 0 && heads[e0.si] !== undefined ? { ...e0, l: e0.l + heads[e0.si] } : e0, c = codeAt(html, e.l); add(true, `${e.act || '開いた時'}に、エラー：${ja(e.m)}${e.l ? `（${e.l}行目${c ? `：${c}` : ''}）` : ''}`, e.l); }
  for (const u of r.blocked.slice(0, 4)) add(!/\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|mp3|wav)(\?|$)|fonts\.g|favicon/i.test(u), `外のファイル（${clip(u, 80)}）は読み込めません。1つのHTMLの中に全部書く必要があります`);
  const f = r.first, a = r.after; if (f.blank && a.blank && !r.errors.length) add(true, '画面に何も出ていません'); else if (f.blank && a.blank) add(false, '画面に何も出ていません');
  for (const c of a.cvs) if (!(c.ink > .002 && c.n > 1) && !r.moves && !r.errors.length) add(!(r.taps?.fx || c.tap || r.hears.some(h => /^(pointer|mouse|touch)(down|start|move)/.test(h))), `絵の画面（canvas ${c.w}x${c.h}）に、何も描かれていません`);
  for (const b of r.btns) if (!b.ok) add(true, `「${b.t}」ボタンに、押した時の動きが付いていません`);
  const live = r.btns.filter(b => b.ok && !b.err), dull = live.filter(b => !b.fx); if (live.length && dull.length === live.length && !r.errors.length && !r.moves) add(!live.some(b => b.cell) && (live.length > 1 || !/リセット|クリア|消|戻|前|停止|保存|閉/.test(live[0].t)), `ボタン（${dull.slice(0, 3).map(b => b.t).join('、')}）を押しても、画面が変わりません`); else for (const b of dull.filter(b => !b.cell).slice(0, 3)) if (!/リセット|クリア|^A?C$|消|戻|前|上へ|停止|ラップ|キャンセル|保存|閉|取り消|←|‹|◀|▲|↑/.test(b.t)) add(false, `「${b.t}」を押しても、見た目は変わりませんでした`);
  if (a.wide || f.wide) add(false, `スマホの幅だと、横に${Math.max(a.wide, f.wide)}pxはみ出します`); for (const t of f.low.slice(0, 2)) add(false, `「${clip(t, 20)}」は、背景と似た色で読みにくいです`); return o;
}
const at = (x, y) => { const v = y < .34 ? '上' : y < .67 ? '中ほど' : '下', h = x < .34 ? '左' : x < .67 ? '中央' : '右'; return v === '中ほど' && h === '中央' ? '真ん中' : `${v}の${h}`; }, pct = x => Math.max(1, Math.round(x * 100)) + '%';
function look(s, max) {
  const o = [`画面 ${s.vw}x${s.vh}${s.len > s.vh * 1.15 ? `（下へ続き、全体の高さは${s.len}）` : ''}、背景は${s.back}。題名「${s.title || 'なし'}」`], seen = new Set(); let n = 0;
  for (const i of s.items) { if (n >= max) { o.push(`- ほかに${s.items.length - max}個`); break; } if (i.k === '絵') continue; const t = `${i.k}${i.t}`; if (seen.has(t)) continue; seen.add(t); n++; o.push(`- ${i.k}${i.t ? `「${clip(i.t, 36)}」` : ''}${i.off ? '（押せない状態）' : ''}：${i.y > s.vh ? '下へ送った先' : at((i.x + i.w / 2) / s.vw, (i.y + i.h / 2) / s.vh)}、${i.c ? i.c + 'の文字、' : ''}${i.k === '文字' || i.k === '見出し' ? `大きさ${i.fs}` : `${i.w}x${i.h}`}`); }
  for (const c of s.cvs) o.push(`- 絵の画面（canvas ${c.w}x${c.h}）：${c.ink > .002 && c.n > 1 ? `地は${c.bg}。${c.blobs.map(b => `${at(b.x, b.y)}に${c.bg === b.c ? '' : b.c}のかたまり（幅${pct(b.w)}・高さ${pct(b.h)}）`).join('、')}${c.more ? `、ほか小さなもの${c.more}個` : ''}` : '何も描かれていない'}`);
  return o.join('\n');
}
// ゼロと人に見せる、見えたものの説明
export function describe(r, max = 14) {
  if (r.stopped) return '途中でやめました'; if (r.dead || r.broken) return problems(r)[0].t; const o = ['【開いた時】', look(r.first, max)], a = r.after, new_ = a.items.filter(i => i.t && !r.first.items.some(j => j.k === i.k && j.t === i.t)).slice(0, 6);
  o.push('【さわってみた時】'); if (r.fields) o.push(`- 入力欄${r.fields}個に、試しの値を入れた`); for (const b of r.btns.filter(b => !b.cell || b.fx || b.err)) o.push(`- 「${b.t}」を押した → ${b.err ? 'エラーになった' : !b.ok ? '動きが付いていない' : b.say ? `「${b.say}」と出た` : b.fx ? '画面が変わった' : '見た目は変わらない'}`); if (!r.btns.length) o.push('- 押せるボタンは無い');
  if (r.keys) o.push(`- 矢印・スペース・Enterキー → ${r.keys.fx && r.keys.still ? '反応した' : r.keys.fx ? '画面は動いている' : '変化なし'}`); if (r.taps) o.push(`- 絵の画面にさわった → ${r.taps.fx && r.taps.still ? '反応した' : r.taps.fx ? '画面は動いている' : '変化なし'}`); if (r.moves) o.push('- 絵が動き続けている');
  if (new_.length) o.push(`- 後から出たもの：${new_.map(i => `${i.k}「${clip(i.t, 24)}」`).join('、')}`); for (const c of a.cvs) if (c.ink > .002 && c.blobs?.length) o.push(`- 最後の絵：${c.blobs.slice(0, 5).map(b => `${at(b.x, b.y)}に${b.c}`).join('、')}`); return o.join('\n');
}
// 一言でまとめる
export function verdict(r, ps) {
  if (r.stopped) return '確認を途中でやめました'; const hard = ps.filter(p => p.hard); if (hard.length) return `動かしたら、問題が${hard.length}つ見つかりました`; const n = r.btns?.filter(b => b.fx).length || 0; return `動かして確かめました：エラーなし${n ? `・ボタン${n}個が反応` : ''}${r.keys?.fx && r.keys.still ? '・キー操作に反応' : ''}${r.moves ? '・絵が動いています' : ''}`;
}
