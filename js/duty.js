// 常駐係。だれも使っていない時間に、ゼロが自分で進める仕事を受け持つ。人が使い始めたらすぐ手を止め、また空いたら続きから進める。
// 仕事の中身は use(名前, 手順) で足せる。今あるのは「頼まれた作品を育てる」と「自分で練習する」。声の会話のような、ずっと動く仕事も同じ形で載せられる
import * as db from './db.js'; import * as F from './files.js'; import * as M from './models.js'; import { uid, clip, canThink } from './text.js'; import * as mk from './canvas/maker.js'; import * as skill from './canvas/skill.js'; import { openFarm } from './canvas/farm.js'; import { finishUp, why } from './canvas/evolve.js'; import { parse } from './canvas/lang.js'; import { BANK } from './canvas/bank.js';
const sleep = ms => new Promise(r => setTimeout(r, ms)), ID = /^[\w:.-]{1,80}$/, KINDS = { game: 'ゲーム', app: 'アプリ', quiz: 'クイズ', slides: 'スライド' };
const LIM = { still: 130, max: 900, drafts: 4, ideas: 8, docs: 5, theme: 160, themes: 5 }; // 伸びなくなったら早めに終える（電気をむだにしない）
const quota = () => ({ ...LIM, ...globalThis.__dutyLim });
const until = now => { const d = new Date(now); d.setHours(7, 0, 0, 0); if (+d <= now) d.setDate(d.getDate() + 1); return Math.max(+d, now + 3 * 3600e3); };
export const short = t => t.replace(/を?(作って|作っと|つくって).*$/, '').trim() || t;
export const spanOf = s => s < 60 ? `${Math.max(1, Math.round(s))}秒` : s < 3600 ? `${Math.round(s / 60)}分` : `${Math.floor(s / 3600)}時間${Math.round(s % 3600 / 60)}分`;

export class Duty {
  // idle()：だれも使っていないか。onMsg(m)：カードの中身が変わった。onNews()：できあがった知らせ
  constructor({ agent, brains, pc, settings, idle, near, onMsg, onNews, onChange }) { Object.assign(this, { agent, brains, pc, settings, idle, near: near || (() => true), onMsg: onMsg || (() => {}), onNews: onNews || (() => {}), onChange: onChange || (() => {}) }); this.jobs = []; this.news = []; this.wait = []; this.work = {}; this.on = null; this.gen = null; this.use('make', makeWork); this.use('train', trainWork); }
  use(name, fn) { this.work[name] = fn; }
  async start() { const d = await db.kget('duty', {}); this.jobs = d.jobs || []; this.news = d.news || []; this.wait = d.wait || []; this.trained = d.trained || null; for (const j of this.jobs) if (j.s === 'run') j.s = 'wait'; this.timer = setInterval(() => this.pump(), 3000); this.scan(); this.pump(); }
  save() { return db.kset('duty', { jobs: this.jobs, news: this.news, wait: this.wait, trained: this.trained }); }
  get busy() { return !!this.on; }
  get left() { return this.jobs.filter(j => j.s === 'wait' || j.s === 'run'); }

  /* ---- 頼まれる ---- */
  async take({ msg, up, ask, kind }) {
    const far = this.pc?.on, n = kind === 'game' ? 'ゲーム' : KINDS[kind], job = { id: msg.id, chat: msg.chat, kind, ask: clip(ask, 300) }; msg.night = { s: 'wait', n: 0, best: 0, kind, far: far ? 1 : 0, ask: job.ask };
    const how = kind === 'game' ? '作る→自分で遊ぶ→直す、を何百回もくり返して、一番よかった3つを、ここに置きます。' : `何通りか書いて動かし、一番よくできた${n}を、ここに置きます。`;
    if (far) { msg.status = 'PCに頼んでいます'; up(); try { await this.pc.duty({ do: 'add', job }); msg.text = `わかりました。PCの手が空いている間に、${how}`; msg.notes.push('PCのゼロの画面は、開いたままにしておいてください。このスマホは閉じて大丈夫です。'); this.wait.push({ id: msg.id, chat: msg.chat, ask: job.ask }); await this.save(); } catch (e) { msg.night.s = 'lost'; msg.text = `PCに頼めませんでした。${e.message.replace(/。?$/, '。')}`; } delete msg.status; up(); return msg; }
    if (kind !== 'game' && !this.brains.has('chat') && !this.brains.cur?.ready) { delete msg.night; msg.text = `${n}を作るには、頭脳（モデル）が要ります。設定の「モデル」から選べます。ゲームなら、モデルが無くても作れます。`; up(); return msg; }
    this.add(job); msg.text = `わかりました。${/iPhone|iPad|Android/.test(navigator.userAgent) ? 'この端末' : 'このPC'}の手が空いている間に、${how}`; msg.notes.push('この画面を開いている間だけ進みます。閉じても、次に開いた時に続きから始めます。'); up(); return msg;
  }
  add(j, dev = '') { if (this.jobs.some(x => x.id === j.id)) return; this.jobs.push({ do: 'make', ...j, dev, at: Date.now(), until: until(Date.now()), s: 'wait', n: 0, best: 0, secs: 0, h: [] }); this.save(); this.onChange(); }
  // スマホから届いた頼み（host.js が、許した相手だけを通す）。同じ頼みが2度届いても、1つにする
  from(m, dev) {
    if (m.do === 'add') { const j = m.job; if (!j || !ID.test(j.id) || !ID.test(j.chat) || !KINDS[j.kind] || typeof j.ask !== 'string' || !j.ask.trim() || j.ask.length > 400) return { no: '頼みの形が違います' }; if (this.left.length >= 12) return { no: 'PCの夜の仕事が、もういっぱいです' }; if (j.kind !== 'game' && !this.brains.has('chat') && !this.brains.cur?.ready) return { no: `${KINDS[j.kind]}を作るには、PCにモデルが要ります` }; this.add({ id: j.id, chat: j.chat, kind: j.kind, ask: j.ask }, dev); return { ok: 1 }; }
    const j = this.jobs.find(x => x.id === m.jid); if (!j) return { no: 'その仕事は、もうありません' }; if (m.do === 'stop') this.stop(j.id); else if (m.do === 'end') this.end(j.id); else return { no: '形が違います' }; return { ok: 1 };
  }
  // カードのボタン。この端末の仕事でなければ、PCに伝える
  async tell(m, what) {
    if (what === 'again') { m.night = { ...m.night, s: 'wait' }; m.notes = []; await this.take({ msg: m, up: () => this.onMsg(m), ask: m.night.ask, kind: m.night.kind }); const { el, live, status, ...x } = m; await db.put('msgs', x); return this.onMsg(m); }
    if (this.jobs.some(x => x.id === m.id)) return this[what](m.id); if (this.pc?.on) return void await this.pc.duty({ do: what, id: m.id }); throw new Error('この仕事は、ほかの端末で動いています。そちらの画面で押してください');
  }
  async stop(id) { const j = this.jobs.find(x => x.id === id); if (!j) return; j.s = 'stop'; if (this.on === j) this.cut?.(); this.jobs = this.jobs.filter(x => x !== j); await this.save(); const m = await db.get('msgs', id); if (m?.night) { m.night = { ...m.night, s: 'stop' }; m.text = '夜の仕事を、やめました。'; m.notes = []; await this.put(m); } this.onChange(); }
  end(id) { const j = this.jobs.find(x => x.id === id); if (!j) return; j.end = true; this.cut?.(); this.save(); }

  /* ---- 手を止める・空くのを待つ ---- */
  // 人やスマホが頭脳を使う前に呼ぶ。書きかけの文は捨てて、頭脳を空ける
  async hold() { this.held = Date.now(); if (!this.gen) return; this.cut?.(); await this.gen.catch(() => {}); }
  async ready(j) { let shown = false; while (!this.idle() && j.s !== 'stop' && !j.end) { if (!shown) { shown = true; this.onChange(); } await sleep(700); } return j.s !== 'stop'; }
  // 頭脳を借りる。途中で人が使い始めたら手を離し、空いたらやり直す（3回まで）
  async brain(j, fn) {
    for (let n = 0; n < 3; n++) {
      if (!await this.ready(j) || j.end || j.fin) return null; let b; try { b = await this.brains.forRole('chat'); } catch (e) { M.log(`夜の仕事：頭脳なしで続けます（${clip(e.message, 60)}）`); return null; } if (!b) return null; if (!this.idle()) continue;
      const ac = new AbortController(); let r, bad; this.cut = () => ac.abort(); this.gen = fn(b, ac.signal).then(x => { r = x; }, e => { bad = e; }); this.onChange(); await this.gen; this.gen = null; this.cut = null; this.onChange(); if (ac.signal.aborted) continue; if (bad) { M.log(`夜の仕事：${clip(bad.message, 80)}`); return null; } return r;
    } return null;
  }

  /* ---- 回す ---- */
  pump() {
    if (this.on || this.dead) return; const j = this.left[0]; if (!this.idle()) return; if (!j) return this.practice(); this.run(j);
  }
  async run(j) {
    this.on = j; if (j.s !== 'stop') j.s = 'run'; const t0 = Date.now(), had = j.secs || 0; this.beat = () => { j.secs = had + (Date.now() - t0) / 1000; }; M.log(`夜の仕事をはじめる：${j.do} ${j.kind || ''}`); this.onChange();
    try { await this.work[j.do](j, this); this.beat(); if (j.s === 'run') j.s = 'done'; } catch (e) { M.log(`夜の仕事でエラー：${e.message}`); console.warn('duty', e); j.fail = (j.fail || 0) + 1; j.s = j.fail > 2 ? 'fail' : 'wait'; if (j.s === 'fail' && j.do === 'make') await this.over(j, { text: '夜の仕事が、途中で続けられなくなりました。もう一度頼んでみてください。', s: 'fail' }); await sleep(3000); }
    this.on = null; this.beat = null; if (['done', 'fail', 'stop'].includes(j.s)) this.jobs = this.jobs.filter(x => x !== j); await this.save(); this.onChange(); setTimeout(() => this.pump(), 400);
  }
  // 頼みごとが無い夜（22時〜6時）に、自分で題を決めて練習する。設定で入れた時だけ。1晩に5題まで
  practice() { const h = new Date().getHours(), day = new Date(Date.now() - 12 * 3600e3).toDateString(); if (!this.settings.practice || this.pc?.on || !globalThis.__dutyNight && h >= 6 && h < 22) return; if (this.trained?.day !== day) this.trained = { day, n: 0 }; if (this.trained.n >= quota().themes) return; this.trained.n++; const j = { id: 'p' + uid(), do: 'train', kind: 'game', ask: theme(), at: Date.now(), until: Date.now() + 3600e3, s: 'wait', n: 0, best: 0, secs: 0, h: [], quiet: 1 }; this.jobs.push(j); this.save(); this.run(j); }

  /* ---- 進み具合と、できあがり ---- */
  // 画面にはすぐ、保存（とスマホへの反映）はときどき。相手が見ていない時は、もっと間をあける
  async show(j, force) {
    this.beat?.(); if (j.quiet || j.s === 'stop') return; const now = Date.now(), n = { s: j.s === 'wait' ? 'wait' : 'run', n: j.n, best: j.best, h: j.h, secs: Math.round(j.secs), think: j.think || 0 }; if (now - (j.t1 || 0) > 900 || force) { j.t1 = now; this.live = { id: j.id, night: n }; this.onMsg({ id: j.id, night: n }, true); this.onChange(); }
    if (force || now - (j.t2 || 0) > (this.near() ? 45000 : 300000)) { j.t2 = now; await this.save(); const m = await this.msg(j); if (m && j.s !== 'stop') { m.night = { ...m.night, ...n }; await db.put('msgs', m); } }
  }
  async msg(j) { const m = await db.get('msgs', j.id); if (m) { j.seen = true; return m; } if (j.seen && !j.quiet) { j.s = 'stop'; M.log('夜の仕事：頼んだ発言が消えたのでやめる'); this.cut?.(); } return null; } // 頼んだチャットが消されたら、仕事もやめる
  async put(m) { await db.put('msgs', m); this.onMsg(m); }
  async over(j, { text, files = [], notes = [], s = 'done', model }) { // 結果を、頼まれた発言に書く。スマホの発言がまだ届いていなければ、少し待つ
    let m = await this.msg(j); for (let i = 0; !m && i < 60 && j.s !== 'stop'; i++) { await sleep(2000); m = await this.msg(j); } if (!m) return; this.beat?.();
    m.night = { ...m.night, s, n: j.n, best: j.best, first: j.first || 0, h: j.h, secs: Math.round(j.secs) }; m.text = text; m.notes = notes; m.files = files; m.t2 = Date.now(); if (model) m.model = model; const c = await db.get('chats', j.chat); await this.put(m); if (c) await db.put('chats', { ...c, at: Date.now() }); this.wait.push({ id: j.id, chat: j.chat, ask: j.ask }); await this.scan();
  }
  // 待っていた仕事ができたか（この端末のものも、同期で届いたものも）を見て、知らせる
  async scan() { if (this.scanning) return void (this.rescan = true); this.scanning = true; try { const L = []; let hit = false; for (const w of this.wait) { const m = await db.get('msgs', w.id); if (!m && await db.get('chats', w.chat)) { if ((w.miss = (w.miss || 0) + 1) < 200) L.push(w); continue; } if (!m) continue; if (['done', 'fail'].includes(m.night?.s)) { if (m.night.s === 'done' && !this.news.some(x => x.id === w.id)) { this.news.push({ id: w.id, chat: w.chat, ask: w.ask }); hit = true; } } else if (m.night?.s !== 'stop') L.push(w); } this.wait = L; await this.save(); if (hit) this.onNews(this.news); } finally { this.scanning = false; if (this.rescan) { this.rescan = false; this.scan(); } } }
  async read(chat) { if (!this.news.some(x => x.chat === chat)) return; this.news = this.news.filter(x => x.chat !== chat); await this.save(); }
}

/* ---- 仕事1：頼まれた作品を育てる ---- */
async function makeWork(j, D) { return j.kind === 'game' ? growGame(j, D) : growDoc(j, D); }
const strong = b => canThink(b) || b.kind !== 'cpu' && (b.model?.rank || 0) > 68;
const over = j => j.s === 'stop' || j.end || Date.now() > j.until;
// 遊び比べて残していく本体。頭脳が書いている間も、試す方は別の所で進む
async function raise(j, D, { ideas, drafts, max, still }) {
  const W = openFarm(), book = await skill.book(), A = { b: D.brains, set: D.settings }; let r, wake, thinking = false, t = 0, idleAt = 0, seen = 0;
  try {
    const mine = (await skill.advice('game', j.ask, [], 3)).ex.map(e => e.src); r = await W.call('open', { ask: j.ask, st: j.st || {}, book: book.moves, extra: mine }); j.think ||= 0; j.once ||= 0; j.tried ||= 0;
    const mark = () => { j.n = r.n; j.best = r.top; j.first = r.first; if (!j.h.length || r.n - j.h.at(-1)[0] >= 6) { j.h.push([r.n, r.top]); if (j.h.length > 60) j.h = j.h.filter((_, i) => i % 2 === 0 || i === j.h.length - 1); } };
    const keep = async () => { const s = await W.call('state'); j.st = s.st; return s; }, put = async (src, mv) => { const x = await W.call('put', { src, mv }); j.think++; r = x; mark(); wake?.(); };
    const think = async () => { // 頭脳の担当：出てきそうな物、新しい作り方、今の一番を少し変えた案
      if (!drafts && !ideas) return; let ok = true; if (!j.cast) { const c = await D.brain(j, async (b, signal) => { if (!strong(b)) { ok = false; return null; } j.model = b.label; return mk.castOf(A, b, { text: j.ask, signal }); }); if (!ok || !j.model) return; j.cast = c || {}; if (c) await W.call('cast', { cast: c }); }
      for (; (j.turn ||= 0) < drafts && !over(j); j.turn++) { const x = await D.brain(j, (b, signal) => mk.draft(A, b, { kind: 'game', text: j.ask, signal, temperature: .6 + j.turn * .1, turn: j.turn })); if (x) { j.tried++; j.once += x.once || 0; if (x.src) await put(x.src); } }
      for (; (j.idea ||= 0) < ideas && !over(j); j.idea++) { const [top] = await W.call('best', { n: 1 }); if (!top) break; const M0 = { 長さ: 14, 勝負: 18, 腕の差: 30, 中身: 26, 盛り上がり: 12 }, w = Object.entries(top.parts).sort((a, b) => a[1] / M0[a[0]] - b[1] / M0[b[0]])[0][0], weak = { 長さ: '遊べる長さ', 勝負: '勝ち負けのつり合い', 腕の差: '上手さで差がつくこと', 中身: '出てくるものの種類', 盛り上がり: 'だんだん盛り上がること' }[w], s = await D.brain(j, (b, signal) => mk.idea(A, b, { kind: 'game', text: j.ask, src: top.src, weak, signal })); if (s) await put(s); }
    };
    thinking = true; const side = think().catch(e => M.log(`夜の仕事の頭脳：${e.message}`)).finally(() => { thinking = false; wake?.(); });
    for (;;) { if (!await D.ready(j) || over(j)) break; if (r.n >= max || r.still >= still) { if (!thinking || Date.now() - (idleAt ||= Date.now()) > (globalThis.__dutyPatience || 600000)) break; await new Promise(k => { wake = k; setTimeout(k, 2000); }); if (j.think !== seen) { seen = j.think; idleAt = 0; } await D.show(j); continue; } r = await W.call('go'); mark(); if (r.n % 15 === 0 || Date.now() - t > 20000) { t = Date.now(); await keep(); } await D.show(j); }
    j.fin = true; D.cut?.(); await Promise.race([side, sleep(5000)]); j.fin = false; if (j.s === 'stop') return null; const s = await keep(), top = await W.call('best', { n: 7 }); return { top, moves: s.fresh, r };
  } finally { W.close(); }
}
async function growGame(j, D) {
  const g = await raise(j, D, quota2()); if (!g) return; j.end2 = true; const picks = [], hidden = document.hidden; let bad = 0;
  for (const x of g.top) { if (picks.length >= 3) break; if (!hidden && !j.end && !await D.ready(j)) return; let src = finishUp(x.src), P = parse(src); const twin = picks.filter(p => p.title.replace(/[(（]その\d.*$/, '') === P.title).length; if (twin) { src = finishUp(x.src, `${P.title}（その${twin + 1}）`); P = parse(src); } const c = await mk.compile(src); if (c.errs.length) { bad++; continue; } if (!hidden) { const run = await mk.check(c.html).catch(() => null), ps = run ? mk.problems(run, c.html) : []; if (ps.some(p => p.hard)) { bad++; continue; } } picks.push({ title: P.title, html: c.html, src, x }); } // 本当に動かして、問題のあるものは外す
  if (j.s === 'stop') return; if (!picks.length) return D.over(j, { text: `${j.n}通り試しましたが、ちゃんと動くものを残せませんでした。題を変えて、もう一度頼んでみてください。`, s: 'fail' });
  const files = []; for (const p of [...picks].reverse()) files.unshift((await F.save(j.chat, p.title + '.html', p.html, { made: true, zl: 'game' })).id); // 一番よかったものを最後に保存して、「もっと速くして」の相手にする
  const best = picks[0].x, miss = best.miss || []; await skill.learnWin('game', j.ask, picks[0].src, { score: best.score }); await skill.grow({ moves: g.moves, n: g.r.n, first: j.first, best: best.score, once: j.once, tried: j.tried }); j.best = best.score;
  await D.over(j, { files, model: j.model, text: `${j.n}通り作って遊び比べ、よかった${picks.length}つを選びました。\n\n${picks.map((p, i) => `${i + 1}. **${p.title}**　面白さ${Math.round(p.x.score)}点\n   ${why(p.x).map(w => p.x.win || !/^勝ったり/.test(w) ? w : 'あと少しの所ではらはらする').join('・')}`).join('\n')}\n\n開いて遊んでみてください。「もっと速くして」のように言えば、1番のものを直します。`, notes: [`面白さは、上手な人・反応の遅い人・何もしない人の3役で、ゼロが遊んで付けた目安です（はじめは${Math.round(j.first)}点でした）。`, ...(g.r.still >= quota().still ? ['これ以上は伸びなくなったので、早めに終えました。'] : []), ...(miss.length ? [`「${miss.join('」「')}」は、うまく入れられませんでした。`] : []), ...(bad ? [`動かして問題があった${bad}つは、外しました。`] : []), ...(hidden ? ['画面が隠れていたので、動かしての最後の確かめはしていません。'] : [])] });
}
const quota2 = () => { const q = quota(); return { ideas: q.ideas, drafts: q.drafts, max: q.max, still: q.still }; };
// アプリ・クイズ・スライド：頭脳に何通りか書かせて、頼まれたことが一番入っているものを残す
async function growDoc(j, D) {
  const A = { b: D.brains, set: D.settings }; j.pool ||= []; for (; (j.turn ||= 0) < quota().docs && !over(j); j.turn++) {
    const x = await D.brain(j, (b, signal) => { j.model = b.label; return mk.draft(A, b, { kind: j.kind, text: j.ask, signal, temperature: .35 + j.turn * .12, turn: j.turn }); }); if (j.s === 'stop') return; j.tried = (j.tried || 0) + (x ? 1 : 0); j.once = (j.once || 0) + (x?.once || 0); if (!x?.src) { await D.show(j); continue; }
    let v = mk.weigh(j.kind, j.ask, x.src), hard = 0; if (!document.hidden && j.kind !== 'slides') { const run = await mk.check(x.html).catch(() => null); hard = run ? mk.problems(run, x.html).filter(p => p.hard).length : 0; } v = Math.max(0, v - hard * 30); j.n++; j.first ||= v; j.pool.push({ src: x.src, v, title: x.P.title }); j.pool = j.pool.sort((a, b) => b.v - a.v).slice(0, 3); j.best = j.pool[0].v; j.h.push([j.n, j.best]); await D.show(j, true);
  }
  if (j.s === 'stop') return; const [b] = j.pool; if (!b) return D.over(j, { text: `${KINDS[j.kind]}を何度か書いてみましたが、うまくまとまりませんでした。内容をもう少し具体的にして、もう一度頼んでください。`, s: 'fail', model: j.model }); const c = await mk.compile(b.src), f = await F.save(j.chat, b.title + '.html', c.html, { made: true, zl: j.kind }); await skill.learnWin(j.kind, j.ask, b.src); await skill.grow({ n: j.n, once: j.once, tried: j.tried });
  await D.over(j, { files: [f.id], model: j.model, text: `${j.n}通り書いて、頼まれたことが一番入っていた「${b.title}」を選びました。\n\n開いて見てください。直したい所を言えば、そのまま直します。`, notes: j.kind === 'quiz' ? ['問題と答えはゼロが書いたので、間違いがあるかもしれません。大事な勉強に使う時は確かめてください。'] : [] });
}

/* ---- 仕事2：練習。題を自分で決めて育て、効いた工夫と、よかった作品だけを腕前帳に残す ---- */
const any = l => l[Math.floor(Math.random() * l.length)];
const theme = () => { const a = any(['猫', '犬', 'ペンギン', 'うさぎ', '忍者', '宇宙船', '魚', 'カエル', 'ロボット', '車', 'サンタ', '鳥']), g = any(['コイン', '星', 'りんご', '宝石', 'ケーキ', 'いちご', 'プレゼント', '花']), b = any(['爆弾', 'おばけ', '雷', '岩', 'ヘビ', 'ドラゴン', '隕石']); return any([`${a}が${g}を集めて${b}をよけるゲーム`, `${a}が${b}を撃つゲーム`, `${a}がジャンプで${b}をよけるゲーム`, `${a}が${b}から逃げるゲーム`]); };
async function trainWork(j, D) { const q = quota(), g = await raise(j, D, { ideas: 1, drafts: 1, max: q.theme, still: Math.min(60, q.still) }); if (!g?.top.length) return; const x = g.top[0]; if (x.score >= 75 && !x.miss?.length) await skill.learnWin('game', j.ask, finishUp(x.src), { score: x.score, own: false }); await skill.grow({ moves: g.moves, n: g.r.n, first: j.first, best: x.score, once: j.once, tried: j.tried, practice: true }); M.log(`練習：${j.n}通り ${Math.round(j.first)}→${Math.round(x.score)}点`); }
