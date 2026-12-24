// 検索の窓口。道は2つある。
// 1. 直接：ページからそのまま使えるウェブ検索に、検索の言葉だけを送る。入れるものは無く、メモリもほとんど使わない。
//    登録なしで使える所を順に試す（Firecrawl → Exa）。どちらも回数に上限があるので、無料の鍵を入れて増やせる。
//    Tavilyは登録なしだとブラウザーからの通信を受け付けないので、鍵がある時だけ使う。
// 2. 検索係：PCで動く zero_search.py（別配布・入れた人だけ）が、Chromiumを一瞬だけ起こして調べる。スマホからは暗号化した通り道でPCに頼む。
// どちらも、受け取るのは質問に近い短い文だけなので、頭脳が読む量も増えない。
import * as db from '../db.js'; import * as M from '../models.js';
export const PORT = 47800;
export const readWeb = t => { const m = String(t).match(/#web=1\.(\d{4,5})\.([A-Za-z0-9_-]{20,64})$/); return m && +m[1] === PORT ? { key: m[2] } : null; };
// 検索の言葉から、連絡先のようなものを外す
export const scrub = q => String(q).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ').replace(/(?:\+?\d[\d-]{8,}\d)/g, ' ').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
const text = (s, n) => typeof s === 'string' ? s.slice(0, n) : '', link = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
export const tidy = r => ({ q: text(r?.q, 120), note: text(r?.note, 200), low: !!r?.low, blocked: !!r?.blocked, mb: +r?.mb || 0, sec: +r?.sec || 0, results: (Array.isArray(r?.results) ? r.results : []).slice(0, 8).map(x => ({ title: text(x?.title, 120), url: link(x?.url), snip: text(x?.snip, 300) })).filter(x => x.url), pages: (Array.isArray(r?.pages) ? r.pages : []).slice(0, 5).map(x => ({ title: text(x?.title, 120), url: link(x?.url), text: text(x?.text, 1000) })).filter(x => x.url && x.text) });
// 検索結果の短い文はMarkdownのことがある。リンクや絵や表の飾りを外して、読む量を減らす
export const plain = s => String(s ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\\+\s*/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<br\s*\/?>/gi, ' ').replace(/^[\s|:-]+$/gm, '').replace(/\*\*|^#+\s*|^>\s*/gm, '').replace(/[ \t]*\|[ \t|]*/g, ' | ').replace(/[ \t]+/g, ' ').replace(/ ?\n[\n ]*/g, '\n').trim();
const exaRows = t => String(t).split(/\n\s*---\s*\n|\n(?=Title: )/).map(b => ({ title: b.match(/^Title: (.*)$/m)?.[1], url: b.match(/^URL: (\S+)/m)?.[1], text: b.match(/^(?:Highlights:|Text:)\s*([\s\S]*)/m)?.[1] })).filter(x => x.url);
const clock = t => new Date(t).toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' });
const J = { 'Content-Type': 'application/json' };
const ENGINES = {
  firecrawl: { name: 'Firecrawl', key: /^fc-\S{8,}$/, open: true, url: 'https://api.firecrawl.dev/v2/search', head: k => k ? { Authorization: 'Bearer ' + k } : {}, body: q => ({ query: q, limit: 6, country: 'JP' }), rows: j => j?.data?.web?.map(x => ({ title: x.title, url: x.url, text: x.description })) },
  exa: { name: 'Exa', open: true, url: 'https://mcp.exa.ai/mcp', head: () => ({ Accept: 'application/json, text/event-stream' }), body: q => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'web_search_exa', arguments: { query: q, numResults: 5 } } }), rows: j => exaRows(j?.result?.content?.[0]?.text || ''), full: j => !!j?.result?._meta?.['ai.exa/rateLimited'], bad: j => !!j?.result?.isError || !!j?.error },
  tavily: { name: 'Tavily', key: /^tvly-\S{8,}$/, url: 'https://api.tavily.com/search', head: k => ({ Authorization: 'Bearer ' + k }), body: q => ({ query: q, max_results: 6, search_depth: 'basic' }), rows: j => j?.results?.map(x => ({ title: x.title, url: x.url, text: x.content, score: +x.score || 0 })) },
};
export const keyOk = k => Object.values(ENGINES).some(e => e.key?.test(k));
const bare = u => { try { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (/^(utm_|srsltid|gclid|fbclid)/.test(k)) x.searchParams.delete(k); return x.href; } catch { return ''; } };
export class Web {
  constructor({ pc, onChange } = {}) { this.pc = pc; this.on = onChange || (() => {}); this.state = 'none'; this.rests = {}; }
  async load() { this.key = await db.kget('webKey', '') || ''; }
  async start() { this.conf = await db.kget('webHelper', null); if (this.conf) { await this.ping(); setInterval(() => { if (this.state !== 'ok' && !document.hidden) this.ping(); }, 60000); } }
  get ok() { return this.state === 'ok'; }
  // どの道を使えるか。by：auto（直接が先、だめなら検索係）／ direct ／ pc
  get by() { return this.set?.webBy || 'auto'; }
  // 試す順。鍵を入れた所が先、あとは登録なしで使える所。上限に届いた所は休ませる
  engines() { const own = Object.keys(ENGINES).filter(n => ENGINES[n].key?.test(this.key || '')); return [...own, ...Object.keys(ENGINES).filter(n => ENGINES[n].open && !own.includes(n))]; }
  get rest() { const l = this.engines().map(n => this.rests[n] || 0); return Math.min(...l); }
  set rest(v) { this.rests = {}; if (v) for (const n of Object.keys(ENGINES)) this.rests[n] = v; }
  direct() { return this.by !== 'pc' && navigator.onLine !== false && !(this.rest > Date.now()); }
  ready() { return this.direct() || this.by !== 'direct' && this.helper(); }
  helper() { return this.pc?.on ? this.pc.state === 'ok' && !!this.pc.info?.web : this.ok; }
  async call(path, o = {}, signal) {
    const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Zero-Key': this.conf.key }, body: JSON.stringify(o), signal, targetAddressSpace: 'loopback', credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 403 ? '鍵が合いません。「pair-again.bat」でつなぎ直してください' : `検索係の返事：${r.status}`); return r.json();
  }
  async ping() { const old = this.state; try { this.about = await this.call('/ping', {}, AbortSignal.timeout?.(old === 'none' ? 60000 : 4000)); this.state = this.about.browser ? 'ok' : 'nobrowser'; this.why = ''; } catch (e) { this.state = 'off'; this.why = /鍵|返事/.test(e.message) ? e.message : ''; } if (old !== this.state) { M.log(`検索係：${this.state}`); this.on(); } return this.ok; }
  async pair(c) { this.conf = c; this.state = 'none'; const ok = await this.ping(); if (ok || this.state === 'nobrowser') await db.kset('webHelper', c); return ok; }
  async forget() { this.conf = null; this.state = 'none'; await db.kset('webHelper', null); this.on(); }
  async setKey(k) { this.key = String(k || '').trim().slice(0, 200); this.rest = 0; await db.kset('webKey', this.key); this.on(); }
  // ページから直接調べる。返ってくる短い文だけを使い、ページそのものは開かない。だめなら次の所で試す
  async ask(q, want, signal) {
    const whys = []; let empty = null;
    for (const n of this.engines()) {
      if (this.rests[n] > Date.now()) { whys.push(`${ENGINES[n].name}：回数の上限（${clock(this.rests[n])}ごろまで休み）`); continue; }
      try { const r = await this.one(n, q, want, signal); if (r.pages.length) return r; empty = r; } catch (e) { if (signal?.aborted) throw e; whys.push(`${ENGINES[n].name}：${e.message}`); M.log(`検索 ${ENGINES[n].name}：${e.message}`); }
    }
    this.whys = whys; if (empty) return empty; throw new Error(`調べられませんでした。${whys.join('／')}${this.key ? '' : '。無料の鍵を入れると直ることがあります'}`);
  }
  async one(n, q, want, signal) {
    const E = ENGINES[n], key = E.key?.test(this.key || '') ? this.key : '', t0 = performance.now(), ac = new AbortController(), stop = () => ac.abort(), t = setTimeout(stop, 15000); signal?.addEventListener('abort', stop, { once: true });
    try {
      let r, raw; try { r = await fetch(E.url, { method: 'POST', headers: { ...J, ...E.head(key) }, body: JSON.stringify(E.body(q)), signal: ac.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }); raw = await r.text(); }
      catch (e) { if (signal?.aborted) throw e; throw new Error(ac.signal.aborted ? '15秒待っても返事がありません' : navigator.onLine === false ? 'オフラインです' : 'つながりません'); }
      let j = null; try { j = JSON.parse(raw); } catch { for (const l of raw.split('\n')) if (l.startsWith('data:')) try { const x = JSON.parse(l.slice(5)); if (x.result || x.error) j = x; } catch {} }
      if ([402, 429, 432, 433].includes(r.status) || E.full?.(j)) { const s = +(j?.retry_after ?? j?.detail?.retry_after ?? r.headers.get('retry-after')); this.rests[n] = Date.now() + Math.min(24 * 36e5, Math.max(60000, (s > 0 ? s : 3600) * 1000)); this.on(); throw new Error(`回数の上限（${clock(this.rests[n])}ごろまで休み）`); }
      if (r.status === 401 || r.status === 403) throw new Error(key ? '鍵が合いません。設定の「ウェブ検索」で直してください' : 'この回線では登録なしの検索を断られました（VPNやプライベートリレーを切ると直ることがあります）');
      if (!r.ok || !j || E.bad?.(j)) throw new Error(`返事がおかしいです（${r.status}）`);
      const l = (E.rows(j) || []).map(x => ({ ...x, url: bare(x?.url), title: plain(x?.title), text: plain(x?.text) })).filter(x => x.url && x.text), top = l[0]?.score || 0; let sum = 0;
      const pages = l.filter(x => !(x.score < top * .5)).slice(0, want + 3).map(x => ({ title: x.title, url: x.url, text: x.text.slice(0, 600) })).filter(x => sum < 1500 && (sum += x.text.length)); // 短い文なら多めに、長ければ少なめに。頭脳が読む量を抑える
      return { q, results: l.map(x => ({ title: x.title, url: x.url, snip: x.text })), pages, note: l.length ? '' : '検索結果が見つかりませんでした', sec: Math.round((performance.now() - t0) / 100) / 10, via: E.name };
    } finally { clearTimeout(t); signal?.removeEventListener('abort', stop); }
  }
  // 失敗しても投げずに、理由を書いて返す。直接がだめなら、検索係があればそちらで調べる
  async search(q, want = 2, signal) {
    q = scrub(q); if (!q) return tidy({ note: '検索する言葉がありません' }); let why = '';
    if (this.direct()) try { const got = await this.ask(q, want, signal), r = tidy(got); if (r.pages.length || !this.helper() || this.by === 'direct') return this.did(r, got.via); why = r.note; } catch (e) { if (signal?.aborted) return { ...tidy({}), aborted: true }; why = e.message; }
    if (this.by === 'direct' || !this.helper()) return tidy({ note: why || (navigator.onLine === false ? '今はオフラインです' : this.rest > Date.now() ? '検索の回数の上限に届いているので、少し休んでいます' : '調べる手段がありません') });
    try { return this.did(tidy(this.pc?.on ? await this.pc.web(q, want, signal) : await this.call('/search', { q, want }, signal)), '検索係'); }
    catch (e) { if (signal?.aborted) return { ...tidy({}), aborted: true }; if (!this.pc?.on) this.ping(); return tidy({ note: why || (/鍵|返事|PC/.test(e.message) ? e.message : '検索係につながりませんでした。PCの検索係の窓が開いているか見てください') }); }
  }
  // スマホに頼まれた分。スマホは自分で直接調べられるので、ここでは検索係だけを使う
  async forPhone(q, want) { if (!this.ok) return { note: 'PCの検索係が動いていません' }; try { return tidy(await this.call('/search', { q: scrub(q), want })); } catch (e) { this.ping(); return { note: '検索係につながりませんでした' }; } }
  did(r, by) { this.last = { mb: r.mb, sec: r.sec, by, at: Date.now() }; M.log(`検索（${by}）${r.results.length}件 ${r.pages.length}ページ ${r.sec}秒 ${r.mb}MB`); return r; }
}
