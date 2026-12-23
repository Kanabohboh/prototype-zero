// 端末内の保存庫（IndexedDB）。ここにあるものは端末の外へ出さない。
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
export const put = async (s, v) => { const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).put(v); return done(tx); };
export const del = async (s, k) => { const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).delete(k); return done(tx); };
export const putMany = async (s, vs) => { const tx = (await open()).transaction(s, 'readwrite'), o = tx.objectStore(s); for (const v of vs) o.put(v); return done(tx); };
export const getMany = async (s, ks) => { const o = (await open()).transaction(s).objectStore(s); return Promise.all(ks.map(k => p(o.get(k)))); };
export const delPrefix = async (s, pre) => { const tx = (await open()).transaction(s, 'readwrite'); tx.objectStore(s).delete(IDBKeyRange.bound(pre, pre + '\uffff')); return done(tx); };
export const byChat = async id => (await p((await open()).transaction('msgs').objectStore('msgs').index('chat').getAll(id))).sort((a, b) => a.t - b.t || a.n - b.n);
export const kget = async (k, d) => { const r = await get('kv', k); return r ? r.v : d; };
export const kset = (k, v) => put('kv', { k, v });
