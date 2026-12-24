// モデルの載せ替え係。用途（会話／コード／計算）で切り替える。メモリに載せるのは今使う1つだけ。
// ただし、GPUの専用メモリの量が分かっていて、両方載せても余る時だけ、前の頭脳も載せたままにして、切り替えの待ちをなくす。
import { WebLLMBrain } from './brain/webllm-brain.js';
import { OverBrain } from './brain/over-brain.js'; import * as M from './models.js'; import { learn, ctxFor, need } from './memory.js';
const cpuBrain = (m, dev) => { const o = M.cpuOpts(m, dev); return Object.assign(new OverBrain(m, { ...o, onStage: M.log }), { lv: o.lv }); };
export class Brains {
  constructor({ onState, make } = {}) { this.on = onState || (() => {}); this.make = make || ((m, ctx) => m.cpu ? cpuBrain(m, this.dev) : new WebLLMBrain(m, ctx)); this.cur = null; this.held = new Map(); this.role = null; this.plan = {}; this.busy = null; this.over = null; this.dev ??= {}; }
  configure(plan, cat, dev) { this.plan = plan; this.cat = cat; this.dev = dev; }
  has(role) { const m = this.plan[role]; return !!m && M.downloaded().includes(m.id); }
  state(s) { this.on({ ...s, model: this.cur?.label, role: this.role }); }
  async swap(model, role, onProgress, make, ctxTo) {
    if (this.cur?.id === model.id && this.cur.ready) { this.role = role; this.state({ s: 'ready' }); return this.cur; }
    const h = this.held.get(model.id); if (h?.ready && !h.dead) { this.cur = h; this.role = role; this.state({ s: 'ready' }); return h; }
    if (this.cur && !this.roomFor(model)) { this.state({ s: 'unload' }); await this.free(); } this.cur = null;
    const ctx = ctxTo ? ctxTo : !model.cpu && this.cat?.pc && role !== 'chat' && this.plan.ctx > 2048 ? ctxFor(model, M.limit(this.dev), !!M.vramOf(this.dev)) : this.plan.ctx || 2048, b = (make || this.make)(model, ctx), t0 = performance.now();
    this.on({ s: 'load', model: model.label, role, p: 0 }); M.guard.start(model, 'load', ctx); M.log(`読み込み開始 ${model.id} 文脈${b.ctx ?? ctx}${b.threads ? ` 並列${b.threads}` : ''}`);
    try { await b.load((p, text) => { this.on({ s: 'load', model: model.label, role, p, text }); onProgress?.(p, text); }); }
    catch (e) { M.guard.end(); M.log(`読み込み失敗 ${model.id}：${e.message}`); await b.unload().catch(() => {}); if (this.held.size) { M.log('載せたままの頭脳を下ろしました'); await this.free(); this.tight = true; } this.on({ s: 'none' }); throw e; }
    M.guard.end(); this.cur = b; this.held.set(model.id, b); this.role = role; b.role = role; b.loadSec = (performance.now() - t0) / 1000; if (model.role) { M.markDownloaded(model.id); M.stay(model); } M.log(`準備完了 ${model.id} ${b.loadSec.toFixed(1)}秒${b.info ? ` ${b.info.memMB}MB 並列${b.info.threads}${b.info.relaxed ? ' 緩和SIMD' : ''}` : ''}`); this.state({ s: 'ready' }); return b;
  }
  // 今載っているものを残したまま、もう1つ載せられるか
  roomFor(m) { if (this.tight || m.cpu || !m.w || !this.dev || !M.vramOf(this.dev)) return false; let sum = need(m, 4096); for (const b of this.held.values()) { if (!b.model?.w) return false; sum += need(b.model, b.ctx); } return sum <= M.limit(this.dev) * .95; }
  // 載せている頭脳を全部下ろして、メモリを空ける
  async free() { const all = new Set([...this.held.values(), this.cur].filter(Boolean)); this.held.clear(); this.cur = null; for (const b of all) await b.unload().catch(() => {}); }
  // 端末に置くだけ（メモリには載せない）。起動時だけ使う
  async fetch(role, onProgress) {
    const m = this.plan[role]; if (!m || M.downloaded().includes(m.id)) return; M.log(`ダウンロード開始 ${m.id}`); const b = this.make(m, this.plan.ctx || 2048); if (!b.fetch) return;
    try { await b.fetch(onProgress); M.markDownloaded(m.id); M.log(`ダウンロード済み ${m.id}`); } catch (e) { M.log(`ダウンロード失敗 ${m.id}：${e.message}`); throw Object.assign(e, { net: true }); }
  }
  // モデルを載せる。載らない時は、同じモデルのまま軽い使い方（会話の記憶を短く、並列を減らす）だけ試す。
  // それでもだめなら、別のモデルへは変えずに止まり、どうするかを人に聞く（on の stuck）
  // 開き直した直後の読み込みと、スマホからの質問が重なっても、2つ同時には載せない（後の方は待って、載ったものを使う）
  async start(role, onProgress) { const before = this.lock; let done; this.lock = new Promise(r => { done = r; }); await before; try { return await this.load(role, onProgress); } finally { done(); } }
  async load(role, onProgress) {
    const m = this.plan[role]; if (!m) throw new Error('この端末で動くモデルが見つかりませんでした'); let ctx = 0, light = false;
    for (;;) {
      try { const b = await this.swap(m, role, onProgress, undefined, ctx || undefined); if (ctx && role === 'chat') { this.plan.ctx = ctx; M.ls.set('tune', { ...M.ls.get('tune', {}), smallCtx: true }); } return { brain: b, light }; }
      catch (e) {
        const msg = String(e.message || e), net = /fetch|network|load failed|http|cache\.add|quota|exceed.*storage|空き容量|保存領域|通信/i.test(msg) && !/device|out of memory|buffer/i.test(msg);
        if (net) throw Object.assign(e, { net: !/空き容量|保存領域|quota/i.test(msg) }); let r = null;
        if (m.cpu) { r = M.cpuNote(m.id, 'load'); if (r.action === 'cpu') { light = true; M.log(`同じモデルを軽くしてやり直し 段階${r.lv}`); this.on({ s: 'down', model: m.label }); continue; } }
        else if (e.code !== 'nogpu') { if (!ctx && this.plan.ctx > 2048) { ctx = 2048; light = true; M.log(`会話の記憶を短くしてもう一度 ${m.id}`); this.on({ s: 'down', model: m.label }); continue; } M.note(m.id, m.vram, 'load'); }
        const err = Object.assign(new Error(e.code === 'nogpu' ? `GPUを使えなかったので、${m.label} を載せられませんでした` : `メモリが足りないようで、${m.label} を載せられませんでした`), { full: true, model: m, why: msg }); this.on({ s: 'none', stuck: { model: m, role, phase: 'load', nogpu: e.code === 'nogpu' } }); throw err;
      }
    }
  }
  // 会話中の切り替え。会話の途中では新しいダウンロードをしない（ダウンロードは起動時だけ）
  async forRole(role) {
    if (this.pc?.on) { // PCとつないでいる時は、PCが頭脳。見つからない時だけ、端末にモデルがあればそれで答える
      if (await this.pc.reach()) { const b = this.pc.brain(role); if (b) return b; if (!this.has('chat')) throw Object.assign(new Error('PCはつながっていますが、モデルがまだ入っていません。PCの画面で「ダウンロードして始める」を押してください。'), { pc: true }); }
      else if (!this.has('chat')) throw Object.assign(new Error('PCが見つかりません。PCの電源が入っていて、ゼロのページが開いたままか確かめてください。'), { pc: true });
    }
    if (this.over?.ready) return this.over; // オーバーモデル選択中は切り替えない
    const want = this.has(role) ? role : 'chat'; if (!this.has(want) && this.cur?.ready) return this.cur;
    if (!this.has(want)) return null;
    if (want !== 'chat' && this.cur?.id !== this.plan[want].id && !this.held.has(this.plan[want].id)) { // コード用が載らない時は、選んである会話用で答えて、そのことを知らせる
      try { return (await this.start(want)).brain; } catch (e) { if (!this.has('chat')) throw e; const l = this.plan[want].label; this.plan[want] = null; const b = (await this.start('chat')).brain; this.on({ s: 'ready', model: b.label, role: 'chat', noCode: l }); return b; }
    }
    return (await this.start(want)).brain;
  }
  async *run(brain, req) {
    if (brain.kind === 'pc') { M.log('PCへ依頼'); try { yield* brain.generate(req); M.log(`PCの回答おわり ${brain.stats?.n || 0}語 ${(brain.stats?.tps || 0).toFixed(1)}語/秒`); } catch (e) { M.log(`PCの回答でエラー：${e.message}`); throw e; } return; }
    M.guard.start({ id: brain.id, vram: brain.model?.vram || 0, cpu: brain.kind === 'cpu' }, brain.kind === 'over' ? 'over' : 'gen', brain.ctx); M.log(`回答開始 ${brain.id}`); let first = false;
    try { for await (const t of brain.generate(req)) { if (!first) { first = true; M.log('最初の文字が出た'); } yield t; } const z = brain.stats; if (brain.mem?.peak) learn(brain.model, brain.ctx, brain.mem.peak); if (z) M.log(`回答おわり ${z.n}語 ${(z.tps || 0).toFixed(1)}語/秒 出だし${(z.ttft || 0).toFixed(1)}秒 文脈${z.prompt ?? '?'}（新規${z.fresh ?? '?'}）`); if (brain.kind === 'cpu' && z?.n > 8) M.ls.set('cpuTps', { tps: z.tps, ttft: z.ttft, fresh: z.fresh, threads: brain.info?.threads }); if (brain.kind === 'phone' && z?.n > 8 && z.tps < 4 && !M.ls.get('slow', {})[brain.id]) { M.ls.set('slow', { ...M.ls.get('slow', {}), [brain.id]: 1 }); this.on({ s: 'ready', model: brain.label, role: this.role, slow: brain.label }); }
      if (brain.kind === 'cpu' && brain.role !== 'code' && z?.n > 8) { const up = M.cpuGood(this.cat, this.dev, z.tps, brain.id); if (up) this.on({ s: 'ready', model: brain.label, role: this.role, up: up.label }); } if (brain.kind === 'phone' && brain.stats?.n > 8) M.success(brain.stats.tps); }
    catch (e) {
      M.log(`回答中のエラー：${e.message}`); if (brain.kind === 'cpu' && brain.dead) { await brain.unload().catch(() => {}); if (this.cur === brain) this.cur = null; const r = M.cpuNote(brain.id, 'gen'); this.on({ s: 'none', ...(r.action === 'full' ? { stuck: { model: brain.model, role: brain.role, phase: 'gen' } } : {}) }); }
      // 生成中にGPUのメモリを失った時：モデルは変えない。会話の記憶を短くできるなら短くし、できなければ人に聞く
      if (brain.kind === 'phone' && /lost|Instance reference|mapAsync|out of memory|OutOfMemory|destroyed|disposed/i.test(e.message)) {
        const r = M.note(brain.id, brain.model?.vram || 0, 'gen', brain.ctx); brain.dead = true; this.tight = true; await this.free(); if (r.action === 'ctx') this.plan.ctx = 2048;
        this.on({ s: 'none', ...(r.action === 'full' ? { stuck: { model: brain.model, role: brain.role, phase: 'gen' } } : {}) }); throw new Error(r.action === 'ctx' ? 'メモリが足りなくなりました。モデルはそのままで、覚えておく会話を短くしました。もう一度送ってください' : `メモリが足りなくなりました。${brain.label} のまま変えていません。もう一度送るか、設定の「モデル」で選び直せます`);
      }
      throw e;
    } finally { M.guard.end(); }
  }
}
