// ファイルの読み取り・編集・差分・受け渡し。すべて端末内で処理する（送信する経路は持たない）。
import * as db from './db.js'; import * as lib from './library.js';
import { uid, norm } from './text.js';
export const MAX = 5 * 1024 * 1024;
const TEXT = /\.(txt|md|markdown|json|jsonl|csv|tsv|html?|css|scss|less|js|mjs|cjs|ts|tsx|jsx|vue|svelte|py|rb|php|c|h|cc|cpp|hpp|cs|java|kt|kts|swift|go|rs|dart|lua|r|sql|sh|bash|zsh|ps1|bat|ya?ml|toml|ini|cfg|conf|env|xml|svg|log|tex|gitignore|dockerfile|makefile|srt|vtt)$/i;
const IMG = /\.(png|jpe?g|gif|webp|heic|heif|bmp|tiff?|avif)$/i;
export async function read(file) {
  if (IMG.test(file.name) || /^image\/(?!svg)/.test(file.type)) return { error: `「${file.name}」は画像ですね。今は画像の中身は見られません。書いてある文字をテキストで貼ってもらえれば読めます。` };
  if (/^(audio|video)\//.test(file.type)) return { error: `「${file.name}」は音声・動画のファイルなので、中身を扱えません。` };
  if (file.size > MAX) return { error: `「${file.name}」は${(file.size / 1048576).toFixed(1)}MBあります。落ちないように、1ファイル5MBまでにしています。分割すれば読めます。` };
  if (!file.size) return { error: `「${file.name}」は空のファイルです。` };
  const buf = new Uint8Array(await file.arrayBuffer()); let bad = 0; const n = Math.min(buf.length, 8192);
  const utf16 = (buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff);
  if (!utf16) { for (let i = 0; i < n; i++) if (buf[i] === 0 || (buf[i] < 9) || (buf[i] > 13 && buf[i] < 32 && buf[i] !== 27)) bad++; if (bad > n * .002) return { error: `「${file.name}」は文字のファイルではない（バイナリ）ようです。読めるのは .txt .md .json .csv .html .css .js .py .c などのテキストです。` }; }
  let text, enc = 'UTF-8';
  try { text = new TextDecoder(utf16 ? (buf[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8', { fatal: true }).decode(buf); if (utf16) enc = 'UTF-16'; }
  catch { try { text = new TextDecoder('shift_jis', { fatal: true }).decode(buf); enc = 'Shift_JIS'; } catch { return { error: `「${file.name}」の文字コードを判別できませんでした。UTF-8で保存し直すと読めます。` }; } }
  return { name: file.name, text, enc, known: TEXT.test(file.name) };
}
export async function save(chat, name, text, extra = {}) {
  const id = 'f' + uid(), rec = { id, chat, name: name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80) || 'file.txt', text, size: text.length, at: Date.now(), ...extra };
  await db.put('files', rec); return rec;
}
export async function index(rec) { // 長いファイルだけ索引を作る。短いものはそのまま文脈へ
  if (rec.text.length > 1800) await lib.install('file:' + rec.id, rec.text, { type: 'file', plain: true, lines: true, keepRaw: false, info: { name: rec.name } });
}
export const isCode = n => /\.(html?|css|scss|js|mjs|cjs|ts|tsx|jsx|vue|svelte|py|rb|php|c|h|cc|cpp|hpp|cs|java|kt|swift|go|rs|dart|lua|r|sql|sh|ps1|ya?ml|toml|json|xml)$/i.test(n);
export async function remove(id) { await db.del('files', id); await lib.remove('file:' + id); }

// 言われた通りの機械的な編集はモデルを使わずに正確にやる
export function mechanicalEdit(text, ask) {
  const Qt = '[「『"\'`“](.+?)[」』"\'`”]'; let m;
  const L = text.split('\n');
  if (m = ask.match(new RegExp(Qt + '\\s*(?:という(?:文字|言葉|部分))?(?:を|は)\\s*(?:全部|すべて|全て)?\\s*' + Qt + '\\s*(?:に|へ)'))) { const c = text.split(m[1]).length - 1; if (!c) return { error: `「${m[1]}」はこのファイルに見つかりませんでした。` }; return { text: text.split(m[1]).join(m[2]), note: `「${m[1]}」を「${m[2]}」に${c}か所置き換えました。` }; }
  if (m = ask.match(new RegExp(Qt + '\\s*(?:を|は)\\s*(?:全部|すべて|全て)?\\s*(?:消して|削除|取り除いて|外して)'))) { const c = text.split(m[1]).length - 1; if (!c) return { error: `「${m[1]}」はこのファイルに見つかりませんでした。` }; return { text: text.split(m[1]).join(''), note: `「${m[1]}」を${c}か所消しました。` }; }
  const a = norm(ask);
  if (m = a.match(/(\d+)\s*行目(?:から|〜|~|-)\s*(\d+)\s*行目?(?:まで)?を?(?:消して|削除)/)) { const x = +m[1], y = +m[2]; if (x < 1 || y > L.length || x > y) return { error: `このファイルは${L.length}行です。行の指定を確かめてください。` }; L.splice(x - 1, y - x + 1); return { text: L.join('\n'), note: `${x}〜${y}行目を消しました。` }; }
  if (m = a.match(/(\d+)\s*行目を?(?:消して|削除)/)) { const x = +m[1]; if (x < 1 || x > L.length) return { error: `このファイルは${L.length}行です。` }; L.splice(x - 1, 1); return { text: L.join('\n'), note: `${x}行目を消しました。` }; }
  if (m = ask.match(new RegExp('([0-9０-９]+)\\s*行目を\\s*' + Qt + '\\s*(?:に|へ)'))) { const x = +norm(m[1]); if (x < 1 || x > L.length) return { error: `このファイルは${L.length}行です。` }; L[x - 1] = m[2]; return { text: L.join('\n'), note: `${x}行目を書き換えました。` }; }
  if (m = ask.match(new RegExp('(?:末尾|最後|一番下)に\\s*' + Qt + '\\s*(?:を|と)?\\s*(?:追加|足して|書いて|入れて)'))) return { text: text.replace(/\n?$/, '\n') + m[1] + '\n', note: '末尾に追加しました。' };
  if (m = ask.match(new RegExp('(?:先頭|最初|一番上)に\\s*' + Qt + '\\s*(?:を|と)?\\s*(?:追加|足して|書いて|入れて)'))) return { text: m[1] + '\n' + text, note: '先頭に追加しました。' };
  if (/(空行|空の行)を?(全部|すべて)?(消して|削除|詰めて)/.test(ask)) return { text: L.filter(x => x.trim()).join('\n'), note: '空行を消しました。' };
  if (/\.json$/i.test('') || /json.*(整形|きれいに|フォーマット)|(整形|フォーマット).*json/i.test(ask)) try { return { text: JSON.stringify(JSON.parse(text), null, 2) + '\n', note: 'JSONを整形しました。' }; } catch (e) { return { error: 'JSONとして読めません：' + e.message }; }
  return null;
}
export const wantsEdit = t => /(直して|修正|変えて|変更|書き換え|置き換え|置換|追加して|足して|消して|削除して|編集|整形|リファクタ|翻訳して|きれいにして|に(して|変えて)(ください|ほしい|くれ)?[。!！]?$)/.test(t);

export function diff(a, b) { // 行単位の差分（前後の共通部分を落としてからLCS）
  const A = a.split('\n'), B = b.split('\n'); let s = 0, ea = A.length, eb = B.length;
  while (s < ea && s < eb && A[s] === B[s]) s++; while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  const x = A.slice(s, ea), y = B.slice(s, eb), mid = [];
  if (x.length * y.length > 4e6) { x.forEach(l => mid.push(['-', l])); y.forEach(l => mid.push(['+', l])); }
  else {
    const w = y.length + 1, T = new Uint16Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) T[i * w + j] = x[i] === y[j] ? T[(i + 1) * w + j + 1] + 1 : Math.max(T[(i + 1) * w + j], T[i * w + j + 1]);
    let i = 0, j = 0; while (i < x.length || j < y.length) { if (i < x.length && j < y.length && x[i] === y[j]) { mid.push([' ', x[i++]]); j++; } else if (i < x.length && (j >= y.length || T[(i + 1) * w + j] >= T[i * w + j + 1])) mid.push(['-', x[i++]]); else mid.push(['+', y[j++]]); }
  }
  let la = 1, lb = 1; const rows = [...A.slice(0, s).map(l => [' ', l]), ...mid, ...A.slice(ea).map(l => [' ', l])].map(([o, l]) => ({ o, l, a: o === '+' ? '' : la++, b: o === '-' ? '' : lb++ }));
  const keep = new Set(); rows.forEach((r, i) => { if (r.o !== ' ') for (let k = i - 2; k <= i + 2; k++) keep.add(k); });
  const out = []; let gap = false; rows.forEach((r, i) => { if (keep.has(i)) { out.push(r); gap = false; } else if (!gap) { out.push({ o: '…' }); gap = true; } });
  return { rows: out, plus: rows.filter(r => r.o === '+').length, minus: rows.filter(r => r.o === '-').length };
}
export function sanity(name, before, after) { // 壊れた編集を黙って渡さない
  if (!after.trim()) return '結果が空になりました'; if (/\.json$/i.test(name)) try { JSON.parse(after); } catch (e) { return 'JSONとして壊れています（' + e.message + '）'; }
  if (isCode(name) && !/\.(py|rb|ya?ml|sh|toml)$/i.test(name)) { const c = s => { const t = s.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*/g, ''); return [...'{}()[]'].map(x => t.split(x).length); }; const p = c(before), q = c(after); for (const i of [0, 2, 4]) if (p[i] === p[i + 1] && q[i] !== q[i + 1]) return 'かっこの数が合わなくなっています'; }
  return '';
}
const MIME = { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json', csv: 'text/csv', md: 'text/markdown', svg: 'image/svg+xml', ics: 'text/calendar' };
export const mime = n => (MIME[n.split('.').pop().toLowerCase()] || 'text/plain') + ';charset=utf-8';
export function download(name, data) { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime(name) })), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
export async function share(name, data) { // iOSで保存がうまくいかない時の共有シート
  const f = new File([data], name, { type: data instanceof Blob ? data.type : mime(name).split(';')[0] }), txt = new File([data], name + '.txt', { type: 'text/plain' });
  for (const x of [f, txt]) if (navigator.canShare?.({ files: [x] })) { try { await navigator.share({ files: [x], title: name }); return true; } catch (e) { if (e.name === 'AbortError') return true; } }
  return false;
}
