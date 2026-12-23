// 長い文書（カセット・知識パック・送られたファイル）の分割・索引・取り出し。
// 25MBあってもメモリに全部載せない：流し読み → 小さい塊 → 圧縮ブロック＋区画ごとの索引としてIndexedDBへ。
// 会話時は「質問の語が入っている索引の箱」と「当たった塊のブロック」だけを読む。
import * as db from './db.js';
import { terms, units, fitOf, hidden, hash32, gz, ungz, sha, norm, sleep } from './text.js';

const BUCKETS = 48, SEG = 600, BLOCK_CHARS = 60000, CHUNK = 900, RAW = 512 * 1024;

const WHOLE = /^(完成品|検証済みコード)$/;
const META = { 'カセット': 'name', '名前': 'name', name: 'name', title: 'name', '説明': 'desc', description: 'desc', desc: 'desc', '作者': 'author', author: 'author', 'バージョン': 'version', version: 'version', '種類': 'kind', kind: 'kind', 'キーワード': 'tags', tags: 'tags', keywords: 'tags', 'ライセンス': 'license', license: 'license' };
const ALWAYS = /^#\s*(常時(部分)?|always|persona|性格)\s*$/i, KNOW = /^#\s*(知識(部分)?|knowledge)\s*$/i;

// 行を受け取って { meta, always, chunk } を吐く分割器。書式がないただの文章も受け付ける。
export class Splitter {
  constructor(onChunk, { plain = false, lines = false } = {}) {
    this.on = onChunk; this.meta = {}; this.always = []; this.plain = plain; this.byLine = lines;
    this.mode = plain ? 'know' : 'start'; this.h1 = ''; this.h = ''; this.kw = ''; this.kind = ''; this.file = '';
    this.buf = []; this.size = 0; this.fence = null; this.ln = 0; this.from = 1; this.sawSection = false;
  }
  line(l) {
    this.ln++;
    if (this.byLine) { if (this.buf.length && this.size + l.length > CHUNK) this.flush(); return this.push(l); }
    if (this.mode === 'start') {
      if (/^---\s*$/.test(l)) { this.mode = 'meta'; return; }
      if (!l.trim()) return;
      this.mode = 'free';
    }
    if (this.mode === 'meta') {
      if (/^---\s*$/.test(l)) { this.mode = 'free'; return; }
      const m = l.match(/^\s*([^:：]{1,16})\s*[:：]\s*(.*)$/), k = m && META[norm(m[1].trim())];
      if (k) this.meta[k] = m[2].trim().replace(/^["']|["']$/g, ''); return;
    }
    const f = l.match(/^\s*(`{3,}|~{3,})/);
    if (f) { if (!this.fence) this.fence = f[1]; else if (f[1][0] === this.fence[0] && f[1].length >= this.fence.length && /^\s*[`~]+\s*$/.test(l)) this.fence = null; }
    if (!this.fence && !f) {
      if (!this.plain && ALWAYS.test(l)) { this.flush(); this.mode = 'always'; this.sawSection = true; return; }
      if (!this.plain && KNOW.test(l)) { this.flush(); this.mode = 'know'; this.sawSection = true; return; }
      if (this.mode === 'always') { this.always.push(l); return; }
      const h = l.match(/^(#{1,3})\s+(.+)$/);
      if (h) {
        this.flush(); this.kw = this.kind = this.file = '';
        if (h[1].length === 1) { this.h1 = h[2].trim(); this.h = ''; } else this.h = h[2].trim();
        return;
      }
      if (!this.buf.length) {
        let m;
        if (m = l.match(/^(?:キーワード|keywords)[:：]\s*(.+)/i)) { this.kw = m[1]; return; }
        if (m = l.match(/^種別[:：]\s*(.+)/)) { this.kind = m[1].trim(); return; }
        if (m = l.match(/^ファイル[:：]\s*(.+)/)) { this.file = m[1].trim(); return; }
        if (!l.trim()) return;
      }
    } else if (this.mode === 'always') { this.always.push(l); return; }
    // 完成品は丸ごと1つ、それ以外は段落の切れ目で割る
    if (!WHOLE.test(this.kind) && this.size > CHUNK && ((!this.fence && !l.trim()) || this.size > CHUNK * 3)) {
      const openFence = this.fence && !f ? this.fence : null;
      if (openFence) this.push(openFence);
      this.flush();
      if (openFence) this.push(openFence);
    }
    this.push(l);
  }
  push(l) { if (!this.buf.length) this.from = this.ln; this.buf.push(l); this.size += l.length + 1; }
  flush() {
    const text = this.byLine ? this.buf.join('\n') : this.buf.join('\n').replace(/\s+$/, '');
    if (text.trim()) this.on({ h: [this.h1, this.h].filter(Boolean).join(' › '), kw: this.kw, kind: this.kind, file: this.file, text, from: this.from, to: this.from + this.buf.length - 1 });
    this.buf = []; this.size = 0;
  }
  end() { this.flush(); }
}

async function* linesOf(source) { // Blob | string | Response[]
  const blobs = Array.isArray(source) ? source : [source];
  let rest = '';
  for (const s of blobs) {
    const src = typeof s === 'function' ? await s() : s;
    const chunks = typeof src === 'string' ? [src] : (async function* () {
      const rd = src.stream().getReader(), td = new TextDecoder();
      for (;;) { const { done, value } = await rd.read(); if (done) break; yield td.decode(value, { stream: true }); }
      yield td.decode();
    })();
    for await (const c of chunks) {
      const parts = (rest + c).split(/\r?\n/);
      rest = parts.pop();
      yield parts;
    }
  }
  if (rest) yield [rest];
}

export async function install(id, source, { type = 'cassette', plain = false, lines = false, keepRaw = true, info = {}, onProgress } = {}) {
  await remove(id);
  let n = 0, blockNo = 0, seg = 0, inSeg = 0, bytes = 0, lenSum = 0, rawNo = 0, rawBuf = '', hashes = '';
  let block = [], blockSize = 0; const blockStart = [0];
  let idx = Array.from({ length: BUCKETS }, () => new Map());
  const jobs = [], queue = [];
  const flushBlock = async () => { if (!block.length) return; const k = `${id}|${String(blockNo++).padStart(6, '0')}`; const r = await gz(JSON.stringify(block)); block = []; blockSize = 0; blockStart.push(n); await db.put('blocks', { k, ...r }); };
  const flushSeg = async () => {
    const recs = [];
    idx.forEach((m, b) => { if (m.size) recs.push({ k: `${id}|${String(seg).padStart(4, '0')}|${b}`, m }); });
    idx = Array.from({ length: BUCKETS }, () => new Map()); seg++; inSeg = 0;
    if (recs.length) await db.putMany('posts', recs);
  };
  const flushRaw = async () => { if (!rawBuf || !keepRaw) return; const t = rawBuf; rawBuf = ''; hashes += await sha(t); await db.put('raws', { k: `${id}|${String(rawNo++).padStart(5, '0')}`, ...await gz(t) }); };
  const add = c => queue.push(c);
  const sp = new Splitter(add, { plain, lines });
  const store = async c => {
    const w = new Map(), bump = (t, v) => w.set(t, Math.min(30, (w.get(t) || 0) + v));
    for (const t of terms(c.h)) bump(t, 5);
    for (const t of terms(c.kw)) bump(t, 4);
    if (c.file) for (const t of terms(c.file)) bump(t, 3);
    // 完成品は見出しとキーワードだけで探す（中身のコードで索引を膨らませない）
    let body = WHOLE.test(c.kind) ? '' : c.text; if (body.length > 4000) body = body.slice(0, 4000);
    for (const t of terms(body)) bump(t, 1);
    let len = 0;
    for (const [t, v] of w) { len += v; const m = idx[hash32(t) % BUCKETS]; let a = m.get(t); if (!a) m.set(t, a = []); a.push(n, v); }
    lenSum += len;
    block.push({ n, h: c.h, kw: c.kw || undefined, kind: c.kind || undefined, file: c.file || undefined, text: c.text, from: c.from, to: c.to, len });
    blockSize += c.text.length; n++; inSeg++;
    if (blockSize > BLOCK_CHARS) await flushBlock();
    if (inSeg >= SEG) await flushSeg();
  };
  for await (const ls of linesOf(source)) {
    for (const l of ls) { sp.line(l); if (keepRaw) rawBuf += l + '\n'; bytes += l.length + 1; if (rawBuf.length > RAW) await flushRaw(); }
    while (queue.length) await store(queue.shift());
    onProgress?.(bytes, n);
    await sleep(0); // 画面を固めない
  }
  sp.end(); while (queue.length) await store(queue.shift());
  await flushBlock(); await flushSeg(); await flushRaw();
  let always = sp.always.join('\n').trim();
  const meta = { name: '名前なし', desc: '', author: '', version: '', tags: '', ...sp.meta, ...info };
  // 書式のない短い文章は、全体を「常時効かせたい指定」とみなす
  if (type === 'cassette' && !sp.sawSection && !always && n <= 3) {
    const t = (await chunks(id, [...Array(n).keys()], { blockStart, n })).map(c => c.text).join('\n');
    if (t.length <= 700) always = t;
  }
  const rec = { id, type, ...meta, always, n, segs: seg, blockStart, avg: n ? lenSum / n : 1, bytes, raws: rawNo, hash: await sha(hashes), at: Date.now(), on: true };
  await db.put('libs', rec);
  return rec;
}

export async function remove(id) {
  await Promise.all(['blocks', 'posts', 'raws'].map(s => db.delPrefix(s, id + '|')));
  await db.del('libs', id);
}
export async function rawBlob(id) {
  const lib = await db.get('libs', id), parts = [];
  for (let i = 0; i < lib.raws; i++) parts.push(new Blob([await ungz(await db.get('raws', `${id}|${String(i).padStart(5, '0')}`))]));
  return new Blob(parts, { type: 'text/markdown' });
}
export async function verify(id) { // 中身が差した時のままか
  const lib = await db.get('libs', id); let h = '';
  for (let i = 0; i < lib.raws; i++) h += await sha(await ungz(await db.get('raws', `${id}|${String(i).padStart(5, '0')}`)));
  return (await sha(h)) === lib.hash;
}
export async function chunks(id, ns, lib) {
  lib ??= await db.get('libs', id);
  const need = new Map();
  for (const n of ns) { if (n < 0 || n >= lib.n) continue; let b = 0, e = lib.blockStart.length - 1; while (b < e) { const m = (b + e + 1) >> 1; lib.blockStart[m] <= n ? b = m : e = m - 1; } if (!need.has(b)) need.set(b, []); need.get(b).push(n); }
  const out = new Map();
  for (const [b, want] of need) {
    const r = await db.get('blocks', `${id}|${String(b).padStart(6, '0')}`); if (!r) continue;
    const arr = JSON.parse(await ungz(r));
    for (const n of want) out.set(n, arr[n - lib.blockStart[b]]);
  }
  return ns.map(n => out.get(n)).filter(Boolean);
}

const ALIAS = [[/やる気|めんどくさ|めんどい/, 'モチベーション'], [/ねむれ|寝れない|眠れ|寝付/, '不眠'], [/もうかる|儲か|稼げるって/, '詐欺']]; // 漢字とかなに割れて拾えない言い方
// 会話で渡す資料を選ぶ。話題がよく合うものだけ。2件目は、1件目に近い強さの時だけ
export function pick(refs) {
  const w = r => Math.sqrt(r.score) * r.fit, ok = refs.filter(r => r.fit >= .46).sort((a, b) => w(b) - w(a));
  return ok.filter((r, i) => i < 2 && w(r) > w(ok[0]) * .8);
}
export async function search(lib, query, k = 4, { filter } = {}) {
  query = String(query).replace(/(について)?(詳しく|くわしく|簡単に)?(教えて|教えろ|説明して)(ください|くれ|ほしい|よ)?/g, ' ');
  for (const [r, w] of ALIAS) if (r.test(query)) query += ' ' + w;
  const q = [...new Set(terms(query))].slice(0, 40);
  if (!q.length || !lib.n) return [];
  const hid = hidden(query).filter(t => !q.includes(t)), keys = [], want = new Map();
  for (const t of [...q, ...hid]) { const b = hash32(t) % BUCKETS; if (!want.has(b)) want.set(b, []); want.get(b).push(t); }
  for (let s = 0; s < lib.segs; s++) for (const b of want.keys()) keys.push(`${lib.id}|${String(s).padStart(4, '0')}|${b}`);
  const recs = await db.getMany('posts', keys);
  const post = new Map();
  recs.forEach((r, i) => { if (!r) return; for (const t of want.get(+keys[i].split('|').pop())) { const a = r.m.get(t); if (a) { if (!post.has(t)) post.set(t, []); post.get(t).push(a); } } });
  const score = new Map(), hit = new Map(), found = new Map();
  for (const t of hid) for (const a of post.get(t) || []) for (let i = 0; i < a.length; i += 2) if (a[i + 1] >= 4) { found.set(a[i], 1); score.set(a[i], Math.max(score.get(a[i]) || 0, 12)); }
  for (const [t, lists] of post) {
    if (hid.includes(t)) continue;
    const df = lists.reduce((s, a) => s + a.length / 2, 0), idf = Math.log(1 + (lib.n - df + .5) / (df + .5)) * (t.length > 2 ? 1.25 : 1);
    for (const a of lists) for (let i = 0; i < a.length; i += 2) {
      const tf = a[i + 1]; score.set(a[i], (score.get(a[i]) || 0) + idf * tf * 2.2 / (tf + 1.2)); hit.set(a[i], (hit.get(a[i]) || 0) + 1);
    }
  }
  const top = [...score].map(([n, s]) => [n, s * (0.6 + 0.4 * (hit.get(n) || 0) / q.length)]).sort((a, b) => b[1] - a[1]).slice(0, filter ? Math.min(60, k * 4) : k * 2);
  const got = await chunks(lib.id, top.map(x => x[0]), lib), sc = new Map(top);
  // その棚でありふれた語（AIの棚での「モデル」など）は軽く、珍しい語は重く
  const df = t => (post.get(t) || []).reduce((s, a) => s + a.length / 2, 0), rare = u => { const d = df(u.whole); return d ? Math.max(.35, Math.min(1, Math.log(1 + lib.n / d) / Math.log(1 + lib.n / 4))) : u.w.length === 1 ? .7 : 1; };
  const us = units(query), tfs = new Map(top.map(([n]) => [n, new Map()]));
  for (const [t, lists] of post) for (const a of lists) for (let i = 0; i < a.length; i += 2) tfs.get(a[i])?.set(t, a[i + 1]);
  let res = got.map(c => ({ ...c, lib: lib.id, libName: lib.name, score: sc.get(c.n), cover: (hit.get(c.n) || 0) / q.length, fit: fitOf(us, t => tfs.get(c.n).get(t) || 0, found.get(c.n) || 0, rare) }));
  if (filter) res = res.filter(filter);
  return res.sort((a, b) => b.score - a.score).slice(0, k);
}
