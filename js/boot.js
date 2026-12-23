// 起動演出（別添2の流れ・色・間合いに合わせたもの）。表示する状態は、この端末を実際に調べた結果を使う。
const $ = id => document.getElementById(id);
const esc = x => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const COL = [[/^(OK|online|nominal|100%)$/, '#4ade80'], [/^(loading|mounting|checking|initializing|calibrating|unpacking|warming|linking|starting)$/i, '#c084fc'], [/^(PROTOTYPE ZERO|JARVIS|Qwen)/, '#f472b6'], [/./, '#fbbf24']];
function colorize(line) { // 色分けの規則は別添2と同じ（1回で塗り、色の指定どうしが混ざらないようにした）
  return esc(line).replace(/OK|online|nominal|100%|loading|mounting|checking|initializing|calibrating|unpacking|warming|linking|starting|PROTOTYPE ZERO|JARVIS|Qwen[^ ]*|0x[0-9a-f]+|(?<![#\w])\d+(?:\.\d+)?(?:MB|GB|ms|tokens)?\b/gi, m => { const c = COL.find(([r]) => r.test(m)); return /^(ok|online|nominal)$/i.test(m) && !/^(OK|online|nominal)$/.test(m) ? m : `<span style="color:${c[1]}">${m}</span>`; });
}
export function runBoot(info) { // info: Promise<{gpu,model,ctx,facts,cassettes}>
  const codeEl = $('code'), pop = $('popup'), wrap = $('avatarWrap'), zt = $('zeroText');
  const print = l => { codeEl.insertAdjacentHTML('beforeend', colorize(l) + '\n'); codeEl.scrollTop = codeEl.scrollHeight; };
  return new Promise(async done => {
    let real = null; info.then(r => real = r, () => real = {});
    const wait = async f => { for (let i = 0; i < 40 && !real; i++) await new Promise(r => setTimeout(r, 50)); return f(real || {}); };
    const lines = ['PROTOTYPE ZERO // boot sequence', 'loading core modules .......... OK', 'mounting memory store ......... OK',
      () => wait(r => 'checking WebGPU ............... ' + (r.gpu ? 'OK' : 'NOT FOUND')), () => wait(r => 'model: ' + (r.model || 'none')), () => wait(r => `context window: ${r.ctx || 2048} tokens`),
      'loading personality ........... JARVIS mode', 'tone: polite / friendly', 'memory: local only / no external API', 'network: offline capable',
      'initializing orbit renderer ... OK', 'calibrating rings ............. OK', 'voice: standby', 'permissions: read-only default', '', '> awaiting operator confirmation _'];
    for (const l of lines) { print(typeof l === 'function' ? await l() : l); await new Promise(r => setTimeout(r, 90)); }
    pop.classList.add('on');
    let started = false;
    const no = () => { if (started || !pop.classList.contains('on')) return; pop.classList.remove('on'); print(''); print('> n'); print('boot cancelled. standby.'); print('> tap to retry _'); setTimeout(() => codeEl.addEventListener('click', () => pop.classList.add('on'), { once: true }), 300); };
    const yes = () => {
      if (started || !pop.classList.contains('on')) return; started = true; pop.remove(); removeEventListener('keydown', key);
      const r = real || {}, rush = ['> y', 'starting zero ...', 'allocating GPU buffers', 'unpacking weights ██████████ 100%', 'loading tokenizer ............. OK', `building KV cache ............. ${r.ctx || 2048} tokens`, 'warming up inference engine', 'compiling shaders ............. OK', `linking memory graph: ${r.facts || 0} facts loaded`, `mounting cassettes: ${r.cassettes || 0}`, 'restoring personality ......... JARVIS mode', 'checking permissions .......... read-only', 'orbit sphere: online', 'ring calibration .............. OK', 'audio: standby', 'network: offline mode', 'all systems nominal', 'PROTOTYPE ZERO is awake.', ''];
      const mods = ['attention', 'embedding', 'layernorm', 'mlp', 'rope', 'kv-cache', 'sampler', 'tokenizer', 'memory', 'personality', 'orbit', 'voice', 'permissions', 'planner'];
      for (let n = 0; n < 110; n++) rush.splice(rush.length - 3, 0, 'loading ' + mods[n % mods.length] + ' shard ' + (n + 1) + '/110 ........ OK');
      let i = 0; const fast = setInterval(() => {
        let s = ''; for (let k = 0; k < 5; k++) { if (i < rush.length) s += colorize(rush[i++]) + '\n'; s += colorize('0x' + Math.random().toString(16).slice(2, 10) + '  load shard ' + Math.floor(Math.random() * 999) + '/999  OK') + '\n'; }
        codeEl.insertAdjacentHTML('beforeend', s); codeEl.scrollTop = codeEl.scrollHeight;
        if (i >= rush.length) { clearInterval(fast); setTimeout(() => { codeEl.style.transition = 'opacity .5s'; codeEl.style.opacity = '0'; document.body.classList.remove('booting');
          setTimeout(() => { codeEl.remove(); wrap.classList.add('show'); zt.classList.add('show'); setTimeout(() => { zt.classList.add('hide'); done(); }, 1700); }, 550); }, 500); }
      }, 60);
    };
    const key = e => { if (e.key === 'y' || e.key === 'Y') yes(); if (e.key === 'n' || e.key === 'N') no(); };
    $('yes').onclick = yes; $('no').onclick = no; addEventListener('keydown', key);
  });
}
