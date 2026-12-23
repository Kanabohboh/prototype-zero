// CPUで動かすモデルの作業員（軽量エンジンとオーバーモデルの両方）。重みの置き場は store.js。
import { parse, plan, rowBytes, toFloats, toQ8, Short, F32 } from './gguf.js'; import { Engine } from './engine.js'; import { openStore, removeStore } from './store.js';
const post = m => self.postMessage(m), stage = t => post({ ev: 'stage', t }); let eng, handle, stopped = false, hush = false, cut = 0;
const mc = new MessageChannel(), waiters = []; mc.port1.onmessage = () => waiters.shift()?.(); const tick = () => new Promise(r => { waiters.push(r); mc.port2.postMessage(0); });
const hard = (m, x) => Object.assign(new Error(m), { hard: true, ...x });

// 配布元から1本の流れで続けて受け取る（重みごとに頼み直すと、スマホの回線では待ち時間が積み重なる）。
// 途中からの受け取り（Range）を断られる環境では、頭から受け取って要らない所を捨てる
class Source {
  constructor(url, file) { this.file = file; this.url = url; this.plain = false; this.rd = null; this.cur = null; this.at = 0; this.pos = 0; }
  close() { this.ac?.abort(); this.ac = this.rd = this.cur = null; }
  async get(h, from) { if (this.file) { this.rd = this.file.slice(from).stream().getReader(); this.cur = null; this.pos = from; return; } // 自分で選んだファイルから
    const ac = new AbortController(), r = await fetch(this.url, { headers: h, cache: 'no-store', signal: ac.signal }); if (!r.ok) { ac.abort(); throw Object.assign(new Error(`配布元の返事が HTTP ${r.status} でした`), { hard: r.status < 500 && r.status !== 429, status: r.status }); } this.ac = ac; this.rd = r.body.getReader(); this.cur = null; this.pos = r.status === 206 ? from : 0; }
  async open(from) { this.close(); if (from && !this.plain) try { return await this.get({ Range: `bytes=${from}-` }, from); } catch (e) { if (e.status) throw e; stage(`Rangeで受け取れず：${e.message}`); await this.get({}, 0); this.plain = true; return; } await this.get({}, 0); }
  async next() { const { done, value } = await this.rd.read(); if (stopped) throw hard('中止しました'); if (done) throw new Error('通信が途切れました'); this.cur = value; this.at = this.pos; this.pos += value.length; return value; }
  async take(want, max) { // 位置 want から、いま手元にある分だけ（最大 max バイト）返す
    for (;;) {
      if (this.cur && want >= this.at && want < this.pos) return this.cur.subarray(want - this.at, Math.min(this.cur.length, want - this.at + max));
      if (!this.rd || want < this.pos || (want > this.pos + 8e6 && !this.plain)) await this.open(want); else await this.next();
    }
  }
}
const again = async (s, e, n) => { s.close(); if (e.hard || n > 6) throw e; stage(`受け取り直し${n}：${e.message}`); await new Promise(r => setTimeout(r, 1000 * n)); };
async function download({ id, url, size, tie, file }, d) {
  const s = new Source(url, file); let meta = await d.get('meta.json');
  if (!meta) { // 頭の目次（語彙と重みの一覧）を読む
    stage('目次を受け取り中'); post({ ev: 'progress', p: 0, text: '目次を読んでいます' });
    for (let fails = 0; !meta;) try {
      await s.open(0); let parts = [], n = 0, next = 4e6;
      while (!meta) { parts.push(await s.next()); n = s.pos; if (n < next && n < size) continue; const all = new Uint8Array(n); let p = 0; for (const x of parts) { all.set(x, p); p += x.length; } parts = [all]; try { meta = { ...plan(parse(all.buffer), { tie }), url }; s.cur = all; s.at = 0; } catch (e) { if (!(e instanceof Short) || n >= size) throw Object.assign(e, { hard: true }); next = Math.min(size, n * 1.6); } }
    } catch (e) { await again(s, e, ++fails); }
    const e = await navigator.storage.estimate?.(); if (e?.quota && e.quota - e.usage < meta.total * 1.05) { s.close(); throw hard(`空き容量が足りません（あと約${Math.round(meta.total / 1e6)}MB必要です）`); }
    await d.put('meta.json', meta); stage(`目次OK 層${meta.cfg.L} 重み${Math.round(meta.total / 1e6)}MB`);
  }
  let done = (await d.get('done.json'))?.n || 0; const jobs = meta.jobs; if (done >= jobs.length) { s.close(); return meta; } if (!url && !file) throw hard('自分で入れたモデルのファイルが、途中までしかありません。もう一度入れてください');
  const h = await d.file(), all = jobs.reduce((a, j) => a + j.size, 0); let got = jobs.slice(0, done).reduce((a, j) => a + j.size, 0), last = 0, since = 0, fails = 0;
  try {
    while (done < jobs.length) {
      const j = jobs[done], rb = rowBytes(j.type, j.cols), src = rb * j.rows, same = j.to === j.type; let have = 0, rest = new Uint8Array(0);
      while (have < src) try { // 途中で切れたら、受け取れた所から続ける
        let b = await s.take(j.off + have + rest.length, src - have - rest.length);
        if (!same) { const m = new Uint8Array(rest.length + b.length), k = Math.floor(m.length / rb) * rb; m.set(rest); m.set(b, rest.length); rest = m.slice(k); b = m.slice(0, k); if (!k) continue; }
        const w = same ? b : j.to === F32 ? new Uint8Array(toFloats(b, j.type, b.length / rb * j.cols).buffer) : toQ8(toFloats(b, j.type, b.length / rb * j.cols)), at = j.at + (same ? have : have / rb * rowBytes(j.to, j.cols));
        try { await h.write(at, w); } catch (e) { stage(`書き込み失敗：${e.message}`); throw hard('端末の空き容量が足りないか、保存できませんでした'); }
        fails = 0; have += b.length; got += w.length; since += w.length; const now = performance.now(); if (now - last > 200) { last = now; post({ ev: 'progress', p: got / all, text: `${Math.round(got / 1e6)}MB / ${Math.round(all / 1e6)}MB` }); }
      } catch (e) { rest = new Uint8Array(0); await again(s, e, ++fails); }
      done++; if (since > 16e6 || done === jobs.length) { since = 0; await h.flush(); await d.put('done.json', { n: done }); }
    }
  } finally { s.close(); h.close(); }
  stage('ダウンロード完了'); return meta;
}

const spawn = (wasm, memory, stack) => new Promise(ok => {
  let w; const end = v => { clearTimeout(t); if (!v) w?.terminate(); ok(v); }, t = setTimeout(() => end(false), 5000);
  try { w = new Worker(new URL('./helper.js', import.meta.url)); w.onerror = e => { e.preventDefault?.(); end(false); }; w.onmessage = () => end(true); w.postMessage({ wasm, memory, stack }); } catch { end(false); }
});
async function load(d) {
  stopped = false; const cpu = d.mode === 'cpu', st = await openStore(d.model.id, stage), meta = await download(d.model, st); if (stopped) throw hard('中止しました'); if (!st.sync && !cpu) throw hard('このブラウザの保存領域では、オーバーモデルを使えません'); handle = await st.file();
  const short = () => { throw new Error('重みを読み切れませんでした'); }, tmp = new Uint8Array(4 << 20), read = !st.sync ? (at, v) => handle.read(at, v) : (at, v) => { // 共有メモリへは直接読めないブラウザがあるので、小さい置き場を通す
    if (typeof ArrayBuffer !== 'undefined' && v.buffer instanceof ArrayBuffer) { if (handle.read(at, v) !== v.length) short(); return; }
    for (let i = 0; i < v.length; i += tmp.length) { const t = tmp.subarray(0, Math.min(tmp.length, v.length - i)); if (handle.read(at + i, t) !== t.length) short(); v.set(t, i); } };
  const wasm = async n => (await fetch(new URL(`./${n}.wasm`, import.meta.url))).arrayBuffer(); post({ ev: 'progress', p: 1, text: '準備しています' });
  const relaxed = cpu && WebAssembly.validate(await wasm('over-r')), can = cpu && self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'; let threads = can ? d.threads || 1 : 1;
  for (;;) try { // 並列用のメモリを取れなければ、1本で動かす
    const name = `over${relaxed ? '-r' : ''}${threads > 1 ? '-mt' : ''}`; stage(`メモリ確保中 ${name} 並列${threads}`);
    eng = new Engine(meta, read, await wasm(name), { ctx: d.ctx, pinMB: st.sync ? d.pinMB : 1e6, pinHead: cpu, threads, spawn, tick, onPin: cpu ? (i, n) => post({ ev: 'progress', p: 1, text: `メモリに載せています ${Math.round(i / n * 100)}%` }) : undefined, onLayer: cpu ? undefined : (l, L, n) => post({ ev: 'layer', l, L, n }) }); await eng.init(); break;
  } catch (e) { stage(`失敗：${e.message}`); eng = null; if (threads < 2) throw e; threads = 1; }
  if (eng.pin >= meta.cfg.L && cpu) { handle.close(); handle = null; }
  post({ ev: 'ready', pin: eng.pin, L: meta.cfg.L, memMB: eng.memMB, totalMB: Math.round(meta.total / 1e6), threads: eng.threads, relaxed });
}
const run = async d => {
  try {
    if (d.op === 'load') await load(d);
    else if (d.op === 'fetch') { stopped = false; await download(d.model, await openStore(d.model.id, stage)); const m = await d.model && await (await openStore(d.model.id)).get('meta.json'); post({ ev: 'fetched', cfg: m.cfg, total: m.total }); }
    else if (d.op === 'warm') { hush = false; await eng?.warm(d.messages, d.noThink, () => hush); post({ ev: 'warmed', n: eng?.ids.length }); }
    else if (d.op === 'gen') { for await (const t of eng.generate({ ...d.req, stopped: () => cut >= d.id, onRead: p => post({ ev: 'read', id: d.id, p }) })) post({ ev: 'tok', id: d.id, t }); post({ ev: 'done', id: d.id, ...eng.stats }); }
    else if (d.op === 'delete') { await removeStore(d.id); post({ ev: 'deleted' }); }
    else if (d.op === 'have') { const dr = await openStore(d.id), m = await dr.get('meta.json'), n = (await dr.get('done.json'))?.n || 0; post({ ev: 'have', full: !!m && n >= m.jobs.length, part: m ? n / m.jobs.length : 0 }); }
  } catch (e) { if (d.op !== 'gen' && d.op !== 'warm') try { handle?.close(); } catch {} post({ ev: d.op === 'warm' ? 'warmed' : 'error', id: d.id, message: String(e?.message || e) }); }
};
let chain = Promise.resolve(); // 仕事は1つずつ順番に（前置きの先読みと返事が混ざらないように）
self.onmessage = ({ data: d }) => {
  if (d.op === 'stop') { cut = Math.max(cut, d.id); return; }
  if (d.op === 'close') { stopped = hush = true; cut = Infinity; try { eng?.close(); handle?.close(); } catch {} handle = null; return post({ ev: 'unloaded' }); }
  if (d.op === 'gen') hush = true; chain = chain.then(() => run(d));
};
