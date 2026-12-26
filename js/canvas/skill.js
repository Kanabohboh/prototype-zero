// 腕前帳：ゼロが作品づくりで覚えたこと。間違えた書き方と直した書き方の組、うまくいった作品を残し、次に作る時のお手本と注意にする。
// 使うほど、同じ間違いが減り、本人の好みに近いお手本が増える。この端末の中だけに置く
import * as db from '../db.js'; import { terms, clip } from '../text.js';
const get = async () => ({ wins: [], fixes: [], moves: {}, days: [], ...(await db.kget('skill', {})) }), put = b => db.kset('skill', b);
export const book = get;
export const forget = () => put({ wins: [], fixes: [], moves: {}, days: [] });
const like = (a, b) => { const A = new Set(terms(a)), B = terms(b); return A.size && B.length ? B.filter(t => A.has(t)).length / Math.sqrt(A.size * B.length) : 0; }, chars = (a, b) => { const A = new Set(a); return [...b].filter(c => A.has(c)).length / Math.max(a.length, b.length, 1); };
// 直す前と後の文を比べて、間違えた行と、直した行を組にして覚える
export async function learnFix(kind, before, after, errs) {
  const B = before.split('\n'), A = after.split('\n'), was = new Set(B.map(x => x.trim())), fresh = A.map(x => x.trim()).filter(x => x && !was.has(x)), b = await get(); let n = 0;
  for (const e of errs.slice(0, 4)) { const bad = (B[e.l - 1] || '').trim(); if (!bad || e.l === 1) continue; const good = fresh.map(x => [chars(bad, x), x]).sort((p, q) => q[0] - p[0])[0]; if (!good || good[0] < .45) continue; const o = b.fixes.find(f => f.kind === kind && chars(f.bad, bad) > .85); if (o) { o.n++; o.good = good[1]; } else b.fixes.push({ kind, bad: clip(bad, 80), good: clip(good[1], 80), why: clip(e.m, 80), n: 1, at: Date.now() }); n++; }
  if (n) { b.fixes = b.fixes.sort((p, q) => q.n - p.n || q.at - p.at).slice(0, 40); await put(b); } return n;
}
// score：遊び比べて付けた面白さ。own が偽のものは、自分の練習で作ったもの（12個まで。頼まれて作ったものは押し出さない）
export async function learnWin(kind, ask, src, { score = 0, own = true } = {}) { const b = await get(); if (src.length > 1800) return; const w = { kind, ask: clip(ask, 120), src, at: Date.now(), ...(score ? { score } : {}), ...(own ? {} : { p: 1 }) }, L = [w, ...b.wins.filter(w => w.src !== src && !(w.kind === kind && like(w.ask, ask) > .8 && (own || w.p)))]; let p = 0; b.wins = L.filter(w => !w.p || ++p <= 12).slice(0, 40); await put(b); }
// 直した作品は、直した後のものをお手本にする
export async function betterWin(old, src) { const b = await get(), w = b.wins.find(w => w.src === old); if (w) { w.src = src; delete w.score; delete w.p; await put(b); } }
export async function advice(kind, ask, bank, n = 2) { const b = await get(), mine = b.wins.filter(w => w.kind === kind).map(w => ({ ...w, s: like(ask, w.ask + ' ' + w.src.slice(0, 200)) * (w.p ? .85 : 1) + (w.score ? (w.score - 60) / 400 : 0) })).filter(w => w.s > .12), built = bank.map(([a, src, re]) => ({ ask: a, src, s: like(ask, a) + like(ask, src) * .3 + .001 + (re ? new Set(ask.match(re) || []).size * .5 : 0) })); const ex = [...mine, ...built].sort((p, q) => q.s - p.s).slice(0, n); return { ex, fixes: b.fixes.filter(f => f.kind === kind).slice(0, 4), learned: ex.filter(e => e.at).length, tips: kind === 'game' ? tips(b) : [] }; }
/* ---- 育つ記録：どの工夫がよく効いたか、日ごとにどれだけ試して、どれだけ良くなったか ---- */
const HINT = { ごほうび: '高い点のごほうびを、ときどき出す', 新しい敵: 'ちがう動きの敵を、もう1種類出す', だんだん速く: '10〜20秒ごとに敵を速くする', 回復: 'ライフが増える物を、たまに出す', 敵の動き: '敵の動き方を変える', たまを撃つ: '自分がたまを撃てるようにする', 敵も撃つ: '敵にも、たまを撃たせる', ボーナスの時間: '取る物が一度にたくさん出る時間を作る', 目標: '点の目標をこえたら勝ちにする', まぜる: 'ほかのゲームの敵や物をまぜる' };
export const rank = b => Object.entries(b.moves || {}).filter(([, v]) => v.n >= 5).map(([k, v]) => ({ k, n: v.n, r: v.up / v.n })).sort((p, q) => q.r - p.r);
const tips = b => rank(b).filter(x => HINT[x.k] && x.r > .2).slice(0, 3).map(x => HINT[x.k]);
// 夜の仕事が1つ終わるたびに呼ぶ。moves：工夫ごとの試した数と良くなった数。day：その回の結果
export async function grow({ moves = {}, n = 0, first = 0, best = 0, once = 0, tried = 0, practice = false }) {
  const b = await get(); for (const [k, v] of Object.entries(moves)) { const o = b.moves[k] ||= { n: 0, up: 0 }; o.n += v.n; o.up += v.up; if (o.n > 400) { o.n = Math.round(o.n / 2); o.up = Math.round(o.up / 2); } } // 古い手ごたえは、少しずつ薄める
  const t = new Date(), d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; let x = b.days.at(-1); if (x?.d !== d) b.days.push(x = { d, n: 0, jobs: 0, first: 0, best: 0, once: 0, tried: 0, own: 0 }); x.n += n; x.once += once; x.tried += tried; if (best) { x.jobs++; x.first += first; x.best += best; if (practice) x.own++; } b.days = b.days.slice(-60); await put(b);
}
