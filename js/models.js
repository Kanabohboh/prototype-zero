// モデルのカタログと、その端末に合う一番強いモデルの選び方。
// 使えるIDは vendor/model-list.json（WebLLMのprebuiltAppConfigから自動生成）に実在するものだけ。
// 並び（rank）は「日本語の会話でどれを先に試すか」のこのアプリでの優先順位で、公式の評価値ではない。
import { need, budget, sizeOf, gpuName, ctxFor } from './memory.js';
const CHAT = [ // [idの先頭, 表示名, rank, 約ダウンロードGB]
  ['Qwen3.5-9B', 'Qwen3.5 9B', 100, 5.1], ['Qwen3-8B', 'Qwen3 8B', 92, 4.6], ['Qwen3.5-4B', 'Qwen3.5 4B', 86, 2.4], ['Qwen3-4B', 'Qwen3 4B', 80, 2.3],
  ['Qwen3.5-2B', 'Qwen3.5 2B', 72, 1.1], ['Qwen2.5-3B-Instruct', 'Qwen2.5 3B', 68, 1.8], ['Qwen3-1.7B', 'Qwen3 1.7B', 62, 1.0],
  ['Qwen3.5-0.8B', 'Qwen3.5 0.8B', 52, 0.5], ['Qwen2.5-1.5B-Instruct', 'Qwen2.5 1.5B', 50, 0.9], ['Qwen3-0.6B', 'Qwen3 0.6B', 42, 0.35], ['Qwen2.5-0.5B-Instruct', 'Qwen2.5 0.5B', 32, 0.3], ['LFM2.5-350M', 'LFM2.5 350M', 20, 0.2],
];
const CODE = [['Qwen2.5-Coder-7B-Instruct', 'Qwen2.5 Coder 7B', 90, 4.3], ['Qwen2.5-Coder-3B-Instruct', 'Qwen2.5 Coder 3B', 70, 1.8], ['Qwen2.5-Coder-1.5B-Instruct', 'Qwen2.5 Coder 1.5B', 50, 0.9], ['Qwen2.5-Coder-0.5B-Instruct', 'Qwen2.5 Coder 0.5B', 30, 0.3]];
const MATH = [['Qwen2.5-Math-1.5B-Instruct', 'Qwen2.5 Math 1.5B', 50, 0.9]];
// 軽量エンジン（GPUを使わず、CPUで計算する道）のモデル。配布元と大きさは実在を確かめたものだけ。4bit（Q4_0）のGGUF
const HF = 'https://huggingface.co/';
const CPU = {
  chat: [
    { id: 'cpu-qwen2.5-0.5b', label: 'Qwen2.5 0.5B', rank: 32, gb: 0.28, mem: 350, ram: 0, ctx: 2048, tie: true, size: 428730208, url: HF + 'Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_0.gguf', note: '一番軽くて安定' },
    { id: 'cpu-qwen3-0.6b', label: 'Qwen3 0.6B', rank: 30, gb: 0.38, mem: 660, ram: 6, ctx: 1024, think: true, size: 382156480, url: HF + 'unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_0.gguf', note: '覚えていられる会話は短め' },
    { id: 'cpu-qwen2.5-1.5b', label: 'Qwen2.5 1.5B', rank: 50, gb: 0.82, mem: 950, ram: 6, ctx: 2048, tie: true, size: 1066227232, url: HF + 'Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_0.gguf', note: 'かしこいが、返事は約3倍遅い' },
  ],
  code: [{ id: 'cpu-qwen2.5-coder-0.5b', label: 'Qwen2.5 Coder 0.5B', rank: 30, gb: 0.28, mem: 350, ram: 0, ctx: 2048, tie: true, size: 428730240, url: HF + 'Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF/resolve/main/qwen2.5-coder-0.5b-instruct-q4_0.gguf', note: '' }],
  math: [],
};
// 自分で入れたモデル（GGUF）。一覧だけをここに持ち、中身は端末の保存領域に置く
export const mine = () => { try { return JSON.parse(localStorage.getItem('zero.mine')) || []; } catch { return []; } };
export function setMine(rows) { localStorage.setItem('zero.mine', JSON.stringify(rows)); if (cat) cat.cpu.chat = cpuRows('chat'); }
const cpuRows = role => [...(globalThis.__cpuModels || CPU)[role], ...(role === 'chat' ? mine() : [])].map(m => ({ ...m, role, cpu: true, vram: m.mem }));
export const rows = (c, role, engine) => engine === 'cpu' ? c.cpu[role] : c[role];
let cat;
export async function catalog(f16 = true, list, pc = false) { // pc：パソコンでは、公称値ではなく内訳から数えた「最低限これだけあれば動く量」を使う。スマホの上限は公称値に合わせて調べたものなので、そのまま
  if (!list && cat?.f16 === f16 && cat.pc === pc) return cat;
  const j = list || await (await fetch(new URL('../vendor/model-list.json', import.meta.url))).json(), by = new Map(j.models.map(m => [m.id, m]));
  const q = f16 ? 'q4f16_1-MLC' : 'q4f32_1-MLC';
  const pick = (rows, role) => rows.map(([p, label, rank, gb]) => { const m = by.get(`${p}-${q}`); return m && { id: m.id, label, rank, gb, list: m.vram, w: pc ? m.w : 0, kv: m.kv, tmp: m.tmp, get vram() { return pc && m.w ? need(this, 2048) : m.vram; }, role, think: /^Qwen3/.test(p) }; }).filter(Boolean);
  return cat = { pc, cpu: { chat: cpuRows('chat'), code: cpuRows('code'), math: [] }, f16, webllm: j.webllm, chat: pick(CHAT, 'chat'), code: pick(CODE, 'code'), math: pick(MATH, 'math') };
}
export const find = (c, id) => [...c.chat, ...c.code, ...c.math, ...c.cpu.chat, ...c.cpu.code].find(m => m.id === id);

const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
export const cpuOk = () => { try { return WebAssembly.validate(SIMD) && typeof indexedDB === 'object'; } catch { return false; } };
// 端末の力を見積もる。機種名では判定しない（UAもiPhoneの型番を教えてくれない）。
// Safariは搭載メモリをそのまま教えないが、WebGPUのmaxBufferSizeが搭載メモリに比例して増えるので、それを手がかりにする
// （4GBのiPhoneで715,827,880バイト＝4GBの1/6という実測報告がある）。外れた分は「落ちたら一段下・安定したら一段上」で合わせる。
export async function probe() {
  const nav = navigator, out = { gpu: false, f16: false, ram: 4, mobile: matchMedia('(pointer:coarse)').matches || /iPhone|Android/i.test(nav.userAgent), cores: nav.hardwareConcurrency || 2, from: '既定値', cpu: cpuOk(), iso: !!globalThis.crossOriginIsolated };
  try {
    const a = await nav.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!a) return { ...out, budget: 0 };
    out.gpu = true; out.f16 = a.features.has('shader-f16'); out.maxBuffer = a.limits.maxBufferSize; out.maxBinding = a.limits.maxStorageBufferBindingSize; out.vendor = a.info?.vendor || ''; out.arch = a.info?.architecture || '';
    const apple = /apple/i.test(out.vendor) || (/Safari/.test(nav.userAgent) && !/Chrome|Chromium/.test(nav.userAgent));
    if (nav.deviceMemory) { out.ram = nav.deviceMemory; out.from = 'deviceMemory'; if (nav.deviceMemory >= 8 && !out.mobile && out.maxBuffer >= 4294967292) out.ram = 16; }
    else if (apple) { out.ram = Math.max(3, Math.min(64, Math.round(out.maxBuffer * 6 / 2 ** 30))); out.from = 'maxBufferSize'; }
    else if (!out.mobile) { out.ram = 8; }
  } catch (e) { out.err = String(e?.message || e); }
  // パソコンの内蔵GPUは、メモリに載っても遅すぎて使えないことが多い。NVIDIAとApple以外は2B級から始め、速ければ上げる
  // NVIDIAでも、専用メモリの量は教えてもらえない。世代で見当をつける（古い世代は2〜4GBの品が多い。Quadro P1000は4GB）
  const v = out.vendor || '', a2 = out.arch || '', pcMB = /apple/i.test(v) ? out.ram * 1024 * 0.45 : /nvidia/i.test(v) ? (/ampere|lovelace|blackwell|rubin/i.test(a2) ? 5200 : /turing|volta/i.test(a2) ? 3900 : 2700) : Math.max(2400, out.ram * 1024 * 0.16);
  if (out.gpu && !out.mobile && !/apple/i.test(v)) { out.name = gpuName(); const s = sizeOf(out.name); if (s && (!/nvidia/i.test(v) || /nvidia|quadro|rtx|gtx/i.test(out.name))) out.vram = s; }
  out.budget = !out.gpu ? 0 : Math.round(out.mobile ? out.ram * 1024 * 0.275 : pcMB);
  return out;
}

/* ---- 落ちた記録と上限の学習（localStorage：タブが落ちても残るように同期で書く） ---- */
const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('zero.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('zero.' + k, JSON.stringify(v)); } catch {} }, del: k => { try { localStorage.removeItem('zero.' + k); } catch {} } };
export { ls };
// 起動から何が起きたかの記録（端末の中だけ。会話の中身は入れない）。落ちた時に、どこで止まったかを後から見るためのもの
export const log = t => { const a = ls.get('log', []); a.push([Date.now(), String(t).slice(0, 220)]); ls.set('log', a.slice(-90)); };
export const guard = {
  start(model, phase, ctx) { ls.set('guard', { id: model.id, vram: model.vram, cpu: !!model.cpu, phase, ctx, t: Date.now() }); },
  end() { ls.del('guard'); },
  // 前回の起動が「読み込み中」や「回答中」のまま途切れていたら、メモリ不足で落ちたとみなす
  check() {
    const g = ls.get('guard'); if (!g) return null; ls.del('guard'); if (g.hidden) { log(`前回は${g.phase}中に画面を離れて終了`); return null; }
    log(`前回は${g.id}の${g.phase}中に突然終了`); if (g.phase === 'over' || (!g.cpu && !g.vram)) return { id: g.id, action: 'over' }; return g.cpu ? cpuNote(g.id, g.phase) : note(g.id, g.vram, g.phase, g.ctx);
  },
};
// 落ちた・載らなかった記録。モデルは勝手に変えない。同じモデルのまま軽くできる余地（会話の記憶を短く）があれば ctx、無ければ full（どうするかは人が決める）
export function note(id, vram, phase, ctx) {
  const t = ls.get('tune', {}); t.up = 1; t.good = 0; t.gpuBad = (t.gpuBad || 0) + 1; log(`GPU ${id} ${phase} 失敗`);
  if (phase === 'gen' && ctx > 2048 && !t.smallCtx) { t.smallCtx = true; ls.set('tune', t); return { id, phase, action: 'ctx' }; }
  t.bad = { ...(t.bad || {}), [id]: Date.now() }; ls.set('tune', t); return { id, phase, action: 'full' };
}
// 軽量エンジンが落ちた時：同じモデルのまま「並列をやめる→文脈を短く→重みの半分は保存領域から読む」の順に軽くする。もう軽くできなければ full
export function cpuNote(id, phase) { const t = ls.get('tune', {}); if ((t.cpuLv || 0) < 3) { t.cpuLv = (t.cpuLv || 0) + 1; ls.set('tune', t); return { id, phase, action: 'cpu', lv: t.cpuLv }; } t.cpuBad = { ...(t.cpuBad || {}), [id]: 1 }; ls.set('tune', t); return { id, phase, action: 'full', lv: 3 }; }
export function cpuOpts(m, dev) {
  const lv = ls.get('tune', {}).cpuLv || 0, c = dev.cores || 2; // 速い芯は2つ、残りは省電力という作りが多いので、増やしすぎない
  return { kind: 'cpu', lv, threads: lv >= 1 ? 1 : c >= 6 ? 4 : c >= 4 ? 3 : c, ctx: lv >= 2 ? 1024 : m.ctx, pinMB: lv >= 3 ? m.gb * 480 : m.gb * 2000 + 500 };
}
if (typeof addEventListener === 'function' && typeof document !== 'undefined') { // 画面を離れている間にOSに片付けられたのは「落ちた」に数えない
  const mark = hidden => { const g = ls.get('guard'); if (g) ls.set('guard', { ...g, hidden }); }; addEventListener('pagehide', () => mark(true)); addEventListener('pageshow', () => mark(false)); document.addEventListener('visibilitychange', () => mark(document.hidden));
}
export function success(tps) { // 安定して速ければ、次の起動で一段上を候補にする
  const t = ls.get('tune', {}); t.good = tps >= 8 ? (t.good || 0) + 1 : Math.max(0, (t.good || 0) - 1); t.tps = tps; t.gpuOk = 1; t.gpuBad = 0;
  if (t.good >= 12 && (t.up || 1) < 1.6) { t.up = Math.round(((t.up || 1) + 0.15) * 100) / 100; t.good = 0; }
  ls.set('tune', t);
}
// 専用メモリの量が分かっている時は、そこから画面の分だけを引く。人が選んだ量（gpuMem）が優先
export const vramOf = dev => dev.mobile || !dev.gpu ? 0 : ls.get('gpuMem', {}).gb || dev.vram || 0;
export function limit(dev) { const g = vramOf(dev); return g ? budget(g, ls.get('gpuMem', {}).alone) : dev.budget * (ls.get('tune', {}).up || 1); }
export function recommend(rows, dev, margin = 1) { const lim = limit(dev), ok = rows.filter(m => m.vram * margin <= lim); return (ok.length ? ok : [...rows]).sort((a, b) => ok.length ? b.rank - a.rank : a.vram - b.vram)[0] || null; }
// どちらで動かすか。スマホのGPUは、対応と出ていても読み込みや回答の途中で落ちることがあるので、
// 「自動」ではCPUの軽量エンジンから始め、GPUで最後まで答えられた端末だけGPUを使う
export function engine(dev, prefs = {}) {
  const t = ls.get('tune', {}); if (!dev.gpu) return 'cpu'; if (dev.cpu === false) return 'gpu';
  if (prefs.engine === 'cpu') return 'cpu'; if (prefs.engine === 'gpu') return 'gpu';
  return dev.mobile ? (t.gpuOk ? 'gpu' : 'cpu') : 'gpu';
}
// 自動で選んだものがまだ端末に無くて、別の動くモデルが手元にあるなら、そちらを使う（勝手に大きいダウンロードを始めない）
// 見積もりより大きくても、この端末で実際に載って、落ちたことも遅すぎたことも無いものは使い続ける
const proven = m => downloaded().includes(m.id) && !ls.get('tune', {}).bad?.[m.id] && !ls.get('slow', {})[m.id];
const own = (auto, rows) => { const best = [...rows].filter(m => downloaded().includes(m.id)).sort((a, b) => b.rank - a.rank)[0]; return best && (!auto || best.rank > auto.rank || !downloaded().includes(auto.id)) ? best : auto; };
// 選んだモデルは、目安を超えていても、前に落ちていても、そのまま使う。落ちた事は画面で知らせて、どうするかは人が決める
export const fell = m => !!m && !!(m.cpu ? ls.get('tune', {}).cpuBad : ls.get('tune', {}).bad)?.[m.id];
const chosen = (rows, id) => rows.find(x => x.id === id) || null;
// 「自動」で一度決まって動いたモデルも、勝手に変えない。変わるのは、人が選び直した時と、端末から消した時だけ
export function stay(m) { if (!m?.role) return; const s = ls.get('stay', {}), k = (m.cpu ? 'cpu-' : 'gpu-') + m.role; if (s[k] !== m.id) ls.set('stay', { ...s, [k]: m.id }); }
export function unstay(role) { const s = ls.get('stay', {}); delete s['cpu-' + role]; delete s['gpu-' + role]; ls.set('stay', s); }
const kept = (rows, k) => { const m = chosen(rows, ls.get('stay', {})[k]); return m && downloaded().includes(m.id) ? m : null; };
export function retry(id) { const t = ls.get('tune', {}); if (t.bad) delete t.bad[id]; if (t.cpuBad) delete t.cpuBad[id]; delete t.smallCtx; delete t.cpuLv; t.gpuBad = 0; ls.set('tune', t); } // 選び直したら、まっさらな状態で試す
export function cpuAuto(c, dev) { const t = ls.get('tune', {}), room = dev.ram * 1024 * 0.11 * (t.cpuUp ? 1.6 : 1); return [...c.cpu.chat].filter(m => !m.mine && m.mem <= room).sort((a, b) => b.rank - a.rank)[0] || c.cpu.chat[0]; }
export function planCpu(c, dev, prefs = {}) {
  const ok = m => m && m.ram <= dev.ram, chat = chosen(c.cpu.chat, prefs.cpuChat) || kept(c.cpu.chat, 'cpu-chat') || own(cpuAuto(c, dev), c.cpu.chat.filter(m => ok(m) && !m.mine));
  return { engine: 'cpu', chat: dev.cpu === false ? null : chat, code: prefs.cpuCode === 'none' || dev.cpu === false ? null : c.cpu.code[0], math: null, ctx: cpuOpts(chat, dev).ctx };
}
// 余裕をもって動き続けたら、一段かしこいモデルを候補にする（知らせるだけで、選ぶのは人）。新しく候補ができた時だけ true
export function cpuGood(c, dev, tps, id) { const t = ls.get('tune', {}); if (t.cpuUp || t.cpuLv) return null; t.cpuN = tps >= 12 ? (t.cpuN || 0) + 1 : 0; const now = cpuAuto(c, dev); if (t.cpuN >= 4) t.cpuUp = 1; ls.set('tune', t); if (!t.cpuUp) return null; const next = cpuAuto(c, dev); return next.rank > now.rank && next.id !== id ? next : null; }
export function plan(c, dev, prefs = {}) {
  if (engine(dev, prefs) === 'cpu') return planCpu(c, dev, prefs);
  const lim = limit(dev), chat = chosen(c.chat, prefs.chat) || kept(c.chat, 'gpu-chat') || own(recommend(c.chat, dev), c.chat.filter(m => m.vram <= lim || (!dev.mobile && proven(m))));
  // コード用は余裕を多めに取る（コードは長く書かせるので）。iPhone 15級では0.5B、強い端末では自動で上がる
  const code = prefs.code === 'none' ? null : chosen(c.code, prefs.code) || kept(c.code, 'gpu-code') || recommend(c.code, dev, 1.25), keep = code && (code.vram <= lim || code.id === prefs.code || !!kept(c.code, 'gpu-code'));
  const math = prefs.math ? chosen(c.math, prefs.math) : null;
  if (!dev.mobile && c.pc && !ls.get('tune', {}).smallCtx) return { engine: 'gpu', chat, code: keep ? code : null, math, ctx: chat ? ctxFor(chat, lim, !!vramOf(dev)) : 4096 };
  const slack = chat ? lim / chat.vram : 1;
  return { engine: 'gpu', chat, code: keep ? code : null, math, ctx: ls.get('tune', {}).smallCtx ? 2048 : !dev.mobile || (slack >= 1.4 && ls.get('tune', {}).gpuOk) ? 4096 : 2048 };
}
export const downloaded = () => ls.get('have', []);
export const markDownloaded = (id, on = true) => ls.set('have', on ? [...new Set([...downloaded(), id])] : downloaded().filter(x => x !== id));
// 前の版の「落ちたので軽いモデルへ」の記録は、もう使わないので消す
{ const t = ls.get('tune', {}); if (t.v !== 4) { const { cap, bad, cpuBad, gpuBad, ...k } = t, pc = typeof matchMedia === 'function' && !matchMedia('(pointer:coarse)').matches; ls.set('tune', !t.v || t.v < 2 ? { v: 4 } : pc ? { v: 4, tps: t.tps, gpuOk: t.gpuOk } : { ...k, v: 4 }); } }
