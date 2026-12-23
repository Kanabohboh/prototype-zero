// バイト単位のBPE（Qwen / SmolLM2 のGGUFに入っている語彙をそのまま使う）
const B2U = (() => { const m = Array(256), ok = b => (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174; let n = 0; for (let b = 0; b < 256; b++) m[b] = String.fromCharCode(ok(b) ? b : 256 + n++); return m; })(), U2B = new Map(B2U.map((c, b) => [c, b]));
const PRE = { qwen2: /'(?:[sdmt]|ll|ve|re)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/giu, smollm: /'(?:[sdmt]|ll|ve|re)| ?\p{L}+| ?\p{N}| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu };
export class BPE {
  constructor({ tokens, types, merges, pre, eos }) {
    this.tokens = tokens; this.id = new Map(tokens.map((t, i) => [t, i])); this.rank = new Map(merges.map((m, i) => [m, i])); this.re = PRE[pre] || PRE.qwen2; this.nfc = pre === 'qwen2'; this.cache = new Map();
    this.special = new Map(); types?.forEach((t, i) => { if (t === 3 || t === 4) this.special.set(tokens[i], i); }); this.stops = new Set([eos, ...['<|im_end|>', '<|endoftext|>'].map(s => this.id.get(s))].filter(x => x !== undefined)); this.enc = new TextEncoder();
  }
  word(w) {
    const hit = this.cache.get(w); if (hit) return hit; let a = [...w];
    while (a.length > 1) { let best = Infinity, at = -1; for (let i = 0; i + 1 < a.length; i++) { const r = this.rank.get(a[i] + ' ' + a[i + 1]); if (r < best) { best = r; at = i; } } if (at < 0) break; const x = a[at], y = a[at + 1], o = []; for (let i = 0; i < a.length; i++) if (i + 1 < a.length && a[i] === x && a[i + 1] === y) { o.push(x + y); i++; } else o.push(a[i]); a = o; }
    const ids = a.flatMap(t => this.id.has(t) ? [this.id.get(t)] : [...t].map(c => this.id.get(c)).filter(v => v !== undefined)); if (this.cache.size < 20000) this.cache.set(w, ids); return ids;
  }
  encode(text) { const o = []; if (this.nfc) text = text.normalize('NFC'); for (const m of text.matchAll(this.re)) for (const i of this.word([...this.enc.encode(m[0])].map(b => B2U[b]).join(''))) o.push(i); return o; }
  // 会話の区切りはここだけで入れる。本文に同じ文字があっても、ただの文字として扱う
  chat(messages, noThink) { const S = this.id.get('<|im_start|>'), E = this.id.get('<|im_end|>'), nl = this.encode('\n'), o = []; for (const m of messages) o.push(S, ...this.encode(m.role + '\n' + m.content), E, ...nl); o.push(S, ...this.encode('assistant\n')); if (noThink) { const a = this.id.get('<think>'), b = this.id.get('</think>'); if (a !== undefined) o.push(a, ...this.encode('\n\n'), b, ...this.encode('\n\n')); } return o; }
  bytes(id) { if (this.special.has(this.tokens[id])) return new Uint8Array(0); return Uint8Array.from([...this.tokens[id]].map(c => U2B.get(c) ?? 63)); }
}
