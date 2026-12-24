// WebLLMは専用ワーカーの中だけで動かす。モデルを替える時はワーカーごと捨てるので、メモリに載るのは常に1つ。
import * as webllm from '../../vendor/web-llm.js';
// ワーカーでWebGPUを使えない端末では、同じ処理をページ側で動かす（serveを直接呼ぶ）
// 頭脳がGPUに確保している量を数えるメーター。モデルの公称値ではなく、この端末での実際の量を知るため
const mem = { now: 0, peak: 0 };
function meter() {
  const D = globalThis.GPUDevice?.prototype; if (!D || D.zero) return; D.zero = true; const make = D.createBuffer;
  D.createBuffer = function (d) { const b = make.call(this, d), n = d.size, kill = b.destroy.bind(b); let live = true; mem.now += n; mem.peak = Math.max(mem.peak, mem.now); b.destroy = () => { if (live) { live = false; mem.now -= n; } return kill(); }; return b; };
}
const used = () => ({ now: Math.round(mem.now / 1048576), peak: Math.round(mem.peak / 1048576) });
export function serve(port) {
let engine, stopped = false;
const post = m => port.postMessage(m);
port.onmessage = async ({ data: d }) => {
  try {
    if (d.op === 'load') {
      meter();
      const base = d.appConfig || webllm.prebuiltAppConfig, rec = base.model_list.find(m => m.model_id === d.model);
      if (!rec) throw new Error(`このWebLLMに ${d.model} は入っていません`);
      if (!globalThis.navigator?.gpu) throw Object.assign(new Error('ワーカー内でWebGPUを使えません'), { code: 'nogpu' });
      engine = new webllm.MLCEngine({ appConfig: { ...base, model_list: [rec] }, logLevel: 'WARN', initProgressCallback: p => post({ ev: 'progress', p: p.progress, text: p.text }) });
      await engine.reload(d.model, { context_window_size: d.ctx });
      post({ ev: 'ready', mem: used() });
    } else if (d.op === 'fetch') { // WebLLMが後で探すのと同じ置き場・同じ名前で、ファイルだけを先に置く
      const base = d.appConfig || webllm.prebuiltAppConfig, rec = base.model_list.find(m => m.model_id === d.model); let root = rec.model.endsWith('/') ? rec.model : rec.model + '/'; if (!/.+\/resolve\/.+\//.test(root)) root += 'resolve/main/'; const at = n => new URL(n, root).href;
      const put = async (box, url) => { const c = await caches.open(box); for (let n = 0; !await c.match(url); n++) try { await c.add(url); } catch (e) { if (n >= 4 || /quota/i.test(e.name + e.message)) throw e; await new Promise(r => setTimeout(r, 1000 * 2 ** n)); } return c.match(url); };
      const cfg = await (await put('webllm/config', at('mlc-chat-config.json'))).json(); if (rec.model_lib.startsWith('http') && !rec.model_lib.includes('localhost')) await put('webllm/wasm', rec.model_lib);
      const files = cfg.tokenizer_files || []; await put('webllm/model', at(files.includes('tokenizer.json') ? 'tokenizer.json' : 'tokenizer.model')); const recs = (await (await put('webllm/model', at('tensor-cache.json'))).json()).records, all = recs.reduce((s, r) => s + r.nbytes, 0); let got = 0;
      for (const r of recs) { await put('webllm/model', at(r.dataPath)); got += r.nbytes; post({ ev: 'progress', p: got / all, text: `${Math.round(got / 1e6)}MB / ${Math.round(all / 1e6)}MB` }); } post({ ev: 'fetched' });
    } else if (d.op === 'gen') {
      stopped = false; const t0 = performance.now(); let first = 0, n = 0, usage = null, reason = '';
      const it = await engine.chat.completions.create({
        messages: d.messages, stream: true, stream_options: { include_usage: true }, max_tokens: d.max, temperature: d.temperature ?? 0.6, top_p: d.top_p ?? 0.9,
        repetition_penalty: d.rep ?? 1.05, ...(d.schema ? { response_format: { type: 'json_object', schema: JSON.stringify(d.schema) } } : {}), ...(d.noThink ? { extra_body: { enable_thinking: false } } : {}),
      });
      for await (const c of it) {
        if (c.usage) usage = c.usage;
        const ch = c.choices?.[0]; if (ch?.finish_reason) reason = ch.finish_reason;
        const t = ch?.delta?.content; if (t) { if (!first) first = performance.now(); n++; post({ ev: 'tok', id: d.id, t }); }
      }
      const dt = (performance.now() - (first || t0)) / 1000;
      post({ ev: 'done', id: d.id, stopped, reason, n: usage?.completion_tokens ?? n, prompt: usage?.prompt_tokens, tps: usage?.extra?.decode_tokens_per_s || (dt > 0 ? n / dt : 0), ttft: first ? (first - t0) / 1000 : 0, mem: used() });
    } else if (d.op === 'stop') { stopped = true; await engine?.interruptGenerate(); }
    else if (d.op === 'unload') { try { await engine?.unload(); } catch {} post({ ev: 'unloaded' }); }
    else if (d.op === 'delete') { await webllm.deleteModelAllInfoInCache(d.model); post({ ev: 'deleted' }); }
  } catch (e) { post({ ev: 'error', mem: used(), id: d.id, op: d.op, message: String(e?.message || e), name: e?.name, code: e?.code }); }
};
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) serve(self);
