// オーバーモデル：保存領域をメモリの代わりに使い、大きいモデルを1層ずつ読み込んで動かすモード（選んだ時だけ）
import { OverBrain } from './brain/over-brain.js'; import { ls } from './models.js'; import { $, el, toast } from './dom.js'; import { esc } from './text.js';
export const OVER = [
  { id: 'qwen2.5-3b', label: 'Qwen2.5 3B', gb: 2.0, size: 1997879712, vram: 0, note: 'Qwenの研究用ライセンス（商用には使えません）', url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_0.gguf' },
  { id: 'qwen3-4b', label: 'Qwen3 4B', gb: 2.4, size: 2375773472, vram: 0, think: true, ctx: 1024, note: 'Apache 2.0。3Bよりさらに遅くなります', url: 'https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_0.gguf' },
];
export const list = () => [...OVER, ...(window.__overExtra || [])];
const sup = () => typeof navigator.storage?.getDirectory === 'function' && typeof WebAssembly === 'object';
const pinFor = dev => Math.round(dev.ram * 1024 * (dev.mobile ? 0.1 : 0.2)); // 余裕のある端末ほど、多くの層をメモリに残して速くする
export async function startOver(app) {
  const m = list().find(x => x.id === app.settings.over); if (!m || !sup()) return false; const box = el('<div class="setup"><div class="prog"><i></i></div><p></p></div>'); if (!app.msgs.length) $('#empty').prepend(box); let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  try {
    const est = await navigator.storage.estimate?.(); if (!ls.get('overHave', []).includes(m.id) && est?.quota && est.quota - est.usage < m.size * 1.12) throw new Error(`空き容量が足りません（約${(m.gb * 1.1).toFixed(1)}GB必要です）`); await navigator.storage.persist?.();
    const b = await app.brains.swap(m, 'over', (p, t) => { box.querySelector('i').style.width = p * 100 + '%'; box.querySelector('p').textContent = `オーバーモデル ${m.label}　${t || ''}`; }, x => new OverBrain(x, { ctx: x.ctx || 1536, pinMB: x.pinMB ?? pinFor(app.dev), onLayer: ({ l, L, n }) => { app.bs = { s: l === L ? 'ready' : 'over', model: `${m.label}　${l}/${L}層${n > 1 ? `（文脈${n}語を読んでいます）` : ''}`, role: 'over' }; const s = $('#state .dot + span'); if (s) s.textContent = `オーバーモデル ${l === L ? m.label : app.bs.model}`; if (l === L) app.bs.model = m.label; } }));
    app.brains.over = b; ls.set('overHave', [...new Set([...ls.get('overHave', []), m.id])]); return true;
  } finally { box.remove(); lock?.release?.(); }
}
export function record(s) { ls.set('overBench', { tps: s.tps, ttft: s.ttft, prompt: s.prompt, readMBs: s.readMBs, readShare: s.readShare, mbPerTok: s.mbPerTok, at: Date.now() }); }
export function panel(o, { app, brains, li, h3, p, row, btn, save, show, toast, confirmBox }) {
  o.append(h3('オーバーモデル（遅いが大きい）')); if (!sup()) return o.append(p('このブラウザでは保存領域を直接読めないため、使えません。'));
  o.append(p('メモリに入りきらない3〜4B級のモデルを、保存領域から1層ずつ読み込んで動かします。1文字ごとに全部の層を読み直すので、とても遅くなります（iPhoneでは1語に数秒かかる見込みです）。急がない質問向けです。いつでも通常モデルへ戻せます。'));
  const b = ls.get('overBench'), have = ls.get('overHave', []); if (b) o.append(p(`この端末での実測：${b.tps.toFixed(2)} tok/s／返事が始まるまで${b.ttft.toFixed(0)}秒（文脈${b.prompt}語）／読み込み${Math.round(b.readMBs)}MB/秒／1語あたり${Math.round(b.mbPerTok)}MBを読み込み（時間の${Math.round(b.readShare * 100)}%）${b.tps < 1 ? '。会話に使うには遅すぎる速さです' : ''}`));
  const set = async id => { app.settings.over = id; await save(); show(); };
  const no = li('使わない（通常モデル）', '', `<span class="radio ${app.settings.over ? '' : 'on'}"></span>`); no.onclick = async () => { await set(null); if (brains.over) { brains.over = null; if (brains.has('chat')) brains.start('chat').then(() => toast('通常モデルに戻しました')).catch(e => toast(e.message)); else { await brains.cur?.unload(); brains.cur = null; brains.on({ s: 'none' }); } } }; o.append(no);
  for (const m of list()) { const x = li(m.label, `約${m.gb}GB・${m.note || ''}${have.includes(m.id) ? '・ダウンロード済み' : ''}`, `<span class="radio ${app.settings.over === m.id ? 'on' : ''}"></span>`); x.onclick = async () => { if (await confirmBox(`${m.label} をオーバーモデルとして使いますか？\n\n${have.includes(m.id) ? '' : `約${m.gb}GBをダウンロードします。Wi-Fiで行ってください。\n`}返事はとても遅くなります。`, '使う')) await set(m.id); }; o.append(x); if (have.includes(m.id) && app.settings.over !== m.id) o.append(row(btn(`${m.label}を端末から消す`, () => { const w = new Worker(new URL('./over/over-worker.js', import.meta.url), { type: 'module' }); w.onmessage = () => { w.terminate(); ls.set('overHave', have.filter(i => i !== m.id)); show(); }; w.postMessage({ op: 'delete', id: m.id }); }, 'ng'))); }
  if (app.settings.over && brains.over?.id !== app.settings.over) o.append(row(btn('開き直してオーバーモデルを始める', () => location.reload(), 'go')));
  if (brains.over) o.append(p(`動作中：全${brains.over.info.L}層のうち${brains.over.info.pin}層はメモリに置いたまま、残りを毎回読み込んでいます（重み${brains.over.info.totalMB}MBに対し、使用メモリ約${brains.over.info.memMB}MB）。`));
}
