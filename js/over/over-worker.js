// オーバーモデルの作業員。重みの置き場はOPFS（端末の保存領域）。同期読み取りはワーカーの中でだけ使える。
import { parse, plan, rowBytes, toFloats, toQ8, Short, F32 } from './gguf.js'; import { Engine } from './engine.js';
const post = m => self.postMessage(m); let eng, handle, stopped = false;
const mc = new MessageChannel(), waiters = []; mc.port1.onmessage = () => waiters.shift()?.(); const tick = () => new Promise(r => { waiters.push(r); mc.port2.postMessage(0); });
const dir = async id => (await (await navigator.storage.getDirectory()).getDirectoryHandle('zero-over', { create: true })).getDirectoryHandle(id, { create: true });
const readJson = async (d, n) => { try { return JSON.parse(await (await (await d.getFileHandle(n)).getFile()).text()); } catch { return null; } };
const writeJson = async (d, n, v) => { const h = await (await d.getFileHandle(n, { create: true })).createSyncAccessHandle(); try { const b = new TextEncoder().encode(JSON.stringify(v)); h.truncate(0); h.write(b, { at: 0 }); h.flush(); } finally { h.close(); } };
async function range(url, from, to) { for (let n = 0; ; n++) { try { const r = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` } }); if (r.status !== 206) throw Object.assign(new Error(`HTTP ${r.status}（分けて受け取れません）`), { hard: r.status < 500 }); return r; } catch (e) { if (e.hard || n >= 4 || stopped) throw e; await new Promise(r => setTimeout(r, 800 * 2 ** n)); } } }
async function download({ id, url, size }) {
  const d = await dir(id); let meta = await readJson(d, 'meta.json');
  if (!meta) { let n = Math.min(size, 24e6); for (;;) { const buf = await (await range(url, 0, n)).arrayBuffer(); try { meta = { ...plan(parse(buf)), done: 0, url }; break; } catch (e) { if (!(e instanceof Short) || n >= size) throw e; n = Math.min(size, n * 2); } } await writeJson(d, 'meta.json', meta); }
  let done = (await readJson(d, 'done.json'))?.n || 0; if (done >= meta.jobs.length) return meta;
  const h = await (await d.getFileHandle('w.bin', { create: true })).createSyncAccessHandle(); let got = meta.jobs.slice(0, done).reduce((s, j) => s + j.size, 0); const all = meta.jobs.reduce((s, j) => s + j.size, 0); let last = 0;
  try {
    for (; done < meta.jobs.length; done++) {
      const j = meta.jobs[done], rb = rowBytes(j.type, j.cols), src = rb * j.rows, same = j.to === j.type, unit = same ? 1 : rb; let have = 0, rest = new Uint8Array(0), fails = 0;
      while (have < src) { // 途中で切れたら、受け取れた所から続ける
        try { const rd = (await range(url, j.off + have, j.off + src)).body.getReader(); rest = new Uint8Array(0);
          for (;;) { const { done: end, value } = await rd.read(); if (end) break; if (stopped) { rd.cancel(); throw Object.assign(new Error('中止しました'), { hard: true }); } let b = value; if (!same) { b = new Uint8Array(rest.length + value.length); b.set(rest); b.set(value, rest.length); const k = Math.floor(b.length / unit) * unit; rest = b.slice(k); b = b.subarray(0, k); if (!k) continue; }
            const w = same ? b : j.to === F32 ? new Uint8Array(toFloats(b.slice(), j.type, b.length / rb * j.cols).buffer) : toQ8(toFloats(b.slice(), j.type, b.length / rb * j.cols)), at = j.at + (same ? have : have / rb * rowBytes(j.to, j.cols)); if (h.write(w, { at }) !== w.length) throw Object.assign(new Error('空き容量が足りません'), { hard: true }); have += b.length; got += w.length; fails = 0; const now = performance.now(); if (now - last > 200) { last = now; post({ ev: 'progress', p: got / all, text: `${Math.round(got / 1e6)}MB / ${Math.round(all / 1e6)}MB` }); } }
        } catch (e) { if (e.hard || ++fails > 5) throw e; await new Promise(r => setTimeout(r, 1000 * fails)); } }
      h.flush(); await writeJson(d, 'done.json', { n: done + 1 });
    }
  } finally { h.close(); }
  return meta;
}
self.onmessage = async ({ data: d }) => {
  try {
    if (d.op === 'load') {
      stopped = false; const meta = await download(d.model); const dr = await dir(d.model.id); handle = await (await dr.getFileHandle('w.bin')).createSyncAccessHandle();
      const wasm = await (await fetch(new URL('./over.wasm', import.meta.url))).arrayBuffer(); post({ ev: 'progress', p: 1, text: '準備しています' });
      eng = new Engine(meta, (at, v) => { if (handle.read(v, { at }) !== v.length) throw new Error('重みを読み切れませんでした'); }, wasm, { ctx: d.ctx, pinMB: d.pinMB, tick, onLayer: (l, L, n) => post({ ev: 'layer', l, L, n }) }); await eng.init(); post({ ev: 'ready', pin: eng.pin, L: meta.cfg.L, memMB: eng.memMB, totalMB: Math.round(meta.total / 1e6) });
    } else if (d.op === 'gen') { stopped = false; for await (const t of eng.generate({ ...d.req, stopped: () => stopped })) post({ ev: 'tok', id: d.id, t }); post({ ev: 'done', id: d.id, ...eng.stats }); }
    else if (d.op === 'stop') stopped = true;
    else if (d.op === 'close') { stopped = true; handle?.close(); handle = null; post({ ev: 'unloaded' }); }
    else if (d.op === 'delete') { await (await (await navigator.storage.getDirectory()).getDirectoryHandle('zero-over', { create: true })).removeEntry(d.id, { recursive: true }).catch(() => {}); post({ ev: 'deleted' }); }
    else if (d.op === 'have') { const dr = await dir(d.id), m = await readJson(dr, 'meta.json'), n = (await readJson(dr, 'done.json'))?.n || 0; post({ ev: 'have', full: !!m && n >= m.jobs.length, part: m ? n / m.jobs.length : 0 }); }
  } catch (e) { try { handle?.close(); } catch {} post({ ev: 'error', id: d.id, message: String(e?.message || e) }); }
};
