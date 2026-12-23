// Markdown表示。HTMLはすべて無害化してから組み立てる。画像の自動読み込みはしない（URLに情報を乗せて持ち出されるのを防ぐ）。
import { esc } from './text.js';
const KW = {
  js: 'const let var function return if else for while do switch case break continue new class extends super this import export from default async await try catch finally throw typeof instanceof in of null undefined true false yield static get set delete void interface type enum implements private public readonly as',
  py: 'def return if elif else for while in not and or is None True False class import from as with try except finally raise lambda yield pass break continue global nonlocal async await assert del self match case',
  go: 'package import func return if else for range switch case break continue type struct interface map chan go defer select var const nil true false string int error bool', rust: 'fn let mut return if else for while loop match struct enum impl trait pub use mod self Self true false async await move ref where const static as in crate dyn Some None Ok Err',
  java: 'public private protected class interface extends implements static final void return if else for while do switch case break continue new this super import package try catch finally throw throws null true false int long double boolean char String var record enum fun val when object data func let guard struct protocol using namespace', sql: 'select from where insert into values update set delete create table index primary key foreign references not null default unique join left right inner outer on group by order having limit offset and or in like between is as distinct count sum avg min max case when then else end check integer text real',
  sh: 'if then else elif fi for do done while case esac function in echo exit return local export set cd', c: 'int char float double void long short unsigned signed struct union enum typedef static const return if else for while do switch case break continue sizeof include define NULL bool true false auto class public private template typename namespace using new delete virtual override',
  php: 'function return if else elseif foreach for while class public private protected static new echo null true false use namespace try catch throw extends implements fn match array', rb: 'def end if elsif else unless while do class module return yield self nil true false require attr_accessor begin rescue ensure raise then case when puts',
};
const AL = { javascript: 'js', typescript: 'js', ts: 'js', jsx: 'js', tsx: 'js', json: 'js', mjs: 'js', vue: 'js', python: 'py', golang: 'go', rs: 'rust', kotlin: 'java', kt: 'java', swift: 'java', dart: 'java', csharp: 'java', cs: 'java', cpp: 'c', 'c++': 'c', h: 'c', bash: 'sh', shell: 'sh', zsh: 'sh', ruby: 'rb', yaml: 'sh', yml: 'sh', toml: 'sh', dockerfile: 'sh' };
export function highlight(code, lang = '') {
  let l = lang.toLowerCase(); l = AL[l] || l; if (code.length > 60000) return esc(code);
  if (/^(html?|xml|svg)$/.test(l)) return esc(code).replace(/(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?)([\w:-]+)((?:(?!&gt;)[\s\S])*?)(\/?&gt;)/g, (m, c, a, t, at, z) => c ? `<i class="c">${c}</i>` : `${a}<i class="k">${t}</i>${at.replace(/([\w:-]+)(=)(&quot;[\s\S]*?&quot;|&#39;[\s\S]*?&#39;)/g, '<i class="f">$1</i>$2<i class="s">$3</i>')}${z}`);
  if (l === 'css' || l === 'scss') return esc(code).replace(/(\/\*[\s\S]*?\*\/)|([\w-]+)(\s*:)(?=[^{}]*;|[^{}]*\})|(#[0-9a-f]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms|fr|deg)?\b)/gi, (m, c, p, col, n) => c ? `<i class="c">${c}</i>` : p ? `<i class="f">${p}</i>${col}` : `<i class="n">${n}</i>`);
  if (l === 'diff') return esc(code).split('\n').map(x => x[0] === '+' ? `<i class="add">${x}</i>` : x[0] === '-' ? `<i class="del">${x}</i>` : x).join('\n');
  const kw = new Set((KW[l] || KW.js).split(' ')), ci = l === 'sql', hash = /^(py|sh|rb|php)$/.test(l);
  const re = new RegExp(`(${hash ? '#[^\\n]*' : '(?!)'}|${l === 'sql' ? '--[^\\n]*' : '(?!)'}|${l === 'py' || l === 'sh' || l === 'rb' ? '(?!)' : '\\/\\/[^\\n]*'}|\\/\\*[\\s\\S]*?\\*\\/)|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d[\\w.]*\\b)|([A-Za-z_$][\\w$]*)(?=(\\s*\\()?)`, 'g');
  let o = '', p = 0; for (const m of code.matchAll(re)) { o += esc(code.slice(p, m.index)); const t = esc(m[0]); o += m[1] ? `<i class="c">${t}</i>` : m[2] ? `<i class="s">${t}</i>` : m[3] ? `<i class="n">${t}</i>` : kw.has(ci ? m[4].toLowerCase() : m[4]) ? `<i class="k">${t}</i>` : m[5] ? `<i class="f">${t}</i>` : t; p = m.index + m[0].length; }
  return o + esc(code.slice(p));
}
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', n: 'ⁿ', '-': '⁻', '+': '⁺' }, SYM = { times: '×', div: '÷', pm: '±', cdot: '·', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', infty: '∞', pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', lambda: 'λ', mu: 'μ', sigma: 'σ', Delta: 'Δ', sum: 'Σ', prod: 'Π', int: '∫', to: '→', rightarrow: '→', in: '∈', cdots: '⋯', ldots: '…', quad: ' ' };
const tex = s => { let t = s; for (let i = 0; i < 4; i++) t = t.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)').replace(/\\sqrt\{([^{}]*)\}/g, '√($1)').replace(/\\(?:text|mathrm|mathbf)\{([^{}]*)\}/g, '$1'); t = t.replace(/\\(?:left|right|,|;|!)/g, '').replace(/\\([A-Za-z]+)/g, (m, a) => SYM[a] ?? a).replace(/\\/g, ''); return `<span class="math">${esc(t).replace(/\^\{([^{}]*)\}|\^(\S)/g, (m, a, b) => { const x = a ?? b; return [...x].every(c => SUP[c]) ? [...x].map(c => SUP[c]).join('') : `<sup>${x}</sup>`; }).replace(/_\{([^{}]*)\}|_(\w)/g, (m, a, b) => `<sub>${a ?? b}</sub>`)}</span>`; };
function inline(s) {
  const keep = [], hold = h => `\u0001${keep.push(h) - 1}\u0002`;
  s = s.replace(/[\u0001\u0002]/g, '').replace(/`([^`\n]+)`/g, (m, c) => hold(`<code>${esc(c)}</code>`)).replace(/\\\((.+?)\\\)|\$([^\s$][^$\n]*[\\^_][^$\n]*)\$/g, (m, a, b) => hold(tex(a ?? b)));
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, (m, a) => hold(`<span class="dim">［画像：${esc(a || '表示しません')}］</span>`));
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, a, u) => hold(link(u, a))).replace(/https?:\/\/[^\s<>「」（）()、。]+/g, u => hold(link(u, u)));
  s = esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>').replace(/~~(.+?)~~/g, '<s>$1</s>');
  return s.replace(/\u0001(\d+)\u0002/g, (m, i) => keep[i]);
}
const link = (u, a) => `<a href="${esc(u)}" data-ext rel="noopener noreferrer nofollow" target="_blank">${esc(a)}</a>`;
export function render(src) {
  const L = String(src).replace(/\r/g, '').split('\n'), out = []; let i = 0, block = 0;
  const cells = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
  const list = (ind) => { const m0 = L[i].match(/^(\s*)([-*+]|\d+[.)])\s+/), ord = /\d/.test(m0[2]); let h = ord ? `<ol start="${parseInt(m0[2], 10)}">` : '<ul>'; while (i < L.length) { const m = L[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/); if (!m) { if (/^\s{2,}\S/.test(L[i]) && !/^\s*```/.test(L[i])) { h = h.replace(/<\/li>$/, '<br>' + inline(L[i].trim()) + '</li>'); i++; continue; } break; } const d = m[1].length; if (d < ind) break; if (d > ind + 1) { h = h.replace(/<\/li>$/, '') + list(d) + '</li>'; continue; } if (/\d/.test(m[2]) !== ord) break; const c = m[3].match(/^\[([ xX])\]\s+(.*)/); h += `<li${c ? ' class="chk"' : ''}>${c ? `<span class="box${c[1] === ' ' ? '' : ' on'}"></span>${inline(c[2])}` : inline(m[3])}</li>`; i++; } return h + (ord ? '</ol>' : '</ul>'); };
  while (i < L.length) {
    const l = L[i]; let m;
    if (m = l.match(/^\s*(`{3,}|~{3,})\s*([\w+#.-]*)(.*)$/)) { const f = m[1], b = []; i++; while (i < L.length && !(L[i].trim().startsWith(f) && /^[`~]+$/.test(L[i].trim()))) b.push(L[i++]); const open = i >= L.length; i++; out.push(codeBlock(b.join('\n'), m[2], block++, open)); continue; }
    if (!l.trim()) { i++; continue; }
    if (m = l.match(/^(#{1,6})\s+(.*)$/)) { const n = Math.min(6, m[1].length + 2); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*(\$\$|\\\[)/.test(l)) { const b = []; let t = l.replace(/^\s*(\$\$|\\\[)/, ''); while (!/(\$\$|\\\])\s*$/.test(t) && i + 1 < L.length) { b.push(t); t = L[++i]; } b.push(t.replace(/(\$\$|\\\])\s*$/, '')); i++; out.push(`<div class="mathb">${tex(b.join(' ').trim())}</div>`); continue; }
    if (/\|/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[i + 1])) { const al = cells(L[i + 1]).map(c => /^:.*:$/.test(c) ? 'center' : /:$/.test(c) ? 'right' : ''), row = (c, t) => '<tr>' + c.map((x, k) => `<${t}${al[k] ? ` class="${al[k]}"` : ''}>${inline(x)}</${t}>`).join('') + '</tr>'; let h = '<div class="tbl"><table><thead>' + row(cells(l), 'th') + '</thead><tbody>'; i += 2; while (i < L.length && /\|/.test(L[i]) && L[i].trim()) h += row(cells(L[i++]), 'td'); out.push(h + '</tbody></table></div>'); continue; }
    if (/^\s*>\s?/.test(l)) { const b = []; while (i < L.length && /^\s*>\s?/.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/, '')); out.push(`<blockquote>${b.map(inline).join('<br>')}</blockquote>`); continue; }
    if (m = l.match(/^(\s*)([-*+]|\d+[.)])\s+/)) { out.push(list(m[1].length)); continue; }
    const b = [l]; i++; while (i < L.length && L[i].trim() && !/^\s*(`{3,}|~{3,}|#{1,6}\s|>|([-*+]|\d+[.)])\s+|\$\$|\\\[)/.test(L[i]) && !(/\|/.test(L[i]) && /^\s*\|?\s*:?-{2,}/.test(L[i + 1] || ''))) b.push(L[i++]); out.push(`<p>${b.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}
const HTML = /^(html?)$/i;
const codeBlock = (c, lang, n, open) => `<figure class="code" data-n="${n}" data-lang="${esc(lang)}"><figcaption><span>${esc(lang || 'テキスト')}</span><span class="acts">${HTML.test(lang) && !open ? '<button data-act="preview">プレビュー</button>' : ''}<button data-act="save">ファイル</button><button data-act="copy">コピー</button></span></figcaption><pre><code>${highlight(c, lang)}</code></pre></figure>`;
export const blocks = src => { const o = []; const L = src.split('\n'); for (let i = 0; i < L.length; i++) { const m = L[i].match(/^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/); if (!m) continue; const b = []; i++; while (i < L.length && !(L[i].trim().startsWith(m[1]) && /^[`~]+$/.test(L[i].trim()))) b.push(L[i++]); o.push({ lang: m[2], code: b.join('\n') }); } return o; };
