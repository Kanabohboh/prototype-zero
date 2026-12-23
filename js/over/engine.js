// 層ごとに読み込んで計算する本体。read(at, u8) は保存領域からの読み取り（ブラウザではOPFS、試験ではファイル）
import { BPE } from './bpe.js'; import { ORDER, rowBytes, Q4_0 } from './gguf.js';
export class Engine {
  constructor(meta, read, wasmBytes, { ctx = 1536, pinMB = 0, pinHead = false, threads = 1, spawn, onLayer, onPin, tick } = {}) { this.onPin = onPin || (() => {}); this.pinHead = pinHead; this.threads = threads; this.spawn = spawn; this.ids = []; this.m = meta; this.read = read; this.wasm = wasmBytes; this.ctx = ctx; this.pinMB = pinMB; this.onLayer = onLayer || (() => {}); this.tick = tick || (async () => {}); this.tok = new BPE(meta.tok); this.t = { read: 0, bytes: 0, calc: 0 }; }
  async init() {
    const { cfg: c, layers } = this.m, big = Math.max(...layers.map(l => l.size)), NK = c.nkv * c.hd, NQ = c.nh * c.hd, B = this.batch = 32, P = 16 * 1048576;
    const kv = this.ctx * NK * 2 * 4, scratch = (B * (c.dim + 2 * NQ + 2 * c.ff) + this.ctx + 64) * 4 + B * Math.ceil(Math.max(c.dim, c.ff, NQ) / 32) * 40 + 4096, H = this.m.out || this.m.embd, headSize = this.pinHead ? H.size : 0;
    this.pin = Math.min(c.L, Math.floor(this.pinMB * 1048576 / big)); if (this.pin >= c.L - 1 && this.pin < c.L) this.pin = c.L - 2;
    const heapNeed = 1048576 + kv * c.L + scratch + this.ctx * c.dim * 4 + this.ctx * c.hd * 4 + c.vocab * 4 + (headSize || P) + this.threads * 131072 + big * (this.pin + (this.pin < c.L ? 1 : 0)) + 65536 * 4;
    if (heapNeed > 4.2e9) throw new Error('メモリの割り当てが大きすぎます'); this.memMB = Math.round(heapNeed / 1048576);
    // 上限も必要な分だけにする（iOSは大きな予約を嫌う）
    const mt = this.threads > 1, pages = Math.ceil(heapNeed / 65536) + 16; this.mem = new WebAssembly.Memory({ initial: pages, maximum: pages, shared: mt }); const module = await WebAssembly.compile(this.wasm), X = this.x = (await WebAssembly.instantiate(module, { env: { memory: this.mem } })).exports;
    let p = Math.ceil(X.heap() / 64) * 64; const al = n => { const a = p; p += Math.ceil(n / 64) * 64; return a; }; const buf = this.mem.buffer; this.u8 = (a, n) => new Uint8Array(buf, a, n); this.f32 = (a, n) => new Float32Array(buf, a, n); if (mt) { let n = 0; for (let i = 1; i < this.threads; i++) if (await this.spawn(this.wasm, this.mem, al(65536) + 65520)) n++; X.threads(n); this.threads = n + 1; }
    this.a = { cfg: al(256), kv: al(kv * c.L), s: al(scratch), x: al(this.ctx * c.dim * 4), cs: al(this.ctx * c.hd * 4), norm: al(c.dim * 4), logits: al(c.vocab * 4), row: al(rowBytes(this.m.embd.type, c.dim) + 64), pins: al(big * this.pin), cur: this.pin < c.L ? al(big) : 0, piece: al(headSize || P) }; this.kvBytes = kv; this.P = headSize || P;
    const cs = this.f32(this.a.cs, this.ctx * c.hd); for (let i = 0; i < c.hd / 2; i++) { const f = c.theta ** (-2 * i / c.hd); for (let q = 0; q < this.ctx; q++) { cs[q * c.hd + 2 * i] = Math.cos(q * f); cs[q * c.hd + 2 * i + 1] = Math.sin(q * f); } }
    const dv = new DataView(buf, this.a.cfg); [c.dim, c.ff, c.nh, c.nkv, c.hd, this.ctx, c.half].forEach((v, i) => dv.setInt32(i * 4, v, true)); dv.setFloat32(28, c.eps, true); ORDER.forEach((k, i) => { const t = layers[0].t[k]; dv.setUint32(32 + i * 8, t?.type ?? 0, true); dv.setUint32(36 + i * 8, t ? t.off : 0xffffffff, true); });
    this.same = layers.every(l => ORDER.every(k => l.t[k]?.off === layers[0].t[k]?.off && l.t[k]?.type === layers[0].t[k]?.type)); this.setCfg = l => { if (!this.same) ORDER.forEach((k, i) => { const t = l.t[k]; dv.setUint32(32 + i * 8, t?.type ?? 0, true); dv.setUint32(36 + i * 8, t ? t.off : 0xffffffff, true); }); };
    await this.load(this.m.norm.off, this.u8(this.a.norm, c.dim * 4)); for (let i = 0; i < this.pin; i++) { await this.load(layers[i].at, this.u8(this.a.pins + i * big, layers[i].size)); this.onPin(i + 1, this.pin); } if (headSize) await this.load(H.off, this.u8(this.a.piece, headSize)); this.big = big; this.pos = 0; this.t = { read: 0, bytes: 0, calc: 0 };
  }
  want = true;
  // 前回までに読んだ文脈と頭から同じ部分は、計算済みのものをそのまま使う。
  // 途中で止めると、その先の計算結果は半端になるので、使う所までで記録を切っておく
  reuse(ids) { let k = 0; while (k < this.ids.length && k < ids.length - 1 && this.ids[k] === ids[k]) k++; this.pos = this.ids.length = k; return ids.slice(k); }
  // 長い文脈は小分けに読む。全部の層がメモリにある時は、途中で止めても読んだ所までは次に使える
  async feed(ids, stopped, onRead) {
    const step = this.pin >= this.m.cfg.L ? 64 : ids.length; let i = 0;
    try { for (; i + step < ids.length; i += step) { this.want = false; if (!await this.forward(ids.slice(i, i + step), stopped)) return null; onRead?.((i + step) / ids.length); } } finally { this.want = true; }
    return this.forward(ids.slice(i), stopped);
  }
  // 決まった前置き（性格・ルール）を、質問が来る前に読んでおく。いまの会話がその続きなら何もしない
  async warm(messages, noThink, stopped = () => false) {
    const all = this.tok.chat(messages, noThink), ids = all.slice(0, all.indexOf(this.tok.id.get('<|im_end|>')) + 1); if (ids.length < 2 || ids.length > this.ctx - 64) return;
    if (ids.every((v, i) => this.ids[i] === v)) return; const rest = this.reuse(ids), step = this.pin >= this.m.cfg.L ? 64 : rest.length;
    this.want = false; try { for (let i = 0; i < rest.length; i += step) if (!await this.forward(rest.slice(i, i + step), stopped)) return; } finally { this.want = true; }
  }
  close() { this.x?.stop?.(); }
  load(at, view) { const t = performance.now(); const r = this.read(at, view); this.t.read += performance.now() - t; this.t.bytes += view.length; return r; }
  async forward(ids, stopped = () => false) { // 文字列全部を、1層につき1回の読み込みで通す。最後の文字の点数を返す
    const { cfg: c, layers, embd } = this.m, D = c.dim, n = ids.length, rb = rowBytes(embd.type, D); if (this.pos + n > this.ctx) throw new Error('文脈の上限を超えました');
    const inPiece = this.pinHead && !this.m.out; for (let i = 0; i < n; i++) { let r = this.a.row; if (inPiece) r = this.a.piece + ids[i] * rb; else this.load(embd.off + ids[i] * rb, this.u8(r, rb)); this.x.unpack(this.a.x + i * D * 4, r, embd.type, D); }
    for (let l = 0; l < c.L; l++) {
      const w = l < this.pin ? this.a.pins + l * this.big : this.a.cur; if (l >= this.pin) this.load(layers[l].at, this.u8(w, layers[l].size)); this.setCfg(layers[l]); const t = performance.now();
      for (let i = 0; i < n; i += this.batch) this.x.layer(this.a.cfg, w, this.a.x + i * D * 4, Math.min(this.batch, n - i), this.pos + i, this.a.kv + l * this.kvBytes, this.a.cs, this.a.s);
      this.t.calc += performance.now() - t; this.onLayer(l + 1, c.L, n); if (l >= this.pin || l % 8 === 7) { await this.tick(); if (stopped()) return null; }
    }
    this.pos += n; this.ids.length = this.pos - n; this.ids.push(...ids); if (!this.want) return this.f32(this.a.logits, 1); const h = this.a.x + (n - 1) * D * 4; this.x.rms(h, h, this.a.norm, D, c.eps); const o = this.m.out || embd, orb = rowBytes(o.type, D), per = Math.floor(this.P / orb);
    for (let r = 0; r < o.rows; r += per) { const k = Math.min(per, o.rows - r); if (!this.pinHead) this.load(o.off + r * orb, this.u8(this.a.piece, k * orb)); const t = performance.now(); this.x.head(this.a.logits, this.a.piece, o.type, k, D, h, this.a.s, r); this.t.calc += performance.now() - t; }
    return this.f32(this.a.logits, c.vocab);
  }
  sample(lg, recent, { temperature = .6, top_p = .9, rep = 1.08 } = {}) {
    for (const i of recent) lg[i] = lg[i] > 0 ? lg[i] / rep : lg[i] * rep; if (!temperature) { let b = 0; for (let i = 1; i < lg.length; i++) if (lg[i] > lg[b]) b = i; return b; }
    const K = 40, top = []; for (let i = 0; i < lg.length; i++) { if (top.length === K && lg[i] <= top[K - 1][0]) continue; let j = top.length; while (j && top[j - 1][0] < lg[i]) j--; top.splice(j, 0, [lg[i], i]); if (top.length > K) top.pop(); }
    const p = top.map(([v]) => Math.exp((v - top[0][0]) / temperature)), s = p.reduce((a, b) => a + b); let acc = 0, n = 0; while (n < p.length && acc < top_p * s) acc += p[n++]; let r = Math.random() * acc; for (let i = 0; i < n; i++) if ((r -= p[i]) <= 0) return top[i][1]; return top[0][1];
  }
  async *generate({ messages, max = 256, temperature, noThink, stopped = () => false, onRead }) {
    let ids = this.tok.chat(messages, noThink); const room = this.ctx - max - 4; if (ids.length > room) ids = ids.slice(-room); const total = ids.length; ids = this.reuse(ids); this.t = { read: 0, bytes: 0, calc: 0 }; const t0 = performance.now(); let lg = await this.feed(ids, stopped, onRead); const t1 = performance.now(), st = this.stats = { prompt: total, fresh: ids.length, ttft: (t1 - t0) / 1000, n: 0, tps: 0, reason: 'length' }; if (!lg) return;
    this.t = { read: 0, bytes: 0, calc: 0 }; const td = new TextDecoder(), out = [];
    while (st.n < max) { const id = this.sample(lg, new Set(out.slice(-64)), { temperature }); if (this.tok.stops.has(id)) { st.reason = 'stop'; break; } out.push(id); st.n++; const s = td.decode(this.tok.bytes(id), { stream: true }); if (s) yield s; if (stopped() || st.n >= max) break; lg = await this.forward([id], stopped); if (!lg) break; const dt = (performance.now() - t1) / 1000; Object.assign(st, { tps: st.n / dt, readMBs: this.t.bytes / 1e3 / (this.t.read || 1), readShare: this.t.read / 1000 / dt, calcShare: this.t.calc / 1000 / dt, mbPerTok: this.t.bytes / 1e6 / st.n }); }
  }
}
