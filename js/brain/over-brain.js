import { Brain } from './brain.js';
// CPUで動かす頭脳。kind 'cpu'＝軽量エンジン（重みを全部メモリに置く）／'over'＝オーバーモデル（保存領域から1層ずつ読む）
export class OverBrain extends Brain {
  constructor(model, { ctx = 1536, pinMB = 0, onLayer, kind = 'over', threads = 1, onStage } = {}) { super({ id: model.id, label: model.label, kind, ctx }); Object.assign(this, { model, pinMB, onLayer, threads, onStage, seq: 0 }); }
  spec() { const { id, url, size, tie, file } = this.model; return { id, url, size, tie, file }; }
  open(first, done, onProgress) {
    return new Promise((ok, ng) => {
      const w = this.w = new Worker(new URL('../over/over-worker.js', import.meta.url), { type: 'module' }); w.onerror = e => { e.preventDefault?.(); const x = new Error(e.message || '計算の作業が止まりました'); this.dead = true; ng(x); this.sink?.({ ev: 'error', message: x.message }); };
      w.onmessage = ({ data: m }) => { if (m.ev === 'progress') onProgress?.(m.p, m.text); else if (m.ev === 'stage') this.onStage?.(m.t); else if (m.ev === done) ok(m); else if (m.ev === 'layer') this.onLayer?.(m); else if (m.ev === 'unloaded') this.onUnloaded?.(); else if (m.ev === 'warmed') this.onWarmed?.(m); else if (m.ev === 'error' && !this.ready) ng(new Error(m.message)); else this.sink?.(m); };
      w.postMessage(first);
    });
  }
  async load(onProgress) { this.info = await this.open({ op: 'load', mode: this.kind, model: this.spec(), ctx: this.ctx, pinMB: this.pinMB, threads: this.threads }, 'ready', onProgress); this.ready = true; }
  async fetch(onProgress) { try { return await this.open({ op: 'fetch', model: this.spec() }, 'fetched', onProgress); } finally { this.w?.terminate(); this.w = null; } } // 端末に置くだけで、メモリには載せない
  warm(messages) { if (this.ready && !this.sink) this.w.postMessage({ op: 'warm', messages, noThink: this.model.think }); }
  async *generate({ messages, max = 256, temperature, signal, onRead }) {
    const id = ++this.seq, q = []; let wake; const sink = this.sink = m => { if (m.id !== undefined && m.id !== id) return; q.push(m); wake?.(); }; const stop = () => this.w?.postMessage({ op: 'stop', id }); signal?.addEventListener('abort', stop); let over = false;
    this.w.postMessage({ op: 'gen', id, req: { messages, max, temperature, noThink: this.model.think } });
    try { for (;;) { while (q.length) { const m = q.shift(); if (m.ev === 'tok') yield m.t; else if (m.ev === 'read') onRead?.(m.p); else if (m.ev === 'done') { over = true; this.stats = m; return; } else if (m.ev === 'error') { over = true; throw new Error(m.message); } } await new Promise(r => { wake = r; }); } } finally { if (!over) stop(); if (this.sink === sink) this.sink = null; signal?.removeEventListener('abort', stop); }
  }
  async unload() { if (!this.w) return; if (!this.dead) await Promise.race([new Promise(r => { this.onUnloaded = r; this.w.postMessage({ op: 'close' }); }), new Promise(r => setTimeout(r, 1500))]); this.w.terminate(); this.w = null; this.ready = false; }
}
