// 層ごとに読み込んで計算する本体。read(at, u8) は保存領域からの読み取り（ブラウザではOPFS、試験ではファイル）
import { BPE } from './bpe.js'; import { ORDER, rowBytes, Q4_0 } from './gguf.js';
export class Engine {
  constructor(meta, read, wasmBytes, { ctx = 1536, pinMB = 0, onLayer, tick } = {}) { this.m = meta; this.read = read; this.wasm = wasmBytes; this.ctx = ctx; this.pinMB = pinMB; this.onLayer = onLayer || (() => {}); this.tick = tick || (async () => {}); this.tok = new BPE(meta.tok); this.t = { read: 0, bytes: 0, calc: 0 }; }
  async init() {
    const { cfg: c, layers } = this.m, big = Math.max(...layers.map(l => l.size)), NK = c.nkv * c.hd, NQ = c.nh * c.hd, B = this.batch = 32, P = 16 * 1048576;
    const kv = this.ctx * NK * 2 * 4, scratch = (B * (c.dim + 2 * NQ + 2 * c.ff) + this.ctx + 64) * 4 + B * Math.ceil(Math.max(c.dim, c.ff, NQ) / 32) * 36 + 4096;
    this.pin = Math.min(c.L, Math.floor(this.pinMB * 1048576 / big)); if (this.pin >= c.L - 1 && this.pin < c.L) this.pin = c.L - 2;
    const heapNeed = 1048576 + kv * c.L + scratch + this.ctx * c.dim * 4 + this.ctx * c.hd * 4 + c.vocab * 4 + P + big * (this.pin + (this.pin < c.L ? 1 : 0)) + 65536 * 4;
    if (heapNeed > 4.2e9) throw new Error('メモリの割り当てが大きすぎます'); this.memMB = Math.round(heapNeed / 1048576);
    this.mem = new WebAssembly.Memory({ initial: Math.ceil(heapNeed / 65536) + 16, maximum: 65535 }); const { instance } = await WebAssembly.instantiate(this.wasm, { env: { memory: this.mem } }); const X = this.x = instance.exports; X.init();
    let p = Math.ceil(X.heap() / 64) * 64; const al = n => { const a = p; p += Math.ceil(n / 64) * 64; return a; }; const buf = this.mem.buffer; this.u8 = (a, n) => new Uint8Array(buf, a, n); this.f32 = (a, n) => new Float32Array(buf, a, n);
    this.a = { cfg: al(256), kv: al(kv * c.L), s: al(scratch), x: al(this.ctx * c.dim * 4), cs: al(this.ctx * c.hd * 4), norm: al(c.dim * 4), logits: al(c.vocab * 4), row: al(rowBytes(this.m.embd.type, c.dim) + 64), pins: al(big * this.pin), cur: this.pin < c.L ? al(big) : 0, piece: al(P) }; this.kvBytes = kv; this.P = P;
    const cs = this.f32(this.a.cs, this.ctx * c.hd); for (let i = 0; i < c.hd / 2; i++) { const f = c.theta ** (-2 * i / c.hd); for (let q = 0; q < this.ctx; q++) { cs[q * c.hd + 2 * i] = Math.cos(q * f); cs[q * c.hd + 2 * i + 1] = Math.sin(q * f); } }
    const dv = new DataView(buf, this.a.cfg); [c.dim, c.ff, c.nh, c.nkv, c.hd, this.ctx, c.half].forEach((v, i) => dv.setInt32(i * 4, v, true)); dv.setFloat32(28, c.eps, true); ORDER.forEach((k, i) => { const t = layers[0].t[k]; dv.setUint32(32 + i * 8, t?.type ?? 0, true); dv.setUint32(36 + i * 8, t ? t.off : 0xffffffff, true); });
    this.same = layers.every(l => ORDER.every(k => l.t[k]?.off === layers[0].t[k]?.off && l.t[k]?.type === layers[0].t[k]?.type)); this.setCfg = l => { if (!this.same) ORDER.forEach((k, i) => { const t = l.t[k]; dv.setUint32(32 + i * 8, t?.type ?? 0, true); dv.setUint32(36 + i * 8, t ? t.off : 0xffffffff, true); }); };
    this.load(this.m.norm.off, this.u8(this.a.norm, c.dim * 4)); for (let i = 0; i < this.pin; i++) this.load(layers[i].at, this.u8(this.a.pins + i * big, layers[i].size)); this.big = big; this.pos = 0; this.t = { read: 0, bytes: 0, calc: 0 };
  }
  load(at, view) { const t = performance.now(); this.read(at, view); this.t.read += performance.now() - t; this.t.bytes += view.length; }
  async forward(ids, stopped = () => false) { // 文字列全部を、1層につき1回の読み込みで通す。最後の文字の点数を返す
    const { cfg: c, layers, embd } = this.m, D = c.dim, n = ids.length, rb = rowBytes(embd.type, D); if (this.pos + n > this.ctx) throw new Error('文脈の上限を超えました');
    for (let i = 0; i < n; i++) { this.load(embd.off + ids[i] * rb, this.u8(this.a.row, rb)); this.x.unpack(this.a.x + i * D * 4, this.a.row, embd.type, D); }
    for (let l = 0; l < c.L; l++) {
      const w = l < this.pin ? this.a.pins + l * this.big : this.a.cur; if (l >= this.pin) this.load(layers[l].at, this.u8(w, layers[l].size)); this.setCfg(layers[l]); const t = performance.now();
      for (let i = 0; i < n; i += this.batch) this.x.layer(this.a.cfg, w, this.a.x + i * D * 4, Math.min(this.batch, n - i), this.pos + i, this.a.kv + l * this.kvBytes, this.a.cs, this.a.s);
      this.t.calc += performance.now() - t; this.onLayer(l + 1, c.L, n); await this.tick(); if (stopped()) return null;
    }
    this.pos += n; const h = this.a.x + (n - 1) * D * 4; this.x.rms(h, h, this.a.norm, D, c.eps); const o = this.m.out || embd, orb = rowBytes(o.type, D), per = Math.floor(this.P / orb);
    for (let r = 0; r < o.rows; r += per) { const k = Math.min(per, o.rows - r); this.load(o.off + r * orb, this.u8(this.a.piece, k * orb)); const t = performance.now(); this.x.head(this.a.logits, this.a.piece, o.type, k, D, h, this.a.s, r); this.t.calc += performance.now() - t; }
    return this.f32(this.a.logits, c.vocab);
  }
  sample(lg, recent, { temperature = .6, top_p = .9, rep = 1.08 } = {}) {
    for (const i of recent) lg[i] = lg[i] > 0 ? lg[i] / rep : lg[i] * rep; if (!temperature) { let b = 0; for (let i = 1; i < lg.length; i++) if (lg[i] > lg[b]) b = i; return b; }
    const K = 40, top = []; for (let i = 0; i < lg.length; i++) { if (top.length === K && lg[i] <= top[K - 1][0]) continue; let j = top.length; while (j && top[j - 1][0] < lg[i]) j--; top.splice(j, 0, [lg[i], i]); if (top.length > K) top.pop(); }
    const p = top.map(([v]) => Math.exp((v - top[0][0]) / temperature)), s = p.reduce((a, b) => a + b); let acc = 0, n = 0; while (n < p.length && acc < top_p * s) acc += p[n++]; let r = Math.random() * acc; for (let i = 0; i < n; i++) if ((r -= p[i]) <= 0) return top[i][1]; return top[0][1];
  }
  async *generate({ messages, max = 256, temperature, noThink, stopped = () => false }) {
    let ids = this.tok.chat(messages, noThink); const room = this.ctx - max - 4; if (ids.length > room) ids = ids.slice(-room); this.pos = 0; this.t = { read: 0, bytes: 0, calc: 0 }; const t0 = performance.now(); let lg = await this.forward(ids, stopped); const t1 = performance.now(), st = this.stats = { prompt: ids.length, ttft: (t1 - t0) / 1000, n: 0, tps: 0, reason: 'length' }; if (!lg) return;
    this.t = { read: 0, bytes: 0, calc: 0 }; const td = new TextDecoder(), out = [];
    while (st.n < max) { const id = this.sample(lg, new Set(out.slice(-64)), { temperature }); if (this.tok.stops.has(id)) { st.reason = 'stop'; break; } out.push(id); st.n++; const s = td.decode(this.tok.bytes(id), { stream: true }); if (s) yield s; if (stopped() || st.n >= max) break; lg = await this.forward([id], stopped); if (!lg) break; const dt = (performance.now() - t1) / 1000; Object.assign(st, { tps: st.n / dt, readMBs: this.t.bytes / 1e3 / (this.t.read || 1), readShare: this.t.read / 1000 / dt, calcShare: this.t.calc / 1000 / dt, mbPerTok: this.t.bytes / 1e6 / st.n }); }
  }
}
