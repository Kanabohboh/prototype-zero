// オーバーモデルの計算部分：1層ぶんの重みだけをメモリに置いて、層ごとに進める（WASM SIMD・外部ライブラリなし）
#include <wasm_simd128.h>
typedef unsigned char u8; typedef signed char i8; typedef unsigned short u16; typedef unsigned u32; typedef float f32;
#define EXP __attribute__((visibility("default")))
extern u8 __heap_base;
EXP u8 *heap(void) { return &__heap_base; }
void *memset(void *d, int c, unsigned long n) { u8 *p = d; while (n--) *p++ = (u8)c; return d; }
void *memcpy(void *d, const void *s, unsigned long n) { u8 *p = d; const u8 *q = s; while (n--) *p++ = *q++; return d; }
static inline f32 h2f(u16 h) { union { u32 u; f32 f; } x; x.u = (u32)(h & 0x7fff) << 13; x.f *= 0x1p112f; x.u |= (u32)(h & 0x8000) << 16; return x.f; } // 倍率（f16）を表を引かずに戻す
static inline f32 sq(f32 x) { return __builtin_sqrtf(x); }
static f32 expf_(f32 x) { if (x < -87) return 0; if (x > 88) x = 88; f32 z = __builtin_floorf(x * 1.44269504f + 0.5f); x -= z * 0.693359375f; x -= z * -2.12194440e-4f; f32 y = 1.9875691500e-4f; y = y * x + 1.3981999507e-3f; y = y * x + 8.3334519073e-3f; y = y * x + 4.1665795894e-2f; y = y * x + 1.6666665459e-1f; y = y * x + 5.0000001201e-1f; y = y * x * x + x + 1; union { int i; f32 f; } u; u.i = ((int)z + 127) << 23; return y * u.f; }
static v128_t vexp(v128_t x) { x = wasm_f32x4_min(wasm_f32x4_max(x, wasm_f32x4_splat(-87)), wasm_f32x4_splat(88)); v128_t z = wasm_f32x4_floor(wasm_f32x4_add(wasm_f32x4_mul(x, wasm_f32x4_splat(1.44269504f)), wasm_f32x4_splat(.5f))); x = wasm_f32x4_sub(x, wasm_f32x4_mul(z, wasm_f32x4_splat(0.693359375f))); x = wasm_f32x4_add(x, wasm_f32x4_mul(z, wasm_f32x4_splat(2.12194440e-4f))); v128_t y = wasm_f32x4_splat(1.9875691500e-4f);
#define S(c) y = wasm_f32x4_add(wasm_f32x4_mul(y, x), wasm_f32x4_splat(c));
  S(1.3981999507e-3f) S(8.3334519073e-3f) S(4.1665795894e-2f) S(1.6666665459e-1f) S(5.0000001201e-1f) y = wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_mul(wasm_f32x4_mul(y, x), x), x), wasm_f32x4_splat(1)); return wasm_f32x4_mul(y, wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_trunc_sat_f32x4(z), wasm_i32x4_splat(127)), 23)); }
static inline f32 hsum(v128_t v) { return wasm_f32x4_extract_lane(v, 0) + wasm_f32x4_extract_lane(v, 1) + wasm_f32x4_extract_lane(v, 2) + wasm_f32x4_extract_lane(v, 3); }

// 入力を32個ずつ8ビットにする（ブロックごとに [倍率f32][i8×32][-8×合計×倍率 f32] = 40バイト）
static void quant(const f32 *x, int n, u8 *o) {
  for (int b = 0; b < n / 32; b++, x += 32, o += 40) {
    v128_t m = wasm_f32x4_splat(0); for (int i = 0; i < 32; i += 4) m = wasm_f32x4_pmax(m, wasm_f32x4_abs(wasm_v128_load(x + i)));
    f32 a = wasm_f32x4_extract_lane(m, 0); for (int k = 0; k < 4; k++) { f32 t = k == 0 ? a : k == 1 ? wasm_f32x4_extract_lane(m, 1) : k == 2 ? wasm_f32x4_extract_lane(m, 2) : wasm_f32x4_extract_lane(m, 3); if (t > a) a = t; }
    f32 d = a / 127.f; *(f32 *)o = d; v128_t id = wasm_f32x4_splat(d ? 1.f / d : 0); i8 *q = (i8 *)(o + 4);
    for (int i = 0; i < 32; i += 16) { v128_t v[4]; for (int k = 0; k < 4; k++) v[k] = wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(wasm_f32x4_mul(wasm_v128_load(x + i + k * 4), id))); wasm_v128_store(q + i, wasm_i8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(v[0], v[1]), wasm_i16x8_narrow_i32x4(v[2], v[3]))); }
    v128_t t = wasm_i16x8_add(wasm_i16x8_extadd_pairwise_i8x16(wasm_v128_load(q)), wasm_i16x8_extadd_pairwise_i8x16(wasm_v128_load(q + 16))); t = wasm_i32x4_extadd_pairwise_i16x8(t);
    *(f32 *)(o + 36) = -8.f * d * (wasm_i32x4_extract_lane(t, 0) + wasm_i32x4_extract_lane(t, 1) + wasm_i32x4_extract_lane(t, 2) + wasm_i32x4_extract_lane(t, 3));
  }
}
// Q4_0（18バイト／32個）。重みは0〜15のまま掛け、「8引く分」は入力側の合計で後から直す（緩和SIMDの決まりにも合う）
#ifdef __wasm_relaxed_simd__
#define PAIR(p, m) wasm_i16x8_relaxed_dot_i8x16_i7x16(wasm_v128_load(p), m)
#else
#define PAIR(p, m) wasm_i16x8_add(wasm_i16x8_extmul_low_i8x16(m, wasm_v128_load(p)), wasm_i16x8_extmul_high_i8x16(m, wasm_v128_load(p)))
#endif
#define ONE(S, T, p) S = wasm_f32x4_add(S, wasm_f32x4_mul(wasm_f32x4_convert_i32x4(wasm_i32x4_extadd_pairwise_i16x8(wasm_i16x8_add(PAIR(p + 4, a), PAIR(p + 20, c)))), wasm_f32x4_splat(d * *(const f32 *)(p)))); T += d * *(const f32 *)(p + 36);
static f32 dot4(const u8 *w, const u8 *x, int nb) {
  v128_t A = wasm_f32x4_splat(0); const v128_t lo4 = wasm_i8x16_splat(15); f32 ta = 0;
  for (int b = 0; b < nb; b++, w += 18, x += 40) { v128_t r = wasm_v128_load(w + 2), a = wasm_v128_and(r, lo4), c = wasm_u8x16_shr(r, 4); f32 d = h2f(*(const u16 *)w); ONE(A, ta, x) }
  return hsum(A) + ta;
}
static void dot4x4(const u8 *w, const u8 *x, int xb, int nb, f32 *o, int os) { // 4文字ぶんをまとめて：重みの展開が1回で済む
  v128_t A = wasm_f32x4_splat(0), B = A, C = A, D = A; const v128_t lo4 = wasm_i8x16_splat(15); const u8 *y = x + xb, *z = y + xb, *u = z + xb; f32 ta = 0, tb = 0, tc = 0, td = 0;
  for (int b = 0; b < nb; b++, w += 18, x += 40, y += 40, z += 40, u += 40) { v128_t r = wasm_v128_load(w + 2), a = wasm_v128_and(r, lo4), c = wasm_u8x16_shr(r, 4); f32 d = h2f(*(const u16 *)w); ONE(A, ta, x) ONE(B, tb, y) ONE(C, tc, z) ONE(D, td, u) }
  o[0] = hsum(A) + ta; o[os] = hsum(B) + tb; o[2 * os] = hsum(C) + tc; o[3 * os] = hsum(D) + td;
}
static f32 dot8(const u8 *w, const u8 *x, int nb) { // Q8_0（34バイト／32個）
  v128_t acc = wasm_f32x4_splat(0);
  for (int b = 0; b < nb; b++, w += 34, x += 40) {
    v128_t s = wasm_i32x4_splat(0); for (int k = 0; k < 32; k += 16) { v128_t a = wasm_v128_load(w + 2 + k), p = wasm_v128_load(x + 4 + k); s = wasm_i32x4_add(s, wasm_i32x4_add(wasm_i32x4_extadd_pairwise_i16x8(wasm_i16x8_extmul_low_i8x16(a, p)), wasm_i32x4_extadd_pairwise_i16x8(wasm_i16x8_extmul_high_i8x16(a, p)))); }
    acc = wasm_f32x4_add(acc, wasm_f32x4_mul(wasm_f32x4_convert_i32x4(s), wasm_f32x4_splat(h2f(*(const u16 *)w) * *(const f32 *)x)));
  }
  return hsum(acc);
}
enum { Q4 = 2, Q8 = 8 };
// out[t][r] = W[r]・x[t]。行を外側に回し、読んだ重みを全部の文字で使い回す
typedef struct { f32 *out; const u8 *w, *tmp; int type, rows, nb, rb, xb, nt, os; } Job; static Job J;
static void rows_(int r, int e) { for (; r < e; r++) { const u8 *wr = J.w + (long)r * J.rb; int t = 0; if (J.type == Q4) for (; t + 4 <= J.nt; t += 4) dot4x4(wr, J.tmp + (long)t * J.xb, J.xb, J.nb, J.out + (long)t * J.os + r, J.os); for (; t < J.nt; t++) J.out[(long)t * J.os + r] = J.type == Q4 ? dot4(wr, J.tmp + (long)t * J.xb, J.nb) : dot8(wr, J.tmp + (long)t * J.xb, J.nb); } }
#ifdef __wasm_atomics__
static int gen, next, busy, helpers, quit;
static void work(void) { int r; while ((r = __atomic_fetch_add(&next, 16, __ATOMIC_ACQ_REL)) < J.rows) rows_(r, r + 16 < J.rows ? r + 16 : J.rows); }
EXP void threads(int n) { helpers = n; }
EXP void stop(void) { __atomic_store_n(&quit, 1, __ATOMIC_SEQ_CST); __atomic_fetch_add(&gen, 1, __ATOMIC_SEQ_CST); __builtin_wasm_memory_atomic_notify(&gen, 64); }
EXP void helper(void) { int seen = 0; for (;;) { int g, spin = 0; while ((g = __atomic_load_n(&gen, __ATOMIC_ACQUIRE)) == seen) if (++spin > 4000) { __builtin_wasm_memory_atomic_wait32(&gen, seen, -1); spin = 0; } if (__atomic_load_n(&quit, __ATOMIC_ACQUIRE)) return; seen = g; work(); __atomic_fetch_sub(&busy, 1, __ATOMIC_ACQ_REL); } }
#endif
EXP void matmul(f32 *out, const u8 *w, int type, int rows, int cols, const f32 *x, int nt, u8 *tmp, int ostride) {
  int nb = cols / 32, xb = nb * 40; for (int t = 0; t < nt; t++) quant(x + (long)t * cols, cols, tmp + (long)t * xb);
  J = (Job){ out, w, tmp, type, rows, nb, nb * (type == Q4 ? 18 : 34), xb, nt, ostride };
#ifdef __wasm_atomics__
  if (helpers && (long)rows * cols * nt > 60000) { __atomic_store_n(&next, 0, __ATOMIC_RELEASE); __atomic_store_n(&busy, helpers, __ATOMIC_RELEASE); __atomic_fetch_add(&gen, 1, __ATOMIC_SEQ_CST); __builtin_wasm_memory_atomic_notify(&gen, 64); work(); while (__atomic_load_n(&busy, __ATOMIC_ACQUIRE)) {} return; }
#endif
  rows_(0, rows);
}
EXP void unpack(f32 *o, const u8 *w, int type, int n) { for (int b = 0; b < n / 32; b++, o += 32) { f32 d = h2f(*(const u16 *)w); if (type == Q4) { for (int i = 0; i < 16; i++) { o[i] = d * ((w[2 + i] & 15) - 8); o[i + 16] = d * ((w[2 + i] >> 4) - 8); } w += 18; } else { for (int i = 0; i < 32; i++) o[i] = d * ((const i8 *)w)[2 + i]; w += 34; } } }
EXP void rms(f32 *o, const f32 *x, const f32 *g, int n, f32 eps) { v128_t s = wasm_f32x4_splat(0); for (int i = 0; i < n; i += 4) { v128_t v = wasm_v128_load(x + i); s = wasm_f32x4_add(s, wasm_f32x4_mul(v, v)); } v128_t k = wasm_f32x4_splat(1.f / sq(hsum(s) / n + eps)); for (int i = 0; i < n; i += 4) wasm_v128_store(o + i, wasm_f32x4_mul(wasm_f32x4_mul(wasm_v128_load(x + i), k), wasm_v128_load(g + i))); }
static f32 fdot(const f32 *a, const f32 *b, int n) { v128_t s = wasm_f32x4_splat(0); for (int i = 0; i < n; i += 4) s = wasm_f32x4_add(s, wasm_f32x4_mul(wasm_v128_load(a + i), wasm_v128_load(b + i))); return hsum(s); }
static void rope(f32 *v, const f32 *cs, int hd, int half) { int h = hd / 2; for (int i = 0; i < h; i++) { int a = half ? i : 2 * i, b = half ? i + h : 2 * i + 1; f32 x = v[a], y = v[b], c = cs[2 * i], s = cs[2 * i + 1]; v[a] = x * c - y * s; v[b] = x * s + y * c; } }

typedef struct { u32 type, off; } T; // off は層の先頭からの位置（0xffffffff は無し）
typedef struct { int dim, ff, nh, nkv, hd, ctx, half; f32 eps; T an, q, k, v, o, qb, kb, vb, qn, kn, fn, gate, up, down; } Cfg;
// 1層ぶん。x[nt][dim] を書き換える。kv はこの層の K[ctx][nkv*hd], V[ctx][nkv*hd]。cs は位置ごとの cos/sin
EXP void layer(const Cfg *c, const u8 *L, f32 *x, int nt, int pos, f32 *kv, const f32 *cs, f32 *s) {
  int D = c->dim, hd = c->hd, NQ = c->nh * hd, NK = c->nkv * hd, rep = c->nh / c->nkv; f32 *K = kv, *V = kv + (long)c->ctx * NK, scale = 1.f / sq((f32)hd);
#define W(t) (L + c->t.off)
#define HAS(t) (c->t.off != 0xffffffffu)
  f32 *n = s, *q = n + (long)nt * D, *att = q + (long)nt * NQ, *a = att + (long)nt * NQ, *g = a, *u = g + (long)nt * c->ff; u8 *tmp = (u8 *)(u + (long)nt * c->ff + c->ctx + 8);
  for (int t = 0; t < nt; t++) rms(n + (long)t * D, x + (long)t * D, (const f32 *)W(an), D, c->eps);
  matmul(q, W(q), c->q.type, NQ, D, n, nt, tmp, NQ); matmul(K + (long)pos * NK, W(k), c->k.type, NK, D, n, nt, tmp, NK); matmul(V + (long)pos * NK, W(v), c->v.type, NK, D, n, nt, tmp, NK);
  for (int t = 0; t < nt; t++) {
    f32 *qt = q + (long)t * NQ, *kt = K + (long)(pos + t) * NK, *vt = V + (long)(pos + t) * NK; const f32 *r = cs + (long)(pos + t) * hd;
    if (HAS(qb)) { const f32 *b = (const f32 *)W(qb); for (int i = 0; i < NQ; i++) qt[i] += b[i]; } if (HAS(kb)) { const f32 *b = (const f32 *)W(kb); for (int i = 0; i < NK; i++) kt[i] += b[i]; } if (HAS(vb)) { const f32 *b = (const f32 *)W(vb); for (int i = 0; i < NK; i++) vt[i] += b[i]; }
    for (int h = 0; h < c->nh; h++) { if (HAS(qn)) rms(qt + h * hd, qt + h * hd, (const f32 *)W(qn), hd, c->eps); rope(qt + h * hd, r, hd, c->half); }
    for (int h = 0; h < c->nkv; h++) { if (HAS(kn)) rms(kt + h * hd, kt + h * hd, (const f32 *)W(kn), hd, c->eps); rope(kt + h * hd, r, hd, c->half); }
  }
  f32 *sc = u + (long)nt * c->ff; // 点数の置き場
  for (int t = 0; t < nt; t++) for (int h = 0; h < c->nh; h++) {
    int P = pos + t + 1, o = h / rep * hd; const f32 *qh = q + (long)t * NQ + h * hd; f32 *out = att + (long)t * NQ + h * hd, mx = -1e30f, sum = 0;
    for (int p = 0; p < P; p++) { sc[p] = fdot(qh, K + (long)p * NK + o, hd) * scale; if (sc[p] > mx) mx = sc[p]; }
    int p = 0; v128_t vs = wasm_f32x4_splat(0); for (; p + 4 <= P; p += 4) { v128_t e = vexp(wasm_f32x4_sub(wasm_v128_load(sc + p), wasm_f32x4_splat(mx))); wasm_v128_store(sc + p, e); vs = wasm_f32x4_add(vs, e); } sum = hsum(vs); for (; p < P; p++) { sc[p] = expf_(sc[p] - mx); sum += sc[p]; }
    for (int i = 0; i < hd; i++) out[i] = 0;
    for (p = 0; p < P; p++) { f32 w = sc[p] / sum; if (w < 1e-9f) continue; const f32 *vp = V + (long)p * NK + o; v128_t vw = wasm_f32x4_splat(w); for (int i = 0; i < hd; i += 4) wasm_v128_store(out + i, wasm_f32x4_add(wasm_v128_load(out + i), wasm_f32x4_mul(vw, wasm_v128_load(vp + i)))); }
  }
  matmul(n, W(o), c->o.type, D, NQ, att, nt, tmp, D); for (long i = 0; i < (long)nt * D; i++) x[i] += n[i];
  for (int t = 0; t < nt; t++) rms(n + (long)t * D, x + (long)t * D, (const f32 *)W(fn), D, c->eps);
  matmul(g, W(gate), c->gate.type, c->ff, D, n, nt, tmp, c->ff); matmul(u, W(up), c->up.type, c->ff, D, n, nt, tmp, c->ff);
  v128_t one = wasm_f32x4_splat(1); for (long i = 0; i < (long)nt * c->ff; i += 4) { v128_t v = wasm_v128_load(g + i); v = wasm_f32x4_div(v, wasm_f32x4_add(one, vexp(wasm_f32x4_neg(v)))); wasm_v128_store(u + i, wasm_f32x4_mul(v, wasm_v128_load(u + i))); }
  matmul(n, W(down), c->down.type, D, c->ff, u, nt, tmp, D); for (long i = 0; i < (long)nt * D; i++) x[i] += n[i];
}
// 出力の重みは大きいので、分けて読みながら続きの点数を出す
EXP void head(f32 *logits, const u8 *w, int type, int rows, int cols, const f32 *x, u8 *tmp, int first) { matmul(logits + first, w, type, rows, cols, x, 1, tmp, rows); }
