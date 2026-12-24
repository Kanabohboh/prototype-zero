// 検索の窓口。道は2つある。
// 1. 直接：ページからそのまま使えるウェブ検索（Tavily）に、検索の言葉だけを送る。入れるものは無く、メモリもほとんど使わない。
//    登録なしだと1時間に使える回数に上限があるので、無料の鍵を入れて増やせる。
// 2. 検索係：PCで動く zero_search.py（別配布・入れた人だけ）が、Chromiumを一瞬だけ起こして調べる。スマホからは暗号化した通り道でPCに頼む。
// どちらも、受け取るのは質問に近い短い文だけなので、頭脳が読む量も増えない。
import * as db from '../db.js'; import * as M from '../models.js';
export const PORT = 47800;
export const readWeb = t => { const m = String(t).match(/#web=1\.(\d{4,5})\.([A-Za-z0-9_-]{20,64})$/); return m && +m[1] === PORT ? { key: m[2] } : null; };
// 検索の言葉から、連絡先のようなものを外す
export const scrub = q => String(q).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ').replace(/(?:\+?\d[\d-]{8,}\d)/g, ' ').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
const text = (s, n) => typeof s === 'string' ? s.slice(0, n) : '', link = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
export const tidy = r => ({ q: text(r?.q, 120), note: text(r?.note, 200), low: !!r?.low, blocked: !!r?.blocked, mb: +r?.mb || 0, sec: +r?.sec || 0, results: (Array.isArray(r?.results) ? r.results : []).slice(0, 8).map(x => ({ title: text(x?.title, 120), url: link(x?.url), snip: text(x?.snip, 300) })).filter(x => x.url), pages: (Array.isArray(r?.pages) ? r.pages : []).slice(0, 4).map(x => ({ title: text(x?.title, 120), url: link(x?.url), text: text(x?.text, 1000) })).filter(x => x.url && x.text) });
const API = 'https://api.tavily.com/search';
export class Web {
  constructor({ pc, onChange } = {}) { this.pc = pc; this.on = onChange || (() => {}); this.state = 'none'; }
  async load() { this.key = await db.kget('webKey', '') || ''; }
  async start() { this.conf = await db.kget('webHelper', null); if (this.conf) { await this.ping(); setInterval(() => { if (this.state !== 'ok' && !document.hidden) this.ping(); }, 60000); } }
  get ok() { return this.state === 'ok'; }
  // どの道を使えるか。by：auto（直接が先、だめなら検索係）／ direct ／ pc
  get by() { return this.set?.webBy || 'auto'; }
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
  // ページから直接調べる。返ってくる短い文だけを使い、ページそのものは開かない
  async ask(q, want, signal) {
    const t0 = performance.now(), cut = AbortSignal.timeout?.(15000), sig = signal && cut && AbortSignal.any ? AbortSignal.any([signal, cut]) : signal || cut;
    let r; try { r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(this.key ? { Authorization: 'Bearer ' + this.key } : { 'X-Tavily-Access-Mode': 'keyless' }) }, body: JSON.stringify({ query: q, max_results: 6, search_depth: 'basic' }), signal: sig, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }); }
    catch (e) { if (signal?.aborted) throw e; throw new Error(this.key ? '検索サービスにつながりませんでした。入れた鍵が違うか、電波が届いていません' : '検索サービスにつながりませんでした'); }
    if (!r.ok) { const j = await r.json().catch(() => ({})), full = r.status === 429 || r.status === 432 || r.status === 433; if (full) { const s = +(j.retry_after ?? j.retryAfter ?? j.detail?.retry_after ?? r.headers.get('retry-after')); this.rest = Date.now() + Math.min(24 * 36e5, Math.max(60000, (s > 0 ? s : 3600) * 1000)); this.on(); } throw new Error(full ? `検索の回数の上限に届きました（${new Date(this.rest).toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' })}ごろまで休み${this.key ? '' : '。無料の鍵を入れると増やせます'}）` : r.status === 401 || r.status === 403 ? '検索の鍵が合いません。設定の「ウェブ検索」で直してください' : `検索サービスの返事：${r.status}`); }
    const j = await r.json(), l = (Array.isArray(j.results) ? j.results : []).filter(x => typeof x?.content === 'string' && x.content.trim()), top = +l[0]?.score || 0, good = l.filter(x => !(+x.score < top * .5));
    return { q, results: l.map(x => ({ title: x.title, url: x.url, snip: x.content })), pages: good.slice(0, want + 1).map(x => ({ title: x.title, url: x.url, text: x.content.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim().slice(0, 700) })), note: l.length ? '' : '検索結果が見つかりませんでした', sec: Math.round((performance.now() - t0) / 100) / 10 };
  }
  // 失敗しても投げずに、理由を書いて返す。直接がだめなら、検索係があればそちらで調べる
  async search(q, want = 2, signal) {
    q = scrub(q); if (!q) return tidy({ note: '検索する言葉がありません' }); let why = '';
    if (this.direct()) try { const r = tidy(await this.ask(q, want, signal)); if (r.pages.length || !this.helper() || this.by === 'direct') return this.did(r, '直接'); why = r.note; } catch (e) { if (signal?.aborted) return { ...tidy({}), aborted: true }; why = e.message; }
    if (this.by === 'direct' || !this.helper()) return tidy({ note: why || (navigator.onLine === false ? '今はオフラインです' : this.rest > Date.now() ? '検索の回数の上限に届いているので、少し休んでいます' : '調べる手段がありません') });
    try { return this.did(tidy(this.pc?.on ? await this.pc.web(q, want, signal) : await this.call('/search', { q, want }, signal)), '検索係'); }
    catch (e) { if (signal?.aborted) return { ...tidy({}), aborted: true }; if (!this.pc?.on) this.ping(); return tidy({ note: why || (/鍵|返事|PC/.test(e.message) ? e.message : '検索係につながりませんでした。PCの検索係の窓が開いているか見てください') }); }
  }
  // スマホに頼まれた分。スマホは自分で直接調べられるので、ここでは検索係だけを使う
  async forPhone(q, want) { if (!this.ok) return { note: 'PCの検索係が動いていません' }; try { return tidy(await this.call('/search', { q: scrub(q), want })); } catch (e) { this.ping(); return { note: '検索係につながりませんでした' }; } }
  did(r, by) { this.last = { mb: r.mb, sec: r.sec, by, at: Date.now() }; M.log(`検索（${by}）${r.results.length}件 ${r.pages.length}ページ ${r.sec}秒 ${r.mb}MB`); return r; }
}
