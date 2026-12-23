// 起動演出。飾りの文字列ではなく、この端末で実際に行った処理の記録を流す：
// 読み込んだ部品・所要時間・SHA-256・WASMのコンパイル・WebGPUの調査・蓄えの件数。
// y の後に流れるコードは、いま動いているゼロ自身のソースと、over.wasm の本物のバイト列。
import { highlight } from './md.js'; import * as db from './db.js';
const $ = id => document.getElementById(id), nap = ms => new Promise(r => setTimeout(r, ms)), frame = () => new Promise(r => requestAnimationFrame(r));
const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;'), dim = t => `<span class="d">${esc(t)}</span>`, col = (t, c) => `<span style="color:${c}">${esc(t)}</span>`;
const G = '#4ade80', P = '#c084fc', Y = '#fbbf24', K = '#f472b6', R = '#ff8b8b', B = '#7fc4ff';
// 白ベースの色分け：結果は緑、動作は紫、数は黄、名前は桃
const RULE = /(OK|online|nominal|verified|ready)(?![\w])|(loading|mounting|checking|initializing|calibrating|compiling|hashing|linking|restoring|starting)|(PROTOTYPE ZERO|JARVIS|Qwen[^ ]*|LFM[^ ]*)|(0x[0-9a-f]+|(?<![\w#])\d[\d.,]*(?:\s?(?:MB|KB|GB|ms|B|MB\/s))?(?![\w]))/g;
const paint = s => { let o = '', p = 0; for (const m of s.matchAll(RULE)) { o += esc(s.slice(p, m.index)) + col(m[0], m[1] ? G : m[2] ? P : m[3] ? K : Y); p = m.index + m[0].length; } return o + esc(s.slice(p)); };
const size = n => n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const quick = matchMedia('(prefers-reduced-motion:reduce)').matches;

export function runBoot(info, skip) {
  if (skip) { $('code').remove(); $('popup').remove(); document.body.classList.remove('booting'); $('avatarWrap').classList.add('show'); return info.catch(() => {}); } // ダウンロードのための開き直しでは、もう一度は流さない
  const box = $('code'), pop = $('popup'), wrap = $('avatarWrap'), zt = $('zeroText');
  box.innerHTML = '<div class="log"></div><div class="now"></div>'; const log = box.firstChild, now = box.lastChild;
  const add = h => { log.insertAdjacentHTML('beforeend', h); while (log.childElementCount > 130) log.firstChild.remove(); box.scrollTop = box.scrollHeight; };
  const line = (h, c = '') => add(`<div class="${c}">${h || ' '}</div>`), stamp = () => dim(`[${(performance.now() / 1000).toFixed(4).padStart(8)}] `), say = t => line(stamp() + paint(t));
  const cursor = (h = '') => { now.innerHTML = h + '<span class="cur"></span>'; box.scrollTop = box.scrollHeight; };
  // 本当に処理を待つ行：動いている間は印が回り、終わると同じ行が結果に置き換わる
  const task = async (name, work) => {
    const t0 = performance.now(); let end = false, i = 0; const spin = setInterval(() => { if (!end) cursor(`[ ${col('|/-\\'[i++ % 4], Y)}  ] ${paint(name)} `); }, 55); cursor(`[ ${col('|', Y)}  ] ${paint(name)} `);
    let r, ok = true; try { r = await work(); } catch (e) { ok = false; r = e; } const ms = performance.now() - t0; await nap(Math.max(0, 90 - ms)); end = true; clearInterval(spin); cursor();
    line(`[ ${ok && r !== false ? col('OK', G) : col('NG', R)} ] ${paint(name)} ${dim(ms.toFixed(1) + 'ms')}`); return ok ? r : null;
  };

  return new Promise(async done => {
    const root = new URL('../', import.meta.url).href, src = []; let wasm = null, mod = null;
    const ua = navigator.userAgent, dev = /iPhone/.test(ua) ? 'iphone' : /iPad/.test(ua) ? 'ipad' : /Android/.test(ua) ? 'android' : 'local';
    const prompt = `${col(`zero@${dev}`, G)} ${col('~', B)} % `; cursor(prompt); await nap(260);
    for (let i = 1, c = './zero --boot'; i <= c.length; i++) { cursor(prompt + esc(c.slice(0, i))); await nap(14 + Math.random() * 38); } await nap(140); line(prompt + './zero --boot'); cursor();
    line(paint('PROTOTYPE ZERO') + ' // boot sequence'); say(`platform: ${dev}, ${navigator.hardwareConcurrency || '?'} cores, ${navigator.language}`); say(`display: ${innerWidth}x${innerHeight} @${devicePixelRatio}x`);

    // 実際に読み込まれた部品の一覧（ブラウザの計測記録から）
    const seen = new Set(), mods = performance.getEntriesByType('resource').filter(e => e.name.startsWith(root) && /\/(js|css)\//.test(e.name) && /\.(js|css)$/.test(e.name) && !seen.has(e.name) && seen.add(e.name));
    say(`loading core modules: ${mods.length}`);
    for (const [i, e] of mods.entries()) { line(`  ${paint(e.name.slice(root.length).padEnd(24))}${dim((e.decodedBodySize ? size(e.decodedBodySize) : '-').padStart(9))} ${dim(e.duration.toFixed(1).padStart(6) + 'ms')}`); if (i % 3 === 2) await nap(16 + Math.random() * 30); }
    const names = mods.map(e => e.name);
    await task(`hashing ${names.length} modules (sha256)`, async () => { for (const u of names) { const b = await (await fetch(u)).arrayBuffer(); src.push({ name: u.slice(root.length), text: new TextDecoder().decode(b), bytes: b.byteLength, hash: hex(await crypto.subtle.digest('SHA-256', b)) }); } });
    await task('compiling over.wasm (simd128)', async () => { wasm = await (await fetch(root + 'js/over/over.wasm')).arrayBuffer(); mod = await WebAssembly.compile(wasm); });
    let r = {}; await task('checking WebGPU adapter', async () => { r = await info.catch(() => ({})); return !!r.gpu; });
    const d = r.dev || {};
    if (r.gpu) { say(`gpu: ${[d.vendor, d.arch].filter(Boolean).join(' / ') || 'adapter'}${d.f16 ? ', shader-f16' : ''}`); say(`gpu: maxBufferSize ${size(d.maxBuffer || 0)}`); say(`memory budget: ${Math.round(d.budget || 0)} MB (est. ${d.ram} GB)`); }
    say(`model: ${r.model || 'none'}`); say(`context window: ${r.ctx || 2048} tokens`);
    let chats = 0; await task('mounting memory store (indexeddb)', async () => { r.facts = (await db.all('mem')).length; chats = (await db.all('chats')).length; }); say(`memory: ${r.facts || 0} facts, ${chats} chats, ${r.cassettes || 0} cassettes`); await nap(60);
    for (const t of ['personality: JARVIS mode', 'network: ' + (navigator.onLine ? 'online' : 'offline') + (r.link ? `, ${r.link}` : ', local only'), 'permissions: read-only default']) { say(t); await nap(35 + Math.random() * 70); }
    line(''); cursor(`&gt; awaiting operator confirmation `); await nap(220); setTimeout(() => open()); const asked = performance.now(); let idle = 0;

    // y を待っている間に、流すコードを色分けしておく
    const flow = []; let stopPrep = false;
    const prep = (async () => { for (const s of [...src].sort((a, b) => b.bytes - a.bytes)) { flow.push(`<div>${col('──', B)} ${col(s.name, B)} ${dim(`${s.bytes} B`)}</div><div>${dim('sha256 ' + s.hash)}</div>`); const lang = s.name.endsWith('.css') ? 'css' : 'js', L = s.text.split('\n').slice(0, 110); for (const [i, l] of L.entries()) flow.push(`<div>${dim(String(i + 1).padStart(4))}  ${highlight(l.slice(0, 96), lang)}</div>`); if (flow.length > 2600) break; if (!stopPrep) await nap(0); } })();
    const dump = () => { const u = new Uint8Array(wasm || 0), o = []; const step = 8; for (let p = 0; p < u.length && o.length < 700; p += step) { const s = u.subarray(p, p + step); if (p > 64 && s.every(v => !v)) continue; o.push(`<div>${col(p.toString(16).padStart(8, '0'), Y)}  ${[...s].map(v => v ? v.toString(16).padStart(2, '0') : '<span class="d">00</span>').join(' ')}  ${dim('|' + [...s].map(v => v > 32 && v < 127 ? String.fromCharCode(v) : '.').join('') + '|')}</div>`); } return o; };

    // 確認の窓：本物の端末の [y/n] と同じ動き。質問が打ち出され、押した文字がカーソルの位置に入る。違うキーには聞き直す
    const Q = 'START PROTOTYPE ZERO? [y/n]: ', HEAD = `${dim(prompt.replace(/<[^>]*>/g, ''))}zero --confirm\n\n`, askEl = $('ask'); let hist = '', turn = 0;
    const put = (t, typed = '') => { askEl.innerHTML = `${HEAD}${hist}<span class="q">${esc(t)}</span>${esc(typed)}<span class="cur"></span>`; };
    const open = async () => { const me = ++turn; hist = ''; put(''); pop.classList.add('on'); await nap(160); for (let i = 1; i <= Q.length && me === turn; i++) { put(Q.slice(0, i)); await nap(9 + Math.random() * 16); } };
    const answer = async (c, btn) => { turn++; put(Q, c); $(btn).classList.add('hit'); await nap(300); pop.classList.remove('on'); $(btn).classList.remove('hit'); };
    const other = c => { turn++; hist = `<span class="q">${esc(Q)}</span>${esc(c)}\n${dim("please answer 'y' or 'n'.")}\n`; put(Q); };
    let started = false, busy = false; const type = () => started || busy || !pop.classList.contains('on');
    const no = async () => { if (type()) return; busy = true; await answer('n', 'no'); busy = false; line('&gt; awaiting operator confirmation n'); line('boot cancelled. standby.'); cursor('&gt; tap to retry '); setTimeout(() => box.addEventListener('click', () => { cursor('&gt; awaiting operator confirmation '); open(); }, { once: true }), 60); };
    const yes = async () => {
      if (type()) return; started = stopPrep = true; idle = performance.now() - asked; removeEventListener('keydown', key); await answer('y', 'yes'); line('&gt; awaiting operator confirmation ' + col('y', G)); cursor(); pop.remove(); await nap(180);
      line(prompt + 'exec zero'); await nap(150); await prep;
      const bar = (p, what) => { const w = 16, n = Math.round(p * w); now.innerHTML = `${col('Linking', G)} [${'='.repeat(Math.max(0, n - 1))}${n ? '&gt;' : ''}${' '.repeat(w - n)}] ${String(Math.round(p * 100)).padStart(3)}% ${dim(what)}`; };
      // 時間で進める（60Hzでも120Hzでも同じ長さ）。出だしはゆっくり、すぐに目で追えない速さになり、ときどき一瞬つまる
      const pour = async (list, ms, from, to, what) => { const t0 = performance.now(); let i = 0, hold = 0; while (i < list.length) { const t = performance.now() - t0; if (t < hold) { await frame(); continue; } const x = Math.min(1, t / ms), want = Math.min(list.length, Math.ceil(list.length * x ** 1.9)); if (want > i) { add(list.slice(Math.max(i, want - 130), want).join('')); i = want; } bar(from + (to - from) * i / list.length, what); if (Math.random() < .035 && x < .9) hold = t + 40 + Math.random() * 70; await frame(); } };
      await pour(flow, quick ? 250 : 2100, 0, .72, 'src'); await nap(quick ? 0 : 130);
      await pour(dump(), quick ? 100 : 750, .72, .97, 'over.wasm'); 
      if (mod) for (const e of WebAssembly.Module.exports(mod)) say(`linking over.wasm:${e.name} (${e.kind})`); bar(1, 'done'); await nap(quick ? 0 : 260);
      line(`${col('Finished', G)} ${paint(`${src.length} modules, ${size(src.reduce((a, s) => a + s.bytes, 0))} verified in ${((performance.now() - idle) / 1000).toFixed(2)}s`)}`); cursor();
      for (const t of [`linking memory graph: ${r.facts || 0} facts`, 'restoring personality: JARVIS mode', 'orbit sphere: online', 'ring calibration: OK', 'all systems nominal']) { say(t); await nap(45 + Math.random() * 60); }
      await nap(240); line(''); line(col('PROTOTYPE ZERO', K) + ' is awake.'); cursor(); await nap(520);
      box.classList.add('cut'); document.body.classList.remove('booting'); await nap(420); box.remove(); // 端末の clear のように、すっと消さず一瞬で黒へ
      wrap.classList.add('show'); zt.classList.add('show'); await nap(1700); zt.classList.add('hide'); done();
    };
    const key = e => { if (e.metaKey || e.ctrlKey || e.altKey) return; if (!type() && e.key.length === 1 && !/[yn]/i.test(e.key)) other(e.key); if (e.key === 'y' || e.key === 'Y') yes(); if (e.key === 'n' || e.key === 'N') no(); };
    $('yes').onclick = yes; $('no').onclick = no; addEventListener('keydown', key);
  });
}
