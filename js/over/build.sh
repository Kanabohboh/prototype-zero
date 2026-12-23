#!/usr/bin/env bash
# over.c → 4種類（1本／並列 × 通常SIMD／緩和SIMD）。端末で使えるものを実行時に選ぶ
set -euo pipefail; cd "$(dirname "$0")"
B="clang --target=wasm32 -O3 -msimd128 -mbulk-memory -ffast-math -fno-builtin-memset -fno-builtin-memcpy -nostdlib -Wl,--no-entry -Wl,--export-dynamic -Wl,--import-memory -Wl,-z,stack-size=65536 -Wall"
MT="-matomics -mmutable-globals -Wl,--shared-memory -Wl,--export=__stack_pointer"
for r in "" "-mrelaxed-simd"; do n=${r:+-r}; $B $r -Wl,--max-memory=4294901760 -o over$n.wasm over.c; $B $r $MT -Wl,--max-memory=4294901760 -o over$n-mt.wasm over.c; done; ls -la *.wasm
