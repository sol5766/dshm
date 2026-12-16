---
name: ohos-document-view
description: 在 DSHM 里阅读、定位并引用文档（DOCX / XLSX / PPTX）：先用 doc_outline 看结构，再用 doc_read / doc_search 按锚点读取或搜索，需要让用户看到具体位置时调用 doc_reveal 在文档查看器中高亮。
whenToUse: 用户让你查看、总结、核对工作区里的 Word/Excel/PPT 文件内容，或回答里需要精确指向某个段落/单元格/幻灯片时。
---

# 文档阅读与定位（DOCX / XLSX / PPTX）

这四个工具由端侧宿主提供，只处理**已授权工作区**内的 `.docx` / `.xlsx` / `.pptx`，不能读 PDF（PDF 走上游预览，不在这里）。工具是只读的；修改内容仍用 `python` 工具并按 `ohos-office` 技能另存副本。

## 工具与流程

1. **先看结构**：`doc_outline({ path })`
   返回标题、表格、幻灯片或工作表的大纲项，每项带稳定**锚点**（如 `docx:p:3`、`docx:t:0:2:0`、`pptx:p:4:2:0`、`xlsx:Sheet1:B2`）。
2. **读取内容**：`doc_read({ path, page?, query?, anchor? })`
   每页 20 条，返回 `[锚点] 标签` 和正文。`query` 可按文字过滤；`anchor` 会跳到锚点所在页并标记定位（锚点可以是完整 id，也可以是表格/区域的 id 前缀）。
3. **搜索定位**：`doc_search({ path, query, page? })`
   返回命中项的锚点与片段；把命中的 id 继续传给 `doc_read({ anchor })` 看上下文。
4. **让用户看到**：`doc_reveal({ path, anchor?, quote?, note? })`
   在用户侧的 DSHM 文档查看器里打开并高亮对应锚点。回答涉及具体段落/单元格时用它，比只给文件名更有用。`quote` 放一句原文摘录，`note` 放一句简短说明。查看器约 1 秒轮询一次，若客户端不在前台，回到应用后会显示。

## 引用与措辞

- 用户可能把文档里的选区通过「引用到对话」发来，消息通常形如 `[文档引用] /path/file.docx#docx:p:12` 加一段引文；把它当作精确指针：用 `doc_read({ path, anchor: 'docx:p:12' })` 读取后再回答。
- 不要整篇粘贴正文：引用一两个关键句并配合 `doc_reveal` 指位置。
- 锚点来自工具返回，或按 `docx:p:<索引>` 这类稳定 id；不要自己编造不存在的锚点；不确定时先 `doc_outline` / `doc_search`。

## 边界（如实说明）

- `doc_read` / `doc_outline` 由宿主 Python 桥解析文档：手机/平板经 UML guest 的 python-docx/openpyxl/python-pptx，PC/2in1 走宿主 CPython；超大文档（>64 MiB 或 >12000 个可编辑项）会按错误返回，不会静默截断。
- 公式单元格（xlsx）只返回公式文本，不重算；需要计算值时请用 `python` + openpyxl 或上游 `document_recalculate`（PC/平板）。
- 定位/高亮仅在 DSHM 客户端打开文档查看器时可见；纯文本接口仍可在无界面环境使用。
- 这些工具不替代上游 `document_render` / `document_convert` / `document_recalculate`（排版渲染与格式转换仍需它们或系统预览）。
