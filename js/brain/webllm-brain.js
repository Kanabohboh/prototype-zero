import { Brain } from './brain.js';
export class WebLLMBrain extends Brain {
  constructor(model, ctx, opt = {}) { super({ id: model.id, label: model.label, kind: 'phone', ctx }); this.model = model; this.opt = opt; this.seq = 0; this.wait = new Map(); }
  async load(onProgress) {
    try { await this.open(onProgress, new Worker(new URL('./webllm-worker.js', import.meta.url), { type: 'module' })); }
    catch (e) { // ワーカーの中だけWebGPUが無い時は、ページ側で動かす
      if (e.code !== 'nogpu' || !navigator.gpu) throw e; this.w.terminate(); const c = new MessageChannel(); (await import('./webllm-worker.js')).serve(c.port1); c.port2.terminate = () => { c.port1.close(); c.port2.close(); }; await this.open(onProgress, c.port2);
    }
  }
  open(onProgress, w) {
    return new Promise((ok, ng) => {
      this.w = w;
      this.fail = e => { this.dead = true; ng(e); for (const q of this.wait.values()) q.push({ ev: 'error', message: e.message }); };
      w.onerror = e => { e.preventDefault?.(); this.fail(new Error(e.message || 'モデルのワーカーが止まりました')); };
      w.onmessage = ({ data: m }) => {
        if (m.ev === 'progress') onProgress?.(m.p, m.text);
        else if (m.ev === 'ready') { this.ready = true; ok(); }
        else if (m.ev === 'error' && !this.ready) ng(Object.assign(new Error(m.message), { code: m.code }));
        else if (m.ev === 'unloaded') this.onUnloaded?.();
        else this.wait.get(m.id)?.push(m);
      };
      w.postMessage({ op: 'load', model: this.model.id, ctx: this.ctx, appConfig: this.opt.appConfig });
    });
  }
  async *generate({ messages, max = 512, temperature, schema, signal }) {
    const id = ++this.seq, q = []; let wake; this.wait.set(id, { push: m => { q.push(m); wake?.(); } });
    const stop = () => this.w.postMessage({ op: 'stop' }); signal?.addEventListener('abort', stop);
    this.w.postMessage({ op: 'gen', id, messages, max, temperature, schema, noThink: this.model.think });
    try {
      for (;;) {
        while (q.length) { const m = q.shift(); if (m.ev === 'tok') yield m.t; else if (m.ev === 'done') { this.stats = m; return; } else if (m.ev === 'error') throw new Error(m.message); }
        await new Promise(r => { wake = r; });
      }
    } finally { this.wait.delete(id); signal?.removeEventListener('abort', stop); }
  }
  async unload() {
    if (!this.w) return;
    if (this.ready && !this.dead) await Promise.race([new Promise(r => { this.onUnloaded = r; this.w.postMessage({ op: 'unload' }); }), new Promise(r => setTimeout(r, 1500))]);
    this.w.terminate(); this.w = null; this.ready = false;
    await new Promise(r => setTimeout(r, 250)); // GPU側の解放を待ってから次を載せる
  }
}
