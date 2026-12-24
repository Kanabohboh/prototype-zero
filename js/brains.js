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
  async swap(model, role, onProgress, make) {
    if (this.cur?.id === model.id && this.cur.ready) { this.role = role; this.state({ s: 'ready' }); return this.cur; }
    const h = this.held.get(model.id); if (h?.ready && !h.dead) { this.cur = h; this.role = role; this.state({ s: 'ready' }); return h; }
    if (this.cur && !this.roomFor(model)) { this.state({ s: 'unload' }); await this.free(); } this.cur = null;
    const ctx = !model.cpu && this.cat?.pc && role !== 'chat' && this.plan.ctx > 2048 ? ctxFor(model, M.limit(this.dev), !!M.vramOf(this.dev)) : this.plan.ctx || 2048, b = (make || this.make)(model, ctx), t0 = performance.now();
    this.on({ s: 'load', model: model.label, role, p: 0 }); M.guard.start(model, 'load', ctx); M.log(`読み込み開始 ${model.id} 文脈${b.ctx ?? ctx}${b.threads ? ` 並列${b.threads}` : ''}`);
    try { await b.load((p, text) => { this.on({ s: 'load', model: model.label, role, p, text }); onProgress?.(p, text); }); }
    catch (e) { M.guard.end(); M.log(`読み込み失敗 ${model.id}：${e.message}`); await b.unload().catch(() => {}); if (this.held.size) { M.log('載せたままの頭脳を下ろしました'); await this.free(); this.tight = true; } this.on({ s: 'none' }); throw e; }
    M.guard.end(); this.cur = b; this.held.set(model.id, b); this.role = role; b.role = role; b.loadSec = (performance.now() - t0) / 1000; if (model.role) M.markDownloaded(model.id); M.log(`準備完了 ${model.id} ${b.loadSec.toFixed(1)}秒${b.info ? ` ${b.info.memMB}MB 並列${b.info.threads}${b.info.relaxed ? ' 緩和SIMD' : ''}` : ''}`); this.state({ s: 'ready' }); return b;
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
  // 起動時の用意。載らなければ一段ずつ下げ、GPUで動くものが無ければ軽量エンジンへ移る。通信の失敗は「載らない」とは区別して下げない
  async start(role, onProgress) {
    let m = this.plan[role], short = false; const tried = [];
    while (m) {
      try { const b = await this.swap(m, role, onProgress); this.plan[role] = m; if (short) M.ls.set('tune', { ...M.ls.get('tune', {}), smallCtx: true }); return { brain: b, tried }; }
      catch (e) {
        const msg = String(e.message || e), net = /fetch|network|load failed|http|cache\.add|quota|exceed.*storage|空き容量|保存領域|通信/i.test(msg) && !/device|out of memory|buffer/i.test(msg);
        if (!net && !m.cpu && e.code !== 'nogpu' && !this.dev.mobile && this.plan.ctx > 2048) { this.plan.ctx = 2048; short = true; M.log(`文脈を短くしてもう一度 ${m.id}`); this.on({ s: 'down', model: m.label, why: msg }); continue; } // 下げる前に、同じモデルを軽い使い方で試す
        tried.push({ m, msg }); if (net) throw Object.assign(e, { net: !/空き容量|保存領域|quota/i.test(msg), tried });
        if (m.cpu) { const lv = M.cpuNote(m.id); if (tried.filter(t => t.m.cpu).length > 4) break; m = m.id === this.cat.cpu[role][0]?.id ? m : this.cat.cpu[role][0]; M.log(`軽くしてやり直し 段階${lv.lv}`); }
        else {
          if (e.code !== 'nogpu') M.note(m.id, m.vram, 'load'); m = e.code === 'nogpu' || tried.length >= (this.dev.mobile ? 2 : 4) ? null : M.below(this.cat[role], m);
          if (!m && this.dev.cpu) { const p = M.planCpu(this.cat, this.dev); if (role === 'chat') this.plan = p; m = p[role]; M.log('GPUをあきらめて軽量エンジンへ'); }
        }
        this.on({ s: 'down', model: m?.label, why: msg });
      }
    }
    throw Object.assign(new Error('この端末で動くモデルが見つかりませんでした'), { tried });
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
    try { return await this.swap(this.plan[want], want); }
    catch (e) { if (want !== 'chat') { if (!this.plan[want].cpu) M.note(this.plan[want].id, this.plan[want].vram, 'load'); this.plan[want] = null; return this.has('chat') ? this.swap(this.plan.chat, 'chat') : null; } throw e; }
  }
  async *run(brain, req) {
    if (brain.kind === 'pc') { M.log('PCへ依頼'); try { yield* brain.generate(req); M.log(`PCの回答おわり ${brain.stats?.n || 0}語 ${(brain.stats?.tps || 0).toFixed(1)}語/秒`); } catch (e) { M.log(`PCの回答でエラー：${e.message}`); throw e; } return; }
    M.guard.start({ id: brain.id, vram: brain.model?.vram || 0, cpu: brain.kind === 'cpu' }, brain.kind === 'over' ? 'over' : 'gen', brain.ctx); M.log(`回答開始 ${brain.id}`); let first = false;
    try { for await (const t of brain.generate(req)) { if (!first) { first = true; M.log('最初の文字が出た'); } yield t; } const z = brain.stats; if (brain.mem?.peak) learn(brain.model, brain.ctx, brain.mem.peak); if (z) M.log(`回答おわり ${z.n}語 ${(z.tps || 0).toFixed(1)}語/秒 出だし${(z.ttft || 0).toFixed(1)}秒 文脈${z.prompt ?? '?'}（新規${z.fresh ?? '?'}）`); if (brain.kind === 'cpu' && z?.n > 8) M.ls.set('cpuTps', { tps: z.tps, ttft: z.ttft, fresh: z.fresh, threads: brain.info?.threads }); if (brain.kind === 'phone' && z?.n > 8 && z.tps < 4 && !M.ls.get('slow', {})[brain.id]) { M.ls.set('slow', { ...M.ls.get('slow', {}), [brain.id]: 1 }); this.on({ s: 'ready', model: brain.label, role: this.role, slow: brain.label }); }
      if (brain.kind === 'cpu' && brain.role !== 'code' && z?.n > 8) { const up = M.cpuGood(this.cat, this.dev, z.tps, brain.id); if (up) this.on({ s: 'ready', model: brain.label, role: this.role, up: up.label }); } if (brain.kind === 'phone' && brain.stats?.n > 8) M.success(brain.stats.tps); }
    catch (e) {
      M.log(`回答中のエラー：${e.message}`); if (brain.kind === 'cpu' && brain.dead) { await brain.unload().catch(() => {}); if (this.cur === brain) this.cur = null; M.cpuNote(brain.id); this.on({ s: 'none' }); }
      // 生成中にGPUのメモリを失った時：タブが落ちなくても「載りきらなかった」と同じ扱いにして、次の発言から一段下で続ける
      if (brain.kind === 'phone' && /lost|Instance reference|mapAsync|out of memory|OutOfMemory|destroyed|disposed/i.test(e.message)) {
        const r = M.note(brain.id, brain.model?.vram || 0, 'gen', brain.ctx); brain.dead = true; this.tight = true; await this.free(); if (r.action === 'ctx') this.plan.ctx = 2048;
        else for (const role of ['chat', 'code']) if (this.plan[role]?.id === brain.id) { const have = M.downloaded(), rows = this.cat[role].filter(m => m.vram < brain.model.vram && have.includes(m.id)).sort((a, b) => b.rank - a.rank); this.plan[role] = rows[0] || (role === 'chat' ? this.plan.chat : null); }
        this.on({ s: 'none' }); throw new Error('端末のメモリが足りなくなりました。次の発言から、軽くして続けます');
      }
      throw e;
    } finally { M.guard.end(); }
  }
}
