// スマホ側：PCを頭脳として使う。性格・カセット・蓄え・道具はスマホのままで、組み立てた文脈をPCへ送る。チャットは両方で同じになるように合わせる（sync.js）。
import * as db from '../db.js'; import * as M from '../models.js'; import { Brain } from '../brain/brain.js'; import { Mesh, Channel, fromQR, newPair, pubOf, agree, rid, unb64 } from './wire.js'; import { Sync } from './sync.js';
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const readLink = t => String(t).match(/#pair=1\.([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/)?.[1] || '';
export class Client {
  constructor({ onChange, share, onApply }) { Object.assign(this, { share: share || (() => true), onApply }); this.onChange = onChange || (() => {}); this.pc = null; this.info = null; this.state = 'none'; this.asks = new Map(); }
  get on() { return !!this.pc; }
  set(s) { if (this.state !== s) { this.state = s; M.log(`PC：${s}`); } this.onChange(); }
  async start() { this.pc = await db.kget('linkPC', null); if (this.pc) this.listen(); return !!this.pc; }
  listen() {
    this.mesh ??= new Mesh(undefined, () => { if (this.mesh?.up) this.hello(); this.onChange(); }); this.ch?.close(); this.ch = new Channel(this.mesh, this.pc, 'a', m => this.got(m)); this.sync?.close(); this.sync = new Sync({ send: m => this.ch?.send(m), on: () => !!this.pc && this.share(), alive: () => Date.now() - (this.heard || 0) < 45000, onApply: this.onApply, onState: () => this.onChange() }); this.set('find'); this.hello();
    if (this.wired) return; this.wired = true; let away = 0; const back = () => { if (!this.pc) return; if (away && Date.now() - away > 4000) this.mesh.kick(); away = 0; this.hello(); }; // iPhoneは画面を離れると通信を止める。戻ったらすぐつなぎ直す
    document.addEventListener('visibilitychange', () => { if (document.hidden) away = Date.now(); else back(); }); addEventListener('online', () => this.pc && this.mesh.kick()); setInterval(() => { if (!document.hidden && this.pc) this.hello(); }, 30000);
  }
  hello() { if (!this.pc || !this.ch) return; const t = this.heard || 0; this.ch.send({ op: 'hi' }); clearTimeout(this.wait); this.wait = setTimeout(() => { if (this.pc && (this.heard || 0) === t) { this.set('away'); this.ch.send({ op: 'hi' }, true); } }, 7000); }
  got(m) {
    this.heard = Date.now(); if (m.op === 'gone') return this.forget(true); if (m.op === 'sy') return this.sync?.recv(m);
    if (m.op === 'here') { this.ep = m.ep; this.info = m.info; this.pc.info = m.info; clearTimeout(this.wait); this.set('ok'); if (m.sy) this.sync?.hello(m.sy); else if (!this.share()) this.sync?.set('off'); else if (this.sync?.state !== 'busy') this.sync?.ask(); for (const f of this.waiters?.splice(0) || []) f(true); } else if (this.state !== 'ok' && this.ep) this.set('ok');
    if (m.op === 'here') { for (const a of this.asks.values()) a(m); } else this.asks.get(m.id)?.(m);
  }
  // QRの秘密から鍵を作る。スマホは新しい鍵で声をかけ、PCが応えたら完了
  async pair(secret, onStep = () => {}) {
    const s = unb64(secret), mesh = this.mesh ??= new Mesh(undefined, () => { if (this.mesh?.up) this.hello(); this.onChange(); }), me = await newPair(), pub = await pubOf(me); let ok; const got = new Promise(r => { ok = r; });
    const ch = new Channel(mesh, await fromQR(s), 'a', m => { if (m.op === 'ok') ok(m); }), ua = navigator.userAgent, name = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'スマホ'; onStep('中継所につないでいます');
    try {
      let m; for (let i = 0; i < 40 && !m; i++) { if (mesh.up) { onStep('PCを呼んでいます'); await ch.send({ op: 'pair', pub, name }, true); } m = await Promise.race([got, sleep(1000)]); }
      if (!m) throw new Error(mesh.up ? 'PCから返事がありません。PCの画面にQRが出たままか確かめて、もう一度読んでください' : '中継所につながりませんでした。電波のよい所でもう一度試してください');
      const k = await agree(me, m.pub, s); this.pc = { ...k, id: m.id, at: Date.now() }; this.ep = null; this.listen(); if (!await this.reach(12000)) throw new Error('鍵の交換のあと、PCの声が届きませんでした。もう一度QRを読んでください');
      await db.kset('linkPC', { key: k.key, topic: k.topic, id: m.id, at: Date.now() }); navigator.storage?.persist?.().catch(() => {}); M.log('PCとつながった');
    } catch (e) { this.ch?.close(); this.ch = null; this.pc = null; this.set('none'); throw e; } finally { ch.close(); }
  }
  async forget(byPC) { this.sync?.close(); this.sync = null; if (!byPC) await this.ch?.send({ op: 'bye' }, true); await sleep(200); this.ch?.close(); this.ch = this.pc = this.info = null; await db.kset('linkPC', null); this.mesh?.close(); this.mesh = null; this.set('none'); this.onGone?.(byPC); }
  async reach(ms = 8000) { if (this.state === 'ok' && Date.now() - (this.heard || 0) < 45000) return true; let t; const ok = await new Promise(r => { (this.waiters ??= []).push(r); this.hello(); const again = setInterval(() => this.hello(), 2500); t = setTimeout(() => r(false), ms); this.stopAgain = () => clearInterval(again); }); clearTimeout(t); this.stopAgain?.(); return ok; }
  // 追加学習のお手本を、暗号化したままPCへ。中継所の1通の上限に収まるよう、小分けにして受け取りを確かめながら送る
  async teach(items) {
    if (!await this.reach()) throw new Error('PCが見つかりません'); let n = 0; const parts = [[]]; let size = 0; for (const x of items) { const s = JSON.stringify(x.messages).length; if (size + s > 30000 && parts.at(-1).length) { parts.push([]); size = 0; } parts.at(-1).push({ messages: x.messages }); size += s; }
    for (const list of parts) { const id = rid(); let got = null; this.asks.set(id, m => { if (m.op === 'took') got = m; }); try { for (let i = 0; i < 24 && !got; i++) { if (i % 6 === 0) this.ch.send({ op: 'teach', id, ep: this.ep, list }, i > 0); await sleep(500); } } finally { this.asks.delete(id); } if (!got) throw new Error(`途中で返事がなくなりました（${n}件は届いています）`); n += list.length; } return n;
  }
  // PCの検索係に調べてもらう。返事が抜けた時のために、同じ番号で頼み直す（PCは1回しか調べない）
  async web(q, want, signal) {
    if (!await this.reach()) throw new Error('PCが見つかりません'); const id = rid(); let got = null, wake; this.asks.set(id, m => { if (m.op === 'web') { got = m.r; wake?.(); } });
    try { for (let i = 0; i < 7 && !got && !signal?.aborted; i++) { this.ch.send({ op: 'web', id, ep: this.ep, q, want }, i > 0); await new Promise(r => { wake = r; setTimeout(r, 6000); signal?.addEventListener('abort', r, { once: true }); }); } } finally { this.asks.delete(id); }
    if (!got) throw new Error('PCの検索係から返事がありませんでした'); return got;
  }
  // PCに入っているモデルの一覧をもらう
  async mods() {
    if (!await this.reach()) throw new Error('PCが見つかりません'); if (!this.info?.pick) throw new Error('PC側のゼロが古い版です。PCのページを開き直して、新しい版にしてください'); const id = rid(); let got = null, wake; this.asks.set(id, m => { if (m.op === 'mods') { got = m.r; wake?.(); } });
    try { for (let i = 0; i < 6 && !got; i++) { this.ch?.send({ op: 'mods', id, ep: this.ep }, i > 0); await new Promise(r => { wake = r; setTimeout(r, 2500); }); } } finally { this.asks.delete(id); }
    if (!got) throw new Error('PCから返事がありませんでした'); if (got.no) throw new Error(got.no); return got;
  }
  // 夜の仕事を頼む・やめる。返事が抜けた時は、同じ番号で頼み直す（PCは1つにまとめる）
  async duty(o) {
    if (!await this.reach()) throw new Error('PCが見つかりません。PCの電源と、ゼロのページが開いたままかを確かめてください'); if (!this.info?.duty) throw new Error('PC側のゼロが古い版です。PCのページを開き直して、新しい版にしてください'); const id = rid(); let got = null, wake; this.asks.set(id, m => { if (m.op === 'duty') { got = m.r; wake?.(); } });
    try { for (let i = 0; i < 6 && !got; i++) { this.ch?.send({ op: 'duty', ep: this.ep, ...(o.do === 'add' ? { do: 'add', job: o.job } : { do: o.do, jid: o.id }), id }, i > 0); await new Promise(r => { wake = r; setTimeout(r, 2500); }); } } finally { this.asks.delete(id); }
    if (!got) throw new Error('PCから返事がありませんでした'); if (got.no) throw new Error(got.no); return got;
  }
  // PCのモデルを変える。切り替わって動くまで見届ける。on(段階, 割合, 名前)
  async pick(role, to, on = () => {}) {
    if (!await this.reach()) throw new Error('PCが見つかりません'); const id = rid(); let ep = this.ep, got = null, seen = Date.now(), wake; this.asks.set(id, m => { if (m.op === 'here' && m.ep !== ep) { if (got) got = { s: 'err', m: 'PCのページが途中で落ちたか、開き直されました。前のモデルのままです' }; else ep = m.ep; } else if (m.op === 'pick') { got = m.r; seen = Date.now(); on(got.s, got.p, got.l); } wake?.(); });
    try { for (let i = 0; ; i++) { if (!this.ch) throw new Error('PCとの接続が外されました'); if (got?.s === 'ok') return got.l; if (got?.s === 'err') throw new Error(got.m); if (Date.now() - seen > 45000) throw new Error('PCから返事が来なくなりました。PCの画面が落ちていないか見てください'); if (!(i % 3) || Date.now() - seen > 6000) this.ch.send({ op: 'pick', id, ep, role, to }, i > 0); await new Promise(r => { wake = r; setTimeout(r, 1500); }); } }
    finally { this.asks.delete(id); }
  }
  brain(role) { const i = this.info?.[role] || this.info?.chat; return i ? new PcBrain(this, this.info[role] ? role : 'chat', i) : null; }
}
class PcBrain extends Brain {
  constructor(c, role, i) { super({ id: 'pc-' + role, label: 'PC・' + i.label, kind: 'pc', ctx: i.ctx }); this.c = c; this.role = role; this.model = { rank: i.rank, vram: 0, think: !!i.think }; this.ready = true; }
  async load() {} async unload() {}
  async *generate({ messages, max, temperature, schema, signal, onState, think }) {
    const c = this.c, id = rid(), parts = new Map(); let text = '', out = 0, end = null, acc = false, quiet = 0, wake, fail = null; const poke = () => wake?.(), ask = wide => c.ch.send({ op: 'ask', id, ep: c.ep, role: this.role, messages, max, temperature, schema, think }, wide);
    const take = () => { for (let hit = true; hit;) { hit = false; for (const [at, s] of parts) if (at <= text.length) { parts.delete(at); if (at + s.length > text.length) { text += s.slice(text.length - at); hit = true; } } } };
    c.asks.set(id, m => {
      quiet = 0; if (m.op === 'here') { if (!acc) ask(); return; } if (m.op === 'acc') acc = true; // 合い言葉が変わっていたら、新しいもので頼み直す
      if (m.op === 't') { acc = true; const old = parts.get(m.at); if (!old || old.length < m.s.length) parts.set(m.at, m.s); take(); } if (m.op === 'end') end = m; if (m.op === 'err') fail = new Error(m.m); if (m.op === 'lost') { if (!text) { c.ep = m.ep; acc = false; ask(); } else fail = new Error('途中でPCのページが開き直されました。再生成を押してください'); } poke();
    });
    const stop = () => { c.ch?.send({ op: 'stop', id }); poke(); }; signal?.addEventListener('abort', stop);
    // 1秒ごとに見回る（画面を離れている間は止まるので、その時間は数えない）。静かすぎたら「どこまで届いたか」を伝えて続きをもらう
    const tick = setInterval(() => { if (!c.ch) { fail = new Error('PCとの接続が外されました'); return poke(); } quiet++; if (!acc && quiet % 3 === 0) ask(quiet > 3); else if (acc && (quiet % 4 === 0 || (parts.size && quiet > 1))) c.ch.send({ op: 'from', id, at: text.length }, quiet > 6); if (quiet === 4 && !text) onState?.(acc ? 'PCがモデルを用意しています' : 'PCを呼んでいます'); if (quiet > 40) { fail = new Error('PCから返事が来なくなりました。PCがスリープしていないか確かめてください'); c.set('away'); } poke(); }, 1000);
    try {
      ask(); for (;;) {
        if (out < text.length) { const s = text.slice(out); out = text.length; yield s; continue; } if (signal?.aborted) return; if (end && text.length >= end.len) { this.stats = end.stats; this.label = 'PC・' + end.label; return; } if (end) c.ch.send({ op: 'from', id, at: text.length }, true); if (fail) throw fail;
        await new Promise(r => { wake = r; }); 
      }
    } finally { clearInterval(tick); c.asks.delete(id); signal?.removeEventListener('abort', stop); if (!end && !fail && !signal?.aborted) c.ch?.send({ op: 'stop', id }); }
  }
}
