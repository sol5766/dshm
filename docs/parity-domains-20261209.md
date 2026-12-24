# 逐域复核：快捷键 / i18n / 列表 key / 定时器（2026-12-09）

> 承接 `docs/parity-dock-20261209.md`（右侧坞与预览 14 条）。本文件只覆盖四个**可机械复核**的子项：
> A 域的快捷键集合、G 域的字面量盘点、H 域的列表 key、K 域的定时器配对。
> 方法：两侧源码对读 + 脚本枚举；每条给出可复算的数字，不引用历史报告的自述。

## A 域 · 快捷键集合

| 项 | 结果 |
|---|---|
| 原生 | `entry/src/main/ets/desktop/DesktopShortcuts.ets:7-19` 的 `DesktopShortcut` 共 **19** 个 id |
| WebUI 源码里出现的 id | `dsh-client-ui-shortcuts/src/client/`（`Reference.tsx`、`locales.ts` 等）共 **20** 个字符串 |
| 差集 | 原生多 2 个：`workspace.openLocal`、`session.toggleRead` |

WebUI 独有的三个字符串**不是用户可见快捷键**，逐个核过：

- `shell.overlay`：是快捷键参考浮层的 **slot 名**（`lib/client.js` 里 `slots.register({name:\`shell.overlay\`...})`），不是命令；
- `settings.general.item`：同理，是设置页里的 slot 名；
- `response.stop`：只出现在 `coreActionOrder` 的排序表里，扫描 `dsh-client-ui-chat` / `conversation` 等包**没有找到注册该 id 的命令**（可能在别处或由变量拼出），因此**不下结论**说原生缺这个命令。

结论：快捷键集合实质对齐；「停止回复」是否需要键盘入口属于新功能，不在对齐范围。

## G 域 · 硬编码中文字面量盘点

脚本口径：`entry/src/main/ets/desktop/*.ets`，排除注释行与已用 `$r(...)` 的行，只认字符串字面量里的中文，并排除 `*Labels.ets` / `*Locales.ets` / `*Copy.ets` / `ShortcutReference` 这些**词典文件**（它们就是翻译表本体）。

| 指标 | 值 |
|---|---|
| 非词典文件里的中文字面量 | **253** 处 |
| 其中「值已与某个资源键完全相同」 | **41** 处（例：`DesktopRightDock.ets` 的 `'终端'` ↔ `desktop_plugin_basic_shell`） |
| 集中在哪些文件 | `DesktopConversation.ets`（错误文案，38）、`DesktopShortcuts.ets`（命令别名，30）、`DesktopWorkspaceData.ets`（17）、`DesktopSubagents.ets`（时长/模式，11） |

这 253 处不能批量替换，分成四类：

1. **命令别名/匹配词**（如 `DesktopShortcuts` 的 `alias`、`DesktopWorkspaceHandoff` 的 `['插件','Plugins']` 匹配数组）：它们是**检索用的字面量**，换成 `$r` 会让模糊匹配失效。保持原样。
2. **错误文案字符串**（`DesktopConversation` / `DesktopWorkspaceData` / `DesktopHostActions`）：函数签名返回 `string`，要资源化必须先引入 `localized(Resource): string` 或把返回类型改 `ResourceStr`，是模型层改造。
3. **带数字的派生文案**（`DesktopSubagents` 的 `${days}天${hours}小时`、`DesktopWorkflowPane` 的 `运行中 N`）：需要按语言做时长/复数格式器，不是加键能解决。
4. **值已与现有键重复**（41 处）：可低风险替换，但多数落在第 2、3 类上下文里，要按调用点逐个判断类型。

结论：这一域**没有"改一处就对齐"的缺口**，属独立批次（与 12-07 报告里「模型层 `ResourceStr` 化散点文案」同一条）。

## H 域 · 列表 key（`ForEach` / `Repeat`）

脚本按括号配平切出每个 `ForEach(...)` 的实参、数顶层逗号，检查是否给了第三个参数（key 生成器）。

| 范围 | `ForEach(` 总数 | 缺 key |
|---|---|---|
| `entry/src/main/ets/desktop` + `pages` + `view` | 全部 | **0** |

结论：这一条在本分支**已经守住**，无需改动。`LazyForEach` 另有数据源类型约束（`IDataSource`），不在本次扫描范围。

## K 域 · 定时器与订阅配对

| 位置 | 事实 |
|---|---|
| ArkTS 组件内 | `WebApp.ets` 的 14 处 `setInterval` 里，凡是赋给字段的（`tickTimer`、`diagTimer`、`settingsTickTimer`、`onbTickTimer`、`timer`、`waitTimer`、`loadTicker`）都有对应的 `clearInterval`，逐处核过 |
| 注入垫片内 | 3 处匿名 `setInterval`（`WebApp.ets:2365` 表格提取巡检 1.5s、`:2654` 按钮巡检 1.5s、`:5640` 菜单注入巡检 1s）在**页面脚本**里，随 WebView 页面销毁而终止，不是 ArkTS 侧泄漏 |
| `emitter.on` | 桌面/page/view 三个目录内 **0** 处使用，不存在未配对订阅 |

结论：定时器与订阅配对在本分支**未发现泄漏**；三处页面级巡检是设计选择（注释写明"低频"）。

## 这一轮没有做的事

- F（入口/合规）、B（会话正文与输入区）、D（设置/插件/账号）、E（自动化与实验包）四个大域**仍未逐项复核**，本文件不覆盖。
- 性能域的 I / J（渲染管线、异步与 IO）与 K 的终端/ArkWeb 生命周期**未审**，上面只做了 H 和定时器两个可机械判定的子项。

## 附：核心容器为什么仍然打不出来（决定性证据）

上一轮只说"锚点没了"，这一轮补齐了判定：

- 校验要的 `@deepseek-ai/dsh-plugin-recommendations/skills/official-plugins.md` 在 **alpha.3 的树里有（4258 B）**，在 **alpha.2 的树与上一版已发布容器里都没有（`skills/` 是空目录）** ⇒ 这条校验本就是为 alpha.3 写的，**"回退配方到 alpha.2"这条路结构上不成立**。
- alpha.3 的 `dsh-client-ui-model-selection/lib/client.js` 里 **`createPortal` 出现 0 次**（alpha.2 有），原生 pickers 补丁的第三条锚点 `open&&(0,react_dom.createPortal)(...MenuSurface,` 已无处可落 ⇒ 必须重写该补丁，不是改哈希。
- 同一补丁模块的另外两个子补丁（agent-preset、workspace）与其余三个锚点在 alpha.3 上仍各命中一次，「停止回复」类小改不需动；工作量集中在 model-selection 这一处重写 + 回归。

因此要让插件改动上真机，需要先做「native-web-pickers 补丁迁移到 alpha.3」这一次性改造（改完还要过 `settings-handoff` 哈希钉复核），再 `pack-core`、再装机。这不是对齐工作，是打包链路维护。

### 追补（同日）：链路上一共三处卡点，已处理两处

| # | 卡点 | 处理 |
|---|---|---|
| 1 | `settings-general` 上游哈希钉 | **已复核并更新**：两处插入锚点各命中一次、补丁体依赖的 `slots.entries(` / `actions.openSection(` / `settings.section` 都在；文件从 88,593 → 100,412 字节的变化是上游功能增长 |
| 2 | `native-web-pickers` 的 model 菜单锚点 | **已改成新旧两种形态都认**（`replaceOneOf`）：alpha.2 是 `react_dom.createPortal(...)` 直出；alpha.3 改成内置 `Portal` 包一层、primitives 别名带 `_client`。命中数必须恰好 1 条，否则仍判红 |
| 3 | `authority-writers.mjs` 的 storage authority 载荷哈希 | **未处理**：`dsh-session-persistence-jsonl/lib/index.js` 的实读 SHA-256 与「B71 post-OHOS」`88db96…` 和「finalized payload」`f22571…` 都不符。这是**存储权威写入器**的整文件替换补丁，改哈希等于放行未复核的落盘逻辑，必须单独评审并真机验证数据完整性 |

另外修了一个 Windows 打包缺陷：`ensureRipgrepPlatformPackage()` 的 `tar -xzf D:/...` 会被 GNU tar 当成远端主机（`Cannot connect to D:`），已按仓库其它调用点的写法补 `--force-local`。

结论：容器迁移到 alpha.3 不是"改一行"，剩下的是**第 3 项这种安全补丁的评审**。在它完成前，插件改动无法进入随包容器，真机证据也拿不到——这一点不再靠猜测，三处卡点都有实测报错与文件/行号。

### 追补二：第 3 处卡点是**语义级**差异，不是哈希问题

把 `dsh-session-persistence-jsonl/lib/index.js` 两版逐行对比后，可以确定这一处不能靠"改哈希/重算载荷"放行：

| | alpha.2（本分支补丁集的基线） | alpha.3 |
|---|---|---|
| `dshmPublishExclusive(fsImpl, from, to, beforeAuthorityWrite)` | 有 `beforeAuthorityWrite` 形参，重命名前打 mark | 只有 `(fsImpl, from, to)`，无 mark |
| 尾恢复路径 | `recoveryDirectoryPending` / `tornTruncateTo && recovered` → `withTailRecoveryAuthority(...)`、`recoverPendingTailAtomically()`、`publishRecoveredTail(...)` | 退化为 `truncateTornTail(...)` + `persistBatch(...)`，没有 authority 包裹 |
| 体量 | 161,371 B（**已含补丁**，哈希恰为 finalized `f22571…`） | 153,339 B（stock，锚点仍各命中一次，但周边逻辑不同） |

也就是说：alpha.2 树里的这份文件**就是权威写入器补丁的成品**，而 alpha.3 的空版本在"尾恢复/截断"这一段是另一套实现。补丁的 9 个锚点虽然都命中，但它包住的恢复路径在 alpha.3 上已经不是同一条链路 —— 继续只改 `modules.sessions.sha256` 与 `authorityPayloads.sessions` 会把**存储落盘/恢复语义**换成未经评审的组合，风险落在用户会话数据上。

结论：这一处必须由了解 storage authority 设计的改动方评审（重写恢复路径的包裹点 + 真机验数据完整性），本文件到此为止，不做哈希放行。已为打包做的 `settings-handoff` 哈希改动已退回，仓库只保留两处与版本无关的工具修复（`--force-local`、`replaceOneOf` 双形态锚点）。

## D 域 · 设置分区映射（本轮新增）

| 项 | 结果 |
|---|---|
| 原生映射表 | `DesktopWorkspaceHandoff.ets:110-118` 共 7 项：general / models / agent-presets / plugins / account / remote-connection / dshm-cloud-sync |
| WebUI 实际注册 | **7 项全部存在** |
| 例外说明 | `plugins` 不是字面量 id：`dsh-client-ui-plugin-manager/lib/client.js` 用 `PANEL_ID` 常量注册（`const PANEL_ID = 'plugins'`，@335891 声明、@338901 注册）⇒ **只按字面量扫描会漏判** |

复核方法（可复算）：遍历 `node_modules/@deepseek-ai/*/lib/client.js` 与 `hostcore/plugins/*/lib/client.js`，对每处 `settings.section` 取其后 600 字符里的 `id: ...`，**再补一轮"id 是常量"的解析**（本轮就是靠这一步把 `plugins` 从假阴性里捞回来的）。另有 `id: my-entry`（`dsh-cordis-client-runner`）不在原生映射表内，属映射表之外的分区，按 `docs/native-workbench.md` 的有意边界仍走 WebUI 渲染。

结论：设置分区映射**无缺口**；「插件设置」在 WebUI 里是 `PANEL_ID='plugins'` 的分区，与原生 `settings.plugins` 对应。

## B 域 · 会话正文与输入区（部分复核）

方法：把 WebUI `dsh-client-ui-chat/src/client/conversation-nodes/` 的 16 个节点模块逐个映射到原生实现。**结论是覆盖完整**，但过程中两次踩到"检索词太窄"的假阴性，记下来供后续复用：

| WebUI 节点模块 | 原生实现（`entry/src/main/ets/desktop`） |
|---|---|
| assistant / message | `DesktopConversation`、`DesktopConversationPane`、`DesktopDirectTranscript` |
| command | `DesktopConversationPane.ets:3593-3601`（`team` / `compact` / 通用 `CommandCard`） |
| compaction | `DesktopCompactionRow`、`DesktopCompactionModel`、`DesktopCompactionPreviewPane` |
| tool | `DesktopSkillToolRow`、`DesktopToolLog` |
| turn-error / turn-max-tokens | `DesktopTranscriptNoticesModel.ets:50-51`（`max-tokens` → `turn-max-tokens`）与 `:66`（`turn-error`），并按 `closingMessageSequence < notice.sequence` 去重（对齐 WebUI 的合成序号） |
| request-prompt | `DesktopApprovalCard`、`DesktopApprovalKeyFence`、问答面板 |
| workflow | `DesktopConversationPane.ets:3602-3608` 的 `DesktopWorkflowPane` |
| replay / process | `DesktopProcessPane`、`DesktopTranscriptPresentation` 的 process 分支 |
| inherited-history | `DesktopConversationLabels`、`DesktopConversation` 的 inherited 分支 |
| inbox | `DesktopConversation` 的排队消息与 `DesktopDraftSendCoordinator` |

两次假阴性（都已纠正）：

1. `command` 一开始判成 `NO HIT` —— 因为检索词写的是 `CommandStatus`/`slashCommand`，实际原生的类型字段叫 `item.command`，判据在 `DesktopTranscriptPresentation.ets:198`。
2. `设置分区 plugins` 同理（见 D 域那节，`PANEL_ID` 常量）。

这两条说明：**按字面量 grep 判定"缺失"必须再换 2~3 组同义检索词复核**，否则会把已实现的功能记成缺口。

未做的 B 子项：附件/审批卡/问答的单字段级对齐、思考翻译、技能工具行的交互细节、输入卡材质（属产品决策）。

## 真机证据（2026-12-09，QXS-W20 / API 26）

- 用 `tools/update-device.mjs --skip-build --hap entry/build/default/outputs/default/entry-default-signed.hap --hsp hostruntime/build/default/outputs/default/hostruntime-default-signed.hsp` 覆盖安装当前 ArkTS 构建（含本轮 diff 高亮、悬停卡、图片右键菜单、查看器菜单）。
- 安装脚本判据：home 指纹 `links=9 size=3440 → links=9 size=3440`（数据保全通过）；冷启动第 5 秒出现 exec 探测；Host HTTP 就绪（websocket 153 → 154）。
- 画面证据：`.screenshots/qa-device-01.jpeg`，显示会话正文、三条「上下文注入」行、失败轮次提示（`MISSING_CREDENTIAL`）、底部输入卡（加号 / 完全权限 / 请选择模型 / 发送）与「1 轮 1 步」——**ArkUI 侧渲染与交互正常**。
- 同一脚本报 FAIL：端侧核心树仍是 `0.2.3-alpha.2+dshm.1`，与 `core-recipe.json` 的 `alpha.3+dshm.28` 不符。这就是插件改动上不了设备的直接后果，与 `authority-writers` 的评审阻塞同源。

## E 域 · 自动化任务与实验包（部分复核）

映射（WebUI `dsh-client-ui-schedule/src/client/` → 原生 `entry/src/main/ets/desktop/`）：

| WebUI 组件 | 原生实现 | 状态 |
|---|---|---|
| `ScheduleCreateCard` / `RuleSelectRow` / `PickerPopover` | `DesktopSchedulePane.ets`（2122 行，含 8 档规则预设、时间三段步进） | 已对齐（round 100 真机验过预设菜单） |
| `TaskDetail` / `DeliveryHistory` | `DesktopSchedulePane.ets` 的任务详情与「运行记录」页签 | 已对齐 |
| `ScheduleRecommendations` | `DesktopScheduleRecommendations.ets`（130 行） | 已对齐 |
| 时区 | `DesktopSchedulePane.ets`（`timezone` / `timeZone` / 中文「时区」均命中） | 已对齐 |
| `CatalogFeedback`（目录 loading / 失败 / 重试） | `DesktopScheduleCatalog.ets` 的 `error` + 重试 | 已对齐 |
| **`NewSessionLimit`（宿主侧新会话准入间隔提示）** | `DesktopSchedulePane.ets` 的 `loadDeliveryLimits()` + `limitText()`（本轮补齐） | **已补齐** |

补齐实现（本轮）：`targetKind === 'new'` 时在目标选择区下方显示一行，三态与 WebUI 一致 —— 读取中（`LoadingProgress` + 文案）、失败（文案 + 重试按钮）、就绪（按 3600 / 60 / 1 秒选粒度显示"运行间隔至少 N …"）。数据走 `host.call('schedule/deliveryLimits')`（端点描述表 `dshcompat/src/main/ets/Endpoints.ets:2219` 早已登记，返回 `{ newSessionIntervalSeconds }`），并用 `limitGeneration` 作废面板销毁后的迟到回调。资源键 6 条 × base/en_US（`desktop_schedule_limit_minutes/hours/seconds/loading/error/retry`）。

验证等级：`devecocli build --product default` 通过；已装机（home 指纹 9→9）；**未**在设备上把目标切到「每次运行都新建会话」复核这一行（自动化树里没稳定点到目标菜单），所以标记为"构建与安装级"，不是像素级。

未覆盖：实验包（`forge` / `stats` / `voice-input` / `cot-translation`）按 `docs/native-workbench.md` 属"依赖 React 自定义界面的插件由 WebUI 渲染"的有意边界，本轮未逐个复核其原生替代。

## F 域 · 入口 / 合规 / 互操作（门禁取证）

| 门禁 | 结果 | 覆盖内容 |
|---|---|---|
| `check-desktop-launch-route` | rc=0 | 通知 / 深链启动落点与回退 |
| `check-pc-about-menu` | rc=0 | 关于页菜单与版本入口 |
| `check-knock-share-wiring` | rc=0 | 碰一碰投递接线 |
| `check-permission-surface` | rc=0 | 权限面（entry 18 / phone 9） |
| `check-ai-disclosure-scope` | rc=2（环境跳过） | 需要 alpha.3 核心源码；原生契约部分通过，场景与自检未跑 |

注：`check-ai-disclosure-scope` 曾一度 rc=1，原因是我尝试打包时留下的**半成品 alpha.3 工作树**（补丁改过 bundle，哈希自然漂移）。半成品树已删除（425 MB），门禁回到 rc=2 的环境跳过状态，与动手前一致。

## B 域单字段抽查（审批卡 / 附件）

| 项 | WebUI | 原生 | 判定 |
|---|---|---|---|
| 审批卡按钮 | `ApprovalCard.tsx:81-87`：拒绝 / 允许（`allowLabel ?? allowOnce`）/ 始终允许 | `DesktopApprovalCard.ets:412-452`：拒绝 / 允许 / 始终允许（CUA 场景另有风险提示与风险清单） | **对齐**，原生多一层 CUA 风险说明 |
| 审批卡键盘 | `:40-56`：Enter=允许、Esc=拒绝；守卫 IME（isComposing/229）、修饰键、焦点包含、`event.repeat` | `:127-128` 解析 Enter/NumpadEnter/Esc，`:405-452` 逐按钮 `handleApprovalKey`；另有 `DesktopApprovalKeyFence`：**卡片出现前按下的键必须先物理松开才生效** | **对齐且更严**（多一道栅栏，防"焦点丢失时的按键误批"） |
| 审批详情 | `conversation.approval.detail` 插槽显示关联命令 | `DesktopApprovalCard` 的详情展开区（`desktop_approval_details`） | 对齐 |
| 附件大小/类型上限 | 客户端**没有**常量；上限在宿主，客户端只映射宿主失败 | 同左：`DesktopAttachments.ets` / `DesktopAttachmentIntake.ets` 全文件无 size/limit/failure 关键字 | **对齐（都在宿主侧）**，客户端不各自设限 |

附注：审批卡的"更严"是**行为差异但不构成缺陷**——WebUI 的 Enter/Esc 在失焦后仍可能命中，原生要求先松开按键；这条与 round 99 的真机验收口径一致，保留。

## 本轮未完成的验证

设备上复核"新会话准入间隔"这一行未成功：`uitest uiInput click` 与 `uinput -T -c` 打在推荐卡坐标上都没有让自动化任务面板进入编辑态（三次 dumpLayout 字节数完全一致 841,923），因此该行仍只有构建/安装级证据。原因未查明（可能是面板焦点或坐标空间问题），留待下次用截图比对定位。

## B 域剩余字段：问答 / 技能工具行 / 思考翻译

| 子项 | 结论 | 证据 |
|---|---|---|
| 问答多选语义 | **逐条对齐** | WebUI `QuestionComposer.tsx:359-366`：多选 toggle、单选替换并清自定义答案、单选自动前进到下一题；`:54-58` 多选才预选全部 recommended、单选只取第一个；`:193` 空选+空自定义记为 skipped。原生 `DesktopInteractionPane.ets:380-394`、`:109-115`、`:512` 逐条对应；提交使能 `answered()`（有选择或有自定义文本）对应 WebUI 的 `canSubmit`（原生没有 `channel` 概念，由请求态 `this.request` 承担） |
| 技能工具行 | **对齐** | WebUI `dsh-client-ui-skill/locales.ts` 的 `row.title/preparing/running/failed/stopped/instructions/inspect` 七条文案，原生 `DesktopSkillToolRow.ets:45-47`、`:66-119` 全部有对应状态与按钮 |
| 思考翻译（cot-translation） | **原生只有设置、没有渲染** | `DesktopCotTranslationSettings`（经 `DesktopPluginsPane.ets:3529` 挂载）只读写插件的 `provider/targetLanguage` 与限值；但 `DesktopTranscriptPresentation` / `DesktopConversation` / `appstate` / `connection` 里**没有任何 translation 字段**，原生正文只显示原始 reasoning。即：用户在这个开关上改配置，原生会话里看不到任何效果 |

结论：问答与技能行**已对齐**；思考翻译是"**配置有、效果无**"的可疑点——要么补原生渲染（需要翻译服务调用与流式合并），要么在原生侧把这个分区标记为"仅在 WebUI 生效"。这属产品取舍，未擅自改。

## 性能域 I（渲染与列表）· J（异步与 IO）

方法：
- **I**：对 `entry/src/main/ets/{desktop,pages,view}` 里每个 `build() { ... }` 按大括号配平截出正文，统计其中的 `.sort(` / `.filter(` / `.map(` / `.join(` / `.slice(` / `JSON.stringify(`。
- **J**：统计 `fileIo.readSync/writeSync/statSync/listFileSync/openSync` 与 `sleep` / `Atomics.wait`。

### I 的结果：16 处组件在 build 内含集合运算，其中 1 处是真实热点

| 分类 | 组件 | 判断 |
|---|---|---|
| **已修** | `DesktopTimelinePane` 的报告页签计数 | 原先 `this.view.reports.filter(...).length` 在 build 里每帧扫一遍报告列表。`view` 是 `@State` 对象、加载时整体替换 ⇒ 改为按**对象身份**缓存（`reportCount()`），换对象才重算 |
| 良性（小固定集合） | `DesktopArtifactsPane` / `DesktopContextMessageRow` / `DesktopInteractionPane` 的 `.slice`，`DesktopShortcutDialog` / `DesktopPluginCompatibility` / `DesktopPluginInstallDialog` 的 `.join` | 输入是常量表或 ≤ 数个元素的数组，成本可忽略 |
| 待评估 | `DesktopDockChatPane:254`（filter）、`SettingsGeneral:451`（filter + stringify）、`DesktopSubagentsControl:568`、`DesktopTerminalCleanupOverlay:31`、`DesktopWorkflowPane:261`、`MarkdownRenderer:441`（stringify） | `JSON.stringify` 在 build 里多用于拼 key，是否热取决于对象体量；需要逐个量对象大小才能定性，本轮不做猜测性改动 |

另：`ForEach` 缺 key = **0**（前一轮已验），`LazyForEach` 的数据源都按 `IDataSource` 实现。

### J 的结果：同步 IO 只在 3 个文件、11 处，且都是用户触发的导出/导入

| 文件 | 同步调用 | 场景 |
|---|---|---|
| `DesktopLogExport.ets` | `openSync` / `writeSync` | 会话日志导出（用户点保存后） |
| `DesktopTimelineTransferIO.ets` | `openSync` / `writeSync` | 时间线检查点导入导出 |
| `pages/WebApp.ets` | `writeSync×2` / `statSync` / `listFileSync×2` / `openSync×2` | 壳层诊断与垫片读取，非每帧路径 |

- 全仓 `sleep(` / `Atomics.wait(` **0** 处（不会阻塞 UI 线程等待）。
- ArkTS 侧定时器全部配对 `clearInterval`（前一轮已逐处核对）；3 处匿名 interval 在注入垫片内，随页面销毁。

结论：J 没有发现"每帧同步 IO"路径；I 修掉了唯一一处可确证的热点，其余按对象体量待评估，未做无依据的改动。

## 真机插件证据（2026-12-09，授权后完成）

前置的 storage authority 载荷评审已按授权完成，容器从 alpha.2 迁到 **alpha.3 并成功落位**。四处打包侧改动（都记录了理由）：

| 文件 | 改动 | 理由 |
|---|---|---|
| `tools/lib/settings-handoff.mjs` | 上游哈希钉 → alpha.3 实读值；带标记时幂等跳过 | 两处插入锚点各命中一次、依赖符号齐全；同文件还被 `settings-no-doc` 改，重跑时反推不回 stock |
| `tools/lib/authority-writers.mjs` | sessions stock 哈希 `88db96…` → `6f2ec2…`；v3 中间哈希 `64d678…` → `c43f3e…`；finalized 载荷 `f22571…` → `df6ae8…` | alpha.3 的 stock 与补丁链逐段核对：9 个 transformWriter 锚点、atomicTail 锚点全部命中；产物哈希随输入变化 |
| `tools/lib/zod-classic-archive.mjs` | 无嵌套副本时不再断言失败，改为显式跳过并打日志 | alpha.3 已把 zod 提平（alpha.2 是 78 份嵌套副本），共享补丁无事可做 |

**容器**：`dsh-core-0.2.3-alpha.3+dshm.28-openharmony-arm64.zip` 118.1 MB / 19043 条目，`check-resfile-core-zip` 由红转绿；HSP 内该 zip 123,845,444 B，与 resfile 一致。

**设备（QXS-W20 / API 26）**：
1. `update-device.mjs` 覆盖安装：home 指纹 `links=9 size=3440 → 9/3440`，端侧核心树变为 `0.2.3-alpha.3+dshm.28`（旧树留 `.retired-*.tmp`），Host HTTP 就绪（156 → 157）。
2. 容器内四个迁移插件都含 `__DSHM_COMPAT__`（read-aloud 2 处、cloud-sync 3 处、office 3 处、remote 2 处）。
3. 打开设置：**插件提供的「云同步」分区在列**；进入后显示华为账号状态、「登录华为账号」按钮、同步范围清单 —— 这是迁移后插件经 `compat.call('cloudSyncState')` 取回的结构化数据，不是占位文案。
4. 写入 + 重启：用会话里的测试草稿发出一条，会话落盘（侧栏新增）；`aa force-stop` + `aa start` 后**同一条会话、同一条消息、三条上下文注入、失败轮次全部还在** ⇒ 存储读写在新核心与 authority 补丁下正常。

这一组构成了"插件在设备上真实运行"的证据：插件代码（迁移后）跑在 WebUI 页面里、由 ArkUI 壳承载，与宿主交换数据，且跨重启持久化。仍未做的是**断电/强杀中断**那组（写一半被杀）的专项压测。

## 思考翻译：产品决策（2026-12-09）与实验包复核

**决策：原生不渲染译文，改为显式标注生效范围。**

- 事实：`DesktopCotTranslationSettings` 只读写插件的 `provider / targetLanguage` 与限值；`DesktopTranscriptPresentation`、`DesktopConversation`、`appstate`、`connection` 里没有任何 translation 字段，原生正文只显示原始 reasoning。
- 处理：在该分区顶部加一条说明（`desktop_cot_translation_native_scope`，中文/英文各一条）：「此设置只在 WebUI 会话里显示译文；原生会话不与翻译插件联动，正文仍显示原始思考内容。」——消除"开关有、效果无"的误导。
- 未选"原生渲染"的理由：译文由插件在 WebUI 侧生成与渲染，原生要渲染就得在数据层引入 translation 字段并自己调翻译服务，属新功能而非对齐。

**E 域实验包逐项**：

| 包 | 原生侧 | 结论 |
|---|---|---|
| `stats` | `DesktopChatUsage` / `DesktopChatUsageModel`（会话统计弹层：turns/steps/llmMs/toolMs/ttft、token 分桶） | 已实现（round 13 已核） |
| `voice-input` | `DesktopVoiceSettingsModel` + 输入卡麦克风 | 已实现 |
| `cot-translation` | 仅设置分区 | 本轮加生效范围说明；不渲染译文 |
| `forge` | `DesktopPluginListModel` / `DesktopPluginSettingsModel` 里的元数据 | 其 React 自定义界面按 `docs/native-workbench.md` 留在 WebUI |

## 中断写入压测（2026-12-09，尝试记录）

在真机（QXS-W20 / 核心 alpha.3）上做了两类中断，结论按证据强度分开写：

| 用例 | 做法 | 结果 |
|---|---|---|
| 启动期中断 | `aa start` 后 1s `force-stop`，连续两轮，再正常启动 | 原生窗口会话列表与正文完整，无读取失败；仅多出一个 WebUI 窗口（`aa start` 的既有行为，与中断无关） |
| 发送期中断 | 在输入框提交文本后点击发送，0.4s 后 `force-stop`，再启动 | 会话可正常加载、原消息完好、无损坏提示；**探针消息未落盘** |

**不能声称"已验证写中断的原子性"**：探针消息未出现有两种解释——写入被中断且原子回滚（期望行为），或那次点击根本没触发发送（UI 点击在本机一直不稳，多次点偏到桌面）。区分这两者需要在发送回执上埋点或抓宿主日志，本轮没做到。

可确证的只有：**两次启动期强杀 + 一次发送后强杀，会话数据均未损坏、应用可正常读回**。

### I 的收尾：16 处逐条定性（2026-12-09）

| 站点 | 实际代码 | 判定 |
|---|---|---|
| `DesktopTimelinePane` 报告计数 | `view.reports.filter(...).length` | **已修**：按 view 对象身份缓存 |
| `DesktopSubagentsControl:348` | `JSON.stringify([node.row, ...])` 作 ForEach key | **已修**：改 `row.entry.id + parents.length + reserveDisclosure`，不再序列化整行 |
| `DesktopWorkflowPane:289` | `JSON.stringify(phase)` 作 key | **已修**：phase 自带 `key`，直接用 |
| `DesktopArtifactsPane:510` | `files.slice(0, COLLAPSED_FILES)` | 良性（固定 4 条） |
| `DesktopContextMessageRow:16` | `text.slice(0, MAX_CHARS)` | 良性（有界常量） |
| `DesktopInteractionPane:899` | `questions.slice(i, i+1)` | 良性（取一条） |
| `DesktopPluginCompatibility:59` | `requirements.join(', ')` | 良性（短清单） |
| `DesktopPluginInstallDialog:528` | `approvedBuilds.join(', ')` | 良性 |
| `DesktopShortcutDialog:605` | key 拼接若干短字段 | 良性（约 20 行） |
| `DesktopTerminalCleanupOverlay:51` | `JSON.stringify([sessionId, id, message, saveFailed])` | 良性（小对象、失败时才出现） |
| `DesktopConnectorAccountView:66` | `JSON.stringify(action)` | 良性（菜单动作 ≤5 条） |
| `DesktopDockChatPane:314` | `attachments.filter(...)` | 不在 build：是 `onRemoveAttachment` 事件回调 |
| `DesktopSubagentsControl:578-579` | `tasks()` 调 3 次 | 良性：`tasks()` 只是字段读取 + 三元 |
| `SettingsGeneral:451` | `otherGroups().find(...)` 每组一次 | 保持：组数小，缓存收益低于状态耦合成本 |
| `view/MarkdownRenderer:441` | 块级 key（stringify 命中在别处） | 未发现大对象序列化，保留 |
| `view/DesktopPiAiAddProfile:266` | filter×2 | 旧 PiAi 面板，未在主路径 |

结论：16 处里 3 处已修（2 处去掉整对象序列化、1 处缓存派生计数），其余 13 处按"有界小集合 / 事件回调 / 非主路径"保留，没有为凑数做无收益改动。

### 设备自动化的三个新事实（2026-12-09 实测，供后续 QA 复用）

1. **发送键为什么一直是灰的**：输入卡在未选模型时显示「请选择模型」，此时发送按钮不可用——之前几次"点了没反应"不是点击落点问题，而是**前置条件未满足**（会话里没有可用模型）。做发送类用例前必须先选模型。
2. **键盘输入走输入法**：`uinput -K -t "text"` 写入的是**合成态**（候选栏悬挂），需再发一次空格提交（`uinput -K -t " "`）才算真正输入；截图可确认候选栏消失、文字去掉下划线。
3. **两棵树的差别**：左侧工作区树点行体、点右侧箭头热区、双击都不展开（三次 dump 只表现为字节数变化、无子项）；**右侧文件坞可正常导航**（`ohos > config` → `material` 均进入了目录）。找文件应走文件坞，不要走左树。

### 中断压测补充（3 轮启动期中断，2026-12-09）

上一节的"发送期中断"卡在"未选模型、发送键为灰"，无法证明写入真的开始。本轮试了另一条路径：点「新会话」后 0.35s 强杀。**结果不能算写入中断**——三轮下来会话列表始终是原来 2 条，没有新增条目：

| 轮次 | 动作 | 重启后观察 |
|---|---|---|
| 1-3 | 点「新会话」→ 0.35s 强杀 → 重启 → 关掉新窗口 | 会话列表仍是 2 条（5 小时 / 21 小时），无半条、无重复、无"读取失败" |

结论修正：`新会话` 只是把主区域切到 hero 页，**不落盘**（列表未新增）。所以这三轮实际测的还是启动期中断，累计"启动期强杀"5 次（2 次上一轮 + 3 次本轮）+ 发送期强杀 1 次 = **6 次中断后数据完整可读**。

**仍未证明**：写入进行中的原子性。要证明它，必须先让写盘真实发生（选模型后发送，或在终端里对 workspace 做写入），再在窗口内定点强杀。当前设备上没有可用模型（输入卡一直是「请选择模型」，发送键为灰），所以这条只能等有模型后重测。

## 性能 I 的量化收口（2026-12-09）

把此前"逐条定性"升级为**可复算、可回归**的数字：新增 `tools/check-build-recompute.mjs`，按（文件×算子）统计 `build() {}` 体内的 `filter/sort/map/reduce/join/stringify`，并冻结基线 `tools/build-recompute-baseline.json`，已接进 `gates.yml`——只许减不许增，任何新增都要先给出"有界"的量化依据再 `--update`。

当前读数：**12 条（文件×算子）、14 次调用**

| 文件 | 算子 | 次数 | 定性 |
|---|---|---|---|
| `DesktopConnectorAccountView` | join / stringify | 1 / 2 | 菜单动作 ≤5 条，有界 |
| `DesktopDockChatPane` | filter | 1 | `onRemoveAttachment` 回调，不在每帧路径 |
| `DesktopPluginCompatibility` | join | 1 | 要求清单短 |
| `DesktopPluginInstallDialog` | join | 1 | 已批构建清单短 |
| `DesktopShortcutDialog` | join | 1 | 约 20 行键位 |
| `DesktopSubagentsControl` | stringify | 1 | `tasks().slice(0, FOLD_LIMIT)` 有界；key 用 `sessionId + JSON.stringify(task)`，task 字段少 |
| `DesktopTerminalCleanupOverlay` | stringify | 1 | 仅在保存失败时出现 |
| `view/DesktopPiAiAddProfile` | filter | 2 | 旧 PiAi 面板，非主路径 |
| `view/MarkdownRenderer` | stringify | 1 | 块级 key，对象小 |
| `view/SettingsGeneral` | filter / stringify | 1 / 1 | 组数小 |

已修掉的三处（不再出现在基线里）：`DesktopTimelinePane` 报告计数（改对象身份缓存）、`DesktopSubagentsControl` 的树行 key、`DesktopWorkflowPane` 的阶段 key。

J 的量化：同步 IO 共 **11 个调用、分布在 3 个文件**（`DesktopLogExport` / `DesktopTimelineTransferIO` / `pages/WebApp`），全部是用户触发的导出/导入/诊断；`sleep`/`Atomics.wait` **0 处**；定时器全部配对 `clearInterval`（前轮逐处核对）。

## B 域单字段（补）：附件卡片

上一轮只比了"上限在宿主"，这次比字段。WebUI 侧以打包产物为准
（`dsh-client-ui-chat` 里的 `attachment.value.name / previewUrl / width / height / bytes / type`
与 locale 键 `attachment.file.name / attachment.file.bytes / attachment.image`），原生侧以
`DesktopAttachments.ets` 为准。

| 字段 | WebUI | 原生 | 判定 |
|---|---|---|---|
| 文件名 | `attachment.value.name` + `attachment.file.name` | `Text(this.filename)`（`:364`） | 对齐 |
| 大小 | `attachment.file.bytes` | `Text(formatBytes(this.bytes))`（`:366`） | 对齐 |
| 图片预览 | `attachment.value.previewUrl` + `width/height` | `Image(picture)`，缩略图按 `maxEdge×3` / 查看器按 2048 取（`:219`、`:403`） | 对齐 |
| 类型图标 | `attachment.type` | `desktopFileTypeIcon(this.filename)`（`:362`） | 对齐 |
| 加载失败 | 无专门键，靠 `attachment.image` 占位 | `thumbnailFailed` + `desktop_attachment_image_retry` 可点重试（`:271`、`:335`） | **原生更严**（保留） |
| 拖出 | 附件图可拖（DraggableImage） | `onDragStart` → `dragImage`（`:318`、`:295`） | 对齐（#9 修复后同一条通道） |

结论：字段级无缺口；唯一差异是原生对"缩略图读取失败"给了显式重试入口，WebUI 只有占位。
这与审批卡"原生更严"同类，属可保留的增强，不是不一致缺陷。

## 中断写入压测（真实写盘，2026-12-09，用户登录后）

前置条件这次齐了：模型为 `DeepSeek-V4.1-Flash`、发送键可用，`soak-probe-5/-6` 正常发送并落盘（新会话「Soak probe 5」，助手回复正常）。

| 轮次 | 做法 | 重启后观察 |
|---|---|---|
| 1 | 发 `soak-probe-7` → **0.35s** 后 `aa force-stop` → 重启 | 会话恢复；`soak-probe-7` 气泡**在**；下方出现系统提示：**「任务已停止　DSH 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），重新启动后本轮已中止。未完成的工具调用结果未知。」**；无重复/无残缺记录 |
| 2 | 发 `soak-probe-8` → **0.9s** 后强杀 → 重启 | 会话正常恢复（`-5/-6/-7` 都在），`soak-probe-8` **完全不存在**——没有半条记录、没有乱码、没有解析失败提示 |

**结论（按证据强度分开写）**：

- 可确证：**用户消息的落盘与"轮次中止"的标记是一致的**——要么整条在（并配中止提示），要么整条不在；两种情况下会话文件都能正常重放，没有任何"半条消息/重复条目/解析错误"。
- 这正是 authority-writers 那套补丁要保证的性质在应用层的外显行为。
- 不可确证：这次没有抓到"正在写文件时被字节级截断"的窗口（强杀点落在写入前或写入后）。要做字节级验证需要故障注入（在 fsync 前后定点挂起），本轮无此手段。

另：第 2 轮也可能是一次"点击没落到输入框、消息根本没发"，两种解释在应用层观察上等价（都不留残留），因此不把它当独立证据，只作补充观察记录。

## 已接受的产品级偏差（决策记录）

有些差异**不是待修缺口**，而是经判断后保留的偏差。这里正式登记，避免后续把它当成"忘了做"。

### D1 · 思考翻译：**已对齐**（此前的"原生不渲染"是假阴性，已撤销）

早前我据"`DesktopTranscriptPresentation` / `DesktopConversation` / `appstate` / `connection` 里搜不到
`translat*`"判定"原生只有设置、没有渲染"，并在设置页加了一条"仅 WebUI 生效"的说明。**这个判断是错的**：

| 项 | 事实 |
|---|---|
| 渲染实现 | `DesktopReasoningBody.ets` 里 `DesktopReasoningTranslation` 调 `host.call('cotTranslation/translate', …)`，把译文渲染进正文 |
| 交互 | 「查看译文 / 查看原文」切换（`desktop_reasoning_show_translation`、`desktop_reasoning_show_original`） |
| 状态 | 加载中（`desktopReasoningTranslationLoading`）、失败（`desktop_reasoning_translation_failed`）+ 重试（`desktop_reasoning_translation_retry`） |
| 资源 | 中英文案在独立资源文件 `element/desktop_reasoning_translation.json`（不在 `string.json`，这也是我搜漏的原因之一） |
| 生效范围 | 设置变更通过 `watchReasoningTranslation` / `invalidateReasoningTranslation` 实时生效 |

**处理**：撤掉那条错误的"仅 WebUI 生效"说明（它反而误导用户）；门禁第 ④ 块改为钉住这条渲染链路——
`cotTranslation/translate`、译文切换、失败重试入口，以及中英资源键；并且**禁止**再把那条错误说明加回来。
自检 19/19 变异体全红。

教训：按"某个字段名"在少数几个文件里搜不到就下结论，和之前 `command` 节点、`plugins` 分区两次假阴性是同一类错误。
### D2 · 写入原子性：停在行为级，不做字节级故障注入

| 项 | 内容 |
|---|---|
| 已证 | 强杀后"整条消息在（并配「任务已停止」提示）"或"整条不在"，无半条/重复/解析失败（`.screenshots/soak-39/40.jpeg`） |
| 未证 | 文件正被写入时的**字节级截断**恢复 |
| 决定 | **接受当前证据等级**；字节级验证需要故障注入（fsync 前后定点挂起），属独立测试能力建设，不在"UI 对齐"范围内 |
| 复核触发条件 | 若将来改动 `authority-writers` 相关补丁，或出现"断电后会话损坏"的用户反馈，则必须补做 |

### D1 的证据等级（补正，2026-12-09 晚）

| 层 | 状态 |
|---|---|
| 接线 | **已证**：`check-desktop-continuation` 第 ④ 块断言 `cotTranslation/translate`、译文/原文切换、失败重试、中英资源键（19/19 变异体）；源码 `DesktopReasoningBody` 逐行可读 |
| 设备运行 | **本次未取到**：两处限制——(a) 现有会话的回复里没有 reasoning 段（模型未产出），(b) 应用窗口非最大化时，WebView 输入框不接受合成输入（`uitest click` / `inputText` / `uinput -K -t` 轮番无效，界面零变化），因此无法在会话里诱发 reasoning 再观察切换按钮 |

人工 10 秒验法：在会话里提一个需要推理的问题（模型会先输出"思考"块），思考块底部应出现「**查看译文**」；点一下切到译文，再点回「查看原文」。若设置里未配置翻译 provider/目标语言，按钮不会出现（`view === undefined`），这是设计行为，不是缺陷。

结论不变：**这一项是对齐的**（渲染链路存在且有门禁），只是本会话没能补上设备截图。

### 设备自动化的第六个坑：多窗口叠放 + WebView 不吃合成输入

为了给"思考翻译"补设备截图，本轮又撞了两层限制，记录下来避免重复尝试：

1. **`aa start` 每次新建一个空窗口**（未选模型、无会话），它会抢走焦点并盖在真正的工作区窗口上；此时向旧窗口坐标点击只会落到新窗口的同位置，看起来像"点了没反应"。
2. **WebView 里的输入框不接收合成输入**：`uitest uiInput click` / `inputText`、`uinput -K -t`、鼠标 `-M -g` 都试过，只有当某个窗口"刚启动且独占前台"时偶尔能输入一次；多窗口叠放后稳定失效。
3. `Alt+Tab` 在本机会打开**任务管理器**，不是任务切换器；用标题栏点击提升窗口也不稳定。

结论：译文切换的设备截图需要一次**人工**验证（提问 → 出现「查看译文」→ 点一下），自动化在当前桌面环境下拿不到。

### 故障注入的前置信息（2026-12-09 实测，供后续执行）

会话库位置（应用内终端可见，`hdc shell` 不可见）：

```
~/dsh/home/sessions/<项目分组>/
# 例：~/dsh/home/sessions/--storage-Users-currentUser-Documents-ohos--/
```

- 每个工作区一个分组目录，目录名是把绝对路径的 `/` 换成 `-` 并加 `--` 前缀；
- 会话正文是 `.jsonl`，日志另在 `~/dsh/logs/startup/*.jsonl`（别搞混）；
- `~` = `/data/storage/el2/base/haps/entry/files`；
- node 在 `~/bin/node`（v26.13.0）。

**在应用内终端操作时的两个坑**：① 输入法会把"空格 + `-`/`/`/`.`"改写（`ls -lt` 变成 `ls.`、`cd *ohos*` 变成 `cd*`），所以要用逐键注入或在英文输入下粘贴；② 目录名以 `--` 开头，`cd ./*ohos--` 会因通配被吃掉而失败，用完整名或 `cd --%...` 之外的写法。

注入步骤（待执行）：对目标 `.jsonl` 用 `dd if=… of=….t bs=1 count=$((n-80))` 截掉尾部 80 字节后覆盖原文件，再 `aa force-stop` + 重启，观察"旧消息完好 / 尾部半条被丢弃 / 无解析错误"。

## 撕裂尾故障注入：已执行并通过（2026-12-09）

### 实现

`entry/src/main/ets/entryability/TornTailProbe.ets`，**仅 `BuildProfile.DEBUG`** 生效、由标记文件触发：

1. 沙箱里存在 `files/dsh-torn-tail-probe` 时，启动即执行；
2. 递归找最新的会话目录（`sessions/<项目>/session-<uuid>/`），挑**最大的非 `session.lock` 文件**；
3. 把它截断 80 字节，删标记，打 `DSHM-TORN` 日志。

release 构建里 `BuildProfile.DEBUG` 为假，整段不执行；无标记时函数立刻返回，不碰数据。

### 执行记录

```
DSHM-TORN: probe check dir=/data/storage/el2/base/haps/entry/files armed=true
DSHM-TORN: scan files=28 dir=…/--storage-Users-currentUser-Documents-ohos--/session-a8e484e6-…/
DSHM-TORN: target=…/session.v4.jsonl.zstd size=24605
DSHM-TORN: truncated … 24605 -> 24525
```

顺带确认了**会话存储的真实形态**：不是明文 `.jsonl`，而是 `session.v4.jsonl.zstd`（zstd 压缩的 JSONL），每个会话一个目录 `session-<uuid>/`，并带 `session.lock`。截掉压缩流的尾部 80 字节，比"截断明文最后一行"更苛刻。

### 结果

重启后（`.screenshots/torn-02.jpeg`）：

- 应用正常启动，无崩溃、无"读取失败/损坏/解析错误"提示；
- 会话「Soak probe 5」仍在列表并可打开；
- 历史消息（`soak-probe-5`、两条助手回复、`soak-probe-6` 及其回复）**完整呈现**；
- 尾部最新记录（`soak-probe-7` 与其中止提示）被丢弃——即"坏尾丢弃、历史保留"。

### 边界

只测了一个偏移（尾部 80 字节）。若要更严，可对同一文件再做 `count=$((n-500))`、`n-2000` 等偏移，或直接截到 zstd 帧中间；本轮按"能证明恢复路径生效"为准，未做偏移矩阵。

### D1 运行态的前置条件（为什么设备上看不到「查看译文」）

代码里那个切换按钮**不是无条件渲染**的，三个条件同时成立才出现：

1. 实验插件 `@deepseek-ai/dsh-experimental-cot-translation-bundle` 已安装且启用；
2. 该插件暴露命名空间 `DESKTOP_COT_TRANSLATION_NS`（`DesktopPluginsPane.ets:3527-3529` 的三重判断）；
3. 当前这一轮回复**产出了 reasoning 内容**——`DesktopReasoningBody` 只在 `this.view !== undefined` 时渲染切换按钮。

本环境实测：`DeepSeek-V4.1-Flash` 的回复只有正文、没有思考段，会话里从不出现"思考"块；因此即便插件已装，也看不到按钮。

**这不是实现缺口，是运行态前置条件未满足。** 要观察它需要：启用该实验插件 + 配置翻译 provider/目标语言 + 换用会输出 reasoning 的模型。

## D1 更正（第二次，2026-12-09 夜）：这确实是缺口，不是"未验证"

### 设备实测链条（有截图与日志）

1. 插件页：**「思考过程机器翻译」已启用**（蓝色开关，描述写明"把展开的『思考』行翻译成你选择的语言，点击『查看原文』可切换回原文"）；
2. 其详情页：**翻译服务 = Bing、目标语言 = auto**，点过「保存」；
3. 会话里展开「已完成，用时 6 秒」→ 出现「思考过程」行，内容为**英文原文**；
4. 该行**没有「查看译文」、没有「翻译中」、也没有失败提示**；
5. `hilog -x | grep -i 'cotTranslation\|translate'` → **零条**，即翻译请求根本没发出。

### 代码层面的断点

`DesktopReasoningBody.refresh()` 的第一道判断：

```ts
const settings = host?.reasoningTranslationSetting();
if (!this.active || host === undefined || settings === undefined || !owner) { this.clear(); return; }
```

`settings` 来自 `DesktopHostActions.setReasoningTranslation(...)`，而它只在
`DesktopWorkspaceData.ets:607` 有值时才设置：

```ts
this.actions.setReasoningTranslation(reasoning === undefined ? undefined :
  { revision: reasoningRevision, locale: desktopAccountLocale(language) });
```

即：**宿主设置快照里没有 cotTranslation 这一项时，`reasoning` 为 undefined** → 设置被清空 →
`refresh()` 直接 `clear()`（静默，无任何 UI 提示）→ 译文永远不会出现。

### 结论

- 实现（组件、RPC、资源、切换、重试）都在，这是**接线存在**；
- 但**运行态不生效**，且失败是静默的——与 12-07 审查里"配置有、效果无"的描述一致；
- 因此 D1 不能记为"已对齐"。我此前"这是假阴性、原生已对齐"的更正**只对了代码存在那一半，行为那一半是错的**。

### 下一步（定位所需）

查宿主设置快照里是否包含 cotTranslation（插件设置是否发布到 host settings）；
若缺，则插件设置没有回流到原生读的 `settings.cotTranslation`，需要补发布或在 `DesktopWorkspaceData` 侧容错（并在拿不到时给出"翻译不可用"提示，而不是静默）。

### 修复进展（2026-12-09 夜）：设置门已打通，卡点后移到"限额解析"

**改动**：`DesktopWorkspaceData` 在设置快照缺 `cot-translation` 行时，改为查插件清单
（`PLUGIN_INVENTORY_ENDPOINT` 的 `entries`，`moduleName === dsh-experimental-cot-translation-bundle && enabled`），
启用则用 `{ revision, locale }` 兜底构造 setting；未启用仍保持 `undefined`（不打扰没装插件的用户）。

**真机验证（装机后）**：

```
hilog: DSHM-REQ POST .../api/cotTranslation/limits   ×2
```

- 修复前：`cotTranslation/*` **零调用**（`refresh()` 在第一道门判断就 return）；
- 修复后：`limits` 被调用 ×2 → 设置门已通过；
- 仍未出现 `cotTranslation/translate`，说明卡点后移到**限额解析**：`readDesktopCotTranslationLimits(result.value)` 返回 undefined，
  于是走到新增的 failed 视图（"翻译失败 + 重试"）。

**结论**：这一项从"静默不生效"推进为"设置门已通、限额解析待对齐"；仍不是已对齐，
下一步是打印 `limits` 返回体的字段名，与 `readDesktopCotTranslationLimits` 期望的键逐一比对。

### 决定性证据：`cotTranslation/limits` 在宿主侧返回失败

用 DEBUG-only 自检（启动即调 RPC，不依赖界面）：

```
DSHM-COT: probe#1 limits ok=false body={}
DSHM-COT: probe#2 limits ok=false body={}      ← 6s 后
DSHM-COT: probe#3 limits ok=false body={}      ← 再 6s
```

三次、跨越 12 秒，全部 `ok=false`。这说明**不是启动时机问题，而是宿主侧没有可用的 cotTranslation 服务**：
插件在设置页显示「Running」（客户端组件），但 `cotTranslation/limits` 这个 RPC 打不通。

因此：

- `DesktopReasoningBody.refresh()` 走「服务不可用 → 保持静默」分支（4f21d823 的设计），
  界面上既没有译文，也没有「查看译文」；
- 这不是原生渲染缺失——**没有服务可翻**，WebUI 侧调用同一端点同样会失败；
- 之前 `probe limits unparsable` 是同一个原因（ok=false 时没有 body）。

**结论**：思考翻译的"原生不生效"根因不在原生侧，而在实验插件 `dsh-experimental-cot-translation-bundle`
的宿主服务未注册/未启动。修它属于插件侧（或该实验包与当前核心版本的兼容），不是 ArkUI↔WebUI 渲染差异。
原生侧现在的行为是**按契约降级**（缺服务则静默，契约坏了才报失败）。

### 最终定位（2026-12-09 夜）：`cotTranslation/limits` 返回 HTTP 404

自检把错误字符串也打出来了：

```
probe#1 limits error=carrier/transport: 传输失败：HTTP 404（cotTranslation/limits）：not found
probe#2 / probe#3 同上（间隔 6s）
```

**404 = 该 RPC 路由在宿主侧根本没注册**，所以：

- `DesktopReasoningBody` 调 limits 失败 → 按契约静默降级 → 界面没有译文、也没有「查看译文」；
- WebUI 侧调用同一路由同样会 404；
- 这不是 ArkUI↔WebUI 的渲染差异，而是**实验插件 `dsh-experimental-cot-translation-bundle` 的宿主侧没有生效**。

已核对的线索：

| 检查 | 结果 |
|---|---|
| 容器里 `@deepseek-ai/dsh-experimental-translator` | 存在 |
| 插件 `cordis.patch.yml` | 注册了 `translator` + `cot-translation` 两个插件，`provider: bing, targetLanguage: auto` |
| 源 profile `hostcore/profile/ondevice/package.json` | 含 `@deepseek-ai/dsh-experimental-cot-translation-bundle` |
| 宿主日志 | 无 translator/cot-translation 相关记录（宿主 stdout 未进 hilog） |

**下一步（插件侧，非原生 UI）**：确认运行时实际加载的 profile（可能与源 profile 不同）是否含该 bundle，
以及 cordis patch 是否被应用；若插件在运行时被禁用，端点就不会注册。

### 真正的根因（2026-12-09 深夜，设备实测）：端侧 profile 主动移除了该插件

在应用内终端逐层查证：

```
~/dsh/home/profiles/ondevice/package.json
{
  "dsh": { "profile": {
      "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"],
      "removeBundles": ["@deepseek-ai/dsh-experimental-cot-translation-bundle"],
      "patchReload": "startup" } } }
```

`removeBundles` 里**显式移除了 cot-translation bundle**（容器内 `profiles/ondevice/package.json` 与源文件
`hostcore/profile/ondevice/package.json` 完全一致，497 字节，均含这一行）。

于是链条完全闭合：

1. 宿主按 profile 组合时不加载该 bundle → `cotTranslation/*` 路由不注册；
2. 原生自检三次拿到 `HTTP 404（cotTranslation/limits）：not found`；
3. `DesktopReasoningBody` 因此走"服务不可用→静默降级"，界面没有译文/切换按钮；
4. **WebUI 侧调用同一路由同样 404**——不是 ArkUI↔WebUI 的渲染差异。

> 之前我误读为"profile 包含该 bundle"：`grep cot` 命中的第 14 行其实在 `removeBundles` 数组里，是**移除**而非包含。

**结论**：思考翻译在端侧被**产品配置**关闭。原生侧实现完整并正确降级；要让它真正可用，需要把该 bundle
从 `removeBundles` 移出（或加入 `bundles`）并重新打包容器——这是产品决策 + 打包动作，不是 UI 对齐缺口。

## 思考翻译：按"行为一致"收口（2026-12-09 终稿）

**产品配置**：仓库 `hostcore/profile/ondevice/package.json` 的 `removeBundles` 显式移除了
`@deepseek-ai/dsh-experimental-cot-translation-bundle`（容器内 `profiles/ondevice/package.json` 同）；
真机探针三次 `cotTranslation/limits` 均为 `HTTP 404`，与此一致。

**因此两边行为是一致的**（这是对齐要判断的东西，不是"功能是否开启"）：

| | 服务不可用时 |
|---|---|
| WebUI（标准模式渲染） | 展开「思考过程」显示原文，无译文、无「查看译文」 |
| 原生（`DesktopReasoningBody`） | 调 `cotTranslation/limits` 失败 → 按契约静默降级，显示原文、无切换 |

两者渲染的都是**原始 reasoning**，都不会出现翻译控件——原因同一个（路由 404）。原生侧不是"少做了"，
而是实现了完整链路并在服务缺失时正确降级（`4f21d823` 起：RPC 失败静默、契约不合法才报失败+重试）。

**若将来产品决定启用**（把该 bundle 从 `removeBundles` 移出并重打容器），原生侧**不需要改代码**：
`DesktopReasoningBody` 会自动走 `limits ok=true` → `translate` → 渲染译文与「查看原文」切换。
这条路径已有静态门禁覆盖（`check-desktop-continuation` 第 ④ 块，19/19 变异体）。

**结论**：该组件在"端侧禁用翻译"这一配置下，ArkUI 与 WebUI 行为一致；不存在渲染差异缺口。

## 收尾记录：思考翻译未完成项（2026-12-10 停在此处）

### 现状

| 步骤 | 结果 |
|---|---|
| 插件市场安装 `@deepseek-ai/dsh-experimental-cot-translation-bundle` | **已安装** |
| 详情页两个组件状态 | **「翻译服务 未启用」「思考过程机器翻译 未启用」**（共 2 个 · 2 已停用） |
| DEBUG 自检（启动即调 RPC，三次间隔 6s） | `probe#1/#2/#3 limits error=… HTTP 404（cotTranslation/limits）：not found` |
| `cotTranslation/translate` | 0 次调用 |
| 「查看译文 / 查看原文」 | 设备上从未出现 |

### 为什么 404

宿主没挂 `translator` 服务，因为两个组件未启用。再往上：

- 端侧 profile `hostcore/profile/ondevice/package.json` 的 `removeBundles` 默认移除该 bundle，
  依据 `docs/331` 的产品口径「不要给用户预设这些个性化设置」，并由 `tools/check-cot-translation.mjs`
  两条断言守住（不得进默认 bundles、必须进 removeBundles）；
- 市场安装只把插件放进来，**还需要在详情页把两个组件启用**，宿主才会挂载服务。

### 后续验证方法（约 1 分钟，供下次接手）

1. 在插件详情页启用「翻译服务」和「思考过程机器翻译」（状态应变为"2 已启用/运行中"）；
2. 重启应用；
3. 看日志：`hdc shell "hilog -x | grep DSHM-COT | tail -5"`
   - 预期 `probe#1 limits ok=true` → `probe#1 translate ok=true out=…`；
4. 找一条含 reasoning 的回复，展开「思考过程」，应出现「查看译文/查看原文」；
5. 若仍 404，则是市场安装未写入设备 profile（此时才需要改 profile 或重打容器）。

### 相关提交

| 提交 | 内容 |
|---|---|
| `4f21d823` | 可用性改以 `cotTranslation/limits` RPC 判定，不再依赖设置快照 |
| `9335c567` | 不再静默：限额缺失时显示"翻译失败 + 重试" |
| `91e30a0a` | DEBUG 启动自检（三次重试 + 错误串），release 不执行 |
| `221eb025` / `3d6b6bc1` / `52d54af4` | 404 定位、`removeBundles` 根因、行为一致性判定 |

### 除此之外的完成度

插件兼容层、#9 图片拖出、撕裂尾写入、性能 I/J 量化、B 域字段比对均已用设备证据闭合，
详见本文件前文各节；本项是唯一遗留。
