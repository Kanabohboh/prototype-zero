// PC側：スマホから届いた文脈を、このページで動いているモデルに読ませて、答えを返す係。
// 質問のために受け取った文は、答え終わって数分で捨てる。できるのは「文を作る」ことと、許した相手とチャットを合わせること（sync.js）と、ゼロのモデルを選び直すことだけで、PCのファイルやほかの操作には触れない。
import * as db from '../db.js'; import * as M from '../models.js'; import * as teach from '../teach.js'; import { Mesh, Channel, fromQR, newPair, pubOf, agree, rand, rid, b64 } from './wire.js'; import { Sync } from './sync.js';
const EP = rid(); // このページを開いている間だけの合い言葉。前の伝言を流し直されても受け付けない
const NOPE = 'PC側で、このスマホからの操作を許していません（PCの「スマホとつなぐ」で「チャットを同じにする」を入れると使えます）';
export class Host {
  constructor({ brains, busy, onChange, onNew, onApply }) { Object.assign(this, { onApply, brains, busy, onChange: onChange || (() => {}), onNew }); this.devs = []; this.jobs = new Map(); this.chain = Promise.resolve(); this.serving = null; }
  async start() { this.devs = await db.kget('linkDevices', []); this.devs.forEach((d, i) => { d.share ??= i === 0; }); if (this.devs.length) this.listen(); return this.devs.length; }
  listen() { this.mesh ??= new Mesh(undefined, () => this.onChange()); for (const d of this.devs) this.attach(d); }
  attach(d) { d.ch ??= new Channel(this.mesh, d, 'b', m => this.got(d, m).catch(e => M.log(`スマホからの依頼でエラー：${e.message}`))); d.sync ??= new Sync({ send: m => d.ch?.send(m), on: () => !!d.share && this.devs.includes(d), alive: () => Date.now() - (d.seen || 0) < 90000, onApply: this.onApply, onState: () => this.onChange() }); }
  save() { return db.kset('linkDevices', this.devs.map(({ id, name, key, topic, at, share }) => ({ id, name, key, topic, at, share }))); }
  get up() { return this.mesh?.up || 0; }
  info() { const P = this.brains.plan, one = r => { const m = P[r]; return m && this.brains.has(r) ? { label: m.label, rank: m.rank, think: !!m.think && !m.cpu, ctx: m.cpu ? m.ctx : P.ctx || 2048, cpu: !!m.cpu } : null; }; return { chat: one('chat'), code: one('code'), web: !!this.web?.ok, pick: this.models ? 1 : 0, duty: this.duty ? 1 : 0 }; }

  // QRを出す。中身は1回だけ使える秘密で、10分で切れる
  async pair() {
    this.endPair(); this.mesh ??= new Mesh(undefined, () => this.onChange()); const s = rand(32), me = await newPair(), q = this.q = { s, me, until: Date.now() + 600000 };
    q.ch = new Channel(this.mesh, await fromQR(s), 'b', async m => {
      if (this.q !== q || m.op !== 'pair' || Date.now() > q.until || typeof m.pub !== 'string') return; if (q.pub && q.pub !== m.pub) return; // 最初に読んだ1台だけ
      if (!q.pub) { q.pub = m.pub; const k = await agree(me, m.pub, s); q.dev = { id: rid(), name: String(m.name || 'スマホ').slice(0, 30), ...k, at: Date.now() }; this.attach(q.dev); }
      q.ch.send({ op: 'ok', pub: await pubOf(me), id: q.dev?.id }, true);
    }); this.onChange(); return b64(s);
  }
  endPair() { if (this.q) { this.q.ch?.close(); if (this.q.dev && !this.devs.includes(this.q.dev)) { this.q.dev.sync?.close(); this.q.dev.ch.close(); } } this.q = null; }
  async tell() { for (const d of this.devs) if (Date.now() - (d.seen || 0) < 90000) d.ch?.send({ op: 'here', ep: EP, info: this.info(), sy: await d.sync?.mark() }); }
  async setShare(d, v) { d.share = v; await this.save(); d.ch?.send({ op: 'here', ep: EP, info: this.info(), sy: await d.sync.mark() }); d.sync.hello(); }
  async remove(d) { d.sync?.close(); await d.ch?.send({ op: 'gone' }, true); d.ch?.close(); this.devs = this.devs.filter(x => x !== d); await this.save(); this.onChange(); }

  async got(d, m) {
    if (this.q?.dev === d) { const q = this.q; this.q = null; d.at = Date.now(); d.share = !this.devs.length; this.devs.push(d); q.ch.close(); await this.save(); navigator.storage?.persist?.().catch(() => {}); M.log('スマホとつながった'); this.onNew?.(d); } // 新しい鍵で声が届いて、初めて登録する
    const live = Date.now() - (d.seen || 0) < 90000; d.seen = Date.now(); if (!live) this.onChange();
    const here = async () => d.ch.send({ op: 'here', ep: EP, info: this.info(), busy: !!this.serving || this.busy(), sy: await d.sync.mark() }); if (m.op === 'sy') return d.sync.recv(m);
    if (m.op === 'hi') return here(); if (m.op === 'bye') { d.sync.close(); d.ch.close(); this.devs = this.devs.filter(x => x !== d); await this.save(); return this.onChange(); }
    const id = d.id + String(m.id), j = this.jobs.get(id);
    if (m.op === 'stop') { if (j) { j.stop = true; j.ac.abort(); } return; }
    if (m.op === 'from') return j ? this.replay(d, j, +m.at || 0) : d.ch.send({ op: 'lost', id: m.id, ep: EP });
    if (m.op === 'teach') { if (m.ep !== EP) return here(); await teach.merge(m.list, d.name); this.onTeach?.(d); return d.ch.send({ op: 'took', id: m.id }); } // 本人が「PCへ送る」を押した時だけ届く。これだけはPCに残す
    if (m.op === 'web') { // 自分のスマホ（チャットを同じにすると決めた相手）からの検索だけ引き受ける。同じ頼みが2度届いても1回だけ調べる
      if (m.ep !== EP) return here(); const S = this.webs ??= new Map(); if (S.has(id)) { const r = S.get(id); return r.done && d.ch.send({ op: 'web', id: m.id, r: r.done }); } const e = {}; S.set(id, e); setTimeout(() => S.delete(id), 120000);
      e.done = !d.share ? { note: 'PC側で、このスマホからの検索を許していません（「チャットを同じにする」を入れると使えます）' } : typeof m.q !== 'string' || m.q.length > 200 ? { note: '検索の形が違います' } : this.web ? await this.web.forPhone(m.q, m.want === 3 ? 3 : 2) : { note: 'PCの検索係が動いていません' }; return d.ch.send({ op: 'web', id: m.id, r: e.done });
    }
    if (m.op === 'mods') { if (m.ep !== EP) return here(); return d.ch.send({ op: 'mods', id: m.id, r: d.share && this.models ? { ...this.models.list(), now: this.now || null } : { no: NOPE } }); }
    if (m.op === 'duty') { if (m.ep !== EP) return here(); return d.ch.send({ op: 'duty', id: m.id, r: d.share && this.duty ? this.duty.from(m, d.id) : { no: NOPE } }); } // 夜の仕事を頼む・やめる。作るのはゼロ語の作品だけ
    if (m.op === 'pick') { if (m.ep !== EP) return here(); return this.pick(d, m, id); }
    if (m.op !== 'ask') return; if (m.ep !== EP) return here(); if (j) return d.ch.send({ op: 'acc', id: m.id });
    const ms = m.messages; if (!Array.isArray(ms) || !ms.length || ms.length > 60 || !ms.every(x => ['system', 'user', 'assistant'].includes(x?.role) && typeof x.content === 'string') || ms.reduce((a, x) => a + x.content.length, 0) > 120000) return d.ch.send({ op: 'err', id: m.id, m: 'PCが受け取れない形の依頼でした' });
    if ([...this.jobs.values()].filter(x => !x.end).length >= 4) return d.ch.send({ op: 'err', id: m.id, m: 'PCが混み合っています' });
    const job = { id: m.id, text: '', sent: 0, ac: new AbortController(), req: { messages: ms.map(({ role, content }) => ({ role, content })), max: Math.min(2048, Math.max(1, m.max | 0 || 400)), temperature: Math.min(2, Math.max(0, +m.temperature || 0)), ...(m.think === true ? { think: true } : {}), ...(m.schema && typeof m.schema === 'object' ? { schema: m.schema } : {}) }, role: ['chat', 'code', 'math'].includes(m.role) ? m.role : 'chat' };
    this.jobs.set(id, job); d.ch.send({ op: 'acc', id: m.id }); this.chain = this.chain.then(() => this.work(d, job)).finally(() => setTimeout(() => this.jobs.delete(id), 300000));
  }
  // 自分のスマホ（チャットを同じにすると決めた相手）からの、モデルの切り替え。同じ頼みが何度届いても1回だけ動かし、今の進み具合を返す
  pick(d, m, id) {
    const S = this.picks ??= new Map(), tell = r => d.ch?.send({ op: 'pick', id: m.id, r }); if (S.has(id)) return tell(S.get(id).r);
    const err = t => { S.set(id, { r: { s: 'err', m: t } }); tell(S.get(id).r); }; setTimeout(() => S.delete(id), 3600000); if (!d.share || !this.models) return err(NOPE); if (this.now) return err('ほかのモデルに切り替えている途中です');
    const role = m.role === 'code' ? 'code' : 'chat', L = this.models.list(), to = String(m.to ?? ''); if (!(role === 'code' && to === 'none') && !L[role].some(x => x.id === to)) return err('PCの一覧に無いモデルです'); const e = { r: { s: 'wait', p: 0 } }; S.set(id, e); this.now = e.r; tell(e.r); let last = 0;
    const set = (s, p, l) => { e.r = this.now = { s, p: Math.round((p || 0) * 1000) / 1000, l }; if (performance.now() - last > 900) { last = performance.now(); tell(e.r); } };
    this.chain = this.chain.then(async () => { while (this.busy()) await new Promise(r => setTimeout(r, 300)); try { e.r = { s: 'ok', l: await this.models.pick(role, to, set) }; } catch (x) { e.r = { s: 'err', m: String(x.message || x).slice(0, 200) }; } this.now = null; tell(e.r); await this.tell(); this.onChange(); });
  }
  replay(d, j, at) { if (at < j.text.length || !j.end) d.ch.send({ op: 't', id: j.id, at: Math.min(at, j.text.length), s: j.text.slice(at) }, true); if (j.end) d.ch.send(j.end, true); }
  async work(d, j) {
    const flush = () => { if (j.text.length > j.sent) { d.ch.send({ op: 't', id: j.id, at: j.sent, s: j.text.slice(j.sent) }); j.sent = j.text.length; } };
    try {
      while (this.busy() && !j.stop) await new Promise(r => setTimeout(r, 300)); if (j.stop) return; this.serving = d; this.onChange(); await this.duty?.hold(); // PCで人が使っている間は待つ
      const b = await this.brains.forRole(j.role); if (!b) throw new Error('PCにモデルがまだ入っていません。PCの画面でダウンロードしてください'); let last = 0;
      for await (const t of this.brains.run(b, { ...j.req, signal: j.ac.signal })) { j.text += t; const now = performance.now(); if (now - last > 180) { last = now; flush(); } if (j.stop) break; }
      flush(); const z = b.stats || {}; j.end = { op: 'end', id: j.id, len: j.text.length, label: b.label, stats: { n: z.n, tps: z.tps, ttft: z.ttft, reason: z.reason } };
    } catch (e) { flush(); j.end = { op: 'err', id: j.id, m: String(e.message || e).slice(0, 200) }; }
    finally { j.req = null; this.serving = null; if (j.end) d.ch.send(j.end); this.onChange(); }
  }
}
