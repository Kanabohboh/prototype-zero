// ゼロ語：日本語の短い文で、ゲーム・アプリ・クイズ・スライドを書くための、ゼロ専用の小さな言語。
// 小さいモデルに長いHTMLを書かせる代わりに、これを書かせる。読み取った結果はただのデータで、書かれた文がそのままプログラムとして走ることは無い。
// parse(文) → { kind, title, ..., errs:[{l,m}], notes:[] }   errs があれば、行番号と直し方つきで書き手（モデルか人）に返す
import { emojiOf } from './words.js';
const nk = s => s.normalize('NFKC').replace(/[〜～]/g, '〜').replace(/\u00a0/g, ' ');
// かっこと「」の外にある読点だけで分ける
const parts = s => { const o = []; let d = 0, q = 0, b = ''; for (const c of s) { if ('「『'.includes(c)) q++; else if ('」』'.includes(c)) q = Math.max(0, q - 1); else if (!q && c === '(') d++; else if (!q && c === ')') d = Math.max(0, d - 1); if (!q && !d && /[、,]/.test(c)) { o.push(b); b = ''; } else b += c; } o.push(b); return o.map(x => x.trim()).filter(Boolean); };
const EMO = /(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*|[\u{1F1E6}-\u{1F1FF}]{2})/u;
export const KINDS = { ゲーム: 'game', アプリ: 'app', ツール: 'app', クイズ: 'quiz', スライド: 'slides', プレゼン: 'slides' };
const HEAD = /^\s*(?:#+\s*)?(ゲーム|アプリ|ツール|クイズ|スライド|プレゼン)\s*[:]?\s*[「『"](.+?)[」』"]\s*$/;
export const COLORS = { 赤: '#e5484d', 青: '#3b82f6', 緑: '#1f9d63', 黄: '#d9a406', オレンジ: '#ea7317', 紫: '#8b5cf6', ピンク: '#e255a1', 水色: '#0ea5c6', 茶: '#a16207', 黒: '#3a3f4b', 灰: '#64748b', グレー: '#64748b', 藍: '#4458d8', 金: '#b98a17' };
const colorOf = t => COLORS[Object.keys(COLORS).find(k => t.includes(k))] || (t.match(/#[0-9a-f]{6}\b/i) || [])[0];
// 似た名前を探す（「ほし」と「星」のような違いは救えないが、書き間違いは救える）
const kana = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96)).replace(/[\s「」・ー]/g, ''); // りんご と リンゴ は同じものとして読む
const near = (a, list) => list.map(b => { const A = new Set(a), c = [...b].filter(x => A.has(x)).length; return [c / Math.max(a.length, b.length), b]; }).sort((x, y) => y[0] - x[0])[0];
// モデルの返事から、ゼロ語の部分だけを取り出す
export function extract(t) {
  const f = [...t.matchAll(/(`{3,})[^\n]*\n([\s\S]*?)(?:\n\1|$)/g)].map(m => m[2]).find(x => x.split('\n').some(l => HEAD.test(nk(l)))), s = f ?? t, L = s.split('\n'), i = L.findIndex(l => HEAD.test(nk(l))); return i < 0 ? '' : L.slice(i).join('\n').replace(/\n(`{3,})[^\n]*[\s\S]*$/, x => /スライド|プレゼン/.test(L[i]) ? x : '').trimEnd();
}
export function parse(src) {
  const raw = String(src).replace(/\r/g, '').split('\n'), hi = raw.findIndex(l => l.trim()), h = nk(raw[hi] || '').match(HEAD), errs = [], notes = [];
  if (!h) return { kind: '', errs: [{ l: hi + 1 || 1, m: '1行目は、ゲーム「名前」・アプリ「名前」・クイズ「名前」・スライド「名前」のどれかで始めます' }], notes };
  const kind = KINDS[h[1]], base = { kind, title: h[2].trim(), src: raw.slice(hi).join('\n'), errs, notes }, body = raw.slice(hi + 1).map((t, i) => ({ t, l: hi + i + 2 })); return kind === 'slides' ? slides(base, body) : (kind === 'game' ? game : kind === 'quiz' ? quiz : app)(base, body.map(x => ({ l: x.l, t: nk(x.t).replace(/^\s*(?:[-*・]\s+)?/, '').replace(/\s*(?:\/\/|※).*$/, '').trim() })).filter(x => x.t && !/^(#|`{3})/.test(x.t)));
}
const num = (t, d) => { const m = String(t).match(/-?\d+(?:\.\d+)?/); return m ? +m[0] : d; };
const SPD = [[/とても遅|すごく遅|ゆっくり/, .45], [/とても(速|早|はや)|すごく(速|早|はや)|超/, 2.1], [/遅|おそ/, .65], [/速|早|はや/, 1.5], [/ふつう|普通/, 1]], SIZ = [[/とても大|すごく大|巨大/, 2.3], [/とても小|すごく小|極小/, .5], [/大/, 1.5], [/小/, .7], [/ふつう|普通|中/, 1]], word = (t, T, lo, hi) => { for (const [r, v] of T) if (r.test(t)) return v; const n = num(t, NaN); return n >= lo && n <= hi ? n : null; };

/* ================= ゲーム ================= */
const ROLE = { 自分: 'me', 主人公: 'me', プレイヤー: 'me', てき: 'foe', 敵: 'foe', 物: 'item', もの: 'item', アイテム: 'item', 味方: 'item', 壁: 'wall', 床: 'wall' };
const SKY = ['夜空', '宇宙', '空', '海', '森', '草原', '砂漠', '雪', '街', '夕焼け', '洞窟', '教室', '黒', '白'];
const MOVE_ME = [[/ジャンプ|とぶだけ|跳/, 'jump'], [/飛|はばた|とぶ/, 'flap'], [/上下左右|自由|四方|八方|どこでも/, 'free'], [/左右|横/, 'x'], [/上下|縦/, 'y'], [/なし|動かない|とま|止ま/, 'none']];
const MOVE = [[/追|おいか/, 'chase'], [/逃|にげ/, 'flee'], [/はね|跳ね|反射|バウンド/, 'bounce'], [/ゆれ|揺れ|ジグザグ|ふらふら|くねくね/, 'sway'], [/うろうろ|ランダム|ばらばら|気まぐれ/, 'roam'], [/隊列|行進|そろって/, 'march'], [/往復|行ったり来たり|左右|横/, 'patrol'], [/とま|止ま|動かない|なし|じっと/, 'still'], [/まっすぐ|直進|落ち|進/, 'go']];
const FROM = [[/ならぶ|並ぶ|並べ|\d+\s*[x×*]\s*\d+/, 'grid'], [/四方|まわり|周り|いろいろな方向/, 'any'], [/上から/, 'top'], [/下から/, 'bottom'], [/右から/, 'right'], [/左から/, 'left'], [/どこか|ランダム|あちこち|好きな所/, 'spot'], [/真ん中|中央|まんなか/, 'mid'], [/^上/, 'atop'], [/^下|手前/, 'abot'], [/^右/, 'aright'], [/^左/, 'aleft']];
const pickT = (t, T) => T.find(([r]) => r.test(t))?.[1];
function game(P, L) {
  Object.assign(P, { wide: false, sky: '夜空', time: 0, life: 0, goal: 0, vars: {}, defs: [], rules: [], help: '' }); const { errs, notes } = P, err = (l, m) => errs.push({ l, m }), rl = [];
  for (const { t, l } of L) {
    let m;
    if (m = t.match(/^(自分|主人公|プレイヤー|てき|敵|物|もの|アイテム|味方|壁|床)\s*[「『"](.+?)[」』"]\s*(.*)$/)) {
      const role = ROLE[m[1]], d = { n: m[2].trim(), role, e: '', l, sp: 1, sz: 1 }; let r = m[3]; const em = r.match(EMO) || d.n.match(EMO); if (em) { d.e = em[0]; r = r.replace(em[0], ' '); d.n = d.n.replace(em[0], '').trim() || em[0]; }
      if (P.defs.some(x => x.n === d.n)) { notes.push(`「${d.n}」が2回あったので、先に書いた方を使いました`); continue; } if (role === 'me' && P.defs.some(x => x.role === 'me')) { err(l, '自分は1つだけです'); continue; }
      for (const x of r.matchAll(/(たまの?間隔|弾の?間隔|動き|うごき|速さ|はやさ|スピード|大きさ|サイズ|出方|出る所|位置|間隔|数|たま|弾|体力|HP|色|消える|向き)\s*[=:]\s*([^=:]*?)(?=\s*[、,]?\s*(?:たまの?間隔|弾の?間隔|動き|うごき|速さ|はやさ|スピード|大きさ|サイズ|出方|出る所|位置|間隔|数|たま|弾|体力|HP|色|消える|向き)\s*[=:]|$)/gi)) prop(d, x[1], x[2].trim(), l);
      P.defs.push(d); continue;
    }
    if (m = t.match(/^(動き|速さ|大きさ|出方|位置|間隔|数|たま|弾|体力|消える)\s*[=:]\s*(.+)$/)) { const d = P.defs.at(-1); if (d) { prop(d, m[1], m[2], l); continue; } }
    if (/(→|->|=>|⇒)/.test(t)) { const [a, ...b] = t.split(/\s*(?:→|->|=>|⇒)\s*/); rl.push({ l, a: a.trim(), b: b.join('、').trim() }); continue; }
    if (m = t.match(/^(説明|画面|時間|ライフ|いのち|命|残り|目標|数|変数|色|背景|操作|きまり|ルール|登場|遊び方)\s*(?:[:=]\s*|\s(?=\d))(.*)$/)) {
      const v = m[2].trim(); if (/説明|操作|遊び方/.test(m[1])) P.help = (P.help ? P.help + ' ' : '') + v; else if (/画面|背景/.test(m[1])) { if (/横/.test(v)) P.wide = true; const s = SKY.find(s => v.includes(s)); if (s) P.sky = s; else if (v && !/縦|横/.test(v)) notes.push(`背景「${v}」は無いので、夜空にしました`); } else if (m[1] === '時間') P.time = Math.max(0, num(v, 0) * (/分/.test(v) ? 60 : 1)); else if (/ライフ|いのち|命|残り/.test(m[1])) P.life = Math.max(1, Math.min(99, num(v, 3))); else if (m[1] === '目標') P.goal = num(v, 0); else if (/数|変数/.test(m[1])) for (const x of v.matchAll(/([^\s=、,]+)\s*=\s*(-?\d+)/g)) P.vars[x[1]] = +x[2]; else if (m[1] === '色') P.accent = colorOf(v); continue;
    }
    if (m = t.match(/^(.+?(?:たら|ごとに|れば|なら|と|時))\s*[、,]\s*(.+)$/)) { rl.push({ l, a: m[1], b: m[2] }); continue; }
    err(l, `「${t.slice(0, 30)}」の意味が分かりません。設定・登場するもの・「〜たら → 〜」のどれかの形で書きます`);
  }
  function prop(d, k, v, l) {
    if (/^(動き|うごき|向き)$/.test(k)) { const x = pickT(v, d.role === 'me' ? MOVE_ME : MOVE); if (x) d.mv = x; else err(l, `動き「${v}」は使えません。${d.role === 'me' ? '左右・上下・上下左右・ジャンプ・飛ぶ・なし' : 'まっすぐ・追いかける・逃げる・はねる・ゆれる・うろうろ・往復・隊列・とまる'}から選びます`); }
    else if (/速さ|はやさ|スピード/.test(k)) { const x = word(v, SPD, .1, 5); if (x) d.sp = x; else err(l, `速さ「${v}」は使えません。遅い・ふつう・速い・とても速い、か0.5〜3の数字です`); }
    else if (/大きさ|サイズ/.test(k)) { const x = word(v, SIZ, .3, 5); if (x) d.sz = x; else err(l, `大きさ「${v}」は使えません。小さい・ふつう・大きい、か0.5〜3の数字です`); }
    else if (/出方|出る所|位置/.test(k)) { const x = pickT(v, FROM); if (!x) return err(l, `出方「${v}」は使えません。上から・下から・右から・左から・四方から・どこか・ならぶ 6x3・真ん中・上・下・右・左から選びます`); d.from = x; if (x === 'grid') { const g = v.match(/(\d+)\s*[x×*]\s*(\d+)/); d.cols = Math.min(12, g ? +g[1] : 6); d.rows = Math.min(8, g ? +g[2] : 3); } }
    else if (/たま|弾/.test(k) && /間隔/.test(k)) d.fgap = Math.max(.1, num(v, .4)); else if (/間隔/.test(k)) d.gap = Math.max(.15, num(v, 1)); else if (k === '数') d.max = Math.max(1, Math.min(60, num(v, 5)));
    else if (/たま|弾/.test(k)) { if (/なし|無し/.test(v)) return; d.shot = /自分|ねら|狙|敵|てき/.test(v) ? 'aim' : /下/.test(v) ? 'down' : /右/.test(v) ? 'right' : /左/.test(v) ? 'left' : /上/.test(v) ? 'up' : d.role === 'me' ? 'up' : 'aim'; } else if (/体力|HP/i.test(k)) d.hp = Math.max(1, num(v, 1)); else if (k === '消える') d.ttl = Math.max(.2, num(v, 1.5)); else if (k === '色') d.col = colorOf(v);
  }
  const names = () => P.defs.map(d => d.n), by = n => { n = n.replace(/^(すべての|全部の|ぜんぶの|その|当たった|ふれた)/, '').replace(/(たち|全部|ぜんぶ|すべて)$/, '').trim(); let i = P.defs.findIndex(d => d.n === n); if (i < 0) i = P.defs.findIndex(d => kana(d.n) === kana(n) || d.e && d.e === n); if (i >= 0) return i; if (/^(自分|主人公|プレイヤー)$/.test(n)) return P.defs.findIndex(d => d.role === 'me'); if (/^(てき|敵)$/.test(n)) { const f = P.defs.map((d, i) => d.role === 'foe' ? i : -1).filter(i => i >= 0); if (f.length === 1) return f[0]; } if (/^(自分の)?(たま|弾)$/.test(n)) return -2; if (/^(てき|敵)の(たま|弾)$/.test(n)) return -3; return -1; };
  const who = (n, l) => { const i = by(n); if (i === -1 || i === undefined) { const all = names().map(b => near(n, [b])).sort((p, q) => q[0] - p[0]), x = all[0]; if (x && x[0] >= .5 && (all[1]?.[0] || 0) < x[0] - .15) { if (!notes.some(z => z.includes(`「${n}」は`))) notes.push(`「${n}」は「${x[1]}」のことだと読みました`); return P.defs.findIndex(d => d.n === x[1]); } err(l, `「${n}」というものは作られていません。${names().length ? `あるのは：${names().join('、')}${x && x[0] >= .5 ? `。「${x[1]}」のことですか？` : ''}` : 'まず、自分「名前」や てき「名前」の行を書きます'}`); return null; } return i; };
  const act = (s, l, hit) => {
    s = s.replace(/[。!]+$/, '').trim(); let m; if (!s) return null; const v = '(点|得点|スコア|ポイント|ライフ|いのち|命|時間|残り時間|レベル|[^\\s+\\-=を「」]{1,12}?)'; const key = k => /点|スコア|ポイント/.test(k) ? '点' : /ライフ|いのち|命/.test(k) ? 'ライフ' : /時間/.test(k) ? '時間' : k;
    if (m = s.match(/^[「『"](.+?)[」』"](?:と|を)?(?:言う|出す|表示|しゃべる)?(?:する)?$/)) return ['say', m[1]];
    if (/^(勝ち|クリア|ゲームクリア|成功|勝つ)(にする|になる)?$/.test(s)) return ['win']; if (/^(負け|ゲームオーバー|おわり|終わり|終了|失敗|負ける)(にする|になる)?$/.test(s)) return ['lose']; if (/^(画面が?)?(ゆれる|揺れる|ゆらす|揺らす)$/.test(s)) return ['shake']; if (/^(画面が?)?(光る|光らせる|フラッシュ)$/.test(s)) return ['flash']; if (/^音/.test(s)) return ['beep'];
    if (/^はね(返|かえ)(る|す)$/.test(s)) return hit ? ['back', hit[0]] : ['back', -1];
    if ((m = s.match(new RegExp(`^${v}\\s*(?:を|が|は)?\\s*([+\\-＋−])\\s*(\\d+)(?:点|する|ふやす|増やす|へらす|減らす)?$`))) || (m = s.match(new RegExp(`^${v}\\s*(?:を|が)\\s*(\\d+)(?:点|つ|秒)?\\s*(ふや|増や|ふえ|増え|たす|足す|へら|減ら|へる|減る|引)`))) && (m = [0, m[1], /へ|減|引/.test(m[3]) ? '-' : '+', m[2]])) { const k = key(m[1]); if (!/^(点|ライフ|時間|レベル)$/.test(k) && !(k in P.vars)) P.vars[k] = 0; return ['add', k, (/[-−]/.test(m[2]) ? -1 : 1) * +m[3]]; }
    if (m = s.match(new RegExp(`^${v}\\s*(?:=|を)\\s*(-?\\d+)\\s*(?:にする|に(?:戻す|もどす))?$`))) { const k = key(m[1]); if (!/^(点|ライフ|時間|レベル)$/.test(k) && !(k in P.vars)) P.vars[k] = 0; return ['set', k, +m[2]]; }
    if (m = s.match(/^(すべての|全部の|ぜんぶの)?(.+?)を?\s*(全部|ぜんぶ|すべて)?\s*(消す|消える|けす|こわす|壊す|倒す|たおす|取る|食べる|なくす)$/)) { const n = m[2].replace(/(が|を)$/, ''), i = who(n, l); return i === null ? null : ['kill', i, m[1] || m[3] ? 1 : 0]; }
    if (m = s.match(/^(.+?)を?\s*(?:(\d+)\s*(?:つ|個|匹|体|こ)?)?\s*(?:出す|出る|ふやす|増やす|作る|生む)$/)) { const i = who(m[1].replace(/(が|を)$/, ''), l); return i === null ? null : ['spawn', i, Math.min(20, +(m[2] || 1))]; }
    if (m = s.match(/^(.+?)[をが]\s*(?:もっと|少し)?\s*(速く|早く|はやく|遅く|おそく|大きく|小さく)(する|なる)?$/)) { const i = who(m[1], l); return i === null ? null : ['mul', i, /速|早|はや|遅|おそ/.test(m[2]) ? 'sp' : 'sz', /速|早|はや|大/.test(m[2]) ? 1.25 : .8]; }
    if (m = s.match(/^(.+?)を?\s*(?:最初の(?:所|場所|位置)に|元の(?:所|場所|位置)に|真ん中に)?\s*(戻す|もどす|戻る)$/)) { const i = who(m[1].replace(/を$/, ''), l); return i === null ? null : ['home', i]; }
    if (m = s.match(/^(.+?)[をが]\s*はね(?:返|かえ)/)) { const i = who(m[1], l); return i === null ? null : ['back', i]; }
    err(l, `「${s.slice(0, 24)}」という動作は使えません。点+10・ライフ-1・○○を消す・○○を出す・○○を速くする・○○を戻す・はね返る・「文」と言う・ゆれる・光る・勝ち・負け、から選びます`); return null;
  };
  for (const { l, a, b } of rl) {
    let c = null, m, hit = null; const s = a.replace(/^もし\s*/, '').replace(/[、,]$/, '').trim();
    if (m = s.match(/^(.+?)(?:を|が)\s*(?:タップ|クリック|タッチ|押|たたい|叩い)/)) { const i = who(m[1], l); if (i === null) continue; c = ['tap', i]; hit = [i]; }
    else if (/^(時間が?|残り時間が?)(切れ|なくな|0|終わ)/.test(s) || /^時間切れ/.test(s)) c = ['timeup'];
    else if (m = s.match(/^(\d+(?:\.\d+)?)\s*(秒|分)\s*(たっ|経っ|過ぎ|すぎ)/)) c = ['at', +m[1] * (m[2] === '分' ? 60 : 1)]; else if (m = s.match(/^(\d+(?:\.\d+)?)\s*(秒|分)\s*(ごと|おき|毎)/)) c = ['every', Math.max(.3, +m[1] * (m[2] === '分' ? 60 : 1))];
    else if (/^(最初|はじ|始ま|スタート)/.test(s)) c = ['at', 0];
    else if (m = s.match(/^(点|得点|スコア|ポイント|ライフ|いのち|命|レベル|時間)\s*(?:が|は)?\s*(-?\d+)\s*(?:点|個|つ)?\s*(以上|以下|未満|より|に|を|まで)?/) || s.match(/^(\S+?)\s*が\s*(-?\d+)\s*(?:点|個|つ)?\s*(以上|以下|未満|より|に|を|まで)/)) { const k = /点|スコア|ポイント/.test(m[1]) ? '点' : /いのち|命|ライフ/.test(m[1]) ? 'ライフ' : m[1], n = +m[2]; if (!/^(点|ライフ|レベル|時間)$/.test(k) && !(k in P.vars)) { err(l, `「${k}」という数は作られていません。使うなら「数：${k}=0」の行を足します`); continue; } c = ['val', k, /以下|未満/.test(m[3] || '') || k === 'ライフ' && n <= 1 ? '<=' : '>=', n]; }
    else if (m = s.match(/^(.+?)が?\s*(?:全部|ぜんぶ|すべて|全て)\s*(?:消え|なくな|いなくな|倒)/) || s.match(/^(?:全部の|すべての|ぜんぶの)(.+?)(?:が|を)\s*(?:消|なくな|いなくな|倒)/)) { const i = who(m[1], l); if (i === null) continue; c = ['none', i]; }
    else if (m = s.match(/^(.+?)が\s*(?:画面の)?(下|上|左|右|外|端|はし|地面)(?:まで|の外)?\s*(?:に|へ|から|まで)?\s*(?:落ち|出|着|届|行|来|消|ぶつか|当|あた|たど)/)) { const i = who(m[1], l); if (i === null) continue; c = ['edge', i, { 下: 'b', 地面: 'b', 上: 't', 左: 'l', 右: 'r' }[m[2]] || '*']; hit = [i]; }
    else if (m = s.match(/^(.+?)(?:が|は|と|で)\s*(.+?)\s*(?:に|と|へ|を|が)\s*(?:ふれ|触れ|当た|あた|当て|ぶつか|さわ|触|かさな|重な|食べ|取|とっ|届|乗|のっ|くっつ)/)) { let i, j; if (by(m[1]) === -3 && by(m[2]) === -1 && P.defs.some(d => d.role === 'me')) { i = -3; j = P.defs.findIndex(d => d.role === 'me'); } else { i = who(m[1], l); j = who(m[2], l); } if (i === null || j === null) continue; c = ['hit', i, j]; hit = [i, j]; }
    if (!c) { err(l, `「${s.slice(0, 30)}」という条件は使えません。「○○が ○○ にふれたら」「○○をタップしたら」「○○が 下 に落ちたら」「点が 100 になったら」「10秒ごとに」「○○が全部消えたら」の形で書きます`); continue; }
    const A = parts(b).map(x => act(x, l, hit)).filter(Boolean); if (A.length) P.rules.push({ c, a: A, l }); else if (!errs.some(e => e.l === l)) err(l, '→ の右に、起きることを書きます');
  }
  /* ---- 足りない所を補う ---- */
  const me = P.defs.find(d => d.role === 'me'), mi = P.defs.indexOf(me), tap = P.rules.some(r => r.c[0] === 'tap'); if (!P.defs.length) err(1, '登場するものがありません。自分「名前」絵文字 動き=左右 のように書きます'); else if (!me && !tap) err(1, '自分「名前」の行がありません。動かすものを1つ作るか、「○○をタップしたら」のきまりを書きます');
  const FACE = { me: '🙂', foe: '👾', item: '⭐', wall: '🧱' }; for (const d of P.defs) { d.e ||= emojiOf(d.n) || FACE[d.role]; if (d.role === 'me') { d.mv ||= P.wide ? 'free' : 'x'; d.from ||= { jump: 'aleft', flap: 'aleft', x: 'abot', y: 'aleft' }[d.mv] || 'mid'; } else { const jumpy = me && /jump|flap/.test(me.mv); d.from ||= d.role === 'wall' ? 'mid' : d.mv === 'bounce' ? 'mid' : jumpy ? 'right' : tap && !me ? 'spot' : d.mv === 'march' ? 'grid' : /chase|flee|roam|still|patrol/.test(d.mv || '') ? 'spot' : 'top'; if (d.from === 'grid' && !d.cols) { d.cols = 6; d.rows = 3; } const flow = /^(top|bottom|left|right|any)$/.test(d.from); d.mv ||= flow ? 'go' : 'still'; if (flow && !d.gap) d.gap = d.role === 'foe' ? 1 : 1.4; if (d.from === 'spot' && !d.gap && d.mv !== 'bounce') d.gap = tap ? .9 : 1.5; if (d.from === 'spot' && !d.max && d.mv !== 'bounce') d.max = tap ? 4 : d.mv === 'still' ? 3 : 4; if (tap && !me && !d.ttl && d.mv === 'still' && d.from === 'spot') d.ttl = 1.6; if (d.role === 'foe' && !P.rules.some(r => r.c[0] === 'hit' && r.c.includes(P.defs.indexOf(d)) && r.c.includes(mi)) && me && !P.rules.some(r => r.c.includes(P.defs.indexOf(d)))) { P.rules.push({ c: ['hit', mi, P.defs.indexOf(d)], a: [['add', 'ライフ', -1], ['kill', P.defs.indexOf(d), 0], ['shake']], l: d.l }); notes.push(`「${d.n}」にふれたらライフが減る、というきまりを足しました`); } } }
  // 取るものに、きまりが1つも無ければ、取ると点が入るようにする
  for (const [i, d] of P.defs.entries()) if (d.role === 'item' && !P.rules.some(r => r.c.includes(i) && /hit|tap|edge/.test(r.c[0]))) { P.rules.push(me ? { c: ['hit', mi, i], a: [['add', '点', 10], ['kill', i, 0]], l: d.l } : { c: ['tap', i], a: [['add', '点', 10], ['kill', i, 0]], l: d.l }); notes.push(`「${d.n}」を取ったら点が入る、というきまりを足しました`); }
  if (me?.shot && !P.rules.some(r => r.c.includes(-2))) { for (const [i, d] of P.defs.entries()) if (d.role === 'foe') P.rules.push({ c: ['hit', -2, i], a: [['add', '点', 10], ['kill', i, 0]], l: d.l }); notes.push('たまが敵に当たったら点が入る、というきまりを足しました'); } if (P.defs.some(d => d.role !== 'me' && d.shot) && me && !P.rules.some(r => r.c.includes(-3))) P.rules.push({ c: ['hit', mi, -3], a: [['add', 'ライフ', -1], ['shake']], l: 0 });
  const uses = P.rules.some(r => r.a.some(a => a[1] === 'ライフ')); if (uses && !P.life) P.life = 3; if (P.life && !P.rules.some(r => r.c[0] === 'val' && r.c[1] === 'ライフ')) P.rules.push({ c: ['val', 'ライフ', '<=', 0], a: [['lose']], l: 0 }); if (P.goal && !P.rules.some(r => r.a.some(a => a[0] === 'win'))) P.rules.push({ c: ['val', '点', '>=', P.goal], a: [['win']], l: 0 });
  if (!P.time && !P.rules.some(r => r.a.some(a => /win|lose/.test(a[0])))) { P.time = 60; notes.push('終わりが無かったので、60秒にしました'); } if (P.defs.length && !errs.length && !P.rules.some(r => r.a.some(a => a[0] === 'add' && a[2] > 0 || a[0] === 'win'))) err(1, '点が入るきまりがありません。「○○が ○○ にふれたら → 点+10、○○を消す」のように書きます');
  return P;
}

/* ================= 式 ================= */
export const FN = { 合計: 1, 平均: 1, 最大: 1, 最小: 1, 件数: 1, 四捨五入: 1, 切り上げ: 1, 切り捨て: 1, もし: 1, 乱数: 1, くじ: 1, 日数: 1, 今日: 1, ルート: 1, 絶対値: 1, 曜日: 1, つなぐ: 1 };
const ALIAS = { SUM: '合計', AVG: '平均', AVERAGE: '平均', MAX: '最大', MIN: '最小', COUNT: '件数', ROUND: '四捨五入', CEIL: '切り上げ', FLOOR: '切り捨て', IF: 'もし', RANDOM: '乱数', ランダム: '乱数', 個数: '件数', 数える: '件数', SQRT: 'ルート', 平方根: 'ルート', ABS: '絶対値', 抽選: 'くじ' };
// 式を読んで、[計算, 左, 右] の入れ子にする。names：使える名前
export function expr(s, names) {
  const N = [...names].sort((a, b) => b.length - a.length), T = []; let i = 0; s = nk(s).trim();
  while (i < s.length) {
    const r = s.slice(i); let m; if (m = r.match(/^\s+/)) { i += m[0].length; continue; } if (m = r.match(/^[「"『](.*?)[」"』]/)) { T.push({ v: m[1] }); i += m[0].length; continue; }
    if (m = r.match(T.filter(t => t.o === '(').length > T.filter(t => t.o === ')').length ? /^\d+(?:\.\d+)?/ : /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/)) { T.push({ v: +m[0].replace(/,/g, '') }); i += m[0].length; if (s[i] === '%' && !/^\s*[\d(]/.test(s.slice(i + 1))) { T.push({ o: '%%' }); i++; } continue; }
    const n = N.find(x => r.startsWith(x)); if (n) { T.push({ n }); i += n.length; continue; }
    if (m = r.match(/^(>=|<=|==|!=|≧|≦|≠|かつ|または|and|or|&&|\|\||[+\-*/×÷^%()=<>,、・])/i)) { const o = { '×': '*', '・': '*', '÷': '/', '≧': '>=', '≦': '<=', '≠': '!=', '==': '=', かつ: '&', and: '&', '&&': '&', または: '|', or: '|', '||': '|', '、': ',' }[m[0].toLowerCase()] || m[0]; T.push({ o }); i += m[0].length; continue; }
    if (m = r.match(/^([A-Za-z]+|[^\s\d+\-*/×÷^%()=<>,、・「」"]+)/)) { const w = ALIAS[m[0].toUpperCase()] || m[0]; if (FN[w]) { T.push({ f: w }); i += m[0].length; continue; } const f = Object.keys(FN).find(k => r.startsWith(k + '(')); if (f) { T.push({ f }); i += f.length; continue; } const x = near(m[0], N); throw new Error(`「${m[0]}」という名前は作られていません${N.length ? `。使えるのは：${N.slice(0, 8).join('、')}${x && x[0] >= .5 ? `。「${x[1]}」のことですか？` : ''}` : ''}`); }
    throw new Error(`「${r[0]}」は式に使えません`);
  }
  let p = 0; const pk = o => T[p]?.o === o, LV = [['|'], ['&'], ['=', '!=', '<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%'], ['^']];
  const bin = k => { if (k === LV.length) return un(); let a = bin(k + 1); while (T[p]?.o && LV[k].includes(T[p].o)) { const o = T[p++].o; a = [o, a, bin(k + 1)]; } return a; }, un = () => { if (pk('-')) { p++; return ['neg', un()]; } let a = one(); while (pk('%%')) { p++; a = ['/', a, 100]; } return a; };
  const one = () => { const t = T[p++]; if (!t) throw new Error('式が途中で終わっています'); if ('v' in t) return typeof t.v === 'string' ? ['s', t.v] : t.v; if (t.n) return ['n', t.n]; if (t.f) { const a = []; if (pk('(')) { p++; while (!pk(')')) { a.push(bin(0)); if (pk(',')) p++; else if (!pk(')')) throw new Error('「)」が足りません'); } p++; } return ['f', t.f, ...a]; } if (t.o === '(') { const a = bin(0); if (!pk(')')) throw new Error('「)」が足りません'); p++; return a; } throw new Error(`「${t.o}」の前に、数か名前が要ります`); };
  const a = bin(0); if (p < T.length) throw new Error(`「${T[p].o || T[p].n || T[p].f || T[p].v}」の前に、+ や * が要ります`); return a;
}
const uses = (a, o = new Set()) => { if (Array.isArray(a)) { if (a[0] === 'n') o.add(a[1]); else a.slice(1).forEach(x => uses(x, o)); } return o; };

/* ================= アプリ ================= */
const TYPE = [[/星|評価/, 'star'], [/えらぶ|選ぶ|選択/, 'pick'], [/日付|日にち/, 'date'], [/時刻|時間帯/, 'time'], [/チェック|はい.?いいえ|済/, 'check'], [/メモ|長い/, 'memo'], [/数|金額|円/, 'num'], [/文字|テキスト|名前/, 'text']];
function field(t) { const m = t.match(/^([^()=:「」]+?)\s*(?:\(\s*([^)]*?)\s*\))?\s*(?:=\s*(.+?))?\s*$/); if (!m) return null; let ty = m[2] || '', def = m[3], unit = ''; const o = (ty.match(/(?:えらぶ|選ぶ|選択)\s*[:=]?\s*(.+)$/) || [])[1], f = { n: m[1].trim(), t: TYPE.find(([r]) => r.test(ty))?.[1] || (/日$|日付/.test(m[1]) ? 'date' : /金額|値段|数|回|点|時間|量|歳|重|長さ|円|ページ/.test(m[1]) ? 'num' : 'text') }; if (f.t === 'pick') f.o = (o || '').split(/\s*[\/、,|]\s*/).filter(Boolean); if (f.t === 'num') { const u = ty.match(/数字?\s*[:、,\s]\s*(\S+)$/); if (u) f.u = u[1]; if (def !== undefined) { const d = def.match(/^(-?[\d,.]+)\s*(\D*)$/); if (d) { f.d = +d[1].replace(/,/g, ''); if (d[2].trim()) f.u = d[2].trim(); def = undefined; } } } if (def !== undefined) f.d = def.replace(/^[「"]|[」"]$/g, ''); return f; }
function show(t, names, err) { // 「合計は {合計} 円」のような文を、文と式のならびにする
  const o = []; let p = 0; for (const m of t.matchAll(/\{([^{}]+)\}/g)) { o.push(t.slice(p, m.index)); const [e, f] = m[1].split(/\s*:\s*/); try { o.push([expr(e, names), f || '']); } catch (x) { err(x.message); } p = m.index + m[0].length; } o.push(t.slice(p)); return o.filter(x => x !== ''); }
function app(P, L) {
  Object.assign(P, { help: '', inputs: [], fields: [], calc: [], view: [], vars: [], buttons: [], charts: [], sort: null }); const { errs, notes } = P, err = (l, m) => errs.push({ l, m }), later = []; let sec = '';
  const SEC = { 入力: 'in', 入力欄: 'in', 計算: 'calc', 表示: 'view', 結果: 'view', 記録: 'rec', 一覧: 'rec', 項目: 'rec', まとめ: 'calc', 集計: 'calc', 数: 'var', 変数: 'var', ボタン: 'btn' };
  for (const { t, l } of L) {
    let m; if ((m = t.match(/^(入力欄?|計算|表示|結果|記録|一覧|項目|まとめ|集計|数|変数|ボタン)\s*[:]\s*(.*)$/))) { sec = SEC[m[1]]; if (m[2].trim()) for (const x of sec === 'view' ? [m[2]] : parts(m[2])) later.push({ s: sec, t: x.trim(), l }); continue; }
    if (m = t.match(/^(説明|使い方)\s*[:]\s*(.*)$/)) { P.help = m[2]; continue; } if (m = t.match(/^色\s*[:=]\s*(.*)$/)) { P.accent = colorOf(m[1]); continue; } if (/^(グラフ|棒グラフ|折れ線|円グラフ)/.test(t)) { later.push({ s: 'chart', t, l }); continue; } if (m = t.match(/^並び(?:順)?\s*[:=]\s*(.*)$/)) { later.push({ s: 'sort', t: m[1], l }); continue; } if (/^ボタン\s*「/.test(t)) { later.push({ s: 'btn', t, l }); continue; } later.push({ s: sec, t, l });
  }
  // 1行に「名前（種類）名前（種類）」と続けて書かれた時は、分けて読む
  for (let i = later.length - 1; i >= 0; i--) { const x = later[i], g = /^(in|rec)$/.test(x.s) && !/[=:「]/.test(x.t.replace(/\([^)]*\)/g, '')) ? x.t.match(/[^()\s、,・/]+\s*\([^)]*\)/g) : null; if (g && g.length > 1) later.splice(i, 1, ...g.map(t => ({ ...x, t }))); }
  // 計算で決まる名前が、入力や記録の欄にもある時は、計算の方を使う
  { const c = new Set(later.filter(x => x.s === 'calc' && /[*/+×÷(-]/.test(x.t.split('=').slice(1).join('='))).map(x => x.t.split('=')[0].trim())); for (let i = later.length - 1; i >= 0; i--) if (/^(in|rec)$/.test(later[i].s) && c.has(later[i].t.split(/[(=]/)[0].trim())) later.splice(i, 1); }
  const used = new Set(), name = (n, l) => { if (!n || used.has(n)) { err(l, n ? `「${n}」は2回作られています。名前を変えてください` : '名前がありません'); return false; } if (FN[n]) { err(l, `「${n}」は計算の言葉なので、名前には使えません。「${n}額」のように変えてください`); return false; } used.add(n); return true; };
  for (const x of later) if (x.s === 'in' || x.s === 'rec') { if (/^(大きく|もし|「)/.test(x.t)) { x.s = 'view'; continue; } if (x.s === 'rec' && /=\s*.*[*/+×÷-]/.test(x.t) && !/\(/.test(x.t.split('=')[0])) { x.s = 'col'; const n = x.t.split('=')[0].trim(); if (name(n, x.l)) x.n = n; continue; } const f = field(x.t); if (!f) { err(x.l, `「${x.t}」は、名前（種類）の形で書きます。種類は 文字・数字・日付・えらぶ：A/B・星・チェック・メモ`); continue; } if (f.t === 'pick' && f.o.length < 2) { err(x.l, `「${f.n}」の選べるものを、（えらぶ：A/B/C）の形で2つ以上書きます`); continue; } if (name(f.n, x.l)) (x.s === 'in' ? P.inputs : P.fields).push(f); } else if (x.s === 'var') { const m = x.t.match(/^([^=]+?)\s*(?:=\s*(.+))?$/); if (m && name(m[1].trim(), x.l)) P.vars.push({ n: m[1].trim(), d: m[2] === undefined ? 0 : Number.isFinite(+m[2]) ? +m[2] : m[2].replace(/[「」"]/g, '') }); }
  const names = () => [...used], ex = (s, l) => { try { return expr(s, names()); } catch (e) { err(l, e.message); return null; } }, cols = new Set(P.fields.map(f => f.n));
  for (const x of later.filter(x => x.s === 'col' && x.n)) { const a = ex(x.t.slice(x.t.indexOf('=') + 1), x.l); if (a !== null) { P.fields.push({ n: x.n, t: 'num', x: a }); cols.add(x.n); } }
  for (const x of later.filter(x => x.s === 'calc')) { const m = x.t.match(/^([^=<>]+?)\s*=\s*(.+)$/); if (!m) { err(x.l, `計算は「名前 = 式」の形で書きます（例：ひとり分 = 合計 / 人数）`); continue; } let n = m[1].trim(), u = m[2].match(/^(.*[)\w\u3040-\u9fff])\s+(円|人|個|回|点|%|kg|cm|km|分|時間|日|冊|ページ|歳)$/), e = u ? u[1] : m[2]; const a = ex(e, x.l); if (a !== null) { if (!name(n, x.l)) continue; const lone = [...uses(a)].filter(y => cols.has(y)); if (lone.length && !JSON.stringify(a).includes('"f"')) { err(x.l, `「${lone[0]}」は記録ごとに違う値です。合計(${lone[0]}) や 平均(${lone[0]}) のようにまとめます`); continue; } P.calc.push({ n, x: a, u: u?.[2] }); } }
  const V = (t, l) => { let big = 0, c = null, m; t = t.replace(/^表示\s*/, ''); if (m = t.match(/^もし\s*(.+?)\s*(?:なら|の時|だったら)\s*(?:→|、|,)?\s*(.+)$/)) { c = ex(m[1], l); if (c === null) return null; t = m[2]; } if (/^大きく/.test(t)) { big = 1; t = t.replace(/^大きく\s*/, ''); } if (m = t.match(/^[「『"](.*)[」』"]$/)) t = m[1]; else if (!/\{/.test(t) && used.has(t)) t = `${t}：{${t}}`; return { p: show(t, names(), e => err(l, e)), big, c }; };
  for (const x of later) {
    if (x.s === 'view' || x.s === '' || x.s === 'in' && 0) { if (x.s === '' && !/^(「|大きく|もし)/.test(x.t)) { err(x.l, `「${x.t.slice(0, 24)}」が、どこの行か分かりません。入力：・記録：・計算：・表示：のどれかの下に書きます`); continue; } const v = V(x.t, x.l); if (v) P.view.push(v); }
    else if (x.s === 'btn') { const m = x.t.match(/^(?:ボタン)?\s*[「"](.+?)[」"]\s*(?:→|->|=>|:)\s*(.+)$/); if (!m) { err(x.l, 'ボタンは、ボタン「名前」→ 回数+1 の形で書きます'); continue; } const A = []; for (const s of parts(m[2])) { let q; if ((q = s.match(/^(.+?)\s*([+\-])\s*(\d+)$/)) && used.has(q[1].trim())) A.push([q[1].trim(), [q[2], ['n', q[1].trim()], +q[3]]]); else if (q = s.match(/^(.+?)\s*=\s*(.+)$/)) { if (!used.has(q[1].trim())) { used.add(q[1].trim()); P.vars.push({ n: q[1].trim(), d: '' }); } const a = ex(q[2], x.l); if (a !== null) A.push([q[1].trim(), a]); } else err(x.l, `「${s}」はボタンに使えません。回数+1 か、出目=乱数(1,6) の形で書きます`); } if (A.length) P.buttons.push({ t: m[1], a: A }); }
    else if (x.s === 'chart') { const k = /折れ線/.test(x.t) ? 'line' : /円/.test(x.t) ? 'pie' : 'bar', b = x.t.replace(/^(折れ線|円|棒)?グラフ\s*(?:\((.*?)\))?\s*[:]?\s*/, ''), m = b.match(/^(.+?)\s*を\s*(.+?)\s*(?:ごと|別)/); if (m && cols.has(m[1]) && cols.has(m[2])) P.charts.push({ k, y: m[1], x: m[2] }); else { const l = b.split(/[、,\/と]\s*/).map(s => s.trim()).filter(Boolean); if (l.length > 1 && l.every(n => used.has(n) && !cols.has(n))) P.charts.push({ k, l }); else if (l.length === 1 && cols.has(l[0])) P.charts.push({ k, y: l[0], x: P.fields.find(f => f.t === 'date')?.n || P.fields.find(f => f.t === 'pick')?.n || P.fields[0].n }); else err(x.l, 'グラフは「グラフ：金額 を 種類 ごと」か「グラフ：食費、家賃、光熱費」の形で書きます'); } }
    else if (x.s === 'sort') { const f = P.fields.find(f => x.t.includes(f.n)); if (f) P.sort = { n: f.n, up: /古い|小さい|昇順|あいうえお|早い/.test(x.t) }; }
  }
  if (P.fields.length && P.fields.every(f => f.x)) err(1, '記録する項目がありません'); if (!errs.length && !P.inputs.length && !P.fields.length && !P.buttons.length) err(1, '入力：か 記録：か ボタン のどれかが要ります'); if (!errs.length && P.inputs.length && !P.view.length) { if (P.calc.length) { P.view = P.calc.map((c, i) => ({ p: [`${c.n}：`, [['n', c.n], ''], c.u || ''].filter(x => x !== ''), big: i === P.calc.length - 1 ? 1 : 0, c: null })); notes.push('表示：が無かったので、計算の結果をそのまま出します'); } else err(1, '計算：と 表示：が要ります'); } if (P.buttons.length && !P.view.length) P.view = P.vars.map(v => ({ p: [`${v.n}：`, [['n', v.n], '']], big: 1, c: null })); return P;
}

/* ================= クイズ ================= */
function quiz(P, L) {
  P.qs = []; P.help = ''; let q = null; const { errs } = P, err = (l, m) => errs.push({ l, m });
  for (const { t, l } of L) {
    let m; if (m = t.match(/^(説明|遊び方)\s*[:]\s*(.*)$/)) { P.help = m[2]; continue; } if (m = t.match(/^色\s*[:=]\s*(.*)$/)) { P.accent = colorOf(m[1]); continue; }
    if (m = t.match(/^(?:問題?|Q)\s*\d*\s*[.:、)]\s*(.+)$/i)) { P.qs.push(q = { q: m[1], o: [], a: -1, x: '', l }); continue; } if (!q) { err(l, '「問：問題文」から始めます'); continue; }
    if (m = t.match(/^(?:○|◯|〇|⭕️?|正解|答え|A)\s*[:.]?\s*(.+)$/i)) { const s = m[1].trim(), i = q.o.indexOf(s); if (i >= 0) q.a = i; else { q.a = q.o.length; q.o.push(s); } continue; } if (m = t.match(/^(?:×|✕|✖️?|❌|x\s|不正解|はずれ|\d+[.)])\s*[:.]?\s*(.+)$/i)) { q.o.push(m[1].trim()); continue; } if (m = t.match(/^(?:解説|ヒント|理由)\s*[:]\s*(.+)$/)) { q.x = m[1]; continue; } if (m = t.match(/^(?:選択肢?|えらぶ)\s*[:]\s*(.+)$/)) { q.o.push(...m[1].split(/\s*[\/、,|]\s*/)); continue; } err(l, `「${t.slice(0, 24)}」は、○ 正解・× はずれ・解説：のどれかの形で書きます`);
  }
  if (!P.qs.length) err(1, '問題がありません。「問：」で始まる行を書きます'); for (const [i, x] of P.qs.entries()) { x.o = [...new Set(x.o)]; if (x.a < 0) err(x.l, `${i + 1}問目に正解がありません。「○ 正解」の行を1つ書きます`); else if (x.o.length < 2) err(x.l, `${i + 1}問目の、はずれの選択肢（× で始まる行）がありません`); } return P;
}

/* ================= スライド ================= */
function slides(P, L) {
  P.ss = []; P.theme = 'dark'; let s = null, code = null, tbl = null; const add = (t, l) => P.ss.push(s = { t: t.replace(/^(スライド|ページ)?\s*\d+\s*(枚目|[.:：、)）])\s*/, '').replace(/^(タイトル|題名|見出し)\s*[:：]\s*/, '').replace(/\*\*/g, '').trim(), b: [], l }), li = x => x.replace(/\s+$/, '');
  for (const { t: r, l } of L) {
    let m, t = li(r); if (code) { if (/^\s*`{3}/.test(t)) { if (code.d.length > 1) s?.b.push({ k: 'chart', d: code.d.slice(0, 8), u: code.u }); code = null; } else if (m = nk(t).match(/^\s*[-*・]?\s*(.+?)\s*[:=,|]\s*([\d,.]+)\s*(\D*)$/)) { code.d.push([m[1], +m[2].replace(/,/g, '')]); code.u ||= m[3].trim(); } continue; }
    if (/^\s*`{3}/.test(t)) { code = { d: [], u: '' }; continue; } if (!t.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(t)) { tbl = null; continue; }
    if (!s && (m = nk(t).match(/^\s*(色|テーマ|背景)\s*[:=]\s*(.*)$/))) { P.accent = colorOf(m[2]) || P.accent; if (/明|白|ライト/.test(m[2])) P.theme = 'light'; continue; }
    if (m = t.match(/^\s*#{1,2}\s+(.+)$/)) { add(m[1], l); tbl = null; continue; } if (!s) { if (/^\s*[-*・]/.test(t) || t.length > 60) continue; add(t.replace(/^#+\s*/, ''), l); continue; }
    if (m = t.match(/^\s*#{3,6}\s+(.+)$/)) { s.b.push({ k: 'sub', t: m[1].replace(/\*\*/g, ''), i: [] }); continue; } if (m = t.match(/^\s*(?:メモ|話すこと|発表者メモ|ノート)\s*[:：]\s*(.+)$/)) { s.memo = (s.memo ? s.memo + '\n' : '') + m[1]; continue; }
    if (/\|/.test(t) && /^\s*\|?.+\|.+/.test(t)) { const c = t.trim().replace(/^\||\|$/g, '').split('|').map(x => x.trim()); if (c.every(x => /^:?-+:?$/.test(x))) continue; if (!tbl) s.b.push(tbl = { k: 'table', r: [] }); tbl.r.push(c); continue; } tbl = null;
    if (m = t.match(/^\s*>\s*(.+)$/)) { s.b.push({ k: 'quote', t: m[1] }); continue; } if (m = t.match(/^\s*(?:大きく|数字)\s*[:：]?\s*[「"]?(.+?)[」"]?\s*$/)) { const q = m[1].split(/\s*[|｜]\s*/); s.b.push({ k: 'big', t: q[0], s: q[1] || '' }); continue; }
    const last = s.b.at(-1); if (m = t.match(/^(\s*)(?:[-*・•]|\d+[.)．])\s*(.+)$/)) { const x = { t: m[2], n: m[1].length > 1 ? 1 : 0 }; if (last?.k === 'sub') last.i.push(x); else if (last?.k === 'list') last.i.push(x); else s.b.push({ k: 'list', i: [x], o: /^\s*\d/.test(t) }); continue; } if (last?.k === 'sub' && !last.i.length) last.i.push({ t: t.trim(), n: 0 }); else s.b.push({ k: 'text', t: t.trim() });
  }
  if (code?.d.length > 1) s?.b.push({ k: 'chart', d: code.d.slice(0, 8), u: code.u }); if (P.ss.length && !P.ss[0].t) P.ss[0].t = P.title; if (P.ss[0] && P.ss[0].b.some(b => /list|sub|table|chart/.test(b.k)) && P.ss[0].t !== P.title) P.ss.unshift({ t: P.title, b: [], l: 1 }); if (P.ss.length < 2) P.errs.push({ l: 1, m: 'スライドが2枚以上要ります。1枚ごとに「# 見出し」で始めます' }); for (const x of P.ss.slice(1)) if (!x.b.length) P.errs.push({ l: x.l, m: `「${x.t}」のスライドに中身がありません。「- 」で要点を書きます` }); return P;
}
