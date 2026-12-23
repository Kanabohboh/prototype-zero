// モデルのカタログと、その端末に合う一番強いモデルの選び方。
// 使えるIDは vendor/model-list.json（WebLLMのprebuiltAppConfigから自動生成）に実在するものだけ。
// 並び（rank）は「日本語の会話でどれを先に試すか」のこのアプリでの優先順位で、公式の評価値ではない。
const CHAT = [ // [idの先頭, 表示名, rank, 約ダウンロードGB]
  ['Qwen3.5-9B', 'Qwen3.5 9B', 100, 5.1], ['Qwen3-8B', 'Qwen3 8B', 92, 4.6], ['Qwen3.5-4B', 'Qwen3.5 4B', 86, 2.4], ['Qwen3-4B', 'Qwen3 4B', 80, 2.3],
  ['Qwen3.5-2B', 'Qwen3.5 2B', 72, 1.1], ['Qwen2.5-3B-Instruct', 'Qwen2.5 3B', 68, 1.8], ['Qwen3-1.7B', 'Qwen3 1.7B', 62, 1.0],
  ['Qwen3.5-0.8B', 'Qwen3.5 0.8B', 52, 0.5], ['Qwen2.5-1.5B-Instruct', 'Qwen2.5 1.5B', 50, 0.9], ['Qwen3-0.6B', 'Qwen3 0.6B', 42, 0.35], ['Qwen2.5-0.5B-Instruct', 'Qwen2.5 0.5B', 32, 0.3], ['LFM2.5-350M', 'LFM2.5 350M', 20, 0.2],
];
const CODE = [['Qwen2.5-Coder-7B-Instruct', 'Qwen2.5 Coder 7B', 90, 4.3], ['Qwen2.5-Coder-3B-Instruct', 'Qwen2.5 Coder 3B', 70, 1.8], ['Qwen2.5-Coder-1.5B-Instruct', 'Qwen2.5 Coder 1.5B', 50, 0.9], ['Qwen2.5-Coder-0.5B-Instruct', 'Qwen2.5 Coder 0.5B', 30, 0.3]];
const MATH = [['Qwen2.5-Math-1.5B-Instruct', 'Qwen2.5 Math 1.5B', 50, 0.9]];
let cat;
export async function catalog(f16 = true, list) {
  if (!list && cat?.f16 === f16) return cat;
  const j = list || await (await fetch(new URL('../vendor/model-list.json', import.meta.url))).json(), by = new Map(j.models.map(m => [m.id, m]));
  const q = f16 ? 'q4f16_1-MLC' : 'q4f32_1-MLC';
  const pick = (rows, role) => rows.map(([p, label, rank, gb]) => { const m = by.get(`${p}-${q}`); return m && { id: m.id, label, rank, gb, vram: m.vram, role, think: /^Qwen3/.test(p) }; }).filter(Boolean);
  return cat = { f16, webllm: j.webllm, chat: pick(CHAT, 'chat'), code: pick(CODE, 'code'), math: pick(MATH, 'math') };
}
export const find = (c, id) => [...c.chat, ...c.code, ...c.math].find(m => m.id === id);

// 端末の力を見積もる。機種名では判定しない（UAもiPhoneの型番を教えてくれない）。
// Safariは搭載メモリをそのまま教えないが、WebGPUのmaxBufferSizeが搭載メモリに比例して増えるので、それを手がかりにする
// （4GBのiPhoneで715,827,880バイト＝4GBの1/6という実測報告がある）。外れた分は「落ちたら一段下・安定したら一段上」で合わせる。
export async function probe() {
  const nav = navigator, out = { gpu: false, f16: false, ram: 4, mobile: matchMedia('(pointer:coarse)').matches || /iPhone|Android/i.test(nav.userAgent), cores: nav.hardwareConcurrency || 2, from: '既定値' };
  try {
    const a = await nav.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!a) return { ...out, budget: 0 };
    out.gpu = true; out.f16 = a.features.has('shader-f16'); out.maxBuffer = a.limits.maxBufferSize; out.maxBinding = a.limits.maxStorageBufferBindingSize; out.vendor = a.info?.vendor || ''; out.arch = a.info?.architecture || '';
    const apple = /apple/i.test(out.vendor) || (/Safari/.test(nav.userAgent) && !/Chrome|Chromium/.test(nav.userAgent));
    if (nav.deviceMemory) { out.ram = nav.deviceMemory; out.from = 'deviceMemory'; if (nav.deviceMemory >= 8 && !out.mobile && out.maxBuffer >= 4294967292) out.ram = 16; }
    else if (apple) { out.ram = Math.max(3, Math.min(64, Math.round(out.maxBuffer * 6 / 2 ** 30))); out.from = 'maxBufferSize'; }
    else if (!out.mobile) { out.ram = 8; }
  } catch (e) { out.err = String(e?.message || e); }
  out.budget = out.gpu ? Math.round(out.ram * 1024 * (out.mobile ? 0.275 : 0.45)) : 0;
  return out;
}

/* ---- 落ちた記録と上限の学習（localStorage：タブが落ちても残るように同期で書く） ---- */
const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('zero.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('zero.' + k, JSON.stringify(v)); } catch {} }, del: k => { try { localStorage.removeItem('zero.' + k); } catch {} } };
export { ls };
export const guard = {
  start(model, phase, ctx) { ls.set('guard', { id: model.id, vram: model.vram, phase, ctx, t: Date.now() }); },
  end() { ls.del('guard'); },
  // 前回の起動が「読み込み中」や「回答中」のまま途切れていたら、メモリ不足で落ちたとみなす
  check() {
    const g = ls.get('guard'); if (!g) return null; ls.del('guard'); if (g.hidden) return null;
    return note(g.id, g.vram, g.phase, g.ctx);
  },
};
export function note(id, vram, phase, ctx) {
  const t = ls.get('tune', {}); t.up = 1; t.good = 0;
  if (phase === 'gen' && ctx > 2048 && !t.smallCtx) { t.smallCtx = true; ls.set('tune', t); return { id, action: 'ctx' }; }
  t.cap = Math.min(t.cap ?? Infinity, vram - 1); t.bad = { ...(t.bad || {}), [id]: Date.now() }; ls.set('tune', t); return { id, action: 'down' };
}
if (typeof addEventListener === 'function' && typeof document !== 'undefined') addEventListener('pagehide', () => { const g = ls.get('guard'); if (g) ls.set('guard', { ...g, hidden: true }); });
export function success(tps) { // 安定して速ければ、次の起動で一段上を候補にする
  const t = ls.get('tune', {}); t.good = tps >= 8 ? (t.good || 0) + 1 : Math.max(0, (t.good || 0) - 1); t.tps = tps;
  if (t.good >= 12 && (t.up || 1) < 1.6 && !t.cap) { t.up = Math.round(((t.up || 1) + 0.15) * 100) / 100; t.good = 0; }
  ls.set('tune', t);
}
export function limit(dev) { const t = ls.get('tune', {}); return Math.min(dev.budget * (t.up || 1), t.cap ?? Infinity); }
export function recommend(rows, dev, margin = 1) { const lim = limit(dev), ok = rows.filter(m => m.vram * margin <= lim); return (ok.length ? ok : rows.filter(m => m.vram <= (ls.get('tune', {}).cap ?? Infinity))).sort((a, b) => ok.length ? b.rank - a.rank : a.vram - b.vram)[0] || null; }
export function below(rows, m) { return rows.filter(x => x.vram < m.vram).sort((a, b) => b.rank - a.rank)[0] || null; }
export function plan(c, dev, prefs = {}) {
  const lim = limit(dev), chat = c.chat.find(m => m.id === prefs.chat) || recommend(c.chat, dev);
  // コード用は余裕を多めに取る（コードは長く書かせるので）。iPhone 15級では0.5B、強い端末では自動で上がる
  const code = prefs.code === 'none' ? null : c.code.find(m => m.id === prefs.code) || recommend(c.code, dev, 1.25);
  const math = prefs.math ? c.math.find(m => m.id === prefs.math && m.vram <= lim) || null : null;
  const slack = chat ? lim / chat.vram : 1;
  return { chat, code: code && code.vram <= lim ? code : null, math, ctx: ls.get('tune', {}).smallCtx ? 2048 : slack >= 1.02 || !dev.mobile ? 4096 : 2048 };
}
export const downloaded = () => ls.get('have', []);
export const markDownloaded = (id, on = true) => ls.set('have', on ? [...new Set([...downloaded(), id])] : downloaded().filter(x => x !== id));
