# ArkUI 工作台对齐与插件兼容剩余清单

审计基线为 `codex/arkts-ui` 的 `03303c5f`（R194），核心为 `0.3.0-rc.4+dshm.41`。范围包括原生工作台逐屏对照、沉浸材质、键鼠状态、未经修改的第三方插件、冗余与性能。R195 只复核并整理证据；R196–R204 已完成项见下方「本轮已完成项」。

## 读表口径

| 标记 | 含义 |
| --- | --- |
| **实差** | 当前源码、运行时行为或可重现的样本显示差异。 |
| **回退** | 原版能力仍可由 WebUI 或 ArkWeb 承载，原生接管还有缺口。 |
| **待验** | 已有实现、静态门禁、合成回放或部分真机记录，需要匹配范围的端到端证据才能确认。 |
| **跳过** | 此阶段按用户要求暂缓的验收。 |
| **平台边界** | 产品分档、安全策略或部署限制，不计入待补像素差异。 |

`node tools/check-webui-slot-contract.mjs` 在基线上对账通过。契约有 **151 个槽位和 23 个工厂**，其中 **172 项有原生侧接线或由原生管理的承载入口**，**2 项明确使用原版回退**。这组数字度量接线，包含原生管理的 WebView；原包端到端、真机交互和逐屏像素需要独立验收。证据见 [槽位契约](../tools/lib/webui-slot-contract.json)、[运行时验收口径](slot-runtime-acceptance.md)和[工作台交接](HANDOFF-20261219-main-merge.md)。

## 本轮已完成项（R196–R204）

以下项目均已**完成源码实现与离线门禁/隔离回放**；“真机验收”列单独记录平板 `7ZU0226403000317` 上的冒烟或正例，二者不互相替代。

| 编号 | 项目 | 离线实现 | 真机验收 | 结论 |
| --- | --- | --- | --- | --- |
| R196 | 添加菜单第三方关闭请求与限高滚动（P0.1/P0.2） | **已完成**：`plugins.add.actions` 关闭请求经快照 epoch 单次消费并回焦；弹层限高、贡献列表内部滚动、焦点跟随；`check-plugin-add-menu-r196` 10/10 回放、自检 4 变异全红。R202 真机修复：限定插件管理器面板内的添加菜单触发器、`optional` 槽位单树避免重建重载、见到菜单 DOM 即置 `menuSeenOpen` 防止关闭后被误当首帧重开 | **真机正例通过（R202）**：平板 `7ZU0226403000317` 安装更新探针与核心 `d56c05f4…` 构建后，添加菜单渲染 16 项贡献；点「关闭请求」后原生 Popup 收起、同挂载轮快照 `close=1`，uitest `desktopPluginAddMore` 为 `focused=true`；长列表触摸滚动可到 `R202 贡献 16`，点击最后一项收到 pointerdown/focus/click，原生两行固定不动，Esc 关闭正常。证据：`dist/acceptance/20261221-r202-device/`（`layout-menuSeenOpen-after-close.json`、`qa-r202-p01-after-close.png`、`qa-r202-p02-scrolled.png`、`layout-r202-p02-scrolled.json`） | 已完成（离线 + 真机正例） |
| R197 | 右坞独立插件提交隔离与畸形暂存拒发（P1.1 守卫） | **已完成**：一次性令牌、迟到回执同判据、主栏/右坞草稿与附件隔离、畸形附件/引用拒发；`check-dock-plugin-submit` 回放与 5 变异自检通过 | 冒烟完成；设备无兼容插件，**真机正例待补** | 已完成（离线实现）；真机冒烟通过 |
| R198 | 镜像 outline 按钮描边与各状态 | **已完成**：新增 `visual.tone='outline'`，透明填充、label-primary 文字、hairline l3 内嵌描边，hover/disabled 语义对齐；wire/tree/patch 三路校验与 compat 门禁通过 | **真机渲染正例通过（R204）**：安装并启用 `@local/r203-r198-outline-probe` 后，设置分区「R198 Outline 探针」以真实 DOM stock outline Button 进入原生镜像；布局实测 `desktopSettingsSurfaceRoot > [Button] > [Text] Idle Outline / Disabled Outline` 两枚原生节点，裁切图可见 idle 透明底 + label-primary 文字、disabled 透明度 0.4 灰化（`r198-outline-device-summary.md`、`r198-outline-idle.png`、`r198-outline-idle-crop.png`、`r198-outline-layout.json`）；触屏无 hover，hover 保持 PC/鼠标项 | 已完成（离线 + 真机渲染正例；hover 留 PC/鼠标） |
| R199 | 运行状态扫光与侧栏常驻行契约 | **已完成**：原生扫光参数与生命周期落地并修正 sweep 采样；`check-chat-r16` 31 变异、`check-sidebar-session-row-contract` 契约门禁通过 | 冒烟完成；未创建/改动会话，**扫光观感与帧率正例待补** | 已完成（离线实现）；真机冒烟通过 |
| R200 | 侧栏常驻会话行 leading/trailing 原生承载（P1.2） | **已完成**：`SidebarSessionDot` 承载 leading（16×20，archived/blank 不渲染，状态点让位）；行体 trailing（20×32，位于相对时间后、置顶前，blank 不渲染、archived 保留）；逐行落点按 `sessionId/slotId/widthVp` 泛化并复用既有适配器；C1–C5 契约、9 变异、a11y 24 变异与 native-surface 门禁全通过。R203 修复隐藏 stock 侧栏折叠分组导致目标会话行不在 DOM 的 `sidebar-slot-row-missing`：`sidebarSlot` 增加 `expandedGroups`，找不到目标行时点击展开 `[data-row-key^="workspace:"][aria-expanded="false"]`，每分组一次 | **真机正例通过（R203）**：核心重打并平板覆盖安装后 `hilog` `sidebar slot state=ready err= h=17`；布局实测 `desktopSessionRowLeadingSlot-synthetic-r173-…` bounds `[219,1239,249,1277]` 含 `●`，`未命名` `[261,1239,555,1277]`，`desktopSessionRowTrailingSlot-…` bounds `[619,1228,657,1289]` 含 `○`。证据：`dist/acceptance/20261221-r202-device/`（`qa-r203-r200-sidebar-positive.png`、`layout-r203-r200-sidebar-positive.json`、`r203-device-round-summary.md`） | 已完成（离线实现 + 真机正例） |
| R201 | 右坞独立插件提交附件/引用协议扩展（P1.1 完整收口） | **已完成**：`submitInputRightAction(snapshot, text, payloadJson?)` 向后兼容扩展，`InputRightSubmitPayload` 含附件/引用；表面层长度/条数/字段校验、一次性令牌先作废再回调；右坞合并发送包、按 receiptId 与引用元组去重、成功只清本坞冻结前草稿与本次附件、失败保留；主栏/其他会话隔离；`check-dock-plugin-submit` 回放与 5 变异、`check-bridge-methodlist` 19 变异、`check-native-plugin-surface` 自检通过；核心重打 `bf535243dcf4c29e744f0516474f53faa36ebdae3c668c06215b0940f553d00c` | **真机部分正例（R203）**：探针经会话行上下文菜单「在右侧打开」进入右坞，实测 `capture ok`→`submit accepted`；两参兼容提交 `abcd` 后右坞气泡出现 `abcd` 且草稿清空（`r203-r201-dock-submit-plain.png`、`_layout-r201-after-submit2.json`、`r203-device-round-summary.md`）；带合成附件载荷受理后宿主发送失败、草稿保留（失败保留臂）；空草稿带引用被 `submit refused`。发现真实缺口：`snapshot.ready` 仅数 overlay 根控件、排除左右侧槽，纯右槽插件永不 ready；**R204 已修复**（`dshmOverlayReadiness`：根控件或任一侧槽 `width>0` 即 ready；5 条自检断言），新核心 `5b06ad59…` 真机纯右槽探针（无 overlay anchor）显示 `rightVis:"visible"`；用真实附件 `r201-attach-probe.txt` + 引用载荷（`reference-only`）+ 中文 `中文草稿测试` 提交成功，回执 `ok:true,reason:"submitted"`、hilog `capture ok`→`submit accepted`、气泡含中文与 `[file]`（`r204-device-round-summary.md`、`r204-refonly-submit-after.png`）。两会话隔离、IME 预编辑拒发、实体键盘与回执撤销仍待 P1.1 矩阵补 | 已完成（离线实现 + 纯右槽可见 + 右坞附件/引用载荷与中文提交正例） |
| R204 | 纯右槽 ready 判定缺口修复与右坞附件/引用提交正例 | **已完成**：`dshmOverlayReadiness(controls,right,left)` 任一浮层根控件或侧槽 `width>0` 即 ready，否则 `input-overlay-empty`；`snapshot()` 先取左右侧槽快照；自检新增 5 条纯右/纯左/根/空/畸形宽度断言，`check-resfile-core-zip`、`assert-resfile-sync`、`check-core-openharmony-patches --self-test`、`check-native-plugin-surface --self-test` 通过；核心重打 `5b06ad59…` | **真机正例通过（R204）**：仅注册 `conversation.input.right` 的探针在新核心平板重启后 `rightVis:"visible"`（`anchorRight` 286×28，无 overlay anchor）；右坞单 chat 会话选「仅引用载荷：0 附件 + 1 引用」、添加真实 `r201-attach-probe.txt`、输入中文 `中文草稿测试` 后提交成功：探针回执 `ok:true, reason:"submitted"`、hilog `capture ok`→`submit accepted`、气泡含中文与 `[file]`。证据：`dist/acceptance/20261221-r202-device/r204-device-round-summary.md`、`r204-pure-right-slot-after-restart.png`、`r204-refonly-attached.png`、`r204-refonly-submit-after.png` | 已完成（离线 + 真机正例） |

### R205 真机矩阵补记（2026-12-22，QA 包 `com.dshm.dshmstartupqa`）

使用已安装的 `@local/r205-r201-probe` 在平板 `7ZU0226403000317` 执行，验收后已通过插件详情页「卸载」并重启 QA 核验：已安装列表与右坞均不再出现探针/面板（`dist/qa-plugin-list-after-remove.json`、`dist/qa-probe-gone.json`），未卸载 QA 应用、未清数据，既有 `@local/dsh-deveco-code`、`dsh-hooks` 保留。

- **S1 两会话隔离（部分通过）**：右坞会话 A `session-5ce32591-ae63-4731-876a-c374d87227d1` 与主栏合成会话 B `synthetic-r173-28969590fbe1439b9c6882adea49061a` 分别捕获，记录中 `captureSession` 均等于各自 `observedSession`，A 草稿在 B 捕获后保留；切换 guide 标签再回 A，A 草稿仍保留。证据：`dist/qa-s1-a-draft.png`、`dist/qa-s1-b-draft.png`、`dist/qa-s1-main-capture.json`、`dist/qa-back-a.json`、`dist/qa-s5-reopen.json`。缺口：B 为合成会话且主栏草稿输入未能可靠落字，B 侧独立草稿/附件全状态断言未取证。
- **S2 中文 IME 预编辑拒发（阻塞）**：`uitest`/`devecocli ui text` 只注入已提交文本，无法造出真实中文输入法 `getPreviewText()` 非空/组字态；本轮未取得合法预编辑拒发正例，需真实中文 IME 人工臂补测。
- **S3 实体键盘（部分通过）**：向焦点输入注入 Tab×3、Escape、DPAD 四向键后草稿仍为 `S1右坞会话A草稿-20261222`、无 `[dshm-input-right] submit accepted`、无菜单误触；普通 Enter 按既有发送路径提交并清空草稿，未绕过普通输入法守卫（无真实预编辑态可判）。证据：`dist/qa-s3-before.json`、`dist/qa-s3-after.json`、`dist/qa-s3-enter.json`。
- **S4 旧目标/过期快照撤销（部分通过）**：对已消费的一次性令牌点「重放过期快照」，记录 `source:"replay", ok:false, reason:"replay-rejected"`，未产生 `submit accepted`；证据：`dist/qa-s4-replay2.json`。缺口：未完成 A 捕获→切到独立右坞会话 B→重放/延迟提交的跨会话臂。
- **S5 带附件/引用载荷提交与清场（部分通过）**：`valid` 模式下捕获并提交，探针记录 `ok:true, reason:"submitted"`、`payloadLen:171`，hilog `capture ok`→`submit accepted` 并发出 `/api/session/prompt` RPC；随后宿主连接拒绝、发送未确认，按失败保留语义草稿保留（与既有 R204 成功正例不矛盾：当前 QA 会话无模型凭据且 Host 随后连接失败）。修复 `DesktopDockChatPane.submitInputRight` 成功清场在发送后 actions 重建时跳过的问题：清场改用当前 `this.actions` 且补离线回归（`check-dock-plugin-submit` 在发送完成时替换 actions 对象，主跑通过、5 变异自检全红），但成功清场真机正例仍待有可用 Host/凭据的隔离会话复测。证据：`dist/qa-s5-post2.json`、`dist/qa-s5-logs.txt`。

### R205 离线推进与 P1.2 口径补记（2026-12-22）

- **P1.1 剩余项离线核对**：`dist/subagents/p11-commandui-report.md`。第三方 `commandUi` 标题/别名/图标/禁用态已在 `DesktopCommands.ets:29-38`、`DesktopConversationPane.ets:3717-3796`、`DesktopCommandPalette.ets:373-383` 贯通；两条回退入口（`ConversationPane.ets:3838-3844,4842-4855`、`DesktopWorkspace.ets:15667-15671`）；长列表/窄窗/实体键盘/IME 路径在 `DesktopPluginAddMenu.ets:204-249`、`ConversationPane.ets:5079-5095,5326-5368`、`DesktopDockChatPane.ets:858-866`；多插件启停/卸载刷新在 `DesktopWorkspace.ets:4036-4057`、`DesktopPluginsPane.ets:1506-1513,3240-3370`、`DesktopNativePluginSurface.ets:3988-4007`。离线门禁 `check-plus-menu-command-merge-r202`、`check-fallback-slots`、`check-plugin-add-menu-r196`、`check-dock-plugin-submit`、`check-command-catalog-invalidation`、`check-plugin-toggle`、`check-plugin-manager-slot`、`check-webui-slot-contract`、`check-bridge-methodlist`、`check-bridge-contract`、`check-plugin-controls-r17`、`check-tools-syntax`、`check-arkts-entry` 均过；夹具补 `pluginCommandInlineAction: ''`（`tools/lib/qa-plugin-shell-ownership.mjs`）。真机渲染/路由/键盘 IME/多插件并发现仍未验收，不标完成。
- **P1.2 截图口径已解决**：最大化 QA 窗口后 layout 根 bounds=`0,0,3120,2080`，与 `ui screenshot` 帧尺寸一致，app-only 无需原点裁切。新帧及 layout 在 `dist/acceptance/20261222-p1-2-native/`（深/浅设置模态、插件列表、宿主 ArkUI 设置壳页）。上游 1.2.1 / core `dshm.47` 的 `SettingsRoot.tsx` 为居中模态 dialog（非独立页），原旧 fixture `g3-settings-general` 仅正文样本，壳层口径滞后，不能据此判原生设置模态错。配对脚本 `tools/parity-paired/compare-pairs.py`（self-test 过）；旧帧 17 对 + 最大化 4 对（3 ok + 1 blocked）产物在 `dist/acceptance/20261222-p1-2-compare/`，报告 `dist/subagents/p12-compare-report.md`。仅完成 G3 两个面首轮口径与对照，其余组与同状态逐屏补拍未完成。
- **R199 扫光**：`DesktopChatRunningStatus.ets` 原生 Animator + ShaderStyle 参数与上游一致（48 步/32 步/1500ms/300ms/105deg），离线 60Hz 轨迹 90 帧/33 可见态/静态段 32.2%（`dist/subagents/evidence/r199-sweep-trace.json`），降级/停表分支齐全；真机观感、掉帧与减弱动效仍待帧采样，本轮无真机正例。
- **P2 全链路离线审计**：`dist/subagents/p2-matrix-report.md`、`p2-matrix.json`、`p2-evidence.json`、`p2-evidence-selftest.json`。56 项主跑 46 绿/10 红（红门：Windows 符号链接 EPERM、Windows 宿主 `mkdtemp` 路径、缺 `unzip` 历史门禁、打包面板 dshm.41→.47 常量过期、compat 直摸桥、云同步测试期望过期、旧核心路径、工具链根断言、缺交接文档、漏挂弹窗材质）；23 项自检全绿。离线只证明接线/合成/真实 DOM，真机安装-注册-呈现-动作-读回-启停-升级-卸载-冷启-多窗恢复全链路未闭环。
- **两处原版回退**：`check-fallback-slots.mjs` 合成 18 项通过；`directory.browser.web` 仍缺真实 browse 授权上下文/三入口 owner 回填/端到端生命周期，`app-cast.overlay` 仍缺真实帧源与接收器/原生视频层宿主/真机几何与断连重连。可合成分支已验，阻塞证据见报告；不标完成。
- **时间线入口**：`check-timeline-web-entry.mjs` 自检 5 变异通过；`desktopTimelineOpenWeb` 仍是有意保留的原生 WebUI 逃生按钮（无上游对应、无桥动作），保持登记不擅自移除或对齐。
- **P3 新真机基线（QA 探针卸载后、最大化前）**：`dist/acceptance/20261222-r205-clean/perf/`：steady 31 样本 CPU 均值 `29.1%`/峰值 `67.6%`、RSS 均值 `738304 kB`/峰值 `740872 kB`（仍高于 8% 阈值判红）；scroll 峰值 `60.3%`（阈值 25% 判红）。较 R205 有探针时下降但仍需 hot path 真机 trace；离线新增定时器范围审计 `dist/subagents/evidence/p3-timer-scope-audit.json`（工作区壳 0 interval，桌面 18 个均有 clearInterval），未改 ArkTS 行为。

## 执行顺序与优先级

当前目标已恢复，按下表推进。同一批先做离线复现和回归，再在单个 QA 构建上集中完成相关真机项。优先处理有明确复现、会中断交互的差异，其次处理画面差异和验收缺口；需要专用环境的两处回退并行准备前置条件。

| 顺序 | 执行项 | 验收与依赖 |
| --- | --- | --- |
| **P0.1 下一轮先修** | **添加菜单的第三方关闭请求和回焦**。让原版 `plugins.add.actions` 的明确关闭请求到达同一轮原生外层菜单；区分首帧、空槽、重绘、真正关闭和过期挂载。**已完成（R196 离线实现与回放；R202 真机正例通过：点击「关闭请求」后原生菜单收起、`closeRequested` 只消费一次、触发器 `focused=true`）。** | 先以原包回放验证关闭只消费一次，旧挂载、空槽及失败都不会误关新菜单。**必须真机**验证贡献项请求关闭后，原生菜单收起且焦点回到原触发器。 |
| **P0.2 下一轮紧接修** | **添加菜单的限高和内部滚动**。按当前窗口可用高度限制长贡献列表，保留已对齐的宽度、圆角与沉浸材质。同步处理新滚动层中的焦点跟随。**已完成（R196 离线实现；R202 真机正例通过：16 项长列表在限高内触摸滚动到第 16 项并可点击，两条固定原生行不随滚动移出，Esc 可收起；鼠标滚轮注入未在本轮证实，见证据目录）。** | 用同一组长内容对照原版、普通窗和窄窗，检查触发锚点、首尾条目、Tab/方向键及 Esc。**必须真机**验证触摸和鼠标滚动、最后一项可点、收起正常。与 P0.1 同包验收。 |
| **P1.1 交互闭环** | 右坞独立插件提交的附件/引用限制已离线落地（R201，真机纯右槽/附件/引用/中文提交正例见 R204）；加号一级菜单与客户端插件命令的合并规则已收口到 `DesktopCommands` 的分组/顺序 helper，由 `tools/check-plus-menu-command-merge-r202.mjs` 守静态契约：Host 目录行在前、贡献行在后，Add/Commands 分组与固定顺序，名称/别名/图标/选中态/动作对齐原版，两个原版回退入口保留。**R203 审计（已合并）**：原生加号命令表只合并 Host 目录行 + 内置 `file`/`model`，第三方 `commandUi` 贡献仍走独立命令/输入触发菜单表面；不内联（不改变 R202 既定边界，需用户明确授权）。 | 先用隔离 Host 复现主栏与右坞的相同草稿、动作和回执。**必须真机**覆盖两会话、实体键盘/中文 IME、确认/取消、旧目标撤销与焦点恢复；涉及发送时使用经授权的隔离样本。第三方 commandUi 内联待授权。**R205 已实现并获真机正例（2026-12-21）**：边界已获用户明确授权解除，`DesktopCommands` 合并 `DesktopCommandContribution`，`DesktopConversationPane` 隐藏读取既有命令菜单快照并把贡献行收尾 Commands 区，`DesktopCommandPalette` 禁用行不可点选；点选经 `onOpenPluginCommandMenu` 回调把 `rowId` 交 `DesktopWorkspace`，由 command-menu 浮层既有 `inlineMenuAction` → `choose/select` 通道触发原版 `pick(source,index)`，就绪态落定后补发一次 attempt；未新增桥方法、未合成 submit/text，两条原版回退入口保留。平板 `7ZU0226403000317` QA 包实测（`@local/r205-plusmenu-probe`）：加号菜单实测顺序 Add（文件/目标/计划/反馈）→ Commands（压缩/权限/模型/下载日志）→ 贡献 `探针命令甲`（r205-alpha）/ `探针选项乙`（r205-pick）→ `原版插件命令`；点 popupSelect 贡献弹出原版选项 `探针选项甲/第一项`、`探针选项乙/第二项 ✓` 与 `关闭`，点选项后浮层关闭；点 action 贡献后浮层自动收尾。证据 `dist/acceptance/20261221-r202-device/r205-plusmenu-open.png`、`r205-plusmenu-pick-options.png`；`check-plus-menu-command-merge-r202.mjs --self-test` 15 变异全红。剩余真机待补：标题/别名/图标/禁用态、两条回退入口逐项、长列表/窄窗/实体键盘/IME、多插件启停卸载刷新。 |
| **P1.2 已确认的视觉实差** | 先补镜像 outline 按钮的描边及各状态，再处理侧栏常驻插件行和运行状态扫光。之后按「加号/斜杠及子菜单 → 文件/页签/右坞 → 设置/插件管理 → 其余壳层和内容」逐组做同屏对照。 | 先用原包 DOM 和同状态截图建立对照，保持各控件自己的 hover、pressed、focused、selected、disabled 与材质。**必须真机**复核原生合成、悬停命中、触屏无 hover、窄窗和动画帧率。 |
| **P2 原包与 Host 闭环** | 扩展已知样本矩阵。先测输入、右坞和设置三个高频面，再测多插件并存、启停/升级/卸载、冷启和多窗恢复。 | 安装、注册、呈现、动作与 Host 读回分项记录，使用隔离配置和原包。**必须真机**验证 ArkWeb 承载、实际交互、写回复位及生命周期。 |
| **P3 性能和冗余收口** | 以冷启、长历史滚动、切会话和插件面挂载/卸载为基线，按测量结果清理重复扫描、重建和订阅。**部分完成（R204）：** 修复 `measure-device-perf.mjs` 多 hdc 目标 pid 取不到与 `/proc/<pid>/stat` utime/stime 字段偏移两处实差，取得 QA 平板首份真机剖面（`dist/acceptance/20261221-r202-device/perf-r204/`）：稳态 RSS 约 751–821 MB、CPU 均值 52.5–60.5%（含 3 个 QA 探针，高于初始 8% 阈值，待关闭探针/真实客户端对照与滚动/切会话采集）；离线 `check-p3-performance-redundancy` 主跑 + 12 变异自检通过。**R205 真机剖面（QA 包，探针卸载后，增强采集器）**：cold-start `readyDelayMs=778`（增量日志就绪口径，`pidDelayMs=418`），仍标注 `firstFrameMeasurement=not-measured-directly`；conversation 稳态 CPU 均值 `34.3%`（阈值 8% 判红）；scroll 阶段 11 样本 CPU 均值 `31.6%`/峰值 `43.9%`（阈值 25% 判红）、RSS 均值 `857197 kB`/峰值 `866116 kB`、实际 `swipes=3`；session-switch 2 iterations 行槽挂载 0、RSS 增长 `0.7%`、mount-growth 0 均过。发现并修复 CPU 百分比按固定 `intervalMs` 归一导致滚动期虚高的问题，改为按两次 `/proc` 实际时间差 `curr.at-prev.at`，自检新增 2 条断言通过（commit `eb386c80`）；采集结果在 `dist/acceptance/20261221-r202-device/perf-r205/`。 | 离线回归核对计数；**必须真机**对照首帧、帧率、CPU、内存及保活后的回收，同设备、同数据复测。 |
| **并行准备，两处原版回退** | 先补下列目录工厂和投屏层各自的前置条件，再排接入和端到端验收。 | 原版回退保持可用。合成回放记录结构和拒绝分支；达到下表前置条件后，必须取得真实交互或真实帧的正例。 |

### 必须真机验收的项目

| 验收组 | 最小可用真机证据 |
| --- | --- |
| 添加菜单、加号与子菜单 | 用受支持的原包或明确标注的合成贡献实际操作。核对关闭、回焦、长列表滚动、边缘定位、禁用项和点击命中。先覆盖 tablet 的普通宽度，再加可用的窄窗；事件回放与编译结果作为辅助证据。 |
| 主栏、右坞、草稿与输入 | 两个可区分的会话，验证切换前后动作归属、真实键盘和中文 IME、附件/引用、撤销或实际回执及回焦；记录用户数据复位结果。 |
| 视觉与模态 | 同主题、字号、缩放、内容和交互状态的成对截图；使用实际指针复核 hover，使用实际触摸复核无 hover 路径，使用键盘与读屏复核焦点和状态播报。涉及材质时记录原生合成结果。 |
| 窗口与设备档 | 普通平板、支持的 PC／2in1 和手机分别验证适用壳层。多窗、分屏/窄窗、浮窗及恢复时核对几何、焦点和 Host 归属。 |
| 原包、真实资源与性能 | 至少一次真实原包的加载、操作、Host 读回与关闭/重开。目录和投屏按下表的专门条件验收；性能用目标设备上的受控场景实测。 |

R194 已有平板添加菜单开合和返回的冒烟记录。R196–R201 已补平板开合、点空白关闭、重开、安装对话框与三端构建冒烟；通过应用模块私有 `plugin-imports` 目录可完成合成探针安装并启用。**R202 已打通真机贡献正例**：修复添加菜单触发器限定、`optional` 槽位单树与 `menuSeenOpen` 锁存后，16 项贡献真实显示在原生 Popup 内；点「关闭请求」收起并回焦触发器，长列表触摸滚动到第 16 项且可点击，Esc 可收起（证据见 `dist/acceptance/20261221-r202-device/`）。右坞附件/引用与纯右槽可见性已在 R203–R204 取得真机正例（探针仅注册右槽即可显示，真实附件 `r201-attach-probe.txt` + 引用载荷 + 中文提交成功，证据 `dist/acceptance/20261221-r202-device/r204-device-round-summary.md`）；R200 常驻侧栏行也在 R203 取得正例。鼠标滚轮/实体键盘、两会话隔离与 IME 预编辑拒发仍待真机补证。保留物理旋转和 PC 发布 Profile 的跳过项。

### 两处原版回退的前置条件

| 回退 | 当前缺少的前置条件 | 恢复后验收门槛 |
| --- | --- | --- |
| `directory.browser.web` | **可用的真实 browse 上下文**：需要已授权并明确声明 browse 能力的 Host / WebUI 上下文。**真实工厂 owner 与回调**：接入持有 `uiWorkspace` 和选中/取消回调的目录发起方，分清首页、已有工作区和导入目标。**独立的交接生命周期**：选取结果回到发起流程，认证、页面退出和 owner 变更时能撤销旧请求。 | 先用真实已授权的目录入口证明工厂被正确调用，再在真机分别验证三种入口的选择、取消和回填；导入应回到导入目标。保留无能力、失效 owner 和未授权状态的回退证据。离线门禁 `check-fallback-slots.mjs` 已覆盖契约身份、目录分发/投影守卫与合成拒绝分支/生命周期（R202）；真机阻塞项见门禁验收清单。见 [契约](../tools/lib/webui-slot-contract.json) 与 [交接](HANDOFF-20261219-main-merge.md) R100–R101、R137、R202。 |
| `app-cast.overlay` | **真实帧源与目标设备**：需要受支持的投屏发送端、接收端和能稳定产生画面的会话。**原生视频层**：接通真实帧或共享纹理，并在工作台中建立视频层与控制栏之间的叠加宿主。**身份、坐标和生命周期**：让 keyed overlay 的 `entryKey` 与当前投屏实例绑定，具备尺寸/命中区域、切窗、断开、重连和卸载证据。 | 先看到原生层连续收到真实帧，再用真实设备验证叠加位置、缩放与输入命中，覆盖切窗、断开/重连、关闭和实例隔离。合成窗口可用于验证拒绝分支与 teardown。离线门禁 `check-fallback-slots.mjs` 已覆盖契约身份、投屏禁桩（不得预造原生空壳）与合成拒绝分支/生命周期（R202）；真机阻塞项见门禁验收清单。见 [契约](../tools/lib/webui-slot-contract.json) 与 [交接](HANDOFF-20261219-main-merge.md) R100、R137、R202。 |

### 时间线 WebUI 逃生入口（R202）

- 原生时间线详情卡保留一颗切回原版 WebUI 的逃生按钮（`DesktopTimelinePane.ets` 的 `.key('desktopTimelineOpenWeb')`），点击经面板 `onWeb` 回调接到工作台既有壳切换 `this.openWeb(false)`；未注册独立桥方法、cordis 路由或插件动作。
- 上游语义核对：上游 WebUI 时间线/报告面板（`dsh-client-ui-trajectory`）没有"切回原版壳"的入口，该按钮是原生侧额外保留项。本轮**不移除、不对齐上游**：移除会少一条排障通道，需产品拍板并在真机复核；在此之前按有意保留的边界登记，门禁 `check-timeline-web-entry.mjs` 锁定唯一入口、路由接线与无桥动作，防止漂移或被当成已对齐。
- 边界：本门禁不判断按钮 UX 去留；合成/离线核对不替代真机复核。证据口径：上游对照基于仓内 rc.5 解包核心布局，契约基准核心为 rc.4+dshm.41，版本差异已记录。

## 一、原生界面与 WebUI

| 区域 | 状态 | 剩余差异或需要核对的情况 | 证据与收口条件 |
| --- | --- | --- | --- |
| 壳、标题栏和窗口 | 待验 | PC／2in1、普通平板和手机各自的顶栏、系统栏、安全区、边缘圆角、侧栏常驻／抽屉切换。不同设备采用各自壳层规则。 | [交接](HANDOFF-20261219-main-merge.md) 的主线合并及设备矩阵。同型号、主题、缩放与相同页面状态截图对照，并分别覆盖窄窗、全屏、子窗与返回。 |
| 首页、首屏和未选择工作区 | 待验 | 空工作区、已有工作区但未选中的首页、空会话、启动中、离线或错误页的背景、引导卡、输入区及状态切换。 | [交接](HANDOFF-20261219-main-merge.md) 早期首页卡差异和后续输入修正。早期线索需在现版同状态复拍，避免用已选工作区截图代替。 |
| 登录、账号和通知 | 待验 | 本地、登录／退出、断线、无通知／多通知、账号菜单多层切换的完整视觉、文字及回焦。 | [原生工作台对照](native-workbench.md) 中账号和窗体记录。批次里已有单点实现，待做同一数据、主题和流程的成组对照。 |
| 侧栏、工作区和会话行 | 待验 | 抽屉阈值、窄轨、悬停展开、工作区头部与搜索、选中与未读、置顶／归档、长列表滚动和跨窗口同步。 | [交接](HANDOFF-20261219-main-merge.md) R141、R156–R166 对局部 hover、搜索、让位及列表有证据；需补连续交互和全栏截图。 |
| 常驻侧栏插件行内容 | 已完成（离线实现 + 真机正例） | R200 已实现 `sidebar.session.row.leading` / `trailing` 常驻承载：leading 在 `SidebarSessionDot` 16×20 格内，archived/blank 不渲染，行自带状态点时让位；trailing 在行体相对时间之后、置顶之前，20×32 裁切；逐行落点绑定本行 `sessionId`，复用既有 `DesktopSidebarSlotMount` 适配器。R203 修复折叠分组导致目标行不在 DOM 的 `sidebar-slot-row-missing` 并在平板取得 leading `●` / trailing `○` 真机正例（`dist/acceptance/20261221-r202-device/qa-r203-r200-sidebar-positive.png`）。hover 槽仍按原版悬停浮层策略未在行内承载。R1 每行最多三块 ArkWeb 的实例数/内存/帧率、R2 trailing 宽贡献裁切、R4 无障碍焦点隔离仍需样本复核。 | [原生工作台对照](native-workbench.md) 的侧栏行内扩展与 [交接](HANDOFF-20261219-main-merge.md) R199、R200。分别验常驻、悬停、触屏、焦点以及带实际可点控件的真实贡献。 |
| 普通侧栏、文件和页签上下文菜单 | 待验 | 外框、行高、边距、图标、二级菜单的返回行、宽度钳制和跨边缘定位；鼠标与键盘入口的动作及回焦。 | [交接](HANDOFF-20261219-main-merge.md) R191 已做文件／右坞外框显式 16 vp；权限菜单有真机开合。菜单内态与多数边缘放置仍缺同屏证据。 |
| 会话标题栏、子会话及多窗 | 待验 | 会话标题、环境、团队、右侧坞入口、远程动作、弹窗与继续会话。主窗、子窗和浮动面板各自的焦点、大小记忆、恢复和更新隔离。 | [原生工作台对照](native-workbench.md) 窗口与子窗章节，[交接](HANDOFF-20261219-main-merge.md) R167–R174。复核多个真实会话、右坞/主栏同时操作、不同窗口比例。 |
| 消息正文与长历史 | 待验 | 用户和助手消息、Markdown 代码/表格、列表动画、高亮、引用、附件、交付物、错误/重试、历史分页和重新加载的逐屏一致性。 | [交接](HANDOFF-20261219-main-merge.md) R130–R160 记录若干具体节点修正及长列表离线数据；待补真实长会话、主题切换、横竖组合与文件输出链路。 |
| 工具节点和进行中的轮次 | 待验 | 普通/并发/出错/取消/补发时的工具、轨迹、展开折叠、节点级插件、行边框和局部颜色，在流式到达、退出及恢复时都需对照。 | [交接](HANDOFF-20261219-main-merge.md) R135–R160 及 R187。已有 DOM 和专项回归，需要真实连续轮次的帧、键盘和悬停证据。 |
| 运行状态动画 | 已完成（离线实现；真机观感待正例） | R199 已移植上游扫光参数（1500ms / 300ms / 48 步 / 32 步行程 / 105deg）到原生 Animator + ShaderStyle，含可见区、主题、减弱动效与销毁清理；已修正 sweep 采样偏移并加入红臂变异体。实际观感与帧率尚未真机验证。 | [原生运行状态](../entry/src/main/ets/desktop/DesktopChatRunningStatus.ets) 与 [交接](HANDOFF-20261219-main-merge.md) R199。收口时同步验证动效与帧率。 |
| 输入区加号和斜杠菜单 | 待验 | 同位置核对一级、文件/附件、模型、权限、目标和计划；比较图标、标签、行高、选中态、分割线、悬停态、滚动与二级锚点。实际执行路径另验。 | [交接](HANDOFF-20261219-main-merge.md) R146–R161 已处理图标、`file`／`goal`／`plan` 裸后缀、子页锚点和部分回焦。QA 无可用模型时的空态不能覆盖真实多供应商结果和输入法。 |
| 加号中的客户端插件命令 | 规则已对齐（离线契约；真机待对照）；R203 审计：面板命令表未内联第三方贡献 | 合并顺序、分组、名称、别名、图标、选中态与点击动作已按上游 `presentation.ts` sectionRows / `service.ts` candidates·dispatch / `MenuView.tsx` 对齐：Host 目录行在前、贡献行在后，Add/Commands 固定序；贡献行 popup/action 仍走原版通道，两个回退入口保留。门禁 `tools/check-plus-menu-command-merge-r202.mjs` 守契约。R203 审计确认：原生加号命令表只列 Host 会话命令目录（`commands/list`）加内置 `file`/`model`；`commandUi.register`/decorate 贡献由独立 command-menu/input-trigger 表面投影，经两条保留回退入口路由，未并入本面板命令表。内联贡献行（去重/分组/别名/图标/选中态/既有桥路由）按 R202 原生边界暂挂，缺口清单见交接 R203 P1.1 段。 | [交接](HANDOFF-20261219-main-merge.md) R148、R160、R203 P1.1。**R205 P1.1 更新**：贡献行已内联进原生加号菜单（见 P1.1 行），真机正例实测分组顺序 `Add → Commands → 贡献收尾 → 原版插件命令回退`，popupSelect 贡献弹出原版选项并回执关闭、action 贡献自动收尾；证据与限制见 P1.1 行。别名/图标/禁用态、第二条回退入口、窄窗与键盘仍待补测后才能判定 1:1。 |
| 输入草稿、输入法及发送 | 待验 | 中文组字、长按键、焦点切换、空态、历史回填、选择、任务进行中、不同确认级别、实际发送/取消/重试/工具选项。右坞二次输入与主输入并行。 | [交接](HANDOFF-20261219-main-merge.md) R147–R160、R171–R174。已覆盖空态与部分键盘回焦，真实 IME、两会话与更多 Host 写回需要隔离场景验收。 |
| 模型、权限、预设和设置下拉 | 待验 | 真实长列表、搜索、多个供应商、失效和忙态、危险权限确认、子层定位及回焦；设置各域日期、数字、选择与禁用同行对照。 | [交接](HANDOFF-20261219-main-merge.md) R147、R191。R191 对模型/预设/权限外框作了对应修改，平板权限菜单只验证开合，未选择权限。 |
| 附件、文件与预览 | 待验 | 拖入、粘贴、@ 文件、上传失败/重试、图片/Office/PDF/Markdown 页内状态、复制/下载、长行/宽字符、滚动条及缩放后的截图。 | [工作台对照](native-workbench.md) 的 File Mention、[右坞历史对照](parity-dock-20261209.md) 与 [交接](HANDOFF-20261219-main-merge.md) R176–R185。源码字号、行距、查找和全选已分别做过验证，仍缺各种文件样本的整屏与端到端交互。 |
| 浏览目录与工作区选取 | 回退 | 普通系统选择器或原生远程 RPC 与原版 `directory.browser.web` 的调用者和呈现路径不同。导入目标、首页选取和远端现有工作区三种语义需各自确认。R202 离线门禁 `check-fallback-slots.mjs` 已锁目录分发/投影守卫与合成生命周期，真机 browse 授权上下文与三入口回填仍阻塞。 | [槽位契约](../tools/lib/webui-slot-contract.json) 中 `directory.browser.web`、[交接](HANDOFF-20261219-main-merge.md) R138–R139、R158、R202。见插件缺口表。 |
| 右坞、文件页签和会话内嵌 | 待验 | 空坞/常驻/浮窗/双栏/全屏、标签激活与关闭、宽度联动及第三方输入控制，缺不同窗口宽度和多会话的完整覆盖。 | [交接](HANDOFF-20261219-main-merge.md) R171–R174 修过真实双栏并量过样本；该样本不能替代真实第三方切换、长视图和重新挂载。R191 已对齐文件和坞页签菜单外框。 |
| 右坞独立插件提交 | 已完成（离线实现 + 真机纯右槽可见、两参/附件/引用载荷与中文提交正例） | R197 已加隔离回放、畸形暂存拒发与一次性令牌/迟到回执同判据；R201 扩展 `submitInputRightAction(snapshot, text, payloadJson?)`，支持预览附件（receiptId/name/bytes/mediaType）与引用（start/end/kind/label），表面层校验长度/条数/字段，右坞按冻结快照合并发送、去重、成功只清本坞本次草稿与已发附件、失败保留，主栏与其他会话隔离。旧两参调用兼容。R204 修复 `snapshot.ready` 排除侧槽的纯右槽缺口（`dshmOverlayReadiness`），新核心真机纯右槽探针显示 `rightVis:"visible"`，真实附件 `r201-attach-probe.txt` + 引用载荷 + 中文 `中文草稿测试` 提交成功（`dist/acceptance/20261221-r202-device/r204-device-round-summary.md`）。 | [右坞会话面板](../entry/src/main/ets/desktop/DesktopDockChatPane.ets) 的提交守卫与 [交接](HANDOFF-20261219-main-merge.md) R171、R197、R201。真机纪要：`dist/acceptance/20261221-r202-device/r203-device-round-summary.md`。测试时须区分插件提交与普通原生发送。 |
| 终端、浏览器、轨迹与变更面板 | 待验 | 终端各设备后端、键鼠/拖选与字体，浏览器导航/返回/分栏、轨迹层与变更图、详情展开和性能，在窗口切换与重启下需核对。 | [右坞历史对照](parity-dock-20261209.md) 与 [交接](HANDOFF-20261219-main-merge.md)。功能层历史正例按版本保留，旧项不自动等同当前版逐屏覆盖。 |
| 时间线入口 | 实差（R202 已登记边界，保留待产品确认） | 原生时间线保留额外的 WebUI 动作入口：`.key('desktopTimelineOpenWeb')` 经 `onWeb` → `openWeb(false)` 切回原版壳，无独立桥方法/插件动作；上游 WebUI 时间线面板无此入口，本轮不移除、不对齐上游，删除需产品拍板并真机复核。门禁 `check-timeline-web-entry.mjs` 锁定唯一入口与路由。 | [原生时间线](../entry/src/main/ets/desktop/DesktopTimelinePane.ets) 的 `desktopTimelineOpenWeb`、[右坞历史对照](parity-dock-20261209.md) 与 [交接](HANDOFF-20261219-main-merge.md) R202。 |
| 浏览器权限与设备分档 | 平台边界 | 原生内置浏览器维持现有的沙箱和网页权限策略。普通平板、手机、2in1 分别按各自产品归属验收。 | [浏览器边界记录](parity-dock-20261209.md)、[原生浏览器](../entry/src/main/ets/desktop/DesktopBrowserPane.ets)。产物声明分别为 `tablet`、`phone` 和 `2in1`，见 [交接](HANDOFF-20261219-main-merge.md) R74 及后续设备矩阵。 |
| 插件市场、管理、详情和添加菜单 | **已完成（添加菜单关闭/限高/滚动真机正例通过；其余管理面待验）** | 添加菜单原生宽度与原版收缩公式对齐；R196/R202 接入限高、贡献列表内部滚动、焦点跟随与第三方关闭请求/回焦（离线回放 10/10、4 变异自检通过）。真机正例：16 项贡献渲染，点「关闭请求」Popup 收起且 `desktopPluginAddMore` 回焦，`closeRequested` 单次消费；触摸滚动到第 16 项可点击，两条固定原生行不动，Esc 正常。市场加载/空态、失败/安装/更新/启停/卸载、配置嵌入的完整视觉与 Host 结果未逐一复验。 | [插件槽承载](../entry/src/main/ets/desktop/DesktopPluginAddMenu.ets)、[交接](HANDOFF-20261219-main-merge.md) R192–R194、R196、R202、`dist/acceptance/20261221-r202-device/`。添加菜单的原生 Popup 与 stock Menu 是两个所有者；见下一节的关闭请求。 |
| 设置域和系统弹层 | 待验 | 通用、模型、预设、快捷键、核心、同步、设备、插件库存和 native-interface 等状态；布局和焦点、无效输入、保存/取消、系统子菜单和空态需逐域、逐屏验收。 | [槽位运行时验收](slot-runtime-acceptance.md)、[交接](HANDOFF-20261219-main-merge.md) R180–R183。Hooks 冒烟只覆盖设置入口与正常返回。 |
| 配色、材质、圆角与动效 | 待验 | 浅/深/自定义皮肤的根层、分层模糊、阴影、圆角、字重、描边、沉浸光感及鼠标 hover/pressed/focused/disabled 每态分别核对。 | [原生工作台对照](native-workbench.md) 表面令牌及 [交接](HANDOFF-20261219-main-merge.md) R182、R187、R190–R193。有多个原版计算值和原生令牌回放，缺整屏合成与动态帧对照。 |
| 镜像按钮的描边 | 已完成（离线实现；真机正例待补） | R198 已新增 `outline` tone：透明填充、label-primary 文字、hairline l3 内嵌描边，hover 仅换填充，disabled 保持空闲填充并忽略 hover；只在精确 stock 类名 + 透明填充 + 0.5px 透明边框 + inset 阴影同时满足时识别，否则回落 ghost。设备无可用兼容插件，实际渲染与类名捕获待验。 | [DOM 适配器](../hostcore/plugins/dshm-native-plugin-surface/lib/compat-ui.js) 的 `visualLeaf` 与 [原生节点视图](../entry/src/main/ets/desktop/CompatNodeView.ets) 的描边判定。按真实 Button 的主题和悬停态比较。 |
| 键盘、读屏与多语言 | 待验 | Tab 序、方向键、Esc 回焦、菜单嵌套、触摸/键鼠模态区分、动态播报、双向文字、长译文、不同语言和字体回退。 | [逐域历史复核](parity-domains-20261209.md)、[交接](HANDOFF-20261219-main-merge.md) R150–R161、R181、R187。不可用早期字面量统计推断当前翻译缺口，须以真实文本和读屏结果复核。 |

## 二、插件兼容与剩余验收

### 明确的原版回退

| 槽位/工厂 | 当前行为和真实缺口 | 收口条件 |
| --- | --- | --- |
| `directory.browser.web` | **回退**。原生现有选择器或远程目录 RPC 能完成特定场景；原版工厂依赖声明 browse 的 WebUI、`uiWorkspace`、交互 owner 和该流程的选中回调。原生现有入口没有把该工厂完整接进当前 owner。 | 在已有授权的真实路径分别验证首页、已有工作区和导入目标；验证取消、回填、旧 owner 和作用域。原版目录页或合成 RPC 成功只能证明对应路径。见 [契约](../tools/lib/webui-slot-contract.json) 与 [交接](HANDOFF-20261219-main-merge.md) R138–R139。 |
| `app-cast.overlay` | **回退**。原版在真实投屏帧上方、控制栏下方按 entryKey 渲染；原生工作台缺对应视频帧层及投屏叠加的真实验收。 | 使用真实的帧源和接收设备验证层级、尺寸、输入命中、多窗口、断开重连与卸载。合成窗口和无帧的依赖拒绝只能作回归证据。见 [契约](../tools/lib/webui-slot-contract.json) 与 [交接](HANDOFF-20261219-main-merge.md) 的相关阶段。 |
| `ds-harness-remote` 完整配置页 | **回退**。未修改原包真实 Chromium 回放中，完整页面含复杂折叠标题和要求打开新窗口的文档链接；隔离的共享模型分区可生成 9 节点，并验证折叠状态、整数键盘提示和 52 vp 宽度。完整原版配置继续在 WebView 中处理。 | 保持原始链接语义、用户操作边界、焦点与 Host 回写；完整页的 ArkUI 接管和逐屏视觉需单独证明。见 [交接](HANDOFF-20261219-main-merge.md) R185–R189。 |
| 兼容镜像的 DOM/CSS 与复杂控件边界 | **回退**。镜像仅映射受支持的语义节点与有限布局、色阶和图标；不识别的定制控件、复杂 portal／新窗口／下载、表格或复杂嵌套继续走相应原版。原版插件任意 CSS 作用于原版 DOM，跨 ArkUI 原生层通过显式契约承载。 | 分别验证镜像与原版路径都会正确显示、操作、回焦和卸载；在同一设备核对定制图形、overlay 和原生表单的视觉差异，不能用 DOM 节点出现代替点击与写回。见 [适配器](../hostcore/plugins/dshm-native-plugin-surface/lib/compat-ui.js)、[协议](../entry/src/main/ets/desktop/CompatUiProtocol.ets)与[工作台对照](native-workbench.md)。 |

### 有接线但仍需要闭环的能力

| 插件能力 | 状态 | 剩余边界 |
| --- | --- | --- |
| `plugins.add.actions` 的关闭与长菜单 | **已完成（R196 离线实现；R202 真机正例通过）** | 原版把 `onDismiss` 传给贡献；镜像快照仅在见过菜单后菜单 DOM 真正消失时锁存一次 `closeRequested`，首帧/空槽/失败/重绘保持 false，旧挂载与重复轮询幂等；R202 真机修复菜单 DOM 已见判定（不能依赖直接子 `menuitem`）、添加菜单触发器限定在管理器面板、`optional` 槽位单树避免重载循环。原生外层消费一次后关闭并回焦触发器。弹层按视口限高，贡献列表内部滚动且固定原生行不滚出。R202 真机 16 项贡献正例、收起回焦、滚动至末项点击、Esc 通过；鼠标滚轮注入未证实。见 [插件槽投影](../hostcore/plugins/dshm-native-plugin-surface/lib/client.js)、[原生添加菜单](../entry/src/main/ets/desktop/DesktopPluginAddMenu.ets)、[交接](HANDOFF-20261219-main-merge.md) R192–R196、R202。 |
| 插件管理各槽与生命周期 | **待验** | `plugins.tab`、列表/控制、详情动作/徽章/分区、行与包配置、激活引导及添加动作需要按原包覆盖安装、启停、升级、卸载、空注册、替换代次、失败回退、适配层卸载和焦点恢复。 |
| 原版插件设置与原生兼容树 | **回退 / 待验** | `settings.section` 和各设置域支持原版配置或有限镜像。复杂配置、校验/冲突、密码与特殊输入、异步断线、浮层和深色下的写回与恢复仍需按插件逐条验。Hooks 只做过若干原版设置回放和真机打开/返回。 |
| 输入区与命令入口 | **待验** | `conversation.input.left/right`、`conversation.composer.dock`、各个 composer seat、`input-overlay`、原版命令确认/模型子页，需证明未修改插件在真机主栏、右坞、多会话和重新挂载时的焦点、点击、动作结果及草稿。 |
| 会话与消息扩展 | **待验** | 会话头、body、消息前后、工具/用户节点、轮次末尾、轨迹、计划审阅、文件与附件路径需覆盖真实结果到达、重试、滚动离屏、浮层遮挡和跨会话隔离。 |
| 侧栏、右坞和文件扩展 | **已完成（R200 常驻 leading/trailing 离线实现 + 真机正例）** | R200 已原生承载常驻行 leading/trailing，R203 平板正例通过（`dist/acceptance/20261221-r202-device/qa-r203-r200-sidebar-positive.png`）；hover 槽仍按悬停策略未在行内承载。动态页签、标题/菜单项、拖出/浮窗、文件查看器/外开、缓存和原包点击/关闭/重开需要按设备与窗口分别验证。 |
| 主题、皮肤与跨窗服务 | **回退 / 待验** | 仅有明确映射的皮肤能替换原生组件素材或布局；任意 WebUI CSS 仍作用于原版 DOM。桌宠独立窗、字体族、缩放、主题切换、跨窗口副作用和关闭后回收需在不同设备/配置复验。 |
| 多插件并发与 Host 能力 | **待验** | 同槽多注册、注册影子优先级、无贡献、延迟注册、加载失败、撤销复位、旧代次/旧宿主、模型和文件读写、受控设备/记忆等能力，需要原包与隔离 Host 的 UI 和独立读回双证据。 |

上述能力的完整 ID 清单由 [契约文件](../tools/lib/webui-slot-contract.json) 提供。按家族归入输入区、消息/会话、侧栏、右坞/文件/目录、设置、插件管理、壳与主题、其余 root/overlay 场景逐一验收；没有为某个 API 或原包留下相应层级证据时，状态仍为待验。

### 已知样本和证据边界

| 样本 | 当前可依赖的证据 | 剩余 |
| --- | --- | --- |
| Hooks / DevEco Code | Hooks 设置已有原包夹具和 tablet QA 打开/返回，设置导航和镜像控件有专项检查。 | 真机逐项输入、错误/禁用/写回复位、深浅主题、浮层边缘和像素测量。 |
| ds-harness-remote 0.6.11 | 原包离线渲染；完整配置仍回退；隔离共享模型分区进真实协调器。 | 完整原包在真机的可达性、外链窗口行为、数值表单与布局和数据回读。 |
| dsh-workflow-canvas 1.7.5 | 历史样本在由原生坞承载的原版面板中出现画布，入口随 bundle 启停，冷启可恢复。 | 当前核心上的真机布局、缩放、拖放、同步和卸载完整链路待复验。 |
| dsh-cost-meter 1.9.111、dsh-plugin-health 3.3.0、dsh-deepseek-balance 0.2.1 | [工作台对照](native-workbench.md) 记录原版加载和部分原生分区/页脚正例；余额样本主要覆盖无凭据错误态。 | 当前核心的浅深样式、实际数据态、多插件并存和真实回写。 |
| dsh-manage-session 2.1.4 | 旧 `0.2.3-alpha.3` Host 的依赖校验曾拒绝安装，见 [工作台对照](native-workbench.md)。 | 当前核心需要按真实版本声明重新核对。 |
| dsh-token-saver-plugin 1.1.0 | 历史样本验证 Host 工具输出尺寸随启停变化。 | 最新核心上的同样本复验及 tokenizer 精确计数。 |
| Better Sidebar | 有隔离真实浏览器和原版设置/文件回放的验收路径。 | ArkUI/ArkWeb 真机上的原包点击、文件打开、关闭复位、重启及槽位对齐。 |
| Quick Launcher、Context Orb、Continue Button、Editable Send、File Mention | 有原包局部操作、真实浏览器或合成会话输入适配回放。 | 真机 IME、发送/撤销/错误、上下文菜单和跨会话/右坞的动作结果；不能拿旧主栏回放替代所有入口。 |
| Input History | 既有阅读与离线证据；历史真机安装受到自动审查限制。 | 尚无该版本完整真机接受证据，后来真机记录未把此限制视作解除。 |
| Maid Atelier、Skin Manager、Deep Whale 皮肤样本 | 约定映射和历史样本已有部分验证；任意皮肤 CSS 的覆盖范围仍受原生/原版承载边界约束。 | 主题切换、逐屏几何和状态、其他任意皮肤契约、PC 与手机。 |
| DSH Assistants、桌宠、其他插件管理贡献 | 有历史启停/注册和部分真机窗体或弹层正例。 | 最新核心下的完整设备矩阵、真实 Host 结果、带其他插件并存/长内容/重启的闭环。 |

历史样本的详细条件见 [原生工作台对照](native-workbench.md) 与 [槽位运行时验收](slot-runtime-acceptance.md)。样本只能说明各自的设备、历史版本和动作，不代替未知第三方覆盖。

## 三、验证矩阵与尚未完成的验收

- [ ] 为每屏建立同主题、同尺寸、同系统缩放、同数据、同输入模态的 ArkUI / WebUI 成对截图，记录布局边界、文字、色值、描边、圆角、状态和交互结果。先验普通态，再验 hover、pressed、focused、selected、disabled、loading、empty、error 及窄窗。（R244：新增 B2 `g1-commands-popup`/`g4-sidebar-shell` 两屏 36 格离线夹具旁证，累计 78 格 `offlineFixture`；A 类既有真机证据挂载盘点 accepted 0；ok 仍 22/672、validation 0/0、逐格漂移 0；A 254/B 210/C 108 未清，见 `dist/acceptance/20261224-r244-pairs/REPORT.md`）（R245：pairs 复核 accepted 仍 0（6 rejected/2 unmapped 维持原判，无合法重映射、无硬挂）；补扫 R244-device 19 帧 + R245-device 3 项均不满足挂载；ok 仍 22/672、validation 0/0、六字段漂移 0、offlineFixture 78 不倒退，见 `dist/acceptance/20261224-r245-pairs/REPORT.md`）（R246：复核四条硬规则（supplementary 仅 A/ok、pending 仅 B/missing-webui、规范 PNG、行级/控件级锚点）均与清单口径一致、不放宽；A 254 格缺规范真机帧、B 屏缺 WebUI 夹具，无可合法补挂项，accepted 仍 0；R245-device 14 帧 1 rejected（h1 命令面板 B 屏 pending 近失）/13 unmapped；validation 0/0、六字段漂移 0、offlineFixture 78 不倒退；补拍清单 10 条（6 条 A 类可 not-shot→ok：drill-idle-dark、menu-state-matrix-idle-dark、toast-dark、tooltip-dark、context-menu-hover-dark、add-menu-disabled-dark），见 `dist/acceptance/20261224-r246-pairs/REPORT.md`）
- [x] 对可自由缩放的窗口实测常宽、窄窗、分屏、浮窗和恢复。R193 的 256–768 宽度对照已覆盖 Chromium 与原生计算；系统窗口 resize 的全链路仍待测量。（R236 已补测系统窗口 resize 全链路：窄窗 608px/320vp、分屏 1549px、浮窗移动、最小化→后台→aa start 同进程同矩形恢复，见 R236 汇总）
- [ ] 逐个真实原包验收安装/启停/升级/卸载、同槽并存、读写回执、撤销/切会话/跨窗、重启。将源码接线、合成测试、真实 Chromium、ArkWeb 真机与像素级证据分别登记。（R244：`pluginManager/listPlugins` 262 条实读补正内置 `action-cards`/`client-ui-action-cards`/`creation-recommendations`/`client-ui-creation-recommendations` 均 active；alpha `0.2.3-alpha.3` 不在 deps/bundles，patch 不生效；原版卡片壳面日志 `mode=action-card state=loading reason=normal-blank`、`surface.subscribe.wait` 未 ready（无显式拒绝/超时串，失败态仅 Close 无 Retry），根因缩至快照未 ready；link 拒绝离线 6/6 PASS、Host 无 install/link RPC；创建 `installed`/alpha 真 Loader/`link:` 端到端仍阻塞，见 `dist/acceptance/20261224-r244-p2/REPORT.md`、`20261224-r244-device/REPORT-d1.md`）（R245：隔离 Host 32931 实测 alpha `0.2.3-alpha.3` 选入 bundles 后与内置并存、未遮蔽（新增 `include:dsh-client-ui-action-cards`，内置仍 active）；`link:` 队列端到端拒绝落 `.fail`、无残留 RESIDUE-FREE VERIFIED；新提案创建闭环 `action-card` 因离线 mock 不产子 agent `structured_output{ready:true}` 落 `CREATION_INCOMPLETE`/failed，`installed`/上屏 BLOCKED；原版卡片真机新诊断：`surface.url shellLen=73 originOk=1`、目标 URL 200 已提交、壳面实际显示「个性化页面/R241 验收清单/已忽略」，但 `subscribe.wait sid= gen=0 state=loading originOk=1 flag=1` 仍未 ready，根因下移至页面侧桥/快照受理，见 `dist/acceptance/20261224-r245-host/REPORT.md`、`20261224-r245-device/REPORT-d2.md`）（R246：页面侧根因定锤——新增 `surface.snapshot` 诊断真机读得 `mode=action-card ready=0 sess=1 target=1 status=assistant-actions-missing err=assistant-actions-missing children=0 selected=dc1e56e3-7ad`，证明壳页桥/快照已受理并回包、会话与卡目标匹配，失败在 `scanActionCard` 唯一根选择器 `[data-dshm-native-action-card-turn]` 命中 0（页面 DOM 无该注入属性）；`subscribe.wait sid= gen=0` 为 settings 兼容影子路径预期，非根因。隔离 Host 补齐 mock 子 agent `structured_output{ready:true}` 后，创建包通过宿主校验并拷入 `created-plugins/<id>`（`bundleName=@dsh-local/view-a5008e75…`），但被安装器本地门禁 `hostcore/app/dshm-installer.js:1585-1594` 拒绝（仅接受 `<home>/../plugin-imports` 下独立目录），`phase=failed`、`listBundles installed=true` 空，`installed`/上屏仍 BLOCKED，需安装器/核心侧决策，见 `dist/acceptance/20261224-r246-host/REPORT.md`、`20261224-r246-actioncard-bridge/REPORT.md`）
- [ ] 验证所有屏幕组合的沉浸材质、原生布局与受控 WebView 的叠加边界、遮挡和响应区域。（R244：HoverCard light VERIFIED（卡 L 222.5/247.3、背景 251.5；回 dark）、菜单/侧栏收起清卡 VERIFIED，长 dwell 出卡/离开 2s 收卡 VERIFIED；blank 行设备不可达（源码 `9512`）、<800ms 帧未切、拖拽未模拟（源码 `9513`）；命令面板 Escape 2070 关、启用态提交钮外点不发送、面板内条目派发+外点关、遮罩三块 ΔL=0 VERIFIED；斜杠 `/` 入口被 host-switch Web 下拉拦截，纯保持态正例仍缺，见 `dist/acceptance/20261224-r244-device/REPORT.md`）（R245：命令面板外点空白主面遮罩关闭且未切会话/未发送（mock/card 95/58）VERIFIED；纯保持态仍 NOT-VERIFIED——全量 `autoCancel/isModal` 审计仅 AccountKeyDialog 合格但受账号登录门控未触发，ChatImport remote 不可达，其余 Dialog/Popup 均 `autoCancel:true` 或非模态；斜杠 `/` 三路注入（uitest/uinput/devecocli）均无 Palette/SlashOption、未见 host-switch 下拉节点，字符落为「、」，入口仍阻塞；见 `dist/acceptance/20261224-r245-device/REPORT.md`）（R246：纯保持态仍 NOT-VERIFIED（唯一合格候选仍账号门控 AccountKeyDialog）；权限 chip 菜单外点自动关闭不透传（`m1/m2` 遮挡拦截 VERIFIED 复现）；斜杠 `/` 加测键码 2064 三路（`press_key slash`/`uiInput keyEvent 2064`/`uinput -K`）仍经中文 IME 落「、」，无 Palette/SlashOption；补采命令面板 active/关闭 2 帧（`ev1/ev2`），见 `dist/acceptance/20261224-r246-device/REPORT.md`）
- [ ] 量化冷启动、首次挂载、滚动和切会话的帧率、CPU、内存和 WebView 保活。现有扫描、重复报告、缓存/订阅和打包结果只能证明相应指标；全域清理和性能预算尚待实测。（R244：真机背靠背 A/B1/B2 两窗+线程账；A-W2→B1-W2 主 CPU 13.2→10.6%（Δ−2.6pt）、render 7→6，主-ui/network/io 13.5→9.0/26.4→19.0/23.1→16.5；B2 空白会话 9.9/10.3、9.8/10.0%、render 6 仅条件对照；探针 `restored=true`；三档均 >8% 阈值，未跑 hiperf、webNodeCount 全相 0，见 `dist/acceptance/20261224-r244-device/REPORT.md`）（R245：静置两窗 W1 主 CPU 10.8%/RSS 828.9MB/render 7、W2 10.3%/828.1MB/render 7；线程桶 W2 network 20.0、io 16.2、main-ui 11.6；hiperf 15s `hw-cpu-cycles` 9566 样本 0 丢失：render 合计 24.34%、NetworkService 21.78%、ThreadPoolForeg 17.10%、Chrome_IOThread 16.80%、主进程 11.42%，非 root dso 100% `kernel.kallsyms` 用户态符号未解；优化候选仍指向 ArkWeb 网络/IO、render 暖池与 FFRT 前台池（两口径分歧待带栈剖面），仍 >8% 阈值，见 `dist/acceptance/20261224-r245-device/REPORT.md`）（R246：离线评估判 `ThreadPoolForeg` 17.10%（cycles）为口径伪差/未决——同窗 ticks FFRT 桶仅 1.2pt、12 个同名线程 11 个 0.0pt，非已确认热点；候选分级 A 5 项（隐藏探针面卸载排净、轮询退避调参、去抖复核、受控探针 A/B、设置池停放窗口）、B 4 项、C 4 项，不支持三探针永久停用；推荐下轮两项实验：FFRT 分线程 cycles↔ticks 对照（15s×2 窗）、隐藏面/探针停用受控 A/B，见 `dist/acceptance/20261224-r246-perf/REPORT.md`）
- [ ] 保留此次回归记录。R194 全量回放 762 项，修正按钮行号台账后两条定向复验通过，剩余 18 项与 R181 基线退出码一致。后续需独立清理这些基线失败。（R244：本轮零产品源码改动，未重打核心/未重装；真机沿用 R243 QA 包（HEAD `3ccecb2a`）；`check-arkts-entry --clean` 0 error、tablet/phone 构建 rc=0、13 项静态门禁 rc=0；`check-ai-disclosure-scope` 仍 rc=1（`.50` chat=`8c5aa356…`/conversation=`17e8e3a9…` 未登记 `REVIEWED`，未绕过）；见 `dist/acceptance/20261224-r244-summary/REPORT.md`）（R245：`DesktopNativePluginSurface.ets` 最小改动 18+/2-（failedRes/emptyRes 补 action-card 文案 + 5 条持久 `DshPluginDiag` 诊断）；`check-arkts-entry --clean` 0 error、tablet/phone 构建 rc=0、tablet 先 HSP 后 HAP `hdc install -r` 成功（QA pid 592）；13 项静态门禁 rc=0；`check-ai-disclosure-scope` 仍 rc=1（`.50` 两哈希未登记 `REVIEWED`，未绕过）；见 `dist/acceptance/20261224-r245-summary/REPORT.md`）（R246：`DesktopNativePluginSurface.ets` 纯增量诊断 34+/0-（快照 `status/children` 解析 + 三族非就绪 `surface.snapshot` 去重诊断，闸门语义不变）；`check-arkts-entry --clean` 0 error、tablet/phone 构建 rc=0、tablet 先 HSP 后 HAP `hdc install -r` 成功（QA 冷启 pid 20749）；13 项静态门禁 rc=0；`check-ai-disclosure-scope` 仍 rc=1（`.50` 两哈希未登记 `REVIEWED`，未绕过）；真机仅开关原版卡片壳一次、终态回基线，见 `dist/acceptance/20261224-r246-summary/REPORT.md`）
- [ ] **跳过**：物理横竖屏旋转、PC 发布 Profile。tablet／2in1／phone 调试构建及 tablet QA 冒烟证据不能替代这两项或三端实机的全量像素验收。

**§三矩阵逐项核对（2026-12-22，未勾选即未满足）：**

| 勾选项 | 结论 | 依据 / 缺口 |
| --- | --- | --- |
| 1 成对截图（同主题/尺寸/缩放/数据/模态） | 部分，不勾 | R208 补拍 30 张真机源帧，22 对 = 7 ok（全部 partial-diff，share 0.02–0.08、mean 2.91–6.05）+ 15 blocked，17 帧 nativeOnly。真实条目差异：G1 调色板分组/条目不同；G2 指南入口不同；G3 插件管理三组+实验性关闭 vs fixture 合成三态/失败条/审批条，原生无 stock 通用设置模态；G4 会话菜单 8 项 vs fixture 消息菜单。hover/pressed/focused/selected/disabled/skeleton、窄窗/宽视口、钻取/文档预览/动画帧及 C 类后端态未采；§三第 1 项仍不勾。报告 `dist/subagents/r208-p12-report.md`、`dist/acceptance/20261222-r208-p12/`。**R236**：钻取子菜单（模型二级）真机可达并新采 dark 帧（未并入 R234 配对，ok 仍 22/672）；toast（复制后 300/800/1500ms 无节点/无浮层）、tooltip（长按落反馈模态、无 hover 注入）、light（缺受控冷启 token，未写偏好）仍 NOT-VERIFIED。证据 `dist/acceptance/20261223-r236-going/REPORT.md` |。**R237**：light 主题打通——`settings/mutate` 写 `ui-theme.preference=light`（revision 0→1）后带参受控冷启（`aa start ... --ps dshHost ... --ps dshToken ...`）原生壳与 ArkWeb 均转浅（像素 侧栏 L 37.1→239.3、主面 21.1→255、输入卡 39.0→244.9），采得会话/设置通用/插件管理/命令面板/模型菜单/反馈模态 light 真机帧（`dist/acceptance/20261223-r237-device/screenshots/native-*-light-tablet.png`），再写回 dark（revision 2）二次冷启确认恢复；另得 disabled（空输入提交钮）、selected（会话行/对话 tab）、focused 链（止于 ArkWeb）状态帧。ok 配对计数未变（新 light 帧未按矩阵 screen 命名登记，待后续并入）；toast/tooltip/checked/skeleton 仍未取得（Popup/长按/无 hover 注入）**。**R242**：pairs 缺口盘点 ok 仍 22/672（A not-shot 254 = P1 2/P2 25/P3 43/P4 184；B missing-webui 288 = B1 42/B2 246；C blocked 108；证据库可挂载 M1=0；14 个 B 屏 `fixture:null`，`capture-offline.mjs` 不能直接补拍；R236 三张 dark 取证帧未挂候选；`pairs-r242.json` 与 R241 语义 0 差异、validation 0 error/0 warning）。真机 hover 注入通道打通（`/bin/uinput -M` 虚拟鼠标）：收起态轨道 6 个锚点出泡（右侧 `Placement.Right`、无箭头、mask/focusable 关；开合/新会话带 keycap）；wide 抑制成立；触屏点击/长按不落泡；**panel1 `dshm-device-control` 与 `navMore` 洗底到达但无气泡待查**，浅色气泡未取证，500ms 仅短/长停留两帧对照；R1 HoverCard 评估完成维持本轮不落地（800ms dwell/组内暖切换/244px 卡片/槽投影与复制缺口）。证据 `dist/acceptance/20261224-r242-pairs/REPORT.md`、`dist/acceptance/20261224-r242-device/REPORT.md` **R243**：pairs 离线补拍 B1 两屏（`g2-rightbar-tabs`、`g3-settings-models`）静态夹具与屏级 CSS 入 `groups.json`（fixture-ready），采 12 张 WebUI PNG（2 屏×light/dark×tablet-qapair/narrow/wide）+12 指标+2 manifest；`pairs-r243.json` 计数仍 ok 22 / not-shot 254 / missing-webui 288 / blocked 108，validation errors=0/warnings=0，相对 R242 状态/证据漂移 0；42 格挂 `offlineFixture` 旁证（3 格有 R242 遗留 native 旁证、39 格无 native），未抬升 B/C；B2 246 格、C 108 格、A 254 格仍缺口。证据 `dist/acceptance/20261224-r243-pairs/REPORT.md` |
| 2 可缩放窗口实测（常宽/窄窗/分屏/浮窗/恢复） | **已满足（R236 勾选）** | R193 256–768 对照（Chromium/原生计算）+ R232 真机 freeform 608px（320vp）/分屏 1549px（815vp）/system 最小宽钳制 + R236 真机最小化→后台→`aa start` 热恢复同 pid 同矩形、标题栏拖拽移动与归位、宽态 2240px 恢复；`ui window` 仅 list 无几何设置 CLI 属工具通道限制，已用 `ui drag` 手势覆盖。证据 `dist/acceptance/20261223-r232-p11/REPORT.md`、`dist/acceptance/20261223-r236-going/REPORT.md` |
| 3 逐个真实原包全生命周期 | 部分，不勾 | 前次 56 门 46 绿/10 红；本轮 R1–R10 主跑与自检均退出 0；本地闭环 56 门 47 通过/9 既有失败，隔离 Host/7 样本注入/严格安装探针通过；R204/probe2 探针卸载重启正例。**R206 真机单包闭环**：本地原包 `dsh-context` 0.95.0→0.95.1 经 `dshm-installer` 安装落位、Host `listBundles` 注册、ArkWeb 原生面板「上下文洞察」渲染、Host 统计读回、RPC 启停（禁用后入口消失、恢复后重现）、升级重装、`removeBundle` 卸载及每步 QA 冷启/窗口恢复均留证。仍不勾：action-cards 的 UI confirm `not-bundle` 根因已定位为**包名与核心内置 client 行冲突**（`resolveBundleDir` 优先读 installAnchor 核心包，核心 rc.4 该包无 `dsh.bundle`；RPC 直装核心同名包必报 not-bundle）；`dsh-context` 与 `@dr-co/dsh-assistants` 经同一 `installBundle` RPC 均成功且双包并存启用（`p2-18-multi-plugin.png`）。真实模型消息动作/非零 Token/事务失败回滚未做。**R236**：隔离工作区放置真实夹具后 `fileReferences/list` 返回 3 条候选，`@` 面板出现文件/目录候选（含目录钻取箭头）→ 草稿文件/目录 chip → 原生发送端侧提交 → 用户 seq56/65 与助手 seq58/66 上屏、composer 清场 PASS；但持久化 user 记录仅有 text part（`@qa-r236-ref.md` / `@qa-r236-dir/`），无独立 file/directory reference part/快照/receiptId（契约待产品确认），A 仍 PARTIAL。自由文本：probe2 覆盖层草稿桥在会话 0f24b0ef 上落字（insertOk=true, 24 字）→ 原生提交 → user seq25 text part/assistant seq28/mock POST 闭环 PASS，活动会话 d6737870 上 probe2 面板未挂载 PARTIAL。动作条 7 项（Copy/Like/Dislike/Fork/ReadAloud/Share/OriginalActions）逐项点击无崩溃、弹层全关、未提交反馈、未额外分享；Fork 产生继承会话 `session-aa96c58a-…` 留待授权清理。证据 `dist/acceptance/20261223-r236-p2/REPORT.md`。`dist/acceptance/20261222-p2-lifecycle/`、`dist/subagents/r206-p2-lifecycle-report.md`、`p2-redfix-report.md`、`p2-local-loop-report.md` |。**R237**：离线源码核查 `@` 文件/目录引用契约（核心树客户端/Host 代码证据）确认上游本就把 mention 留在 text part（无独立 file/directory reference part/快照/receiptId；只有上传附件才落 FileBlock、会话引用才落 `session-reference`），ArkTS `PromptContentPart` 与提交链路逐字对应、未漏传，R236 seq56/65 text-only 与契约一致 → 引用契约项由「待产品确认」改判为**一致**（若产品要求落盘快照则属契约新增，另立需求）。probe2 面板未挂载根因离线定位为承载表面切会话（0f24b0ef→d6737870）后 stale adopt 假设 H1/H2（非原生壳缺陷），待在线复测；真实原包 action-cards/非零 Token/事务回滚/发布可信根仍未闭环，仍不勾。证据 `dist/acceptance/20261223-r237-refcontract/REPORT.md`**。**R242**：离线排查 10 项安装/升级/事务/资源/市场门禁复跑转绿，`check-ai-disclosure-scope` 仍 rc=1（`.50` chat `8c5aa356…` / conversation `17e8e3a9…` 未登记 `REVIEWED`，禁止脚本自补）；可信根分四层（链接根 `trustedCatalogLinkRoot`/`catalogLinkDirectory`、披露评审根 `REVIEWED`、tarball SRI `verifyTarballIntegrity`、容器/签名根 `check-resfile-core-zip`/`check-core-place-atomic`）；缺口：端侧真实消息/动作与 action-cards「创建/原版卡片」点按未闭环、真实原包跨版本升级+失败回滚无真机样本、发布形态 `link:` 拒绝未实测、action-cards 同名冲突端侧复验未做、Windows 跳过 3 个 link 事务场景、`session/page`/`session/events` 描述符未对齐。§三-3 维持部分不勾。证据 `dist/acceptance/20261224-r242-p2/REPORT.md` **R243**：离线 p2：`same-name-fallback` 4/4（核心无 bundle→profile 回退；核心有→核心优先；皆无不抛错；核心 .50 无 `dsh.bundle`、alpha `0.2.3-alpha.3` 有 `dsh.bundle.patch`）；`link-release-refusal.cjs` 5/5（发布解包 `trustedCatalogLinkRoot=undefined`、`canInstallCatalogLink=false`、`installSpec('link:…')` 报「指定目录不是此宿主可用的插件目录链接」、相对/越界拒绝、沙箱正向对照）；Windows junction 备份 EPERM，3 个 link 事务场景平台受限；`action-card-loop.mjs` 为可复用离线守卫。真机只读：基线会话投影 1 条 `create_personalized_page`、决策 `dismissed`、`@dsh-local/view-*` 0、`listPlugins` 无 action-cards 行；点「原版卡片」出现插件壳 Retry/Close 错误态（未由插件卡片视图接管）。创建闭环（`actionCards/act create` 会装 `@dsh-local/view-<uuid>`）未触发、alpha 同名 Loader 挂载未确证、网关无安装/link RPC 致发布形态 `link:` 端到端拒绝阻塞；仍不勾。证据 `dist/acceptance/20261224-r243-p2/REPORT.md`、`20261224-r243-device2/REPORT.md` |
| 4 沉浸材质/叠加/遮挡/响应区域 | 部分，不勾 | `check-settings-immersive-r42`/`check-plugin-surface-visuals` 过；`check-immersive-material` 本轮补 `dialogMaterial()` 后主跑/自检 0；真机遮挡/命中/材质逐屏未验。**R236**：窄窗抽屉遮罩命中 `Block`、压暗像素 L 51.5→20.8（`#99000000`）、命令面板/模型菜单/反馈模态可达且可关闭；但浮层遮挡底层控件的正向拦截对照、插件/设置内嵌 ArkWeb 表面的材质与命中边界未取得，仍 PARTIAL 不勾。证据 `dist/acceptance/20261223-r236-going/REPORT.md` |。**R237**：新增两组浮层遮挡正向对照（命令面板、模型菜单打开时点被覆盖的提交钮/侧栏行/会话区，均无副作用：会话 11 条 0 增 0 减、未切会话、mock 89 行不变），受限为列表外点按使 Popup 标准收起，缺「浮层保持开启」纯保持态正例；源码核对沉浸材质分级保留（菜单 THICK systemMaterial、控件 REGULAR、外壳 THIN、设置 THICK 玻璃/backdropBlur 回退、遮罩 #99000000 Block），真机可见模态压暗（主面 ΔL −23.4、侧栏 ΔL −47.8）与圆角层次，毛玻璃强度/模糊度 CLI 不可量化。仍 PARTIAL 不勾。证据 `dist/acceptance/20261223-r237-device/REPORT.md`**。**R242**：真机反馈模态 Dialog 开启时点侧栏历史行/提交钮/新会话钮均无副作用（焦点会话 `79ff7069` 不变、14 条会话 0 增 0 减、mock 93/card 57 不变；Dialog 按 `autoCancel:true` 外点收起，非纯保持态）；压暗 ΔL 侧栏 −17.5、输入卡 −15.8、主面 −2.7（采样块与卡片交叠偏小）；命令面板 Popup（`mask:false`）外点后同一点击透传切到 R211 会话（与 R237「Popup 拦截底层」记录不一致，待复核遮罩/命中层）；**纯保持态正例未取得**（唯一 `autoCancel:false` 的 AccountKeyDialog 未触发）；ArkWeb 表面模糊/染色 CLI 不可量化。§三-4 仍 PARTIAL 不勾。证据 `dist/acceptance/20261224-r242-device/REPORT.md` **R243**：R6 Tooltip 跨锚点取消根因（前一气泡 `onStateChange` 异步关闭无条件清下一锚点状态）修复为按锚点 `releaseChromeTip`；平板真机 dark 收起态 8 锚点全出泡（含 R242 缺口 panel1、navMore；可见气泡→目标与空白直入两类序列）、wide 抑制/触屏长按/右侧无箭头 THICK 回归通过，light 4 锚点闭环后写回 dark 冷启确认恢复；会话行 HoverCard 最小切片（800ms dwell、244 宽、padding 12/16、radius 16、THICK、标题+cwd+相对时间、跨行替换/离行收起/触屏不触发）真机主路径 PASS，空白行/短 dwell 精确边界与拖拽/收起/菜单路径未逐条取帧；命令 Popup 两处 `mask:false→true`（API 18 透明遮罩）真机外点侧栏行/提交钮均只关面板不透传（未切会话/未发送，背景三块 ΔL=0），与 R243-1 `mask:false` 透传（切会话/发草稿）相反；Escape/斜杠入口/启用态提交钮外点未闭环，纯保持态正例仍缺（AccountKeyDialog 未触发）。§三-4 仍 PARTIAL 不勾。证据 `dist/acceptance/20261224-r243-device/REPORT.md`、`20261224-r243-device2/REPORT.md` |
| 5 冷启/首挂/滚动/切会话帧率·CPU·内存·保活 | 部分，不勾 | **R206 CPU 真机达标（干净隔离 Host 基线）**：定位并关闭 DEBUG 默认常驻帧采样器后，`steady CPU 1.8%`（阈值 8%）、长历史 `scroll 峰值 24.3%`（阈值 25%）；外部 Host PC CPU 0.6%，合计 2.4%；旧基线 steady 29.1%/scroll 60.3%（本轮修复前同态 28%/33.4%）。证据 `dist/acceptance/20261222-r206/perf-p3-clean/`、`perf-p3-ext/`、`dist/subagents/r206-p3-final-report.md`。仍不勾：首帧 `marker-not-found` 未直接测、RSS/切会话/保活预算未重测，旧本地 Host profile（含历史诊断会话/插件）schedule 页稳态 11.4% 仍需干净 profile 复验。**R236**：离线逐条排查 R235 探针收口源码未发现可静态守住的缺陷（无需源码改动）；真机长静置（P2 结束后远超 40s）复测主进程 CPU 均值 **11.6%**（峰 13.6%）>8%、render 7、render RSS 1,815,634 KB、Web 节点 6（2×2 隐藏探针面残留，R234 旧包基线同位同形，非 R235 回归）；hiperf 归因（R233/R234）为内嵌 ArkWeb 网络/IO/合成 + 主/UI 原生线程，探针停用 A/B 不降 CPU。证据 `dist/acceptance/20261223-r236-p3-src/REPORT.md`、`dist/acceptance/20261223-r236-p3/device/REPORT.md`**。**R242**：只读离线排查未改核心/引擎/ArkTS——11.6% 与干净基线 1.8% 非同一口径（会话历史/探针/Host/mock/ArkWeb 面数/静置时长不同）；已证实消耗在 ArkWeb `NetworkService`/`Chrome_IOThread`/主 UI 原生线程/`VizCompositor`，`node-MainThread` 0.66%；三探针停用 A/B 不降 CPU；暖池空闲态导致 render RSS 偏高；壳层既有隐藏/回收路径已被门禁钉住，未发现可确认泄漏。本轮不建议改核心/引擎/内核/Host，需先补真机受控 A/B 与全字段归属采集；§三-5 仍不勾。证据 `dist/acceptance/20261224-r242-perf/REPORT.md` **R243**：平板 QA 包真机受控 A/B（同长会话 `79ff7069`、三探针开→RPC 停→开）：A W1/W2 主 CPU 17.5/17.9%、render 7；B1 12.7/12.6%、render 5（compare-A-B1：Δ−5.3pt、render Δ−2，提示 probe/surface-attributable）；C 恢复 16.7%、render 回 7；`verify-restore.json restored=true`；三探针已恢复 enabled。两档主 CPU 均高于 ≤8% 稳态阈值，仅作相对归因；B2 干净会话人工卡点未做，未跑 collect-threads/hiperf，webNodeCount 口径 0。§三-5 仍不勾。证据 `dist/acceptance/20261224-r243-perf/REPORT.md`、`20261224-r243-device2/REPORT.md` |
| 6 保留回归记录 | 部分，不勾 | 既有 R194 762 项记录留档；本轮 56+23 离线门禁落盘 `p2-evidence*.json`；14 红/环境阻塞未清，未重跑全量。**R236**：当前树复跑确认剩余 18 调用判红 = ai-disclosure 评审未决 3 + env/平台受限 15（node-output-bounds 自检、cloud-import、/bin/sh×4、受控 Profile、CLT/SDK、WASM/jitless×2、0600 语义、OSS 声明漂移、python3 POSIX×2、libnode pristine），无一可安全离线清除；R232 12 调用与 R235 登记 2 门禁、库存 774/447/508/70 复核保持绿色。证据 `dist/acceptance/20261223-r236-gates/REPORT.md` |。**R237**：修复门禁正则漂移 `tools/check-workspace-tokens.mjs`（顶栏三分支新增 `tabletDrawerLeadingVisible()` 抽屉档）并新增自检变异体「平板窄窗抽屉 opener 丢失」，主跑 0 / `--self-test` 0；其余 18 红无变化（ai-disclosure 3 + env 15）**。**R242**：`tools/check-store-readiness.mjs` 按 2026-12-14 三端构建图口径补 `deliverySurfaceFailures`（entry 映射 default+tablet、phone 映射 phone、hostruntime 存在、hvigorfile 合入入口、四份 deviceTypes、无 web_engine/electron 遗留模块）+4 变异，主跑/自检 rc=0；`tools/check-theme-write-queue.mjs` 手机端 `writeSettingPath(` 仅允许 `PIAI_SETTINGS_NS`（不得写桌面外观命名空间）+新变异 +修复 Host 世代递增自检锚点，主跑/自检 41 变异 rc=0；`check-gate-inventory`（776 步/449 tools/510 check）与 `check-tools-syntax`（591 脚本）rc=0；原包离线 10 门禁转绿；`check-ai-disclosure-scope` 仍 rc=1（`.50` 待维护者评审），env 15 不变 **R243**：`check-arkts-entry --clean` rc=0（0 error），tablet/phone `devecocli build` 均 rc=0，tablet HSP→HAP 覆盖安装成功；静态门禁 13 项 rc=0（hover-policy、workspace-a11y、immersive-material、workspace-tokens、dual/triple-shell-parity、gate-inventory、tools-syntax、store-readiness、theme-write-queue、conversation-a11y、ui-pane-models-r56、ui-pickers-r55）；`check-ai-disclosure-scope` 仍 rc=1（`.50` chat `8c5aa356…`/conversation `17e8e3a9…` 未登记 REVIEWED，待维护者评审，不绕过）；env 15 未清。证据 `dist/acceptance/20261224-r243-gates/`、`20261224-r243-gates2/` |
| 7 跳过物理旋转/PC 发布 Profile | 保持跳过 | 无需动作；不计为通过。 |

### P3 本次落地（r202-perf，基线 2ea32fc1）

- 离线门禁 `tools/check-p3-performance-redundancy.mjs`（主跑 + `--self-test` 12 个变异体判红）：守住冷启单飞、长历史 LazyForEach 稳定键与行/cell 缓存、切会话订阅回收、管理槽单共享面与隐藏停表/空态卸载、侧栏双闸、镜像关闭态零 Web/零订阅。
- 真机采集清单与只读采集器：`docs/P3-PERF-MEASUREMENT.md`、`tools/measure-device-perf.mjs`，用于在平板 7ZU0226403000317 上取首帧、稳态/滚动 CPU、RSS、挂载计数与回收表现；阈值为初始基线，需首份真机剖面校准后再固化门禁。
- 源码审计结论：四条路径的重复扫描/重建/订阅/多余承载面在基线已由既有缓存、复用与撤销逻辑覆盖，本轮未改动 ArkTS 行为，也未改动 `hostcore`；若后续改核心树/配方，须先重打核心容器并检查单容器与资源同步。
- **R204 真机基线**：修复 `measure-device-perf.mjs` 的 `opts` 透传与 stat 字段偏移后，在平板 `7ZU0226403000317` QA 包采集：冷启采集 `readyDelayMs=10341`（持久日志旧标记，仅记录不作真首帧）、稳态 RSS 均值 751–821 MB、CPU 均值 52.5–60.5%（含 3 个 QA 探针，高于 8% 初始阈值）；采集器仍待改进首帧口径，性能待关闭探针/真实客户端与滚动切会话续测。证据：`dist/acceptance/20261221-r202-device/perf-r204/perf-r204-summary.md`。
- **r205-p3 采集器增强（离线，未连设备）**：冷启就绪改为启动前记录日志基线、只在本次新增内容上匹配（`--strict-ready` 基线无效不判就绪），旧 READY 行不再误报；新增 `--phase scroll` 经 `uitest uiInput swipe` 按可配置节奏滚动并采样 CPU/RSS 均值/峰值/样本；session-switch 统计四类槽位挂载计数并以 `--switch-action` 标明人工切换（不伪造真实切换）；采集器自带纯函数 `--self-test` 覆盖增量匹配、严格模式、样本统计、阈值判定与布局计数。离线门禁主跑 + 12 变异自检通过；滚动 / 切会话真机剖面仍待上设备复测。

本清单已补记截至 R204 的可见证据：R196–R204 的离线实现与真机正例见上表；R203 补 R200 常驻侧栏行、R204 补纯右槽 ready 修复 + 右坞真实附件/引用载荷 + 中文提交、R198 outline 真实 DOM 原生镜像渲染、合并 R198/P1.1/P1.2 三个独立工作树提交并取得 P3 首份真机剖面与采集器修复（`dist/acceptance/20261221-r202-device/`）。R204 结束已通过插件页卸载并重启核验：`@local/dsh-r202-probe`、`@local/r203-dock-probe`、`@local/r203-r198-outline-probe` 均不在已安装列表，`@local/dsh-deveco-code` 与 `dsh-hooks` 保留，未卸载应用/清数据；设备自建测试附件 `r201-attach-probe.txt` 已删除。鼠标滚轮/实体键盘、P1.1 内联授权、P1.2 真机逐屏配对、P2 原包矩阵、两处原版回退真机前置条件与 R199 扫光帧率仍待补，不将离线门禁等同于真机验收。

2026-12-22 同步 `origin/main`（e483af0d，1.2.1 / 1010042、core dshm.47）并解决 63 个冲突；补齐 resfile host app 放置、修复 `dshm-user-rows.js` `keyOf` 未定义与跨 HAP ResourceStr 解析问题后，tablet/phone 构建成功，QA 包已同批安装 HSP/HAP 覆盖更新且真机进程/render 正常，首页与插件页截图/布局见 `dist/acceptance/20261222-main-merge-smoke/qa-home-ok.png`、`qa-layout-ok.json`，记录见 [交接](HANDOFF-20261219-main-merge.md)「同步源仓库 origin/main（2026-12-22）」。清单剩余真机/配对/性能项未因同步改变状态。

### R205 续推补记（2026-12-22 第二轮）

- **P2 离线红门**：R1–R10 十个门禁主跑与 `--self-test` 本轮均退出 0；报告 `dist/subagents/p2-redfix-report.md`。Windows 下 R1/R6 链接/事务场景因 `cpSync` 不能保留 junction/symlink 跳过，需 OHOS/Linux 复跑；56 门全量未重跑。R3 仍留 2 个 `PLUGIN_MIGRATION_PENDING`（host-switch、remote-pc-entry），属迁移缺口而非假绿。§三矩阵仍不勾，因原包真机 8 类生命周期（真实安装落位、ArkWeb 渲染、真实消息/动作、启停显隐与桥接卸载、卸载清理、冷启性能、多窗恢复、凭据/网络）未闭环。
- **P3 优化与首帧**：`WebClipboard.ets` 垫片静止不再 900ms 全树扫描（静态/事件门控 + 5 拍兜底），`tools/check-web-touch-scrollbar.mjs` 主跑/自检 0（新增 2 变异体）；`measure-device-perf.mjs --first-frame` 新增首帧标记解析，`measure-cold-start-frames.mjs` 新增录屏帧检测及自检；相关 14 项脚本 PASS。本轮 tablet 重装后真机复测：steady CPU 均值 `45.3%`/`39.4%`（仍判红，未优于旧基线 `29.1%`）；scroll 主区峰值 `45.5%`、右坞长历史峰值 `56.2%`（旧 `60.3%`，仍高于 25% 阈值）；`cold-start --first-frame` 得 `readyDelayMs=567`（persistent log）而 `firstFrameMeasurement=marker-not-found`，本机无 ffmpeg 未做录屏抽帧。证据 `dist/subagents/p3-opt-report.md`、`dist/acceptance/20261222-p3-opt/perf/`。冷启首帧未被直接测到，性能预算未闭环。
- **R201 probe2 真机与本地 Host**：`@local/r205-r201-probe2` 经 storage 路径成功安装启用；① 主栏草稿落字 `insertOk:true`、`insertTextLen:24` 且可见 `R201-PROBE2 草稿落字（独立草稿通道）`；② 桥无受控组字态 API（`preeditApiPresent:false`），DOM 合成 composition 不触达原生输入，替代断言为真实中文 IME 真机臂；③ 目标 `session-5ce…` 切入右坞会话并显示该会话绑定；S5 右坞提交桥 `capture ok→submit accepted`、`ok:true,reason:"submitted"`、Host 发 `/api/session/prompt`，但 provider 无 API key 失败而保留草稿，成功清场仍缺可用 provider。证据 `dist/qa-probe2-draft.json`、`qa-probe2-comp3.json`、`qa-probe2-dock-panel.json`、`qa-probe2-s5submit-newhap.json`；报告 `dist/subagents/r201-probe2-localhost-report.md`、`p2-local-loop-report.md`。探针已卸载并重启核验不在插件列表，导入源目录 `plugin-imports/r203-dock-probe` 受 hdc shell 权限限制未删除。
- **P1.1 / P1.2 补帧**：最大化浅色真实插件列表已重新抓取覆盖；另拍设置模态浅/深、g1 根菜单（含两条回退入口）、g2 guide/files、g4 会话空态（含右坞 hello-r204，非纯 hero）；P1.2 最大化配对 9 对 = 7 ok + 2 blocked（新增 M9 浅色插件列表 `partial-diff`，均值 5.015、超阈值占比 0.04542），清单与报告在 `dist/acceptance/20261222-p1-2-compare/`、`dist/subagents/p12-compare-report.md`。P1.1 标题/别名/图标/禁用态、回退入口逐项路由、长列表/窄窗/实体键盘/IME、多插件卸载刷新仍未全量完成；P1.2 其他组/状态/窄窗仍缺，§三第 1 项不勾。两处回退真机阻塞与时间线保留仍按原边界。

### R206 补记（2026-12-22，P3 CPU 真机达标 + S2 合成预编辑桥）

- **P3 真机达标**：QA 平板 `7ZU0226403000317`，tablet HAP+HSP 覆盖安装（`build-p3-1.log`）。根因 `DesktopFrameSampler` 在 `BuildProfile.DEBUG` 无条件武装，`displaySync` 每帧回调使主线程静置 16–19%、260 次 context switch/s；改为 `--ps dshFrameSampler 1` 显式 opt-in，默认关闭，`check-desktop-frame-sampler` 主跑/自检（8 变异）通过。干净隔离 Host + 12 轮长历史会话真机复测：steady **1.8%**≤8%、scroll 峰值 **24.3%**≤25%（同环境修复前 28%/33.4%；旧 r205-clean 29.1%/60.3%）；外部 Host PC 0.6%，合计 2.4%。证据 `dist/acceptance/20261222-r206/perf-p3-clean/`、`perf-p3-ext/`、报告 `dist/subagents/r206-p3-final-report.md`。遗留：首帧 marker-not-found 未直接测；RSS/切会话/保活预算未重测；旧本地 Host profile（含历史诊断会话/插件）schedule steady 11.4%，需干净 profile 复验；probe2 存在时 scroll 33.4%（插件 1.2s 更新高度触发 surface 轮询，非产品干净基线）。
- **S2 合成预编辑桥真机正例**：`InputOverlayProxy` 新增 `setInputRightPreedit(active)`，`DesktopNativePluginSurface`/`DesktopConversationPane` 接线，`check-bridge-methodlist`/`check-native-plugin-surface` 主跑+自检通过；外部隔离 Host（`dshHost/dshToken`，`DSHM_HOME=...\dsh\home`、`DSHM_FS_SCOPE=off`）安装 `@local/r205-r201-probe2 0.3.0` 后，主 composer 槽点②真机 hilog：`bridgeMethods` 含 `setInputRightPreedit`，`capturedBefore=true`、`preeditOn=true`、`captureDuring=0`、`submitDuring=false`、`preeditOff=true`、`captureAfter=84`、`submitAfter=true`，随后会话 A 出现发送文本「R206 合成预编辑提交后发送验证」。证据 `dist/acceptance/20261222-r206/comp-log.txt`、`sA-max.png`。S4 跨右坞会话重放/延迟与 S5 右坞成功清场尚未完成（dock 目标会话按钮受 Cordis `ctx.sidebarRight` 注入读取失败，探针补 `ctx.reflect.get` 后待 Host 重启复测）。`hostcore/app/main.js` 同步修复 `activeTasks/taskActive` 作用域崩溃并已进本轮 HSP。
- **P3 收尾说明**：全量 56 门未重跑（本轮仅跑受影响 5 门 + 桌面帧采样器自检）；`tools/perf/analyze-screenrecord.py` 已新增并通过 `--self-test`，R199 真机录屏抽帧未做。
- **P2 原包真机生命周期（dsh-context）**：本地原包 `/dsh-context-0.95.0` 经 `hostcore/app/dshm-installer.js` 落到隔离 Host profile，重启 Host 后 `pluginManager/listBundles` 显示 `dsh-context enabled=True`；QA 平板冷启侧栏出现「上下文洞察」，点击后 ArkWeb 原生面板完整渲染 Token/耗时/项目/技能/工具/命令/会话统计（`p2-10`、`p2-11`、`p2-17-maximized.png`）。`setBundleEnabled false` + 重启后入口消失，`true` 后恢复；本地副本版本提到 `0.95.1` 重装后磁盘版本为 `0.95.1` 且面板正常；`removeBundle` 后 `node_modules/dsh-context` 清除、重启侧栏入口消失；各步均 force-stop/start QA 冷启并验证窗口恢复。证据 `dist/acceptance/20261222-p2-lifecycle/`、报告 `dist/subagents/r206-p2-lifecycle-report.md`。遗留：QA 插件页 UI confirm 对 action-cards 样本仍报 `not-bundle`（inspect 成功，Host 安装器直接调用成功；根因未清）；`dsh-context` 仅单包、真实模型消息动作与多插件并存未测，§三第 3 项仍不勾。


### R207 补记（P2 not-bundle 根因 + 多插件并存）

- `action-cards` `not-bundle` 根因：上游 `resolveBundleDir` 安装锚点（核心）优先于 profile，核心 rc.4 的 `@deepseek-ai/dsh-client-ui-action-cards` 无 `dsh.bundle`，与本地 alpha 组合包同名冲突；非安装器落位失败。干净包 `dsh-context@0.95.1`、`@dr-co/dsh-assistants@0.9.15` 经同一 `pluginManager/installBundle` RPC 均 `enabled:true/application:applied`，双包并存后 QA 冷启侧栏「上下文洞察」正常（`dist/acceptance/20261222-p2-lifecycle/p2-18-multi-plugin.png`）。报告 `dist/subagents/r206-p2-lifecycle-report.md`。真实模型动作/非零 Token/事务回滚仍缺。

### R207 P3 补测与清理

- 冷启 `readyDelayMs=626ms`（persistent-log 增量就绪标记，`firstFrameMeasurement=marker-not-found`，首帧直接测量仍未闭环）；证据 `dist/acceptance/20261222-r207/perf-cold/perf-2026-12-22T09-50-42-156Z.json`。
- 隔离 Host 干净 profile 同时启用 `dsh-context@0.95.1` + `@dr-co/dsh-assistants@0.9.15` 时 landing 稳态 CPU **7.7%**（≤8%），证据 `dist/acceptance/20261222-r207/perf-steady-multi/perf-2026-12-22T09-51-03-505Z.json`；滚动峰值/RSS/切会话/保活预算仍未重测。
- 设备遗留探针导入目录 `plugin-imports/r203-dock-probe` 已 `rm -rf` 清理并复查不存在。报告 `dist/subagents/r207-p3-cleanup-report.md`。



### R210 补记（P1.1 刷新修复 + S4/S5 工程复测）

- **P1.1 代码修复**：`DesktopWorkspaceData.ets` 在 `EVENT_PLUGIN_MANAGER_CHANGED` 分支新增 `conversation.invalidateCommands()` 与 dock 会话命令目录作废，补齐插件启停/安装后命令目录缓存不刷新的缺口；`devecocli build --product tablet` 退出 0（`dist/acceptance/20261222-r208/build-tablet-r210b.log`），HSP/HAP `install -r` 覆盖安装 QA 成功并启动。另核对 `DesktopMainConversationHost` 的 `pluginEpoch` 已由调用方传 `skinPluginManagerEpoch`，未改该链路。probe3 OFF→ON 同会话恢复仍需按 Host HMR/重启条件真机复核。
- **P1.1 其他阻塞（最小证据）**：窄窗无系统 CLI 通道（无 `wm`/`windowmanager`、`devecocli ui window` 仅 list，需人工分屏）；方向键/Tab/Enter 失效因 `DesktopCommandPalette.ets` 根 Column/List 未挂 `onKeyEvent`、焦点停在 `rootWebArea`（建议面板根补键盘事件并在 onAppear 请求焦点）；设备本地 probe3 落盘被 shell 权限与 `stageLocalPackage` 限制拒绝；两回退槽缺授权 browse/投屏帧源。
- **R201 S4/S5 R210**：probe2 三处副本改为循环尝试全部右坞 kind（SHA256 前 16 位 `0B7906FD8E282C0B`），真机日志出现 `triedKinds` 11 项与 `firstSuccessKind`；但 A 捕获成功后切 B2 时 11 种 kind 均返回 false、`openTabInResult:false`，右坞类别表未采纳主栏合成会话，S4 仍阻塞。S5 起本地 mock（`127.0.0.1:39111`，OpenAI+Anthropic 双线路），外部 Host 注入 `DEEPSEEK_BASE_URL`/`DEEPSEEK_API_KEY` 后 `credentials/describe` 显示 `configured:true, source:env`，真机桥提交 `ok:true/reason:"submitted"`，但 Host turn 因 `Cannot find the native Koffi module` 失败（核心仅带 linux/openharmony `.node`，缺 win32/x64），mock 未收到 Host 请求，成功清场仍未正向验证。证据 `dist/acceptance/20261222-r208-s4s5/`，报告 `dist/subagents/r208-s4s5-report.md` §15。

### R211 补记（P1.1 键盘焦点/窄窗/启停刷新 + S5 mock 成功 + S4 根因）

- **P1.1 代码修复（已构建真机复验）**：`DesktopCommandPalette.ets` 根 Column 补 `.focusable(true)` + `.onKeyEvent(containerKey)`，commands/reference 的 Enter 在容器内直接确认当前高亮行（drill 行走 `onDrill`），方向键后焦点环跟随高亮行，model/permission 挂载后聚焦搜索框；`DesktopConversationPane.ets` 两个 bindPopup 改为 `focusable: true`；新增 `tools/check-palette-keyboard-focus-r211.mjs`（主跑 + 6 变异体自检）并登记 `gates.yml`。tablet 构建退出 0（`dist/acceptance/20261222-r208/build-tablet-r211b.log`），HSP/HAP `install -r` 覆盖 QA 成功。真机 `uitest uiInput keyEvent` 使用 HarmonyOS keycode：`2013` 方向下移高亮（文件→目标）、`2054` Enter 选中目标并出现「输入目标，智能体将持续执行」、`2049` Tab 选中、`2070` Escape 时 QA 窗口被系统关闭（未证明面板消费 Escape，遗留）。
- **P1.1 启停刷新真机闭环**：外部隔离 Host `pluginManager/setBundleEnabled` 对 `@local/r208-p11-probe3` OFF 后重开菜单，`r208-alias/探针图标样例` 消失（`r211-palette-off-reopen2.json`）；再 ON 后同会话重开菜单恢复两条探针行（`r211-palette-on2.json`/`.png`）；force-stop/start QA 冷启后重开菜单仍同时见 probe3 两项与 probe2 容器/探针选项甲（`r211-cold-palette.json`/`.png`）。修复依赖 `DesktopWorkspaceData.ets` 插件管理事件 `invalidateCommands()`（上轮 `e117c746`）。
- **P1.1 窄窗真机证据**：用 `uitest uiInput drag` 拖标题栏到左缘得到分屏（窗口内容 bounds `desktopSlashComposer [547,974,1898,1073]`），再拖右边框缩窄并移动，宽约 1660px（`desktopSlashComposer`/`desktopComposerSubmit` 右界约 1659），侧栏收成图标栏；证据 `r211-split-layout.json`、`r211-narrow2.png`、`r211-narrow2-layout.json`。
- **R201 S5 mock 打通（Host 层成功）**：外部 Windows Host 已在隔离镜像 koffi 3.2.1 中补入 `build/koffi/win32_x64/koffi.node`（3.3.1 二进制，SHA256 `072EFA48…`），4 个 wrapper 放宽主版本闸门；重启后 `host-ready.json` 记 `koffi ok:true`。mock `mock-llm-server.mjs` 补 `/v1/messages` 路由后，`session/prompt` RPC 成功（`accepted:true`），mock 日志收到 Host `/v1/messages` 请求并返回 SSE，Host `dshm-host.log` 记 `task-state: turn/end reason=completed turn=2`；QA 真机会话渲染用户消息「R211 mock success test」与 mock 固定回复（`r211-mock-layout.json`/`r211-mock-now.png`）。注意：koffi 与 mock 修改仅在 gitignored 隔离中间产物/证据脚本，产品重打包前需还原 wrapper 严格版本闸门或把 win32 overlay 移到测试入口。真机右坞提交成功后的草稿/附件清场与 actions 重建清场尚未验证。
- **R201 S4 仍阻塞**：根因定位为 Web 右坞 `adopted` 采纳表仅由 `rightbar.session` 槽位 store 工厂写入，混合 ArkTS 壳的主栏合成会话不挂该槽位，`actionsFor(B)` 为 `undefined`，11 种 kind 的 `openTabIn` 全部静默 no-op（探针已加 `mountedSession/adoptedKeys/targetAdopted/targetHasActions/rightKeys` 诊断字段）；产品侧补丁本轮未落，replay/delayed/submit 仍无正例。详见 `dist/subagents/r208-s4s5-report.md` §16。
- **P1.2 状态矩阵准备**：产出 `dist/acceptance/20261222-r211-p12/` 全量 672 格矩阵、配对清单与采集/校验脚本（0 error/warning）；真实交互态/窄宽视口/子菜单预览/C 类后端态仍待真机补采，§三 1–6 仍不勾。

### R212 补记（Escape 面板消费修复 + §三重评）

- **P1.1 Escape 修复**：`DesktopCommandPalette.ets` 根 Column 增加 `.onKeyPreIme((event) => this.containerKey(event))`，使焦点在面板/浮层时 Escape 在 IME 之前被 `paletteKey` 消费，不再冒泡到系统窗口关闭动作。真机 `uitest uiInput keyEvent 2070` 复验：菜单打开时 `openPalette=1`；Escape 后 `afterEscPalette=0` 且窗口 `217 dshmstartupqa0` 仍在 `ui window list`，截图 `dist/acceptance/20261222-r208-p11/r212-after-esc.png`；tablet 构建日志 `build-tablet-r212.log`，HSP/HAP 覆盖安装成功。静态门禁 `check-palette-keyboard-focus-r211.mjs` 通过。
- **§三 1–6 重评**：仍全部不勾。1（成对截图）：P1.2 672 格矩阵与脚本已备，但交互态/窄宽视口/子菜单预览/C 类后端态真机帧仍缺；2（窗口）：R211 已取得分屏与窄窗约 1660px 真机证据，但常宽/浮窗/恢复全链路与 256–768 对照未齐；3（原包生命周期）：`dsh-context`/`@dr-co/dsh-assistants` 安装/启停/升级/卸载/并存与 probe3 刷新正例已有，但 action-cards 同名冲突、真实模型消息动作/事务回滚、S4 跨右坞重放与右坞提交清场仍缺；4（沉浸材质）：真机逐屏遮挡/命中/材质未验；5（性能）：CPU 稳态/滚动达标，首帧直接测量、RSS、切会话/保活预算仍未闭环；6（回归）：全量 56 门未重跑且存在既有失败。
- **R201 S4 未决**：仍为 `rightbar.session` 槽位未为主栏合成会话 `store.create/adopt` 导致 `adopted` 缺项、`openTabIn` 静默 no-op；本轮未落产品侧补丁，无 replay/delayed/submit 正例。S5 Host/mock 成功链路已在上节记录，真机右坞提交后的草稿/附件与 actions 清场正例仍待 S4 解开后验证。

### R213 补记（S4 右坞合成会话惰性采纳补丁）

- **S4 产品侧补丁**：`hostcore/app/dshm-runtime-fixes.cjs` 新增 `patchSidebarRightLazyAdopt`，在启动期对 `@deepseek-ai/dsh-client-ui-sidebar-right/lib/client.js` 幂等注入：控制器暴露 `fallbackStore=store`；`openTabIn(sessionId,kind,options)` 在 `actionsFor(sessionId)` 为 `undefined` 时调用 `fallbackStore.create(sessionId)` 触发既有 `create→adopt` 注册，再重取 actions 并正常 `placeTab`。隔离核心已应用（`fallbackStore` 标记存在，`node --check` 通过），`node tools/check-core-openharmony-patches.mjs` 输出 **279 passed / 0 failed**。tablet 构建 `build-tablet-r213.log` 退出 0，新的 HSP/HAP 已覆盖安装 QA。
- **验证边界**：本轮仅完成代码级补丁、核心树应用与门禁；外部 Host 重启后 QA 探针面板在窄窗下点击目标输入/③ 后面板消失，未取得 `openTabInResult=true`、切 B 或 replay/delayed/submit 的新 hilog/截图，因此 S4 仍不能判通过、§三仍不勾选。S5 Host/mock 成功链路沿用 R211 证据；真机右坞提交成功清场与 actions 重建清场未验证。P1.2/P2/P3 剩余项与全量 56 门本轮未推进。

### R214 补记（S4 openTabIn 返回 true 真机复验）

- **补丁增强**：`patchSidebarRightLazyAdopt` 在成功 `placeTab` 后返回 `true`、失败返回 `false`；重打/重启 Host 后抓取实际核心 bundle 确认含 `fallbackStore` 与 `return true}return false}`。
- **真机结果（外部隔离 Host + QA 窗口 221）**：输入目标 `session-c3ab4eec-017b-4533-ad14-e89ede1a9c26` 点“③ 右坞切会话”，hilog 记录 `openGlobalPresent:true, openResult:true, openTabInResult:true, firstSuccessKind:"guide", triedKinds` 全 true、`mountedSession=session-c3ab…`（证据 `dist/acceptance/20261222-r208-s4s5/r216-hilog.txt`）。但截图 `r216-after-dock.png` 主栏标题/消息仍为 A `session-7c0786…`，且诊断字段 `adoptedKeys` 在循环前取样仅含 A、`rightKeys:[]`，说明 openTabIn API 层面已成功返回但可视会话切换/右坞页签呈现仍未完成；跨右坞 replay/delayed/submit 正反例未验证，S4 仍不判通过。S5 右坞提交清场、P1.2/P2/P3 与全量 56 门本轮未推进。

### R215 补记（S4 真实 UI 路径“在右侧打开”真机正例）

- **方法**：QA 最大化后侧栏展开 workspace，主栏为会话 A `session-7c0786…`；长按另一会话行 B `session-c3ab4eec…` 弹出上下文菜单（`r217-ctx2.json`），点击「在右侧打开」（首次点击未生效，确认主栏 sessionId 与目标会话关系后重试成功）。
- **真机结果**：右坞打开，布局出现 `desktopOpenOriginalSessionPanel "原版会话面板"` 与工作目录 `D:\Temp\dshm-r206-host\dsh\home`，主栏仍保持 A 的「R211 mock smoke from RPC」消息，形成主栏 A + 右坞 B 面板同屏（`r217-after-open-right.json`、`r217-after-open-right.png`）。说明真实 UI 会话菜单路径可在混合壳打开目标会话右坞面板。
- **未完成**：右坞 B 的跨右坞 replay/delayed/submit 正反例未执行；S5 右坞提交成功后的草稿/附件/actions 重建清场、P1.2/P2/P3 与全量 56 门本轮未推进，§三仍不勾。

### R218 补记（S4 右坞 B 面板展开，跨右坞正反例仍未执行）

- 在 R215 主栏 A + 右坞 B 基础上点击 `desktopOpenOriginalSessionPanel "原版会话面板"`，右坞 B 展开为原生会话环境/上下文面板：显示 `workspace D:\Temp\dshm-r206-host\dsh\home`、`上下文 22 / 1.0M tokens (0.0%)`、`增量 0 工具 0 命令 0 技能 0 子 Agent`，带「关闭」按钮；主栏仍保持 A（`r218-right-panel.png`、`r218-right-panel.json`）。这证明真实 UI 路径可让主栏 A 与右坞 B 会话面板同时呈现。
- **未完成**：探针2 面板在该状态下未出现在布局中（布局只余主栏 `desktopComposerCommands`），未能点击捕获/重放/延迟/提交按钮；因此一次性令牌跨会话重放拒绝、延迟旧目标撤销与 S5 成功清场仍未取得真机正反例，S4/S5 不判通过。P1.2/P2/P3 与全量 56 门本轮未推进，§三仍不勾。

### R219 补记（S5 右坞带载荷提交成功 + S4 重放/延迟正反例）

- **形态**：主栏 A `session-7c0786…` + 右坞 B（native dock 原版会话面板关闭后回到可显示探针的形态，右坞仍显示 `desktopOpenOriginalSessionPanel`）；探针2 面板在主栏 composer 可见。
- **S5 成功提交（带载荷）**：点击“捕获快照”取令牌后点击“提交（带附件/引用载荷）”，hilog 记录 `source:"fresh", mode:"valid", bridgePresent:true, snapshotLen:85, payloadLen:171, ok:true, reason:"submitted", captureSession:"session-7c0786…", captureRevision:13`（`r219-hilog2.txt`）。随后 Host mock 日志记录 `/v1/messages` 请求（含 `x-deepseek-harness-session-id: session-7c0786…`），Host 日志 `task-state: turn/end reason=completed turn=3`，真机主栏出现消息气泡「R205/R201 探针：右坞独立提交动作（附件/引用）」且布局中无“已恢复上次草稿”提示（`r219-after-submit2.json`/`.png`）。
- **正反例**：提交后点击“重放过期快照”，hilog 记录 `source:"replay", ok:false, reason:"replay-rejected"`（`r219-replay-hilog.txt`）；将延迟输入设为 900 后点击“延迟提交”并立即点击“① 草稿落字”改变草稿修订，hilog 记录 `source:"delayed", ok:false, reason:"stale-rejected"`（`r219-delayed-hilog.txt`）。说明一次性令牌重放与延迟旧令牌均被拒发。
- **边界**：本轮提交目标捕获自 session A（主栏），未在右坞 B 的独立 composer 上用 B 令牌执行提交/重放；附件引用与 actions 重建后的清场只核对到主栏草稿恢复提示消失与消息气泡生成，未逐项核验附件/引用暂存区与 actions 重建终态。P1.2/P2/P3/全量 56 门仍未推进，§三保持不勾。

### R220 补记（S4 收口到右坞 B 自身：真实右坞 B 探针 + replay/delayed/submit）

- **右坞 B 形态**：先经外部 Host RPC `session/prompt` 给空白会话 B（`session-c3ab4eec…`）写入一条消息使其在侧栏常驻，主栏切回 A（`session-7c0786…`），侧栏长按 B 选“在右侧打开”。真机布局出现 `desktopDockPane-0` / `desktopDockChat-session-c3ab4eec…` 与右坞内探针2 面板 `会话：session-c3ab4eec-017b-4533-ad14-e89ede1a9c26`，主栏 A 保持 `R211 mock smoke from RPC` 及既有消息气泡不变（`r220-rightB-open.json/.png`、`r220-B-final-layout.json/.png`）。
- **右坞 B 提交正例（无载荷）**：在右坞 B 输入草稿 `R220-B-second` 后点“捕获快照”再点“提交（无载荷，两参兼容）”，hilog：`source:"fresh", ok:true, reason:"submitted", captureSession/observedSession 均为 session-c3ab4eec…`（`r220-B-nopayload-hilog.txt`）；mock 日志收到 `/v1/messages` 且 `x-deepseek-harness-session-id: session-c3ab4eec…`；右坞 B 出现消息气泡 `R220-B-second`（`desktopUserMessage-ev-33`），B 的 composer `RichEditor#desktopComposerFocus-2` 清空，未见“已恢复上次草稿”；主栏 A 无新增/改动（`r220-B-nopayload-layout.json`）。
- **右坞 B replay/delayed 反例**：提交后点“重放过期快照”，hilog `source:"replay", ok:false, reason:"replay-rejected", captureSession:"session-c3ab4eec…"`（`r220-B-replay-hilog.txt`）；将延迟设为 2000ms 后点“延迟提交”并立即点“① 草稿落字”改变草稿修订，hilog `source:"delayed", ok:false, reason:"stale-rejected", delayMs:2000, captureSession:"session-c3ab4eec…"`（`r220-B-delayed-hilog.txt`）。
- **边界**：右坞 B 使用“带附件/引用载荷”时桥返回 `ok:true`，但 Host/mock 未收到请求且 B 草稿未清空；无载荷提交正常。附件/引用载荷在右坞独立提交路径仍待修复与复验，S5 的“右坞成功清场（含附件/引用）”尚未勾选；P1.2/P2/P3/全量 56 门本轮未推进，§三不勾。
- **R220 追加核对**：主栏 `onInputRightSubmit` 实际签名为 `(text: string) => boolean`（`DesktopWorkspace.ets:15688` 调用 `sendComposerPayload(text)`），未消费 `payloadJson`；因此 R219 主栏“带载荷成功”仅能证明文本提交与草稿清空，不能证明附件/引用载荷被 Host 接收。右坞路径虽解码载荷，但直接合并探针合成的 `r205-receipt-1` 附件后提交，Host/mock 未产生请求；S5 带附件/引用清场仍未闭环。

**R220 证据同步（2026-12-22）**：S4 已在真实右坞 B（`desktopDockChat-session-c3ab4eec…`）完成无载荷提交成功、replay 拒绝、delayed 2000ms stale 拒绝，主栏 A 保持不变的 hilog/布局/截图见 `r220-*`。S5 带附件/引用载荷仍未闭环：主栏 `onInputRightSubmit` 仅接收文本；右坞载荷路径合并探针合成附件 `r205-receipt-1` 后未产生 Host/mock 请求且未清场；仅无载荷提交清场成立。P1.1/P1.2 清单已同步 R220 证据（`dist/acceptance/20261222-r211-p12/device-checklist.md` §8）。§三 1–6 当前仍不勾：状态矩阵真机补帧与 compare-pairs、P2 同名冲突/真实模型动作/事务回滚、P3 首帧/RSS/切会话/保活预算、全量 56 门重跑均未完成。

### R221 补记（P2 action-cards 同名冲突运行期补丁 + mock 非零 Token + 事务回滚门禁）

- **运行期修复**：`hostcore/app/dshm-runtime-fixes.cjs` 新增 `patchBundleProfileFallback`（:187–213，在 `patchCoreRuntimeFixes` 注册 :226）。改写上游 `dsh-app-boot` 的 `resolveBundleDir`：锚点/profile 任一副本声明 `dsh.bundle` 即返回该副本；都没声明时退回首个存在目录（上游行为不变）；核心自带 bundle 仍优先于 profile（安装优先契约不变）。补丁幂等、fail-open 不阻断宿主。
- **门禁与离线测试**：新增 `tools/check-runtime-fixes-anchors.mjs`（主跑 + `--self-test`，4 条变异：基线全绿、锚点删除判红、幂等 marker 分支不红、合成上游副本全绿），已登记 `gates.yml:3347–3353`。离线解析器 `dist/acceptance/20261222-r221-p2/r221-resolver-test.mjs` 四语义 PASS：A 核心纯客户端行遮蔽同名 profile bundle ⇒ 回退 profile；B 核心自带 bundle ⇒ 优先核心；C 两边都无 bundle ⇒ 退回核心锚点；D 核心锚点缺失 ⇒ 返回 profile。
- **隔离 Host 核对**（PID 2308，端口 32921，home `D:\Temp\dshm-r206-host\dsh\home`，mock 39111）：`pluginManager/inspect` 识别本地 `@deepseek-ai/dsh-client-ui-action-cards@0.2.3-alpha.3` 组合包 `bundle:true`；`pluginManager/installBundle` 越过原 `not-bundle` 判定点，被宿主可信链接根策略拒绝（`operation-error`：「指定目录不是此宿主可用的插件目录链接」）。该策略在 `dshm-installer.js:1539–1543` 的 `catalogLinkDirectory`，`trustedCatalogLinkRoot()` 仅在核心树是源码 checkout 时返回 packages 根；发布解包安装无 checkout ⇒ 根为 `undefined`。属独立宿主安装策略，非本轮补丁回归；本地 link 安装在发布形态下仍不可用（OHOS/Linux 宿主另核）。
- **真实 `/v1/messages` 非零 Token**：新建会话 `session-f478e1e8-ac92-4b93-a806-4994283b4550`，经 `session/prompt` 提交后 mock 收到 `/v1/messages`（`mock-llm-requests-tail.jsonl`）；会话投影 `tokenUsage` = `uncachedInputTokens:1 / outputTokens:2 / cacheReadTokens:0 / cacheWriteTokens:0`，`sessionStats` turns 1 / steps 1 / decodeTokens 2，助手回复为固定 mock 文本。
- **消息动作**：既有 r220 GUI 快照（`r220-gui-actions-and-usage-reference.json`）见助手回复操作条 `desktopReplyCopy/ Like/ Dislike/ Fork/ ReadAloud/ Share/ OriginalActions-<id>` 与用户侧 `desktopUserCopy-ev-*`，用量标签「用量 3 tok」。本轮为 RPC-only 会话，未逐项点击复制/重试/评分（GUI 被其他子代理占用）；retry 走空 content 续跑路径，反馈事件 `feedback/record`、`feedback/message-put`、`llm/retry` 已在会话库事件面登记。
- **事务失败回滚门禁**：`check-manager-catalog-transaction` 6 类正反例 PASS（disabled / stale / stale-source / remove-failure / install-failure / wrong-outcome）；3 类链接场景（same-version-link / link-failure / no-advertisement）因 Windows 宿主不能在事务备份中原样保留链接而 ENVIRONMENT LIMITED 跳过，OHOS/Linux 应全量跑。`check-update-transaction.cjs` 本地生产生命周期 6/6 PASS（remove/new failure/enable-remove/dual-failure/official recovery/success）。`check-core-openharmony-patches` 主跑 279 passed / 0 failed，自检 257 用例 PASS。
- **边界与遗留**：本轮未改 `hostcore/plugins/**`、核心树内容、`core-recipe.json`，按 `BUILD-GUIDE.md` §6.5 不触发重打容器；真实客户端 `com.dshm.dshmclient` 全程未触碰，隔离 Home 数据未清；未提交推送。遗留：发布形态本地 link 安装的可信根开放策略未定；GUI 侧复制/重试/评分点击闭环与右坞带附件/引用清场仍待复测。

**R221 汇总（2026-12-22 并行轮，证据均落盘，未勾项保持不勾）**

- **P1.2 真机补帧**：产出 `dist/acceptance/20261222-r221-p12/`：真机 16 帧，配对 `pairs-r221.json` 672 格 = ok 8 / not-shot 268 / missing-webui 288 / blocked 108，validation 0 error，运行 `compare-pairs.py` 得 `pairs=672 ok=8`（8 对均 partial-diff 或 diff-or-state-mismatch，离线和像素对照）。仍缺 hover/pressed/focused/selected/skeleton、light 主题、narrow/wide 视口、钻取子菜单、文档预览与 C 类后端 5 屏 108 格；§三第 1 项不勾。
- **全量门禁回放**：`dist/acceptance/20261222-r221-gates/`：按 gates.yml 回放 785 次调用（主跑 412 + 自检 373），通过 709 / 失败 76；分类既有基线 10、环境/本机受限 24、新变红待决策 42（资源/手机壳/深色令牌/自检锚点漂移）；本轮修复 5 处（measure 工具 hdc 解析、perf 工具 deveco 路径、user-rows 锚点、host-switch 路径、gates.yml 去重登记）并复跑转绿。P2 矩阵口径 56 主跑 + 23 自检复核全过。§三第 6 项不勾（新变红 42 待决策 + 既有 10）。
- **P3**：`dist/acceptance/20261222-r221-p3/`：端侧启动标记 JSONL 读取链路补齐（S3/S3F 首帧），新 QA 包安装后 `marks` 读取到最新 `1797954938318-60649.jsonl`，S3 `load_content_callback` 首帧 102ms（相对 S0）；旧 live QA S3 93ms。稳态主进程 RSS 均值 781487 KB/峰值 788760 KB，后台 9 个 render RSS 合计 2040956 KB，稳态 CPU 均值 29.5%/峰值 85.5%（旧本地 profile 非干净环境，未作达标判断）；切会话 RSS/挂载回收与保活预算未采。§三第 5 项不勾。
- **P2**：action-cards 同名冲突运行期补丁已加并过离线四语义与 check-runtime-fixes-anchors；发布形态本地 link 仍被宿主可信根策略拒（非回归）。真实 mock `/v1/messages` 非零 Token 投影 1/2/0/0 与事务回滚门禁通过；GUI 动作点击闭环未做。§三第 3 项不勾。
- **构建与真机**：R221 tablet 构建 exit 0（`dist/acceptance/20261222-r221-build/build-tablet.log`）；HSP/HAP 覆盖安装成功，QA 新窗口 225 启动并连外部隔离 Host，布局含会话标题与侧栏；真实客户端窗口 `dshclient0` 保留。
- **§三 1–6 重评**：1 不勾（8/672 对，状态矩阵未齐）；2 不勾（窄/浮窗/恢复全链路未完成）；3 不勾（S5 载荷清场 + GUI 动作闭环未完成）；4 不勾（材质/遮挡逐屏未验）；5 不勾（首帧有打点但切会话/保活预算/RSS 干净复验未齐）；6 不勾（新变红 42 待决策）。

### R222 补记（S5 主栏载荷链路接线；离线门禁与隔离 Host 非零 Token 已取证，真机 GUI 动作待设备释放）

- **代码修复**（`entry/src/main/ets/pages/DesktopWorkspace.ets`，desktop-only 主栏回调；phone 壳无此回调）：回调接口 :777 与 NOOP :862 改为 `(text: string, payloadJson?: string) => boolean`；实现 :15802 透传 `payloadJson`。`sendComposerPayload(text, payloadJson?)` :10718 解码载荷、合并本会话暂存附件/引用、做外形校验，先 `setAttachments` 把回执落入暂存供冻结链解析，再 `draftSend.trigger`；非 Submit 臂 `abort` 并把暂存附件恢复为原值，不把合成回执留在用户草稿。四个私有助手：`decodeRightSubmitPayload` :10753（空载荷成立；JSON/长度/条数/字段/类型/边界不符返回 `undefined`）、`mergeRightSubmitFiles` :10800（按回执去重，暂存件在前）、`mergeRightSubmitReferences` :10815（同元组去重、有限偏移校验）、`rightSubmitWellFormed` :10833（回执/名称非空，引用偏移落在草稿文本内）。导入：连接助手 :17、载荷边界常量与类型 :130–131、`DesktopDraftReference` :152。
- **门禁扩展**（`tools/check-dock-plugin-submit.mjs`）：新增 `WORKSPACE_SOURCE` 读取；`staticContract` 增三条主栏契约断言（回调透传第三参、`sendComposerPayload` 接受载荷、解码合并助手在位）；`selfTest` 增两条变异臂（主栏回调丢弃第三参、主栏不合并载荷附件），共 7 臂全部判红。主跑 exit 0，自检 7/7 PASS。
- **离线/回归门禁结果**：`check-native-plugin-surface` 0；`check-runtime-fixes-anchors` 0；`check-core-openharmony-patches` 0；`check-manager-catalog-transaction` 0；`check-update-transaction.cjs` 6/6 PASS；`check-dual-shell-parity` 0（纯共享 ArkTS 文件逐字节一致）。`check-arkts-entry` 初始报 `spawn cmd.exe ENOENT` 系本 shell PATH 缺 `System32`（es2abc 子进程初始化失败），补齐 PATH 后 `CompileArkTS` BUILD SUCCESSFUL、0 error；不得据此报源码编译错误，也不以 codelinter 替代。
- **隔离 Host 证据**（Host `D:\Temp\dshm-r206-host`，端口 32921，home `D:\Temp\dshm-r206-host\dsh\home`，mock 39111）：新建会话 `session-85b0d146-a461-468f-83bb-d09c45b499de`，`session/prompt` 受理；`session/projections` `tokenUsage` = `uncachedInputTokens:1 / outputTokens:2 / cacheReadTokens:0 / cacheWriteTokens:0`，`sessionStats` turns 1 / steps 1 / decodeTokens 2，助手回复为固定 mock 文本；mock 请求日志归档两条 `/v1/messages`（正文 + 标题）。证据目录 `dist/acceptance/20261222-r222-p2/`。
- **未完成与阻塞**：真机 S5 带附件/引用载荷提交成功后的草稿/附件/引用暂存清场，以及 actions 重建后仍清场的正例尚未在设备上跑；GUI 助手消息动作 Copy / Like / Dislike / Fork / ReadAloud / Share / OriginalActions 与用户侧 Copy / 用量标签逐项点击闭环未取证。设备被 P1.2 agent 占用（`dist/acceptance/20261222-r221-p12/` 至 23:21 仍在写，`DONE` 标记缺失），本轮只做离线与隔离 Host 侧核对。探针合成回执 `r205-receipt-1` 在 Host 侧的解析路径未复核；允许合成回执走本地暂存属方案变更，需明确授权后再改。
- **边界**：未改 `hostcore/plugins/**`、核心树、`core-recipe.json`、签名/凭据/版本号与 `docs/HANDOFF-20261214.md`；未提交推送；真实客户端 `com.dshm.dshmclient` 全程未触碰，隔离 Home 数据未清。

**R222 汇总（2026-12-22 并行轮）**

- **P1.2 真机补帧**：`dist/acceptance/20261222-r222-p12/`：25 帧注册真机帧（10 帧本轮新采 ok + 15 帧 B 类缺 WebUI 基线证据），`pairs-r222.json` 672 格 = ok 14 / not-shot 262 / missing-webui 288 / blocked 108；validation 0 error 0 warning；`compare-pairs.py` 输出 `pairs=672 ok=14`（partial-diff 3、diff-or-state-mismatch 11，无 likely-match）。已补 light、hover/pressed（add-menu/模型行）、文档预览、右侧页签、模型/会话头/安装确认/空态等；focused/selected/disabled/skeleton、narrow/wide 真机帧、斜杠菜单/钻取子菜单、guide、toast/tooltip 与 C 类 5 屏 108 格仍拦。
- **P3 首帧与预算**：`dist/acceptance/20261222-r222-p3/`：QA 冷启（force-stop → `aa start`）`firstFrameDelayMs=1111ms`（JSONL S3 `load_content_callback`，相对 aa start 墙钟，阈值 ≤2500ms 内），S3F 1200ms，S0 1016ms；稳态 23 样本 RSS 均值 833318 KB/峰值 834568 KB，CPU 均值 13.8%/峰值 23.4%（初始阈值待观察）；静态切会话（`switchAction=none`, 未真实驱动）3 轮 RSS 波动 −0.1%/−0.2%、挂载涨幅 0；保活三时点主进程全程存活，render 从 4 个轮换下降到 1–2 个不长期驻留。阻塞：真实会话切换未驱动、滚动未采、faultlog 权限受限。
- **P2/门禁**：`dist/acceptance/20261222-r222-gates/`：785 回放调用通过 741 / 失败 44；R221 新变红转绿 33（深色令牌、资源翻译、手机壳/云同步、9 门自检锚点漂移）；残留 6 门 11 调用 + 新现 1（`check-mobile-ui` 与 phone-shell-parity 横滑契约冲突）+ 既有/环境 32 调用。分类见 `report.md`：bridge-parity/cloudsync 旧桩/UsageCard 锚点/Circle-Capsule 判定等均需契约或 UI 决策，未擅改。
- **构建与真机**：R222 工作树 tablet 构建 exit 0（`dist/acceptance/20261222-r222-build/build-tablet.log`），phone 构建 exit 0（`build-phone.log`）；HSP/HAP 覆盖安装成功，QA 新窗口 228 启动连接外部 Host，布局显示 `R211 mock smoke from RPC` 与侧栏；真实客户端未卸载/清数据/强停。S5 载荷主栏代码接线与门禁已过，但真机带载荷清场/GUI 动作逐项点击在本轮仍未闭环（需新包+设备空闲复测）。
- **§三 1–6 重评**：1 不勾（14/672 对，交互态/视口/子菜单/C 类缺口）；2 不勾（未新增窄/浮窗/恢复全链路）；3 不勾（S5 真机载荷清场与 GUI 动作点击、发布形态可信根未闭环）；4 不勾；5 不勾（首帧 1111ms 已测，但真实切会话/滚动/保活预算未齐）；6 不勾（残留 11 新变红 + 1 新现 + 32 既有/环境）。

**R223 补记（2026-12-23 真机动作取证；S5 合成载荷仍被 Host 拒收）**

- **真机环境**：设备 `7ZU0226403000317`，QA 窗口 228（`com.dshm.dshmstartupqa`）连接隔离 Host 32921、mock 39111；真实客户端 `com.dshm.dshmclient` 未触碰。证据目录 `dist/acceptance/20261222-r223-p2/`。
- **载荷链路复测**：探针 `@local/r205-r201-probe2` 在主栏提交 `valid` 载荷（payloadLen 171），探针记录 `bridgePresent:true / ok:true / reason:submitted / captureSession=observedSession`，说明 R222 主栏 `payloadJson` 透传已生效；但 Host 在进 Agent 收件箱前拒收合成回执 `r205-receipt-1`，UI 提示「发送结果未确认，草稿已保留 / File was not uploaded for this session.」，暂存出现 `探针附件-1.txt TXT 33B` 回执。
- **Host 侧证据**：mock 日志 21 条未增（无新 `/v1/messages`）；`session/projections` 原会话 `7c0786b1` 与 fork 会话 `d6737870` 均为 turns 3、`tokenUsage` input 2 / output 4，无新增 turn；隔离 home 内除探针自带 `evidence-expected.json` 外无该回执的上传注册表。结论：合成回执是探针测试件，Host 从未签发；本轮未为其改客户端/Host 行为（属方案变更，需授权）。
- **GUI 动作逐项取证（回复 `1a0fec94…`）**：Copy 点击无可见弹层；Like / Dislike 均打开「反馈」对话框（分类 chips + 描述 + 提交反馈，已关闭）；Fork 生成继承历史的新会话 `d6737870…`（侧栏标题 `R211 mock smoke from RPC (1)`，新会话草稿为空、历史消息动作条保留）；ReadAloud 打开朗读 minibar（1x 速度 + 播放 + 关闭，已关闭）；Share 打开系统分享面板（华为分享/备忘录/DSHM beta/DSHM/千问/MiniMax Code/全部/复制/小艺帮记/打印，已关闭）；OriginalActions 打开原生助手面板（「有问题的回答」「在上下文视图中查看此轮」「当前无法调用系统朗读」「当前无法调用系统分享」+ 关闭，已关闭）；用户侧 Copy `ev-32` 点击无弹层。动作条与用量标签在布局内核对：两条回复均有 Copy/Like/Dislike/Fork/ReadAloud/Share/OriginalActions + 「用量 3 tok」+ 时间戳 + 「内容由AI生成」；用量 dock「3 轮 3 步 · 667 tok/s · 6 tok · 缓存命中 0%」，上下文表 0%。
- **离线/回归门禁**：`check-dock-plugin-submit` 主跑 0、自检 7/7 判红；`check-native-plugin-surface` 0；`check-runtime-fixes-anchors` 0；`check-core-openharmony-patches` 279/0；`check-manager-catalog-transaction` 0（3 链接场景 Windows 受限跳过）；`check-update-transaction.cjs` 6/6；`check-arkts-entry` 0 error（补齐 System32 PATH 后 BUILD SUCCESSFUL）。
- **未完成与阻塞**：带**真实已上传**附件/引用的提交成功→草稿/附件/引用暂存清空、actions 重建后仍清场的正例仍缺（本轮合成回执被 Host 拒收；真实附件正例沿用 R204 既有证据）。第二条回复 `6db2eb7b…` 动作条已渲染但未逐个点击。允许合成回执走本地暂存、或探针先行 `fileUploads/upload` 取真实回执，均需明确方案授权。
- **边界**：未改 `hostcore/plugins/**`、核心树、`core-recipe.json`、签名/凭据/版本号与 `docs/HANDOFF-20261214.md`；未提交推送；隔离 Home 数据未清。

**R223 汇总（2026-12-23 并行轮）**

- **P1.2 真机补帧**：`dist/acceptance/20261222-r223-p12/`：11 张注册真机帧（9 进 g1–g4 配对，2 C 类旁证 message-bubbles user/assistant dark），`pairs-r223.json` 672 格 = ok 16 / not-shot 260 / missing-webui 288 / blocked 108；validation 0 error 0 warning；`compare-pairs.py` 输出 `pairs=672 ok=16`（partial-diff 3、diff-or-state-mismatch 13、无 likely-match）。已重采 g1-trigger-menu-root idle/selected/disabled、files-navigator、plugin-manager idle/detail、context-menu 等；focused/hover/pressed/skeleton、narrow/wide 真机帧、钻取子菜单/guide/toast/tooltip 与 C 类 5 屏 108 格仍拦（C 类需含交付物/变更集/授权账号/连接器/推理工具卡的隔离样本会话；现 Host+mock 固定回复无法构造）。
- **P3 真实切换/滚动/保活**：`dist/acceptance/20261222-r223-p3/`：真实点击切换 A↔B 3 轮，主进程 RSS 累计 +1.2%（≤15% 通过），每行 Body+Trailing=2（≤3 通过），挂载面 after 8→12→8 无单调爬升（通过）；长历史滚动 RSS 均值 837855/峰值 842928 KB，CPU 均值 51.2%/峰值 51.8%（越 25% 初始阈值，待观察）；保活三时点主进程 PID 不变，render 7 个后台后保留 3/7 并轮换、拉回前台同批；fresh-boot 复验 `firstFrameDelayMs=1099ms`（S3 JSONL，≤2500ms 通过）。阻塞：滚动仅单段/5 次滑动，稳态与滚动 CPU 待观察，faultlog 权限受限。
- **门禁 R223**：`dist/acceptance/20261222-r223-gates/`：785 回放通过 750 / 失败 35；R222 fresh 转绿 9（cloudsync N8/CS-KEEP 退役旧桩并钉住 platform 委托、UsageCard usageColumn 锚点、Circle/Capsule 6+3 处理、mobile-ui 横滑改钉 JS `__DSHM_FLICK__`、bridge-parity 侧别对齐）；残留 fresh 3 调用/2 门：`check-bridge-parity`（phone-only openCloudSync 调用标志 RC vs R- 待产品确认）、`check-sync-localization`（87 处中文字面量待资源化迁移）；既有基线/环境 32 调用；R223 新现 0。
- **构建与真机**：本轮改动仅 `phone/MobileShell.ets` 3 文本钮显式 Normal 与门禁脚本/文档；tablet 与 phone 构建待随后验证（日志 `dist/acceptance/20261222-r223-build/`）。
- **§三 1–6 重评**：1 不勾（16/672 对，状态/视口/C 类仍缺）；2 不勾（narrow/wide/浮窗/恢复未齐）；3 不勾（S5 真实附件清场未闭环：合成回执被 Host 拒收；GUI 动作逐项点击已补 1 条回复）；4 不勾；5 不勾（真实切换/保活已测，滚动 CPU 峰值 51.8% 待观察、S3F 未命中）；6 不勾（残留 fresh 2 门/3 调用 + 既有环境 32）。

**R224 补记（2026-12-23 Host 侧真实上传闭环；真机 S5 提交被凭据/Host 绑定阻塞，第二条回复动作未切到会话）**

- **Host 侧真实上传正例**：隔离 Host 32921 + mock 39111，RPC `fileUploads/upload` 上传 101 B 真实文本成功，回执 `27df0651-ea90-48e4-b16e-2be6b7e3b76b`（`attachmentId sha256:c9c09e14…`，`r224-qa-note.txt` 101 B）；`session/prompt` 带该 file 片段 `accepted:true`；投影 turns 1 / steps 1 / decodeTokens 2，`tokenUsage` input1/output2；mock 日志 21→23（含文件只读副本注入 + 标题生成）；附件落盘 `home/attachments/v1/file-objects|files/c9/…`。证据 `dist/acceptance/20261222-r224-p2/`。结论：Host 附件链路可用；R223 合成回执被拒收是伪造回执未签发，非链路缺陷。
- **协议口径**：端点 `fileUploads/upload`，NAMED 参数 `agentId, request`；请求 `{data: base64, name?}`；回执 `{receiptId, file:{attachmentId,name,bytes}}`；回执绑定签发会话，不可跨会话复用（`Wire.ets:1677-1733, 1703-1710, 446-448`）。
- **离线门禁**：dock-submit 主跑 0、自检 7/7 判红；native-plugin-surface 0；runtime-fixes-anchors 0；core-openharmony-patches 279/0；manager-catalog 0（3 链接场景 Windows 跳过）；update-transaction 6/6；arkts-entry 0 error。
- **真机本轮结果（被凭据/Host 绑定阻塞，非链路缺陷）**：P1.2 `r224-p12/DONE` 已就位后上机（QA 窗口 235，设备 `7ZU0226403000317`）。端侧 FilePicker 选真实文件 `qa-probe.txt`（1 KB）入暂存卡 `desktopDraftFile-a7943a25…`（`qa-probe.txt / TXT 7B`）；提交后上屏本地用户气泡 + [file]、三条上下文注入，红色失败 `MISSING_CREDENTIALAL`（deepseek-official 无 API key）。Host 核对：mock 仍 23 条、无端侧新附件、会话 `14fc922c…` 投影 null 且不在 `session/list`。提交尝试后 composer 暂存芯片已清，消息历史保留文件卡；「提交成功→草稿/附件/引用暂存清空→actions 重建后仍清场」正例未闭环。根因属环境/凭据与 Host profile 配置（QA 未绑到隔离 Host 32921），按边界未新增凭据、未改 Host/客户端。
- **第二条回复动作未执行**：QA 会话历史在 ArkWeb，`ui layout` 不可枚举会话条目，未能切到 `d6737870-92ad-4ddc-8d50-7c096cfd4495`；`6db2eb7b…` 动作条（Copy/Like/Dislike/Fork/ReadAloud/Share/OriginalActions + 用量 3 tok + 用户 Copy ev-32）id/bounds 存档 `reply-6db2eb7b-actions-layout.json`，未逐个点击。同会话兄弟回复 `1a0fec94…` 动作条已在 R223/R220 取证。
- **方案待授权**：合成回执走本地暂存，或探针先 `fileUploads/upload` 取真实回执，属方案变更，本轮仅记录方案未动代码。
- **边界**：未改 `hostcore/plugins/**`、核心树、`core-recipe.json`、签名/凭据/版本号与 `docs/HANDOFF-20261214.md`；未提交推送；真实客户端未触碰，隔离 Home 数据未清。

**R224 汇总（2026-12-23 并行轮）**

- **P1.2 真机补帧**：`dist/acceptance/20261222-r224-p12/`：8 张注册真机帧（3 张 A 类 ok：g1-trigger-menu-root idle/selected dark、g3-settings-general idle dark；3 张 B 类证据：文档预览 PDF、composer typing、空态 Hero；2 张 C 类 message-bubbles 旁证），`pairs-r224.json` 672 格 = ok 17 / not-shot 259 / missing-webui 288 / blocked 108；validation 0 error 0 warning；`compare-pairs.py` 输出 `pairs=672 ok=17`（partial-diff 6、diff-or-state-mismatch 11、无 likely-match）。C 类 5 屏 108 格仍 blocked：现有 RPC 仅有 session/list，account/connectors/deliverables/changes/workspace/plugins/settings 端点 404，无法注入隔离样本；直接改 Host 主目录 zstd 会话 JSONL 触及真实数据边界未采用。
- **R224 门禁**：`dist/acceptance/20261222-r224-gates/`：785 回放通过 751 / 失败 34；转绿 1：`check-bridge-parity`（按 `dshm-plugin-compat.js` 权威契约将 `openCloudSync` 标为 `DEVICE_ONLY + compat:true`，不强制三端调用标志一致，新增 tablet 漏登记回归臂）；`check-sync-localization` 已资源化 19/87（CloudSyncSettings 15、SyncEngine 1、UploadRunner 3），残留 68 处 CJK（ImportRunner 11、SyncPlanner 6、SyncStore 4、UploadRunner 19、CloudSyncSettings 28）；既有/环境 32 调用；R224 新现 0。
- **构建与真机**：R224 仅平台同步资源化改动 + check-bridge-parity 门禁 + 文档；tablet/phone 构建与真机冒烟见 `dist/acceptance/20261222-r224-build/`。
- **§三 1–6 重评**：1 不勾（17/672 对，交互态/视口/钻取/guide/toast/tooltip/C 类仍缺）；2 不勾（narrow/wide、浮窗、恢复未补齐）；3 不勾（Host 侧真实上传正例已过，但端侧真机提交成功清场被 MISSING_CREDENTIALAL/Host 绑定阻塞；第二条回复动作未切到会话；发布形态可信根未开放）；4 不勾；5 不勾（首帧/真实切换/保活已有，但滚动 CPU 51.8% 待观察、S3F 未命中、faultlog 受限）；6 不勾（sync-localization 残留 68 处 + 既有环境 32 调用）。2/4/5/6 均无完整勾选证据。

**R225 汇总（2026-12-23 并行轮 + P3 无采样器复测）**

- **P3 真机性能与 A/B**：S3F 未命中修正（`DesktopWorkspace.ets` 新增 `sidebarSeenVisible`，ready 翻真补发）后冷启 S3 1454ms、S3F `workspace-visible` 250ms；帧节奏静置 120.1 FPS / overFrame 0，滚动 114.7 FPS / overFrame 132→39。关闭 DEBUG 帧采样器（`--ps dshFrameSampler 1`）后稳态均值 1.6–2.2%；插件面板关闭 1.7% / 打开 6.5%（主进程 3.8→8.6、render 1→2），均 ≤8%；外部隔离 Host 停止/重启对设备主进程无影响（6.5% vs 5.6%）。原 32–36% 稳态与 35.4% 滚动受帧采样器开启污染，不作达标依据；无采样器插件页列表滚动 31.7%/32.8% 仍 >25%，长历史会话因 QA home 被 P2 重置缺失，滚动阈值暂不能最终判定。证据 `dist/acceptance/20261222-r225-p3/`、`dist/acceptance/20261222-r225-p3-ab/REPORT.md`。
- **P1.2 状态矩阵**：`dist/acceptance/20261222-r225-p12/`：3 张新注册帧均 diff-or-state-mismatch（share 0.547/0.874/0.663），scratch 13 张；`pairs-r225.json` 672 格 = ok19 / not-shot257 / missing-webui288 / blocked108，validation 0/0，compare `pairs=672 ok=19`；C 类 5 屏 108 格仍 blocked（mock 仅纯文本，缺 reasoning/tool_use/代码块，actionCards/fileUploads/officePreview/forgePanel/credentials/connectors/mcpManager HTTP 404），插件市场页打开后 QA render 一次 cppcrash 已拉起。
- **P2 生命周期与 S5**：`dist/acceptance/20261222-r225-p2/`：安装/启用/升级/卸载重装/同槽并存/读写回执 6 类通过；禁用仅 `aa force-stop` 部分（设备 `bm` 无 set-disabled）；重启恢复部分（卸载重置 home 混杂）。外部 Host `fileUploads/upload` + prompt 正例闭环（receipt `481c3fe1-57f1-43eb-b088-2b4606afd76a`，114B，SHA256 `9a50fdc1…`）；端侧提交仍 `MISSING_CREDENTIALAL`，S5 端侧清场未闭环，第二条回复动作未逐项点击。真实客户端未触碰。
- **P1.1 真机项**：`dist/acceptance/20261222-r225-p11/REPORT.md`：命令菜单打开态宿主内置行 file/feedback/compact/model/export 标题+详情、两条回退入口“原版插件命令/原版输入区扩展”id/文案/边界已取证；第三方贡献行、回退点击路由、长列表/窄窗/键盘/IME、多插件启停卸载因探针安装被中文 IME 拦截且会话未建立而阻塞；证据链 `evidence/install-*`、`new-session*`、`g1-title/commands-open/`。R225 收尾时在 QA 通过目录选择器采纳 Desktop 并授权，会话 composer 已建立（可解除阻塞 B，后续可复跑）。
- **全量门禁**：`dist/acceptance/20261222-r225-gates/`：785 调用通过 756 / 失败 29；fixed 2（`check-sync-localization` 主跑+自检清零，68 处 CJK 全资源化并新增 64 个 `platform_sync_` 键，base/en_US 各 415、missingEn 0）、residualFresh 0、newFail 0、existingEnv 29（既有 6 + 环境 23，证据留档未改断言）。
- **构建与安装**：QA 身份构建 tablet/phone 均成功（`tablet=0 phone=0`），身份 8 文件已回滚；tablet HSP→HAP 覆盖安装成功，QA 1010042/1.2.1 拉起、home 保留。日志 `dist/acceptance/20261222-r225-build/`。68 处资源化已随本轮 tablet/phone 编译通过。
- **§三 1–6 重评**：1 不勾（ok19/672，交互态/视口/钻取/C 类仍缺）；2 不勾（窄/浮窗/恢复未齐）；3 不勾（S5 端侧清场与动作未闭环、发布可信根未开放）；4 不勾（材质/遮挡未验）；5 不勾（稳态≤8% 已达标，但长历史滚动缺样本、插件页滚动 32.8% 越线，线程级剖面仍受限）；6 不勾（29 既有/环境调用未清）。均无完整勾选证据。

**R226 汇总（2026-12-23 长短会话真机性能 + P1.1/P1.2/P2 + 全量门禁）**

- **外部隔离 Host 绑定突破**：建立 `hdc -t 7ZU0226403000317 rport tcp:32921 tcp:32921` 后，QA 以 `--ps dshHost <baseUrl> --ps dshToken <token>` 启动即可直连 PC 隔离 Host（`127.0.0.1:32921`）与 mock 39111，布局出现「上下文洞察」及外部 Host 会话 `session-703bbf63-f604-4ea4-8602-ec954f9b2f9d`，规避 R225 的端侧内嵌 core 无凭据问题。外部 Host 通过 `session/prompt` RPC 扩展该会话到 31 轮（asOfSeq 262+），作为长历史滚动样本。
- **P3 长历史滚动未达标**：同会话采样器关闭态复测主进程 avg 46.1% / peak 48.2%（R225 基线 46.2%/47.0%），无源码改动。分进程滚动主 38.2%/38.6%、7 个 ArkWeb render 合计 6.7%/11.7%；空闲主 17.4%/render 13.0%；帧率 113–120 FPS、overFrame 0–5/5s，layoutP95 ≤1.23ms、inputP95 ≤1.02ms，JS 主线程 0.4%。根因归为原生 ArkUI 滚动合成（UI 线程空闲 16.2%→滚动 29.3%）、常驻插件/区域 ArkWeb 面（7 个 render）与内嵌宿主/FFRT 常驻线程；自绘滚动条垫片仅注入 ArkWeb，原生会话 List 不加载，A/B 不适用。下一步按报告建议做常驻面挂起/减量方案，另需设备侧 hiperf/perf-report 线程 trace。证据 `dist/acceptance/20261222-r226-p3/REPORT.md`、`scripts/scroll-cpu-split.mjs`、`thread-cpu.mjs`。
- **P1.1 真机补齐（部分通过）**：外部 Host 绑定通过；项1 `r208-alias`/`r208-icon`/`r208-pick` 标题+别名投影可见，`r208-locked` 全布局 0 命中（available:false 过滤生效），图标映射/禁用灰态未单独核对；项2 命令通道 popupSelect 三项投影、选择后关闭并回焦输入框通过，停靠通道未点击；项3 面板 16 行内部滚动、末行可达、固定行通过，窄窗/实体键盘/IME 未测或阻塞；项4 停用 probe3 后面板 0 行且 probe2/原版 13 行保留、无占位，启用恢复/卸载/重启未复抓。证据 `dist/acceptance/20261222-r226-p11/REPORT.md`。
- **P1.2 补帧（19/672 持平）**：`dist/acceptance/20261222-r226-p12/`：新增 2 帧 C 类 message-bubbles 旁证（dark 3120×2080，不进 ok）；`pairs-r226.json` 672 格 = ok19 / not-shot257 / missing-webui288 / blocked108，validation 0/0，compare 12 diff-or-state-mismatch + 7 partial-diff、无 likely-match。逐目检未发现证据充分的 ArkTS 缺陷，未改源码；C 类仍受端点 404/参数门禁与 mock 纯文本限制，已记录所需样本与扩展点。
- **P2 生命周期与 S5**：`dist/acceptance/20261222-r226-p2/REPORT.md`：安装/启用（外部 Host 绑定）/升级（同版本覆盖，firstInstallTime 保留）/卸载重装/同槽并存（真实客户端窗口始终独立未触碰）通过；禁用部分（设备 `bm` 无 set-disabled，Host `pluginManager/setBundleEnabled` 探针 true→false→true 且应用 force-stop 验证）；读写回执通过（Host 侧真实 `fileUploads/upload` 161B→receipt `1dfdf14c-dd77-4a7e-8ad5-a35865dc0922`→`session/prompt` accepted→投影 turn 32/tokenUsage 32/64→附件落盘跨重启、mock 56→57）；重启恢复部分（外部 Host 重启 pid 3460→35008 后探针/会话/附件/长历史留存，QA 重拉被设备锁屏 E001005 阻塞）。端侧 composer 携带真实回执提交清场仍未闭环：uinput 文本不进 ArkTS 草稿、附件项不可枚举、ArkWeb 历史不可枚举，随后设备 USB 掉线锁屏；第二条回复动作点击亦阻塞于锁屏/布局不可枚举。Host 侧正例未使用合成回执。
- **全量门禁复核**：`dist/acceptance/20261222-r226-gates/`：785 调用通过 756 / 失败 29；fixed 0、residualFresh 0、newFail 0、existingEnv 29（与 R225 失败集合逐调用一致）；重点 15 调用（sync-localization 主+自、resource-parity、shared-string-parity-r21、bridge-parity、piapi、settings-precheck、doc-index、doc-refs）全 rc=0；`check-doc-index` 未在 gates.yml 785 清单，已手动补跑留证。
- **构建与真机**：无产品源码改动；仍以 QA 身份复建 tablet/phone 均成功（`tablet=0 phone=0`），8 个身份文件已滚回；日志 `dist/acceptance/20261222-r226-build/`。P2 期间已对 QA 覆盖安装/卸载重装/Host 绑定进行真机验收；收尾复检 HDC 双设备在线但 QA 无运行窗口（设备锁屏阻塞前台冒烟），真实客户端未触碰。
- **§三 1–6 重评**：1 不勾（ok19/672，交互态/视口/钻取/C 类仍缺）；2 不勾（narrow/wide/浮窗/恢复未齐）；3 不勾（外部 Host 绑定、生命周期 6 类通过，S5 端侧清场与回复动作仍阻塞，设备锁屏）；4 不勾（材质/遮挡未验）；5 不勾（稳态≤8% 已达标；长历史滚动 46.1%/48.2% 未达 ≤25%，本轮未优化到阈值）；6 不勾（29 既有/环境调用未清）。均无完整勾选证据。

**R227 汇总（2026-12-23 长历史滚动线程级定位 + P1.1/P1.2/P2 真机续验）**

- **P3 长历史滚动未达标（无源码改动）**：设备锁屏经 `power-shell wakeup` + QA 绑定外部 Host 恢复；同会话 `session-703bbf63…`（31 轮，asOfSeq 272）采样器关闭态主进程滚动 avg 42.4% / peak 44.7%（另两轮 42.1/43.3、43.0/45.5），空闲主 15.6%；118.3 FPS、overFrame 5/4 拍、layoutP95 ≤1.05ms、inputP95 ≤0.88ms。hiperf 本轮可用：首页 12s/1000Hz/7987 samples/0 lost，主/UI 原生线程占进程内 75.65%，ArkWeb NetworkService 8.74% + Chrome_IOThread 7.63%（约 16.4%），ArkTS/JS 主线程仅 0.59%。根因归为原生 ArkUI 合成/回弹与常驻 ArkWeb 面，ArkTS/JS 与列表虚拟化非瓶颈。三个候选（滚动期挂起常驻面、离屏池收敛、延迟发布）逐一判读后未盲改：`enabled(false)` 会冻结 ArkWeb 加载/脚本，缺「空槽位且视口无投影节点即安全休眠」判定，需单独设计并补重建门禁。证据 `dist/acceptance/20261223-r227-p3/REPORT.md`（含 hiperf 数据/脚本）；下一轮按常驻面挂起/减量正式实现。
- **P1.1 续验（部分通过）**：图标 model 映射与原生一致（`icon-strip.png`），`r208-locked` 整行 0 命中（契约 `available:()=>false` 跳过而非灰态行）；两条回退行可枚举，点击「原版输入区扩展」路由到插件坞表面，但回焦无独立焦点证据、dock 内 probe2 按钮未逐个点击；实体键盘注入不稳定（ESC/DPAD 导致 QA 退出/自重启）、窄窗未构造、IME 组字态未造出，键盘矩阵未闭环；停用 probe3 行移除无占位、热启用不重注册（需冷启恢复，冷启 11 行已验）、Host 重启后清单持久化；`removeBundle` 卸载未执行，收尾 QA 回落本地核心。证据 `dist/acceptance/20261223-r227-p11/REPORT.md`。
- **P1.2 补帧（19/672 持平）**：`dist/acceptance/20261223-r227-p12/`：新采 1 帧 A 类 `g4-context-menu` idle-dark（share 0.503），其余沿 r226→… 链；`pairs-r227.json` 672 格 = ok19 / not-shot257 / missing-webui288 / blocked108，validation 0/0，compare 13 diff-or-state-mismatch + 6 partial-diff、无 likely-match。逐目检未见结构性破损，未改源码；focused/selected/disabled/skeleton/light 其余屏/drill/guide/toast/tooltip 仍受焦点树、瞬时态、后端态、主题切换与无缩放通道限制；进入设置 ArkWeb/行长按上下文菜单后 QA 崩溃重启（23410→31360 后退出），归入面生命周期/原生合成专项。
- **P2 恢复与 S5**：`dist/acceptance/20261223-r227-p2/REPORT.md`：冷启/窗口恢复通过（force-stop 后带 `--ps dshHost/dshToken` 冷启，长会话 32 轮/历史气泡/probe2 面板恢复；外部 Host 重启 pid 35008→8688 token 轮换后再次冷启，会话/探针/6 个附件 sha256 留存，无 token 401）；禁用闭环通过（probe3 true→false→true、force-stop 进程清零）；重启持久化通过；卸载重装未执行（避免破坏外部绑定，仅留基线指纹）。S5 文本-only 端侧正例未达：RichEditor 可聚焦但 `ui text` 被中文 IME 污染草稿（`R227 P2 S5 positive:筋络-哦…`），`ui cleartext`/uinput 不能清空原生控制器；mock 57 行无新增，无 prompt/气泡/清场端到端证据，未使用 probe2 合成回执，未清应用数据；遗留持久草稿由「已恢复上次草稿」带回。
- **全量门禁**：未改产品代码；P3/P1.1 已跑 `check-p3-performance-redundancy`、`check-arkts-entry` 0 error、P1.1 9 项门禁全绿、doc 门禁通过；全量 785 沿用 R226 基线 756/29（无新改动）。收尾附构建与冒烟记录 `dist/acceptance/20261223-r227-build/`。
- **§三 1–6 重评**：1 不勾（ok19/672，状态/视口/钻取/C 类仍缺）；2 不勾（narrow/wide/浮窗/恢复未齐）；3 不勾（S5 端侧清场仍阻塞于 IME/草稿注入，回复动作未闭环）；4 不勾（材质/遮挡未验）；5 不勾（长历史滚动 42.4%/44.7% 未达 ≤25%，空闲 15.6% 高于 8% 初值且为含常驻面口径；hiperf 已定位原生合成+常驻 ArkWeb 面，优化待下一轮）；6 不勾（29 既有/环境调用未清）。均无完整勾选证据。

**R228 汇总（2026-12-23 滚动期区域 ArkWeb 面休眠正式落地）**

- **P3 真实代码优化（已落地）**：`DesktopConversationPane.ets` 新增 `@State transcriptScrolling`、700ms `transcriptScrollIdleTimer`、`markTranscriptScrolling()`；`List.onDidScroll` 标记滚动窗口，`ConversationRegionLayers()` 在窗口内不渲染头部/正文 `DesktopConversationRegionSurface`（卸载区域 ArkWeb 面），停止滚动后状态恢复触发 onAppear 重建并重新 poll/ready；清理路径同时取消定时器并复位。未使用 `enabled(false)`。门禁 `check-p3-performance-redundancy.mjs` 增 G1（滚动窗口卸载+定时恢复），主跑 PASS、`--self-test` 13 变异体全判红；同步对齐 `check-zero-thirdparty-surfaces-r25.mjs`（主+自检）与 `check-native-plugin-surface.mjs` 自检锚点，均通过；`check-arkts-entry` 0 error。
- **同会话真机结果**（`session-703bbf63…` 32 轮，采样器关闭，QA 1010042/1.2.1）：滚动主进程 **avg 8.3% / peak 8.9%**（R227 基线 42.4%/44.7%），**滚动 ≤25% 达标**；RSS avg/peak 810548/810868 KB；静置 20s 后稳态 **avg 12.2%**（scroll 后首采 12.6%），仍高于 ≤8% 初值，稳态未达标。帧率/overFrame 本轮未武装采样器未采。证据 `dist/acceptance/20261223-r228-p3/REPORT.md`、`perf-2026-12-23T04-20-12-201Z.json`、`perf-2026-12-23T04-21-03-904Z.json`。
- **P1.1 收尾**：外部 Host RPC 卸载 `@local/r208-p11-probe3` 成功（`application=restart-required`），面板六行消失无占位、原生行/probe2 保留、profile 与 node_modules 同步移除；裸绝对目录 `installBundle` 重装成功（Host 重启 8688→48528 后六行回注）；probe2 坞内草稿落字 `insertOk=true`、预编辑探测桥闭环、右坞切会话目标 sid 因设备 IME 组字失真未 adopt（未伪造）；安全键盘 DPAD/TAB 成对注入并定格，ENTER/BACK/ESC 保守未测；布局树无焦点字段，焦点证据以原始截图/布局为准。证据 `dist/acceptance/20261223-r228-p11/REPORT.md`（已从错误 checkout 复制回本仓库验收目录）。
- **全量门禁**：回放 785 调用 753 通过 / 32 失败；29 既有/环境失败逐条复现一致，3 条新失败均为锚点未纳入 `!this.transcriptScrolling`（非语义破坏），已对齐 `check-zero-thirdparty-surfaces-r25`、`check-native-plugin-surface` 后对应主跑+自检全部转绿（预期回到 756/29，未再重放全 785）。`check-doc-index`/`check-doc-refs` 通过。
- **构建与安装**：QA 身份 tablet/phone 最终版本均成功（`tablet=0 phone=0`），身份 8 文件滚回；tablet HSP→HAP 覆盖安装 rc=0，QA pid 5214 拉起并绑定外部 Host（Host pid 48528）；真实客户端未触碰。日志 `dist/acceptance/20261223-r228-build/`。
- **P1.2/P2**：本轮未新增真机帧或 S5 清场闭环；沿用 R227 证据（P1.2 19/672，P2 冷启/禁用/重启通过、S5 端侧仍阻塞于 IME 草稿）。
- **§三 1–6 重评**：1 不勾（ok19/672，状态/视口/钻取/C 类缺）；2 不勾（narrow/wide/浮窗/恢复未齐）；3 不勾（S5 端侧清场与动作未闭环）；4 不勾（材质/遮挡未验）；5 不勾（滚动 8.9% 已达标，稳态 12.2% 仍 >8%，帧率本轮未采）；6 不勾（29 既有/环境未清）。均无完整勾选证据。

**R229 汇总（2026-12-23 稳态复测/插件成本拆分 + P1.1/P1.2/P2 收尾）**

- **P3 稳态与成本拆分**：R228 包（4111bedc）QA 干净 profile（无外部 Host/插件）普通冷启首采 12s 稳态 8.7%，静置 15s 后再采 **1.2%**，达标 ≤8%；外部 Host+长历史会话静置稳态 **12.2%**（R228 `perf-2026-12-23T04-21-03-904Z.json`）仍 >8%，增量约 11 百分点来自插件/区域 ArkWeb 常驻面（R227 hiperf：ArkTS/JS 仅 0.59%）。滚动仍保持 R228 avg 8.3%/peak 8.9% 达标。量化后**未直接落地「静置 N 秒自动挂起区域面」**：活跃插件面自动卸载会隐藏可见内容/闪回，需与空槽/离屏池生命周期协议一起设计并补唤醒门禁；下一轮做池化休眠。证据 `dist/acceptance/20261223-r229-p3/REPORT.md`、`perf-2026-12-23T05-02-39-369Z.json`。帧率/overFrame 本轮未武装采样器未采。
- **P2 S5 绕过 IME 尝试**：probe2 写草稿桥可用（`insertOk=true, insertTextLen=24, bridgePresent=true`；但 0.3.0 写死中文串无 ASCII 入参）；Host 侧真实 `fileUploads/upload` 回执 `7392c2a2-…`（`sha256:e6493fb0…`，86B，未用合成回执）；RPC `session/prompt accepted`、用户气泡（seq 296 含 ASCII+附件）上屏；端侧主栏提交后草稿已清空；但本地桩模型 39111 中途 ECONNREFUSED，assistant/message 未增、助手气泡缺失，端侧附件/引用清场与 actions 二次重建清场未闭环。收尾已重启 mock（新 pid 35052）留待下轮。证据 `dist/acceptance/20261223-r229-p2/REPORT.md`。
- **P1.1 续验**：DPAD 上/下/左/右（2012/2013/2014/2015）+ TAB（2049）经 `press_key` 成对注入并定格截图/布局，QA 窗与会话未关闭，未发 ENTER/BACK/ESC；布局树无焦点字段，高亮/末行/ENTER 激活缺自动化证据；窄窗无通道（`ui window` 仅 list、无 wm、全屏 3120×2080），`<1024` 抽屉/侧栏 56 未验；probe2 预编辑按钮可点但无 eval 通道未回读结构化记录，真实中文 IME 组字臂未覆盖；外部 Host 重启 48528→10152 后两探针从 profile 磁盘回注、无占位；卸载/重装→重启循环未重复实测（R228 G1/G2 已过）。证据 `dist/acceptance/20261223-r229-p11/REPORT.md`。
- **P1.2 补帧（ok21/672）**：新采 3 帧 A 类 ok：`g1-trigger-menu-root/active-dark`（share 0.474）、`g1-trigger-menu-drill/active-dark`（0.556）、`g4-context-menu/disabled-dark`（0.475）；`g4-session-row/selected-dark` 记 missing-webui 原生旁证；`pairs-r229.json` 672 格 = ok21 / not-shot255 / missing-webui288 / blocked108，validation 0/0；compare 15 diff-or-state-mismatch + 6 partial-diff、无 likely-match；高 share 归因 fixture 标签态/菜单行集合/主题与 OS 壳层，目检未见 ArkTS 结构缺陷，未改源码。focused/selected/skeleton/light 其余屏/drill/guide/toast/tooltip/narrow/wide 仍阻塞。证据 `dist/acceptance/20261223-r229-p12/REPORT.md`。
- **门禁/构建**：本轮无产品源码改动；沿用 R228 最终代码构建（tablet/phone `tablet=0 phone=0`，提交 4111bedc）与门禁基线（R228 连续锚点修复后 756/29，既有环境 29）；`check-doc-index`/`check-doc-refs`/`git diff --check` 通过。QA 包 4111bedc 真机继续使用，真实客户端未触碰。
- **§三 1–6 重评**：1 不勾（ok21/672，交互态/视口/钻取/C 类缺）；2 不勾（narrow/wide/浮窗未齐）；3 不勾（S5 端侧附件清场与助手气泡未闭环）；4 不勾（材质/遮挡未验）；5 不勾（滚动 8.9% 达标、干净 profile 1.2% 达标，但外部插件长历史稳态 12.2% >8%，帧率本轮未采）；6 不勾（29 既有/环境未清）。

**R230 汇总（2026-12-23 全量门禁 756/29 确认 + P2 后端正例 + P3 帧率/RSS + 观感与键盘采样）**

- **全量门禁（已对齐确认）**：回放 785 调用 **756 通过 / 29 失败**，newFail 0、fresh 0、existing 6 + env 23 与 R226 基线逐条一致；R228 的 3 条锚点漂移全部转绿（`check-zero-thirdparty-surfaces-r25` 主+自检、`check-native-plugin-surface` 自检）；无源码改动。证据 `dist/acceptance/20261223-r230-gates/`（report/summary/compare/full-gates/logs/DONE）。
- **P2 S5 后端闭环（PASS）**：确认 mock 39111 pid 35052、外部 Host pid 10152、QA 11330；真实上传回执 `a7bfc082-8f0a-4e82-8fc2-2ee675f916f8`（`sha256:2f0756…`，85B，非合成）；`session/prompt accepted:true`；mock `/v1/messages` 新增 1（06:05:33.679Z，日志 61→62）；`assistant/message` 34→35、`user/message` 44→46、turn 36→37、cursor 340→349、asOfSeq 349；seq 345 用户消息（ASCII+真实附件），seq 347 助手消息 `c6dbcca4-7511-42ec-bca1-c94db5813fbb` finish stop。**未达**：QA↔Host WS 抓取时无 Established 连接，端侧助手气泡未上屏（V5 FAIL）；草稿为空（RichEditor children=[]）但附件/引用未绑定不可观测；actions 二次重建清场未验证；GUI 第二条回复动作因气泡未上屏不可枚举。证据 `dist/acceptance/20261223-r230-p2/REPORT.md`。
- **P3 真机帧率/RSS（采样器关闭测 CPU）**：短时武装 `dshFrameSampler=1` 帧指标——稳态 5 拍 118.4/120.0 FPS、overFrame 0/0/1/6/0、layoutP95 峰 0.0388ms、inputP95 峰 0.0020ms；滚动 4 拍 116.4/119.8 FPS、overFrame 13（double 12/quad 3）、layoutP95 峰 1.023ms、inputP95 峰 0.772ms，无持续掉帧/主线程饱和；采完已去掉采样器重启。关闭态长历史稳态末轮 pid 38722 主 RSS 847.8MB/CPU 15.6%/7 render（render RSS 1677MB），首轮 33867 12.1%；滚动主 RSS 829.7MB（均值回落约 18MB）、CPU 33.5%、6 render、render 回收 36001/36024 新起 37363、主 PID 稳定。**未执行**：真实跨会话切换（侧栏只渲染活动行、RPC follow 不回写 selectedSessionId），缺跨会话 RSS/回收对照；已写池化/离屏驻留最小设计（空槽位、分级停表、世代卸载重建门禁、池上限），不自动隐藏活跃插件面、不用 enabled(false)，本轮不落地。证据 `dist/acceptance/20261223-r230-p3/REPORT.md`。
- **P1.1 安全键盘/窄窗/刷新**：DPAD_DOWN(2013)+ENTER(2054) 经 uitest 成对注入回显 `√ Key pressed`，未发 BACK/ESC；但 QA 进程多次退出/重拉（11330→31185→33089→33883），菜单关闭与退出并发，ENTER 激活/关闭/回焦不可归因；命令面板未唤起，焦点布局树不可枚举。窄窗无可用通道（`ui window/display` 仅 list、无 resize/move/split/floating、无 wm、全屏 3120×2080），`<1024` 抽屉/侧栏 56 未覆盖。插件启停仅只读复核 listBundles（probe2/probe3 enabled/installed/removable=true），卸载重装重启循环引用 R228/R229。回退入口路由/回焦引用既有帧并登记缺口。证据 `dist/acceptance/20261223-r230-p11/REPORT.md`。
- **P1.2/R199/R198**：`pairs-r230.json` 672 = ok21/not-shot255/missing-webui288/blocked108（沿用既有 ok，无新增），validation 0/0，compare 15 diff + 6 partial；R199 扫光连拍 4 帧无变化、稳态 84 拍 119.7/120.2 FPS、overFrame 50（非动画专测），因模型 transport failed/编辑器不可注入未观测扫光；R198 宿主 compat-ui 下发 outline 识别器（`isStockOutlineButton`/tone='outline'）但可达 probe2 镜像面板为实心/tonal 灰底，未取得透明+inset 描边正例；light/guide/toast/tooltip/drill 仍阻塞。证据 `dist/acceptance/20261223-r230-p12/REPORT.md`。
- **构建/清单**：R230 无源码改动，沿用 R228 最终 tablet/phone 构建与安装（`4111bedc`）；文档门禁/`git diff --check` 通过。§三 1–6 仍均未勾：1=ok21/672；2=narrow/wide/浮窗缺；3=S5 端侧气泡/附件清场/动作未闭环；4=材质未验；5=滚动 8.9% 与干净 profile 1.2% 达标，但外部插件长历史稳态 12.2% >8%、本轮帧率已采但稳态未达；6=全量 756/29 项目未清。均无完整勾选证据。

**R231 汇总（2026-12-23 S5 气泡/动作闭环、键盘高亮像素差分、R199/R198 探针与 29 项门禁复核）**

- **P2 S5 端侧闭环（重大推进）**：QA 冷启 pid 41022 前台绑定外部 Host（pid 10152，WS `remote.mux` Upgrade Established）；真实上传回执 `e1ee7599-04ed-4b23-bac5-5ca813621f30`（`sha256:9ecca06e…`，64B 本机复算一致，非合成）；prompt `accepted:true`，cursor 349→358、user/message 46→48、assistant/message 35→36；新助手 seq 356（deepseek-official/deepseek-flash，usage 3 tok，finish stop）。**助手气泡上屏 PASS**（01/02 帧与 seq 356 对齐），定位既非订阅/跟随失败也非渲染失败；**枚举并点击最新助手回复 7 项动作**（copy/like/dislike/fork/readAloud/share/originalActions），copy 点击 (1133,1208) 无崩溃。草稿/附件/引用清场 PARTIAL（主 composer 空、无残留 chip，但本轮提交走 Host RPC 通道，端侧自身回收未 exercising）；actions 二次往返重建清场 PARTIAL（两帧重建仍空，未做第二次往返）。证据 `dist/acceptance/20261223-r231-p2/REPORT.md`。
- **P1.1 键盘高亮/激活（PASS）**：`devecocli ui press_key` 成对注入 DPAD_DOWN/UP 连续截图区域像素差（阈值 12）证明高亮包围盒逐行下移 763→1264、末行 `cmd:command:10` 可达；UP 逐行回到首行 file。ENTER(2054) 激活 file 行→系统文件选择器打开、面板关闭；点选择器 X 关闭后 QA 回焦 `focused=true`、composer 空草稿、无新增气泡，QA pid 41022 未退出；全程未发 BACK/ESC。窄窗仍 BLOCKED（ui window/display 只读、无 wm、aa 无 split/resize、settings 不可达、param 1002，仅能力开关），`<1024` 抽屉/侧栏 56/换行未覆盖。回退/回焦补选择器关闭→回焦证据；插件刷新只读快照 listBundles 33 条（probe2/probe3 enabled）。证据 `dist/acceptance/20261223-r231-p11/REPORT.md`。
- **R199/R198/P1.2**：R199 用隔离慢流 mock（pid 26856，hold 40s）制造 running 窗口，两轮 accepted，布局观测 `desktopChatRunningStatus`/`desktopChatRunningWhale`/`desktopChatRunningLabel`「深度求索中…」+LoadingProgress 挂载 **VERIFIED**；连拍 8 帧跨度 29.39s 差分判 moving，但帧间隔约 4.2s 未确证逐帧高光移动，运行态 fps/overFrame 0 新样本，**未计 ok**。R198 新探针 `@local/r231-p12-outline-probe` 安装：Idle Outline 原生镜像承载 `Button[1152,579,1346,640]` 透明填充、label-primary（ink 均值 200.7）**VERIFIED**；Disabled Outline 回落裸 Text、opacity 0.4 tertiary **VERIFIED**；hover 触屏不可达（强制开关无变化），0.5px 描边真机不可分辨，**hover NOT-VERIFIED**。探针已 removeBundle 并恢复 Host 基线（慢流 mock 停、快流 39111 以 pid 42284 起回）。`pairs-r231.json` 672 = ok21/not-shot255/missing-webui288/blocked108，validation 0 error（1 告警：9 个未登记帧均为本批取证探针帧），compare 15 diff + 6 partial；light/guide/toast/tooltip/drill 未新采。证据 `dist/acceptance/20261223-r231-p12/REPORT.md`。
- **P3 稳态 A/B/切会话（未执行，阻塞）**：仅只读基线（listBundles 33；dsh-context/probe2/probe3 enabled；布局 131 节点/1 会话行/9 命中面；主 RSS 886,508KB、render 10 含 5 常驻合计 1,459,356KB）。p12 占用至 15:48 后 render 仍 churn 无干净静置窗口，`setBundleEnabled` 未调用避免缺成对读数改共享配置；切会话因侧栏仅 1 条可见行+RPC follow 不回写 selectedSessionId 未做。无新 CPU/RSS 成对结论，历史参考 12.2%/12.1%/15.6%；最小池化设计见 REPORT §5。证据 `dist/acceptance/20261223-r231-p3/REPORT.md`。
- **门禁 29 项审查**：复跑退出码/读数漂移 0、新失败 0、离线修复 0。existing 6：ai-disclosure 主+2自检属发布包/披露包未评审（需重打核心→评审→登记哈希，不能盲加）；node-output-bounds 自检实为 env（缺 OHOS CLT/glibc）；remaining-button-metrics-r41 主+自检属 R41 台账行号锚点滞后（无删除/改型/改度量，自检 14 臂 PASS，需可构建环境重扫台账）。env 23 分五类：缺 shell/平台语义 5、缺工具链/运行时 6、受控 Profile 1、门禁夹具/锚点滞后 9、随包件过期/云导入 2。产物 `dist/acceptance/20261223-r231-gates/`。
- **门禁/构建/清单**：本轮零源码改动，沿用 R228 tablet/phone 构建与真机安装；文档门禁/`git diff --check` 通过。§三 1–6 仍均未勾：1=ok21/672；2=narrow/wide/浮窗缺；3=S5 气泡与动作已闭环但端侧自回收/附件清场仍 PARTIAL；4=材质未验；5=滚动 8.9% 与干净 profile 1.2% 达标、外部长历史 12.2% 未达且本轮 A/B 未执行；6=29 项审查归类但未清。均无完整勾选证据。

**R232 汇总（2026-12-23 P3 稳态 A/B 与切会话、S5 端侧自回收闭环、R199 快采、P1.1 窄窗/分屏、P1.2 补帧与门禁锚点修复）**

- **P3 稳态 A/B（VERIFIED，设备独占 7ZU）**：未武装帧采样器；QA 冷启 pid 48288（旧实例主 CPU 48.8% 异常，冷启后回 14.6%）。A（三探针 enabled）：主 CPU avg 14.6%/峰 15.6、主 RSS 780,290 KB、render 7 合计 1,777,587 KB；B（RPC `pluginManager/setBundleEnabled=false` 禁用 dsh-context、@local/r205-r201-probe2、@local/r208-p11-probe3）：主 CPU avg 11.7%/峰 12.4、主 RSS 799,973 KB、render 6 合计 1,482,906 KB。差值主 CPU −2.9 pts（占 A 19.9%）、render RSS −294,681 KB（−16.6%）、render −1；可回收隐藏常驻为次要项，B 残留（可见活跃+内置框架）≈ 主 CPU 80% / render RSS 83%。三探针已还原 enabled=true 并 `listBundles` 复核。证据不支持池化改动，本轮未改源码；`check-p3-performance-redundancy.mjs` PASS、`--self-test` 13/13 判红（exit 0）。证据 `dist/acceptance/20261223-r232-p3/REPORT.md`。
- **P3 切会话回收（PARTIAL）**：长会话 ↔ 新建空白会话 1 轮 UI 往返；主 RSS +2,874 KB（+0.35%）近基线；render RSS +351,534 KB（+343.3 MB，+22.9%）未完全回收，render 6→6→7（保留 2、退出 4、新生 5）。外部 RPC 直切会话仍阻塞：`session/follow` 不回写 `selectedSessionId`。证据同上。
- **P2 S5 端侧自回收闭环（PASS；附件/引用 chip NOT-VERIFIED）**：probe2「① 草稿落字」经 `captureInputOverlay → insertInputOverlayText` 落字（insertOk=true、overlayTokenLen=149），点主栏原生发送按钮 `desktopComposerSubmit` (2390,1554) 走端侧提交（全程未调用 `session/prompt`，RPC 仅只读）。R1：mock POST 08:33:50Z → user seq 381 / assistant seq 384；R2（二次重建清场）：mock POST 08:36:34Z → user seq 391 / assistant seq 392；user/message 51→53→54、assistant/message 38→39→40、turn/end 40→41→42、cursor 376→386→394；两轮气泡上屏对齐 seq、动作行重建，提交后 RichEditor 为 (empty)、composer 带无 chip。附件/引用 chip 端侧注入与回收未核验（V5 PARTIAL、V7 NOT-VERIFIED）。证据 `dist/acceptance/20261223-r232-p2/REPORT.md`。
- **R199 快采逐帧（扫光 NOT-VERIFIED；fps/overFrame VERIFIED）**：snapshot_display 连拍 10 帧（单帧往返 506–713ms，帧间隔 872–1072ms）+ screenrecord 3120×2080 运行段解码 1189 帧；running 5 节点挂载、计时 4→9/4→34 秒 VERIFIED。逐帧高光带质心：连拍 x 1256.21–1266.18（±5px 水平振荡），9 个位移步对齐 105° 为 0；录屏运行段质心跨度 14.8px，25 个 >2px 步中 0 对齐，未检出沿 105° 遍历标签宽度（278px）的位移/循环（暗色对比低、~1.5s 循环与 ~1s 连拍混叠、h264 重复帧、无法排除 animator 被减弱动效门控）。采样器武装新增 286 条（106→392）：运行 turn ~30fps（p95 33.4ms）、overFrame ≈150/拍（overDouble 76–100），整段 fpsAvg 113.7 / overFrame 2976。动效/减弱动效 NOT-VERIFIED（无 settings 二进制，`param get` 三项 errNum 1002）；销毁清理 VERIFIED（结束后布局无 running/Whale/LoadingProgress 节点，显示「已完成，用时 40秒」）。收尾：快流 mock 39111 pid 24904（`GET /models` 200）、Host 48480、QA pid 8408（已去采样器）。证据 `dist/acceptance/20261223-r232-r199/REPORT.md`。
- **P1.1 窄窗/分屏（突破）**：自由窗右缘拖拽 resize 2237→1129→608px（320vp，系统最小自由窗宽约 608px）；标题栏拖左缘贴边分屏，QA 吸附左半屏 Mode 100 SPLIT_PRIMARY rect `[0,0,1549,2080]`（815vp）。320vp 判据：侧栏收缩 56vp 轨道 VERIFIED（106px≈55.8vp，仅图标；1177vp 宽态展开≈258vp）、无自绘 PC 顶栏 VERIFIED（tabletWorkbench=true，布局无 TopBar）、文字换行 VERIFIED；官方抽屉浮层 PARTIAL（本构建未接 SideBarContainer/bindDrawer/NavDestination，未覆盖）。命令行/服务端通道（`aa --ww/--wh/-s`、wm/am/mission/settings、`devecocli ui`、param、hidumper）仍全部 BLOCKED/只读，raw 输出在 `commands/`。测后 QA mission 138 / pid 19327 恢复 freeform rect `[368,273,2237,1394]`。证据 `dist/acceptance/20261223-r232-p11/REPORT.md`。
- **P1.2 状态矩阵（ok21/672 维持）**：`pairs-r232.json` 672 = ok21 / not-shot255 / missing-webui288 / blocked108；validation 0 error（1 告警：11 张本批探针截图未登记）；compare 21 ok = 6 partial-diff + 15 diff-or-state-mismatch（仅离线几何/像素旁证）；status-table 30 屏对账一致。四类补帧均未取得：light—Host RPC `settings/describe` 列 `ui-theme`（writable=true），`settings/mutate` 可持久化 `preference=light`（ok=true）但真机运行态不重绘（壳层跟随系统深浅色，选择器在内嵌 ArkWeb 面）；toast—回复/用户复制两路径均无通知条节点；tooltip—`devecocli ui`/`uitest uiInput`/`uinput` 均无 hover 注入；guide—右坞 `desktopDockTab-0-guide` 不在宿主布局。结束后已恢复 preference=dark。证据 `dist/acceptance/20261223-r232-p12/REPORT.md`。
- **§三-6 门禁锚点修复（12 调用 rc=0）**：`check-remaining-button-metrics-r41.mjs` 主跑 1→0、`--self-test` 1→0（基线绿 + 14 变异臂全 PASS），仅刷新 DATA 内 33 条台账 + 12 条残留行号锚点并校正一条 both-md 锚点出处，非行号字段 0 改动，未删条目/未改度量。另修 `check-task-state-compat`、`check-task-state-concurrency`（夹具注入 taskActive/activeTasks，带绿 `check-phone-multi-session`）、`check-workspace-claim`（POSIX 路径归一化）、`check-node-cli`（平台化 node.exe/node）、`check-uml-workspace-root`（覆盖 `pcMode` 尾参）、`check-file-location`（多行 methodList 锚点）。未修：ai-disclosure（需重打核心+评审登记）、node-output-bounds 自检（缺 OHOS CLT/glibc）、其余 R231 env 项。改动仅 `tools/` 下 7 脚本；证据 `dist/acceptance/20261223-r232-gates/`。
均无完整勾选证据。

**R233 汇总（2026-12-23 P3 根因剖面、R199 扫光数学审计、P1.1 官方抽屉接入与真机修复、P2 附件 chip 端侧闭环、P1.2 guide 补帧）**

- **P3 长历史稳态根因（诊断 VERIFIED；未改 ArkTS 源码）**：15s hiperf（hw-cpu-cycles，13327 samples）主进程内 NetworkService 16.06%、Chrome_IOThread 13.33%、主/UI 原生线程 10.95%、VizCompositor 8.65%、VSync 1.74%、node-MainThread 0.66%（ArkTS/JS 空闲），7 个 render 合计约 46%；全为内嵌 ArkWeb 网络/IO/合成 + 主/UI 原生线程。探针停用 A/B：主 CPU 20.2%→21.5%（+1.3，噪声内）、render RSS 1,750,101→1,745,455 KB（−4.5 MB）、render 7→7；右坞折页：render RSS 1,745,455→1,613,574 KB（−131.9 MB），退出 2/新生 2（坞开/关不卸载 render）。未见可确认的隐藏/离屏 ArkWeb 面或轮询/动画泄漏路径，未改 ArkTS；`tools/check-p3-performance-redundancy.mjs` 新增 H1–H4 区域面回收不变量，`--self-test` 17/17 判红、主跑 PASS。切会话 render RSS +343 MB 未回收沿用 R232 实读（保留 2/退出 4/新生 5），归因 ArkWeb 暖池延迟销毁 + 单 render 高水位不归还 OS + 新会话挂新暖 render（PARTIAL：本轮 UI 新会话点击未触发创建，未复现干净往返）。证据 `dist/acceptance/20261223-r233-p3/REPORT.md`。
- **R199 扫光数学审计（无 bug，未改源码）**：`DesktopChatRunningStatus.ets` 的 ArkUI `angle` 与 CSS 105deg 基准一致可直接透传（单位轴 0.9659/0.2588）；位移左→右（translateX −100%→100%）、标签局部 x 坐标无 y 混入、48 步/32 行程/1500ms/300ms 延迟、行程 66.67%；离线模型高光带中心行程 1012→1550.63px 横贯 278px 标签。R232 实测质心锁定中部 ±5px 的首要嫌疑是运行态动效门控（reducedMotion/动效缩放/可见面积回调，外部不可读）与低对比度检测器/采样混叠。check-arkts-entry、check-chat-r16、check-dark-leftovers 等主跑+自检均 0。证据 `dist/acceptance/20261223-r233-r199/REPORT.md`、`evidence/sweep-math-trace.json`。
- **P1.1 官方抽屉（entry 普通平板 <1024；真机 VERIFIED/PARTIAL）**：`entry/src/main/ets/pages/DesktopWorkspace.ets` 新增 `sidebarDrawerOpen`、`tabletNarrowDrawer()`、`SidebarDrawerContainer()`（SideBarContainer Overlay + showSideBar/onChange 双向同步）、`SidebarDrawerOpener()`、`WorkbenchContentColumn()`、onBackPress/ESC 收抽屉、选中自动收起；新门禁 `tools/check-entry-tablet-drawer.mjs`（主跑+自检 12/12，R234 扩至 18/18，含 opener 解耦变异体）已登记 `.github/workflows/gates.yml`；15 个静态门禁（dual-shell/mobile/phone 1–4/foldable/pc-tablet/triple/form-distribution/modals-r24/sidebar-shim/hover-policy 等）与 check-arkts-entry 均 0。真机 build2（320vp=608px）：opener `[368,345,436,413]` 可见 VERIFIED；点开 Overlay 侧栏实测 502px/264vp（压到 `SIDEBAR_MIN_WIDTH=264`，宽态 532px/280vp）、遮罩压暗 VERIFIED；BACK/ESC 收抽屉且 QA 不退 VERIFIED；选会话后自动收起 VERIFIED；≥1024 常驻侧栏 280vp 不回归/无 SideBarContainer 保留 VERIFIED；焦点/读屏 PARTIAL（opener 可聚焦+accessibilityText，布局树不暴露焦点态）。未通过：遮罩点击收起 NOT-VERIFIED（主面 ArkWeb 位于命中层，疑似拦截 scrim 指针）；opener 再点 toggle NOT-VERIFIED（`openSidebarDrawer` open-only，用 BACK/ESC 或选会话收起）；插件内层选中收起 PARTIAL。第一轮 build1 真机暴露 opener 被 `shellLeadingVisible()`（含 `shellSlotRegistered`）门控 → 修复为 `tabletDrawerLeadingVisible() = tabletNarrowDrawer() && shellBarsVisible()` 无条件挂载 opener。证据 `dist/acceptance/20261223-r233-p11/REPORT.md`、`REPORT-fix.md`、`device/DEVICE-REPORT.md`、`device2/DEVICE-REPORT-2.md`。
- **P2 端侧附件 chip 闭环（PASS）**：加号 `desktopComposerCommands` (1128,1468) → 文件行 `desktopSlashOption-file` → 系统选择器选 `qa-probe.txt` → composer chip `desktopDraftFile-c0001773-…`（TXT 7B）→ `desktopComposerSubmit` (2390,1554) 端侧提交；user seq 408 携带真实 file part `attachmentId=sha256:afe95856…`（与 Host blob sha256 一致，非合成 r205-receipt-1，bytes=7）；assistant seq 410（deepseek-flash，usage 1/2/3，finish stop）气泡上屏；cursor 403→412、user 56→58、assistant 41→42，mock POST 56→57；提交后 RichEditor 空、附件 chip 回收，仅历史气泡 file 节点。阻塞/未验证：开轮反向隧道缺失致首次上传 23000007，重建 rport 后成功；probe2 落字 `overlay-no-snapshot`（overlayTokenLen=0）与 ui text 未入原生 RichEditor → 文本正文与引用 chip 链路 NOT-VERIFIED。证据 `dist/acceptance/20261223-r233-p2/REPORT.md`。
- **P1.2 状态矩阵（ok 22/672）**：`pairs-r233.json` = ok22（21 沿用 + 1 新采 guide 帧 `native-g2-guide-tab-idle-dark-tablet-qapair.png`，右坞指南面板 `desktopDockGuide*`）/ not-shot254 / missing-webui288 / blocked108；`validation-r233.json` 0 error（1 告警：18 张本批探针截图未登记）；compare 22 ok = 6 partial-diff + 16 diff-or-state-mismatch（仅离线旁证）。toast NOT-VERIFIED（点击回复/用户 copy 后录屏+连拍抽帧 5/4 帧，无 toast/notification/snack 节点，条带差分 <0.036%）；tooltip NOT-VERIFIED（长按坞指南标签 1.2s 无 tooltip/popover；无 hover 注入）；light 沿用 R232 阻塞；主题保持 dark。证据 `dist/acceptance/20261223-r233-p12/REPORT.md`。
- **构建/安装**：build2 tablet/phone 均 BUILD SUCCESSFUL（tablet 4m6s、phone 1m4s，0 error），`qa-identity restore` restored 8；tablet HAP 20:07:37 / HSP 20:04:33 已覆盖安装到 7ZU（先 HSP 后 HAP，保留数据，home 指纹不变），真机 QA pid 62048 / win 150 focused；Host 48480、mock 24904 在线。证据 `dist/acceptance/20261223-r233-build2/`、`dist/acceptance/20261223-r233-p11/device2/`。
- **清单与 §三重评**：文档门禁/`git diff --check` 通过。§三 1–6 仍均未勾：1=ok22/672（light/toast/tooltip/drill 缺）；2=官方抽屉 <1024 已接入且 320vp 真机验证 opener/展开/BACK·ESC 收起/选会话收起/≥1024 回归，遮罩点击收起与 toggle 未达标、256–768 对照与浮窗恢复全链路未齐；3=S5 文本与附件 chip 端侧闭环 PASS（真实 file part 回执），引用 chip 与文本正文同轮回环未验、发布形态可信根未开放；4=材质/遮挡未验；5=长历史稳态根因已定位（ArkWeb 网络/IO/合成 + 主/UI 原生线程，隐藏探针非主因），稳态 14.6%–20% 仍 >8%，切会话 render RSS 未完全回收；6=r41/夹具锚点已转绿，剩 ai-disclosure 3 调用 + node-output-bounds 自检环境 + R231 env 项未清。均无完整勾选证据。

**R234 汇总（2026-12-23 P1.1 抽屉 toggle/遮罩源码修复与真机验收、P3 render 归属枚举与暖池评估、P2 引用 chip 端侧闭环、P1.2 light 探测、门禁库存/ai-disclosure/env 审计）**

- **P1.1 官方抽屉收尾（源码修复 + 真机 VERIFIED/PARTIAL）**：`DesktopWorkspace.ets` 新增 `toggleSidebarDrawer()`（仅 `tabletNarrowDrawer()` 档生效）、`SidebarDrawerScrim()`（全尺寸 `Column`，`desktop_back_native_scrim`、`HitTestMode.Block`、onClick `closeSidebarDrawer()`、id `desktopSidebarDrawerScrim`、a11y 文案 `desktop_experiment_collapse_sidebar`、`accessibilityLevel('auto')`，条件 `sidebarDrawerOpen && tabletNarrowDrawer()` 挂载，关闭态不挂载），`SidebarDrawerContainer()` 内容子改为 `Stack{WorkbenchContentColumn(); 条件 scrim}`；opener onClick 改走 toggle、accessibilityText 随 `sidebarDrawerOpen` 双向切换（expand/collapse）。`tools/check-entry-tablet-drawer.mjs` 增 toggle/scrim/a11y 锚点，自检 12→18 变异体全判红；15 静态门禁主跑+自检、`check-arkts-entry --self-check/--clean`（2m55s 0 error）均 0；`gates.yml` 抽屉步骤名更新为 18。真机 build（R234）320vp=608px：opener `[453,329,521,397]` 可见、无 scrim VERIFIED；点 opener 展开面板 `[453,397,955,1651]`（502px≈264vp）、scrim `[453,397,1061,1651]` Block/clickable、主面未误触 VERIFIED；**点遮罩中点 (1008,900) 收起、scrim 消失、标题/会话不变、QA 存活 VERIFIED**；**opener 再点 toggle 收起 VERIFIED**；BACK/ESC 收且 QA 不退 VERIFIED；选会话 0f24b0ef 收起且标题切换 VERIFIED；≥1024 宽态常驻侧栏 532px/280vp、5 会话保留、无 opener/scrim/SideBarContainer/自绘顶栏 VERIFIED。焦点/读屏 PARTIAL（布局树不暴露 accessibilityText/level/focused，仅源码与静态断言证据）。证据 `dist/acceptance/20261223-r234-p11/REPORT.md`、`device/REPORT.md`。
- **P3 长历史稳态（诊断；未改 ArkTS 源码）**：两个 15s 静置窗主进程 CPU 13.9%/14.4%（均值 **14.2%**）>8% 未达标；主进程 RSS 905,774 KB；render 7 个（布局 6 个 Web 节点全 about:blank + 1 个暖池空闲备用），render RSS 1,933,307 KB。面归属（pid/CPU/RSS 启发式）：主面板正文 Web 3537/5.1%/339MB；会话区域页眉 1560/4.0%/301MB；正文第二份/皮肤采集器 4663/3.9%/300MB；侧栏行投影 3564/4.0%/293MB；composer/动作条投影 8104/3.9%/287MB；隐藏探针 1×1 面 8226/3.2%/286MB；暖池备用 8246/0%/122MB。探针 A/B：停三探针主 CPU 14.2%→16.6%、render 7→9、render RSS +536.7MB（停用反而触发暖 render churn，非稳态主因）；恢复后终态 7 render。源码核对：A/P 隐藏面已有抑制闸与 4s 卸载，坞/动作条/皮肤面多为条件挂载或 opacity/hitTest 抑制；P1–P3 候选补丁（隐藏探针整棵卸载、右坞/非活动页签条件卸载、离屏/零面积与皮肤采集器清理）已列方案，本轮未实施，无 After 读数。暖池：`RenderProcessMode.SINGLE` 已设（`EntryAbility.ets:1890`），ArkTS 层无暖池上限/空闲超时/高水位归还 API，仅能及时卸载 Web 与 `trimMemoryByPressureLevel`；空闲超时/池大小/高水位归还需引擎/HSP/核心树改动（BUILD-GUIDE §6.5）。证据 `dist/acceptance/20261223-r234-p3/REPORT.md`。
- **P2 引用 chip 端侧闭环（VERIFIED）**：QA composer 输入 `@` 唤起候选面板（9 会话 + 2 原始插件设置，节点 `desktopPaletteChoice-0…10`）→ 点选会话引用，草稿绑定引用气泡 → `desktopComposerSubmit` 端侧提交。活动会话 `session-d6737870-…`：user **seq45** text `@R208 mock assistant…`（rpcId `req-c889bef0-…`），user **seq46** source `kind=session-reference` / `form=recall`，引用 `session-0f24b0ef-…`，capturedThroughSeq 19，快照 2 条（真实回传，非合成回执）；assistant **seq49**（deepseek-flash，usage 1/2/3，finish stop）。cursor 40→51、user 7→10、assistant 2→3；mock total 84/POST 57→85/58；提交后 composer 清空、无残留 chip，历史引用气泡节点 `desktopInlineReferences-ev-45`。限制：仅构造会话引用，文件/目录引用候选未单独构造；草稿态 chip 节点未在布局树枚举（RichEditor 内联）；自由正文落字链路未核验。证据 `dist/acceptance/20261223-r234-p2/REPORT.md`。
- **P1.2 状态矩阵（ok 22/672，持平）**：`pairs-r234.json` ok22 / not-shot254 / missing-webui288 / blocked108；`validation-r234.json` 0 error、0 warning；compare 22 ok（离线 partial-diff 旁证）。light 全部尝试不可行：`param get` dark/theme/night 键 errNum 1002、settings/wm/am 无二进制、uitest 无主题命令、bm/aa 无外观控制、QA「鸿蒙特性设置」无外观选择器、`ui-theme.preference=dark`；settings/mutate 可持久化 light 但真机不重绘（未写持久化偏好）。toast：复制助手消息无 toast 节点；长按分享图标弹系统分享面板（非应用内 tooltip）；tooltip 无 hover 注入；guide 沿用 R233 帧。证据 `dist/acceptance/20261223-r234-p12/REPORT.md`。
- **门禁库存/ai-disclosure/env 审计（静态）**：抽屉门禁已登记 `gates.yml:386-388`，主跑 0、自检 18/18；`check-p3-performance-redundancy` 已登记 `:1821-1827`；`check-gate-inventory` 当前一致（772 步骤/445 脚本/508 check/72 排除）。缺口：`check-pc-tablet-parity.mjs`、`check-device-form-distribution.mjs` 仍挂 `check-gate-inventory.mjs:74/:47` 的陈旧排除（R234 复跑 main=0，建议按报告 §1.3 diff 登记）；AGENTS §7 引用的 `gen-full-yml-gates.py`/`rerun-gates.py` 不存在（实际为验收目录 `scripts/runner.mjs`）；FEATURES/HANDOFF 台账滞后。ai-disclosure：`check-ai-disclosure-scope.mjs` 主跑/自检仍 rc=1，披露面契约全过，红灯为 `0.3.0-rc.4+dshm.47` 的 conversation 包（`17e8e3a9…`）未在 `REVIEWED` 登记且变换序列未评审，不能直接补登记；关闭路径=§6.5 重打核 pristine→维护者评审留记录→登记已评审哈希对→复跑（`gates.yml:137-140,1202-1208`）。env 仍红 13 调用 + node-output-bounds 自检 + disclosure 3 调用：缺 /bin/sh（uml-verify/dsh-cli-current-core/cli-shim-semantics）、CLT/SDK（pc-toolchain、node-output-bounds 自检 `::pread`）、python3 POSIX（python-async-worker）、WASM/jitless（undici、fetch-shim）、0600 平台语义（host-switch）、受控 Profile（computer-control）、随包件未物化（gen-oss-notices stale、libnode-so pristine、cloud-import 夹具）。证据 `dist/acceptance/20261223-r234-gates/REPORT.md`。
- **构建/安装**：R234 build tablet 3m34.8s / phone 59.6s，均 0 error，`qa-identity restore` restored 8；tablet HAP 101,071,502 B（21:15:42，`97ECE537…`）/ HSP 483,168,517 B（21:13:33，`E46CD433…`）；phone HAP 11,884,720 B / HSP 483,168,589 B。tablet 先 HSP 后 HAP 覆盖安装到 7ZU（home 指纹 links=14 size=3440 保留），QA pid 24952 / win 155 focused；Host 12804、mock 13884 在线、隧道在位。证据 `dist/acceptance/20261223-r234-build/REPORT.md`、`dist/acceptance/20261223-r234-p11/device/commands/02-install.log`。
- **清单与 §三重评**：文档门禁/`git diff --check` 通过。§三 1–6 仍均未勾：1=ok22/672（light/toast/tooltip/drill 缺）；2=官方抽屉 toggle/遮罩/BACK·ESC/选会话/≥1024 回归已真机 VERIFIED，焦点/读屏仅 PARTIAL、256–768 对照与浮窗恢复全链路未齐；3=附件 chip 与引用 chip（session-reference 真回传）端侧闭环 PASS，文件/目录引用与文本正文同轮回环未验、发布可信根未开放；4=材质/遮挡未验；5=稳态 14.2% 仍 >8%，7 render 归属已枚举并定位为引擎网络/IO/合成开销，隐藏探针非主因、卸载补丁待实施、暖池 ArkTS 无上限 API；6=抽屉门禁 18/18 与库存一致，`check-pc-tablet-parity`/`check-device-form-distribution` 待登记，ai-disclosure 评审未决（非代码缺口），env 项缺工具已列清。均无完整勾选证据。

**R235 汇总（2026-12-23 P3 源码实施与前后真机复测未达、P2 文件/目录引用与自由文本 NOT-VERIFIED、门禁排除修复与文档路径、构建安装）**

- **P3 源码实施（未能降低稳态；真机前后对照未见收益）**：`DesktopWorkspace.ets`（+44）新增 `shellProbeSettled`/`shellProbeSettleTimer` + `armShellProbeSettle()`（800ms 静默窗，inspector 在途不收口；槽位报到即推、复位点 rearm/换宿主/插件变更/新一轮/消失清理），`surfaceShellProbeSuppressed()` 并入收口态 → `ShellSlotRegistryProbe`（P 1×1 整壳探针）报到静默窗结束整棵卸载（非 enabled(false)），可重建；`rowProjectionTarget()` 补窄窗抽屉关闭闸（`tabletNarrowDrawer() && !sidebarDrawerOpen`）；`DesktopConversationPane.ets` `PluginToolsOverlay` 收紧为 `pluginToolsOpen && (!embedded || pageVisible)`。A 自举探针（4s/25s）、皮肤采集器、右坞、区域页眉审计为既有条件挂载，仅补锚点，R228 滚动窗口区域面休眠不变量保留。`check-p3-performance-redundancy.mjs` 新增 I1–I5 + 9 防回退变异体（总 25 变异体判红）；`qa-surface-timing`/`qa-sidebar-startup`/`qa-native-panel-target`/`check-native-plugin-surface` 桩补齐；41 项 check 主+自检全 0，`check-arkts-entry --self-test`/`--clean` 0 error，15 静态门禁 0。证据 `dist/acceptance/20261223-r235-p3/SOURCE-REPORT.md`、`gates-log.txt`。
- **P3 真机前后对照（R235 包，同会话同数据，15s 静置窗）**：安装前基线 13.2%（峰 13.6）、render 7、render RSS 1,826,620 KB、Web 节点 6；After 14.4/14.0（均值 **14.2%**，峰 14.8）、render 7、render RSS **1,828,981 KB**、Web 节点 6（消失 0/新增 0）。**主 CPU ≤8% 未达；render RSS 明显下降未达成**（较 R234 记录 −101.9MB 落在会话/churn 噪声，较本轮基线 +0.13%）；**P 1×1 探针未消失**（2×2 Focus-14 残留，布局树无类型标签，待区分 A/P 探针及在途 inspector/rearm）。残留 6 面 render（256–290MB/面）+ 1 暖池空闲 122,196 KB。功能回归：右坞插件面板展开→关闭卸载→重开重建 VERIFIED；设置三 Tab（运行状态/云备份/显示）无缺项 VERIFIED；窄窗 608px opener 展开/遮罩点击收起/BACK 收起 VERIFIED（R234 修复未回归）；**ESC 收起该轮 NOT-VERIFIED**（escape 与 2051 发键未收，源码 `DesktopWorkspace.ets:18946` handler 在场，R233/R234 曾验过，疑似工具键码/焦点落点，待物理键盘复核）；宽态 ≥1024 常驻侧栏回归 VERIFIED；探针按钮可见性 PARTIAL（dsh-context 入口在场、probe2 命令标签在正文 Web 内，独立按钮受布局树缺 focus/editable 与中文 IME 限制未树内定位）。证据 `dist/acceptance/20261223-r235-p3/device/REPORT.md`。
- **P2 补充（A/B 均 NOT-VERIFIED，未触发新提交）**：A 文件/目录引用——`@` 面板 11 条 = 9 会话引用 + 2 原始插件设置，文件/目录分组 0；`fileReferences/list` 返回 `[]`；`sessionReferenceResolver/candidates` 9 条与面板一致；无可点选文件/目录行。B 自由文本——`uitest uiInput inputText` 与 `devecocli ui text` 输入 ASCII 均被软中文 IME 拼音污染成 `白35` 并弹候选；单字符 keyEvent 2017(A) 仅进预编辑，RichEditor 已提交文本为空；设备无 pasteboard/clipboard 可写命令（`/bin/paste` 为 coreutils 行合并）；原生 RichEditor 拒绝 cleartext/uinput 直清。计数基线=终态：cursor 51 / records 52 / user 10 / assistant 3，mock total 85 / POST 58。证据 `dist/acceptance/20261223-r235-p2/REPORT.md`。
- **门禁/文档**：`tools/check-gate-inventory.mjs` 删除 `check-device-form-distribution.mjs`、`check-pc-tablet-parity.mjs` 两条陈旧排除；`.github/workflows/gates.yml:394-400` 各加主跑一步；`check-gate-inventory` 主跑 0（**774 步 / 447 脚本 / 508 check / 70 排除**）、自检 9/9；两脚本主跑 0；文档门禁 0。工作树 gitignored 的 `AGENTS.md` §7 已更新真实回放说明：本树/主仓无 `gen-full-yml-gates.py`/`rerun-gates.py`，回放用验收目录 `scripts/runner.mjs`（例 `dist/acceptance/20261222-r226-gates/scripts/runner.mjs`），对照最新全量快照 `dist/acceptance/20261223-r230-gates/full-gates.json`；因 `/AGENTS.md` 被 .gitignore，该修改不入库（仅本地）。ai-disclosure 保持待评审不绕；env 项不造假。证据 `dist/acceptance/20261223-r235-gates/REPORT.md`。
- **构建/安装**：R235 build tablet 4m3.2s / phone 1m5.3s，均 0 error，`qa-identity restore` restored 8；tablet HAP 101,077,020 B（22:36:57，`221167D6…`）/ HSP 483,168,516 B（22:34:11，`90E8FA2E…`）；phone HAP 11,884,719 B / HSP 483,168,591 B。tablet 先 HSP 后 HAP 覆盖安装 exit 0（home 指纹 links=14 size=3440 保留）；QA pid 46855 / win 157 focused，Host 12804 / mock 13884 / 反向隧道在线；三探针 installed+enabled，活动会话 `d6737870…` 与长会话 `703bbf63…` 保留。证据 `dist/acceptance/20261223-r235-build/REPORT.md`、`dist/acceptance/20261223-r235-p3/device/REPORT.md`。
- **清单与 §三重评**：文档门禁/`git diff --check` 通过。§三 1–6 仍均未勾：1=ok22/672（light/toast/tooltip/drill 缺）；2=官方抽屉 toggle/遮罩/BACK/选会话/≥1024 回归已 VERIFIED，ESC 本轮快速回归因工具键码未验（待物理键盘复核），焦点/读屏 PARTIAL；3=附件 chip 与会话引用 chip 端侧闭环 PASS，文件/目录引用与自由正文 NOT-VERIFIED（无候选/IME 污染），发布可信根未开放；4=材质/遮挡未验；5=稳态仍 **14.2% >8%**，R235 源码实施后 render 7/Web 6/RSS 基本持平，2×2 探针残留未收口，下步需区分 A/P 探针与在途 inspector/rearm 并转向引擎/核心层剖面；6=库存一致（774/447/508/70）且两旧门禁已登记，ai-disclosure 评审未决，env 项缺工具已列清。均无完整勾选证据。


**R236 汇总（2026-12-24 P1.1 ESC 键码订正与窗口恢复闭环、P2 文件/目录引用链路与动作条 7 项、P3 长静置复测、门禁 18 红审计；§三-2 首次勾选）**

- **§三-2 可缩放窗口：已勾选。** R233/R234 已测官方抽屉 ≤1024 窄窗（608px/320vp）展开/遮罩/toggle/BACK/选会话收起与 ≥1024 宽态常驻侧栏；R232 已测 freeform 608px 与分屏 1549px（815vp SPLIT_PRIMARY）；**R236** 追加：最小宽度钳制 608px、点系统最小化按钮后窗口列表为空而 pid 46855 存活、`aa start` 热恢复同进程同窗口 157 同 freeform 矩形 `[453,257,608,1394]`、标题栏拖拽移动 `[453,257]→[573,324]` 并可归位、终态宽态 2240px 恢复。R193 256–768 宽度对照按原记录覆盖 Chromium/原生计算；`devecocli ui window` 仅 list 无几何设置 CLI 属工具限制，几何调整全程 `ui drag` 手势实测。证据 `dist/acceptance/20261223-r236-going/REPORT.md`（§4）、`dist/acceptance/20261223-r232-p11/REPORT.md`。
- **P1.1 官方抽屉 ESC：VERIFIED（订正 R235 误判）。** SDK `@ohos.multimodalInput.keyCode.d.ts`：`KEYCODE_ESCAPE=2070`、`KEYCODE_SYM=2051`；R235 用的 2051 本就非 ESC。窄态重开抽屉后 `devecocli ui press_key escape` 两次（E1/E4）与 `press_key 2070`（E2）均收起（scrim=0、rows=0），对照 `2051`（E3）不收，QA pid 46855 全程存活；源码 `DesktopWorkspace.ets:18934/18946-18951` handler 在场。**焦点/读屏仍 PARTIAL**：opener/遮罩/会话行 description 在 uitest 原始树为空、无叶子原生控件报 focused=true（焦点链末端 rootWebArea/ArkWeb），读屏标签生效性无法由命令行区分（`lib` 未暴露）。
- **§三-4 叠加/遮挡：PARTIAL。** 遮罩 `desktopSidebarDrawerScrim` `hitTestBehavior=Block`、`#99000000`，压暗像素 L 51.5→20.8（ΔL −30.7）；命令面板 Popup（11 项，ESC 可关）、模型根菜单/二级钻取、反馈 Dialog 可达并可关闭；浮层开启时点面板外区域 Popup 不误触底层，但「底层可点控件被浮层拦截」的正向对照未取得，插件/设置面位于 ArkWeb 内嵌表面无法在布局树深入，故不勾。
- **P1.2 补帧（ok 仍 22/672，未改 R234 已登记 pairs）：** 钻取子菜单（模型根菜单→二级列表）dark 真机帧新采并可达；toast 复制后 300/800/1500ms 无 Toast 节点/无浮层；tooltip 长按落到反馈模态、无 hover 注入；light 未写偏好未冷启（缺有效受控冷启 token，`ui-theme` 保持 dark）。证据 `dist/acceptance/20261223-r236-going/`。
- **P2 文件/目录引用与自由文本（PARTIAL，新证据）：** 向活动隔离工作区 `D:\Temp\dshm-r206-host\dsh\home\workspace` 放 `qa-r236-ref.md`(156B)/`qa-r236-dir/note.txt`(55B) 夹具后，`fileReferences/list` 返回 3 条候选（目录/md/子文件），`@` 面板出现文件/目录候选（含 `desktopReferenceDrill-0` 钻取箭头）→ 草稿文件/目录 chip → `desktopComposerSubmit` 端侧提交 → user seq56 `d0c89371-…`（`@qa-r236-ref.md`）/seq65 `1230aa59-…`（`@qa-r236-dir/`）+ assistant seq58/66 上屏、composer/chip 清场 PASS；但两轮持久化记录都只有 text part，**无独立 file/directory reference part、快照或 receiptId**，结构化引用契约待产品确认 → A NOT-VERIFIED（链路已通）。B：probe2 覆盖层草稿桥在会话 `0f24b0ef` 落字（`insertOk=true, insertTextLen=24, overlayTokenLen=148`）→ 原生发送 → user seq25 `cfa9cc57-…` text part + assistant seq28 `2c6cb80a-…` + mock POST 61 闭环 PASS；活动会话 `d6737870` 上 probe2 面板未挂载（原因待查）→ PARTIAL。C：最新助手回复 7 项动作 Copy/Like/Dislike/Fork/ReadAloud/Share/OriginalActions 逐项点击，无崩溃/pid 存活，反馈未提交、分享未选目标、minibar/分享面板/原生动作菜单全部关闭；Fork 产生继承会话 `session-aa96c58a-ccbc-436d-8e5e-1802ed6717b5`（按纪律未删，待授权清理）。夹具已删、`fileReferences/list` 回 `[]`、composer 清空、QA 留宽态会话页。证据 `dist/acceptance/20261223-r236-p2/REPORT.md`。
- **P3 残留 2×2 探针与稳态 CPU（无源码改动）：** 离线逐条排查 A 自举探针/ P 整壳探针/inspector 闸/acceptShellSlotModes/抑制闸/轮未收口/几何误认七个候选，R235 收口链路在位且门禁 I1–I5（25 变异体）覆盖，未发现可静态守住的缺陷，未硬改源码。真机长静置（P2 结束后远超 40s）复测：主进程 CPU 均值 **11.6%**（峰 13.6%，仍 >8%）、主 RSS 771,558 KB、render 7、render RSS 1,815,634 KB、Web 节点 6（2×2 隐藏面 `[998,472,1000,474]` 仍在场；与 R234 旧包基线同位同形，非 R235 回归）。R234 探针停用 A/B（14.2%→16.6%）与 R233 hiperf 表明主因在内嵌 ArkWeb 网络/IO/合成与主/UI 原生线程，探针面非主因；hilog 环形缓冲已无 DshSurface 行。源码门禁复跑：p3 主跑 0 / 自检 25 判红、check-native-plugin-surface 与 check-zero-thirdparty-surfaces-r25 主+自 0、check-arkts-entry --self-test 9 样例 ok + --clean 0 error。证据 `dist/acceptance/20261223-r236-p3-src/REPORT.md`、`dist/acceptance/20261223-r236-p3/device/REPORT.md`。
- **§三-6 门禁审计（18 红，无法合法清除）：** 当前树复跑确认剩余 18 调用判红 = ai-disclosure 3（dshm.47 conversation 包未评审未登记 `REVIEWED`，须 §6.5 重打核→评审→登记→复跑，不绕过）+ env/受限 15（node-output-bounds 自检缺 `::pread`、cloud-import POSIX cwd、/bin/sh×4、受控 Profile、CLT/SDK、WASM/jitless×2、0600 语义、OSS 声明漂移、python3 POSIX×2、libnode pristine）；R232 12 调用与 R235 登记门禁、库存 774/447/508/70 主+自举复核保持绿色；无安全离线可清项，本轮未改任何门禁/源码。证据 `dist/acceptance/20261223-r236-gates/REPORT.md`。
- **构建/安装/清单：** 本轮零源码改动，无需重构建/重装（沿用 R235 已装 QA 包 pid 46855 / Host 12804 / mock 13884 / 隧道在位）；文档门禁与 `git diff --check` 通过。§三 1–6 复核：1 不勾（ok22/672，light/toast/tooltip/drill 未纳入配对）；**2 已勾**（R232/R236 窗口全链路）；3 不勾（文件/目录结构化引用 part 契约待确认、活动会话 probe2 未挂载、发布可信根未开放）；4 不勾（PARTIAL）；5 不勾（稳态 11.6%>8%）；6 不勾（18 红：disclosure 3 + env 15）；7 保持跳过。


**R237 汇总（2026-12-24 light 主题真机打通与遮挡正向对照、文件引用契约判一致、新一批 WebUI↔ArkUI 差异排查、工作区令牌门禁正则修复；§三 仍仅第 2 项勾选）**

- **§三-1 light 打通（仍不勾）：** `settings/mutate`（宿主偏好隔离 Host 可写）设 `ui-theme.preference=light`（revision 0→1）→ `aa force-stop` + 带参受控冷启（pid 30449/窗口 164）→ 原生壳与 ArkWeb 主面全部转浅（侧栏亮度 37.1→239.3、主面 21.1→255、输入卡 39.0→244.9）；采得 6 张 light 真机帧（会话/设置通用/插件管理/命令面板/模型菜单/反馈模态），随后写回 dark（revision 2）二次冷启验证恢复（终态 pid 34542/窗口 166、偏好 dark）。状态帧另得 disabled（空输入提交钮）、selected（会话行/对话 tab）、focused 链（止于 ArkWeb）；toast/tooltip/checked/skeleton 仍阻塞（复制后无 Toast 节点、长按落反馈模态、无 hover 注入）。成对配对 ok 仍 22/672（light 新帧命名未对齐矩阵 screen，未并入 pairs）。证据 `dist/acceptance/20261223-r237-device/REPORT.md`。
- **§三-4 遮挡/材质（仍不勾）：** 两组正向对照（命令面板、模型菜单打开时点被 Popup 覆盖的提交钮/侧栏行/会话区）均无副作用（会话 11 条 0 增 0 减、未切会话、mock 89 行不变）；受限为列表外点按使 Popup 按标准收起，缺「浮层保持开启」纯保持态正例。源码核对沉浸材质分级保留（菜单 THICK systemMaterial、控件 REGULAR、外壳 THIN、设置 THICK 玻璃/backdropBlur 回退、遮罩 #99000000 Block），真机可见模态压暗（主面 ΔL −23.4、侧栏 ΔL −47.8）与圆角层次；毛玻璃强度/模糊度 CLI 不可量化。证据同上。
- **§三-3 引用契约判一致（仍不勾）：** 核心树源码证据确认上游 `@file/@dir` mention 只在 text part（不发独立 file/directory reference part/快照/receiptId；上传附件才落 FileBlock、会话引用才落 `session-reference`），ArkTS `PromptContentPart` 与 `DesktopConversation.send()`/`submitFrozenDraft`/`SessionHub.sendPromptNow` 逐字对应、未漏传；R236 seq56/65 text-only 与契约吻合。probe2 仅 0f24b0ef 挂载、d6737870 不可达：离线定位为承载表面切会话后 stale adopt（H1）/右槽锚点未投影（H2）假设，非原生壳缺陷，报告给出 5 条在线复测步骤。真实原包 action-cards/非零 Token/事务回滚/发布可信根仍未闭环。证据 `dist/acceptance/20261223-r237-refcontract/REPORT.md`。
- **新一批 WebUI↔ArkUI 差异排查（A/B 两包，代码零改动）：** A 包对照 12 个桌面域（用户气泡/动作行、附件卡、上下文浮层、用量 pill、目标条、待办坞、队列坞、动作卡、运行态/推理头、发送钮、右坞外壳）与原版 ModuleCSS/design-platform 令牌，几何/字阶/状态色一致，输入卡/坞卡片继续用 `composerMaterial()`/`systemMaterial` 表面令牌，**未为贴近 WebUI 平面底移除沉浸光感**；B 包对照 12 个壳层域（右坞页签/浮板、侧栏常驻行、hover wash、设置玻璃、抽屉/ESC/遮罩、菜单、双/三壳同构、Hero 品牌标、设置子页、插件面）21/22 门禁绿，`check-workspace-tokens` 原判红为本轮定位的**门禁正则漂移**（现行顶栏三分支新增 `tabletDrawerLeadingVisible()` 抽屉档）而非 UI 回退——本轮已修 `tools/check-workspace-tokens.mjs` 正则并新增自检变异体「平板窄窗抽屉 opener 丢失」，主跑 0/自检 0。残余列表：R1 会话行悬停 HoverCard 未实现（跨组件，门禁 C1 已注记）、R2 原生壳 hover Tooltip 缺失（需产品决策/真机 hover 通道）、R3 新会话远端权限闸 `session/create` 语义待权限快照核实、R4 引导 More 卡片常驻（菜单非空、轻微保留）、R6 PC 顶栏第二新会话钮待产品确认。证据 `dist/acceptance/20261223-r237-ui-a/REPORT.md`、`dist/acceptance/20261223-r237-ui-b/REPORT.md`。
- **§三-6 门禁：** 除上述 `check-workspace-tokens` 正则修复转绿（主+自检 0）外，其余 18 红维持 R236 审计（ai-disclosure 3 待评审 + env/平台 15）；本轮仅改 tools 单个门禁脚本，无产品源码改动 → 不需重新构建/安装。
- **§三复查：** 1 不勾（ok 22/672，light 已通但配对未登记，toast/tooltip/skeleton 缺）；2 已勾（不变）；3 不勾（引用契约一致，但真实原包矩阵/发布可信根未闭环）；4 不勾（PARTIAL）；5 不勾（稳态 11.6%>8% 未变）；6 不勾（18 红未清）；7 保持跳过。

**R238 汇总（上游 gh443/main 07257454 合并对齐：28 冲突文件解决、双端构建与平板真机冒烟；§三 仍仅第 2 项勾选）**

- **上游对齐合并：** `gh443/main`（`07257454`，2026-12-24 10:29「ArkUI 开关与勾选控件统一为沉浸光感样式」；含 origin/main `007fc338`、github/main `49797886`、github-upstream/main `a122b23c` 全部 98 个新提交）以 `--no-ff --no-commit` 合入；备份分支 `backup/codex-arkts-ui-pre-sync-20261224` @ `904024f3`，本地 16 提交经合并提交保留，`docs/HANDOFF-20261214.md` 保持未跟踪不提交。28 个冲突文件（79 处 hunk）全部清零：entry/tablet 吸收上游 `ImmersiveSwitch`/`ImmersiveCheckbox` 沉浸光感控件与 Companion 三件套/`openCompanion`/耳机语音桥，保留本地桌面工作台/抽屉/菜单/`WebActionMenu`/探针去抖；phone 吸收上游 `MeFeatureRow(iconKind)`/`PressSurface`/第二行扫描布局/风格面板并保留 R24-5 云同步模态、P2-10 扫描钮、探针节流与主题重采门控；platform 保留滚动条/粘贴垫片并接入 `ImmersiveMaterialKit` 新材质与 `FilePicker.pickImage`，`ReadAloud` 合并单例与窗口钩子；hostcore 双补丁全保留，`gates.yml` 修复缩进并通过 YAML 解析；`ImmersiveMaterialKit.actionButtonMaterial` 统一为 string→上游 THICK+#66FFFFFF / 资源→REGULAR。合并后兼容修复：`entry/module.json5` 以 `definePermissions` 补声明本机 SDK 26.0.0.105 未收录的 `LOCAL_DEBUG_OTHER_APPS`（与 Profile ACL 同口径），`CuaLauncher`/`ComputerControlService` 权限常量加 `as Permissions` 编译期断言（待 SDK 更新可移除）；`entry`/`tablet` 中文 `string.json` 去重 `action_paste`；`phone/MobileShell.ets` `MeFeatureRow.subtitle` 改为 `ResourceStr` 以兼容本地化 `pluginSummary`；`check-tablet-account-menu-native` 同步上游「语音伴随」账号菜单项并保持自检通过。
- **验证：** `check-arkts-entry --clean` 0 error（--self-test 9 样例通过）；permission-surface（entry 28 / tablet 19 / phone 11）、dual-shell-parity、triple-shell-parity、phone-shell-parity、tablet-account-menu-native（主+自检）、web-mouse-selection、uml-workspace-root、gate-inventory（776 步/449 脚本/510 check）、doc-index、doc-refs、workspace-tokens、idempotent-configure、phone-cloudsync-modal-r24、icon-tint-r17、visual-dark-impl-4/5、immersive-material 均 exit 0；`check-store-readiness` 因本机未跟踪/忽略的 `build-profile.json5`（JSON5 无引号键）解析失败属既有本地环境条件；`check-theme-write-queue` 仍红（`phone/MobileShell.ets` `writeSettingPath(` 为双方基线既有，非合并冲突区）。`devecocli build --product tablet`（110 tasks）与 `--product phone`（110 tasks）均 BUILD SUCCESSFUL；平板 `7ZU0226403000317` QA 包 `com.dshm.dshmstartupqa` 按 HSP→HAP `hdc install -r` 覆盖安装成功，带参冷启 pid 64223/窗口 167 前台，真机截图确认 dark 会话页、原生侧栏与 probe2 面板正常。证据 `dist/acceptance/20261223-r238-merge/REPORT.md`、`groupA-REPORT.md`～`groupD-REPORT.md`、`device/r238-idle.jpeg`。
- **§三复查：** 1 不勾（ok 22/672 未变，本轮未新增配对帧）；2 已勾（不变）；3 不勾（真实原包矩阵/发布可信根未闭环）；4 不勾（PARTIAL，本轮合入上游沉浸控件但未新增遮挡/材质真机量测）；5 不勾（稳态 11.6%>8% 未重测）；6 不勾（18 红未清，另 `check-theme-write-queue` 既有红、`check-store-readiness` 本地配置条件）；7 保持跳过。R6 差异项（R1 HoverCard、R2 原生壳 Tooltip、R3 新会话权限闸、R4 引导 More 卡片、R6 PC 第二新会话钮）与 `openWebAccountMenu` 旧桥/AboutPanel designReferences 待后续轮次。

**R239 汇总（2026-12-24 清单项推进：pairs light 帧核对、probe2 在线复测与 hover/遮挡补证、R6 五项定性、既有门禁排查、合并遗留清理与构建推送；§三 仍仅第 2 项勾选）**

- **§三-1 light 帧并入 pairs（ok 仍 22/672）：** `dist/acceptance/20261224-r239-pairs/REPORT.md`。R237 的 7 张 light 真机帧无一升为新 ok：2 duplicate-existing-ok（native-plugin-idle-light-tablet / native-settings-general-light-tablet，R234 已 ok）、2 blocked-missing-webui（command-panel / model-menu，B 类 WebUI 夹具缺失）、2 unmapped-state-mismatch（session-idle / session-back）、1 unmapped-no-matrix-cell（light-feedback-modal，反馈 Dialog 矩阵无格）；672 格计数 ok 22 / not-shot 254 / missing-webui 288 / blocked 108，逐格 diff 0。阻塞根因为 R237 帧命名用简写 `tablet`、矩阵规范为 `tablet-qapair`，报告 §4/§8 给出逐帧规范文件名与补齐方案。
- **§三-3 probe2 在线复测（仍不勾）：** 平板 QA 包在活动会话 `session-7c0786b1-…` 上 probe2 面板可见且绑定一致；切到 R208 种子会话面板消失、切回恢复（按会话/右坞标签状态，非永久 stale）。新建 `session-ae8e4b8a-3c1f-4054-8af1-091034466c91` 后 probe2 立即挂载并绑定新会话，点「① 草稿落字」写入 `R201-PROBE2 草稿落字（独立草稿通道）`（`source:"draft2"`），点提交后 mock 日志 89→91、user 气泡与助手回复上屏（`source:"fresh"`，`snapshotLen:85`）——新建会话挂载/落字/提交闭环；R208 种子会话无面板属会话状态差异（H3 线索）。证据 `dist/acceptance/20261224-r239-summary/REPORT.md` §3、`dist/acceptance/20261224-r239-device/device/r239-probe2-*.jpeg`。
- **§三-4 hover/遮挡补证（仍 PARTIAL）：** `uinput -M -m x y` 可注入鼠标悬停；悬停助手消息出现 Copy/Like/Dislike/OriginalActions 操作条；悬停侧栏/顶栏 1.2s 无 Tooltip 节点（R2 仍缺）；长按弹系统文本选择菜单；点 Dislike 打开反馈 Dialog；Dialog 开启时点底层侧栏会话行，Dialog 关闭但活动会话/`probe2` 绑定未变（底层未触发）——拦截正例成立，但外点自动关闭非「浮层保持开启」纯保持态。证据 `dist/acceptance/20261224-r239-device/device/r239-feedback*.json`、`r239-hover*.json`。
- **R6 差异五项（保留，无代码改动）：** `dist/acceptance/20261224-r239-r6/REPORT.md`：R1 HoverCard 属新增逐行交互面（800ms 定时/跨行清理，离线量测不足）；R2 壳 hover Tooltip 待产品口径；R3 `session/create` 权限闸缺快照证据；R4 引导 More 卡片无可等价注册信号；R6 PC 第二新会话钮待产品确认。16 个离线门禁 exit 0。
- **既有门禁排查（不改脚本）：** `dist/acceptance/20261224-r239-gates/REPORT.md`。`check-theme-write-queue` 断言 `doesNotMatch(phone,/writeSettingPath\()/` 命中 `phone/.../MobileShell.ets:1574`，为 `SessionHub.shared()` 共享队列（命名空间 `llm-pi-ai`、走 `settingWrites.enqueue`），上游同文本、该门禁仅本地存在，且断言早于手机写入并与在网 `check-mobile-ui.mjs:118` 要求手机壳含 `writeSettingPath` 直接冲突，未硬改。`check-store-readiness` 崩溃于 `looseJson()` 解析本机 gitignored `build-profile.json5:2` 的 JSON5 裸键 `app: {`（禁止修改该文件），HEAD/上游同源、旧基线也崩，且补解析后 §3 仍因本机 profile 缺交付模块 tablet 判红（另有 `definePermissions`/`kernel.*` 整文件正则误报），不可放宽。
- **合并遗留清理与落地源码：** `dist/acceptance/20261224-r239-leftovers/REPORT.md`、`dist/acceptance/20261224-r239-summary/REPORT.md`。旧 `openWebAccountMenu` 桥保留（tablet WebApp 在用且门禁钉死）；entry `AboutPanel.ets` 移植 `designReferences` 段（+33，资源键 `desktop_about_design_refs`，base/en_US 各 +4，en_US 归一 LF 且 JSON.parse 通过）；5 处残留原生 Toggle（entry `SettingsGeneral.ets:488/1204/1237`、`PluginStructEditor.ets:1523`、`PiAiModelReasoning.ets:167`）因 ImmersiveSwitch 缺无障碍透传且固定 52×32 本轮不替换；同步 `DesktopBundledPanels.ets` 常量为上游 core dshm.50（CORE/DIGEST `9109d52d…`/BYTES 142854，按工作树 client.js 实测），`check-native-plugin-surface` 由此 rc=1→0。门禁复跑 `check-arkts-entry`、`check-pc-about-menu`、`check-web-action-menu`、`check-brand-surface`（118 项）、`check-tablet-account-menu-native`、双/三壳 parity、`check-settings-immersive-r42`、`check-visual-dark-impl-3`、`check-plugin-followup-r14`、`check-open-issue-fixes`、`check-native-plugin-surface` 均 0。仍红：`check-resource-parity`（entry en_US 缺 2 个 `perm_*_reason` 键 + 跨壳漂移，既有）；`check-directory-profile` 与 `check-resfile-core-zip`（上游合并将 `hostcore/core-recipe.json` 升至 dshm.50，但本地 `dist/core`/resfile/`tools/lib/directory-profile.mjs` 仍为 .47，需按 BUILD-GUIDE §6.5 重打核心并评审目录选择器归属；本轮未执行核心重打包）。
- **构建与真机：** `devecocli build --product tablet`、`--product phone` 均 rc=0；tablet HSP→HAP 覆盖安装成功，冷启 pid 9655，恢复到活动会话、probe2 草稿与侧栏列表（`r239-final.json/jpeg`）。日志 `dist/r239-build-tablet.log`、`dist/r239-build-phone.log`。
- **§三复查：** 1 不勾（ok 22/672 未增）；2 已勾（不变）；3 不勾（probe2 新建会话闭环证据新增，真实原包矩阵/发布可信根未闭环）；4 不勾（PARTIAL，拦截正例成立但无纯保持态）；5 不勾（本轮未重测）；6 不勾（`check-native-plugin-surface` 转绿，但 `check-resource-parity`、核心 .50 失配与既有两门禁仍红）；7 保持跳过。R6 五项、5 处 Toggle、R3/R4/R2/R6 产品口径待后续。

**R240 汇总（2026-12-24 核心重打包 dshm.50、resfile/目录 profile 同步、资源对齐修复、双端构建与平板真机核心安装验证；§三 仍仅第 2 项勾选）**

- **核心重打包（`node tools/pack-core.mjs --place-in-app` rc=0）：** 以 `dist/core/work/dsh-core-0.3.0-rc.4+dshm.47` 的 `package-lock.json` 复用闭包（npm 新物化 661 包，54s），重打 `dist/core/dsh-core-0.3.0-rc.4+dshm.50-openharmony-arm64.zip`（131.3 MB / 21,977 条目 / 137,678,789 B，sha256 `67ea6e5a52621963bfcf1f57e08abbb6b1adcb4cb100b3dfc5acd9558872b269`）；签名校验 47 通过 / 5 未检出（可执行件自签名 rg 1/1）；`dshm-core.json` 标签 `0.3.0-rc.4+dshm.50`；回退备份 `dist/core/backup/r240-pre-core-repack/`（旧 .47 容器、manifest、pristine 副本、resfile 旧 zip）。resfile 仅保留新容器 1 份（放置时清旧 .47），entry/phone 未误带。
- **目录选择器归属：** `tools/lib/directory-profile.mjs` `current` 更新为 `0.3.0-rc.4+dshm.50`，`previous` 保留 `[...+dshm.47, ...+dshm.41]`，legacy `.28` 不变；`check-directory-profile.mjs` 主跑（composed）与 `--staged` 均 PASS，`--self-test` PASS。
- **核心/资源/OSS 校验：** `check-resfile-core-zip` rc=0（1 容器、配方/产出/大小/sha 一致）；`place-host-app` + `assert-resfile-sync` 58 件同步，`dshm-storage-binding-policy.json` 的 `launcherSha256` 刷新为 `2247…`（合入上游 app 后未重放生成的既有遗留）；`check-core-openharmony-patches` 279 passed / 0 failed（32 处端侧注入补丁均在树，1 处撤除守卫为 0）；`check-runtime-fixes-anchors` PASS（runtime-fixes 补丁锚点 1/1 命中，核心 .50）；`gen-oss-notices.mjs` 重生成 entry/tablet/phone 的 `OSS-NOTICES.json/.txt`，`--check` 通过（核心 .50，npm 组件 703、随包运行时 10、原生库 54+5、需给源码 37）；`check-permission-surface`（entry 28/tablet 19/phone 11）、`check-native-plugin-surface`、`check-gate-inventory`（776/449/510）均 rc=0。
- **`check-resource-parity` 修复（主+自检 rc=0）：** entry en_US 补 `perm_allow_use_bm_reason`、`perm_local_debug_other_apps_reason` 英文文案；`tools/check-resource-parity.mjs` 将两键登记 `ENTRY_ONLY_REASONS`（对应权限仅 2in1 entry 模块声明，`check-permission-surface.mjs:237` 口径）；现 entry 4163/4163、tablet 252/252、platform 426/426、phone 294/294 对齐。
- **构建与真机：** `devecocli build --product tablet` 与 `--product phone` 均 rc=0（日志 `dist/r240-build-tablet.log`、`dist/r240-build-phone.log`）；HSP 内仅 `resources/resfile/dsh-core-0.3.0-rc.4+dshm.50-openharmony-arm64.zip`（tablet HSP 483,586,929 B）。平板 `7ZU0226403000317` QA 包（`com.dshm.dshmstartupqa`）先 HSP 后 HAP `hdc install -r` 成功，冷启 pid 19339；hilog 显示「安装内置核心：installed=["0.3.0-rc.4+dshm.50"] failed=0；已清理旧核心树 1 棵（0.3.0-rc.4+dshm.47）」「startHost 核心=.../dsh/cores/0.3.0-rc.4+dshm.50」「启动 Host：ok=true 核心 0.3.0-rc.4+dshm.50 已启动」；布局 155 文本节点保留会话列表、probe2 面板与草稿，未触碰真实客户端/手机。证据 `dist/acceptance/20261224-r240-core/REPORT.md`、`device/core-start.log`、`device/r240-final.json/jpeg`。
- **§三复查：** 1 不勾（ok 22/672 未变）；2 已勾（不变）；3 不勾（probe2 新建会话闭环证据沿用 R239，真实原包矩阵/发布可信根未闭环）；4 不勾（PARTIAL 沿用）；5 不勾（未重测）；6 不勾（核心 .50 重打后 `check-directory-profile`/`check-resfile-core-zip`/`check-resource-parity` 已转绿，但 `check-ai-disclosure-scope` 因 0.3.0-rc.4+dshm.50 的 chat=`8c5aa356…`/conversation=`17e8e3a9…` 未登记 `REVIEWED` 仍 rc=1，须维护者评审登记；`check-theme-write-queue`、`check-store-readiness` 既有红未改）；7 保持跳过。

**R241 汇总（2026-12-24 dshm.50 真机复验 probe2 / dsh-context / action-cards、pairs light 帧并入、R6 Tooltip 首批、门禁排查与构建推送；§三 仍仅第 2 项勾选）**

- **§三-3 `.50` 真机复验（仍不勾）：** 本地隔离 Host 先补齐 win32 koffi 3.2.1 原生件（`.50` 核心 JS 3.2.1 严格校验 native 版本，`.47` 的 win32 `koffi.node` 为 3.3.1 报 Mismatched；从 `@koromix/koffi-win32-x64@3.2.1` 取件放本地阶段树 `win32_x64/koffi.node`，Host `koffi=true`/`node-pty=true`/`sharp=false`；仅 gitignored 本地 Host，不改 `.50` 容器与 resfile）。`probe2`：新建 `session-1bdc5595-4d08-4b77-9ae2-4f9c2755efca`，面板绑定一致；「① 草稿落字」`desktopSlashComposer` 落字且 `source:"draft2"`、`observedSession` 同会话；「提交（无载荷，两参兼容）」`source:"fresh"`、`ok:true`、`snapshotLen:84`，mock 日志 91→93 行，user 气泡与 mock 助手回复上屏。`dsh-context`：点「上下文洞察」原生面板渲染「已计价 9/9 个会话」「含 9 个会话」「工具调用」及 12-22/23/24 活跃会话 token 行，返回按钮在位。`action-cards`：`.50` web-app 已含 `dsh-action-cards`/`dsh-client-ui-action-cards` 0.3.0-rc.4 行（旧 profile alpha 包未启用，无冲突）；临时 mock（39112）返回 `action-card` fenced `create_personalized_page` 提案，新会话 `session-79ff7069-b296-4dd0-9e83-ad37e6e9b5a6` 上原生渲染 `desktopActionCard-dc1e…`（标题「R241 验收清单」、简介、预填内容、位置、暂不需要/创建/原版卡片）；点「暂不需要」后 `desktopActionCardPhase=已忽略`、按钮消失；Host `session/projections.actionCards` 记录 proposal 与 `{phase:"dismissed",data:{slot:"sidebar-right"}}`，`listBundles` 仍 6 enabled 无新页面。收尾已停 39112 mock/Host 并恢复 39111 Host。证据 `dist/acceptance/20261224-r241-summary/REPORT.md`、`dist/acceptance/20261224-r241-device/`（`b1`~`b3`、`c1`、`ac1`/`ac2`、`action-card-projection.json`）。仍不勾因真实原包全生命周期矩阵/发布可信根未闭合。
- **§三-1 pairs light 并入（ok 仍 22/672）：** `dist/acceptance/20261224-r241-pairs/REPORT.md`。4 张 R237 light 帧按 `.tablet-qapair` 规范挂载：`g3-plugin-manager-page`/`g3-settings-general` 为 A/ok `supplementary-evidence`（主 native 沿用历史帧）；`g1-commands-popup`/`g1-model-pane` 为 B/missing-webui `pending-evidence`；`native-session-idle-light`/`native-session-back-light`（unmapped-state-mismatch）与 `light-feedback-modal`（unmapped-no-matrix-cell）保留注册表不并入。672 = ok22/not-shot254/missing-webui288/blocked108；validation errors=0、warnings=[]；R239↔R241 status/native/webui/classification diff 0，仅 +4 附件；离线 compare 与 R239 verdict 0 差异。
- **R6 Tooltip 首批落地（HoverCard 保留）：** `dist/acceptance/20261224-r241-r6/REPORT.md`。`entry/src/main/ets/pages/DesktopWorkspace.ets`（172+/8-）落地 7 个原生壳锚点：`sidebarToggle`、`sidebarDrawerOpener`、`newSession`、`navPlugins`、`navSchedule`、`navMore`、`panel:<id>`；`CHROME_TOOLTIP_DELAY_MS=500`、`hoverPointer` 触屏闸、`sidebarCollapsed @Watch` 撤泡、单锚点定时器、`ChromeTip` 单源 Builder、`desktopMenuOptions(...).systemMaterial` 共享材质、无新增字符串资源；保留 R1 HoverCard（上游 `openDelayMs=800`、逐行状态/避让离线不可量测）、R2b 钉住钮、R2c/R2d/R2e 及 R3/R4/R6 原判。`check-arkts-entry --clean` 0 error（强清重编），20+ 项主跑+自检 0；既存失败（`check-dead-code`/`check-dead-handlers`/`check-a11y-labels`/`check-settings-row-metrics`/两按钮度量门禁）不在改动文件内。触屏 `hoverPointer=false` 不触发出泡，真机 hover 锚定/材质/避让未验。
- **门禁排查：** `check-store-readiness` 局部修复（`looseJson` JSON5-lite 解析裸键/单引号；`definePermissions` 的 kernel.* 核对收窄到定义块；自检新增 2 组变异、`--self-test` rc=0）；主跑不再崩溃，仅剩 `build-profile.json5 缺少交付模块 tablet` 本机 gitignored profile 环境红（未放宽 §3、未改 profile）；`check-store-readiness` 改动 83+/9-。`check-theme-write-queue` 未改（rc=1，`doesNotMatch` 命中 `MobileShell.ets:1574` 共享 `SessionHub` 写队列；无已登记手机命名空间允许面，且与在网 `check-mobile-ui.mjs:118` 要求存在 `writeSettingPath` 冲突，留产品/契约决策）。收尾 18 项复跑：**15 项 rc=0**（resource-parity、directory-profile、resfile-core-zip、core-openharmony-patches、runtime-fixes-anchors、permission-surface、native-plugin-surface、gate-inventory、hover-policy、workspace-a11y(-2)、immersive-material、dual/triple-shell-parity、arkts-entry）；**3 项 rc=1**（ai-disclosure-scope 待评审登记 .50 chat/conversation 哈希；theme-write-queue；store-readiness 仅缺本机 tablet 模块）。证据 `dist/acceptance/20261224-r241-gates/`（`REPORT.md`、`logs/`、`recheck/SUMMARY.txt`）。
- **构建/安装：** `devecocli build --product tablet` rc=0（2m23s，`dist/r241-build-tablet.log`；tablet HAP 101,583,682 B / HSP 483,586,929 B）；`--product phone` rc=0（47s，`dist/r241-build-phone.log`；phone HAP 13,225,088 B / HSP 483,587,002 B）。平板 `7ZU0226403000317` QA 包先 HSP 后 HAP `hdc install -r` 成功（保留数据），带参冷启新包后排布 `p241-final` 显示既有会话、已忽略动作卡、probe2 面板与侧栏列表正常；未触碰手机与真实客户端。
- **§三重评：** 1 不勾（ok22/672 未增，仅 4 帧附件/待补）；2 已勾（不变）；3 不勾（`.50` 上 probe2/dsh-context/action-cards 三面真机闭环新增通过，但真实原包全生命周期矩阵/发布可信根未闭合）；4 不勾（PARTIAL 沿用，本轮 Tooltip 仅静态+编译，未新增遮挡/材质量测）；5 不勾（本轮未重测）；6 不勾（15 绿 3 红，ai-disclosure 待评审；store-readiness 本机 tablet 模块；theme 契约冲突）；7 跳过。

**R242 汇总（2026-12-24 Tooltip 真机运行态与遮挡补证、§三-5 性能排查、§三-1 pairs 缺口盘点、§三-3 可信根分层、两项门禁修复与构建说明；§三 仍仅第 2 项勾选）**

- **§三-1 pairs 缺口盘点（ok 仍 22/672）：** `dist/acceptance/20261224-r242-pairs/REPORT.md`。672 格 = ok 22 / A not-shot 254（A-P1 平板 dark 静态基态 2、A-P2 平板 dark 交互/特殊态 25、A-P3 平板 light 43、A-P4 narrow/wide 184）/ B missing-webui 288（B1 42、B2 246）/ C blocked 108；证据库规范名可挂载 M1=0；14 个 B 屏 `fixture:null`，`capture-offline.mjs` 不能直接补拍（需逐屏静态夹具 HTML + 屏级 CSS）；R236 三张 dark 取证帧（`22-composer-menu.png`→g1-commands-popup B、`26-model-picker.png`→g1-model-pane B、`27-model-drill.png` 无矩阵格）为未挂候选；`pairs-r242.json` 与 R241 语义 0 差异、validation errors=0/warnings=0。先补 A-P1→A-P2 成本最低，B1 两屏（`g2-rightbar-tabs`、`g3-settings-models`）可立项离线夹具。
- **§三-4/R6 Tooltip 真机（PARTIAL，不勾）：** `dist/acceptance/20261224-r242-device/REPORT.md`。`uitest` 无 hover/移动子命令；设备 `/bin/uinput -M` 虚拟鼠标可触发 ArkUI `onHover`（洗底 `#14FFFFFF` 点亮），按绝对坐标落点。收起态轨道已出泡 6 个锚点：`sidebarToggle`（展开侧边栏 + Ctrl+B）、`newSession`（新建会话 + Ctrl+N）、`navPlugins`（插件）、`panel:鸿蒙特性设置`、`panel:上下文洞察`、`navSchedule`（自动化任务）；气泡统一右侧 `Placement.Right`、无箭头、`focusable:false`/`mask:false`/`autoCancel:false`、共用 `desktopMenuOptions(...).systemMaterial`；wide 展开态抑制成立（h2–h5 洗底无泡）；触屏长按/点击不落泡。**待查缺口**：panel1 `dshm-device-control`（k5/k11）与 `navMore`（k9/k13）洗底到达但无气泡（静态挂载条件与同排一致，`navMore` 与 `bindMenu` 共存为候选根因），`sidebarDrawerOpener` 本 Edge 宽态 N/A；浅色气泡未取证；500ms 延迟仅短/长停留两帧对照（短停留 k3 无泡、约 1s k10 出泡）。**遮挡**：反馈模态 Dialog 开启时点侧栏历史行/提交钮/新会话钮均无副作用（焦点会话 `79ff7069` 不变、14 条会话 0 增 0 减、mock 93/card 57 不变；外点按 `autoCancel:true` 收起，非纯保持态）；压暗 ΔL 侧栏 −17.5、输入卡 −15.8、主面 −2.7（采样块与卡片交叠偏小）；**命令面板 Popup（`mask:false`）外点后同一点击透传切到 R211 会话**（与 R237 §3.1/3.2「拦截底层」记录不一致，需复核遮罩/命中层）；**纯保持态正例未取得**（唯一 `autoCancel:false` 的 AccountKeyDialog 为保护账号/凭据状态未触发）；ArkWeb 表面模糊/染色 CLI 不可量化（沿用 R237 §4.4）。终态已点回基线 `79ff7069`，无残留 Dialog/Popup。
- **R1 HoverCard 离线评估（本轮不落地）：** 上游 dshm.50 事实：工作区/会话行 `<HoverCard>` `openDelayMs=800`、`HoverCardGroup` 组内暖切换、卡片宽 244px/radius 16/`bg-layer-1`/`elevation-panel`、`copyText` 复制+1s 反馈、Escape 收起；原生壳现状：会话行已有 hover/menu/focused/pressed 状态与 `sessionRowBounds`，行体已 `bindMenu`（卡片只能挂外层 Row），`sessionRowReveal` 缓存须并入新可见态，槽投影/状态行/归档标记/剪贴板缺口未闭合。建议下一批按最小切片（会话行标题+cwd+相对时间）落地。
- **§三-5 性能离线排查（只读，不建议本轮改代码）：** `dist/acceptance/20261224-r242-perf/REPORT.md`。11.6% 与干净基线 1.8% 口径不同（长会话/三探针/在线 Host+mock/6 Web 面/静置时长）；R233 hiperf 证实消耗在 ArkWeb `NetworkService 16.06%`/`Chrome_IOThread 13.33%`/主 UI 原生线程 `10.95%`/`VizCompositor 8.65%`，`node-MainThread 0.66%`；三探针停用 A/B 不降 CPU（R233 20.2→21.5、R234 14.2→16.6，render 反增至 9、RSS +536.7MB）；暖池空闲实例导致 RSS 偏高，壳层既有隐藏/回收已被门禁钉住、未见可确认泄漏。核心/引擎/暖池上限改动须先真机受控 A/B 与全字段归属采集，并按 §6.5 备份重打；本轮未改核心/配方/壳层。
- **§三-3 真实原包生命周期与发布可信根（仍不勾）：** `dist/acceptance/20261224-r242-p2/REPORT.md`、`matrix.json`、`gates/offline-gates.md`。离线 10 项门禁复跑转绿（installer-integrity、install-spec-normalize、catalog-transaction、update-transaction、manager-recovery、lifecycle-final、runtime-fixes-anchors、resfile-core-zip、market-policy、core-place-atomic）；`check-ai-disclosure-scope` 仍 rc=1（`.50` chat=`8c5aa356…` / conversation=`17e8e3a9…` 未登记 `REVIEWED`，须维护者评审，不可脚本自补）。可信根四层：A 链接根 `hostcore/app/main.js:9760 trustedCatalogLinkRoot` / `dshm-installer.js:1441,1539`；B 披露评审根 `tools/check-ai-disclosure-scope.mjs:48 REVIEWED`；C tarball SRI `dshm-installer.js:225 verifyTarballIntegrity`；D 容器/签名根 `check-resfile-core-zip.mjs`（137,678,789 B sha256 `67ea6e5a…`）/`check-core-place-atomic.mjs`。缺口：端侧真实消息/动作与 action-cards「创建/原版卡片」点按未闭环、跨版本升级+端侧失败回滚无真机样本、发布形态 `link:` 拒绝未实测、action-cards 同名冲突端侧复验未做、Windows 跳过 3 个 link 事务场景、`session/page`/`session/events` RPC 描述符未对齐、锁屏 E001005/持久禁用/重启恢复受限。
- **门禁修复（两项转绿，主+自检）：** `tools/check-store-readiness.mjs`：根因 `tablet/` 自 2026-12-14 起不在 build-profile 构建图，tablet 产品复用 entry 并由 `entry/hvigorfile.ts` 在 product=tablet 合入 `tablet/src/main/module.json5`；抽出 `deliverySurfaceFailures(profileText, sources, hvigorText)` 钉 entry→`default`+`tablet`、phone→`phone`、hostruntime 存在、hvigorfile 合入入口、entry/tablet/phone/hvigor 四份 deviceTypes、无 web_engine/electron 遗留模块，自检加 4 个交付面变异；主跑/自检 rc=0。`tools/check-theme-write-queue.mjs`：手机 `phone/.../MobileShell.ets:1574` 合法以 `PIAI_SETTINGS_NS` 走 `SessionHub` 共享队列写 pi-ai 模型配置，旧 `doesNotMatch writeSettingPath(` 与在网 `check-mobile-ui.mjs:118` 冲突；改为手机端 `writeSettingPath(` 仅允许 `PIAI_SETTINGS_NS`（禁止触碰 ui-theme 等桌面外观命名空间），新增变异「手机端误写桌面外观命名空间」，并修正既有自检锚点「去掉 Host 世代递增」；主跑 rc=0、`--self-test` 41 变异全拦截 rc=0。`check-gate-inventory` rc=0（776 步/449 tools/510 check）、`check-tools-syntax` rc=0（591 脚本）。
- **构建/真机说明：** 本轮无产品源码改动（仅两门禁脚本+文档），无需重构建/重装；真机取证在已装 R241 QA 包（`com.dshm.dshmstartupqa`，核心 `0.3.0-rc.4+dshm.50`）上执行，平板 `7ZU0226403000317`，手机 `5MT0226513028176` 与真实客户端未触碰；Host/mock/隧道未重启未改配置。
- **§三重评：** 1 不勾（ok 22/672 未增，A/B 缺口与 B 类夹具/窄宽视口未补，Tooltip 2 锚点与浅色缺口）；2 已勾（不变）；3 不勾（离线矩阵/可信根分层与 10 门禁转绿，真实原包端侧矩阵/发布可信根未闭合，ai-disclosure 待评审）；4 不勾（PARTIAL：反馈 Dialog 拦截正例与压暗像素新增，命令 Popup 外点透传待复核、纯保持态未取得、ArkWeb 模糊不可量化）；5 不勾（未新增真机采样，只读定位非 ArkTS 主线程/引擎层为主因，受控 A/B 待补）；6 不勾（store-readiness/theme-write-queue 两项转绿，ai-disclosure 待评审+env 15 未清）；7 保持跳过。

**R243 汇总（2026-12-24 R6 Tooltip 两缺口与浅色气泡、命令 Popup 遮罩修复、HoverCard 最小切片、pairs B1 离线补拍、§三-3 离线推进与 §三-5 受控 A/B；§三 仍仅第 2 项勾选）**

- **R6 Tooltip 两缺口修复与浅色气泡（VERIFIED）：** `entry/src/main/ets/pages/DesktopWorkspace.ets` 7 处 `bindPopup` 的 `onStateChange` 在 `!isVisible` 时无条件 `cancelChromeTip()`，前一锚点气泡异步关闭会清掉新锚点刚挂起的定时器/状态（panel2/3 因前一锚点无可见气泡所以正常）；改为按锚点 `releaseChromeTip('<anchor>')`（panel 行 `'panel:'+panelId`）。平板 `7ZU0226403000317` QA 包真机 dark 收起态 8 锚点全出泡（含 R242 缺口 `panel:dshm-device-control`、`navMore`），`t4`/`t5` 可见气泡→目标与 `t6`/`t7` 空白直入两类序列成立，wide 展开抑制、触屏长按不落泡、右侧无箭头 THICK 回归通过；`settings/mutate` 写 light rev0→1 带参冷启采 4 锚点（L 210.6–225.5）后写回 dark rev1→2 冷启确认恢复（终态焦点 `79ff7069`、14 条会话）。证据 `dist/acceptance/20261224-r243-device/REPORT.md`。
- **会话行 HoverCard 最小切片（PARTIAL）：** `DesktopWorkspace.ets` 新增 `hoverCardSessionId`/`hoverCardVisible`/`hoverCardTimer`、`armSessionHoverCard`/`releaseSessionHoverCard`/`cancelSessionHoverCard` 与 `SessionHoverCard` Builder：800ms dwell、`hoverPointer` 触屏闸、`!sidebarCollapsed`、非 blank、菜单/拖拽抑制、单锚点切换先取消旧挂起；外层 SessionRow Row `bindPopup(Placement.Right,targetSpace:8,enableArrow:false,focusable:false,mask:false,autoCancel:false,radius:16)`，244 宽、padding 12/16、THICK `desktopMenuOptions` 材质，三行标题+cwd+相对时间；`revealCacheHoverCard` 并入 `sessionRowReveal` 缓存键/复位，离行/菜单/侧栏收起/`aboutToDisappear` 清卡。真机 `h1` 停留 >1s 出卡（`[988,1139][1452,1379]`，深色半透明沉浸底、圆角、无箭头）、`h2` 跨行替换、`h3` 移出收起、`h4` 触屏长按只开行菜单、`h5` 菜单关闭无残留。未取到帧：空白行（藏在折叠项下）、短 dwell 精确边界（源码 800ms 门槛）、拖拽/侧栏收起/菜单展开逐路径模拟、浅色 HoverCard。证据同目录 `h1`–`h5`。
- **命令面板 Popup 外点透传复核与修复（核心不透传 VERIFIED / 总项 PARTIAL）：** R243-1 在未改源码的 R242 包上两次独立反例确认 `mask:false` 外点透传（点侧栏行切到 `7c0786b1`、点提交钮发送草稿 mock 93→94/card 57→59），与 R237「被拦截」记录不一致，判定为 `mask:false` 未建遮罩/命中层。随后在 `entry/src/main/ets/desktop/DesktopConversationPane.ets` 两处 `CommandPopup()` `bindPopup`（`+` 入口 7471–7472 与 palette 入口 7707–7708）把 `mask:false` 改为 `mask:true`（API 18：true=透明遮罩，外点由遮罩消费并 autoCancel）；tablet/phone 重建、HSP→HAP 重装后真机复验：面板全窗层 `[453,257][2693,1651]`、卡片 `[1184,652][2537,1404]`，外点侧栏 `7c0786b1` 行只关面板未切会话（焦点仍 `79ff7069`、会话 14），外点提交钮只关面板未发送（mock 95/card 58 不变），背景 main/sidebar/composer 三块 ΔL=0 无压暗。缺口：Escape 注入未送达 DSHM 未取干净帧、斜杠入口未复现、启用态提交钮外点未对照、面板内点选/键盘未逐条回归。
- **§三-1 pairs B1 离线补拍（ok 仍 22/672）：** `dist/acceptance/20261224-r243-pairs/REPORT.md`。新增静态夹具 `tools/parity-paired/fixtures/g2-rightbar-tabs.html`（三页签 idle/active/hover + chrome 按钮）、`g3-settings-models.html`（供应商卡片×2 + 展开编辑态 + 模型行 + 密钥行 + 添加入口），`groups.json` 登记 fixture、屏级 CSS（g2 补 `dsh-client-ui-dockkit/src/client/components/dockkit.module.css`）、状态 `anchor-mapped→fixture-ready`；离线采 12 张 WebUI PNG（2 屏×light/dark×tablet-qapair/narrow/wide）+12 指标+2 manifest（核心 `0.3.0-rc.4+dshm.50`、`cssMissing=[]`）；`pairs-r243.json` ok 22/not-shot 254/missing-webui 288/blocked 108，validation errors=0/warnings=0，相对 R242 状态/证据漂移 0；42 格挂 `offlineFixture` 旁证（其中 3 格有 R242 遗留 native 旁证、39 格无 native），未把 B/C 抬成 ok；B2 246 格、C 108 格、A 254 格仍缺口。
- **§三-3 离线推进与端侧只读观察（仍不勾）：** `dist/acceptance/20261224-r243-p2/REPORT.md`：`scripts/action-card-loop.mjs`（离线守卫，`host.call('actionCards/act',{agentId,cardId,verb,payload})`，创建类保留名 `@dsh-local/view-<uuid>`、决策投影 `actionCards.decisions[cardId]`、`pluginManager/listBundles` 断言；原版卡片走插件壳目标无 Host RPC）；`same-name-fallback.mjs` 4/4 PASS（核心无 bundle→profile 回退、核心有→核心优先、皆无不抛错；真实 .50 核心 `@deepseek-ai/dsh-client-ui-action-cards` 无 `dsh.bundle`，alpha `0.2.3-alpha.3` 有 `dsh.bundle.patch`）；`link-release-refusal.cjs` 5/5 PASS（发布解包 `trustedCatalogLinkRoot=undefined` → `canInstallCatalogLink` 拒绝、`installSpec('link:…')` 返回「指定目录不是此宿主可用的插件目录链接」、相对/越界拒绝、沙箱正向对照）；`link-transaction-platform-check.mjs` 确认本机 win32 junction 备份 EPERM，3 个 link 事务场景平台受限。真机只读（`dist/acceptance/20261224-r243-device2/REPORT.md`）：基线会话投影 1 条 `create_personalized_page`、决策 `dismissed`、`@dsh-local/view-*` 0、`listPlugins` 262 无 action-cards 行；点「原版卡片」`p18/p19` 打开插件壳出现 `desktopNativePluginShellRetry/Close`（FAILED/UNAVAILABLE/LOADING 错误态，未由插件卡片视图接管）；创建闭环未触发（会装保留名本地包，属受控状态变更）、alpha 同名包在真实 Loader 的注册/挂载未确证、网关无 install/link RPC 致发布形态 `link:` 端到端拒绝阻塞。
- **§三-5 受控 A/B 真机采集（仍不勾）：** `dist/acceptance/20261224-r243-perf/REPORT.md`（离线准备 + 历史暖池归因：暖池空闲 render RSS 122.1–124.8MB、活跃 render 均值 282.2–305.7MB）与 `dist/acceptance/20261224-r243-device2/REPORT.md` §2（真机执行）。A 两窗主 CPU 17.5/17.9%、主 RSS 660,239/660,081 KB、render 7/RSS 1,711,196/1,719,448 KB；B1 停三探针 12.7/12.6%、RSS 676,174/675,959 KB、render 5/RSS 1,113,076/1,116,600 KB；C 恢复 16.7%、RSS 679,829 KB、render 6.5（峰 7）/1,430,349 KB；`compare-A-B1.json` A-W2 vs B1-W2：CPU −5.3pt、峰值 −3.5pt、render −2（保留 3/退出 4/新生 2），提示 `probe/surface-attributable`；探针停用/恢复均 applied，`verify-restore.json restored=true`。两档 CPU 均高于 ≤8% 稳态阈值，仅作相对归因；B2 干净会话人工卡点未做，未跑 `collect-threads`/hiperf，`webNodeCount` 全相 0 属布局树口径；上游 `probe-toggle.mjs` 位置参数未生效，本轮用等义副本 `probe-toggle-local.mjs` 执行。
- **门禁、构建与真机副作用：** 新源码改动后 `check-arkts-entry --clean` rc=0（0 error）；`devecocli build --product tablet` rc=0（HAP 101,593,886 B 17:01:35 / HSP 483,586,929 B 16:58:59）与 `--product phone` rc=0；tablet 先 HSP 后 HAP `hdc install -r` 均成功、数据保留。静态门禁 13 项 rc=0（`dist/acceptance/20261224-r243-gates/` 10 项 + `20261224-r243-gates2/` 追加 conversation-a11y、ui-pane-models-r56、ui-pickers-r55）；`check-ai-disclosure-scope` 仍 rc=1（`.50` chat/conversation 两哈希未登记 REVIEWED，不绕过）。设备副作用：第一阶段 `p8` 提交钮透传在基线会话 `79ff7069` 留 1 条探针草稿消息；第二阶段输入探针中文 IME 落字「曲哥-」经全选剪切清空，`p29/p30` 仍有「已恢复上次草稿」横幅，Escape/BACK 注入两度把 Chrome 新标签页带到前台（已回 DSHM、未改数据），QA 应用 force-stop 冷启一次（Host/mock 未重启、未清数据）；终态焦点 `79ff7069`、14 会话、dark、宽态、无浮层，Host 303、mock 95/card 58、三反向隧道在线、三探针 `enabled=true`。
- **§三重评：** 1 不勾（ok 22/672 未增，仅 B1 两屏 42 格离线夹具旁证）；2 已勾（不变）；3 不勾（离线三项钉死+端侧只读观察，创建/同名挂载/`link:` 端到端仍阻塞）；4 不勾（PARTIAL：Tooltip 缺口与浅色闭合、HoverCard 主路径、Popup 透明遮罩不透传成立，HoverCard 边界/纯保持态/Escape 等未闭环）；5 不勾（真机 A/B Δ−5.3pt 提示探针/面部分归因，仍高于 8% 阈值，B2/线程账未做）；6 不勾（13 门绿，ai-disclosure 待评审+env 15 未清）；7 保持跳过。

**R244 汇总（2026-12-24 HoverCard 浅色/边界与命令面板回归补齐、§三-5 线程账+B2、原版卡片壳错误态定因、pairs B2 离线夹具；§三 仍仅第 2 项勾选）**

- **HoverCard 边界与浅色（PARTIAL）：** `dist/acceptance/20261224-r244-device/REPORT.md`。浅色循环 VERIFIED（`rev2 dark→rev3 light→rev4 dark`；light 卡 L 222.5/247.3、背景 251.5；dark 卡 58.6/背景 27.5）；长 dwell 出卡 `h2c`、离开 2s 收卡 `haway`、菜单开清卡 `m1`、侧栏收起清卡 `s1`/恢复 `s2` 均 VERIFIED；A1 空白行阻塞（侧栏不渲染 3 条 blank 会话 `743c3473`/`c1260234`/`cff71673`，源码守卫 `DesktopWorkspace.ets:9512`）；`<800ms` 短 dwell 帧未切（仅源码 `9518–9524` 800ms），拖拽清卡未模拟（仅源码 `9513`）。
- **命令面板回归（mask:true）：** B1 斜杠 `/` 入口阻塞（`host-switch` Web 下拉拦截 composer 输入）；原生按钮入口 VERIFIED。B2 Escape `KEYCODE_ESCAPE=2070` 关闭 VERIFIED（`b11`→`b12`，DSHM 保持前台、焦点 `79ff7069`）。B3 启用态提交钮外点只关面板不发送 VERIFIED（`b13c`→`b14`→`b15`，mock/card 95/58 不变）。B4 面板内模型条目派发+外点关闭 VERIFIED（`b17/b18/b19/b19b`），透明遮罩三块 ΔL=0。
- **原版卡片壳错误态定因（根因缩窄，未闭环）：** `dist/acceptance/20261224-r244-device/REPORT-d1.md`、`json/log-original-card.txt`。`DshPluginDiag`：`blank document begin mode=action-card state=loading reason=normal-blank`（未走显式拒绝分支）；`DshCompatShadow`：`surface.subscribe.wait ... readyDoc=1 ctl=1 state=loading originOk=1 flag=1`；ArkWeb `CreateNWeb → LoadUrl about:blank → DidCommitNavigation/OnLoadEnd http_status_code=0`；无 timeout/history-failed/missing/target-mismatch/load-failed 串，`DshNativePlugin` 0 行。失败态仅「关闭」无 Retry 节点（与 R243 p19 不同）；点关闭回基线，mock/card 不变。
- **§三-5 线程账 + B2（仍不勾）：** 同包背靠背 A 两窗→B1 停三探针两窗→恢复，另获授权打开空白会话 `session-743c3473-126c-405d-8724-64dc92e3b331`（0 消息、draft null）静置 ≥40s 两窗。A-W2 主 CPU 13.2%（峰 14.0）、render 7；B1-W2 10.6%（峰 11.9）、render 6（Δ−2.6pt）；B2 W1/W2 9.9/10.3、9.8/10.0%、render 6（仅条件对照）。线程桶 A-W2→B1-W2：主-ui 13.5→9.0、network 26.4→19.0、io 23.1→16.5；主 RSS 795,251→808,651 KB、render RSS 1,801,331→1,544,950 KB。探针 `restored=true`；`session/list` 14 条不变、无新增持久化 id；三档均 >8% 阈值，未跑 hiperf、webNodeCount 全相 0。
- **§三-1 pairs B2 离线夹具（ok 仍 22/672）：** `dist/acceptance/20261224-r244-pairs/REPORT.md`。新增 `g1-commands-popup`（18 格，PopupSelectView 锚定 `dsh-client-ui-commands`）、`g4-sidebar-shell`（18 格，SidebarRoot 锚定 `dsh-client-ui-sidebar`；折叠 rail 6 格未挂旁证），12 PNG+12 指标+2 manifest，`blockedRequests=0`、`cssMissing=[]`、offline=true；`offlineFixture` 旁证 42→78。计数 ok 22 / not-shot 254 / missing-webui 288 / blocked 108，validation 0/0，六字段逐格漂移 0；A 类既有真机证据挂载盘点 accepted 0（6 组 rejected、2 组 unmapped 逐条给因）；B 未建夹具剩 210 格/10 屏、C 108、A 254。
- **§三-3 离线推进（仍不勾）：** `dist/acceptance/20261224-r244-p2/REPORT.md`。链路审计 18 verified：`ConversationPane.ets:6599-6617`→`Workspace.ets:16053-16056`→`openAssistantActions(5546-5568)`→`DesktopNativePluginSurface.ets:5031-5046`，READY 仅由 web 桥 `snapshot.ready` 置真；`pluginManager/listPlugins` 262 条实读补正内置 `action-cards`/`client-ui-action-cards`/`creation-recommendations`/`client-ui-creation-recommendations` 均 `enabled=true/fiberPhase=active`；alpha `0.2.3-alpha.3` 不在 deps/`dsh.profile.bundles`，其 `dsh.bundle.patch` 不被 Loader 读取；`link:` 拒绝离线 6/6 PASS（无残留、队列落 `.fail`），Host OSS 无 install/link RPC，端到端需隔离 Host；`dsh-action-cards/src/index.ts:348` 对 dismissed 卡片直接 settle，现有基线卡不能测创建闭环（需新提案/隔离 Host）。
- **门禁、构建与副作用：** 本轮零产品源码改动（未重打核心、未重装）；真机沿用 R243 QA 包（HEAD `3ccecb2a`）。`check-arkts-entry --clean` rc=0（0 error）；`devecocli build --product tablet`、`--product phone` 均 rc=0；静态门禁 13 项 rc=0（`dist/acceptance/20261224-r244-gates/`）；`check-ai-disclosure-scope` 仍 rc=1（`.50` chat=`8c5aa356…`/conversation=`17e8e3a9…` 未登记 `REVIEWED`，未绕过）。副作用：composer 残留草稿「步」（未发送）；会话一度误切 R211 已切回；Chrome 被带前台 1 次已回；QA force-stop 4 次；theme rev 2→3→4；探针停用→恢复；原版卡片壳仅开/关 1 次。
- **§三重评：** 1 不勾（ok 22/672 未增，offlineFixture 旁证 78）；2 已勾（不变）；3 不勾（内置插件 active 补正、link 拒绝 6/6、壳错误态根因缩至快照未 ready，创建/alpha 真 Loader/link 端到端仍阻塞）；4 不勾（PARTIAL：HoverCard 浅色与清卡边界、命令面板 Escape/启用态外点/面板内条目/遮罩补证成立，blank/<800ms/拖拽/斜杠入口/纯保持态仍缺）；5 不勾（A→B1 Δ−2.6pt、B2 条件对照、线程账补证，仍高于 8% 阈值）；6 不勾（13 门绿，ai-disclosure 待评审 + env 15 未清）；7 保持跳过。

**R245 汇总（2026-12-24 action-card 根因下移与桥接诊断、隔离 Host α/Loader/link 闭环、命令面板纯保持态与斜杠复评、hiperf 剖面、pairs A 类审计；§三 仍仅第 2 项勾选）**

- **原版卡片根因（卡点下移，PARTIAL）：** `dist/acceptance/20261224-r245-actioncard-root/REPORT.md` 审计 Entry 侧目标构造/四键 JSON/注入全局/校验逐行通过；H3 alpha 遮蔽排除；H2 Entry 侧排除、导航待定。`DesktopNativePluginSurface.ets` 最小改动 18+/2-：`failedRes()/emptyRes()` 补 `action-card` 文案，新增 5 条持久 `DshPluginDiag` 诊断（`surface.restart/skip/url.abort/url/url.throw`，仅记长度/状态，不记 URL/token）。真机新包（pid 592，`20261224-r245-device/REPORT-d2.md`）：`surface.restart mode=action-card shellLen=73 sessionLen=44 targetLen=36 cardLen=36`；早期 `surface.skip ctl=0` 后纠正；`surface.url rev=1 shellLen=73 originOk=1`；ArkWeb 第二次 `BeginNavigation → DidCommit → OnLoadEnd 200`（点击→200 ≈2.29s）；壳面实际显示「个性化页面 / R241 验收清单 / 已忽略」；但 `surface.subscribe.wait sid= gen=0 readyDoc=1 ctl=1 state=loading originOk=1 flag=1` 仍未 ready，等待 17s 无 Retry/失败串。根因下移至页面侧桥/快照受理（H1 hook/历史仍未观察；`RegisterJavaScriptProxy methodList empty`/`FindObject Unknown object` 归属待辨）。
- **§三-3 隔离 Host（32931，独立 home；未触碰生产 32921/39111）：** `dist/acceptance/20261224-r245-host/REPORT.md`。alpha `0.2.3-alpha.3` 选入 bundles 后 `listBundles` 返回 `availability=profile`、`version=0.2.3-alpha.3`、`installed=true`；内置 `include:client-ui-action-cards` 仍 active，另增 `include:dsh-client-ui-action-cards`，**并存未遮蔽 VERIFIED**（B2 后回滚 profile）。`link:` 经 install-queue 观察器端到端拒绝落 `.fail`、无 `.done`、deps/bundles/cordis/node_modules 零残留 VERIFIED。新提案创建闭环：`session/create`→prompt 提案 `fa57fa0a…`→`actionCards/act`（wire `agentId`+verb=create）`accepted`，终态 `phase=failed` + `bundleName=@dsh-local/view-92e0915f…`，因离线固定 mock 不产子 agent `structured_output{ready:true}` 落 `CREATION_INCOMPLETE`；`installed`/上屏 BLOCKED（离线无前端/真模型）。
- **命令面板纯保持态与斜杠入口（仍 PARTIAL/NOT-VERIFIED）：** `dist/acceptance/20261224-r245-device/REPORT.md` §1。全量 `autoCancel/isModal` 审计：仅 AccountKeyDialog（`DesktopWorkspace.ets:13531-13539`）满足 `autoCancel:false,isModal:true` 但受账号登录交接门控（为保护凭据未触发），ChatImport remote 本机不可达，其余可达 Dialog/Popup 均 `autoCancel:true` 或非模态 tooltip；无纯保持态正例。面板开→外点空白主面：面板按 autoCancel 关、未切会话/未发送（mock/card 95/58），遮罩遮挡拦截复现 VERIFIED。斜杠 `/` 三路注入（`uitest`/`uinput`/`devecocli ui text`）均无 `CommandPalette/SlashOption`、未见 host-switch 下拉节点，字符在 RichEditor 记为「、」；入口仍阻塞。
- **§三-5 hiperf/线程账（仍不勾）：** W1 主 CPU 10.8%/RSS 828.9MB/render 7；W2 10.3%/828.1MB/render 7；线程桶 W2 network 20.0、io 16.2、main-ui 11.6（W1 21.1/16.7/main-ui≈12）；hiperf 15s `hw-cpu-cycles` 9566 样本/0 丢失：render 合计 24.34%、NetworkService 21.78%、ThreadPoolForeg 17.10%、Chrome_IOThread 16.80%、主进程 11.42%；dso 100% `kernel.kallsyms`（非 root 用户态符号未解）。优化候选：ArkWeb 网络/IO（cycles 侧 ≈44.1%）、render 暖池（7 进程 1.818GB）、FFRT 前台池（cycles 17.10% vs ticks 1.2 分歧待带栈复核）；仍高于 8% 阈值，未改源码。
- **§三-1 pairs A 类审计（ok 仍 22/672）：** `dist/acceptance/20261224-r245-pairs/REPORT.md`。6 组 rejected（命令面板跨两批拆两组）与 2 组 unmapped 复核维持原判：轨条气泡/反馈模态属非 WebUI 原语 chrome；HoverCard/命令面板属 B 屏夹具缺失；action-card 壳/R239 探针属矩阵无格；JPEG 命名/全帧快照属规则拒绝。补扫 R244-device 19 帧 + R245-device 3 项近失候选（m1、b11/b18、b19）均不满足硬规则；accepted 0、无硬挂、`tools/parity-paired` 零改动；validation 0/0、六字段漂移 0、offlineFixture 78 不倒退；补拍清单含 g3-plugin-install-dialog/g4-composer/g1-model-pane 等。
- **门禁、构建与副作用：** `check-arkts-entry --clean` 0 error；`devecocli build --product tablet`、`--phone` 均 rc=0；tablet 先 HSP 后 HAP `hdc install -r` 成功（数据保留）；静态门禁 13 项 rc=0（`dist/acceptance/20261224-r245-gates/`）；`check-ai-disclosure-scope` 仍 rc=1（`.50` chat=`8c5aa356…`/conversation=`17e8e3a9…` 未登记 `REVIEWED`，未绕过）。开局已用 `devecocli ui cleartext` 清空 R244 残留草稿「步」（未发送）；终态基线 `79ff7069`、dark rev4、宽态、无浮层、草稿空、mock/card 95/58、探针 enabled、Host/mock 未重启、两条 Reverse 隧道在位；真机仅 D2 开/关原版卡片壳一次，未新建会话、未改主题/配置。
- **§三重评：** 1 不勾（ok 22/672 未增，accepted 0）；2 已勾（不变）；3 不勾（alpha 并存未遮蔽、link 队列拒绝 VERIFIED，创建后段 installed/上屏 offline BLOCKED，原版卡片卡点下移至桥/快照未 ready）；4 不勾（PARTIAL：遮罩拦截复现，纯保持态仍无正例，斜杠三路阻塞）；5 不勾（W2 10.3%、hiperf 热点定位至 ArkWeb 网络/IO/render，仍 >8%）；6 不勾（13 门绿，ai-disclosure 待评审+env 15 未清）；7 保持跳过。

**R246 汇总（2026-12-24 action-card 页面侧扫描根因定锤、隔离 Host 创建推进至安装器门禁、pairs 规则复核、性能落地评估、真机保持态/斜杠复评；§三 仍仅第 2 项勾选）**

- **原版卡片页面侧根因（定锤，仍 PARTIAL）：** `dist/acceptance/20261224-r246-actioncard-bridge/REPORT.md`。新增快照诊断后真机（新包 pid 20749，`dist/acceptance/20261224-r246-device2/`）读得 `surface.snapshot mode=action-card ready=0 sess=1 target=1 status=assistant-actions-missing err=assistant-actions-missing children=0 selected=dc1e56e3-7ad`：壳页桥/快照已受理并返回，会话与卡目标逐字匹配（`selected=dc1e56e3-7ad…`），失败在 `scanActionCard` 唯一根选择器 `[data-dshm-native-action-card-turn]` 命中 0（`hostcore/plugins/dshm-native-plugin-surface/lib/client.js:13237-13248`）；`subscribe.wait sid= gen=0` 为 settings 兼容影子路径预期，非根因；`RegisterJavaScriptProxy methodList empty` 不阻塞快照轮询（快照走 `runJavaScript`）。下一轮需核对壳页实际加载的 chat client 是否写入该根属性（两份 `client.js` 分叉待比）。Entry 改动仅诊断 34+/0-（`status/children` 解析 + 三族非就绪 `surface.snapshot` 去重），闸门语义不变。
- **§三-3 隔离 Host（创建推进至安装器门禁，仍 BLOCKED）：** `dist/acceptance/20261224-r246-host/REPORT.md`。mock 补齐子 agent `structured_output{ready:true}` 后，Creator 双份校验通过、生成包（3 文件）拷入 `created-plugins/<id>`，`bundleName=@dsh-local/view-a5008e75-1d02-44f1-9fb5-a27f236855c4`；宿主校验通过后在安装器本地目录门禁被拒（`hostcore/app/dshm-installer.js:1585-1594` 仅接受 `<home>/../plugin-imports` 下独立已构建目录，原文「请选择应用 plugin-imports 下独立的已构建插件目录」），终态 `phase=failed`、`listBundles installed=true` 为空、无 `@dsh-local` 残留；`installed`/上屏仍 BLOCKED，需安装器/核心侧决策（本轮未改共享 `dist/core`/安装器）。
- **§三-1 pairs（accepted 仍 0，ok 22/672）：** `dist/acceptance/20261224-r246-pairs/REPORT.md`。四条硬规则均符合清单口径、不放宽；缺口是 A not-shot 254 缺规范真机帧、B 屏缺 WebUI 夹具、既有探针帧为 JPEG 全帧；R245-device 14 帧 1 rejected/13 unmapped；validation 0/0、六字段漂移 0、offlineFixture 78 不倒退、`tools/parity-paired` 零改动；补拍清单 10 条（6 条 A 类：drill-idle-dark、menu-state-matrix-idle-dark、toast-dark、tooltip-dark、context-menu-hover-dark、add-menu-disabled-dark）。
- **§三-5 性能落地评估（仍不勾）：** `dist/acceptance/20261224-r246-perf/REPORT.md`。`ThreadPoolForeg` 17.10%（cycles）判为口径伪差/未决（同窗 ticks FFRT 桶 1.2pt、12 同名线程 11 个 0.0pt）；候选分级 A 5 项（隐藏探针面卸载排净、轮询退避调参、去抖复核、受控探针 A/B、设置池停放窗口）、B 4 项（ArkWeb 网络/IO、render 暖池回收、FFRT 定位、SINGLE 有效性核查）、C 4 项不可行；不支持三探针永久停用/延迟创建；下轮优先 FFRT 分线程 cycles↔ticks 对照与隐藏面受控 A/B。
- **命令面板纯保持态 / 斜杠入口（仍 NOT-VERIFIED / 阻塞）：** `dist/acceptance/20261224-r246-device/REPORT.md`。全量审计唯一合格候选仍为账号门控 AccountKeyDialog（未触发）；权限 chip 菜单外点自动关闭不透传（`m1/m2` 遮挡拦截 VERIFIED 复现）；斜杠 `/` 加测键码 2064 三路仍经中文 IME 落「、」，无 Palette/SlashOption，粘贴板无 shell 通道；补采命令面板 active/关闭 2 帧（`ev1/ev2`）。
- **门禁、构建与副作用：** `check-arkts-entry --clean` 0 error；`devecocli build --product tablet`、`--phone` 均 rc=0（tablet HAP 101,602,455 B / HSP 483,586,930 B）；tablet 先 HSP 后 HAP `hdc install -r` 成功（数据保留），带 Host 参数冷启 QA 新包 pid 20749；13 项静态门禁 rc=0（`dist/acceptance/20261224-r246-gates/`）；`check-ai-disclosure-scope` 仍 rc=1（`.50` chat=`8c5aa356…`/conversation=`17e8e3a9…` 未登记 `REVIEWED`，未绕过）；真机仅开/关原版卡片壳一次（已关闭回基线），未改主题/配置、未重启 Host/mock、未卸载/清数据。
- **§三重评：** 1 不勾（ok 22/672 未增，accepted 0）；2 已勾（不变）；3 不勾（页面侧根因定锤到 DOM 根属性扫描 missing；隔离 Host 创建推进至安装器门禁拒 created-plugins，installed/上屏仍 BLOCKED）；4 不勾（PARTIAL：遮挡拦截复现、纯保持态仍无正例、斜杠入口阻塞）；5 不勾（FFRT 伪差/未决，仍 >8%，仅离线评估）；6 不勾（13 门绿，ai-disclosure 待评审+env 15 未清）；7 保持跳过。

**R247 汇总（2026-12-24 action-card 原版卡片真机打通、核心 .51、安装器合法路径、FFRT/A-B 复核与斜杠留证；§三 仍仅第 2 项勾选）**

- **原版卡片真机修复（VERIFIED）与创建闭环（到失败态；installed 仍 BLOCKED）：** `dist/acceptance/20261224-r247-device2/REPORT.md`。`scanActionCard` 加 fallback（根 wrapper 缺失时按唯一 `[data-action-card=cardId]` 全局查找，`children` 用 `fallbackCards.length`），核心按 §6.5 重打为 `0.3.0-rc.4+dshm.51`（zip 137,679,183 B / sha256 `941987333d1f…`）；Entry 新增 `actionCardBridgeSeen`，`action-card` 桥首次回包后 `webOpacity` 上屏以解除隐藏页定时器冻结（body 隐藏 CSS 已注入、`webHitTest` 仍按 `bodyReady` 闸门保持 None）。真机：旧已忽略卡 `dc1e56e3…` 原版卡片完整渲染；新提案 `3b8d2554…` 原版卡片显示「暂不需要/创建」，点击「创建」后 decision `creating→failed`（约 240 ms，bundle `@dsh-local/view-f723b844…`），原版与原生卡片均显示「创建失败，可重试/重新创建」。当前 QA 固定 mock 对创建子 agent 仅回同一张卡，停在生成阶段未到安装器；`installed` 上屏仍受 created-plugins 门禁阻塞。
- **§三-3 安装器门禁与合法路径（R247-2）：** `dist/acceptance/20261224-r247-host/REPORT.md`。`dshm-installer.js:1585-1594` 只接受 `<home>/../plugin-imports` 下真实、独立、已构建目录（`plugin-imports` 硬编码，无配置重定向；拒绝 profile 内 `created-plugins/<id>`、链接与重叠路径）。隔离 Host 实测：快照放 `plugin-imports/` 经正常安装队列 → `installed=true`、`enabled=true`、`fiberPhase=active`；`created-plugins/<id>` → `ok:false`「请选择应用 plugin-imports 下独立的已构建插件目录」。未放宽门禁；自动 `created→installed` 需上游/安装器按报告 §4 最小改动。
- **§三-5 FFRT / 受控 A/B（仍不勾）：** `dist/acceptance/20261224-r247-perf/REPORT.md`。9 线程 4×2s ticks 复核：主 pid 侧 Foreg 判伪（主侧 cycles 仅 0.28/0.26%，cycles 合计 W1 11.59%/W2 10.34% 几乎全在 render 进程，单线程 ≤1.62% 分散 20+ worker）；render `/proc/<pid>/task` 非 root 不可读，B3 壳层 FFRT 改造暂不立项。受控 A/B（同会话 `79ff7069`）：A-on 18.35pt → B1-off 16.70pt（Δ−1.65pt，未达 ≥3pt 判据），render 7→6、render RSS −301.7MB、主 RSS −43.4MB；C 相观察窗偏短未按稳态计。
- **§三-1 A 类补拍与斜杠入口（仍 NOT-VERIFIED）：** `dist/acceptance/20261224-r247-pairs/REPORT.md`、`dist/acceptance/20261224-r247-device/REPORT.md`。A 类 `toast-dark`/`add-menu-disabled-dark` 触发路径/禁用样本当前基线不可达，均 not-shot 未硬拍；斜杠 2064（`press_key slash`）定向平板一路仍受中文 IME/通道阻塞，无 Palette/SlashOption，未切 IME/未写配置；pairs accepted 仍 0、ok 22/672。
- **门禁、构建与终态：** `dist/acceptance/20261224-r247-gates/`：`check-native-plugin-surface`（主+自检）、`check-dual-shell-parity`、`check-triple-shell-parity`、`check-conversation-a11y`、`check-workspace-a11y`、`check-workspace-tokens`、`check-hover-policy`、`check-immersive-material`、`check-layout-fixtures`、`check-store-readiness`、`check-theme-write-queue`、`check-tools-syntax`、`check-gate-inventory`、`check-directory-profile --self-test`、`check-doc-index`、`check-doc-refs`、`check-core-openharmony-patches`、`check-resfile-core-zip`、`assert-resfile-sync`、`check-oss-pair`、`check-bundled-core-rollback`、`check-arkts-entry` 均 rc=0，`git diff --check` 0；tablet（`dist/r247-build-tablet-2.log`）与 phone（`dist/r247-build-phone.log`）构建 rc=0；平板先 HSP 后 HAP `hdc install -r` 成功。`check-ai-disclosure-scope` 仍 rc=1（未绕过）：`.51` chat=`8c5aa356…`、conversation=`17e8e3a9…` 未登记 `REVIEWED`；全量 785 回放未跑（仅跑上述相关门禁）；phone 真机未装。终态：平板关闭插件壳回原生会话（`shot17.jpeg`），未卸载/清数据、未碰手机与真实客户端；work-copy 临时诊断已清理，通用 mock `39111` 恢复。
- **§三重评：** 1 不勾（ok 22/672、accepted 0，A 类两帧不可达）；2 已勾（不变）；3 不勾（原版卡片真机 VERIFIED，创建点击闭环到失败态，但 QA mock 停在生成阶段且 installed/上屏受 created-plugins 门禁阻塞）；4 不勾（本轮无新增遮挡/材质/纯保持态证据，斜杠仍阻塞）；5 不勾（Δ−1.65pt 未达判据，FFRT Foreg 主侧判伪）；6 不勾（22 项相关门禁绿，ai-disclosure 待评审+全量回放未跑）；7 保持跳过。

**R248 汇总（2026-12-25 创建闭环隔离验证与安装器门禁评估、全量 793 门禁回放、pairs/保持态/性能离线复核、真机冒烟；§三 仍仅第 2 项勾选）**

- **创建闭环与安装器门禁（隔离 Host，VERIFIED/PARTIAL/BLOCKED）：** `dist/acceptance/20261225-r248-host/REPORT.md`。`.51` 阶段树 + mock creator 复跑：原版卡片→`actionCards/act create`→creator `ready:true`→两次 `validateGeneratedBundle` 通过、`created-plugins/<id>` 3 文件落位→`installBundle` 被拒，`phase=failed`、`listBundles=[]`。判定 `dshm-installer.js:1585-1594` **是本地导入供应链/路径信任门禁**（硬编码 `plugin-imports` 根、realpath 无链接、profile 非重叠、清单/patch 校验）；`created-plugins` 同时触发根包含与 profile 非重叠两层拒绝。合法 `plugin-imports` 快照对照 `installed=true`、`fiberPhase=active`。**方案 A（创建侧校验后 staging 到 `plugin-imports`，安装器门禁原样执行）隔离实测通过**：`installed=true`/active、3 文件落位，diff 见 `snapshots/patch-index-js.diff`（未入仓库/未重打 zip；正式落地需在 `pack-core` 上游补丁化并清理快照残留）；**方案 B（安装器信任例外）属放宽安全边界，仅评估未落地**。离线 UI 上屏仍 PARTIAL（夹具无 `dsh.client`，需真机验证）。
- **全量门禁回放（§三-6，仍未通过）：** `dist/acceptance/20261225-r248-gates/report.md`。按 `.github/workflows/gates.yml` 完整执行 **793 调用**（417 主跑 + 376 自检；较 R230 785 新增 8 调用来自 5 个新门禁），**744 通过 / 49 失败**；基线 29 失败中 9 条因环境漂移转绿、20 条（6 existing + 14 env）复现且 rc 漂移 0；**newFail 29 条全部为产品 ArkTS/UI/资源/桥接注册回归**（`check-dead-code`、`check-bridge-parity`/`check-plugin-compat` 的 `openCompanion`/`headsetVoice*`、`check-design-tokens` CompanionOverlay 裸值、`check-settings-row-metrics`/`check-a11y-labels`/`check-a11y-followup-2`、phone parity 2/3/4 + visual + tools r22/r23 `perm_*` 跨壳漂移、`check-entry-tablet-modals-r24`、`check-all-buttons-normal-r34`、`check-ui-fields-r56`、`check-feature-batch-20261221`），需产品源码/资源/桥接侧回收，未在本轮修改。本轮安全修复 2 个 tools 门禁脚本：`tools/check-desktop-draft-account.mjs` 自检夹具补 `closeSidebarDrawer` 空操作桩（1→0）；`tools/check-entry-tablet-drawer.mjs` 断言收窄到 `.accessibilityText(...)` 表达式本体（自检 18/18 变异体判红，1→0）；`check-tools-syntax`/`check-gate-inventory` rc=0。
- **§三-1 pairs（零漂移，accepted 仍 0）：** `dist/acceptance/20261225-r248-pairs/REPORT.md`、`pairs-r248.json`、`validation-r248.json`。基线与 R246 一致：ok 22 / not-shot 254 / missing-webui 288 / blocked 108（672 格），errors/warnings 0，offlineFixture 78；新评估 24 帧：rejected 2、unmapped 22，新挂 accepted 0。近失 `r246-device/ev1.jpeg`（命令面板）、`m1.jpeg`（权限菜单）实测为 PNG 字节 3120×2080，但代码命名 + `.jpeg` 扩展名、全帧未对齐、B 屏夹具缺席，维持 rejected；待规范命名转 PNG + 控件级裁剪 + 条目对齐后再评 pending。
- **§三-4 纯保持态与 §三-5 性能（仍 PARTIAL / 不勾）：** `dist/acceptance/20261225-r248-perf/REPORT.md`。纯保持态唯一源码合格载体仍是 `AccountKeyDialog`（`autoCancel:false, isModal:true`），受账号登录交接门控未取证；命令面板/权限菜单/模型选择器均外点即收，仅构成遮挡拦截。§三-5 沿用 R247 证据（Δ−1.65pt 未达 ≥3pt；FFRT Foreg 主侧判伪），列 3 项低风险壳层候选（稳态轮询节拍退避、清单刷新去抖/补拍合并、设置池停放窗口），均已给源码锚点/测量判据/回退，离线建议待受控 A/B，不永久停探针、不关保活；本轮无代码改动。
- **核心版本与文档一致性：** `hostcore/core-recipe.json`=`0.3.0-rc.4+dshm.51`、`DesktopBundledPanels.ets`=`…+dshm.51`、`tools/lib/directory-profile.mjs` current `.51`/previous `.50,.47,.41`、README 同步 `.51`；`check-resfile-core-zip`/`assert-resfile-sync`/`check-oss-pair`/`check-bundled-core-rollback`/`check-directory-profile --self-test` 本轮均 rc=0（`dist/acceptance/20261225-r248-gates/`）。历史交接文档仍保留旧轮次核心号，不冒充当前版本。
- **真机冒烟（无产品改动）：** `dist/acceptance/20261225-r248-device/REPORT.md`。平板 `7ZU0226403000317` QA 包冷启（Host `.51`/通用 mock，rport 32921+39111）正常打开 R241 会话与失败动作卡；点击「原版卡片」打开原版壳并显示失败态/重新创建/关闭钮；关闭后回原生会话基线（`smoke1/2/3.jpeg`、`ui1/2.json`）。未重装、未碰手机/真实客户端、未卸载/清数据。
- **门禁/构建：** `devecocli build --product tablet`（`dist/r248-build-tablet.log`）、`--product phone`（`dist/r248-build-phone.log`）均 rc=0（首次因本机 hvigor daemon 环境缺 `cmd.exe` 路径失败，清 daemon 并补齐 PATH 后通过）；`check-ai-disclosure-scope` 仍红（`.51` 未评审，未绕过）；未跑构建后重新装机（无产品源码变化）。
- **§三重评：** 1 不勾（ok 22/672、accepted 0，近失 2 帧仍 rejected）；2 已勾（不变）；3 不勾（隔离方案 A 实测 installed/active，但未入核心补丁与真机，产品门禁未放宽）；4 不勾（唯一载体 AccountKeyDialog 账号门控未取证，遮挡拦截沿用）；5 不勾（A/B 未达判据，3 项候选离线待测）；6 不勾（全量 793 回放 744/49，newFail 29 产品回归待回收，ai-disclosure 红）；7 保持跳过。

**R249 汇总（2026-12-26，全量回归修复、加号菜单与生成插件上屏）**

- R248 的 29 个新增失败调用均已定向转绿。R249 的 793 调用全量回放发现菜单相关 6 项失败，最终用现有行高令牌、首轮焦点变异体作用域及轻量设置销毁清理顺序修复，逐项复验通过。另一次 Office 临时文件占用单独复验通过。既有基线与环境失败分别保留记录。
- 平板 QA 包确认是 tablet 产品。加号菜单已观察到文件、目标和计划图标、裸命令别名及模型子菜单。第三方侧开子菜单的指针悬停和回到父行的焦点仍缺独立真机证据。
- 合成生成插件经原安装器校验，通过创建侧独立快照安装并激活。平板原生会话的右侧页签显示独立标题及副标题，范围为本轮隔离 Host 和合成客户端。插件原包生命周期、各窗口状态及整个逐屏截图矩阵仍开放。
- 本地验收证据位于 `dist/acceptance/20261226-r249-resume/`。物理旋转与 PC 发布 Profile 按约定跳过。

**R250 多级插件子菜单锚点**

- 原生侧开菜单改为逐级保存父行偏移，避免深层展开时已有父级跳回卡片顶部。离线门禁复现旧逻辑的 128→56 vp 偏移，并验证展开、切换同级、返回及窄窗内联回退。
- 这一轮的证据覆盖原生落位计算。第三方多级菜单在平板上的指针悬停、视觉和回焦仍待同一原包场景验证。

**R251 侧栏第三方菜单与原包启停**

- 平板合成第三方会话菜单已验证两级鼠标悬停、Esc 逐级回到实际父项、最终回到会话触发行。Context Orb 0.1.1 原包逐文件校验一致，平板停用/重启用通过，并有隔离 Host 的启用与活动实例读回。
- 同一夹具的原版 WebUI 在 1100×734 下侧开展示，菜单行高 34 CSS px、圆角 12 CSS px。原生侧栏仍采用内联钻取，宽窗侧开与逐屏成对状态仍在清单。内联返回行已改为父项标题、返回图标和标准分隔线；样式变化以构建与门禁验证，先前平板截图只用于悬停与焦点验收。
- 局部对照和作用域见 `dist/acceptance/20261226-r251-sidebar-menus/`。物理旋转及 PC 发布 Profile 按约定跳过。

**R252 侧栏第三方多级菜单宽窄对照**

- 同一合成第三方夹具在 WebUI 的 1100×734 视口实际侧开，子卡宽 163 CSS px、横向间距 4 CSS px。用同一组实测几何重放原版函数，390 CSS px 回退单页；原版窄窗实拍仍缺。
- tablet QA 宽窗确认悬停侧开、根菜单锚点稳定、卡片分离并保留沉浸材质；多级 Esc 逐级回父项。约 320 vp 窄窗确认悬停内联、显示返回行及 Esc 回焦，结束后恢复宽窗。原包启停沿用 R251 的 Context Orb 证据。
- 根菜单仍沿用原生约 240 vp，与原版样本约 175.6 CSS px 有差异；本项作为局部对照登记，未计入完整逐屏签收。左翻及祖先避让为离线回放。证据见 `dist/acceptance/20261226-r252-sidebar-flyouts/`。

**R253 侧栏根菜单内容定宽**

- 根菜单使用本地化文字、图标和箭头的实际内容定宽，保留 WebUI 的 144–360 宽度范围及视口钳制。侧开期间锁住根卡实测宽度，内联回退保持可用宽度。
- 同一夹具在平板宽窗测得根卡约 144 vp，侧开前后矩形相同；609 设备 px 窄窗继续验证了内联与 Esc 回焦。「…」入口右缘与菜单右缘误差修正到 1 设备 px，并确认回焦。证据见 `dist/acceptance/20261226-r253-sidebar-width/`。
- 原版同会话根菜单约 175.56 CSS px。原生与 WebUI 的菜单动作内容、快捷键栏等仍有差异，本轮记录为局部逐屏改善。物理旋转与 PC 发布 Profile 继续跳过。

**R254 会话行菜单快捷键栏**

- 在原生会话侧栏菜单显示重命名、已读切换、分叉和归档的当前键位，使用独立尾部提示参与根卡定宽，冲突或不可用动作无提示。菜单内分发使用该弹层捕获的会话和已有实时动作守卫。
- 平板隔离 QA 实按非当前测试行的 Ctrl + Alt + G，重命名框显示该行标题，取消及恢复夹具通过。其余三项的真机状态变化未逐项触发。原生与 WebUI Windows 默认键位的既有差异仍保留，原版全局作用域和原生弹层会话归属分别留档。
- 证据见 `dist/acceptance/20261226-r254-sidebar-shortcuts/`。这一轮登记为侧栏会话菜单局部改善，完整逐屏和插件生命周期条目仍开放。

**R255 侧栏菜单图标分组与第三方提示栏**

- 同夹具 WebUI 实测混合根组的无图标父项预留 14 CSS px 图标位，全无图标的子级无需预留。原生按分隔线计算图标列，将异步插件行与预留状态同步投影，并把第三方快捷键从主标签移到独立尾列。
- 平板已验证同组归档、原版会话插件详情和插件父项的标签左缘均为 x=860，侧开的无图标子级没有多出空列。证据见 `dist/acceptance/20261226-r255-sidebar-menu-columns/`。
- 保留一项同屏实差。原版夹具按注册顺序出现在已读切换与分叉之间，归档在 afterContent 页脚；原生仍追加外部动作。后续保留投影过滤前的邻接锚点与页脚归属，再接入原生编排。

**R256 菜单过滤前邻接锚点与页脚归属**

- 已实现过滤前保留会话、工作区可信内建邻接及独立页脚，ArkUI 根显示、宽度、图标和键盘保持同序；工作区删除仍在主区。平板隐藏来源仅加载第三方根，桥接使用注册表 `provider.order` 与已核实的内建顺序补邻接，原版可用数据优先；会话的 R251 插件对照位置为已读切换与分叉之间，归档在页脚。
- tablet/default 调试包及定向门禁通过。R251 同一夹具平板宽窗实测 y 658 标为未读 < 722 插件父项 < 787 分叉 < 1003 归档；悬停显示两张分离子卡，Esc 逐级回到两父项、最终回到当前会话行。610 设备 px 窗口悬停为单卡内联并带返回行，Esc 回焦父项，之后恢复宽窗。证据见 `dist/acceptance/20261226-r256-sidebar-menu-order/`。
- 工作区锚点与页脚由离线回归验证。同序号遇官方动作时尚未复刻原版注册 ID tie-break。完整逐屏继续开放，物理旋转与 PC 发布 Profile 继续跳过。

**R257 文件菜单与右坞页签菜单标准行**

- 隐藏来源的同序号平局按插件与官方动作提供者的注册 ID 比较，平板同一夹具中 order=300 的两条插件行位于分叉两侧（y 787/916，分叉 y 852）；WebUI 排序同样依据真实 provider ID。旧桥缺少 provider ID 时保持未锚定回退。
- 文件菜单内置操作与原版叶行复用共享行、图标列和分组分隔，禁用态取 0.4，普通行从 91–92 降到 64–65 设备像素；权限与启用守卫保留。右坞标题右键及活动页签「⋯」共用标准行，平板「⋯」和右键均显示同一组动作；「⋯」显示当前关闭键位 Ctrl + W，右键菜单可关闭对应合成文件页签。保留沉浸材质。
- 文件窗边布局、原版插件文件子级契约及右坞异步标题场景仍待取证；本轮只登记已观察的局部对齐，完整逐屏及插件生命周期条目继续开放。证据见 `dist/acceptance/20261226-r257-file-menu/`。

**R258 文件菜单边缘、右坞回焦与插件动作刷新**

- 平板文件行经鼠标右键和 Menu 键打开菜单后，Esc 均把焦点送回原文件行。受控右坞页签标题菜单由实际右键或菜单键打开时焦点落首个启用行，Esc 回到原页签；活动页签「⋯」与动态标题场景另待取证。
- 右下边缘的样本文件行（行底 y1627，窗口底 y1667）触发菜单时向上翻至 y1074–1549，完整留在窗口内。
- 直读本机 Better Sidebar 0.33.0 注册契约，确认其为扁平叶项且 `subscribe` 支持注册与注销。修复原生桥对订阅公开变化的投影后，核心容器内实际桥与本机 0.33.0 service factory 在隔离 VM 中复现菜单空→注册出现→注销消失，失效项拒绝执行；平板与隔离 WebUI 尚未在同一迟注册样本上看到上屏，仍待真实端到端取证。证据见 `dist/acceptance/20261226-r258-menu-focus/`。

**R259 权限药丸菜单行高与风险确认焦点**

- 隔离普通 WebUI 的权限药丸菜单两行均高 34 CSS px，当前档在前置权限图标后尾随勾，另一档只画前置图标。平板旧菜单行高 91 设备 px，最终两行均 65 设备 px 且仅 workspace-write 为 selected；风险确认首焦落未勾选的 acknowledgement，confirm 保持禁用，Esc 收起后档位不变。
- 保留权限/确认及工作区档本机命令不可用提示的原守卫；tablet/default 调试构建与 11 项针对门禁通过。物理旋转与 PC 发布 Profile 按例跳过。证据见 `dist/acceptance/20261226-r259-permission-menu/REPORT.md`。

**R260 原生活动插件页签的原版菜单入口**

- 原生 right-dock 面就绪且报告实际活跃原版页签时，活动插件页签的右键与更多菜单提供「当前页签菜单」：先收起原生菜单，经委托对象身份、session、host、窗口面与文档复核，在既有原版 WebView 打开原版结构化菜单与合成插件 JSX 行；不新建 WebView，原入口保留。
- 平板同一 right-dock 面合成插件 JSX 行可见，点按后控件内出现反馈；切到普通原生文件页签后右键仍为 5 条原生行，无原版入口与 JSX 行。隔离浏览器点击原版菜单的 JSX 行后读到其本地反馈。
- 双栏与浮动宿主、迟注册与切换原版页签的可见性、宽窄窗定位仍待取证。tablet/default 调试构建通过，平板只覆盖安装入口 HAP。物理旋转与 PC 发布 Profile 按例跳过。证据见 `dist/acceptance/20261226-r260-original-dock-menu/REPORT.md`。

**R261 原包文件动作绑定**

- 已确认并修复 Better Sidebar 0.33.0 原包无法激活的根因：该包导入 `@deepseek-ai/dsh-session/surface`，当前核心移除了该 exports。核心打包只补这一旧子路径，从现行公开入口转发 `isSurfaceEligibleType`（`@deepseek-ai/dsh-session`）与 `foldSurface`（`@deepseek-ai/dsh-session-store`），透传真实实现并保留已有官方出口；原包 manifest、patch、Host 与 Web 入口哈希一致。正式重包 SHA-256 为 `126ccbc79b563988e836f94c57035d96c6bf4c333d72ee0c9d670f09bf5532b0`，其中原包 549 文件逐一比对无改动。
- 隔离普通浏览器启用同一未改包后，同一打开菜单中合成迟注册动作出现且注销后消失；真实 WebUI 使用同一正式产物的旧出口和原版 provider 也通过动态注册/注销。最终 tablet QA 目标菜单实测：下载 y824 → 插件动作 y900 → 复制路径 y976；动作消失后七行原生菜单仍开且原普通顺序恢复。静态守住目录、预览和无插件场景；目录、预览单独真机仍待取证。
- tablet/default/phone 调试构建通过。双层试验、实际产物与最终证据见原报告 `dist/acceptance/20261226-r261-file-action-binding/REPORT.md`（全量回放数字以该报告为准）。物理旋转与 PC 发布 Profile 按例跳过。

**R262 原版文件动作图标**

- 原版 Better Sidebar 文件动作在 WebUI 的右键菜单和悬停按钮复用同一个 14px 图标。原生文件右键菜单已接入这份 React 图标，复用既有 ArkUI SVG 净化和 14vp 图标列。支持单根 SVG 与静态基本图元，外部资源和不支持的图形保留可操作的文字菜单行。
- 同一个合成动作通过未修改的 Better Sidebar 0.33.0 注册。原版 WebUI 的悬停按钮宽 20 CSS px，右键菜单行高 24 CSS px，两个入口均绘制相同的青色 SVG。正式核心的桥复验时，动作带图标上屏并在注销后消失。原生文件行的悬停按钮仍待接入，包括跨行切换、注销、触屏与回焦。原生日常文件菜单的行高与交互态继续逐屏核对。
- tablet、default 与 phone 调试构建通过。平板覆盖安装后，右键文件行显示同一青色图标，下载 → 插件动作 → 复制路径的次序一致。注销后菜单保持打开，恢复原有七行。证据见 `dist/acceptance/20261226-r262-file-action-artwork/`。物理旋转与 PC 发布 Profile 继续跳过。

**R263 首页与空会话工作区选择器**

- 启用选择器时箭头与原版 WebUI 一样保持向下，展开背景与沉浸材质照常绘制。平板同一隔离空会话对照中，旧包展开向上，新包展开仍向下。工作区菜单可正常打开并用 Esc 收起。独立首页场景与物理旋转仍未真机复验。证据见 `dist/acceptance/20261226-r263-stock-picker-file-menu/REPORT.md`。

**R264 Better Sidebar 文件树紧凑菜单**

- 树/搜索/根目录菜单采用原版紧凑外框和行样式，预览头部继续使用普通菜单。平板同一夹具复验，插件行动作行体宽从 396 到 282 设备像素、高从 65 到 46，约合原版 148 × 24 的行尺寸；悬停维持约 8% 白色叠加，Esc 后焦点回原文件行。预览头部和键盘高亮此次未取得专项实机画面。证据见 `dist/acceptance/20261226-r264-compact-file-menu/REPORT.md`。

**R265 交付文件普通菜单**

- 交付卡片的右键菜单已接到共享普通菜单行和 16vp 外圆角。平板同一经 Host 读取的合成交付用例中，行高由 91 缩至 65 设备像素；悬停底由约 20% 白色叠加回到约 8%。七项操作顺序和 Esc 关闭一致。本轮没有执行下载或剪贴板操作。见 `dist/acceptance/20261226-r265-file-row/DELIVERY-REPORT.md`。
- Better Sidebar 文件行内动作已取得 stock 按钮、Tab 顺序、一次点击执行和确认弹窗的浏览器基准。原生候选仍待合入并验证会话及路径的租约隔离、焦点、点击和原版弹窗交互。见同目录 `WEB-REFERENCE.md`。

**R266–R267 Better Sidebar 文件行内动作闭环**

- R266 将原生与网页行内动作候选合入正式工作树（基点 4add88b5），tablet/default/phone 调试构建通过；平板初测行内按钮点击已到原版动作回执，但原版 Modal 未上屏、Tab 未进按钮，随后转入 R267 修正。进度记录见 `dist/acceptance/20261226-r265-file-row/`。
- R267 修订键盘链路在同一合成夹具、未改 Better Sidebar 注册上全通过：右键 Esc 回原文件行，两个 Tab 依次进入两个原版插件动作，Enter 打开异步原版弹窗，点击关闭后回到触发行；Web 与 ArkUI 使用同一夹具。证据见 `dist/acceptance/20261226-r265-file-row/r267-revised-keyboard.json`。
- 本轮全量 793 项（较基线新增 0、修复 29、已有 20）；最后一次全量早于 ArkTS 最终回焦改动，该改动后仅做针对门禁复验。tablet/default/phone 已构建。完整第三方与逐屏仍未验；物理旋转与 PC 发布 Profile 跳过。

**R268 工作区行 HoverCard**

- 浏览器 stock 基准（隔离 stock WebUI，复制用页面内 clipboard mock）：卡片宽 244 CSS px、圆角 16、与行间距 8、出卡延迟约 800ms（实测 829ms）、离开后约 200ms 收起（实测 209ms）；复制传入原始路径且与 mock 记录一致，“已复制”约 1s 后清除、高度不变、卡片保持打开且行不切换；移入卡片保持、切到另一行只保留一张卡、未分组桶不出卡均通过。见 `dist/acceptance/20261226-r268-workspace-hover/stock-workspace-hover.json`。
- 平板宽态与浏览器使用同一隔离 Host 的同一对 workspace id（工作区 ID 见同目录 `stock-workspace-hover.json`）。最终宽态卡片外沿间距 14 物理像素、顶边差 -1 物理像素；出卡、移入卡片保持、换卡、离开后关闭四项通过。见同目录 `tablet-aligned-wide-result.json`。
- 平板 QA 自由窗缩至 609 物理像素宽（约 320vp）后，同两条工作区的卡片均落在对应行下方，间距 14 物理像素。移入首张卡片后保持，离开后两张卡片均能收起。测试后原样恢复宽窗。见同目录 `tablet-aligned-narrow-confirmed.json`、`qa-wide-window-restored-result.json`。
- 工作区菜单打开时卡片清除，Esc 后回焦原工作区行且卡片未自动重开。重新悬停后，Tab 能把焦点移到复制代理。平板未读写系统剪贴板，原始路径及复制反馈只在浏览器 mock 中验证。见同目录 `tablet-aligned-menu-keyboard-result.json`。

**R269 右侧插件槽边界**

- 原包离线合成夹具 38 项全部通过：`conversation.input.right` 只投影当前会话，切换 A/B 后旧投影与旧一次性令牌提交被真实代理拒绝，调用帧 URL 不匹配拒绝捕获，可信指针下点击→捕获→提交后原生草稿不变。见 `dist/acceptance/20261226-r269-composer-right/composer-head.log`；旧 R143 夹具直接跑当前 HEAD 因未提取 `rightSubmitPayloadValid` 不适用，属夹具陈旧（同目录 `r143-composer-head.log`）。
- 打包核心隔离 Host 仅完成启动（识别 3 个 bundle，`SERVER-LISTENING`）；随后 token 换 cookie 与 `pluginManager/listBundles` 被豆包审批拦截，未继续浏览器加载与 UI 联测。浏览器与真机上的原包右槽均未验证，不得记作通过。见同目录 `REPORT.md`。

**R270 文件行动作热点优化**

- rows 信封热路径改为每行只序列化一次、按 UTF-8 字节预算增量累加、签名复用行数组文本并预序列化信封；4 × 约 5.7KB 固定图标夹具中 `JSON.stringify` 调用由 10 次降到 5 次，输出字符数由 128139 降到 23305，推送文本与旧实现逐字符一致（`tools/check-native-plugin-surface.mjs`）。
- 重新打包前后容器条目均为 20951，内容仅桥 `client.js` 与 `dshm-core.json`（builtAt）变化；真实打包桥的 mock 异步弹窗回放通过（打开异步弹窗、点击关闭、拒绝取消后的旧动作）。见 `dist/acceptance/20261226-r270-file-row-perf/container-comparison.json`、`packed-async-modal-replay.json`、`packed-bridge-proof.json`。
- 隔离树全量 793 项（基线既有失败 20 项）：本次失败 25 项 = 18 项既有失败 + 6 项因隔离树缺本机资产或构建上下文（在主树补跑通过）+ 1 项旧隐藏桥自检锚点（已随源码注释更新，主树自检 12 个变异体全红）。新增工作区定位门禁与其自检两项均通过，见 `dist/acceptance/20261226-r268-workspace-hover/new-gates/full-gates.json`。
- 三端调试构建通过：default 与 tablet 构建日志及产物哈希见 `dist/acceptance/20261226-r268-workspace-hover/`（`aligned-default-build.log`、`aligned-tablet-build.log`、`aligned-default-package-proof.json`、`aligned-tablet-package-proof.json`），phone 构建日志见 `dist/acceptance/20261226-r270-file-row-perf/phone-build.log`；default、tablet、phone 的 HSP 内嵌核心哈希均与候选一致，见同目录 `default-hsp-proof.json`、`tablet-hsp-proof.json`、`phone-hsp-proof.json`。物理旋转与 PC 发布 Profile 跳过。

**R271 镜像描边（outline）按钮**

- 打包 WebUI 实测 stock outline 的静止底色透明，悬停和按下保持同一描边，禁用透明度为 0.4。内嵌描边在 1× 为 1 CSS px、2× 为 0.5 CSS px。Tab 焦点环宽 2 CSS px，偏移 0。见 `dist/acceptance/20261226-r271-outline/browser-evidence/REPORT.md`。
- R198/R231 的旧探针带额外类和内联样式，当时落入 `ghost`，透明底截图只证明了当时的显示。本轮用宿主真正的 stock Button 导出，复现原桥在真实悬停时从 `outline` 回落为 `filled`。新桥在浅色和深色都保留 outline，允许的描边语义限默认 L3、L2、危险主色、危险 30% 和透明。见 `baseline-outline-red.json`、`candidate-outline-browser.json`、`candidate-outline-browser-light.json` 和 `candidate-outline-colors-dpr3.json`。
- 平板 ArkWeb 的透明边框实际量化为 0.526316 CSS px。按设备比例校准后，五例颜色正确；随后在原生层把描边绘制约束到 Button 实测宽高。最终同夹具像素采样确认四个应绘控件均有四边描边，透明对照四边保持中性色，跨入透明控件的红色像素为 0。见 `tablet-computed-outline-values.json`、`tablet-fractional-outline-horizontal-spill.json`、`tablet-bounded-outline-border-verdict.json`。
- 最终平板包中，悬停内部 RGB 各升 17，禁用控件悬停变化为 0；鼠标和键盘 Enter 都取得同一按钮的本地内存回执，禁用控件无动作。Tab 焦点环在按钮顶边外侧采到 RGB 122/170/255。见 `tablet-bounded-outline-pointer-and-pixels.json`、`tablet-bounded-outline-keyboard.json`。标准插件页已在隔离 QA Host 安装并启用合成包 `@local/r271-stock-outline-probe`；设备采样覆盖该夹具，其他原包及 R269 认证项仍待验。
- 三端调试产物内嵌同一核心 `62f39bfc…66e0`。平板和 default 的描边尺寸版本已重建，平板入口声明 `tablet`。分数 DPR 核心全量 795 项无新增失败，保留 20 项基线失败；最后的原生尺寸调整复验了 8 项相关门禁，R54 自检的 105 个变异均被检出。证据见 `bounded-three-product-core-proof.json`、`bounded-final-tablet-device-types.json`、`bounded-gate-summary.json`、`bounded-scoped-gates.json`。物理旋转与 PC 发布 Profile 跳过。

**R272 运行状态扫光**

- 原版 WebUI 的 105° 渐变同时受标签宽高影响。按渐变轴投影修正扫光位移，六种标签尺寸的半亮边缘残差不超过 1.10 px。原生使用 WebUI 的 48 个行程子步和 500 ms 静态尾段，只裁剪装饰高光层，底字与无障碍节点独立保留。
- 平板初测固定相位未显示高光。标签实测宽高和可见性纳入响应式状态后，仅注入固定相位的夹具在 114×42 设备像素标签上通过。三个关键相位的高光质心依次为 25.47、54.33、86.99 px，检测到的越界像素为 0。实时行保留正式动画路径，录屏采到 144 个唯一时间帧，81 次可判定位移中有 76 次向右。采样频率不足以判断逐显示帧节奏。
- R16 门禁与 57 个变异自检、过程性能门禁、ArkTS 编译检查均通过。tablet 与 default 调试包构建通过，平板入口声明为 tablet，试验后已覆盖恢复普通 QA 包。证据见 `dist/acceptance/20261226-r272-r199-sweep/` 下的 `r272-sweep-summary.json`、`r272-reactive-proof.json` 和 `r272-clean-tablet-restore-receipt.json`。物理旋转与 PC 发布 Profile 跳过。

**R273 侧栏菜单边缘布局验收**

- 继续使用 R251 的同一合成第三方菜单。在 993 设备像素宽的平板 QA 自由窗，根菜单右侧剩余约 278 设备像素，310 像素宽的子卡向左展开，与根卡相隔 7 像素。根菜单的活动行与侧卡顶部齐平，两张卡片保留沉浸材质。
- 再悬停二级分支时，向右侧开的候选会覆盖根卡，实际在原侧卡槽位呈现内联页。根卡矩形保持不动，内联页左缘变化 1 像素、顶缘与宽度相同，返回行、叶项和禁用项同屏可见。三次 Esc 依次回焦二级分支、根插件项和会话行，结束后恢复原窗口宽度。证据见 `dist/acceptance/r273-tablet-sidebar-layout/` 的 `layout-verdict.json`、`left-flyout.png` 和 `deep-ancestor-inline.png`。
- 平板本轮只覆盖原生静态布局与触发状态。原版 WebUI 的独立窄窗画面仍待补证。物理旋转、PC 发布 Profile 和动效验收暂缓。

**R274 加号菜单锚点与侧栏返回文案**

- 加号菜单与由它打开的模型和权限面板改为锚定输入卡外框，按原版保留 4 vp 顶部间距。平板同一 QA 会话中，根菜单和权限子页改前分别覆盖输入卡 98、99 个设备像素。宽窗和 993 设备像素的窄窗复验中，两侧均齐平，顶距为 8、7 设备像素，面板完整留在窗口内。证据见 `dist/acceptance/r274-plus-anchor/tablet-candidate-geometry.json`。
- 使用 R251 同一合成菜单拓扑，在 390×734 CSS px 的离线浏览器实际渲染打包原版 Menu。两侧均放不下时显示单卡及「返回」行，点击返回恢复根卡。34 项断言通过。见 `dist/acceptance/20261226-r252-sidebar-flyouts/web-narrow-followup/` 的 `menu-card-390.png` 和 `geometry.json`。
- 平板侧栏的根菜单内联页和深层侧卡内联页均采用原版「返回」文案，实测与 34 vp 行高一致。深层 Esc 回焦实际二级父项，验收后恢复原窗宽。证据见 `dist/acceptance/r274-plus-anchor/sidebar-back-caption-tablet.json`。tablet 与 default 调试构建及相关门禁通过。物理旋转、PC 发布 Profile 和动效验收暂缓。

**R275 Markdown 代码块工具栏**

- 代码块的换行和复制按钮复用同一动作组件。图标使用 WebUI 的次级文字色，按钮保留 24 vp 尺寸、8 vp 圆角和 14 vp 图标。悬停状态由单枚按钮持有，使用原版对应的浅、深主题填色；键盘焦点环宽 1 vp，外移 2 vp。
- 平板同一合成 Python 代码块中，两个主题的复制图标均采到目标色。暗色复制按钮悬停底由 RGB 27/27/28 变为 45/45/46，浅色换行按钮由 249/250/251 变为 237/238/240。两种主题按 Tab 聚焦复制按钮后，在控件顶缘外 5 个设备像素采到各自的品牌焦点色。证据见 `dist/acceptance/r275-markdown-toolbar-review/` 的 `tablet-toolbar-measurements.json` 和 `tablet-toolbar-focus-edges.json`。
- 正文样式门禁与 17 个变异自检通过。旧 R41 台账的 93 项既有失败逐条一致，未新增违规。tablet、default 调试包构建通过，验收夹具退出后已恢复普通平板 QA 包。物理旋转、PC 发布 Profile 和动效验收暂缓。

**R277 加号菜单静态细节**

- 「计划」复用与打包原版一致的纸页加笔图形，保留菜单主题着色。中文模型说明更新为「选择本会话使用的模型」，模型与权限的中英文搜索占位文案对齐原版。
- 一级菜单的普通分区标题按原版占 30 vp。模型和权限子页采用 24 vp 的无图标搜索框与 26 vp 选项行，原生命令行和引用行各自沿用既有尺寸。平板实测一级标题各 57、搜索框各 47、权限选项各 49 个设备像素。两种子页仍与输入卡两侧齐平。隔离 QA 模型目录为空，模型子页的搜索框与锚点已验，选项实测使用同一原生组件的权限行。
- tablet、default 调试构建和相关门禁通过。R41 的旧重试按钮诊断仅因源码行号移动，由 737 行移到 734 行，按钮代码逐行相同，既有 93 项无新增。见 `dist/acceptance/r277-plus-static-review/` 下的 `tablet-static-menu-proof.json`、`tablet-root-menu.png`、`tablet-permission-submenu.png` 和 `r41-semantic-compare.json`。

**R278 通用设置图标**

- 工作步骤展示和默认权限选择器沿用原版箭头字形，恢复 14 vp 并使用主文字色。工作步骤选择器补齐标签和箭头之间的间距。外观三张卡片图标使用与原版相同的主文字色，保留沉浸材质。
- 平板深色通用设置页实测三张外观卡片和工作步骤箭头主色均为 RGB 249/250/251。默认权限先导包的禁用箭头比同一按钮文字更暗，改用深浅主题的主文字色 SVG 后，合成页在浅色和深色分别验证了可用、禁用共四种状态，箭头和标签的采样颜色逐通道相同。证据见 `dist/acceptance/r278-settings-selector-review/` 的 `tablet-settings-paint.json`、`tablet-permission-state-proof.json`。
- tablet 和 default 调试包、设置专项门禁与相关变异自检通过。旧 R41 度量门禁保留原 93 项，逐条无新增。验收后已恢复普通平板 QA 包。原版页头「打开设置文档」来自 `settings.action`，原生「在 WebUI 打开」用于当前分区的兼容回退。物理旋转、PC 发布 Profile 和动效验收暂缓。

**R279 右坞插件页签迟注册恢复**

- 右坞首次绑定而目录尚未提供可打开的页签时，随后由现有注册表通知恢复。恢复仅作用于当前已挂载会话，沿用原有的有界就绪检查。已有真实页签时保留当前选择。
- 隔离 QA 浏览器对旧桥和最终打包桥发出同一个目录揭示信号。旧桥仍报告 `tab-open-failed`。最终桥打开真实 Better Sidebar 文件页签，显示原版上下文菜单和 JSX 夹具行。迟注册时序由浏览器夹具控制，平板验收覆盖最终签名包启动和右坞入口。六项离线恢复场景及七项独立回放通过。
- tablet、default、phone 调试构建通过，三者内嵌核心的 SHA-256 均为 `B7F45DBFADC5262D19C1F3E108FE965C34F70405E6D000F19361A88F868A78CA`。证据见 `dist/acceptance/r279-dock-preflight/` 下的 `browser-final-probe/`、`packed-valid-mount-replay.json`、`tablet-final-valid-mount-smoke.json` 和三种产品的包结构记录。
- 全量门禁执行 795 项，775 项通过。之前的 24 项失败中，两处旧 UI 锚点及其自检共恢复 4 项，剩余 20 项为基线已有问题，无新增失败。详见 `dist/acceptance/r279-dock-preflight/valid-mount-full-gate-delta.json`。

**R280 右坞页签静态分隔**

- 停靠页签之间按打包版 Dockkit 留 10 × 28 vp 的固定槽。相邻两项均未选中时显示居中 0.5 × 14 vp 分隔线，使用原版对应的浅色、深色边线色。保留外层工具行、页签稳定标识和沉浸材质。
- tablet、default 调试构建通过。在已核实为 tablet 的 QA 签名包上，三个页签之间的两个槽均实测为 19 × 53 个设备像素。选中首项时，仅两个未选中页签之间显示一条 1 × 27 像素的线。选中中项时，两条线均隐藏，槽尺寸保持。见 `dist/acceptance/r280-dock-separators/tablet-slot-pixel-proof.json`。平板截图验收覆盖深色和两种选中位置，浅色由资源门禁覆盖。

**R281 文件搜索规则与 R283 侧栏会话展开行**

- 文件搜索设置的 14 vp 复选框使用 16 vp 居中槽，选中填色随主题使用品牌色，勾线取离线 Chromium 渲染原版控件时的采样色。标题、说明、规则名、输入框和工具按钮使用对应的主题文字色。平板深色 QA 实测前三枚选框均为 27 × 27 个设备像素，左距面板 24 个设备像素，与原版 13 CSS px 按 1.9 倍换算相差 0.7 像素。选框填色为 RGB 122/170/255，勾线为 59/59/59。鼠标移入关闭按钮后图标由 207/211/214 变为 249/250/251，背景由 31/31/31 变为 49/49/49。
- 「展开其余会话」和「收起」行高 28 vp，左侧基础内距 34 vp，右侧 12 vp，圆角 8 vp。悬停时文字由三级色变为二级色，背景透明。用六条合成会话回放实际侧栏逻辑，显示条数为 5 → 6 → 5。原生按钮属性与打包 WebUI 的计算样式在两个主题、三种缩进和常态及悬停的 12 组离线对照中一致。平板当前分组未触发展开行。
- ArkTS 静态检查、tablet 与 default 调试构建、文件面板和工作台相关门禁通过。R41 更新两个行号后，原有 93 项诊断逐条一致。证据见 `dist/acceptance/r281-file-search-visual/` 中的 `tablet-checkbox-absolute.json`、`close-hover.json`、`offline-result.json` 与 `r41-compare.json`。

**R282 纯文本预览与新增规则图标**

- 纯文本换行和不换行视图使用原版 `pre.page` 的代码字号和代码字体，行高随字号加 8 vp。正文左右各 18 vp，上下各 8 vp。首次读取失败时，文件类型图标、说明与可用操作在可滚动区域居中。重试按钮补齐刷新图形、描边和悬停底色，沿用文件类型与错误码决定的重试或打开入口。
- 离线 Chromium 载入打包版样式，浅深主题下代码字号 10、11、16 分别得到行高 18、19、24。签名平板验收包为指定样本提供内存中的失败和成功响应，使用与普通包逐字一致的预览渲染代码。图标与说明、说明与重试按钮之间的间隔实测为 31、30 个设备像素。按钮高 61 像素，悬停底色由 RGB 21/21/23 变为 39/39/41。点击重试后显示三行合成文本，切换换行前后正文左距 34、上距 15、总高 108 个设备像素。该场景验证了界面状态切换，真实文件读取仍受设备路径权限约束。
- 新增排除规则的加号使用原版 16 vp 图标。恢复普通 tablet 调试包后，输入框左距面板 64 个设备像素，与原版换算值相差 0.6 像素。ArkTS 静态检查、tablet 和 default 调试构建及预览、配色和文件搜索门禁通过。R41 的 93 项既有诊断中 4 项随源码行号移动，诊断内容与对应按钮声明一致。
- 见 `dist/acceptance/r282-preview-visual/` 下的 `webui-static-reference.json`、`renderer-proof.json`、`tablet-preview-proof.json`、`plus-input-offset.json` 和 `r41-compare.json`。

**R284 文件列表和预览工具栏**

- 路径标签按原版使用 12 vp 常规字重。目录用三级文字色，文件名用主文字色。路径与首个工具的间隔为 16 vp。列表刷新改为搜索前的 28 vp 图标按钮，保留刷新动作、提示和键盘焦点。换行、刷新、搜索与目录开关在悬停时切换图标及底色，搜索与目录展开时保持选中底。
- 打包 WebUI 的浅深主题、长短路径和悬停共八组静态对照通过。合成长路径在平板窄窗实测尾部文件名可见，与首个工具相距 30 个设备像素。预览刷新按钮悬停前后，图标从 RGB 207/211/214 变为 249/250/251，背景从 21/21/23 变为 39/39/41。左侧溢出仍使用省略号，原版 28 px 静态渐隐待补。
- 普通 tablet 签名包实测刷新与搜索按钮均为 53 × 53 个设备像素，间隔 8 像素。搜索展开的图标和底色与原版对应。验收后已关闭搜索并收起右坞。ArkTS、tablet 与 default 调试构建及专项门禁通过。R41 对改为纯图标的刷新按钮登记高度与圆角，既有 93 项诊断内容一致。见 `dist/acceptance/r284-header/` 中的 `reference.json`、`tablet-preview-header-proof.json`、`tablet-ordinary-proof.json`、`search-paint.json` 和 `r41-compare.json`。

**R285 快捷键速查与 R288 长路径渐隐**

- 速查表的固定快捷键改为无底色的三级文字，可编辑行保留键帽，编辑图标移到键帽左侧。鼠标悬停和键盘聚焦都能显示当前行的编辑入口，纯触控模式常显。按打包原版调整标题、搜索框、清空按钮、设置入口与底栏。搜索结果从顶部排列，重置按钮保留原有禁用和键盘行为，图标与文案单独绘制以免系统重复压低透明度。
- 离线 Chromium 载入打包版样式，核对浅深两种主题及鼠标、触控两种输入模式。平板深色速查表实测 912 × 1140 个设备像素，可编辑行间距从 87 降到 80，编辑区域为 38 × 50。鼠标依次悬停前两行，只有当前行高亮，移出后恢复。搜索「字号」后固定项在列表顶部显示，清空后完整列表恢复。普通平板包中按 Tab 从搜索框聚焦首行编辑按钮。重置禁用态按背景与最亮像素估算透明度约 0.47，原版设定为 0.45。
- 预览长路径按当前文本宽度决定是否裁剪。空间充足时左对齐，溢出时保留右端，左侧 28 vp 使用透明度遮罩。平板同一合成长路径由宽窗切到窄窗，前四段文字透明度采样为 0.13、0.37、0.60、0.88，距左缘 53 个设备像素后恢复到 1，采样背景色差为 0。验收后恢复普通 tablet 签名包并关闭速查表。
- ArkTS 静态检查、tablet 与 default 调试构建、文件面板与快捷键专项门禁通过。R41 的 93 项既有诊断内容一致。见 `dist/acceptance/r285-shortcut-review/` 中的 `stock-checks.json`、`tablet-measurements.json`、`edit-focus.json`、`mask-proof.json`、`path-source-proof.json` 和 `r41-compare.json`。

**R287 会话正文的换行和链接范围**

- 多行段落中的普通换行按打包 WebUI 折叠为空格。行尾两个空格或未转义反斜杠仍换行。正文保留源换行用于流式重算，简单列表的续行保留项目符号。行内代码保留连续空格与制表符，两个链接之间的空白不响应链接点击。
- 项目布局夹具 865 条、独立补充 35 条、行内代码契约和 ArkTS 检查通过。离线 Chromium 使用打包版 Markdown 渲染器和样式对照 74 组样本，核对显示换行、链接目标及文字和代码内容。对照覆盖文本及链接分段，未验收原生字体栅格和整屏像素。
- tablet、default、phone 调试构建通过，签名 HAP 的设备类型依次为 tablet、2in1、phone。此次仅改正文解析和夹具，未重复装机。见 `dist/acceptance/r287-verify/` 下的 `revised-fixtures.log`、`combined.log`、`revised-browser.json` 和三份构建记录。

**R286、R289、R291 和 R292 插件管理页签**

- 插件管理页按原版显示「已安装」及实际注册的页签。按标题测量等分列宽，常规容器最小宽 240 vp，低于 372 vp 取消最小宽。选中项采用 12 vp 圆角及 0.5 vp 描边，轨道高 34 vp，悬停只切文字颜色。保留原生「运行中的插件」和「插件配置」二级入口。没有贡献页签时主页隐藏多余的单段条，二级页保留「已安装」返回入口。
- 第三方页签来自 `plugins.tab`，沿用原有控件卡片或页签的网页承载。无合适承载时只读一次目录并限时释放。按同一页头内完整标识和关联面板定位，不再按名称尾缀选页。控件复用时，当前槽位校验回调并上报插件清单代号，父级再核对宿主、会话和清单版本，独立读取另验一次性令牌。
- 离线浏览器对归档内的函数做了 94 项检查。隔离 Host 安装合成插件后，在浏览器用最终归档脚本替换目标模块，三页共 30 项通过，含六次独立计数点击。电脑端已移除该夹具并恢复测试服务原脚本，原有 35 个包及其启用状态保持不变。
- 平板通过「添加插件」导入同一份合成包 `@local/r289-tab-probe`。深色宽窗的四个按钮实测各 224 × 57 个设备像素，整条 903 × 65。悬停文字与选中项均为 `#F9FAFB`，其余为 `#CFD3D6`。三个贡献页 `r289-team-probe`、`r289:probe`、`probe` 分别只显示自身内容，计数都从 0 到 1。第一版停用后旧页签仍在，重新进入页面才清除。最终平板包在同一页将同一插件启用、停用，贡献页签依次为 0、3、0。启用后再次点短标识，只显示短尾面板。通过平板插件页移除夹具，按提示重启后未见残留页签。进入「运行中的插件」可见「已安装」，点按后返回列表且单段条收起。
- 对应的核心归档比对 21,977 项，只有插件桥接脚本内容变化。三端调试包的 HSP 都含同一核心。795 项工作流首跑 28 项失败，含 20 项既有失败和 8 项新增失败。更新探针计数、回放依赖与变异位置后，针对性重跑的 21 项全部通过，覆盖 8 项新增失败。R41 的 93 条既有诊断内容相同。未再次全量重跑。
- 证据见 `dist/acceptance/r289-verify/` 下的 `verified-core.json`、`full-host.json`、`hover-metrics.json`、`tablet-3-tabs.json` 和 `targeted-epoch-delta.json`，以及 `dist/acceptance/r292-verify/` 下的 `qa-activated.json`、`qa-short-target.json`、`qa-disabled-confirmed.json` 和 `qa-cleanup.json`。真机为深色宽窗，未核对所有插件和窄窗。未登录的 QA 环境返回已安装页时有时会出现「开始使用」，本轮关闭提示后继续，未进行登录或账号变更。

**R290 侧栏会话展开行的间距与焦点**

- 离线浏览器加载打包样式，确认末条会话与展开按钮之间无间隔，按钮的键盘焦点环宽 2 px、偏移 0。原生针对展开行抵消父列表的 2 vp 间距，外环与 8 vp 圆角对应，关闭系统按压底色并在行消失时清理悬停。其他按钮保留内缩焦点环。见 `dist/acceptance/r290-sidebar-proof/offline-dom-result.json`。本次平板夹具未出现展开行，间距与命中范围仍待真机复核。

**R293–R322 插件页窄窗、嵌入引导、设置与输入标签**

- 平板 QA 在 712 个设备像素宽的窗口中，插件页刷新、添加主按钮和下拉箭头原先各只露出 31 像素，改后各为 61 × 61。页面内容列不足 600 vp 时工具栏改用纯图标，保留名称、键盘操作、WebUI 入口与沉浸光感。标题与说明实测相距 8 个设备像素，添加方式弹层与按钮相距 7 个设备像素。没有贡献页签时，二级菜单并入标题栏，空行收起。已安装页专属动作在市场和第三方页签中收起。
- 从已移除插件的旧详情页返回列表，再将同一窗口由 2240 缩至 712 并恢复到 2240 个设备像素。修复前两次重建都回到旧详情，修复后都留在列表。面板仅在挂载时读取最近回报的位置，后续显式路由仍按新请求执行。完整可见的页签保持滚动位置，被裁切时只移动到可见范围。保留长标题横向滚动，未逐一验收极窄窗下的所有第三方标题。
- 插件管理嵌入页不再自动弹出预览说明和「开始使用」。复验返回列表及宽窄切换时均未再被遮挡。打包前后 21,977 个成员中，只有设置模型的客户端脚本变化。按字节核对只有预览注册条件和自动引导开关新增插件管理模式判断，显式登录入口和第三方模态代码保留，未进行真实登录。该修复只作用于 `plugin-manager-slot`，原有输入浮层的预览规则继续生效。
- 添加按钮的主段和下拉段各自缓存常态与悬停材质。平板实测浅色悬停由 `#0F1115` 切到 `#43454A`，深色由 `#F9FAFB` 切到 `#EBEEF2`，另一段保持常态。刷新按钮深色悬停底由 `#151517` 变为 `#272729`。已恢复 QA 应用的跟随系统外观和原窗口大小。
- 设置标题、导航文字改用原版主文字色，通用设置的四个开关使用外偏 2 vp 焦点环。文件、目录和会话引用按 14 vp 画图标，保留 1 vp 描边和两侧各 4 vp 内距，指令选中底改为原版浅深色与 8 vp 圆角。设置导航有平板明暗截图，开关焦点环和输入标签经离线检查及绘制回放，尚未逐项真机取样。引用标签的逐段悬停仍待补齐。
- 离线 Edge 以打包的 CSS 和按源码搭建的 DOM 复核插件页头 30 组状态，663 项断言通过。设置导航明暗色与中英文共 64 项通过。该基准验证静态样式，不代表全屏像素一致。见 `dist/acceptance/r296-plugin-stock-browser/results/summary.json` 与 `dist/acceptance/r301-nav-stock-browser/baseline.json`。
- 共享核心重打后 tablet、default、phone 调试包构建通过，HAP 类型依次为 tablet、2in1、phone。795 项全量首跑 23 项失败，其中新增 3 项均为控件自检定位失效，修复后 54 项专项复跑通过。最终按钮材质调整后另复验相关 14 项通过。未重复运行全量，保留 20 项既有失败。R41 的 93 条诊断与基线相同。真机结果与门禁记录见 `dist/acceptance/r293-verify/`、`dist/acceptance/r321-verify/qa-final-pixels.json` 和 `dist/acceptance/r321-verify/summary.json`。

**R323–R355、R358–R359 输入区悬停、设置焦点与插件页**

- 指令、文件、目录和会话引用分别响应鼠标悬停。按编辑器中实际绘制的标签范围命中，选中指令优先保留选中色。编辑、撤销或移除标签时更新引用表，不在每次移动鼠标时重读整个富文本。引文只在标记图标和关闭图标之间切换，保留蓝色文字。深色平板使用临时合成草稿验收，四种标签各自出现 `#34415B` 底色，悬停引文改变 204 个像素，没有给引文加底，移出后与原图逐像素一致。没有读写真实草稿或发送消息。正式工作台与夹具使用相同的编辑器和会话面板源码。浅深色原版样式离线验证 36 项通过。见 `dist/acceptance/r340-stock-compact/reference-stock.json` 和 `dist/acceptance/r350-verify/fixture-pixels.json`。
- 通用设置的开关焦点环沿胶囊外缘绘制。平板实测开启、关闭两种状态的外框均保持 83 × 53 个设备像素，顶部直线段从 71 缩短至 35。仅通过键盘移动焦点，未变更用户设置。安装弹窗同步输入框聚焦描边、引导和安装源的悬停文字色及图标色，给 7 个描边按钮补上边框自身的圆角。真机对照「安装源」与「填入示例」恢复圆角，位置和尺寸不变，其他 5 个按钮由变异测试覆盖。见 `dist/acceptance/r323-verify/switch-ring-measurements.json`、`dialog-guide-fill-window.png` 与 `dialog-guide-final-window.png`。
- 第三方页签在同窗口、同宿主的面板重建后按完整 ID 核对目录，再恢复选择和可见位置。主动切页、换宿主或目标消失时清除待恢复选择。该选择不写入磁盘，不承诺插件内部表单状态跨重建保留。平板用同一个未改包的测试插件，窗口宽度从 2240 缩至 609 个设备像素，末尾页签和对应正文保持选中。窄窗改选另一个带冒号的 ID，放宽后仍显示新页签的正文。已停用、移除本轮夹具并恢复窗口。见 `dist/acceptance/r323-verify/narrow-after-state.json`、`changed-narrow-state.json` 和 `restored-wide-state.json`。窄窗正文仍有约 48 CSS px 的额外顶距，单独跟进嵌入页面的祖先样式。
- 9 个 ArkTS 文件检查无错误，有警告。tablet 与 default 调试构建通过，签名 HAP 类型分别为 tablet 与 2in1。平板已覆盖安装无临时夹具页面的 tablet QA 包。两处旧断言随描边语义修正，按脚本和参数去重后 83 项专项检查及自检通过，另验插件路由对照 62/62。R41 的 13 个按钮只更新定位行号，93 条既有诊断无增减。记录见 `dist/acceptance/r323-ship/final-gates.json` 和 `dist/acceptance/r354-verify/`。本批仅改 entry，未重跑 phone 和全量回归，未做物理旋转、动效及 PC 发布 Profile 验收。

**R356–R357、R360–R366 插件管理正文留白及全量复核**

- 收窄原生插件管理内嵌页的边距规则。原版窄窗抽屉会为顶部操作预留 48 CSS px，页面正文底部另留 48 CSS px。原生外框已经留出间距，WebView 又按目标本身高度显示，导致内容被下推和裁切。现在只在 `plugin-manager-slot` 模式、当前目标的祖先链上清除主面板顶距和插件管理页直接子级正文的上下内距。保留第三方内容、普通 WebUI、横向缩进及原生页签到正文的 32 vp 间距。使用打包样式的离线浏览器检查 16/16，通过未标记节点、同名后代及普通 WebUI 等反例。见 `dist/acceptance/r363-narrow-selector/probe-results.json`。
- 平板 tablet QA 核对了应用实际加载的客户端脚本和原包夹具四个文件的哈希。窗口宽 2240 → 609 → 2240 个设备像素，末尾页签始终选中。滚动区顶部到同一正文标记的距离，窄窗从 164 降至 72 个设备像素，宽窗保持 72。窄窗底部按钮已完整上屏，点击后计数从 0 到 1。已停用并移除临时插件，恢复窗口。见 `dist/acceptance/r356-verify/tablet-spacing-verified.json`、`wide-verified-window.png`、`narrow-verified-window.png`。
- [x] **普通平板缩放导致第三方页签状态重置，已在 R367–R387 复验修复。** R356 在窄窗点击后再放宽，插件内部计数从 1 重置为 0。下文记录相同原包在原版与修复后的平板窗口往返结果。其他插件的任意表单状态仍需分别验收。
- 共享核心 21,977 个成员逐项比较，只有 `dshm-native-plugin-surface/lib/client.js` 改变。单容器及 58 项资源同步通过，tablet、default、phone 调试包构建和验包通过。795 项全量回放首跑 24 项失败，新增 4 项来自两组测试及其自检。补齐会话面板销毁回放中的编辑器清理桩，按完整函数体核验第三方包筛选和缓存失效。相关 7 项复跑通过，含这 4 项，保留基线 20 项失败。未再次全量运行。见 `dist/acceptance/r364-replay/candidate-gate-delta.json` 及 `dist/acceptance/r356-ship/gate-review.json`。动效、物理旋转及 PC 发布 Profile 继续暂缓。

**R367–R387 平板工作台正文、菜单、右坞与插件控件**

- [x] **普通平板切换宽窄布局时保留同一第三方页签的局部状态。** 同一份三页签原包夹具，在离线 Edge 中装入打包的 React、AppFrame、SlotRegistry 和 PluginManagerPage。视口 1177 → 320 → 1177 CSS px 时，原版计数和目标 DOM 节点保持不变，继续点击从 2 到 3。该回放使用离线服务桩，未启动完整 Host。见 `dist/acceptance/r367-web-lifecycle/evidence.json`。
- 原生端原先跨越 1024 vp 会在两棵独立布局之间切换。普通平板现在让正文始终留在同一官方抽屉容器的内容区，仅切换侧栏所在位置。宽窗仍为常驻侧栏和拖动手柄，PC 沿用原布局。未新增隐藏 WebView，也不读写第三方组件私有状态。tablet QA 同一夹具窗口 2240 → 609 → 2240 个设备像素，计数均为 2，窄窗打开抽屉后点击遮罩收起，放宽后点击计数变为 3。正文标记离滚动区顶部始终为 72 个设备像素。已停用并移除临时插件、恢复原窗口。见 `dist/acceptance/r367-ship/viewport.json` 和 `dist/acceptance/r367-verify/` 的 `wide-window.png`、`narrow-window.png`、`restored-window.png`。不涵盖换宿主、切换目标或重启后的状态恢复。
- 菜单行首图标、尾部勾选和箭头按主题取色，危险项和第三方自带图像保留各自路径。右坞浏览器、插件单色图标与标题共用激活或静止文字色，指南图标采用三级文字色，新增按钮在悬停时切到主文字色。原版加号菜单分区标题在浏览器实测为 30 CSS px（23 内容高度加上下 5 和 2 的内距），保留一级菜单高度，引用页同类标题同步。引用路径的上级悬停时显示主文字色与交互底，钻取提示与箭头相距 3 vp。原版关键状态见 `dist/acceptance/r376-plus-stock/webui-hover-focus.json` 与 `dist/acceptance/r383-menu-geometry/evidence/browser-verify.json`。
- 设置字体输入框复用已有焦点状态绘制业务色描边。插件列表、详情和组件开关沿用胶囊轮廓与外扩焦点环，详情操作按钮补齐内距和描边圆角。确认框关闭按钮使用明确的悬停底，次要按钮保持圆角。平板实测卸载悬停和取消按钮见 `dist/acceptance/r367-verify/detail-window.png` 与 `remove-window.png`。通用设置原版浅深色离线样式检查 54 项通过。未逐屏逐态实测右坞、设置与所有菜单，不能据此判定全局像素一致。
- 11 个 ArkTS 文件检查无错误，有警告。tablet、default 调试包构建与签名包结构核对通过。98 项专项检查及自检通过，见 `dist/acceptance/r367-verify/grouped-gates.json`。另验 R41 主检和自检仍失败，9 个按钮随源文件移动更新行号，另根据历史版本找回 1 个重试按钮，原有诊断从 93 条减少至 91 条，无新增。未重跑全量回归和 phone 构建。物理旋转、动效与 PC 发布 Profile 继续暂缓。

**R388–R415 会话菜单、插件菜单与消息控件**

- 在 Edge 中运行打包的原版 Menu， 54/54 通过，修正坐标及样式后的添加菜单夹具 45/45 通过。侧栏会话多级菜单补上键盘底色与尾部快捷键颜色，键盘焦点用底色表示。原版允许鼠标悬停和键盘焦点同时高亮不同行。本轮未在真机上复测侧栏深层菜单。
- 平板 QA 用鼠标打开插件添加菜单，第一项获得焦点但没有高亮。保持鼠标在第一项，按 ↓ 到第二项，再按 ↓ 回第一项，↑ 回第二项，Esc 回到触发按钮。两行同时高亮时底色均为 `#2B2B2C`，截图未检出蓝框。二级菜单「运行中的插件」勾在文字右侧。只验证两条可见操作，第三方混排未实机验证。
- 合成 QA 临时页复用实际会话组件，断开发送与上传，带一项合成附件。加号弹层距输入卡 8 个设备像素。「文件 file」与「模型 model」均显示图标，指令标签不带斜杠，鼠标与方向键切换始终单项选中。
- 原版用真实打包 React PopupSelectView 实测模型与权限，搜索框 26 CSS px、空态 30，原生对齐。平板只验模型，搜索框 50 个设备像素、空态 56 个设备像素，输入 `388` 后按 ↓ 仍保留搜索焦点。已恢复普通 QA 工作台。另改会话头、附件重试与翻页、消息操作及重命名与移除弹窗，未逐项真机实测。tablet 与 default 调试构建验包通过，86 项专项检查通过。
- R41 主检与自检仍失败，8 处仅迁移行号，原 91 条无增减。未重跑全量和 phone，跳过动效、物理旋转与 PC 发布 Profile。证据为 `dist/acceptance/r388-verify/fixture/acceptance.json`、`dist/acceptance/r411-verify/add-menu-contrast.json`、`dist/acceptance/r414-add-geometry/result.json` 与 `dist/acceptance/r402-popup-real/evidence.json`。

**R418–R430 模型错误提示、用量浮层与混合菜单**

- 在 Edge 离线模型场景下，真实打包的 PopupSelectView 依次经历失败、重试、加载、成功。原生模型和权限错误单行高 31 vp，重试按钮高 21 vp，说明行高 15 vp，保留其他视图的样式。
- 用量浮层标题间距 16 vp，图标 14 vp。推理计数使用次要色，并随最新数据更新。插件添加菜单补接常规键盘事件，覆盖未经过输入法预处理的按键。
- tablet/default 调试构建、验包和 24 项专项检查通过。R41 重试按钮改为专门检查，6 个负例通过。基线 91 条旧诊断仍失败，无新增。本轮未做真机验收、phone 构建或全量回归，跳过动效、物理旋转和 PC 发布 Profile。
- 独立发现真实打包 Menu 与合成第三方混排时，隐藏原版按钮会干扰键盘环绕，且首次挂载自动聚焦落空。r423+r428 仅是离线候选、未合入，待核验 ArkWeb 是否会抢原生首焦。证据见 `dist/acceptance/r420-real-failure/evidence.json` 和 `dist/acceptance/r428-early/r428-result.json`。

**R431–R452 插件添加菜单混合焦点**

- 打包时给隔离的插件添加菜单补上焦点处理，方向键跳过隐藏的官方行。首帧没有布局时最多重试 12 帧，文档失焦、菜单卸载或用户另选时停止。
- 原生在边界交接键盘，去掉菜单内重复边距并测真实高度。平板 QA 复用同一合成插件，安装前核对了四个文件的哈希。普通按钮可见高度由 14 增至 41 个设备像素，文字已完整显示。
- 方向键走原生安装→创建→插件 MenuItemButton→插件普通按钮，↓回插件第一项，↑回插件末项，Esc 回原生触发按钮。第三方两行互相环绕，与 WebUI 原生和插件四项连续环绕仍不同。已停用并移除测试插件，QA 导入目录保留样本文件，未验证真实第三方长列表。
- 三产品调试构建验包通过。最新一次全量回放 795 项，其中 23 项失败，新增 3 项修正夹具和断言后 3 项均过，未再跑全量，20 项基线仍在。未做物理旋转、动效和 PC 发布 Profile。证据在 `dist/acceptance/r449-verify/` 和 `dist/acceptance/r434-browser/`。

**R453–R462 插件添加菜单跨区键盘循环**

- 在平板 tablet QA 中，核对同一合成插件的四个文件哈希后，原生安装、创建、Web 菜单项和普通按钮四项完成正向和反向环绕，Home 落到首项，End 落到末项，Web 行按 Esc 回到触发按钮，之后已停用并移除该测试插件。回到原生后截图仅原生行高亮，无障碍树仍报告上次网页按钮 focused，实际读屏待验。通过已有 ArkWeb 通道交接，按文档生命周期校验，过滤隐藏、禁用、嵌套和编辑控件。
- tablet/default 调试构建的验包通过，2 个 ArkTS 文件无错误但有警告，11 项专项含复验通过，R41 基线 91 条剔除行号后无增减。
- 未复跑全量与 phone，动效、物理旋转和 PC 发布 Profile 继续暂缓。证据在 `dist/acceptance/r453-verify/` 下的 `home-window.png`、`reverse-window.png`、`boundary-*.json`。本轮只验证上述合成插件。

**R463–R472 混合菜单焦点清理**

- 本次清理范围限于插件添加菜单。文档真正失去焦点后，先核对本次交接记录和原网页按钮，再执行释放，避免误清用户后来选择的控件。
- 平板 QA 中，同一合成插件的四个文件哈希匹配。四个原生与网页混合项经正反循环以及 Home、End 操作后，仅一个菜单项保持焦点，按 Esc 后回到触发按钮。上一轮有四步同时报告两个菜单项持焦，本轮这四步均只报告一项。测试插件已移除，实际读屏播报尚未验证。
- tablet 与 default 调试验包通过，9 项专项测试含复验也已通过，未重跑全量测试和 phone 构建。记录路径为 `dist/acceptance/r463-verify/compare-focus.json` 和 `dist/acceptance/r471-inner/`。

**R473–R491 插件页二级菜单与市场控件**

- 原版通用 WebUI Menu 在离线浏览器通过 49 项基准检查，面板为 144 × 76 CSS px。DSHM 独有的二级菜单按该基准调整后，平板 QA 每行从 91 降至 65 个设备像素，面板为 274 × 143 个设备像素。尾勾保留，指针与键盘可同时高亮不同行，均无蓝环，↑↓ 循环正常。
- 市场筛选、排序尾勾、分隔和搜索图标 14vp 仅完成离线核对。
- Esc 关闭后的回焦问题尚未解决，系统只报告 ContainerModalStack focused，触发按钮无焦点。tablet/default 验包构建通过，33 项专项通过，R41 既有 91 条无增减，未做全量与 phone，跳过动效物理旋转和 PC 发布 Profile。证据为 `dist/acceptance/r491-verify/` 下的 `selected-window.png`、`mixed-window.png`、`closed-add.json`。

**R492–R498 插件页二级菜单回焦**

- 改用与旁边按钮一致的居中 Stack 和 Button 默认焦点策略，busy 禁用保留，系统关闭弹层后下一帧回焦替代多次定时重试。
- 平板 QA 从 Web 入口按 Tab 到 … 后 Enter 打开，Home End 和上下键循环，Esc 后系统焦点树与无障碍树均确认 `desktopPluginPageMenu` 持焦。Esc 后直接按 Enter 首次未能展开，重复验证成功，再次关闭仍能回焦。
- tablet、default 调试构建与验包通过，33 项专项检查及自检通过，R41 原有 91 条诊断无增减，未跑 phone 和全量。证据在 `dist/acceptance/r497-verify/`，见 `trigger-focus.txt`、`tab-result.txt` 和 `reopen-state.json`。

**R499–R509 二级菜单重开与设置控件**

- 平板在菜单第二项按 Esc 后直接按 Enter，菜单首次不能重开。改为触发按钮显式处理键盘并过滤重复点击。复验时连续两次执行 Esc→Enter 均回到首项，最后关闭菜单，把焦点交回触发器。
- 市场筛选排序使用独立的键盘状态，主题卡外沿设有焦点环，插件设置含空态和说明，快捷键录制器含错误描边和清除图标，以上仅离线核验。
- tablet 和 default 调试构建、验包与 34 项专项通过，R41 对照基线的 91 条诊断无增减。未重跑全量或 phone 构建，未验证实际读屏、动效、物理旋转和 PC 发布 Profile。证据为 `dist/acceptance/r499-verify/reopen-baseline.json` 与 `reopen-after.json`。

**R510–R521 设置导航、主题与快捷键**

- 离线 Edge 真实 React 明暗各 13 项样式检查通过，tablet 与 default 构建验包通过，35 项专项通过，另 R41 基线 91 条无变化。证据见 `dist/acceptance/r510-verify/` 及 `dist/acceptance/r513-benchmark/baseline.json`。
- 平板 QA 实际主题未改，跟随系统仍选中，已取样「浅色」卡片的悬停底色与 Tab 焦点外环。录制器 183×49 设备像素，触摸编辑下常态与悬停截图哈希一致，无障碍树可读到录制说明，Esc 可取消，未录入组合键。
- 未实测录制器的键盘焦点环或读屏播报。窄窗标题与导航、字体框主题色已对齐，但未穷尽状态。未复跑 phone 与全量，暂缓动效、物理旋转与 PC 发布 Profile。

**R522–R531 录制器回焦和模型设置**

- 真实打包的 WebUI 有 34 项离线检查通过，取消录制后焦点回到对话框，不显示焦点环。
- 原生改用不绘制焦点环的标题文本 承接焦点。平板 QA 测试中，按 Tab 焦点落到编辑，按 Enter 进入录制，实测为外置蓝环。按 Esc 仍留在弹窗内。此前焦点误落到下一行的「新会话」，现在焦点回到标题，按 Tab 进入关闭按钮。未保存快捷键，未验证实际读屏播报与重置流程。
- 插件配置字段焦点边框、模型列表分组和禁用、模型设置提示色及按钮悬停仅离线核对。tablet/default 调试构建与 24 项专项通过，R41 基线 91 条无增减，未重跑 phone 和全量。继续跳过物理旋转、动效和 PC 发布 Profile。证据见 `dist/acceptance/r529-verify/recorder-focus-window.png` 与 `dist/acceptance/r530-verify/after-focus.txt`。

**R532–R542 模型选择与插件设置**

- 窄窗下模型按钮为 44 × 28 vp，图标和箭头保留，可用宽度不足 44 vp就折行，进度和箭头等宽。平板合成测试的窗口宽度为 2240 → 609 → 2240 个设备像素，窄窗实测 84 × 53，距语音按钮 15 像素，悬停正常，放宽后长名恢复，已恢复普通工作台。
- 模型页和插件配置已同步提示、编辑路由文字、开关和重试按钮。普通 QA 只核验进入模型页，没有改配置，写回与异常态尚未在真机实测。
- Edge 用真实打包的 ModelsSection 和合成数据离线回放。tablet/default 构建验包通过，49 项专项通过，R41 仍有 91 条既有诊断且无新增，全量和 phone 未复跑。证据在 `dist/acceptance/r532-verify/` 与 `dist/acceptance/r536-proof/`。

**R543–R570 输入区插件布局、启停与窄窗**

- 原生输入栏隐藏或重新加载时会清空两侧占位，窗口移动时重新计算锚点，当内部宽度≤560vp 时使用紧凑布局，并保证模型最小宽度为 44vp。
- 离线原包 dsh-continue-button 与 dsh-editable-send 1.0.0 在同一屏幕中完成验证，覆盖编辑、禁用后重新启用和焦点，按钮间距从 2px 变为 14px 且包含 2px 外边距，最后一项到模型的间距统一为 12px。
- 平板隔离夹具通过最小桥接显示两个原包按钮和悬停提示，窗口宽度从 2240 缩至 609 再恢复到 2240 设备像素，最后一项到模型的间距均为 23 设备像素且无重叠，已恢复普通 QA 包。
- 三个产品 QA 构建通过，核心压缩包仅会话 client.js 有变化，795 项首次运行有 34 项失败，新增 14 项全部在 20 项定向复跑中通过，基线 20 项仍保留且未重跑全量。证据位于 `dist/acceptance/r557-candidate` 与 `dist/acceptance/r543-verify`。
- [ ] 待验收完整宿主中的原包启停和发送、左侧多插件间距、深色模式对比度。

**R571–R585 会话与侧栏静态对齐**

1. 会话加号过滤搜索合并组头，空查询保留分区。模型弹层调整徽标、错误提示、搜索框和勾选预留。插件管理添加说明允许长词折行。
2. 侧栏标题右距 12vp，时间用三级文字色，置顶图标容器 16×20vp，操作间距 12vp，点击区 24×24vp。左侧多插件缺少 `.modes` 时读取 `.tools` 的实际间距。离线 Edge 外宽 576px 和 576.5px 分别对应 8px 和 12px 间距，12 项通过。右侧两个原包的深色前景、描边与悬停色离线一致。
3. `r579-verify` 三产品构建通过，核心仅会话 `client.js` 变化。模型行高改用等值常量后，`r582-verify` 再次验证 tablet 和 default 构建及包结构。
4. 全量 795 项初跑有 24 项失败，其中 20 项为基线。新增 4 项定向复验通过，另补强模型触发按钮两处行高的反例，未再次跑全量。
5. 平板 QA 在 `r579-verify` 上确认插件管理添加菜单两行显示无重叠。实际长词、模型弹层、会话行及完整宿主中的双原包启停仍待验收。`r580-host` 仅脚本自检。离线证据见 `dist/acceptance/r579-left` 和 `dist/acceptance/r572-dark`。

**R586–R595 工作区、搜索与插件启停**

- 侧栏工作区图标槽扩大点击区。模型弹层使用语义文字色与禁用色。搜索行圆角 13vp 并调整状态点间距。插件发现卡片标题省略、作者折行。
- `r586-verify` 的 QA 平板上，折叠按钮宽度从 30 增至 48 设备像素，标题按钮左缘从 631 移至 632。恢复后控件树摘要一致。未找到历史合成会话。模型及会话行未验。
- `r593-verify` 的最终 tablet/default QA 构建和定向门禁通过。搜索与发现卡片未真机验证。
- `r595-toggle` 在本机隔离的真实宿主中安装了合成第三方夹具。禁用与启用均返回 `applied`，`listBundles` 的启用状态与 `thirdPartyClientIds` 中的成员关系同步从真变为假再恢复为真。Edge 调试端口超时。DOM 和第三方原包上屏仍待验收。

证据均在 dist/acceptance/ 下。

**R596–R606 侧栏菜单、消息控件与插件页签**

- 侧栏原生菜单与第三方菜单行的页脚起始处改用一条通栏分隔线，内联返回行下方不再重复绘制首项分隔线，宽窗侧开仍保留自身分隔线，返回图标采用主文字色。聊天历史按钮的悬停实色与文字行高、空消息复制按钮的禁用透明度已调整。tablet/default QA 构建与定向检查通过。
- `r605-dom` 在独立临时目录运行真实宿主与 WebUI，合成插件的三个页签逐个内容命中且无串页，停用后消失、重新启用后恢复。平板第三方原包仍待验收。
- `r597-qa/verify601` 平板合成夹具已实测会话行及搜索结果，发现模型当前值、箭头和选中勾被裁切，修复仍待同机验收。证据均位于 `dist/acceptance` 下。

**R608–R619 消息历史与双原包验收**

- 欢迎页 Agent 预设图标从 14vp 调整到 16vp，调整继承历史分隔条、压缩摘要的行距与悬停色，问答时间和复制按钮复用已有组件。
- 5 个 ArkTS 文件检查、tablet 与 default QA 构建及定向复验均通过，但尚未真机验收。
- `r608-original` 在隔离的真实宿主中验证了 `dsh-continue-button` 和 `dsh-editable-send` 的 1.0.0 版本，原包安装哈希匹配，管理页与 `manifest`、`listBundles` 五阶段同步，启用数 2→1→0→1→2。`r616-verify` 仅在临时测试宿主中关闭文件范围检查，输入栏两控件五阶段同步，未发消息，未修改产品配置。
- `r618-scope` 及 `r619-home` 使用默认保护时，Windows 宿主拒绝 `session/create`，即使合成工作区位于隔离的 `DSHM_HOME` 内。默认保护下的输入栏与真机原包仍待验证。证据位于 `dist/acceptance`。

**R620–R625 排队消息、附件、审批和待办**

- 排队消息调整图标、缩略图及编辑框尺寸和聚焦描边。草稿缩略图与移除按钮改用外沿焦点环，取消缩略图系统悬停高亮。
- 审批标题和标签支持换行，禁用应答按钮不透明度为 0.4，待办列表调整图标、文字颜色及无材质时的底色，保留沉浸效果。
- 已完成 4 个 ArkTS 文件检查，22 项定向检查通过，另复验 5 个门禁及对应反例自检，tablet/default QA 构建及包类型均通过。
- [ ] 四个组件仍待真机验收。默认保护未改，普通 Windows 路径不属于鸿蒙授权目录，原包输入栏默认保护仍待验证。验证证据位于 `dist/acceptance/r621-verify`、`dist/acceptance/r621-ship`、`dist/acceptance/r620-env`。

**R626–R648 文件浏览、会话页签与插件提示**

- 文件树行色、提示行缩进、预览工具栏取色与只读提示已调整，深层目录缩进上限保留。
- 调整会话视图页签下划线和面包屑的悬停背景，切换会话时会关闭更多菜单。
- 插件设置表单说明改为内联，重置钮状态已调整，兼容镜像的无卡片样式纯文字 notice 保留类型、正文和描述，error 保留重试和打开原版，ds-harness-remote 完整配置仍走原版。
- 核心 21977 条目仅兼容层 client.js 和 compat-ui.js 变化，tablet、default、phone QA 构建及包类型通过。795 项初跑有 28 项失败，其中 20 项属于既有基线。修正过时断言后，覆盖全部 8 项新增失败的 10 项定向复验通过。未再次跑全量，也未真机验证。证据位于 `dist/acceptance/r642-verify`。

**R649–R664 消息操作、会话大纲与设置页**

1. **消息操作** 代码块工具栏按原版截取首个语言词并转为小写，不支持时显示通用标签，工具间距已修正。回复行动卡排在操作行前，第三方入口在分支按钮前，并保留末尾披露。
2. **会话大纲** 焦点与悬停状态相互独立，历史加载时刷新标记。
3. **设置页** 模型供应商名称支持换行，缺少凭证时显示文字提示，字体框经离线 Edge 实测为 258×34 CSS 像素。补充第三方菜单图标列、长标题及勾选列门禁。
4. **构建与验证** tablet/default QA 构建、8 个 ArkTS 文件检查及相关定向检查通过，AI 披露已从已审包重放补丁并逐字节验证。R41 按钮检查与自检的既有失败保留，改动前后 145 项完全一致，未进行真机验证。证据见 `dist/acceptance/` 下的 `r649-verify`、`r656-font`、`r660-disclosure`、`r664-identity` 和 `r664-ship`。

**R665–R681 按钮尺寸与设置控件**

- 团队指令行从 32vp 调整到 24vp，工作簿的系统打开按钮补齐 36vp 高度和 14 号字。
- Web 搜索指南、计费下拉框、重置按钮、链接打开选择器、性能用量选择器按各自的原版样式调整了尺寸、悬停态与底色，沉浸材质保留。
- R41 原有 145 项失败已归零，逐项核对身份、旧重复记录、尺寸与行号，涉及 251 条台账与 173 条残留。6 个特殊结构按钮另设严格检查，无新增豁免。模型选择器的 7 个控件按身份定位，本地待验与已提交版本的主测和 62 项自检均通过。
- tablet/default QA 构建和定向检查通过，未跑全量，未做真机验收，模型弹层宽度修复仍待同机复验。证据见 `dist/acceptance` 下的 `r665-verify`、`r675-ship`、`r676-stable`、`r677-audit`。

**R682–R705 命令菜单、插件安装与兼容视图**

- 输入栏加号菜单按命令名分组，并保留内置图标，支持文件、目录、会话的引用图标，第三方命令没有可识别图标时改用通用插件标记，未还原自定义 React 图标。
- 权限菜单采用 4 枚细描边图标，键盘焦点用底色标识。工作区选择器底部分隔线延伸至内容边缘，紧凑设置导航居中，待办和队列两侧各再收 8vp。
- 插件安装说明支持长文本换行，版本和结果提示放在可滚动内容区。兼容层在没有 list-item 时跳过两次旧树扫描，保留 JSON 字符串校验和大小上限。
- tablet 与 default QA 构建、定向检查均已通过，包内都含 4 枚 SVG，还需要在真机上验证。证据见 `dist/acceptance/r682-verify` 和 `dist/acceptance/r705-ship`。

**R706–R749 模型弹层与第三方命令图标**

- 模型宽度修复 `ce8c3ee4` 经平板实测，根菜单当前值、箭头、搜索框与选中勾恢复，未验证弹层打开时调整分屏宽度。
- 输入框加号与独立命令浮层支持第三方 React SVG，仅作用于候选行、内置优先、保留固定色及主题色、禁用态可刷新。复用官方 `ICON_SYMBOLS` 与 SVG 净化，不查主文档图形。每次打开限 24 个不同组件、单图 12KiB、每次图标合计 64KiB。离线 Edge 验证了 117 枚常规图标，其中 115 枚通过，两种遮罩图标保留安全回退。
- 真实 React 合成图标接入 QA 平板原生命令面板，file/goal/plan 标签和图标、双色、失败回退、动态禁用不透明度从 0.157 修正到约 0.4。禁用时点击无效，重新启用后可选，随后恢复普通 QA。真实第三方原包在平板上的端到端验证仍待完成。
- tablet、default、phone 的 QA 构建通过。核心包 21,977 个条目中只有 `dshm-native-plugin-surface/lib/client.js` 变化。
- 全量 795 项初跑有 23 项失败。旧基线解决 5 项，剩 15 项。新增 8 项更新旧检查后均通过定向复验，未再次跑全量。证据见 `dist/acceptance` 下的 `r706-verify`、`r733-symbols`、`r740-composite` 和 `r749-qa`。

**R750–R774 双原包真机启停与连续安装**

- 平板临时 QA 使用设备端真实 Host 和默认文件保护，使用独立目录并新建空白会话。测试入口预填私有路径，检查、安装和启用均走产品 UI。
- 两份原包 `dsh-continue-button@1.0.0` 和 `dsh-editable-send@1.0.0` 均未修改。逐个停用和启用时，输入栏可见的插件按钮数依次为 2→1→0→1→2，右侧占位宽度依次为 260→120→0→120→260 设备像素。显示按钮时，到模型选择器的间距保持 23 设备像素。首尾输入栏截图哈希一致，未发送消息。
- 修复安装完成后重开向导仍显示上一包结果的问题。保留进行中任务的恢复能力，避免旧启用请求影响新任务。用第三个合成包 `@local/r289-tab-probe` 同进程复验，重开向导回到空白输入页，三个页签各自显示对应内容。
- 去掉按钮禁用时重复叠加的灰化效果，模型弹层在打开期间监听窗口，拖动关闭后于 609px 窄窗重开弹层为 562px。尚未证明保持展开时实时变化。普通 QA 包及原窗口已恢复，临时目录保留。tablet/default QA 构建及 28 项定向复验通过，未重跑全量。证据见 `dist/acceptance/` 下的 `r758-root/test763`、`r758-root/test772`、`r753-verify` 和 `r774-ship`。
