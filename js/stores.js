// ゼロが自分で書き換える5つの蓄え。カセットはここには入らない（カセットは読み取り専用で別置き）。
import * as db from './db.js';
import { terms, norm, uid, clip, theirs, aboutUser } from './text.js';

export const KINDS = { soul: 'ソウル', memory: 'メモリー', study: 'スタディ', project: 'プロジェクト', storage: 'ストレージ' };
export const KIND_DESC = { soul: '性格と行動ルール', memory: 'あなたのこと・約束・決定', study: 'ゼロの勉強（知識・手順・失敗と対処）', project: '制作物の仕様と進捗', storage: 'ファイル置き場と、分けられない話の要約' };

// 話題のひも付け。語が一致しなくても「晩ごはん」と「ラーメンが好き」をつなぐための小さな辞書
const TOPICS = {
  食: '食べ ご飯 ごはん ランチ 昼食 夕飯 晩ご飯 晩ごはん 朝食 料理 レシピ 献立 外食 おやつ 飲み 好物 ラーメン カレー 寿司 パスタ うどん 蕎麦 焼肉 お肉 魚料理 野菜 甘い 辛い アレルギー ケーキ コーヒー 食事 食材 美味し おいし レストラン カフェ パクチー チョコ',
  音楽: '音楽 曲 歌 バンド ライブ アルバム ギター ピアノ 楽器 プレイリスト カラオケ', 映像: '映画 ドラマ アニメ 動画 監督 俳優', 本: '本 小説 漫画 マンガ 読書 作家', ゲーム: 'ゲーム rpg fps switch プレステ steam 攻略',
  運動: '運動 スポーツ サッカー 野球 バスケ テニス ジム 筋トレ ランニング 散歩 走る 登山', 旅行: '旅行 旅 観光 ホテル 温泉 飛行機 新幹線 キャンプ', 仕事: '仕事 会社 職場 上司 同僚 会議 転職 残業 バイト', 学校: '学校 大学 高校 授業 試験 テスト 受験 宿題 部活',
  家族: '家族 妻 夫 子供 子ども 娘 息子 母 父 兄 弟 姉 妹 祖母 祖父', 動物: 'ペット 犬 猫 いぬ ねこ 飼って 散歩', 服: '服 ファッション 靴 着る コーデ 色', 健康: '体調 病院 薬 睡眠 眠い 寝る 疲れ アレルギー', 予定: '予定 約束 締切 締め切り 予約', 開発: 'プログラミング 言語 rust swift kotlin php ruby コード プログラム アプリ 開発 実装 デザイン ui 画面 言語 フレームワーク javascript python css html ダーク テーマ', お金: 'お金 貯金 予算 家計 給料 節約 値段', 住まい: '住 引っ越し 部屋 家 家具 掃除 最寄り',
};
const TOPIC_RE = Object.entries(TOPICS).map(([k, v]) => [k, new RegExp(v.split(' ').map(w => /^[a-z]+$/.test(w) ? `(?<![a-z])${w}(?![a-z])` : w).join('|'))]);
export const topicsOf = t => { t = norm(t); return TOPIC_RE.filter(([, r]) => r.test(t)).map(x => x[0]); };

const SELF = /(ユーザー|私|わたし|僕|ぼく|俺|おれ|自分|うち)/;
// 「〜なんだよね」「なんか」の「なん」や、「〜かな」と言い切りを和らげる形は、質問ではない
const ASKW = /(何|なに|なんで(?!も|す)|なん(?!だ(?!っけ|ろう|った)|です(?!か)|か|て|と|や|で(?!す))|どう(?!しても|せ|ぞ|も|にか|やら)|どこ(?!か)|いつ(?!も|か|の間|ま)|誰(?!か|も)|だれ(?!か|も)|なぜ|どれ(?!も|か)|どっち(?!も)|どちら(?!も)|どの|どんな|いくら(?!でも|か)|いくつ(?!か|も))/;
export const isQuestion = t => { t = t.trim(); if (/[?？][!！]?$/.test(t)) return true; const last = t.split(/[。\n!！]/).filter(x => x.trim()).pop() || t; if (/(教えて|覚えてる|知ってる|ですか|ますか|だっけ|たっけ)\s*$/.test(last)) return true; return ASKW.test(last) && !/(よ|よね|ね|けど|けどさ|んだ|わ|さ)$/.test(last.trim()); };

// どの蓄えに入れるか。迷ったらストレージ
export function classify(t) {
  const s = norm(t);
  if (/(ゼロ|あなた|君|きみ)(は|の口調|の話し方|も)|(これから|今後|今度から|いつも|毎回|次から|基本的に).{0,30}(して|しないで|やめて|答えて|話して|呼んで|使って|使わないで)|(敬語|口調|語尾|タメ口|返事|返答|答え方).{0,16}(して|やめて|しないで|で|がいい|短く|長く)|って呼んで|と呼んで/.test(s)) return 'soul';
  if (/(覚え書き|正しくは|手順|やり方|方法は|原因は|対処|エラー|直し方|とは[、,]|意味は|定義|公式は|仕組み)/.test(s) && !SELF.test(s)) return 'study';
  if (/(プロジェクト|仕様|進捗|実装|リリース|マイルストーン|バグ|ver\.?\d|バージョン|機能|画面設計|要件|タスク|todo|デプロイ|(アプリ|サイト|ゲーム|ツール|動画|作品|曲|小説)(を|の)?(作って|作成|開発|制作|名前|タイトル|配色|テーマ))/.test(s)) return 'project';
  if (SELF.test(s) || /(が|は|も)(大)?(好き|嫌い|苦手|得意|趣味)|好物|誕生日|アレルギー|(に|と)決めた|にする(ことにした|わ|よ|ね)|約束|(に|で)住んで|を?飼って|(名前|年齢|職業|出身|最寄り駅?)は|予定(が|だ|は)|始めた|やめた|家族|(妻|夫|娘|息子|母|父)(は|が|の)/.test(s)) return 'memory';
  if (/^.{1,24}(とは|は|って).{2,}(です|だ|である|だよ|ます|する|こと)[。!！]?$/.test(s) && s.length < 160) return 'study';
  return 'storage';
}

// 「私の好きな食べ物はラーメン」→ 見出し「好きな食べ物」。同じ見出しは新しい方で上書きする
export function keyOf(t) {
  const s = norm(t).replace(/^(ねえ|あのね|えっと|ちなみに|実は|そういえば)[、, ]*/, '');
  let m = s.match(/^(?:(?:ユーザー|私|わたし|僕|ぼく|俺|おれ|自分|うち)(?:の|が|は|的に|にとって)?)?([^はがを、。]{1,16}?)は(.+)$/);
  if (m && !/^(ユーザー|私|わたし|僕|ぼく|俺|おれ|自分|今日|昨日|明日|これ|それ|あれ)$/.test(m[1])) return m[1].replace(/^(ユーザー|私|僕|俺|自分)の/, '').trim();
  if (m = s.match(/([^はがを、。\s]{1,20})が(大)?(好き|嫌い|苦手|得意)/)) return '';
  return '';
}
// 自分のことを話しているか。質問・頼みごと・その場かぎりの気分は除く
const ASKING = /(作って|つくって|書いて|直して|調べて|教えて|見せて|出して|変えて|消して|まとめて|して(ほしい|ください|くれ|くれる|みて)?|お願い|頼む|頼みます)[。!！ねよ]*$/;
const FLEETING = /(今日|昨日|さっき|今朝|今夜|いま|今、|今は|今から|ちょっと).{0,14}(疲れ|眠|ねむ|だる|暑|寒|痛|腹|暇|ひま|食べ|行って|見て|飲ん|寝|起き)|^(疲れ|眠|ねむ|だる|暑|寒|暇|ひま|お腹|腹減)|(したい|食べたい|寝たい|帰りたい)(な|なあ|なー|わ|よ|ね)*$/;
const LASTING = /派(だ|な|です|かな|$)|(を|も|は)?(使って|つかって|通って|習って|勉強して|目指して|働いて|作って|続けて|集めて|やって|育てて|乗って)(る|いる|ます|います)|[0-9]+(歳|才)|(小学|中学|高校|大学|専門学校|社会人|学生|エンジニア|会社員|フリーランス|開発者)(生|だ|です|な|やって|$)|(飲め|食べられ|食べれ|でき|泳げ|読め)ない|(引っ越す|引っ越した|転職する|転職した|結婚|入学|卒業|買った|買う予定|買おうと)|(趣味|特技|夢|目標|推し|愛用|専門|担当|本名|あだ名)(は|が)|(一番|いちばん|よく|普段|ふだん|いつも|ずっと|基本).{0,16}(は|使う|使って|聴く|聞く|見る|やる|食べる|飲む|好き)|(好き|嫌い|苦手|得意)/;
export const asksFor = t => ASKING.test(norm(t).trim());
export const aboutSelf = t => { const s = norm(t).trim(); return s.length >= 5 && s.length <= 160 && !isQuestion(t) && !asksFor(t) && !FLEETING.test(s) && (LASTING.test(s) || /(私|わたし|僕|ぼく|俺|おれ|自分|うち)(が|は|の|も|って|的|にとって)/.test(s)); };
const told = (t, kind) => kind === 'memory' ? aboutUser(t) : theirs(t); // 残す時は「ユーザーは〜」の形で
const cache = { v: null };
export async function all() { return cache.v ??= (await db.all('mem')).sort((a, b) => b.at - a.at); }
const drop = () => { cache.v = null; };

export async function add(text, { kind, src = 'chat', ref = '', title = '', confirmed = true, decided = false, wrong = '' } = {}) {
  text = text.trim(); kind ||= classify(text); if (src !== 'wiki') text = told(text, kind);
  const key = title || (kind === 'memory' || kind === 'project' || kind === 'study' ? keyOf(text) : '');
  const items = await all(), n = norm(text);
  const same = items.find(i => i.kind === kind && norm(i.text) === n);
  if (same) { same.at = Date.now(); await db.put('mem', same); drop(); return { item: same, dup: true }; }
  let old = null;
  if (key) old = items.find(i => i.kind === kind && i.key && norm(i.key) === norm(key));
  // 「パクチーが好き」→「パクチーが嫌い」のような反転も上書き
  const like = n.match(/([^はがもを、。\s]{1,20})(?:が|は|も)(?:大)?(好き|嫌い|苦手|得意)/);
  if (!old && like) old = items.find(i => { const m = norm(i.text).match(/([^はがもを、。\s]{1,20})(?:が|は|も)(?:大)?(好き|嫌い|苦手|得意)/); return i.kind === kind && m && m[1] === like[1]; });
  const item = { id: old?.id || uid(), kind, key, text, src, ref, wrong: wrong || undefined, decided: decided || /に決めた|ことにした|で決まり|に決定/.test(text) || undefined, at: Date.now(), made: old?.made || Date.now(), past: old ? [{ text: old.text, at: old.at }, ...(old.past || [])].slice(0, 5) : undefined };
  await db.put('mem', item); drop();
  return { item, replaced: old?.text };
}
// 前の版で「僕は〜」のまま覚えた分も、1回だけ直す（日付はそのまま）
export async function retell() { if (await db.kget('retold', 0)) return; for (const i of await db.all('mem')) { if (i.ref || i.src === 'wiki') continue; const t = told(i.text, i.kind); if (t !== i.text) await db.put('mem', { ...i, text: t }); } drop(); await db.kset('retold', 1); }
export async function put(item) { if (item.src !== 'wiki') item.text = told(item.text, item.kind); item.at = Date.now(); await db.put('mem', item); drop(); }
export async function remove(id) { await db.del('mem', id); drop(); }
export async function clearKind(kind) { for (const i of await all()) if (i.kind === kind) await db.del('mem', i.id); drop(); }

const BASIC = new Set(terms('ユーザー ゼロ 私 僕 俺 何 誰 前 今 最近 昨日 一番 好き 嫌い 今日 明日 自分 必要 教え 覚え 話 事 人 時 大好き 苦手 得意 決め 決定 約束 予定'));
export function scoreItem(item, qTerms, qTopics) {
  const it = new Set(terms(item.text + ' ' + (item.key || ''))); let s = 0, strong = 0;
  for (const t of qTerms) if (it.has(t)) { const b = BASIC.has(t); s += b ? 0.25 : t.length > 2 ? 2 : 1.4; if (!b) strong++; }
  const tp = topicsOf(item.text).filter(x => qTopics.includes(x)).length;
  if (tp) s += strong ? 0.8 : 1.1 * tp;
  return { s, strong, tp };
}
// 関係ある時だけ返す。返らなければ文脈に入らないので、関係ない話で持ち出しようがない
export async function recall(query, { k = 4, kinds = null, min = 1.2, since = Infinity } = {}) {
  const q = new Set(terms(query)), tp = topicsOf(query);
  const hits = (await all()).filter(i => i.kind !== 'soul' && i.at < since && (!kinds || kinds.includes(i.kind))).map(i => ({ item: i, ...scoreItem(i, q, tp) })).filter(x => x.s >= min || (x.tp && x.item.kind === 'memory' && x.s >= 1));
  const day = 864e5;
  for (const h of hits) { h.sure = h.item.src === 'user' && Date.now() - h.item.at < 180 * day; h.s += h.item.decided ? .3 : 0; }
  return hits.sort((a, b) => b.s - a.s || b.item.at - a.item.at).slice(0, k);
}
// 保存していなくても、これまでに自分が言ったこと全部（このチャットと、ほかのチャット）から探す
export async function saidBefore(query, { history = [], before = Infinity } = {}) {
  const q = new Set(terms(query)), now = history.filter(m => m.role === 'user').map((m, i) => ({ text: m.text, at: m.t || 0, near: 1 + i / 1e3 })), ids = new Set(now.map(x => x.text)), old = (await db.all('msgs')).filter(m => m.role === 'user' && m.t < before && !ids.has(m.text)).map(m => ({ text: m.text, at: m.t, near: 0 }));
  const hits = []; for (const m of [...now, ...old]) for (const x of String(m.text).split(/[。\n!！]/).map(y => y.trim())) { if (x.length < 4 || x.length > 160 || isQuestion(x) || asksFor(x)) continue; const r = scoreItem({ text: x }, q, []); if (r.strong) hits.push({ text: x, at: m.at, s: r.s + m.near * .6 + (aboutSelf(x) ? .8 : 0) }); }
  return hits.filter(h => h.s >= 1.9).sort((a, b) => b.s - a.s || b.at - a.at).slice(0, 3);
}
export const soul = async () => (await all()).filter(i => i.kind === 'soul').slice(0, 12);

// 会話の1発言から「覚えること」を見つける。mode: save=その場で保存, ask=確認してから
export function extract(text, { lastAssistant = '' } = {}) {
  const t = text.trim(), s = norm(t); let m;
  if (t.length > 600) return null;
  if (m = t.match(/^(.*?)(?:って|と|を|、|。|のこと)?\s*(?:ちゃんと|しっかり)?(?:覚えて|おぼえて|記憶して|メモして|記録して)(?:おいて|ね|て|ください|くれ|おいてね|ほしい|[。!！\s])*$/s)) { const b = m[1].replace(/^(?:これ|次のこと|このこと)(?:を|は)?[:：、]?/, '').trim(); if (b.length > 1 && !/(た|こと|の)$/.test(b) || b.length > 6) return { mode: 'save', text: b, explicit: true }; if (!b) return null; }
  if (m = t.match(/^(?:覚えて(?:おいて|ね)?|メモ|記録)[:：、。\s]+(.+)$/s)) return { mode: 'save', text: m[1].trim(), explicit: true };
  if (/^(違う|ちがう|違います|いや|いいえ|それは?(違|間違)|間違(い|って)|まちがい)/.test(s) || /正しくは|じゃなくて.*(だよ|です|が正しい)/.test(s)) {
    m = t.match(/正しくは[、,:：]?\s*(.+)$/s) || t.match(/^(?:違う|ちがう|違います|いや|いいえ|それは?違(?:う|います)|間違(?:い|ってる|っています?)(?:よ|ね|だよ)?|まちがい)(?:よ|ね|って)?[、,。.!！\s]+(.+)$/s) || t.match(/^(.+じゃなくて.+)$/s);
    if (m && m[1].trim().length > 3 && !isQuestion(m[1])) { const b = m[1].trim(), k = classify(b); return { mode: k === 'memory' ? 'save' : 'ask', text: b, kind: k === 'memory' || k === 'project' ? k : 'study', wrong: clip(lastAssistant, 80), fix: true }; }
    return null;
  }
  if (isQuestion(t)) return null;
  const k = classify(t);
  if (k === 'soul' && /(して|しないで|やめて|答えて|話して|呼んで|使って|使わないで|がいい|で)[。!！ねよ]*$/.test(s)) return { mode: 'save', text: t, kind: 'soul' };
  if (asksFor(t)) return null;
  const line = t.split(/[。\n!！]/).map(x => x.trim()).filter(Boolean).find(x => !isQuestion(x) && x.length <= 80 && (
    /((が|は|も)(大)?(好き|嫌い|苦手|得意)(だ|です|なん|で|だよ|なの|だな)*$)|誕生日は|アレルギー(が|だ|で|なん)|に決めた|ことにした|に決定|で決まり|約束(した|だ|ね)|(に|で)住んで(る|いる|ます|います)|飼って(る|いる|ます|います)|(名前|職業|出身|最寄り駅?)は.+(だ|です|だよ)?$/.test(norm(x))));
  if (line) return { mode: 'save', text: line, kind: classify(line) === 'storage' ? 'memory' : classify(line) };
  const own = t.split(/[。\n!！]/).map(x => x.trim()).filter(Boolean).find(x => x.length <= 80 && aboutSelf(x)); if (own) return { mode: 'save', text: own, kind: classify(own) === 'project' ? 'project' : 'memory' }; // 決まった形でなくても、自分のことを話していれば覚える
  return null;
}
export function recallAsk(text) { // 「私の好きな食べ物なんだっけ？」のような直接の思い出し
  const s = norm(text);
  return (/(覚えてる|おぼえてる|覚えて(い|る)|言ったっけ|話したっけ|だっけ|前に(言|話)|記憶)/.test(s) && isQuestion(text)) || (/^(私|僕|俺|わたし|ぼく|おれ|自分)(の|は|が|って)/.test(s) && isQuestion(text) && !/(べき|方がいい|できる|どうすれば|どうしたら)/.test(s));
}
// 分けられない話の圧縮。モデルなしでも動く抜き出し要約
export function compress(text, max = 160) {
  const ss = text.replace(/\n+/g, '。').split(/(?<=[。!！?？])/).map(x => x.trim()).filter(x => x.length > 3);
  if (text.length <= max) return text.trim();
  const df = new Map(); const ts = ss.map(s => new Set(terms(s))); ts.forEach(a => a.forEach(t => df.set(t, (df.get(t) || 0) + 1)));
  const rank = ss.map((s, i) => ({ i, s, v: [...ts[i]].reduce((a, t) => a + (df.get(t) > 1 ? df.get(t) : .3), 0) / Math.sqrt(s.length + 8) + (i === 0 ? .6 : 0) })).sort((a, b) => b.v - a.v);
  const pick = []; let n = 0; for (const r of rank) { if (n + r.s.length > max) continue; pick.push(r); n += r.s.length; }
  return pick.length ? pick.sort((a, b) => a.i - b.i).map(r => r.s).join('') : clip(ss[0] || text, max);
}
