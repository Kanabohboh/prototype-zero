// スマホの画面から、つないだPCのモデルを選ぶ
import { esc } from '../text.js';
const STEP = { wait: '順番を待っています', dl: 'ダウンロード中', load: 'メモリに載せています' };
export function pcModels(b, { pc, h3, p, row, btn, li, el, toast, confirmBox }) {
  const box = el('<div></div>'); b.append(h3('PCのモデル'), box); let busy = false;
  const show = (s, v = 0, l = '') => { let g = box.querySelector('[data-run]'); if (!g) { g = el('<div data-run><p></p><div class="prog"><i></i></div><p>終わるまで、質問への返事は待ってもらいます。この画面は閉じても大丈夫です。</p></div>'); box.replaceChildren(g); } g.querySelector('p').textContent = `${l ? l + '：' : ''}${STEP[s] || '切り替えています'}${v ? ` ${Math.round(v * 100)}%` : ''}`; g.querySelector('i').style.width = v * 100 + '%'; };
  const set = async (role, m, r) => {
    if (busy) return; if (m.id === (role === 'code' ? r.csel : r.sel) && !r.over) return toast('今、これを使っています'); const a = [];
    if (m.o) a.push(`PCの目安を超えています（使うメモリ 約${m.mb}MB${r.lim ? `／目安 ${r.lim}MB` : ''}）。載らなかった時は、前のモデルに戻します。PCの画面ごと落ちた時は、PCで開き直す必要があります。`); if (m.b) a.push('前に、このPCで落ちたことがあります。'); if (m.id && m.id !== 'none' && !m.h) a.push(`PCで約${m.gb}GBをダウンロードします。`);
    if (a.length && !await confirmBox(`${m.l} に変えますか？\n\n${a.join('\n')}`, '変える')) return; busy = true; show('wait');
    try { const l = await pc.pick(role, m.id, (s, v, n) => { if (box.isConnected && STEP[s]) show(s, v, n); }); toast(`PCの${role === 'code' ? 'コード用' : '会話用'}を ${l} にしました`); } catch (e) { busy = false; if (box.isConnected) box.replaceChildren(p(e.message), row(btn('一覧に戻る', load, 'go'))); else toast(e.message); return; } busy = false; load();
  };
  const load = async () => {
    if (!box.isConnected && b.isConnected) b.append(box); box.replaceChildren(p('PCに聞いています')); let r; try { r = await pc.mods(); } catch (e) { if (box.isConnected) box.replaceChildren(p(e.message), row(btn('もう一度', load, 'go'))); return; } if (!box.isConnected || busy) return;
    if (r.now) { show(r.now.s, r.now.p, r.now.l); return setTimeout(() => box.isConnected && !busy && load(), 3000); }
    const one = (role, m, on) => { const x = li(m.l, m.s ?? `約${m.gb}GB・使用メモリ目安${m.mb}MB${m.h ? '・ダウンロード済み' : ''}${m.b ? '・前回落ちました' : m.o ? '・目安超え' : ''}`, `<span class="radio ${on ? 'on' : ''}"></span>`); x.onclick = () => set(role, m, r); return x; }, sort = l => [...l].sort((x, y) => x.o - y.o);
    box.replaceChildren(p(`${r.name}${r.lim ? `・モデルに使える目安 ${r.lim}MB` : ''}${r.over ? '・今はオーバーモデルで動いています' : ''}`), h3('会話用'), ...sort(r.chat).map(m => one('chat', m, m.id === r.sel)));
    if (r.code.length) box.append(h3('コード用'), ...sort(r.code).map(m => one('code', m, m.id === r.csel)), one('code', { id: 'none', l: '使わない', s: '会話用モデルとカセットで答えます' }, r.csel === 'none'));
  };
  load();
}
