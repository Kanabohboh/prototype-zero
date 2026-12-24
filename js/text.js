// 文字列の正規化・索引用の語の切り出し・トークン数の見積もり
export const norm = s => String(s ?? '').normalize('NFKC').toLowerCase();
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const RUN = /[a-z0-9][a-z0-9_+#.\-]*|[\u3400-\u9fff々]+|[\u30a0-\u30ffー]+|[\u3040-\u309f]+/g;
const STOP = new Set('the a an of to in is and or for on with it this that be are as by at from です ます する した して こと もの これ それ あれ ため よう とき 場合 など 作って 教えて ください 下さい'.split(' '));

// 索引と検索で同じ切り方を使う：英数字は単語、漢字は2文字ずつ、カタカナは丸ごと＋2文字ずつ
export function terms(text) {
  const out = [];
  for (const m of norm(text).matchAll(RUN)) {
    let w = m[0];
    const c = w.charCodeAt(0);
    if (c < 128) {
      w = w.replace(/[.\-+]+$/, m0 => m0.startsWith('+') ? m0 : '');
      if (w.length > 1 && w.length < 40 && !STOP.has(w)) out.push(w);
      else if (/^[a-z]$/.test(w) && (w === 'c' || w === 'r')) out.push(w);
      if (/[_\-.]/.test(w)) for (const p of w.split(/[_\-.]+/)) if (p.length > 2 && !STOP.has(p)) out.push(p);
    } else if (c >= 0x3040 && c <= 0x309f) {
      if (w.length >= 3 && w.length <= 6 && !STOP.has(w)) out.push(w);
    } else {
      if (w.length === 1) out.push(w);
      if (w.length > 2 && w.length <= 14) out.push(w);
      for (let i = 0; i + 1 < w.length; i++) out.push(w.slice(i, i + 2));
    }
  }
  return out;
}
// 自分で考えられるモデル（4Bくらいから）か
export const canThink = b => b?.kind !== 'over' && b?.kind !== 'cpu' && (b?.model?.rank ?? b?.rank ?? 0) >= 80;
export const termSet = t => new Set(terms(t));

// 質問を「語のまとまり」に分ける。どこにでも出る語は軽く、話題を表す語は重く見る
const PLAIN = new Set('何 誰 人 今 事 言 思 見 使 教 作 買 行 出 来 好 良 私 僕 俺 君 自 気 時 方 日 中 上 下 大 小 新 多 少 知 分 聞 話 合 入 持 取 決 始 変 違 直 悪 食 飲 最近 今日 昨日 明日 今度 元気 意味 理由 自分 時間 方法 名前 本当 普通 一番 簡単 全然 全部 最初 最後 大丈夫 必要 場所 結局 要 実際 相手 仕組 説明 詳 例 例えば 前 後 次 他 別 彼 彼女 お前 友達 学校 予定 感 所 物 食べ物 タイプ コツ おすすめ オススメ いい 言葉 質問 答え 問題 原因 危 早 速 高 低 長 短 強 弱 難 無理 下手 苦手 学問 出来事 勝手 毎日 結果 話題 しくみ どっち おいしく おいしい とは うまく うまい できない しない いらない つかない ならない わからない なりたい かっこいい かっこよく たくさん ちょっと しまった しよう どうし どうしよう なくなる なくて なった になる ている てしま'.split(' '));
// ひらがなの長い続きの中に埋もれた語（しててやけどしちゃった → やけど）。見出しかキーワードにある時だけ使う
export function hidden(text) {
  const out = new Set();
  for (const m of norm(text).matchAll(/[\u3040-\u309f]{4,}/g)) for (let n = 5; n >= 3; n--) for (let i = 0; i + n <= m[0].length; i++) { const t = m[0].slice(i, i + n); if (t !== m[0] && !STOP.has(t) && !PLAIN.has(t)) out.add(t); }
  return [...out].slice(0, 40);
}
export function units(text) {
  const out = [], seen = new Set();
  for (const m of norm(text).matchAll(RUN)) {
    const w = m[0]; if (seen.has(w)) continue; seen.add(w); const ts = terms(w); if (!ts.length) continue;
    const c = w.charCodeAt(0), hira = c >= 0x3040 && c <= 0x309f;
    out.push({ w, whole: ts.includes(w) ? w : ts[0], parts: ts.filter(t => t !== w), weight: hira || PLAIN.has(w) ? .15 : w.length === 1 && c > 127 ? .6 : 1, plain: hira || PLAIN.has(w) });
  }
  return out;
}
// 見出しとキーワードに合う度合い（0〜1）。tf は、その項目での語の重み（見出し5、キーワード4、本文1）
export function fitOf(us, tf, extra = 0, rare = () => 1) {
  const part = t => { const f = tf(t); return f >= 4 ? 1 : f > 0 ? .55 : 0; };
  let sum = extra, all = extra, anchor = extra, lost = 0;
  for (const u of us) { let m = part(u.whole); if (m < 1 && u.parts.length) m = Math.max(m, .85 * u.parts.reduce((s, t) => s + part(t), 0) / u.parts.length); const k = u.weight * rare(u); if (!m && !u.plain && u.w.length >= 3) lost = lost || 1; if (m === 1 && !u.plain && u.w.length >= 3) lost = -1; sum += k * m; all += k; if (!u.plain) anchor = Math.max(anchor, m); }
  return anchor >= .5 && all ? sum / all * (lost > 0 ? .85 : 1) : anchor * .4; // 話題の柱になる語が、その項目に全くない時は控えめに
}

// Qwen系トークナイザー向けの控えめな見積もり（多めに数えて文脈あふれを防ぐ）
export function estTokens(s) {
  let ascii = 0, wide = 0;
  for (let i = 0; i < s.length; i++) s.charCodeAt(i) < 0x2000 ? ascii++ : wide++;
  return Math.ceil(ascii / 3.1 + wide * 0.95);
}
export function cutToTokens(s, max) {
  if (estTokens(s) <= max) return s;
  let lo = 0, hi = s.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; estTokens(s.slice(0, mid)) <= max ? lo = mid : hi = mid - 1; }
  const cut = s.slice(0, lo), nl = cut.lastIndexOf('\n');
  return nl > lo * 0.6 ? cut.slice(0, nl) : cut;
}
export function hash32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

export async function gz(str) {
  if (typeof CompressionStream === 'undefined') return { t: str };
  const s = new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'));
  return { z: await new Response(s).arrayBuffer() };
}
export async function ungz(r) {
  if (r.t !== undefined) return r.t;
  return new Response(new Blob([r.z]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
export async function sha(str) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(d)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

// 覚えることは「僕は〜」のままにせず、「ユーザーは〜」と、誰の話かが分かる形にして残す。そのままだと、ゼロが自分の話だと思い込む
const NB = '(?<![一-龠ァ-ヶa-zA-Zぁ-ん])', PT = '(?=(?:たち|達|ら)?(?:の|が|は|も|に|を|って|と|的|、|$))';
const ME = new RegExp(`(?:(?:${NB}|(?<=[のはがをにでともて]))(?:僕|俺|私|自分)${PT})|(?:${NB}(?:ぼく|おれ|わたし|わたくし|あたし)${PT})|(?:${NB}うち(?=の|は|が|も))`, 'g'), YOU = new RegExp(`(?:${NB}|(?<=[のはがをにでともて]))(?:お前|君|貴方)${PT}|${NB}(?:おまえ|きみ|あなた|キミ)${PT}`, 'g');
export const theirs = t => String(t).replace(YOU, 'ゼロ').replace(ME, 'ユーザー');
// メモリーに入れる文。主語が無ければ「ユーザーは／ユーザーの」を補う
const MINE = /^(妻|夫|母|父|兄|弟|姉|妹|娘|息子|祖父|祖母|家族|彼女|彼氏|友達|親友|名前|本名|あだ名|誕生日|年齢|職業|出身|趣味|特技|夢|目標|血液型|身長|体重|最寄り|予定|専攻|学校|会社|職場|バイト先?|犬|猫|ペット|好物|推し|口癖|住所|家|部屋|車|pc|パソコン|スマホ)(は|が|の|に|も)|^(一番|いちばん)?(大?好き|嫌い|苦手|得意)な/i;
export const aboutUser = t => {
  const s = theirs(String(t).trim().replace(/^(ねえ|あのね|えっと|ちなみに|実は|そういえば|あと)[、, ]*/, '')); if (!s || /ユーザー|ゼロ/.test(s)) return s;
  const noun = /^[^はがを、。\s]{1,16}は/.test(s) && !/^(今日|昨日|明日|今|最近|来週|来月|来年|今週|今月|今年|普段|いつも|昔|前)/.test(s) && !/(好き|嫌い|苦手|得意|[るたいうくすむぬぶつぐ])(だ|です|なん|よ|ね|な|わ|の)*[。.!！]*$/.test(s);
  return (MINE.test(s) || noun ? 'ユーザーの' : 'ユーザーは') + s;
};
// 本人に見せる時の言い方に戻す
export const toYou = t => String(t).replace(/ゼロ(?=(?:の|が|は|も|に|を|って|と))/g, '私').replace(/ユーザー(?=(?:の|が|は|も|に|を|って|と|的|、|$))/g, 'あなた');
