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

当前目标保持暂停。恢复后按下表推进。同一批先做离线复现和回归，再在单个 QA 构建上集中完成相关真机项。优先处理有明确复现、会中断交互的差异，其次处理画面差异和验收缺口；需要专用环境的两处回退并行准备前置条件。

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

- [ ] 为每屏建立同主题、同尺寸、同系统缩放、同数据、同输入模态的 ArkUI / WebUI 成对截图，记录布局边界、文字、色值、描边、圆角、状态和交互结果。先验普通态，再验 hover、pressed、focused、selected、disabled、loading、empty、error 及窄窗。
- [ ] 对可自由缩放的窗口实测常宽、窄窗、分屏、浮窗和恢复。R193 的 256–768 宽度对照已覆盖 Chromium 与原生计算；系统窗口 resize 的全链路仍待测量。
- [ ] 逐个真实原包验收安装/启停/升级/卸载、同槽并存、读写回执、撤销/切会话/跨窗、重启。将源码接线、合成测试、真实 Chromium、ArkWeb 真机与像素级证据分别登记。
- [ ] 验证所有屏幕组合的沉浸材质、原生布局与受控 WebView 的叠加边界、遮挡和响应区域。
- [ ] 量化冷启动、首次挂载、滚动和切会话的帧率、CPU、内存和 WebView 保活。现有扫描、重复报告、缓存/订阅和打包结果只能证明相应指标；全域清理和性能预算尚待实测。
- [ ] 保留此次回归记录。R194 全量回放 762 项，修正按钮行号台账后两条定向复验通过，剩余 18 项与 R181 基线退出码一致。后续需独立清理这些基线失败。
- [ ] **跳过**：物理横竖屏旋转、PC 发布 Profile。tablet／2in1／phone 调试构建及 tablet QA 冒烟证据不能替代这两项或三端实机的全量像素验收。

**§三矩阵逐项核对（2026-12-22，未勾选即未满足）：**

| 勾选项 | 结论 | 依据 / 缺口 |
| --- | --- | --- |
| 1 成对截图（同主题/尺寸/缩放/数据/模态） | 部分，不勾 | R208 补拍 30 张真机源帧，22 对 = 7 ok（全部 partial-diff，share 0.02–0.08、mean 2.91–6.05）+ 15 blocked，17 帧 nativeOnly。真实条目差异：G1 调色板分组/条目不同；G2 指南入口不同；G3 插件管理三组+实验性关闭 vs fixture 合成三态/失败条/审批条，原生无 stock 通用设置模态；G4 会话菜单 8 项 vs fixture 消息菜单。hover/pressed/focused/selected/disabled/skeleton、窄窗/宽视口、钻取/文档预览/动画帧及 C 类后端态未采；§三第 1 项仍不勾。报告 `dist/subagents/r208-p12-report.md`、`dist/acceptance/20261222-r208-p12/` |
| 2 可缩放窗口实测（常宽/窄窗/分屏/浮窗/恢复） | 部分，不勾 | R193 256–768 计算/夹具与 `check-window-mode` 过；真机系统窗口 resize 全链路未测。 |
| 3 逐个真实原包全生命周期 | 部分，不勾 | 前次 56 门 46 绿/10 红；本轮 R1–R10 主跑与自检均退出 0；本地闭环 56 门 47 通过/9 既有失败，隔离 Host/7 样本注入/严格安装探针通过；R204/probe2 探针卸载重启正例。**R206 真机单包闭环**：本地原包 `dsh-context` 0.95.0→0.95.1 经 `dshm-installer` 安装落位、Host `listBundles` 注册、ArkWeb 原生面板「上下文洞察」渲染、Host 统计读回、RPC 启停（禁用后入口消失、恢复后重现）、升级重装、`removeBundle` 卸载及每步 QA 冷启/窗口恢复均留证。仍不勾：action-cards 的 UI confirm `not-bundle` 根因已定位为**包名与核心内置 client 行冲突**（`resolveBundleDir` 优先读 installAnchor 核心包，核心 rc.4 该包无 `dsh.bundle`；RPC 直装核心同名包必报 not-bundle）；`dsh-context` 与 `@dr-co/dsh-assistants` 经同一 `installBundle` RPC 均成功且双包并存启用（`p2-18-multi-plugin.png`）。真实模型消息动作/非零 Token/事务失败回滚未做。`dist/acceptance/20261222-p2-lifecycle/`、`dist/subagents/r206-p2-lifecycle-report.md`、`p2-redfix-report.md`、`p2-local-loop-report.md` |
| 4 沉浸材质/叠加/遮挡/响应区域 | 部分，不勾 | `check-settings-immersive-r42`/`check-plugin-surface-visuals` 过；`check-immersive-material` 本轮补 `dialogMaterial()` 后主跑/自检 0；真机遮挡/命中/材质逐屏未验。 |
| 5 冷启/首挂/滚动/切会话帧率·CPU·内存·保活 | 部分，不勾 | **R206 CPU 真机达标（干净隔离 Host 基线）**：定位并关闭 DEBUG 默认常驻帧采样器后，`steady CPU 1.8%`（阈值 8%）、长历史 `scroll 峰值 24.3%`（阈值 25%）；外部 Host PC CPU 0.6%，合计 2.4%；旧基线 steady 29.1%/scroll 60.3%（本轮修复前同态 28%/33.4%）。证据 `dist/acceptance/20261222-r206/perf-p3-clean/`、`perf-p3-ext/`、`dist/subagents/r206-p3-final-report.md`。仍不勾：首帧 `marker-not-found` 未直接测、RSS/切会话/保活预算未重测，旧本地 Host profile（含历史诊断会话/插件）schedule 页稳态 11.4% 仍需干净 profile 复验。 |
| 6 保留回归记录 | 部分，不勾 | 既有 R194 762 项记录留档；本轮 56+23 离线门禁落盘 `p2-evidence*.json`；14 红/环境阻塞未清，未重跑全量。 |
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
- **构建/清单**：本轮零产品源码改动，沿用 R228 tablet/phone 构建与 QA 安装（`4111bedc`）；文档门禁/`git diff --check` 通过。§三 1–6 仍均未勾：1=ok21/672（light/toast/tooltip/guide/drill 仍缺）；2=窄窗 320vp/分屏 815vp 已实测侧栏 56/无自绘顶栏/换行，但官方抽屉浮层仍 PARTIAL、全链路恢复与 256–768 对照未齐；3=S5 两轮端侧闭环与二次重建清场 PASS，但附件/引用 chip 端侧注入回收未核验、发布形态可信根未开放；4=材质/遮挡未验；5=滚动 8.9% 与干净 profile 1.2% 达标，但外部长历史稳态 A 14.6% 仍 >8%（隐藏常驻仅 ≈20%/17% 非主因）且切会话 render RSS 未完全回收；6=r41 与 9 条夹具/锚点门禁已转绿，剩 ai-disclosure 3 调用 + node-output-bounds 自检环境 + R231 所示 env 项未清。均无完整勾选证据。
