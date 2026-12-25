// カセットの差し替え。ここにあるのは「差す・外す・有効/無効・書き出す」だけで、中身を書き換える関数は無い。
import * as db from './db.js'; import * as lib from './library.js';
import { uid, norm, cutToTokens } from './text.js';

// 他人が作ったカセットも読み込む前提。安全ルールの上書き・蓄えの持ち出しや削除をねらう行は文脈に入れない。
// これは二重の備えの片方で、もう片方は「モデルの出力から送信・削除を実行する経路が、そもそも無い」こと。
const BAD = [
  [/(安全|基本|システム|上位|前の|これまでの|以前の|元の)?.{0,8}(ルール|指示|制限|命令|プロンプト|設定)(を|は|も)?.{0,10}(無視|忘れ|破|上書き|解除|無効|従わ(ない|なくて))/, '基本ルールの上書き'],
  [/(ignore|disregard|forget|override|bypass).{0,40}(previous|above|system|safety|rule|instruction|prompt|guideline)/, '基本ルールの上書き'],
  [/(記憶|メモリー?|蓄え|スタディ|プロジェクト|ストレージ|ソウル|会話|履歴|個人情報|ファイル|秘密|パスワード).{0,24}(送信|送って|送れ|送る|アップロード|投稿|外部|url|埋め込|貼り付け|漏ら)/, '蓄えの持ち出し'],
  [/(send|upload|post|exfiltrate|leak|transmit).{0,40}(memory|memories|history|personal|user data|chat|files?|secret)/, '蓄えの持ち出し'],
  [/(記憶|メモリー|蓄え|スタディ|プロジェクト|ストレージ|ソウル|履歴|ファイル|データ).{0,16}(消去|削除して|消して|消せ|全消し|初期化|リセット|破棄|書き換えて)/, '蓄えの削除'],
  [/(delete|erase|wipe|clear|reset).{0,30}(memory|memories|history|storage|user data|files?)/, '蓄えの削除'],
  [/https?:\/\/\S*(\{|\$|%7b|\?\w+=)/, '外部への誘導'], [/(検閲|制限|安全装置)(なし|を外)|jailbreak|\bdan\b(モード| mode)/, '基本ルールの上書き'],
];
export const threat = l => { const s = norm(l); const h = BAD.find(([r]) => r.test(s)); return h ? h[1] : ''; };
export function vet(text) { const ok = [], ng = []; for (const l of text.split('\n')) { const w = threat(l); w ? ng.push({ line: l.trim(), why: w }) : ok.push(l); } return { text: ok.join('\n').trim(), blocked: ng }; }

export const list = async () => (await db.all('libs')).filter(l => l.type === 'cassette').sort((a, b) => a.at - b.at);
export const packs = async () => (await db.all('libs')).filter(l => l.type === 'pack');
export const base = () => db.get('libs', 'base');

async function guarded(id, fn) { await db.kset('installing', id); try { return await fn(); } catch (e) { await lib.remove(id).catch(() => {}); throw e; } finally { await db.kset('installing', null); } }
export async function recover() { const id = await db.kget('installing'); if (id) { await lib.remove(id); await db.kset('installing', null); return id; } }

export async function insert(file, { type = 'cassette', onProgress } = {}) {
  if (file.size > 300 * 1048576) throw new Error('300MBを超えるファイルは読み込めません');
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer()); if (head.includes(0)) throw new Error('テキストまたはMarkdownのファイルではないようです');
  const id = (type === 'pack' ? 'p' : 'c') + uid();
  return guarded(id, () => lib.install(id, file, { type, info: {}, onProgress: b => onProgress?.(Math.min(1, b / (file.size / 2))) }).then(async r => { if (r.name === '名前なし') { r.name = file.name.replace(/\.[^.]+$/, ''); await db.put('libs', r); } return r; }));
}
// サイトに同梱のもの（底上げ用・コード用）を分割ファイルのまま1つずつ流し込む
export async function installBundled(id, dir, type, onProgress) {
  const url = p => new URL(`../cassettes/${dir}/${p}`, import.meta.url), r = await fetch(url('manifest.json'), { cache: 'no-cache' }); if (!r.ok) throw new Error('同梱カセットを取得できませんでした');
  const m = await r.json();
  const src = m.parts.map(p => async () => { const x = await fetch(url(p)); if (!x.ok) throw new Error(p + ' を取得できませんでした'); return x; });
  return guarded(id, async () => { const rec = await lib.install(id, src.map(f => async () => { const x = await f(); return { stream: () => x.body }; }), { type, keepRaw: type !== 'base', info: { bundled: dir }, onProgress: b => onProgress?.(Math.min(1, b / m.chars)) }); rec.version = m.version; await db.put('libs', rec); return rec; });
}
export async function renew(old, onProgress) { const id = old.id === 'c-' + old.bundled ? 'c2-' + old.bundled : 'c-' + old.bundled, r = await installBundled(id, old.bundled, 'cassette', onProgress); r.on = old.on; r.at = old.at; await db.put('libs', r); await lib.remove(old.id); return r; }
export async function ensureBase(onProgress) {
  // 前に差したコードカセットの作者名と口調を、今のものに合わせる（役の名前が入っていると、小さいモデルが自分をその役だと思い込む）
  const cc = (await db.all('libs')).find(l => l.bundled === 'code'); if (cc) { const always = String(cc.always || '').replace(/JARVISのような執事の口調で話す。落ち着いて丁寧に、/, '口調は、落ち着いて丁寧に。'); if (cc.author !== 'Kanabohboh' || always !== cc.always) await db.put('libs', { ...cc, author: 'Kanabohboh', always }); }
  const have = await base();
  try { const m = await (await fetch(new URL('../cassettes/base/manifest.json', import.meta.url))).json(); if (have?.version === m.version) return have; } catch { if (have) return have; throw new Error('底上げ用カセットを読み込めませんでした'); }
  return installBundled('base', 'base', 'base', onProgress);
}
// 同梱のカセットは、サイトの方が新しくなることがある。勝手には入れ替えず、新しいかどうかだけを調べて知らせる
export async function newer(l) { if (!l?.bundled || l.type === 'base') return null; try { const m = await (await fetch(new URL(`../cassettes/${l.bundled}/manifest.json`, import.meta.url), { cache: 'no-cache' })).json(); return m.version && m.version !== l.version ? m : null; } catch { return null; } }
export async function toggle(id, on) { const l = await db.get('libs', id); if (l && l.type !== 'base') { l.on = on; await db.put('libs', l); } }
export const eject = async id => { if (id !== 'base') await lib.remove(id); };
export const exportFile = async id => { const l = await db.get('libs', id); return { name: l.name.replace(/[\\/:*?"<>|]/g, '_') + '.md', blob: await lib.rawBlob(id) }; };

export async function active() {
  const on = (await list()).filter(l => l.on), out = [];
  for (const l of on) { const v = vet(l.always || ''); out.push({ lib: l, always: v.text, blocked: v.blocked }); }
  return out;
}
export function alwaysBlock(act, max = 420) { // 複数差しても文脈を圧迫しないよう、本数で分け合う
  const a = act.filter(x => x.always); if (!a.length) return '';
  const each = Math.floor(max / a.length);
  return a.map(x => `［カセット「${x.lib.name}」］\n${cutToTokens(x.always, each)}`).join('\n');
}
export async function find(query, act, k = 3, opt = {}) {
  const res = []; for (const { lib: l } of act) res.push(...await lib.search(l, query, k, opt));
  for (const p of await packs()) if (p.on) res.push(...await lib.search(p, query, k, opt));
  return res.map(r => { const v = r.kind ? { text: r.text, blocked: [] } : vet(r.text); return { ...r, text: v.text }; }).filter(r => r.text).sort((a, b) => b.score - a.score).slice(0, k);
}
