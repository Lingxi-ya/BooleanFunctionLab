$ErrorActionPreference = 'Stop'
# The counter already requires MinGW-w64. Reuse its C++ compiler when available.
if (Get-Command g++.exe -ErrorAction SilentlyContinue) {
    Push-Location -LiteralPath $PSScriptRoot
    try {
        New-Item -ItemType Directory -Path build -Force | Out-Null
        g++.exe -std=c++20 -O2 -static -municode -finput-charset=UTF-8 -fexec-charset=UTF-8 vbf_core.cpp -o build/vbf-core.exe
        if ($LASTEXITCODE) { throw "MinGW-w64 C++ build failed." }
    } finally { Pop-Location }
    return
}
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (-not (Test-Path -LiteralPath $vswhere)) { throw 'Visual Studio Installer (vswhere.exe) was not found.' }
$installation = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $installation) { throw 'Visual Studio C++ build tools were not found.' }
$vcvars = Join-Path $installation 'VC\Auxiliary\Build\vcvars64.bat'
if (-not (Test-Path -LiteralPath $vcvars)) { throw 'vcvars64.bat was not found.' }
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $here 'build'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$line = '"' + $vcvars + '" && cl /nologo /std:c++20 /O2 /EHsc /MT /utf-8 /W4 /Fo:"' + (Join-Path $out 'vbf-core.obj') + '" /Fe:"' + (Join-Path $out 'vbf-core.exe') + '" "' + (Join-Path $here 'vbf_core.cpp') + '"'
cmd.exe /c $line
if ($LASTEXITCODE -ne 0) { throw "C++ compilation failed with exit code $LASTEXITCODE" }
