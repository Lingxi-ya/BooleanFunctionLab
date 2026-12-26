# 开发与构建

默认开发和打包使用 [Windows WebView2 宿主](WEBVIEW2.md)，源文件在 `app/webview/`。构建前准备 x64 .NET Framework 编译器和 WebView2 Runtime，打包还需要 NSIS 3。

项目由 WebView2／React 桌面界面、单输出 C++ 引擎、多输出 C++ 引擎和 M 子空间 C 引擎组成。源码分别位于 `app/`、`cpp/`、`multi-output/cpp/` 和 `mspace/`。M 子空间引擎位于独立子进程，计数由十进制字符串传回。测试位于 `tests/` 和 `multi-output/tests/`。

## 环境

- Windows x64，两个 C++ 引擎优先使用 MinGW-w64 x64 的 G++。未安装 G++ 时尝试 Visual Studio 2022 C++ 工具集。
- M 子空间引擎需要 MinGW-w64 x64 GCC 和 OpenMP，确保 gcc 在 PATH 中。预览版在 GCC 15.2 下构建。
- Node.js 22 或 24、pnpm 11 或 12、Python 3.12 或 3.13。Python 测试仅使用标准库。

## 编译与测试

在仓库根目录运行：

```powershell
./cpp/build.ps1
./multi-output/cpp/build.ps1
./mspace/build.ps1
node --test tests/mspace.test.cjs
python -m unittest discover -s tests -v
python -m unittest discover -s multi-output/tests -v
```

在仓库根目录执行 `node --test tests/save-excel.test.cjs tests/metrics-reports.test.cjs` 验证用户目录设置和报告导出。先在 app 目录安装锁文件中的依赖。ExcelJS 仅在导出工作簿时加载。文件夹配置在当前用户的漫游应用数据目录下，与原 Electron 配置兼容，文件名为 `output-folders.json`。自动化测试使用独立的临时配置。

测试前先编译对应引擎。单输出大规模测试单独执行，按顺序运行 `python tests/check_scalar_range.py 24`、`python tests/check_scalar_range.py 25`、`python tests/check_scalar_range.py 26`。测试会建立较大的临时真值表，成功返回 PASS，脚本退出时清理临时目录。运行 `python tests/profile_local.py` 可复测两套 C++ 核心的本机耗时。见[评估报告](CAPACITY.md)。M 子空间命令行默认沿用 v3.3 的十六进制位序，添加 `--hex-msb` 切换至实验室位序。桌面端默认传入该选项。

进入 `app/` 安装依赖并构建页面：

```powershell
cd app
pnpm install --frozen-lockfile
pnpm run build:web
```

编译好三个引擎后，在 `app/` 运行 `pnpm dev` 编译并启动 WebView2 开发窗口。运行 `pnpm dist:win` 生成 Windows x64 便携版，产物位于仓库根目录的 `dist/webview-<版本标签>/`。独立的桌面交互测试从仓库根目录运行 `./tests/webview-desktop/run.ps1`，使用前阅读[桌面测试说明](WEBVIEW2.md#复测方法)。

Electron 兼容入口为 `pnpm dev:electron` 和 `pnpm dist:electron`。仅在使用兼容入口时需要检查 `app/node_modules/electron/dist/electron.exe`。

## 多输出边界测试

在仓库根目录运行 `python multi-output/tests/check_vector_range.py --stage 16`。完整边界测试用 `--stage all`，按 16、17、18、22、26 依次执行。26→26 的导出和重读会在临时目录写出两份约 512 MiB 的文件，另有其他测试数据，请预留至少 1.5 GiB 空间。结果说明见[多输出验证记录](VECTOR_RANGE.md)。

## 引擎命令行示例

从仓库根目录运行单输出范例：

```powershell
./cpp/build/bf-core.exe --input examples/single-output/quadratic_4var_anf.txt --kind auto --radix auto --metrics balance,degree,nonlinearity
```

运行多输出 PRESENT 4×4 真值表范例：

```powershell
./multi-output/cpp/build/vbf-core.exe --input examples/multi-output/PRESENT_4x4_truth_hex.txt --n 4 --m 4 --radix hex --metrics balance,nonlinearity,diff_uniformity,linearity
```

用户可在界面中选择输出目录；命令行参数与完整格式见根目录及 `multi-output/` 中的源代码和说明。

## 源码与发布

源码以 Git 提交为准。发布便携版前请在干净目录中构建、运行测试，并核对版本、依赖许可和分发范围。不要提交生成的报告、用户配置和二进制构建目录。
