// 腕前帳：ゼロが作品づくりで覚えたこと。間違えた書き方と直した書き方の組、うまくいった作品を残し、次に作る時のお手本と注意にする。
// 使うほど、同じ間違いが減り、本人の好みに近いお手本が増える。この端末の中だけに置く
import * as db from '../db.js'; import { terms, clip } from '../text.js';
const get = async () => ({ wins: [], fixes: [], ...(await db.kget('skill', {})) }), put = b => db.kset('skill', b);
export const book = get;
export const forget = () => put({ wins: [], fixes: [] });
const like = (a, b) => { const A = new Set(terms(a)), B = terms(b); return A.size && B.length ? B.filter(t => A.has(t)).length / Math.sqrt(A.size * B.length) : 0; }, chars = (a, b) => { const A = new Set(a); return [...b].filter(c => A.has(c)).length / Math.max(a.length, b.length, 1); };
// 直す前と後の文を比べて、間違えた行と、直した行を組にして覚える
export async function learnFix(kind, before, after, errs) {
  const B = before.split('\n'), A = after.split('\n'), was = new Set(B.map(x => x.trim())), fresh = A.map(x => x.trim()).filter(x => x && !was.has(x)), b = await get(); let n = 0;
  for (const e of errs.slice(0, 4)) { const bad = (B[e.l - 1] || '').trim(); if (!bad || e.l === 1) continue; const good = fresh.map(x => [chars(bad, x), x]).sort((p, q) => q[0] - p[0])[0]; if (!good || good[0] < .45) continue; const o = b.fixes.find(f => f.kind === kind && chars(f.bad, bad) > .85); if (o) { o.n++; o.good = good[1]; } else b.fixes.push({ kind, bad: clip(bad, 80), good: clip(good[1], 80), why: clip(e.m, 80), n: 1, at: Date.now() }); n++; }
  if (n) { b.fixes = b.fixes.sort((p, q) => q.n - p.n || q.at - p.at).slice(0, 40); await put(b); } return n;
}
export async function learnWin(kind, ask, src) { const b = await get(); if (src.length > 1800) return; b.wins = [{ kind, ask: clip(ask, 120), src, at: Date.now() }, ...b.wins.filter(w => w.src !== src && !(w.kind === kind && like(w.ask, ask) > .8))].slice(0, 40); await put(b); }
// 直した作品は、直した後のものをお手本にする
export async function betterWin(old, src) { const b = await get(), w = b.wins.find(w => w.src === old); if (w) { w.src = src; await put(b); } }
export async function advice(kind, ask, bank, n = 2) { const b = await get(), mine = b.wins.filter(w => w.kind === kind).map(w => ({ ...w, s: like(ask, w.ask + ' ' + w.src.slice(0, 200)) })).filter(w => w.s > .12), built = bank.map(([a, src, re]) => ({ ask: a, src, s: like(ask, a) + like(ask, src) * .3 + .001 + (re ? new Set(ask.match(re) || []).size * .5 : 0) })); const ex = [...mine, ...built].sort((p, q) => q.s - p.s).slice(0, n); return { ex, fixes: b.fixes.filter(f => f.kind === kind).slice(0, 4), learned: ex.filter(e => e.at).length }; }
