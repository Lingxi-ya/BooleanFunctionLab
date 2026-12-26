param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -LiteralPath "$root\app\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
$label = if ($version -match '-preview\.(\d+)$') { "preview$($Matches[1])" } else { $version }
if (!$SkipBuild) { & "$root\app\webview\build.ps1" -DesktopTest }
$exe = "$root\dist\webview-$label\native-test\BooleanFunctionLab.exe"
$prev = $env:BFL_WV_TEST
try {
    $dir = Join-Path $root ('tmp\native-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    $env:BFL_WV_TEST = (New-Item -ItemType Directory -Path $dir).FullName
    Write-Host $dir
    $p = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru
    if (!$p.WaitForExit(120000)) { throw "Desktop test timed out (PID $($p.Id))" }
    if (Test-Path -LiteralPath "$dir\error.txt") { throw (Get-Content -LiteralPath "$dir\error.txt" -Raw -Encoding UTF8) }
    $result = Get-Content -LiteralPath "$dir\desktop.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    Write-Host ($result.checks -join ', ')
    if ($result.errors.Count) { throw ($result.errors -join ' / ') }
    if (!$result.checks.Contains('clipboard.restored')) { throw "Clipboard restore was not verified" }
} finally {
    $env:BFL_WV_TEST = $prev
}
