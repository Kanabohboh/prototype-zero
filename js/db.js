// 端末内の保存庫（IndexedDB）。外へ出るのは、自分でつないだPCとスマホの間で合わせるチャットだけ（link/sync.js）。
const STORES = { kv: 'k', chats: 'id', msgs: 'id', mem: 'id', libs: 'id', blocks: 'k', posts: 'k', raws: 'k', files: 'id', timers: 'id' };
let dbp;
export function open() {
  return dbp ??= new Promise((ok, ng) => {
    const r = indexedDB.open('prototype-zero', 1);
    r.onupgradeneeded = () => {
      for (const [n, key] of Object.entries(STORES)) {
        const s = r.result.createObjectStore(n, { keyPath: key });
        if (n === 'msgs') s.createIndex('chat', 'chat');
      }
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
    r.onerror = () => { dbp = null; ng(r.error); };
  });
}
const p = rq => new Promise((ok, ng) => { rq.onsuccess = () => ok(rq.result); rq.onerror = () => ng(rq.error); });
const done = tx => new Promise((ok, ng) => { tx.oncomplete = () => ok(); tx.onabort = tx.onerror = () => ng(tx.error || new Error('保存に失敗しました')); });
export const get = async (s, k) => p((await open()).transaction(s).objectStore(s).get(k));
export const all = async s => p((await open()).transaction(s).objectStore(s).getAll());
const SYNC = new Set(['chats', 'msgs', 'files']), eyes = new Set(); // チャットの中身は、つないだ相手と合わせるので、変えた時刻（u）と消した記録を残す
export const watch = f => eyes.add(f); const tell = (s, list, from) => { if (list.length) for (const f of eyes) f(s, list, from); };
async function write(s, vs) { // 時計がずれていても、後から変えた方が必ず大きい番号になるようにする
  const tx = (await open()).transaction([s, 'kv'], 'readwrite'), o = tx.objectStore(s), kv = tx.objectStore('kv'), out = [];
  const end = done(tx); for (const v of vs) { const a = o.get(v.id), b = kv.get(`dead:${s}:${v.id}`); b.onsuccess = () => { const u = Math.max(Date.now(), (a.result?.u || 0) + 1, (b.result?.v.u || 0) + 1), r = { ...v, u }; o.put(r); if (b.result) kv.delete(b.result.k); out.push(r); }; } await end; tell(s, out);
}
export const put = async (s, v) => { if (SYNC.has(s)) return write(s, [v]); const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).put(v); return done(tx); };
const tomb = (kv, s, id, c, u) => kv.put({ k: `dead:${s}:${id}`, v: { s: s[0], id, c, u, at: Date.now() } });
export async function bury(s, id, chat, u = 0, from) { // 1つ消して、消した記録を残す
  const tx = (await open()).transaction([s, 'kv'], 'readwrite'), o = tx.objectStore(s), end = done(tx); let x = null; o.get(id).onsuccess = e => { const r = e.target.result, c = r?.chat || chat; if (!c) return; u ||= Math.max(Date.now(), (r?.u || 0) + 1); o.delete(id); tomb(tx.objectStore('kv'), s, id, c, u); x = { id, chat: c, u, dead: true }; }; await end; if (x) tell(s, [x], from);
}
export async function dropChat(id, u = 0, from) { // チャットを丸ごと消す。記録はチャットの分だけ残す
  const c = await get('chats', id), fs = (await all('files')).filter(f => f.chat === id), tx = (await open()).transaction(['chats', 'msgs', 'files', 'kv'], 'readwrite'), end = done(tx); u ||= Math.max(Date.now(), (c?.u || 0) + 1);
  tx.objectStore('msgs').index('chat').getAllKeys(id).onsuccess = e => { for (const k of e.target.result) tx.objectStore('msgs').delete(k); }; for (const f of fs) tx.objectStore('files').delete(f.id); tx.objectStore('chats').delete(id); tomb(tx.objectStore('kv'), 'chats', id, id, u); await end; tell('chats', [{ id, chat: id, u, dead: true }], from); return fs;
}
export async function putRaw(s, vs, from) { // 相手から届いたもの。番号は相手のまま入れる
  const tx = (await open()).transaction([s, 'kv'], 'readwrite'), end = done(tx); for (const v of vs) { tx.objectStore(s).put(v); tx.objectStore('kv').delete(`dead:${s}:${v.id}`); } await end; tell(s, vs, from);
}
export const range = async (s, pre) => p((await open()).transaction(s).objectStore(s).getAll(IDBKeyRange.bound(pre, pre + '\uffff')));
export const del = async (s, k) => { if (s === 'msgs' || s === 'files') return bury(s, k); const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).delete(k); return done(tx); };
export const putMany = async (s, vs) => { if (SYNC.has(s)) return vs.length ? write(s, vs) : undefined; const tx = (await open()).transaction(s, 'readwrite'), o = tx.objectStore(s); for (const v of vs) o.put(v); return done(tx); };
export const getMany = async (s, ks) => { const o = (await open()).transaction(s).objectStore(s); return Promise.all(ks.map(k => p(o.get(k)))); };
export const delPrefix = async (s, pre) => { const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).delete(IDBKeyRange.bound(pre, pre + '\uffff')); return done(tx); };
export const byChat = async id => (await p((await open()).transaction('msgs').objectStore('msgs').index('chat').getAll(id))).sort((a, b) => a.t - b.t || a.n - b.n);
export const kget = async (k, d) => { const r = await get('kv', k); return r ? r.v : d; };
export const kset = (k, v) => put('kv', { k, v });
