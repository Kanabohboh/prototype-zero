// オンライン時だけ使う検索。送るのは検索語だけで、会話・記憶・カセット・ファイルは送らない。
import { norm, clip } from './text.js';
export function wikiQuery(text) { // 検索語は「ユーザー本人の今の発言」からしか作らない
  const s = text.replace(/[?？。!！\s]+$/g, '').trim(); let m;
  const strip = x => x.replace(/^(ねえ|ゼロ|じゃあ|あと|ちょっと|ウィキペディアで|Wikipediaで|wikipediaで|ネットで|オンラインで)[、,\s]*/i, '').replace(/(について|のこと|を|は|って|の意味|に関して)$/g, '').replace(/^「(.+)」$/, '$1').trim();
  if (m = s.match(/^(.+?)(?:について|のこと|を|って)?(?:ウィキペディア|Wikipedia|ネット|オンライン)?で?(?:調べて|検索して|ググって|しらべて)(?:みて|ほしい|ください|くれる?|よ|ね)*$/i)) return { q: clip(strip(m[1]), 60), explicit: true };
  if (m = s.match(/^(.{1,40}?)(?:とは|って(?:何|なに|なん|誰|だれ|どういう(?:意味|もの|こと))|は何|とは何|の意味は|って何者)(?:ですか|でしょうか|なの|か|だっけ|のこと)*$/)) { const q = strip(m[1]); if (q && !/^(これ|それ|あれ|私|僕|俺|君|あなた|ゼロ|今日|今)/.test(q)) return { q, explicit: false }; }
  if (m = s.match(/^(.{1,30}?)(?:について)(?:詳しく)?(?:教えて|知りたい|説明して)(?:ください|ほしい)*$/)) { const q = strip(m[1]); if (q && !/^(これ|それ|あれ|私|僕|俺)/.test(q)) return { q, explicit: false }; }
  return null;
}
export async function wikiSearch(q, { lang = 'ja', signal } = {}) {
  if (!navigator.onLine) return { offline: true };
  const u = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  u.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'search', gsrsearch: q, gsrlimit: '4', gsrnamespace: '0', prop: 'extracts|info|pageprops', exintro: '1', explaintext: '1', exlimit: 'max', inprop: 'url', ppprop: 'disambiguation', redirects: '1' });
  const c = new AbortController(), tm = setTimeout(() => c.abort(), 9000); signal?.addEventListener('abort', () => c.abort());
  let j;
  try { const r = await fetch(u, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('HTTP ' + r.status); j = await r.json(); }
  catch (e) { return signal?.aborted ? { aborted: true } : { failed: e.name === 'AbortError' ? '時間切れ' : 'つながりませんでした' }; }
  finally { clearTimeout(tm); }
  const nq = norm(q).replace(/\s/g, '');
  const pages = (j.query?.pages || []).filter(p => p.extract && !p.pageprops?.disambiguation).map(p => { const t = norm(p.title).replace(/\s/g, ''); return { title: p.title, url: p.canonicalurl || p.fullurl, text: p.extract.replace(/\n{2,}/g, '\n').trim(), s: (t === nq ? 10 : t.startsWith(nq) || nq.startsWith(t) ? 5 : t.includes(nq) ? 3 : 0) - p.index * .5 }; }).sort((a, b) => b.s - a.s);
  if (!pages.length) return { none: true };
  return { page: pages[0], others: pages.slice(1, 3) };
}
export const firstSentences = (t, n = 3, max = 260) => { let o = ''; for (const s of t.replace(/（[^（）]{0,80}）/g, '').split(/(?<=。)/).slice(0, n)) { if (o && (o + s).length > max) break; o += s; } return clip(o.trim(), max + 60); };
