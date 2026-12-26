param([switch]$SkipWeb, [switch]$NoPack, [switch]$Run, [switch]$DesktopTest)
$ErrorActionPreference = 'Stop'
# pnpm launched from PowerShell 7 can pass a module path without the Windows PowerShell utilities.
if ($PSVersionTable.PSEdition -eq 'Desktop') {
    $env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
}
$app = Split-Path -Parent $PSScriptRoot
$root = Split-Path -Parent $app
$version = (Get-Content -LiteralPath (Join-Path $app 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+(?:-preview\.(\d+))?$') { throw "Invalid version" }
$label = if ($Matches[1]) { "preview$($Matches[1])" } else { $version }
$target = Join-Path $root "dist\webview-$label"
$stage = Join-Path $target 'unpacked'
if ($DesktopTest) { $stage=Join-Path $target 'native-test'; $NoPack=$true }
$sdkName = 'microsoft.web.webview2.1.0.3405.78'
$cache = Join-Path $root 'tmp\webview-sdk'
$sdk = Join-Path $cache $sdkName
foreach ($dir in @($cache,$stage,"$stage\bin","$stage\licenses")) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
}
$zip = Join-Path $cache "$sdkName.zip"
if (!(Test-Path -LiteralPath $zip)) {
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3405.78/$sdkName.nupkg" -OutFile $zip -UseBasicParsing
}
if ((Get-FileHash -LiteralPath $zip).Hash -ne 'D035807B2AABA871E8C014759626F566E96934E6CE6F0587056EE81D5228C373') { throw 'SDK hash mismatch' }
if (!(Test-Path -LiteralPath "$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll")) {
    Expand-Archive -LiteralPath $zip -DestinationPath $sdk -Force
}
Push-Location $app
try {
    if (!$SkipWeb) {
        pnpm build:web
        if ($LASTEXITCODE) { throw 'React build failed' }
    }
    node webview/bundle.cjs "$stage\www"
    if ($LASTEXITCODE) { throw 'Bridge build failed' }
    # NSIS includes the entire stage. Only discard stale Vite entry files from this build target.
    $assets = Join-Path $stage 'www\assets'
    $index = Get-Content -LiteralPath "$stage\www\index.html" -Raw -Encoding UTF8
    foreach ($file in Get-ChildItem -LiteralPath $assets -File) {
        if ($file.Name -cmatch '^index-[a-zA-Z0-9_-]{8}\.(js|css)$' -and !$index.Contains("./assets/$($file.Name)")) {
            Remove-Item -LiteralPath $file.FullName -ErrorAction Stop
        }
    }
    Copy-Item -LiteralPath "$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll","$sdk\lib\net462\Microsoft.Web.WebView2.WinForms.dll","$sdk\runtimes\win-x64\native\WebView2Loader.dll" -Destination $stage -Force
    Copy-Item -LiteralPath "$sdk\LICENSE.txt","$sdk\NOTICE.txt" -Destination "$stage\licenses" -Force
    Copy-Item -LiteralPath "$root\LICENSE" -Destination "$stage\licenses\BooleanFunctionLab.txt" -Force
    Copy-Item -LiteralPath "$root\cpp\build\bf-core.exe","$root\multi-output\cpp\build\vbf-core.exe","$root\mspace\build\mspace.exe" -Destination "$stage\bin" -Force
    $compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $sources = Get-ChildItem -LiteralPath $PSScriptRoot -File -Filter '*.cs' | Select-Object -ExpandProperty FullName
    if ($DesktopTest) {
        $sources += @( '/define:DESKTOP_TEST', "$root\tests\webview-desktop\Desktop.cs", "$root\tests\webview-desktop\ClipboardGuard.cs" )
    }
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /win32icon:build\icon.ico "/out:$stage\BooleanFunctionLab.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "/r:$stage\Microsoft.Web.WebView2.Core.dll" "/r:$stage\Microsoft.Web.WebView2.WinForms.dll" /resource:webview\smoke.js,smoke.js $sources
    if ($LASTEXITCODE) { throw 'WebView2 host compilation failed' }
    if (!$NoPack) {
        $nsis = Get-Command makensis.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
        if (!$nsis) {
            $nsis = Get-ChildItem "$env:LOCALAPPDATA\electron-builder\Cache" -Recurse -Filter makensis.exe | Where-Object { $_.Directory.Name -ne 'Bin' } | Select-Object -First 1 -ExpandProperty FullName
        }
        if (!$nsis) { throw 'Install NSIS 3 or use -NoPack' }
        $output = Join-Path $target "BooleanFunctionLab-$version-WebView2.exe"
        & $nsis /V2 "/DSTAGE=$stage" "/DOUTPUT=$output" "$PSScriptRoot\portable.nsi"
        if ($LASTEXITCODE) { throw 'Portable build failed' }
        Get-Item -LiteralPath $output | Select-Object Name,Length
    }
    if ($Run) {
        $style = if ($env:BFL_WV_TEST -and !$DesktopTest) { 'Hidden' } else { 'Normal' }
        Start-Process -FilePath "$stage\BooleanFunctionLab.exe" -WorkingDirectory $stage -WindowStyle $style
    }
} finally { Pop-Location }
