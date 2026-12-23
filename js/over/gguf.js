// GGUFの読み取りと、オーバーモデル用の並べ替え。重みは端末の保存領域（OPFS）に層ごとに置く。
export const F32 = 0, F16 = 1, Q4_0 = 2, Q4_1 = 3, Q8_0 = 8, Q4_K = 12, Q5_K = 13, Q6_K = 14;
const NAMES = { 0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 8: 'Q8_0', 12: 'Q4_K', 13: 'Q5_K', 14: 'Q6_K', 10: 'Q2_K', 11: 'Q3_K', 30: 'BF16' };
export const rowBytes = (t, n) => t === F32 ? n * 4 : t === F16 ? n * 2 : t === Q4_0 ? n / 32 * 18 : t === Q4_1 ? n / 32 * 20 : t === Q8_0 ? n / 32 * 34 : t === Q6_K ? n / 256 * 210 : t === Q4_K ? n / 256 * 144 : t === Q5_K ? n / 256 * 176 : t === 30 ? n * 2 : NaN;
export class Short extends Error {}
export function parse(buf) {
  const dv = new DataView(buf), td = new TextDecoder(); let p = 0; const need = n => { if (p + n > buf.byteLength) throw new Short(); };
  const u32 = () => { need(4); const v = dv.getUint32(p, true); p += 4; return v; }, u64 = () => { need(8); const v = Number(dv.getBigUint64(p, true)); p += 8; return v; }, str = () => { const n = u64(); need(n); const s = td.decode(new Uint8Array(buf, p, n)); p += n; return s; };
  if (u32() !== 0x46554747) throw new Error('GGUFファイルではありません'); if (u32() < 2) throw new Error('古い形のGGUFです');
  const nt = u64(), nk = u64(), S = { 0: 1, 1: 1, 7: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 10: 8, 11: 8, 12: 8 };
  const val = t => { if (t === 8) return str(); if (t === 9) { const a = u32(), n = u64(), o = Array(n); for (let i = 0; i < n; i++) o[i] = val(a); return o; } need(S[t]); const q = p; p += S[t]; return t === 0 || t === 7 ? dv.getUint8(q) : t === 1 ? dv.getInt8(q) : t === 2 ? dv.getUint16(q, true) : t === 3 ? dv.getInt16(q, true) : t === 4 ? dv.getUint32(q, true) : t === 5 ? dv.getInt32(q, true) : t === 6 ? dv.getFloat32(q, true) : t === 12 ? dv.getFloat64(q, true) : Number(dv.getBigInt64(q, true)); };
  const kv = {}; for (let i = 0; i < nk; i++) { const k = str(); kv[k] = val(u32()); }
  const tensors = new Map(); for (let i = 0; i < nt; i++) { const name = str(), d = []; for (let n = u32(); n--;) d.push(u64()); const type = u32(), off = u64(); tensors.set(name, { name, cols: d[0], rows: d[1] || 1, type, off }); }
  const al = kv['general.alignment'] || 32, data = Math.ceil(p / al) * al; for (const t of tensors.values()) t.off += data;
  return { kv, tensors };
}
const LAYER = { an: 'attn_norm.weight', q: 'attn_q.weight', k: 'attn_k.weight', v: 'attn_v.weight', o: 'attn_output.weight', qb: 'attn_q.bias', kb: 'attn_k.bias', vb: 'attn_v.bias', qn: 'attn_q_norm.weight', kn: 'attn_k_norm.weight', fn: 'ffn_norm.weight', gate: 'ffn_gate.weight', up: 'ffn_up.weight', down: 'ffn_down.weight' };
export const ORDER = ['an', 'q', 'k', 'v', 'o', 'qb', 'kb', 'vb', 'qn', 'kn', 'fn', 'gate', 'up', 'down'];
// 置き場所の設計図：[層0][層1]…[最後の正規化][埋め込み][出力]。1次元の重みはF32に、表はQ4_0かQ8_0にそろえる
export function plan({ kv, tensors }, { tie = false } = {}) { // tie：入力と出力の表が同じモデルなら、出力用の複製を持たない
  const a = kv['general.architecture'], g = (k, d) => kv[`${a}.${k}`] ?? d; if (!['llama', 'qwen2', 'qwen3'].includes(a)) throw new Error(`${a} という形のモデルにはまだ対応していません`);
  const dim = g('embedding_length'), nh = g('attention.head_count'), L = g('block_count');
  const cfg = { arch: a, L, dim, ff: g('feed_forward_length'), nh, nkv: g('attention.head_count_kv', nh), hd: g('attention.key_length', dim / nh), eps: g('attention.layer_norm_rms_epsilon', 1e-6), theta: g('rope.freq_base', 10000), half: a !== 'llama' ? 1 : 0 };
  const jobs = []; let at = 0; const put = (t, one) => { const type = one ? F32 : t.type === Q4_0 ? Q4_0 : Q8_0; if (Number.isNaN(rowBytes(t.type, t.cols))) throw new Error(`${t.name} の形式（${NAMES[t.type] || t.type}）には対応していません`); const off = at, size = rowBytes(type, t.cols) * t.rows; jobs.push({ ...t, to: type, at: off, size }); at = Math.ceil((at + size) / 64) * 64; return { type, off, size, rows: t.rows, cols: t.cols }; };
  const layers = []; for (let i = 0; i < L; i++) { const base = at, o = {}; for (const k of ORDER) { const t = tensors.get(`blk.${i}.${LAYER[k]}`); if (t) { const r = put(t, t.rows === 1); o[k] = { type: r.type, off: r.off - base }; } } at = Math.ceil(at / 4096) * 4096; layers.push({ at: base, size: at - base, t: o }); }
  const norm = put(tensors.get('output_norm.weight'), true), embd = put(tensors.get('token_embd.weight')), out = !tie && tensors.has('output.weight') ? put(tensors.get('output.weight')) : null;
  return { cfg: { ...cfg, vocab: embd.rows }, layers, norm, embd, out, total: at, jobs, tok: { tokens: kv['tokenizer.ggml.tokens'], types: kv['tokenizer.ggml.token_type'], merges: kv['tokenizer.ggml.merges'], pre: kv['tokenizer.ggml.pre'], eos: kv['tokenizer.ggml.eos_token_id'] } };
}
const f16 = h => { const s = h & 0x8000 ? -1 : 1, e = h >> 10 & 31, m = h & 1023; return s * (e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15)); };
const F = new Float32Array(1), I = new Uint32Array(F.buffer); const toF16 = v => { F[0] = v; const x = I[0], s = x >>> 16 & 0x8000; let e = (x >>> 23 & 255) - 112, m = x & 0x7fffff; if (e <= 0) { if (e < -10) return s; m |= 0x800000; const sh = 14 - e; return s | (m + (1 << sh - 1) >> sh); } if (e >= 31) return s | 0x7c00; m += 0x1000; if (m & 0x800000) { m = 0; e++; } return s | e << 10 | m >> 13; };
// ほかの形式 → F32 → Q8_0（出力層などに使われるQ6_Kなどを、エンジンが読める形にそろえる）
export function toFloats(u8, type, n) {
  const o = new Float32Array(n), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (type === F32) for (let i = 0; i < n; i++) o[i] = dv.getFloat32(i * 4, true);
  else if (type === F16) for (let i = 0; i < n; i++) o[i] = f16(dv.getUint16(i * 2, true));
  else if (type === Q4_1) for (let b = 0; b < n / 32; b++) { const p = b * 20, d = f16(dv.getUint16(p, true)), m = f16(dv.getUint16(p + 2, true)); for (let i = 0; i < 16; i++) { const v = u8[p + 4 + i]; o[b * 32 + i] = (v & 15) * d + m; o[b * 32 + 16 + i] = (v >> 4) * d + m; } }
  else if (type === Q6_K) for (let b = 0; b < n / 256; b++) { const p = b * 210, d = f16(dv.getUint16(p + 208, true)); for (let j = 0; j < 256; j += 128) for (let l = 0; l < 32; l++) { const lo = p + j / 128 * 64, hi = u8[p + 128 + j / 128 * 32 + l], s = k => d * dv.getInt8(p + 192 + (j + k * 32 + l >> 4)), a = u8[lo + l], c = u8[lo + 32 + l], base = b * 256 + j + l; o[base] = s(0) * ((a & 15 | (hi & 3) << 4) - 32); o[base + 32] = s(1) * ((c & 15 | (hi >> 2 & 3) << 4) - 32); o[base + 64] = s(2) * ((a >> 4 | (hi >> 4 & 3) << 4) - 32); o[base + 96] = s(3) * ((c >> 4 | (hi >> 6 & 3) << 4) - 32); } }
  else if (type === 30) { const w = new Uint32Array(1), g = new Float32Array(w.buffer); for (let i = 0; i < n; i++) { w[0] = dv.getUint16(i * 2, true) << 16; o[i] = g[0]; } }
  else if (type === Q4_K || type === Q5_K) { // 256個ごとに、32個×8組の倍率と下駄を6bitで持つ
    const five = type === Q5_K, B = five ? 176 : 144, S = new Float32Array(8), M = new Float32Array(8);
    for (let b = 0; b < n / 256; b++) { const p = b * B, d = f16(dv.getUint16(p, true)), m = f16(dv.getUint16(p + 2, true)), s = p + 4, qh = p + 16, q = five ? p + 48 : p + 16; for (let i = 0; i < 4; i++) { const x = u8[s + i], y = u8[s + 4 + i], z = u8[s + 8 + i]; S[i] = d * (x & 63); S[i + 4] = d * (z & 15 | x >> 6 << 4); M[i] = m * (y & 63); M[i + 4] = m * (z >> 4 | y >> 6 << 4); }
      for (let g = 0; g < 4; g++) for (let i = 0; i < 32; i++) { const v = u8[q + g * 32 + i], h = five ? u8[qh + i] >> 2 * g : 0; o[b * 256 + g * 64 + i] = S[2 * g] * ((v & 15) + (h & 1) * 16) - M[2 * g]; o[b * 256 + g * 64 + 32 + i] = S[2 * g + 1] * ((v >> 4) + (h >> 1 & 1) * 16) - M[2 * g + 1]; } }
  } else throw new Error('対応していない形式です'); return o;
}
export function toQ8(f) { const nb = f.length / 32, o = new Uint8Array(nb * 34), dv = new DataView(o.buffer); for (let b = 0; b < nb; b++) { let m = 0; for (let i = 0; i < 32; i++) m = Math.max(m, Math.abs(f[b * 32 + i])); const h = toF16(m / 127), d = f16(h), k = d ? 1 / d : 0; dv.setUint16(b * 34, h, true); for (let i = 0; i < 32; i++) dv.setInt8(b * 34 + 2 + i, Math.max(-127, Math.min(127, Math.round(f[b * 32 + i] * k)))); } return o; }
