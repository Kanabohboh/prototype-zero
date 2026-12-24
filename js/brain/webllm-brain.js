import { Brain } from './brain.js';
export class WebLLMBrain extends Brain {
  constructor(model, ctx, opt = {}) { super({ id: model.id, label: model.label, kind: 'phone', ctx }); this.model = model; this.opt = opt; this.seq = 0; this.wait = new Map(); this.ends = new Map(); }
  async load(onProgress) {
    try { await this.open(onProgress, new Worker(new URL('./webllm-worker.js', import.meta.url), { type: 'module' })); }
    catch (e) { // ワーカーの中だけWebGPUが無い時は、ページ側で動かす
      if (e.code !== 'nogpu' || !navigator.gpu) throw e; this.w.terminate(); const c = new MessageChannel(); (await import('./webllm-worker.js')).serve(c.port1); c.port2.terminate = () => { c.port1.close(); c.port2.close(); }; await this.open(onProgress, c.port2);
    }
  }
  // 端末に置くだけ（GPUには載せない）。続けて2つ載せるとメモリの山が重なるため
  fetch(onProgress) {
    return new Promise((ok, ng) => { const w = new Worker(new URL('./webllm-worker.js', import.meta.url), { type: 'module' }), end = (f, v) => { w.terminate(); f(v); }; w.onerror = e => { e.preventDefault?.(); end(ng, new Error(e.message || 'ダウンロードが止まりました')); };
      w.onmessage = ({ data: m }) => m.ev === 'progress' ? onProgress?.(m.p, m.text) : m.ev === 'fetched' ? end(ok) : m.ev === 'error' ? end(ng, new Error(m.message)) : 0; w.postMessage({ op: 'fetch', model: this.model.id, appConfig: this.opt.appConfig }); });
  }
  open(onProgress, w) {
    return new Promise((ok, ng) => {
      this.w = w;
      this.fail = e => { this.dead = true; ng(e); for (const q of this.wait.values()) q.push({ ev: 'error', message: e.message }); };
      w.onerror = e => { e.preventDefault?.(); this.fail(new Error(e.message || 'モデルのワーカーが止まりました')); };
      w.onmessage = ({ data: m }) => {
        if (m.ev === 'progress') onProgress?.(m.p, m.text);
        else if (m.ev === 'ready') { this.ready = true; this.mem = m.mem; ok(); }
        else if (m.ev === 'error' && !this.ready) ng(Object.assign(new Error(m.message), { code: m.code }));
        else if (m.ev === 'unloaded') this.onUnloaded?.();
        else { this.wait.get(m.id)?.push(m); if (m.ev !== 'tok') { this.ends.get(m.id)?.(); this.ends.delete(m.id); } }
      };
      w.postMessage({ op: 'load', model: this.model.id, ctx: this.ctx, appConfig: this.opt.appConfig });
    });
  }
  async *generate({ messages, max = 512, temperature, schema, signal, think }) {
    const id = ++this.seq, q = []; let wake; this.wait.set(id, { push: m => { q.push(m); wake?.(); } });
    const stop = () => this.w.postMessage({ op: 'stop' }); signal?.addEventListener('abort', stop);
    if (this.prev) await Promise.race([this.prev, new Promise(r => setTimeout(r, 8000))]); this.prev = new Promise(r => this.ends.set(id, r)); // 途中で止めた前の回答が、本当に終わってから次を頼む
    this.w.postMessage({ op: 'gen', id, messages, max, temperature, schema, noThink: this.model.think && !think });
    try {
      for (;;) {
        while (q.length) { const m = q.shift(); if (m.ev === 'tok') yield m.t; else if (m.ev === 'done') { this.stats = m; if (m.mem) this.mem = m.mem; return; } else if (m.ev === 'error') throw new Error(m.message); }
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
