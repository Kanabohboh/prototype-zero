// つないだPCとスマホで、同じチャットを開けるようにする係。どちらかを「正」にはせず、足りないものを互いに渡して混ぜ合わせる。
// ・同じ発言が両方で変わっていたら、後から変えた方を残す。片方のデータが丸ごと消えても「消した記録」は無いので、もう片方から戻る。
// ・自分で「削除」したものだけは、消した記録（kv の dead:）を渡して、相手からも消す。消した後に続きが書かれたチャットは、残す。
// ・まず要約（番号）だけを比べ、違うチャットの一覧、足りない中身、の順に送る。抜けた時は、もう一度比べれば続きから埋まる。
import * as db from '../db.js'; import { gz, ungz, hash32 } from '../text.js'; import { b64, unb64, rid } from './wire.js';
const S = { c: 'chats', m: 'msgs', f: 'files' }, K = { chats: 'c', msgs: 'm', files: 'f' }, BIG = 400000, PART = 30000, wait = ms => new Promise(r => setTimeout(r, ms));
export const TOO_BIG = BIG;
const age = (s, v) => v.u || (s === 'm' ? v.t : v.at) || 1, chatOf = (s, v) => s === 'c' ? v.id : v.chat;

/* ---- この端末の一覧（中身は持たず、番号と更新時刻だけ） ---- */
const idx = new Map(), subs = new Set(); let ready; // 'm|id' → { s, id, c, u, d }
const set = e => { const k = e.s + '|' + e.id; if (!e.c || e.skip) idx.delete(k); else idx.set(k, e); };
const entry = (s, v) => ({ s, id: v.id, c: chatOf(s, v), u: age(s, v), d: 0, skip: s === 'f' && (v.text?.length || 0) > BIG });
export const load = () => ready ??= (async () => {
  for (const s of ['c', 'm', 'f']) for (const v of await db.all(S[s])) set(entry(s, v));
  const old = Date.now() - 200 * 864e5; for (const { k, v } of await db.range('kv', 'dead:')) { if (v.at < old) { await db.del('kv', k); continue; } if (!idx.has(v.s + '|' + v.id)) set({ s: v.s, id: v.id, c: v.c, u: v.u, d: 1 }); }
})();
db.watch((store, list, from) => { if (!ready) return; ready.then(() => { const es = list.map(x => x.dead ? { s: K[store], id: x.id, c: x.chat, u: x.u, d: 1 } : entry(K[store], x)); for (const e of es) { if (e.s === 'c' && e.d) for (const [k, x] of idx) if (x.c === e.id) idx.delete(k); set(e); } for (const y of subs) if (y !== from) y.changed(es); }); });
function sums() { // チャットごとの要約。削除済みのチャットは、消した記録だけを見る
  const by = new Map(); for (const e of idx.values()) { if (!by.has(e.c)) by.set(e.c, []); by.get(e.c).push(e); }
  const o = new Map(); for (const [c, es] of by) { const t = live(c) ? es : es.filter(e => e.s === 'c'); if (!t.length) continue; const x = t.map(e => `${e.s}${e.id}:${e.u}${e.d ? 'x' : ''}`).sort().join(','); o.set(c, hash32(x).toString(36) + hash32('~' + x).toString(36)); } return o;
}
const live = c => !idx.get('c|' + c)?.d;
const top = m => { const x = [...m].map(a => a.join(':')).sort().join(','); return m.size + '.' + hash32(x).toString(36) + hash32('~' + x).toString(36); };

/* ---- 届いたものの検査。形の合わないものは入れない ---- */
const ID = /^[\w:.-]{1,80}$/, num = x => Number.isFinite(+x) ? +x : 0;
export function fit(s, v) {
  if (!v || typeof v !== 'object' || !ID.test(v.id) || !ID.test(chatOf(s, v))) return null; const u = Math.min(num(v.u) || age(s, v), Date.now() + 864e5);
  if (s === 'c') return { ...v, title: String(v.title || '').slice(0, 200), at: num(v.at), u };
  if (s === 'f') return typeof v.text === 'string' && v.text.length <= BIG ? { ...v, name: String(v.name || 'file.txt').slice(0, 80), size: v.text.length, at: num(v.at), u } : null;
  if (!['user', 'assistant'].includes(v.role) || typeof v.text !== 'string') return null; const { el, live, status, ...r } = v; for (const k of ['files', 'chips', 'notes', 'refs', 'sources', 'blocked']) if (r[k] !== undefined && !Array.isArray(r[k])) delete r[k];
  if (r.files) r.files = r.files.filter(x => ID.test(x)); if (r.diff) r.diff = ID.test(r.diff.from) && ID.test(r.diff.to) ? { ...r.diff, plus: num(r.diff.plus), minus: num(r.diff.minus) } : undefined; if (r.stats) r.stats = { n: num(r.stats.n), tps: num(r.stats.tps), ttft: num(r.stats.ttft) }; return { ...r, t: num(r.t), u };
}

const enc = async o => { const r = await gz(JSON.stringify(o)); if (r.t !== undefined) return 't' + r.t; const a = new Uint8Array(r.z); let s = 'z'; for (let i = 0; i < a.length; i += 24000) s += b64(a.subarray(i, i + 24000)); return s; }; // 24000は3の倍数なので、つないでも崩れない
const dec = async s => JSON.parse(await ungz(s[0] === 't' ? { t: s.slice(1) } : { z: unb64(s.slice(1)).buffer }));

/* ---- 相手1台ぶんの同期 ---- */
export class Sync {
  // send(m)：暗号化した通り道へ送る。on()：この端末と相手の両方で許しているか。alive()：相手の声が最近届いたか
  constructor({ send, on, alive, onApply, onState }) { Object.assign(this, { tx: send, on, alive, onApply, onState: onState || (() => {}) }); this.parts = new Map(); this.q = Promise.resolve(); this.push = new Map(); this.state = 'idle'; this.at = 0; this.miss = 0; subs.add(this); load(); }
  close() { subs.delete(this); clearTimeout(this.t1); for (const t of ['t2', 't3', 't4']) clearTimeout(this[t]); this.dead = true; }
  set(s) { if (this.state !== s) { this.state = s; this.onState(); } }
  send(k, o) { return this.q = this.q.then(async () => { if (this.dead || !this.on()) return; const s = await enc(o), n = Math.ceil(s.length / PART), b = rid(); for (let i = 0; i < n; i++) { await this.tx({ op: 'sy', k, b, i, of: n, s: s.slice(i * PART, (i + 1) * PART) }); await wait(n > 1 || s.length > 4000 ? 140 : 15); } }).catch(() => {}); }
  // 声が届いた時に呼ぶ。相手の要約（h）と同じなら、何も送らずに済ませる
  async hello(h) { if (!this.on()) return this.set('off'); if (this.state === 'off') this.set('idle'); await load(); if (h && h === top(sums())) return this.done(); if (this.state === 'busy' && Date.now() - (this.asked || 0) < 20000) return; this.ask(); }
  async mark() { if (!this.on()) return; await load(); return top(sums()); }
  async ask() { await load(); if (this.dead || !this.on()) return; if (Date.now() - (this.asked || 0) < 900) return this.again(1000); this.asked = Date.now(); this.send('top', { h: top(sums()) }); this.nudge(); clearTimeout(this.t2); this.t2 = setTimeout(() => { if (this.state === 'idle') this.set('mute'); }, 15000); }
  nudge() { clearTimeout(this.t4); this.t4 = setTimeout(() => { if (this.dead || this.state === 'ok' || this.state === 'stuck' || !this.on() || !this.alive()) return; this.tries = (this.tries || 0) + 1; this.ask(); }, Math.min(30000, 3000 * 2 ** (this.tries || 0))); } // 伝言が抜けて静かになったら、少し待って頼み直す
  changed(es) { if (!this.on()) return; for (const e of es) this.push.set(e.s + '|' + e.id, e); clearTimeout(this.t1); this.t1 = setTimeout(() => { const l = [...this.push.values()]; this.push.clear(); this.miss = 0; if (!this.alive()) { this.at = 0; if (this.state === 'ok') this.set('idle'); return; } this.set('busy'); this.give(l).then(() => this.again()); }, 250); }
  again(ms = 1200) { clearTimeout(this.t3); this.t3 = setTimeout(() => this.ask(), ms); }
  async give(es) { // 中身を、まとめて小分けに送る
    const dead = es.filter(e => idx.get(e.s + '|' + e.id)?.d).map(e => { const x = idx.get(e.s + '|' + e.id); return [x.s, x.id, x.c, x.u]; }); if (dead.length) await this.send('dead', dead);
    const alive = es.filter(e => { const x = idx.get(e.s + '|' + e.id); return x && !x.d && live(x.c); }).sort((a, b) => 'cmf'.indexOf(a.s) - 'cmf'.indexOf(b.s)); let box = [], size = 0;
    for (const e of alive) { const v = await db.get(S[e.s], e.id); if (!v) continue; const n = JSON.stringify(v).length; if (box.length && size + n > 60000) { await this.send('put', box); box = []; size = 0; } box.push([e.s, { ...v, u: age(e.s, v) }]); size += n; } if (box.length) await this.send('put', box);
  }
  async recv(m) {
    if (!this.on()) { if (m.k === 'top') this.tx({ op: 'sy', k: 'off', b: rid(), i: 0, of: 1, s: 't0' }); return; } if (typeof m.s !== 'string' || !(m.of > 0 && m.of < 200) || !(m.i >= 0 && m.i < m.of)) return;
    let p = this.parts.get(m.b); if (!p) { p = { a: [], n: 0, t: Date.now() }; this.parts.set(m.b, p); for (const [k, x] of this.parts) if (Date.now() - x.t > 120000) this.parts.delete(k); } if (p.a[m.i] !== undefined) return; this.tries = 0; this.nudge(); p.a[m.i] = m.s; p.t = Date.now(); if (++p.n < m.of) return this.set('busy'); this.parts.delete(m.b);
    if (m.k === 'off') return this.set('peeroff'); let o; try { o = await dec(p.a.join('')); } catch { return; } await load(); this.inq = (this.inq || Promise.resolve()).then(() => this.take(m.k, o)).catch(e => console.warn('sync', e)); return this.inq;
  }
  async take(k, o) {
    const mine = sums();
    if (k === 'top') { const h = top(mine); if (o.h === h) { this.send('same', { h }); return this.done(); } const pair = o.h + h; this.miss = this.last === pair ? this.miss + 1 : 0; this.last = pair; if (this.miss > 4) return this.set('stuck'); this.set('busy'); return this.send('sum', [...mine]); } // 同じ食い違いが続くなら、次の変更まで止める
    if (k === 'same') return o.h === top(mine) ? this.done() : this.again();
    if (k === 'sum') { this.set('busy'); const th = new Map(o), bad = [...new Set([...mine.keys(), ...th.keys()])].filter(c => mine.get(c) !== th.get(c)), by = new Map(bad.map(c => [c, []])); for (const e of idx.values()) if (by.has(e.c) && (live(e.c) || e.s === 'c')) by.get(e.c).push([e.s, e.id, e.u, e.d]); const l = [...by]; for (let i = 0; i < l.length; i += 40) await this.send('list', l.slice(i, i + 40)); return; }
    if (k === 'list') { // 相手の一覧と見くらべて、足りないものを頼み、新しいものを渡す
      const want = [], give = [], gone = []; for (const [c, x] of o) { const th = new Map(x.map(([s, id, u, d]) => [s + '|' + id, { s, id, c, u, d }])), tc = th.get('c|' + c), mc = idx.get('c|' + c);
        if (tc?.d && !(mc && !mc.d && mc.u > tc.u)) { if (!mc?.d || mc.u < tc.u) gone.push(['c', c, c, tc.u]); else if (mc.u > tc.u) give.push(mc); continue; } if (mc?.d && !(tc && tc.u > mc.u)) { give.push(mc); continue; }
        for (const [key, t] of th) { const e = idx.get(key); if (!e || t.u > e.u || (t.u === e.u && t.d && !e.d)) { if (t.d) gone.push([t.s, t.id, c, t.u]); else want.push([t.s, t.id]); } }
        for (const e of idx.values()) if (e.c === c) { const t = th.get(e.s + '|' + e.id); if (!t || e.u > t.u || (e.u === t.u && e.d && !t.d)) give.push(e); } }
      if (gone.length) await this.kill(gone); for (let i = 0; i < want.length; i += 300) await this.send('want', want.slice(i, i + 300)); await this.give(give); return this.again(want.length ? 4000 : 1500);
    }
    if (k === 'want') { this.set('busy'); await this.give(o.map(([s, id]) => idx.get(s + '|' + id)).filter(Boolean)); return this.again(1500); }
    if (k === 'dead') { await this.kill(o); return this.again(); }
    if (k === 'put') { this.set('busy'); const hit = new Set(); for (const s of ['c', 'm', 'f']) { const l = []; for (const [t, x] of o) { if (t !== s) continue; const v = fit(s, x); if (!v) continue; const e = idx.get(s + '|' + v.id); if (e && (e.u > v.u || (e.u === v.u))) continue; if (s !== 'c' && !live(v.chat)) continue; l.push(v); hit.add(chatOf(s, v)); } if (l.length) await db.putRaw(S[s], l, this); if (s === 'f') for (const f of l) await this.onApply?.file?.(f); } if (hit.size) this.onApply?.chats?.(hit); return this.again(); }
  }
  async kill(list) { const hit = new Set(); for (const [s, id, c, u] of list) { if (!S[s] || !ID.test(id) || !ID.test(c) || !(u > 0)) continue; const e = idx.get(s + '|' + id); if (e && e.u > u) continue; if (s === 'c') await db.dropChat(id, u, this); else await db.bury(S[s], id, c, u, this); hit.add(c); } if (hit.size) this.onApply?.chats?.(hit); }
  done() { this.at = Date.now(); this.miss = 0; clearTimeout(this.t2); clearTimeout(this.t4); this.set('ok'); }
}
export const TEXT = { stuck: '一部がまだ合っていません。次に話した時に、もう一度合わせます', ok: 'そろっています', busy: '合わせています', idle: '相手を待っています', off: '切っています', peeroff: '相手の側で切っています', mute: '相手から返事がありません。両方を新しい版にして開き直してください' };
