// 文字列の正規化・索引用の語の切り出し・トークン数の見積もり
export const norm = s => String(s ?? '').normalize('NFKC').toLowerCase();
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const RUN = /[a-z0-9][a-z0-9_+#.\-]*|[\u3400-\u9fff々]+|[\u30a0-\u30ffー]+|[\u3040-\u309f]+/g;
const STOP = new Set('the a an of to in is and or for on with it this that be are as by at from です ます する した して こと もの これ それ あれ ため よう とき 場合 など 作って 教えて ください 下さい'.split(' '));

// 索引と検索で同じ切り方を使う：英数字は単語、漢字は2文字ずつ、カタカナは丸ごと＋2文字ずつ
export function terms(text) {
  const out = [];
  for (const m of norm(text).matchAll(RUN)) {
    let w = m[0];
    const c = w.charCodeAt(0);
    if (c < 128) {
      w = w.replace(/[.\-+]+$/, m0 => m0.startsWith('+') ? m0 : '');
      if (w.length > 1 && w.length < 40 && !STOP.has(w)) out.push(w);
      else if (/^[a-z]$/.test(w) && (w === 'c' || w === 'r')) out.push(w);
      if (/[_\-.]/.test(w)) for (const p of w.split(/[_\-.]+/)) if (p.length > 2 && !STOP.has(p)) out.push(p);
    } else if (c >= 0x3040 && c <= 0x309f) {
      if (w.length >= 3 && w.length <= 6 && !STOP.has(w)) out.push(w);
    } else {
      if (w.length === 1) out.push(w);
      if (w.length > 2 && w.length <= 14) out.push(w);
      for (let i = 0; i + 1 < w.length; i++) out.push(w.slice(i, i + 2));
    }
  }
  return out;
}
export const termSet = t => new Set(terms(t));

// Qwen系トークナイザー向けの控えめな見積もり（多めに数えて文脈あふれを防ぐ）
export function estTokens(s) {
  let ascii = 0, wide = 0;
  for (let i = 0; i < s.length; i++) s.charCodeAt(i) < 0x2000 ? ascii++ : wide++;
  return Math.ceil(ascii / 3.1 + wide * 0.95);
}
export function cutToTokens(s, max) {
  if (estTokens(s) <= max) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; estTokens(s.slice(0, mid)) <= max ? lo = mid : hi = mid - 1; }
  const cut = s.slice(0, lo), nl = cut.lastIndexOf('\n');
  return nl > lo * 0.6 ? cut.slice(0, nl) : cut;
}
export function hash32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

export async function gz(str) {
  if (typeof CompressionStream === 'undefined') return { t: str };
  const s = new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'));
  return { z: await new Response(s).arrayBuffer() };
}
export async function ungz(r) {
  if (r.t !== undefined) return r.t;
  return new Response(new Blob([r.z]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
export async function sha(str) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(d)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}
