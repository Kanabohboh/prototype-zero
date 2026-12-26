// 育てる係（evolve.js の Farm）を、画面とは別の所（Worker）で動かす窓口。画面が隠れていても遅くならず、アバターの動きも止めない
import { Farm, SEEDS } from './evolve.js'; import { BANK } from './bank.js'; import { refit } from './maker.js';
let F = null, list = [];
const short = x => ({ n: F.n, top: F.top, still: F.still, first: F.first, ...(x ? { got: x.score || 0, errs: x.errs?.length || 0 } : {}) });
export async function handle({ op, ...m }) {
  if (op === 'open') { F = new Farm(m.ask, { ...m.st, book: m.book || {}, cast: m.st?.cast || {}, breathe: m.breathe || (async () => {}) }); list = [...(m.extra || []), ...BANK.game.map(x => x[1]), ...SEEDS.map(x => x[1])]; return short(); }
  if (op === 'go') return F.seeded < list.length && await F.seed(list, refit) ? short() : short(await F.step());
  if (op === 'put') return short(await F.put(m.src, m.mv || ''));
  if (op === 'cast') { F.cast = m.cast; return short(); }
  if (op === 'state') return { st: F.state(), fresh: F.fresh };
  if (op === 'best') return F.best(m.n || 3);
}
// 画面側から使う。Workerを使えない時は、画面の中で少しずつ動かす
export function openFarm() {
  let w = null, id = 0; const wait = new Map(); try { w = new Worker(new URL('./farm-worker.js', import.meta.url), { type: 'module' }); w.onmessage = ({ data: d }) => { const p = wait.get(d.i); wait.delete(d.i); d.e ? p?.[1](new Error(d.e)) : p?.[0](d.r); }; w.onerror = e => { e.preventDefault?.(); w = null; for (const p of wait.values()) p[1](new Error('育てる係が止まりました')); wait.clear(); }; } catch { w = null; }
  const yieldUp = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
  return { call: (op, m = {}) => w ? new Promise((ok, ng) => { wait.set(++id, [ok, ng]); w.postMessage({ i: id, op, ...m }); }) : handle({ op, ...m, breathe: yieldUp }), close() { w?.terminate(); w = null; for (const p of wait.values()) p[1](new Error('やめました')); wait.clear(); } };
}
