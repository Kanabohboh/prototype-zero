// 答えが決まっているものはここで計算する。モデルには暗算させない。
import { norm, uid } from './text.js';

/* ---------- 計算機：分数（BigInt）で厳密に計算 ---------- */
const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a || 1n; };
const Q = (n, d = 1n) => { if (d === 0n) throw new Error('0では割れません'); if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d); return { n: n / g, d: d / g }; };
const fromStr = s => { const [m, e = '0'] = s.split(/e/i), [i, f = ''] = m.split('.'); let q = Q(BigInt((i || '0') + f), 10n ** BigInt(f.length)); const x = parseInt(e, 10); if (Math.abs(x) > 400) throw new Error('数が大きすぎます'); return x >= 0 ? Q(q.n * 10n ** BigInt(x), q.d) : Q(q.n, q.d * 10n ** BigInt(-x)); };
const toNum = v => typeof v === 'number' ? v : (() => { const s = v.n.toString().length, t = v.d.toString().length; if (s < 300 && t < 300) return Number(v.n) / Number(v.d); const k = BigInt(Math.max(0, Math.min(s, t) - 20)); return Number(v.n / 10n ** k) / Number(v.d / 10n ** k); })();
const isQ = v => typeof v === 'object';
const bin = (op, a, b) => {
  if (isQ(a) && isQ(b)) {
    if (op === '+') return Q(a.n * b.d + b.n * a.d, a.d * b.d);
    if (op === '-') return Q(a.n * b.d - b.n * a.d, a.d * b.d);
    if (op === '*') return Q(a.n * b.n, a.d * b.d);
    if (op === '/') return Q(a.n * b.d, a.d * b.n);
    if (op === 'mod') { if (b.n === 0n) throw new Error('0では割れません'); const x = a.n * b.d, y = b.n * a.d; let r = x % y; if (r && (r < 0n) !== (y < 0n)) r += y; return Q(r, a.d * b.d); }
    if (op === '^') {
      if (b.d === 1n) {
        const e = b.n < 0n ? -b.n : b.n;
        if (e * BigInt(Math.max(a.n.toString().length, a.d.toString().length)) > 20000n) throw new Error('結果が大きすぎます');
        const r = Q(a.n ** e, a.d ** e); return b.n < 0n ? Q(r.d, r.n) : r;
      }
      if (b.d === 2n && a.n >= 0n) return bin('^', sqrt(a), Q(b.n));
      if (b.d === 3n && b.n === 1n) return root(a, 3);
    }
  }
  const x = toNum(a), y = toNum(b);
  const r = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : op === 'mod' ? ((x % y) + y) % y : x ** y;
  if (!Number.isFinite(r)) throw new Error('計算できない値です'); return r;
};
const isqrt = n => { if (n < 2n) return n; let x = BigInt(Math.floor(Math.sqrt(Number(n)))); if (n > 10n ** 300n) x = 10n ** BigInt(Math.ceil(n.toString().length / 2)); for (;;) { const y = (x + n / x) >> 1n; if (y === x || y === x + 1n || y === x - 1n) { x = y; break; } x = y; } while (x * x > n) x--; while ((x + 1n) * (x + 1n) <= n) x++; return x; };
function sqrt(v) { if (isQ(v)) { if (v.n < 0n) throw new Error('負の数の平方根は実数では求められません'); const a = isqrt(v.n), b = isqrt(v.d); if (a * a === v.n && b * b === v.d) return Q(a, b); } const x = toNum(v); if (x < 0) throw new Error('負の数の平方根は実数では求められません'); return Math.sqrt(x); }
function root(v, k) { const x = toNum(v), r = Math.sign(x) * Math.abs(x) ** (1 / k), i = Math.round(r); if (isQ(v) && v.d === 1n && Math.abs(i) < 1e6 && BigInt(i) ** BigInt(k) === v.n) return Q(BigInt(i)); return r; }
const FN = {
  sqrt, cbrt: v => root(v, 3), abs: v => isQ(v) ? Q(v.n < 0n ? -v.n : v.n, v.d) : Math.abs(v),
  sin: v => Math.sin(toNum(v)), cos: v => Math.cos(toNum(v)), tan: v => Math.tan(toNum(v)), sind: v => trig(Math.sin, v), cosd: v => trig(Math.cos, v), tand: v => { if (Math.abs(toNum(v)) % 180 === 90) throw new Error('この角度のタンジェントは定義されません'); return trig(Math.tan, v); },
  log: v => { const x = toNum(v); if (x <= 0) throw new Error('対数は正の数だけです'); return Math.log10(x); }, ln: v => { const x = toNum(v); if (x <= 0) throw new Error('対数は正の数だけです'); return Math.log(x); },
  round: v => Q(BigInt(Math.round(toNum(v)))), floor: v => isQ(v) ? Q(v.n >= 0n ? v.n / v.d : -((-v.n + v.d - 1n) / v.d)) : Math.floor(v), ceil: v => { const f = FN.floor(isQ(v) ? Q(-v.n, v.d) : -v); return isQ(f) ? Q(-f.n) : -f; },
};
const trig = (f, v) => { const r = f(toNum(v) * Math.PI / 180), c = Math.round(r * 1e12) / 1e12; return c; };
export function evaluate(src) {
  const s = src, T = []; let i = 0;
  const re = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+)|([a-z]+)|(\*\*|[-+*/^()!%,√]))/gy;
  while (i < s.length) { re.lastIndex = i; const m = re.exec(s); if (!m) { if (!s.slice(i).trim()) break; throw new Error('式を読めませんでした'); } T.push(m[1] ? { n: m[1] } : m[2] ? { f: m[2] } : { o: m[3] === '**' ? '^' : m[3] }); i = re.lastIndex; }
  if (!T.length || T.length > 400) throw new Error('式を読めませんでした');
  let k = 0; const pk = o => T[k]?.o === o, eat = o => pk(o) && ++k, need = o => { if (!eat(o)) throw new Error('かっこが合っていません'); };
  const expr = () => { let v = term(); for (;;) { const o = pk('+') ? '+' : pk('-') ? '-' : 0; if (!o) return v; k++; const from = k, r = term(); v = bin(o, v, r); } };
  const term = () => { let v = unary(); for (;;) { if (eat('*')) v = bin('*', v, unary()); else if (eat('/')) v = bin('/', v, unary()); else if (T[k]?.f === 'mod') { k++; v = bin('mod', v, unary()); } else if (T[k] && (T[k].o === '(' || T[k].f || T[k].o === '√') && T[k].f !== 'mod') v = bin('*', v, unary()); else return v; } };
  const unary = () => eat('-') ? bin('*', Q(-1n), unary()) : eat('+') ? unary() : pow();
  const pow = () => { let v = post(); if (eat('^')) v = bin('^', v, unary()); return v; };
  const post = () => { let v = prim(); for (;;) { if (eat('!')) { if (!isQ(v) || v.d !== 1n || v.n < 0n || v.n > 1000n) throw new Error('階乗は0〜1000の整数だけです'); let r = 1n; for (let j = 2n; j <= v.n; j++) r *= j; v = Q(r); } else if (pk('%') && !(T[k + 1] && (T[k + 1].n || T[k + 1].o === '(' || T[k + 1].f))) { k++; v = bin('/', v, Q(100n)); } else if (pk('%')) { k++; v = bin('mod', v, unary()); } else return v; } };
  const prim = () => { const t = T[k++]; if (!t) throw new Error('式が途中で終わっています'); if (t.n) return fromStr(t.n); if (t.o === '(') { const v = expr(); need(')'); return v; } if (t.o === '√') return sqrt(pk('(') ? prim() : post()); if (t.f === 'pi') return Math.PI; if (t.f === 'e') return Math.E; if (t.f && FN[t.f]) { need('('); const v = expr(); need(')'); return FN[t.f](v); } throw new Error('式を読めませんでした'); };
  const v = expr(); if (k < T.length) throw new Error('式を読めませんでした'); return v;
}
const comma = s => s.replace(/^(-?\d+)/, m => m.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
export function fmt(v) {
  if (isQ(v)) {
    if (v.d === 1n) return { text: comma(v.n.toString()), exact: true };
    let d = v.d, two = 0, five = 0; while (d % 2n === 0n) { d /= 2n; two++; } while (d % 5n === 0n) { d /= 5n; five++; }
    const neg = v.n < 0n, a = neg ? -v.n : v.n, put = p => { const x = (a * 10n ** BigInt(p) * 2n + v.d) / (v.d * 2n), s = x.toString().padStart(p + 1, '0'); return (neg ? '-' : '') + (s.slice(0, -p) + '.' + s.slice(-p)).replace(/\.?0+$/, ''); };
    if (d === 1n && Math.max(two, five) <= 15) return { text: comma(put(Math.max(two, five))), exact: true };
    const lead = Math.max(0, v.d.toString().length - a.toString().length);
    return { text: comma(put(10 + lead)), exact: false, frac: v.d < 100000n ? `${v.n}/${v.d}` : '' };
  }
  const i = Math.round(v); if (Math.abs(v - i) < 1e-12 && Math.abs(v) < 1e15) return { text: comma(String(i)), exact: false };
  return { text: Math.abs(v) >= 1e15 || Math.abs(v) < 1e-6 ? v.toExponential(10).replace(/\.?0+e/, 'e') : comma(String(+v.toPrecision(12))), exact: false };
}

const KN = { '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 }, KU = { '十': 10, '百': 100, '千': 1000 };
function kanji(s) { let tot = 0, sec = 0, cur = 0; for (const c of s) { if (c in KN) cur = cur * 10 + KN[c]; else if (c in KU) { sec += (cur || 1) * KU[c]; cur = 0; } else { tot += (sec + cur || 1) * ({ '万': 1e4, '億': 1e8, '兆': 1e12 })[c]; sec = cur = 0; } } return tot + sec + cur; }
export function normalizeNumbers(s) {
  s = norm(s).replace(/(\d)[,，](?=\d{3}(?!\d))/g, '$1');
  for (let i = 0; i < 3; i++) s = s.replace(/(\d)[,，](?=\d{3}(?!\d))/g, '$1');
  // 1億2000万3000 → 数値
  s = s.replace(/(?:\d+(?:\.\d+)?[兆億万千])+\d*(?:\.\d+)?/g, m => { let t = 0n * 1n, r = Q(0n); for (const x of m.matchAll(/(\d+(?:\.\d+)?)([兆億万千]?)/g)) r = bin('+', r, bin('*', fromStr(x[1]), Q({ '兆': 10n ** 12n, '億': 10n ** 8n, '万': 10n ** 4n, '千': 1000n, '': 1n }[x[2]]))); return fmt(r).text.replace(/,/g, ''); });
  s = s.replace(/[〇零一二三四五六七八九十百千万億兆]{2,}(?=[のをにとはがたかわひ引掛足割%個円人本枚回日月年週時分秒kmgc]|$)|(?<=(?:たす|足す|ひく|引く|かける|掛ける|わる|割る))[一二三四五六七八九十百千](?=$|[はのをと？?])|[一二三四五六七八九十百千](?=(?:たす|足す|ひく|引く|かける|掛ける|わる|割る))/g, m => String(kanji(m)));
  return s;
}
function toExpr(raw) {
  let s = normalizeNumbers(raw).replace(/[×✕✖]|(?<=\d\s*)x(?=\s*\d)/g, '*').replace(/÷/g, '/').replace(/[−–—ー](?=\s*[\d(])/g, '-').replace(/＾/g, '^');
  s = s.replace(/(\d)\s*(?:円|個|人|本|枚|回|度)(?!の?[a-z])/g, '$1');
  s = s.replace(/π|円周率/g, ' pi ').replace(/sin\s*(\d+(?:\.\d+)?)\s*°?/g, 'sind($1)').replace(/cos\s*(\d+(?:\.\d+)?)\s*°?/g, 'cosd($1)').replace(/tan\s*(\d+(?:\.\d+)?)\s*°?/g, 'tand($1)');
  const N = '(\\([^()]*\\)|-?\\d+(?:\\.\\d+)?)';
  const R = (re, to) => s = s.replace(new RegExp(re, 'g'), to);
  R(`${N}の消費税(?:込み?|込)(?:の値段|価格)?`, '($1*1.1)'); R(`(?:税抜き?)?${N}の税込み?`, '($1*1.1)');
  R(`${N}(?:の|から)(\\d+(?:\\.\\d+)?)割(?:引き?|オフ|off)`, '($1*(10-$2)/10)'); R(`${N}(?:の|から)(\\d+(?:\\.\\d+)?)%\\s*(?:引き?|オフ|off|減)`, '($1*(100-$2)/100)');
  R(`${N}の(\\d+(?:\\.\\d+)?)割`, '($1*$2/10)'); R(`${N}の(\\d+(?:\\.\\d+)?)%\\s*(?:増し?|増え|アップ|up)`, '($1*(100+$2)/100)'); R(`${N}の(\\d+(?:\\.\\d+)?)%`, '($1*$2/100)');
  R(`${N}は${N}の何%`, '($1/$2*100)'); R(`${N}の(?:平方根|ルート)`, 'sqrt($1)'); R(`(?:ルート|√)\\s*${N}`, 'sqrt($1)'); R(`${N}の立方根`, 'cbrt($1)');
  R(`${N}の(\\d+)乗`, '($1)^$2'); R(`${N}の階乗`, '($1)!'); R(`${N}を${N}で割った(?:余り|あまり)`, '($1 mod $2)'); R(`${N}割る${N}の(?:余り|あまり)`, '($1 mod $2)');
  R(`${N}を${N}で割(?:ると|る|った(?:答え|数)?)`, '($1/$2)'); R(`${N}に${N}を(?:かけ|掛け)(?:ると|る|た(?:数|答え)?)`, '($1*$2)'); R(`${N}に${N}を(?:足|た)(?:すと|す|した(?:数|答え)?)`, '($1+$2)'); R(`${N}から${N}を(?:引|ひ)(?:くと|く|いた(?:数|答え)?)`, '($1-$2)'); R(`${N}と${N}を?(?:足す|足して|足すと|の和|の合計)`, '($1+$2)');
  s = s.replace(/足す|たす|プラス/g, '+').replace(/引く|ひく|マイナス/g, '-').replace(/掛ける|かける/g, '*').replace(/割る|わる/g, '/');
  return s.replace(/(の?(答え|結果|合計))?(っ?て|は|を|だと|で)?\s*(計算(して|すると|した結果)?|求めて|教えて|おしえて|出して)?(ください|下さい|くれ(る|ない)?|ちょうだい|ほしい|欲しい)?\s*(いくつ|いくら|何|なに|なん|幾つ)?(ですか|でしょうか?|になる|になりますか?|だっけ|だろう|かな|か|なの?|よ|ね)*\s*[=?？。!！]*\s*$/g, (m) => /!/.test(m) && !/[?？]/.test(m) && m.trim() === '!' ? '!' : '').replace(/^(えっと|ねえ|ゼロ[、,]?|じゃあ|では|次|計算(して)?[:：]?)\s*/g, '').trim();
}
export function calcTool(text) {
  const n = normalizeNumbers(text);
  if (!/\d/.test(n) || !/[-+*/^×÷✕x%√!−]|足|引|掛|割|乗|ルート|平方根|立方根|階乗|税込|余り|あまり|sin|cos|tan|log|sqrt|かける|たす|ひく|わる|プラス|マイナス/.test(n)) return null;
  if ((/^\s*[\d\s-]+$/.test(n) && !/^\s*\d{1,6}\s*-\s*\d{1,6}\s*$/.test(n)) || /\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/.test(n) || /https?:/.test(n)) return null;
  const ex = toExpr(text);
  if (!/\d/.test(ex) || /[^\d\s+\-*/^().!%,√a-z]/.test(ex) || /[a-z]{2,}/.test(ex.replace(/\b(sqrt|cbrt|sind?|cosd?|tand?|log|ln|pi|mod|abs|round|floor|ceil|e)\b/g, ''))) return null;
  if (!/[-+*/^%!√]|mod|[a-z]{2,}/.test(ex)) return null;
  try {
    const v = evaluate(ex), f = fmt(v), pct = /何%/.test(n) ? '%' : /円/.test(n) ? '円' : '';
    const tax = /税込|消費税/.test(n) ? '（消費税10%として計算）' : '';
    const shown = ex.replace(/^\((.*)\)$/, (m, a) => { let d = 0; for (const c of a) { if (c === '(') d++; if (c === ')' && --d < 0) return m; } return a; }).replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/\s+/g, ' ');
    return { tool: '計算機', expr: ex, value: f.text, text: `${f.text}${pct}`, detail: `${shown} ${f.exact ? '=' : '≒'} ${f.text}${pct}${f.frac ? `（分数では ${f.frac}）` : ''}${tax}`, pure: true };
  } catch (e) { return { tool: '計算機', error: true, text: e.message, detail: `計算できませんでした：${e.message}`, pure: true }; }
}

/* ---------- 日付 ---------- */
const WD = '日月火水木金土', DAY = 864e5;
const D = (y, m, d) => { const x = new Date(Date.UTC(2000, m - 1, d)); x.setUTCFullYear(y, m - 1, d); return x; };
const valid = (y, m, d) => { const x = D(y, m, d); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d; };
const jd = d => `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日(${WD[d.getUTCDay()]})`;
const addM = (d, n) => { const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))); };
const ERA = { '令和': 2018, '平成': 1988, '昭和': 1925, '大正': 1911, '明治': 1867 };
const FIXED = { 'クリスマスイブ': [12, 24], 'クリスマス': [12, 25], '元日': [1, 1], '元旦': [1, 1], 'お正月': [1, 1], '正月': [1, 1], '大晦日': [12, 31], 'バレンタイン': [2, 14], 'ホワイトデー': [3, 14], 'ハロウィン': [10, 31], '七夕': [7, 7], 'こどもの日': [5, 5] };
export function today(now = new Date()) { return D(now.getFullYear(), now.getMonth() + 1, now.getDate()); }
function findDates(s, base) {
  const out = [], y0 = base.getUTCFullYear(); let m;
  const re = /(?:(令和|平成|昭和|大正|明治)(元|\d{1,2})年|(\d{4})\s*[年/-])\s*(\d{1,2})\s*[月/-]\s*(\d{1,2})日?|(来年|今年|去年|昨年)?の?(\d{1,2})[月/](\d{1,2})日?|(クリスマスイブ|クリスマス|元日|元旦|お正月|正月|大晦日|バレンタイン|ホワイトデー|ハロウィン|七夕|こどもの日)|(今日|本日|明日|あした|明後日|あさって|昨日|きのう|一昨日|おととい)/g;
  while (m = re.exec(s)) {
    let y, mo, d, soft = false;
    if (m[4]) { y = m[1] ? ERA[m[1]] + (m[2] === '元' ? 1 : +m[2]) : +m[3]; mo = +m[4]; d = +m[5]; }
    else if (m[7]) { y = y0 + ({ '来年': 1, '去年': -1, '昨年': -1 }[m[6]] || 0); mo = +m[7]; d = +m[8]; soft = !m[6]; }
    else if (m[9]) { y = y0;[mo, d] = FIXED[m[9]]; soft = true; }
    else { const o = { '今日': 0, '本日': 0, '明日': 1, 'あした': 1, '明後日': 2, 'あさって': 2, '昨日': -1, 'きのう': -1, '一昨日': -2, 'おととい': -2 }[m[10]]; out.push({ d: new Date(+base + o * DAY), at: m.index, raw: m[0] }); continue; }
    if (!valid(y, mo, d)) { out.push({ bad: `${y}年${mo}月${d}日`, at: m.index }); continue; }
    out.push({ d: D(y, mo, d), soft, at: m.index, raw: m[0] });
  }
  return out;
}
export function dateTool(text, now = new Date()) {
  const s = normalizeNumbers(text).replace(/\s+/g, ''), base = today(now);
  const mk = (t, detail) => ({ tool: '日付計算', value: t, text: t, detail: detail || t, pure: true });
  const ds = findDates(s, base); let m;
  if (/(今|いま)(は|の)?(何時|なんじ|時刻)|現在(の)?時刻/.test(s)) return mk(`${now.getHours()}時${String(now.getMinutes()).padStart(2, '0')}分`, `現在時刻（端末の時計） ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`);
  const asks = /何曜|なんよう|何日|なんにち|いつ|何週|何か月|何ヶ月|何歳|いくつ|日数|曜日|うるう年|閏年|西暦|和暦|令和何年|日後|日前|週間後|週間前|月後|月前|年後|年前|まであと|経過/.test(s);
  const q = /[?？]|何|なん|いつ|教えて|おしえて|計算|うるう年|閏年|(は|って)$|西暦|和暦/.test(s);
  if (!asks || !q || /[^何]日(後|前).{3,}(なんだ|だよ|です|する|予定|行く)[。!！]?$/.test(s)) return null;
  const bad = ds.find(x => x.bad); if (bad) return { tool: '日付計算', error: true, pure: true, text: `${bad.bad}は存在しない日付です`, detail: `${bad.bad}は暦に存在しません` };
  if (m = s.match(/(\d{4})年?は?(?:うるう年|閏年)/)) { const y = +m[1], l = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; return mk(`${y}年は${l ? 'うるう年です' : 'うるう年ではありません'}`); }
  if (m = s.match(/(令和|平成|昭和|大正|明治)(元|\d{1,2})年.*西暦/)) { const y = ERA[m[1]] + (m[2] === '元' ? 1 : +m[2]); return mk(`西暦${y}年`, `${m[1]}${m[2]}年 = 西暦${y}年`); }
  if (/(和暦|令和何年)/.test(s)) { const y = +(s.match(/(\d{4})年/)?.[1] || base.getUTCFullYear()); if (y >= 2019) return mk(`令和${y - 2018 === 1 ? '元' : y - 2018}年`, `${y}年 = 令和${y - 2018 === 1 ? '元' : y - 2018}年${y === 2019 ? '（5月1日から。4月30日までは平成31年）' : ''}`); if (y >= 1989) return mk(`平成${y - 1988 === 1 ? '元' : y - 1988}年`, `${y}年 = 平成${y - 1988 === 1 ? '元' : y - 1988}年${y === 1989 ? '（1月8日から）' : ''}`); if (y >= 1926) return mk(`昭和${y - 1925 === 1 ? '元' : y - 1925}年`, `${y}年 = 昭和${y - 1925 === 1 ? '元' : y - 1925}年${y === 1926 ? '（12月25日から）' : ''}`); }
  if (/(生まれ|誕生日|歳)/.test(s) && /何歳|いくつ/.test(s) && ds[0]?.d) { const b = ds[0].d; let a = base.getUTCFullYear() - b.getUTCFullYear(); if (addM(b, a * 12) > base) a--; return a >= 0 ? mk(`満${a}歳`, `${jd(b)}生まれ → ${jd(base)}時点で満${a}歳`) : null; }
  if (m = s.match(/(\d+)(日|週間|か月|ヶ月|カ月|ヵ月|ケ月|年)(半)?(後|前)/)) {
    const st = ds.find(x => x.at < m.index)?.d || base, sg = m[4] === '後' ? 1 : -1, n = +m[1] * sg;
    if (Math.abs(n) > 1e6) return null;
    const r = m[2] === '日' ? new Date(+st + n * DAY) : m[2] === '週間' ? new Date(+st + n * 7 * DAY) : m[2] === '年' ? addM(st, n * 12 + (m[3] ? 6 * sg : 0)) : addM(st, n);
    return mk(jd(r), `${jd(st)} の ${m[1]}${m[2]}${m[3] || ''}${m[4]} = ${jd(r)}`);
  }
  const span = (a, b) => Math.round((b - a) / DAY);
  if (/から/.test(s) && ds.length >= 2 && /何日|日数|何週/.test(s)) { let [a, b] = [ds[0].d, ds[1].d]; if (b < a && ds[1].soft) b = addM(b, 12); const n = span(a, b); return mk(/何週/.test(s) ? `${Math.floor(Math.abs(n) / 7)}週間と${Math.abs(n) % 7}日` : `${n}日`, `${jd(a)} → ${jd(b)} = ${n}日（初日も数えると${n + Math.sign(n || 1)}日）`); }
  if (/まで|あと/.test(s) && ds.length) { let t = ds[ds.length - 1]; let b = t.d; if (b < base && t.soft) b = addM(b, 12); const n = span(base, b); return mk(n >= 0 ? `あと${n}日` : `${-n}日前に過ぎています`, `${jd(base)} → ${jd(b)} = ${n}日`); }
  if (/経過|たった|経った/.test(s) && ds.length) { const n = span(ds[0].d, base); return mk(`${n}日`, `${jd(ds[0].d)} → ${jd(base)} = ${n}日`); }
  if (/曜/.test(s) && ds.length) { const r = ds[0].d; return mk(`${WD[r.getUTCDay()]}曜日`, `${jd(r)}`); }
  if (ds.length && /^(今日|本日|明日|あした|明後日|あさって|昨日|きのう|一昨日|おととい)/.test(ds[0].raw || '') && /何日|いつ|曜|日付/.test(s)) return mk(jd(ds[0].d));
  return null;
}

/* ---------- 単位変換（定義値を分数で持つ） ---------- */
const U = {}; const defU = (dim, list) => { for (const [names, f, label] of list) for (const n of names.split(' ')) U[n] = { dim, f, label: label || names.split(' ')[0] }; };
defU('長さ', [['km キロメートル', '1000'], ['m メートル', '1'], ['cm センチ センチメートル', '0.01'], ['mm ミリ ミリメートル', '0.001'], ['マイル mile miles mi', '1609.344'], ['ヤード yd', '0.9144'], ['フィート フット ft feet foot', '0.3048'], ['インチ inch in', '0.0254'], ['海里', '1852'], ['尺', '10/33'], ['寸', '1/33'], ['里', '43200/11'], ['間', '20/11']]);
defU('重さ', [['t トン', '1000000'], ['kg キログラム キロ', '1000'], ['g グラム', '1'], ['mg ミリグラム', '0.001'], ['ポンド lb lbs', '453.59237'], ['オンス oz', '28.349523125'], ['貫', '3750'], ['斤', '600'], ['匁', '3.75']]);
defU('体積', [['l リットル', '1'], ['ml ミリリットル cc', '0.001'], ['dl デシリットル', '0.1'], ['立方メートル m3 m³', '1000'], ['合', '2401/13310'], ['升', '2401/1331'], ['米ガロン ガロン gal', '3.785411784'], ['大さじ', '0.015'], ['小さじ', '0.005'], ['カップ', '0.2']]);
defU('面積', [['平方メートル 平米 m2 m² 平方m', '1'], ['平方キロメートル km2 km² 平方キロ', '1000000'], ['平方センチメートル cm2 cm²', '0.0001'], ['坪', '400/121'], ['ヘクタール ha', '10000'], ['アール', '100'], ['エーカー', '4046.8564224'], ['畳', '1.62', '畳(1枚1.62㎡として)'], ['平方フィート', '0.09290304']]);
defU('速さ', [['m/s 秒速メートル', '1'], ['km/h 時速キロ キロ毎時', '5/18'], ['mph', '0.44704'], ['ノット kt', '463/900']]);
defU('時間', [['秒 s sec', '1'], ['分 min', '60'], ['時間 h hour', '3600'], ['日 日間', '86400'], ['週間 週', '604800'], ['ミリ秒 ms', '0.001']]);
defU('データ量', [['b バイト byte bytes', '1', 'B'], ['kb キロバイト', '1000', 'KB'], ['mb メガバイト メガ', '1000000', 'MB'], ['gb ギガバイト ギガ', '1000000000', 'GB'], ['tb テラバイト テラ', '1000000000000', 'TB'], ['kib', '1024', 'KiB'], ['mib', '1048576', 'MiB'], ['gib', '1073741824', 'GiB'], ['ビット bit', '0.125', 'bit']]);
const TEMP = { '℃': 'c', '度c': 'c', '摂氏': 'c', '°c': 'c', '℉': 'f', '度f': 'f', '華氏': 'f', '°f': 'f', 'ケルビン': 'k' };
const names = Object.keys(U).sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|');
const frac = s => { const [a, b] = s.split('/'); return b ? bin('/', fromStr(a), fromStr(b)) : fromStr(a); };
export function unitTool(text) {
  const s = normalizeNumbers(text).replace(/平方\s*m(?!i)/g, 'm2').replace(/\s+/g, ' ');
  let m = s.match(/(-?\d+(?:\.\d+)?)\s*(?:度|°)?\s*(℃|℉|摂氏|華氏|度c|度f|°c|°f|c\b|f\b|ケルビン)/) || (() => { const x = s.match(/(摂氏|華氏)\s*(-?\d+(?:\.\d+)?)\s*度?/); return x && [x[0], x[2], x[1]]; })();
  if (m && /摂氏|華氏|℃|℉|ケルビン|°[cf]|度[cf]/.test(s)) {
    const from = TEMP[m[2]] || m[2], rest = s.replace(m[0], ''), to = /華氏|℉|°f|\bf\b/.test(rest) ? 'f' : /ケルビン/.test(rest) ? 'k' : /摂氏|℃|°c|\bc\b/.test(rest) ? 'c' : null;
    if (to && to !== from) { const x = fromStr(m[1].replace('-', '')), v = m[1][0] === '-' ? Q(-x.n, x.d) : x; const c = from === 'c' ? v : from === 'f' ? bin('*', bin('-', v, Q(32n)), Q(5n, 9n)) : bin('-', v, Q(27315n, 100n)); const r = to === 'c' ? c : to === 'f' ? bin('+', bin('*', c, Q(9n, 5n)), Q(32n)) : bin('+', c, Q(27315n, 100n)); const L = { c: '℃', f: '℉', k: 'K' }, f = fmt(r); return { tool: '単位変換', value: f.text, text: `${f.text}${L[to]}`, detail: `${m[1]}${L[from]} ${f.exact ? '=' : '≒'} ${f.text}${L[to]}`, pure: true }; }
  }
  m = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${names})(?![a-z])\\s*(?:は|を|って|=|＝|→|から|で|だと|の)*\\s*(?:何|なん|いくつの|いくら)?\\s*(${names})(?![a-z])`));
  if (!m) { const r = s.match(new RegExp(`(?:何|なん)\\s*(${names})(?![a-z]).*?(\\d+(?:\\.\\d+)?)\\s*(${names})(?![a-z])`)); if (r) m = [r[0], r[2], r[3], r[1]]; }
  if (!m || !/何|なん|変換|換算|直す|直して|いくつ|いくら|→|=|to|は\s*$/.test(s)) return null;
  const a = U[m[2]], b = U[m[3]]; if (!a || !b || m[2] === m[3]) return null;
  if (a.dim !== b.dim) return { tool: '単位変換', error: true, pure: true, text: `${a.label}（${a.dim}）と${b.label}（${b.dim}）は種類が違うので変換できません`, detail: '単位の種類が違います' };
  const f = fmt(bin('/', bin('*', fromStr(m[1]), frac(a.f)), frac(b.f)));
  return { tool: '単位変換', value: f.text, text: `${f.text}${b.label}`, detail: `${comma(m[1])}${a.label} ${f.exact ? '=' : '≒'} ${f.text}${b.label}`, pure: true };
}

/* ---------- タイマー／リマインダー ---------- */
export function timerTool(text, now = new Date()) {
  const s = normalizeNumbers(text).replace(/\s+/g, '');
  if (!/タイマー|アラーム|リマインド|リマインダー|知らせて|(後|になったら|に)(教えて|起こして|呼んで|声かけて)|思い出させて|(分|時間|秒)後に[^何どなぜ]{1,24}(って|と)(教えて|言って|声かけて)/.test(s)) return null;
  let ms = 0, m;
  for (m of s.matchAll(/(\d+)(時間|分|秒)(半)?/g)) ms += +m[1] * { '時間': 36e5, '分': 6e4, '秒': 1e3 }[m[2]] + (m[3] ? { '時間': 18e5, '分': 3e4, '秒': 500 }[m[2]] : 0);
  const at = s.match(/(明日|あした|明後日|今日)?の?(午前|午後|朝|夜|夕方)?の?(\d{1,2})(?:時(半|\d{1,2}分)?|:(\d{2}))(?!間)/);
  let t;
  if (at && !/\d+時間/.test(at[0]) && !(ms && /後/.test(s))) {
    let h = +at[3]; const mi = at[5] ? +at[5] : at[4] === '半' ? 30 : parseInt(at[4] || '0', 10);
    if (/午後|夜|夕方/.test(at[2] || '') && h < 12) h += 12; if (h > 24 || mi > 59) return null;
    const d = new Date(now); d.setHours(h, mi, 0, 0); if (/明日|あした/.test(at[1] || '')) d.setDate(d.getDate() + 1); else if (at[1] === '明後日') d.setDate(d.getDate() + 2); else if (d <= now) d.setDate(d.getDate() + 1);
    t = +d;
  } else if (ms) t = +now + ms; else return { tool: 'タイマー', ask: true, pure: true, text: '何分後、または何時に知らせましょうか？', detail: '時間の指定がありません' };
  let label = text.replace(/.*?(?:後に|時半?に|分に|たら)/, '').replace(/(って|と|を|の)?(タイマー|アラーム|リマインダー|リマインド).*$|(って|と)?(教えて|知らせて|起こして|呼んで|思い出させて|声かけて|言って).*$/, '').trim();
  if (label === text.trim() || /^\d|^[０-９]/.test(label) || label.length > 40) label = '';
  const d = new Date(t), same = d.toDateString() === now.toDateString(), clock = `${same ? '' : `${d.getMonth() + 1}月${d.getDate()}日 `}${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}${ms && ms < 6e5 && !at ? ':' + String(d.getSeconds()).padStart(2, '0') : ''}`;
  return { tool: 'タイマー', timer: { id: uid(), at: t, label: label || '時間です' }, pure: true, text: `${clock} にセットしました${label ? `（${label}）` : ''}`, detail: `${clock}${label ? ` ${label}` : ''}`, note: 'ゼロを開いている間だけ鳴ります。閉じていても知らせてほしい時は、下のボタンからカレンダーに入れてください。' };
}
export function ics(t) { const f = d => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, ''), l = t.label.replace(/([,;\\])/g, '\\$1').replace(/\n/g, ' '); return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PROTOTYPE ZERO//JP', 'BEGIN:VEVENT', `UID:${t.id}@prototype-zero`, `DTSTAMP:${f(Date.now())}`, `DTSTART:${f(t.at)}`, `DTEND:${f(t.at + 3e5)}`, `SUMMARY:${l}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${l}`, 'TRIGGER:PT0S', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'); }

export function runTools(text, now) { return timerTool(text, now) || dateTool(text, now) || unitTool(text) || calcTool(text); }
// 文章題かどうか：数が2つ以上あって量を聞いている → モデルには式だけ作らせ、計算はこちらでやる
export const looksWordProblem = t => { const s = normalizeNumbers(t); return (s.match(/\d+(\.\d+)?/g) || []).length >= 2 && /いくら|いくつ|何(円|個|人|本|枚|km|分|時間|回|%|日)|合計|残り|平均|おつり/.test(s) && !/https?:|```/.test(t); };
