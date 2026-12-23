// 重みの置き場。ふつうはOPFS（端末の保存領域のファイル）、それを使えないブラウザやプライベートブラウズではIndexedDBに4MBずつ分けて置く。
// OPFSは同期で読めるので、層を1つずつ読み直す動かし方（オーバーモデル）にも使える。IndexedDBは最初に全部メモリへ載せる時だけ使える
const root = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('zero-over', { create: true });
class Opfs {
  sync = true; constructor(d) { this.d = d; }
  static async open(id) { const s = new Opfs(await (await root()).getDirectoryHandle(id, { create: true })); await s.put('probe.json', 1); return s; }
  async get(n) { try { return JSON.parse(await (await (await this.d.getFileHandle(n)).getFile()).text()); } catch { return null; } }
  async put(n, v) { const h = await (await this.d.getFileHandle(n, { create: true })).createSyncAccessHandle(); try { const b = new TextEncoder().encode(JSON.stringify(v)); h.truncate(0); h.write(b, { at: 0 }); h.flush(); } finally { h.close(); } }
  async file() { const h = await (await this.d.getFileHandle('w.bin', { create: true })).createSyncAccessHandle(); return { write: (at, b) => { if (h.write(b, { at }) !== b.length) throw new Error('書き切れませんでした'); }, flush: () => h.flush(), read: (at, v) => h.read(v, { at }), close: () => h.close() }; }
}
const BS = 4 << 20; let db; const idb = () => db ??= new Promise((ok, ng) => { const r = indexedDB.open('zero-weights', 1); r.onupgradeneeded = () => r.result.createObjectStore('b'); r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; ng(r.error); }; });
const op = async (mode, f) => { const d = await idb(); return new Promise((ok, ng) => { const t = d.transaction('b', mode), r = f(t.objectStore('b')); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => ng(t.error || new Error('保存に失敗しました')); }); };
class Idb {
  sync = false; constructor(id) { this.id = id; }
  get(n) { return op('readonly', s => s.get(`${this.id}/${n}`)).then(v => v ?? null); }
  put(n, v) { return op('readwrite', s => s.put(v, `${this.id}/${n}`)); }
  async file() {
    let k = -1, cur = null, dirty = false; const save = async () => { if (dirty) { await this.put(k, cur.slice().buffer); dirty = false; } }, turn = async i => { if (i === k) return; await save(); const b = await this.get(i); k = i; cur = new Uint8Array(BS); if (b) cur.set(new Uint8Array(b)); };
    const each = async (at, n, f) => { for (let p = 0; p < n;) { const i = Math.floor((at + p) / BS), o = at + p - i * BS, m = Math.min(BS - o, n - p); await turn(i); f(o, p, m); p += m; } };
    return { write: (at, b) => each(at, b.length, (o, p, m) => { cur.set(b.subarray(p, p + m), o); dirty = true; }), flush: save, read: async (at, v) => { await each(at, v.length, (o, p, m) => v.set(cur.subarray(o, o + m), p)); return v.length; }, close: () => { cur = null; } };
  }
}
export async function openStore(id, note = () => {}) { try { return await Opfs.open(id); } catch (e) { note(`OPFSを使えません（${e.message}）。IndexedDBに置きます`); try { await idb(); return new Idb(id); } catch (x) { throw new Error(`端末の保存領域を使えません：${x.message}`); } } }
export async function removeStore(id) { await root().then(r => r.removeEntry(id, { recursive: true })).catch(() => {}); await op('readwrite', s => s.delete(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`))).catch(() => {}); }
