// 追加学習（LoRA）のお手本。良かった返事や、自分で直した返事をためて、学習用のファイルにする。学習そのものはPCの learn フォルダで行う。
import * as db from './db.js'; import { uid, clip } from './text.js';
const KEY = 'teach';
export const all = () => db.kget(KEY, []);
const norm = m => m.filter(x => ['user', 'assistant'].includes(x?.role) && typeof x.content === 'string' && x.content.trim()).map(x => ({ role: x.role, content: x.content.trim().slice(0, 4000) }));
export async function add(messages, from = '') { const m = norm(messages); if (m.length < 2 || m.at(-1).role !== 'assistant') return null; const a = await all(), key = JSON.stringify(m.slice(0, -1)), old = a.findIndex(x => JSON.stringify(x.messages.slice(0, -1)) === key), it = { id: uid(), at: Date.now(), messages: m, from }; if (old >= 0) a.splice(old, 1); a.push(it); await db.kset(KEY, a.slice(-5000)); return it; } // 同じ質問は新しい方で置き換える
export const remove = async id => db.kset(KEY, (await all()).filter(x => x.id !== id));
export const clear = () => db.kset(KEY, []);
export const jsonl = items => items.map(x => JSON.stringify({ messages: x.messages })).join('\n') + '\n';
export async function merge(items, from) { let n = 0; for (const x of (Array.isArray(items) ? items : []).slice(0, 5000)) if (Array.isArray(x?.messages) && x.messages.length <= 40 && await add(x.messages, from)) n++; return n; }
// 返事1つを、直前の流れ（2往復まで）ごとお手本にする
export function sample(msgs, m, better) { const i = msgs.indexOf(m), pre = msgs.slice(0, i).filter(x => x.text).slice(-5).map(x => ({ role: x.role, content: x.text })); while (pre.length && pre[0].role !== 'user') pre.shift(); return [...pre, { role: 'assistant', content: better ?? m.text }]; }

/* ---- 画面 ---- */
export async function page(b, u) {
  const { app, pc, h3, p, row, btn, li, svg, el, show, pushSheet, toast, confirmBox, pick, F, openModel } = u, items = await all();
  b.append(p('ゼロの話し方や答え方を、自分のお手本で学ばせます。会話の返事の下にある帽子の印を押すと、そのまま、または直してからお手本にできます。'));
  b.append(h3(`お手本 ${items.length}件`), p(items.length < 50 ? `目安は50件以上です（あと${50 - items.length}件）。少ないと変化が小さいか、同じことばかり言うようになります。` : '学習できる数がたまっています。いろいろな話題が混ざっているほど、自然に身につきます。'));
  b.append(row(btn('お手本を書く', () => write(u), 'go'), btn('一覧', () => pushSheet('お手本', z => list(z, u)))));
  if (items.length) b.append(row(btn('ファイルに書き出す', () => { F.download('my-teach.jsonl', jsonl(items)); toast('PCの learn/data フォルダに入れてください'); }), ...(pc.on ? [btn('PCへ送る', async e => { const t = e.currentTarget; t.disabled = true; try { const n = await pc.teach(items); toast(`PCに${n}件送りました`); } catch (x) { toast(x.message); } t.disabled = false; })] : [])));
  b.append(row(btn('お手本ファイルを読み込む', () => pick('.jsonl,.json,.txt', async f => { let n = 0, ng = 0; const its = []; for (const l of (await f.text()).split('\n')) if (l.trim()) try { its.push(JSON.parse(l)); } catch { ng++; } n = await merge(its, f.name); toast(`${n}件読み込みました${ng ? `（読めない行 ${ng}）` : ''}`); show(); }))));
  b.append(h3('学習のしかた（PCで）'), el('<ol class="steps"><li>書き出した <b>my-teach.jsonl</b> を、PCの <b>learn/data</b> に入れる</li><li>初回だけ <b>setup.bat</b>、次から <b>train.bat</b> を開く</li><li>できた <b>learn/out</b> の .gguf を、下の「自分のモデルを入れる」で選ぶ</li></ol>'), p('GPUのメモリが足りない時は、Google Colab用のノートも入れてあります。その場合、お手本はGoogleのサーバーに置かれます。'), row(btn('自分のモデルを入れる', openModel, 'go')));
}
function write(u, q = '', a = '', id) {
  const { el, row, btn, toast, pushSheet, back } = u; pushSheet(id ? 'お手本を直す' : 'お手本を書く', z => { const x = el('<div><label class="lb">自分の言葉</label><textarea class="field" rows="3" data-q></textarea><label class="lb">ゼロにこう返してほしい</label><textarea class="field" rows="5" data-a></textarea></div>'), Q = x.querySelector('[data-q]'), A = x.querySelector('[data-a]'); Q.value = q; A.value = a; z.append(x, row(btn('保存', async () => { if (!Q.value.trim() || !A.value.trim()) return toast('両方書いてください'); if (id) await remove(id); await add([{ role: 'user', content: Q.value }, { role: 'assistant', content: A.value }]); if (id) return back(); Q.value = A.value = ''; Q.focus(); toast('お手本にしました。続けて書けます'); }, 'go'))); });
}
async function list(z, u) {
  const { li, p, row, btn, svg, confirmBox, show } = u, a = (await all()).reverse(); if (!a.length) return z.append(p('まだありません。')); 
  for (const t of a.slice(0, 200)) { const q = t.messages.at(-2)?.content || '', r = t.messages.at(-1).content, x = li(clip(q, 60), `→ ${clip(r, 90)}${t.messages.length > 2 ? `（前の流れ ${t.messages.length - 2}つ付き）` : ''}`, svg('del')); x.onclick = async e => { if (e.target.closest('svg')) { await remove(t.id); show(); } else if (t.messages.length === 2) write(u, q, r, t.id); }; z.append(x); }
  if (a.length > 200) z.append(p(`新しい200件だけ表示しています（全部で${a.length}件）。`)); z.append(row(btn('全部消す', async () => { if (await confirmBox('お手本を全部消しますか？\n元に戻せません。先に書き出しておくと安心です。', '消す', true)) { await clear(); show(); } }, 'ng')));
}
