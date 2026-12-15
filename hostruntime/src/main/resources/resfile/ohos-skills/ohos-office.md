---
name: ohos-office
description: DSHM 端侧处理 DOCX / XLSX / PPTX：创建、读取、编辑、预览与交付。
whenToUse: 需要生成或修改 Word/Excel/PPT 文档、读取表格数据、检查文档内容或交付文件时。
---

# Office 三件套（DOCX / XLSX / PPTX）

## 首选入口

统一用会话里的 `python` 工具执行文档操作，**不要**自行寻找其他解释器，也不要联网安装依赖。

- PC / 2in1：`python` 工具直达宿主 CPython（内置前缀 + 随包 py-site）。
- 平板 / 手机：宿主直连被系统拒绝（EACCES）时，桥会自动改派到 UML guest 的 `python3`；前提是已授权工作区。
- 按返回的错误串处置，不要笼统当作"Python 不可用"反复重试：
  - `Python requires a granted UML workspace`：本次会话还没授权工作区。引导用户在设置里选择并授权工作区，之后重试一次即可。
  - `Guest python3 unavailable`：guest 里没有可用的 python3，如实告知用户，本次不要重试。
  - `rc=124` 且 stderr 尾部有 `[python] timeout`：脚本超时（上限 300s）。缩小任务、分批处理后再试。
  - `workspace outside allowed roots`：目标路径在授权工作区之外，把文件放进当前工作区再执行。

## 已随包的库（无需安装）

`python-docx`（docx）、`python-pptx`（pptx）、`openpyxl`（xlsx 读写）、`XlsxWriter`（xlsx 生成）、`Pillow`、`lxml`、`pypdf`。

- PC 走 `$HOME/py-site` 预设；移动端走 UML guest 已烘焙的 site-packages。
- 缺库时保留原始报错；**不要**尝试 `pip install`（端侧不应联网装依赖）。

## 设备边界（重要）

| 能力 | PC / 2in1 | 平板 | 手机 |
|---|---|---|---|
| docx/xlsx/pptx 创建、读取、编辑 | ✅ | ✅ | ✅（guest） |
| `document_render`（渲染成图） | ✅ | ✅ | ❌ 无 WebAssembly |
| `document_recalculate`（公式重算） | ✅ | ✅ | ❌ |
| `document_convert`（旧格式 .doc/.ppt/.xls 转换） | ✅ | ✅ | ❌ |
| 系统预览 docx/pptx | 按设备能力 | 按文件探测 | 按文件探测 |
| 表格预览 xlsx/csv | 沿用桌面配置 | 内置表格 | 内置表格 |

- 手机端不要调用 `document_render / document_convert / document_recalculate`。侧栏可查看 DOCX、PPTX 的文字内容或 XLSX 表格。系统预览仅在设备支持时使用。复杂排版和旧格式请从「设备与连接」进入电脑工作区，先确认电脑可访问文件，不能假设两端路径相同或文件已同步。
- 手机端 xlsx 写公式不会算值：在结果里明确提示"公式未计算；PC/平板可重算"。

## 产出约定

1. 确认工作区授权，按需导入 docx、openpyxl 或 pptx，读取原件并定位目标段落、表格单元格或幻灯片。仅改指定内容，在工作区以独占创建方式写新副本。重新打开副本，核对目标值、工作表或幻灯片数量，确认原件未变。失败时不要交付。成功后报告路径、大小、修改摘要及未验证的版式。
2. 交付给用户时用 `publish` 复制到 Download（用户可见目录），不要直接往公共目录写。
3. 让用户从侧栏预览确认；需要定位文件时用"在文件管理器中显示"（手机/平板打开系统 Files 并选中；PC 打开系统「文件管理」）。

## 保真要点（沿用上游口径）

- Word：改文字要落到 run 级；中文字体需同时设 `run.font.name` 与 `w:eastAsia`（`rPr/rFonts`），否则部分设备回退字体。
- PPT：版式与文字溢出无法在脚本里可靠测量；重要版式建议生成后用系统预览自查（PC/平板可 `document_render` 出图检查）。
- Excel：openpyxl 写公式不写缓存值；覆盖已有工作簿会丢其他工作表/样式/图表，优先新建文件。
- 读取时说明遗漏项（页眉页脚、脚注、批注、嵌入对象、图片等）。

## 失败处理

- 保留 Python 原始 stderr；不要吞错。
- 桥约束：单并发、超时上限 300s、输出 256 KiB。大文档要分页读取、分批写入，并把超时/截断如实说明。
- 原生扩展装载失败时点名具体模块与错误，并给出替代路径（例如改用系统预览或只做文本提取）。
