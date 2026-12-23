import { Brain } from './brain.js';
export class OverBrain extends Brain {
  constructor(model, { ctx = 1536, pinMB = 0, onLayer } = {}) { super({ id: model.id, label: model.label, kind: 'over', ctx }); this.model = model; this.pinMB = pinMB; this.onLayer = onLayer; this.seq = 0; }
  load(onProgress) {
    return new Promise((ok, ng) => {
      const w = this.w = new Worker(new URL('../over/over-worker.js', import.meta.url), { type: 'module' }); w.onerror = e => { e.preventDefault?.(); const x = new Error(e.message || 'オーバーモデルの作業が止まりました'); ng(x); this.sink?.({ ev: 'error', message: x.message }); };
      w.onmessage = ({ data: m }) => { if (m.ev === 'progress') onProgress?.(m.p, m.text); else if (m.ev === 'ready') { this.ready = true; this.info = m; ok(); } else if (m.ev === 'layer') this.onLayer?.(m); else if (m.ev === 'unloaded') this.onUnloaded?.(); else if (m.ev === 'error' && !this.ready) ng(new Error(m.message)); else this.sink?.(m); };
      w.postMessage({ op: 'load', model: { id: this.model.id, url: this.model.url, size: this.model.size }, ctx: this.ctx, pinMB: this.pinMB });
    });
  }
  async *generate({ messages, max = 256, temperature, signal }) {
    const id = ++this.seq, q = []; let wake; this.sink = m => { if (m.id !== undefined && m.id !== id) return; q.push(m); wake?.(); }; const stop = () => this.w.postMessage({ op: 'stop' }); signal?.addEventListener('abort', stop);
    this.w.postMessage({ op: 'gen', id, req: { messages, max, temperature, noThink: this.model.think } });
    try { for (;;) { while (q.length) { const m = q.shift(); if (m.ev === 'tok') yield m.t; else if (m.ev === 'done') { this.stats = m; return; } else if (m.ev === 'error') throw new Error(m.message); } await new Promise(r => { wake = r; }); } } finally { this.sink = null; signal?.removeEventListener('abort', stop); }
  }
  async unload() { if (!this.w) return; await Promise.race([new Promise(r => { this.onUnloaded = r; this.w.postMessage({ op: 'close' }); }), new Promise(r => setTimeout(r, 1500))]); this.w.terminate(); this.w = null; this.ready = false; }
}
