// 並列計算の手伝い役。同じメモリを共有し、行列の行を分け合って計算する（終わるまで戻らない）。
// 計算の部品（WASM）はワーカーごとに自分でコンパイルする。1つの部品を分け合うと、WebKit（Safari）では最適化の途中で競合して落ちることがあった
self.onmessage = ({ data: d }) => { const x = new WebAssembly.Instance(new WebAssembly.Module(d.wasm), { env: { memory: d.memory } }).exports; x.__stack_pointer.value = d.stack; self.postMessage(1); x.helper(); self.close(); };
