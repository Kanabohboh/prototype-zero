import * as db from './db.js'; import * as lib from './library.js'; import * as cas from './cassette.js'; import * as st from './stores.js'; import * as F from './files.js'; import * as M from './models.js';
import * as CV from './canvas/view.js'; import { render, blocks } from './md.js'; import { Brains } from './brains.js'; import { OverBrain } from './brain/over-brain.js'; import { Agent } from './agent.js'; import { startAvatar } from './avatar.js'; import { runBoot } from './boot.js'; import { ics } from './tools.js';
import { uid, esc, clip, norm, estTokens, canThink } from './text.js'; import { $, el, toast, confirmBox, svg, popMenu } from './dom.js'; import * as teach from './teach.js'; import { Host } from './link/host.js'; import { Web, readWeb } from './link/web.js'; import { setupSaver } from './saver.js'; import { Duty, spanOf, short } from './duty.js'; import { Client, readLink } from './link/client.js'; import { openSettings, S, openSheet, closeSheet, pushSheet } from './settings.js';

export const app = { chat: null, msgs: [], files: new Map(), pending: [], settings: { wikiAuto: true, tts: true, voice: false }, dev: {}, cat: null, plan: {}, run: null };
const log = $('#log'), empty = $('#empty'), scroll = $('#scroll'), input = $('#input'), wrap = $('#avatarWrap');
const avatar = startAvatar($('#avatar'));
export const brains = app.brains = new Brains({ onState: s => { app.bs = s; paintState(); if (s.stuck) showStuck(s.stuck); else if (s.s === 'ready') hideStuck(); if (s.noCode) toast(`${s.noCode} はメモリに載らないので、会話用の ${s.model} で答えます`); if (s.slow) toast(`この端末では ${s.slow} は遅めです。設定の「モデル」で一段軽いものを選べます`); if (s.up) toast(`この端末なら、もう一段かしこい ${s.up} も動きそうです。設定の「モデル」から選べます`); if (s.s === 'ready') setTimeout(() => agent.prewarm(), 60); } });
export const agent = app.agent = new Agent({ brains, web: () => app.web, settings: app.settings, onEvent: e => { if (e.type === 'timer') armTimers(); if (e.type === 'drop') app.files.delete(e.id); if (e.type === 'over' && e.stats.n > 1) import('./over.js').then(o => o.record(e.stats)); } });

/* ---------- PCとスマホの連携（js/link/） ---------- */
export const host = app.host = new Host({ brains, busy: () => !!app.run || !!app.loading, onChange: () => { paintState(); app.linkView?.(); app.saver?.pace(); }, onNew: d => { toast(`${d.name} とつながりました`); awake(); }, onApply: { chats: x => synced(x), file: f => F.index(f) } });
export const pc = app.pc = brains.pc = new Client({ share: () => app.settings.syncChats !== false, onApply: { chats: x => synced(x), file: f => F.index(f) }, onChange: () => { paintState(); app.linkView?.(); if (pc.on && pc.state === 'ok' && brains.cur && !brains.over && !app.run && !app.loading) brains.free().then(paintState); } }); // PCが頭脳になっている間は、スマホの中のモデルを下ろす
// 常駐係（js/duty.js）：だれも使っていない時間に、頼まれた作品を育てる
let lastTouch = 0; for (const t of ['pointerdown', 'keydown', 'wheel']) addEventListener(t, () => { lastTouch = Date.now(); }, { capture: true, passive: true });
export const duty = app.duty = agent.duty = host.duty = new Duty({ agent, brains, pc, settings: app.settings, near: () => !document.hidden && !app.away && !app.saver?.on || host.devs.some(d => Date.now() - (d.seen || 0) < 90000),
  idle: () => !!app.up && !app.run && !app.loading && !app.digesting && !host.serving && !host.q && !app.box && !$('#input').value && Date.now() - lastTouch > (globalThis.__dutyIdle ?? 9000),
  onMsg: (x, part) => { const m = app.msgs.find(q => q.id === x.id); if (!m) return; if (part) m.night = { ...m.night, ...x.night }; else Object.assign(m, x); if (!m.el?.isConnected) return; const n = near(); (async () => { for (const id of m.files || []) if (!app.files.has(id)) { const f = await db.get('files', id); if (f) app.files.set(id, f); } paint(m, m.el); if (n && !part) toEnd(); })(); },
  onNews: L => { const x = L.at(-1); if (app.away) window.zeroApp.notify('できました', clip(short(x.ask), 60)); if (app.chat?.id === x.chat && !document.hidden && !app.away && !app.saver?.on) duty.read(x.chat); else { toast(`できました：${clip(short(x.ask), 24)}`); layout(); } app.redraw?.(); },
  onChange: () => { paintState(); app.dutyView?.(); app.saver?.pace(); awake(); } });
host.onTeach = d => { clearTimeout(app.tt); app.tt = setTimeout(async () => toast(`${d.name} からお手本が届きました（全部で${(await teach.all()).length}件）`), 800); };
export const web = app.web = host.web = new Web({ pc, onChange: () => { app.webView?.(); host.tell(); } });
pc.onGone = by => { if (by) toast('PC側で連携が外されました'); replan().then(layout); };
let lockW; export async function awake() { if (window.zeroApp) return window.zeroApp.awake(!!(host.devs.length || app.duty?.busy) && app.settings.pcAwake !== false); if (app.moved || !host.devs.length && !app.duty?.busy || app.settings.pcAwake === false || document.hidden || lockW) return; try { lockW = await navigator.wakeLock?.request('screen'); lockW?.addEventListener('release', () => { lockW = null; }); } catch {} } // 頭脳側のPCを眠らせない（このページが見えている間だけ効く）
document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });
export async function pairWith(text, onStep) { const s = readLink(text); if (!s) throw new Error('ゼロの連携QRではないようです'); await pc.pair(s, onStep); await replan(); app.box = null; layout(); toast('PCとつながりました'); }

/* ---------- 状態の行：今どのモデルで答えているか・何を差しているか ---------- */
export async function paintState() {
  const s = app.bs || { s: 'none' }, role = { chat: '会話用', code: 'コード用', math: '計算用', over: 'オーバーモデル' }[s.role] || '';
  const label = s.s === 'load' ? `${s.model} を読み込み中 ${Math.round((s.p || 0) * 100)}%` : s.s === 'over' ? `オーバーモデル ${s.model}` : s.s === 'unload' ? 'モデルを入れ替え中' : s.s === 'down' ? `${s.model} を軽い使い方で読み込み直しています` : s.model ? `${s.role === 'over' ? 'オーバーモデル ' : s.role === 'chat' ? '' : role + ' '}${s.model}` : 'モデル未読み込み';
  const cp = pc.on, ps = { ok: pc.info?.chat ? `PC・${pc.info.chat.label}` : 'PC（モデル未準備）', find: 'PCを探しています', away: 'PCが見つかりません' }[pc.state] || 'PC';
  const near2 = host.devs.filter(d => Date.now() - (d.seen || 0) < 90000), hs = host.serving ? `${host.serving.name}に回答中` : host.devs.length ? (near2.length ? `${near2.map(d => d.name).join('、')} 接続中` : host.up ? 'スマホ待ち受け中' : '中継所につないでいます') : '';
  const cs = (await cas.list()).filter(c => c.on).map(c => c.name);
  $('#state').innerHTML = (cp ? `<button data-go="link"><span class="dot ${pc.state === 'ok' ? 'ok' : pc.state === 'find' ? 'go' : ''}"></span><span>${esc(ps)}</span></button>` : '') + (cp ? '' : `<button data-go="model"><span class="dot ${s.s === 'ready' ? (s.role === 'code' ? 'code' : 'ok') : s.s === 'none' ? '' : 'go'}"></span><span>${esc(label)}</span></button>`) + (hs ? `<button data-go="link"><span class="dot ${host.serving ? 'go' : near2.length ? 'ok' : ''}"></span><span>${esc(hs)}</span></button>` : '') + (duty.on || duty.left.length ? `<button data-go="night"><span class="dot ${duty.on && duty.idle() ? 'go' : ''}"></span><span>${duty.on ? `${duty.on.do === 'train' ? '練習' : '夜の仕事'} ${duty.on.n}通り` : '夜の仕事 待ち'}</span></button>` : '');
  $('#bCas span').textContent = cs.length ? cs.length > 1 ? `${cs[0]} ほか${cs.length - 1}` : cs[0] : 'カセット'; $('#bCas').classList.toggle('on', !!cs.length); $('#bCas').setAttribute('aria-label', cs.length ? 'カセット：' + cs.join('、') : 'カセットなし');
  $('#bThink').hidden = !thinker(); $('#bThink').classList.toggle('on', app.settings.think === 'on'); $('#bThink').setAttribute('aria-pressed', app.settings.think === 'on');
}
$('#bCas').onclick = () => openSettings('cassette');
const thinker = () => { const b = pc.on ? pc.state === 'ok' && pc.brain('chat') : brains.cur?.role === 'chat' ? brains.cur : app.plan?.chat; return !!b && !!(b.model || b).think && canThink(b); };
$('#bThink').onclick = async () => { const on = app.settings.think !== 'on'; app.settings.think = on ? 'on' : 'auto'; await db.kset('settings', app.settings); paintState(); toast(on ? 'いつもじっくり考えてから答えます' : '難しい質問の時だけ、じっくり考えます'); };
$('#state').onclick = e => { const b = e.target.closest('[data-go]'); if (b) openSettings(b.dataset.go); };

/* ---------- 会話の表示 ---------- */
const near = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90;
const toEnd = smooth => { if (smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches) scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'smooth' }); else scroll.scrollTop = scroll.scrollHeight; };
// 送った発言を画面の上に置き、その下に返事が伸びるように、最後の返事に余白を持たせる
let pinned = null; const pin = u => { pinned = u; if (!u?.el?.isConnected) return log.style.removeProperty('--tail'); const h = scroll.clientHeight; log.style.setProperty('--tail', Math.max(0, h - Math.min(u.el.offsetHeight, h * .45) - 44) + 'px'); };
const paintDown = () => { $('#down').hidden = !app.msgs.length || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 140; }; scroll.addEventListener('scroll', paintDown, { passive: true }); $('#down').onclick = () => toEnd(true);
new ResizeObserver(() => { if (pinned) pin(pinned); paintDown(); }).observe(scroll);
function fileCard(f) { const html = /\.html?$/i.test(f.name); return `<div class="fcard" data-f="${f.id}"><span class="nm">${esc(f.name)}</span><span class="sz">${f.size < 1024 ? f.size + '文字' : (f.size / 1024).toFixed(1) + 'K文字'}</span><div class="row">${html ? '<button class="btn go" data-act="fpreview">開く</button>' : ''}<button class="btn${html ? '' : ' go'}" data-act="fsave">保存</button><button class="btn" data-act="fshare">共有</button><button class="btn" data-act="fcopy">全文コピー</button></div></div>`; }
function paint(m, node) {
  const d = node || el(`<article class="msg ${m.role === 'user' ? 'user' : 'ai'}" data-id="${m.id}"></article>`); d.classList.toggle('live', !!m.live);
  if (m.role === 'user') { d.innerHTML = `${m.files?.length ? `<div class="fl">${m.files.map(id => esc(app.files.get(id)?.name || 'ファイル')).join('、')}</div>` : ''}<div class="body"></div><div class="tools"><button data-act="edit" aria-label="編集して送り直す">${svg('edit')}</button><button data-act="mcopy" aria-label="コピー">${svg('copy')}</button></div>`; d.querySelector('.body').textContent = m.text; return d; }
  let h = '';
  if (m.card) h += `<div class="card"><b>${esc(m.card.tool)}</b>${esc(m.card.detail || '')}</div>`;
  if (m.status) h += `<div class="status">${esc(m.status)}…</div>`;
  if (m.night) h += nightCard(m);
  h += `<div class="body">${m.text ? render(m.text) : m.live ? '' : ''}</div>`;
  if (m.card?.timer) h += `<div class="row"><button class="btn" data-act="ics">カレンダーに入れる</button></div>`;
  for (const id of m.files || []) { const f = app.files.get(id); if (f) h += fileCard(f); }
  if (m.run && typeof m.run === 'object') h += `<details class="run"><summary class="${m.run.ok ? 'ok' : 'bad'}">${esc(m.run.v)}</summary><div>${(Array.isArray(m.run.p) ? m.run.p : []).map(p => `<p>${esc(p)}</p>`).join('')}<b>ゼロが見たもの</b><pre>${esc(m.run.d || '')}</pre></div></details>`;
  if (m.diff) h += `<div class="chip"><span>+${m.diff.plus} 行 / −${m.diff.minus} 行</span><button data-act="diff">差分を見る</button></div>`;
  for (const [i, c] of (m.chips || []).entries()) h += c.done ? `<div class="chip"><span>${esc(c.done)}</span></div>` : c.type === 'saved' ? `<div class="chip"><span>${esc(c.label)}：${esc(clip(c.text, 40))}</span><button data-act="undo" data-i="${i}">取り消す</button></div>` : `<div class="chip"><span>${esc(c.label)}</span><button data-act="keep" data-i="${i}">保存する</button><button data-act="skip" data-i="${i}">しない</button></div>`;
  if (m.web) h += `<div class="src refs"><span>調べた所：</span>${(m.sources || []).map((s, i) => `<a class="rp" href="${esc(s.url)}" data-ext target="_blank" rel="noopener noreferrer">${i + 1}. ${esc(clip(s.title, 28))}</a>`).join('')}</div>`;
  else for (const s of m.sources || []) h += `<div class="src">出典：<a href="${esc(s.url)}" data-ext target="_blank" rel="noopener noreferrer">${esc(s.title)}</a> ${esc(s.note)}</div>`;
  if (m.refs?.length) h += `<div class="src refs"><span>参照：</span>${m.refs.map((r, i) => `<button class="rp" data-act="ref" data-i="${i}">${esc(clip((r.h || r.name).split(' › ').pop(), 34))}</button>`).join('')}</div>`;
  if (m.blocked?.length) h += `<div class="note warn">カセットの指示のうち${m.blocked.length}行は、安全のため無効にしています。</div>`;
  for (const n of m.notes || []) h += `<div class="note">${esc(n)}</div>`;
  if (m.cut) h += `<div class="chip"><span>長さの上限で切れています</span><button data-act="more">続きを書いてもらう</button></div>`;
  if (!m.live && !m.status) h += `<div class="tools"><button data-act="mcopy" aria-label="コピー">${svg('copy')}</button><button data-act="again" aria-label="再生成">${svg('re')}</button>${m.text && m.model ? `<button data-act="teach" aria-label="お手本にする"${m.taught ? ' class="on"' : ''}>${svg('cap')}</button>` : ''}${app.settings.tts && voiceFor() ? `<button data-act="say" aria-label="読み上げ">${svg('say')}</button>` : ''}<span>${esc([m.model, m.stats?.tps ? m.stats.tps.toFixed(m.stats.tps < 10 ? 2 : 0) + ' tok/s' : ''].filter(Boolean).join('・'))}</span></div>`;
  d.innerHTML = h; return d;
}
// 夜の仕事のカード。何通り試して、面白さがどう上がったかを見せる
function nightCard(m) {
  const g = m.night, n = +g.n || 0, h = (Array.isArray(g.h) ? g.h : []).filter(p => Array.isArray(p) && p.every(Number.isFinite)).slice(-60), lo = Math.min(...h.map(p => p[1])), hi = Math.max(...h.map(p => p[1]), lo + 1), W = Math.max(1, h.at(-1)?.[0] || 1), unit = g.kind === 'game' ? '面白さ' : '出来';
  const line = h.length > 1 ? `<svg viewBox="0 0 200 36" preserveAspectRatio="none" aria-hidden="true"><polyline points="${h.map(p => `${(p[0] / W * 200).toFixed(1)},${(33 - (p[1] - lo) / (hi - lo) * 30).toFixed(1)}`).join(' ')}"/></svg>` : '', num = `${n}通り${g.best ? `・${unit} ${g.first && g.s === 'done' ? Math.round(g.first) + '→' : ''}${Math.round(+g.best)}` : ''}${g.secs > 5 ? `・${spanOf(+g.secs)}` : ''}`;
  const T = { wait: n ? `手を止めています（${num}）` : '手が空くのを待っています', run: n ? num : 'はじめています', done: num, stop: `やめました${n ? `（${num}）` : ''}`, fail: 'できませんでした', lost: 'PCに届いていません' }[g.s] || '', B = g.s === 'wait' || g.s === 'run' ? (n ? '<button class="btn" data-act="nend">今できている分を見る</button>' : '') + '<button class="btn" data-act="nstop">やめる</button>' : g.s === 'lost' || g.s === 'fail' || g.s === 'stop' ? '<button class="btn" data-act="nagain">もう一度頼む</button>' : '';
  return `<div class="night ${esc(g.s)}"><div class="nh"><b>夜の仕事</b><span>${esc(T)}</span></div>${line}${B ? `<div class="row">${B}</div>` : ''}</div>`;
}
const ASKS = [['1980円の3割引きはいくら？', '次の金曜までに決めたいことを整理したい', 'ブラックホールとは？', '猫が魚を集めて犬をよけるゲームを作って'], ['30坪は何平米？', '今日あったこと、ちょっと聞いて', '元日まであと何日？', '自己紹介のスライドを作って'], ['10分後に洗濯物って教えて', '好きな食べ物はラーメン。覚えておいて', 'オーロラについて教えて', '割り勘アプリを作って']];
export function layout() {
  if (app.saver?.on) return;
  const has = app.msgs.length > 0; empty.hidden = has; if (!document.body.classList.contains('booting') && app.up) { wrap.classList.toggle('empty', !has); wrap.classList.toggle('top', has); document.body.classList.toggle('talk', has); document.body.classList.toggle('fresh', !has && !app.box && !app.needSetup); avatar.size(has ? 360 : 720); avatar.fps(app.run ? 20 : has ? 30 : 0); }
  $('#ideas').replaceChildren(); if (!has) paintEmpty(); paintDown();
}
const hello = () => { const h = new Date().getHours(); return `${h < 4 ? '遅くまでお疲れさまです' : h < 11 ? 'おはようございます' : h < 18 ? 'こんにちは' : 'こんばんは'}。<br>ご用件をどうぞ。`; };
function paintEmpty() {
  if (app.box) return empty.replaceChildren(app.box); const need = app.needSetup; empty.innerHTML = need ? '' : `<h1>${app.greet || hello()}</h1>`;
  if (!need && !app.dev.gpu && !app.dev.cpu) empty.append(el('<p class="note" style="margin:-8px 0 16px">このブラウザでは会話のモデルを動かせません。計算・記憶・カセット・ファイルは使えます。iPhoneは最新のSafariで、プライベートブラウズを切って開いてください。</p>'));
  if (need) empty.append(setupCard()); else for (const a of ASKS[app.askSet ??= Math.floor(Math.random() * ASKS.length)]) { const b = el(`<button class="ask"></button>`); b.textContent = a; b.onclick = () => send(a); $('#ideas').append(b); }
  if (!need) for (const x of duty.news.slice(-3)) { const b = el('<button class="ask go" data-news></button>'); b.textContent = `できました：${clip(short(x.ask), 22)}`; b.onclick = () => openChat(x.chat); $('#ideas').prepend(b); }
  if (!need && !app.dev.mobile && !host.devs.length && brains.has('chat')) { const b = el('<button class="ask go" data-link>スマホとつなぐ</button>'); b.onclick = () => openSettings('link'); $('#ideas').prepend(b); }
}
function repaint() { pin(null); log.replaceChildren(...app.msgs.map(m => m.el = paint(m))); layout(); }
const strip = m => { const { el: _, live, status, ...r } = m; return r; };
const saveMsg = m => db.put('msgs', strip(m));

/* ---------- 送信・停止・再生成・編集 ---------- */
export async function send(text, { again = false } = {}) {
  text = (text ?? input.value).trim(); if (app.run || (!text && !app.pending.length)) return;
  if (host.serving) return toast('スマホからの質問に答えています。終わるまで少し待ってください');
  if (!text) text = 'このファイルの内容を教えて';
  app.digest?.abort();
  app.run = new AbortController(); // 保存を待つ間の二重送信を防ぐ
  input.value = ''; grow();
  if (!app.chat) { app.chat = { id: uid(), title: '', at: Date.now() }; }
  let files = app.pending; app.pending = []; paintAttached();
  if (estTokens(text) > 1100) { // 長い貼り付けはファイルとして分割して扱う
    const m = text.match(/^(.{1,120}?)[\n。]/s), ask = m ? m[1] : '内容を教えて'; const f = await F.save(app.chat.id, '貼り付けた文章.txt', text); app.files.set(f.id, f); files = [...files, f]; text = clip(ask, 200); toast('長いので、ファイルとして読みます'); }
  for (const f of files) { f.chat = app.chat.id; await db.put('files', f); await F.index(f); }
  const u = { id: uid(), chat: app.chat.id, role: 'user', text, t: Date.now(), files: files.map(f => f.id) };
  if (!app.chat.title) app.chat.title = titleOf(text); app.chat.at = Date.now(); await db.put('chats', app.chat); localStorage.setItem('zero.last', app.chat.id);
  app.msgs.push(u); log.append(u.el = paint(u)); layout(); app.redraw?.(); await saveMsg(u); await reply(u, files, again);
}
async function reply(u, files = [], again = false) {
  const i = app.msgs.indexOf(u), hist = app.msgs.slice(0, i).filter(m => m.text), ac = app.run || new AbortController(); app.run = ac; document.body.classList.add('busy'); $('#bSend').setAttribute('aria-label', '停止'); layout();
  const chatId = u.chat; let cur = null, raf = 0;
  const on = m => { cur = m; if (app.chat?.id !== chatId) return; if (!m.el) { app.msgs.push(m); const n = near(); log.append(m.el = paint(m)); if (n) toEnd(); return; } if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const n = near(); paint(m, m.el); if (n) toEnd(); paintDown(); }); };
  const wait = { id: 'w', role: 'assistant', text: '', live: true }; const w = paint(wait); log.append(w); pin(u); toEnd(true);
  try {
    await duty.hold(); const m = await agent.respond({ chat: chatId, history: hist, text: u.text, files, focus: CV.opened()?.id, chatFiles: [...app.files.values()].filter(f => f.chat === chatId), signal: ac.signal, again, on: x => { w.remove(); for (const id of x.files || []) if (!app.files.has(id)) needFiles(id, x); on(x); } });
    cur = m;
  } catch (e) { console.error(e); if (!cur) { cur = { id: uid(), chat: chatId, role: 'assistant', t: Date.now(), text: '' }; on(cur); } cur.live = false; cur.text ||= 'うまく処理できませんでした。'; cur.notes = [...(cur.notes || []), String(e.message || e)]; }
  w.remove(); if (raf) cancelAnimationFrame(raf); delete cur.live; delete cur.status; for (const id of cur.files || []) if (!app.files.has(id)) app.files.set(id, await db.get('files', id));
  await saveMsg(cur); app.run = null; if (cur.files?.length && !cur.stopped && app.chat?.id === chatId) CV.follow(cur); document.body.classList.remove('busy'); $('#bSend').setAttribute('aria-label', '送信'); const n0 = near(); if (cur.el) paint(cur, cur.el); layout(); if (n0) toEnd(); paintState(); if (app.settings.autoSay) say(cur.text); agent.prewarm();
  const dg = app.digest = new AbortController(); setTimeout(async () => { if (dg.signal.aborted || app.run) return; app.digesting = true; const r = await agent.digest(dg.signal).catch(() => null).finally(() => { app.digesting = false; }), m = r && app.msgs.find(x => x.id === r.id); if (!m) return; m.chips = [...(m.chips || []), r.chip]; await saveMsg(m); if (m.el) paint(m, m.el); }, 700);
}
async function needFiles(id, m) { const f = await db.get('files', id); if (f) { app.files.set(id, f); if (m.el) paint(m, m.el); } }
async function dropFrom(i) { for (const m of app.msgs.splice(i)) await db.del('msgs', m.id); }
async function regenerate(m) { if (app.run) return; const i = app.msgs.indexOf(m); let k = i - 1; while (k >= 0 && app.msgs[k].role !== 'user') k--; if (k < 0) return; const u = app.msgs[k]; await dropFrom(k + 1); repaint(); await reply(u, (u.files || []).map(id => app.files.get(id)).filter(Boolean), true); }
const titleOf = t => clip(t.replace(/^(ねえ|えっと|あの|ゼロ)[、,\s]*/, '').replace(/[\n\r]+/g, ' ').replace(/(を|について)?(教えて|作って|書いて|お願い|調べて)?(ください|ほしい|くれる?)?[。？?！!]*$/, '').trim() || t, 22);

log.onclick = async e => {
  const a = e.target.closest('a[data-ext]'); if (a) { e.preventDefault(); return openLink(a.href); }
  const b = e.target.closest('[data-act]'), me = !b && e.target.closest('.msg.user .body'); if (me && !String(getSelection())) { const x = me.parentNode, on = x.classList.contains('tap'); log.querySelector('.tap')?.classList.remove('tap'); x.classList.toggle('tap', !on); } if (!b) return; const m = app.msgs.find(x => x.id === b.closest('.msg')?.dataset.id), act = b.dataset.act; if (!m) return;
  const fig = b.closest('figure.code'), blk = fig && blocks(m.text)[+fig.dataset.n], fc = b.closest('.fcard'), f = fc && app.files.get(fc.dataset.f), c = b.dataset.i !== undefined && m.chips?.[+b.dataset.i];
  if (act === 'copy') copy(blk.code); else if (act === 'mcopy') copy(m.text); else if (act === 'preview') preview(blk.code, 'プレビュー', app.chat?.id);
  else if (act === 'save') { const ext = { javascript: 'js', js: 'js', python: 'py', py: 'py', html: 'html', css: 'css', typescript: 'ts', ts: 'ts', bash: 'sh', sql: 'sql', json: 'json', go: 'go', rust: 'rs', java: 'java', php: 'php', ruby: 'rb', c: 'c', cpp: 'cpp', markdown: 'md', md: 'md', csv: 'csv' }[blk.lang.toLowerCase()] || 'txt'; const nf = await F.save(app.chat.id, `zero-code.${ext}`, blk.code, { made: true }); app.files.set(nf.id, nf); m.files = [...(m.files || []), nf.id]; await saveMsg(m); paint(m, m.el); toast('ファイルにしました'); }
  else if (act === 'fpreview') CV.open(f); else if (act === 'fsave') { F.download(f.name, f.text); toast('保存できない時は「共有」か「全文コピー」を使ってください'); } else if (act === 'fshare') { if (!await F.share(f.name, f.text)) { await copy(f.text); toast('共有シートを使えないので、全文をコピーしました'); } } else if (act === 'fcopy') copy(f.text);
  else if (act === 'ics') F.download('reminder.ics', ics(m.card.timer));
  else if (act === 'diff') { const x = b.closest('.msg').querySelector('.diff'); if (x) return x.remove(); const [o, n] = await db.getMany('files', [m.diff.from, m.diff.to]); if (!o || !n) return toast('元のファイルが残っていません'); const d = F.diff(o.text, n.text); b.parentNode.after(el(`<div class="diff">${d.rows.map(r => r.o === '…' ? '<div class="g">…</div>' : `<div class="${r.o === '+' ? 'p' : r.o === '-' ? 'm' : ''}">${r.o} ${esc(r.l) || ' '}</div>`).join('')}</div>`)); }
  else if (act === 'undo') { await st.remove(c.id); if (c.old) await st.add(c.old, { src: 'user' }); c.done = '取り消しました'; await saveMsg(m); paint(m, m.el); }
  else if (act === 'keep') { const r = await st.add(c.text, { kind: c.kind, title: c.title || '', src: c.src || 'user', ref: c.ref, wrong: c.wrong }); c.done = `スタディに保存しました${r.replaced ? '（前の内容を更新）' : ''}`; await saveMsg(m); paint(m, m.el); } else if (act === 'skip') { c.done = '保存しませんでした'; await saveMsg(m); paint(m, m.el); }
  else if (act === 'teach') pushSheet('お手本にする', z => { const u = app.msgs.slice(0, app.msgs.indexOf(m)).findLast(x => x.role === 'user'), t = el('<div><p class="dim" data-u></p><label class="lb">ゼロにこう返してほしい（直せます）</label><textarea class="field" rows="7"></textarea><div class="row"><button class="btn go">お手本にする</button></div><p>追加学習（LoRA）の教材になります。設定の「追加学習」にたまります。</p></div>'); t.querySelector('[data-u]').textContent = `自分：${clip(u?.text || '', 120)}`; const x = t.querySelector('textarea'); x.value = m.text; t.querySelector('button').onclick = async () => { if (!await teach.add(teach.sample(app.msgs, m, x.value))) return toast('お手本にできませんでした'); m.taught = true; await saveMsg(m); paint(m, m.el); closeSheet(); toast(`お手本にしました（${(await teach.all()).length}件）`); }; z.append(t); });
  else if (act === 'nstop' || act === 'nend' || act === 'nagain') { b.disabled = true; try { if (act === 'nstop' && !await confirmBox('この夜の仕事をやめますか？今までに試した分は残りません。', 'やめる', true)) { b.disabled = false; return; } await duty.tell(m, act.slice(1)); if (act === 'nend') toast('今できている分をまとめています'); } catch (e) { toast(e.message); b.disabled = false; } }
  else if (act === 'again') regenerate(m); else if (act === 'say') say(m.text); else if (act === 'more') send('続きを書いて');
  else if (act === 'ref') { const r = m.refs[+b.dataset.i], [k] = await lib.chunks(r.lib, [r.n]).catch(() => []); if (!k) return toast('このカセットは今は外れています'); openSheet(k.h.split(' › ').pop(), bd => { bd.innerHTML = `<p>${esc(r.name)}</p><div class="body">${render(k.text)}</div>`; bd.onclick = z => { const q = z.target.closest('[data-act="copy"]'); if (q) copy(blocks(k.text)[+q.closest('figure').dataset.n].code); }; }); }
  else if (act === 'edit') { if (app.run) return; const i = app.msgs.indexOf(m), t = el(`<div style="width:100%"><textarea class="field" rows="3"></textarea><div class="row" style="justify-content:flex-end"><button class="btn" data-x="0">やめる</button><button class="btn go" data-x="1">送り直す</button></div></div>`); t.querySelector('textarea').value = m.text; m.el.replaceChildren(t); t.querySelector('textarea').focus(); t.onclick = async z => { const v = z.target.dataset.x; if (v === '0') paint(m, m.el); if (v === '1') { const nt = t.querySelector('textarea').value.trim(); if (!nt) return; const fs = (m.files || []).map(id => app.files.get(id)).filter(Boolean); await dropFrom(i); repaint(); app.pending = fs; send(nt); } }; }
};
export async function copy(t) { try { await navigator.clipboard.writeText(t); } catch { const x = document.createElement('textarea'); x.value = t; x.style.cssText = 'position:fixed;opacity:0'; document.body.append(x); x.select(); document.execCommand('copy'); x.remove(); } toast('コピーしました'); }
// 動かなかった時に、どこまで進んだかを人に見せるための記録。会話や記憶の中身は入れない
export function diag() {
  const d = app.dev, t = M.ls.get('tune', {}), at = x => new Date(x).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return ['ゼロの診断（会話の中身は入っていません）', `版：${app.build || '不明'}`, `端末：${navigator.userAgent}${window.zeroApp ? `／アプリ ${window.zeroApp.v}` : ''}`, `画面：${innerWidth}x${innerHeight}／ホーム画面から：${navigator.standalone ? 'はい' : 'いいえ'}／芯：${d.cores}`, `GPU：${d.gpu ? `${d.vendor} ${d.arch} 最大${Math.round((d.maxBuffer || 0) / 1e6)}MB f16:${d.f16 ? 'あり' : 'なし'}` : 'なし'}／メモリ見積もり${d.ram}GB${d.err ? '／' + d.err : ''}`, `CPU：${d.cpu ? '使える' : '使えない'}／並列：${d.iso ? '使える' : '使えない'}`, `動かし方：${app.plan.engine}（設定：${app.settings.models?.engine || '自動'}）／会話用：${app.plan.chat?.id || 'なし'}／端末にあるもの：${M.downloaded().join('、') || 'なし'}`, `PC連携：${pc.on ? `スマホ側 ${pc.state}／中継所${pc.mesh?.up || 0}` : host.devs.length ? `PC側 ${host.devs.length}台／中継所${host.up}` : 'なし'}`, `学習：${JSON.stringify(t)}`, '記録：', ...M.ls.get('log', []).map(([a, x]) => `${at(a)} ${x}`)].join('\n');
}
export function copyDiag() { copy(diag()); }
async function openLink(u) { const h = new URL(u); if (h.hostname.endsWith('.wikipedia.org') || await confirmBox(`外部のページを開きます。\n\n${clip(u, 300)}`, '開く')) window.open(u, '_blank', 'noopener,noreferrer'); }
export function preview(html, name = 'プレビュー', chat = '') { return CV.open({ id: 'tmp', chat, name: (html.match(/<title>([^<]{1,40})<\/title>/i)?.[1] || name) + '.html', text: html, at: Date.now() }); }
CV.setup({ sheet: openSheet, get files() { return app.files; }, busy: () => !!app.run, send, copy, link: openLink, onLayout: () => { if (app.up) dock(); if (pinned) pin(pinned); layout(); }, attach: async (old, f) => { const m = [...app.msgs].reverse().find(m => m.files?.includes(old.id)) || app.msgs.at(-1); if (!m || m.role !== 'assistant') return; m.files = [...(m.files || []).filter(i => i !== old.id), f.id]; await saveMsg(m); paint(m, m.el); } });

/* ---------- 読み上げ・音声入力（端末の機能だけ） ---------- */
let voices = []; const loadV = () => { voices = 'speechSynthesis' in window ? speechSynthesis.getVoices().filter(v => v.localService && /^ja/i.test(v.lang)) : []; }; loadV(); if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', loadV);
const voiceFor = () => voices[0];
function say(t) { if (!voiceFor()) return toast('端末内の日本語音声が見つかりません'); if (speechSynthesis.speaking) return speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(clip(t.replace(/```[\s\S]*?```/g, 'コードは省略します。').replace(/[#*`>|_-]/g, ' '), 1200)); u.voice = voiceFor(); u.lang = 'ja-JP'; speechSynthesis.speak(u); }
const SR = window.SpeechRecognition || window.webkitSpeechRecognition; let rec;
export const voiceOk = !!SR; export const paintMic = () => { $('#bMic').hidden = !(SR && app.settings.voice); };
$('#bMic').onclick = () => { if (rec) return rec.stop(); rec = new SR(); rec.lang = 'ja-JP'; rec.interimResults = true; const pre = input.value; rec.onresult = e => { input.value = pre + [...e.results].map(r => r[0].transcript).join(''); grow(); }; rec.onend = () => { rec = null; $('#bMic').style.color = ''; }; rec.onerror = e => toast('音声入力を使えませんでした（' + e.error + '）'); rec.start(); $('#bMic').style.color = 'var(--blue)'; };

/* ---------- 入力欄と添付 ---------- */
function grow() { input.style.height = 'auto'; input.style.height = Math.min(150, input.scrollHeight) + 'px'; $('#bSend').disabled = !app.run && !input.value.trim() && !app.pending.length; }
input.oninput = grow; input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && (matchMedia('(pointer:fine)').matches ? !e.shiftKey : e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } };
new MutationObserver(grow).observe(document.body, { attributes: true, attributeFilter: ['class'] });
$('#bSend').onclick = () => app.run ? app.run.abort() : send();
$('#bAttach').onclick = () => $('#fAttach').click();
$('#fAttach').onchange = async e => { for (const f of [...e.target.files].slice(0, 8)) await attach(f); e.target.value = ''; };
export async function attach(file) { const r = await F.read(file); if (r.error) { const m = { id: uid(), chat: app.chat?.id || 'x', role: 'assistant', text: r.error, t: Date.now() }; if (!app.chat) { app.chat = { id: uid(), title: clip(file.name, 22), at: Date.now() }; m.chat = app.chat.id; await db.put('chats', app.chat); } app.msgs.push(m); log.append(m.el = paint(m)); await saveMsg(m); layout(); toEnd(); return; } const f = await F.save(app.chat?.id || '', r.name, r.text, { enc: r.enc }); app.files.set(f.id, f); app.pending.push(f); if (r.enc !== 'UTF-8') toast(`${r.enc}の文字コードとして読みました`); paintAttached(); }
function paintAttached() { $('#attached').replaceChildren(...app.pending.map(f => { const d = el(`<div class="att"><span>${esc(clip(f.name, 24))}</span><button aria-label="外す">×</button></div>`); d.lastChild.onclick = () => { app.pending = app.pending.filter(x => x !== f); F.remove(f.id); app.files.delete(f.id); paintAttached(); }; return d; })); grow(); }
document.addEventListener('dragover', e => e.preventDefault()); document.addEventListener('drop', async e => { e.preventDefault(); for (const f of e.dataTransfer?.files || []) await attach(f); });
const vv = window.visualViewport; if (vv) { const f = () => { const kb = innerHeight - vv.height > 120; document.body.classList.toggle('kb', kb); document.documentElement.style.setProperty('--h', kb ? vv.height + 'px' : '100dvh'); if (kb) { scrollTo(0, 0); $('#app').style.top = vv.offsetTop + 'px'; if (near()) toEnd(); } else $('#app').style.top = '0'; }; vv.addEventListener('resize', f); vv.addEventListener('scroll', f); }

/* ---------- つないだ相手と合わせたチャットを、画面に反映する ---------- */
const sharing = () => pc.on ? app.settings.syncChats !== false : host.devs.some(d => d.share);
const fresh = new Set(); let st2;
function synced(ids) { for (const c of ids) fresh.add(c); clearTimeout(st2); st2 = setTimeout(show2, 120); }
async function show2() {
  app.redraw?.(); duty.scan(); const id = app.chat?.id; if (!id || !fresh.has(id)) { fresh.clear(); return; } if (app.run || log.querySelector('textarea')) return void (st2 = setTimeout(show2, 600)); // 答えている間と、書き直している間は待つ
  fresh.clear(); const c = await db.get('chats', id); if (app.chat?.id !== id || app.run) return; if (!c) { newChat(); return toast('このチャットは、つないだ相手の側で削除されました'); }
  const ms = await db.byChat(id), fs = (await db.all('files')).filter(f => f.chat === id); if (app.chat?.id !== id || app.run) return void synced([id]); const n = near(), y = scroll.scrollTop; app.chat = c; for (const f of fs) app.files.set(f.id, f); app.msgs = ms; repaint(); if (n) toEnd(); else scroll.scrollTop = y;
}

/* ---------- チャットの一覧 ---------- */
const drawer = $('#drawer');
const wide = matchMedia('(min-width:1000px)'), docked = () => document.body.classList.contains('side'); // 広い画面では、左に出したままにする
export function closeDrawer() { if (docked()) return; drawer.classList.remove('on'); drawer.inert = true; $('#shade').classList.remove('on'); }
export function dock() { const on = wide.matches && localStorage.getItem('zero.side') !== '0' && !(document.body.classList.contains('cv') && innerWidth < 1400), was = docked(); document.body.classList.toggle('side', on); if (on && !was) openDrawer(); else if (!on && was) closeDrawer(); } wide.addEventListener('change', () => app.up && dock());
$('#shade').onclick = closeDrawer; $('#bNew').onclick = () => { closeDrawer(); if (app.run) app.run.abort(); newChat(); };
export function newChat() { CV.close(); app.chat = null; app.msgs = []; app.pending = []; app.files.clear(); app.askSet = undefined; localStorage.removeItem('zero.last'); paintAttached(); repaint(); app.redraw?.(); if (matchMedia('(pointer:fine)').matches && app.up) input.focus(); }
export async function openChat(id) { CV.close(); if (app.run) app.run.abort(); const c = await db.get('chats', id); if (!c) return newChat(); app.chat = c; app.files = new Map((await db.all('files')).filter(f => f.chat === id).map(f => [f.id, f])); app.msgs = await db.byChat(id); duty.read(id); localStorage.setItem('zero.last', id); repaint(); toEnd(); app.redraw?.(); }
$('#bMenu').onclick = () => { if (wide.matches) { localStorage.setItem('zero.side', docked() ? '0' : '1'); return dock(); } openDrawer(); };
const DAY = 864e5, group = t => { const d = new Date(); d.setHours(0, 0, 0, 0); return t >= +d ? '今日' : t >= d - DAY ? '昨日' : t >= d - 7 * DAY ? '過去7日間' : t >= d - 30 * DAY ? '過去30日間' : 'それ以前'; };
async function openDrawer() {
  drawer.innerHTML = `<button class="new" data-n>${svg('plus')}<span>新しいチャット</span></button><input class="field" type="search" placeholder="チャットを検索" aria-label="チャットを検索"><div class="list"></div><button class="new" data-x="settings">${svg('gear')}<span>設定</span></button>`; drawer.querySelector('[data-n]').onclick = () => $('#bNew').click();
  const list = drawer.querySelector('.list'), q = drawer.querySelector('input'); const draw = async () => {
    const cs = (await db.all('chats')).sort((a, b) => b.at - a.at), s = norm(q.value.trim()); let hit = cs.map(c => ({ c }));
    if (s) { const by = new Map(); for (const m of await db.all('msgs')) { const p = norm(m.text).indexOf(s); if (p >= 0 && !by.has(m.chat)) by.set(m.chat, clip(m.text.slice(Math.max(0, p - 12)), 40)); } hit = cs.filter(c => norm(c.title).includes(s) || by.has(c.id)).map(c => ({ c, sub: by.get(c.id) })); }
    let last = ''; const rows = []; for (const { c, sub } of hit) {
      const g = s ? '' : group(c.at); if (g !== last) { last = g; rows.push(el(`<h4>${g}</h4>`)); }
      const d = el(`<div class="ch ${c.id === app.chat?.id ? 'on' : ''}"><button class="t"><span></span>${sub ? '<small></small>' : ''}</button><button class="ic" data-a="more" aria-label="このチャットの操作">${svg('more')}</button></div>`); d.querySelector('span').textContent = c.title; if (sub) d.querySelector('small').textContent = sub;
      const del = async () => { if (await confirmBox(`「${c.title}」を削除しますか？\n${sharing() ? `つないでいる${app.dev.mobile ? 'PC' : 'スマホ'}からも消えます。` : ''}覚えたこと（蓄え）は残ります。`, '削除', true)) { await deleteChat(c.id); draw(); } };
      d.onclick = e => { if (d.querySelector('input')) return; const b = e.target.closest('[data-a]'); if (b) return popMenu(b, [['ren', 'edit', '名前を変える', () => rename(c, d, draw)], ['exp', 'share', '書き出す', () => exportChat(c)], ['del', 'del', '削除', del, true]]); closeDrawer(); openChat(c.id); }; rows.push(d);
    }
    const y = list.scrollTop; list.replaceChildren(...(rows.length ? rows : [el(`<p class="dim" style="padding:12px;font-size:14px">${s ? '見つかりませんでした。' : 'まだチャットはありません。'}</p>`)])); list.scrollTop = y;
  }; app.redraw = () => drawer.classList.contains('on') && !list.querySelector('input') && draw(); let dt; q.oninput = () => { clearTimeout(dt); dt = setTimeout(draw, 150); }; await draw(); drawer.querySelector('[data-x]').onclick = () => { closeDrawer(); openSettings(); };
  drawer.inert = false; drawer.classList.add('on'); $('#shade').classList.toggle('on', !docked());
}
function rename(c, d, draw) { // その場で書き直す。Enterか外側を押すと決まり、Escでやめる。空なら元のまま
  const i = el('<input class="field" maxlength="60" enterkeyhint="done" aria-label="チャットの名前" style="flex:1;min-width:0;margin:4px">'); i.value = c.title; let over = false;
  const end = async ok => { if (over) return; over = true; const t = i.value.replace(/\s+/g, ' ').trim(); if (ok && t && t !== c.title) { const now = await db.get('chats', c.id); if (now) await db.put('chats', { ...now, title: t }); if (app.chat?.id === c.id) app.chat.title = t; } i.remove(); await draw(); };
  i.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); end(true); } if (e.key === 'Escape') { e.stopPropagation(); end(false); } }; i.onblur = () => end(true); d.replaceChildren(i); i.focus(); i.select(); // 日本語の変換を決めるEnterでは閉じない
}
export async function deleteChat(id) { const gone = await db.dropChat(id); for (const f of gone) await lib.remove('file:' + f.id); await CV.forget(gone); if (app.chat?.id === id) newChat(); }
async function exportChat(c) { const ms = await db.byChat(c.id), fs = (await db.all('files')).filter(f => f.chat === c.id); const j = JSON.stringify({ app: 'prototype-zero', type: 'chat', v: 1, chat: c, msgs: ms, files: fs }, null, 1); F.download(`${clip(c.title, 20).replace(/[\\/:*?"<>|…]/g, '')}.zero-chat.json`, j); toast('チャットを書き出しました'); }
export async function importChat(j) { const id = uid(), map = new Map(); for (const f of j.files || []) { const n = 'f' + uid(); map.set(f.id, n); const r = { ...f, id: n, chat: id, from: undefined }; await db.put('files', r); await F.index(r); } await db.put('chats', { ...j.chat, id, at: Date.now() }); for (const m of j.msgs) await db.put('msgs', { ...m, id: uid(), chat: id, files: m.files?.map(x => map.get(x)).filter(Boolean), diff: undefined }); return id; }

/* ---------- タイマー ---------- */
let ac, tick; const unlock = () => { ac ??= new (window.AudioContext || window.webkitAudioContext)(); ac.resume?.(); }; addEventListener('pointerdown', unlock, { once: true });
async function armTimers() { clearInterval(tick); if (!(await db.all('timers')).length) return; tick = setInterval(async () => { const now = Date.now(), ts = await db.all('timers'); if (!ts.length) return clearInterval(tick); for (const t of ts) if (t.at <= now) { await db.del('timers', t.id); ring(t, now - t.at > 60000); } }, 1000); }
function ring(t, late) { if (!late && ac) for (let i = 0; i < 6; i++) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = i % 2 ? 880 : 1175; o.connect(g).connect(ac.destination); const s = ac.currentTime + i * .28; g.gain.setValueAtTime(.0001, s); g.gain.exponentialRampToValueAtTime(.25, s + .02); g.gain.exponentialRampToValueAtTime(.0001, s + .24); o.start(s); o.stop(s + .26); } navigator.vibrate?.([200, 100, 200]); confirmBox((late ? `閉じている間に時間が過ぎていました（${new Date(t.at).toLocaleString('ja-JP')}）\n\n` : '') + t.label, 'OK', false, '閉じる'); }

/* ---------- 頭脳の用意 ---------- */
export async function replan() { app.plan = M.plan(app.cat, app.dev, app.settings.models || {}); brains.configure(app.plan, app.cat, app.dev); app.needSetup = !pc.on && (app.dev.gpu || app.dev.cpu) && !!app.plan.chat && !brains.has('chat') && !app.skip && !app.settings.over; }
function setupCard() {
  const p = app.plan, d = el('<div class="setup"></div>'), m = p.chat; if (!m) { d.innerHTML = '<p>この端末で動くモデルが見つかりませんでした。計算・記憶・カセット・ファイルの機能は使えます。</p><button class="btn">このまま使う</button>'; d.lastChild.onclick = () => { app.skip = true; replan(); layout(); }; return d; }
  d.innerHTML = `<h1 style="text-align:center">頭脳を用意します</h1><p>${p.engine === 'cpu' ? 'GPUを使わない「軽量エンジン」で動かします。スマホのGPUは途中で落ちることがあるので、まず落ちにくい方から始めます。' : 'この端末で動くものの中から、一番強いモデルを選びました。'}最初に一度だけダウンロードして、あとは端末の中だけで動きます。Wi-Fiで行ってください。</p>${/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone ? '<p>ホーム画面に追加して使うなら、先に追加して、そのアイコンから開き直してください。Safariとは保存場所が別なので、もう一度ダウンロードすることになります。</p>' : ''}
  <div class="li"><span class="g">${esc(m.label)}<small>会話用・約${m.gb}GB</small></span></div>${p.code ? `<button class="li" data-c><span class="g">${esc(p.code.label)}<small>コード用・約${p.code.gb}GB（コードの話の時だけ切り替わります）</small></span><span class="sw on"></span></button>` : ''}<div class="row"><button class="btn go" data-go>ダウンロードして始める</button><button class="btn" data-m>別のモデル</button><button class="btn" data-s>モデルなしで使う</button></div>`;
  if (app.dev.mobile) { // スマホでは、PCを頭脳にするのを先にすすめる
    const solo = [...d.children], more = el('<div hidden></div>'); more.append(...solo.slice(1)); solo[0].remove(); d.prepend(el('<h1 style="text-align:center">PCとつなぎます</h1>'), el('<p>PCのブラウザで、このページと同じアドレスを開いて「スマホとつなぐ」を押してください。出てきたQRを読むのは最初の1回だけで、外出先でも使えます。</p>'));
    if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) d.append(el('<p>先に、共有ボタンから「ホーム画面に追加」して、そのアイコンから開くのがおすすめです。Safariで読んだQRは、ホーム画面のアプリには引き継がれません。</p>'));
    const r = el('<div class="row"><button class="btn go" data-q>QRを読む</button><button class="btn" data-l>スマホだけで使う</button></div>'); r.querySelector('[data-q]').onclick = () => openSettings('link'); r.querySelector('[data-l]').onclick = () => { more.hidden = false; r.lastChild.remove(); }; d.append(r, more);
  }
  const c = d.querySelector('[data-c]'); if (c) c.onclick = () => c.querySelector('.sw').classList.toggle('on');
  d.querySelector('[data-m]').onclick = () => openSettings('model'); d.querySelector('[data-s]').onclick = () => { app.skip = true; replan(); layout(); };
  d.querySelector('[data-go]').onclick = async () => { const want = c?.querySelector('.sw.on') ? ['code', 'chat'] : ['chat']; if (p.engine === 'cpu' && await isolate(want, d)) return; fetchBrains(want, d); }; return d;
}
// 計算を何本かに分けて速くするには、ページが「隔離」された状態で開かれている必要がある。初回だけ、控え（sw.js）が整ってから開き直す
async function isolate(want, box) {
  if (window.crossOriginIsolated || !('serviceWorker' in navigator) || !isSecureContext || sessionStorage.getItem('zero.iso')) return false;
  box.innerHTML = '<p>準備しています。このあと一度だけ画面が切り替わります。</p>'; const ok = await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(r => setTimeout(() => r(false), 25000))]); sessionStorage.setItem('zero.iso', '1'); if (!ok) return false;
  await db.kset('fetch', want); sessionStorage.setItem('zero.skip', '1'); M.log('並列計算のために開き直し'); location.reload(); return true;
}
export async function fetchBrains(want, box) {
  app.box = box;   box.innerHTML = `<h1 style="text-align:center">ダウンロード中</h1><div class="prog"><i></i></div><p data-t></p><p>このまま画面を開いておいてください。途中で切れても、終わった分から再開します。</p>`; const bar = box.querySelector('i'), t = box.querySelector('[data-t]'); let lock; try { await navigator.storage?.persist?.(); lock = await navigator.wakeLock?.request('screen'); } catch {}
  const jobs = want.filter(r => r !== 'chat' && app.plan[r] && !M.downloaded().includes(app.plan[r].id)).concat('chat'); app.loading = true;
  try {
    const est = await navigator.storage?.estimate?.(), need = jobs.filter(r => !brains.has(r)).reduce((s, r) => s + app.plan[r].gb, 0) * 1.1e9; if (need && est?.quota && est.quota - est.usage < need) throw new Error(`空き容量が足りません（約${(need / 1e9).toFixed(1)}GB必要です）`);
    // 端末に置くだけの段階と、メモリに載せる段階を分ける。載せるのは会話用の1つだけ
    const show = (r, i) => (p, x) => { bar.style.width = (p * 100).toFixed(1) + '%'; const mb = x?.match(/(\d+)MB/)?.[1]; t.textContent = `${app.plan[r].label}（${i + 1}/${jobs.length}） ${p < 1 ? Math.round(p * 100) + '%' : x || '100%'}${mb && p < 1 ? `・${mb}MB` : ''}`; };
    for (const [i, r] of jobs.entries()) try { await brains.fetch(r, show(r, i)); } catch (e) { if (r === 'chat') throw e; toast(`${app.plan[r].label} は受け取れませんでした。会話用だけで始めます`); }
    box.querySelector('h1').textContent = 'メモリに載せています'; const { light } = await brains.start('chat', (p, x) => { bar.style.width = p * 100 + '%'; t.textContent = `${brains.plan.chat?.label || ''} ${x && !/\[/.test(x) ? x : Math.round(p * 100) + '%'}`; }); app.plan = brains.plan; if (light) toast(LIGHT);
    app.box = null; await replan(); app.greet = 'ゼロです。ご用件をどうぞ。'; layout();
  } catch (e) { box.innerHTML = `<h1 style="text-align:center">用意できませんでした</h1><p></p><div class="row"><button class="btn go" data-r>もう一度</button><button class="btn" data-m>別のモデル</button><button class="btn" data-s>モデルなしで使う</button></div>`; box.querySelector('p').textContent = /quota/i.test(e.message) ? '端末の空き容量が足りません。写真や使っていないアプリを整理してから、もう一度試してください。' : (e.net ? '通信が途切れたか、配布元につながりませんでした。' : '') + e.message; box.querySelector('.row').append(Object.assign(document.createElement('button'), { className: 'btn', textContent: '診断をコピー', onclick: copyDiag })); box.querySelector('[data-r]').onclick = () => fetchBrains(want, box); box.querySelector('[data-m]').onclick = () => openSettings('model'); box.querySelector('[data-s]').onclick = () => { app.box = null; app.skip = true; replan(); layout(); }; }
  finally { app.loading = false; lock?.release?.(); }
}
export async function importModel(file, onProgress) {
  if (!/\.gguf$/i.test(file.name)) throw new Error('.gguf のファイルを選んでください'); if (file.size > 3.6e9) throw new Error('3.6GBより大きいモデルは、この動かし方では載りません');
  const id = 'my-' + uid(), b = new OverBrain({ id, label: file.name, size: file.size, file, tie: true }, { kind: 'cpu', onStage: M.log }); let r;
  try { r = await b.fetch(onProgress); } catch (e) { const w = new Worker(new URL('./over/over-worker.js', import.meta.url), { type: 'module' }); w.onmessage = () => w.terminate(); w.postMessage({ op: 'delete', id }); throw e; }
  const c = r.cfg, mbs = Math.round(r.total / 1e6), n = c.dim * c.L, ctx = Math.min(c.ctx || 2048, 2048), kv = Math.round(c.L * c.nkv * c.hd * 8 * ctx / 1e6), row = { id, label: file.name.replace(/\.gguf$/i, '').slice(0, 40), mine: true, rank: n > 80000 ? 80 : 40, gb: +(mbs / 1000).toFixed(2), mem: mbs + kv + 60, ram: 0, ctx, think: c.arch === 'qwen3', tie: true, size: file.size, url: '', note: '自分で入れたモデル' };
  M.setMine([...M.mine(), row]); M.markDownloaded(id); Object.assign(app.settings.models ||= {}, { engine: 'cpu', cpuChat: id }); await db.kset('settings', app.settings); await replan(); if (brains.cur) { await brains.free(); } await brains.start('chat', onProgress); await replan(); return row;
}
// 載らなかった・落ちた時の知らせ。モデルは勝手に変えず、どうするかをここで選んでもらう（app.stuck）
const LIGHT = 'モデルはそのままで、メモリを減らした使い方にしました';
export function hideStuck() { app.stuck?.remove(); app.stuck = null; }
export function showStuck({ model: m, role = 'chat', phase, nogpu, over }) {
  hideStuck(); if (pc.on || app.box || app.picking || role !== 'chat' && !over) return; const small = !over && !m.cpu && !nogpu && app.plan.ctx > 2048;
  const d = app.stuck = el(`<div class="stuck" role="status"><p></p><div class="row"><button class="btn go" data-a="same">同じモデルでもう一度</button>${small ? '<button class="btn" data-a="small">覚える会話を短くして試す</button>' : ''}<button class="btn" data-a="pick">${over ? '通常のモデルに戻す' : '別のモデルを選ぶ'}</button></div></div>`);
  d.querySelector('p').textContent = nogpu ? `GPUを使えなかったので、${m.label} を載せられませんでした。モデルは変えていません。` : phase === 'load' ? `${m.label} をメモリに載せられませんでした。モデルは変えていません。どうしますか？` : `${m.label} で答えている途中に、メモリが足りなくなりました。モデルは変えていません。どうしますか？`;
  d.onclick = async e => { const a = e.target.closest('button')?.dataset.a; if (!a) return; if (a === 'pick' && !over) return openSettings('model'); hideStuck(); if (a === 'pick') { app.settings.over = null; await db.kset('settings', app.settings); } if (a === 'small') { M.ls.set('tune', { ...M.ls.get('tune', {}), smallCtx: true }); await replan(); } wake(); }; $('#composer').before(d);
}
async function wake() { // 2回目以降：端末にあるモデルを載せる（オフラインで動く）
  if (app.settings.over) { try { const { startOver } = await import('./over.js'); if (await startOver(app)) return; } catch (e) { toast('オーバーモデルを始められませんでした：' + clip(e.message, 60)); } }
  if (!brains.has('chat')) return; try { const r = await brains.start('chat'); if (r.light) toast(LIGHT); } catch (e) { app.bs = { s: 'none' }; paintState(); if (!e.full) toast('モデルを読み込めませんでした：' + clip(e.message, 60)); console.warn(e); }
}

/* ---------- スマホから、このPCのモデルを変える ---------- */
host.models = {
  list() {
    const P = app.plan, pr = app.settings.models || {}, cpu = P.engine === 'cpu', lim = Math.round(M.limit(app.dev)), have = M.downloaded(), kc = cpu ? 'cpuChat' : 'chat', kd = cpu ? 'cpuCode' : 'code';
    const rows = l => l.map(m => ({ id: m.id, l: m.label, gb: m.gb, mb: Math.round(m.vram), h: have.includes(m.id) ? 1 : 0, o: (cpu ? m.ram > app.dev.ram : m.vram > lim) ? 1 : 0, b: M.fell(m) ? 1 : 0 })), src = cpu ? app.cat.cpu : app.cat;
    return { name: cpu ? '軽量エンジン（CPU）' : app.dev.name || 'GPU', lim: cpu ? 0 : lim, ctx: P.ctx, chat: rows(src.chat), code: rows(cpu ? [] : src.code), sel: P.chat?.id || '', auto: !pr[kc], csel: pr[kd] === 'none' ? 'none' : P.code?.id || 'none', on: brains.cur?.label || '', over: !!brains.over };
  },
  // 載せて動くところまで確かめてから、設定に残す。だめだった時は、前の選び方に戻す
  async pick(role, to, on) {
    const cpu = app.plan.engine === 'cpu', k = role === 'code' ? (cpu ? 'cpuCode' : 'code') : cpu ? 'cpuChat' : 'chat', old = app.settings.models || {}, was = app.plan[role], stay = M.ls.get('stay', {}), tune = M.ls.get('tune', {}), over = app.settings.over; app.picking = true; app.loading = true;
    try {
      app.settings.models = { ...old, [k]: to }; if (to !== 'none') M.retry(to); await replan(); const m = app.plan[role];
      if (m && !brains.has(role)) {
        const e = await navigator.storage?.estimate?.(); if (e?.quota && e.quota - e.usage < m.gb * 1.1e9) throw new Error(`PCの空き容量が足りません（約${(m.gb * 1.1).toFixed(1)}GB必要です）`);
        await brains.fetch(role, p => { on('dl', p, m.label); app.bs = { s: 'load', model: m.label, p, role }; paintState(); });
      }
      if (role === 'chat') { await duty.hold(); brains.over = null; app.settings.over = null; app.box = null; if (brains.cur?.id !== m.id || !brains.cur.ready) { await brains.free(); await brains.start('chat', p => on('load', p, m.label)); } }
      else if (app.bs?.s === 'load') { app.bs = brains.cur?.ready ? { s: 'ready', model: brains.cur.label, role: brains.cur.role } : { s: 'none' }; }
      await db.kset('settings', app.settings); await replan(); hideStuck(); toast(`スマホから、${role === 'code' ? 'コード用' : '会話用'}を ${m?.label || '使わない'} に変えました`); return m?.label || '使わない';
    } catch (e) {
      const bad = M.ls.get('tune', {}).bad; app.settings.models = old; app.settings.over = over; M.ls.set('stay', stay); M.ls.set('tune', { ...tune, ...(bad ? { bad } : {}) }); await replan(); app.bs = { s: 'none' }; if (role === 'chat' && !brains.cur && was && !over) await brains.start('chat').catch(() => {}); if (brains.cur?.ready) app.bs = { s: 'ready', model: brains.cur.label, role: brains.cur.role };
      M.log(`スマホからの切り替え失敗：${e.why || e.message}`); throw new Error(`${e.net ? '途中で通信が切れて、受け取れませんでした' : e.message.replace(/。$/, '')}。${was ? `前の ${was.label} のままにしました` : '前のままです'}`);
    } finally { app.picking = false; app.loading = false; paintState(); layout(); }
  },
};

/* ---------- 起動 ---------- */
async function init() {
  M.log('――起動'); const crash = M.guard.check(); app.crash = crash; if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}); if ('caches' in window) caches.keys().then(k => { app.build = k.filter(x => /^zero-[0-9a-f]{10}$/.test(x)).join(' '); }).catch(() => {}); if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('新しい版が入りました。開き直すと使えます'));
  Object.assign(app.settings, await db.kget('settings', {})); await st.retell().catch(() => {}); const lost = await cas.recover().catch(() => null);
  app.dev = await M.probe(); app.cat = await M.catalog(app.dev.f16 !== false, null, !app.dev.mobile);
  app.moved = !window.zeroApp && !!await db.kget('moved', null); if (!app.dev.mobile && !app.moved) await host.start(); await pc.start(); web.set = app.settings; await web.load(); if (!app.dev.mobile) web.start(); const wp = readWeb(location.hash); if (wp && !app.dev.mobile) { app.webPair = wp; history.replaceState(null, '', location.pathname + location.search); } const hp = readLink(location.hash); if (hp) { app.pairText = location.hash; history.replaceState(null, '', location.pathname + location.search); }
  await replan(); app.fetch = await db.kget('fetch'); if (app.fetch) await db.kset('fetch', null); if (app.fetch) app.needSetup = true; const facts = (await st.all()).length, cs = (await cas.list()).filter(c => c.on).length; app.lost = lost;
  return { link: pc.on ? 'pc link (encrypted relay)' : host.devs.length ? `serving ${host.devs.length} phone (encrypted relay)` : '', gpu: app.dev.gpu, engine: app.plan.engine, model: app.plan.chat?.id, ctx: app.plan.ctx, facts, cassettes: cs, dev: app.dev };
}
const ready = init(); ready.catch(e => console.error(e));
const baseReady = ready.then(() => cas.ensureBase()).catch(e => { console.warn(e); app.baseErr = e.message; });
ready.then(() => { if (host.devs.length || window.zeroApp?.quiet) setTimeout(() => { const t = setInterval(() => { if ($('#popup')?.classList.contains('on')) $('#yes').click(); else if (app.up) clearInterval(t); }, 700); }, window.zeroApp?.quiet ? 1500 : 12000); }).catch(() => {}); // スマホの頭脳になっているPCは、返事が無くても12秒で起動する
const skip = sessionStorage.getItem('zero.skip'); sessionStorage.removeItem('zero.skip'); await runBoot(ready, !!skip || !!readLink(location.hash) || !!readWeb(location.hash)); await ready.catch(() => {});
if (!app.dev.mobile) app.saver = setupSaver({ app, host, avatar, layout }); app.up = true; dock(); paintState(); paintMic(); grow(); layout(); await new Promise(r => setTimeout(r, 850)); $('#app').classList.add('on'); $('#app').inert = false; setTimeout(() => wrap.classList.add('quick'), 1200);
const cr = app.crash, crM = cr && M.find(app.cat, cr.id); if (cr) app.held = !pc.on && (cr.action === 'over' ? !!app.settings.over : cr.action === 'full' && cr.id === app.plan.chat?.id); // 軽くできる余地がもう無い時は、また落とさないよう、載せずに聞く
if (app.held) showStuck(cr.action === 'over' ? { model: { label: 'オーバーモデル' }, over: true, phase: 'gen' } : { model: app.plan.chat, phase: cr.phase }); else if (cr && crM && cr.id === app.plan.chat?.id) toast(`前回途中で止まったので、${crM.label} のまま、メモリを減らして動かします`);
if (app.lost) toast('前回のカセット読み込みが途中で止まっていたので、片付けました。もう一度差してください');
await baseReady; if (app.baseErr) toast('底上げ用カセットを読み込めませんでした。通信できる所で開き直してください');
addEventListener('hashchange', () => { const w = readWeb(location.hash); if (w) { app.webPair = w; history.replaceState(null, '', location.pathname + location.search); return openSettings('web'); } if (readLink(location.hash)) { app.pairText = location.hash; history.replaceState(null, '', location.pathname + location.search); openSettings('link'); } });
window.__zero = { teach, importModel, host, pc, pairWith, diag, app, brains, agent, st, cas, lib, db, F, M, send, attach, openChat, newChat, importChat, preview };
if (window.zeroApp) { const see = v => { app.away = !v; if (!v) avatar.fps(1); else if (app.saver?.on) app.saver.pace(); else avatar.fps(0); }; window.zeroApp.onShow(see); see(!window.zeroApp.away); }
if (!app.moved) duty.start(); armTimers(); if (app.fetch && !app.msgs.length) { const d = el('<div class="setup"></div>'); empty.replaceChildren(d); fetchBrains(app.fetch, d); } else if (!app.needSetup && !pc.on && !app.held && !app.moved) wake(); if (app.pairText) openSettings('link'); if (app.webPair) openSettings('web'); if (app.moved) openSettings('app'); if (window.zeroApp && await db.kget('relink', 0)) { await db.del('kv', 'relink'); openSettings('link'); toast('引っ越しました。スマホで、QRをもう一度だけ読んでください'); } awake();
