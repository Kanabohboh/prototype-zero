import * as db from './db.js'; import * as lib from './library.js'; import * as cas from './cassette.js'; import * as st from './stores.js'; import * as F from './files.js'; import * as M from './models.js';
import * as teach from './teach.js'; import { importModel, app, brains, agent, host, pc, pairWith, awake, diag, copyDiag, paintState, replan, layout, closeDrawer, openChat, importChat, voiceOk, paintMic } from './main.js'; import { $, el, toast, confirmBox, svg } from './dom.js'; import { esc, clip } from './text.js';
export const S = {}; const sheet = $('#sheet'), body = $('#sBody'); let stack = [];
const show = () => { const [t, f] = stack[stack.length - 1]; $('#sTitle').textContent = t; body.replaceChildren(); body.onclick = null; body.scrollTop = 0; $('#sBack').style.visibility = stack.length > 1 ? '' : 'hidden'; f(body); };
export function openSheet(t, f) { stack = [[t, f]]; show(); sheet.inert = false; sheet.classList.add('on'); }
export function pushSheet(t, f) { stack.push([t, f]); show(); if (!sheet.classList.contains('on')) { sheet.inert = false; sheet.classList.add('on'); } }
export function closeSheet() { sheet.classList.remove('on'); sheet.inert = true; stack = []; setTimeout(() => { if (!stack.length) body.replaceChildren(); }, 300); layout(); if (!app.run) agent.prewarm(); }
$('#sClose').onclick = closeSheet; $('#sBack').onclick = () => { stack.pop(); stack.length ? show() : closeSheet(); };
addEventListener('keydown', e => { if (e.key === 'Escape') { if (sheet.classList.contains('on')) closeSheet(); else closeDrawer(); } });
const save = () => db.kset('settings', app.settings);
const pick = (accept, cb) => { const i = $('#fAny'); i.accept = accept; i.value = ''; i.onchange = () => i.files[0] && cb(i.files[0]); i.click(); };
const li = (t, s = '', right = '') => el(`<button class="li"><span class="g">${esc(t)}${s ? `<small>${esc(s)}</small>` : ''}</span>${right}</button>`);
const sw = (t, s, on, cb) => { const b = li(t, s, `<span class="sw ${on ? 'on' : ''}"></span>`); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', !!on); b.onclick = async () => { const w = b.querySelector('.sw'), v = !w.classList.contains('on'); if (await cb(v) !== false) { w.classList.toggle('on', v); b.setAttribute('aria-checked', v); } }; return b; };
const h3 = t => el(`<h3>${esc(t)}</h3>`), p = t => el(`<p>${esc(t)}</p>`), row = (...b) => { const r = el('<div class="row"></div>'); r.append(...b); return r; }, btn = (t, f, c = '') => { const b = el(`<button class="btn ${c}">${esc(t)}</button>`); b.onclick = f; return b; };
const mb = n => n > 1e6 ? (n / 1e6).toFixed(1) + 'M文字' : Math.max(1, Math.round(n / 1000)) + 'K文字';

function addModel() {
  pick('.gguf', async f => { if (app.run || host.serving) return toast('回答が終わってから入れてください'); openSheet('自分のモデル', z => { const t = p('読み込んでいます'), bar = el('<div class="prog"><i></i></div>'); z.append(h3(f.name), bar, t, p('このまま画面を開いておいてください。')); app.loading = true; importModel(f, (x, s) => { bar.firstChild.style.width = x * 100 + '%'; t.textContent = `${Math.round(x * 100)}% ${s || ''}`; }).then(r => { closeSheet(); toast(`${r.label} が、ゼロの頭脳になりました`); }, e => { t.textContent = '入れられませんでした：' + e.message; bar.remove(); }).finally(() => { app.loading = false; }); }); });
}
export function openSettings(page) {
  openSheet('設定', b => { for (const [k, t, s] of [['model', 'モデル', '頭脳の選択・切り替え・実測の速さ'], ['link', app.dev.mobile ? 'PCとつなぐ' : 'スマホとつなぐ', app.dev.mobile ? 'PCのモデルをゼロの頭脳にする' : 'このPCをスマホのゼロの頭脳にする'], ['cassette', 'カセット', '差す・外す・書き出す・作る'], ['teach', '追加学習', '自分のお手本で、話し方を学ばせる（LoRA）'], ['mem', '蓄え', 'ソウル・メモリー・スタディ・プロジェクト・ストレージ'], ['general', '一般', '検索・声・保存容量・書き出しと読み込み'], ['future', 'これから', '友達連携（今は使えません）']]) { const x = li(t, s); x.onclick = () => pushSheet(t, P[k]); b.append(x); } });
  if (page) pushSheet({ model: 'モデル', cassette: 'カセット', mem: '蓄え', link: app.dev.mobile ? 'PCとつなぐ' : 'スマホとつなぐ' }[page], P[page]);
}
const P = {
  async model(b) {
    const d = app.dev, t = M.ls.get('tune', {}), lim = Math.round(M.limit(d)), pr = app.settings.models ||= {}, have = M.downloaded(), eng = app.plan.engine, r1 = M.ls.get('cpuTps');
    const radio = (label, sub, on, cb, ok = true) => { const x = li(label, sub, `<span class="radio ${on ? 'on' : ''}"></span>`); if (!ok) x.classList.add('off'); x.onclick = cb; b.append(x); }, change = async (k, v) => { pr[k] = v; await save(); await replan(); show(); S.need = true; };
    b.append(h3('動かし方')); const ch = pr.engine || '', reset = v => { const z = M.ls.get('tune', {}); z.gpuBad = 0; M.ls.set('tune', z); return change('engine', v); };
    radio(`自動（今は${eng === 'cpu' ? '軽量エンジン' : 'GPU'}）`, 'スマホでは軽量エンジンから始めます', !ch, () => change('engine', ''));
    radio('軽量エンジン（CPU）', d.cpu ? 'GPUを使わない、落ちにくい方。最初に試すのはこちら' : 'このブラウザでは使えません', ch === 'cpu', () => d.cpu ? change('engine', 'cpu') : toast('このブラウザでは使えません'), d.cpu);
    radio('GPU（WebLLM）', d.gpu ? '動けば速く、大きいモデルも選べます。端末によっては途中で落ちます' : 'このブラウザではWebGPUを使えません', ch === 'gpu', async () => { if (!d.gpu) return toast('このブラウザではWebGPUを使えません'); if (d.mobile && ch !== 'gpu' && !await confirmBox('GPUで動かしますか？\n\n端末によっては、読み込みや回答の途中で画面が落ちます。2回落ちたら、自動で軽量エンジンに戻します。', '使う')) return; reset('gpu'); }, d.gpu);
    b.append(p(`${d.gpu ? `WebGPU：使えます／メモリの見積もり：約${d.ram}GB${eng === 'gpu' ? `／モデルに使う目安：${lim}MBまで${t.cap ? '（落ちた記録があるので下げています）' : t.up > 1 ? '（安定しているので上げています）' : ''}` : ''}` : 'WebGPU：使えません'}${eng === 'cpu' ? `／並列計算：${d.iso ? '使えます' : '使えません（一度閉じて開き直すと使えることがあります）'}` : ''}`));
    if (eng === 'cpu' && r1) b.append(p(`この端末での実測：${r1.tps.toFixed(1)} tok/s（並列${r1.threads}）`)); if (eng === 'gpu' && t.tps) b.append(p(`最近の実測：${t.tps.toFixed(1)} tok/s`));
    const list = (role, title, rows, extra) => {
      b.append(h3(title)); const auto = (role === 'math' ? null : M.recommend(rows, d, role === 'code' ? 1.25 : 1));
      if (auto) radio(`自動（${auto.label}）`, 'この端末で動く一番強いもの', !pr[role], () => change(role, '')); if (extra) radio(extra[1], extra[2], role === 'math' ? !pr[role] : pr[role] === extra[0], () => change(role, extra[0]));
      for (const m of [...rows].sort((a, b) => (b.vram <= lim) - (a.vram <= lim))) { const ok = m.vram <= lim; if (!ok && m.vram > lim * 3 && !have.includes(m.id)) continue; radio(m.label, `約${m.gb}GB・使用メモリ目安${Math.round(m.vram)}MB${have.includes(m.id) ? '・ダウンロード済み' : ''}${ok ? '' : '・目安超え'}`, pr[role] === m.id, () => ok ? change(role, m.id) : toast('この端末のメモリの目安を超えるので選べません'), ok); }
    };
    if (eng === 'gpu') { list('chat', '会話用', app.cat.chat); list('code', 'コード用', app.cat.code, ['none', '使わない', '会話用モデルとカセットで答えます']); list('math', '計算補助用（文章題の式を立てる係）', app.cat.math, ['', '使わない', '会話用モデルが式を立てます']); }
    else if (d.cpu) {
      b.append(h3('会話用')); for (const m of app.cat.cpu.chat) { const ok = m.ram <= d.ram, bad = t.cpuBad?.[m.id]; radio(m.label, `約${m.gb}GB・使用メモリ約${m.mem}MB・${m.note}${have.includes(m.id) ? '・ダウンロード済み' : ''}${bad ? '・前回落ちました' : ok ? '' : '・目安超え'}`, app.plan.chat?.id === m.id, () => { if (!ok) return toast('この端末のメモリの目安を超えるので選べません'); if (bad) { const z = M.ls.get('tune', {}); delete z.cpuBad[m.id]; M.ls.set('tune', z); } change('cpuChat', m.id); }, ok); }
      const c = app.cat.cpu.code[0]; b.append(h3('コード用')); radio(c.label, `約${c.gb}GB・コードの話の時だけ入れ替えます${have.includes(c.id) ? '・ダウンロード済み' : ''}`, pr.cpuCode !== 'none', () => change('cpuCode', '')); radio('使わない', '会話用モデルとカセットで答えます', pr.cpuCode === 'none', () => change('cpuCode', 'none'));
      if (t.cpuLv) b.append(p(`前に途中で落ちたので、軽くして動かしています（段階${t.cpuLv}／3）。`));
    }
    if (app.plan.chat) {
      b.append(p('メモリに載せるのは常に1つだけで、話の内容で自動的に入れ替えます。まだ端末に無いモデルは、次に開いた時にダウンロードします。'));
      const need = ['chat', 'code', 'math'].filter(r => app.plan[r] && !have.includes(app.plan[r].id)), other = !need.length && brains.cur?.id !== app.plan.chat.id && brains.cur?.id !== app.plan.code?.id;
      b.append(row(...(need.length ? [btn(`開き直してダウンロード（約${need.reduce((s, r) => s + app.plan[r].gb, 0).toFixed(1)}GB）`, async () => { await db.kset('fetch', need); sessionStorage.setItem('zero.skip', '1'); location.reload(); }, 'go')] : [btn(other ? 'このモデルに切り替える' : 'このモデルを載せ直す', async () => { closeSheet(); try { if (brains.cur) { await brains.cur.unload(); brains.cur = null; } await brains.start('chat'); await replan(); } catch (e) { toast(clip(e.message, 80)); } }, other ? 'go' : '')]), ...(t.cap || t.up > 1 || t.smallCtx || t.cpuLv ? [btn('落ちた記録を消す', async () => { M.ls.set('tune', { v: 2 }); await replan(); show(); })] : [])));
    }
    b.append(h3('自分のモデル'), p('LoRAで学習したモデルや、配布されているGGUFを入れられます。Llama・Qwen2・Qwen3の形で、Q4_0・Q4_K・Q5_K・Q6_K・Q8_0・F16に対応。GPUは使わず、軽量エンジンで動きます。'), row(btn('.gguf を入れる', addModel, 'go')));
    b.append(h3('うまく動かない時'), p('どこまで進んで止まったかの記録です。コピーして、直してくれる人に渡せます。会話や記憶の中身は入っていません。'), row(btn('診断をコピー', copyDiag), btn('中身を見る', () => pushSheet('診断', z => { const q = el('<pre class="diag" style="white-space:pre-wrap;word-break:break-all;font-size:12px;user-select:text;-webkit-user-select:text"></pre>'); q.textContent = diag(); z.append(q); }))));
    if (have.length) { b.append(h3('ダウンロード済みを消す')); for (const id of have) { const m = M.find(app.cat, id), x = li(m?.label || id, m?.cpu ? '軽量エンジン用' : 'GPU用', svg('del')); x.onclick = async () => { if (!await confirmBox(`${m?.label || id} を端末から消しますか？\n使う時はもう一度ダウンロードが必要です。`, '消す', true)) return; if (brains.cur?.id === id) { await brains.cur.unload(); brains.cur = null; app.bs = { s: 'none' }; paintState(); } const w = new Worker(new URL(m?.cpu ? './over/over-worker.js' : './brain/webllm-worker.js', import.meta.url), { type: 'module' }); w.onmessage = async e => { w.terminate(); if (e.data.ev === 'deleted') { M.markDownloaded(id, false); if (m?.mine) M.setMine(M.mine().filter(x => x.id !== id)); await replan(); show(); } else toast('消せませんでした'); }; w.postMessage(m?.cpu ? { op: 'delete', id } : { op: 'delete', model: id }); }; b.append(x); } }
    const o = el('<div></div>'); b.append(o); try { (await import('./over.js')).panel(o, { app, brains, li, h3, p, row, btn, save, show, toast, confirmBox, closeSheet }); } catch (e) { console.warn(e); }
    b.append(p(`WebLLM ${app.cat?.webllm || ''}`));
  },
  async link(b) { const { hostPage, phonePage } = await import('./link/view.js'); (app.dev.mobile ? phonePage : hostPage)(b, { app, host, pc, pairWith, awake, brains, li, sw, h3, p, row, btn, save, show, toast, confirmBox, closeSheet, el, svg }); },
  async teach(b) { await teach.page(b, { app, pc, h3, p, row, btn, li, svg, el, show, pushSheet, toast, confirmBox, pick, F, back: () => { stack.pop(); show(); }, openModel: () => addModel() }); },
  async cassette(b) {
    const base = await cas.base(), cs = await cas.list(), code = cs.find(c => c.bundled === 'code');
    b.append(h3('差しているカセット'));
    for (const c of cs) { const v = cas.vet(c.always || ''); const x = sw(c.name, [c.author && `作者 ${c.author}`, c.desc, `${c.n}項目・${mb(c.bytes)}`, v.blocked.length ? `安全のため${v.blocked.length}行を無効化` : ''].filter(Boolean).join('／'), c.on, async on => { await cas.toggle(c.id, on); paintState(); }); b.append(x, row(btn('中身', () => pushSheet(c.name, z => view(z, c))), btn('書き出す', async () => { const f = await cas.exportFile(c.id); F.download(f.name, f.blob); }), btn('共有', async () => { const f = await cas.exportFile(c.id); if (!await F.share(f.name, f.blob)) { F.download(f.name, f.blob); toast('共有シートを使えないので保存しました'); } }), btn('外す', async () => { if (await confirmBox(`「${c.name}」を外して端末から消しますか？\n覚えたこと（蓄え）は残ります。`, '外す', true)) { await cas.eject(c.id); paintState(); show(); } }, 'ng'))); }
    if (!cs.length) b.append(p('まだ差していません。差すと、ゼロの得意分野と性格が変わります。'));
    const prog = el('<div hidden><div class="prog"><i></i></div><p></p></div>'), run = async (label, f) => { prog.hidden = false; prog.lastChild.textContent = label; try { await f(x => { prog.querySelector('i').style.width = x * 100 + '%'; prog.lastChild.textContent = `${label} ${Math.round(x * 100)}%`; }); await paintState(); show(); toast('カセットを差しました'); } catch (e) { prog.hidden = true; toast(clip(e.message, 80)); } };
    b.append(prog, row(btn('ファイルを読み込む', () => pick('.md,.txt,.markdown,text/*', f => run(`${f.name} を読み込み中`, g => cas.insert(f, { onProgress: g }))), 'go'), btn('ここで作る', () => pushSheet('カセットを作る', maker))));
    if (!code) { b.append(h3('同梱のカセット')); const x = li('コードカセット', '開発者用。コードの知識・設計の型・動く完成品。約27MBを読み込みます（端末の中では圧縮して保存）', ''); x.onclick = () => run('コードカセットを差しています', g => cas.installBundled('c-code', 'code', 'cassette', g)); b.append(x); }
    b.append(h3('底上げ用（常に有効）'), base ? li(base.name, `${base.desc}（${base.n}項目）`) : p('まだ読み込まれていません。'), p('会話の進め方・わからない時の振る舞い・道具と記憶の使い方です。外したり書き換えたりはできません。性格と口癖は、あなたのカセットが優先されます。'));
  },
  async mem(b) {
    for (const [k, t] of Object.entries(st.KINDS)) { const n = (await st.all()).filter(i => i.kind === k).length, x = li(t, st.KIND_DESC[k], `<span class="dim">${n}</span>`); x.onclick = () => pushSheet(t, z => kind(z, k)); b.append(x); }
    b.append(h3('知識パック（スタディに先に入れておく資料）')); const ps = await cas.packs(); for (const c of ps) { b.append(sw(c.name, `${c.n}項目・${mb(c.bytes)}`, c.on, on => cas.toggle(c.id, on)), row(btn('消す', async () => { if (await confirmBox(`知識パック「${c.name}」を消しますか？`, '消す', true)) { await cas.eject(c.id); show(); } }, 'ng'))); }
    b.append(p('分野ごとのテキストやMarkdownを入れておくと、圧縮して保存し、質問に関係する所だけ取り出します。'), row(btn('知識パックを入れる', () => pick('.md,.txt,.csv,text/*', async f => { toast('読み込んでいます'); try { await cas.insert(f, { type: 'pack' }); show(); } catch (e) { toast(clip(e.message, 80)); } }))));
  },
  async general(b) {
    const s = app.settings, deep = () => app.agent?.thinks?.(); b.append(h3('考え方'), sw('いつもじっくり考えてから答える', deep() ? '切っている時は、難しい質問の時だけ考えます。入れると、返事が始まるまで長くなります。' : '4B以上のQwen3系のモデルで効きます。切っている時は、難しい質問の時だけ考えます。', s.think === 'on', v => { s.think = v ? 'on' : 'auto'; save(); }), h3('検索'), sw('「〜とは？」でWikipediaを調べる', '送るのは検索する言葉だけです。会話・記憶・ファイルは送りません。', s.wikiAuto !== false, v => { s.wikiAuto = v; save(); }), h3('声'), sw('返答に読み上げボタンを出す', '端末の中の音声だけを使います', s.tts, v => { s.tts = v; save(); }));
    if (voiceOk) b.append(sw('音声入力', 'ブラウザの音声認識を使います', s.voice, async v => { if (v && !await confirmBox('音声入力では、話した音声がブラウザの提供元（Appleなど）のサーバーへ送られる場合があります。端末の中だけで処理されるとは確認できません。\n\nそれでも使いますか？', '使う')) return false; s.voice = v; save(); paintMic(); }));
    const e = await navigator.storage?.estimate?.().catch(() => null), per = await navigator.storage?.persisted?.().catch(() => false); b.append(h3('保存容量'), p(`${e ? `使用中 約${(e.usage / 1e9).toFixed(2)}GB` : '使用量を調べられません'}${per ? '／消えにくい保存：有効' : '／消えにくい保存：未許可（ホーム画面に追加すると残りやすくなります）'}`));
    b.append(h3('書き出し・読み込み'), row(btn('蓄えとチャットを書き出す', async () => { const j = { app: 'prototype-zero', type: 'all', v: 1, mem: await st.all(), chats: await db.all('chats'), msgs: await db.all('msgs'), files: await db.all('files') }; F.download(`zero-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(j)); }), btn('読み込む', () => pick('.json,application/json', async f => { try { const j = JSON.parse(await f.text()); if (j.app !== 'prototype-zero') throw new Error('ゼロの書き出しファイルではありません'); if (j.type === 'chat') { closeSheet(); return openChat(await importChat(j)); } for (const i of j.mem || []) await st.add(i.text, { kind: i.kind, title: i.key, src: i.src, ref: i.ref, wrong: i.wrong }); for (const c of j.chats || []) await db.put('chats', c); await db.putMany('msgs', j.msgs || []); for (const x of j.files || []) { await db.put('files', x); await F.index(x); } toast('読み込みました'); show(); } catch (e2) { toast(clip(e2.message, 80)); } }))), p('書き出したファイルには、あなたのことが書かれています。渡す相手に気をつけてください。'));
  },
  future(b) { b.append(h3('友達連携（将来案。今は使えません）'), p('許可した友達のスマホと直接つないで、答えを見比べたり、作業を分け合ったりする案です。'), h3('今はできないこと'), p('画像や動画を作ること、画像の中身を見ること、アカウントでの同期、Wikipedia以外のWeb検索はできません。')); },
};
async function kind(b, k) {
  const items = (await st.all()).filter(i => i.kind === k), ta = el('<textarea class="field" rows="2" placeholder="書き足す"></textarea>'); b.append(ta, row(btn('追加', async () => { if (ta.value.trim()) { await st.add(ta.value, { kind: k, src: 'user' }); show(); } }, 'go'))); if (!items.length) b.append(p('まだ何もありません。'));
  for (const i of items) { const x = li(i.text, [new Date(i.at).toLocaleDateString('ja-JP'), i.decided ? '決定' : '', i.src === 'wiki' ? 'Wikipedia' : i.src === 'auto' ? '自動で要約' : '', i.past?.length ? `前は「${clip(i.past[0].text, 24)}」` : ''].filter(Boolean).join('・')); x.onclick = () => { const e = el('<div><textarea class="field" rows="3"></textarea></div>'), sel = el(`<select class="field" style="margin-top:8px">${Object.entries(st.KINDS).map(([a, n]) => `<option value="${a}" ${a === i.kind ? 'selected' : ''}>${n}</option>`).join('')}</select>`); e.firstChild.value = i.text; e.append(sel, row(btn('保存', async () => { i.text = e.firstChild.value.trim() || i.text; i.kind = sel.value; await st.put(i); show(); }, 'go'), btn('消す', async () => { await st.remove(i.id); show(); }, 'ng'))); x.replaceWith(e); }; b.append(x); }
  if (k === 'storage') { const fs = (await db.all('files')).sort((a, c) => c.at - a.at); if (fs.length) b.append(h3('ファイル')); for (const f of fs) { const x = li(f.name, `${mb(f.size)}・${new Date(f.at).toLocaleDateString('ja-JP')}`); x.onclick = () => x.nextSibling?.classList?.contains('row') ? x.nextSibling.remove() : x.after(row(btn('保存', () => F.download(f.name, f.text)), btn('共有', () => F.share(f.name, f.text)), btn('消す', async () => { await F.remove(f.id); show(); }, 'ng'))); b.append(x); } }
}
async function view(b, c) {
  const v = cas.vet(c.always || ''); b.append(h3('常時部分'), p(v.text || 'なし')); if (v.blocked.length) { b.append(h3('無効にした行')); for (const x of v.blocked) b.append(p(`${x.why}：${x.line}`)); }
  b.append(h3('変わっていないか')); const q = p('確認中'); b.append(q); lib.verify(c.id).then(ok => { q.textContent = ok ? '差した時の中身のままです。' : '差した時と中身が違います。差し直してください。'; });
  b.append(h3('最初の項目')); for (const k of await lib.chunks(c.id, [...Array(Math.min(8, c.n)).keys()], c)) b.append(li(k.h || '（見出しなし）', clip(k.text.replace(/\s+/g, ' '), 90)));
}
function maker(b) {
  const f = (l, r, ph) => { const t = el(r ? `<textarea class="field" rows="${r}"></textarea>` : '<input class="field">'); t.placeholder = ph; b.append(h3(l), t); return t; };
  const n = f('名前', 0, '例：おだやかな先輩'), a = f('作者', 0, '書かなくても大丈夫です'), al = f('常時部分（性格・口癖・いつも守ってほしいこと）', 5, '例：\n- おだやかな先輩のように話す\n- 語尾に「だね」をよく使う'), k = f('知識（いくら長くても大丈夫です）', 8, '例：\n## うちの店の営業時間\n平日は10時から19時。水曜は休み。');
  b.append(row(btn('作って差す', async () => { if (!n.value.trim() || !(al.value.trim() || k.value.trim())) return toast('名前と、常時部分か知識を書いてください'); const kn = k.value.trim(); const md = `---\nカセット: ${n.value.trim()}\n作者: ${a.value.trim()}\nバージョン: 1\n---\n\n# 常時\n${al.value.trim()}\n\n# 知識\n${kn && !/^#/m.test(kn) ? '## メモ\n' : ''}${kn}\n`; await cas.insert(new File([md], n.value.trim() + '.md', { type: 'text/markdown' })); paintState(); $('#sBack').click(); toast('カセットを差しました'); }, 'go')), p('普通のテキストやMarkdownで書いたファイルも、そのまま読み込めます。'));
}
