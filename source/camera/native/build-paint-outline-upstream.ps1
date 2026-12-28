param([string]$Zig = 'zig')
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    & $Zig c++ -target wasm32-freestanding -O3 -mno-simd128 -nostdlib -fno-exceptions -fno-rtti outline/home.cpp '-Wl,--no-entry' '-Wl,--export=denoise' '-Wl,--export=outline' '-Wl,--export=correct' '-Wl,--export=interleave' '-Wl,--export=rgb420' '-Wl,--export=__heap_base' -o ../public/engine/paint-outline.wasm
    if ($LASTEXITCODE -ne 0) { throw 'WebAssembly build failed' }
} finally { Pop-Location }
