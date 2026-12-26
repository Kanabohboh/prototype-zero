// ゲームを育てる：できたゲームに小さな工夫を1つずつ入れて、ゼロが遊び比べ、面白くなったものだけを残していく。
// モデルが無くても、小さくても回せる。頭のよさではなく、試す回数で良くするための部品（夜の仕事と、練習で使う）
import { parse } from './lang.js'; import { compile } from './compile.js'; import { playtest } from './world.js'; import { roles, emojiOf, nouns, place } from './words.js';
const lim = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), one = (a, r) => a[Math.floor(r() * a.length)];

/* ---- 面白さを測る。ふつうの人・反応の遅い人・何もしない人の3人に遊ばせて、点の差や終わり方を見る ---- */
export async function rate(c, ask = '', breathe) {
  const P = c.P, k = c.trial.k, g = c.trial.last, idle = await playtest(P, k, 6, breathe, 'idle'), slow = await playtest(P, k, 8, breathe, 'slow'), hasWin = P.rules.some(r => r.a.some(a => a[0] === 'win')), hasLose = P.life > 0 || P.rules.some(r => r.a.some(a => a[0] === 'lose'));
  const t = g.time, len = t < 8 ? t / 16 : t < 20 ? .5 + (t - 8) / 24 : t <= 75 ? 1 : .8, win = g.win / g.n, lose = g.lose / g.n;
  const fight = hasWin ? lim(1.15 - Math.abs(win - .5) / .45) : hasLose ? lim(.35 + g.lost * .3 + (lose > .1 && lose < .95 ? .35 : 0)) : lim(.2 + g.spread * 2, 0, .55);
  const power = r => Math.max(0, r.score) + r.win / r.n * 60 + r.time * .3, G = power(g) || 1, gap = o => lim((G - power(o)) / G), skill = lim(gap(idle) * 1.05), sharp = lim(gap(slow) * 1.35);
  const kinds = P.defs.filter(d => d.role !== 'me' && d.role !== 'wall').length, stuff = [0, .2, .5, .8, 1, .85, .5][Math.min(6, kinds)], acts = new Set(P.rules.flatMap(r => r.a.map(a => a[0] + (a[0] === 'add' ? a[1] : '')))), conds = new Set(P.rules.map(r => r.c[0])), rich = lim((acts.size + conds.size - 3) / 10);
  const rises = new Set(P.rules.filter(r => /every|at|val/.test(r.c[0])).flatMap(r => r.a.map(a => a[0])).filter(a => /mul|spawn/.test(a))), rise = [0, .65, 1][rises.size], dead = g.never.length, miss = lacking(P, ask);
  const parts = { 長さ: len * 14, 勝負: fight * 18, 腕の差: skill * 16 + sharp * 14, 中身: stuff * 14 + rich * 12, 盛り上がり: rise * 12 }, sum = Object.values(parts).reduce((a, b) => a + b, 0) - dead * 5 - miss.length * 25;
  return { score: Math.round(lim(sum, 0, 100) * 10) / 10, parts: Object.fromEntries(Object.entries(parts).map(([a, b]) => [a, Math.round(b)])), miss };
}
// 頼まれたのに、出てこないもの・役目がちがうもの（「隕石を撃つ」のに、拾うゲームになっている、など）
export function lacking(P, ask) {
  const r = roles(ask), at = w => P.defs.findIndex(d => d.n.includes(w) || d.e && d.e === emojiOf(w)), mi = P.defs.findIndex(d => d.role === 'me'), val = r => r.a.reduce((s, a) => s + (a[0] === 'win' ? 3 : a[0] === 'lose' ? -3 : a[0] === 'add' ? Math.sign(a[2]) : 0), 0), miss = [];
  const sum = (i, f) => P.rules.filter(r => r.c.includes(i) && f(r)).reduce((s, r) => s + val(r), 0), touch = r => r.c[0] === 'hit' && r.c.includes(mi) || mi < 0 && r.c[0] === 'tap', beat = r => r.c[0] === 'tap' || r.c[0] === 'hit' && !r.c.includes(mi);
  if (r.me && at(r.me) !== mi) miss.push(r.me); if (r.get) { const i = at(r.get); if (i < 0 || sum(i, touch) <= 0 && sum(i, beat) <= 0) miss.push(r.get); } if (r.avoid) { const i = at(r.avoid); if (i < 0 || sum(i, touch) >= 0) miss.push(r.avoid); } if (r.kill) { const i = at(r.kill); if (i < 0 || sum(i, beat) <= 0) miss.push(r.kill); }
  if (!Object.keys(r).length) for (const n of nouns(ask).slice(0, 2)) if (!P.defs.some(d => d.n.includes(n.w) || d.e === n.e)) miss.push(n.w); return [...new Set(miss)];
}
// 「猫のゲーム」のように、だれが何をするかが書かれていない時は、主人公か、ねらうものとして読む
export function plain(ask) { if (Object.keys(roles(ask)).length) return ask; const n = nouns(ask), me = n.find(x => x.who), it = n.find(x => x !== me); return me ? `${me.w}が${it ? it.w + 'を集める' : '動く'}ゲーム` : it ? `${it.w}を集めるゲーム` : ask; }
const SKYS = [[/^(🚀|🛸|👽|☄️|🛰️|🪐|🌍|👨‍🚀)$/, '宇宙'], [/^(🐬|🐳|🦈|🐙|🦑|🦀|🐠|🤿|🐚|🦐)$/, '海'], [/^(👻|🧟|💀|🧛|🦇)$/, '洞窟'], [/^(⛄|❄️|🧊|🐧|🎅)$/, '雪'], [/^(🚗|🏎️|🚕|🚌|🚓|🏍️)$/, '街'], [/^(✈️|🎈|🐦|🦅|🚁)$/, '空']];
export function sky(src, ask) { const said = place(ask), P = parse(src), s = said || SKYS.find(([re]) => P.defs.some(d => d.role === 'me' && re.test(d.e)))?.[1]; return s ? src.replace(/^(画面：(?:縦長|横長)).*$/m, `$1 ${s}`) : src; }
// 仕上げ：中身に合った説明と題名にする
export function finishUp(src, title = '') {
  const I = info(src); if (!I) return src; const { P, me } = I, dup = l => [...new Set(l)], mi = P.defs.indexOf(me), val = r => r.a.reduce((s, a) => s + (a[0] === 'win' ? 9 : a[0] === 'lose' ? -9 : a[0] === 'add' ? a[2] : 0), 0), good = [], heal = [], bad = [], shot = [], tap = [];
  P.defs.forEach((d, i) => { if (i === mi) return; for (const r of P.rules) { if (!r.c.includes(i)) continue; const v = val(r); if (r.c[0] === 'tap') (v > 0 ? tap : bad).push(d.n); else if (r.c[0] === 'hit' && r.c.includes(mi)) { if (d.mv === 'bounce') continue; if (v > 0) (r.a.some(a => a[1] === '点' && a[2] > 0) ? good : heal).push(d.n); if (v < 0) bad.push(d.n); } else if (r.c[0] === 'hit' && v > 0) shot.push(d.n); } }); const J = l => [...new Set(l)].slice(0, 3).join('と');
  const ball = P.defs.some(d => d.mv === 'bounce'), t = title || (shot.length && me?.shot ? `${me.n}の${shot[0]}たいじ` : ball && shot.length ? `${shot[0]}くずし` : !me && tap.length ? `${tap[0]}タップ` : me?.mv === 'jump' ? `走れ！${me.n}` : me?.mv === 'flap' ? `空とぶ${me.n}` : me?.mv === 'free' ? `${me.n}の大ぼうけん` : good.length && me ? `${me.n}の${good[0]}キャッチ` : P.title);
  const w = [tap.length ? `${J(tap)}をタップする` : '', shot.length ? `${me?.shot ? 'たまで' : ''}${J(shot)}を${ball ? 'こわす' : 'たおす'}` : '', good.length ? `${J(good)}を取る` : '', heal.length ? `${J(heal)}で回復` : ''].filter(Boolean).join('。'), bump = dup(bad).filter(n => shot.includes(n)), only = bad.filter(n => !shot.includes(n)), h = [w, only.length ? `${J(only)}${tap.length && !me ? 'は押さない' : 'はよける'}` : '', bump.length ? `${J(bump)}にぶつかるとあぶない` : ''].filter(Boolean).join('。'), L = I.L.filter(l => !/^説明/.test(l)); L[0] = `ゲーム「${t.replace(/[「」]/g, '').slice(0, 24)}」`; L.splice(1, 0, `説明：${h}`); return L.join('\n');
}
export const why = r => { const M = { 長さ: 14, 勝負: 18, 腕の差: 30, 中身: 26, 盛り上がり: 12 }, S = { 長さ: 'ちょうどよい長さ', 勝負: '勝ったり負けたりする', 腕の差: '上手な人ほど点が伸びる', 中身: '出てくるものが多い', 盛り上がり: 'だんだん盛り上がる' }; return Object.entries(r.parts).sort((a, b) => b[1] / M[b[0]] - a[1] / M[a[0]]).slice(0, 2).map(([k]) => S[k]); };

/* ---- 工夫。ゼロ語の文を、少しだけ書き換える ---- */
export const CAST = { good: [['星', '⭐'], ['コイン', '🪙'], ['宝石', '💎'], ['プレゼント', '🎁']], bad: [['爆弾', '💣'], ['雷', '⚡'], ['おばけ', '👻'], ['岩', '🪨']] };
const info = src => { const P = parse(src); if (P.errs.length || P.kind !== 'game') return null; const me = P.defs.find(d => d.role === 'me'), foes = P.defs.filter(d => d.role === 'foe'), items = P.defs.filter(d => d.role === 'item' && d.mv !== 'bounce'); return { P, me, foes, items, tap: P.rules.some(r => r.c[0] === 'tap'), L: src.split('\n'), names: new Set(P.defs.map(d => d.n)), jumpy: me && /jump|flap/.test(me.mv) }; };
const pick = (I, C, side, r) => { const l = [...(C[side] || []), ...CAST[side]].filter(([n]) => !I.names.has(n) && ![...I.names].some(x => x.includes(n) || n.includes(x))); return l.length ? l[Math.floor(r() * Math.min(l.length, (C[side]?.length || 0) + 2))] : null; };
const isDef = l => /^\s*(自分|てき|敵|物)\s*「/.test(l), isRule = l => /→/.test(l), add = (I, defs, rules) => { const L = [...I.L], i = L.findLastIndex(isDef); L.splice(i + 1, 0, ...defs); return [...L, ...rules].join('\n'); }, edit = (I, d, f) => { const L = [...I.L], i = L.findIndex(l => isDef(l) && l.includes(`「${d.n}」`)); if (i < 0) return null; const s = f(L[i]); if (!s || s === L[i]) return null; L[i] = s; return L.join('\n'); };
const put = (l, k, v) => new RegExp(`(^|\\s)${k}=`).test(l) ? l.replace(new RegExp(`(^|\\s)${k}=(?:[^\\s=]+(?:\\s+\\d+x\\d+)?)`), `$1${k}=${v}`) : `${l} ${k}=${v}`;
const from = I => I.tap && !I.me ? 'どこか' : I.jumpy || I.me?.mv === 'y' ? '右から' : I.me?.mv === 'free' ? 'どこか' : '上から', touch = (I, n) => I.me ? `${I.me.n}が ${n} にふれたら` : `${n}をタップしたら`;
const has = (I, re) => I.P.src.split('\n').some(l => re.test(l));
export const MOVES = {
  ごほうび: (I, C, r) => { const x = pick(I, C, 'good', r); if (!x || I.items.length > 2) return null; const p = one([20, 30, 50], r); return add(I, [`物「${x[0]}」${x[1]} 出方=${from(I)} 間隔=${one([4, 6, 8], r)}${I.tap && !I.me ? ' 消える=1.2' : ' 速さ=速い'}`], [`${touch(I, x[0])} → 点+${p}、${x[0]}を消す、光る`]); },
  新しい敵: (I, C, r) => { const x = pick(I, C, 'bad', r); if (!x || I.foes.length > 2) return null; if (I.tap && !I.me) return add(I, [`てき「${x[0]}」${x[1]} 出方=どこか 間隔=${one([2, 3], r)} 消える=1.8`], [`${x[0]}をタップしたら → 点-20、${x[0]}を消す、ゆれる`]); const mv = I.jumpy ? 'まっすぐ' : one(['まっすぐ', 'ゆれる', '追いかける'], r); return add(I, [`てき「${x[0]}」${x[1]} 出方=${mv === '追いかける' ? '四方から' : from(I) === 'どこか' ? '四方から' : from(I)} 間隔=${one([2.5, 3.5, 5], r)} 動き=${mv}`], [`${I.me.n}が ${x[0]} にふれたら → ライフ-1、${x[0]}を消す、ゆれる`]); },
  だんだん速く: (I, C, r) => { const f = I.foes[0] || I.items[0]; if (!f || has(I, /ごとに.*速く/)) return null; return add(I, [], [`${one([10, 15, 20], r)}秒ごとに → ${f.n}を速くする、「スピードアップ！」と言う`]); },
  回復: (I, C, r) => I.me && I.P.life && !I.names.has('ハート') && !has(I, /ライフ\+/) ? add(I, [`物「ハート」❤️ 出方=${from(I)} 間隔=${one([10, 14, 18], r)}`], [`${I.me.n}が ハート にふれたら → ライフ+1、ハートを消す、光る`]) : null,
  敵の動き: (I, C, r) => { const f = one(I.foes.filter(d => d.from !== 'grid'), r); return f && !I.jumpy ? edit(I, f, l => put(l, '動き', one(['まっすぐ', 'ゆれる', '追いかける', 'うろうろ'], r))) : null; },
  たまを撃つ: (I, C, r) => { const f = one(I.foes, r); if (!I.me || I.me.shot || I.jumpy || I.me.mv === 'none' || !f) return null; const s = edit(I, I.me, l => put(l, 'たま', I.me.mv === 'y' ? '右' : I.me.mv === 'free' ? '敵へ' : '上')); return s && s + `\nたまが ${f.n} に当たったら → 点+10、${f.n}を消す`; },
  敵も撃つ: (I, C, r) => { const f = one(I.foes.filter(d => !d.shot), r); return I.me && !I.jumpy && f ? edit(I, f, l => put(put(l, 'たま', '自分へ'), 'たまの間隔', one([2, 3, 4], r))) : null; },
  ボーナスの時間: (I, C, r) => { const t = I.items.find(d => I.P.rules.some(q => /hit|tap/.test(q.c[0]) && q.c.includes(I.P.defs.indexOf(d)) && q.a.some(a => a[1] === '点' && a[2] > 0))); if (!t || has(I, /ボーナスタイム/)) return null; return add(I, [], [`${one([12, 18, 25], r)}秒ごとに → ${t.n}を${one([4, 6], r)}つ出す、「ボーナスタイム！」と言う`]); },
  目標: (I, C, r, x) => { if (!x?.avg || I.P.goal || I.P.rules.some(q => q.a.some(a => a[0] === 'win'))) return null; const n = Math.max(30, Math.round(x.avg * one([.6, .85, 1.05], r) / 10) * 10); return add(I, [], [`点が ${n} になったら → 勝ち`]); },
  大きさ: (I, C, r) => { const d = one(I.P.defs.filter(d => d.from !== 'grid'), r); return d ? edit(I, d, l => put(l, '大きさ', one(['小さい', 'ふつう', '大きい'], r))) : null; },
  速さ: (I, C, r) => { const d = one(I.P.defs, r); return d ? edit(I, d, l => put(l, '速さ', one(['遅い', 'ふつう', '速い'], r))) : null; },
  出る間隔: (I, C, r) => { const d = one([...I.items, ...I.foes].filter(d => d.gap), r); return d ? edit(I, d, l => put(l, '間隔', Math.round(Math.max(.4, d.gap * one([.6, .8, 1.3], r)) * 10) / 10)) : null; },
  減らす: (I, C, r, x) => { const d = one([...I.items, ...I.foes].filter(d => !(x?.keep || []).some(k => d.n.includes(k))), r); if (!d || I.items.length + I.foes.length < 3) return null; const L = I.L.filter(l => !(isDef(l) && l.includes(`「${d.n}」`))).map(l => { if (!isRule(l) || !l.includes(d.n)) return l; const [a, b] = l.split(/\s*→\s*/); if (a.includes(d.n)) return ''; const q = b.split('、').filter(s => !s.includes(d.n)); return q.length ? `${a} → ${q.join('、')}` : ''; }).filter(Boolean); return L.join('\n'); },
  まぜる: (I, C, r, x) => { const J = x?.mate && info(x.mate); if (!J || !I.me || !J.me) return null; const d = one([...J.items, ...J.foes].filter(d => !I.names.has(d.n) && d.from !== 'grid' && d.gap), r); if (!d || I.items.length + I.foes.length > 4) return null; const def = J.L.find(l => isDef(l) && l.includes(`「${d.n}」`)), rl = J.L.filter(l => isRule(l) && l.split('→')[0].includes(d.n)).map(l => l.split(J.me.n).join(I.me.n)); return rl.length && rl.every(l => { const o = [...J.names].filter(n => n !== J.me.n && n !== d.n && l.includes(n)); return !o.length; }) ? add(I, [def], rl) : null; },
};
// 効いたことのある工夫を選びやすくする。まだ試していないものにも、必ず出番を残す
export function choose(book, r, not = []) { const L = Object.keys(MOVES).filter(k => !not.includes(k)), w = L.map(k => { const b = book?.[k] || { n: 0, up: 0 }; return .06 + (b.up + 1) / (b.n + 4); }); let t = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < L.length; i++) if ((t -= w[i]) <= 0) return L[i]; return L[0]; }
export function mutate(src, name, { cast = {}, rnd = Math.random, avg = 0, keep = [], mate = '' } = {}) { const I = info(src); if (!I) return null; let s = null; try { s = MOVES[name]?.(I, cast, rnd, { avg, keep, mate }); } catch { return null; } return s && s !== src && s.length < 1500 ? s : null; }

/* ---- 似たものばかりにならないように ---- */
export const sig = src => { const I = info(src); if (!I) return new Set(); const o = new Set(['自' + (I.me?.mv || 'tap') + (I.me?.shot ? '撃' : '')]); for (const d of I.P.defs) if (d.role !== 'me') { o.add(d.role + d.mv + d.from); o.add(d.n); } for (const r of I.P.rules) o.add(r.c[0] + r.a.map(a => a[0]).join('')); return o; };
export const alike = (a, b) => { const A = sig(a), B = sig(b); let n = 0; for (const x of A) if (B.has(x)) n++; return n / Math.max(1, A.size + B.size - n); };
export function best(pool, n = 3) { const L = [...pool].sort((a, b) => b.score - a.score), out = [], G = new Map(L.map(x => [x, [...sig(x.src)][0]])); // 動かし方の違うものを、なるべく混ぜる
  while (out.length < n && L.length) { let k = 0, v = -1e9; L.forEach((x, i) => { const s = x.score - (out.some(o => G.get(o) === G.get(x)) ? 22 : 0) - 45 * Math.max(0, ...out.map(o => alike(o.src, x.src) - .25)); if (s > v) { v = s; k = i; } }); const x = L.splice(k, 1)[0]; if (out.length && (x.score < out[0].score * .6 || out.some(o => alike(o.src, x.src) > .85))) continue; out.push(x); } return out; }
export function keepPool(pool, max = 16) { pool.sort((a, b) => b.score - a.score); const out = [], G = new Set(), rest = []; for (const x of pool) { const g = x.g ||= [...sig(x.src)][0]; if (!G.has(g) && G.size < max / 2) { G.add(g); out.push(x); } else rest.push(x); } for (const x of rest) { if (out.length >= max) break; if (!out.some(o => alike(o.src, x.src) > .9)) out.push(x); } return out.sort((a, b) => b.score - a.score); } // 動かし方ごとに、一番よいものは必ず残す
// 1つ試す：書き換え→読み取り→遊ぶ→点をつける
export async function trial(src, ask, breathe) { const c = await compile(src, { breathe }); if (c.errs.length) return { errs: c.errs }; const r = await rate(c, ask, breathe); return { src, score: r.score, parts: r.parts, miss: r.miss, title: c.P.title, avg: c.trial.last.score, t: c.trial.last.time, win: c.trial.last.win, lose: c.trial.last.lose }; }
/* ---- 夜の仕事の種。手本（bank.js）に、撃つもの・動き回るものを足して、頼まれた動きに合うものから育てる ---- */
export const SEEDS = [
  ['撃つ 落ちてくる', `ゲーム「うちおとせ」
説明：たまで敵をたおす
画面：縦長 宇宙
ライフ：3
自分「戦闘機」🛸 動き=左右 たま=上 速さ=速い
てき「怪物」👾 出方=上から 間隔=0.9 動き=ゆれる
たまが 怪物 に当たったら → 点+10、怪物を消す
戦闘機が 怪物 にふれたら → ライフ-1、怪物を消す、ゆれる
怪物が 下 に着いたら → 点-10
20秒ごとに → 怪物を速くする、「スピードアップ！」と言う`],
  ['撃つ 四方から', `ゲーム「かこまれた！」
説明：四方から来る敵をたおす
画面：横長 宇宙
ライフ：3
自分「戦闘機」🛸 動き=上下左右 たま=敵へ
てき「怪物」👾 出方=四方から 間隔=1 動き=追いかける 速さ=遅い
たまが 怪物 に当たったら → 点+10、怪物を消す
戦闘機が 怪物 にふれたら → ライフ-1、怪物を消す、ゆれる
15秒ごとに → 怪物を速くする`],
  ['撃つ 横から', `ゲーム「すすめ！」
説明：右から来る敵をたおす
画面：横長 宇宙
ライフ：3
自分「戦闘機」🛸 動き=上下 たま=右
てき「怪物」👾 出方=右から 間隔=1 動き=ゆれる
たまが 怪物 に当たったら → 点+10、怪物を消す
戦闘機が 怪物 にふれたら → ライフ-1、怪物を消す、ゆれる
20秒ごとに → 怪物を速くする`],
  ['集める 泳ぐ', `ゲーム「すいすい」
説明：流れてくる物を取る
画面：横長 海
ライフ：3
自分「魚」🐟 動き=上下
物「えさ」🦐 出方=右から 間隔=0.9 動き=ゆれる
てき「サメ」🦈 出方=右から 間隔=1.6
魚が えさ にふれたら → 点+10、えさを消す
魚が サメ にふれたら → ライフ-1、サメを消す、ゆれる
15秒ごとに → サメを速くする`],
];
// 1つの頼みについて、種を集めて育てていく係。途中の様子は state() で取り出せて、そこから続けられる
export class Farm {
  constructor(ask, { pool = [], n = 0, book = {}, cast = {}, still = 0, first = 0, ok = 0, seeded = 0, rnd = Math.random, breathe } = {}) { Object.assign(this, { ask, pool, n, book, cast, still, first, ok, seeded, rnd, breathe }); this.fresh = {}; this.seen = new Set(pool.map(p => p.src)); this.keep = nouns(ask).map(x => x.w); }
  state() { return { pool: this.pool, n: this.n, cast: this.cast, still: this.still, first: this.first, ok: this.ok, seeded: this.seeded }; }
  get top() { return this.pool[0]?.score || 0; }
  // 文を1つ試して、良ければ残す
  async put(src, mv = '', from = 0) {
    if (this.seen.has(src)) return null; this.seen.add(src); if (this.seen.size > 3000) this.seen = new Set([...this.seen].slice(-1500)); const was = this.top, x = await trial(src, this.ask, this.breathe); this.n++; if (x.errs) return x; this.ok++;
    if (mv && this.fresh) { const b = this.fresh[mv] ||= { n: 0, up: 0 }; b.n++; if (x.score > from + .5) b.up++; } this.pool = keepPool([...this.pool, { ...x, mv }]); this.still = this.top > was + .3 ? 0 : this.still + 1; return x;
  }
  // refit(手本, 頼み) は maker.js のもの。手本の登場するものを、頼まれたものに入れかえる
  async seed(list, refit) { while (this.seeded < list.length) { const r = await refit(list[this.seeded], plain(this.ask)).catch(() => null); this.seeded++; if (r) await this.put(sky(r.src, this.ask)); this.still = 0; this.first = this.top; if (r) return true; } return false; }
  async step() {
    if (!this.pool.length) return null; const near = this.pool.filter(p => !p.miss?.length), L = near.length > 1 ? near : this.pool, p = L[Math.floor(this.rnd() ** 1.7 * L.length)], not = [];
    for (let i = 0; i < 12; i++) { const B = {}; for (const k in MOVES) { const a = this.book[k], b = this.fresh[k]; B[k] = { n: (a?.n || 0) + (b?.n || 0), up: (a?.up || 0) + (b?.up || 0) }; } const mv = choose(B, this.rnd, not), src = mutate(p.src, mv, { cast: this.cast, rnd: this.rnd, avg: p.avg, keep: this.keep, mate: this.pool[Math.floor(this.rnd() * this.pool.length)].src }); if (!src || this.seen.has(src)) { not.push(mv); continue; } return this.put(src, mv, p.score); } this.still++; return null;
  }
  best(n = 3) { return best(this.pool.filter(p => !p.miss?.length).length ? this.pool.filter(p => !p.miss?.length) : this.pool, n); }
}
