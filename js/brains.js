// モデルの載せ替え係。メモリに載せるのは常に1つ。用途（会話／コード／計算）で切り替える。
import { WebLLMBrain } from './brain/webllm-brain.js';
import * as M from './models.js';
export class Brains {
  constructor({ onState, make } = {}) { this.on = onState || (() => {}); this.make = make || ((m, ctx) => new WebLLMBrain(m, ctx)); this.cur = null; this.role = null; this.plan = {}; this.busy = null; this.over = null; }
  configure(plan, cat, dev) { this.plan = plan; this.cat = cat; this.dev = dev; }
  has(role) { const m = this.plan[role]; return !!m && M.downloaded().includes(m.id); }
  state(s) { this.on({ ...s, model: this.cur?.label, role: this.role }); }
  async swap(model, role, onProgress, make) {
    if (this.cur?.id === model.id && this.cur.ready) { this.role = role; this.state({ s: 'ready' }); return this.cur; }
    if (this.cur) { this.state({ s: 'unload' }); await this.cur.unload(); this.cur = null; }
    const ctx = this.plan.ctx || 2048, b = (make || this.make)(model, ctx), t0 = performance.now();
    this.on({ s: 'load', model: model.label, role, p: 0 }); M.guard.start(model, 'load', ctx);
    try { await b.load((p, text) => { this.on({ s: 'load', model: model.label, role, p, text }); onProgress?.(p, text); }); }
    catch (e) { M.guard.end(); await b.unload().catch(() => {}); this.on({ s: 'none' }); throw e; }
    M.guard.end(); this.cur = b; this.role = role; b.role = role; b.loadSec = (performance.now() - t0) / 1000; if (model.role) M.markDownloaded(model.id); this.state({ s: 'ready' }); return b;
  }
  // 起動時の用意。載らなければ一段ずつ下げる。通信の失敗は「載らない」とは区別して下げない
  async start(role, onProgress) {
    let m = this.plan[role]; const tried = [];
    while (m) {
      try { const b = await this.swap(m, role, onProgress); this.plan[role] = m; return { brain: b, tried }; }
      catch (e) {
        const msg = String(e.message || e), net = /fetch|network|load failed|http|cache\.add|quota|exceed.*storage/i.test(msg) && !/device|memory|buffer/i.test(msg);
        tried.push({ m, msg }); if (net || e.code === 'nogpu') throw Object.assign(e, { net, tried });
        M.note(m.id, m.vram, 'load'); m = M.below(this.cat[role], m); this.on({ s: 'down', model: m?.label, why: msg });
      }
    }
    throw Object.assign(new Error('この端末で動くモデルが見つかりませんでした'), { tried });
  }
  // 会話中の切り替え。会話の途中では新しいダウンロードをしない（ダウンロードは起動時だけ）
  async forRole(role) {
    if (this.over?.ready) return this.over; // オーバーモデル選択中は切り替えない
    const want = this.has(role) ? role : 'chat'; if (!this.has(want) && this.cur?.ready) return this.cur;
    if (!this.has(want)) return null;
    try { return await this.swap(this.plan[want], want); }
    catch (e) { if (want !== 'chat') { M.note(this.plan[want].id, this.plan[want].vram, 'load'); this.plan[want] = null; return this.has('chat') ? this.swap(this.plan.chat, 'chat') : null; } throw e; }
  }
  async *run(brain, req) {
    M.guard.start({ id: brain.id, vram: brain.model?.vram || 0 }, brain.kind === 'phone' ? 'gen' : 'over', brain.ctx);
    try { yield* brain.generate(req); if (brain.kind === 'phone' && brain.stats?.n > 8) M.success(brain.stats.tps); }
    catch (e) {
      // 生成中にGPUのメモリを失った時：タブが落ちなくても「載りきらなかった」と同じ扱いにして、次の発言から一段下で続ける
      if (brain.kind === 'phone' && /lost|Instance reference|mapAsync|out of memory|OutOfMemory|destroyed|disposed/i.test(e.message)) {
        const r = M.note(brain.id, brain.model?.vram || 0, 'gen', brain.ctx); brain.dead = true; await brain.unload().catch(() => {}); if (this.cur === brain) this.cur = null; if (r.action === 'ctx') this.plan.ctx = 2048;
        else for (const role of ['chat', 'code']) if (this.plan[role]?.id === brain.id) { const have = M.downloaded(), rows = this.cat[role].filter(m => m.vram < brain.model.vram && have.includes(m.id)).sort((a, b) => b.rank - a.rank); this.plan[role] = rows[0] || (role === 'chat' ? this.plan.chat : null); }
        this.on({ s: 'none' }); throw new Error('端末のメモリが足りなくなりました。次の発言から、軽くして続けます');
      }
      throw e;
    } finally { M.guard.end(); }
  }
}
