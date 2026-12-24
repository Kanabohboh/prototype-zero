// メモリの配分係。GPUの専用メモリから画面の分を引いた残りを、できるだけ頭脳（モデルの重みと、会話の記憶）へ回す。
// 公開されている「必要メモリ」には、このアプリが使わない機能の作業場（0.6〜1.2GB）が含まれている。
// そこで、モデルの実行ファイルに書かれた内訳（w：重み、kv：1024語ごとの会話の記憶、tmp：計算の作業場）から数え直し、
// 動かした後は、数えておいた実際の量（webllm-worker.js のメーター）で直していく。
const get = (k, d) => { try { return JSON.parse(localStorage.getItem('zero.' + k)) ?? d; } catch { return d; } }, set = (k, v) => { try { localStorage.setItem('zero.' + k, JSON.stringify(v)); } catch {} };
export const EXTRA = 130; // 数えにくい細かい分（文字の選択、読み出し用など）の余裕
// 文脈の長さが ctx の時に、頭脳が使う量（MB）
export function need(m, ctx = 4096) {
  if (!m) return 0; if (m.cpu || !m.w) return m.list ?? m.vram; const calc = m.w + m.kv * ctx / 1024 + m.tmp + EXTRA, r = get('used', {})[m.id];
  return Math.round(r ? Math.max(r.mb + m.kv * (ctx - r.ctx) / 1024 + 80, m.w + m.kv * ctx / 1024 + EXTRA) : calc);
}
export function learn(m, ctx, mb) { if (!m?.w || !(mb > 0)) return; const u = get('used', {}), old = u[m.id]; if (!old || old.ctx !== ctx || mb > old.mb) { u[m.id] = { ctx, mb }; set('used', u); } }

// GPUの名前から、専用メモリの量（GB）の見当をつける。同じ名前で量が違う品は少ない方にし、人が直せるようにする
const SIZE = [[/RTX\s*(PRO\s*)?6000/i, 48], [/RTX\s*5090/i, 32], [/RTX\s*[34]090/i, 24], [/RTX\s*(5080|5070\s*Ti|4080|4070\s*Ti\s*SUPER)/i, 16], [/RTX\s*(4060\s*Ti|5060\s*Ti|5060|4060|3050|3060\s*Ti|3070)/i, 8], [/RTX\s*(5070|4070|3080\s*Ti)/i, 12], [/RTX\s*3080/i, 10], [/RTX\s*3060/i, 12], [/RTX\s*2080\s*Ti|GTX\s*1080\s*Ti/i, 11], [/RTX\s*(2080|2070|2060\s*SUPER)|GTX\s*(1080|1070)/i, 8], [/RTX\s*2060|GTX\s*16[56]0|GTX\s*1660/i, 6], [/GTX\s*1060/i, 3], [/GTX\s*(1650|1050\s*Ti|980|970|960)/i, 4], [/GTX\s*(1050|950)|GT\s*1030/i, 2],
  [/Quadro\s*P(5000|6000)/i, 16], [/Quadro\s*(P4000|RTX\s*4000)/i, 8], [/Quadro\s*(P2200|P2000)/i, 5], [/(Quadro\s*P1000|T1000|T600|Quadro\s*T\d)/i, 4], [/Quadro\s*P(600|620|400)/i, 2], [/RX\s*(7900\s*XTX)/i, 24], [/RX\s*(7900|6[89]\d0|7800|9070)/i, 16], [/RX\s*(7700|6700)/i, 10], [/RX\s*(7600|6600|5700|580|570)/i, 8], [/Arc.*B580/i, 12], [/Arc.*A7[57]0/i, 8]];
const mob = /(Laptop|Mobile|Max-Q)/i;
export function sizeOf(name) { const s = String(name).replace(/\((R|TM)\)/gi, ''); for (const [r, g] of SIZE) if (r.test(s)) return mob.test(s) && /3060/.test(s) ? 6 : mob.test(s) && /3050/.test(s) ? 4 : g; return 0; }
export function gpuName() { // WebGPUは品の名前を教えないので、WebGLに聞く。聞いたらすぐ片付ける
  try { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('webgl', { powerPreference: 'high-performance' }), x = g?.getExtension('WEBGL_debug_renderer_info'), s = x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; g?.getExtension('WEBGL_lose_context')?.loseContext(); const m = s.match(/ANGLE \([^,]*,\s*([^,]+?)(\s*\(0x|\s+Direct3D|\s+OpenGL|,|\/|\))/i); return (m ? m[1] : s).replace(/^NVIDIA (?=NVIDIA)/, '').trim().slice(0, 60); } catch { return ''; }
}
// 使ってよい量。gb：専用メモリ、alone：画面を別のGPU（CPU側の端子など）につないでいて、このGPUをほぼ頭脳専用にできる
export function budget(gb, alone) { const all = gb * 1024; return Math.round(all - (alone ? Math.max(180, all * .03) : Math.max(480, all * .06))); }
// 文脈は、収まる中で一番長くする。足りない時は縮めて、その分を重み（賢さ）に回す
export function ctxFor(m, room, known) { const steps = known && room >= 7000 ? [8192, 6144, 4096, 3072, 2048] : [4096, 3072, 2048]; return steps.find(c => need(m, c) <= room) || 2048; }
