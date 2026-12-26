# TXT 导入范例

本文件夹中的 `.txt` 可直接导入项目根目录的统一桌面程序。打开程序后，先在左侧选择「单输出布尔函数」或「多输出布尔函数」，再按下表选择对应文件和设置。TXT 文件只放输入数据；**不要把本说明文字复制进 TXT**。

[输入格式与操作示例](../docs/INPUT_FORMATS.md) · [使用指南](../docs/USER_GUIDE.md)

## 本地预览版扩展范例

在「M 子空间计数」中打开 [14 元二进制](mspace/f14.txt)、[分组二进制](mspace/f14_spaced.txt) 或 [v3.3 十六进制](mspace/f14_hex.txt)。最后一个使用「原 v3.3」位序。默认维数下三者应得到 16383、2667、11811、11811、2667、127、1。

| 文件 | 模块与设置 | 可核对的结果 |
| --- | --- | --- |
| [26 元仿射函数](extended/structure_26.txt) | 单输出，自动识别 | 非线性度为 0，GAC 平方和为 302231454903657293676544 |
| [26 元二次函数](extended/quadratic_26.txt) | 单输出，自动识别，PC 阶数可填 26 | Bent、SAC 和 PC(26) 均满足，非线性度为 33550336 |
| [24 元 ANF](extended/structure_24.txt) | 单输出，导入后填 n=24 | 3 个单项式，实质变量为 x1 和 x24 |
| [17→17 恒等映射](extended/identity_17x17.txt) | 多输出，n=m=17，自动识别 | 不动点数 131072，非线性度 0，最小次数 1 |
| [18→16 坐标抵消](extended/coordinates_18x16.txt) | 多输出，n=18、m=16，自动识别 | 逐坐标均为 2 次，最小分量次数 1，各输出出现 4 次 |
| [16→16 恒等映射](extended/identity_16x16.txt) | 多输出，n=m=16，自动识别 | 有 65536 个不动点，全部坐标次数为 1 |
| [2→2 坐标平衡反例](extended/coordinate_balance_2x2.txt) | 多输出，n=m=2，十六进制 | 两个坐标均平衡，向量函数不平衡 |

## 单输出布尔函数

`single-output/` 中的三个文件表示同一个 4 元布尔函数：

`f(x1,x2,x3,x4) = x1·x2 ⊕ x3 ⊕ 1`，其中 `x1` 为最高位。真值表按 `0000`、`0001`、…、`1111` 排列。

| 文件 | 界面输入格式 | 内容含义 |
| --- | --- | --- |
| `single-output/quadratic_4var_truth_binary.txt` | 自动识别，或二进制真值表 | `0b` 后是 16 位输出，顺序对应 16 个输入 |
| `single-output/quadratic_4var_truth_hex.txt` | 自动识别，或十六进制真值表 | `0x` 后是 4 位十六进制，逐位展开后同样是 16 位输出 |
| `single-output/quadratic_4var_anf.txt` | 自动识别，或 ANF | `n=4;` 声明变量数，`+` 表示异或，`*` 表示乘积 |

三个文件应得到相同的 `Truth_table.txt`（`1100110011000011`）和相同的规范化 `ANF.txt`。直接选「单函数分析」即可；输入格式保持「自动识别」最方便。分析结果会保存到输入文件旁的 `bf_output`，也可以在界面另选目录。

## 多输出布尔函数

`multi-output/` 中的五个文件都表示同一个 PRESENT 4×4 S 盒。界面设置 **输入位数 `n=4`、输出位数 `m=4`**，输入类型选「自动识别」即可；`x1` 和 `f1` 均为最高位。

| 文件 | 进制 | 「转置真值表」 |
| --- | --- | --- |
| `multi-output/PRESENT_4x4_truth_hex.txt` | 十六进制 | 不勾选 |
| `multi-output/PRESENT_4x4_truth_binary.txt` | 二进制 | 不勾选 |
| `multi-output/PRESENT_4x4_transposed_hex.txt` | 十六进制 | 勾选 |
| `multi-output/PRESENT_4x4_transposed_binary.txt` | 二进制 | 勾选 |
| `multi-output/PRESENT_4x4_ANF.txt` | ANF，无需选择进制 | 不勾选 |

普通真值表按 `x=0,1,…,15` 给出 16 个输出词；转置真值表每行是一个坐标函数，依次为 `f1` 至 `f4`，每行按相同输入顺序写出 16 个输出位。ANF 文件首行写 `n=4; m=4`，之后每行写一个坐标函数 `f1 = ...` 至 `f4 = ...`；`+` 是异或，`*` 是变量乘积。五个文件的分析结果应一致。结果默认保存到输入文件旁的 `vbf_output`，也可以另选目录。

[多输出说明](../multi-output/README.md) · [单输出说明](../docs/USER_GUIDE.md)
