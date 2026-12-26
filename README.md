# Boolean Function Lab · 布尔函数实验室

[![Windows CI](https://github.com/Lingxi-ya/BooleanFunctionLab/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Lingxi-ya/BooleanFunctionLab/actions/workflows/ci.yml) · [MIT 许可证](LICENSE) · Windows x64 · WebView2

导入真值表或代数正规型，分析单输出和多输出布尔函数，统计 M 子空间。输入和计算留在本机，结果可导出为 Excel、TXT 或 JSON。

**[下载 Windows x64 便携版](https://github.com/Lingxi-ya/BooleanFunctionLab/releases/download/v2.2.0-preview.10/BooleanFunctionLab-2.2.0-preview.10-WebView2.exe)**　[版本说明与 SHA-256](https://github.com/Lingxi-ya/BooleanFunctionLab/releases/tag/v2.2.0-preview.10)　[使用指南](docs/USER_GUIDE.md)　[输入示例](examples/README.md)

> **项目来源**　经原作者 [WEveboy](https://github.com/WEveboy) 授权，本项目在 [Boolean_Function_Analysis](https://github.com/WEveboy/Boolean_Function_Analysis) 的基础上优化并以 MIT 许可证发布。我们扩展了输入识别和计算范围，集成了 M 子空间计数、Excel 导出和保存目录记忆，并把桌面界面迁移至 WebView2。[查看贡献者与上游版本](#贡献者与致谢)

![WebView2 版单输出分析界面，左侧可切换多输出、M 子空间计数与两类说明页](docs/images/webview2.png)

## 运行环境

当前版本为 **2.2.0-preview.10**。下载约 1.43 MiB 的便携 EXE 后，双击即可启动。需要 Windows x64、.NET Framework 4.8 系列和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。程序未做代码签名，可对照发布页的 `SHA256SUMS.txt` 核对文件。

## 第一次使用

先试一个两变量函数。打开「单输出布尔函数」，选择「粘贴输入」，粘贴下面的四位真值表。

```text
0110
```

预览应显示 **2 元**。选择平衡性和代数次数，点击「开始分析」。结果应为**平衡、代数次数 1**。换成 `x1+x2` 或 `0x6` 再运行，结果应相同。

| 想做什么 | 从哪里开始 | 可以核对的结果 |
| --- | --- | --- |
| 检查多输出映射 | 在「多输出布尔函数」粘贴 `[0,2,1,3]` | 2 → 2 映射，4 个不同输出 |
| 试用 M 子空间计数 | 在「M 子空间计数」粘贴 `0000000000000000` | 1 维有 15 个，2 维有 35 个 |
| 导出结果 | 在结果区点击「导出 Excel」或「报告另存为」 | 可分别保存工作簿、纯文本或 JSON |

三个模块各自记住上次选择的输出文件夹。处理大文件时优先使用「浏览」或拖放，避免把整张真值表复制到编辑框。

## 使用范围

| 模块 | 支持范围与注意事项 |
| --- | --- |
| 单输出 | 常规指标及双函数互相关最高支持 26 元。一般函数的精确 AI 和 FAI 上限分别为 12 元和 6 元。 |
| 多输出 | 部分统计支持 26 → 26。全分量计算与完整表格导出的限制更严格，请查看「指标说明」。 |
| M 子空间 | 可导入 1–26 元函数，可指定维数范围和线程数。计数耗时受函数结构影响。 |

输入规模上限不保证每一项计算都能在给定的时间和内存内完成。建议先用小样例核对进制、位序和变量数。

## 从源码启动

请先安装 MinGW-w64 x64（GCC、G++ 和 OpenMP）、Node.js 22 或 24、pnpm 11 或 12、.NET Framework 4.8 系列和 WebView2 Runtime。确认 `gcc` 和 `g++` 可从 PowerShell 调用。首次构建会获取固定版本的 WebView2 SDK。

```powershell
git clone https://github.com/Lingxi-ya/BooleanFunctionLab.git
cd BooleanFunctionLab
./cpp/build.ps1
./multi-output/cpp/build.ps1
./mspace/build.ps1
cd app
pnpm install --frozen-lockfile
pnpm dev
```

如需便携版，请安装 NSIS 3，在 `app` 目录执行 `pnpm dist:win`。生成的 EXE 位于仓库根目录的 `dist/webview-preview10/`。共享运行时需由系统提供。更多信息见[开发与测试](docs/DEVELOPMENT.md)。

## 文档导航

| 主题 | 入口 |
| --- | --- |
| 输入格式、文件选择与导出 | [操作示例](docs/guide.md) · [完整格式](docs/INPUT_FORMATS.md) |
| 指标和边界 | [单输出](docs/SCALAR_RANGE.md) · [多输出](docs/VECTOR_RANGE.md) · [结构指标](docs/STRUCTURE_METRICS.md) |
| 构建和回归测试 | [开发指南](docs/DEVELOPMENT.md) · [WebView2 验证](docs/WEBVIEW2.md) |
| 报告问题或提交修改 | [贡献指南](CONTRIBUTING.md) |

## 贡献者与致谢

| 贡献者 | 贡献 |
| --- | --- |
| [WEveboy](https://github.com/WEveboy) | 原项目作者。开发了上游的单输出、多输出分析工具，提供了本项目优化所依托的计算引擎、桌面界面和测试基础。 |
| [Lingxi-ya](https://github.com/Lingxi-ya) | 本仓库维护者，负责后续功能规划、优化、整合与验证。 |

本项目的基线为 [WEveboy/Boolean_Function_Analysis 的 `33f61bd` 提交](https://github.com/WEveboy/Boolean_Function_Analysis/tree/33f61bd2a55b60856df5ecbfe53fbab805700504)。保留的上游文件历史可通过提交信息中的 `Upstream-commit` 链接追溯。后续版本由 Lingxi-ya 独立维护。Codex 协助代码整理、测试和文档编写。

## 许可证

本仓库采用 [MIT 许可证](LICENSE)，保留 WEveboy 和 Lingxi-ya 的版权声明。第三方组件按各自的许可条款分发。
