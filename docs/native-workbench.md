# 原生工作台入口对照

桌面档的 ArkUI 主工作台与官方 WebUI 可以连接同一个宿主。下表列出原生入口和仍由 ArkWeb 或系统浏览器处理的入口。实现见 [桌面工作台](../entry/src/main/ets/pages/DesktopWorkspace.ets)和[切换位置的映射](../entry/src/main/ets/desktop/DesktopWorkspaceHandoff.ets)。

| WebUI 入口 | 原生工作台入口 | 有意留在 Web / 当前边界 |
|---|---|---|
| 设置：通用、模型、Agent 预设、插件、账号、云同步 | 侧栏或左下角菜单的「设置」打开原生设置浮层；分区按 handoff 表对应：`general`→`settings.general`、`models`→`settings.models`、`agent-presets`→`settings.presets`、`plugins`→`settings.plugins`、`account`→`account`、`dshm-cloud-sync`→`dshm-cloud-sync` | 通用设置打开期间会跟随同一宿主的个性化推荐和会话日志变动。原生设置标题栏的「在 WebUI 打开」直达当前已映射分区。原生与 WebUI 互跳时保留当前分区。映射表之外的设置分区仍在 WebUI 兼容模式中使用 |
| 远程连接 | 设置中的原生远程连接分区提供地址、链接操作及可用的配对选项 | 应用内兼容 WebUI 采用桌面模式，远程连接入口保留在原生设置 |
| 账号：登录 / 退出、首次引导、余额与通知 | 左下角账号菜单直接登录或退出。退出前账号状态读取失败时提供重试与取消；原生引导、余额显示与账号通知 | 更多账号信息、用量与充值走系统浏览器；反馈问卷也由系统浏览器打开 |
| 插件与客户端槽位：列表、包、运行条目和市场 | 侧栏与设置里的「插件」进入原生管理页。运行条目可按模块或条目 ID 筛选，并显示宿主运行状态及启动诊断。运行条目和插件包的组件列表都显示运行状态，键盘切换开关后保留焦点；已支持的列表、详情与市场位置随切换保留。从安装列表的插件包或市场结果打开详情，再返回时恢复原滚动位置和入口焦点。从更多实验插件返回安装列表时，也会回到原来的「更多」按钮。市场详情的版本、兼容性和来源信息提供中英文案。取消市场列表里的安装确认后，焦点回到原「选择版本」按钮 | 插件清单、更多实验插件及包详情都可用「在 WebUI 打开」进入同一宿主的原版插件页，并保留当前位置。原版 WebUI 渲染插件注册的 React 界面 |
| 自动化任务 / 计划任务 | 原生任务页支持筛选、搜索、手动创建和查看投递记录。编辑器、规则及投递菜单提供中英资源 | 需要 Web 的任务界面通过 WebUI 兼容模式打开，筛选、查询、任务与记录位置随 handoff 保留 |
| 关于 / 开源组件声明 | 工作台菜单里的「开源组件声明」按需打开[随包声明面板](../entry/src/main/ets/view/AboutPanel.ets)；版本信息可在设置查看 | WebUI 顶栏的关于菜单保留版本和开源声明两个入口 |
| 独立会话子窗 | 带 `dshWindow=session` 的会话窗冷启动直接落原生工作台（页面判定见 `entryability/EntryAbility.ets` 的 sessionNativeWorkspace 分支），会话 id 由窗口参数给出；窗口内按同一宿主打开该会话，主工作台内的子智能体按父子会话地址打开，支持的切换可带上祖先链 | 原生侧目前只有通知与外部 want 会发起会话窗（`platform/src/main/ets/window/WindowRegistry.ets` 的 openSessionWindow / openRoutedWindow），应用内没有「在新窗口打开」入口，因为 WebUI 也没有该入口；缺少会话 id 或窗口不是 MAIN / SESSION 时仍保持既有 Web 兼容路径 |

## 第三方 WebUI 插件复核（2026-12-10）

在 MatePad Edge 的独立 DSHM 调试应用中，通过原生插件页安装并启用原版发布包。

| 插件 | 版本 | WebUI 兼容模式实测 |
|---|---|---|
| Better Sidebar | 0.33.0 | 从原生包详情进入 WebUI，保留 Better Sidebar 详情。打开原版设置中的「侧边卡片」，确认渲染说明和侧边栏工具开关。 |
| 深海女仆工坊（Maid Atelier） | 0.2.0-alpha.1 | WebUI 插件页显示原版的装饰边框、侧栏插图和按钮样式。 |

插件继续使用原版 WebUI 的 React 和 DOM。原生工作台负责插件管理和跳转。

### 第三方插件扩展覆盖矩阵（2026-12-11）

按注册接口家族汇总已验收范围；具体步骤、版本及边界见下方对应小节与证据目录。

| 扩展家族 | 当前覆盖与代表样本 | 状态 / 待验边界 | 证据 |
|---|---|---|---|
| 设置分区与配置字段 | `settings.section.view`、General 子项与 Host schema；Better Sidebar 0.33.0 原版设置写入/复位；第三方 `settings.section` 镜像进原生导航 | 代表性分区和字段已验；未声称覆盖所有自定义设置页、字段类型和持久化后端。**第三方 `settings.section` 已进原生外层导航（2026-12-13）**：插件面（`mode=settings`）把原版分区目录（只收外部模块）报给宿主，宿主按 host origin 持久化，设置壳镜像成 `plugin-section:<id>` 条目，点进去用 document-start 的 `presetSection` 直达原版分区。真机读数：本 Host 4 个第三方分区（命令与技能 / 桌宠配置 / 费用 / 皮肤管理）全部进导航，点「费用」「桌宠配置」都直达原版正文；`force-stop` 冷启后导航第一拍四项齐全（由冷启自举面读一份，不用先手动进「插件接口」）；停用 `@homily/dsh-quick-launcher` 后它的条目从目录与导航消失、重新启用后回来（A/B）；设置壳开着时这条启停会当场刷新（停用 5 秒内消失、启用 6 秒内回来，不用关掉再开）。冷启会回到上次停的设置分区（含第三方，启动约 1.2 秒后打开；本次启动带显式目标时不抢，见下节）。宿主侧确实没有分区清单可枚举——`settings/describe` 只有配置命名空间，`pluginManager/listBundles` 的 row meta 只有 title/description | [`third-party-settings-sections`](../dist/acceptance/20261211-third-party-settings-sections/) · [`native-plugin-settings-refresh`](../dist/acceptance/20261211-native-plugin-settings-refresh/) · [`settings-sections`](../dist/acceptance/20261213-settings-sections/) |
| 插件自带配置页 `plugins.bundle.config` | 原生插件详情动作行「原版配置」→ `plugin-config` 面（stock 插件管理器渲染该包的配置区块） | 正样本 `dsh-cost-meter@1.9.111` 原版配置页整块可交互（切标签、滚动、关闭横幅），负样本 `dsh-pet@0.4.14` 报原生空态；Host 停用该 bundle 后同一入口转空态、重新启用即恢复；冷启后两个样本都能再次打开。不带 `[data-plugin-config]` 包裹的 `plugins.detail.section` 仍只在原版 WebUI | [`plugin-config`](../dist/acceptance/20261213-plugin-config/) |
| 主区与侧栏导航页 | `sidebar.panellist` / `main`；`@dr-co/dsh-skills` 0.1.2 与 `dsh-skill-mcp-panel` 2.4.0 原版页面；cordis 插件的自定义客户端页（`dyn/<pluginId>` 半包） | 两款原版分别在 ArkUI 显示；2.4.0 在同一真机 Host 对照普通 WebUI，导入、停用、冷启动恢复和读回通过。cordis 自定义客户端页已按 `dyn/<pluginId>` 定向接入主区：目录只留该半包注册的面板，没匹配只报等待、**不回退**到别的插件面板；审批态（带 `requestId`）仍走 WebUI。真机正向待宿主上有 cordis 动态包（当前 `dynamicCordisRunner/inventory` 为空），本轮只验了常规插件面板无回归 | [`original-skill-mcp-panel`](../dist/acceptance/20261211-original-skill-mcp-panel/) · [`native-cordis-client`](../dist/acceptance/20261212-native-cordis-client/) |
| 右坞与会话视图 | `sidebar.right.pane.tab`、`conversation.view`、SessionPanel、会话标题栏工具；Better Sidebar 0.33.0、Stats 0.2.3-alpha.3、Forge | 代表性页签、会话视图和面板已验；并非每个页签控制器或多窗格动作都由一个样本覆盖。**第三方右坞页签 2026-12-13 取得正向读数**：原生坞的「原始插件面板」页签里，**页签条本身是原生的**（`sections` 投影，key `desktopNativePluginSurfaceSection-*`），正文由 `right-dock` 模式把 stock 右坞面板铺满；第三方页签（`dsh-workflow-canvas` 的 `workflow`、`dsh-pet` 的 `pet-chat`）与 stock 页签同列，可显示、可切换、冷启恢复，入口严格跟随 bundle 启停。**标签来源同日收口**：优先取本会话已开页签的 `TabRecord.title`，再取定义标题；只认真实地址的类型（`changes-review`）不再以 `sidebar://<kind>` 形式混进页签条，也不再留下点了没反应的坏入口（详见下节）。该类型的“已开页用真实标题”设备样例目前被端侧 git 工具链阻断（`dsh-workspace-changes` 只对 git 仓库快照，端侧 `git=缺`），只有门禁读数 | [`native-dock-tab-menu`](../dist/acceptance/20261211-native-dock-tab-menu/) · [`native-conversation-views`](../dist/acceptance/20261211-native-conversation-views/) · [`native-session-panel`](../dist/acceptance/20261211-native-session-panel/) · [`cross-plugin`](../dist/acceptance/20261213-cross-plugin/) · [`dock-labels`](../dist/acceptance/20261213-dock-labels/) |
| 侧栏菜单与会话详情 | `sidebar.panellist.actions`、`sidebar.workspaces.session.menu.item`、`contextMenu.content`、`sidebar.session.row.leading/trailing/hover`；原版/结构化菜单、侧栏「更多」、按需会话详情、行内扩展投影 | 菜单、按需详情已验；native row 的扩展为**单行侧挂卡**（悬停 / 键盘焦点 / 行菜单打开的那一行，在侧栏右缘之外、与行同高出一张卡，宽 200–320vp、高取页面实测且 ≤420vp，有内容时整卡可交互）；卡不出现是**正确判定**而非渲染缺陷（内置 18 个插件零注册行内三槽，QA 宿主 104 个已装客户端插件里只有 `@deepseek-ai/dsh-client-ui-schedule` 注册 leading / hover 且无 active 日程即返回 null，trailing 零注册），合成日程点亮即 0.9 秒翻 ready；真缺陷是 `.enabled(false)` 连带冻住卡页加载，已收口；无 hover 时的常驻 leading 仍无投影，卡内点击不改原生选中，插件行内内容本身没有可点控件 | [`sidebar-inline-actions`](../dist/acceptance/20261211-sidebar-inline-actions/) · [`native-sidebar-session-details`](../dist/acceptance/20261211-native-sidebar-session-details/) · [`native-sidebar-more`](../dist/acceptance/20261211-native-sidebar-more/) · [`native-sidebar-row`](../dist/acceptance/20261212-native-sidebar-row/) |
| 会话消息与新会话扩展 | assistant actions/card/render、`conversation.chat.turnTail`（轮次尾部扩展，与消息动作同一张原版卡）、`user-before`、`conversation.hero.options`；Message Feedback、Forge 与合成扩展 | 代表性消息目标、Host 回执、空态与失效目标已验；轮次尾部与消息动作同属原版 `TurnTailNodeView` 的根 `[data-turn-tail]`，原生按需卡两段一起投影（stock 已算好的 `tail` 不重算）；不替代其余消息槽逐一核验。**hero 面的预设写回 2026-12-14 已读（平板 QA 包）**：hero 行原生预设选择器（`desktopAgentPresetPicker '标准模式'`）点「创造模式」后，`session/list` 里绑定空白会话 `session-3fb77a4f…` 的 `projections.values.agentPreset` 由 `standard` 变 `cordis`（全量比对唯一变化），宿主重启后仍保持；`settings/describe` 的 `agent-preset-registry` 是 `{}` ⇒ 落点在**会话投影**而不是全局设置。取数坑：hero-options 浮层打开时会吃掉对原生预设选择器的点击，必须先关浮层（`关闭`）再点。 | [`native-assistant-actions`](../dist/acceptance/20261211-native-assistant-actions/) · [`native-action-card`](../dist/acceptance/20261211-native-action-card/) · [`native-user-before`](../dist/acceptance/20261211-native-user-before/) · [`native-hero-options`](../dist/acceptance/20261211-native-hero-options/) · [`turn-tail-card`](../dist/acceptance/20261212-turn-tail-card/) · [`hero-writeback`](../dist/acceptance/20261214-hero-writeback/) |
| 输入区、命令与文件交接 | `conversation.input.dock`、`conversation.input.overlay`、`conversation.input.right`、`conversation.input.left`（两侧插件槽共用一套挂载与预留位，见下节）、`inputTriggers` 结构化 `@` 候选、原版命令菜单与 `/file`、文件动作/查看器；Quick Launcher 0.3.0、Context Orb 0.1.1、File Mention 0.1.16 | 左槽真机只到「零贡献者 ⇒ 零宽不出」与「右槽无回归」：`com.dshm.dshmstartupqa` 覆盖安装后右槽 `[1628,1614][1931,1667]` 仍在、`desktopComposerInputLeft` 不出现，设备下发的原版 conversation 模块带左槽补丁；正向内容要等 cordis 动态包或新原包。其余同下：Quick Launcher 原版文本插入、启停和重启恢复通过 MatePad Edge QA；两插件 8+9 个 npm 发布文件 SHA-256 与官方包一致。停用 Quick Launcher 后连续两次长会话冷启分别在 24.565/24.260 秒仅显示 Orb；启用后 24.813 秒两控件在位。Context Orb 估算约 717K 并保留尾部。原生 A/B 插入、回访、冷重开及 session history 校验通过。隐藏期间首次加载超时误销毁已修正，恢复按当前 Host/session 并在文档缺失时有界重试。File Mention A/B 回填、引用保留、bundle 停用和重启用已验。`conversation.input.right` 的通用挂载、一次性提交令牌与草稿保护已实现并通过门禁/签名构建。真机正向已补：重装 `dsh-continue-button@1.0.0` 后右槽药丸在原生工具栏上屏、预留矩形 `[2122,1856][2324,1909]`、提交经冻结链并在缺 provider 时立即失败（零模型调用、草稿不动）。铅笔内联编辑已修通：点铅笔进编辑并持有焦点，键入、Esc 取消、点原生区失焦保存、重启后 `localStorage` 持久四项均真机通过；未参与开发的原版 `dsh-editable-send@1.0.1` 在同一右槽也能进编辑并持有焦点。**当前构建（`da9b3ef5`）复跑 A/B 精确隔离**：右槽 `[1440,1615][1742,1668]`（302×53，继续 + QA-TAB2）→ 停用 `dsh-continue-button` 后 8 秒缩到 `[1611,1615][1742,1668]`（131×53，只剩 QA-TAB2）→ 重新启用 10 秒回到 302×53，全程 `session/prompt` 计数为 0（零发送、零模型），冷启后仍是 302×53；两款原包 tgz 的 SHA-256（`6478c13c…` / `e6325e6e…`，见证据）与上一轮逐位相同。**仍待验（2026-12-13 复核，附阻塞原因）**：`busy` 要用 mock provider 起运行态，而 `dsh-token-saver-plugin` 即使启用，`session/selectModel` 对 `token-saver-local` / `token-saver-mock` 都报 `model-unavailable`，起不了 mock 回合；`IME 预览` 要真实输入法组合，`uitest uiInput keyEvent/text` 注入的是**已提交文本**（`keyEvent 2017` ×2 直接落成 `aa`），造不出 `getPreviewText()` 非空——纯文本草稿也不能拿去点『继续』，守卫若不生效就会真的发给默认模型；`过期动作` 依赖两段式捕获/提交，UI 没暴露这个入口。三条都建议先在守卫上补一条只读诊断（capture 被拒时记原因）再验——**这条已落地**：`[dshm-input-right] capture refused: <代号>` 上机实测到 `attachments` 与 `references` 两条，只差 `busy` / `imePreview` 的触发条件。`references` 与 `attachments` 两条已有判别性读数（见下两节，`attachments` 现在还能直接读日志原因）。左槽在当前构建冷启后仍零宽不出（`desktopComposerInputLeft` 不存在），右槽 `[1727,1085][2029,1138]`（约 302 宽）在位。另：早前记的「`keyEvent 2055` 清不掉草稿」是假负例——输入区有焦点时 `2055` ×2 能把草稿清空。Input History 原包已验（无可见控件；原生提示历史承接按键行为，见下节），命令面已转正（输入卡「+」面板里的 stock 命令真打到 Host 并回写会话，见下节），附件与任意 React overlay 仍待验；插件自己的 localStorage/IndexedDB 历史不被原生发送喂到 | [`native-composer-dock`](../dist/acceptance/20261211-native-composer-dock/) · [`native-command-menu`](../dist/acceptance/20261211-native-command-menu/) · [`original-file-viewer`](../dist/acceptance/20261211-original-file-viewer/) · [`native-inline-file-actions`](../dist/acceptance/20261211-native-inline-file-actions/) · [`native-file-mention`](../dist/acceptance/20261211-native-file-mention/) · [`native-input-overlay`](../dist/acceptance/20261212-native-input-overlay/) · [`native-input-right`](../dist/acceptance/20261212-native-input-right/) · [`native-input-history`](../dist/acceptance/20261212-native-input-history/) · [`slot-ab`](../dist/acceptance/20261213-slot-ab/) · [`input-command`](../dist/acceptance/20261213-input-command/) |
| 皮肤、主题与 DOM/CSS | Maid Atelier 0.2.0-alpha.1 + Skin Manager 0.2.0-alpha.1；当前映射的背景、标题装饰、侧栏角饰/挂饰、输入蕾丝与「侧栏花边」偏好；未适配样本 `@smalltailqwq/dsh-client-ui-skin-deep-whale-manager` | 同 Host 原版设置开/关、全窗 WebUI 读回、冷重启持久及已有原生窗双向更新均已验；变更后短采样保留原版皮肤选择逻辑。**未适配样本（2in1，2026-12-12）**：能加载、不注册设置分区、**原生侧栏/顶栏/输入区三点像素与它开关前后逐位相同**——原生壳不在插件 DOM 里，不吃任意皮肤 CSS，这是预期边界而非缺陷；只有 maid 的 `--maid-*` 图形契约被映射。原生皮肤层已从"点名一个包"改成按模块名 `-skin-` 识别家族（fork/改名同样进探针），画不画仍由契约决定；本机 `DshDesktopSkin` 的 debug 日志采不到，皮肤绘制在本机没有可读信号。**字号族 2026-12-13 复测已贯通**：`ui-theme.fontSize` 14↔20 让原生 transcript 文本宽度按 20/14 精确变化（同节点 224→320 px），`terminalFontSize` 13↔20 让终端字高 19→29 px（20/13 的比例内），`codeFontSize` 11↔16 让 Markdown 代码块字高 15→22 px，字体族也 live（`textFontFamily` 空串→`monospace` 让 W/i 宽度比 4.15→≈1.0；`codeFontFamily` 同理 1.03→4.19），改回即回，宿主注入的 `--dsh-content-font-size` 同步变化（详见下节）；工具行吃正文 secondary 档、不吃 `codeFontSize`——与原版 `ToolRow.module.css` 一致，2026-12-13 已把原生工具行/组头/SkillRow 改成同一公式并取到真机读数（见「披露行与工具行的字号轴」）；重试行、轮次错误行、压缩检查点行与用户气泡的引用摘要行同属 secondary 档，继承历史分隔行同属 body 轴，均已取到设备读数（见「重试行与轮次错误行同属 secondary 档」「用户气泡的引用摘要行也接上 secondary 档」「继承历史分隔行回到 body 轴」「重试详情与轮次错误行的行高补齐」） | [`native-skin-lifecycle`](../dist/acceptance/20261211-native-skin-lifecycle/) · [`native-composer-skin`](../dist/acceptance/20261211-native-composer-skin/) · [`native-skin-preference`](../dist/acceptance/20261211-native-skin-preference/) · [`skin-arbitrary`](../dist/acceptance/20261212-skin-arbitrary/) · [`theme-font`](../dist/acceptance/20261213-font-injection/) · [`font-terminal`](../dist/acceptance/20261213-font-terminal/) · [`font-code`](../dist/acceptance/20261213-font-code/) · [`font-family`](../dist/acceptance/20261213-font-family/) · [`reference-summary`](../dist/acceptance/20261213-reference-summary/) · [`inherited-font`](../dist/acceptance/20261213-inherited-font/) · [`notice-lineheight`](../dist/acceptance/20261213-notice-lineheight/) |
| Host-only 行为与独立窗口 | `dsh-skill-mcp-panel` 2.4.0 的 Host 导入/启停/重启已验；`dsh-pet` 0.4.13 原版配置在 MatePad Edge 同 Host 生成独立桌宠窗并显示角色像素 | ArkUI「仅桌面」冷启动可见，关显示后销窗且截图无角色，再开后新窗/像素恢复；设备上原版插件管理器停用 bundle 后已开的桌宠窗也销毁，stock WebUI 同 Host 复验停用后无窗、Host Loader `enabled=false`。任意第三方 `window.open` 仍待验。透明不可触子窗当前回退到整窗命中，未宣称完全点击穿透、拖动或无闪；整段启动动画及首次启用后台调用量未测 | [`original-skill-mcp-panel`](../dist/acceptance/20261211-original-skill-mcp-panel/) · [`original-pet-display`](../dist/acceptance/20261211-original-pet-display/) · [`original-pet-bundle-lifecycle`](../dist/acceptance/20261211-original-pet-bundle-lifecycle/) · [`HANDOFF 待完成项`](HANDOFF.md) |
| Host 工具结果压缩 | `tools/post-execute`；`dsh-token-saver-plugin` 1.1.0 | MatePad Edge 同一 Host 下以原版 bundle 启停：on 的出站工具结果 7,274 字符 / 请求体 62,017 字节并带裁剪 marker；off 为 52,472 字符 / 107,418 字节且无 marker。普通 stock WebUI 的 off 与 ArkUI off 工具结果 SHA-256 一致；精确 tokenizer token 数未测 | [`original-token-saver`](../dist/acceptance/20261211-original-token-saver/) |
| 插件面新开窗（`window.open` / `_blank`） | 原版插件面里的外链（设置分区、主区面板、右坞页签） | 嵌入面开 `multiWindowAccess` + `onWindowNew`：显式 `setWebController(null)` 不建 ArkWeb 子窗（否则新窗渲染进程被卡住），只把 `http(s)` 交给系统外开桥，其它协议丢弃。**真机已验通**（主区原版面板里由临时探针发一次 `window.open('https://example.com/')`）：`platform/openlink: openLink ok: https://example.com/`，前台切到 `com.huawei.hmos.browser` 并显示 Example Domain；Web 节点数 1→1（无子窗），关闭面板再打开可重复两次；临时探针撤除后重装正式构建，同一路径不再出现 `openLink ok`。**「用户点链接」这条 2026-12-13 补上**：会话正文里放一条合成外链 `https://example.com/qa-window-probe`（上游 `MarkdownText` 渲染成蓝色下划线锚点），按 Host 的 `ui-chat.linkOpening` 做 A/B——`sidebar` 档点下去在**右坞原生浏览器页签**打开（`desktopBrowserAddress` / `desktopBrowserPage` 都显示该地址、前台仍是 DSHM）；改成 `new-tab` 档再点同一处，**系统浏览器** `com.huawei.hmos.browser` 前台显示 Example Domain（`uitest dumpLayout` 根节点首个子窗口即该 bundle）。设置改动被 ArkUI 即时读到，无需重载 Web 或重启；两档互切后写回 `sidebar`。**协议负样本已取（2026-12-13）**：会话正文里同样式放 `https://example.com/qa-window-probe`、`javascript:alert('qa')`、`about:blank`、`data:text/html,qa` 四条链接（回环文本 mock 返回 Markdown）。正向对照：点 https 那条 → 右坞浏览器页签打开，`desktopBrowserAddress` / `desktopBrowserPage` 都是该地址（当前 `ui-chat.linkOpening` 走 sidebar 档，不新开系统窗）；同页点另外三条 → 右坞地址与页面逐字不变、窗口列表没有浏览器外开 ⇒ 三种协议都没被当成可打开目标。代码口径：`desktopBrowserAddress()` 只放行 `http:`/`https:`，其余返回 `scheme`（文案「只支持 HTTP 和 HTTPS 地址。」），调用点弹 toast 且不导航。**拒绝已可日志证（2026-12-13）**：`openConversationLink` 在拒绝分支加 `hilog.warn`，同页五条链接逐条点，`javascript:` / `about:` / `data:` / `file:` 各落一条 `open link refused problem=scheme href=…`（`file:///…` 也走同一分支，只记问题码与截断后的地址），https 那条零拒绝行且右坞开在该地址 ⇒ 从「右坞没变」这种间接读数升级为直接读数。toast 自身的像素 / a11y 仍捕不到，记作量具限制；**手机壳同类分流已取首份读数（2026-12-13）**：手机上装的是 entry 壳（本机 build-profile 没有 phone 模块，`bm dump` 只有 `entry` + `hostruntime`），会话正文同样五条链接——点 https 走系统浏览器；`javascript:` / `about:` / `data:` / `file:` 四条点下去页面停在原处、不导航也不开浏览器，但手机壳垫片对非 http(s) 直接 `return`、`hilog` 没有拒绝行 ⇒ **行为安全、缺可观测留痕**；真机壳（phone 模块 HAP）已在同一手机上装起来（用户批准卸载 QA 包后重装；`bm dump` 是 `phone` + `hostruntime`，界面是手机形态：抽屉 + hero + 全屏会话），但手机壳的设置里**没有远程连接入口**（只有 通用设置 / 模型 / 插件管理 / Agent 预设），拿不到 RPC token ⇒ 手机壳上的链接点击还没法用合成消息驱动；两份壳的 `OPEN_LINK_SHIM_JS` 在功能路径上逐字相同（非 http(s) 直接 return、不投递桥、不打日志），差异只在注释。内容区 `WebApp` 自身仍丢弃 `window.open`（不在本次范围） | [`surface-window-open`](../dist/acceptance/20261212-surface-window-open/) · [`window-face`](../dist/acceptance/20261213-window-face/) · [window-negative](../dist/acceptance/20261213-window-negative/) · [link-refusal-log](../dist/acceptance/20261213-link-refusal-log/) |
| 未适配样本 #2（右坞页签类）`dsh-workflow-canvas@1.7.5` | 注册 `sidebar.right.pane.tab` 的第三方画布（README 自述 docked in the right sidebar；engines ≥0.2.2-rc.1 <0.3.0-0、无 peer） | `installBundle` 直装 → 冷启。**2026-12-13 复核（正向，收口此前"画布本体没出现"）**：原生坞里打开「原始插件面板」页签（承载 stock 右坞面板，`right-dock` 模式把 `[data-sidebar-right-panel]` 铺满），页签条自带 Workflow 入口；点开后画布本体正常渲染——工具条 `+ 子代理 / + Lead / + 条件 / + 循环` 与同步、模板、预设、三张节点卡片、缩放 38%、底部「画布」。同条页签条里 `dsh-pet` 的「桌宠对话」切过去是它自己的原版聊天面（标题「蓝毛小女仆」、人设 / 选择 / 记忆板 / 刷新 / 清空历史、空态与输入框）。**入口跟随 bundle 启停**：停用 `dsh-workflow-canvas` 后页签条里的 Workflow 消失，重新启用立刻回来；`aa force-stop` 冷启后会话、坞、两个第三方入口全部恢复。⇒ 上一轮的"两边都没看到页签"是**只按了会话头右坞开关、没有打开承载 stock 右坞的那个坞页签**，不是右坞不渲染；该条旧结论作废 | [`unadapted-canvas`](../dist/acceptance/20261212-unadapted-canvas/) · [`cross-plugin`](../dist/acceptance/20261213-cross-plugin/) |
| 开发期未适配原版样本 `dsh-cost-meter@1.9.111` | 从未参与适配的第三方插件（manifest 自述兼容 dsh 0.2.3-alpha.3） | `installBundle` 直装原包（连带 `acorn`）→ 冷启。**三项读数**：能加载 ✔（`include:cost-meter` enabled、fiber Running）；能显示原版 UI ✔（首启弹出它自己的「按需设置费用显示…」浮层 + 「知道了」，ArkUI 没为它写过一行代码）；能改变原生区域 ✔ 部分（原生「已安装插件」列表多出「费用计量 (dsh-cost-meter)」一行且开关为开）。**它的 `settings.section`（插件文案里的「设置 → 费用」）可达**：原生设置导航里不列（固定 15 分区，映射表 `DESKTOP_SETTINGS_SECTIONS` 只认 7 个已知 id），但用设置面板右上「在 WebUI 打开」进原版设置页，导航里就有「费用」，点进去原版分区完整渲染（概览 / 计费统计 / 额度 / 用量 / 价格 / 显示 六个页签、今日 ¥0 / 本月 ¥0.0341 / 累计 ¥0.0341、渠道计费方式 `deepseek-account`）；余额挂件也出现在 WebUI 侧栏（余额 / 今日 / 峰谷时段）。（**2026-12-13 更正**：原生导航现在会镜像第三方分区——设置导航末尾的 `plugin-section:*` 一行，向下滚动可见；点开在原生设置壳里跑原版分区。当时记成「原生导航不镜像」是因为只在折叠线上方 dump，详见 `dsh-plugin-health` 那行的量具坑。）**第二款样本 `dsh-manage-session@2.1.4` 直接被宿主拒绝安装**（`ok:true` 但 `application:"failed"`，`dsh: installation rejected: … incompatible with dsh 0.2.3-alpha.3`，因为它的 peer 把 `@deepseek-ai/dsh-session` 钉在不含 0.2.3-alpha.3 的具体版本集里）——选样本前必须先读 `engines.dsh` / `peerDependencies`，否则会把上游不兼容误判成宿主缺陷 | [`unadapted-sample`](../dist/acceptance/20261212-unadapted-sample/) · [`plugin-install-guard`](../dist/acceptance/20261212-plugin-install-guard/) |
| 开发期未适配原版样本 #3 `dsh-plugin-health@3.3.0` | 注册 `settings.section#plugin-health` 与 `sidebar.footer.action#plugin-health-alert` 的原包（`engines.dsh` = `>=0.2.0-rc.0 <0.3.0-0`，unpacked 1.0 MB） | `installBundle {spec}` 直装（连带 `@deepseek-ai/dsh-plugin-market-index`、`@deepseek-ai/dsh-package-manifest`）→ 冷启（35 秒等自举面收尾）。**三项读数全绿**：能加载 ✔（`include:plugin-health`、`enabled=true`、`fiberPhase=active`，`listBundles` 42 项）；能显示原版 UI ✔（设置导航末尾多出「插件健康」，点开在原生设置壳里跑原版分区：页签 `插件健康 [1458,434][1594,495]`、标题 `[1015,654][1178,714]`、`重新扫描 / 检查更新 / 社区兼容表 / 日常检查 / 进阶诊断 / 开发验证`、`安装扫描：45 个包`、`升级预检 0.2.3-alpha.3`、`启动状态 运行中 220 / 清退失败 0 / 其他状态 34`）；能改变原生区域 ✔（导航 id `desktopSettingsSection-plugin-section:plugin-health`；同一次冷启后另有 4 个既有第三方分区 `command-launcher / pet-config / cost-meter / dsh-skins` 一起在列）。**量具坑（上一轮因此误判成 ✘）**：设置导航是滚动列表，20 项里后 5 项在折叠线下，不滚动只 dump 就只看到第一条 `plugin-section:command-launcher`；另外那个 1×1 冷启自举面（`PluginCatalogBootstrap`，`accessibilityLevel('no-hide-descendants')`）的分区节点会漏进 a11y（`desktopNativePluginSurfaceSection-*` 坐标 `[316,183]…`），点它并不是真实入口 —— 真实入口是设置导航里滚出来的那几行。`sidebar.footer.action` 的告警按钮仍未验（只在插件扫到问题时出），记为待验而不是缺口。**2 万步长会话复验（2026-12-13）**：`aa start --ps dshWindow session` 打开 `QA-LONG-400`（`asOfSeq` 20033）后，设置导航滚动同样镜像 5 个 `plugin-section:*`（含 `plugin-health [866,1330][1225,1406]`），点开原版分区照常渲染（标题 `[1262,719][1425,779]`、`安装扫描：45 个包`、`升级预检 0.2.3-alpha.3`、`启动状态 运行中 / 其他状态`）⇒ 插件发现与 UI 渲染不随 2 万步历史退化。**量具提醒**：会话子窗要先点一下窗内拿焦点再点侧栏「设置」，否则点击落到桌面、面板不开。 | [`cross-plugin-health`](../dist/acceptance/20261213-cross-plugin-health/) · [plugins-long-session](../dist/acceptance/20261213-plugins-long-session/) |
| 开发期未适配原版样本 #4（侧栏页脚类）`@kt11/dsh-deepseek-balance@0.2.1` | 注册 `sidebar.footer.action`（list、root 作用域、order 0）的原包（npm `dist.integrity` = `sha512-GV/byc53u00sYYeI63rnHZYVQg0VRQflp0Y7xeYfzPm72Z+tioT7dSBKMH7OgF+YvEXQ1PnCTMVokVhOtukO7Q==`，未改动），此前没有这一槽位的样本 | **三项读数**：能加载 ✔（走宿主原有 `pluginManager/installBundle` 的 pnpm 安装，`changed/enabled`、`application=applied`；清单里 `enabled:true` / `installed:true`、`rowId=deepseek-balance`、`entryId=include:deepseek-balance`，冷启后原版 WebUI 仍渲染）；能显示原版 UI ✔ **但只在原版 WebUI 壳**（同 Host 设置→「在 WebUI 打开」，侧栏页脚出现 `API 余额` `[460,1440][548,1468]` / `获取失败` / `DEEPSEEK_API_KEY 未配置` / `余额未知` —— 没配密钥，只有错误态，数值态未验）；能改变原生区域 ✔（2026-12-13 实现并真机复核：原生侧栏账号行之上出现**同一张原版宽卡** —— `API 余额 [350,1492][438,1520]` / `获取失败 [350,1530][782,1577]` / `DEEPSEEK_API_KEY 未配置` / `余额未知` / `更新于 18:46:59`，卡片宽 432 px = 侧栏内容宽，落在 `desktopSidebarFooterMenu [336,1661][796,1745]` 之上不遮挡）。实现要点：pack 补丁给 stock `.footerActions` 打 `data-dshm-native-sidebar-footer`，且只在该 companion 模式把槽位 `wide` 强制为真（原生侧栏始终展开，窄档只有无文本 `RailButton`）；companion 只藏 `#root`（详情弹层是 body 级 portal）、块宽取原生注入的侧栏宽度、祖先 `transform` 造成的外移用反向 translate 抵消；原生宿主**等宿主地址就绪再挂**（上一轮 `about:blank` fallback 的成因），命中区用 `responseRegion` 收到侧栏这一条。**生命周期与边界（2026-12-13 补齐）**：冷启恢复 ✔；`pluginManager/setBundleEnabled` 停用 ⇒ 卡片消失、宿主收成探测条 `[330,1574][2429,1658]`，启用 ⇒ 宿主回到 `[330,1377][2429,1658]` 且卡片文案回来；收起侧栏 ⇒ 整层撤掉（只剩主面），展开 ⇒ 复位；以上读数都在 `QA-LONG-400`（`asOfSeq 20033`）页面里取的，2 万步历史不退化。**详情弹层不是缺口**：点卡片出现 `missing session parameter` 的原版 WebUI 壳同时段**同样**出现（插件按 `sessions.currentProvideInfo` 取会话，本宿主版本不提供该字段）⇒ 原版同款行为。上一轮的试做与回滚见交接「续四十四」 | [`sidebar-footer-sample`](../dist/acceptance/20261213-sidebar-footer-sample/) · [`sidebar-footer-mount`](../dist/acceptance/20261213-sidebar-footer-mount/) · [`sidebar-footer-session`](../dist/acceptance/20261213-sidebar-footer-session/) |
| 开发期未适配原版样本 #5（composer 槽位探测类）`@dr-co/dsh-assistants@0.9.15` | 原包（`lib/client.js` 191,995 B）：注册 `settings.section`（id=…assistants、order 30、带 locale 字典）、`conversation.chat.node`、`conversation.chat.user.before`，并**按顺序探测**六个 composer 槽位（`hero.options → input.left → input.dock → input.overlay → composer.dock → input.activity`），命中第一个就在那里注册 `AssistantsPicker`；默认配置 assistants/users 为空 | **三项读数全绿**：能加载 ✔（`pluginManager/installBundle` → `changed/enabled`、`application=applied`；冷启 36 s 应用正常、页脚卡片仍在）；能显示原版 UI ✔（设置导航滚到底出现 `desktopSettingsSection-plugin-section:dsh-assistants [619,1259][978,1335]`，点开后在原生设置壳里跑原版分区：分段 chips `命令与技能 / 助手 / 桌宠配置 / 费用 / 插件健康 / 皮肤管理`、页签 `助手 / 虚拟用户 / 模型 / 助手分配 / 用户分配 / 记忆管理`、`保存 / 删除`、列表区 `暂无内容`）；能改变原生区域 ✔（原生设置导航新增 `助手 / 桌宠配置 / 费用 / 插件健康 / 皮肤管理` 一组，选中态落在「助手」）。**未覆盖→已补（2026-12-13）**：`AssistantsPicker` 在分区里建出 assistant `a-whmdgu` 后才画，hero 面（原版新会话选项）随即承载它：浮层里两个原版选择器 `нет [1516,920][1605,974]` / `[1619,920][1708,974]`，点开的下拉完整画在卡片**之外**、可直接选中（`🤖 a-whmdgu [1525,1041][1811,1091]` → 触发器变成 `🤖 a-whmdgu`、宽 89 → 202 px），第二个选择器同样可弹（`нет [1684,987][1970,1038]`）。**同类卡片的新坑**：marker 卡一旦是滚动容器（`overflow:auto` + `max-height`），插件的绝对定位浮层会被裁成一条——a11y 有节点、屏上不可见也点不到，必须 `overflow:visible`（`assistant-actions` / `sidebar-session-details` 两个同类卡片的**闭合态** 2026-12-14 已取真机读数（卡内子节点均在卡内、无底边截断；`assistant-actions` 卡 `[1470,871][1754,1030]` 子节点最大下边界 1013、侧栏详情卡 `[562,1455][1034,1641]` 子节点最大 1627），但**展开态浮层**仍无样本；侧栏详情入口从「不可达」修正为「可达但空」——`uinput -M -m` 悬停会话行后从行菜单进入原版详情，本机无注册者时宿主给原生空态「此会话暂无插件详情」，属正确判定而非渲染缺陷）。**仍未覆盖**：~~选择写回 Host 的落点~~ **已补（2026-12-14）**——hero 行原生预设选择器的写回落在**会话投影** `agentPreset`（`session/list` 可读，跨宿主重启保持）；插件侧 assistant 选择只读到 UI 文案变化，工具不在卡内、没有独立 settings 命名空间，Host 落点仍未定位。 | [`composer-dock-sample`](../dist/acceptance/20261213-composer-dock-sample/) · [`hero-popup`](../dist/acceptance/20261213-hero-popup/) |
| 插件详情 README（raw HTML） | 插件页详情里「详细介绍」的渲染 | 社区包 README 普遍是带 raw HTML 的 Markdown（`<h1 align="center">`、`<a href><img>` badge）。本机 `MarkdownRenderer` 不吃原始 HTML，修复前详情页把标签当正文吐出来（真机基线可见 `<h1 align="center">dsh-cost-meter</h1>` 与五条 `<a href=…><img …>` 原文）。现在渲染前先过 `desktopPluginDocumentText`：h1–h6 → `#` 标题、badge 链接 → Markdown 图片语法（alt 取原 alt、地址取原 src）、`strong/em/code/br` → Markdown 记号、`li` → `- `、`summary` → 加粗、其余标签剥掉；空输入原样返回。真机复跑（QA 身份构建 + 覆盖安装 + 冷启）后详情页不再出现标签原文，badge 变成图片块（远程图不加载，属渲染器既有边界） | [`plugin-doc-markdown`](../dist/acceptance/20261212-plugin-doc-markdown/) |
| 插件启停 / 升级生命周期 | 已挂载的原版面（输入浮层右槽、主区面板、设置分区）在插件清单变化后的表现 | 宿主 `onPluginManagerChanged` 的代号透传到插件面，面在**就绪后防抖 600ms 重载一次**，所以停用会真正收起、启用会回来。真机（2in1，`dsh-continue-button` bundle 停用）：右槽预留矩形 `303px → 132px`、亮像素 `1485 → 639`，日志三连 `manager changed` / `watch` / `reload mode=input-overlay` 齐全；重新启用后回到 `303px` / 1449。**开关口径要点**：UI 贡献由 **bundle** 级开关（`pluginManager/setBundleEnabled`，参数 `name`）决定；`setPluginEnabled`（参数 `id`）只影响插件条目，用它测 UI 收起会得到"没反应"的假负例。**升级路径已验**（第十三轮，`dsh-pet` 0.4.13 → 0.4.14）：原生详情页点「更新到 0.4.14」→ 确认 → 「已保存，重启核心后生效」；冷启后详情页与 `listBundles` 都变 0.4.14、bundle 仍启用、组件 `Running`，用插件公开路由把 `pets[main].display` 设为 `desktop` 后原版桌宠独立窗照常出像素（改回 `none` 即销窗），配置里的 memes 27 项 / animations 10 项未被写入覆盖。`pluginManager/updateBundle` 只接受**更高**版本（回退返回 `invalid-spec`），回退要走 `installBundle`。**多窗 / 多会话隔离已取首份正向读数（2026-12-13）**：会话子窗与主窗同开时，子窗按自己的 `dshSessionId` 打开会话、右槽在位，不恢复主窗的 last page，路由也不串窗（见下节） | [`plugin-epoch`](../dist/acceptance/20261212-plugin-epoch/) · [`plugin-upgrade`](../dist/acceptance/20261212-plugin-upgrade/) · [`multi-window`](../dist/acceptance/20261213-multi-window/) |
| WebUI 槽位契约 | 随包 WebUI 的全部官方槽位（`SlotMap` / `SlotFactoryMap`）→ 原生处理方式 | 契约文件 [`webui-slot-contract.json`](../tools/lib/webui-slot-contract.json) 由 [槽位扫描器](../tools/lib/webui-slot-surface.mjs) 从解包核心树生成，逐项分类为 `native`（写清原生模式）/ `webui-fallback`（写清为什么只能回退）/ `host-only`；未分类项门禁判红。当前核心 `0.2.3-alpha.3+dshm.28`：142 槽 + 18 工厂，原生 61 项、回退 99 项。门禁 [`check-webui-slot-contract`](../tools/check-webui-slot-contract.mjs) 还要求 `mode` 同时存在于宿主插件面与 ArkUI 侧；有核心树时与实时扫描结果全量对账（核心升级新增槽位会当场判红）。**台账漂移闸（2026-12-14）**：家族表已判「有原生承载面」的槽不许在台账里退回 `webui-fallback`，否则判红（八类变异体）；`sidebar.footer.action` 本轮由回退转正为 `native:sidebar-footer`（footer 模式两侧都实现、真机样本 `@kt11/dsh-deepseek-balance@0.2.1` 在，台账此前一直写着"整壳布局不承载"）。 | [`slot-contract`](../dist/acceptance/20261212-slot-contract/) |

### WebUI 槽位契约（2026-12-12）

原生工作台能不能承接第三方插件，前提是"WebUI 有哪些槽位"这件事有可核对的口径。此前只散落在各轮验收记录里，核心一升级就会漂：新槽位既不会报错，也不会出现在任何清单里，插件界面就这么静默丢掉。

- **单一真源**：[`tools/lib/webui-slot-contract.json`](../tools/lib/webui-slot-contract.json)。每条含 `id` / `kind` / `scope` / `owner`（哪个官方包贡献）/ `surface` / 可选 `mode` / `note`。
- **扫描口径**：[`tools/lib/webui-slot-surface.mjs`](../tools/lib/webui-slot-surface.mjs) 只读源码文本，不执行 TS。只认 `declare module` 里 `interface SlotMap` / `interface SlotFactoryMap` 的**第一层**条目——`owner`、`props` 这类嵌套对象里的同名键不是槽位（否则 `retainTab`、`keyProps` 会被当成槽位收进来）。值是类型别名的条目保留并把 `kind` 记成 `alias`，不静默丢弃。
- **分类口径**：`native` 只写**已有原生面且有验收证据**的家族；`webui-fallback` 的含义是"原生没有对应区域，但切到原版 WebUI 壳（同一 Host）仍然原样渲染"，因此对任何槽位都成立，不构成"已兼容"的声明。
- **重生成**：核心换版本后跑 `node tools/check-webui-slot-contract.mjs --write`。已有人工分类会保留，**新槽位落成 `unclassified`** 并让门禁判红，逼着分类，不给"默认通过"。
- **门禁判据**：[`tools/check-webui-slot-contract.mjs`](../tools/check-webui-slot-contract.mjs) 四类——①`surface` 在词表内且 `native` 必须带 `mode`；②`mode` 必须同时存在于 `hostcore/plugins/dshm-native-plugin-surface/lib/client.js` 的 `MODE_*` 与 `entry` 侧 `DESKTOP_NATIVE_PLUGIN_MODE_*`；③非 `native` 项必须写清理由；④有解包核心树时与实时扫描结果双向对账（少一条 / 多一条都判红）。`--self-test` 用五个变异体（篡改模式、删槽位、删理由、置未分类、核心多一个未登记槽位）验证判红。运行时槽位验收（static / synthetic / real DOM / device 四层口径、门禁命令与真机矩阵）见 [`slot-runtime-acceptance.md`](slot-runtime-acceptance.md)。
- **边界**：没有 `dist/core/work` 解包核心时只做契约自洽校验，对账一步打印"跳过"而不是假绿；槽位清单只覆盖**官方包**的 `SlotMap`/`SlotFactoryMap`，第三方插件自己新增的槽位不在其中（它们由插件间的真实契约决定）。


### 第三方插件的槽位贡献面（2026-12-13 设备实测扫描）

契约只说明"槽位有哪些"，不说明"哪个第三方插件真的在用"。本轮把 Host 实际下发的每个第三方客户端模块抓下来，按 `slots.register` / `slots.inject` / `renderFactorySlot` / `[data-slot="…"]` 四类命中统计了一遍（12 个第三方模块，核心 `0.2.3-alpha.3+dshm.28`）：

| 插件 | 注册的槽 | 只做 CSS 的槽 |
|---|---|---|
| `@sunshaobei/dsh-input-history` | `conversation.composer.dock`（组件 `return null`，仅作活动会话探针） | — |
| `@xiaozou-wine/context-orb` | `conversation.input.overlay`、`conversation.input.dock` | — |
| `@homily/dsh-quick-launcher` | `conversation.input.overlay`、`settings.section` | — |
| `dsh-pet` | `sidebar.right.pane.tab`、`shell.overlay`、`settings.section` | — |
| `dsh-workflow-canvas` | `sidebar.right.pane.tab` | — |
| `dsh-skill-mcp-panel` | `sidebar.panellist`（原生主区面板，见截图） | — |
| `@smalltailqwq/…-deep-whale-manager` | `settings.section` | `sidebar.panellist` |
| `@smalltailqwq/…-maid-atelier` | — | `sidebar.settings`、`settings.trigger`、`settings.launcher`、`sidebar.footer.action`、`conversation.session.header`、`sidebar.session.action`、`conversation.input.model`、`conversation.input.attachments`、`conversation.composer.dock`、`conversation.input.left/right`、`tool.call.toolview`、`conversation.chat.node` |
| `@hucj/dsh-file-mention` / `dsh-editable-send` / `dsh-continue-button` / `dsh-cost-meter` | —（分别走 `@` 候选桥、右槽纯 DOM、右槽纯 DOM、纯配置页） | — |
| 审批面 `conversation.approval.card` / `.detail` | 原生 `desktopApprovalCard` 自绘（标题 / 说明 / 命令文本 / 拒绝 / 允许一次；`applicationApproval` 分支另有应用详情、应用错误与「始终允许」） | 真机（MatePad Edge，2026-12-13）：回环 mock 返回 `sandbox_permissions=danger-full-access` 的 `bash` 调用后原生卡立即出现，文案与 stock `ApprovalCard` 对应；点「拒绝」后 Host 立刻再取一轮模型（mock 日志与点击一一对应）、且没有命令执行结果行，说明决定已送达且工具未执行。**「允许一次」的正向执行 2026-12-13 已用副作用验证**：mock 返回 `touch qa-allow-probe-9182.txt` 时点「允许一次」→ 原生坞「文件」页签里工作区真的出现该文件；同一形式的 `touch qa-deny-probe-9182.txt` 被「拒绝」两次后文件始终不存在 ⇒ 允许执行、拒绝拦截都成立。注意 transcript 在审批挂起时不渲染待定工具详情、且两种决定都会让 Host 立刻再来一轮（mock 恒回工具调用），所以"卡又出现了"不能当判据，必须看副作用或 Host 状态。「始终允许」与卡片 Enter/Esc 语义仍按未验记（`uitest keyEvent` 落到系统层）；该 Host 下发的 12 个第三方模块里 `conversation.approval.detail` 仍零注册。**2026-12-13 补一条口径**：工具审批卡上**没有**「始终允许」——它只在 `this.application?.always` 为真时出现（CUA / 应用级审批，key `desktopCuaApprovalAlways`），工具审批只有 `desktopApprovalReject` / `desktopApprovalAllow` 两键；同一轮里点「允许一次」后 mock 收到第二个 `/chat/completions`，说明工具真的执行并回灌结果。所以「始终允许未验」应读作「工具审批没有这一支」，要验它得构造 CUA 应用级审批 | [`approval-face`](../dist/acceptance/20261213-approval-face/) · [`deliverable-dock`](../dist/acceptance/20261213-deliverable-dock/) |

结论：**仍有第三方注册、且契约还标 `webui-fallback` 的只剩 `conversation.composer.dock` 一个**，而它唯一的注册者 Input History 只拿它当活动会话探针（组件返回 `null`），原生输入历史已承接同一按键行为——契约 note 已按此改写。其余回退槽的第三方命中全部是 CSS（主题类），属于"原生壳不在插件 DOM 里、不吃任意皮肤 CSS"的既有边界，不是漏挂。

同一轮的审批面第一次尝试失败（`read ECONNRESET`），失败原因是 `hdc rport` / `fport` 只在发起它的 hdc 客户端会话存活期间有效：命令返回后设备侧 `127.0.0.1:18080` 的监听会消失（`netstat` 先有后无），随后连接被拒。**修法**是先用一条常驻 `hdc shell "sleep 3600"` 保活，再重建 `rport tcp:18080` / `fport tcp:3131`；此后设备 `toybox nc 127.0.0.1 18080` 能拿到 mock 的 SSE 响应头，Host 侧 mock 日志也收到设备请求。同轮还确认会话权限可以不经 UI 切换：`permissionPresets/set` 的 `payload.args.request` 是 `{sessionId, preset}`，切到 `workspace-write` 后原生药丸同步显示「工作区内修改（本机命令不可用）」。

通道通了之后审批面取得了正向真机读数（MatePad Edge / `com.dshm.dshmstartupqa`）：回环 mock 对 `session/prompt` 返回一个带 `sandbox_permissions=danger-full-access` 与 `justification` 的 `bash` 调用，原生立刻在会话底部画出 `desktopApprovalCard`——标题「等待审批」、说明「允许本次操作使用 danger-full-access 权限：QA-APPROVAL 需要一次审批读数」、命令 `echo QA-APPROVAL`、按钮「拒绝」「允许一次」，上方工具行同时出现「执行了 1 个工具 / bash · echo QA-APPROVAL」。点「拒绝」后 Host 立即再来一轮模型请求（mock 日志 18:34:47 / 18:34:48 / 18:34:59 / 18:35:48 / 18:37:49 / 18:39:24 与点击数一一对应），说明决定已送达 Host、且被拒的工具没有产出任何执行结果行；因为 mock 恒定返回工具调用，每次拒绝都会再弹一张内容相同、`callId` 不同的卡，这正是卡片"每次都是新的"而不是点击没生效。**坐标口径**：多窗口同时在场时 `uitest dumpLayout` 的 `bounds` 与实际渲染有 100px 级偏移（同一张卡在同一轮里 x 相差约 180px），判据要用截图裁剪量取，不能直接拿 a11y 坐标点击。

未覆盖：①「允许一次 / 始终允许」的正向执行没取读数（`workspace-write` 在 HarmonyOS 没有沙箱后端，命令会被拒；本轮也只用了合成 `echo`）；② 卡片键盘语义当时取不到读数（`uitest keyEvent` 落到了另一个窗口）；**这一条已被 2026-12-13 的读数推翻**，见下条「审批链设备读数」；③ `conversation.approval.detail` 在该 Host 下发的 12 个第三方模块里仍零注册，所以"第三方审批内容"这一类只能等有注册者的原包；**2026-12-13 已把这条查到 npm 源头**：7 组关键词 492 个候选 → 402 个拿到 unpkg 文件表、262 个带 client 半包，`approval.detail` 只命中 3 个官方包与一个把契约表写进代码的 `dsh-ui-controller`（它自己不注册，登记表里该槽 `registrantStatic = dsh-client-ui-chat×1`）⇒ **可发现的第三方原包里没有注册者，这一类没有样本可采**（不是本宿主缺口）；④ 窄窗下动作行换行未复跑。收尾：会话模型回 `deepseek-account/deepseek-flash`、会话权限回 `danger-full-access`、provider 回 `{}`、凭据 `unset`、默认预设回 `danger-full-access`，`aa force-stop` 清掉挂起审批，`hdc fport ls` 为空、mock 停止。证据见 [`slot-contributors`](../dist/acceptance/20261213-slot-contributors/)（`contributors.json`、`scan.mjs`、三个模块原文、`skill-mcp-panel-main-panel.jpeg`）与 [`approval-face`](../dist/acceptance/20261213-approval-face/)（`round.json`、`round2.json`、`screen-b0..b24.jpeg`、`layout-b0..b24.json`、`rpc-b*.json`、`mock-b.log`、`crop-actions*.png`）。

**2026-12-13 审批链设备读数（三种结果 + 键盘语义，同一隔离 QA 机、回环 mock）**：把「拒绝 → 允许一次 → 同一轮再要一次审批 → 再拒绝」压进一条链里跑通，判据都取 Host 事件而不是界面观感：

- **拒绝**：`approval/asked(138) → approval/decided(139){outcome:"rejected"} → tool/result(140){error:SANDBOX_ESCALATION_REJECTED}`，随后 mock 收到的那轮请求里末条工具消息就是 `Error: the user rejected escalating this command to "danger-full-access"…`，turn 正常 `completed`。
- **允许一次**：`approval/decided(154){outcome:"allowed-once"} → job/registered(155) → job/settled(156) → tool/result(157)`，结果文本是 `git status --porcelain` 的真实输出并含 `?? qa-approval-allow.txt` ⇒ 命令真的在设备上跑了。
- **同一轮的下一次 bash**：`approval/asked(162)` 重新出现，再拒绝得 `SANDBOX_ESCALATION_REJECTED`（164），turn（170）正常收尾 ⇒ 「允许一次」不会变成常驻授权。
- **键盘语义（本轮取到读数）**：`uitest uiInput keyEvent` 的 Tab（2049）在本窗口是按真实焦点链走的——`desktopSidebarNewSession → … → 会话行 → desktopComposerFocus-1-title → 会话头开关 → 逐条消息与回复动作 → 工具行组 → desktopApprovalCard → desktopApprovalActions → desktopApprovalReject → desktopApprovalAllow`；焦点落在 `desktopApprovalAllow` 时按 Enter（2054）得到 `outcome:"allowed-once"` 并真的执行（turn 10，seq 180/183）。焦点不在卡内时按 Esc（2070）不产生任何 `approval/decided`，说明 Esc 只在卡内生效、不是全局快捷键。**修正上一轮「`uitest keyEvent` 打到系统层」的说法**：那不是通道问题，是当时**别的窗口持有键盘焦点**；焦点在本窗口时按键就是进应用的。
- **代价与边界**：会话侧栏有几十条会话时，Tab 到审批卡约需 95 次（侧栏每行 4 个焦点位），卡片按设计不自动抢焦点也没有直达快捷键。**Esc 在卡内 = 拒绝已取到读数（2026-12-13 补测，`approval-esc`）**：主窗里从输入区焦点起算约 170 次 Tab 命中 `desktopApprovalCard → desktopApprovalActions → desktopApprovalAllow`（焦点停在允许键上），按 Esc（2070）得 `approval/asked(69) → approval/decided(70){outcome:"rejected"}`，工具结果回灌 `Error: the user rejected escalating this command to "danger-full-access"…`，同一轮 step 2 立刻再要一次审批（asked 77）⇒ 与桌面 WebUI 的 Esc 语义一致，且「焦点在哪个键上」不影响拒绝。**指针点不进卡片的焦点**：点详情留白或理由文本各试一次都不会让 Esc 生效（Scroll 虽 `focusable`，点击不夺焦），所以「点一下卡再按 Esc」在本机构造不出拒绝——上一轮 110 次 Tab 没命中是焦点游走到别处，不是按键通道问题；焦点不在卡内时 Esc 不产生决策，在会话子窗里误按还会把整窗关掉。
- **启停**：`aa force-stop` 后 `aa start` 冷启，先「正在加载设置…」、约 30s 后侧栏回到 `新会话 / 设置 / 工作区` 与会话列表，宿主持久化无回归、也没有残留审批卡。
- 证据 [`approval-gate`](../dist/acceptance/20261213-approval-gate/)（`round.json`、`gates.txt`、`gates-static.txt`、`build-default.log`、`screen-card.jpeg`、`screen-done.jpeg`、`screen-restart.jpeg`、`layout-card.json`、`layout-restart.json`、`tab-chain.txt`、`mock-appr2.log`）· [`approval-esc`](../dist/acceptance/20261213-approval-esc/)（`summary.json`、`events.json`、`t6.jpeg` / `t9.jpeg`、`cleanup.json`、`focuscheck.mjs`）。



**`terminalFamily` 设备补测（2026-12-13 同机）**：原生坞终端（`DesktopTerminalPane`，Canvas `desktopTerminalScreen`）里键入 10 个 W，内容不动、只改 `ui-theme.terminalFontFamily`：空串（→ `monospace`）时同一串占 1 行（`y=[379,413]` 亮墨 `x=[1733,2350]` w=618），写 `sans-serif` 后同一串折成 3 行（`w=649 / 651 / 531`），写回空串又逐像素回到 1 行 w=618 ⇒ **terminalFamily 被原生终端消费且 live**。机制是 `resolveCanvasFontFamily` → `canvas.font` → `measureText('M')` 重算 `charWidth` → `fit()` 改列数。同轮顺带量了输入区：`fontSize` 14↔20 时原生转录 46 个节点变化（气泡/时间/回复动作/披露行），原生输入卡占位符也变大并折行，但插件右槽 `desktopComposerInputRight` 两档都是 `[1133,1615][1435,1668]`（303×53）——槽宽来自页面实测而不是内容字号，这一条只记读数、不判 parity（宿主下发的原版 CSS 里只有输入卡本身用 `var(--dsh-content-font-size)`，没有证据表明槽内按钮也吃它）。证据 [`theme-terminal-font`](../dist/acceptance/20261213-theme-terminal-font/)（`round.json`、`screen-term-mono/sans/restored.jpeg`、`screen-composer-14/20.jpeg`、`layout-composer-14/20.json`）。
**披露行与工具行的字号轴（2026-12-13 修正）**：原版 `ToolRow` / `DisclosureRow` / `TurnProcessNodeView` 组头 / `SkillRow` 都走 body 轴——标题与摘要取 `--dsh-content-font-size-secondary`（`min(body−1, max(13, body−2))`），行高 `24px+delta`、图标盒 `16px+delta`、图标边 `14px+delta`（组头是 `33px+delta`、字号 = body），`delta = body − 14`。原生此前把这些写死成 13 / 24 / 16 / 14，所以调「内容字号」时工具行不动。修法：`DesktopTheme.ets` 新增 `desktopContentFontDelta` / `desktopSecondaryFontSize` 两个纯函数，`DesktopProcessPane` 的工具行与组头、`DesktopSkillToolRow` 的标题/摘要都改用同一公式。真机读数（MatePad Edge、`com.dshm.dshmstartupqa`、`fontSize` 14 → 20 → 14）：工具行高 **46 → 57 → 46 px**（24 → 30vp）、图标盒 **30 → 42**、图标 **27 → 38**、`bash` 文本 **54 → 75 px**（13 → 18，实测比 1.389 对公式 18/13=1.385）、组头文本高 **46 → 57**，还原后位置逐项回到基线；另把 `codeFontSize` 11 → 16，工具行 **完全不换**（46 / 54）⇒ 与「吃 secondary、不吃 code」的原版口径一致，此前记的「工具行不吃 `codeFontSize`」是 parity 而非缺陷。证据 [`toolrow-font`](../dist/acceptance/20261213-toolrow-font/)。

**重试行与轮次错误行同属 secondary 档（2026-12-13 修正）**：原版 `MessageItem.module.css` 的 `.retryRow` / `.retryProgress` / `.turnErrorRow` 都是 `--dsh-content-font-size-secondary`（默认 13，行高 24+delta / 20+delta-secondary），而原生 `DesktopTranscriptNoticeRow` 把标题与正文按 body 档排（默认 14）⇒ 默认就大 1px、字号 20 时大 2px。修法：组件新增 `secondaryFontSize`，重试摘要/详情、轮次错误标题与正文都改吃这一档；行高仍按 body+10（=24+delta），状态码仍 11/16。同一轮把 `DesktopCompactionRow` 的标题摘要从 `body−1` 改成同一公式（原版 `.compactionTitle` / `.compactionSummary` 也是 secondary）。真机读数（`fontSize` 14 → 20 → 14）：「任务已停止」宽 **124 → 171 → 124 px**（13 → 18 → 13，171/124 = 1.379 对 18/13 = 1.385），高 **29 → 40 → 29**；同一行正文在 20 档折成 3 行。压缩检查点行本轮补到了设备读数：在 `01d84e6f` 里经原生命令面板跑一次 `/compact`（文本 mock 回合成摘要，宿主记下「已压缩 49 条历史记录（约 2781 tokens）」），`fontSize` 14 → 20 → 14 时标题 `compact` 宽 **98 → 136 → 98 px**（13 → 18 → 13；136/98 = 1.388 对 18/13 = 1.385，若还是 `body−1` 应为 1.462）、行高 **46 → 57 → 46**。证据 [`compaction-font`](../dist/acceptance/20261213-compaction-font/)。证据 [`notice-font`](../dist/acceptance/20261213-notice-font/)。

**用户气泡的引用摘要行也接上 secondary 档（2026-12-13 修正 + 真机读数）**：原版 `UserContent.tsx` 在 `referenceLabels.length > 0` 时渲染 `.referenceSummary`，`MessageItem.module.css` 给它 `--dsh-content-font-size-secondary`、行高 `18px + delta-secondary`、`label-tertiary`，连接符取 `message.referenceSeparator`（zh `、`，其余 `, `）；原生 `DesktopReferenceMessage` 却写死 `fontSize(12)` / `font-secondary`，还用 `', '` 拼标签 ⇒ 默认就小 1px、字号放大时不跟随、中文会话里分隔符也不对。修法：改用 `desktopSecondaryFontSize(this.bodySize)`、`lineHeight(+5)`（= 18+delta-secondary）、`font_tertiary`，连接符按新增的 `locale` prop 取（`zh` 用 `、`，其余 `, `），调用点传 `this.sessionLocale`。**造样本的路子**（`@` 文件引用造不出这条）：`sessionReferenceResolver/candidates` 拿宿主给的 `mention`（`@[label](dsh-session:…)`，语法由 Host 决定，不能自己拼），用 `session/prompt` 发出去，宿主就会在人类消息后补一条 `source.kind === "session-reference"` / `form: "recall"` 的 `user/message`，`recallLabels` 由此挂到前一条用户消息上（本轮事件 seq 10）。**真机读数**（MatePad Edge、`com.dshm.dshmstartupqa`、会话 `5d903f2d`、两个标签 `QA-REFERENCE-OK、QA-ISOLATION-OK`、`fontSize` 14 → 20 → 14）：文本节点 `引用会话 · QA-REFERENCE-OK、QA-ISOLATION-OK` 的 bounds **`[1752,671][2367,705]`（615×34）→ `[1521,671][2367,715]`（846×44）→ `[1752,671][2367,705]`（615×34）**；宽比 846/615 = 1.376 对 18/13 = 1.385（若仍是固定 12 则不随字号变，若按 `body−1` 应为 1.462≈899 px），高 34→44 px 即 18→23vp（= secondary+5），还原后逐位回到基线；文本里出现 `、` 也说明 locale 连接符已生效。证据 [`reference-summary`](../dist/acceptance/20261213-reference-summary/)（`session.json` 事件、`ref14.json` / `ref20.json` / `ref14b.json`、`mock.log`、`cleanup.json`）。

**继承历史分隔行回到 body 轴（2026-12-13 修正 + 真机读数）**：原版 `.inheritedHistoryLabel` 是 secondary 字号、行高 `24px + delta`（body delta），`.inheritedHistoryIcon` 是 `14px + delta`；原生把这三处写死成 13 / 24 / 14，所以调「内容字号」时分隔行整体不动。修法：字号换 `desktopSecondaryFontSize`，行高 `24 + desktopContentFontDelta`，图标边长 `14 + delta`。**造样本**：`session/fork`（`request: {sessionId, allowMigration:false}`）分叉一个有已完成回合的会话，子会话继承历史、宿主写 `session/end-seed inherited=true`，原生就插入这条分隔行（`desktopInheritedHistory`）。**真机读数**（分叉 `5d903f2d` 得 `8b22292c`、`fontSize` 14 → 20 → 14）：文本 **247×46 → 342×57 → 247×46 px**（13→18vp 字、24→30vp 行；宽比 342/247 = 1.3846 正好是 18/13），图标 **27×27 → 38×38 px**（14→20vp = 14+delta），整行 `[1062,1034][2303,1121]` → `[1062,1067][2303,1165]`；还原后逐位回到基线。旧构建（13/24/14 写死）在 20 档应停在 247/46/27。证据 [`inherited-font`](../dist/acceptance/20261213-inherited-font/)（`summary.json`、`inh14/inh20/inh14b.json`、`fork.mjs`）。

**重试详情与轮次错误行的行高补齐（2026-12-13 修正 + 真机读数）**：原版 `.retryDetails` 行高 `18px + delta-secondary`、`.turnErrorRow` 行高 `20px + delta-secondary`；原生上一轮只把字号接到 secondary 档，行高还是默认字形高度，整块比原版紧。修法：`DesktopTranscriptNoticeRow` 新增 `detailsLineHeight()`（= secondary + 5）与 `statusLineHeight()`（= secondary + 7），重试详情的两行、轮次错误的标题与正文都显式给行高，状态码保持 11/16。真机读数（`01d84e6f` 的「任务已停止」行、`fontSize` 14 → 20 → 14）：标题 **124×38 → 171×47 → 124×38 px**（行高 20 → 25vp），正文两行同高，整行 **82 → 100 → 82 px**；同一行在没有显式行高时是 29 / 40 px ⇒ 这次落到原版行高且可逆。重试详情的折叠区要一次自动重试才上屏，本轮没造出该状态，只有代码与上游 CSS 口径。证据 [`notice-lineheight`](../dist/acceptance/20261213-notice-lineheight/)（`summary.json`、`n14/n20/n14b.json`）。

**草稿切换那条已收口：是注入伪影，不是丢草稿**（2026-12-13 同机）。复现步骤：点输入框 → `uinput -K -t 'QA-KBD-6'`（内核级按键，不是 a11y 注入）→ 同读 a11y 与像素：`RichEditor desktopSlashComposer` 的 text 是 `QA-KBD-6`，但 `desktopComposerSubmit` 是 `enabled=false`，发送键前后两张 6× 裁图逐像素一致（都是禁用态暗箭头）。⇒ 合成按键把文字写进了 RichEditor 的文本层，却没进 ArkTS 的草稿状态；上一轮「切会话后文字没恢复」因此**不能算丢草稿**。要真验草稿持久化，得用真人键盘或给草稿状态加可观测点。证据 `dist/acceptance/20261213-cross-plugin-coexist/` 的 `layout-draft-injected.json`、`crop-editor-typed.png`、`crop-submit-empty.png`、`crop-submit-after-typing.png`。

### 同区多插件并存（2026-12-13 设备）

同一会话、同一时刻输入区四个原版插件贡献同时在场（QA-LONG-400，隔离 QA 包）：`@homily/dsh-quick-launcher` 的「Quick Launcher」`[860,1423][918,1481]`（`conversation.input.overlay`）、`@xiaozou-wine/context-orb` 的悬浮球 `[1595,1466][1684,1554]`（同 overlay）、`dsh-continue-button` 的「继续」`[1137,1614][1208,1668]` + 铅笔（`conversation.input.right`）、`dsh-editable-send` 的「QA-TAB2」`[1255,1614][1381,1668]` + 铅笔（同右槽）；`desktopComposerInputRight` 仍是 `[1133,1614][1435,1667]`（303×53）把两个插件并排。`@sunshaobei/dsh-input-history` 的 `conversation.composer.dock` 组件按设计返回 `null`，没有可见节点。

互不挤占：点 Quick Launcher 后它自己的面板在 `[860,738][1545,1409]` 展开，其余贡献的 bounds 一位不变；Esc 收起后点悬浮球，弹出「上下文窗口」`[1158,1084][1684,1448]`（含「压缩」`[1573,1380][1656,1426]`），右槽与 Quick Launcher 同样不变。冷启（`force-stop` → `aa start`）后四个控件按同一坐标回来，右坞「桌宠对话」`[1760,1409][2390,1516]` 也在。证据 `dist/acceptance/20261213-cross-plugin-coexist/`（`round.json`、四次 layout dump、三张截图、三张放大裁图）。

### 原版轮次尾部扩展 `conversation.chat.turnTail`（2026-12-12）

原版 `TurnTailNodeView` 的根 `[data-turn-tail]` 里同时装两段：`renderSlot('conversation.chat.turnTail', {turn, seq, openFile})` 与消息操作条（`conversation.chat.assistant-actions`）。原生此前只投影了后者，于是轮次尾部扩展整类隐性缺失——而注册它的都是随包插件（`dsh-client-ui-action-cards`、`dsh-client-ui-schedule`，见 `qa-plugin-slots.json` 的注册面），不是边缘用法。

- **实现**：打包补丁对 `TurnTailNodeView` 的单模式分支不再只返回动作槽，改成 `children:[tail, renderSlot('conversation.chat.assistant-actions', {messageId})]`。`tail` 是 stock 在同一函数里**已经算好**的节点（`renderSlot('conversation.chat.turnTail', …)` 的返回值），补丁不重算 owner、不改 stock 语义，也不新开第二条 ArkWeb。
- **迁移**：上一轮注入的"只投影动作"片段（V2）按整段等长替换升到当前片段（V3），位置、标记与 stock `if(closing===null)` 守卫的相对顺序都不变；旧版本（只有 assistant-actions、无 action-card 分支）仍走原紧凑区间校验。
- **空判定不变**：伴生侧仍按标记容器的元素孩子数判断 `assistant-actions-empty`，两段都渲染不出内容才算空——尾部有内容时不再误报空。
- **门禁**：补丁模块自检新增两条——①生成的片段必须包含 `children:[tail,renderSlot(…)]`；②V2 片段必须原位升级到 V3，且运行分支断言 `children[0]` 就是 stock 的 `tail`（不是第二次槽调用）。
- **边界**：仍在**按需卡**里呈现（点消息的原版扩展入口），不是逐条消息常驻内联；**2026-12-14 起该卡常态不再自带滚动**：与 hero 选项卡、侧栏会话详情卡统一 `overflow:visible`，卡里交互出来的插件浮层才能画到卡外。长尾部（`turnTail` 里的交付面 / 日程 / 动作卡）改由 `applyCardScrollGuard` 每次扫描时现测 `scrollHeight` 兜底：内容真的超过视口（留 32px 边）才临时置 `data-dshm-native-card-scroll` 切到 `max-height:calc(100vh - 32px)` + `overflow:auto`，正常卡片保持 `overflow:visible`——既不让浮层被裁，也不让长尾部越过屏幕且滚不动。判据用 `scrollHeight` 而非 rect 高度，属性置上后内容高度不变，不会出现「置上→变矮→撤掉→变高」抖动；测不到就静默不动，不影响快照。**真机长尾部读数仍缺**（本轮无带 `turnTail` 内容态的样本），门禁侧补了三条变异体（动作卡丢兜底规则 / 不测 `scrollHeight` / 侧栏详情卡丢兜底）与两处行为夹具（`tallCard` / `tallDetails`：内容 900 px 越过视口时置位、回到 600 px 后撤位，不是只看字符串）。整段渲染面（`assistant-render` / `user-before`）自己的 `max-height` + `overflow:auto` 已在派生规则里**显式补回**——base 卡不再带 `max-height`，派生规则不补就等于自动高度、滚不动。契约把该槽从 `webui-fallback` 转成 `native:assistant-actions`，`native` 计数 49 → 50。**第三张卡（`action-card`）同约定补齐**：它是同一形态的有界居中卡，CSS 由 `ASSISTANT_ACTIONS_CSS` 派生，`[visible][data-dshm-native-card-scroll]` 的有界滚动规则本来就在，此前只是没有调用点（单张长动作卡会越过屏幕上下沿且滚不动）；现在 `scanActionCard` 命中唯一精确卡片后同样调 `applyCardScrollGuard`，门禁新增 `checkActionCard` 行为夹具（首帧挂可见专用属性、missing / ambiguous / target-mismatch / empty 四种不 ready、900 px 置位与回 600 px 撤位）与两条变异体（丢调用点 / 不测 `scrollHeight`）。**这张卡的真机长内容读数同样仍缺**。
- **真机状态（2026-12-12，2in1 / 隔离 QA）**：新核心已重打、签名构建并覆盖安装（HSP→HAP），冷启后原生工作台与会话正常；回复动作行能露出（8 个按钮 key 都在，含 `desktopReplyOriginalActions`），但按该按钮的 a11y 矩形点击**没命中图标**——dump 报的矩形与同排时间戳重叠，截图里图标在更左侧，所以插件扩展卡没打开。因此本轮**没有** turnTail 的正向真机读数，也没有同机的回退对照（该会话没有 action-card 入口样本）；这一条按未验记，不按已验。证据见 [`turn-tail-card`](../dist/acceptance/20261212-turn-tail-card/)。
- **真机状态（2026-12-14，同一形态复测）**：换成 `20261214-marker-clip` 的新包（`versionCode 1010038` / `1.1.8`）后再点同一入口，两次坐标（a11y 矩形中心 1554,1362 与截图推算的图标中心 1573,1362）都没有出现动作卡，只弹「本轮费用」悬浮提示；同层始终有一张覆盖整段 transcript 的 `desktopNativePluginSurfacePage`（`l3`/`l4`/`l6`），合成点击没到达原生按钮。**这条入口在 2in1 上仍不可验**，`overflow:visible` 的正向读数只能等触屏形态或新入口。

### 交付面与聊天旁栏（2026-12-13）

契约里这三个槽的"原生可达"来自**注册树**，不是新增面：它们本来就被挂在已经转正的父槽里渲染。

- **`deliverables.file.actions`**：`dsh-client-ui-deliverables` 把 `DeliverablesTail` 注册进 `conversation.chat.turnTail`，并把 `deliverables.file.actions` 声明成它的 children。上一轮 turnTail 进同一张原版卡后，交付面尾部（含每个交付文件的操作）随之在原生出现。契约写 `native:assistant-actions` + `via: conversation.chat.turnTail`。
- **`deliverables.review.file.actions`**：同一包的 `ReviewTab` 是 `sidebar.right.pane.tab` 的一个页签（`changesReviewDefinition`，children 即该槽）。原生右坞按 kind 选中原版页签，所以评审页签里的文件操作也随页签渲染。契约写 `native:right-dock` + `via: sidebar.right.pane.tab`。
- **`conversation.chat.aside`**：原版 `ChatAside` 在 ChatView 里挂的是**与右侧会话面板同一个** `SessionPanel`（`dsh-client-ui-session-panel` 往 aside 注册，children 是 `conversation.session.panel.section` / `section.actions`）。内容由原生既有的会话面板面承载，契约写 `native:session-panel`。差别在**位置**：原版 aside 是 `position:absolute` 覆盖在聊天上的浮层，原生按常规会话面板呈现，不复刻这个浮层位置。

门禁口径也跟着收紧：`native` 项可以写 `via` 声明"我由哪个已转正的父槽一起渲染"，门禁要求父槽在契约里、也是 `native`、且两边 `mode` 一致——"借父槽白拿 native"与"父槽还没转正就报子槽原生"都会判红（新增两条变异体，自检 7 类全红）。

**边界（不按已验收记）**：这三条都是代码可达性结论，本轮没有新增真机正向读数——交付面需要真的产生交付物的会话，右坞页签的窄窗读数上一轮已降级，旁栏只影响浮层位置。契约把它们标成 `native` 指的是"有一个原生入口承载它的原版 UI"，不等于这些入口都做过真机验收。注册树逐条出处见 [`slot-reachability`](../dist/acceptance/20261213-slot-reachability/)。

**2026-12-13 补一次尝试（仍未成，但“git 阻断”这条已被推翻）**：用回环 mock 让一轮里真的跑一次 `bash`（`printf qa-delta-1 > qa-delta-1.txt`），再补一轮 `apply_patch`（`*** Add File: qa-patch-1.txt`），两次都经原生审批卡「允许一次」放行、mock 收到第二个 `/chat/completions` 证明工具执行、turn 都正常 `完成`——但原生会话里**始终没有交付面卡片**，右坞页签条也没有新增 `changes-review` 行。上一轮把原因记成“端侧 git 跑不起来 / 需要构建期签名”，**本轮已证伪**：① 归档里的 `usr/bin/git` 用 `binary-sign-tool display-sign` 实读是 `code signature is self-sign`，本来就是自签名 ELF；② 上一轮那条 `git-ls-remote=so-fail` 与 `git=缺` 落在同一行、时间正好在后台解包途中（解包 20:56:52.68 启动、20:56:53.475 收尾，探针 20:56:53.171），是**解包竞态**读数而不是稳态；③ 归档改名 `.tar.gz` 之后（上一轮已做，只影响“要不要解包”）重装冷启，读数稳定为 `exec 探测：python3.12=ok，git=ok，git-core/git=ok，git-remote-http=ok，rg=denied，…，git-ls-remote=ok，git-ls-remote-C=ok`，两次独立冷启（含一次**不含任何补丁的干净构建**）都是如此；设备侧 `git init` + `commit` 也真的成功（`.git/refs/heads/master=df1efadc…`）。④ 本轮还试过给 `usr/lib` 的 soname symlink 做真身拷贝补齐，真机上一次都没触发（`soFixed=0`）而 git 照样 ok ⇒ 该补丁是死代码，已撤销。**仍缺的读数**：仓库就位、`apply_patch`（入参名是 `input`，不是 `patch`）也真的落了 `qa-patch-1.txt`，但原生会话没有卡片、页签条也没有新增行；设备侧会话存储不可读（`dsh/home` Permission denied），拿不到“宿主是否发过 `workspace/changes`”的直读证据 ⇒ 剩余可能是“宿主没发快照”或“原生消费面没把这一轮算成改动”，本轮**不判定**哪一侧。⇒ 「已开改动审查页用真实标题上条」继续只有门禁读数（`checkDock` 第二分支）。证据 [`deliverable-dock`](../dist/acceptance/20261213-deliverable-dock/) · [`changes-review-device`](../dist/acceptance/20261213-changes-review-device/) · [`git-toolchain`](../dist/acceptance/20261213-git-toolchain/) · [`deliverable-git`](../dist/acceptance/20261213-deliverable-git/)。
**2026-12-13 已补的通用差距：文件工具行的组标题与文件入口**：把同一台 Host 的原版 WebUI 当对照臂（浏览器打开 `http://127.0.0.1:3131/?token=…`，同一工作区、同一轮合成 `apply_patch`），WebUI 的工具活动组标题是 **「修改了文件」**，展开后是**单段**「编辑 qa-patch-webui.txt」文件按钮；原生此前是通用组头「执行了 1 个工具」，展开行把**整段补丁文本**当摘要（`apply_patch · "*** Begin Patch…"`）。根因在归类：`toolKindOf` 没有 `patch` 分支 ⇒ `apply_patch` 落进 generic，于是既没有编辑图标/文件入口，摘要也退化成原文。修法（三处，都在纯函数层）：① `toolKindOf` 把 `apply_patch` 归 `ToolKind.EDIT`；② 新增 `patchTargetPath`，从补丁头的 `*** Add File/Update File/Delete File/Move to:` 取第一个目标（键名 `input` / `patch` / 裸字符串三种形态都认——真机投影存的是 `{"patch":…}`）；③ `DesktopProcessPane` 的组头在"整组都是写/编辑"时改显「修改了文件」（新资源键 `desktop_process_group_edited`，base + en_US 各一条），行标题改显「编辑 <文件名>」且摘要与标题重复时留空。真机读数（同一会话重载后）：组头 `修改了文件` `[1005,424][1138,470]`、行 `编辑 qa-patch-1.txt`，不再出现补丁原文。证据 [`deliverable-git`](../dist/acceptance/20261213-deliverable-git/)（`screen-p8/p9.jpeg`、`layout-p8/p9.json`；WebUI 对照为浏览器 DOM 读数，`webui-desktop-shot.png` 未能截到前台窗口）。
**2026-12-13 交付面卡片：找到并验证了真正的开关（此前"被 git 阻断"整条作废）**：把会话日志直接读出来（`session/page`，`args={request:{address:{kind:'session',sessionId},throughSeq, maxMessages}}`）后，事实是 ① 宿主**确实发了** `workspace/changes`：`{"type":"workspace/changes","seq":60,"data":{"turn":3}}`（session `01d84e6f…` 第五轮以前的 apply_patch 轮）；② `tool/result` 的 `data` 带 `turn` 与 `meta`，但 `meta` 只有 `diffs`/`stopped`，**没有 `path`**，所以原生那条"从 tool/result 拼改动"的旧路本来就凑不出卡片；③ 原版 WebUI 的改动摘要与对比是**宿主 HTTP 路由** `/api/changes.summary?sessionId=&seq=`、`/api/changes.diff?…`，原生侧 `DesktopArtifactsPane.reload()` 已经会调 `host.changeSummary(sessionId, changeSequence)` 把它们取回来。④ 卡片真正的闸门是 `showCodeDiff`，它接的是 `ui-settings.enabled`（开发者工具）：本机 QA 装下来是 `value:{enabled:false}`（默认 true）。**在设备上把它打开**后重跑一轮合成 `apply_patch`：原生会话立即出现「已编辑 qa-patch-2.txt `+1 −0`」卡片，点它右侧的进入箭头，右坞新增一条**标题为「改动审查」**的页签，页内就是原版的样子（文件名、`+1 −0`、「本轮新建的文件」、`+ qa-patch-line` 行）。⇒ 「已开改动审查页用真实标题上条」这条**设备读数已补齐**；此前的"git 阻断 / 不判定哪一侧"都不再成立。测试后已把 `ui-settings.enabled` 关回 false。证据 [`deliverable-git`](../dist/acceptance/20261213-deliverable-git/)（`screen-d1/d2.jpeg`、`layout-d1/d2.json`、`session-page.json`、`settings-describe.json`）。**2026-12-13 补完 A/B（闸门确认是原生独有的，已去掉）**：在同一会话里做两条对照轮——开发者工具**关**（`QA-WEBUI-AB-OFF`）与**开**（`QA-WEBUI-AB-ON`）。原版 WebUI 两轮读数一致：都有「查看 qa-webui-off/on.txt 的改动」按钮，按钮内是「已编辑 … +1 −0 在侧边栏预览」⇒ **开发者工具不是原版的闸门**。因此把原生的两处限制都去掉：① `DesktopArtifactsPane` 不再用 `showCodeDiff` 决定是否渲染/取摘要/打开评审（该 prop 一并移除，调用点同步删参数）；② `DesktopConversationPane` 的"非开发者工具档"行过滤原来只放行 `artifacts.files.length > 0`，现在也放行 `changeSequence >= 0`（纯改动轮不再被整行滤掉）。真机复验（开发者工具**关**）：会话末尾出现「已编辑 qa-native-off3.txt `+1 −0`」卡片，点它打开右坞「改动审阅」页，页内是 `qa-native-off3.txt`、`+1 −0`、「本轮新建的文件」、`+ qa-patch-line`。证据 [`deliverable-git`](../dist/acceptance/20261213-deliverable-git/)（`screen-h1.jpeg` 卡片、`screen-h3.jpeg` 评审页、`layout-h1/h3.json`；WebUI 两臂为浏览器 DOM 读数）。

### 槽位渲染点审计与圆角对齐（2026-12-13）

回退清单不能靠猜。新增两个只读工具，把"这个槽画在哪"和"原生圆角对不对得上"变成可核对的数据：

- **渲染点扫描** [`webui-slot-usage.mjs`](../tools/lib/webui-slot-usage.mjs)：扫核心树里 `renderSlot('id'` / `renderSlotChain('id'` / `renderFactorySlot('id'` 的字面量调用，回溯所属组件，回答"这个槽由哪个原版组件画出来"。`--audit` 按契约里的回退项输出；本轮据此把 Forge 的 5 个槽按注册树转正（见下条），其余仍判回退——它们的渲染点都在原生没有承载的原版区域（设置页 chrome、插件管理器页、评审整页、聊天内部渲染器等）。
- **Forge 转正明细**：`forge.changes.toolbar` / `forge.changes.file.menu` / `forge.diff.line.annotation` / `forge.diff.comment.actions` 是 Forge 自注册的 `sidebar.right.pane.tab` 页签的 children ⇒ `native:right-dock` + `via: sidebar.right.pane.tab`；`forge.change-request.card.actions` 是会话面板 `change-requests` 分区的 children ⇒ `native:session-panel` + `via: conversation.session.panel.section`。`forge.review.conversation` 仍是回退：那是 main 面板 key `forge-review`，在宿主保留集里（原生只列第三方面板），没有承载面。
- **注册树边审计**（同一工具的 `--edges`）：扫 `children: { … }` 的父槽，输出"父槽已 native、子槽仍回退"的候选。当前 131 条边里有 28 条候选，逐条判过后只有 1 条成立（`sidebar.chat.conversation`：子智能体侧栏会话页签挂在 `sidebar.right.pane.tab` 下 ⇒ `native:right-dock`）。其余候选**故意保持回退**，因为父槽的"原生承载"是**重绘**而不是原版子树：`main` 的 `conversation` / `plugins` / `forge-review` 三个 key 在宿主保留集里，`settings` 分区正文与 `conversation.chat.*` 节点渲染器都由 ArkUI 自绘，`shell.overlay` 的 toast / 额度提示也有原生自己的呈现。
- **逐条回退理由**：契约里 102 个回退项不再共用一句空话，按族落 13 组理由（设置页 chrome、输入区子槽、main 保留页、整壳品牌位、正文渲染器、消息图片、工具视图、额度提示/toast、菜单图标、审批、评审页…）。同时**纠正一处旧误标**：`conversation.approval.card` 原先记成 `native:action-card`，但原生审批界面是 ArkUI 自绘（独立按钮与状态样式），没有承载原版审批卡的面，已改回 `webui-fallback`。

- **圆角对齐** [`check-radius-scale.mjs`](../tools/check-radius-scale.mjs)：判据是**随包 WebUI 真正用过的圆角集合**——`--dsw-radius-*` token 与各模块 CSS 的 `border-radius: Npx` 并集（当前 `0/1/2/3/4/5/6/7/8/10/12/16/20/24/28/32/100/999`），不是只有 4/8/12/16 那四档。只看 token 会把"照原版写 10px 快捷键键帽"判错。取值形态覆盖 `.borderRadius(N)`、`.borderRadius({ topLeft: … })` 与 `.border({ …, radius: N })` 三种（对象里是表达式/token 的一律跳过，不猜）。按此集合清掉 6 处刻度外取值：移除附件的 18×18 圆形按钮（`9`→`999`）、PDF 预览的小徽标（`9`→`999`）、账号通知卡的两条 17 高骨架条（`15`→`999`）、WebUI 壳的返回原生胶囊（`15`→`999`）、聊天「回到最新」的 34×34 圆形按钮（`border radius 17`→`999`）——都是"半径=高度一半"的圆形/胶囊，改成 WebUI 同样使用的 `999` 表述。门禁自检 9 类取值判定 + 4 类对象解析。
- **插件面空态/失败卡**同一个覆盖层里，原版卡片按 `--dsw-radius-xl`（=20px）画圆角，原生这两张兜底卡原来是 16，切到空态/失败态时边角会跳一档；已改成 20 与原版一致（两处，`DesktopNativePluginSurface.ets` 的空态卡与失败卡）。

**边界**：通过的是**静态口径**（圆角取值、注册树可达性），不是真机验收；本轮改的 5 处圆角只影响圆形/胶囊的表述，肉眼应无差别，但仍未逐屏对照截图。

### 表面令牌与插件槽承载面对齐（2026-12-14）

插件槽承载面过去各写各的：浮层底色是 `#FFFFFF`/`#232324` 三元判断、阴影是 `#17000000`/`#0D000000` 字面量、设置卡片 12 圆角无描边。这一轮把「WebUI 用什么值」查成了一张可核对的表，再把承载面收敛到令牌上。

- **WebUI 侧的取值来源**：随包核心树 `dsh-client-ui-theme/src/styles/`——`design-platform.css` 的 `--dsw-alias-*`（背景四阶、文字四阶、边框 l1–l4、`state-business-primary`）、`base.css` 的 `--dsw-radius-xs/sm/md/lg/xl/panel`（4/8/12/16/20/28）、`gradient-shadow-text.css` 的 `--dsw-menu-backdrop-filter`（`blur(40px) saturate(150%)`）、`--dsw-menu-surface-fill`（`rgba(252,253,254,0.7)` / `rgba(48,49,54,0.64)`）与 elevation 三件套、`--dsw-alias-interactive-bg-hover/-active`。槽位承载层的样式另有专表：`settings.section` 是**实底卡片**（`settings-card-fill` + `0.5px border-l4` + `xl 20`，不是玻璃），`input.dock` 的默认条目是**玻璃坞**，`input.left` / `composer.dock` / `hero.options` / `turnTail` / `chat.node` / `chat.user.before` 是**透明弹性列**（外观归注册条目）。
- **令牌落点**：资源 `entry/src/main/resources/{base,dark}/element/desktop_surface_tokens.json`（13 个名字：`layer2/layer3/menu_fill/hover/hover_accent/active/hover_solid/shadow_prominent/label_primary/secondary/tertiary` + `question_recommend_ink/stroke`，亮暗各一套，值按 `--dsw-*` 换算成 `#AARRGGBB`）；数值档 `entry/src/main/ets/desktop/DesktopSurfaceTokens.ets`（圆角六档 + 胶囊 999、0.5 描边、玻璃模糊 12、字号 12/13/14 与行高、elevation 参数）。取值出处写在两个文件的注释里，可逐条回查 CSS。
- **插件槽承载面的改动**（只改承载面，不改插件包、不改注册接口、不改 Host）：
  1. 会话头「原版会话工具」浮层与原生会话环境面板：底色换成 `desktop_surface_menu_fill` + `.backdropBlur(12)`，描边 `0.5px desktop_hairline_l4`，阴影 `desktop_surface_shadow_prominent`；两张面板在页面侧本来就是透明（`client.js` 的 shell-overlay / session 段 `background:transparent!important`），所以模糊落在原生壳上可见 ⇒ 玻璃浮层保留且与菜单同档。
  2. Hero 预览徽章三档色从三元裸值换成 `desktop_question_recommend_fill/ink/stroke` 资源（亮暗由资源限定词切换），胶囊半径改 `DESKTOP_RADIUS_PILL`。
  3. 草稿引用移除钮：hover 底从 `#ECEDF0`/`#33343A` 换成 `desktop_surface_hover_solid`（= WebUI hover-solid `rgb(241,243,245)` / `rgb(53,54,56)`），半径 5 → `DESKTOP_RADIUS_XS`（4）。
  4. 插件设置区五张原生卡（Web / Shell / AgentLoop / Subagent / Worktree）与 WebUI `.card` 同档：`padding 16` + `DESKTOP_RADIUS_XL`（20）+ `0.5px desktop_hairline_l4` 描边 + `desktop_surface_layer2` 底；原来的 `workspace_panel` 灰底（`#F4F5F6`）在亮色下比 WebUI 的卡片重一档。
  5. 六个此前没有任何 hover 反馈的控件补 `.hoverEffect(HoverEffect.Highlight)`：hero「原版新会话选项」、权限药丸、输入卡加号、发送/继续/停止键、设置导航格与分区 chip、坞页签、侧栏收展钮、插件设置保存键。WebUI 对应的铺底是 `interactive-bg-hover`；ArkUI 的系统高亮没有同色档，这里是**近似**而不是同色（记作边界）。
- **深色缺口补齐**：`workspace_timeline_done` 只有 base（`#28A568`）没有 dark，深色下时间线完成段会沿用亮色值 → 补 `#22C55E`（= WebUI `state-success-primary`）；`desktop_hairline_l2` 的 dark 值原为 `#0FFFFFFF`（0.06），WebUI `--dsw-alias-border-l2` dark 是 `rgba(255,255,255,0.12)` → 改 `#1FFFFFFF`（深色分割线原来比原版淡一半）。
- **门禁** [`check-native-surface-tokens.mjs`](../tools/check-native-surface-tokens.mjs)：八条判据——两组令牌 JSON 名字集合对称、13 条色值逐档比对、`DesktopSurfaceTokens` 17 项数值、dark 缺口两项、`DesktopConversationPane` 十个裸色（含注释）全文禁入 + 五个表面资源引用、插件设置卡片 `DESKTOP_RADIUS_XL` ≥3 且无 `.padding(16).borderRadius(12)`、四文件 `.hoverEffect(HoverEffect.Highlight)` 合计 ≥8。`--self-test` 六个变异体（改令牌值 / 删暗色名 / RADIUS_XL 回 12 / 裸色回流 / hairline_l2 回旧值 / 设置卡回 12）逐个判红。
- **读数**：`check-native-surface-tokens` rc=0（主跑），`--self-test` 6/6 判红后 rc=0；`check-arkts-entry` **0 error**；`devecocli build --product default --build-mode debug` 产出 `entry-default-signed.hap`（该次构建与并行会话共用工作树，构建里同时含两边的改动）。
- **边界 / 未覆盖**：①真机像素读数**未取**——本轮并行会话一直占着平板且正在同一工作树上落 `dist/acceptance/20261214-*`，没有安全的安装窗口；`hoverEffect` 的系统高亮与 WebUI 的 `interactive-bg-hover` 只是近似；②`blur(40px) saturate(150%)` 在 ArkUI 没有 saturate 档，取 `backdropBlur(12)`（与本工程 `AboutPanel` 同档）；③插件设置卡的底从灰改白后，"卡与面板同色、只靠 0.5px 描边分层"与原版一致，但深色下是否与面板糊在一起还没有截图；④圆角基准档 `Radius.XS = 6` 与 WebUI 的 4 仍不一致（本文件只钉了插件槽承载面用到的档，全壳口径另记）。
- **包结构读数（2026-12-14 03:11 构建的 `entry-default-signed.hap`）**：把 HAP 里的 `resources.index`（536,596 B）解出来做字符串扫描，**19 个表面/缺口令牌名全部在包内**（`desktop_surface_menu_fill` / `layer2` / `layer3` / `hover` / `hover_accent` / `active` / `hover_solid` / `shadow_prominent` / `label_primary|secondary|tertiary` / `question_recommend_fill|ink|stroke` / `preview_badge_fill` / `hairline_l2|l3|l4` / `workspace_timeline_done`），且**亮暗两档的值同时入包**（亮 `#B3FCFDFE` / 暗 `#A3303136`、亮 `#F1F3F5` / 暗 `#2C2C2E`、亮 `#E4EDFD` / 暗 `#34415B`、两档同值 `#22C55E`、`#1FFFFFFF`、`#33FFFFFF`、`#0F263148`、`#14FFFFFF`）⇒ `dark/element` 限定词目录没有在打包时被吞掉。这是「包结构通过」，不等于「真机像素通过」。

- **亮色实测（2026-12-14 03:2x，设备 `7ZU0226403000317` 上的 `com.dshm.dshmstartupqa` 1.1.8/1010038）**：设置 → 插件 → 内置插件配置，行扫描（y=853，x 1000→3000）得到 **卡面 `#F4F5F7` / 卡外页面 `#FFFFFF`**，卡边界处没有 0.5px 描边线；深色同屏卡面 `#2C2C2E`、卡外 `#252527`。
  - 这个组合说明**那份包是改前的旧态**：旧卡面 `workspace_panel` 亮档正好是 `#F4F5F6`（≈实测 `#F4F5F7`），而新卡面 `desktop_surface_layer2` 亮档是 `#FFFFFF`（`--dsw-alias-bg-layer-2` 亮档 = neutral-bluish-00），且新卡才有 `0.5px desktop_hairline_l4` 描边。⇒ 「亮色下卡面是白的、页面是灰的」才是新态，实测正好相反。
  - **由此要纠正一条口径**：深色下「卡面 `#2C2C2E`、卡外 `#252527`」**不能**作为新卡的证据——旧 `workspace_panel` 深档与新 `desktop_surface_layer2` 深档**都是 `#2C2C2E`**，深色读数对新旧两版不可辨别；能辨别的是亮色（`#F4F5F6` → `#FFFFFF`）、0.5px 描边和圆角（12 → 20）。要验收新卡必须用**含 `bcf21918` 的包**在亮色下取一次。
  - **2026-12-14 续七十四 更正（上一次量错了面）**：上面 03:2x 那次行扫描量的是**插件管理页的列表行卡**（`DesktopPluginsPane.ets:3163` 的 `settingsBasicCardId`，底色 `workspace_panel`），不是续七十一改的五张**设置字段卡**（`DesktopPluginSettings.ets:1029-1313`，`desktop_surface_layer2`）。两者不是同一组件，所以那次读数**不能**用来判断包的早晚——列表行卡即使在含 `bcf21918` 的新包里也仍是 `#F4F5F7`。同一台机、同一 QA 包（1.1.8/1010038，09:08:34 装机）在**真正的字段卡**上复测（插件 → 内置插件配置 → 「网页搜索与获取」详情，卡 `[1153,673][2585,1212]`）：卡面 `#FFFFFF`、页底 `#FCFCFC`/`#FEFEFE`、卡顶逐行 `y=673 #DBDBDB`（只有 1 个设备像素；l4 亮档压白底理论值 `#D6D6D6`，差 3/255 按 JPEG 边缘平滑记）⇒ **新卡面 + 0.5px 描边已在机上**，续七十一的「新卡面还没上机」缺口关闭（仅亮档、仅字段卡这一面）。证据 [`20261214-surface-light`](../dist/acceptance/20261214-surface-light/summary.json)。
  - **由上面这条派生的新候选缺口（未判、未改）**：列表行卡仍是 `workspace_panel` 灰底（`DesktopPluginsPane.ets` 的 `:2858`/`:2939`/`:3163`/`:4270` 同一档），而 WebUI 同页 `PluginManagerPage.module.css` 的 `.card`/`.cards`/`.group` **都没有 background**（行直接铺 base 页，hover 才出 `interactive-bg-hover`，见该文件 `:529`/`:666`）⇒ 原生那层灰底是形态偏离；是否统一成「透明行 + hover wash」要产品口径。**（2026-12-14 已按「透明行 + hover 薄纱」落地，见下方「插件管理页列表行的『透明行 + hover 薄纱』与承载面档位收口」一节。）**
- **续七十纠偏（改的是取值，不是风格）**：四条真值修正已进库 —— ①预览徽章底拆出独立资源 `desktop_preview_badge_fill`（亮 deepseek-100 / 暗 deepseek-800），不再借问题推荐卡的令牌（那张卡的暗档是 bluish-800，徽章会发灰）；②插件工具浮层（菜单材料面）描边降 `l3`（`[data-menu-material]` 把 `--dsw-elevation-stroke-color` 降到 l3），会话环境面板仍 `l4`；③徽章 12/18（新增 `DESKTOP_TYPE_BADGE_LINE`）与权限药丸 13/20 入令牌；④`workspace_timeline_done` 亮档改 `green-500` 与暗档同值。门禁 [`check-native-surface-tokens.mjs`](../tools/check-native-surface-tokens.mjs) 相应对了三处：徽章独立底色两档、时间线完成态两档、菜单材料描边必须 l3，并配五个新变异体（`--self-test` 现 17/17 判红）。真机深色档读数：设置 → 插件 → 「内置插件配置」四张卡，卡内像素 `#2C2C2E`、卡外 `#252527` ⇒ 卡比面板亮一档 = `--dsw-alias-bg-layer-2` 的深色值（[`settings-plugin.jpeg`](../dist/acceptance/20261214-ui-parity-align/settings-plugin.jpeg)）。边界：徽章像素仍未取到（样本是带字符串标题的 hero，徽章按 `EmptyHero` 契约收起）；亮色档未取（设备停深色）。


### 插件槽三张浮层卡的玻璃材料（2026-12-14）

上一节把会话头浮层、插件设置卡、Hero 徽章收到了令牌；这一节补的是**插件槽自己的三张浮层卡**——原生菜单卡（`nativeMenuCard`）、助手空态卡（`assistantEmptyCard`）、加载/失败卡（`shellStateCard`），外加行投影卡的阴影。它们此前是 `workspace_panel` 实底 + 裸黑阴影，深色下发死、亮色下挡不住底下内容。

- **WebUI 真源**：`dsh-client-ui-primitives/src/client/MenuSurface.module.css:21-23` 的 `.material`（`background: var(--dsw-menu-surface-fill)` + `backdrop-filter: var(--dsw-menu-backdrop-filter)`）；`Menu.module.css:7-15` 的 `.list`（`padding: 4px` + `border: 0.5px solid var(--dsw-alias-border-l1)`，外沿描边由 prominent elevation 的 stroke 提供）；`gradient-shadow-text.css:20`（`blur(40px) saturate(150%)`）与 `:36-37`（prominent elevation 两层投影）。
- **改动**（只改承载面，不动插件包 / 注册接口 / Host 行为）：三张卡的底从 `workspace_panel` 换 `desktop_surface_menu_fill`，各叠 `.backdropBlur(DESKTOP_MENU_BLUR)`；描边统一 `DESKTOP_HAIRLINE_BORDER`（菜单卡取 `desktop_hairline_l1`，两张状态卡取 `l4`）；阴影色统一 `desktop_surface_shadow_prominent`、`offsetY` 取 `DESKTOP_ELEVATION_PANEL_OFFSET_Y`；菜单卡内边距 6 → 4、圆角 16 → `DESKTOP_RADIUS_LG`，两张状态卡 20 → `DESKTOP_RADIUS_XL`。
- **hover 档纠正**：菜单行与命令卡关闭行原来取实色 `desktop_hover_fill`（亮 `#F2F3F4` / 暗 `#28282A`），而 WebUI 菜单行的 hover 是半透明的 `--dsw-alias-interactive-bg-hover` ⇒ 换 `desktop_surface_hover`（亮 `#0F263148` / 暗 `#14FFFFFF`）。行投影卡阴影 `#1A000000` 也一并换成令牌。
- **门禁扩展**（`tools/check-native-surface-tokens.mjs`）：新增第 9 条判据把 `DesktopNativePluginSurface.ets` 纳入受检——必须 import 令牌、`desktop_surface_menu_fill` ≥3、`.backdropBlur(DESKTOP_MENU_BLUR)` ≥3、禁 `#17000000`/`#1A000000` 裸黑、必须引用 `desktop_surface_shadow_prominent`/`desktop_surface_hover`/`desktop_hairline_l1`，且不得再出现实色 `desktop_hover_fill`。`--self-test` 由 10 个变异体扩到 **15** 个（新增：菜单卡底色回 `workspace_panel`、去掉 backdropBlur、hover 回实色、阴影回裸黑；另补时间线绿回旧值）。
- **口径更正**：上一节记的「八条判据 / 六个变异体 / 17 项数值档」是当时的读数，**现在是十条判据 / 17 个变异体 / 18 项数值档**（7 个圆角 + 描边 + 模糊 + 7 档字号 + 2 个 elevation 参数）。
- **边界**：①ArkUI 只能画一层描边，菜单卡的「内沿 l1 + 外沿 l4」只实现内沿，外沿由阴影近似（记平台能力限制）；②`backdropBlur` 没有 `saturate` 档；③三张卡现在都会模糊背后的内容——空态卡背后是插件页面（页面本身透明）、菜单卡背后是工作台，与 WebUI 的材料语义一致，但**深浅两档的对比度真机读数仍未取**（本轮被并行线的设备占用挡住）。

### 插件管理页列表行的「透明行 + hover 薄纱」与承载面档位收口（2026-12-14）

上一节把插件槽三张浮层卡的**材料**收进了令牌；这一节收的是**插件管理页的列表行**与四处**档位**（危险行 hover、禁用档、分隔线、行内投影卡、页脚承载面、版本面板卡）。起因是续七十四在亮色实测里量错了一次面之后派生的候选缺口：列表行卡仍是 `workspace_panel` 灰底，而 WebUI 同页的行**根本没有 background**。

- **WebUI 真源（这一节的每条判据都钉在这几行上）**：
  - `dsh-client-ui-plugin-manager/src/client/PluginManagerPage.module.css:434-444` `.cards{gap:2px}`、`:446-456` `.card{margin:0 -8px; border-radius:var(--dsw-radius-xl)}`（**无 background**）、`:527-531` `.cardLink:hover{background:var(--dsw-alias-interactive-bg-hover)}`、`:523-525` `:active` 走 `interactive-bg-active`；
  - `dsh-client-ui-plugin-market/src/client/DiscoverSection.module.css:103-110` `.cards{gap:2}`、`:112-126` `.card{margin:0 -8px;padding:8px;border-radius:xl}` + `:122-126` `:hover` —— 发现页与插件列表同形；
  - `dsh-client-ui-primitives/src/client/Menu.module.css:278-282` `.item:disabled{opacity:0.4}`、`:356-360` `.danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}`（`design-platform.css:243` 亮 `rgba(236,19,19,0.05)` / `:398` 暗 `rgba(242,90,90,0.15)`）、`:352-354` `.danger .itemIcon` 取 `state-error-primary`、`:377-381` `.separator{background:var(--dsw-alias-border-l2)}`；
  - `dsh-client-ui-primitives/src/client/HoverCard.module.css:93-105` `.preview{border-radius:var(--dsw-radius-lg); background:var(--dsw-alias-bg-layer-1); box-shadow:var(--dsw-elevation-panel)}`（`gradient-shadow-text.css:34-35` = 0.5px stroke + `0 3px 8px rgba(0,0,0,0.03)` + `0 0 16px rgba(0,0,0,0.02)`）；
  - `dsh-client-ui-sidebar/src/client/SidebarRoot.module.css:866-883` `.footArea/.footerActions` **只有排布**（`flex` / `width:100%`），没有底色/描边/圆角/阴影；侧栏底色由 `:19` 的 `--dsw-specific-sidebar-fill` 那层根列绘制；
  - `PluginManagerPage.module.css:1878-1885` `.versionPanel{border:0.5px settings-card-stroke; border-radius:xl(20); background:settings-card-fill}`，而 `base.css:32-33` 的 `settings-card-fill/stroke` **就是** `bg-layer-2` / `border-l4`。
- **改动（A 线，`DesktopNativePluginSurface.ets` + `DesktopPluginsPane.ets`）**：
  1. **PEND-04 列表行**：三处行（插件列表行 `DesktopRuntimePluginRow`、内置插件配置行、发现页行）从 `workspace_panel` 实底 + `r12` 改成 **`Radius.XL`(20) + 透明 + hover 薄纱**（`desktop_surface_hover`）。负外边距 `margin:0 -8px` **不复制**——外层是 `Scroll`，负边距会被裁掉一条左缘（发现页处已有记录）。
  2. **hover 闸**：原版每个行 hover 都套 `@media (hover: hover)`，原生这层闸此前不存在。复用 `DesktopHoverPointer.ets` 的 `observe/release`，在 `DesktopPluginsPane` 里加 `hoverPointer` + `hoveredRowId` 两个状态与 `rowHover` / `rowHoverFill`：只有指针能力在场时才铺薄纱，同一时刻只亮一行，触屏点完不会留底色。
  3. **CONF-04 危险行**：菜单行 hover/focus 两臂共用一档填充，`item.danger` 时取 `desktop_surface_hover_danger`（亮 `#0DEC1313` / 暗 `#26F25A5A`，与 `design-platform.css:243/:398` **逐位等值**）。快照链确实透出 `danger`：`client.js` 的 `projectMenuItems`/menu/command-menu 三段原样带字段，stock 侧 `dsh-client-ui-workspace/src/client/index.ts:347` 的工作区删除就是 `danger:true`。
  4. **M-01 禁用档**：菜单行 `opacity(0.45)` → **`0.4`**（`Menu.module.css:278-282`）。
  5. **分隔线**：三处菜单分隔线从 `workspace_border` 改 `desktop_hairline_l2`（= `border-l2`，亮 `#1A000000` 0.1 / 暗 `#1FFFFFFF` 0.12）。
  6. **M-02 行内投影卡**：`workspace_panel` + 裸 `12` + 裸 `offsetY 4` → `desktop_surface_layer2` + `DESKTOP_RADIUS_LG`(16) + `desktop_hairline_l4` 0.5 描边 + `DESKTOP_ELEVATION_PANEL_OFFSET_Y`(3)。
  7. **M-03 页脚承载面**：`sidebarFooterMode` 从 `desktop_settings_panel` 实底改 **`Color.Transparent`**，由父侧栏面绘制 —— 原生此前等于给页脚套了一层 WebUI 里并不存在的卡。
  8. **M-04 版本面板**：`.versionPanel` 与版本失败卡从 `workspace_panel` + `workspace_border` 改 `desktop_surface_layer2` + `desktop_hairline_l4`（亮档 `#F4F5F6` → `#FFFFFF`）。
- **门禁**：`check-native-plugin-surface.mjs` 新增 `checkSlotSurfaceTier(nativeSurface, pluginsPane)` —— **22 条断言**，覆盖「危险行取 danger 档且令牌资源真实存在 / 禁用档 0.4 且旧 0.45 禁回流 / 分隔线 ≥2 处 l2 / 行内投影卡 layer2+lg+l4+elevation offset 且裸 12 禁回流 / 页脚承载面必须透明 / hover 闸与 `rowHoverFill` 在场 / 列表行 r-xl + 透明 + 自报 hover 且不得再出现 `workspace_panel` / 版本面板 layer2+l4 ≥2 处」；`--self-test` 新增 **7 个变异体**（危险行回通用 wash、禁用档回 0.45、投影卡回 opaque、页脚分支被删、薄纱换 `workspace_selection`、列表行回 `workspace_panel`+r12、版本面板描边回 `workspace_border`），逐个 `assert.throws` 判红。主跑 rc=0、`--self-test` rc=0。
- **边界 / 未覆盖（不记通过）**：①**危险行的图标墨色**没改——`Menu.module.css:352-354` 要求图标走 `state-error-primary`，而原生图标是预着色 media，`fillColor` 会不会把彩色 SVG 洗掉**没有真机读数就没有依据**；②`elevation` 的第二层柔光与 `blur(40px) saturate(150%)`、以及 `corner-shape.css` 的超椭圆角，ArkUI 单 shadow / 无 saturate / 圆角矩形三种表达不出，记平台限制；③`statusTag` 与搜索框的填充档没取真源值就没动（不硬造）；④**本轮无构建、无装机**：所有结论是「源码 + 令牌取值逐位对账 + `CompileArkTS` 0 error」，亮暗两档的观感对账留到下次构建。
- **证据**：[`20261214-align-plugin-slots`](../dist/acceptance/20261214-align-plugin-slots/gap.md)（`gap.md` 带 file:line 溯源、`changes.md`、`summary.json`、9 份门禁原始输出 + `compile.log`）。

### 桌面 chrome 的 hover 铺底（2026-12-14）

上一节把插件槽自己的浮层收进了令牌；这一节补的是**工作台 chrome 的 hover 铺底**——覆盖面最广的一处，此前整条侧栏与坞的 hover 都是不透明实色。

- **WebUI 真源**：`--dsw-alias-interactive-bg-hover`（亮 `rgba(38,49,72,0.06)` / 暗 `rgba(255,255,255,0.08)`，`dsh-client-ui-theme/src/styles/design-platform.css:245` 与 `:400`）。用到它的是 `dsh-client-ui-sidebar/src/client/SidebarRoot.module.css:379,522,694,742,794,810`（`.panelRow` / `.panelEntry:hover` / 图标钮）与 `dsh-client-ui-dockkit/src/client/components/dockkit.module.css:467,473,476`（`.addTab:hover` / `.tabClose:hover` / `.tab:hover`）；坞页签**激活**态另走 `.tabActive`（同文件 `:481-484`）的 `--dsw-alias-markdown-tag`。危险 hover 另有一档 `--dsw-alias-interactive-bg-hover-danger`（亮 `rgba(236,19,19,0.05)` / 暗 `rgba(242,90,90,0.15)`，同文件 `:243` / `:398`），原生侧还没有对应令牌（CONF-04）。
- **原生旧形态**：`chromeHoverFill()` 统一返回不透明的 `workspace_selection`（亮 `#ECEEF0` / 暗 `#2D2D2E`）。深色下原版是一层薄纱、原生却把底下内容盖成实色；亮色下也比原版重一档。
- **改动**（`DesktopWorkspace.ets`，只换 hover 臂，不动选中/激活臂）：
  1. `chromeHoverFill()` —— 一次改动覆盖标题菜单钮、侧栏搜索/筛选、导航钮（日程/更多/账号/插件/插件面板）、坞关闭/更多/加号/拆分/全屏/收起；
  2. `newSessionFill()` 的收起态轨道分支；
  3. `SidebarResizeHandle` 的 `sidebarGripHover`、`DockResizeHandle` 的 `dockGripHover`（两条分隔条）。
- **有意保留的两臂**：会话行**选中**仍用 `workspace_selection` 实底（整行要「看得出选中」；原版 selected 与 hover 共用同一档，这里只把 hover 臂换成 wash，记作取舍）；坞页签**激活**态仍用 `workspace_selection`（原版 `.tabActive` 是 `--dsw-alias-markdown-tag`，base `#F1F3F5` / dark `#2C2C2E`，与现有 `hover_solid` 的 dark 值并不相等，等设计口径定了再动）。
- **门禁**（`tools/check-native-surface-tokens.mjs` 第 10 条判据）：`chromeHoverFill` 函数体必须引用 `desktop_surface_hover`，`DesktopWorkspace` 里该令牌 ≥4 处；`--self-test` 扩到 **17** 个变异体，新增「`chromeHoverFill` 回实色」与「wash 档整体回退成 `workspace_selection`」两条。

### 坞页签激活档与设置侧受控 hover（2026-12-14）

上一节把 chrome 的 hover 统一成 wash，但坞页签的**激活底**与设置页的**导航格 / 紧凑 chip**还挂在旧口径（`workspace_selection` 实底 + 系统灰高亮）。这一节把这三处收敛到 WebUI 的精确值。

- **WebUI 真源**：`dsh-client-ui-dockkit/src/client/components/dockkit.module.css:481-484` 的 `.tabActive{background:var(--dsw-alias-markdown-tag)}`（= bluish-75 `rgb(241,243,245)` / bluish-850 `rgb(44,44,46)`，`design-platform.css:71,73,275,430`）；同文件 `:475` 的 `.tab:hover{background:var(--dsw-alias-interactive-bg-hover)}` 且位于 `.tabActive` 之前 ⇒ **激活 chip 不叠 wash**；`dsh-client-ui-settings-general/src/client/SettingsRoot.module.css:193` 的 `.navCell:hover` 同属 `interactive-bg-hover`（`:245` 亮 `rgba(38,49,72,0.06)` / `:400` 暗 `rgba(255,255,255,0.08)`）。
- **改动**：①新增表面令牌 `desktop_dock_tab_active`（亮 `#F1F3F5` / 暗 `#2C2C2E`，亮暗两档都入包）；坞页签外层 Row 的激活底改取它，内层 chip 激活时透明、非激活时铺 `chromeHoverFill('dockTab-…')` 并回写 `chromeHover`；②侧栏折叠钮的 hover 从系统高亮换成 `chromeHoverFill('sidebarToggle')`；③设置页新增 `hoveredNavId` / `hoveredChipId` 两个状态，导航格与紧凑 chip 都关掉 `HoverEffect.Highlight`、改铺 `desktop_surface_hover`（选中态仍是品牌实底，不叠 wash）。
- **门禁**（`tools/check-native-surface-tokens.mjs`）：判据 7 改成**按文件钉预算**（`HIGHLIGHT_BUDGET` = pane 1 / pluginSettings 1 / settingsPane 0 / workspace 0）——只剩两颗**品牌实底钮**（提交 `desktopComposerSubmit`、插件设置保存）可留系统高亮，wash 会把品牌底洗淡；并新增 **7b**（坞页签激活底必须取新令牌、非激活必须接 `chromeHoverFill('dockTab-…')` 且回写、折叠钮必须接 `sidebarToggle`、禁止回 `workspace_selection`）与 **7c**（设置页两个 hover 状态必须存在、`desktop_surface_hover` ≥2 处）；`--self-test` 扩到 **23** 个变异体（新增 ⑱ 激活底回旧实底、⑲ 页签 hover 回系统高亮、⑳ 折叠钮回系统高亮、㉑ 紧凑 chip 回系统高亮、㉒ 提交钮高亮被删、㉓ 保存钮高亮被 wash），实测 **23/23 判红**后主跑 rc=0。**这条预算是在并行线把会话区三颗钮（加号 / 锁权药丸 / hero 原版选项）也转成受控 wash 之后收口的**，否则「≥5」会在合并树恒红。
- **真机读数**（平板 `7ZU0226403000317`、QA 包 `com.dshm.dshmstartupqa` 1.1.8/1010038、深色；构建 09:28:37 出 `entry-default-signed.hap`，`tools/update-device.mjs --skip-build` 于 09:31 覆盖安装并按 HSP→HAP 冷启；方法 = `uitest dumpLayout` 的 `backgroundColor` 运行时 ARGB，并用 `snapshot_display` 截图复算均值）：

  | 样本 | 读数 | 结论 |
  | --- | --- | --- |
  | 右坞激活页签外层 Row（QA-W3 会话子窗，`desktopDockTabStrip-0`） | `#FF2C2C2E` | = `desktop_dock_tab_active` 深档；旧 `workspace_selection` 深档 `#2D2D2E`，精确 ARGB 可辨 |
  | 非激活页签 hover（`uinput` 移到 `(2376,425)`） | `#14FFFFFF` | = `desktop_surface_hover` 深档；激活 chip 仍透明（外层保持 `#FF2C2C2E`） |
  | 设置导航格 `settings.general` hover | `#00000000` → `#14FFFFFF`，移出回 `#00000000` | 受控 wash 生效，系统高亮已撤 |
  | 设置选中行 `account` | `#FF43454A` | 选中态仍是 `desktop_settings_nav_selected`，不被 wash 冲淡 |
  | 第二量具：页签带截图均值（`2040,402-2200,407` 与 `2330,402-2420,407`） | 激活 `#2C2C2E`(44.0) → hover 下仍 44.0；非激活 44.0 → hover `#39393A`(57.3) | 与 `#14FFFFFF` 压在 `#2C2C2E` 上的公式值同向（JPEG 均值略低），且证明**激活 chip 不叠 wash** |

- **边界 / 未覆盖（不记通过）**：①亮色档没有取（`#F1F3F5` vs 旧 `#ECEEF0`、wash 亮档 `#0F263148` 都未验证）——设备停深色，未改设备主题；②设置页紧凑 chip 的 hover 没取到（本轮窗口 1582 px 走左侧导航栏，不是 compact 分支）；③侧栏折叠钮只做了静态与同一套 `chromeHoverFill` 的复用（上一轮已在导航行取过 wash 读数），没单独取像素；④合并树阈值已随并行线收口（判据 7 改成按文件预算 1/1/0/0，主跑 rc=0、23/23 变异体判红），不再存在「≥5 恒红」；⑤**身份竞态**：本轮 `qa-identity/apply` 的 `backup/` 被并线 `restore` 删掉，`restore.mjs` 因此报 `ENOENT backup/manifest.json`，已手工把四件（`AppScope/app.json5` + 三处 `profile`/`build-profile.json5`）改回 `com.dshm.dshclient`，本线收尾时实读 QA 残留 0；随后并线在 09:47 又 `apply` 回 QA 继续构建，官方态的最终恢复归那条线的 `restore`——**身份所有权归当前构建方，不抢**。
- **证据**：[`20261214-dock-tab`](../dist/acceptance/20261214-dock-tab/summary.json)（`dump.json` 四次布局、`dock-idle/dock-hover/settings-nav/nav-after` 截图、`build.log`、`probe.py`）。

### 等值令牌批次：字号 / 圆角 / 描边三类裸值收敛到令牌层（2026-12-14）

上一节收的是**取值**（坞页签、设置侧 hover）；这一节收的是**名字**：把「取值与既有令牌完全相等」的裸值统一换成语义令牌，让字号 / 圆角 / 描边在代码里只剩一套档位。起因是只读审计 [`20261214-token-sweep`](../dist/acceptance/20261214-token-sweep/analysis.md) 给的存量表（圆角 332 处、字号 1209 处、可单侧映射的颜色 52 个）。

- **口径（等值怎么证，不靠口头承诺）**：落盘工具 `dist/acceptance/20261214-token-batch/transform.mjs` 用与 `tools/check-design-tokens.mjs` **同一组正则**扫描 `entry/src/main/ets`，只在 `.fontSize(...)` / `.borderRadius(...)` / `.borderWidth(...)` 的**实参位**替换，跳过整行注释与 `token-exempt` 行，并用引号状态机避免改到字符串里的同形文本；机检 `verify.mjs` 把产物里的令牌按反查表还原成字面量、剥掉 import 后与源文件**逐字比对** ⇒ 142 个文件 / **1666 处**，0 处不一致。
- **映射（逐值核对真源）**：fontSize 10/11/12/13/14/15/16/18/20 → `Fs.CAPTION_XS/MICRO/CAPTION/COMPACT/SECONDARY/SUBHEAD/TITLE_S/TITLE_M/TITLE_L`；borderRadius 6/8/12/16/20/999 → `Radius.XS/S/M/L/XL/PILL`，4 → `DESKTOP_RADIUS_XS`、28 → `DESKTOP_RADIUS_PANEL`（platform 的 `Radius` 没有 4 与 28 两档）；borderWidth 0.5 → `DESKTOP_HAIRLINE_BORDER`（WebUI 的描边是 0.5px，不是 1px）。`Fs` / `Radius` 走 `appstate` 入口（与仓内 39 个既有文件的写法一致），`DESKTOP_*` 走相对路径 `*desktop/DesktopSurfaceTokens`；多行 import 只在闭合大括号前追加，括号里的注释原样保留。
- **读数**：`check-design-tokens` **2203 处 / 149 文件 → 537 处 / 106 文件**（−1666，−75.6%），棘轮已按 `--update-baseline` 调到 537 / 106；`check-radius-scale` / `check-color-refs` / `check-import-path` / `check-webui-slot-contract` / `check-immersive-material` / `check-web-glass-skin` / `check-native-plugin-surface` / `check-permission-surface` / `check-bridge-methodlist` / `check-tools-syntax` / `check-doc-index` / `check-doc-refs` 均 rc=0。
- **编译**：`check-arkts-entry` 在**改动前**与**改动后**各跑一次，两次都是 **0 error**（`dist/arkts-entry/compile.log`）——批改只换名字不换值，编译器把 1666 处新实参全部接受，所以这一层是实读，不是推断。
- **两壳共享件**：`entry/src/main/ets/form/pages/UsageCard.ets` 与 `phone/.../form/pages/UsageCard.ets` 是 `check-dual-shell-parity` 的 E2 逐字节对，只改一侧会让该闸判红。本轮把同一份内容同步到 phone 侧，并单独跑 phone 的 `default@CompileArkTS`（`BUILD SUCCESSFUL in 1 min 6 s 170 ms`，47 tasks，0 error），`check-dual-shell-parity` 随后 rc=0（7 个纯共享文件逐字节一致）。
- **边界 / 未覆盖（不记通过）**：
  1. **没有一条真机读数**：设备此刻被并行线的帧采样占着（`dist/acceptance/20261214-frame-device` 仍在写），本批次一次输入、一张截图都没取。所以「观感不变」只有**机器口径**（等值 + 编译），没有**像素口径**。
  2. **颜色与阴影没进这批**：92 条审计里还剩 28 条未覆盖，绝大多数属这两类——颜色字面量多为**单侧**等值（只抄了亮或暗一侧），阴影 alpha 换档会真的变浅（`#17000000`→`#0D000000`），两类都要真机；且两份 `desktop_surface_tokens.json` 此刻正被并行线改取值，套用会与那条线的口径打架。
  3. **lineHeight 整类不动**（361 处）：行高字面量与 WebUI 字号成对给出（16/18/20/22/24/26/28），折算成乘法行高会有 0.1–0.3vp 漂移，沿用上一轮「成对保留 + `token-exempt`」的裁决。
  4. **两个并行线在改的文件没进这批**：`pages/DesktopWorkspace.ets`（还剩 68 处等值可换）与 `view/SettingsPane.ets`。第三个 `desktop/DesktopConversationPane.ets` 分两步走：它同时带着并线的受控 hover 改动（`HoverEffect.Highlight` 4→2 + wash 注释），所以 `121dc8c8` 那批**没带它**；等并线 `fefeae82` 把 hover 落库后，这份 diff 只剩令牌替换，再以 `f787d0b9` 单独补交它的 49 处 ⇒ 本批次 1666 处**最终全部入库**。
  5. 剩余 537 处里 `no-token` 67 处（radius 1/2/3/5/7/10、fontSize 9/12.5/24/26/28/30 等）在令牌层**没有同值档**，要新建令牌才能收敛，属设计决定，不照抄成假令牌。
  6. **`check-native-surface-tokens` 中途红过、收尾绿，两个状态都不是本批次造成的**：串行三次读数——①我跑时判据 7 已是并线改成的按文件预算（`1c17e126`，`HIGHLIGHT_BUDGET` = pane 1 / pluginSettings 1 / settingsPane 0 / workspace 0），而「会话区三钮 Highlight→wash」的文件改动那时只 `git add` 了、没提交 ⇒ HEAD 版 pane **4** > 1，**红**；②并线 `fefeae82` 提交这三钮（**不含**我的令牌替换，我那份还在工作树未暂存）；③我补交 49 处后（`f787d0b9`），在 **HEAD 的干净检出**里复跑 **rc=0**。本批次一行 Highlight 都没动（`audit-foreign.mjs` 已证）：红是并线拆分提交的中间态，绿是并线补提交的结果，两个读数都照实记，不把任何一边写成「本轮通过」。
- **这一轮的门禁不再只是「合并树口径」**：收尾用 `git worktree add --detach <dist>/…/tree-check HEAD` 拿**干净检出**复跑，而不是只在被三条线同时改的工作树里跑——`check-design-tokens` **537 处 / 106 文件 = 基线**（rc=0，说明 `--update-baseline` 记的数与真实提交树一致）、`check-radius-scale` rc=0、`check-color-refs` rc=0（732 处 `$r('app.color.*')` 全部命中 base/dark）、`check-native-surface-tokens` rc=0、`check-dual-shell-parity` rc=0；复核完即 `worktree remove`，不留第二份树。
- **证据**：[`20261214-token-batch`](../dist/acceptance/20261214-token-batch/summary.json)（`plan.json` 1666 条逐处记录、`verify.json`、`foreign.json`（夹带检测：141 干净 / 1 夹带）、`residual-gaps.md`（剩余量与 92 条审计对照）、`gate-*.txt`、`arkts-entry-baseline.txt` / `arkts-entry-after.txt` / `arkts-phone-compile-2.txt`、五个分区的 `verify-P1…P5.md`）。

### 原版侧栏行内扩展 `sidebar.session.row.leading/trailing/hover`（2026-12-12）

原生侧栏行过去只在**按需详情**里承接这三个内联扩展：要用户先在行菜单里点「原版详情」，才有一块整页 ArkWeb 把三个槽画成居中卡。本轮补的是**行内投影**：哪一条行处于「悬停 / 真实键盘焦点 / 该行菜单展开」之一，就在侧栏右缘之外、与它同高处挂一张原生卡，卡内是同一个精确会话的 `leading`、`trailing`、`hover` 三个槽。

形态与实现见 `DesktopWorkspace.ets` 的 `rowProjectionRect()` 与 `SidebarRowProjectionLayer()`：

- **侧挂，不压行**：卡 `x` 取侧栏列表右缘再外移 6vp，`y` 与目标行同高；位置由 `sidebarListBounds` 右缘加目标行 `Area` 算出。宽 200–320vp（窗口越窄越收，放不下时整卡不出；本轮窗口实测 320vp = 608px）、高取页面实测骨架高度、上限 420vp。原版侧栏悬浮卡也在同一位置。
- **页面侧**：`sidebar-session-row` 模式只放行唯一 `data-dshm-native-sidebar-session-row=<sessionId>` 骨架，其余照旧只隐藏不卸载、真实弹层照常放行。
- **打包补丁**：`WorkspaceBrowser` 的注册条件扩成「详情或行内」两种 mode 并共用同一个 helper；旧核心的详情专用 helper 与单 mode 注册会就地升级，重打不叠加第二份。
- **快照严格** `{sessionId, ready, error}`：内容与点击都在原版 DOM 里，原生不另建命中表；高度由原生注入脚本按骨架矩形现测，不由插件上报。

上一轮遗留的一处宿主回归在本轮定位并绕开：

- 卡宿主是一条 ArkWeb。实测即使设 `HitTestMode.None` + `enabled(false)`，**压在侧栏行上时仍会吃掉下面原生行的点击**：卡在行 2 下方时点 `y=1400` 命中不到行 3，点在卡片外 `y=1490` 才选中行 4（`layout-tap-16` / `17` / `18`）。改成侧挂后同一手势正常：卡在 `[1206,1326][1814,1417]` 时点 `(900,1400)` 选中行 3（`layout-float-02`）。
- 另一处是 `@Builder` 的值参数只在首次挂载被捕获（同一份坑 `SidebarSectionRows` 里有注释），原来按 `rowProjectionRect(target)` 传参，换行后卡的目标会话与位置都冻结；改为每个属性直接读 `this` 状态。

交互模型：

- 页面实测高度大于 0（`bodyReady`）才整卡可交互：`rowProjectionHitMode()` 返回 `bodyReady ? Default : None`，没内容时整层不接命中。
- ArkWeb 自身的 `enabled` **不能**跟着 `bodyReady` 关。真机实测 `enabled(false)` 会连带冻住这条 Web 的文档加载——卡页恒 `about:blank`、高度恒停在 48vp 探测值、快照恒 `empty`。现在只在 `surfaceState === STATE_FAILED` 时禁用；加载期保持 enabled，未就绪时的不可见 / 不可点靠 `hitTestBehavior=None` + `opacity 0`。同一份代码改这一处后，卡页 0.9 秒内就翻 ready。
- 卡里的 Web 永不抢键盘焦点（`webFocusable()` 对 row 模式返回 `false`），焦点仍能在原生行之间走。
- 不画加载卡 / 失败卡，也不接受 `closeRequested`。
- 卡自身 `onHover` 回报宿主，宿主用 320ms 宽容期（`ROW_PROJECTION_HOLD_MS` 配 `holdRowProjection` / `releaseRowProjectionSoon`）把目标行留住；否则指针从行挪到卡上时行先失焦，卡会在能点到之前自我收起。

上一轮把 `sidebar-session-row-empty` 当渲染缺陷追，本轮按注册面收口：**它是正确判定**。内置 18 个插件都不注册 `sidebar.session.row.*`；QA 宿主 104 个已装客户端插件里，只有 `@deepseek-ai/dsh-client-ui-schedule` 注册 `sidebar.session.row.leading`（id `schedule-mark`）与 `sidebar.session.row.hover`（id `schedule-tasks`），且两者在 `!facts.hasActive` 时直接 `return null`；`sidebar.session.row.trailing` 在 104 个包里**零注册**。所以「没有 active 日程的会话」本来就没有行内内容，卡不出现是对的。

ready 判据仍在 `heroOptionsUsableContent` / `scanSidebarSessionRow`（`hostcore/plugins/dshm-native-plugin-surface/lib/client.js`），按 `[data-slot-item]` 计数、空包装不算内容。这套口径落在行内槽上的含义是「零贡献者 ⇒ `sidebar-session-row-empty`」，对有贡献者（schedule）成立；上一轮写过「把探针放进真正的 item 包装后才 ready」，本轮仍无法稳定复现「裸文本算不算内容」，**裸文本是否被计入不作结论**。

正向真机用合成数据完成（零模型调用）：`POST /api/schedule/create` 给目标会话建一条 active 日程（标题 `QA-ROW-MARK`、`after_seconds=172800`、`target.kind=session` 指向 QA 会话）后卡随即点亮——`row diag state=ready h=70`，卡 Web `opacity=1`、高 133px（=70vp×1.9）、`hitTestBehavior=Default`；换行后卡跟随且仍 ready；在卡内点击一次，前后都是同一行 selected（**卡内点击不改变侧栏选中行**）。删掉日程后 `schedule/catalog` 回 `[]`，`row diag` 回 `err=sidebar-session-row-empty`，卡退回 `opacity=0` / 91px（探测高）。该插件的行内贡献本身不可点（`onClick` 只做 `stopPropagation`），所以「卡内可交互」目前的证据只到「卡内点击不影响原生选中」。

诊断口径：这条链路在 a11y 树里分不出「骨架缺失 / 骨架空 / 会话不符」——未就绪时 `accessibilityLevel('no-hide-descendants')` 会把子树藏掉，只剩 2 个节点。唯一可靠的口径是 `hilog.debug` 的 `row projection state=ready|idle err=…` 一行（只在结论变化时打）。悬停路径仍无法自动化（`uitest` 没有 hover 注入、会话行不在 Tab 焦点序），所以正向验证走「临时 QA 触发器 + 合成日程」；触发器已在本轮改动里删除。

正式形态（触发器已删）重装后负向复验通过：冷启 35 秒、连续点三条侧栏行、以及重启进会话后各拍一次布局，内容区之外都不再出现第二块 Web 节点（6/6）；行点击三连每次 `selected` 唯一且跟着目标行切换；原生设置里的插件分区仍出真实正文、无失败卡，关闭后内容区 Web 恢复 `opacity=1` / `hitTest=Default`；同一时段 `row projection` 日志 0 行，说明没内容就没挂过卡。

门禁：`tools/check-native-plugin-surface.mjs` 新增 `checkSidebarSessionRow`（页面侧）与 `checkSidebarSessionRowSurface`（ArkUI 半边），变异体覆盖「错值也认 / 忽略唯一性 / 没内容也接命中 / enabled 跟着 `bodyReady` 关（会冻住加载）/ 抢键盘焦点 / 没量到高度就露出 / 仍画状态卡 / 卡内命中区被换成输入浮层的零面积表 / 投影卡回到 incognito / 卡内不再隐藏对话框」，全部判红；`check-arkts-entry` 0 error。

边界与未覆盖：真实悬停路径仍取不到设备读数——`uitest` 没有 hover 注入，`uinput -M` 在本机报 `Mouse is invisible`，会话行也不在 Tab 焦点序里（焦点从工作区行直接跳进内容区 ArkWeb）。无 hover 的触屏设备不会出卡，`leading` 的常驻呈现（逐行一份 ArkWeb）代价过高，未实现。卡内控件只验到「卡内点击不改变原生选中行」这一层：该插件的行内贡献没有可点控件，「插件控件被点击后的可见结果」仍未取到读数。

证据见 [`native-sidebar-row`](../dist/acceptance/20261212-native-sidebar-row/)：`layout-tap-*.json` 为压在行上的点击读数，`layout-float-01..04.json` 为侧挂落点与同一点击的读数，截图在 `screens/`，`device-interactive-round.json` 由同步进行的另一轮写入。本轮收口的关键三份是 `device-round5.json`（合成日程点亮与清理回路，逐项读数在 `r5-00..05.json`）、`qa-plugin-slots.json`（104 个已装插件的槽位注册面）、`device-url-probe.json`（卡页 URL 与 hilog 探针）；`device-round4.json` 是 `.enabled` 解冻前后的对照，`device-final.json` 是正式形态的负向与无回归读数（布局在 `r6-00..15.json`）。

### 原版 Quick Launcher 输入浮层与 Context Orb（2026-12-12）

MatePad Edge 同一隔离 QA 应用、同一 Host 验收未经修改的 `@homily/dsh-quick-launcher@0.3.0` 与 `@xiaozou-wine/context-orb@0.1.1`。Quick Launcher 原版设置使用合成目录与 `README-ALPHA.md`；原版设置中编辑新文件名仍会触发 `currentTarget.value` 错误，本轮未绕过该行为。`before-toggle-npm-files.json` 与 `after-toggle-npm-files.json` 核对两插件共 8+9 个 npm 发布文件哈希保持一致，未改官方包。

Stock WebUI 基线保留两种插入判据：B 在光标处插入 `synthetic-alpha`，得到 `L synthetic-alpha\nR`；A 的草稿为 `AXZ`，选中 `X` 后插入得到 `A synthetic-alpha\nZ`。Quick Launcher 启停、停用态挂载、重新启用及重启后的 A/B 回访均使用合成会话和草稿；原版控件在 composer 对应位置显示，原生 RichEditor 的选区与插入点保留。

两会话隔离在**当前构建**上复跑（含插件清单重载、`dsh-pet` 0.4.14 升级、新装未适配样本 `dsh-cost-meter` 1.9.111）：会话 A 的 `QA-RIGHT` 草稿带「已恢复上次草稿」提示，会话 B 输入框为空、只有占位提示，切回 A 草稿恢复且消息条数不变；右槽 `继续` / `QA-TAB2` 两个会话都在位。三张截图都没有新增用户消息（零发送）。证据 [`session-ab-isolation`](../dist/acceptance/20261212-session-ab-isolation/)。

长会话 Context Orb 在 400 轮、20,000 步合成会话中，两次停用态冷启分别在 24.565 秒与 24.260 秒仅显示 Orb；点击可打开约 `717K` 的原版估算详情并由外部点击关闭，尾部内容保持。启用 Quick Launcher 后冷启 24.813 秒两控件均在位。A/B 插入与会话回访均精确匹配且无发送，三个合成会话的压缩历史 SHA-256 前后相同。此前“隐藏期间 Web 首次加载超时会误销毁”的问题已修正；按当前 Host/session 读取状态，文档缺失时有界恢复。workflow 为 127/152 通过、25 项既有非零、0 变化。Input History、通用 submit、命令、附件或任意 React overlay 尚未覆盖。

证据见 [`native-input-overlay`](../dist/acceptance/20261212-native-input-overlay/)；stock WebUI 基线为 `baseline-stock-A-selection.json`、`baseline-stock-prompt-insert.json`，原包完整性为 `before-toggle-npm-files.json` / `after-toggle-npm-files.json`。最终真机证据：停用态重启与 Orb 详情 `l-disabled-{restart,repeat-restart,solo-orb,repeat-solo-orb}.json`；重新启用与控件 `l-enable-enable.json`、`l-enabled-{mounted,restart,long-orb}.json`、`l-enabled-profile-config-markers.txt`；A/B 原生结果与回访 `l-{A,B}-{result,revisit}.json`、`l-cold-{A,B}-revisit.json`；历史完整性与门禁 `l-{before,after}-session-sha.json`、`l-workflow.json`。原版设置页 `currentTarget.value` 错误仍记录于 `baseline-stock-host-and-published-settings.log`。

### 原版输入区右侧槽 `conversation.input.right`（2026-12-12）

原生输入区现在通用承载原版 `conversation.input.right`：同一份 input-overlay ArkWeb 在输入卡 portal 里再挂一个右槽容器，按页面实测内容宽度在原生工具栏里预留（0 宽即不预留），并把实测宽度与控件矩形回传原生命中表。插件拿到的 `inputActions` 增加 `setDraft`/`submit`：`setDraft` 只在页面内暂存，`submit` 先向原生取一次性令牌，再由宿主既有冻结发送链派发；原生侧要求宿主、会话、草稿版本、文档世代一致，且当前非忙碌、无 IME 组字、无附件、无引用，任一不成立即拒绝且不改原生草稿。提交必须由右槽内的真实指针按下授权。

门禁新增：桥方法表四项（`captureInputRightAction` / `submitInputRightAction` 与既有两项）、快照脚本必须透传 `right`（挡住“页面报了、原生读不到”的退化）、一次性令牌与陈旧令牌、附件/IME/忙碌/引用守卫、失败不得谎报成功；`check-native-plugin-surface --self-test` 与 `check-bridge-methodlist --self-test` 均带对应变异体。输入浮层的注入改为“先撤销已知补丁再重打”，避免组件改动进不了产物。

真机（MateBook 14 2in1、`com.dshm.dshmstartupqa`、核心 `0.2.3-alpha.3+dshm.28`）2026-12-12 复跑（`QA-RIGHT`）：

- 上一轮“条目缺失”的根因是**安装态**，不是右槽挂载：原生插件页显示已安装/已启用，但 Host 从未把该包编入客户端模块图。页面内探针 `sty=0`（插件注入的 style 从不出现，说明 `apply()` 没跑）、`res=0 / tot=96`（页面从不请求含 continue 的客户端资源），同时“添加插件”对该包提示“该插件已安装”。在插件详情页卸载后，用“添加插件 → 地址 `dsh-continue-button` → `registry.npmjs.org` → 确认安装 → 启用插件”重装，同一探针变为 `res=1`、右槽子节点 `ch=8`。
- 重装后右槽正向成立：原生工具栏在“完全权限”与“请选择模型”之间上屏原版药丸（文本是上一轮写入 `localStorage` 的 `QA-RIGHT`），ArkUI 预留节点 `desktopComposerInputRight` 实测 `[2122,1856][2324,1909]`（202×53 设备像素）；页面 CSS 视口 852×810，右槽容器 `439,735,140,28`、铅笔按钮 `550,735,22,28`。
- 提交链在真机成立：点右槽“发送”文本确实经原生冻结发送链提交，会话新增 3 条正文为 `QA-RIGHT` 的用户消息；3 次都在本机立即失败于 `no adapter registered for provider 'token-saver-local'`（零模型调用、零外发），且原生输入框仍停在占位符——插件文本没有覆盖用户草稿。
- 铅笔触摸已修通（2026-12-12 第二轮）：坐标本身对（铅笔在设备像素 `≈2280–2320 × 1870–1895`），触摸也确实到了页面——页面探针读到 `pointerdown` 可信、`click` 目标就是铅笔 SVG、`focusin` 目标就是插件输入框，但紧接着 `window blur` 把 DOM 焦点退回 `body`，插件的 `onBlur=commitEdit` 立刻退出编辑。`hilog` 侧的因果是 `OnFocusOnFormField → NWebDelegate::OnFocus → OnFocusOnNonFormField`：ArkUI 在**点击之后**才把平台焦点交给 ArkWeb，ArkWeb 拿到平台焦点会把 DOM 焦点重置成 `body`。
- 修法两层：原生 Web 在 input-overlay 模式下 `focusOnTouch(true)`（按下就交出平台焦点，减少后到的焦点交接）；宿主插件（`dshm-native-plugin-surface`）加一层右槽焦点护栏——只拦“刚点过右槽（300ms 内）且页面已失焦”的 `focusout`，并把焦点还给原控件（50ms 重试、最多 4s）；点页面别处、点原生输入框、Esc 都照旧交给插件自己提交/取消。
- 真机复跑（同一隔离 QA 应用与核心）逐项通过：点铅笔进内联编辑且文本选中、键入生效、Esc 取消回到药丸且值不变、点原生区失焦保存后药丸更新、等待落盘后重启仍保留新值；未参与开发的原版 `dsh-editable-send@1.0.1` 在同一右槽点铅笔同样进编辑并持有焦点（`act=dshCbInput`）。
- 那 3 次提交是上一轮定位铅笔坐标时误点“发送”造成的，记录在证据里；同机隔离 QA 合成会话、provider 缺失即失败，没有外发。
- 右槽提交语义补验（2026-12-12 第四轮）：内联编辑里按 Tab，插件自己的 `onBlur=commitEdit` 提交并回到药丸展示态、焦点按页面顺序移到同一右槽的下一颗药丸，原生输入框仍是占位符（无 Tab 字符或插件文本泄漏）；按 Enter 同样提交（药丸改为新值）。原因是焦点护栏只拦「刚点过右槽 300ms 内且页面已失焦」的 `focusout`，键盘引起的失焦不在护栏范围内，插件的提交语义原样保留。IME 组字期间的行为仍未取得真机读数（`uitest` 无法注入组合态），原生 `submit` 守卫里的 IME 判据不变。

证据见 [`native-input-right`](../dist/acceptance/20261212-native-input-right/)，其中 `device-round-summary.json` 为第一轮真机读数，`right-slot-device-round2.json` 为第二轮（挂载与提交链）读数，`right-slot-device-round3.json` 为本轮铅笔焦点修复的结论、逐项读数与截图清单，`tab-enter-round4.json` 为 Tab / Enter 提交补验；临时页面探针已逐字还原，核心 `client.js` 与构建产物一致。

**右槽存在性 A/B（2026-12-13，两款右槽插件全停）**：同时停用 `dsh-continue-button` 与 `dsh-editable-send` 后 10 秒，`desktopComposerInputRight` 整块从 a11y 树消失（不是留 0 宽空位），左槽同样不出现、镜面上零 `继续`/`QA-TAB2` 文本；两条 `enabled:true` 后 12 秒回到 `[1440,1614][1742,1667]`（302×53）两个控件齐。三步期间 `session/prompt` 计数为 0 ⇒ 零贡献者时不留点不到的空白，与「覆盖层不在时撤销侧槽预留位」同一口径。也就是说：**停用只影响自己那颗控件，不会把整块槽留成幻影**；反向（全部停用）也不会把槽撑住。

**references 守卫已取得设备读数（2026-12-13 补）**：此前「造不出非空引用」是量具问题，不是实现问题。会话窗里（空白会话、快照已就绪）输入 `@` 会打开原版结构化引用面板（`desktopPaletteChoice-N` 行，目录行另有 `desktopReferenceDrill-N`），钻进 `bin/` 选文件后草稿里出现引用芯片。同一颗插件「继续」按钮、同一坐标路径：草稿只有纯文本时点下去真的发出（`session/list` 的 `asOfSeq` 2→58、`blank=false`、会话里出现用户消息「继续」）；草稿带文件引用时点下去**零发送**（`asOfSeq` 仍 2、`blank=true`、`lastPromptAt=null`，芯片原地保留）⇒ `inputRightActionAllowed()` 的 references 非空分支在真机确实把提交挡在捕获阶段。**attachments 当时还没有读数**（后一轮查明是快照闸门，见下两段）。**量具提醒两条**：①插件按钮的可点面要用 a11y 节点（`button 继续` / `button 改要发送的文本` / `button QA-TAB2`）取坐标，直接点原生预留矩形会点到别的控件——前几轮「点右槽没反应」就是这么来的；②引用面板只在会话快照已就绪时打开，400 轮主窗里 `@` 不弹，空白会话子窗里 1 秒内就弹。本轮对照臂误走了默认模型一次（`qa-mock` / `token-saver-local` 对新会话都报 `session/model-unavailable`），已用 `session/cancel` 停掉并把 `dsh-token-saver-plugin` 还原成停用。证据 [`right-guard-refs`](../dist/acceptance/20261213-right-guard-refs/)。

**附件路径（2026-12-13 补，同日推翻旧结论）**：此前写「输入卡『文件』行没有选择器」，实际是**快照闸门**——会话子窗（小快照）里点「+ → 文件」会打开系统选择器（最近 / 文档 / 下载三类），主窗（400 轮会话或刚冷启、`snapshot.loading` 不是 `false`）里同一行点了没反应，和引用面板同一道门。落草稿两条读数：0 字节的「新建 文本文档.txt」报「新建 文本文档.txt：附件上传失败」（`fileUploadPayload` 对空内容返回 `undefined`，走 `stageAttachment` 失败分支），下载目录里的 1 KB 合成 csv 成功落成附件卡片（`tokenqather-qa-… 175 B`，节点 `desktopRemoveAttachment-<uuid>`）。选择器只认用户存储，但可以用 `hdc shell` 往 `/storage/media/100/local/files/Docs/` 写合成文件（实测 19 B 写入成功），不必碰用户自己的文档。

**窄窗下的附件卡片 + 右槽（2026-12-13 补）**：同一份带 1 个附件的草稿，会话子窗从 1586 px（≈836 vp）拖到 1010 px（≈533 vp）再到 610 px（≈322 vp）：输入卡高度从 `976–1292` 拉到 `903–1364`（改多行排布），附件文件名与删除按钮都还在，右槽右缘 `977` 仍小于卡片右缘 `993`，宽度由内容决定（279–303 px），不会塌掉也不会压到正文。证据 [`attach-narrow`](../dist/acceptance/20261213-attach-narrow/)。

**量具坑仍在：ArkWeb 右槽的 a11y 矩形 ≠ 命中矩形**。窗口几何一变（主窗/会话窗叠放、附件卡片把输入区顶高、多窗并存）偏差就明显：点『继续』的 a11y 矩形有时落到原生「搜索工作区」菜单（`menuItem B/A…`，`Esc` 关不掉），点『改要发送的文本』有时把环打到 `QA-TAB2`。做法是**先用同一行里会立刻改变外观的控件（铅笔打开内联编辑）证明坐标可信**，再点要验的那颗；直接信 a11y 矩形会把「守卫拒绝」和「点歪了」混为一谈——前两轮就卡在这里。

**attachments 守卫补到判别性读数（2026-12-13 收口）**：还是那份带 1 个附件、正文只有两个空格的草稿，单窗、设置面板已关的会话子窗里，先点左铅笔 `改要发送的文本`(1676,1180)——药丸立刻变成 `textField QA-TAB2`（内联编辑打开）⇒ **这一行的命中坐标是可信的**；`Esc` 退出后点同一行的 `继续`(1737,1180) 两次（先聚焦再激活），两次都零发送：`asOfSeq` 仍 2、`blank=true`、`lastPromptAt=null`，附件卡片 `desktopRemoveAttachment-…` 与正文原样保留。配合上一轮「无附件时同一颗按钮真的发出『继续』」的对照臂，attachments 非空分支在真机确实把插件提交挡在捕获阶段；本轮又用**单次点击**复验一遍（既没弹「搜索工作区」菜单、也没进内联编辑，只是没有任何反应、附件与正文原样保留），排除「点偏」的解释。证据 [`attach-guard`](../dist/acceptance/20261213-attach-guard/)（`inline-edit-proof.json`、`attach-guarded-final.json/.jpeg`）与 [`slot-persist`](../dist/acceptance/20261213-slot-persist/)（`v5.json` 单次点击）。

**守卫只读诊断（2026-12-13 补，让拒绝自己说原因）**：`inputRightActionAllowed()` 的 16 项判据抽成 `inputRightRefusal()`，返回第一条不成立的代号（`surface` / `session` / `controls` / `ready` / `composerSession` / `draftSession` / `stateSession` / `hydrating` / `snapshotSession` / `loading` / `busy` / `sending` / `stopping` / `argumentPreedit` / `imePreview` / `attachments` / `references`），页面入口只在外面打一行 `console.info`：`[dshm-input-right] capture ok` / `capture refused: <代号>` / `submit accepted|refused`。判定与返回值完全不变。真机读数两条：草稿带 1 个合成附件时点右槽『继续』，日志原文 `[dshm-input-right] capture refused: attachments`；去掉附件、用 `@` 面板选一条引用后再点同一颗『继续』，日志原文 `capture refused: references` ⇒ 两次拒绝分别**就是**这两条分支，不再是「同一行铅笔能进编辑」那种间接推断；这也是后面验 `busy` / `imePreview` / `stale` 的抓手。证据 [`input-right-diag`](../dist/acceptance/20261213-input-right-diag/)。

**busy / IME / stale 三条读数的收口（2026-12-13）**：为了给 `busy` 取设备读数，先用回环慢 mock（`chat/completions` 立即开流、每 2s 空 delta 保活、90s 才收尾）把会话推进到运行态，再在这个窗口里点右槽『继续』——日志原文仍是 `capture refused: references`（该会话窗恢复了上一轮带引用芯片的草稿），而点击时 `session/list` 实读 `running=true / blank=false / asOfSeq=17` ⇒ **原生 `busy` 的语义是「本壳动作在飞」，不是「宿主在跑」**。宿主已在跑的轮次不落 busy 分支（原版同样允许排队与插话，此处不额外收紧），仍由草稿版本、附件、引用等其余判据兜底。改用原生命令面板的『压缩』让壳内动作真正在飞（`/compact`；mock 收到 57,451 B 的 chat 请求并保持开流，同段时间 `session/list` 一直是 `running=false` ⇒ 命令动作不是会话运行态）：同一行两颗插件按钮在 a11y 里 `enabled=true / clickable=true / visible=true`，但点下去**没有任何 `[dshm-input-right]` 行**；同一行的铅笔 1822,1490 一点就把 `QA-TAB2` 变成 `textField [1593,1463][1845,1517]`（命中坐标可信）⇒ 空点是**原版插件自己的 phase 锁**（README：send / adjudication / **command claim** 在飞时按钮禁用）把 `submit()` 提前 return，既不是点歪也不是原生捕获失败。据此三条读数按「设备不可达」收口：`busy` 只有壳内动作在飞才成立而原版两款右槽插件在同一窗口自锁、`imePreview` 需要真实 IME 组合态（`uitest` 只能注入已提交文本）、`stale` 的两段式令牌在 UI 上没有入口；三条都由 `check-native-plugin-surface` 的 fixture 变异体覆盖（`busy session` / `IME preview` 同时出现在「拒发」与「拒提交」两组判据里），不再作为设备未收敛项反复追。证据 [`input-right-busy`](../dist/acceptance/20261213-input-right-busy/)（`summary.json`、`round.json` / `round-b.json`、`mock.log`、`layout1..8.json`、`screen-compact.jpeg`、`screen-after.jpeg`）。

**右槽提交照旧走原生审批（2026-12-13）**：新会话（`session/create`，空白草稿）+ `permissionPresets/set workspace-write` + 回环审批 mock 后，点右槽『继续』：日志 `capture ok` / `submit accepted`，会话事件里只有 **1 条**用户消息 `继续`（seq 12）与 **1 个** turn（seq 8→30）；`seq 23 approval/asked`（bash，`escalate sandbox to danger-full-access`），原生卡画出「等待审批 / 审批详情 / 命令原文」与 `拒绝 [2245,1741][2353,1809]`、`允许一次 [2368,1741][2527,1809]`；点『拒绝』→ `seq 24 approval/decided{outcome:"rejected"}` → `seq 25 tool/result` 的拒绝错误 → mock 下一次 chat 的 `lastToolText` 就是这条错误 → `seq 28` 助手 `QA-APPROVAL-DONE`、`seq 30 turn/end completed`。提交后原生输入卡 `RichEditor` 无文本、发送键 `enabled=false` ⇒ 插件文本没有改写原草稿。mock 的三次 chat 分别是主循环（56,020 B）、标题生成（797 B，无 tools）与拒绝后的下一步（56,580 B），不是三次提交。**两条前置**：旧会话常带引用芯片草稿（会先落 `references` 拒绝），要先用 `session/create` 建空白会话；重建 `hdc fport` 会把 `rport` 掉掉，发送前要做设备侧 `toybox nc` 双向探活。证据 [`input-right-approval`](../dist/acceptance/20261213-input-right-approval/)。

**右槽提交的目标隔离（多窗，2026-12-13）**：A / B 两个会话各开一份会话窗（`windowId` 4343 / 4344），两份窗口各自带完整右槽。点 B 的『继续』：`capture ok` / `submit accepted`，`session/list` 里 B 从 `asOfSeq 3 / blank=true / lastPromptAt=null` 变成 `20 / false / 1797143849294`，A 逐字段不变（仍 `3 / true / null`）；mock 只收到 1 次主循环与 1 次标题生成。反向（关闭另一份会话窗不能从 a11y 触发——窗口标题栏三键不在 dump 里）改用冷启后只开 A 窗：模型药丸仍显示 `QA Mock`（会话模型跨冷启保留），点 A 的『继续』后 A 从 `4 / true / null` 变成 `21 / false / 1797143981941`，B 保持 `21 / false / 1797143849294` 不变，mock 只多一次主循环 + 一次标题生成。⇒ 一次点击只作用于本窗会话，另一会话的历史与 `lastPromptAt` 原样保留，没有串窗或双发。证据 [`input-right-isolation`](../dist/acceptance/20261213-input-right-isolation/)。

**右槽行内编辑：取消 / 保存 / 重启持久（2026-12-13 补）**：点左侧铅笔药丸变 `textField`，`uitest uiInput text` 能直接改写；输入 `QA-CANCEL-2` 后按 `Esc` ⇒ 编辑丢弃、标签回到已保存值，页面里再找不到那段文字；输入 `QA-SAVE-1` 后按 `Enter` ⇒ 药丸标签变成 `QA-SAVE-1`，全程零发送（`asOfSeq` 仍 2）；`force-stop → aa start → --ps dshWindow session` 重开同一会话窗后标签仍是 `QA-SAVE-1`，药丸顺序不变（`QA-SAVE-1 / 铅笔 / 继续 / 铅笔`）。点正文空白处**不会**退出编辑态（覆盖层吃掉那次点击），保存只能靠 `Enter`。证据 [`slot-persist`](../dist/acceptance/20261213-slot-persist/)。

**热启动的右槽**：重装后第一次 `aa start` 出现过 3 秒时槽不在、约 12 秒后回到 302×53；随后两次 `aa start` 5 秒时就已经在位，不可复现，按一次性观察记（实现上 `updateInputOverlaySurfaceMount` 在 snapshot 未到时主动撤销预留位，避免留点不到的空白）。

证据见 [`slot-ab`](../dist/acceptance/20261213-slot-ab/)（当前构建的 302→131→302 A/B）与 [`right-guard`](../dist/acceptance/20261213-right-guard/)（两款全停的存在性 A/B、引用/附件守卫尝试、热启动读数）。

**主题切换后的右槽（2026-12-13）**：宿主 `ui-theme.preference` 切到 `light` 后 `input-overlay` 整面重载——8 秒时右槽按「覆盖层不在」收回并显示「正在加载设置…」，30 秒后按实测宽度回到 `[1440,1614][1742,1667]`（302×53），`QA-TAB2`/`继续` 都在，原生壳与输入区已是浅色；再切回 `dark` 30 秒后同一位回来。切换不清草稿（`QA-RIGHT-GUARD@` 仍在），全程 `session/prompt`=0。每次切换约 20 秒不可用，且会轮换宿主 token（旧 token 直接 `unauthorized`，要重新取）。证据 [`theme-slot`](../dist/acceptance/20261213-theme-slot/)。

**输入卡原生命令面板的命令执行（2026-12-13）**：输入卡左侧「+」打开的是原生命令面板（`desktopComposerCommands` → `DesktopCommandPalette`），行 id 是 `desktopSlashOption-<命令>` 且在 a11y 树里可命中。真机两条读数：点「压缩」→ 会话正文新增 `> /compact` 与「Compaction could not produce a useful summary. The attempt is recorded in the session log.」；点「balance」→ 新增 `/balance` 与「已触发桌宠余额显示」。两次都没有 `session/prompt`（零模型、零用户消息）。「文件」行点下去没有选择器、草稿 `references` 仍为空，设备文档目录也不可写（`hdc file send` 被拒），所以**附件路径仍不可构造**——这条已在同日被推翻：选择器在会话子窗里可用，0 字节文件失败、1 KB 合成 csv 能落成附件卡片（见 [`attach-guard`](../dist/acceptance/20261213-attach-guard/) 与右槽小节末尾的「附件路径」）。证据 [`input-command`](../dist/acceptance/20261213-input-command/)。

### 原版输入区左侧槽 `conversation.input.left`（2026-12-13）

右槽之外的第二个输入区插件位。原版 `InputBar` 的 leading 组顺序是「加号 → 权限药丸 → 计划药丸 → `renderSlot('conversation.input.left')`」，原生此前只投影了前三个，`input.left` 的贡献者（`dsh-cordis-client-runner` 把 cordis 动态插件挂到这里）在原生输入区无处可去。

- **通用挂载**：同一份 input-overlay 页面里再挂一个左槽容器（`data-dshm-native-input-left` / `-content`），容器贴左、`padding-left:6`，内容仍由原版 `renderSlot('conversation.input.left')` 画出；stock 左槽在 input-overlay 模式下与右槽同一口径让位，避免同一批控件在隐藏正文里挂两次。
- **一套实现，两侧共用**：落位（`dshmApplySideLayout(side)`）、锚点校验（`dshmSideAnchor`）、快照（`dshmSideSnapshot`）与宿主侧 `setInputLeftAnchor` / `setInputRightAnchor` 都按 side 参数化；`side` 未知一律返回空尺寸，不猜。
- **原生预留位**：`DesktopConversationPane` 的 `desktopComposerInputLeft` 排在计划药丸之后，宽度取页面实测左槽宽度 + 6（0 即整块不出现），并把自身矩形按覆盖层视口换算后推给页面；两侧共用 `pushInputOverlaySideAnchor()`，只换桥方法名，空串 / 坏 JSON 一律推 `null`（页面收回内容、原生撤掉预留位）。
- **交互边界**：左槽按钮点击是插件自己的行为，**不**接入右槽的一次性提交令牌与冻结发送链——`setDraft`/`submit` 的授权前提（真实指针按下 + 宿主/会话/草稿版本/文档世代一致）仍只对右槽成立。
- **门禁**：`check-native-plugin-surface` 的输入浮层快照判据扩到两侧（默认零尺寸 / 实测值原样透传 / 坏值收零），新增 `checkInputOverlaySideAnchors`（两侧同一 push、方法名不串、空串与坏 JSON 推 `null`、未就绪不推），并加三个变异体（左槽不透传 / 左槽误绑右槽方法 / 去掉守卫）；注入模块自检同步断言左槽补丁、容器属性与左侧落位。
- **真机（2026-12-13，2in1 / `com.dshm.dshmstartupqa` / 核心 `0.2.3-alpha.3+dshm.28`）**：QA 身份签名构建后 HSP→HAP 覆盖安装（未卸载、未清数据），冷启 25 秒落在会话 `QA-W3`，工作台、侧栏、正文与输入卡正常。读数三项：① 右槽未回归——`desktopComposerInputRight` 仍在原生工具栏 `[1628,1614][1931,1667]`（303×53 设备像素），里面是 `dsh-continue-button` 的「继续」与 `dsh-editable-send` 的「QA-TAB2」；② 左槽按零宽不出——`desktopComposerInputLeft` 不在 a11y 树里，权限药丸 `[1068,1614][1226,1667]` 与右槽之间没有幻影空位；③ 设备上跑的确实是打了左槽补丁的原版模块——从同一 Host 的 loopback 取 `/plugins/??@deepseek-ai/dsh-client-ui-conversation/client.js`（735,989 B），`DSHM_NATIVE_INPUT_LEFT_SLOT` / `right: dshmRightSnapshot()` / `left: dshmLeftSnapshot()` / `__DSHM_NATIVE_PLUGIN_INPUT_LEFT_ANCHOR__` 各 1 处，stock leading 组末尾是守卫后的左槽表达式。
- **为什么左槽空是对的**：同一轮扫了该 Host 下发的 112 个插件模块。单包模块里引用 `conversation.input.left` 的只有 `dsh-cordis-client-runner`（通用转发）、原版 conversation 本身、以及 Maid Atelier 的 CSS 排除选择器（`[data-slot="conversation.input.left"] *`，不是注册）；多包合并 bundle 里那 3 处也逐条看过——两处是 Maid Atelier 的 CSS，一处是本插件自己的注释。故**零贡献者**，左槽不出现是正确判定。左槽内容的正向读数要等 cordis 动态包或新的第三方原包。
- **口径提醒**：「按包统计槽位归属」不能直接把合并 bundle 的命中摊给 URL 里的每个包（cordis 会转发所有槽位，会把整张表都染成"有贡献者"）。本轮先跑过一版这样的统计，判为不可用并删除，只保留单包模块与逐条上下文。
- **启停与重启（同机同核）**：用 Host RPC（`POST /api/pluginManager/setBundleEnabled`，envelope `{type:client-request, rpcId, method, payload:{args}}`）停用 `dsh-continue-button` 后，右槽矩形从 `[1628,1614][1931,1667]`（303 px）缩到 `[1799,1614][1931,1667]`（132 px，只剩 `dsh-editable-send` 的「QA-TAB2」）；重新启用回到 303；`aa force-stop` 后冷启仍是 303，左槽全程不出现。132/303 与 20261212 轮同一开关的读数逐位一致，说明浮层在插件清单变化后的防抖重载链路在新核心上没有回归。
- **回环 mock 回复（2026-12-13，可复用）**：该 Host 原来没有可用 provider，所有会话只会产出 `no adapter` 错误行，因此「回复之后」的扩展（回复动作卡、`turnTail`、原版渲染）一直没有前置条件。本轮补上了纯回环配方：本机 `127.0.0.1:18080` 起 OpenAI Chat Completions 兼容 SSE mock → `hdc rport tcp:18080 tcp:18080` → `settings/mutate ns=llm-pi-ai` 写 `providers.qa-mock`（`api: openai-completions`、`baseURL: http://127.0.0.1:18080/v1`）→ `credentials/set {ref:QA_MOCK_KEY}` 后把 `apiKeyEnv` 指过去（否则报 `No API key for provider: qa-mock`）→ 原生模型药丸选 `QA Mock` → 用右槽「继续」经既有冻结链提交一次。读数：mock 收到 1 次请求，会话新增「继续」与助手回复 `QA-MOCK-OK`（用时 1 秒、带「（内容由AI生成）」），回复动作行八个 key 全在（`desktopReplyCopy/Like/Dislike/Fork/ReadAloud/Share/OriginalActions/Time`），点 `desktopReplyOriginalActions`（`[1401,1352][1455,1405]`）打开第二块原版 surface 与原生「关闭」，卡内仍无条目 ⇒ 该纯文本回复的 `turnTail` 零贡献者（结论与 20261212 轮一致，但这次「有真实回复」的前置已满足）；关闭后只剩输入浮层一块 surface。收尾：会话模型改回 `DeepSeek-V4.1-Flash`、`agent-default-model` 回 `deepseek-account/deepseek-flash`、`llm-pi-ai.providers` 回 `{}`、凭据 `configured:false`、mock 进程停止、`hdc fport ls` 为空。
- **未覆盖**：左槽在窄窗 / 折行、插件条目随主题换宽后的二次重排；圆角与 turnTail 卡本轮未复跑（与本轮改动无交集）。
- 证据见 [`input-left`](../dist/acceptance/20261213-input-left/)：`device-round.json`（读数与命令）、`device-lifecycle.json`（启停与重启四个布局快照与 RPC 回执）、`device-mock-reply.json`（回环 mock 配方、回复读数与清理结果）、`device-before-install.json` / `device-after-install.json`（覆盖安装前后数据目录指纹）、`layout-02-session.json`（a11y 树）、`screen-01-cold.jpeg` ~ `screen-04-reply-card.jpeg`、`host-bundle-42.js` 与 `host-bundle-scan.json` / `host-slot-registry.json`（设备下发的模块与槽位注册面）。

### 第三方插件配置面 `plugins.bundle.config`（`plugin-config`，2026-12-13 落地）

原生「插件」页能装、能升、能启停，但**插件自己贡献的配置表单没有承接面**。原版 `PluginManagerPage` 的详情页把两段渲染在同一个 `[data-plugin-config]` 里：

```js
// dsh-client-ui-plugin-manager/lib/client.js（详情页）
<div className={css.detail} data-plugin-detail={pkg.name}>
  <sec data-plugin-config>{renderSlot('plugins.bundle.config', { view: 'page' }, { entryKey: pkg.name })}</sec>
  {sections.map(s => <sec data-plugin-config>{renderFactory('settings.section.view', { id: s.id, close })}</sec>)}
</div>
```

- **为什么不能自己画**：`renderSlot` 只允许**注册者声明 children 的 entry** 渲染，第三方配置项只有原版插件管理器拿得到（自建容器会撞 `SlotOwnershipError`）。所以这一面无自绘表单，只有"把原版那段露出来"。
- **页面侧（`mode: 'plugin-config'`）**：读 `__DSHM_NATIVE_PLUGIN_CONFIG_BUNDLE__`（trim 后 1..256，空/超长报 `plugin-config-bundle-missing`）→ 选中 stock `plugins` 主面板（没注册就报 `plugin-config-package-missing`）→ 在 `li[data-plugin-package="<包名>"]` 的标题按钮上**点一次**进详情（`state.opened` 去重，避免观察器每拍重复点与原版导航互抢）→ 按 `data-plugin-detail="<包名>"` 精确匹配详情根 → 给 `[data-plugin-config]` 打标并判 ready；详情在屏但没有配置区块时报 `plugin-config-empty`（可显示结论，不是失败）。
- **只露配置区块，不露详情外壳**：详情根 `position:fixed;inset:0` 铺满视口，`[data-plugin-detail]>*` 全部 `display:none`，再沿"区块 → 详情根"的祖先链打 `data-dshm-native-plugin-config-path` 逐级放行。这里踩过一次：配置区块是详情根的**孙子**（`.detail > .detailSections > section[data-plugin-config]`），只按"详情直接子节点"过滤会把 `.detailSections` 整块藏掉。表单自己弹出的 `dialog/menu/listbox/alert` 仍按 z-index 放行。
- **原生入口与外壳**：`DesktopPluginsPane` 的插件详情动作行多一颗「原版配置」（`row.installed` 才出现），把包名交给 `DesktopWorkspace`；主区在同一内容列上叠一层 `DesktopNativePluginSurface`（`pluginConfigBundle` 是带 `@Watch` 的 `@Prop`，换包即 restart）。外壳沿用设置页口径：标题「原版配置」、`重新载入`、原生 `返回会话` 收回浮层；加载中顺延桥接期限（详情 / 卡片都可能晚于本页），包名缺失落失败卡，空态由原生画「当前插件没有原版配置项」。可见性/命中/可访问性/键盘焦点都只看 `bodyReady`，与助手消息面同一口径。
- **未覆盖**：详情页里**不带** `[data-plugin-config]` 包裹的 `plugins.detail.section` 仍只在原版 WebUI 渲染（契约里继续标 `webui-fallback` 并写明原因）；`plugins.detail.actions` / `plugins.detail.badge` 属原生自绘动作行，不复刻。
- **门禁**：`check-native-plugin-surface` 新增 `checkPluginConfig`——页面侧六个原因（bundle-missing / package-missing / detail-pending / ready / empty / 异包详情不认）、"只点一次"、祖先链打标、卸载清理（bridge / observer / timer / 根属性）；原生侧模式常量与允许表、`@Watch` 重启、document-start 注入、空态判定读 `error` 而不是 `ready`、可见性 / 命中 / 返回键 / 标题、以及面板入口与资源键；自检带 6 个变异体（只按包名文字认详情、每次扫描都点卡片、不标祖先链、空态当 ready、可见性漏判、返回键漏判）。`check-webui-slot-contract` 把 `plugins.bundle.config` 转为 `native / plugin-config`（原生 59 → 60）。
- **真机（2026-12-13，MatePad Edge / `com.dshm.dshmstartupqa` / 核心 `0.2.3-alpha.3+dshm.28`）**：QA 身份签名构建、HSP→HAP 覆盖安装（未卸载、未清数据）。正样本 `dsh-cost-meter@1.9.111`：详情动作行出现「原版配置」，点开后在内容列 `[515,178][3120,2070]` 原样呈现原版配置页（概要 / 计费统计 / 额度 / 用量 / 价格 / 显示），页内可滚动、横幅关闭生效、点「用量」标签切页成功（命中与焦点都交给原版页面）；原生「返回会话」收回并回到插件详情。负样本 `dsh-pet@0.4.14`（没有注册配置区块）：原生空态「当前插件没有原版配置项」，不落失败卡。`aa force-stop` 冷启后重进详情，两个样本都可再次打开（冷启首次绘制时插件目录未到、详情动作行暂缺，重进详情即恢复，与本次改动无关）。
- **契约同步**：`plugins.bundle.config` 的 note 改成写清这条入口与"只露配置区块"的口径，`plugins.detail.section` 的回退理由写清"内联分区随 `plugin-config` 露出，未包裹的那段仍在原版 WebUI"。
- **A/B 精确隔离**：Host RPC 停用 `dsh-cost-meter`（`setBundleEnabled` → `applied`）后，该包客户端半包不再进模块图，同一入口报「当前插件没有原版配置项」；重新启用后配置页原样恢复（概要 / 计费统计 / 额度 / 用量 / 价格 / 显示）。空态语义因此在"真停用"与"本来没配置"两种情况下都成立，而不是只在后者成立。
- 证据见 [`plugin-config`](../dist/acceptance/20261213-plugin-config/)：`round.json`（步骤与读数索引、两个原包 tgz 的 registry 完整性比对）、`layout-10.json`（详情动作行的「原版配置」）、`layout-11.json`（配置页与原生外壳的 a11y 树）、`screen-11/12/19.jpeg`（配置页、页内交互、切标签）、`screen-23.jpeg` + `layout-23.json`（空态）、`screen-24~31.jpeg`（冷启后重进与两个样本）、`rpc-disable-cost-meter.json` + `screen-33.jpeg` / `rpc-enable-cost-meter.json` + `screen-34.jpeg`（A/B 停用与恢复）。

### 原版输入历史 `@sunshaobei/dsh-input-history@3.0.4`（2026-12-12）

该原包没有可见控件：浏览器侧只注入一段 `style`，在 `document` 捕获阶段听 `keydown`，并包装 `ConversationController.prototype.sendSession` 记录已发提示。ArkUI 的原生输入框是 `RichEditor`，按键不进入 Web 文档，所以它的 `ArrowUp`/`ArrowDown` 由原生提示历史承接（`DesktopPromptHistory` + `DesktopConversationPane.recallComposerPrompt`）：草稿为空（或正处在回填序列里）才切换，会话内隔离，`ArrowDown` 越过最新一条回到空草稿。

MateBook 14 2in1 / `com.dshm.dshmstartupqa` / 核心 `0.2.3-alpha.3+dshm.28` 真机：未改原包经原生「插件」页从 `registry.npmjs.org` 安装并启用后，空草稿按 `ArrowUp` 回填本会话最近提示（`QA-W3`）；切到另一合成会话后回填它自己的提示（`QA-RIGHT`），再切回时两边草稿互不覆盖；`ArrowDown` 回到空草稿；冷重启后仍能回填，主机同时提示「已恢复上次草稿，请确认后发送」。

边界：原生发送不经过插件包装的 Web `sendSession`，插件自己的 `localStorage` / IndexedDB 历史不会被原生发送喂到；带附件的条目（字节存 IndexedDB）在原生侧没有对应数据，附件历史回填未覆盖；原生回填只要求草稿文本为空、不看已挂附件，插件的切换策略是「有附件即不切换」，两者差异按原生既有行为保留并记录，未做 stock 对照；原生提示历史与插件启停无关（停用后仍会回填，属有意行为）；页面侧插件激活本轮未取得探针读数（核心 `client.js` 前置/后缀注入可见探针三次均未在浮层出现读数条），因此不声称插件浏览器代码在 ArkUI 浮层里激活。

证据见 [`native-input-history`](../dist/acceptance/20261212-native-input-history/)：`device-round.json` 记录逐项读数、边界与探针还原（核心 `client.js` md5 `18a3f895…` 注入前后一致），截图在 `screens/`。

### 原版 Host 工具结果省 token（2026-12-11）

MatePad Edge 隔离 QA 通过原生「插件」页安装并启用原版 `dsh-token-saver-plugin@1.1.0`。该包是 Host-only，不贡献客户端 UI；启停效果由同宿主的 `tools/post-execute` Hook 体现。

为避免改动既有 DeepSeek provider 或凭据，从原生「设置 → 模型 → 添加自定义模型 API → 自定义」新增隔离 route `token-saver-local`，协议为 OpenAI Chat Completions、model id `token-saver-mock`，使用 loopback SSE mock 和独立 dummy key `TOKEN_SAVER_LOCAL_API_KEY`。原有 `deepseek-official` provider 和 `DEEPSEEK_API_KEY` 未改。选择该模型后，对 86,800 字节的同一合成 fixture 与相同 `read` 提示进行 on/off 对照。ArkUI bundle on 的实际出站工具结果为 7,274 字符 / 请求体 62,017 字节并含裁剪 marker；off 为 52,472 字符 / 107,418 字节且无 marker。切换到同一 Host 的普通 stock WebUI 后再测 off，工具结果字符数为 52,472 且 SHA-256 与 ArkUI off 完全一致，请求体 107,417 字节，各条件均为 3 次本地 mock 请求。

Mock `usage` 使用占位值。验收记录实际出站字符数和请求体字节数，精确 token 计数待测。MatePad Edge 本轮用原生 bundle 启停；Windows stock 对照另用原版 `config.enabled` 字段。全程只访问本地 mock。测试结束后已移除临时 Custom provider/dummy key 与合成 fixture，停止 mock 并清理 HDC reverse mapping。证据见 `dist/acceptance/20261211-original-token-saver/` 的 `device-native-summary.json`、`device-stock-off-summary.json`、`device-cleanup.json`、`custom-provider-isolation.json` 与 `package-metadata.json`。

### ArkUI 原版桌宠配置与独立窗（2026-12-11）

MatePad Edge 同一 Host 的 stock WebUI 在「仅浏览器」配置下显示原版 `dsh-pet@0.4.13` 角色。原生桌宠设置保存为「仅桌面」后冷启动，HAP-only 隔离 QA 显示真实角色像素；设置为「都不显示」后窗口消失且截图不见角色，再设为「仅桌面」后新窗口出现、角色像素恢复。原版包未修改：小浮窗先挂透明不可触的 stage 与同源 cookie-auth/helper 页面，helper ready 后再 attach；最终源码已移除临时诊断并保留此启动顺序。

本轮验收切换的是显示配置，不是设备上的原版插件管理器启停；管理器 bundle 启停仅在 Windows stock Host 实测，设备端联动结果见下节。透明 stage 的 hit area 有 201 项退回整窗命中，可能挡住后方按钮，因此不宣称完全点击穿透；也未验证拖动、系统逐帧无闪或整段启动动画。最终插件显示已复位为「都不显示」，隔离 fixture 与测试资源已清理。任意 `window.open` 和首次 enable 后台模型调用量仍待验。

证据见 `dist/acceptance/20261211-original-pet-display/`，包括 `device-stock-web-pet.png`、`final-pet-cold-start.png`、`final-pet-hidden.png`、`final-pet-restored.png`、`final-pet-cold-start-wms.txt`、`final-pet-drag.json` 与 `final-device-cleanup.json`。

### 原版插件管理器停用桌宠（2026-12-11）

MatePad Edge 同一 Host、保留原版 `dsh-pet@0.4.13` 的「仅桌面」配置。冷启动时插件已停用且五次 WMS 检查均无桌宠窗；从 ArkUI 插件管理器启用 bundle 后出现独立桌宠窗和原角色像素，再停用后 1.889 秒内 child 确认销毁且窗口消失。随包全窗 WebUI 在同一 QA 进程和 Host 中启用后再次出现窗口与角色像素；从原版运行条目停用后窗口消失，Host Loader 返回 `enabled=false`，详情显示「已停用」，端到端 5.271 秒。证据见 `dist/acceptance/20261211-original-pet-bundle-lifecycle/` 的 `c-cold-off.json`、`c-native-on.json`、`c-native-off.json`、`c-stock-on.json`、`c-stock-component-off.json`。

本轮验证的是该原版桌宠通过同一 Host 的 bundle 生命周期启停并销毁既有 child。任意 `window.open`、拖动、升级和全程无闪仍待验；透明子窗的整窗命中回退仍存在。

### 窗口缩放与窄窗布局（2026-12-13）

本机没有 `wm` shell 子命令，窗口靠拖右边缘缩放：`uitest uiInput drag <右边缘> 951 <目标> 951 <ms>`，`hidumper -s WindowManagerService -a '-a'` 读 `[x y w h]`。同一隔离 QA 包从 `2133` 一路拖到 `608`（dpr 1.893：1127→321 vp），逐档留了 a11y dump 与截图：

- **侧栏**：`1447`（765vp）起收成图标轨（`x=[334,402]`），`608` 仍是图标轨，没有叠到会话上。
- **输入区**：`608`（321vp）时占位符省略号化成「发消息或创建任务，/ 调用指令，@ …」，卡片完整，没有裁切；`fontSize` 改成 16 后同样完整。
- **插件右槽**：宽窗关坞是 `[1133,1614][1435,1667]`（303×53，继续/QA-TAB2 都在），开坞右移成 `[1445,1614][1747,1667]`（仍 303×53、内容仍在）；`1447` 窄窗关坞时缩到 194px，`608` 时 继续 `~[597,674]`、QA-TAB2 `~[682,795]` 都还在 ⇒ **槽位跟着输入区实测宽度走，不让位、不裁切**。
- **一条风险（未隔离）**：主题字号切换 + 会话切换之后出现过「右槽内容为空但原生仍预留宽度」——`1447` 时预留 194px、`2067` 时预留 272px，两档 dump 里都没有 继续/QA-TAB2 文本节点、放大截图该区域空白；关掉右坞（输入区宽度变化）后立刻恢复。之后单独开合右坞、单独改字号、连续三次缩放都没再复现，**触发条件没隔离**，按风险记，不写成已修。
- **悬停气泡**：窄窗下「返回原生工作台」气泡会压在输入区左侧 +/文档图标上，只在悬停态出现，不挡输入与发送。
- **重启记忆**：`force-stop` 后 `aa start`，窗口几何回到 `[315,146,2133,1610]`（新 pid），窗口记忆生效。
- 证据 `dist/acceptance/20261213-window-resize/`：`round.json`、`screen-narrow-1447/897/608/703.jpeg`、`screen-mid-2067-slot-empty.jpeg`、`layout-narrow-1447.json`、`layout-mid-2067.json`、`layout-wide-2133.json`、`layout-wide-dock-open.json`、`crop-narrow-*`、`screen-wide-restored.jpeg`、`screen-after-restart.jpeg`。

### 会话子窗与主窗并存（2026-12-13）

会话子窗只能由外部 want 发起：`aa start -a EntryAbility -b com.dshm.dshmstartupqa --ps dshWindow session --ps dshSessionId <id>`（应用内没有「在新窗口打开」入口，随包 WebUI 也没有）。本机 2in1 上把主窗（设置壳恢复在「通用设置」）与会话窗同开，读数：

- **子窗按自己的会话开**：会话窗标题 `QA-LONG-400 — DSHM`，稳态正文是该 400 轮会话；没有设置壳（`desktopSettingsSurfaceRoot` 不出现）。临时 hilog（`DSHM_MW`，已移除）显示主窗读 `startup page=settings.general`，会话窗根本没进读页分支 ⇒ **宿主级 last page 不会把子窗闪成设置页**（本轮先按相反假设加了守卫，被这条读数证伪后删除）。
- **插件面在子窗也挂上**：会话窗右槽 `desktopComposerInputRight` 矩形 `[1466,1464][1768,1517]`（302×53），与主窗上一轮 303×53 一致；`dsh-continue-button` / `dsh-editable-send` 的控件长在里面。
- **三个窗口并存**：主窗 + 两个会话窗（QA-LONG-400、QA-W3）各自标题独立，互不改写对方选中项。
- **路由不串窗**：两窗同开时向主窗发 `dshRoute={"page":"diagnostics"}`，诊断面板落在主窗（本机核心诊断 / 协议旁路日志 / 导出日志），会话窗没有抢走路由。
- **账号引导只在主窗（2026-12-13 修正）**：新开会话窗此前也会渲染账号级的引导层（`desktopAccountOnboarding*`，加载态文案是「正在加载设置…」），并把会话正文隐掉、翻转时还会关设置壳；真机实测子窗 8 秒时整窗只有这层，约一分钟后才落回会话。现在 `showAccountOnboarding` 先判 `startupMainWindow`，子窗直接跳过：修复后同一条件开会话窗 8 秒时没有 `desktopAccountOnboarding` 节点、会话正文可见（`session-8s-after.*`），主窗 7 秒时仍有引导层（`main-7s-after.json`）。门禁加了对应断言与变异体。证据 [`onboarding-window`](../dist/acceptance/20261213-onboarding-window/)。
- **量具提醒**：设置导航是滚动列表，`uitest dumpLayout` 只给视口内的条目。本轮多次把「导航只剩 1 个第三方分区」当成目录缺项，实际上滑两次后同一次冷启能看到 16 项、尾部四个第三方分区齐全（目录面 `sections=4`、持久化值 `v2|` 四项）。判断目录完整性前必须滚到尾部，或直接读目录面上报与持久化值。
- 证据 `dist/acceptance/20261213-multi-window/`：`round.json`、`layout-two-windows(.jpeg)`、`fix-session-settled(.jpeg)`、`final-session-window-45s(.jpeg)`、`final-route-two-windows(.jpeg)`、`final-nav-scrolled-tail(.jpeg)`、`rpc-listBundles.json`，以及 `reread-*` / `nav-after-session-window*`（视口截断误判的原始读数，留作对照）。

### ArkTS 设置中的原版插件页面（2026-12-10）

在「设置」中选择「插件界面」，可以打开第三方插件实际生效的设置分区。分区名称与选择控件由 ArkTS 设置面板呈现，组件正文由同一 Host 的 `settings.section.view` 渲染。通用、模型、Agent 预设、插件管理、账号和远程连接等随包分区从各自的 ArkUI 入口打开。独立 WebUI 仍使用自己的设置目录。

MatePad Edge 的隔离 QA 包已验证原版 Better Sidebar 0.33.0 的「侧边卡片」出现在原生设置内。宿主自己的预览版说明在嵌入视图中跳过，普通 WebUI 沿用引导。辅助功能树验证了原生设置容器和插件正文同时存在，并且启动授权参数未出现在其中。

MatePad Edge 复核了原生模型设置和同一 Host 的 Better Sidebar 设置页之间的往返。隔离浏览器验证独立 WebUI 可打开官方模型分区，并用 Better Sidebar 0.33.0 的原版开关写入设置、恢复原值。两项验收均无模型调用。证据见 `dist/acceptance/20261211-third-party-settings-sections/`。

2026-12-11，普通浏览器用未经改动的 Better Sidebar 验证 `agentOpenTools` 经宿主进入原生 ArkTS 模型，并复位到精确默认值。证据见 `dist/acceptance/20261211-tool-log-perf/plugin-setting-browser-model.json`。

2026-12-11 真机跟进（同一挂载的原生设置分组）：在 MatePad Edge 的隔离 QA 包中打开开关会显示「已覆盖」，复位后恢复关闭并移除该标记，当前页面保持不变。字段改为订阅实时快照并忽略 Toggle 回声，宿主复位不再产生第二次覆盖。证据见 `dist/acceptance/20261211-native-plugin-settings-refresh/device-evidence.json`、`device-toggle-visual.json` 与 `device-baseline.json`。

### ArkTS 右侧坞中的原版插件页签（2026-12-10）

会话右侧坞的添加面板中提供「原始插件面板」。它在右侧坞内绑定当前会话，由原版右侧栏注册表选择实际生效的页签。

MatePad Edge 上的原版 Better Sidebar 0.33.0 文件页签已列出并打开合成文件。打开文件时，原生会话正文仍在侧边显示。辅助功能树中没有启动授权参数。

右侧坞的「原始插件面板」带有原生「当前页签菜单」，同一 WebView 取 stock 的实际会话、页签与窗格，原版结构化动作和自定义行因此一起渲染。2026-12-11 浏览器实测中，原版文件页签与带自定义菜单的合成插件经真实 Host 更改合成标题并恢复，错误会话和过期页签被拒绝，文件页签保持打开，全程零模型调用。证据见 `dist/acceptance/20261211-native-dock-tab-menu/browser-candidate.json`。MatePad Edge 的同版隔离 QA 包在原始插件面板打开文件页签，从原生入口打开页签菜单。原版动作和自定义行均可见，点击自定义行后原生界面看到合成标题更新。标题随后恢复，文件页签保持打开，设备证据见同目录 `device-candidate.json`。

从原生文件列表打开文件时，右侧坞可以交给 Better Sidebar 的自定义查看器。临时 ArkWeb 通过实际注册表为当前会话和文件打开原版组件，找不到候选时保留原生预览。

MatePad Edge 用未经修改的 Better Sidebar 0.33.0 验证了这条路径。合成案例从原生文件列表打开后，按注册优先级显示自定义查看器及真实 Host 文件正文。另一个普通文本文件仍走原生预览。正式打包核心在浏览器验证了相同的自定义查看器及回退，400 轮、20,000 步的合成会话只挂载目标查看器，聊天消息行数为零。验收未调用模型。证据见 `dist/acceptance/20261211-original-file-viewer`。

原生文件菜单直接列出 Better Sidebar 为当前目标注册的动作，和原生文件操作在同一份菜单里。插件查询在原生菜单打开后进行，按当前会话、工作区根目录、选中的绝对路径及目录标记筛选。选择插件动作后，原版通知或对话框继续由同一个临时 ArkWeb 处理。

MatePad Edge 对照验收确认同一菜单同时包含原生「复制文件路径」与第三方动作。点击第三方动作后，原版通知按钮向同一 Host 写入合成标题，验收后恢复原值。所选文件上的目录专用动作保持隐藏，全程零模型调用。证据见 `dist/acceptance/20261211-native-inline-file-actions/`。

MatePad Edge 从原生文件菜单打开并执行了插件动作，真实 Host 更新合成标题后同步回原生工作台。标题已恢复，文件面板保持打开。浏览器验证了目录筛选、拒绝重复执行和拒绝已注销动作。临时 ArkWeb 没有挂载聊天行，验收未调用模型。Windows 隔离测试中，合成会话的工作目录与 Host 返回的路径使用了不同的斜杠，原版文件树因此没有命中缓存。改用规范工作目录后，普通 WebUI 的文件菜单成功执行原版动作，合成标题已恢复。路径记录和复验见 `dist/acceptance/20261211-original-file-actions/browser-stock-key-trace.json` 和同目录的 `browser-stock-canonical-final.json`。证据见 `dist/acceptance/20261211-original-file-actions`。

原版文件动作连续显示提示时，动作页使用现有的 320 毫秒关闭宽限。第二条提示出现后，页面会等这条提示消失再开始倒计时。浏览器在旧版复现了第一条提示消失后提前请求关闭的现象，并用重打的核心验证第二条提示可以显示。证据见 `dist/acceptance/20261211-file-action-effects/browser-baseline.json` 和同目录的 `browser-candidate.json`。 MatePad Edge 在同版隔离 QA 中显示第二条提示，提示消失后回到原生文件面板。真机记录见 `dist/acceptance/20261211-file-action-effects/device-candidate.json`。

在原生文件菜单中触发的原版通知保留其操作按钮。MatePad Edge 隔离验收中，通知显示时仍可折叠原生侧栏，随后点击通知按钮可写入同一 Host 的合成会话标题。浏览器用实际同源快照核对按钮区域，覆盖禁用按钮、不可点击按钮和交互式弹窗。两项验收均无模型调用，证据见 `dist/acceptance/20261211-file-toast-action/`。

### 右坞页签条的标签来源与坏入口（2026-12-13）

原生页签条上的每一行由 `right-dock` 模式投影 right-sidebar 注册表得到。此前一律用 `definition.title('sidebar://<kind>')` 取标签，于是两类问题同时出现：`changes-review` 的标题回调**按地址解析**，合成地址解析不出轮次就原样回吐 ⇒ 药丸上写着 `sidebar://changes-review`；点它又会用 `sidebar://changes-review` 开一张空面板。原版 WebUI 里这张页签只由改动卡片带着 `dsh-resource://changes-review/session/…` 打开，页签条从来没有“按 kind 打开审查”的入口。

现在的取标签顺序：① 本会话布局里**已开页签**的 `TabRecord.title`（开页时用真实地址捕获，如“第 N 轮改动”）；② 分发 `title('sidebar://<kind>')`；③ 若回吐的正是合成地址且该类型的 `canOpen` 否决它，该行不出；④ 兜底用 kind。`snapshot()` 会先静默对齐一次目录（不发通知），所以 Chat 里点改动卡片新开的页签会随下一次轮询出现在原生页签条上。已开但注册表里没有的类型**不补行**：那种正文已经不可用，多一颗点了没反应的药丸是坏入口，bundle 重新启用时它跟着定义一起回来。

MatePad Edge 隔离 QA 实测（核心重打 + 覆盖安装 + `force-stop` 冷启）：页签条为 `开始 / 浏览器 / Workflow / 桌宠对话 / 聊天 / 计划 / 任务详情 / 文件 / text / 上下文摘要 / 终端`，`sidebar://changes-review` 与 `changes-review` 都不再出现；点 Workflow 画布本体照常渲染（工具条 + 三张节点卡片 + 38%）。同一 Host 上停用 `dsh-workflow-canvas` 后 Workflow 行消失、重新启用即回来（变体 `layout-dk06-off.json` / `layout-dk07-on.json`）。**“已开改动审查页用真实标题上条”这条只有门禁读数**（`check-native-plugin-surface` 的 `checkDock` 两个分支），设备上没造出带改动卡片的轮次，按未验记。证据 `dist/acceptance/20261213-dock-labels/`。

### ArkTS 右侧坞原版插件引导（2026-12-11）

右侧坞新增「引导 → 更多工具 → 原版插件入口」，直接渲染原版引导；若启用了未经改动的 Better Sidebar 0.33.0 覆盖，则按原版覆盖显示。普通浏览器验证了默认引导、真实 Better Sidebar 菜单及其「调整顺序」对话框，也验证了「浏览」交接至原生已安装插件列表，以及本地化的右侧栏创建草稿。

MatePad Edge 的隔离合成会话打开 Better Sidebar 对话框后将其关闭，随后打开原生已安装插件列表与创建草稿，全程零发送。证据见 `dist/acceptance/20261211-native-right-guide`。

### ArkTS 工作台中的原版插件主页面（2026-12-10）

在侧栏打开「插件面板」，可选择同时注册了侧栏入口和 WebUI 主面板的插件。ArkTS 保留导航和面板选择器，主内容区由原版 WebUI 布局渲染插件页面。

MatePad Edge 的隔离 QA 包通过原生插件管理安装了 `@dr-co/dsh-skills` 0.1.2。在 ArkTS 工作台选择 Skills 后，原版技能页可见，原生侧栏仍在同一窗口。辅助功能树中没有启动授权参数。

插件嵌入视图使用同一个 ArkWeb 主题配置。WebUI 跟随系统时可以读取系统配色，显式深色或浅色由现有 WebUI 主题设置渲染。MatePad Edge 上的 Skills 页面在跟随系统、深色和浅色三档均与原生外壳同向切换。

原版插件面板的文件输入使用 ArkWeb 系统选择器，系统负责类型过滤和用户授权。下载委托绑定对应的 ArkWeb 文档，下载先落缓存，再写入用户在系统保存框选定的位置。切换或关闭页面后，该文档的下载委托停止交付。

MatePad Edge 在修复前点击原版 Skills 0.1.2 的上传按钮没有选择器。修复后，系统选择器把选中的合成文件交还原版插件，原版 ZIP 下载可以保存，解包所得 `SKILL.md` 与隔离 Host 的字节一致。Skills 0.1.2 的发布包缺少 `FILENAME_HEADER`，真机与浏览器都在上传请求发出前显示拒绝。浏览器仅在验收页面临时补上该常量后，实际向隔离 Host 导入了一份合成技能。普通导出直接使用原版插件。所有验收均未调用模型。证据见 `dist/acceptance/20261211-skills-file-transfer`。

未修改的 `dsh-skill-mcp-panel@2.4.0` 原版 tar 与 npm registry 的 `dist.integrity` 一致。Windows 隔离 stock Host（DSH 0.2.3-alpha.3）中，原版技能开关实际把合成 `SKILL.md` 改为 `SKILL.md.disabled`，再启用后恢复；Host 重启后原版入口和技能均恢复。MatePad Edge 上首次原生安装因传递依赖根入口误判而回滚；通用校验修复后的签名 default 覆盖安装成功。随后在原生「插件」页安装并启用，通过「插件面板」进入真正的 v2.4.0 `Skill / MCP` 页面；系统文件选择器导入合成 ZIP，原版界面回执「已添加 1 个技能」。对同一技能停用后，真实冷重启仍保持停用，重新启用回到开启态；切到同一 Host 的普通 WebUI，原版面板读取到同一技能仍为启用。全程未调用模型或连接 MCP。119 项用户行预检、57 项安装器检查通过；152 项完整基线仍有原有 23 项失败，状态无变化。证据见 `dist/acceptance/20261211-original-skill-mcp-panel`。

**cordis 插件的自定义客户端页（2026-12-12）。** 原版里这类页面不是固定槽位，而是插件 client half 被 `dsh-cordis-client-runner` 以 `dyn/<pluginId>` 载入后自己注册的 UI（runner bundle 里 `moduleIdOf(id)` 的实现就是 `dyn/${id}`）。主区那份 `main-panel` 因此新增一条定向：原生**只在该形态**注入 `__DSHM_NATIVE_PLUGIN_SURFACE_CORDIS_PLUGIN__`，页面按 `entry.module === 'dyn/' + pluginId` 收窄目录并选中它；一条都没匹配时报 `cordis-panel-pending`（页面已订阅 `main` / `sidebar.panellist`，半包载入后自己会重扫），原生保持加载态并顺延桥接期限，不落失败卡。**绝不退成"目录第一条"**——那会把别的插件的面板当成它的客户端页，正是"按 pluginId 定向"要避免的串台。cordis 卡片上「客户端半包待激活」那颗按钮改为「打开客户端页」；带 `requestId` 的审批仍写「在 WebUI 中打开」，审批语义只在原版页面里完整。

真机（MateBook 14 2in1 / `com.dshm.dshmstartupqa` / 核心 `c4789e59…`）本轮只覆盖回归正面：常规「插件面板」主区仍 `opacity=1` / `hitTest=Default` / 52 个辅助功能节点，关闭再开可重复，`DshNativePlugin` 日志 0 行、没有误显等待文案；行点击、输入区、右槽药丸抽查在位。**cordis 定向本身没有真机正向读数**：该 QA 宿主的 `dynamicCordisRunner/inventory` 为空，251 条插件条目里 `dyn/` 前缀 0 条，而创建一个 cordis 包需要定义（Host 侧 agent 工具）加人工审批，零模型 QA 里不可达。证据见 `dist/acceptance/20261212-native-cordis-client/device-round.json`。

### ArkUI 侧栏「更多」中的原版插件入口（2026-12-11）

ArkUI 侧栏的「更多」里新增「原版插件入口」，由它打开原版 WebUI 的侧栏入口菜单，并直接使用真实的 React 插槽 `sidebar.panellist.actions`。「浏览更多插件」交给原生已安装插件列表处理，「创建你的插件」则走既有原生新会话管线，附带原版本地化草稿，并且不发送。

普通浏览器验证了原版两个动作、普通 WebUI 的原版导航以及 Escape。MatePad Edge 验证了真实菜单，按 Escape 后保留同一会话，也能回到原生已安装插件列表。真机点击「创建你的插件」会打开创造模式会话，并在原生输入区显示原版草稿，全程零发送。本地证据位于 `dist/acceptance/20261211-native-sidebar-more`。

### ArkTS 会话标题栏中的原版插件工具（2026-12-10）

会话标题栏的「插件工具」按需打开当前会话的原版 `conversation.session.header.utilities`，原生会话留在工作台。关闭浮层或切换会话时释放该嵌入视图。原版工具打开的右侧面板显示在工具条下方。

MatePad Edge 的隔离 QA 包已用原版 Better Sidebar 0.33.0 展开底部面板。原生会话和独立右侧坞保持打开。窄视图以实际展开状态标记右侧面板，折叠的右侧面板可以与原版底部面板共存。

2026-12-11：会话标题栏菜单的「原版会话视图」把插件真实注册的视图投影为 ArkUI 选项，选中后使用未经改动的 WebUI 原版视图动作与真实内容，不经过 Web 编写器。隔离的原版浏览器验证了 `@deepseek-ai/dsh-experimental-client-ui-stats` 0.2.3-alpha.3 的表格及其「显示合计行」开关的开启与还原，并拒绝未知视图和不匹配的会话。普通 WebUI 回归通过，默认与手机未签名编译检查通过。MatePad Edge 的隔离平板以 compatqa 签名 default 覆盖安装，在合成会话中长按标题打开原版会话视图，0.2.3-alpha.3 与已装外观插件一同渲染，「显示合计行」开关按两次恢复，0 模型调用。证据见 `dist/acceptance/20261211-native-conversation-views/device-evidence.json`。

2026-12-11 空视图恢复复核：在隔离浏览器中通过原版 Host 的 `pluginManager` 禁用唯一注册的统计视图，挂载目录随之清空，原版表格消失，已移除的目标不可再选择，重新启用后表格恢复。原版编码工具字段与夹具插件的启用状态均已复位，期间没有模型调用。ArkUI 侧在目录刷新期间清除过期选中并隐藏正文。会话归属与过期清理的检查由 VM 覆盖。MatePad Edge 上 Host 禁用与启用原版 inspector bundle 时，同一挂载视图内的入口和正文消失并恢复，随后恢复 QA 启用状态、返回原生会话，0 模型调用。证据见 `dist/acceptance/20261211-native-conversation-views/stock-empty-view-recovery.json` 与 `device-evidence.json`。

2026-12-11 原版助手消息操作：原生为已完成助手回复提供原版注册的额外插件按钮，绑定真实 `conversation.chat.assistant-actions` 注册与真实 sessionId、messageId，只保留一块按需 ArkWeb 和一条原版 turn-tail。隔离浏览器用原版 `@deepseek-ai/dsh-client-ui-message-feedback` 的「有问题的回答」打开并取消对话框，未提交反馈。400 轮、20,000 个执行步骤的合成会话在首、中、末各只呈现一条操作，错误会话或错误消息不显示，全程无模型调用。早期消息沿原版分页加载，首、中、末实测 100、50、0 次请求。最终签名的 default 与 phone 构建通过；MatePad Edge 隔离 QA 真机通过，合成消息按钮打开原版有问题的回答、取消真实反馈对话框，移开的 ArkUI 关闭钮退出到同一条消息，未提交反馈、零模型。证据见 `dist/acceptance/20261211-native-assistant-actions/device-evidence.json` 与同目录的 `browser-history-candidate.json`。

2026-12-11 旧消息历史优化。助手消息操作所用的按需 ArkWeb 内，早期消息改由 Host 针对同一真实 session 的 throughSeq 有界 Turn 定点读取，不再整段铺满历史。残缺窗口与请求失败都退回 stock 分页，普通 WebUI 未挂载这块扩展。同一 400 轮、20,000 个执行步骤的合成样本在浏览器实测，首条请求 100→1 次、2.886→1.800 秒，中段 50→1 次、2.092→1.272 秒，末尾 0 次，原版反馈对话框仍可开关，全程零模型。default 和 phone 签名构建通过。MatePad Edge 隔离 QA 用短合成会话复验原版反馈打开与取消，以及关闭面板返回原消息。400 轮样本在浏览器验收。证据见 `dist/acceptance/20261211-native-assistant-history-window/comparison.json` 及同目录 `browser-incomplete-fallback.json`、`browser-error-fallback.json`、`device-evidence.json`。

2026-12-11 原版新会话选项。在已有真实空白 session 上复用原版 `conversation.hero.options`，ArkUI 入口只挂一个同会话 ArkWeb。Forge 绑定设置的完整操作在 Windows 隔离临时 Git 仓库的浏览器中验收，Forge 0.2.3-alpha.3 的真实 stock Host 依次开启、更换基分支、打开并关闭命名框、撤回，普通 stock 客户端实时观察到真实请求、分支与撤回，始终无发送和模型调用。非 Git 工作区显示为空态。Windows QA 进程在临时 Git 仓库中执行 Git。default 与 phone 签名构建通过。MatePad Edge 隔离 QA 真机用真实新建空白会话打开原生入口，正常显示空态后关闭回新会话，已开始的合成会话无此入口。正式验收会话的 Forge 请求已撤回，测试使用合成数据。浏览器证据见 `dist/acceptance/20261211-native-hero-options/browser-candidate.json`、`browser-empty.json`，真机证据见同目录 `device-evidence.json`。

2026-12-11 原版会话插件详情。浏览器为未选中的合成会话创建了一周后的定时任务。原版侧栏悬浮卡和该会话专用的 ArkWeb 都显示了同一任务。主区仍停在原会话，详情视图渲染的侧栏行数为零。暂停任务后，详情实时转为空态。原生行菜单为目标会话打开一个按需 ArkWeb，复用原版 leading、trailing 和 hover 插槽。default 与 phone 签名构建通过。MatePad Edge 隔离真机在一个空白会话下长按另一条已开始的合成会话，打开原版定时任务详情，正常关闭回原空白会话，测试任务已暂停，零模型。证据见 `dist/acceptance/20261211-native-sidebar-session-details/browser-candidate.json` 与同目录 `device-evidence.json`。

2026-12-11 原生环境面板。环境面板从当前会话打开原版 SessionPanel，显示插件注册的分区和环境信息。浏览器在 Windows 独立临时 Git 仓库中接入真实 Forge，`qa-main` 分支可见。原版「查看改动」打开同一嵌入 Web 的原版右坞，切到未提交范围能看到 `fixture-change.txt`。该 ArkWeb 渲染的聊天消息行数为零。测试使用合成会话，模型调用为零。default 与 phone 签名构建通过。MatePad Edge 隔离真机在合成会话中打开原生环境面板，再打开并关闭原版会话面板，回到原会话的环境面板。证据见 `dist/acceptance/20261211-native-session-panel/browser-candidate.json` 与同目录 `device-evidence.json`。

2026-12-11 原版输入区扩展。原生输入区加号的命令菜单新增按需 ArkWeb，复用真实 `conversation.input.dock`、同一会话的 Host 与原始上下文。真实原版 Goal 在已暂停的合成目标上测试编辑、取消与写回 Host，普通 WebUI 同步看到变化，草稿保留，目标恢复原值。该浏览器嵌入区的普通输入栏与消息列表 DOM 数均为 0，全程零模型。default 与 phone 签名构建通过。MatePad Edge 隔离真机打开原生加号菜单里的原版输入区扩展，显示空态并关闭回同一个空白会话，已有合成草稿逐字相同，使用前后文本与 SHA256 核对。证据见 `dist/acceptance/20261211-native-composer-dock/browser-candidate.json` 与同目录 `device-evidence.json`。

### File Mention 原版结构化 @ 候选（2026-12-12）

MatePad Edge 同一隔离 QA Host 从 npm 安装未经修改的 `@hucj/dsh-file-mention@0.1.16`。A/B 使用两个独立目录和会话；随包 WebUI 先核对两个文件候选。原生输入区打开结构化 `@` 候选后，分别显示 `file · README-ALPHA.md` 与 `file · README-BRAVO.md`；选择后各自按原样回填文本并保留原生文件引用，全程零发送。

随后使用 QA 工作区的原生入口分别重开 A、B 两个合成空白会话。两者重新打开后的 session ID 均与原目标匹配；A 草稿仍为 `@README-ALPHA.md `，B 草稿仍为 `@README-BRAVO.md `。本轮 152 项门禁对照为 127 项通过、25 项与基线相同的非零、0 项状态变化。

在 B 会话停用原版 File Mention bundle 后，稳定扫描到 `@` 候选列表底部 6 页、52 个不同菜单行；原生 `README-BRAVO.md` 引用仍保留，第三方 `file ·` 候选行消失，全程零发送。

重新启用后，原版 bundle 显示 `checked=true`；在同一 B 会话再次打开 `@` 候选，原版 `file · README-BRAVO.md` 行恢复，全程零发送。

本轮覆盖原版 `inputTriggers` 的结构化 `@` 候选、文本回填及 bundle 停用/重新启用后的候选行清理与恢复。任意 React overlay、非文本动作及 Input History 的原生接入仍待验。证据见 `dist/acceptance/20261211-native-file-mention/`：`baseline-stock-A-candidate.json`、`baseline-stock-B-candidate.json`、`candidate-c-native-A-provider-pick.json`、`candidate-c-native-B-provider-pick.json`、`candidate-c-native-A-and-B-revisit.json`、`candidate-c-package-disabled.json`、`candidate-c-disabled-mentions.json`、`candidate-c-package-reenabled.json`、`candidate-c-reenabled-B-provider.json` 与 `full-workflow-gates-compare-c.json`。

2026-12-11 原版操作卡片。原生完成的回复在 Host 卡片旁显示「原版卡片」，按真实会话、回复轮次、结束序号和卡片 id 挂一块 ArkWeb，复用真实 turnTail 插槽、原版渲染器和 Host 动作，旧消息仍走有界读取。Windows Chromium QA 在合成会话里用页面创建卡片并点「暂不需要」，实际未创建页面，普通 WebUI 与嵌入区同时显示「已忽略」，草稿保留。未注册卡片走原版 fallback，错误卡片 id 不展示，全程 1 次卡片动作、0 次模型调用。真实 Host 的 actionCards 增量回放覆盖 ArkUI 投影帧回归，修复前投影漏接，修复后常规与子窗场景都进入 dismissed，旧帧与重复帧被忽略，尾部没有全量重载。MatePad Edge 隔离 QA 覆盖安装 a61118d3 的同版 HAP 与 HSP，DevEco 恢复签名后打开本地合成回复的原版卡片，点「暂不需要」并关闭，ArkUI 显示「已忽略」，当前会话草稿保留。真实 Host 新增且仅新增一条 dismissed 决策，没有新增轮次或提示词。修复后的最终 default 与 phone 都用正式本地调试签名构建通过。证据见 `dist/acceptance/20261211-native-action-card/`，含 `browser-candidate.json`、`live-native-projection.json` 与新的 `device-a61118d3-ui.json`、`device-a61118d3-host.json`。

2026-12-11 原版回复。ArkUI 对已完成带 Markdown 围栏的回复按需打开原版正文，使用真实 AssistantMarkdown 与 `conversation.chat.markdown.fence`，按同会话、回复、轮次选中唯一正文并沿用有界历史读取。合成自定义围栏通过真实 Host 修改和恢复标题，普通 WebUI 原版渲染不变。400 轮 20,000 步合成会话首、中、末各只渲染一条，定点读取数 1、1、0，错消息拒绝，全程零模型。证据见 `dist/acceptance/20261211-native-assistant-render/browser-candidate.json`。MatePad Edge 同版隔离 QA 从原生回复打开原版正文，点击插件围栏内的控件后真实 Host 写入合成标题。标题已恢复，关闭后回到原生回复，草稿保留，没有新增对话轮次。设备记录见同目录 `device-candidate.json`。

### ArkTS 会话中的原版全局菜单（2026-12-10）

会话标题的上下文菜单提供「原版插件操作」。它将当前会话交给 WebUI 的 `contextMenus` 服务，由原版 `shell.overlay` 显示注册的操作。透明浮层叠在原生工作台上，菜单关闭后释放嵌入视图。

MatePad Edge 的隔离 QA 包用合成会话验证了原版 Markdown 复制与 Session 日志下载条目的显示。按 Escape 后，浮层销毁，原生会话和独立右坞仍可见。浏览器测试另行验证了原版菜单自身的 Escape 关闭行为。

### ArkUI 原生插件菜单项和设置字段

「原版插件操作」读取 WebUI 上下文菜单注册表，使用 ArkUI 呈现菜单名称、顺序、禁用状态、勾选状态、分隔线和子菜单。选择菜单项后，由当前会话的原版动作处理。动作产生的原版弹窗或提示可以继续显示，菜单也可以打开原版界面。

原版上下文菜单按真实 commandId 对齐有效快捷键。ArkUI 已有绑定的菜单项显示原生实际组合，未绑定与冲突的组合不显示，原生未定义的命令沿用 WebUI 目录提示。MatePad Edge 隔离同版 QA 在重命名、标为未读、分叉与归档四组见到实际原生组合，重命名经原版对话框打开并取消。Windows 原版 WebUI 同目标与嵌入投影的四组提示一致，0 次改名且 0 次模型调用。证据见 `dist/acceptance/20261211-native-menu-shortcuts/` 的 `browser-candidate.json` 与 `device-candidate.json`。

「插件接口」根据已启用插件的 Loader 条目匹配宿主设置命名空间。原生设置行使用宿主公开的字段类型、选项和写入权限，并通过现有设置流程带修订号写回。插件自定义设置页面可以从「原版 Web UI」打开。

使用合成会话验证了原版 Markdown 复制动作只执行一次，原版提示仍能显示。在 MatePad Edge 的隔离 QA 包中，修改并恢复了 Better Sidebar 0.33.0 的 `autoOpenSubagent`，两次均收到宿主写入回执。

ArkUI 会话主区支持 Maid Atelier 原版的背景图和顶部装饰，展开的原生侧栏也显示原版角饰与底部挂饰。皮肤启用时，临时同源 ArkWeb 一并读取插件选出的图片并卸载，随后由 ArkUI 在对应位置绘制。底部挂饰遵循原版关闭蕾丝的状态，侧栏收起时隐藏角饰和挂饰。图片使用同一 Host 的认证资源，原生输入、右坞和系统材质沿用既有实现。其它 DOM 样式继续作用于原版 WebUI 渲染区域。

隔离浏览器核对了深浅色背景与顶部装饰和原版插件资源的 SHA-256。加载皮肤的探针没有渲染会话正文，也没有读取会话历史或调用模型。MatePad Edge 的截图确认背景位于原生会话正文下方，顶部装饰限制在标题区，400 轮、20,000 步的合成会话能打开末轮并操作原生右坞。证据见 `dist/acceptance/20261211-native-workspace-skin/`。

侧栏验收核对了两张原版图片的哈希与关闭蕾丝时的取图结果。MatePad Edge 的截图确认展开态显示角饰和挂饰，收起态保留原生图标轨道。真机还验证了展开侧栏、折叠和恢复工作区分组、点击合成会话行。证据见 `dist/acceptance/20261211-native-sidebar-skin/`。

原生输入卡也使用同一次读取的 Maid Atelier 原版蕾丝图。输入卡保留原生材质和输入控件，蕾丝限制在顶部并随卡片宽度平铺。浏览器对照原版输入卡的素材哈希，验证蕾丝资源缺失时背景和侧栏素材仍可用。MatePad Edge 在 400 轮合成会话中验证了滚动、打开右坞后输入卡缩窄、输入并清空临时草稿。对应截图和真机记录见 `dist/acceptance/20261211-native-composer-skin/`。

**宿主主题（`ui-theme.preference`）实测（2026-12-13，MatePad Edge）**：这个设置是 `applies: live` 的 `light | dark | system`。用 `settings/mutate` 从 `dark` 切到 `light` 后，原生壳（侧栏、会话、气泡、输入区、坞启动页、原生页签条）立即变浅，坞里的原版右坞面板与第三方画布面也一起变浅——插件面靠 Host 下发的 CSS 变量跟随，而不是原生逐像素重绘；切回 `dark` 同样全部复原，未出现半明半暗或残留浅色块。**代价**：切主题会触发整面重载（约 15–20 秒「正在加载设置…」，期间坞先空一次），且重载会轮换宿主 token（切完再拿旧 `token=…` 一定 401，要重新从 hilog 取）。因此「原生壳不复刻第三方皮肤 CSS」这条边界仍然成立——插件自带品牌色只作用于它自己的 WebView 面，原生 chrome 用系统设计令牌。证据 `dist/acceptance/20261213-theme-boundary/`（`round.json`、`screen-th01..th08.jpeg`）；同轮未测 `system` 档与字号/字体族四项。

**字号其实已经贯通，2026-12-13 复测推翻旧结论**：`ui-theme.fontSize` 从 14 改到 20、**不重启**，同一条「已完成，用时 28秒」的节点从 `[997,633][1221,679]`（宽 224 / 高 46）变成 `[997,826][1317,883]`（宽 320 / 高 57）——宽度比 320/224 = **1.4286 = 20/14**，改回 14 又立刻回到 224/46。宿主侧也对得上：带 cookie 取 `GET /` 的 HTML，注入脚本从 `--dsh-content-font-size: 14px` 变成 `20px`。原生壳里的消费点就是 `DesktopTheme.desktopThemeFrom` → `DesktopTypography` → 会话行 / 输入区 / Markdown 正文（`typography.textSize`）、代码块（`codeSize`）、终端（`terminalSize`）。上一版记的“字号无消费点”作废：那次读数很可能是在 WebView 面的旧页面上取的，不是原生 transcript。仍按未验记的是 `codeFontSize` / `terminalFontSize` / 三个字体族的**单独设备测量**（代码路径已在消费）。证据 `dist/acceptance/20261213-font-injection/`（`layout-fi20.json`、`layout-fi14-after.json`、`screen-fi20-now.jpeg`、`screen-fi14-after.jpeg`、`rpc-font20.json`、`rpc-font14.json`）。

**终端字号同一台设备补测（2026-12-13）**：会话窗里起原生终端（点会话头「终端」→「新建终端」），`ui-theme.terminalFontSize` 13 ↔ 20 前后按截图像素分行量字高——首行提示符墨迹 `y=353..371 / 19 px` → `y=358..386 / 29 px`（29/19 = 1.526，字号比 20/13 = 1.538），且字号变大后换行列数变少；写回 13 后逐像素回到原带。⇒ `terminalSize` 也是 live 贯通（`DesktopTypography.terminalSize` → `cellFontSize`）。**反例**：把 transcript 里的工具行展开量同一行命令文本，`codeFontSize` 11 ↔ 16 两次都是 `18 px`、bounds 也完全相同 ⇒ 工具行**不吃** codeFontSize，只有 Markdown 代码块才走 `codeSize`（`MarkdownRenderer` 的 `typography.codeSize + 1`）。真正的代码块与三个字体族仍未设备测量。证据 `dist/acceptance/20261213-font-terminal/`。

**代码块补测（2026-12-13 同机）**：回环文本 mock 回一段 ``` 围栏，原生 transcript 把它渲染成一个节点；`codeFontSize` 11 ↔ 16 前后量两行字高——`15 px`（band 1083..1097 / 1111..1125）→ `22 px`（band 1086..1107 / 1127..1148），22/15 = 1.467 对 16/11 = 1.455；写回 11 即回 15 px，节点高度也从 116 px 变 142 px 再回 116 px。⇒ **代码块吃 `codeSize` 且 live**。与上一轮的工具行对照看：工具行 11↔16 都 18 px、代码块会变——两行是不同样式链，别拿工具行当 codeSize 判据。三个字体族仍未量。证据 `dist/acceptance/20261213-font-code/`。

**字体族补测（2026-12-13 同机，量 W/i 宽度比）**：正文两行 `WWWW…` / `iiii…` 在同一字号下，`textFontFamily` 空串时 W=511 px、i=123 px（比 4.15，比例字体），写 `monospace` 后 W=317 / i≈315（比 ≈1.0，等宽），写回空串逐像素回到 511/123 ⇒ **textFamily 被原生正文消费且 live**。代码块里同样的两行：默认（`desktopThemeFrom` 给 code 列表补 monospace）W=248 / i=240（比 1.03），写 `sans-serif` 后 W=402 / i=96（比 4.19），写回即回 ⇒ **codeFamily 也被消费且 live**。`terminalFamily` 走同一套 plumbing（`DesktopTypography.terminalFamily` → `cellFontFamily`），但终端里要造 W/i 行得键入命令，本轮没测。证据 `dist/acceptance/20261213-font-family/`。

首次挂载与 Host ready 时读取实际插件状态。同一 Host、外观不变时，收到 `plugin-manager/changed` 后重新读取实际插件清单；只有 Maid Atelier 启用位变化时才清除原有图或重新采样。MatePad Edge 使用原版 Maid Atelier 0.2.0-alpha.1 和 400 轮、20,000 步合成会话，在另一窗口通过同一真实 Host 停用、启用时，已打开的子窗即时撤下并恢复会话背景、标题装饰、侧栏角饰、底部挂饰和输入蕾丝。子窗中的会话保持不变，没有发送消息；覆盖安装后的冷启动也恢复已启用皮肤。证据见 `dist/acceptance/20261211-native-skin-lifecycle/`，包括 `expanded-before.png`、`expanded-off.png`、`expanded-restored.png` 和 Host Toggle 回执。

前轮验证 Maid Atelier 启停引起的素材撤下与重采；蕾丝偏好的有限映射与跨视图变化见下节。任意站点 CSS 仍只影响原版 ArkWeb 渲染区域，没有映射到任意 ArkUI 原生区域。

### Maid Atelier 侧栏花边跨视图偏好（2026-12-11）

MatePad Edge 同一应用 Host 使用未经修改的 Maid Atelier `0.2.0-alpha.1` 与 npm 原版 `@smalltailqwq/dsh-client-ui-skin-deep-whale-manager@0.2.0-alpha.1`。在 ArkUI 嵌入的原版设置关闭单项「侧栏花边」后，当前合成会话侧栏的底部花边与蝴蝶结挂饰消失；独立角饰仍可存在。随包全窗 WebUI 读到关闭状态，QA 冷重启后也保持关闭。B 轮在随包 WebUI 打开原版「侧栏花边」开关后，已打开的原生子窗恢复对应部件。C 轮再从随包 WebUI 选「官方默认」，已开原生子窗花饰消失；切回「深海女仆工坊」并 reload 原版设置页后，Host Loader 经 off→on，短采样再次读到 `swag=true`，同一原生 child 恢复原样花饰，前后裁图 SHA-256 相同。

此有限偏好由原版同源 `localStorage` 保存。`set`、`remove` 或 `clear` 变化使缓存失效，ArkUI 通过短时采样重新读取原版选择并保留原逻辑。宿主处理同源通知，具体键由插件管理。任意 CSS/DOM 投影仍待验。证据见 `dist/acceptance/20261211-native-skin-preference/`：前轮的 `a-*` 离/开、冷重启与跨视图材料，双向和冷持久的 `b-*`，本轮 `c-child-before-default-crop.png`、`c-child-stock-default-crop.png`、`c-child-stock-maid-restored-crop.png`、`c-stock-maid-restore-trace.txt`，以及 `c-theme-visual-compare.json`。

2026-12-11 混合菜单。ArkUI 当前目标若已有登记的原版 React 菜单扩展，原入口直接使用同一目标的原版菜单，结构化动作与自定义行同时可用，纯结构化菜单仍由 ArkUI 投影。隔离 Windows Chromium 用合成插件的真实 stock `sidebar.workspaces.session.menu.item` 扩展，旧版只投影结构化行，修复后打开原版混合菜单，自定义行经 Host 改写合成标题并在验收后恢复，未调用模型，未安装测试插件的普通会话和不相关工作区保持原生投影。证据见 `dist/acceptance/20261211-native-mixed-menu`。MatePad Edge 使用同版隔离 QA 包连接重新打包的测试 Host，从原会话行入口打开混合菜单，点击自定义行后原生侧栏同步显示更新的合成标题。标题已恢复，全程没有新增轮次。设备记录见同目录的 `device-candidate.json`。

### ArkUI 原生侧栏会话与工作区菜单（2026-12-10）

侧栏会话与工作区的原生行菜单同时呈现原生实现的官方动作，以及第三方插件为目标行注册的结构化动作。嵌入的原版运行时提供子菜单、禁用状态及动作，并承接动作触发的提示和对话框。注册了自定义 React 菜单的目标会显示「原版插件操作」，从这一行打开原版菜单。打开未选中会话的菜单时，主区仍停留在当前会话。

隔离浏览器验证了会话与工作区的实际注册来源，包含通过取出的注册函数提交的第三方动作。普通 WebUI 仍显示官方和第三方动作。MatePad Edge 验证了第三方分区省略官方重命名项，第三方动作写入同一 Host 后同步到原生侧栏。合成标题随后恢复，全程零模型调用。证据见 `dist/acceptance/20261211-sidebar-menu-ownership/`。

2026-12-11，隔离浏览器验证了子菜单层级，并确认禁用行和分组行不能执行。查询菜单动作期间没有读取会话历史或调用模型。MatePad Edge 的小窗口中，原生行菜单为异步到达的插件项预留空间并限制菜单位置。以 400 轮、20,000 步的合成会话为当前会话，从另一条合成会话的原生菜单中打开第三方子菜单并执行动作，Host 只追加了目标会话的标题事件。结构化动作结束后，工作台刷新一次会话摘要，将同一 Host 上的结果同步到原生侧栏。证据见 `dist/acceptance/20261211-sidebar-inline-actions/`。

本地验收记录位于 `dist/acceptance/20261210-native-sidebar-context`。

2026-12-11：MatePad Edge 上的结构化原版菜单在外部点击时关闭，既不打开下层输入区的命令面板，也留在同一合成会话。原版重命名对话框可通过取消按钮退出，未改名。证据见 `dist/acceptance/20261211-native-menu-dismiss-device.json`。

### ArkUI 会话命令目录与命令面板（2026-12-11）

WebUI 的权威服务在 `agent-preset/selected` 时只重置单个会话的命令目录。ArkUI 按同一口径刷新主会话与停靠会话各自的命令缓存，两者随预设切换保持一致，全局命令与 `commands/change` 仍走全局路径。

MatePad Edge 的隔离合成空白会话在 Standard 预设下显示原版 `/goal`，切到 Minimal 后消失，恢复 Standard 后再出现，全程没有模型调用。随包六个内置命令的标题与说明对齐钉住的 WebUI 文案，覆盖八种语言共 48 个命令语言组合，命令面板搜索按实际显示的本地化标签匹配，原版 Host 命令名、别名与自定义命令行均保留。真机确认西语菜单显示 Objetivo，并恢复中文。富文本输入自动化没有可靠录入斜杠查询，已用实际候选匹配代码验证 obj 命中 Objetivo。本地证据见 `dist/acceptance/20261211-host-command-refresh`。

### ArkUI 原版插件命令与模型空态（2026-12-11）

原生命令面板提供「原版插件命令」，它按需把当前会话绑定到真实上游 `inputTriggers` 与 `commandUi` 的 `popupSelect`，ArkUI 呈现已注册的行、选项与确认语义，原生会话保持不变，只有选中会带回输入的动作才改写草稿。

原版运行时的 `/model` 已确认对应实际的选择器空态。MatePad Edge 的隔离 QA 包渲染出「暂无可用模型」，外部点击关闭，没有选择或调用模型。空态下可通过原生关闭按钮退出，真机确认关闭后保留当前会话和草稿。

本地证据见 `dist/acceptance/20261211-native-command-menu`。

「原版插件命令」现在在同一临时伴随视图内保留原版命令的实际效果。真实原版弹窗可交互，被动提示仍使用原生输入，原版 `PopupSelect` 继续映射到 ArkUI 控件，效果完成后关闭临时伴随视图。

隔离的原版浏览器验证中，`/feedback` 打开原版反馈对话框，由原版关闭控件退出，全程零提交，`/model` 仍投影原版空态。MatePad Edge 真机打开原版反馈表单，用原版关闭按钮退出后释放临时视图，保留原生会话和草稿。验收没有提交反馈。证据见 `dist/acceptance/20261211-native-command-feedback`。

2026-12-11 本轮原版命令草稿在浏览器打包核心通过验收。原版 Host 的参数声明作为规范命令前缀交接，原版插件文本回填到原选择处，仅有前导的候选在行内被过滤，重复选择被拒绝，命令执行与模型调用均为零。范围检查确认同源同会话、打开后草稿未变、选中后保留相邻内容与光标，临时 ArkWeb 不读取实际原生草稿。签名 default 与 phone 构建均通过，证据见 `dist/acceptance/20261211-native-command-draft/browser-candidate.json`。 MatePad Edge 同版隔离 QA 确认原版命令前缀与插件文本依次写入同一份合成草稿，会话历史保持一致。真机证据见 `dist/acceptance/20261211-native-command-draft/device-candidate.json`。

### ArkUI 原版文件动作交接（2026-12-11）

在 ArkUI 命令面板选中原版「文件」后，原版文件选择器的同步调用会向当前会话的原生附件管线交接一次。ArkWeb 无需接收文件数据。隔离 WebUI 验证了单次交接、重放拒绝和普通 WebUI 的原有文件选择器。MatePad Edge 上打开了系统「选择文件」窗口，按 Escape 取消后回到同一合成会话的输入区，全程未选文件。证据见 dist/acceptance/20261211-native-command-file。

### ArkUI 用户消息的原版插件扩展（2026-12-11）

原生工作台从已有的用户消息操作按需打开原版 `user-before` 槽位。原生用原版消息标识、所属轮次和会话事件序号定位选中的已保存用户消息，按需加载这条消息的扩展。

隔离浏览器的打包核心已通过验收。合成原版插件在所选消息的原版槽位写入真实 Host 标题，随后恢复原值，普通 WebUI 仍显示原有内容，错误的消息标识被原版拒绝，全程零模型调用与零命令执行。400 轮、20,000 步的合成会话在首轮、第 201 轮与第 400 轮分别只做 1、1、0 次定点读取，目标消息各只有一个原版槽位。证据见 `dist/acceptance/20261211-native-user-before/browser-candidate.json`。

关闭面板或切换会话会释放 ArkWeb。插件没有为该消息渲染内容时，面板显示原生空态。 MatePad Edge 同版隔离 QA 验证从原生用户消息打开扩展，插件修改合成会话标题后回到同一条消息，标题已恢复，草稿保留。真机证据见 dist/acceptance/20261211-native-user-before/device-candidate.json。

消息扩展面板会显示原版 Toast。合成插件在所选消息的原版扩展面内显示真实 Toast 门户，原版按钮写入宿主合成标题后复位，通知正文允许指针穿过，原版操作按钮仍可点击。无关提示保持隐藏，普通 WebUI 的通知通过回归，验收全程零模型调用。四种消息扩展模式共用显示规则。本轮浏览器使用用户消息扩展验证。证据见 `dist/acceptance/20261211-native-message-toast/browser-candidate.json` 与同目录 `browser-baseline.json`。 MatePad Edge 同版隔离 QA 验证原版通知可见，点击通知按钮能写回真实 Host。合成标题已恢复，关闭后回到原生消息，原生草稿保留。真机证据见 `dist/acceptance/20261211-native-message-toast/device-candidate.json`。

**同槽位的崩溃面（2026-12-14 修，03:14 真机通过）**：冷启时 ArkWeb 控制台反复报 `slot entry crashed in 'conversation.chat.node': TypeError: renderSlotChain is not a function`。根因在两侧：`dsh-client-ui-chat` 的 `conversation.chat.node` **key=`user`** 条目声明了 `children:{"conversation.chat.user.before":{kind:'chain',scope:'session'}}`，却没有像 key=`steering` 那条那样在 `inject` 里兜底；`dsh-client-ui-renderer` 组装 kit 时只在「路由到的那条条目」的 children 里出现 `kind:'chain'` 才注入 `renderSlotChain`（`Object.values(entry.children).some(spec=>spec.kind==='chain')`）。第三方若用另一条目路由用户节点，kit 里就没有这个函数 ⇒ 原生补丁里那次调用直接 TypeError，整条槽条目被判 crashed。修法是**补丁侧容错**：没有渲染器就交空链（`typeof renderSlotChain==='function'?...:null`），与 steering 的 stub 同语义；`data-dshm-native-user-before` 标记段保留，页面仍能据此走自己的空态，而不是退化成「隐藏 + 等超时」。已打过标记的暂存树走 `upgradeExact`（整段「旧无守卫 → 新守卫」替换），否则重打包会把上一版原样带上。

**边界（修复当轮）**：当时只有**补丁层**证据——`node tools/lib/native-plugin-assistant-actions.mjs --self-test` rc=0（新增用例：无渲染器返回 `children:null` 不抛、有渲染器仍按原样调用、旧无守卫片段必须重演 TypeError），并对钉住的暂存树实跑「守卫在场 / 无守卫片段为 0 / 标记 1 次 / 转换幂等」四项；那时核心容器还没重打、没有签名构建、没有真机读数。

**2026-12-14 03:14 补读（真机已通过）**：另一线在 03:14:33 覆盖安装的包（核心容器 02:53:43，`dsh-client-ui-chat/lib/client.js` 偏移 176317 已是 `typeof renderSlotChain==='function'?...:null`）冷启同口径读数：`hilog | grep -c renderSlotChain` = **0**、`grep -c 'slot entry crashed'` = **0**（此前 02:51:40 的包同口径为 3 条/冷启）。⇒ `81dee8a8` 从「补丁层 + 容器层」升到**真机通过**。仍缺：第三方把 `user-before` 链路由到无链条目的样本、以及面板本身的像素读数。

**身份竞态（同日实踩）**：本轮 QA 构建在 `SignHsp` 失败：`The bundleName in app.json5/hvigorfile.ts does not match the bundleName in the generated SigningConfigs`。原因是 03:19:41 另一条线执行 `qa-identity/restore` 把 `AppScope/app.json5` 与 `build-profile.json5` 改回官方，而本线构建仍在跑 ⇒ HAP 已签、HSP 未签、整包不可装。多线同树时身份必须由**发起构建的那条线**全程持有：构建前确认 `tools/qa-identity/backup/manifest.json` 在场，构建完再 restore；其他线不要在构建窗口里跑 apply/restore。

**多字号 / 横竖屏 / 无障碍收口（2026-12-15，验证驱动，codex/arkts-ui）**：`conversation.chat.user.before` 原位链在 default 字号/横屏已验（`d73a9982`），本轮补其余 1:1 维度。字号：`typography` 监听改为 `onTypographyChanged()`——保留输入框同步，并作废旧实测尺寸（`nodeBeforeSizes.clear()`）+ `queueNodeLanePublish()`，使前置链按新字号重测后经 `acceptNodeBeforeSizes` 回传；**不按字号比例估算高度**（估算与插件真实换行不符）。user-before 文档字号取 WebUI 自身 `ui-theme.fontSize`（与宿主同源），无 ArkTS 字号 token 注入路径，故不改注入，真机字号码复核子文档实时重排。朝向/窗宽：正文 Stack 宽变化时在 `updateConversationWidth()` 后新增 `reflowBeforeOnWidthChange()`，作废旧尺寸并重发布，旧超 `maxWidth` 矩形随后按新宽重测；滚动中旋屏沿用 `queueBeforeMotion` 交还命中路径。无障碍：user-before 的 ArkWeb 由泛化 `headerRes()` 改为内容语义 `pageAccessibilityText()`/`pageAccessibilityDescription()`（`desktop_native_plugin_user_before_a11y` / `_a11y_desc`，base + en_US），空态仍按 `bodyReady && nodeHitRects.length>0` 门控（不聚焦、不进 a11y 树）；占位 Row 保持 `HitTestMode.None + no-hide-descendants`（不重复播报）。本轮未构建/未部署，**真机字号码（≥3 档）× 横竖屏 × 键盘/读屏由 Verification phase 采集**；手机真机仍不在范围。证据 `dist/acceptance/20261215-before-a11y/`（probe-font.md / probe-a11y.md / gates/）。

## 窗口三键

右上角最大化/最小化/关闭由系统装饰绘制，配色必须跟随当前外观。EntryAbility 的配置更新回调在收到外观变化后重放窗口外观（窗口底色、状态栏与三键配色）；实时深↔浅切换后三键分别变白/深，浅色标题栏上可见（2026-12-08 真机）。

## 设置页

ArkUI 原生「通用设置」由 DSHM 实现官方控件，并在同一滚动区直接呈现第三方注册到 General 槽位的原版控件。打包时从随包模块的清单确定来源。第三方控件沿用原版注册和同一 Host，正文按内容定高，离开分区时释放。浏览器验证嵌入区省略官方的个性化推荐、繁忙时的发送行为及 Session Log 上传控件，独立 WebUI 仍按原版注册渲染。MatePad Edge 验证原生 Session Log 控件和第三方测试控件在同一设置页显示，第三方控件可写入并恢复同一 Host 的原值。证据见 `dist/acceptance/20261211-third-party-general-only/`。

从侧栏 / 菜单 / 快捷键无显式分区打开设置时，一律落在第一项「账号与余额」；账号状态未确认或未登录时先显示「通用设置」，确认已登录后再切到账号页。显式入口（账号通知、模型、插件详情等）仍然直达对应分区。

每次打开设置浮层都会在打开动作开始时预取第一项「账号与余额」（`account/getProfile` 与 `account/getBalance` 并发），与弹窗动画并行，不排在弹层完全展开之后，打开失败也不丢这次加载。飞行中的请求会复用；结果与当前快照一致时不再发布，设置卡片与侧栏账号入口不会因此重绘。开设置不再强制立刻读一次账号通知，通知沿用宿主给出的 `nextPollAfterSeconds` 调度，只在轮询链未运行时补启动。

### 第三方设置分区进原生导航（2026-12-13）

原版设置导航里的第三方 `settings.section` 现在也是原生导航条目，点开就是该分区的原版面。

- **清单来源**：只有插件面（`mode=settings`）读得到——`ctx.slots.entriesOfSlot('settings.section')` 且只留外部模块。宿主侧没有等价查询口（`settings/describe` 只有配置命名空间，`pluginManager/listBundles` 的 row meta 只有 title/description）。
- **链路**：插件面把 `{id,label}` 目录经 `onSections` 交给宿主 → `DesktopWorkspace` 按 host origin 写进 Preferences（本机直连回落到 selectionHost / 本机 origin）并镜像到 AppStorage → `SettingsPane` 画成 `plugin-section:<id>` 条目 → 点进去用 document-start 的 `__DSHM_NATIVE_PLUGIN_SETTINGS_SECTION__` 让页面在首次渲染前选中它（运行期再补一次 `select`，覆盖同一次打开内切分区）。
- **落盘格式**：`encodeURIComponent(id)=encodeURIComponent(label)` 以 `&` 连接的单行 ASCII。Preferences 把值当纯文本，换行 / 控制字符会把存储写坏（真机出现过 `.broken`，保存被静默吞掉）。
- **冷启自举与常驻**：目录只有插件面读得到，所以冷启时在角落挂一个 1×1、`opacity 0`、`hitTest None` 的原版设置面自举一份；设置壳开着时这块面常驻，插件启停后导航当场跟着变。收尾不是"报到一次就卸"：插件客户端的 `settings.section` 陆续注册，慢插件（费用 / 皮肤）比先到的那批晚，只收第一次会截断成半份（真机实测 4 个只拿到 2 个）。现在的判据是每次报到把 4 秒静默计时器往后推，25 秒硬上限兜底。
- **启停实时刷新**（2026-12-13）：设置壳不关，Host RPC 停用 `@homily/dsh-quick-launcher` 后 5 秒内导航里的「命令与技能」自己消失（4 → 3 项），重新启用 6 秒内回来（3 → 4 项）。此前这条是"要关掉再开设置"，现在不成立。
- **冷启回到上次设置页**（2026-12-13 收口）：`force-stop` 后会自动回到上次停的设置分区——`settings.general` 回到「通用设置」、`plugin-section:cost-meter` 回到原版「费用」，`dshm_desktop_last_page` 里的 `settings` 保留。做法是 ready 之后等启动那一次自动选中会话落定（1200ms）再补开设置；这期间用户自己切换 / 新建 / 已开设置就不抢。此前"冷启一律落回工作区"的读数作废（当时设置页被启动自动选会话关掉了）。
- **显式目标优先**（2026-12-13）：本次启动带显式目标时（深链 / 快捷方式 / 卡片 / Web 交接），上面那条设置页恢复整次让路，不拿上次的设置页去抢用户要打开的页面。真机 A/B：`dshAction=new-session` 冷启 30s / 52s 两拍都无设置壳、composer 在位、`last_page` 仍是 `settings.general`；`dshAction=open-session`（QA-LONG-400）冷启直接落到该 400 轮会话；普通冷启仍恢复「通用设置」。
- **启动收尾会抢设置壳**（2026-12-13 同轮修）：账号引导到达时 `showAccountOnboarding` 会关掉刚开的设置壳，且时刻不固定（实测 open 之后 554ms 关掉）。所以冷启那条路——包括诊断页深链——改成「1200ms 后开 + 1600ms 再看一眼，不是用户关的就补开一次」；用户主动关设置会 bump `settingsUserCloseEpoch`，补开据此让路。热路径（应用内 / 运行中收到路由）仍然立刻开。
- **真机读数**（本机 2in1，隔离 QA 包）：本 Host 4 个第三方分区——`command-launcher`（命令与技能）、`pet-config`（桌宠配置）、`cost-meter`（费用）、`dsh-skins`（皮肤管理）。导航 15 → 19 项；点 `cost-meter` 直达原版「费用」（概览 / 计费统计 / 额度 / 用量 / 价格 / 显示、配置修改后自动保存），点 `pet-config` 直达「桌宠配置」（管理多个桌宠 / 种类 / 内置 (1) / 宠物列表 / 蓝毛小女仆 462px / + 添加宠物）。
- **首次运行**：新装（store 里没有 `v2|` 值）冷启一次、全程不进「插件接口」，打开设置时导航尾部四项已经齐全；点 `费用` 直达原版分区。
- **A/B 精确隔离**：Host RPC 停用 `@homily/dsh-quick-launcher` 后它的「命令与技能」从目录与导航里消失（剩 3 项），重新启用后回到 4 项；停用期间其余分区照旧可开。条目多到导航列溢出时要滚一下才能看到尾部几项（不是缺失）。
- **紧凑形态**：窗口压到 792 宽（`[315,146][1107,1756]`）后走 `desktopSettingsNavStrip`，横向滚到尾部能看到 `plugin-section:dsh-skins` 与 命令与技能 / 桌宠配置 / 费用 文案。
- **目录单写者**（2026-12-13）：目录只由宿主那块静默收尾的目录面写 AppStorage；设置壳里的原版面只读。此前设置壳的两个原版面也回写目录，刚打开、插件客户端还没注册全的那份半份目录会覆盖完整目录——真机实测打开「插件接口」后导航从 4 项掉到 3 项（「费用」丢失）。改成单写者后同一路径保持 4 项。
- **分区消失回退**：正在看的第三方分区被停用（目录里已没有这个 id）时退回「插件接口」，不再把导航选中项停在已不存在的 id 上；目录还没读到（空）时不动，避免首次打开误跳。停用 7 秒内生效（`fallback-on-disable.jpeg`）；重新启用后 8 秒内该分区回到导航（`layout-single-writer-reenabled.json`）。
- **启动开销与放行闸**（2026-12-13）：目录面是第二个 Web 页面，冷启时和首帧抢渲染线程。同机 4 次冷启的「工作区可见」中位数：不挂目录面 3796ms、挂但不放行闸 4268ms、**ready 后 800ms 才放行 3903ms**（只比不挂多 107ms，且远小于单次 ±500ms 的抖动）。付出的另一面是「首段对话帧」trace 从 5713ms 推到 6719ms（目录面在 800ms 起跑、和会话拉取重叠），首屏不受影响。设置壳打开时目录面不受闸限制。
- **证据**：`dist/acceptance/20261213-settings-sections/`（`round.json`、`layout-nav-with-plugin-section.json`、`layout-plugin-section-opened.json`、`layout-ab-*.json`、`layout-compact-strip-sections.json`、`layout-cold-bootstrap-four-sections.json`、`layout-settings-settled-scrolled.json`、`layout-live-*.json`、`layout-restore-section-delayed.json`、`layout-gated-nav-four.json`、`layout-explicit-new-session(-late).json`、`layout-explicit-open-session*.json`、`layout-explicit-diagnostics*.json`、`layout-final-*.json`、`restore-delayed-20s.jpeg`、`restore-general-20s.jpeg`、`gated-restore-16s.jpeg`、`explicit-new-session.jpeg`、`explicit-control.jpeg`、`explicit-open-session-long400.jpeg`、`final-diagnostics-2.jpeg`、`startup-comparison.json`、`screen-cold-bootstrap-four-sections.jpeg`、`screen-settled-cost-meter-opened.jpeg`）。

## 原生控件材质

entry 里全部 17 个 `Toggle({ type: ToggleType.Switch })` 声明点显式挂 `systemMaterial(controlMaterial())`
（API < 26 时 `controlMaterial()` 返回 undefined，等于走组件默认效果）。官方口径：`ToggleType.Switch` 传入的材质参数
只作开启标记，实际视觉由组件内部预设（滑块大小 / 样式 / 阴影），随设备算力档位变化；`ToggleType.Checkbox` 未适配；
`Button` / `ChipGroup` / `SegmentButton` 的材质只在 Navigation 标题栏或横向 Tabs 底部 TabBar 生效，内容区设置不生效。
真机（MateBook 14 2in1，API 26）实测 `uiMaterial.isImmersiveMaterialSupported()=false`、`getMaterialInfo().state=DEFAULT`、
`getGlobalMaterialLevel()=SMOOTH`，该机当前不出任何沉浸材质（现有弹窗 / 菜单 / 输入卡同样无材质），因此开关外观无变化。

浮层材质已补齐到四类声明点：自定义弹窗（`openCustomDialog` / `showAlertDialog`）、半模态（`bindSheet`，含
`harmonySheetOptions` 助手）、气泡（`bindPopup`）、悬浮提示（`bindTips`）全部带 `systemMaterial`
（弹窗 / 半模态 / 气泡 / 提示用 `dialogMaterial()`；菜单类沿用 `desktopMenuOptions(...).systemMaterial`）。
弹窗的底部按钮与关闭按钮坐在材质面上；bindSheet 的系统关闭按钮跟随 sheet 材质。官方口径下普通 `Button`
自身挂 `systemMaterial` 只在标题栏 / 底部 TabBar 生效，弹窗内容区里的按钮不生效（超出范围时日志会打
`Material inactive: out of scope`）。

## 会话输入卡

支持系统沉浸材质的设备上，已有会话的输入卡和目标、待办、时间线、队列停靠条位于横向底部 TabBar。卡片使用 ArkUI 厚材质，输入卡的圆角边界由独立外阴影勾勒。交互形变用于加号、可用的发送主键和返回最新按钮。发送主键以灰色呈现禁用态，以品牌蓝呈现可用态和发送进度。正文列表在 TabBar 外，可以滚到卡片下方，并按底栏实测高度预留末尾空间。审核、修复和发送提示为正文单独留位。工作台使用应用级深浅色配置。

## 交互菜单

菜单统一走 `desktopMenuOptions`：THICK 系统沉浸材质 + WebUI 的 `--dsw-radius-md`（12px）外框。
命令面板和模型选择弹层用 `CustomPopupOptions.radius = 12`；右键、选区、附件、文件与终端菜单补齐 `borderRadius: 12`。
使用量/上下文统计弹层按 WebUI stat-dialog 用 `--dsw-radius-lg`（16px）；统计弹层显式清掉默认 `popupColor`，深色下由系统材质呈现玻璃底色，不再被默认白底盖住。
真机核过输入卡加号命令菜单、会话「更多」菜单、会话标题长按菜单（12）、上下文 1% 弹层（16）与 203 tok/s 会话统计弹层（16）的材质和圆角。
compact 用量胶囊原先把点击降级为提示，现改为可点击打开同一详情弹层；真机已取证「会话统计 / 203 tok/s」。

## 长会话性能（2026-12-08 本轮）

把 818 事件的长会话夹具作为裸 `session.v4.jsonl` 放进 `dsh/home/sessions/<project>/<id>/` 后，工作区能扫到该目录，
但宿主会话索引不接受这条无索引记录，工作区列表连接断连。改用夹具自带的 `session.v4.jsonl.zstd`（1 MB）后，
会话被索引并可在原生工作台打开（末尾为「V25 MatePad cold-read tail reply」），事件量仍为 818。
结论：长会话测试数据要落压缩代；裸 JSONL 会拖坏列表。该会话留在设备上供后续性能对照。

**当前构建冷启基线（2026-12-12，本机 2in1，QA 应用，14 个已装 bundle 含 `dsh-cost-meter` / `dsh-workflow-canvas` / `dsh-pet` 0.4.14）**：三次交错冷启，`DSHM-TRACE loadContent 回调到达` → `DSHM-TRACE ArkUI 工作区和会话列表可见` 分别是 3381 / 3358 / 3369 ms，中位 **3369 ms**（跨度 23 ms）。这是本机当前基线，后续改输入浮层/插件面时用它比回归；`dist/acceptance/20261212-coldstart-baseline/traces.txt` 存原始时间戳。

`400 轮 / 20,000 步` 长会话（`synthetic-perf-400t-20000s-framed`）在一连串插件安装、升级、被拒安装与多次冷启之后，`session/state` 仍报 `cursor = 61203`、`active:false`、`queue:null`、`pendingInput:[]` ⇒ 数据没被这些写操作破坏。**UI 读数已补**（同一 2in1 原生工作台）：该会话在侧栏 `ohos` 工作区第 1 行（标题为空，会话头显示工作区名），点开后直接落在尾部——布局里可见 `answer p400.43…p400.50`（第 400 轮的 50 步末段），末条之后就是输入卡；向上滚动陆续停在 `p399.48–p400.7`、`p399.29–p399.40`、`p369.43–p370.2` 三处采样，渲染连续、无空白与卡死；再向下滚回尾部重现 `p400.42–p400.50`；切到另一会话后点回该行 **≤2.3 秒**重新落到尾部（首次布局轮询即含 `p400.50`）。全程未触碰输入框（`cursor` 前后都是 `61203`、`pendingInput` 仍空 ⇒ 零发送）。证据 `dist/acceptance/20261212-long-session-integrity/`（`01-opened-tail.jpeg` / `02-scrolled-up.jpeg` / `03-reopened-tail.jpeg` / `04-scroll-back-tail.jpeg` 与 `lay-{tail,top,top2,scroll10up,scrollback,reopen-poll,other}.json`）。

**2026-12-13 第三方插件面在 2 万步会话里的读数**：另起一个合成会话 `QA-LONG-400`（`session-2fa55d6d…`，cwd = QA 工作区，2501 轮 prompt、Host 投影 `asOfSeq = 20022`，即 2 万步；回环 mock 纯文本回 `QA-MOCK-OK`）后，在原生工作台点开会话直接落到最新轮（`QA-LONG-2100` 气泡 + `QA-MOCK-OK` + 工具条 + 时间戳），输入区/权限药丸/继续/QA-TAB2/模型药丸都在；右坞展开是原生「开始」启动页，进「原始插件面板」后页签条仍完整（`开始 / 浏览器 / Workflow / 桌宠对话 / 聊天 / 计划 / sidebar://changes-review / 任务详情 / 文件 / text / 上下文摘要 / 终端`，key 均为 `desktopNativePluginSurfaceSection-*`），点 Workflow 画布本体照常渲染（工具条 + 三张节点卡片 + 38% 缩放）。其中那颗 `sidebar://changes-review` 是当时的标签缺陷（机关见下条），2026-12-13 已修。`force-stop` → 冷启约 30s 后会话列表刷新出该会话、坞与第三方页签全部恢复。⇒ 长会话本身不是插件面的阻断因素；本轮只做可见性读数，**没有**帧率/内存量化。证据 `dist/acceptance/20261213-long-session/`（`round.json`、`run.json`/`run2.json`、`screen-lg0{1,3,4,5,6,7,8}.jpeg`、`layout-lg07.json`）。

分段计时（真机 hilog，三次冷启动）：客户端 `desktopTranscriptRows` 为 0–1ms（只有 6 个可见行），
打开会话时出现两次相同的投影 RPC（冷 147ms + 32ms，约 180ms 的宿主往返）。`DesktopConversation.loadSelection`
增加按 endpoint+args 的并发单飞后，两次调用合并到同一 Promise，真机日志显示 `shared=1`、两者同一时刻完成，
一次 RPC 冷约 155ms（等待方 54–63ms），宿主投影工作量减半。Native C++ 在这条路径上没有收益：重活在宿主投影，客户端投影不到 1ms。

优化前后各 5 次冷启动（同一 818 会话、同签名包、右侧停靠打开）：尾回复首帧基线 164/166/167/172/165ms（中位 166ms），
单飞版 169/170/169/170/170ms（中位 170ms）；首帧由原生缓存先绘，差异在宿主投影：双订阅时基线出现两次 RPC（49+141ms），
单飞版合并为一次（`shared=1`，约 141ms），省掉一次宿主往返、投影工作量减半，首帧无回退。

### 400 轮会话的真机滚动帧率（2026-12-10）

以 [会话夹具生成工具](../tools/perf/generate-device-session.mjs) 生成 400 轮、20,000 个执行步骤、61,200 条事件。Zstd 文件按独立的头部帧及每轮一帧写入，由原版宿主识别。原生工作台打开该会话并显示第 400 轮第 50 步的合成正文。

MatePad Edge 的屏幕模式为 120 Hz。使用 [帧率分析工具](../tools/perf/measure-harmony-scroll-frames.mjs) 读取 RenderService 上屏栅栏完成事件，采样范围为会话正文内手指按下至松开。三次滚动的整段帧率为 113.53、115.19、114.09 FPS。帧间隔 P95 为 8.77–8.82 ms，三次各有一个达到 16.67 ms 的间隔。采样覆盖最近一页的滚动，未纳入向旧页加载及流式生成。

2026-12-11：输入区历史提示词回看改为从会话末尾反向扫描，不再物化全部轮次。在 Node 中运行实际生产 ArkTS 代码，以 400 轮、20,000 个执行步骤、20,820 行的会话测得首条召回中位 354.98→0.59 微秒，上一条 341.56→2.24 微秒，下一条 358.23→3.45 微秒，中间项 353.70→176.43 微秒，最早项 335.97→339.04 微秒基本持平，72,762 个输出与基线一致。MatePad Edge 隔离合成会话验证按上键回填输入区、按下键恢复原空草稿，发送为零。基准见 `dist/acceptance/20261211-prompt-recall-benchmark.json`，真机见 `dist/acceptance/20261211-prompt-recall-device.json`。

2026-12-11，工具步骤分组复用改为按需重建。以 400 轮、20,000 个执行步骤、40,400 条合成协议事件的会话为输入，在 Node 中直接运行实际的 `DesktopToolLog.groups`，20 页历史的尾部页中位 11.62→4.77 ms，分组重建总计 164.03→65.51 ms，实时变更中位 12.48→4.53 ms，108 组结果与旧实现一致，覆盖嵌套步骤、回填与 Cordis 替代状态。MatePad Edge 的隔离 startupqa 包在真机确认旧页滚动命中合成尾部与上一轮事件，可见事件序号由 61176 追溯到 60990 且无历史错误，全程零模型调用。以上均为模型侧耗时，不对整页绘制或逐帧表现作断言。证据见 `dist/acceptance/20261211-tool-log-perf/benchmark.json` 与同目录 `device-paging.json`。

### 6 万步会话的应用内帧读数、请求计数与 C++ 复核（2026-12-14 续七十三）

应用内采样器 `entry/src/main/ets/common/DesktopFrameSampler.ets` 在平板 `7ZU0226403000317`（2in1、QA 包 1.1.8/1010038、本轮独立签名构建）上取得三组读数，口径都是 `displaySync` 的 vsync 间隔（5 s 一窗）：

- **6 小时空载基线**：4,221 窗 / 2,526,202 个间隔，**4,216 窗 `p50 8.33 ms`（120 Hz）**、5 窗 `33.33 ms`（30 Hz，全部落在两次启动梯），全段 `>200 ms` 2 次。
- **冷启档位梯**：09:08:43 冷启后先是 3 个 30 Hz 窗（`frames=149/150/150`），约 10–15 s 后回到 120 Hz；随后九窗 `600/600/600/599/599/599`、`p95 ≤8.37 ms`、`overFrame 0`。
- **60k 会话（`synthetic-60k-cwd-1200t-60000s`，`ev-1835xx`）在主窗滚动**：12 次下滑的干净段 4 窗 / 2,396 帧 / `p50 8.32–8.33` / `p95 8.38` / `overBlock 0`；页边界「正在加载」是**连续两窗**：271 帧 / `p95 74.93` / `max 233.25` 与 255 帧 / `p95 91.62` / `max 225.11`，两窗 `overBlock` 各 1、`layoutP95` 65.5 / 83.4 ms 而 `inputP95` 0.65 / 0.51 ms ⇒ 卡在历史页插入（截屏同刻读到「正在加载」与 turn 1159 正文），不是手势；40 次下滑 86 s 共 **18 窗 / 10,798 帧 / `p50 8.32–8.33` / `p95 8.38` / `>66.67 ms` 0 帧 / `overBlock 0`**，18/18 窗都是 120 Hz 档。
- **常规会话同手势对照（QA-W3）**：滚动 6 窗 / 3,593 帧 / `p50 8.33` / `p95 8.38` / `max 33.33` / `overBlock 0`；切会话加载窗 `max 125.19`。⇒ 60k 与常规在主线程帧面上无法区分，外部 hitrace 的「60k 滚动 30 fps」是上屏档位而非主线程能力。
- **请求次数（`DSHM-REQ`，`HttpClient.ets:107`）**：60k 短滚 15 s = 4 条、长滚 90 s = 22 条，全部 `session/state`（≈0.27–0.38 req/s）；**页内滚动 0 条 `session/page`**，切会话/换页才各 1 条。mux 流内 RPC 仍是盲区。
- **C++ 复核**：滚动 `p95 8.38 ms`、`>66.67 ms` 0 帧、事件量 18.36 万（<40 万）、暖读 `session/page` 37–46 ms（<120 ms）、RSS 881 MB（<1.8 GB）⇒ 续六十九写死的四条红线一条未命中，**现阶段不把会话读/渲染搬到 C++**。口径边界：`displaySync` 是 vsync 到达时刻，`frameMetricsMeasured` 只在重绘帧触发（此处 `metrics` 与 `frames` 同步 ≈600/5 s），与 ArkWeb rAF、hitrace 上屏栅栏是三个量具。

证据 [`20261214-frame-main`](../dist/acceptance/20261214-frame-main/README.md)。仍未覆盖：手机壳（不在 `hdc list targets`）、页边界两窗（233/225 ms）里「换页 RPC 等待 vs 渲染插入」未拆、marker 卡展开态浮层与长 `turnTail`、mux 帧级计数、>40 万事件档。原始证据（5 份快照前缀、hilog、5 张设备截屏、uitest dump、手势与请求明细）另见 [`20261214-frame-device/notes-frame-device.md`](../dist/acceptance/20261214-frame-device/notes-frame-device.md)。

### 冷启预览与旧页可达（2026-12-13 本机 2in1）

冷启动恢复长会话时，原生先用启动快照里的缓存末页（6 行）首绘，等宿主投影到达后再对账。此前对账只在末条消息变化、新提交或流式输出时才丢预览：真投影已经带来更早历史、而这 6 行填不满高窗口视口时，列表 `scrollable=false`，换回真投影又只挂在滚动事件上（`yieldTailToReader`），于是旧页没有任何可达路径，历史行（`desktopChatHistoryEdge`）也不出现。

现在 `reconcileStartupHistory` 在真投影 `hasEarlier=true` 而预览没有更早历史时丢弃预览；历史行的渲染条件改为 `@State historyRowVisible`（`refreshTranscript` 每次对账后同步），因为 `startupHistory` 是普通字段，清掉它不会让条件分支重算。

- 读数（QA `com.dshm.dshmstartupqa`，窗口 `[315,146,2133,1610]`）：`QA-LONG-400`（`asOfSeq` 20025）冷启后正文列表 `scroll=true`；连续 fling 触发 `session/page`（08:16:54–08:17:47 共五次），可见事件序号由 20006 追到 19732，越过真投影首页最老 19851。两页会话 `QA-W3`（`asOfSeq` 425，首页 `hasMore=true`、次页 `false`）读到开头后出现历史行 `desktopChatHistoryEdge` `[1175,343][1356,392]`、文案「已到会话开头」，`force-stop` 冷启后同样成立；首页 `hasMore=false` 的会话不出现该行、行数与滚动同改动前一致。
- 宿主翻页：一次 `GET /?token=` 换 cookie 后顺序 10 页（`maxMessages=20`、每页 70 条记录）5.6–11.6 ms，P50 7.9 / P95 11.6 ms、总计 81 ms、22 KB/页。
- 旧页滚动帧（`hitrace graphic ace window` 栅栏样本、4 次快速 fling）：screenPresent 71.63 FPS、活跃段 101.85 FPS，帧间隔 P95 16.67 ms，≥33.33 ms 的间隔 0，应用提交 137.61 次/秒。本机 `RenderService` 的 fps 子命令返回 `screenId:4294967295` 空表，慢速 drag 又会触发文本选择，只有快速 fling 有足够样本，因此本机读数走栅栏样本，不能与 MatePad Edge 的 113–115 FPS 直接对比。
- 冷启标记（`DSHM-TRACE loadContent 回调到达` → `ArkUI 工作区和会话列表可见`）改动前 122/113/120 ms、改动后 128/118/119 ms，同量级；换投影发生在正文投影到达之后。
- 未覆盖：长会话贴顶时 `trackChatScroll` 会立刻拉上一页，历史行的「加载更早 / 正在加载」态几乎不可见（与 WebUI 贴顶自动加载同口径），只在两页会话上取到终态；帧率只覆盖旧页滚动手势窗口，不含流式生成与首屏（**2026-12-13 补了首屏、流式延迟与流式逐帧分位数，见下节**）。
- 证据 `dist/acceptance/20261213-coldpreview-history/`（`round.json`、`layout-before-fix.json`、`layout-after-coldstart.json`、`layout-history-row-visible.json`、`layout-restart-qaw3.json`、`layout-single-page-session.json`、`screen-history-row-visible.jpeg`）与 `dist/acceptance/20261213-perf-paging/`（`paging.json`、`frames-older-page.json`、`qascroll.trace`）。

### 首屏与流式生成的两段性能读数（2026-12-13）

**首屏（冷启 → 转录首绘）**：`force-stop` 后 `aa start --ps dshWindow session --ps dshSessionId <id>`，轮询 a11y 树直到出现 mock 回复 `QA-MOCK-OK` 或助手落款节点（`desktopReplyTime-*` / `desktopAiDisclosure-*`）。2 万步会话（`QA-LONG-400`，`asOfSeq` 20033）**8202 / 6014 ms**，400 轮会话（`QA-W3`，`asOfSeq` 425）**6573 / 8909 ms**。一个探测周期本身要 2–3 秒（`uitest dumpLayout` 在 2 万步会话上约 1 MB JSON），所以这是分辨率上限、不是精确值；两档会话同量级说明首屏耗时主要花在宿主投影与首帧，而不是历史条数。识别转录内容要避开标题节点——`QA-LONG-400`、`QA-LONG-400 — DSHM` 这类标题会假命中。

**流式生成**：回环流式 mock 分块下发（30 块 × 100 ms / 60 块 × 200 ms / 60 块 × 100 ms），`session/prompt` 走 RPC。发送受理稳定在 **98–127 ms**；结束标记上屏 6520 ms（3.28 s 流）、回合结束 **12615 ms（12.28 s 流，开销 340 ms）** 与 **7085 ms（6.54 s 流，开销 541 ms）**；每轮 mock 只收到 **1 次** `chat/completions`（会话已有标题，无标题请求），块数与下发一致。首字可见记到 2122 ms，但受 a11y 探测周期限制，只能当上限。

**流式期间的帧节奏**：`hitrace -t 25 -b 16384 graphic ace window` 抓 RenderService 栅栏完成事件，按秒分桶；窗口不走墙钟对齐，直接取「应用提交 ≥ 6 次/秒」的秒自动圈出 sustained 段（本轮圈出 6 秒，正好等于下发的 60 块），脚本是 [流式帧分析工具](../tools/perf/measure-harmony-stream-frames.mjs)（与滚动的 `measure-harmony-scroll-frames.mjs` 分工：那个按触摸窗口切，流式没有手势）。60 块 / 100 ms（10 块每秒）那一轮：**141 帧 / 6 秒 = 23.5 帧/秒**、提交 **251 次（41.8 次/秒）**，帧间隔 **P50 33.33 ms、P95 99.98 ms、最大 166.65 ms**，其中 **71 个间隔 > 33.33 ms**；空闲基线 **3.77 帧/秒**（输入框光标闪烁）。⇒ 上屏节奏跟着 chunk 走、没有超过 200 ms 的停顿，但也不是满帧刷新（帧只在内容变化时出现，这是「上屏节奏」而不是「掉帧率」）。**量具限制**：①trace 时间戳与墙钟有约 3 秒偏差（抓取期间把 `ui-theme.fontSize` 改 22 再改回 14，重排落在 trace 的 +6 s / +9 s，而实际动作在 +3 s / +6 s，故 `firstTs ≈ 抓取开始 − 3 s`），跨窗口对齐按这个偏移；②`-b 2048` 时 20 秒抓取只剩 4 秒样本（环形缓冲被冲掉），量流式必须 16 MB 缓冲。

证据 [`perf-latency`](../dist/acceptance/20261213-perf-latency/)（`summary.json`、`firstscreen.mjs` + `fs-20k.json` / `fs-400.json`、`stream-mock.mjs` / `stream-latency.mjs` / `prompt-only.mjs`、`round2/3/4/5.json`、`mock*.log`、`stream-frames.mjs` / `offsets.mjs` / `frames.json` / `gaps.json`、`stream3.trace` 小缓冲丢样本反例）。

### 2 万步会话的进程级内存（2026-12-13）

判据取 `hidumper --mem <pid>` 的 `Pss Total`，把主进程、`:entry:BackGroundAbility` 与每个 `:render` 分别累加（PSS 已按进程分摊共享页，四进程之和可当整包近似）。同一个 2 万步会话（`QA-LONG-400`，`asOfSeq 20033`）三种状态：

| 状态 | 进程（kB） | 合计 |
|---|---|---|
| 冷启 35 s 后，主窗恢复该会话 | 主 568,013 · 后台 96,714 · render 192,611 · render 35,165 | **892,503** |
| 同一会话再开一个会话窗（首绘 2,560 ms） | 主 833,013 · 后台 96,469 · render 252,864 · render 214,615 | **1,396,961**（+504,458） |
| 点关闭键 5 s 后 | 主 619,497 · 后台 96,455 · render 214,400（第二个 render 进程退出） | **930,352**（比冷启 +37,849） |

- **多开一个 2 万步会话窗约 +492 MB**，关窗后回收 **466,609 kB**（约 92.5%），残留 ~37 MB 落在主进程与存活 render 上（含历史投影缓存），不随窗销毁完全归还。
- **render 进程数由 WebView 数量决定**：冷启时就有 2 个（主窗插件面 + 另一处 ArkWeb），所以跨轮比较必须同时报进程数，不能只比主进程。
- 同一时刻 20k 会话的插件面仍在位：`desktopComposerInputRight` 会话窗 `[1466,1464][1768,1517]`、主窗 `[1440,1614][1742,1667]`，`QA-TAB2` / `继续` 都在，尾部 `QA-LONG-2100` 可见 ⇒ 内存读数对应的不是空壳页面。
- **未覆盖**：GPU 显存与系统可用内存；6 万步以上的样本（「更长历史」仍只有这一档）。**装不进更长样本的原因（2026-12-13 查实）**：`tools/perf/generate-device-session.mjs` 能在本机生成更大的 `session.v4.jsonl.zstd`，但设备侧会话根 `/data/app/el2/100/base/<bundle>/haps/entry/files/dsh/home` 属主是应用 uid（`20020302`）、模式 `0700`，而 `hdc shell` 是 `uid=2000(shell)` ⇒ `touch` 直接 `Permission denied`，文件推不进去；要做 6 万步读数得先有一个应用侧的受控导入入口（QA 专用），不是本机脚本能绕过的。
- **2026-12-14 更新（通道已通，列表仍不认）**：DEBUG 启动探针 `SessionFixtureImporter.ets`（挂接点 `EntryAbility.ets:967-975`，只认 `127.0.0.1:18081` 的清单，无按钮/无 RPC/无权限）已把 2,166,806 B 的 6 万步夹具落进 `dsh/home/sessions/_no-cwd/synthetic-600t-60000s/session.v4.jsonl.zstd`：真机 hilog `[DSHM-FIXTURE] imported … bytes=2166806`（02:35:06），二次冷启 `已导入过 …，跳过`（02:39:20）。两个真缺陷顺手修掉：目录已存在时 `fs.mkdirSync(dir,true)` 仍抛 EEXIST（旧写法直接 return，下载从未开始），清单只给文件名而服务路由是 `/fixture/<file>`（旧 URL 404）。**但导入的会话没有出现在侧栏列表**（重启后仍只有 QA-W3 / Synthetic local QA ×3 / QA-LONG-400）⇒ 会话文件落点正确、列表侧还要工作区索引/清单行；6 万步的渲染、内存与帧率读数仍不能取，不记通过。证据 [`fixture-import`](../dist/acceptance/20261214-fixture-import/summary.json)。
- **2026-12-14 同线修正（续五十八：不是缺索引，是缺 cwd）**：上面那句「列表侧还要工作区索引/清单行」按真机读数改口径。`session/list` 升到 48 条时，`cwd` 为空的会话数**一直是 0**；两条落在 `_no-cwd/<id>` 的 6 万步夹具（`synthetic-600t-60000s`、`synthetic-60k-1200t-60000s` 的 `_no-cwd` 版）一条都不在列，而同一条线**带 cwd** 的两条都在列（`synthetic-60k-cwd-60000s` → `/storage/Users/currentUser/Documents/ohos`、`synthetic-60k-cwd-1200t-60000s` → `/data/storage/el2/base/haps/entry/files`）。⇒ 可见性判据是「落点目录 = `projectKey(cwd)` **且** header 里带同一个 cwd」，`_no-cwd` 只是不可见，**不需要额外的工作区索引/清单行**。生成器补 `--cwd` 即可复现；`session/page`（maxMessages=400，257,472 B）冷读 1023–1259 ms、暖读 37–46 ms，每页 1 条 RPC。6 万步的**渲染/帧率**仍无读数（侧栏里还没滚到那一行），RSS 也被运行时基线（~1.0 GB，读后反降到 934 MB）糊掉，不记通过。证据 [`align-webui`](../dist/acceptance/20261214-align-webui/summary.json)。
- **2026-12-14 续六十一补读（60k 真渲染 + 进程内存）**：`synthetic-60k-cwd-1200t-60000s` 打开后 `uitest dumpLayout` 读到 `desktopConversationWidthBody-synthetic-60k-cwd-1200t-60000s:ev-183573…` 与 `reply:…:1200:assistant-p1200-50`，正文 `answer p1200.42–p1200.50`（turn 1200 / step 50 = 60,000 步），末条时间戳 `12月10日 08:15`；同刻 `/proc/<pid>/status` = `VmRSS 881,756 kB`、`VmHWM 1,070,140 kB`、`Threads 93`。**这把「会话能列出」补到了「原生会话面能渲染 18.3 万事件」。**
- **同轮滚动帧节奏（10 s `hitrace graphic ace window`，4 段手势合计 5,345 ms）**：161 次呈现 ⇒ `screenPresentFps 30.12`、`activePresentFps 30.05`、`p50 33.33 ms` / `p95 33.51 ms`、`appSubmitRate 119.73/s`（应用每 8.3 ms 提交一次），`66.67 ms` 以上长帧 **0** ⇒ **60k 会话滚动稳定在 ~30 fps（双 vsync 一帧），不是 60/120**；请求次数仍缺。**顺带修了量具**：Windows 上 `hdc shell hitrace > file` 落盘是 CRLF，`\r` 是行终止符，旧解析器对 28.9 MB 真实 trace 匹配 0 行；已改 `split(/\r?\n/)` 并补 CRLF `--self-test` 用例（`tools/perf/measure-harmony-scroll-frames.mjs`）。

- **2026-12-14 续六十八：帧采样的「应用内口径」已落地（读数待设备窗口）**：上面两档读数都靠外部量具（`hitrace` 圈窗 / RenderService 全局 `fpsCount`），而 `fpsCount` 是自开机累计的**全屏**计数，不是 per-app ⇒ 「帧率」这一档一直无法与 WebUI 或上一版包对比。现在补了应用内常驻采样器 `entry/src/main/ets/common/DesktopFrameSampler.ets`：`displaySync` 的 vsync 节拍算帧间隔、主窗 `frameMetricsMeasured` 取输入/布局分段，5 s 聚合成**一行 JSONL**落 `<filesDir>/perf-frame-sampler.jsonl`（`p50/p95/p99/max` + `>16.67 / >33.33 / >66.67 / >200 ms` 四档 + `metrics` 与 `metricsErrors` 计数）。三条纪律钉在门禁 `check-desktop-frame-sampler`（7 条变异体全部判红）：①只在 `BuildProfile.DEBUG` 武装（`afterWindowStageReady` 的主窗分支），**release 不执行**（`displaySync.start()` 是常驻回调，不是"多打一行日志"）；②`onBackground` 必须停采，否则 `frameMetricsMeasured` 的订阅跨前后台泄漏、回前台再订阅就变成双份样本；③不新增权限、不新增桥方法（不进 `__DSHM_BRIDGES__` / `methodList`）。**口径边界（别混用）**：`displaySync` 的时间戳是 vsync 到达时刻、`FrameMetrics` 的两段耗时是 ns 且**只在重绘帧**触发（样本数天然少于帧数），与 ArkWeb 页面 rAF、`hitrace` 的 RenderService 上屏栅栏是三个不同量具。本机读数只有 `check-arkts-entry --clean` 的 **0 error**（增量 UP-TO-DATE 不算编译过），**没有签名构建、没有装机、没有真机帧读数** ⇒ 6 万步会话的帧间隔与「是否值得上 C++」的结论仍不记通过。证据 [`frame-sampler`](../dist/acceptance/20261214-frame-sampler/summary.json)。

- **2026-12-14 续六十九（A 线）：6 万步会话的「同进程交替」内存口径 + 轮询频率 + 冷启时间线**：续六十一只给了单次冷启的 `VmRSS 881,756 kB`，而这个读数与下面的 2 万步表**不能直接减**——冷启态里混着插件面与 render 进程。改用**同进程交替**：`aa start --ps dshAction open-session` 在**不重启**的前提下把会话切过去，每次 settle 8 s 后取主进程 `hidumper --mem` 的 `Total`。QA-W3 ↔ 6 万步两轮交替得 **874,588 / 871,223 / 863,513 / 855,302 kB**，`synthetic-60k-cwd-1200t-60000s` 比常规会话低 **3,365 / 8,211 kB**（方向为负，落在 ±20 MB 运行噪声内）⇒ **主进程 PSS 不随历史规模线性增长**（原生投影是窗口化的，只挂当前页窗口；183,600 事件不等于 183,600 个节点常驻）。同一时段：`session/state` 51.64 s 内 15 次（3.44 s/次 ≈ 0.29 req/s），常规会话同一节拍（3.5 s）⇒ **轮询成本与历史规模无关**；冷启时间线（pid 35532）spawn `03:02:16.073` → 首条 `session/list` `03:02:19.221` → `state` `03:02:20.336` → `session/page` `03:02:20.514` ⇒ **≈4.4 s 拿到首屏数据**（这是原生投影口径，别与 ArkWeb 的 FCP/LCP 混用），冷启直达该会话连跑 3 次均存活、正文停在 turn 1200 尾部（`answer p1200.43–p1200.50`）。**仍未取**：`:render`/后台进程累加、GPU 与系统可用内存 ⇒ 性能面仍不记通过。**滚动帧（外部 hitrace 口径）**：同一手势（尾部向上翻历史，`1560,640 → 1560,1700` @700）在 60k 会话上取到两条样本——`03:07` 那次 255 帧 / 2,133 ms ⇒ 上屏 **116.3 fps**、`p50 8.33 / p95 8.79 ms`、>16.67 ms 只有 1 帧；`03:12` 静置后再滑 60 帧 / 1,950 ms ⇒ **30.2 fps**、`p50 33.32 / p95 41.64 ms`。两次 `appSubmitRate` 都是 119–124/s，说明**主线程没被 18.3 万事件拖垮**，差别在**上屏刷新档位**（8.33 vs 33.32 ms 都是整数档）：不把刷新档钉死就不能拿单次样本说「长历史更卡」，也**不能**据此下「要不要 C++」的结论。20k 档同口径对照没取到（`synthetic-perf-400t-20000s-framed` 不是列表真 id，且在尾部继续上滑本来就无 presents）⇒ 记缺口。证据 [`60k-history`](../dist/acceptance/20261214-60k-history/summary.json)。
- **2026-12-14 续七十二（主智能体收口线·二）：应用内采样器的空载基线与「档位自己会掉」的第一份同页读数**：`02:26:38` 真机 hilog 先把夹具探针的 `mkdir … EEXIST` 缺陷坐实（`27c292e2` 修）；随后在同一台平板（`com.dshm.dshmstartupqa`，深色、主窗静止在插件页）读到 `DshFrameSampler` 六个窗 `frames=599–601`、`p50 8.33–8.34 ms`、`p95 8.34–8.38 ms`、`max 8.34–16.73 ms`（120 Hz 档满帧，偶发掉一帧）⇒ 这是「应用内空载基线」的第一份读数，此前只有外部 hitrace / `fpsCount`。**同一页、无手势**，冷启后 `03:23:03–03:23:28` 又读到 `max 150.00 ms`（一次 9 帧停顿）→ `p95 33.34` → 两个整窗严格锁在 `33.33 ms`（`frames=150` ⇒ 30 Hz）→ 回到 `601 / 8.33`：**上屏档位会自己从 120 Hz 掉到 30 Hz 再回来，读数不绑档位就不能判「长历史更卡」**（该段未归因到 6 万步首绘：当时只有一次冷启 + 一条夹具日志）。缺口照旧：会话子窗不武装采样器、`hitrace --trace_begin` 本轮 `errorCode(1103)`、请求次数无应用内计数器、C++ 结论未下。证据 [`summary-round70.json`](../dist/acceptance/20261214-fixture-import/summary-round70.json)。

- **2026-12-14 续七十三（性能设备面收口）：60k 主窗滚动 120 Hz、请求计数与 C++ 复核**：本轮独立签名构建（`BUILD SUCCESSFUL in 51 s 231 ms`，HAP 92,188,880 B）覆盖装 QA 包后，采样器读到：6 小时空载 4,221 窗里 4,216 窗 `p50 8.33 ms`（另 5 窗 30 Hz 全在启动梯）；冷启后 3 个 30 Hz 窗、约 10–15 s 回到 120 Hz；**60k 会话在主窗 40 次下滑 86 s 共 18 窗 / 10,798 帧 / `p50 8.32–8.33` / `p95 8.38` / `>66.67 ms` 0 帧 / `>200 ms` 0 次**（唯一一次 233 ms 在页边界「正在加载」那窗）；常规 QA-W3 同手势 `p95 8.38` / `overBlock 0`，两者无法区分。`DSHM-REQ` 口径：页内滚动 0 条 `session/page`、`session/state` ≈0.27–0.38 req/s。⇒ 续六十九条红线一条未命中，**现阶段不搬 C++**。**per-session 读数在主窗即可取，会话子窗武装不必要**。证据 [`frame-main`](../dist/acceptance/20261214-frame-main/README.md)（`summary.json`、`windows-*.jsonl`、`hilog-*.txt`、五张截图）。缺口：手机离线、233 ms 单样本、marker 展开态与长 `turnTail`、mux 计数盲区、>40 万事件档。

证据 [`memory-long-session`](../dist/acceptance/20261213-memory-long-session/)（`summary.json`、`mem-state-a-cold.txt` / `mem-state-b-two-windows.txt` / `mem-state-c-after-close.txt`、`state-a-cold.jpeg` / `state-b-two-windows.jpeg`、`layout-20k.json`、`firstpaint.mjs`）。


## 全量门禁与基线对照（2026-12-13）

原生兼容每轮的判据不能只看「这一轮改的那几条门禁绿了」。本轮把 `.github/workflows/gates.yml` 里的 **116 条**门禁在当前工作台（`72e8667f`）与基线工作树（`da9b3ef5`，独立 `git worktree`）各跑一遍，按门禁逐条对账：

- 当前 28 条 `rc≠0`，基线 34 条；**「现在红、基线绿」为 0 条**（没有新增回归），「基线红、现在绿」6 条。
- 6 条里 1 条是真修复：[`check-desktop-launch-route`](../tools/check-desktop-launch-route.mjs) 仍按旧串匹配（`dispatchDesktopLaunch` 已加 `fromStartup` 形参、诊断路由已改成 `openDiagnosticsSurface(fromStartup)`），基线同样判红 ⇒ 长期红，不是本轮引入。另 1 条 [`check-picker-api23`](../tools/check-picker-api23.mjs) 把 `compatibleSdkVersion` 归一后再比，免得判据取决于本机 `build-profile.json5` 的引号写法（签名工具会改写成单引号）。
- 其余 4 条（`check-cot-translation-live`、`check-foldable-sidebar`、`check-ws-self-heal`、`gen-oss-notices`）在基线是 `rc=2`「没跑成」：干净 worktree 没有 gitignore 的 `dist/core` 核心树。`check-doc-refs` 同样如此——它按 `../dist/acceptance/<批次>/` 找证据目录，基线工作树没有这些目录，本树有 ⇒ 绿；这条的绿同时依赖本地证据目录存在，属既有口径而非本轮结论。
- 随包声明同轮收口：三份 `OSS-NOTICES` 停在上一次随包内容（还写着 koffi / lxml 扩展 / UML 内核镜像，缺 QEMU 与 guest 内核），按当前 `hostruntime/libs/arm64-v8a`（52 个第三方 `.so`）重生成，`gen-oss-notices --check` 通过。
- 28 条红全部在基线也红，与 ArkUI 兼容面无关（核心树/本地物料缺失、实现已漂移的既有欠账），本轮不动。证据：[`full-regression`](../dist/acceptance/20261213-full-regression/)（116 条清单、两树结果、六条差异门禁双跑原文、`round.json`）。

### 三端防漂移闸：从「对着死目录恒红」改成「构建图感知」（2026-12-14）

`tools/check-triple-shell-parity.mjs` 从 2026-11-27 起要求 `entry/src/main/ets` 与 `tablet/src/main/ets` 逐字节一致。2026-12-01 平板面并进 entry（`entry/src/main/module.json5` 的 `deviceTypes = [2in1, tablet, phone]`）之后，`tablet/` 目录**既不在 `build-profile.json5` 的 `modules`，也不在两份安装模板里**（最近一次产物是 2026-12-08 的 `tablet/build/tablet/outputs/default/tablet-default-signed.hap`）。旧闸仍对它逐字节比对 ⇒ 恒红 458 处（`tablet 缺少` 395、共享 `view/*` 内容差 61、tablet 独有 1），把「死目录的历史差异」和「本线引入的漂移」混成同一个读数。

同时修掉两条与平台无关的判据 bug：①`relative()` 在 Windows 给反斜杠，而判据里的 `system/LegacyStorageMigration.ets`、`insightintents/` 前缀是正斜杠 ⇒ migration 豁免与意图实现的形态名归一在 Windows 上从未生效；②删掉 B 侧 migration 后仍遍历 A 侧 ⇒ 每次运行都自报一条「tablet 缺少 LegacyStorageMigration.ets」（Linux 上同样有）。

新判据三层：**设备面覆盖**（entry 必须含 `2in1`+`tablet`，phone 必须含 `phone`）→ **入图模块逐字节一致**（两侧都在构建图时才比，保留已审的 EntryAbility 迁移差异白名单）→ **历史目录只告警**（`LEGACY_MODULES` 显式登记 + 理由；一旦写回 `modules` 立刻恢复比对并判红）。构建图读取兼容 JSON5 裸键/单引号与模板的双引号。

读数：主跑 rc=0（WARN 漂移计数 缺 395 / 内容差 61 / 多 1）、`--self-test` rc=0（5 类变异体全部判红，合成树在 tempdir 里，不动真实仓库）。**包结构/真机都不涉及**（本轮没改 ArkTS，也没有构建与装机）。遗留缺口：`tools/build-beta.mjs` 仍按 `tablet/build/default/outputs/default/tablet-default-signed.hap` 取平板 HAP（该路径不存在、tablet 模块也不在 `modules`）⇒ 干净树上 beta 必抛，待单独一轮修交付面。

## 切换与草稿（当前行为）

- 从工作台切到 WebUI 时，若当前会话有草稿文字、引用、附件或正在等待的发送，先弹确认「切换到 WebUI？」：草稿不会带入 WebUI；已保存的草稿可回原生工作台继续；未保存的内容可能丢失，附件可能需要重新添加；仍在等待的发送会在切换后取消。
- 选「留在原生工作台」取消切换，选「继续切换」才导航；页面、宿主或会话在确认期间发生变化时也会放弃切换。
- 从 WebUI 回工作台时，当前编辑器有文字、结构化引用或待发送附件时先提示。选择「留在 WebUI」可以继续编辑，选择「继续切换」才导航。会话、子会话地址、插件、任务和设置位置仍随切换恢复。草稿按各界面的会话分别保存。

## 范围说明

- 普通平板、手机和折叠设备沿用各自的 WebUI。
- 工作台内置浏览器用于浏览网页，网页权限请求默认拒绝。
- 视觉与交互验收按实际设备、窗口和页面分别记录。

### 输入区 / hero 钮的 hover 收口（2026-12-14，A 线）

- 范围：hero 面「原版新会话选项」、输入区加号钮、输入区权限药丸。三颗钮原来都是 `HoverEffect.Highlight`（系统灰），亮暗两档都不等于 WebUI 的确定叠色。
- 口径（逐条对回原版 CSS）：
  - 加号钮 `InputBar.module.css:347-351` `.add:hover{background:var(--dsw-alias-interactive-bg-hover-solid)}` ⇒ 实色档 `desktop_surface_hover_solid`（#F1F3F5 / #353638；暗色与 selector 底同值，原版也没有可见变化）。tabBar 形态把底色换成了沉浸材质，`backgroundColor` 盖不上去，改成切换材质 tint（`composerAddMaterialHover`）。
  - 权限药丸 `PermissionSelect.module.css:23-27` `.trigger:hover{background:var(--dsw-alias-interactive-bg-hover)}` ⇒ 半透明档 `desktop_surface_hover`。
  - hero 选项钮：HeroShell 的按钮 hover 同为 `interactive-bg-hover`，钮本身是 DSHM 加的，按同一档铺底，圆角跟 `.workspace` 的 radius-sm（8）。
- 触屏隔离：铺底读侧统一 `hoverPointer && hoveredControl === <id>`，指针离开窗口（`onHoverPointer`）一并清空，触屏接管不会留 hover 底。
- 门禁：`tools/check-composer-hover.mjs`（主跑 rc=0；`--self-test` = 1 对照臂 + 5 变异体全部按预期判红）。主按钮（发送 / 设置里的保存）仍是系统高亮，属于 `button-primary-hover` 那一档（亮色 #43454A、暗色 #EBEEF2），与 wash 不是同一档，另案处理。
- 设备读数（平板 `7ZU0226403000317`，QA 包覆盖安装，浅色档，hover 前后同一矩形平均色）：

| 钮 | 静止 | hover | 回位 | Δ |
| --- | --- | --- | --- | --- |
| 加号 | `#F5F6F8` | `#F2F3F5` | `#F5F6F8` | -3/-3/-3 |
| 权限药丸 | `#F0F1F3` | `#E5E6EA` | `#F0F1F3` | -11.8/-11.8/-9.8 |
| hero 选项钮 | `#F1F6FE` | `#E6EAF4` | `#F1F6FE` | -11.3/-12.1/-10.8 |

- 未覆盖：深色档读数（09:51 在设置里点「深色」没生效，且同一时刻有并线在做浅色档面读数，未再改设备外观）；主按钮两处（发送、设置保存）。
- 证据：`dist/acceptance/20261214-composer-hover/`（`g0`–`g6` 截图、`probe.py` 读数、`build-default*.log`、`summary.json`）。

### 插件面「空注册」与 `about:blank` 的成因分开（S-01，2026-12-14）

- 症状面：`onPageBegin` 对 `about:blank` 只做早退、不改状态。冷启时「文档已 ready 但一个分区都没注册」与「宿主拒绝加载 / 主动卸页」在日志里都表现成"什么都没发生"，长尾部守卫取读数时只能靠猜。
- 实现（纯诊断日志，无 UI、无行为改动）：`DesktopNativePluginSurface` 新增 `blankReason`，在七处把文档置空/卸页/失败的落点写成因——`surface-host-inactive`、`conversation-views-missing-session`、`assistant-target-invalid`、`session-mode-missing-session`、`launch-url-invalid`、`input-overlay-recovery-unload`、`load-failed`；`onPageBegin` 的 `about:blank` 早退补一行 `DshPluginDiag`（`blank document begin mode=… state=… reason=…`，正常导航记 `normal-blank`）；`applySnapshot` 在 `ready` 且 `sections.length === 0` 时补一行 `ready with empty registration mode=…`，同一份文档只打一次。
- 派生块的裁剪纪律（DISC-01）：`ACTION_CARD_CSS` 由 `ASSISTANT_ACTIONS_CSS` 派生，base 面的 `overflow:visible` 断言盖不到「派生时又叠 `max-height` + `overflow:auto`」这条路径。`check-native-plugin-surface` 新增一条派生块断言 + 一个变异体（把派生块换成 `max-height` + `overflow:auto` 必须判红）。
- 门禁：`check-native-plugin-surface` 主跑 rc=0、`--self-test` rc=0；`check-arkts-entry` 0 error；`check-tools-syntax` 292 个脚本 rc=0。
- 包结构（≠ 真机）：QA 签名 HAP 93,878,887 B（10:32:09），`ets/modules.abc` 里七条成因串与两行诊断文案逐个命中。
- 未覆盖：冷启 hilog 实读——平板正被浮窗外壳线占用（10:35 仍在截图，`fport` 上挂着 18080/18081/13131），本轮没有安装、没有启动、没有抢设备。
- **补记（10:35 实读，已覆盖上面这条的「未覆盖」）**：同一棵树的另一条线在 10:32 出了签名包并 10:34 覆盖装到 QA 包，10:35:23/24 冷启后 `hilog -x` 实读到两行 `DshPluginDiag`：`blank document begin mode=sidebar-footer state=loading reason=normal-blank` 与 `mode=input-overlay ... reason=normal-blank` ⇒ 诊断通道在机上生效；`ready with empty registration` 本次未出现（打开的面都有分区），空注册样本仍缺。

### P6 颜色/阴影余量与两处材质声明（2026-12-14，续七十八）

- **P6 余量收敛（等值，23 处 / 11 文件）**：`Color.White`→`HarmonyColor.ON_BRAND_TEXT`（8 处，5 文件补 `HarmonyColor` import）；`#E60A59F7`→`app.color.desktop_action_fill`（2）；`#1FFFFFFF`→`app.color.desktop_plugin_nav_fill`（1）；`#14FFFFFF/#0F263148` 主题三元→`app.color.desktop_surface_hover`（2）；`desktop_surface_label_primary/secondary/tertiary` 的主题三元→同名资源（8）；`#28000000`/`#33000000` 投影→`app.color.desktop_surface_shadow_prominent`（3）；`borderRadius(8)`→`Radius.S`（2）。替换用 `dist/acceptance/20261214-closeout/apply-colors.mjs`，逐条带期望命中数，命中数不符即中止。
- **5 处登记不动（不记通过）**：`DesktopContextMeter` 的 `mutedInk()`/`tint()` 返回 `string`（`ring.strokeStyle` 直喂 Canvas，换 `ResourceColor` 会改签名链）；`DesktopJobsControl:724/727/732` 是固定深色 chrome（同文件 739 仍写 `#F9FAFB`，换主题资源会在亮色档变深，需产品口径）。
- **两处系统浮层材质（M-11/M-12）**：`DesktopImageFilePreview` 的右键菜单从裸 `bindContextMenu(..., ResponseType.RightClick)` 改为受控 `desktopMenuOptions(Placement.BottomRight)`（圆角 12 + `systemMaterial`，统一由 `DesktopMenuOptions` 兜住 API 26 与不支持设备）；手机壳 `confirmCloudLogin` 的 `showAlertDialog` 补 `systemMaterial: dialogMaterial()`，与同文件另外三处一致。
- **tablet/ 两处按「不在构建图」留档**：`tablet/WebApp.ets:8114` 的裸 `new uiMaterial.ImmersiveMaterial(THIN)` 与 `tablet/view/MessageRow.ets:185` 的菜单材质未改——tablet 模块不在 `modules`（续七十四），平板面由 entry 承载，entry 侧已无裸 `ImmersiveMaterial`；改死目录既不进包也无法编译验证。
- **门禁（本线实跑）**：`check-native-plugin-surface` 主跑 + `--self-test` rc=0（新增第 10 个变异体，临时副本实读抛错文案 = `the action card derivation must not cap the card height`）；`check-color-refs` rc=0（749 处引用全命中）、`check-radius-scale` rc=0、`check-design-tokens` rc=0（537→526，其中 10 处为本线、1 处并线）；材质相关（`check-immersive-material`）与 `check-import-path` / `check-dual-shell-parity` / `check-permission-surface`（entry 20 / tablet 16 / phone 10）/ `check-bridge-methodlist` / `check-tools-syntax`（292 脚本）全 rc=0；`check-arkts-entry` 0 error；phone 模块 `default@CompileArkTS -p module=phone@default -p product=phone` `BUILD SUCCESSFUL in 46 s 680 ms`（47 tasks / 0 error）。
- **构建与装机**：`devecocli build --product default --build-mode debug` 产物 `entry-default-signed.hap` 93,878,887 B（10:32:09）、`hostruntime-default-signed.hsp` 443,958,354 B（10:33:11）；HSP→HAP `install -r` 均成功；QA 包 1.1.8、`updateTime` 1797215684324、冷启 pid 41179。该包与并线未提交改动共用工作树，只算「合并树编译通过」，不是本线独立出包；M-11 的两文件写在 10:32:51/55，**晚于该 HAP**，故材质改动只有编译证据、没有上机像素。
- **并发与提交（如实记）**：本线的 S-01、DISC-01、23 处颜色替换在 10:37 被并线 `681491e4` 一并卷走（该提交同时含并线的 danger wash / 右坞浮板 / 阴影令牌）；并线 `4574749a` 随即在本文档补记 S-01/DISC-01。本线只把剩下两处材质声明单独提交为 `6f9cae59`（2 文件 6+/1-），`git push gh443 codex/arkts-ui` → `4574749a..6f9cae59`，`ls-remote` 实读同点。
- **未覆盖**：`ready with empty registration` 无真机样本；23 处颜色替换无像素读数（等值 + 编译 + 引用门禁，不记真机通过）；手机壳合成通道仍等设备；S-10 的 token 真值已核（`dsh-client-ui-theme/src/styles/base.css:21-22`：`--dsw-radius-lg`=16、`--dsw-radius-xl`=20；现用 `var(--dsw-radius-xl,16px)` 实际取 20，回退 16 是死代码），仍缺的是三张 marker 卡各自对应的 WebUI 组件原始圆角，未改。


### 右坞浮板外壳的真机读数（2026-12-14，`681491e4`）

- 口径：平板 `7ZU0226403000317`，QA 包覆盖安装后 10:37 截图；浮板由「文件页签拖出坞」生成，bounds `[1492,732][2518,1549]`，文件列表是 `DSHM-QA-TokenSaver-20261211` 工作区 ⇒ 前台归属可判。
- 读数：底面 `#FFFFFF`（亮档 layer2；旧 `workspace_canvas` 同为 `#FFFFFF`，所以这一项亮档下不可分）；标题行是玻璃档（`controlMaterial` 生效时 `backgroundColor` 不生效），两点采样 `#F8F9FE` / `#FFFFFF`；外侧阴影贴边 8px `(241.9,242.9,244.9)` vs 40px `(244.0,245.0,247.0)`，Δ≈2–3/255，符合 prominent 5% 档，旧 22px/25% 黑会重得多。
- 未覆盖：圆角只到「截图上是 28 档」，像素级半径没取到（玻璃标题行半透明，顶边首条纯白像素落在 x=1570，圆角与玻璃混色分不开）；暗档浮板未取（10:42 后 WPS 与官方包同时 FOREGROUND，按坐标点击会落到别人窗口）。
- 证据：`dist/acceptance/20261214-float-shell/`（`float0.jpeg`、`float-crop.png`、`float-corner-zoom.png`、`probe.py`、`summary.json`）。

### 危险菜单行的 danger wash（CONF-04，2026-12-14，`681491e4`）

- **WebUI 真源**：`dsh-client-ui-primitives/src/client/Menu.module.css:357-358` `.danger:hover:not(:disabled):not([aria-disabled='true']){background:var(--dsw-alias-interactive-bg-hover-danger)}`；取值 `dsh-client-ui-theme/src/styles/design-platform.css:243`（亮 `rgba(236,19,19,0.05)`）/ `:398`（暗 `rgba(242,90,90,0.15)`）。
- **原生落点**：新令牌 `desktop_surface_hover_danger`（亮 `#0DEC1313` / 暗 `#26F25A5A`）。插件槽菜单行（`DesktopNativePluginSurface` 的 `menuRow`，`item.danger` 分支）与原生右键菜单行（`DesktopMenuList` 的 `DesktopMenuRow`，新增 `@State hovered` 后按 `this.danger` 分两档）各自吃这档 wash；危险行仍是**行底半透明 wash**，不改实底，墨色仍走 `workspace_status_error`。
- **门禁**：`check-native-surface-tokens` 新增判据 10（危险行必须取 `app.color.desktop_surface_hover_danger`，两文件各一条）+ 变异体 ㉗/㉘；该提交时点判据总数 11、自检 28/28 判红；并入 PEND-03 与 PEND-01 后当前判据 14、自检 33/33。
- **真机**：危险行在原生菜单里可达（`uitest dumpLayout` 实读工作区行菜单 `desktopSidebarMenuItem-6-2` = 删除工作区，`[827,1010][1269,1075]`）。
- **未覆盖（不记通过）**：hover 像素没取到——该 2in1 没有物理鼠标，`uinput -M -q` 报 `Mouse is invisible`，注入的指针移动不产生 HoverEvent（三次 dump 行底仍是 `#00000000`）⇒ `#0DEC1313` / `#26F25A5A` 只有源码 + 门禁 + 编译证据，没有机上读数。
- 证据：`dist/acceptance/20261214-danger-float/`（`summary.json`、`l9.json`、`l10.json`、`hilog-coldstart.txt`）。

### 会话头底部分隔线（PEND-03，2026-12-14，`a5b5834d`）

- **WebUI 真源**：`dsh-client-ui-workspace/src/client/ConversationRoot.module.css:30` `.header{border-bottom:0.5px solid var(--dsw-alias-border-l3)}`；l3 亮 `rgba(0,0,0,0.12)` / 暗 `rgba(255,255,255,0.16)`，对应令牌 `desktop_chrome_divider`（`#1F000000` / `#29FFFFFF`）。
- **原生落点**：`DesktopConversationPane.ets` 的 header `.border`，无页签分支原借 `workspace_border`（亮 0.10 / 暗 0.20，比 l3 亮档深、暗档浅），页签分支已用 `desktop_chrome_divider`；统一后同一条 header 不再随「有没有页签行」换色。空白态 `.headerBlank` 的 `border-bottom:none`（`:44`）保持不变。
- **门禁**：判据 12（锚点窗口 260 字符内必须取 `desktop_chrome_divider`）+ 变异体 ㉙（回 `workspace_border` 判红）；当前总判据 14、自检 33/33。
- **真机**：隔离 worktree 的装机包（`6f9cae59` + 页头补丁）已含该改动，但本轮没有单独取页头像素；有页签/无页签两分支的观感对照仍记为未覆盖。
- 证据：`dist/acceptance/20261214-float-danger/`（`summary.json`、`corners.png`、`build.log`）。


### 消息正文 + 内联卡片的逐像素对齐与 Markdown 键性能（2026-12-16，本轮）

- **行内代码（R1）**：WebUI 真源 `dsh-client-ui-primitives/src/client/markdown/MarkdownText.module.css:177-188`（标准：`background --dsw-alias-markdown-inline-code`、`border 0.5px solid --dsw-alias-border-l1`、`border-radius --dsw-radius-sm`(8)、`padding 0 5px`）与 compact `:416-424`（`--dsw-radius-xs`(4)、`padding 0 3px`）。原生 `MarkdownRenderer.inlineCodeStyle` 保留圆角（sm=8 / compact xs=4）+ 底色 `desktop_markdown_inline_code`；**左右内距与 0.5vp 发丝描边记平台限制**——ArkUI `Span`/`ContainerSpan` 的 `TextBackgroundStyle` 仅 color+radius（SDK `span.d.ts` / `container_span.d.ts`），无法表达 padding/border，且不得插入空格。探测与结论见 `dist/acceptance/20261216-pixel-perf/probe-span.md`；`check-markdown-inline-code` 断言该契约记录不漂移。
- **动作卡（R2）**：`DesktopActionCardPane` 外框对齐 WebUI `Card.module.css:1` .card——`Radius.L`(16) + `0.5` 宽 `desktop_hairline_l2` + `desktop_surface_layer1`（bg-layer-1）；body 内距对齐 `.body`（12 20 20）⇒ `{top:12,left:20,right:20,bottom:20}`（page/summary/plugin 三处）。旧 `Radius.M + 1px workspace_border + workspace_panel` 不再回流。
- **回合触发卡（R2）**：`DesktopTurnTriggerRow` 外框对齐 WebUI `TurnTriggerNodeView.module.css:1-5` .root——`Radius.XL`(20) + `0.5` 宽 `desktop_hairline_l1` + `markdown_code_block_fill`（`--dsw-alias-turn-trigger-bg` 回退 `--dsw-alias-markdown-code-block`）。不再借 `workspace_panel`。
- **令牌**：未新增令牌，全部复用既有（`desktop_surface_layer1` 亮 #FFFFFF/暗 #232324、`markdown_code_block_fill` 亮 #F9FAFB/暗 #1B1B1C、`desktop_hairline_l1/l2`）；`check-design-tokens` 棘轮不增。
- **Markdown 热路径（R3）**：`MarkdownRenderer` 的 span `ForEach`（`MarkdownBlockView` / `markdownMediaText` / `inlineSpans`）旧键 `item + ':' + JSON.stringify(span)`（每帧对每 span 整对象序列化）改为模块级 `markdownSpanKey(span,item)`（「位置:类别:标志:链接:原文」廉价拼接）。原文变则键变、流式追加正确刷新，无外观变化。代码块/表格的 span 键与少量身份比较的 `JSON.stringify` 不在此列（非 span ForEach 键）。
- **门禁**：`check-markdown-inline-code`（契约注释 + 平台限制标记 + 2 变异）、新建 `check-message-card-frames`（动作卡/回合触发外框 + body 内距，7 变异 + 读盘二次自检）、`check-conversation-layout-performance`（span 键无 stringify / ≥3 处 helper + 1 变异）。主跑 + `--self-test` 全绿；`check-immersive-material` 主跑绿（其 `--self-test` rc=3 为既有基线，作用文件未改动）。证据 `dist/acceptance/20261216-pixel-perf/gates/`。
- **未覆盖**：行内代码 padding/border 为平台限制、动作卡/回合触发真机像素需会话/可渲染面，留 Verification（截图/dumpLayout），无会话则夹具+门禁补足并标「设备未覆盖」。


### 设置·通用分区卡片壳与行重算（2026-12-16，本轮）

- **卡片壳（R1）**：WebUI 真源 `dsh-client-ui-settings-general/src/client/GeneralSection.module.css:26-31` `.card{padding:0 16px;border:0.5px settings-card-stroke;border-radius:radius-xl;background:settings-card-fill}`、`:33-38 .group{gap:10px}`、`:17-23 .section{gap:28px}`；`dsh-client-ui-theme/src/styles/base.css:32-33` settings-card-fill=bg-layer-2 / settings-card-stroke=border-l4。原生 `SettingsGeneral.ets`：分区行 `ForEach(group.items)` 包进 `Column()` 壳——`padding({left:16,right:16})` + `borderWidth(DESKTOP_HAIRLINE_BORDER=0.5)` + `borderColor(desktop_hairline_l4)` + `borderRadius(Radius.XL=20)` + `backgroundColor(desktop_surface_layer2)`；分组 `Column({space:10})`=标题（壳外）+卡，分组块 `.margin({top:14,bottom:14})` ⇒ 相邻卡 28。推荐/上传单行组各自成卡并删末行底分隔。
- **行分隔（R2）**：`SettingRow.ets`（共享）行底分隔色 `sys.color.comp_divider` → `app.color.desktop_hairline_l2`（`GeneralSetting` 与 `BusySendSetting` 两处；末行 `divider=false` 归零）。模型/插件/预设等设置子页分隔色随之对齐 border-l2（仅 alpha 微调）。
- **行重算（R3）**：`SettingsGeneral.ets` 组 `ForEach` 预过滤 transcript 组后直接 `ForEach(group.items…)` 与 `divider: index < group.items.length - 1`，删除逐行 `currentGroupItems(group)` 重算与死分支；`otherGroups()` build 内只剩预过滤单次调用。
- **令牌**：未新增；`desktop_surface_layer2`/`desktop_hairline_l4`/`desktop_hairline_l2` 复用既有，`Radius.XL`=20、`DESKTOP_HAIRLINE_BORDER`=0.5。`check-design-tokens` 棘轮不增（标题 22 行高 `// token-exempt:` 附 WebUI 出处）。
- **门禁**：`check-settings-pixel-scale` 增 C 段卡片壳断言 + 单次计算断言（`ForEach(group.items…)` / `divider: index < group.items.length-1` / `expectAbsent currentGroupItems(group).length`）+ 5 变异体，自检 12/12。主跑 + `--self-test` 全绿；`check-immersive-material` 主跑绿（`--self-test` rc=3 既有基线，作用文件未改）。证据 `dist/acceptance/20261216-settings-shell/gates/`。
- **未覆盖**：本轮不构建/不部署/不跑 UI；真机像素（描边/圆角/底色/内距/分隔/末行、模型/插件子页分隔无回归）留 Verification，无设备在线如实登记；`transcriptBlock()`（工作步骤三行）本轮未纳入卡片壳，留后续刀。

### 输入区附件「上传中 / 失败」视觉（2026-12-16，本轮）

- **失败态（R1）**：WebUI 真源 `dsh-client-ui-attachment/src/client/ComposerAttachments.module.css:33-52` —— `.thumbnailFailed{border-color:state-error-primary}` + `.thumbnailFailed img{opacity:.4}` + `.failureGlyph{position:absolute;inset:0;display:grid;place-items:center;color:state-error-primary}`。原生 `DesktopAttachments.ets` 的 `DesktopAttachmentThumbnail` 非 compact 分支改为 `Button` 内 `Stack`：底层 `Picture()`，失败时按钮描边 `width=DESKTOP_HAIRLINE_BORDER`、色 `app.color.workspace_status_error`（#B33232），Picture `.opacity(this.thumbnailFailed ? 0.4 : 1)`，叠加居中 `Image($r('app.media.dsh_action_card_warning')).width(20).height(20).fillColor($r('app.color.workspace_status_error'))`（`accessibilityLevel('no')` + `hitTestBehavior(None)`，不抢点击/不重复播报）。点击仍是 `activate()`：失败时清 `thumbnailFailed`/`requested` 后重试 `load()`。
- **上传中态（R2）**：WebUI `:54-73` —— `.progressTrack{right:8px;bottom:6px;left:8px;height:2px;border-radius:1px;background:file-upload-track}` + `.progressBar{width:35%;background:brand-primary}`。原生 `pendingUpload() = picture===undefined && !draftImageSource && !thumbnailFailed` 时叠加 `Column`（撑满、`padding({left:8,right:8,bottom:6})`、`Blank()` 顶推到底）内 `Stack(height 2, radius ATTACHMENT_PROGRESS_RADIUS=1)` + `Row().width('35%').backgroundColor($r('app.color.desktop_action_fill'))`（#E60A59F7）；`hitTestBehavior(None)`。加载完成/失败即互斥移除。旧「加载中/重试」文字删除，无障碍仍由 `accessibilityText(thumbnailAccessibilityLabel())`（加载中 / 重试 / 打开）承担。
- **令牌**：错误色 `workspace_status_error`、品牌条 `desktop_action_fill`、失败字形 `dsh_action_card_warning.svg` 均既有。轨道色 WebUI `--dsw-specific-file-upload-track` = `rgba(0,0,0,0.08)`(#14000000)，原生无同名令牌（`desktop_plugin_nav_fill` 值同但语义错），按 plan 取既有中性 `desktop_hairline_l2`(#1A000000) 并在此记录。圆角 1 无理圆角令牌，落模块常量 `ATTACHMENT_PROGRESS_RADIUS`（`check-design-tokens` 棘轮不增）。`compact`(24×24) 分支、打开/右键菜单/键盘/焦点零改动；未碰 `ImmersiveMaterialKit` / `dialogMaterial()`（缩略图为平坦面）。
- **门禁**：`check-composer-attachments` 新增 `thumbnail` 切片与 `contractThumbnail`（描边 `workspace_status_error` / `0.4` / 失败字形 media / `accessibilityLevel('no')` / 字形受 `thumbnailFailed` 守卫 / 无文字标签）与 `contractPending`（`height(2)` / `padding 8-8-6` / `35%` / `desktop_action_fill` / `ATTACHMENT_PROGRESS_RADIUS=1` / 仅 `pendingUpload()` 挂载 / 加载完成移除）两组断言，各配变异体（6 + 7）。主跑 + `--self-test` 全绿；`check-immersive-material` 主跑（judgeRevert）rc=0，`--self-test` rc=3 为既有基线（作用文件本轮零改动）。
- **未覆盖**：失败/上传中真机不易稳定触发（需读取失败或上传在飞），真机仅基础已加载缩略图可取证，其余以夹具 + 门禁补足并标注「设备未覆盖」。本轮不构建/不部署，留 Verification。

### 设置工作步骤卡 / 正文与附件 / 插件面 / 热路径（2026-12-16 续八十八，DevEco Code + Doubao CLI 并发）

- **编排与基线**：`codex/arkts-ui`，HEAD `e6b3ae27`。四路 CLI 子代理并发、文件集互斥：DevEco Code 负责设置与插件面，豆包 CLI 的 DeepSeek V4.1 Flash 负责正文/附件与工作台/会话热路径；lead 只做门禁、编译、构建与验收。所有代理均未运行构建、设备命令或 git 写操作。
- **设置**：`SettingsGeneral` 的 `transcriptBlock()` 补上 WebUI `.card` 壳（0 16 内距 / 0.5 l4 / radius-xl / layer2 / 组距 28），分组键由逐帧 `JSON.stringify(group)` 改为 `title`，并消除 transcript 行的重复 `currentGroupItems()` 重算；`DesktopTranscriptPreferences` 行取 8 gap、14/22 标题、12/18 说明、末行无分隔、选择器 radius-md 与 bg-module-platform；模型页提供方卡和预设卡的 fill/stroke/hover 按各自 WebUI CSS 收口。
- **正文与附件**：回合触发卡按亮/暗主题取不同底色与 hover，header 补 tertiary→secondary；工具组头改为下箭头 + 展开 180°、底线 l2、hover 文字；Diff 卡去多余描边并按 6/0/20 内距；动作卡标题/正文/状态字号行高、footer 与插件头尾对齐；Markdown 代码围栏内距 6/22/20、hr 0.5 l2、h4–h6 后列表间距；附件消息帧底色改 interactive-bg-hover、描边取 border-l2-darkmode-thin、上传进度条前景取 brand-primary。
- **插件面**：兼容性提示、安装确认、市场详情的提示条统一为 WebUI `.notice` 的 warn 卡片；安装/更新/卸载/市场确认弹层宽度按 560/480/380/460 分档、圆角 28；插件页左右内距按 `clamp(24,4vw,48)`（<768 取 20）；插件卡 hover 改用 `desktop_surface_hover` 并受指针门控；版本摘要图标改圆形 + 语义色；bundle 开关、失败条目、市场指纹与版本按钮做索引/缓存，避免 build 内 O(N²) 扫描与全量归一化。
- **热路径**：`DesktopConversationPane` 用预建 Map 取代 `transcriptDisclosure` 的逐行 find，并以 `sessionSummaries` 引用缓存 id 索引；`DesktopWorkspace` 为 `sessionRowReveal` 增加同输入复用、`sidebarSectionKey` 去 `JSON.stringify`、`visibleGroups` 走引用索引。均为行为等价优化。
- **门禁（真实 rc）**：主跑与 `--self-test` 均 0：`check-webui-slot-contract`、`check-native-plugin-surface`、`check-settings-pixel-scale`（自检 30）、`check-plugin-surface-visuals`（新，12 变异）、`check-transcript-pixels`（新，14 变异）、`check-composer-attachments`、`check-message-card-frames`、`check-markdown-inline-code`、`check-user-message-pixels`、`check-conversation-layout-performance`、`check-pending-hairline`、`check-design-tokens`、`check-color-refs`、`check-radius-scale`、`check-hover-policy`、`check-web-glass-skin`、`check-native-surface-tokens`、`check-settings-domain-slots`、`check-settings-snapshot-order`、`check-pixel-state-parity`、`check-tools-syntax`、`check-dual-shell-parity`、`check-bridge-methodlist`。`check-immersive-material` 主跑 0，`--self-test` rc=3 为既有基线（示例源码 6 处问题），未放宽。`check-settings-write-path` 需 `--stage` 且只对打包核心树生效，本轮未运行。
- **编译/构建**：`devecocli check arkts` 对 15 个改动 `.ets` 无新增错误；唯一输出为既有的 `$r('app.string.app_name')` 单文件误报（资源在 AppScope，既有记录）。`node tools/qa-identity/apply.mjs` → `devecocli build --product default --build-mode debug` rc=0（`BUILD SUCCESSFUL in 51 s`），`entry-default-signed.hap` 95,653,573 B / `hostruntime-default-signed.hsp` 459,465,624 B，`pack.info` 实读 QA bundle `com.dshm.dshmstartupqa`、1.1.9/1010040；随后 `restore.mjs` rc=0，工作树身份干净。
- **真机（未完成）**：平板 `7ZU0226403000317` 离线（重启 hdc 后仍只显示手机 `5MT0226513028176`），手机侧现有 QA 包是 `phone` 模块 1.1.8，不能承载本轮 entry 桌面面；没有安装/覆盖手机。真实设备上的设置卡、正文/附件、插件面与滚动/流式性能均未验证，不写成通过。任务书要求真机验收，待平板恢复在线后补。
- **未收口**：缺 `state-error-primary`（亮 `#EC1313` / 暗 `#F25A5A`）与 `file-upload-track`（两档 `#14000000`）等价令牌；缺「会话偏好」组标题字符串；`ui-chat` 整组被 `usesTranscriptRows` 跳过，使同组的 `linkOpening` / `performanceUsage` 没有渲染路径（需真机确认宿主投影后再定行级 variant）；右坞 chip 字号/最大宽/关闭靶/页签条 hairline/浮动面板圆角/分栏 4 · 0.12/`TabRecord.title`/`bundle.config` 覆盖层壳仍在 `DesktopWorkspace.ets`；ActionCard 折叠算法、Page 卡内部结构、ProcessPane 组头文案与 WebUI 仍有结构差。新增门禁尚未登记进 `.github/workflows/gates.yml`。
- **证据**：`dist/acceptance/20261216-settings-transcript/`、`20261216-transcript-pixels/`、`20261216-plugin-dock/`、`20261216-workspace-perf/` 及 lead 汇总 `20261216-agent-round/`（含 gate 原始日志、构建日志与 QA 身份记录）。

### 2026-12-16 第 2 轮（续八十九）：设置全组 / 右坞工作区 / 工具面板 / 插件细节 / 对话框 / 门禁

- **基线**：`codex/arkts-ui` @ `8c7c0c32`。用户要求本轮 DevEco Code 的既有任务结束后不再派 DevEco Code，全部转给豆包 CLI 的 DeepSeek V4.1 Flash 并尽量并发；本轮共 29 路 CLI 子任务（2 路 DevEco Code + 27 路豆包），文件集互斥，子代理不构建/不跑设备/不写 git。仅由 lead 做门禁、编译、构建与设备验收。
- **设置**：修复 `ui-chat` 组整组被跳过导致 `linkOpening` / `performanceUsage` 无渲染路径；补「会话偏好」「交互与快捷键」组标题并归组，通用页组标题改 `label-primary`；`SettingRow` 增加 `PreferenceRow` 行级变体；模型/预设/提供方子页继续对齐卡壳、字段、错误色、移除确认等。
- **右坞与工作区**：PLUGIN 页签按 `TabRecord.title` 回退；chip 外宽 190 / 高 28、关闭靶 20×20、页签条内距 10/6/10、去底边、24px 渐隐、标题渐隐；浮板最小尺寸 220×140、分栏份额 0.12–0.88；修复 `.tabQuiet` GUIDE 页签激活底；工作区行 hover 改 `desktop_surface_hover`、文件夹激活图标改 business、8 处对话框窄屏宽度 `-32`→`-48`；`bundle.config` 覆盖层补包名行。
- **正文与工具**：工具组头按 `ChatGroupSeat` 改为活动图标↔上/下箭头、去固定底线/高度、展开底内距、成员 4vp；`DesktopToolLog` 派生 `closed`；ActionCard 折叠算法改 WebUI 260 宽预算（宽字 2、按字素、`…`），Page 卡/插件推荐卡内部结构补齐；`DesktopConversationPane` 再加 `isTranscriptResponseRow` 延迟缓存、reasoning 扫描 cache、`presetBlankIds`。
- **其它面板**：通用对话框按钮统一 `Button md`（36/r12/14-22/0-14，primary/outline/ghost，错误色迁 `desktop_state_error_primary`）；交付物 >620 两列网格 + hover 提示切换与 ChangedFiles 卡壳；评审页头部 38/工具钮 28；文件面板搜索框/导航卡/行 hover/命中色；浏览器工具栏/地址栏令牌；QueueDock 顶圆角 16/分隔 1px/预览经新 dimmed 令牌；FeedbackToast 改深底白字 r16/padding 12-16/maxWidth 640；菜单分隔线/标题 padding/危险色与两枚 danger SVG 重烘；DirectoryOpenButton compact 态；输入卡非材质回退底改 `desktop_surface_layer2`。
- **令牌**：新增 `desktop_state_error_primary`、`desktop_file_upload_track`、`desktop_surface_label_caption`、`desktop_state_business_primary`、`desktop_surface_label_primary_dimmed`、`desktop_surface_label_primary_foreground`（base/dark 双档）；`desktop_surface_label_primary_dimmed` 为规范名，QueueDock 与其门禁已统一。`desktop_surface_tokens.json` 新增键同步登记进 `check-native-surface-tokens.mjs` 真源表。
- **门禁与工作流**：`gates.yml` 登记 55+ 个纯源码新门禁并去重；新增 `check-gate-inventory.mjs`（8 变异）并修正清单；修 `check-link-opening-locale.mjs` 锚点漂移（30 变异）；去 `check-action-card-structure.mjs` BOM；修 `check-hover-policy` 的文件树系统高亮叠层与 `check-native-surface-tokens` 的 2 个新令牌/第 ⑲ 变异锚点；修 `check-settings-pixel-scale` 预设卡错误色期望与 `check-settings-chat-group` 标题色。lead 最终主跑+自检全绿的关键门禁：`check-hover-policy`、`check-native-surface-tokens`（68/68）、`check-gate-inventory`（8/8）、`check-color-refs`、`check-tools-syntax`、`check-design-tokens`、`check-settings-pixel-scale`（31/31）、`check-settings-chat-group`（30/30）、`check-settings-titles`（7/7）、`check-native-plugin-surface`、`check-webui-slot-contract`、`check-directory-open-button`（35/35），以及本轮新建/修改的其它门禁全部主跑+自检 rc=0。
- **编译/构建**：`devecocli check arkts` 对 50 个改动 `.ets` 退出 0，唯一输出仍是既有 `app_name` 单文件误报（资源在 AppScope）。`qa-identity/apply` → `devecocli build --product default --build-mode debug` rc=0（`BUILD SUCCESSFUL in 45 s 596 ms`）；`entry-default-signed.hap` 95,928,920 B、`hostruntime-default-signed.hsp` 459,465,624 B（21:50），`pack.info` 实读 QA `com.dshm.dshmstartupqa` / 1.1.9 / 1010040；随后 restore rc=0。
- **真机（仍未完成）**：平板 `7ZU0226403000317` 仍离线（hdc 重启、`tconn` 后仍只手机 `5MT0226513028176` 在线）；手机现有 QA 包是 `phone` 模块 1.1.8，且 entry/phone 同用 `EntryAbility`，不能把 entry 默认包覆盖到手机代验。本轮所有视觉/交互/性能真机读数均未取得，不写成通过。
- **已知既有门禁失败（非本轮引入）**：`check-immersive-material --self-test` rc=3（基线 6 处示例问题）；`check-theme-locale-copy --self-test` rc=1（`DesktopThemeSettings.ets` 本轮未改）；`check-plugin-page-parity` 因核心实验性插件集合漂移判红；`check-local-model-removed` / `check-model-provider-models-row` / `check-dead-code` 为既有锚点/基线失败；`check-settings-write-path` 需 `--stage` 未跑。H 审计其它第二版残差见下。
- **仍未闭环（下一轮优先）**：①真机验证（平板恢复后 HSP→HAP 覆盖、设置/正文/插件/交付物/文件/浏览器/队列/Toast/对话框逐项截图与长会话性能）；②文件树 `other`（不可打开）行的 `label-tertiary` 需要 `appstate`/文件模型补 flag；③设置交互卡内 `DesktopShortcutSettingsRow` 末行底边、`performanceUsage` 仍为无标题单行卡（显示分组结构）；④右坞分栏上限 4 需嵌套 split 树、浮板玻璃标题 16px 渐隐；⑤进程组头缺 `message.stepProcess.*` 等字符串、shimmer/focus-visible/live detail 归一化；⑥ActionCard Page info 三段加粗（需拆字符串）、插件骨架/边框与 provider 共享控件 `DesktopProviderSecret` 外壳；⑦浏览器错误提示底色 10%→8% 新 token；⑧插件页 gate 漂移与 K 清单中仍挂起的排除项（settings-pixel-scale/settings-chat-group/immersive self 等需在后续稳定后登记）。
- **证据**：`dist/acceptance/20261216-r2-*/` 各子任务报告（含 `action-card`、`settings-chat`、`state-tokens`、`workspace-dock`、`plugin-wizard`、`process-group`、`control-tokens`、`settings-subpages`、`ui-audit`、`conversation-perf`、`dock2`、`gates`、`settings-interaction`、`ui-tokens`、`dialog-buttons`、`artifacts`、`changes-pane`、`files-pane`、`queue-toast`、`browser-pane`、`menu-list`、`conversation-tokens`、`workspace-tokens`、`integration-cleanup`、`settings-titles`、`directory-open-button`、`workspace-residual2`、`danger-icons`、`final-cleanup`）与 lead 汇总 `20261216-r2-agent-round/`（gate 原始日志、`build-default.log`、`qa-*.log`、`changed-ets.txt`）。

### 2026-12-16 第 3 轮（续九十）：设置显示分组 / 文件 other / ProcessPane 本地化 / 插件头 / Provider / 浏览器错误底 / 无障碍审计

- **基线**：`codex/arkts-ui` @ `5152c2f9`。按用户「不再派 DevEco Code」口径，本轮 **15 路全部为豆包 CLI DeepSeek V4.1 Flash**（任务书 `dist/acceptance/agent-tasks-r3/`），仍只由 lead 做门禁、编译、构建与设备验收。
- **设置**：`SettingsGeneral` 把工作步骤三行、`Show coding view`、`performanceUsage` 合并为显示分组的一张「会话偏好」卡、标题只出现一次；`DesktopShortcutSettingsRow` 支持 `divider` 且交互卡末行不再多一条线，行分隔统一 `desktop_hairline_l2`；组标题保持 13/22/500 primary。相关两个设置门禁已同步登记进工作流。
- **文件树**：`appstate` 的 `FileNode` 增加可选 `openable`，`entryOpenableOf(type)` 只让 file/directory 可打开；`DesktopFileNavigator` / `DesktopFileSearchResults` / `DesktopFilesPane` 和旧右栏 `FileTreePane.ets` 都已消费该标志；`other`/未知类型 `font_tertiary` 且不可打开、不可聚焦、键盘跳过，隐藏/普通行与目录行为保留。
- **ProcessPane**：新增 48 个 `desktop_process_*` 资源（base/en_US），替换历史硬编码为 WebUI `message.stepProcess.*` 的本地化语义；关闭组按 top-3 类别归并、运行组取最新活动/ thinkingTitle，补齐 `liveToolDetail` 160 字素归一、focus-visible 切箭头、组体 400 max-height/滚动、shimmer；数据缺口（preparing/textPrefix/context 等）已记录，不伪造。
- **ActionCard**：Page info 不改资源键，按现有 `desktop_action_info_body` 的换行拆三段并对第 2 段加 500 字重；插件 details 补 focus-visible 2px business 内环；`LocationMenu` 保留 264 宽并加视口 `maxWidth`；折叠/外框既有断言不回退。
- **插件头与 Provider**：安装向导 `WizardHead`/`WizardHero`/`WizardFoot`、维护弹层标准 Modal 头部关闭钮、详情页 48 图标与版本 Tag 已对齐；`DesktopProviderSecret` 输入壳 32/r12/l4/layer1/focus 全面对齐，DeepSeek provider 高级区顺序/折叠、模型目录折叠、PiAi 输入与行头错误色收口（`fieldHeight` 过期参数已清）。
- **令牌**：新增 `desktop_state_error_secondary`（亮暗 #F25A5A）与 `desktop_state_error_background`（亮 #14EC1313 / 暗 #14F25A5A）；任务 9 把 38 处确认的 error-primary 迁移到 `desktop_state_error_primary`、6 处改引既有 label 语义，`desktop_code_caption_ink` 在源码中清零；刻意保留 7 处（含 state-error-secondary、原生自绘补行、会话未读失败点），后两者已由任务 11/12 继续迁移（会话未读完成态仍缺 `desktop_state_success_primary` 令牌）。
- **门禁/工作流**：新登记 `check-file-other-rows`（33 变异）、`check-filetree-openable`（17）、`check-plugin-headers`、`check-process-strings`（39）、`check-semantic-colors-remaining`（64）；`check-settings-pixel-scale`/`check-settings-chat-group` 正式登记并移出排除；`check-gate-inventory`、`check-semantic-colors-remaining` 的旧断言已同步当前实现。**lead 最终复跑**：本轮新建/修改及关联契约门禁主跑+自检全部 rc=0；仅既有 `check-immersive-material --self-test` rc=3（基线 6 处示例）例外。既有 `check-theme-locale-copy --self-test`、`check-plugin-page-parity`、`check-local-model-removed`、`check-model-provider-models-row`、`check-dead-code` 等基线漂移仍未处理。
- **编译/构建**：`devecocli check arkts` 对 45 个改动 `.ets` 退出 0（唯一输出仍是既有 `DesktopWorkspace.ets` `app.string.app_name` 单文件误报）；因 `appstate` 共享模型改动，同时构建两端：`devecocli build --product default` rc=0（56.29 s）、`--product phone` rc=0（29.28 s）；`entry-default-signed.hap` 96,064,418 B / `hostruntime-default-signed.hsp` 459,465,623 B / phone signed app 468,301,328 B（22:31），两包 `pack.info` 均为 QA `com.dshm.dshmstartupqa` / 1.1.9 / 1010040；构建后 restore 干净。
- **真机（仍未完成）**：平板 `7ZU0226403000317` 仍离线，只有手机 `5MT0226513028176` 在线；手机现有 QA 是 phone 模块 1.1.8，且 entry/phone 同用 `EntryAbility`，不能代验本轮 entry 桌面面。连续三轮无真机读数，所有视觉/交互/性能真机验证仍未完成，不写成通过。
- **无障碍/响应式只读审计**（`dist/acceptance/20261216-r3-a11y-audit/report.md`）新增 top 残差：全局 focus ring 仍为 ArkUI 默认、Toast/Queue/通知缺 live-region、文件预览文本字号不随三档、5 处对话框关闭钮圆形/无 hover、6 个面板缺视口宽度收敛、Hero workspace picker 度量、Composer 预设选择器、浏览器工具栏 hover/禁用、Modal 缺 DIALOG 角色与标题、语言选择器/预设页脚缺键盘可达。
- **下一轮优先**：①真机验收（平板恢复后）；②原生 focus ring / Modal 语义 / live-region / 键盘可达与文件预览字号；③`desktop_state_success_primary`（#22C55E）与剩余旧色（PiAiProviderSheet fieldError/notice、rowTag 等）；④插件头精确文案键与可选 SVG 状态图标；⑤右坞分栏上限 4 的嵌套 split 模型、浮板玻璃标题 16px 渐隐；⑥`check-immersive-material` 与旧门禁基线、`check-settings-write-path` 的后续稳定化。
- **证据**：`dist/acceptance/20261216-r3-*/` 全部子任务报告 + lead 汇总 `20261216-r3-agent-round/`（`gates-final/`、`build-default.log`、`build-phone.log`、`qa-*.log`、`changed-ets.txt`）。

### 2026-12-16 第 4 轮（续九十一）：a11y 审计实现、焦点环首批接入与首次平板真机验收

- **基线**：`codex/arkts-ui` @ `5a83f38c`。用户「不再派 DevEco Code、全给豆包并尽量并发」口径继续；本轮 12 路 + 1 路修复续跑全部为豆包 CLI DeepSeek V4.1 Flash（峰值 10 并发）。任务书 `dist/acceptance/agent-tasks-r4/`。
- **a11y / 键盘**：新增 `DesktopFocus.ets`（2px `desktop_state_business_primary` 内缩环、`focusOnTouch(false)`），首批接入 `DesktopDialogButton`、设置导航、评审头部工具钮与 `DesktopMenuList`；5 个通用对话框关闭钮由圆形改为 28×28 Normal + hover，并补 DIALOG 角色与标题；维护/更新弹层补 DIALOG/ALERT_DIALOG。`SettingsPane`/`MenuList` 的聚焦环已在真机看到。
- **动态反馈与状态**：Toast 用 `AccessibilityKit` 的 `announceForAccessibility`（assertive），Queue/账号通知用 `announceForAccessibilityNotInterrupt`（polite）——当前 API 23 编译面没有 `accessibilityLiveRegion` 枚举，采用可编译的官方动态播报 API；Queue 动作补 hover/禁用透明度。Artifacts 展开/收起、PiAi 字段错误色、provider 行头 border-l3 与文案色已收口。
- **面板 / 输入**：文件预览 `typography` 从 Workspace 贯通到 Markdown、纯文本与分隔表格；文件搜索工具钮补 hover/选中态；快捷键面板宽度 `-48`；WorkspacePicker 度量/hover、Composer AgentPresetPicker、语言选择器外观、预设/文件搜索裸 Text 动作改可聚焦 Button；浏览器工具栏 hover/禁用；5 个弹层/面板视口宽度按 `min(fixed, viewport-48)` 收敛。
- **令牌/资源**：新增 `desktop_state_success_primary`（亮暗 #22C55E），会话未读完成态迁入，失败态保持 error-primary；本轮仅 entry 内改动，无共享模块改动。插件安装/维护新增 5 个精确文案键（编辑 / 取消安装并返回编辑 / 完成 / 正在更新 / 更新 {name}）。
- **门禁**：11 个新门禁登记进工作流（`check-agent-preset-picker`、`check-browser-tool-states`、`check-dialog-chrome`、`check-files-preview-typography`、`check-focus-ring`、`check-language-presets-a11y`、`check-live-regions`、`check-modal-viewport-widths`、`check-piapi-artifacts-a11y`、`check-plugin-header-copy`、`check-workspace-picker`）；`check-semantic-colors-remaining` 已同步成功/失败双分支，`check-focus-ring` 新增 `ColorMetrics.resourceColor` 断言。lead 最终复跑 64 项主跑+自检，除既有 `check-immersive-material --self-test` rc=3 外均 rc=0；`check-gate-inventory` 0/0、`check-tools-syntax` 0。
- **构建**：首次构建因 `DesktopFocus.ets` 直接把 `Resource` 传给 `FocusBoxStyle.strokeColor`（需 `ColorMetrics`）失败；改为 `ColorMetrics.resourceColor(...)` 后 `devecocli build --product default --build-mode debug` rc=0（`BUILD SUCCESSFUL in 27 s 675 ms`），`entry-default-signed.hap` 96,124,470 B、`hostruntime-default-signed.hsp` 459,465,624 B（22:57），`pack.info` 实读 QA 1.1.9/1010040。构建期间 apply 了两次导致 `qa-identity` 备份被 QA 覆盖；收尾时手工恢复 tracked 三件、把本机 build-profile 三个 product 的 `bundleName` 改回 `com.dshm.dshclient`（签名块本地仍属 QA 物料，见 `docs/PITFALLS.md`），tracked 身份已干净。
- **真机验收（首次取得，本轮）**：平板 `7ZU0226403000317` 在线（HUAWEI MatePad Edge / QXS-W20 / tablet / API 26）。用 `tools/update-device.mjs --skip-build --hap … --hsp …` 仅覆盖安装，rc=0，home 指纹 19→19 / 3440，未卸载/清数据。真机确认：应用启动并显示现有会话；设置通用页把 `性能与用量` 放进 `会话偏好` 单卡、交互与快捷键分组正确；设置侧栏 Tab 后显示 2px 蓝色内缩焦点环；重命名对话框关闭钮为非圆形 28×28，布局根为 `Dialog`；插件页/内置网页搜索配置页、文件面板与 HTML 预览、新会话 Hero 的 Agent 预设菜单可打开。证据 `dist/acceptance/20261216-r4-device/`（`verification.md`、截图、layout json、安装日志）。
- **真机新发现与未覆盖**：重命名对话框输入焦点态连续两次 Escape 仍不关闭（设置弹层 Escape 可关），列为下一轮对话框键盘关闭缺口；未覆盖 hover（无物理鼠标）、读屏/live region 实际播报、窄视口、纯文本/Markdown 文件预览字号、插件安装/更新/市场精确文案、其余 4 个对话框、亮色与性能读数。`docs/PITFALLS.md` 已记 `focusBox` 类型与 Escape 两条。
- **下一轮优先**：①自定义对话框 Escape/键盘关闭与关闭后焦点归还；②下一批焦点环/读屏/Hover 真机验收；③右坞分栏上限 4、浮板标题渐隐、Composer/工作区 picker 触发态及 plugin manager 深层；④既有 `check-immersive-material` 自检与 theme-locale/plugin-page-parity/local-model-removed/model-provider-models-row/dead-code 等旧门禁漂移；⑤保持真实设备验收记录随每轮更新。

### 2026-12-17 凌晨 第 5 轮（续九十二，跨 12-16/12-17）：warning 令牌、插件全名单、焦点环与视觉/设置行/性能收口，第二次真机

- **基线**：`codex/arkts-ui` @ `7e4935cf`。用户口径仍为「不再派 DevEco Code、全部豆包 CLI DeepSeek V4.1 Flash、尽量并发」；本轮 23 路任务全部豆包（峰值 10 并发），任务书 `dist/acceptance/agent-tasks-r5/`。
- **插件对齐**：`DesktopPluginListModel` 的 `EXPERIMENTAL_BUNDLES` 19 项、`HIDDEN_BUNDLES` 11 项、`EXTENSION_BUNDLES` 4 项、`MORE_BUNDLES` 12 项均与随包上游逐名同序同步；上游 `DESKTOP_ONLY_BUNDLES` 不另建模（原生仅桌面）。`check-plugin-page-parity` 已通过；真机插件页已出现 `语音朗读` 等新的实验性标签。
- **warning 语义色**：新增 `desktop_state_warn_primary`（#F59E0B）与 `desktop_state_warn_label`（#DD8629）；迁移 50 个 `.ets` 的警告色用法（文本用 label、图标/圆点/边框用 primary，另按 WebUI 将部分点迁回 error-primary/secondary/tertiary），新建 `check-warn-tokens` 并同步 `check-ui-semantic-tokens`。剩余项（`DesktopJobOutputText` warn-secondary、若干保留点）见任务报告。
- **键盘/焦点环**：新增 `DesktopDialogKeyboard`，7 个自定义对话框（5 通用 + 插件安装/维护）补 Escape/输入法前后处理，保留忙碌守卫与单次关闭；`DesktopFocus` 2px 环第二批接入右坞页签/操作、Files 工具/树行、Browser 工具/恢复钮、Queue 动作、Plugins 36 处按钮；`Visibility.Hidden` 的 Go 钮按 shown/usable 排除 Tab。真机重命名对话框输入焦点态**单次 Escape 关闭**，第 4 轮缺口已验证修复。
- **视觉/设置**：按第 5 轮视觉审计收口主题外观三卡（默认/选中底/描边、12 padding、组底线）、字号步进器/单位/底线、权限行与风险确认弹窗（警告图标、72/136 按钮、圆角 28）、预设 Tag 药丸与引导 SegmentedTabs/neutral Tag/26 行高、4 个对话框圆角 28、Onboarding/Schedule 删除清理/Quota、6 处关闭钮、Toast 状态色/入场/宽度、终端引导 56、单文件变更卡 l1；新增 `appearance_selected_fill`、`appearance_selected_border`、`appearance_stepper_chip` 与权限警告图标。设置行审计收口：PreferenceRow 不再带 fields 专属装饰，busyEnter/上传/快捷键/语言/主题/字号/权限行度量同步；`SettingsPresets`/`DesktopPresetGuide`/`DesktopThemeSettings` 已更新。
- **性能**：MarkdownRenderer 的 selection 清除短路、块事实/分类/键 WeakMap 缓存与空状态守卫；ProcessPane 行组件化 hover、`steps` Set 缓存与派生缓存；ConversationPane 鼠标/触屏同值写入短路与 key 拼接；PluginsPane runtime/市场 Map 索引与同值 hover；FilesPane fileTarget/rowKey WeakMap 与 idle context menu；对应 6 个性能门禁全部带自检。
- **右坞结论（改文档口径）**：dockkit 引擎支持 4 栏，但随包 `dsh-client-ui-sidebar-right` 在 5 处 + 持久化校验里限死单行最多 2 栏；原生 2 栏本已与 WebUI 一致，**不再作为 4 栏缺口**。右坞份额下限按嵌入层 0.2 对齐（0.2–0.8，原 0.12–0.88），见 `check-workspace-dock`；`docs/PITFALLS.md` 已记录。
- **门禁/构建**：本轮新建 12 个门禁并登记（`check-dialog-escape`、`check-dialog-visuals-2`、`check-files-pane-performance`、`check-focus-ring-2`、`check-markdown-stream-performance`、`check-plugins-pane-performance`、`check-preset-visuals-2`、`check-process-conversation-performance`、`check-settings-row-metrics`、`check-theme-permission-visuals`、`check-toast-visuals`、`check-warn-tokens`）；另登记 `check-theme-locale-copy` 并移出排除，修 plugin-surface 的 `desktop_state_warn_primary` 断言、file-other-row 的 focusBox 匹配；`check-gate-inventory` 通过。lead 最终 78 项主跑+自检**全部 rc=0**；`check-dead-code` 仍为既有未收口项（约 78 项）。构建：`default` `BUILD SUCCESSFUL in 53 s 217 ms`、`phone` `17 s 811 ms`；HAP 96,282,674 B / HSP 459,465,623 B / phone signed app 468,301,396 B（00:06），QA 1.1.9/1010040，身份 apply 一次/restore 一次，tracked 身份干净。
- **第二次真机验收（2026-12-17 00:0x）**：设备 `7ZU0226403000317`（MatePad Edge，API 26）；`tools/update-device.mjs --skip-build` 覆盖安装 rc=0，home 指纹 19→19/3440。确认：重命名对话框输入焦点态单次 Escape 关闭；设置通用页外观卡/字号/权限选择器视觉；权限下拉仅打开后关闭（未改设置）；插件页显示 `语音朗读`、`连接器` 等实验性标签。证据 `dist/acceptance/20261216-r5-device/verification.md`。
- **未在本轮真机覆盖**：`完全权限` 风险确认弹窗、预设 Tag/引导、Dialog/Onboarding/Schedule/Quota/Toast 的逐项截图，性能帧/耗时，hover（无物理鼠标）、读屏/live-region 实际播报、窄视口、文本/Markdown 预览字号、插件安装/更新文案、亮色主题；phone 仅编译通过、无手机在线。
- **下一轮优先**：①继续真机补验上述覆盖项；②`Radius.XS` 6→4 的系统性收敛（约 40 处，按文件分批）；③焦点环第三批与 Settings row 剩余审计项（update-channel/version、host-projected 行、locale 只读说明等）；④性能审计剩余项（SettingsGeneral 重复扫描、Workspace 侧栏 hover、会话 key、ProcessPane shimmer ~21Hz、QueueDock key 等）；⑤与 `check-dead-code` 既有 78 项、`check-settings-write-path --stage` 的后续；⑥Visual parity follow-up audit 与 phone 真机验收。
- **证据**：`dist/acceptance/20261216-r5-*/`、`20261216-r5-agent-round/`（`gates-initial/`、`gates-final/`、build/qa 日志）、`20261216-r5-device/`。

### 2026-12-17 凌晨 第 6 轮（续九十三）：Radius 4、焦点环三/四批、插件深水区、视觉 follow-up 与流式性能

- **基线**：`codex/arkts-ui` @ `f8f41d04`。用户口径仍为「不再派 DevEco Code、全部豆包 CLI DeepSeek V4.1 Flash、开并发」；本轮 23 路任务全部豆包（实现 16 + 只读审计 6 + 最终清理 1，峰值 9 并发），任务书 `dist/acceptance/agent-tasks-r6/`。
- **圆角**：平台 `Radius.XS` 6→4 对齐 WebUI `--dsw-radius-xs`；逐 41 处核对后 25 处继续 radius-xs，15 处改按语义迁到 `Radius.PILL/S/M` 或显式 6/7px 例外（Connector 徽标、PluginSettings Tag、Cordis 动作钮、缩放/复制/搜索/推荐/Workflow/Timeline 行等）；新增 `check-radius-xs` 钉 token 与逐文件用途；R6-19 新增的插件页 info 钮由清理任务按 WebUI ghost-sm 改 `Radius.S`。
- **焦点/无障碍**：焦点环第三批（主题/字号/权限/预设/引导/查看器/Quota/Schedule/Onboarding/WorkspacePicker/AgentPresetPicker，29+ 新控件）与第四批（模型/Todo/账号/云同步/Timeline/交付物/附件/回复/Goal/PlanMode）落地；`SettingsModels` 8 处点击行与 `PiAiProviderSheet` 协议选择行改键盘/读屏可达；`DesktopConversationPane` 隐藏占位排除 Tab、主交互焦点环、输入区 notice/error 动态播报、TeamDisableDialog `ALERT_DIALOG`+Escape；Timeline 页签 roving/方向键与详情焦点归还；B 端密钥/Provider/语音设置审计项留下轮。焦点环新增 `check-focus-ring-3/4`、`check-provider-a11y`、`check-conversation-a11y`。
- **对话框**：`DesktopDialogKeyboard` 扩到权限风险/预设引导/Quota/Schedule/Onboarding（任务 10）；非插件弹层 Timeline 删除/传输、CloudSyncRestore、Connector、MarketInstallConfirm、ShortcutDialog（任务 17）；`TerminalLinkDialog` 在 `DesktopTerminalPane` 内补齐（任务 22，保留任务 15 行脏检查）；新门禁 `check-dialog-escape-2/3/4`。
- **插件深水区**：安装弹层安全披露/说明/输入区/安装引导与安装源浮层/阶段标题与按钮；市场详情 fact/`repository.directory`/版本 Tag/日期/EntryAction；管理页维护弹层步骤与结果、详情版本区、版本列表、市场卡片/事实行、页面头部 info/刷新/安装任务、索引源弹层；base+en_US 新增 53+ 文案键。`check-plugin-install-market-deep`、`check-plugin-page-deep` 通过；`check-plugin-headers` 等同步。仍缺：版本扫描模型无 `tags/publishedAt/incompatible/registryName` 字段、info/success 10% tint 令牌、Tooltip 以 bindPopup 近似。
- **视觉 follow-up**：PlanReview 警示带/排版、Question/PlanReview/Approval 卡片 `desktop_surface_layer2`、Approval warning Tag、GoalBar、ReplyActions、PlanModeChip 实底与 business 墨、Changes diff 亮暗 token/gutter/3px marker/hunk 标题、FeedbackDialog 节奏与输入框聚焦、Browser 空态/恢复、DeepSeek KeyDialog、Provider 移除、PiAi 发现。新门禁 `check-visual-followup-a/b`、`check-native-surface-tokens`/`check-warn-tokens`/`check-ui-semantic-tokens` 同步。
- **深色/颜色**：`check-dark-media-colors` 后 21 组 SVG + 2 只鲸鱼 WebP 按 WebUI token 重新取色/补 3 个 dark SVG；ModelEditor 拖放线、WorkbookPreview warn-label、VoiceInput ghost 按钮、`desktop_chat_running_shimmer` 令牌补齐（R2 扫光动画暂未做，仅补令牌）；`check-dark-leftovers` 通过。
- **性能**：SettingsGeneral `syncCuratedGroups` 缓存、Workspace 侧栏/session 行缓存与 hover 同值短路、ProcessPane `groupShimmer` 复用、QueueDock 稳定键去 JSON；流式 Markdown 不再每 chunk 释放公式/图片几何、MarkdownStream tail 复用、ActionCard 增量过滤、ConversationPane 同值/Map/行键缓存、FocusBox 对象复用、ReasoningHeader shimmer 缓存、TerminalPane 行字段比较、Workspace resize 同值守卫。新增 `check-remaining-performance`、`check-streaming-performance-2`。整份快照拆分、tail-follow 节流、transcript 全量增量投影/LazyForEach 等仍留下轮。
- **设置宿主审计结论**：`desktop-update-channel`/5 连击在本 fork 不存在（三个壳只注入 `{protocolVersion:1}`）；语言行只读/重置与版本双行是 fork 有台账的扩展，保留；`new-file-preview` 原生无 ArkUI 渲染体，不应加空开关；`deepseek-chat-import` 属真实功能缺口而非设置行缺失。结论见 `dist/acceptance/20261217-r6-settings-host-audit/report.md`。
- **门禁/清理**：16 条新门禁已登记进 `.github/workflows/gates.yml`（393 步 / 310 个 check-*.mjs / 73 个排除项；`check-gate-inventory` 主跑+自检 0）。lead 复跑 16 新门禁+6 跨任务修复门禁+inventory 共 22 条主跑/自检全 0。清理任务修复跨任务锚点 6 处（`check-semantic-colors-remaining` 评分提示 13/20、错误 token 计数；`check-toast-visuals` focusBox；`check-plugins-pane-performance` 焦点环 39；`check-process-conversation-performance`/`check-local-model-removed` 自检探针）。全量 406 次调用：382 rc=0，24 项为 HEAD 基线/Windows 环境既有失败（含 `check-dead-code`、`check-build-recompute`、`check-composer-hover --self-test` 等，**非本轮引入**），已在清理报告列明。
- **构建/真机**：QA 身份 apply 一次/restore 一次，tracked 干净；`default` 构建 `BUILD SUCCESSFUL in 1 min 757 ms`，`phone` `23 s 362 ms`；HAP 96,650,461 B / HSP 459,465,624 B / phone signed app 468,301,614 B / default signed app 553,620,970 B；`pack.info` QA 1.1.9/1010040。`update-device --skip-build` rc=0，home 19→19/3440。真机确认：插件页新头部/内置插件配置、安装弹层 idle 与 Escape、插件页 `添加插件` Tab 焦点环、预设引导 Escape（只关引导）、权限风险弹窗 Escape（权限仍为工作区修改、未改设置）。证据 `dist/acceptance/20261217-r6-device/verification.md`。
- **上轮补验**：仍用第 5 轮构建补验了预设卡 Tag/引导、完全权限风险弹窗取消、亮/暗主题切换；证据已追加到 `20261216-r5-device/verification.md`。
- **本轮真机未覆盖**：焦点环三/四批逐项 Tab 与读屏、Timeline roving、模型/Provider 行键盘激活、Conversation 隐藏焦点/播报、插件维护/版本/市场滚动与操作、Provider/Cloud 语音设置无障碍、视觉 follow-up A/B 逐项、深色全部媒体、性能读数、物理 hover、窄视口、文本预览、phone 真机。
- **下一轮优先**：①补验上述真机项并覆盖焦点环第五批（Terminal/TimelineSettings/PDF/Workbook/Delimited/DocumentZoom/Shortcut）及 SettingsPlugins/Usage/SettingsPane 标签、Provider/Cloud 错误播报、语音设置字段名；②插件深水区补齐版本扫描字段、info/success tint 令牌与 Tooltip；③性能审计剩余（快照拆分、tail-follow、transcript 增量/LazyForEach、resize 其余状态）；④24 项基线门禁（含 dead-code、build-recompute、composer-hover 自检）与 `check-settings-write-path --stage`；⑤`deepseek-chat-import` 独立功能缺口；⑥phone 真机与亮/暗第二轮视觉。
- **证据**：`dist/acceptance/20261217-r6-*/`、`20261217-r6-lead/`、`20261217-r6-device/`、`agent-tasks-r6/`。

### 2026-12-17 凌晨 第 7 轮（续九十四）：焦点环五批、插件深水区二轮、视觉/深色与无障碍 follow-up

- **基线**：`codex/arkts-ui` @ `87c83949`。本轮 15 路任务全部豆包（9 实现 + 4 只读审计 + 1 零使用清理 + 1 最终清理，峰值 9 并发），任务书 `dist/acceptance/agent-tasks-r7/`。
- **焦点/无障碍**：焦点环第五批（终端/PDF/Workbook/Delimited/DocumentZoom/ShortcutDialog/UserMessageActions/ChatScrollControls）；设置/Provider/Cloud/Voice/TimelineSettings 标签与单次播报；Workspace 行/侧栏、TrajectoryInspector、Timeline 标尺/任务坞/优先级/帮助、账号设置、Provider 移除/PiAi 发现、RetryPolicy、目录/远程连接、Process/Jobs/Subagents/ActionCard/Interaction/Workflow/Trajectory 等补齐焦点环、名称与状态播报；DeepSeekKeyDialog/附件查看器/Markdown 灯箱/归档确认加 DIALOG/ALERT_DIALOG+Escape；ShortcutDialog 搜索名称/空结果播报。新门禁 `check-focus-ring-5`、`check-a11y-labels`、`check-a11y-followup`、`check-workspace-a11y`、`check-a11y-misc`。
- **插件**：版本扫描模型补齐 Host 实际返回的 `publishedAt`/`tags`/`bundle`/`incompatible`/requirements、listed attempts，版本行日期/dist-tag/弃用/不可装原因、fallback 气泡；新增 `desktop_state_business_background`/`desktop_state_success_background` 10% tint。插件 follow-up 落地：市场详情标题/骨架/错误本地化/outline 重试、维护 BuildApproval（`pendingBuilds`/`approvedBuilds`/`restartReason`）、Discover 骨架/空态 CTA/源失败重试、已安装骨架/unavailable/空态、组件行 rowId/moduleName/meta.error、WebSearch provider 描述/kind/pluginProviderHint、DeepSeek Search count→billing/panel/countHint、Legacy 面板与提示。新门禁 `check-plugin-version-meta`、`check-plugin-followup-impl`。仍缺相对图片 detail-file 桥接（connection 无接口）、P2 的 PF-12/16/17/19。
- **视觉/深色**：R7-5/R7-7 follow-up 落地：插件版本列表/摘要/维护步骤/警示面/Tag/按钮、设置—模型链接蓝与 Provider 绿、Timeline 文本页签、缩放浮条、Shortcut 高度与暗档描边、终端 Agent 徽标、侧栏/SVG 取色等；新门禁 `check-visual-dark-impl`。跳过：ConversationPane 窄头（R7-4 当时占用）、D7-04 hover fill（InteractionPane/ConversationPane）、D7-13 侧栏视图菜单图标、DelimitedPreview、ConnectorAccountView、D7-01 未授权调用点。
- **性能**：`onSnapshotChanged` 结构未变 early-out（仍更新 live/partial 与尾部跟随）、refreshTranscript 投影 memo/reply/hasReasoning 缓存、turns 已排序跳过排序、TranscriptListSource 同引用 no-op、消息扫描/assistantBlocks 缓存与 `userSlotNameSet` O(1)、Workspace 侧栏/右坞/浮窗 resize 同值守卫；新门禁 `check-streaming-performance-3`。未做完整快照窄状态拆分、tail-follow 节流、transcript LazyForEach/逐 turn 增量投影、TextController 缓存。
- **零使用/门禁**：R7-9 清理 20 个非独占文件、67+7 项声明；R7-12/R7-14 清掉其余 Workspace/ConversationPane/SettingsPane/插件 2 项，`check-dead-code` 归零并保留 3 项 `dead-exempt`。最终清理恢复 R7-9 误删的 `SelectionContainerAttribute`（ArkUI 链式属性类型），扩展 `check-dead-code` 支持逐名 `dead-exempt:` 并新增判红自检。9 条新门禁登记进 `.github/workflows/gates.yml`（411 步 / 319 个 check-*.mjs / 73 排除）；lead 复跑 18 条主跑/自检全 0。全量 425 次调用：402 rc=0，23 项为 HEAD/Windows 既有基线（较第 6 轮少 `check-dead-code`，无新增；见 `20261217-r7-final-cleanup/report.md`）。
- **构建/真机**：身份 apply 一次/restore 一次，tracked 干净；default `BUILD SUCCESSFUL in 54 s 933 ms`、phone `18 s 630 ms`；HAP 96,927,842 B / HSP 459,465,624 B / phone HAP 11,095,805 B / phone signed app 468,301,616 B / default signed app 553,901,641 B；QA pack 1.1.9/1010040；`update-device` rc=0，home 19→19/3440。真机确认：已安装插件页（`@dr-co/dsh-assistants`、`上下文悬浮球`、`发送按钮`）、插件详情 `详细介绍`/版本药丸/`可更新`/长文档、设置→模型及内联 API 密钥编辑、插件详情 Tab 焦点环；未改密钥/权限/插件开关。证据 `dist/acceptance/20261217-r7-device/verification.md`。
- **本轮真机未覆盖**：插件 Discover 骨架/空态/失败重试、维护 BuildApproval、版本列表 latest/checking、组件行、WebSearch Provider/Legacy 设置；无障碍各弹层/读屏/Tab 全量；视觉/深色逐项与 hover/窄视口/文本字号；R7-4 性能读数；phone 真机；23 项既有基线。
- **下一轮优先**：①插件 PF-12/16/17/19 与 detail-file 相对图片桥接；②视觉/深色跳过项（ConversationPane 窄头、D7-04 hover fill、侧栏菜单图标、DelimitedPreview、ConnectorAccountView、D7-01 其余调用点）；③无障碍残留（R7-8 batch B 的 ModelProviderRowHead 等）；④性能完整快照窄状态拆分、tail-follow、transcript LazyForEach/逐 turn 增量；⑤23 项基线门禁（含 `check-build-recompute`、`check-composer-hover --self-test`）与 `check-settings-write-path --stage`；⑥`deepseek-chat-import` 独立功能；⑦phone 真机与亮/暗复查。
- **证据**：`dist/acceptance/20261217-r7-*/`、`20261217-r7-lead/`、`20261217-r7-device/`、`agent-tasks-r7/`。

### 2026-12-17 凌晨 第 8 轮（续九十五）：插件图片桥接、快照窄状态、无障碍 follow-up 与视觉/深色收口

- **基线**：`codex/arkts-ui` @ `34de2643`。本轮 10 路任务全部豆包（4 实现 + 4 只读审计 + 最终清理 + 构建阻塞修复，峰值 6 并发），任务书 `dist/acceptance/agent-tasks-r8/`。
- **插件**：`connection` 新增 `/api/plugin-market/detail-file` 的 `readMarketDetailFile(document,path)`（复用 token/path/cookie/authority/重定向/超时/大小/MIME 限制），经 `DesktopHostActions` 接入 `DesktopPluginMarketDetail` 的 Markdown detail-image loader；PF-12 详情只读原因行、PF-16 失败动作前缀、PF-19 安装向导 unknown/refused 标题与重试、`DesktopMarketInstallConfirm`/`DesktopPluginCompatibility` 警示面（`desktop_surface_warn_tertiary`）。新门禁 `check-plugin-followup-4`。
- **性能**：`DesktopConversation` 新增 `DesktopConversationLiveSnapshot` 窄状态；Workspace 用 `chatLive` 结构未变提前返回并传窄通道；ConversationPane 监听 `@Prop @Watch live`，加入 tail-follow 节流/取消安全、transcript cell 缓存；`DesktopTranscriptPresentation` 按 row/disclosure/process 复用 WeakMap；新 `check-streaming-performance-4`。未做逐 turn 完整增量/LazyForEach、TextController 缓存。
- **视觉/深色**：TimelineRuler 层级色改语义 token（新增 `desktop_state_done_primary`/`desktop_chart_messages`，删无调用 `desktop_connector_connected`）；InteractionPane hover 改 `desktop_surface_hover`；DelimitedPreview fx 图标；ConnectorAccountView 状态色/Tag；RemoteConnection 警示底；ModelProviderRowHead focusBox；新 `check-visual-dark-impl-2`。
- **无障碍**：R8-7 落地 20 个组件——Approval/Voice/Core 伪按钮变键盘按钮、Provider/PiAi 表单、6 类弹层、Changes/ContextMeter/ChatUsage/FileCodePreview/PlanPreview/Timeline/LanguagePreference/ModelPicker/SchedulePane 的焦点环/角色/名称/错误关联/单次播报；Voice 键盘启动/停止/取消与焦点归还；新 `check-a11y-followup-2`。R8-7 语音 Escape 仅在语音控件聚焦时生效（ConversationPane 不授权）。
- **构建阻塞**：R8-7 把 `DesktopWorkspaceFolderDialog.message` 写成只有 `@Watch` 的普通成员，default 构建报 `Regular variable 'message' cannot be decorated with '@Watch'`；R8-10 改为 `@Prop @Watch`，在 38 个改动 `.ets` 上 `devecocli check arkts` 无该错误。R8-9 清理登记 4 个新门禁（419 步 / 323 个 check 脚本），全量 433 次调用 410 rc=0、23 项为 HEAD/Windows 既有基线（无新增，`check-dead-code` 为 0）；lead 修前 11 条、修后 14 条相关定向门禁主跑/自检全 0。
- **R8 审计新增（留待下一轮）**：R8-6 插件 G-01..G-15（安装失败分类、Discover 列表失败、包详情骨架、组件空态、highlight、刷新失败、维护输出/回滚、WebSearch 草稿等）与 PF-17；R8-4 视觉 19 条（Timeline 框架/概览/进度、插件维护 BuildApproval、组件行、AddProvider、TerminalChrome 等）；R8-8 深色 20 条（命令面板/远程错误底、`workspace_status_error`、Timeline 完成/优先级/进度/当前时间、插件维护/设置链接等）；R8-5 其余无障碍（Workspace/会话、侧栏搜索等）。R8-1 图片桥接在设备上未遇到含图详情，未做真机图片验证。
- **构建/真机**：身份 apply 一次/restore 一次，tracked 干净；default `BUILD SUCCESSFUL in 30 s 76 ms`、phone `23 s 330 ms`；HAP 97,041,334 B / HSP 459,465,623 B / phone HAP 11,106,012 B / phone signed app 468,304,470 B / default signed app 554,015,819 B；QA 1.1.9/1010040；update-device rc=0，home 19→19/3440。真机确认插件详情/长文档、设置→核心页、设置侧栏 Tab 焦点环；自动化 swipe 曾把自由窗口拖到左下，点击系统最大化按钮恢复全屏（非应用缺陷），未改密钥/权限/插件开关。证据 `dist/acceptance/20261218-r8-device/verification.md`。
- **下一轮优先**：①插件 G-01..G-15、PF-17 与 R8-4 插件维护/组件行视觉；②视觉/深色 R8-4/R8-8 项（Timeline 面板、TerminalChrome、AddProvider、命令面板、workspace_status_error 等）；③R8-5 剩余无障碍（Workspace/侧栏搜索等）；④性能逐 turn/LazyForEach/TextController；⑤23 项基线门禁与 `check-settings-write-path --stage`；⑥phone 真机与亮/暗、hover、窄视口复核。
- **证据**：`dist/acceptance/20261218-r8-*/`、`20261218-r8-lead/`、`20261218-r8-device/`、`agent-tasks-r8/`。

### 2026-12-17 凌晨 第 9 轮（续九十六）：插件 G 项、视觉/深色收口、手机壳与基线门禁修复

- **基线**：`codex/arkts-ui` @ `e9b06bce`。本轮 11 路任务全部豆包（8 实现 + 2 只读审计 + 最终清理，峰值 6 并发），任务书 `dist/acceptance/agent-tasks-r9/`。
- **插件**：R9-1 实现 G-01..G-15（安装失败分类、Discover 列表失败、包详情骨架、组件空态、刷新失败、维护输出/回滚、WebSearch 草稿、状态无障碍等）与 R8-4/R8-8 插件视觉/深色项；新增插件失败文案 JSON、3 个 token、`check-plugin-followup-5`。R9-10 完成 PF-17 TeamDisable（warning 图标/按钮/间距/角色）与 R7-5 #15 会话头窄宽度；保留 Escape/焦点。R9-1 未做 PF-17（当时 ConversationPane 被占用），由 R9-10 收口。
- **视觉/深色**：R9-2 改 20 个非插件文件（Timeline 框架/概览/进度/报告行、AddModelProvider、TerminalChrome、SettingsPlugins、Provider 删除等）及 R8-8 暗色；R9-9 补 3%/6%/30%/22%/70%/8% 等 token、done 点/报告行/优先级、`workspace_status_error` 对齐、Schedule 主按钮黑/白与反色；新 `check-visual-dark-impl-3/4`。`desktop_action_fill` 因 `DesktopPluginAddMenu` 白字消费未改共享值，D8-11 留待后续。
- **Workspace**：R9-3 为搜索框/归档提示/侧栏搜索/落地卡补名称、焦点、状态播报；8 个侧栏视图菜单项改专用图标（新增 4 对亮暗 SVG）；`dsh_sidebar_panel_outline.svg` 亮档修正；新 `check-workspace-a11y-2`。
- **性能**：R9-4 新增 `DesktopTranscriptRowsState`/前缀增量重投影（引用前缀/行级复用/稳定键/`closed` 校验、安全回退全量），接入 ConversationPane 并换会话清空；LazyForEach 与 ListSource 增量保持；TextController 因 selection/IME/焦点串扰评估为不复用；新 `check-streaming-performance-5`。R8-3 窄状态/tail-follow/缓存保持。
- **手机壳**：R9-5 只读审计发现分享接收死路、返回键、重复 onTouch/双横滑、折叠门控、工作区浮层、启动淡出、选择器、遮罩、按压墨色、扫描按钮等；R9-8 实现 P1-2..P1-7/P2-8..P2-12/P3-13，新增 `check-phone-shell-parity`；P1-1 分享接收因全仓无 entry 等价消费路径未做。phone 构建通过但手机仍离线。
- **基线门禁**：R9-6 定位 23 项根因；R9-7 修品牌 `DSHM`、tablet 图标、Artifacts build 重计算、phone 后台传输门禁桩及 6 个 Windows 门禁适配，基线 23→11；R9-11 修 composer-hover 等锚点后最终全量 445 次调用 **435 rc=0、10 项为 Windows/环境基线**（sh/缺 Python/MinGW pread/undici jitless/pnpm shim/node-cli）。6 个新门禁登记（431 步 / 329 check 脚本），lead 14 条主跑/自检全 0，`check-dead-code` 0。
- **构建/真机**：身份 apply/restore 各一次，tracked 干净；default `BUILD SUCCESSFUL in 58 s 922 ms`、phone `20 s 984 ms`；HAP 97,210,882 B / HSP 459,465,625 B / phone HAP 11,119,142 B / phone signed app 468,316,810 B / default signed app 554,186,243 B；QA 1.1.9/1010040；update-device rc=0，home 19→19/3440。真机确认插件详情、侧栏视图菜单 8 项专用图标（`02-sidebar-view-menu.png`）、自动化任务页与新建主按钮（`03-automation.png`）；安装后自由窗口重新最大化后测试。证据 `dist/acceptance/20261218-r9-device/verification.md`。
- **下一轮优先**：①手机 P1-1 分享接收与 phone 真机/亮暗/遮罩验证；②R8-4/R8-8 剩余项（`desktop_action_fill`、D8-11 等）与 R9 后新视觉/无障碍/插件复核审计；③10 项环境基线（CI Node 24/POSIX/Python）与 `check-settings-write-path --stage`；④R9-4 不做 TextController 复用的最终决定与其它性能项；⑤`deepseek-chat-import` 独立功能；⑥全量终验与最终目标判定。
- **证据**：`dist/acceptance/20261218-r9-*/`、`20261218-r9-lead/`、`20261218-r9-device/`、`agent-tasks-r9/`。

### 2026-12-17 清晨 第 10 轮（续九十七）：主按钮 token、settings-write-path 自检与第 9 轮后全量终审

- **基线**：`codex/arkts-ui` @ `a8f3c196`。本轮 8 路全部豆包（2 实现 + 5 只读审计 + 最终清理，峰值 7 并发），任务书 `dist/acceptance/agent-tasks-r10/`。
- **主按钮/颜色**：R10-1 将 `desktop_action_fill` 改为亮 `#0F1115`/暗 `#F9FAFB`，`DesktopPluginAddMenu` 文字/加号/下箭头改 `desktop_surface_label_primary_foreground`，恢复 hover 且禁用不换底；终端的关闭确认按钮改 primary 黑/白，麦克风不可用/主题写入错误/停靠移除失败由 `workspace_status_error` 改 `desktop_state_error_primary`；文件预览分隔/工作簿 notice 补 warn 底色；新 `check-visual-dark-impl-5`（30 变异）。`DesktopWorkbookPreview` 的 FeatureNotice 底色仍待决策。
- **settings-write-path**：R10-7 修 `tools/check-settings-write-path.mjs` 自检——不是 CRLF，而是 3 处 mutation 锚点停留在早期补丁形态；更新为当前 `[dshmTouchEntry]` 单条目探测并加 `toLf`。R10-8 清理后 lead 以 Node 22 + `--stage dist/core/work/dsh-core-0.3.0-rc.2+dshm.40` 验证主跑/自检均 rc=0（7 变异 + controller drift）；该门禁需 stage，未加入普通 gates。
- **第 9 轮后终审（未实现，留待下一轮）**：R10-2 视觉 18（Timeline 报告行/状态 Tag/任务树/子报告折叠、Schedule 页签未选色回归、AddModelProvider 段控 hover/160ms、插件安装/主面板主按钮系统蓝、插件刷新钮 G-15 误删、卡片高亮环等）；R10-3 无障碍 15（SettingRow 键盘、转录 8 组件焦点、ConversationPane 6 钮、Onboarding、Provider/模型编辑、Timeline/Voice/Cot 设置、Connector、PiAi、手机云同步/浮层等）；R10-4 插件（`DesktopPluginMaintenance` 把 `'installing'` 误写致 BuildApproval 永不出现、子代理 defaultModel/校验、WebSearch 失败锁、错误码本地化、更新步骤/向导语义、刷新进度等）；R10-5 深色 17（`sidebar_toggle.svg` 无 fill/暗档黑、settings nav/segmented 品牌蓝、spinner/onboarding 品牌蓝、ANSI 映射等）；R10-6 手机 10（主题切换 pageBg 旧值、侧栏 class 不自愈、onConfigurationUpdate、扫描 lang、选择器超时冲突、浮层 a11y/溢出、P1-1 分享等）。这些发现尚未修，不在本轮提交。
- **门禁**：R10-8 登记 `check-visual-dark-impl-5`（433 步/266 脚本/330 check）；全量 447 次调用 **437 rc=0、10 项 Windows/环境基线**（首次 12 项，修 `check-hover-policy` 的 `HoverEffect.None`、office-transfer 瞬时 ENOENT 重跑通过）；lead 8 条主跑/自检全 0，`check-dead-code` 0。
- **构建/真机**：身份 apply/restore 各一次，tracked 干净；default 40.821 s、phone 19.668 s；HAP 97,216,395 B / HSP 459,465,623 B / phone HAP 11,119,142 B / phone signed app 468,316,808 B / default signed app 554,189,507 B；QA 1.1.9/1010040。`update-device` rc=1：覆盖安装成功、home 19→19/3440、Host HTTP 就绪，唯一 FAIL 为无新 exec 探测行 650→650；手动 `device app start` 后新构建生效。真机插件页 `添加插件` 主按钮暗档白底黑字（`20261217-r10-device/01-plugin-page.png`），数据保留；未点击安装/下拉。证据 `dist/acceptance/20261217-r10-device/verification.md`。
- **下一轮优先**：①实现五份 R10 审计发现（视觉/无障碍/插件/深色/手机），按独占文件集拆分、避免并发冲突；②修 `DesktopWorkbookPreview` notice / 动画/进度等跨审连接项；③实现后收口并复跑全量与真机；④phone P1-1 分享协议需 lead 决策；⑤环境基线（CI Node 24/POSIX/Python）与最终目标判定。
- **证据**：`dist/acceptance/20261218-r10-*/`、`20261217-r10-lead/`、`20261217-r10-device/`、`agent-tasks-r10/`。

### 2026-12-17 上午 第 11 轮（续九十八）：R10 五份终审落地（插件、手机、视觉/深色、无障碍）

- **基线**：`codex/arkts-ui` @ `09c4bc09`。本轮 5 路全部豆包（4 实现 + 1 清理，峰值 4 并发），任务书 `dist/acceptance/agent-tasks-r11/`。
- **插件**（R11-1）：修 `DesktopPluginMaintenance` BuildApproval `'installing'` 误写与步骤累积（G-01/G-07）、子智能体默认模型与目录加载（G-02）、maxDepth/maxActive 校验（G-03）、WebSearch 失败锁复位（G-04）、字段无效态/占位/并行 aria（G-05）、包错误码全表与平台列表（G-06）、向导返回/编辑语义（G-08）、刷新 StateDot/计数/进度播报（G-09/10）、子代理关闭态/不可用分组/设置卡缺失/展开收起/市场刷新错误（G-11..15）；安装/维护/主面板主按钮改 label_primary 前景，高亮环 overlay 淡出，组件行标题+chevron，Provider 选择器 hover/tertiary，NativePluginSurface/Cordis 去品牌蓝。新增 `desktop_plugin_followup_r11.json`（base/en 各 33 键）、`check-plugin-followup-6`。
- **视觉/深色**（R11-3）：Timeline 报告行顺序/状态 Tag 药丸/叶子空心环与对勾/20×28 disclosure/每级 23px 连接线/子报告折叠、条纹固定 3px/6px 节距、Overview 顶对齐/% 1px、Schedule 页签回归、AddModelProvider hover/160ms、ModelProviderRemoval 0.4；删 5 个无调用旧色键、加 `desktop_timeline_line`/`desktop_state_success_secondary`/`desktop_state_warn_secondary`，`sidebar_toggle.svg` 亮暗填色、SettingsPane 页签/分段、6 处 spinner、VoiceInput、MarkdownImage、JobOutputText、DelimitedPreview、FeedbackDialog chip 改语义令牌；新 `check-visual-dark-impl-6`。`DesktopLanguagePreference:393` 低置信项未改。
- **无障碍**（R11-4）：R10-3 的 15 类项落地（SettingRow 键盘、转录 8 组件焦点/播报、ConversationPane 6 钮、Onboarding、Provider/模型、TimelineSettings、Voice 3 文件、CotTranslation、Connector、PiAiModelSettingsRow、小部件/输入框、账户/CUA/云同步错误播报）；D10-01 ConversationPane fillColor、D10-03 提交/停止业务色、D10-04 Onboarding/账户/CUA primary、D10-09 spinner、D10-12/13/17 语义色；新增 3 对 string 键、`check-a11y-followup-3`（28 变异）。`DesktopMenuOptions` 未动；所有播报 @Watch 去重。
- **手机壳**（R11-2）：主题切换作废 pageBg/旧回调丢弃/两拍重采、侧栏 7 档位 class 每拍自愈、EntryAbility onConfigurationUpdate、扫描按钮 lang 监听、选择器内置浮层 hold 不误超时、工作区浮层 DIALOG/目录行 Button/根选中/外层 Scroll 限高、残余中文资源化、扫描 DOM O(1) 早退/300ms 节流；CloudSyncSettings 遮罩/开关名/notice 播报。新增 phone 7 键、`check-phone-shell-parity-2`（24 变异）。P1-1 分享接收仍未做（需 lead 定协议）；手机离线。
- **清理/门禁**（R11-5）：登记 4 个新门禁（441 步/270 脚本/334 check）；修 R11 引入的 5 处 `accessibilityDescription` 编译错误；全量 455 次调用 **425 rc=0、10 项 Windows/环境基线**（首次 30 项失败，11 个门禁锚点/计数按真源同步）；`check-gate-inventory`、`check-dead-code` 0、`check-settings-write-path --stage` 主/自检 0。
- **构建/真机**：身份 apply/restore 各一次；default `BUILD SUCCESSFUL in 1 min 6 s 53 ms`、phone `27 s 603 ms`；HAP 97,417,942 B / HSP 459,462,745 B / phone HAP 11,148,160 B / phone signed app 468,349,296 B / default signed app 554,387,529 B；`update-device` rc=0，home 19→19/3440。真机确认插件页、设置页选中项为中性 `desktop_settings_nav_selected`、自动化任务页正常；证据 `dist/acceptance/20261217-r11-device/verification.md`。
- **下一轮优先**：①R11 后新视觉/无障碍/插件/深色/手机复核审计（避免 R9 式回归）；②phone P1-1 分享协议需 lead 决策、phone 真机；③`DesktopLanguagePreference` 低置信项、`DesktopMenuOptions` 等待核实项；④环境基线 10 项与 `deepseek-chat-import`；⑤全量真机/亮暗/读屏/窄宽度终验与最终目标判定。
- **证据**：`dist/acceptance/20261218-r11-*/`、`20261217-r11-lead/`、`20261217-r11-device/`、`agent-tasks-r11/`。

### 2026-12-17 上午 第 12 轮（续九十九）：R11 后五份复核审计与 9 路实现收口

- **基线**：`codex/arkts-ui` @ `1e208910`。本轮 15 路全部豆包（5 只读复核审计 + 9 实现/收口 + 1 最终清理，峰值 6 并发），任务书 `dist/acceptance/agent-tasks-r12/`。
- **复核审计**：视觉 19（Timeline 树缩进/竖线/横杈、子报告默认态、字号、插件卸载确认、Conversation 禁发、Cot/Connector/PiAi/Account、插件安装弹窗、Schedule 2px 等）；无障碍 15（PDF 密码播报时序、SettingRow 只读 CHOICE/STRUCT/TEXT、SettingsModels/Pane/Device、隐藏轨迹/PreviewBody、三弹窗 DIALOG、三 Sheet 错误关联、云同步恢复、Cordis 页签、Timeline 展开态、外链目录等）；插件 10+（runtime rows 英文/状态文案、维护错误码、设置草稿跨页残留、StateDot/EntrySwitch、列表文案、Cordis 状态/前缀/用途、配置读屏名、只读提示）；深色 12（Trajectory/Jobs/Subagents 固定暗底、20+ spinner 漏色、Cordis preparing、插件返回 ghost、BOM 等）；手机 10（N3 状态闸门只生效一次、6 语言扫描/新会话/侧栏/插件返回、pendingScanMode、nestedScroll、AR-15 时序、reassert pageBg、P10/P11/P12 本地化等）。
- **R12 落地**：R12-6 修 Workbook notice（warn 底）、LanguagePreference 重置色（font_secondary/font_primary，保留恢复自动能力）、MenuOptions `accessibilitySelected`；R12-7 落 19 条视觉（Timeline 报告行/Tag/任务树/子报告/字号、插件卸载确认、Conversation 禁发、Cot/Connector/PiAi/Account、安装弹窗、Schedule 偏移等）；R12-8 修手机 N3 闸门、8 语言扫描/新会话/侧栏/插件返回、pendingScanMode、nestedScroll、AR-15 时序、reassert pageBg、CloudSync 资源名；P10 小部件/智能体、P12 CloudSync 全量本地化受双壳逐字节/cloud-sync 门禁阻塞未做，P1-1 分享仍未做；R12-9/12 落 a11y 15 类与隐藏面板/弹窗/展开态/错误关联；R12-10/13/14 落深色（Trajectory/Jobs/Subagents、16+ spinner、Cordis、BOM、5 token）；R12-11 落插件 11 项（runtime 文案、维护码表、设置草稿生命周期/删除放弃钮、StateDot/EntrySwitch、列表文案、Cordis、配置读屏名、只读提示/移除刷新配置）。
- **清理/门禁**（R12-15）：登记 9 个新门禁（459 步/279 脚本/343 check）；修 5 处 Button `.lineHeight` 编译错误与 60 文件 ArkTS 检查；全量 473 次 **463 rc=0、10 项 Windows/环境基线**；`check-dead-code` 0、`check-settings-write-path --stage` 主/自检 0；资源 parity 通过；R12 待决策项保持未动。
- **构建/真机**：身份 apply/restore 各一次；default 1 min 52 s 96 ms、phone 31.663 s；HAP 97,517,421 B / HSP 459,470,449 B / phone HAP 11,155,437 B / phone signed app 468,361,461 B / default signed app 554,494,639 B；`update-device` rc=0、home 19→19/3440。真机确认插件页、设置账号页 `充值` 由品牌蓝变白底黑字 primary（R12-7）、导航选中中性；证据 `dist/acceptance/20261217-r12-device/verification.md`。
- **下一轮**：已按用户要求并发挂起 9 个 R13 只读超长审计（视觉/无障碍/插件/深色/手机/性能/本地化/功能完整/回归门禁），其中 R12-15 收尾已完成；读取审计结果后按独占文件集实施，并处理 phone P10/P11/P12、P1-1、环境基线与 `deepseek-chat-import`。
- **证据**：`dist/acceptance/20261218-r12-*/`、`20261217-r12-lead/`、`20261217-r12-device/`、`agent-tasks-r12/`、`agent-tasks-r13/`。

### 2026-12-17 上午 第 13 轮（续一百）：九份只读超长审计

- **基线**：`codex/arkts-ui` @ `3ec2c94d`（R12 收口后；用户要求先暂停并挂满并发超长任务，9 个只读审计于 R12 收尾期间并行启动）。
- **审计**：视觉 21（Timeline 根层多缩进、Conversation 禁发实底、Interaction/Account 按钮体系、插件设置/TimelineSettings 保存钮、Provider/PiAi/RetryPolicy、RemoteConnection、Permission/CommandPalette、Preset/Browser/Account/Onboarding 等）；无障碍 20（Conversation 隐藏槽位仍可 Tab、PluginsPane/Provider 隐藏表单、PluginInstallDialog DIALOG/校验、PresetGuide/Viewer、动态错误无播报、输入缺名、PDF 重试丢焦、SettingRow CHOICE 顺序等）；插件 10（readOnly toggle 消失、维护 operation-error 回退、restartReason、Cordis 版本注记、Shell 数值校验、粘连原因、Worktree 文案、Cordis client 动作）；深色 19（Workspace 4 项系统色、Jobs fill、Provider spinner、MarkdownRenderer 焦点环、PluginsPane 返回钮、view 设置系统色、平台/手机共享品牌色、8 个死色键）；手机 18（`_toggle` 子串误判折叠侧栏、ja/pt 返回、rail aria 标签、通知中文、语音 locale、权限/datasync、8 语言资源、webThemeReported 复位、BOOTING 返回等）；性能 20（Dock 双 Conversation/窄通道、phone AI MutationObserver 全量、ActionCard 围栏退化、node-lane 记账、手机 interval、Preferences 重复获取、Timeline 每行 onAreaChange、transcript O(N)、resume 快照、Files ForEach）；本地化 23（三副本 CardState/UsageCard/AgentExtAbility、platform CloudSync/sync ~270 中文、PC 插件入口、Shortcuts、资源漂移、entry/phone 通知、8 语言缺口）；功能 16（P1-1 三壳分享接收均死路、协议只传数量、`.bin` 丢扩展、缺 general.file、deepseek-chat-import、P10/P11/P12、TextController、环境基线）；回归 14（R12-15 误删 InstallDialog 3 处 lineHeight、SettingRow opacity、Timeline 共享高度、phone 返回前缀、findPlus、门禁锚点弱化、资源换行）。
- **结论**：R12 全量 473 次 463 绿/10 环境基线，ArkTS 60 文件 0 error；R13 审计全部只读、未改工作树。
- **证据**：`dist/acceptance/20261218-r13-*/`、`agent-tasks-r13/`。

### 2026-12-17 上午第 14 轮（续一百零一）：R13 审计实现 10 路 + 收口

- **基线**：`codex/arkts-ui` @ `3ec2c94d`。本轮 11 路全豆包（10 实现 + 1 最终清理），任务书 `dist/acceptance/agent-tasks-r14/`。
- **并发实现**：聊天/转录/过程（V-02/V-13/V-20、P-01/P-03/P-04/P-08/P-14/P-15/P-19、a11y #1-4/#10/#11、dark D-05/D-07、LOC-15/16/20；36 键；P-09/16/17 跳过）；Timeline/Workspace（V-01/V-04/V-17/V-19、R-04/P-07/P-10/P-12、Dark D13、隐藏标尺 a11y、24 键；P-12 虚拟化未做）；插件（PL-01..05/07/08、V-04/V-06、a11y DIALOG/播报/TAB_BAR、返回 ghost、R-01 lineHeight 恢复、6 键）；设置/Provider（V-05/08/09/15/16、a11y #6/10/12/14/17、D13 系统色、LOC-16/22、R-03 opacity、2 个 JSON）；交互/账户（V-03/06/10/11/12/14/18/21、Preset DIALOG、新 `onboarding_secondary_fill`、2 键）；文件/预览（Files focusable/PreviewBody 退出、Delimited/WebPicker 名、PDF 重焦、ExternalDirectory Escape、Files LazyForEach；P-18 FileNavigator 未做）；手机（`_toggle`/ja/pt/R-05/R-06、多窗 `dshPageBg`、BOOTING 返回、AI observer 节流、interval 可见性早退、通知资源化、6 语言 25 键；P1-1 未做）；跨壳（三端 Card/Usage/UsageForm/CardStateWatcher/AgentExt/SystemSpeech 资源化、platform 133 键+色、entry/tablet 通知与 share 描述、CloudSync/FilePicker/Notification/FloatingBall/ReadAloud、门禁改资源值；LOC-09 交下一任务）；偏好缓存（`DesktopPreferencesCache`、6 文件 27 处清零；其余 14 处未授权）；platform sync（223 行中文→0、195 键、资源化门禁、`check-sync-localization`）。
- **清理/门禁**：6 个新门禁登记（471 步/285 脚本/349 check）；全量 485 次 **475 rc=0、10 项 Windows/环境基线**；117 个改动 `.ets` 检查，修 `DesktopShortcuts.ets` 无类型字面量与多处锚点/计数；`check-dead-code` 0、`check-settings-write-path --stage` 主/自检 0；R14 报告中的待决策/功能项未处理。
- **构建/真机**：身份 apply/restore 各一次；default `BUILD SUCCESSFUL in 1 min 6 s 768 ms`、phone `22 s 360 ms`；HAP 97,982,057 B / HSP 459,609,115 B / phone HAP 11,380,060 B / phone signed app 468,730,398 B / default signed app 555,098,407 B；`update-device` rc=0、home 19→19/3440。真机确认插件页与子智能体设置（默认模型下拉、保存禁用态）；未改数据。证据 `dist/acceptance/20261217-r14-device/verification.md`。
- **仍未做/待决策**：P1-1 三壳分享协议、deepseek-chat-import、Timeline LazyForEach、Cordis PL-06/09、手机 F6/F15/F7 全语言、LOC-24、LOC-04 253 跨壳键漂移、entry desktop 300+ 中文、8 语言 entry/tablet 原生资源、环境基线 10 项；R14-9 其它 14 处 getPreferences、R14-2 P-12 等。
- **下一轮优先**：①R14 后新视觉/无障碍/插件/深色/手机/性能/本地化复核；②清理未实现/待决策项（分享、deepseek-import、Timeline 虚拟化、Cordis、手机权限/全语言、桌面本地化）；③最终全量/真机/读屏/亮暗终验与目标判定。
- **证据**：`dist/acceptance/20261218-r14-*/`、`20261217-r14-lead/`、`20261217-r14-device/`、`agent-tasks-r14/`。

### 2026-12-17 第 16 轮（续一百零二）：R15 审计实现，随后用户报告图标/圆角回归

- **基线**：`codex/arkts-ui` @ `8d6e99d4`。9 个实现任务 + 最终清理，全部豆包并发（峰值 9）；任务书 `dist/acceptance/agent-tasks-r16/`。
- **实现**：R16-1 聊天/转录/过程（隐藏标题、nodeSeatRects、transcript 过滤与前缀复用、Commands/Subagents/Team/Workflow/DraftSend 本地化、运行点与发丝线）；R16-2 Timeline/Workspace（ReportDetails 卡片包裹 Header、TimelineSettings、Dock/会话隐藏槽位、DirectoryOpenButton、WorkspaceData/ScheduleCatalog 资源、英文禁发哨兵同键比较）；R16-3 插件（类型化错误码、overridden/cancelled、restartReason、设置错误资源化、CordisRuntime、Worktree 草稿、组件缓存、PluginInstallDialog 焦点环/错误重播）；R16-4 设置/Provider/模型（ThemeSettings 中文播报、11 个 live 设置页语义表面/发丝、Diagnostics lineHeight、getPreferences 缓存）；R16-5 交互/账户（CommandPalette hover、Onboarding 描边/内距、Jobs 停止色新 token、清理 8 个死色键）；R16-6 文件/预览/FileNavigator（LazyForEach 焦点、PDF 首进焦点、FileNavigator 防抖/draw 差分、LogExport 等本土化）；R16-7 手机（插件页签返回回归、watcher 资源参数、启动错误、语音回退、首页背景、权限注释、6 语言子集、rawfile 清理）；R16-8 跨壳/platform/入口（entry WebApp 品牌色、platform 表面/分隔、appstate 通知、AgentExt/SystemSpeech/UsageCard、8 语言资源口径、sync 全角括号）；R16-9 偏好（右坞标题缓存、6 文件 getPreferences）。6 个新门禁登记。
- **收口**：R16 清理登记 6 个新门禁；全量 497 次 node 调用 **487 通过、10 项既有 Windows/环境基线**；`check-dead-code` 0、`check-settings-write-path --stage` 0；默认构建 `1 min 10 s 435 ms` 成功并安装（R16-5 后图标/圆角问题由用户当场反馈）。提交 `081fd4e3`（本地，后续 R17/R18 修复后再统一推送）。
- **用户反馈**：安装 R16 构建后反馈“很多图标莫名其妙变成实心了，还有很多圆角也不对”。随后 R17 确认两个根因：entry 大量 outline SVG 使用 `.fillColor`（应 `.colorFilter`，会填充轮廓/让加号消失/chevron 变三角）；插件刷新与插件/自动化任务新建仍是旧尺寸/单颗胶囊（WebUI 分别为 `.addButton` h32/r12、`.addGroup/.addPrimary/.addMore` 与 `createGroup/createPrimary/createMore` split）。

### 2026-12-17 第 17 轮（续一百零三）：图标描边、插件/自动化按钮 split 与圆角对齐

- **基线**：`codex/arkts-ui` @ `081fd4e3`；工作树 R17 未提交修复。
- **图标**：entry 101 处 Image `.fillColor` 全部改 `.colorFilter`（非插件 65 + 插件 35，另 1 处非 Image 方法保留）；覆盖消息操作条、浏览器工具栏、语音/GoalBar/ProcessPane、插件 refresh/加号/chevron 等动态 builder；静态/混合/填充型 SVG 均由同一套颜色 API 保留描边与透明孔（R18 复核 100% 通过）。
- **圆角/几何**：插件刷新改为 h32、padding 0 12、radius 12、TEXTUAL label-primary/描边图标（不再系统蓝/方角）；插件 AddPluginMenu 改为左主按钮 + 右侧 32×32 箭头、外圆角 12/内角 0、0.5px 30% 前景分隔线，保留材质/焦点/读屏；Schedule 新建同样拆为 `createPrimary/createMore` split；另对齐 9 项审计残差（插件设置 NavCell h40/r12/pad9 16 9 12、Workspace 搜索 h32/r12/描边、SettingsPane tab h28、Cordis 动作钮 28×28/r999、TerminalChrome 确认钮 r12、ShortcutDialog r24、FileCodePreview 复制 24×24、两处模态 r28、PiAi 协议 h32/r12）。云同步恢复弹层 r20 无 WebUI 证据保留。
- **审计**：R17-3 只读审计 7 项高置信 + 2 项待确认；R17-4 修 8 项、保留 1 项；新门禁 `check-icon-tint-r17`、`check-plugin-controls-r17`、`check-radius-controls-r17`。R17 清理登记 3 个新门禁（486 步/502 调用，**492 通过、10 环境基线**）；默认构建 36.936 s、phone 19.928 s，均成功；`devecocli check arkts` 53 文件仅既有 `app_name` 误报。
- **启动事故**：R17 构建安装后启动/进入设置时闪退。hilog 定位 `DesktopModelPicker.triggerAccessibilityText` 把 `Resource` 传入 `getStringSync`，R17 增量缓存中旧文件仍编着旧包名 `com.dshm.dshclient`，与 QA 身份 `com.dshm.dshmstartupqa` 不一致，9001002 同步异常未被捕获；R17 图标/圆角改动未触及该文件。R18 修复。

### 2026-12-17 第 18 轮（续一百零四）：启动闪退修复与 R17 视觉复核

- **基线**：R16 + R17 工作树；R18-1 修复 `DesktopModelPicker`（`modelCaption()` 结果用 `Resource.id` 数字重载）并系统审计 entry `getStringSync`：28 个文件、68 处（46 变量/表达式 + 22 直接 `$r`）改为数值 id，新增 `check-resource-lookup-r18`；R18-2 只读复核确认 100 处图标转换、插件 refresh/add、Schedule split 与 8/9 项圆角修复无回归，余下非阻断字重/字号/搜索 header/Cordis 文字钮等留后续。
- **收口**：R18 清理登记 `check-resource-lookup-r18`（491 步/359 check 脚本/73 排除）；全量 **488 步、504 次 node 调用，478 通过、10 项环境基线**（R17 基线 486/502，新增 2 步全过）；`check-dead-code` 0、`check-settings-write-path --stage` 0；66 个改动 `.ets` ArkTS 检查无新增错误（仅 2 条既有 `app.string.app_name`）。
- **构建/真机**：身份 apply/restore 各一次；默认构建 `1 min 6 s 667 ms` 成功；`update-device` 覆盖安装成功（rc=1 仅因无新 exec 探测行，home 19→19/3440）；手动 `aa start` 后进程存活，未再闪退。真机确认插件页刷新为描边圆角图标/白字（h32/r12）、添加插件为左右 split 并有分隔线、自动化任务“新建”为 split、设置/模型页可进入（崩溃路径修复）；证据 `dist/acceptance/20261217-r18-device/{00-start,01-plugin-page,02-schedule,06-settings,07-model-settings}.png` 与 `crop-toolbar.png`、`crop-schedule-new.png`。
- **用户反馈结论**：图标实心由 `.fillColor` 填充 outline SVG 造成（已全部改 `.colorFilter`）；圆角不对由旧 refresh 尺寸/系统样式、插件与 Schedule 单颗胶囊及 8 项局部残差造成（已按 WebUI 真源修复）；启动闪退与 R17 视觉改动无关，已修复。未做：R18-2 推荐的非阻断字号/Cordis 文字钮/搜索 header 残差、云同步 r20、P1-1/deepseek/8 语言/环境基线。
- **证据**：`dist/acceptance/20261218-r16-*`、`20261218-r17-*`、`20261218-r18-*`、`20261217-r16-lead/`、`20261217-r17-lead/`、`20261217-r18-lead/`、`20261217-r18-device/`、`agent-tasks-r16..r18/`。

### 2026-12-17 第 19 轮（续一百零五）：R18 残差、虚拟化与 9 路并发清收

- **基线**：`codex/arkts-ui` @ `ad726342`（R18 后）。用户要求继续并由豆包 CLI 多并发（峰值 10）；本轮共 17 路（R19 4 路：2 实现 + 2 只读审计；R20 13 路：A–M，见下）。
- **R19 实现**：Profile 设置 NavCell `14/22/400`（h40/r12/pad9 16 9 12）、SettingsPane 分段 tab `13/20/500`、Workspace 展开搜索 36 高 header 包裹（消除列表上移 4vp）；插件 refresh/add split 的 aria/键盘在 R19-2 收口，Cordis 文字动作胶囊对齐 WebUI（11/18、secondary、0.5 border-l3、pad 2 8、999）并补 Schedule split 右箭头真实 toggle/accessibilitySelected/DPAD_DOWN。新增 `check-settings-typography-r19`、`check-cordis-schedule-r19`。
- **审计输入**：R19-3 视觉审计（无阻断，8 项 R18-2 之外残差：Schedule 推荐卡/CordisCard 查看钮/模型添加框/取消钮/Cordis 折叠行/插件重试钮/Timeline 讨论开关/QuestionHistory 图标）与 R19-4 a11y/perf（8 项：探针重复朗读、5 条 ArkWeb 槽位、writeNote 无播报、plugin refresh 无播报、隐藏设置预检 1Hz、AddMenu/Schedule group/aria、Cordis 焦点环、node-lane 待决策）。
- **R20 实现（豆包并发）**：A 插件探针退出 Tab/读屏并卸载重复 WebView；B `writeNote` 播报与设置预检 READY 停轮询/卸载；C AddMenu/Cordis/PluginManagerSlot 焦点环与 group/aria；D Schedule `List+LazyForEach` 虚拟化 + group 语义；E Timeline 任务树/子报告 `List+LazyForEach` 与稳定 key；J R19 视觉残差 4 个文件（推荐卡/CordisCard/AddModel/QuestionHistory）；K phone/tablet 3 处 `getStringSync` 改 `.id` 并扩展 R18 gate 到三壳；L phone 6 语补 3 个 profile 引用键并扩 parity-4。9 个新门禁由 R20-M 登记。
- **收口/构建**：R20-M 登记 9 新门禁（509 步/368 check/73 排除）；全量 **506 步、522 次调用、496 通过、10 项既有环境基线**；设计 token/dead-code/settings-write-path 0；17 个改动 `.ets` 仅既有 `app.string.app_name`；default `36.722 s`、phone `19.934 s` 成功；覆盖安装后启动正常，真机确认设置/模型、插件页、自动化任务页；截图 `dist/acceptance/20261217-r20-device/`。
- **新审计留待下轮**：R20 dark 10（WebApp 返回胶囊烘焙 chevron、NavCell 描边、分段 tab hover、搜索图标、插件重试系统蓝、phone 系统背景、CloudSync 登录蓝、AddMenu 菜单 hover、Schedule 筛选 chip、Cordis 折叠入口等，均非阻断）；R20 localization 10（entry WebApp/DesktopHostActions/WebApp 错误页/5 个桌面模型的中文、entry/tablet/platform 8 语缺口、phone InsightIntent、LOC-04/24）；R20 phone 10（platform 6 语、glass baseline、notify_done.wav、DISTRIBUTED_DATASYNC、InsightIntent、QA identity profile 等）；R20 feature（P1-1/deepseek/LOC-04/24/TextController、F-01 已由 K 修）。R19-3 #6/#7（NativePluginSurface 重试 r12/14、Timeline 讨论历史开关 r30）未做。
- **证据**：`dist/acceptance/20261218-r19-*`、`20261218-r20-*`、`20261217-r20-lead/`、`20261217-r20-device/`、`agent-tasks-r19/`、`agent-tasks-r20/`。

### 2026-12-17 第 21 轮（续一百零六）：暗色/本地化/手机残差，5 路实现 + 4 路审计 + 清理

- **基线**：`codex/arkts-ui` @ `60334174`（R20 后）；用户要求豆包多并发（本轮 10 路）。实现：R21-1 entry WebApp（返回胶囊 chevron 对比度、WebApp 中文→资源、渲染退出错误页，新 JSON 11 键）、R21-2 插件/自动化暗色（NavCell 去描边+hover、retry r12/14、PluginManagerSlot 业务蓝、AddMenu/Cordis/Schedule 前景与 hover）、R21-3 设置/工作区/云同步/Timeline（tab hover、搜索 token、登录 primary、讨论历史开关 min30/r12）、R21-4 DesktopHostActions 9 条+5 模型兜底本地化（新 JSON 15 键）、R21-5 phone WebApp 7 处系统背景/主按钮与 check-usage-card 旧断言、R21-6 LOC-04 3 处共享值漂移；新增 6 门禁、26 个新资源键。
- **审计**：R21-7 性能（R20-B 预检停轮询后插件启停不刷新 P2；Timeline 焦点/缓存边界 P2；node-lane P-09、P-17 待决策）；R21-8 视觉/a11y（Timeline ReportDetail 正文不随 viewRevision 刷新、back 焦点落容器 P2；Schedule List edgeEffect/scrollBar、CordisCard 折叠行焦点环 P3）；R21-9 插件/功能（pluginEpoch 未接入槽位、empty 探针锁死、Cordis PL-06/09 无数据源、P1-1/deepseek 待决策）；R21-10 本地化/手机（8 语资源、LOC-24、platform 六语、InsightIntent、DISTRIBUTED_DATASYNC、glass 误报、QA identity profile、notify_done.wav 等）。 
- **收口/构建**：R21-M 登记 6 新门禁（521 步/310 工具脚本/374 check/73 排除）；全量 **518 步、534 次调用、508 通过、10 项既有环境基线**；dead-code/design-tokens/settings-write 0；17 个改动 `.ets` 仅既有 `app.string.app_name`；default `46.592 s`、phone `20.300 s` 成功；`update-device` rc=0，覆盖安装后启动正常；身份已 restore。证据 `dist/acceptance/20261217-r21-device/`。
- **下轮优先**：修复 R21 审计 P2（R20-B 插件启停刷新、Timeline 报告详情/焦点、pluginEpoch/empty 探针），再处理 8 语/platform 6 语、LOC-24、phone/p1 决策项。 
- **证据**：`dist/acceptance/20261218-r21-*`、`20261217-r21-lead/`、`20261217-r21-device/`、`agent-tasks-r21/`。

### 2026-12-17 第 22 轮（续一百零七）：R20/R21 审计 P2 回归修复

- **基线**：`codex/arkts-ui` @ `23b5940a`；R22-1..6 实现、R22-11 tablet AI、R22-7..10 审计、R22-12 清理、R22-13 Timeline 构建 hotfix。实现：R22-1 设置预检在刷新/激活/可见性恢复时一次性再探测、隐藏停轮询；R22-2 Timeline ReportDetail 以 viewRevision 重建键刷新、逐帧等待挂载后聚焦；R22-3 插件 slot pluginEpoch、empty 软探针不锁死、进度播报节流；R22-4 QA identity 扩 phone/tablet profile 8 文件、glass 门禁去误报；R22-5 Schedule List edgeEffect/scrollBar、rowKey 差量 reload、CordisCard focusBox；R22-6 entry/phone AI 观察器过滤/缓存；R22-11 tablet AI 观察器补齐；R22-13 Timeline ListItem 单子节点修复。
- **审计**：R22-7 性能（P-09/P-17 待决策；普通设置域 800ms 轮询/插件 surface 900ms 轮询仍存）；R22-8 视觉/a11y（插件原生菜单兜底行无焦点/hover、phone 回退弹层亮档白卡/白按钮对比度、无模态焦点隔离等 3 P2）；R22-9 插件（BundleActivationSlot 未传 slotEnabled/停用第三方计入 hasThirdPartyBundles；PL-06/09、P1-1、deepseek、TextController 决策）；R22-10 本地化/手机（8 语/platform 6 语/LOC-24/InsightIntent/DATASYNC/notify_done 决策）。
- **收口/构建**：R22-M 登记 7 新门禁（含 tablet AI），全量 532 步/548 调用/522 通过/10 环境基线；`check-a11y-followup-4` 7→8、`check-visual-dark-impl-7` Timeline 锚点同步。首次 default 构建因 R22-2 `ListItem` 多子节点失败，R22-13 将 `ForEach` 上移到 List 层后 default 构建成功；phone 20.300s 成功；`update-device` rc=0，安装后 App 正常进入插件页；身份 restore（8 文件）。证据 `dist/acceptance/20261217-r22-device/verification.md`。
- **下轮优先**：R22-8/R22-9 P2（插件菜单焦点、phone 回退弹层、BundleActivationSlot），再处理 8 语/platform 6 语、LOC-24、P-09/P-17/phone 决策与 P3 轮询优化。
- **证据**：`dist/acceptance/20261218-r22-*`、`20261217-r22-lead/`、`20261217-r22-device/`、`agent-tasks-r22/`。

### 2026-12-17 第 23 轮（续一百零八）：R22 审计 P2 清收

- **基线**：`codex/arkts-ui` @ `0206ebe5`。R23-1 插件槽位门控（BundleActivationSlot slotEnabled、hasThirdPartyBundles 收紧、AddMenu catalogEpoch）；R23-2 原生面 9 按钮/菜单兜底行/Cordis 入口/设置帮助 focusBox、900ms→4s 心跳、hover 复位；R23-3 phone 回退弹层描边/对比度、模态焦点隔离、maxLines；R23-4 设置域 800ms 轮询三闸门（可见/active/前台）；R23-5 Conversation 等值短路/复用快照/Dock live 通道；R23-11 Timeline 标尺 id 与返回焦点；R23-12 check-phone-tools 干净检出 P1；R23-13 空探针 1.8s 宽限/15s 超时卸载；R23-14 设置预检刷新闸门；R23-15 Schedule 两栏 P1+焦点；R23-16 conversation-region 隐藏探针 focusable；R23-17 ExternalDirectory 模态隔离。
- **审计**：R23-6 visual（V23-01 Timeline 返回焦点、7 文件 25 控件 focusBox、详情重建）；R23-7 performance（预检整页重载 P2、空探针常驻 P2，均已由 R23-13/14 修；P-09/P-17 待决策）；R23-8 plugin（BundleActivationSlot P2 已由 R23-1 修；Cordis PL-06/09、P1-1/deepseek/TextController 决策）；R23-9 l10n（check-phone-tools 干净检出 P1 已由 R23-12 修；8 语/platform 6 语/LOC-24/phone 权限等决策）；R23-10 keyboard（Schedule 两栏 P1 由 R23-15 修；conversation-region/ExternalDirectory P2 由 R23-16/17 修）。
- **收口/构建**：R23-M 登记 12 新门禁（559 步/329 工具脚本/393 check/73 排除）；全量 **556 步、572 次调用、546 通过、10 项既有环境基线**；dead-code/design-tokens/settings-write 0；18 个改动 `.ets` 仅既有 `app.string.app_name` 误报；default `50.447 s`、phone `18.352 s` 成功；`update-device` rc=0，安装后 App 进入插件页正常；身份 restore（8 文件）。
- **仍开放**：tablet/entry 回退目录弹层与 CloudSync 模态焦点隔离、插件 bootstrap 1vp 聚焦、SettingsDomainSlot Web 聚焦、维护/市场等 7 文件 25 控件 focusBox、R23-5 的 Dock/Conversation 真机帧率、R23-7 的 P-09/P-17、8 语/platform 6 语/LOC-24/phone InsightIntent/DATASYNC/notify_done、Cordis PL-06/09、P1-1/deepseek/TextController 待决策/签认。
- **证据**：`dist/acceptance/20261218-r23-*`、`20261217-r23-lead/`、`20261217-r23-device/`、`agent-tasks-r23/`。

### 2026-12-17/18 第 24 轮（续一百一十）：R23 审计焦点/模态/隐藏 Web 清收 + 动态模型刷新

- **基线**：`codex/arkts-ui` @ `30cc071d`。实现：R24-1 插件维护/市场/版本/事实行/终端清理/大纲/行内图片 focusBox（7 文件 25 控件）+ PluginSettings 8 处；R24-2 PluginCatalogBootstrap 1vp 与被动壳槽隐藏焦点；R24-3 SettingsDomainSlot 逐槽 focusable/a11y 状态；R24-4 entry/tablet 回退目录/CloudSync 模态隔离；R24-5 phone CloudSync wrapper；R24-11 conversation-region 移除 `enabled(false)` 冻结门控（P1）+ conversation-node/input-trigger 1vp 探针 hiddenProbeSurface；R24-12 转发 `llm/models-updated` 并调用 `modelCatalogChanged()`，修复登录 DevEco Code 后模型选择器不刷新。
- **集成**：DevEco Code 本地插件（`@local/dsh-deveco-code`）手工侧载到平板 DSHM ondevice profile（备份 `package.json.before-deveco-code`）；登录后模型 `DeepSeek-V4.1-Flash-1017` 出现并完成真机会话测试（3 秒回复）；安装/修复证据见 `dist/acceptance/20261217-plugin-install/verification.md`。插件是运行时用户数据，不在仓库提交。 
- **审计**：R24-6 视觉/a11y（F1 P1 已由 R24-11 修；F2 已修；K24-01/02/04/05 等留后续）；R24-7 性能（主区 live 16ms 重建、shell-slots 900ms 扇出、P-09/P-17 决策）；R24-8 plugin（O-1'/O-2'/O-3' 新观察）；R24-9 l10n（8 语/platform 6 语/LOC-24 等决策）；R24-10 keyboard（K24-01/02/04/05 等）。 
- **收口/构建**：7 新门禁登记（573 步/336 工具脚本/400 check/73 排除）；全量 **570 步、586 次调用、576 通过、10 项既有环境基线**；dead-code/design-tokens/settings-write 0；21 改动 `.ets` 编译 rc=0、0 error；default `58.741 s`、phone `20.057 s` 成功；`update-device` rc=0；覆盖安装后模型测试通过；身份 restore。
- **用户新要求（R25 方向）**：兼容插件及设置页插件设置分区体验接近原生控件；已启动只读性能专项审计（插件 surface / 设置页插件分区）并按热点分派实现。 
- **证据**：`dist/acceptance/20261218-r24-*`、`20261217-r24-lead/`、`20261217-r24-device/`、`20261217-plugin-install/`、`agent-tasks-r24/`。

### 2026-12-18 第 25 轮（续一百一十一）：兼容插件/插件设置页性能

- **用户新要求**：兼容插件（原版 DSH WebUI/ArkWeb）性能接近原生控件，包括设置页里的插件设置页面；仍由豆包 CLI 执行。两路只读审计：`20261218-r25-plugin-surface-performance-audit`（每表面加载 813KB 整份 WebUI；零第三方稳态 5 份整页/冷启 6 份；约 367 次/分钟快照轮询；切会话/插件面重载）与 `20261218-r25-settings-plugin-performance-audit`（切原生分区销毁插件 surface；设置打开 3 面并发冷启；800/900/4s 轮询）。 
- **实现（R25-2..7）**：R25-2 设置页第三方原版分区改为持久可复用 surface（惰性首开、原生/插件切换不清毁、`Visibility.None`+hiddenProbeSurface 隐藏不用 enabled(false)、预检 500ms、稳定导航 key）；R25-3 NativePluginSurface 切 section 后下一帧/140ms 快拍、全模式稳态 900ms→4s、隐藏停表、状态去重；R25-4 DomainSlot 自适应 800ms→4s（40s 稳态 @State 0 写/解析 0），快照签名去重；R25-5 hostcore `plugin-manager-slot` DOM 局部观察/缓存/去重/有界重试（client.js +473/-95）；R25-6 PluginsPane 零第三方无整页（3→0）、Worktree 隐藏页卸载；R25-7 零第三方硬门禁（按 `pluginManager/listBundles` 真实 enabled 第三方清单）使工作台/会话常驻整页 5→0、轮询→0，插件变化恢复，region surface 停表/4000ms 退避。 
- **收口/构建**：6 新门禁登记；全量 **582 步/598 次调用/588 通过/10 项既有环境基线**；dead-code/design-tokens/settings-write 0；8 改动 `.ets` 编译 rc=0；pack-core 重打成功（GNU tar；为既有 reveal-bridge 补丁变体放行已知 hash），容器 sha `c8664c8c…`/130.9MB，resfile 41/41、core-zip 校验通过；default `31.091 s`、phone `21.618 s` 成功；update-device rc=0；真机运行中 core archiveStamp 为新 sha（R25-5 生效）；身份 restore。 
- **真机可感**：`设置 → DevEco Code` 首次仍约 8 秒整份 WebUI 冷启；切到原生 `云同步` 再切回，0.8 秒内已显示完整设置内容、不再整页加载（常驻复用生效）。任意第三方 React 页面仍由 ArkWeb 承载，无法达到原生控件帧率；首次打开/共享 WebRuntime 需后续优化。 
- **仍开放**：首次打开冷启动、共享 WebRuntime/宿主注册清单 RPC、纯配置插件设置原生快速路径、详情页仍 4/3 整页、空可选槽 45s 等；零第三方 5→0 为代码/门禁静态审计，待干净 profile 真机复测。 
- **证据**：`dist/acceptance/20261218-r25-*`、`20261217-r25-lead/`、`20261217-r25-device/`、`agent-tasks-r25/`。

### 2026-12-18 第 26 轮（续一百一十二）：插件设置预热、详情扇出、主区 live 解耦

- **基线**：`codex/arkts-ui` @ `cf222bd0`。R26-1 设置首帧后 900ms 对真实存在的插件分区目录隐藏预热 R25-2 常驻原版插件 surface（保持同一 surface，无插件/隐藏/关闭取消，`Visibility.None`+hiddenProbeSurface，不用 enabled(false)）。R26-2 探针快照返回贡献掩码：item 详情固定 4→1+N（N≤3 非空出口）、bundle 3→N，空/隐藏槽不挂；旧页/掩码缺失回退 15；启停/升级使掩码失效重探。R26-3 主区新增 `DesktopMainLiveChannel`/`DesktopMainConversationHost`，流式 live-only 不再触发 Workspace build/静态派生/菜单重建/每拍 syncDraftSend；80+ 回调实例级复用、菜单/草稿缓存，`DesktopConversationPane.ets` 未改。 
- **只读审计**：R26-4 共享运行时：`pluginManager/listBundles`/`listPlugins` 无槽位贡献；宿主有 `dsh-client-modules.graph()` 可新 RPC；设置首开 3 份整页并发（自举A/预检B/正文C）可合到 1；ArkWeb 预热接口对 127.0.0.1 收益低、短保活需工作台级持有。R26-5 原生快速路径命中率低：当前只有 `command-launcher` 有完整 schema，cost-meter 六页签不可替换，pet/skins/plugin-health/assistants/deveco-code 无 settings schema；通用契约需先补 module 映射与纯配置证明。 
- **收口/构建**：3 新门禁；全量 **588 步/604 次调用/594 通过/10 项既有环境基线**；check-gate-inventory 591 步/345 脚本/409 check；dead-code/design-tokens/settings-write 0；5 改动 `.ets` 编译 rc=0（仅既有 app_name 基线）；default `29.507 s`、phone `20.732 s` 成功；update-device rc=0；身份 restore。 
- **真机**：设置打开后等待约 12 秒（预热已运行）再点 DevEco Code，0.8 秒显示「华为账号」完整页；R25 首次点击约 8 秒。若在预热完成前立即点击仍可能见加载态；预热将成本前移、不增加总冷启。R26-2/3 仅门禁/编译，未做真机详情/流式测量。 
- **仍开放**：设置首开 3→1 共享面、宿主 client 清单 RPC、关闭设置短保活、插件表面跨会话/页签复用、详情多非空出口仍各一整页、任意第三方 React 不能达原生帧率。 
- **证据**：`dist/acceptance/20261218-r26-*`、`20261217-r26-lead/`、`20261217-r26-device/`、`agent-tasks-r26/`。

### 2026-12-18 第 27 轮（续一百一十三）：设置首开共享探针 + Timeline/推理稳定 key

- **基线**：`codex/arkts-ui` @ `1838e425`。R27-1 设置首开共享探针：hostcore settings 快照增加只读 `domainRegistry`（17 槽，复用 `domainRegistrySnapshot`），SURF 解析/回调 `onDomainRegistry`；C（R25-2/R26-1 常驻/预热 surface）同时回传 sections/sidebarSlots/sidebarPanelSlots/forgeReview，SettingsPane 用其喂原生域槽而不挂 B，Workspace 在 C 在场/宽限期时不挂 A；回退（C 丢失/未回报）按 2s、400ms、8s 恢复 A，C 无域注册表/超时恢复 B；零第三方 C/A/B 均 0。R27-2 Timeline 行/子报告/标尺结构签名 + `TimelineTaskLive`/`TimelineReportLive` 代理，进度 tick 不换 key/viewRevision，文字仍实时更新。R27-3 transcript key 去掉 `process.version`/`showReasoning` 等，非结构更新复用 cell 原地改 row/清 response + `transcriptRowRevision`，推理头按钮稳定 id/key。 
- **收口/构建**：3 新门禁；全量 **594 步/610 次调用/600 通过/10 项既有环境基线**；check-gate-inventory 597 步等；dead-code/design-tokens/settings-write 0；7 改动 `.ets` 编译 rc=0（仅既有 app_name 基线）；core 重打成功 sha `0755873d…`/130.9MB，resfile 41/41、core-zip 校验通过；default `40.349 s`、phone `19.422 s`；update-device rc=0；身份 restore。 
- **真机**：设置打开预热后再点 DevEco Code 约 1s 出现完整华为账号页；关闭重开立即滚动点击约 6.98s（C 冷启仍在）。3→1 为代码/门禁静态证据；R27-2/3 仅门禁/编译，未真机测进度/推理焦点。首击未开设置、第二击正常（可能窗口稳定前，未确认回归）。 
- **仍开放**：C 冷启约 7s；M2 宿主 `dsh-client-modules.graph()` RPC + rev 缓存（稳态 0 隐藏页）、M3 关设置后保活/预热池；原生快速路径命中率低；多非空出口整页等。 
- **证据**：`dist/acceptance/20261218-r27-*`、`20261217-r27-lead/`、`20261217-r27-device/`、`agent-tasks-r27/`。

### 2026-12-18 第 28 轮（续一百一十四）：设置关闭保活池 + 宿主 client manifest RPC

- **基线**：`codex/arkts-ui` @ `b216620b`。R28-1 新 `DesktopSettingsSurfacePool.ets` 将设置原版 surface 的 ComponentContent 在关闭 bindSheet 后隐藏停放 45s（可配 5–120s），停放时 `poolParked` 使预热/域预检/兜底停表，`canMeasureDocument=false/stop`，不用 enabled(false)；重开复用同 content（报告 attach/loadUrl=0）；超时/隐藏/换宿主/owner 变化/插件启停升级/零第三方/内存压力/Web 设置跳转/销毁等释放并清理；保留 R27-1 A/B 回退与零第三方。首开前工作台级后台预热因 ArkWeb 在 bindSheet overlay ComponentContent 树中、不能迁移到工作台页面树且另起会多第二份整页，未实现。R28-2 host `@deepseek-ai/dshm-surface-manifest` 插件提供 owner-only Typert 远程 `dshmSurface/manifest`（`clientModules.graphFor(undefined)`，`{rev,release,hasThirdPartyClient,thirdPartyClientIds,clientEntries(不含url/凭据),batches}`），注册 pack-core 与 ondevice patch；未接 native。R28-3 只读给出 native 接线/rev 缓存/失效矩阵/T1–T6 方案。 
- **收口/构建**：2 新门禁；全量 **598 步/614 次调用/604 通过/10 项既有环境基线**；check-gate-inventory 601 步/350 脚本/414 检查；dead-code/design-tokens/settings-write 0；改动 `.ets` 仅 Workspace 既有 app_name 基线；core 重打成功 sha `c0cdebf7…`/130.9MB，resfile 41/41、core-zip 校验、manifest RPC gate 通过；default `25.784 s`、phone `17.325 s`；update-device rc=0；身份 restore。 
- **真机**：进入插件设置→关闭→45s 内重开并点 DevEco Code，点击后 1.5s 见华为账号页（R27 无池冷开立即点约 6.98s）；未直接读 attach 计数；首次打开/工作台级预热仍缺。R28-2 未 native 接线，未做真机 RPC/p95。 
- **仍开放**：M2 原生接线（dshcompat endpoint、rev 缓存、按 rev 跳过整页探针）、工作台级首开预热/首次打开 C 冷启、原生快速路径低命中；任意第三方 React 不能达 ArkUI 原生帧率。 
- **证据**：`dist/acceptance/20261218-r28-*`、`20261217-r28-lead/`、`20261217-r28-device/`、`agent-tasks-r28/`。

### 2026-12-18 第 29 轮（续一百一十五）：M2 manifest RPC native 接线/rev 缓存 + 复核修复

- **基线**：`codex/arkts-ui` @ `dd79b6f0`。R29-1 M2 native：新 dshcompat `SurfaceManifestEndpoint`（`dshmSurface/manifest`）+ `DesktopSurfaceManifest.ets`（双层 ok、schema/字段白名单、无 url/凭据）+ `DesktopSurfaceCache.ets`（`v1|`、≤8192B、host+rev+release 匹配）；SURF `DesktopSurfaceProbeReport`/`onProbeSnapshot` 共享探针权威快照；Workspace manifest 优先、2s 超时/失败回退旧 listBundles 启发式，rev 命中（记录齐备）不挂 A/P，未命中单轮 12s 刷新/800ms settle 才写盘，插件变更/换 host/零第三方失效清缓存；SettingsPane 域镜像。R29-2 只读复核发现 P1（未访问插件分区预热 C 停放被 suspend 残留 sharedDomainRegistryLive、B 兜底不 arm）+ P2（Timeline reset proxy 未预填 taskKeyCache、池复用失败 catch settingsSharedProbePresent 未复位）。R29-3 已修：停放保留同 C 实例/代次；非原实例清 live+arm 12s；reset 前预填 keys；catch 调 beginSettingsSharedProbeWindow。 
- **收口/构建**：2 新门禁；清理回放 602 步/618 次调用/607 通过/11 非零（10 环境基线 + gen-oss-notices 未同步）；已执行 `gen-oss-notices` 并 `--check` 通过，未重跑全量；R29 零新增失败；check-gate-inventory 605 步/352 脚本/416 check；dead-code/design-tokens/settings-write 0；改动 `.ets` 仅既有 app_name 基线；core 沿用 R28 `c0cdebf7…`；default `23.804 s`、phone `19.269 s`；update-device rc=0；身份 restore。 
- **真机**：安装启动正常；DevEco 登录/profile 保留；首次设置插件页加载仍较久，M2 rev 命中稳态隐藏整页 0 未直接量到；R29-3 修复未逐项真机复测。 
- **仍开放**：M2 真机缓存命中/回退验证、工作台级首开预热、原生快速路径低命中、任意第三方 React 非原生帧率。 
- **证据**：`dist/acceptance/20261218-r29-*`、`20261217-r29-lead/`、`20261217-r29-device/`、`agent-tasks-r29/`。

### 2026-12-18 第 30 轮（未合并，已回退）：工作台覆盖层预热首次打开实验

- 目标仍是消除首次打开设置插件页的 C 冷启（R29 真机首次仍慢）。豆包实现 `DesktopSettingsOverlay` 工作台级覆盖层（非 bindSheet），在真实第三方兼容清单存在时 1.2s 空闲后挂一份 `Visibility.None` 隐藏根预热 C，用户首次打开直接显示并复用；同时 R30-2 回归审计又驱动 R30-3 修了插件接口零第三方 WebUI/双整页、缓存超时抑制、K24-02/K24-04 等。
- **真机失败**：R30 构建（07:33）打开新覆盖层后背景半透明透出会话/终端，DevEco Code 长时间加载后显示“插件设置页加载失败，请重试”。随后 R30-5 默认禁用 overlay 预热并回退 bindSheet，但插件设置页仍加载失败；说明 R30-3 对 SettingsPane/Workspace 的耦合改动也有回归。不能发布。已把 R30 未提交改动归档到 `dist/acceptance/20261217-r30-lead/rollback-source/`（patch + 新文件），`git restore` 回 R29 工作树，重建并覆盖安装 R29 到平板；R29 真机重新验证设置正常、DevEco Code 页面可显示。
- **结论/教训**：隐藏 `Visibility.None` 子树内的 ArkWeb 预热不可依赖，工作台覆盖层重宿不可直接上线；R30-3 的跨插件接口/C 共享改动与插件详情加载耦合，不能一次性大改后直接发布，必须独立小步验证。R30 不新增提交，HEAD 仍为 R29 `388e2166`，真机当前 R29。后续若要修更安全的 R30-3 项，应拆开重做并逐项真机回归。

### 2026-12-18 第 31 轮（续一百一十七）：安全小步重做 R30 项并真机回归

- **基线**：R29 `388e2166` + R30 回退文档 `477c8f64`。R31-1 Workspace 安全项：刷新超时/不完整不再永久标已验证，1.5s 后同 rev 最多补 2 轮（设置打开期间不耗预算、关闭时 resume），耗尽才 degraded；K24-02 侧栏根槽接管时条件 `focusable(!ready)/tabIndex(-1)/accessibilityLevel(no-hide-descendants)`；K24-04/F5 顶层槽层/壳层进模态隔离容器，外目录/账号引导/向导保留在外；#7 fallback 晚到 presence 不回撤 A；#8 closeBindSheet 拒绝后重排 2s 窗口。R31-2 **只改 SettingsPane**：plugin interface WebUI 条件 `pluginCompatible` 控零第三方；interface WebUI 与常驻 C 互斥（普通 `plugin-section:*` 的 preset/C 路径不改），独立宿主接 sharedProbe/hiddenPoll/domain/poolParked，切换时递增 serial；R31-3 Timeline prune caches（taskRowKeys/taskRowKeyStructures/reportRowKeys/reportRowKeyStructures/reportViews）防只增不删，保留进度 tick live proxy/稳定 key。
- **收口/构建**：3 新门禁；全量 608 步/624 次调用/614 通过/10 环境基线（R31 引入 0）；check-gate-inventory 611 步/355 脚本/419 check；dead-code/design-tokens/settings-write 0；改动 `.ets` 仅既有 app_name 基线；default `22.742 s`、phone `20.218 s`；update-device rc=0；身份 restore。
- **真机**：旧 bindSheet 路径正常；DevEco Code 完整原版设置页显示（`01-deveco.png`），R30 的插件页加载失败回归未复现，说明 R31-2 隔离改动未破坏普通 plugin-section。R31-1/R31-3 仅门禁/编译，未逐项真机。
- **仍开放**：首次打开 C 冷启约数秒（隐藏 overlay 路线已否决）、M2 rev 命中隐藏页数未直接量、原生快速路径低命中、任意第三方 React 非原生帧率；R30-2 的 P3 #10 导航 key 未改。
- **证据**：`dist/acceptance/20261218-r31-*`、`20261217-r31-lead/`、`20261217-r31-device/`、`agent-tasks-r31/`。

### 2026-12-18 第 32 轮（续一百一十八）：剩余焦点修复 + UI 1:1 安全小改 + 首开/视觉审计

- **基线**：`codex/arkts-ui` @ `ed625dcd`（R31）。R32-1 F3/F4：`DesktopOriginalSkin` 隐藏 1vp 采样 Web 补 `focusable(false)/tabIndex(-1)`（根也不可聚焦，不 enabled(false) 冻结）；Schedule `closeDetail` 只有在无原行时才把列表容器纳入候选，原行先 `scrollToIndex(CENTER)` 再逐帧聚焦（保留 R23-15 两栏/还焦/Escape）。R32-2 设置导航 nav key 改为 host 作用域+行类别+id（同 host 图标/注册表刷新稳定，换 host 清 hover/chip 并重建）。R32-5 安全 UI 1:1：插件接口分段控件轨道 120vp 两段等宽/选中 0.5px 描边+`elevation-soft`/禁用段 0.4；设置 header 两按钮 focusBox、在 WebUI 打开自绘 hover wash/HoverEffect.None；导航 focus/selected index 按完整行模型（sections+pluginIndex）；顶部 padding 12→10、接口头左右 20→24（紧凑 16）；零第三方空态移入正文、Web 段禁用 0.4 并跳过漫游；兼容模式两按钮 Normal（仅一部分 #4）。
- **收口/构建**：3 新门禁；全量 614 步/630 次调用/604 通过/10 环境基线（R32 引入 0）；check-gate-inventory 617 步/358 脚本/422 check/73 排除；dead-code/design-tokens/settings-write/startup 0；4 `.ets` 编译 0 errors；default `51.284 s`、phone `19.529 s`；update-device rc=0；身份 restore。
- **真机**：应用非全屏窗口，动态定位设置（352,634）点击正常打开；滚动并动态点 DevEco Code（814,1506），等待 15s 后找到「华为账号」heading，完整插件设置页显示（`03-deveco.png`），R30 加载失败未复现。R32-1/2/5 其余小项仅门禁/编译，未逐项真机。
- **只读审计**：R32-3 首开替代建议（不做任何 Visibility.None 预热；先做页面树 overlay 仅可见态诊断、通过才试 opacity(0) 预热；DevEco Code 专用原生页需先解决 `/api/deveco-code/*` 同源授权，约 2–4 天）；R32-4 UI 1:1 剩余 Top10：#1 插件分区 C 重复 selectorRow、#2 插件接口双级头+互斥卸载再冷启、#4 其余遗留胶囊按钮、#10 市场双实现待决策；#3/#5/#6/#7/#8/#9 已做。
- **仍开放**：首次 C 冷启、M2 真机隐藏页数、原生快速路径低命中、任意第三方 React 非原生帧率、R32-4 #1/#2/#4/#10。
- **证据**：`dist/acceptance/20261218-r32-*`、`20261217-r32-lead/`、`20261217-r32-device/`、`agent-tasks-r32/`。

### 2026-12-18 第 33 轮（续一百一十九）：默认胶囊按钮批量对齐 + 嵌入设置隐藏重复原生 chrome

- **基线**：`codex/arkts-ui` @ `1bf93c00`（R32）。R33-1 设置/弹层/云同步/模型/插件字段等 15 个文件 84 个 Button 中修 54 个缺省胶囊（31 个审计明列 + 23 个同形态），保留 4 个设计胶囊/图标；已有高度/圆角/样式/focusBox/事件不变（登录华为账号仍 34 高）。R33-2 `DesktopNativePluginSurface` 8 个普通矩形按钮补 `ButtonType.Normal`（C 失败卡重试等）；分区 chip 原已 Normal。R33-4 新增 `@Prop embeddedSettingsHost`，设 settings 原版 C/插件接口 WebUI 支传 true，`build()` selectorRow 条件追加 `&& !embeddedSettingsHost`；其它宿主默认仍显示，不动 C/hostcore/JS；消除 DevEco Code 分区内重复的“原始插件设置/重新载入/分区 chips”原生外壳与插件接口双级头。R33-3 只读确认 selectorRow 是 ArkUI 原生外壳（非 WebUI DOM），共享 C 去互斥重载的方案 B 留 lead 决策。
- **收口/构建**：3 新门禁；全量 620 步/636 次调用/626 通过/10 环境基线（R33 零新增失败）；inventory 623 步/361 脚本/425 check；dead-code/design-tokens/settings-write 0；16 `.ets` 编译 0 errors；default `32.325 s`、phone `15.498 s`；update-device rc=0；身份 restore。
- **真机**：设置 bindSheet 正常打开（首次点击未开，重试成功）；动态点击 DevEco Code 后找到「华为账号」heading（y572，较 R32 y827 上移），截图 `03-deveco.png` 证实重复“原始插件设置”头/chips 消失、正文完整显示；R33-1/2 按钮圆角未逐个真机测。
- **仍开放**：首次 C 冷启、R32-4 #2 方案 B（共享 C 去互斥重载）、#4 个别豁免/其它文件胶囊、#10 市场双实现、M2 真机隐藏页数、原生快速路径低命中、任意第三方 React 非原生帧率。
- **证据**：`dist/acceptance/20261218-r33-*`、`20261217-r33-lead/`、`20261217-r33-device/`、`agent-tasks-r33/`。

### 2026-12-18 第 34 轮（续一百二十）：全仓按钮 Normal 批量清理 + 半径回归修复

- **基线**：`codex/arkts-ui` @ `3e9ebf1f`（R33）。R34-1 全仓 168 个含 Button 的 `.ets` 共 738 按钮：64 文件 235 处补 `ButtonType.Normal`；71 处设计豁免（图标/Pill/圆形/星期药丸/快捷键载体），14 处既有 Circle 白名单；R33-1/R33-2 保持。R34-2 只读审计发现 P1：R33-1 54 个 Normal 中 51 个未显式 borderRadius（Normal 默认 0 → 从胶囊变直角）；R34-3 修复 244 处半径（Radius.M 221/Radius.S 23，73 files），保留既有半径 53 处，豁免 69 条/71 处未改；R33-1 回归闭合。R34-2 另指嵌入 C 缺 reload/STATE_UNAVAILABLE 重试/notice 与插件接口 WebUI 缺分区 chips（仍开放）。
- **收口/构建**：2 新门禁；全量 624 步/640 次调用/630 通过/10 环境基线（R34 零新增失败）；inventory 627 步/363 脚本/427 check；dead-code/design-tokens/settings-write 0；78 改动 `.ets` 编译 rc=0（仅既有 Workspace app_name 基线）；default `34.989 s`、phone `19.178 s`；update-device rc=0；身份 restore。
- **真机**：设置账号页「查询用量」「充值」为圆角矩形（`01-settings.png`）；滚动点击 DevEco Code 找到「华为账号」heading（y572），`02-deveco.png` 无重复 chrome、正文正常；R30 overlay 失败未复现。其余新增半径未逐个真机。
- **仍开放**：首次 C 冷启、方案 B 共享 C、R34-2 嵌入 C 缺 reload/notice/重试与插件接口 WebUI 缺 chips、R32-4 #10 市场双实现、部分旧 Normal 无显式半径（报告 27 处受检内+10 外）、M2 真机隐藏页数、原生快速路径低命中、任意 React 非原生帧率。
- **证据**：`dist/acceptance/20261218-r34-*`、`20261217-r34-lead/`、`20261217-r34-device/`、`agent-tasks-r34/`。

### 2026-12-18 第 35 轮（续一百二十一）：嵌入 C 恢复重载/回执/重试 + 插件接口 chips + 旧 Normal 半径收尾

- **基线**：`codex/arkts-ui` @ `c96bf42f`（R34）。R35-1 `DesktopNativePluginSurface` 新增 `embeddedRecoveryHost`/`reloadToken` Watch（触发 reload），`STATE_UNAVAILABLE` 纳入重试按钮（shellStateCard/statusOverlay），`applyPresetSection` 拒绝/异常写 notice + 嵌入紧凑回执；SettingsPane 给嵌入 C 加紧凑「重新载入」工具条（Normal/Radius.M/focusBox/a11y，不显示重复 title/chips），插件接口 WebUI 支当第三方分区≥2 时显示分区 chips + reload，并传明确 `presetSection`（优先已选，否则首分区），embeddedRecoveryHost=true；保留 R31-2 互斥/两挂载点/零第三方/selectorRow 隐藏。R35-2 剩余旧 Normal 37 处置：13 补半径（M 8/S 5）、8 已有 `.border({radius})` 保留、16 设计豁免；两个 R35-1 文件外剩余 0。
- **收口/构建**：2 新门禁；全量 628 步/644 次调用/634 通过/10 环境基线；inventory 631 步/365 脚本/429 check；dead-code/design-tokens/settings-write 0；11 `.ets` 编译 rc=0（仅既有 Workspace app_name 基线）；default `37.363 s`、phone `17.760 s`；update-device rc=1 但覆盖安装 OK（既有 exec 探测读数不可用 676→676）、Host HTTP 7150→7180、应用启动正常；身份 restore。
- **真机**：设置第二次点击成功；DevEco Code 找到「华为账号」heading（y635，因紧凑工具条下移），`02-deveco.png` 显示 header 右上「重新载入」、无重复 chrome、正文正常；notice/UNAVAILABLE 重试/接口 WebUI chips、R35-2 半径未逐项真机。
- **仍开放**：首次 C 冷启、方案 B 共享 C、R34-2 其他 P2、#10 市场双实现、M2 真机隐藏页数、原生快速路径低命中、任意 React 非原生帧率。
- **证据**：`dist/acceptance/20261218-r35-*`、`20261217-r35-lead/`、`20261217-r35-device/`、`agent-tasks-r35/`。

### 2026-12-18 第 36 轮（续一百二十二）：方案 B 单一 C 共享，插件接口 WebUI↔插件分区消除重载

- **基线**：`codex/arkts-ui` @ `b440c38e`（R35）。R36-1 按 R33-3 §4.4 实现方案 B：SettingsPane 只保留 1 处 `DesktopNativePluginSurface` 挂载，接口 WebUI 支删除第二宿主并内联渲染标题段/R35 chips/reload 工具条；新增 `pluginOriginalSurfaceActive() = pluginSectionActive() || pluginInterfaceWebSurfaceActive()`，`presetSection` 改 `pluginOriginalPresetSection()`，接口 WebUI 默认 `@first` 哨兵，由 DesktopNativePluginSurface `resolvedPresetSection()` 在目录到达后解析首分区，握手/文档开始脚本同步避免哨兵泄漏；`pluginSectionActive()` 语义不变。删除接口宿主种类与独立 serial 递增，接口支复用同一 C，共享探针 serving/covers/fallback 统一按同一 C，暖池/stopped/poolParked、R35 notice/reload/重试保留。11 个旧 gate 同步到新不变量（仅 1 挂载点/同 C/接口 WebUI 共用/零第三方 0/无第二宿主）。
- **收口/构建**：1 新门禁；全量 630 步/646 次调用/636 通过/10 环境基线（R36 引入 0）；inventory 633 步/366 脚本/430 check；dead-code/design-tokens/settings-write 0；2 改动 `.ets` 编译 rc=0；default `35.562 s`、phone `28.519 s`；update-device rc=0；身份 restore。
- **真机**：插件接口→原版 Web UI 显示 R35 分区 chips/reload，首次 C 冷启后正文完整（命令与技能配置）；在 interface WebUI 内点 DevEco Code chip，2s 内找到华为账号 heading；滚动左轨点 DevEco Code 导航行（814,1421）从接口切回普通插件分区，2s 内 heading（y635），无加载卡/整页冷启，方案 B 共享同一 C 生效。初进接口 WebUI 仍首次冷启（约十几秒后完成）。
- **未逐项真机**：零第三方 0 宿主、45s 暖池在接口 WebUI 停放/重开、插件启停、浅色、键盘/读屏、notice/UNAVAILABLE 重试（门禁/静态覆盖）。
- **仍开放**：首次 C 冷启（方案 B 不解决首次）、#10 市场双实现、M2 真机隐藏页数、原生快速路径低命中、任意 React 非原生帧率。
- **证据**：`dist/acceptance/20261218-r36-*`、`20261217-r36-lead/`、`20261217-r36-device/`、`agent-tasks-r36/`。

### 2026-12-18 第 37 轮（续一百二十三）：页面树可见态 overlay 诊断（临时真机通过，默认仍 bindSheet）

- **基线**：`codex/arkts-ui` @ `23a98255`（R36）。R37-1 新增 `DesktopSettingsOverlay.ets`：仅可见态页面树 overlay（打开设置时挂工作台根 Stack 最上层，关闭动画后整棵卸载；不建隐藏根/Visibility.None/opacity(0)/enabled(false)/后台预热/第二 C）；承载 `buildDesktopSettingsSurface(params)` 同一 SettingsPane、方案 B 单 C。背景固定不透明实底 `desktop_settings_surface`；焦点入口/3 次重试、Escape/遮罩关闭、DIALOG 读屏角色、底层整窗隔离。Workspace 条件路由+失败回退 bindSheet；SurfacePool 加 `DESKTOP_SETTINGS_VISIBLE_OVERLAY_ENABLED` 默认 false（bindSheet + R28 45s 暖池保留；overlay 关闭卸载无法安全复用暖池）。
- **诊断真机**：临时把开关置 true 构建/安装 rc=0、启动正常；设置页可见态 overlay 不透明实底、无 R30 透底；DevEco Code heading y594、插件设置正常。验证后恢复常量 false，重建并安装最终 default false；最终设备为 bindSheet+暖池（update-device rc=1 仅既有 exec 基线 678→678，安装 OK/Host 7244→7273，启动正常）。
- **收口**：新门禁 `check-settings-visible-overlay-r37`；全量 632 步/648 次调用/638 通过/10 环境基线；inventory 635 步/367 脚本/431 check；dead-code/design-tokens/settings-write 0；3 `.ets` 编译新增 error 0；最终 default `12.589 s`、phone `20.716 s`；诊断构建 default `21.570 s`；身份 restore。
- **结论/下一步**：可见态页面树 overlay 真机通过，页面树承载 settings 可行；下一步评估 opacity(0)/常驻 overlay 预热以解决首次 C 冷启；当前默认仍 bindSheet 保 R28 暖池。R30 的隐藏 Visibility.None 路线仍禁用。
- **证据**：`dist/acceptance/20261218-r37-*`、`20261217-r37-lead/`、`20261217-r37-device/`、`agent-tasks-r37/`。

### 2026-12-18 第 38 轮（续一百二十四）：opacity(0) 页面树 overlay 预热 + 透明停放 45s，首开不再等 C 整页冷启

- **基线**：`codex/arkts-ui` @ `f58c4fe4`（R37）。R38-1 默认启用 overlay（`VISIBLE_OVERLAY=true`、`OVERLAY_PREWARM=true`）：工作台可见+真实第三方兼容时空闲 1.2s 以 `opacity(0)` 预挂 R37 `DesktopSettingsOverlay`（根 transparent、hitTest None、focusable(false)/tabIndex(-1)/no-hide-descendants、非模态隔离；保持挂载非 Visibility.None/Hidden、无 enabled(false)、无第二 C），SettingsPane 900ms 预热同一 C；打开时同一 overlay/C 透明→可见；关闭原位透明停放 45s；超时/后台/换宿主/owner 变化/插件启停升级/零第三方/内存压力/销毁释放。`DesktopSettingsOverlay` visible=shown||closing，透明停放/预热 opacity0 且隐藏交互/a11y；R37 不透明实底/焦点/3 次重试/Escape/遮罩/DIALOG 保留。R38-2 同步 `check-zero-thirdparty-surfaces-r25` anchor；新 gate 登记。
- **收口/构建**：1 新门禁；全量 634 步/650 次调用/640 通过/10 环境基线；inventory 637 步/368 脚本/432 check/73 排除；dead-code/design-tokens/settings-write 0；3 `.ets` 新增 error 0；default `25.781 s`、phone `28.295 s`；update-device rc=0；身份 restore。
- **真机**：启动等待约 12s 后打开设置（自动点击偶发未触发、重试成功，历轮同样有），overlay 不透明正常；滚动点 DevEco Code（814,1548），6s 截图 `05-first-open-visible.png` 已显示 DevEco Code 标题与设置正文（“正在读取账号状态…”），不再出现整页“正在载入插件设置页…”冷启占位；账号数据仍异步，6s 内未等到“华为账号”heading。
- **未逐项真机**：早点击加载态、关闭 45s 内重开、透明停放期间底层可交互/Tab/读屏隔离、零第三方不预热、后台释放（门禁/静态覆盖）。
- **结论/下一步**：opacity(0) 页面树 overlay 预热真机可行，首次打开不再等待整份 C 冷启；默认 true，若发现交互/暖池回归可两开关单行改 false 回 R37 bindSheet。
- **证据**：`dist/acceptance/20261218-r38-*`、`20261217-r38-lead/`、`20261217-r38-device/`、`agent-tasks-r38/`。

### 2026-12-18 第 39 轮（续一百二十五）：修 R38 透明预热触摸/键盘隔离 P1 + 嵌入 C padding/focusBox

- **基线**：`codex/arkts-ui` @ `efa5bee6`（R38）。R39-1 只读审计发现 P1：透明 prewarm/parked 根 `HitTestMode.None` 不阻止子节点命中（遮罩/按钮吞点击、穿透或误触），根 `focusable(false)/tabIndex(-1)` 不阻止子节点获焦。R39-2 修复：透明态根/面板/遮罩动态 `HitTestMode.BLOCK_DESCENDANTS`（API 20+），overlay 根 `Stack.focusable(overlayVisible())` + SettingsPane 根按透明休眠信号 focusable(false) + BLOCK_DESCENDANTS；不 enabled(false)/不改变 Visibility。P2：bindSheet fallback 前释放残留 overlay；停放信号令域槽 domainPanelVisible=false 停 4s/1s 预检；overlay 移到 onboarding/外部目录之前并排除更高模态；45s 停放超时释放后可空闲重排预热；legacy RPC 失败 fail-open 仅放行功能 UI（confirmed=false），真实 `pluginCompatibleConfirmed` 才允许隐藏 C 预热/停放。默认两开关恢复 true。R39-3 嵌入 C 正文加 24vp（紧凑 16）左右/底部 padding，R35 notice 去重复水平 padding；R39-4 SettingsPluginFields/FolderPicker/AboutPanel/ConnectPane 9 个按钮补 `.focusBox(desktopFocusBox()).focusOnTouch(false)`。
- **收口/构建**：3 新门禁；全量 640 步/656 次调用，10 项既有环境基线失败（R39 零新增）；inventory 643 步/371 脚本/435 check/73 排除；dead-code/design-tokens/settings-write 0；9 `.ets` 编译 rc=0（仅既有 app_name 基线）；default `1m4.830 s`、phone `21.294 s`；update-device rc=0；身份 restore。
- **真机**：启动等约 12s 后**单次点击设置即开**（R38 要多次重试），overlay 不透明正常；点 DevEco Code 6s 仍加载、再等 12s 显示完整账号/额度/模型 1 个，并见 24vp padding（正文与原生卡片对齐/右侧不裁）；关闭后约 1s 再次单击设置即开，复现同一 overlay/C 暖实例（45s 停放复用）。confirmed 门禁后的预热 timing 是否 12s 足够需进一步打点（R38 未加 confirmed 时 12s 后首开已显示正文；R39 首开仍加载约 18s）。
- **未逐项真机**：透明态 Tab/Enter 隔离、零第三方不预热、后台释放、R39-4 focusBox；门禁/静态覆盖。
- **仍开放**：预热 timing/confirmed RPC 延迟、插件账号数据 API 延迟、首开仍可能落在预热完成前；#10 市场双实现、M2 真机隐藏页数、原生快速路径低命中、React 非原生帧率。
- **证据**：`dist/acceptance/20261218-r39-*`、`20261217-r39-lead/`、`20261217-r39-device/`、`agent-tasks-r39/`。

### 2026-12-18 第 40 轮（续一百二十六）：预热时序打点/confirmed 加速 + 按钮高度字号 1:1 + 回归审计

- **基线**：`codex/arkts-ui` @ `2afbcc75`（R39）。R40-1：onPageShow 链路未就绪时 manifest `defer/reuse`，link-ready 立即补查；confirmed 后 80ms 短延迟排程（保留旧 1200ms 常量）；新增 bounded `DshSettingsPrewarm` 日志（workspaceReady/manifest.defer/reuse/start/ok/confirmed/legacy/timeout/prewarm.arm/fire/mount/overlay.open/close/park/unmount/release/c.prewarm.arm/c.warm.mount；无 URL/token/用户数据）。R40-2：10 `.ets` 里 41 个 R33-1 Normal 目标补齐显式 height+fontSize（29 缺 height→0、33 缺 fontSize→0；8 个既有值保留；md 36/14，sm 28/13，平台 34/14 保留）。R40-3 只读：无新 P1；P2-1 `onDomainPanelVisibility(true)` 在停放期可复活域轮询、P2-2 账号引导/外目录/插件壳关闭后未重排预热；#10 建议接受市场双轨，可选 S1 保活 manager slot 消除占位跳动。
- **收口/构建**：2 新门禁；全量 644 步/660 次调用，10 项既有环境基线失败（R40 零新增）；inventory 647 步/373 脚本/437 check/73 排除；dead-code/design-tokens/settings-write 0；13 `.ets` 编译 rc=0（仅既有 app_name 基线）；default `36.697 s`、phone `23.538 s`；update-device rc=0；身份 restore。
- **真机**：覆盖安装启动后等待预热；hilog 未捕到 `DshSettingsPrewarm` 标记（缓冲区/级别），未从 hilog 读时间线。之后动态定位设置（560,696）**单次点击即打开 overlay**，账号页按钮 md 高度/字号可见；滚动动态点 DevEco Code（996,1595），**3s 内找到华为账号 heading**，C 预热文档已加载（R39 等待 12s 首开仍约 6s+12s）。P2-1/P2-2/授权外按钮未修。
- **仍开放**：R40-3 P2-1/P2-2、R40-2 授权外按钮、预热日志未实测捕获；#10 市场双轨建议接受可选 S1、M2 真机隐藏页数、原生快速路径、React 非原生帧率。
- **证据**：`dist/acceptance/20261218-r40-*`、`20261217-r40-lead/`、`20261217-r40-device/`、`agent-tasks-r40/`。

### 2026-12-18 第 41 轮（续一百二十七）：R40 P2 收口、市场 slot 保活、剩余按钮度量、完成度终审

- **基线**：`codex/arkts-ui` @ `2a5c5abf`（R40）。R41-1：SettingsPane 透明预热/停放/暖池统一休眠判据，休眠期 onDomainPanelVisibility(true) 不复活域槽、域槽/域注册表/隐藏 C 轮询停表、解除后 resume；模态关闭后 prewarm.opportunity 补排（核对已存在并锁门禁）；tryOpenVisibleSettingsOverlay 快照失配释放后同 tick return false 回 bindSheet，不再重挂。R41-2：市场 stock discover slot 提升到 PluginsPane 生命周期内保活（首次进市场才挂、切页签/进详情不卸载、隐藏 Visibility.None/HitTest None/hiddenProbeSurface/poolParked 停表，离开 Pane 释放；4 次进市场挂载/整页初始化/占位替换 4→1，零第三方仍 0 WebView）；R41-3：全仓剩余 253 个 Normal 按钮（79 `.ets`）补 height/fontSize（both-md108、font-only119、height-only26；R40 授权外 PiAi/Core/Schedule/tablet 等），仍缺 234（含排除文件 67/不确定/图标/Pill/动态），仅安全项；R41-4 只读终审：无开放 P1，唯一 P2 由 R41-1 修复，核心目标实质达成，P3/平台限制记接受/backlog。接受项：市场双轨（第三方 stock discover/零第三方 native Discover，S1 保活已做）、嵌入 C gutter 滚动死区（24vp）与 600px 媒体断点/浮层视口内移（与 stock .options 列宽同口径）、已有显式 30/32/34 平台按钮尺寸、DshSettingsPrewarm 日志尚未成功真机捕获、时间/账号 API 异步延迟等。
- **收口/构建**：3 新门禁；全量 650 步/666 次调用，10 项既有环境基线失败（R41 零新增）；inventory 653 步/376 工具/440 check/73 排除；83 `.ets` 编译 0 新增错误（仅既有 Workspace app_name 基线）；default `1m1.651 s`、phone `26.903 s`；update-device rc=0；身份 restore。
- **真机**：R41 安装启动后自动点击设置最初多次未开（`01-03` 截图仍工作台），hilog 显示 overlay parked→timeout release→prewarm.arm/fire/mount（t≈103.7s）后单击设置即打开 overlay（`05-after-delayed-prewarm.png`）；随后 Escape 关闭、2s 后单击设置即打开同一 overlay/C（`06-reopen-after-park.png`）。最终点击/重开正常，但首次未开与预热/停放时序需继续打点；R41-1 关闭模态重排/停放缩放轮询/S1 保活/按钮暗浅未逐项真机。
- **证据**：`dist/acceptance/20261218-r41-*`、`20261217-r41-lead/`、`20261217-r41-device/`、`agent-tasks-r41/`。

### 2026-12-18 第 42 轮（续一百二十八）：用户反馈设置页失去沉浸光感——恢复玻璃材质并修 opening click 立即关闭

- **根因**：R37 overlay 为规避 R30 `systemMaterial` 透底，改成 `.backgroundColor(desktop_settings_surface)` 不透明实底并去掉 bindSheet 的 `systemMaterial`；R38–R41 默认 overlay 后用户体验不到原沉浸光感。R42-1 新增 platform `settingsGlassMaterial(tint)`（THICK/materialColor；API<26/不支持返回 undefined）并新增 base/dark `desktop_settings_colors`；Overlay 材质可用走独立底层 `.systemMaterial(this.panelMaterial)`（不叠 backgroundColor/border/shadow），不可用走 85% 主题 tint（#D9FFFFFF/#D92C2C2E）+ `backdropBlur(12)` + 0.5px hairline + prominent 阴影；承载同一 SettingsPane/C 透明叠在玻璃层上，圆角/裁切/appear/scale 同步。R37/R38 旧 OPAQUE 断言同步为 GLASS。
- **R42-3**：真机 hilog 发现打开设置的同一点击被新 overlay 遮罩当点击外部（`overlay.close byUser=1`→`overlay.park`）；新增 300ms 遮罩点击冷却（每次 shown 翻真/复用刷新、翻假撤防、Escape 150ms 旁路），不永久禁用遮罩；新 gate check-open-click-backdrop-r42。
- **收口/构建**：2 新门禁；全量 654 步/670 次调用，10 项既有环境基线失败（R42 零新增）；inventory 657 步/378 工具/442 check/73 排除；3 `.ets` 编译 0 error；最终 default `27.679 s`、phone `24.525 s`（初版材质 default 56.512s/phone 27.457s）；update-device rc=0；身份 restore/手工恢复 QA identity（备份被并发覆盖，git restore 到默认）。
- **真机**：R42-3 最终构建安装启动等待 20s，点击设置（560,696）后 1.5s 截图 `03-settings-glass-final.png`：设置保持打开、面板半透明模糊（可透见底层会话环境色、文字仍可读）；本机 `isImmersiveMaterialSupported()=false` 走 blur+tint 回退；THICK 真材质分支需支持设备再验。
- **风险/调优**：85% tint 透出 15%；若过透可将 base/dark tint 改 #E0/#E6 并同步 R42 gate；点外关闭冷却后/Escape 已门禁未逐项真机。
- **证据**：`dist/acceptance/20261218-r42-*`、`20261217-r42-lead/`、`20261217-r42-device/`、`agent-tasks-r42/`。

### 2026-12-18 第 43 轮（续一百二十九）：用户反馈 R42 仍透明——默认回 bindSheet 沉浸材质

- **用户反馈**：“设置页还是没有沉浸光感，现在变透明了”。R42 overlay 在本机 `isImmersiveMaterialSupported()=false` 的 85% tint+backdropBlur 仍偏透明，不如原生 bindSheet 材质。
- **决策/改动**：`DesktopSettingsSurfacePool` 两个开关改为默认 **false**（`VISIBLE_OVERLAY=false`、`OVERLAY_PREWARM=false`）：默认回到 bindSheet + R28 45s 暖池，恢复原设置页沉浸外观；overlay/R38 prewarm/R39 isolation/R42 glass/open-click guard 全部保留在开关后。R43-1 同步 `check-settings-overlay-prewarm-r38`/`check-overlay-isolation-r39`/`check-settings-immersive-r42` 从“必须 true”改为“默认 false”；显式开启时原约束仍被检查；新 gate `check-settings-bindsheet-default-r43` 锁默认/门禁。
- **构建/真机**：default `34.887 s`、phone `22.138 s`；update-device rc=0（Host 7460→7469）；等约 12s 后单击设置（560,696）2s 截图 `20261217-r42-bindsheet/01-settings-bindsheet.png`：bindSheet 设置正常打开，较原 R42 overlay 更实/更沉浸、底层文字不明显透出；登录/profile 保留；身份 git 恢复默认。
- **收口**：全量 **656 步/672 次调用，10 项既有环境基线失败（R43 零新增）**；inventory 659 步/379 工具/443 check/73 排除；只改开关与 gate，未改 `.ets` 业务。
- **取舍**：首开性能退回 bindSheet 冷启/暖池；overlay prewarm 暂默认关闭，后续只在能真正复现沉浸材质的设备/方案上再评估。
- **证据**：`dist/acceptance/20261218-r43-*`、`20261217-r42-lead/`、`20261217-r42-bindsheet/`、`20261217-r43-device/`。

### 2026-12-19 第 51 轮（新目标第 1 轮，续一百三十）：通用插件兼容层 T1–T3、轻量设置入口初版、UI 圆角/颜色包

- **R50 只读审计**：通用兼容层双车道（声明式 schema + DOM 语义镜像）、DOM→ArkUI 可行性、当前默认性能审计（轻量设置入口可裁剪 client 图约 119 entries/15.62MB→20–29/4.99–6.26MB raw，另语言行会起第二份整页）、当前 UI 1:1 新发现 Top20。报告 `dist/acceptance/20261219-r50-*`。
- **R51 实现**（9 任务并发）：T1 schema 通用字段/结构化编辑器（`Settings.ets` 通用 schema 投影、`PluginStructEditor.ets`、`SettingsPluginFields` directGroup；不自动路由 plugin-section）；T2 `CompatUiProtocol.ets`/`CompatNodeView.ets`/`CompatMirrorSurface.ets`（CompatUI v1 DTO/校验/上限、节点渲染器、默认关）；T3 hostcore `compat-ui.js` + client.js 最小接入（同源语义树/diff/真实事件/懒订阅，不重复 proxy；legacy 默认关）；lite `hostcore/plugins/dshm-settings-lite`（route `/__dshm/settings-lite`、clientModules.graphFor 裁剪子图、settings.section.view 转发 factory）+ `DesktopSettingsLite.ets`/SettingsPane/NativeSurface 8s/FAILED/401 回退（默认 `DESKTOP_SETTINGS_LITE_ENABLED=false`）；UI 修复包 A/B/C/E/G（通用设置标题/卡片/间距、账号/远程卡 token+warning、市场 Pill/搜索/工具条、安装弹窗取消钮/回到底部/云同步模态、CUA/CoT/Voice/Timeline 卡片/圆角/描边/间距）。9 新门禁登记。
- **收口/构建**：核心重打 sha `a866ba32…`/131.0MB（新 lite 插件+compat-ui.js）；resfile 41/41、core-zip、OSS notices 重生成检查通过。pack-core 前全量 674 步/690 调用，664 步通过/10 环境基线（R51 零新增）；inventory 677 步/388 脚本/452 check；21 `.ets` 编译 0 errors。lite 临时开启构建 default 50.236s/phone 21.667s，Host 7552→7561；最终 lite=false 构建 default 22.975s/phone 14.670s，Host 7575→7592；身份 git 恢复默认。
- **真机**：lite 临时 true 时 1.4s 截图已显示 bindSheet 原生账号页，但点 DevEco 5s 仍加载、15s 显示“插件设置页加载失败，请重试”，未能可感回退原版页面 → 结论 lite 首次真机未通过；lead 恢复 default false，重装后 bindSheet 设置正常显示（`06-settings-final-retry.png`）。T2/T3/T1/UI 修复未逐项真机视觉；T4 runtime 接线/CompatUI 启用、lite 路由 debug 留后续。
- **仍开放**：通用兼容层 T4/T5（C 影子承载、compatPush 接线、运行时/回退/门禁），lite 失败原因/回退增强，UI 修复包圆角/颜色的真机逐屏验收；全仓性能其它热点（语言第二份 WebUI 等）。
- **证据**：`dist/acceptance/20261219-r50-*`、`...r51-*`、`dist/acceptance/20261219-r51-device/verification.md`、`agent-tasks-r51/`。

### 2026-12-19 第 52 轮（新目标第 2 轮，续一百三十一）：T4 单 C 影子运行时、lite 真机修复并默认启用、UI F

- **T4**：`DesktopCompatRuntimeCoordinator.ets` 新协调器（CompatUI v1→中性模型、compatPush 信封、动作回发、订阅/退订/回退、默认 `DESKTOP_COMPAT_SHADOW_ENABLED=false`）；`DesktopNativePluginSurface` 在既有单一 javaScriptProxy 增 `compatPush` 并支持影子 C/CompatMirrorSurface（摘 opacity/命中/焦点/读屏但不销毁不新建 WebView）；SettingsPane 生命周期收敛；新 gate check-compat-shadow-r52。未启用真机，T4 只是 M2 管线/宿主接通。
- **lite 修复**：主机端漏 `dsh-client-ui-sidebar-right` 支持闭包，导致 dshm-native-plugin-surface Cordis PENDING、snapshot 永不 ready；R52-2 增加 support 5 包闭包（缺则 404 回退）、collectIndexInjections/extraRows、诊断日志；核心重打 sha `50d2aa66…`。真机 lite=true 默认构建后，bindSheet 重试一次打开，DevEco Code 页面成功显示“华为账号”登录/额度/模型（`03-deveco-4000ms.png`），插件接口分区也正常（`04-plugin-interface-lite.png`）；R52-5 把 **lite 默认改为 true** 并同步 gate（新 `check-settings-lite-default-r52`）。
- **UI F**：Workspace 行操作钮/新会话快捷钮 24×24/r4/图标14/负 margin 动作槽，保留焦点/点击/工作区逻辑；新 gate check-ui-workspace-row-r52。
- **收口**：3 新 gate（R52-4）后全量 680 步/696 调用，670 通过/10 环境基线；lite 默认门禁新增后最终 **682 步/698 调用，672 通过/10 环境基线**（R52 零新增）；inventory 685 步/392 脚本/456 check；相关 77 命令 rc=0；3 `.ets` 0 error。构建 lite=true default 37.770s、phone 19.786s；Host 7599→7615；身份 git 恢复默认。
- **仍开放**：T4 默认 false 镜像/影子真机（需显式打开）、UI F/其余 UI 修复逐屏真机视觉、lite 回退注入真机、10 环境基线及其它性能热点。
- **证据**：`dist/acceptance/20261219-r52-*`、`20261219-r52-device/`、`agent-tasks-r52/`。

### 2026-12-19 第 53 轮（新目标第 3 轮，续一百三十二）：CompatUI 影子镜像真机闭环（flag=true）、默认启用

- **调试**：R53-1 修复 ArkWeb `runJavaScript` 返回值双重 JSON 编码导致订阅回执 `subscribe-bad-meta` 整面回退，增加 `DshCompatShadow` 有界诊断；R53-2 发现新 `@Watch` 挂载前同步期侵入导致 flag=true 页面加载失败，加 `!alive` 守卫与加载相位诊断；R53-3 发现 `compatSubscribed` 普通字段未触发依赖重建，改为 `@State` 后 `CompatMirrorSurface` 正常绘制。
- **真机**：flag=true 默认启用后，设置→DevEco 页面加载成功，日志 `surface.push tree nodes=4` → `mirror.render rows=3 first=heading covering=1` → patch rows=16/23、`shouldMirror=1 proto=ok`；截图 `20261219-r53-device/12-shadow-mirror-visible.png` 显示原生镜像：DevEco Code 标题/说明/已登录/华为账号/实名认证/按钮/账号额度/每小时 0/500,000,000/重置等。原生动作“查询额度”点击未确认回发日志（未验证）。首次 lite=1 8s timeout→fallback lite=0 完整页后 mirror ready（观察，未改 timeout）。
- **收口**：R53-4 将 `DESKTOP_COMPAT_SHADOW_ENABLED` 默认从 false 改 **true**，同步 check-compat-shadow-r52 / bridge-methodlist；新 gate `check-compat-shadow-debug-r53`、`check-compat-shadow-load-r53-2`、`check-compat-mirror-visible-r53` 登记；全量 **688 步/704 调用，678 通过/10 环境基线（R53 零新增）**；inventory 691 步/395 脚本/459 check；4 `.ets` 编译 0 error；身份 git 恢复默认。最后行为构建 R53-3 default 29.884s、phone 25.241s，Host 7717→7728。
- **仍开放**：动作回发/受控输入/滚动/旋转/分屏/回退演练真机，其它真实第三方页面，T1/UI 逐屏真机，lite 首次 8s timeout 根因，其它性能热点。
- **证据**：`dist/acceptance/20261219-r53-*`、`20261219-r53-device/`、`agent-tasks-r53/`。

### 2026-12-19 第 54 轮（新目标第 4 轮，续一百三十三）：CompatUI 动作回发闭环、UI D、只读 UI/性能复审

- **R54-1**：修复 hostcore `ack` 信封缺 `rev` 被 ArkTS 判 `invalid-rev` 导致回退；补动作链路有界诊断 `mirror.action.*` / `surface.action.*`；受控输入 `commit/composing/focus/blur` + 本地草稿（提交/失焦回送），Scroll 默认命中；hostcore compat-ui.js/client.js 修改，核心重打 sha `df2e5680…`。真机点击可见原生“查询额度”按钮（约 1314,1427）：emit→recv→send→ack accepted→action.result ok→patch rev4，镜像出现“正在读取账号状态…”，动作回灌闭环。
- **R54-2**：UI D 修复 F11 Billing 选择器 h34/r12/layer3/hover、F12 Web 分区 chips 对齐 navCell、F13 旧插件页三卡 r20/layer2/输入 h34/r12；新 gate `check-ui-plugin-legacy-r54`。
- **只读复审**：R54-3 新 Top15（P1 通用命令 fallback 仍常驻全量展开；P2 命令/压缩输出正文、重命名弹窗、Feedback/SessionLog/AccountDialog 缺 r28、语言行 divider、反馈 toast、工作区错误弹窗等），报告 `20261219-r54-ui-audit-round2`。R54-4 性能 Top：语言行 second full WebUI 仍在、lite 8s timeout 首开 full 回退缺剖面、镜像覆盖期 C 快照轮询未停、compat 首树/DOM 扫描、域槽整页等，报告 `20261219-r54-performance-audit-round2`。
- **收口**：2 新 gate 登记；全量 **692 步/708 调用，682 通过/10 环境基线（R54 零新增）**；inventory 695 步/397 脚本/461 check；8 `.ets` 编译 0 error；构建 default 33.658s、phone 21.299s，Host 7742→7753；身份 git 恢复默认。
- **仍开放**：输入/IME、滚动、旋转/分屏、回退真机；其它真实页面；新 UI Top15；性能语言 lite/locale/覆盖期轮询；lite 首次 timeout。
- **证据**：`dist/acceptance/20261219-r54-*`、`20261219-r54-device/`、`agent-tasks-r54/`。

### 2026-12-19 第 55 轮（新目标第 5 轮，续一百三十四）：语言第二份 WebUI 收口、UI 新 Top15 四包、镜像覆盖降载

- **R55-1 性能**：hostcore 新只读 `/__dshm/settings-lite/locale`（同源/auth/白名单/401/404 回退），ArkTS `DesktopLocaleRouteSource.ets` 原生 HTTP+共享 Cookie、5s 单飞、可见性停表、失败单次回退既有 Provider；语言行优先 lite 数据源，B-05 divider/chevron 对齐。
- **UI 四包**：T=通用命令 24px disclosure/压缩输出 r16+fill+l1+margin/远程 toast/用量 turn gap4 line24；D1=Rename/D1 宽度/标题/三 openCustomDialog r28/Time transfer/remove 标题；P=ModelPicker 值色/箭头12、Approval 拒绝描边、WorkspacePicker gap4、teamProblem 错误条；S=FileSearch l3/Onboarding tertiary。
- **R55-6**：Compat 覆盖期 `canMeasureDocument()` 暂停 C 快照轮询（mirror tree/patch 驱动），15s 单次 watchdog + `cover.pause/probe/watchdog` 诊断；非覆盖/暖池/隐藏/reload/回退恢复；未改 hostcore。
- **真机**：R55-1 语言页截图 `20261219-r55-device/01-general-locale.png` 通用设置正常（语言行中文/重置/外观/字号）；R55-6 后 DevEco 镜像仍显示，日志 `cover.pause ... polling=0 idle=0`、`cover.watchdog ok`、无每 4s doc.ready 连续日志，覆盖期轮询停表生效；未做 WebView/HTTP 独立计数与语言切换真机。
- **收口**：核心重打 sha `ba822007…`；6 新 gate 登记；全量 **704 步/720 调用，694 通过/10 环境基线（R55 零新增）**；inventory 707/403/467；22 `.ets` 0 error；构建 default 39.239s、phone 23.832s，Host 7766→7777；身份 git 恢复默认。
- **仍开放**：语言切换/权限/HTTP 路由真机、UI 各包逐屏真机、Compat 回退/暖池恢复、输入/IME/旋转/分屏、其它真实插件页、域槽整页/市场 slot lite 化等。
- **证据**：`dist/acceptance/20261219-r55-*`、`20261219-r55-device/`、`agent-tasks-r55/`。

### 2026-12-19 第 56 轮（新目标第 6 轮，续一百三十五）：R54 首轮残余 UI、lite 时序诊断、其它真实页审计

- **UI**：R56-1 SettingRow 三字段框 l4/layer3 回退、PluginStructEditor enum/文本/头钮 r12/l4/layer3；R56-2 Voice Preparation gap10/pad14/r10/l1、CUA h3 14/20/h4 13 secondary、notice gap8、Voice selector minmax120/280 + ≤480 单列、CUA outline l3；R56-3 PluginsPane 版本 pill/骨架/popup 材质与 SettingsModels 四卡 r20/layer2/l4。
- **lite 时序关键发现**：R56-4 新增 `DshLiteTiming`（不改 8s）。真机抓取：`surface.lite.arm` → `start t=15 att=1` → `url t=65` → 8s 内 **无 `page.begin/page.end/probe/snap/ready`** (`pb=0 pe=0 ap=0 snap=0 probes=0`) → `timeout t=8001`→`lite-fallback`→`lite=0 rev=2` 完整页 1.2s 内 page.begin→doc.ready→tree→mirror rows=23。**结论：真实设备上 lite=1 实际未加载成功，每次走 full 页 fallback；R55/R56 真机镜像来自 full 页，不是 lite。** 需要下一轮定位 lite 导航/route 响应。
- **R56-5 只读**：当前 profile 只有 DevEco 注册 settings.section；7 个其它 settings 插件已安装未启用；`dsh-hooks` 默认页唯一阻塞是原生 checkbox（hostcore 通用 checkbox→switch 可整页 ready），可验证 TextInput/Select/Scroll；`dsh-better-sidebar` 含 textarea、checkbox、装饰 svg/portal。另发现 label 包裹 select 拼 option 文案、flatten 重复标题、role=switch/无 label for 命名问题。
- **收口**：4 新 gate 登记；全量 **712 步/728 调用，702 通过/10 环境基线（R56 零新增）**；inventory 715 步/471 check；9 `.ets` 0 error；构建 default 35.019s、phone 20.252s，Host 7788→7799；身份 git 恢复默认。
- **仍开放**：lite 真机导航阻塞（最高优先级）、R56-5 候选页面/checkbox 通用规则、UI 逐屏真机、输入/IME/旋转等。
- **证据**：`dist/acceptance/20261219-r56-*`、`20261219-r56-device/`、`agent-tasks-r56/`。

### 2026-12-19 第 57 轮（新目标第 7 轮，续一百三十六）：R56 残余 UI、checkbox→switch/label 通用适配、lite 二次定位（仍未解）

- **R57-1 试验失败**：假设隐藏预挂 `Visibility.None` 使 lite 不触发 `page.begin`，改为可见后才启 8s 并 loadUrl；真机日志 `vis t=8 ratio=1`→`start t=14 att=1`→`url t=65` 后 8s 仍 `pb=0 pe=0 ap=0 snap=0 probes=0`→timeout→lite=0 full 页 1s 内 ready→mirror rows=23。**隐藏可见性不是（唯一）根因；lite=1 的 loadUrl 仍不触发 page.begin，下一轮需查 route/URL/Web loadUrl/HTTP 错误路径。** 详见 `20261219-r57-device/verification.md`。
- **R57-2**：hostcore 通用 checkbox→switch（单值布尔，radio/多选/mixed 安全回退）、label 包 select 不拼 option、label flatten 去重、role=switch/label for 命名；新增 gate；core 重打 sha `c1342d3d…`。未启用 dsh-hooks 真机。
- **R57-3**：ScalarControl 输入 layer3/l4、AccountNotice 回退 layer2、ChatUsage divider l2、GoalBar menu_fill+blur+hairline_l1+shadow、PiAiProviderSheet divider l2；AboutPanel 白名单。
- **收口**：3 新 gate 登记；全量 **718 步/734 调用，708 通过/10 环境基线（R57 零新增）**；inventory 721/410/474；6 `.ets` 0 error；核心 sha `c1342d3d…`；构建 default 35.432s、phone 16.958s，Host 7813→7824；身份 git 恢复默认。
- **仍开放**：lite 真机载入根本原因（最高优先）、dsh-hooks 真机、R57-3 视觉真机、输入/IME/旋转等。
- **证据**：`dist/acceptance/20261219-r57-*`、`20261219-r57-device/`、`agent-tasks-r57/`。

### 2026-12-19 第 58 轮（新目标第 8 轮，续一百三十七）：lite 认证链根因确认与 cookie 预交换修复（待真机验证）

- **根因（host 探测）**：`hdc fport` 直连设备 host `/__dshm/settings-lite` 无 cookie 得 **401**；host 认证链只在根路径 `GET /?token=` 以 launch token 换会话 cookie，其余路径只认 Cookie；lite URL 设计不带 token（security/契约），ArkWeb 收到 401 不触发 `page.begin`，所以 R56/R57 表现为 8s 无 page.begin→timeout→full fallback。
- **R58-1 修复**：`DesktopSettingsLite.ets` 新增 token 形状/同源/canonical target 唯一 token 提取与 Set-Cookie 形状校验；`DesktopNativePluginSurface.ets` 首次 lite 导航前用根路径 GET token 换 host-only `dsh-auth-*` cookie，校验单条后 `WebCookieManager` 写入并回读，再 loadSurface；任何 stage 失败 `auth-<enum>` 回退 full URL；日志不输出 token/cookie/URL；R57-1 可见后 8s/默认 lite/回退保留；hostcore 未改无需重打。
- **验证**：新 gate `check-lite-auth-r58` 登记；全量 **720 步/736 调用，710 通过/10 环境基线（R58 零新增）**；inventory 723/411/475；2 `.ets` 0 error；构建 default 31.736s、phone 14.800s，Host 7838→7844。**真机 auth 成功未验证**：安装后设置入口/窗口状态变化，未能进入 DevEco 分区，未抓到 `DshLiteAuth`/`surface.lite.page.begin`；下一轮重新在正常设置入口验证。
- **仍开放**：lite auth 真机结果、R57-2 dsh-hooks 真机、R57-3/UI 逐屏、其它性能/UI 项。
- **证据**：`dist/acceptance/20261219-r58-*`、`20261219-r58-device/`、`agent-tasks-r58/`。

### 2026-12-19 第 59 轮（新目标第 9 轮，续一百三十八）：lite auth 挂起硬超时修复、Timeline 根卡对齐（真机 auth 仍未验）

- **R59-1 源码级根因**：R58 `restart()` 先同步 `startLiteSettingsAuth` 后才设 `liteSettingsAttempt/shellUrl/8s`；同步 http/cookie 段若阻塞会永久 pending；`request.request` 无独立硬超时。修复：restart 先登记状态再 setTimeout(0) 异步投递 auth；新增 `DESKTOP_SETTINGS_LITE_AUTH_DEADLINE_MS=2500` 硬超时/取消请求/阶段日志（start/await/return/ready 或 timeout→fallback），清除 timer/handle；失败回退 full。新 gate `check-lite-auth-r59`。
- **R59-2**：Timeline 设置根移除外卡 `workspace_panel/r12/pad16`，改 `padding 0 0 24`；h2 16/500、h3 14/500、section 0.5 l1 分隔线，保留控件/状态/a11y；新 gate `check-ui-timeline-root-r59`。
- **真机**：R59 initial 构建 default 35.895s/phone 18.236s；设备已装 QA versionCode 1010041，当前源 1010040 报 downgrade，lead 临时将 AppScope versionCode 改 1010041 重建 17.886s 并成功覆盖安装（exec 探测 701→701 FAIL 为旧进程，force-stop/start 后恢复）；构建后已把 AppScope/身份 git restore 到 HEAD 1010040。真机重新启动打开设置等待 24s：**只显示原生精简分区（通用设置/模型/Agent预设/云同步/技能与命令），没有 DevEco 等 C 设置分区；hilog 无 DshLiteAuth/DshLiteTiming/DshCompatShadow**。R59-1 的 auth 超时/日志未被触发，lite auth 真机仍未验证；需下一轮先确认当前设置为何不再挂载 C（此前完整设置有 20 个 C 分区）。
- **收口**：2 新 gate 登记；全量 **724 步/740 调用，714 通过/10 环境基线（R59 零新增）**；inventory 727/413/477；3 `.ets` 0 error；core 仍 `c1342d3d…`。
- **仍开放**：设置 C 未挂载/lite auth 真机、dsh-hooks 真机、Timeline/其它 UI 暗浅、性能域槽等。
- **证据**：`dist/acceptance/20261219-r59-*`、`20261219-r59-device/`、`agent-tasks-r59/`。

### 2026-12-19 第 60 轮（新目标第 10 轮，续一百三十九）：设置域槽 lite profile（domain-models）

- **R60-1 性能**：hostcore `dshm-settings-lite` 增受控域槽 profile（当前安全子集 `domain-models`，仅 provider-card/footer 白名单），ArkTS `DesktopSettingsLite` 新增 `desktopSettingsDomainLiteRoute/Url/Target`，`DesktopSettingsDomainSlot` 优先 lite、8s 期限，401/404/网络/渲染退出/loadUrl 异常/未注册回退同 controller 原完整页（每挂载仅回退一次）；保留焦点/a11y/命中/可见性/零第三方/暖池。静态 116 包/15.56MB → domain-models 27 包/5.05MB（-67.5% raw / -70.6% gzip）。市场和插件管理 slot 未纳入，设计已报告。
- **验证**：核心重打 sha `c07617b2…`；新 gate `check-slot-lite-boot-r60`；全量 **726 步/742 调用，716 通过/10 环境基线（R60 零新增）**；inventory 729/414/478；2 `.ets` 0 error；构建 default 35.578s、phone 17.367s；身份 git 恢复默认。**未真机**：R59 后设备设置只显示原生精简分区（无 C/DevEco），域槽 lite 需恢复设置/插件兼容后验证。
- **额外控制实验（未提交）**：把 R58/R59 auth 两文件临时回到 R57 状态重建/安装，重启后设置仍然只显示原生精简分区（无 DevEco、无 DshLiteAuth/Timing/CompatShadow），说明 C 未挂载不是 R58/R59 auth 代码导致（更像当前设备 profile/插件兼容确认状态）；控制实验后已恢复 R59 HEAD。
- **仍开放**：设备设置 C 未挂载状态恢复、lite auth 真机、dsh-hooks 真机、域槽 lite 真机、市场/插件管理 slot lite profile、UI 暗浅。
- **证据**：`dist/acceptance/20261219-r60-*`、`agent-tasks-r60/`。

### 2026-12-19 第 61 轮（新目标第 11 轮，续一百四十）：设备恢复诊断（未改业务代码）

- **控制实验（R60 已记）**：回退 R58/R59 auth 两文件仍只显示原生精简设置，排除 auth 代码导致 C 未挂载。 
- **新发现**：设备 `ps -ef` 看到两个陈旧 `sh -c hilog | grep ...` 进程已累计消耗 10–13 小时 CPU（来自早前诊断命令未退出），已 `kill`（61142/61145/62769/62772）；仍存在旧的 `com.dshm.dshmcompatqa` 进程。杀掉后 force-stop/start、重新走账号菜单→设置等待 15s，还是只显示原生精简分区（通用设置/模型/Agent预设/云同步/技能与命令），无 DevEco、无 DshLiteAuth/Timing/CompatShadow；插件页当前也未列出“已安装”第三方分区（可能同源于插件确认未完成）。 
- **结论**：设备设置 C/第三方插件列表未恢复，根因不在 R58/R59 auth 代码；可能与设备上残留 host/plugin 状态、profile、插件兼容确认或更新的 QA build 状态有关。本轮未改业务代码/未提交新业务变更；下一轮需先恢复目标 QA app 的插件/设置状态或重新定位 host 插件列表失败日志，再做真机验证。 

### 2026-12-19 第 62 轮（新目标第 12 轮，续一百四十一）：设备主机日志/插件恢复继续排查（无业务代码变更）

- 从设备读取 `files/dshm-host.log`（20MB，最后写入 2026-12-19 10:45，末尾仍在 `LOOP-ALIVE`/`ACCEPT`，无新插件列表错误）；其时间停在 R58 安装前后，之后多次 force-stop/start 未更新该文件，疑似 host 未重新 boot 或日志句柄停更。 
- 插件页刷新无“已安装”列表；杀陈旧 `hilog|grep` 后仍只显示内置/实验插件；设置仍只显示原生精简 6 分区、无 DevEco/C 日志。旧 `com.dshm.dshmcompatqa` 进程（CPU 48min）存在但 shell 无权 kill；`dshmstartupqa` 主进程正常在跑。 
- 结论：目标 QA app 的 host/plugin 状态异常尚未恢复，业务 lite/auth/C 代码未改。下一轮应先恢复或干净重建目标 QA app 的 host/profile（保留数据规则），或在 host 日志中定位插件列表 RPC 失败；之后继续 R59/R60 真机验收。

### 2026-12-19 第 63–64 轮（新目标第 15–16 轮）：QA 身份工具安全修复（暂停所有设备操作）

- **用户反馈**：疑似开错/覆盖了用户另一个验证包，怀疑包名重复（此前 `tools/qa-identity/apply.mjs` 硬编码 `com.dshm.dshmstartupqa`）。lead 停止所有设备操作，不再以该 bundle 安装/启动/force-stop。 
- **R63-1 commit `5c23322f`**：`apply.mjs` 不再默认 bundle，必须显式 `DSHM_QA_BUNDLE`/`--bundle`（缺失、非法、等于 shipping、env 与 CLI 不一致都写入前失败）；已有 backup/manifest 时拒绝再次 apply、不删旧备份；restore 先完整校验 sha 再写回；README 安全须知；新 gate `check-qa-identity-guard-r63`。 
- **R64 收口**：登记 `check-qa-identity-guard-r63` main+self，inventory 731 步/415 脚本/479 check，main/self rc=0；无业务/设备操作。 
- **未解决/需用户**：原验证包 bundle 与原始 artifact/恢复方式；本地 `build-profile.json5` 仍残留 QA bundle 名、`tools/qa-identity/backup/` 残留备份，未自行 restore。 

### 2026-12-19 第 67 轮（用户确认可继续并覆盖安装后）：最新 HEAD 重装，设置 C 仍未恢复

- 用户确认其分支工作已完成，可以继续并覆盖安装。lead 用显式 `DSHM_QA_BUNDLE=com.dshm.dshmstartupqa` 执行 `apply.mjs`（新 guard 生效），临时将 AppScope versionCode 匹配设备已装 1010041，重建 default 24.443s/phone 20.108s，并用 update-device 成功覆盖安装（HAP/HSP OK；exec 701→701 旧进程告警后 force-stop/start 恢复）；构建后 `restore.mjs` 成功，版本/身份回到 HEAD。 
- 重启后经账号菜单→设置等待 12s，仍只显示原生精简分区、无 DevEco，无 DshLiteAuth/Timing/CompatShadow；host 启动日志仍停在 10:43，host.log 停在 10:45。说明在保留现有 QA app 数据的情况下，覆盖安装 HEAD 仍不能恢复设置 C/插件列表。 
- 下一步需二选一：用新的唯一 QA bundle 启动干净 profile（需确认签名支持），或获得用户许可清除该 QA bundle 的本地数据后重试；不要擅自 uninstall/clear data。 
