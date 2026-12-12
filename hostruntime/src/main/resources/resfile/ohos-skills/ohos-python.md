---
name: ohos-python
description: 判断当前设备的 Python 执行能力，处理工作区脚本、数据和文档。
whenToUse: 需要运行 Python、处理文档或诊断 Python 工具失败时。
---

# Python 执行与文档处理

优先使用会话中的 `python` 工具。先用 `print(1+1)` 检查当前运行环境。Host 按设备档位选择执行路径：PC 直连宿主 CPython；手机/平板在宿主直连被拒（EACCES）时自动改派到 UML guest。按返回错误串判断处置：`Python requires a granted UML workspace` 表示还没授权工作区，引导用户授权后重试一次；`Guest python3 unavailable` 表示本次 guest Python 不可用；`workspace outside allowed roots` 表示路径在授权工作区之外；`rc=124` 且 stderr 含 `[python] timeout` 表示超时。手机或平板上的 guest 有独立的 PATH，只有 guest 已启动且 `command -v python3` 返回路径时，才可在其已挂载工作区使用该解释器。

脚本和输出使用当前会话授权的工作区。`python` 工具自行从 `$DSHM_HOME/host-ready.json` 读取 `baseUrl` 和鉴权信息。排障时可访问该地址下的 `/dshm-python/status`。正式包通常监听 3120，beta 通常监听 3121，以本次启动记录为准。执行端点 `/dshm-python/exec` 和 `/dshm-python/run-get` 需要 token，请勿在会话中打印。检查 `ok`、`rc`、`errStderr` 和实际输出文件。

## 手机文档处理

- 需要保留版式的 DOCX → PDF 时，使用会话的 `document_convert`。当前 Host 缺少 WebAssembly 时，说明该转换引擎不可用。需要查看原件时，从侧栏打开系统预览。
- 用户需要正文 TXT 且 Python 可用时，用标准库 `zipfile` 读取 DOCX 的 `word/document.xml`，用 `xml.etree.ElementTree` 按段落 `w:p` 收集文本 `w:t`，将结果以 UTF-8 写入工作区。说明提取范围，包括页眉、脚注和图片等遗漏项。
- 用户需要表格 CSV 时，可在已具备 `openpyxl` 的 Python 环境读取指定工作表，用 `csv.writer` 写出行并核对行数。CSV 只保存单表数据。
- 原生扩展装载失败时保留具体模块和错误。**宿主** Python（PC 直连）加载 `pptx`、`PIL` 曾有崩溃记录，不要在宿主上用它探测环境；手机 / 平板的 UML guest 已内置这些包（见 `ohos-office` 技能），可直接使用。手机端没有可用的 `document_render` / `document_convert` / `document_recalculate`，Office 处理方式见 `ohos-office`。

`run_code` 不是 Python 解释器。`standard` 预设只接受有限十进制算术表达式（如 `inspect(6 * 7)`）或 `return "ok"` 这样的 JSON 字符串返回语句，不能调用工具或读写文件。需要用 TypeScript 编排工具时选择 `ptc`，确认当前会话列出了 `run_code`。PTC 运行上下文没有 Node API，但不提供文件系统封闭；文件操作只能通过当前会话绑定的工具进行，仍受各工具自身的权限策略约束。
