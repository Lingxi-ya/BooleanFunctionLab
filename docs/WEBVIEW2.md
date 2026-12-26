# WebView2 主开发版

Windows x64，版本 2.2.0-preview.10。打开 `dist/webview-preview10/BooleanFunctionLab-2.2.0-preview.10-WebView2.exe` 即可运行。本地默认开发和打包使用 WebView2，Electron 保留为兼容版本。

## 体积与运行条件

| 同一套功能 | 压缩便携 EXE | 程序文件解包后 |
| --- | ---: | ---: |
| Electron preview.8 | 83.06 MiB | 362.77 MiB |
| WebView2 preview.10 | 1.43 MiB | 9.09 MiB |

本地 WebView2 便携包较 Electron 预览版缩小约 98.3%。两者的压缩打包方式不同。均按 1 MiB = 1,048,576 字节计算。WebView2 版依赖系统的 Microsoft Edge WebView2 Runtime 和 .NET Framework。本机验证环境为 WebView2 159.0.4402.78、.NET Framework 4.8.1，包内未携带这两个共享运行时。

便携 EXE 在启动时解包到临时目录，正常退出后由 NSIS 清理。WebView2 的浏览器缓存位于当前用户本地应用数据目录的 BooleanFunctionLab/WebView2 中。表中未计共享运行时、用户配置、缓存、临时文件和分析结果。包大小不能代表实际运行内存。

## 界面与数据

- 复用现有 React 页面，包括单输出、多输出、M 子空间计数、输入格式说明、指标说明。文件对话框、系统打开文件和计算进程由 WinForms 宿主管理。
- 复用输入识别、规范化、M 子空间报告解析、TXT 和 JSON 报告生成逻辑。Excel 版式与原版共用，WebView2 通过随包的 ExcelJS 浏览器版生成工作簿。生成时在内存中组装工作簿，大型分布导出时内存开销需要另行评估。
- 三个模块分别记忆保存位置。优先读取当前用户漫游应用数据目录中的 `boolean-function-lab/output-folders.json`，也兼容 `布尔函数安全性分析/output-folders.json`。已存在的同一份偏好会在两种界面之间共享。重置一个模块不改变其他模块。程序不自动迁移或删除原有结果文件。
- 内置页面从本地虚拟主机读取，不启动 HTTP 服务器。原生接口只接受内置页面发出的消息。界面使用 Windows 文件选择或拖放授权的路径，计算核心使用随包附带的独立程序。
- 仍使用原来的三个引擎，单输出和多输出单次调用保持 300 秒超时。M 子空间保留线程、位序、维数范围和中止选项。

## 复现构建

先按照[开发与构建](DEVELOPMENT.md)编译三个计算核心并在 app 目录安装锁定的前端依赖。在仓库根目录用 PowerShell 执行以下命令。

```powershell
cd app
pnpm dev            # 编译并启动 WebView2 开发窗口
pnpm dist:win       # 生成 WebView2 便携版
cd ..
```

需要 x64 .NET Framework 编译器、Node.js、pnpm 和 NSIS 3。脚本可使用现有 electron-builder 缓存中的 makensis。首次构建从 NuGet 获取固定版本 Microsoft.Web.WebView2 1.0.3405.78，校验包的 SHA-256，开发文件缓存在 tmp/webview-sdk。不会打包 Electron、Node.js 或完整 Chromium。直接调用 ./app/webview/build.ps1 时，仅构建解包目录可使用 `-NoPack`，已有最新 React 产物时可使用 `-SkipWeb`。构建 Electron 版仍用原流程。

## 复测方法

### Windows 桌面交互

在仓库根目录运行 `./tests/webview-desktop/run.ps1`。脚本编译到单独的 native-test 目录。交互测试代码仅编入该测试程序。运行时需要可交互的 Windows 桌面，请暂时不要使用鼠标、键盘和剪贴板。输入、输出、WebView2 配置及测试记录位于 `tmp/native-<随机标识>/`。异常时查看 desktop.json 和 checks.log。

迁移时用独立测试宿主完成了 26 项桌面交互检查。发布前另对含许可证的便携版复跑下方两轮检查。

- 真实 Windows 对话框测试包含中文及空格路径、取消后保留已选输入、双文件选择、多输出和 M 子空间选取、保存文件夹、三种格式另存为及取消。回读同一份多输出样例的 TXT、JSON 和 Excel，四项结果一致。
- 通过 Windows OLE 文件列表和鼠标移动测试三个模块的实际拖放，包含双文件互相关计算、超量文件、无效扩展名以及出错后恢复。修正了原来静默丢弃错误或截取前几份文件的问题。取消选择仍保留原输入，导入异常会清空受影响的输入并显示提示。
- 剪贴板覆盖说明页复制、Ctrl+V、WebView2 右键粘贴、多行表格、非法输入拦截、计数结果复制及恢复核对。右键测试触发真实菜单请求，由测试代码选择 WebView2 返回的粘贴命令。主程序只开放编辑类右键命令。
- 测试时原剪贴板数据仅保留在内存中，完成后按格式逐字节核对。本次恢复成功。若遇到无法保存的格式、输入焦点被抢占或外部程序改写剪贴板，应检查报错后再重试。请勿在测试途中强制结束进程。

### 便携程序与重启
在与用户数据分开的专用测试目录运行。以下步骤用相同测试目录启动两次，结果会写入该目录。测试模式会创建示例、生成报告和截取窗口，勿指定个人数据目录。

```powershell
$env:BFL_WV_TEST = Join-Path $PWD ("tmp/wv-check-" + [guid]::NewGuid())
$env:BFL_WV_EXTENDED = '1'
try {
    $exe = Join-Path $PWD 'dist/webview-preview10/BooleanFunctionLab-2.2.0-preview.10-WebView2.exe'
    foreach ($round in 1,2) {
        Start-Process -FilePath $exe -WindowStyle Hidden -Wait
        $report = Get-Content -LiteralPath (Join-Path $env:BFL_WV_TEST 'result.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        $report | Select-Object ok, checks, folders
        if (!$report.ok) { throw $report.error }
    }
} finally {
    Remove-Item Env:BFL_WV_TEST, Env:BFL_WV_EXTENDED
}
```

本次两轮各通过 27 项检查。第二次启动恢复了单输出、多输出和 M 子空间的三个测试目录。覆盖 CSV、BIN、原生大文件识别、错误输入、双函数互相关、EA、DDT/LAT 导出、计数取消与重启、说明页切换和粘贴分析。TXT、JSON、XLSX 均实际写入文件，Excel 工作簿已用 openpyxl 回读。另有 23 项共享 Node 测试和 30 项核心 Python 测试通过。

本次从筛选后的源码重新编译三个引擎。26 元样例 `n=26; x1+x26+1` 与 16 → 16 恒等映射的全部导出真值已逐项核对。大规模样例覆盖输入、基础指标和导出，未将所有指标逐一运行至各自上限。

便携版的两轮自动化测试通过指定路径替代对话框。上面的桌面交互测试使用相同的前端及引擎和单独编译的测试宿主。拖放事件来自测试程序创建的标准 Windows 文件列表，尚未手动从资源管理器拖入，也未用缺少运行时的机器验证。
