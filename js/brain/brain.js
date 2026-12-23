// 頭脳の差し替え口。スマホ単体（WebLLM）・オーバーモデル・将来のPC連携は、どれもこの形で足せる。
// 顔・カセット・蓄え・ツールはすべてこの外側にあり、頭脳は「渡された文脈に続きを書く」ことだけを担当する。
//   load(onProgress)  … 使える状態にする
//   generate({messages,max,temperature,schema,signal}) … 文字を順に返す非同期ジェネレーター。終わったら stats を埋める
//   unload()          … メモリを空ける
export class Brain {
  constructor({ id, label, kind, ctx }) { this.id = id; this.label = label; this.kind = kind; this.ctx = ctx; this.ready = false; this.stats = null; }
  async load() { throw new Error('未実装'); }
  async *generate() { throw new Error('未実装'); }
  async unload() {}
}
