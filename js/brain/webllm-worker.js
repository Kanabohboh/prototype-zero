// WebLLMは専用ワーカーの中だけで動かす。モデルを替える時はワーカーごと捨てるので、メモリに載るのは常に1つ。
import * as webllm from '../../vendor/web-llm.js';
// ワーカーでWebGPUを使えない端末では、同じ処理をページ側で動かす（serveを直接呼ぶ）
export function serve(port) {
let engine, stopped = false;
const post = m => port.postMessage(m);
port.onmessage = async ({ data: d }) => {
  try {
    if (d.op === 'load') {
      const base = d.appConfig || webllm.prebuiltAppConfig, rec = base.model_list.find(m => m.model_id === d.model);
      if (!rec) throw new Error(`このWebLLMに ${d.model} は入っていません`);
      if (!globalThis.navigator?.gpu) throw Object.assign(new Error('ワーカー内でWebGPUを使えません'), { code: 'nogpu' });
      engine = new webllm.MLCEngine({ appConfig: { ...base, model_list: [rec] }, logLevel: 'WARN', initProgressCallback: p => post({ ev: 'progress', p: p.progress, text: p.text }) });
      await engine.reload(d.model, { context_window_size: d.ctx });
      post({ ev: 'ready' });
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
      post({ ev: 'done', id: d.id, stopped, reason, n: usage?.completion_tokens ?? n, prompt: usage?.prompt_tokens, tps: usage?.extra?.decode_tokens_per_s || (dt > 0 ? n / dt : 0), ttft: first ? (first - t0) / 1000 : 0 });
    } else if (d.op === 'stop') { stopped = true; await engine?.interruptGenerate(); }
    else if (d.op === 'unload') { try { await engine?.unload(); } catch {} post({ ev: 'unloaded' }); }
    else if (d.op === 'delete') { await webllm.deleteModelAllInfoInCache(d.model); post({ ev: 'deleted' }); }
  } catch (e) { post({ ev: 'error', id: d.id, op: d.op, message: String(e?.message || e), name: e?.name, code: e?.code }); }
};
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) serve(self);
