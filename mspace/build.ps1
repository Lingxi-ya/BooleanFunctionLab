$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot 'build'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$flags = @('-std=gnu11','-Wall','-Wextra','-O3','-march=x86-64','-mtune=generic','-fopenmp','-static','-municode','-finput-charset=UTF-8','-fexec-charset=UTF-8')
Push-Location -LiteralPath $PSScriptRoot
try {
    gcc @flags fwht_subspace_v33.c -o build/mspace.exe
    if ($LASTEXITCODE -ne 0) { throw 'M-subspace build failed.' }
} finally { Pop-Location }
