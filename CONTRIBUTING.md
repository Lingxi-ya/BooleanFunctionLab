# 参与贡献

## 提交问题

请在 [Issues](https://github.com/Lingxi-ya/BooleanFunctionLab/issues) 提供运行环境、程序版本、复现步骤、实际结果和预期结果。文件导入问题请附可公开的最小输入，注明进制、位序和期望维数。不要上传私人数据、含用户名的绝对路径、完整剪贴板或凭据。

## 提交修改

1. 在独立分支处理一个问题。涉及数学定义时注明依据、输入约定和适用范围。
2. 按[开发文档](docs/DEVELOPMENT.md)编译三个引擎并安装前端依赖，然后在项目根目录执行以下测试。
3. 涉及界面交互时，按 [WebView2 桌面测试说明](docs/WEBVIEW2.md) 在独立目录验证。测试期间请勿操作鼠标、键盘或剪贴板。
4. 发起拉取请求时说明修改内容、验证结果和未覆盖的情形。请勿提交构建目录、个人配置、报告或第三方未授权文件。

```powershell
python -m unittest discover -s tests
python -m unittest discover -s multi-output/tests
node --test tests/format-guide.test.cjs tests/formats.test.cjs tests/metrics-reports.test.cjs tests/mspace.test.cjs tests/save-excel.test.cjs
./app/webview/build.ps1 -NoPack
```

## 来源记录

保留原有贡献者和版权声明。引入第三方材料时说明原始链接、许可条件、修改范围和分发要求。
