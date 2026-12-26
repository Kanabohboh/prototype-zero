// PCのアプリ版への引っ越し。ブラウザーの中のデータ（チャット・蓄え・カセット・設定・落としたモデル）を、同じPCの中のアプリへ、小分けにして手渡す。
// つないだスマホの鍵は、取り出せない形で持っているので運べない。引っ越した先で、QRを1回だけ読み直してもらう。
// 外へは出ない（行き先は 127.0.0.1 だけ）。アプリの画面に出た番号を知っている時だけ始まる
import * as db from './db.js';
export const PORT = 47801, CHUNK = 24 << 20;
const STORES = ['kv', 'chats', 'msgs', 'mem', 'libs', 'blocks', 'posts', 'raws', 'files', 'timers'], BOXES = ['webllm/config', 'webllm/wasm', 'webllm/model'], LOCAL = new Set(['moved', 'linkDevices', 'linkPC']);

/* ---- 中身を1本のバイト列にする：[長さ4][見出しJSON][バイナリ…]。型つき配列などは見出しの中では番号にしておく ---- */
const TA = { Uint8Array, Int8Array, Uint8ClampedArray, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array };
export async function pack(v) {
  const bins = [], add = b => { bins.push(b); return bins.length - 1; };
  const walk = async x => {
    if (x === undefined) return { $: 'u' }; if (typeof x === 'number' && !Number.isFinite(x)) return { $: 'n', v: String(x) }; if (typeof x === 'bigint') return { $: 'i', v: String(x) }; if (x === null || typeof x !== 'object') return x; if (x instanceof Date) return { $: 'd', v: +x };
    if (x instanceof ArrayBuffer) return { $: 'b', i: add(new Uint8Array(x)) }; if (ArrayBuffer.isView(x)) { const t = x.constructor.name; if (!TA[t]) throw new Error(`運べない形：${t}`); return { $: 't', t, i: add(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)) }; }
    if (x instanceof Blob) return { $: 'f', t: x.type, i: add(new Uint8Array(await x.arrayBuffer())) }; if (Array.isArray(x)) { const o = []; for (const y of x) o.push(await walk(y)); return o; } if (x instanceof Map) return { $: 'm', v: await walk([...x]) }; if (x instanceof Set) return { $: 's', v: await walk([...x]) };
    if (![Object.prototype, null].includes(Object.getPrototypeOf(x))) throw new Error(`運べない形：${x.constructor?.name}`); const o = {}; for (const k in x) o[k] = await walk(x[k]); return '$' in x ? { $: 'o', v: Object.entries(o) } : o;
  };
  const head = new TextEncoder().encode(JSON.stringify({ v: await walk(v), n: bins.map(b => b.length) })), out = new Uint8Array(4 + head.length + bins.reduce((s, b) => s + b.length, 0)); new DataView(out.buffer).setUint32(0, head.length); out.set(head, 4); let p = 4 + head.length; for (const b of bins) { out.set(b, p); p += b.length; } return out;
}
export function unpack(u) {
  const n = new DataView(u.buffer, u.byteOffset).getUint32(0), h = JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + n))); let p = 4 + n; const bins = h.n.map(k => u.slice(p, p += k));
  const walk = x => { if (x === null || typeof x !== 'object') return x; if (Array.isArray(x)) return x.map(walk); switch (x.$) { case 'u': return undefined; case 'n': return Number(x.v); case 'i': return BigInt(x.v); case 'd': return new Date(x.v); case 'b': return bins[x.i].buffer; case 't': return new TA[x.t](bins[x.i].buffer); case 'f': return new Blob([bins[x.i]], { type: x.t }); case 'm': return new Map(walk(x.v)); case 's': return new Set(walk(x.v)); case 'o': return Object.fromEntries(x.v.map(([k, v]) => [k, walk(v)])); } const o = {}; for (const k in x) o[k] = walk(x[k]); return o; };
  return walk(h.v);
}

/* ---- 渡す側（いつものブラウザー） ---- */
const opfs = async () => { try { return await (await navigator.storage.getDirectory()).getDirectoryHandle('zero-over'); } catch { return null; } };
async function* walkDir(d, pre = '') { for await (const [n, h] of d.entries()) h.kind === 'directory' ? yield* walkDir(h, pre + n + '/') : yield [pre + n, h]; }
// 運ぶモデルの大きさ（バイト）
export async function modelBytes() { let s = 0; for (const b of BOXES) if (await caches.has(b)) { const c = await caches.open(b); for (const q of await c.keys()) { const r = await c.match(q); s += +r.headers.get('content-length') || (await r.blob()).size; } } const d = await opfs(); if (d) for await (const [, h] of walkDir(d)) s += (await h.getFile()).size; return s; }
export async function send(code, { models = true, onStep = () => {}, signal } = {}) {
  let key = ''; const post = async (path, body) => { let r; try { r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Zero-Key': key }, body, signal, targetAddressSpace: 'loopback', credentials: 'omit', cache: 'no-store' }); } catch (e) { if (signal?.aborted) throw new Error('やめました'); throw new Error(key ? 'アプリとの間が切れました。アプリの画面が開いたままか確かめて、もう一度押してください' : 'アプリが見つかりません。アプリを開いて、番号が出ている画面のままにしてください。ブラウザーが許可を聞いてきたら「許可」を押してください'); } const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `アプリの返事：${r.status}`); return j; };
  onStep(0, 'アプリを探しています'); key = (await post('/hello', JSON.stringify({ code: String(code).replace(/\D/g, ''), path: location.pathname }))).key; const est = models ? await modelBytes() : 0; let sent = 0, small = 0; const put = async v => { const b = await pack(v); await post('/put', b); return b.length; };
  const ls = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); } if (!models) for (const k of ['zero.have', 'zero.overHave', 'zero.mine']) delete ls[k]; await put({ t: 'begin', ls });
  const D = await db.open(); for (const s of STORES) { // 大きい棚は、だいたい8MBずつ。1件ずつ読むので、メモリを使いすぎない
    const all = await new Promise((ok, ng) => { const r = D.transaction(s).objectStore(s).getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); }); let batch = 200; for (let i = 0; i < all.length;) { const ks = all.slice(i, i + batch), rows = (await db.getMany(s, ks)).filter(r => r && !(s === 'kv' && LOCAL.has(r.k))), n = await put({ t: 'rows', s, rows }); small += n; i += ks.length; batch = Math.max(1, Math.min(4000, Math.round(batch * Math.min(4, 8e6 / Math.max(n, 1))))); onStep(models && est ? .1 * i / all.length : i / all.length, `${NAMES[s] || 'データ'}（${Math.min(i, all.length)}/${all.length}）`); }
  }
  const big = async (head, blob) => { for (let p = 0; p < Math.max(1, blob.size); p += CHUNK) { const part = new Uint8Array(await blob.slice(p, p + CHUNK).arrayBuffer()); await put({ ...head, at: p, size: blob.size, part }); sent += part.length; onStep(.1 + .9 * Math.min(1, sent / Math.max(1, est)), `モデル（${Math.round(sent / 1e6)}MB / ${Math.round(est / 1e6)}MB）`); } };
  if (models) { for (const b of BOXES) if (await caches.has(b)) { const c = await caches.open(b); for (const q of await c.keys()) { const r = await c.match(q); await big({ t: 'cache', box: b, url: q.url, type: r.headers.get('content-type') || '' }, await r.blob()); } } const d = await opfs(); if (d) for await (const [path, h] of walkDir(d)) await big({ t: 'opfs', path }, await h.getFile()); }
  const devs = (await db.kget('linkDevices', [])).length; if (devs) await put({ t: 'rows', s: 'kv', rows: [{ k: 'relink', v: devs }] });
  onStep(1, 'しあげています'); await put({ t: 'end' }); return { small, sent };
}
const NAMES = { kv: '設定と記録', chats: 'チャット', msgs: 'チャットの発言', mem: '蓄え', libs: 'カセット', blocks: 'カセットの中身', posts: 'カセットの索引', raws: 'カセットの元の文', files: 'ファイル', timers: 'タイマー' };

/* ---- 受け取る側（アプリの中の move.html） ---- */
export async function receive(next, ack, onStep = () => {}) {
  let parts = [], cur = '', got = 0, w = null;
  for (;;) {
    const v = unpack(new Uint8Array(await next()));
    try {
      if (v.t === 'begin') { localStorage.clear(); for (const k in v.ls) localStorage.setItem(k, v.ls[k]); const D = await db.open(), tx = D.transaction(STORES, 'readwrite'); for (const s of STORES) tx.objectStore(s).clear(); await new Promise((ok, ng) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => ng(tx.error); }); for (const b of BOXES) await caches.delete(b); try { await (await navigator.storage.getDirectory()).removeEntry('zero-over', { recursive: true }); } catch {} await navigator.storage?.persist?.().catch(() => {}); }
      else if (v.t === 'rows') { if (!STORES.includes(v.s)) throw new Error('知らない棚です'); const tx = (await db.open()).transaction(v.s, 'readwrite'), o = tx.objectStore(v.s); for (const r of v.rows) o.put(r); await new Promise((ok, ng) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => ng(tx.error || new Error('保存に失敗しました')); }); onStep(`${NAMES[v.s]}を受け取っています`); }
      else if (v.t === 'cache' || v.t === 'opfs') {
        const id = v.box + v.url + v.path; if (v.at === 0) { parts = []; cur = id; if (v.t === 'opfs') { const seg = v.path.split('/'); if (seg.some(s => !s || s === '..' || s === '.')) throw new Error('名前が変です'); let d = await (await navigator.storage.getDirectory()).getDirectoryHandle('zero-over', { create: true }); for (const s of seg.slice(0, -1)) d = await d.getDirectoryHandle(s, { create: true }); w = await (await d.getFileHandle(seg.at(-1), { create: true })).createWritable(); } } if (cur !== id) throw new Error('順番が違います');
        got += v.part.length; if (v.t === 'opfs') { await w.write(v.part); if (v.at + v.part.length >= v.size) { await w.close(); w = null; } } else { if (!BOXES.includes(v.box)) throw new Error('知らない置き場です'); parts.push(new Blob([v.part])); if (v.at + v.part.length >= v.size) { const b = new Blob(parts); if (b.size !== v.size) throw new Error('大きさが合いません'); await (await caches.open(v.box)).put(v.url, new Response(b, { headers: { 'content-length': String(b.size), ...(v.type ? { 'content-type': v.type } : {}) } })); parts = []; } } onStep(`モデルを受け取っています（${Math.round(got / 1e6)}MB）`);
      } else if (v.t === 'end') { ack(''); return; } else throw new Error('知らない荷物です');
      ack('');
    } catch (e) { ack(e.message || String(e)); throw e; }
  }
}
