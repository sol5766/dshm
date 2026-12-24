# 槽位运行时验收（qa-slot-runtime）

对象是 `tools/lib/webui-slot-contract.json` 的每条登记；判据是宿主与 ArkUI 两侧的真实接线，加合成槽位场景。本文只写验收口径与命令，不记录某轮的通过条数或缺口清单——缺口集合以 `tools/lib/qa-slot-runtime/baseline.json` 为准。

## 1. 证据边界

四层各自独立，任一层绿都不能替另一层下「真机已验收」的结论。

| 层 | 工具 | 能证明 | 不能证明 |
|---|---|---|---|
| static（静态源码） | `qa-slot-runtime` 文本扫描 + `check-webui-slot-contract` | 契约自洽；mode 常量在宿主与 ArkUI 两侧存在；宿主 `apply()` 有分派且处理函数非空壳；ArkUI 有可解析的真实挂载点；会话槽传 `sessionId` 或处理函数读注入会话 | 是否真的上屏；像素与布局 |
| synthetic（合成场景） | `qa-slot-runtime` 的合成槽位服务与挂载驱动 | 作用域闸门与跨会话隔离；空注册/抛错不顶掉兜底；重复挂载被拒、卸载幂等、无残留；Host 写回形状与只读快照 | 真实 DOM 与真实槽位台账 |
| real DOM（真实客户端装载） | `qa-slot-dom-integration`：`node:vm` 原样装载 `hostcore/plugins/dshm-native-plugin-surface/lib/client.js`，用记录型 `ctx.slots` 与最小假 DOM 执行 | 宿主按 mode 读真实槽位台账；跨族隔离；真实槽名与契约一致；未注册不遮挡；打包态官方模块不算第三方；缺省 mode 无副作用 | ArkWeb/浏览器真实渲染；像素 |
| device（真机） | 人 + 未修改的第三方原包 | 真机像素、交互、明暗、坐标与 Host 实读数 | 不能由前三层代做或推定 |

## 2. 运行时判据

每条契约行同时跑静态事实与合成场景；native 行另跑挂载接线。

### 2.1 有 mode 没实际挂载

- 宿主：mode 必须出现在 `dshm-native-plugin-surface/lib/client.js` 的 `apply(ctx)` 分派里（if 比较 / switch case / 处理函数映射表），且处理函数不是空壳（`{}` / `{ return; }`）。
- ArkUI：必须存在 `build()` 可达的 `DesktopNativePluginSurface({ …, mode: … })` 调用点。解析覆盖直接常量、`mode: this.field`（字段由常量初始化或赋常量）、`this.openPluginShellTarget(…, MODE_X)` 的 mode 参数透传。
- 解析不到 mode 表达式判红（`scan-unresolved`），不靠猜；动态实参只记提示，不据此判绿。独立 Web 组件只有同时满足 build 可达、真挂 Web、脚本把 mode 注进 `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__`、调用点显式具体 mode 才算挂载。

### 2.2 作用域错

- `scope: session`：不带 `scopeId` 注册必须被拒（`scope-mismatch`）；同一注册在源会话可见、别的会话不可见；挂载点传 `sessionId`，或宿主处理函数读注入会话（`readSessionId()`）。
- `scope: root`：即使在某个会话里注册，也必须全局可见。
- 有解包核心树时，契约的 `kind` / 非空 `scope` 与核心 `SlotMap` / `SlotFactoryMap` 对账；契约留空、核心有值只记提示，不把「未声明」当「写错」。

### 2.3 空注册遮挡

- 合成「高优先级但渲染为空」与「渲染抛错」，叠加原生/原版兜底：兜底仍须可见（`fallbackUsed` 为真），空贡献不得成为每格赢家，抛错被记录但不得变成「成功空面」。
- `webui-fallback` 行同样跑：空注册不能把原版壳遮成空白。

### 2.4 生命周期

- 同一 surface 连续 `mount` 两次必须被拒绝。
- 三次 `mount` / `unmount`：注册数回基线、副作用计数归零、句柄清空；二次 `unmount` 幂等；卸载后再 `mount` 仍成立。

### 2.5 Host 写回

- 每次 `mount` 写回一次，字段固定 `{slot, mode, mounted, nodes, contentHeight, sessionId}`，`contentHeight = nodes × 32`。
- `unmount` 写回一次复位：`nodes=0 / contentHeight=0 / sessionId='' / mounted=false`。
- 读 `snapshot()` 不产生写回；卸载后不再写回。

## 3. 门禁命令

一次只跑一条；每条自带退出码，不与其他命令拼接。

```bash
node tools/qa-slot-runtime.mjs                  # 检查（基线内缺口放行并显著列出）
node tools/qa-slot-runtime.mjs --strict         # 连基线缺口一起判红
node tools/qa-slot-runtime.mjs --list-gaps      # 列出每个缺口与证据
node tools/qa-slot-runtime.mjs --json           # 机器可读矩阵
node tools/qa-slot-runtime.mjs --report <file>  # 写 Markdown 报告
node tools/qa-slot-runtime.mjs --print-baseline # 输出当前缺口集合，人工补理由后落基线
node tools/qa-slot-runtime.mjs --self-test      # 合成源码与变异体，必须按预期判红/判绿
node tools/qa-slot-dom-integration.mjs          # 真实 client.js 装载下的 DOM 集成
node tools/qa-slot-dom-integration.mjs --json
node tools/qa-slot-dom-integration.mjs --self-test
node tools/check-webui-slot-contract.mjs        # 契约自洽与两侧 mode 常量
node tools/check-webui-slot-contract.mjs --write # 核心换版后重生成契约
```

`qa-slot-runtime` / `qa-slot-dom-integration` 退出码：`0` 通过；`1` 判红；`3` 前置缺失（契约、基线、ArkUI 树、宿主 `client.js`）。

## 4. 基线

`tools/lib/qa-slot-runtime/baseline.json` 是唯一缺口清单，逐条写 `slot` / `mode` / `class` / `reason` / `evidence` / `next`。当前检出与基线必须双向精确相等：新增缺口判红；缺口已修但条目未删也判红，防止基线变成「护身符」。`--strict` 忽略基线。本文不转抄缺口身份或数量。

## 5. 真机验收矩阵

native 行用未修改的第三方原包逐条验；`webui-fallback` 行验原版 WebUI 壳在同一 Host 下原样渲染。设备、窗口、主题分别记录，不合并成一档。

| 维度 | 做法 | 通过口径 |
|---|---|---|
| 原包 | 用未修改的第三方插件原包，保留其 UI、交互与 Host 写回；不替换、不注入补丁 | 插件按自身逻辑渲染与交互；不改包、不改签名/身份/权限 |
| 精确目标 | 触发对应 mode 的精确节点、会话或工作区（命令节点、工具卡、轨迹行、助手正文等） | 插件只出现在该精确目标；不串到别的节点或族 |
| 生命周期 | 冷启 → 打开会话 → 切会话 → 关闭/重开插件面 → 停用/启用 | 注册随打开建立、随关闭撤销；重开不重复注册；无残留 |
| 交互 | 点击、键盘焦点、滚动、hover、展开/折叠 | 焦点与事件回到宿主；插件 UI 不吞宿主交互 |
| Host 写回 | 对比页脚高度、侧栏宽度、点击回执与宿主快照 | 原生读数与 WebUI 快照一致；卸载后归零 |
| 注册前后/停用 | 同一槽位在注册前、注册后、停用后各截一次 | 注册前与停用后回到原生或原版兜底；不空白、不遮挡 |
| 正反样本 | 正样本=真实贡献；反样本=空注册、渲染抛错、跨族注册 | 正样本上屏；反样本不顶掉兜底、不串族 |
| 明暗 | 浅色、深色各验一遍 | 玻璃/材质/文字对比度在两种主题下都成立 |
| 坐标 | 点击与截图坐标按设备 px 记录，滚动按 PTS 对齐 | 坐标可复现；同一目标重复命中 |

## 6. 专项验收路径与判据

本节只写可由当前源码核对的路径与口径。Node 合成门禁、桌面真实浏览器（headless Edge 等加载真实 WebUI，隔离临时 home，不触碰真实 profile）、真机 ArkUI 三层各自独立计数；真实浏览器结果不等于真机 ArkWeb/ArkUI 通过。

### 6.1 独立 `conversation.composer.dock`：测量、让位与命中

- **槽位与归属**：`tools/lib/webui-slot-contract.json` 的 `conversation.composer.dock` 不写 `via`，是独立 session 级 list 槽；只读 WebUI 源 `dsh-client-ui-conversation/src/client/skeleton/InputBar.tsx` 的 `renderSlot('conversation.composer.dock', {})` 挂在 `conversation.composer.bar` 的 dock 行，整卡或 bar 被接管时该链让位，不能双绘。只读 WebUI 源 `dsh-client-ui-renderer/src/client/scoped-slots.tsx` 中，槽根 `<Anchor data-plugin={rootModule} data-slot=...>` 写的是槽根 owner/声明者（可为官方模块），list 项 `<Anchor data-plugin={item.entry.module} data-slot-item>` 才是实际注册者；宿主必须检查项级 `data-plugin`，不能只凭槽根判定第三方。
- **宿主测量**：`hostcore/plugins/dshm-native-plugin-surface/lib/client.js` 的 `inputOverlaySnapshot` 调 `composerDockHeightProbe`（上限 `COMPOSER_DOCK_MAX_HEIGHT`）与 `composerSeatContributionProbe`，快照带 `composerDockHeight` / `composerSeatContribution`。高度测量用 `composerSeatOwnedNodes({ seat: COMPOSER_DOCK_SEAT, hero: false }, sessionId)` 限定精确会话的唯一槽根，经 `composerSeatExternalItems` 只取第三方项，再由 `composerDockItemExtent` / `composerDockCollectRects` 深层展开 `display:contents` 锚点的真实子元素与 Range 文本矩形，跳过 `hidden` / `display:none`，跨项并集后向上取整并封顶；空项、隐藏项、跨会话、整卡/bar 接管一律为 0。`composerSeatsSnapshot` / `scanComposerDockSeat` 在 `composer-seats` 下要求精确会话、非接管、唯一槽根、存在第三方直接项，且原生注入 `__DSHM_NATIVE_COMPOSER_SEAT_RECTS__` 含 dock 矩形；`applyComposerSeatPin` 钉住真实槽根，`settleComposerSeatPin` 做有限视口/缩放修正，失活走 `unpinComposerSeat` / `clearComposerDockMarks`。任一前提不满足即 fail-closed（`ready=false`、不钉，快照带具体错误码标识失败原因：会话缺失、被接管、槽根缺失或歧义、原生回退、空贡献、矩形缺失、不可钉住等）。只标记槽根直接 `[data-slot-item]` 子项：第三方可见项打 `data-dshm-composer-dock-show`，官方/空/隐藏/跨会话项打 `data-dshm-composer-dock-hide`，嵌套槽项不动；快照含独立 `dock` 字段。
- **ArkUI 让位与命中**：`entry/src/main/ets/desktop/DesktopNativePluginSurface.ets` 的 `DESKTOP_NATIVE_PLUGIN_MODE_COMPOSER_SEATS` 与 `COMPOSER_SEAT_IDS` 含 `conversation.composer.dock`；`publishComposerDockHeight` 只接受 `input-overlay` 快照读数，经 `onComposerDockHeight` 上提并按 `MAX_COMPOSER_DOCK_HEIGHT` 收敛；`publishComposerSeats` 仅在注入会话与快照会话一致且 `snapshot.ready` 时上提逐槽读数；`refreshComposerSeatHitRects` 只收“白名单槽 + 当前精确会话 ready + 原生实测有界矩形”的交集。`webHitTest` / `webAccessible` / `webFocusable` 仅在 `bodyReady` 且 `composerSeatHitRects` 非空时放行，`overlayResponseRegion` 用该表生成 `responseRegion`；空表整页透明，不接命中、不抢焦点。`entry/src/main/ets/desktop/DesktopConversationPane.ets` 的 `receiveComposerDockHeight` 校验注入值与当前 `sessionId`、`snapshot.sessionId` 一致且输入浮层已挂载，取整夹到 `COMPOSER_DOCK_MAX_HEIGHT`；`composerDockAllowed` / `composerDockExtent` 在嵌入、插件工具浮层、轨迹、整卡/bar 接管、未探测到贡献或 `composer-seats` 未挂载时恒为 0。仅当 `composerDockExtent() > 0` 才渲染 `Blank().key('desktopComposerDockSeat')` 并以 `onAreaChange` → `takeComposerSeatRect(COMPOSER_DOCK_SEAT_ID, area)` 上报矩形；占位 `hitTestBehavior` 仅在 `composerDockInteractive()`（有让位高度且该槽 ready）为 `Default`，否则 `None`；`clearComposerDockState` / `restoreComposerDockState` 负责收回与临时抑制恢复。
- **判据分层**：静态/合成由 `tools/check-native-plugin-surface.mjs` 的 composer-seats 夹具检查独立槽常量与专属扫描、高度上限、接管让位、快照独立 dock、`responseRegion` 收边、零 ready 不抢焦点；它不证明上屏。桌面真实浏览器验证 DOM 高度、钉住几何与真实鼠标命中（见 6.3）。真机需 ArkUI 实际挂载 `composer-seats`、原生量出矩形并在 `responseRegion` 内命中；不把前两层写成真机通过，不假造未完成的真机正样本。

### 6.2 原包 Better Sidebar：开关与文件点击/重开

- **原包与边界**：验收使用未修改的原版 `dsh-better-sidebar` 第三方包（版本以 `package.json` 为准），核心树不内置它；Host 只以只读方式把它挂入隔离临时 home，不装进真实 profile、不改包、签名、凭据、身份、版本或权限。真实浏览器验收跑桌面 headless Edge，拦截非 loopback 请求与未捕获页面错误并脱敏，不能当作真机 ArkWeb 结论。
- **开关（原版设置 UI 写回）**：经真实浏览器走原版设置壳 → 插件 section → 功能设置浮层，按原包 locale 文案用 `getByRole('checkbox', { name, exact: true })` 精确定位唯一开关并真实点击；独立浏览器 context 的 reader 页读 `settings/describe` 断言值翻转且 revision 前进；嵌入形态由 `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__='settings'` 伴生槽位暴露同一开关与描述，断言其状态与原版页一致（同一临时 home 持久化）；同宽高明暗两档比较关键控件几何 ±1px 且字体/颜色逐项一致。结束必须恢复到验收前值（先 UI 复位，有偏差才以 `settings/mutate` 兜底并记录 `restoreMethod`），刷新读回基线。结果分四类：通过、断言失败、环境缺失、目标插件不在该 Host（不算通过）。
- **文件点击与关闭重开**：
  - 注册表判据取自伴生插件 `right-dock` 快照的 `snapshot().sections`，源头是 `ctx.sidebarRightTabs.entries()` 的 in-force 目录（原包经 `sidebarRightTabs.register` 注册的 kind 与验收预期交叉核对），不是验收侧造 DOM。`select(kind)` 必须返回真、`selected` 跟随、`[data-sidebar-right-panel]` 绑定同一会话且几何非零；不存在的 kind 必须被拒且不产生回退。
  - 文件点击：只在临时 workspace 写短标记文件；选中原包接管的 `files` 页签必须出现该文件行，点击后必须在面板读到标记内容。
  - 关闭与重开：先尝试真实面板关闭控件；若未真正关闭，如实记为未关闭并按原生壳语义销毁承载页；必须观测到旧面板已关闭或旧承载页已销毁才允许重开，否则拒绝报告。同一 Host 新页重开后断言 `files` 再次出现在注册快照、`select(files)` 为真、`selected` 为 `files`、会话未换、面板几何非零且非 `visibility:hidden`，并再次点击标记文件读回内容。
- **ArkUI 对照**：`entry/src/main/ets/pages/DesktopWorkspace.ets` 的 `tab.kind === PLUGIN` 挂 `DesktopNativePluginSurface` 的 `DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK`；宿主 `applyRightDockMode` → `readDockTabs`（只取 `ctx.sidebarRightTabs.entries()` 的 in-force 项，原包启用后由其接管 `files`）→ `syncDock` / `openDockTab` → `ctx.sidebarRight.openTabIn(boundSession, kind, {})`；ArkUI 侧把快照 `sections` 画成按钮，`choose(row.id)` → `select(id)`。桌面真实浏览器结果不替 ArkUI/ArkWeb 真机上的原包正向样本作证。

### 6.3 合成按钮与三个文件工厂

- **合成按钮夹具**：一个明确标注的合成插件（非产品插件），只以只读方式挂入隔离临时 home。它经真实 `ctx.slots.register` 往 session 级 list 槽 `conversation.composer.dock` 注册可见项与渲染 `null` 的空项；不注册 `conversation.composer` / `conversation.composer.bar`，不碰 shell/root/其他插件 DOM/全局，只用自有样式让自己的 `[data-slot-item]` 有可见几何。dock 槽根仍是官方声明者，第三方注册者由项级 `data-plugin` 表示，宿主 `scanComposerDockSeat` / `composerSeatExternalItems` / `heroOptionsUsableContent` 只认可见第三方直接项并隐藏空项。
- **合成按钮验收路径**：
  - 静态/合成门禁：`tools/check-native-plugin-surface.mjs` 的 composer-seats 夹具验证源码接线与合成 DOM 形状（独立扫描、上限、接管让位、show/hide 标记与快照），不跑浏览器、不代表真机。
  - 桌面真实浏览器：起隔离 Host，用真实桌面浏览器（headless Edge）打开。正常形态（无 mode）要求真实 WebUI 渲染 dock 槽根与合成可见按钮、两个注册项中恰有一个可见且空项无内容、可见项有非零几何且归属精确会话、计数初值正确、槽根未被钉住、未接管 composer/bar、槽根非第三方；`input-overlay` 正例要求快照 `sessionId` 逐字精确、`composerDockHeight` 在契约范围内且等于可见项实际高度（空项不加高）、`composerSeatContribution` 为真；错误或空 `sessionId` 即使真实 DOM 在屏也必须高度为 0、贡献为假且快照保留错误值；`composer-seats` 未注入矩形时先 fail-closed 且不钉，注入 `__DSHM_NATIVE_COMPOSER_SEAT_RECTS__` 后真实 `[data-slot="conversation.composer.dock"]` 槽根与原生矩形几何 ±1px、`position:fixed`、可见可命中，可见项带 `data-dshm-composer-dock-show`、空项带 `data-dshm-composer-dock-hide` 且 `display:none`，真实鼠标点击合成按钮使计数递增且全程零 `/api/session/prompt` 请求；错误会话即使有矩形也必须 `ready=false`、`dock.ready=false`、带矩形缺失类错误、无钉住根与内联样式、不放出真实项。伴生插件必须含独立 dock 代码且 `BUNDLED_WEB_MODULES` 非空，否则按环境或伴生插件不合格拒绝，不降级放行；`pageerror` 与非 loopback 请求计数须为零。
  - 真机 ArkUI：对应 6.1 的 `composer-seats` + `DesktopConversationPane` 链路，需在真实设备上同时看到精确会话高度上报、`Blank` 让位、`onAreaChange` 矩形发布、`responseRegion` 命中与计数递增、非就绪/错会话回退原生、接管时不双绘、明暗主题成立；当前不把 Node 或桌面真实浏览器结果写成真机通过，也不编造未完成的真机正样本。
- **三个文件工厂的实际链路（PLUGIN 右坞，而非原生 FILES/PREVIEW）**：三者为 `slots.registerFactory` 工厂（`SlotFactoryMap`），不是普通槽：
  - 注册者：只读 WebUI 源 `dsh-client-ui-sidebar-files/src/client/index.ts` 注册 `sidebar.files.tree`（`FileTree`）、`sidebar.files.navigator`（`FileNavigator`）、`sidebar.files.navigator.toggle`（`NavigatorToggle`）。
  - 消费者与 via：`sidebar.right.pane.tab#files` 的 `FilesBody.tsx` 调 `renderFactorySlot('sidebar.files.navigator', { useTabInfo, page: true, onOpen })`；`sidebar.right.pane.tab#text` 的 `dsh-client-ui-sidebar-documentpreview/src/client/TextPreview.tsx` 把 `renderFactorySlot` 放进 `frame`，`PreviewFrame.tsx` 的 `NavigatorSeat` 调 `renderFactorySlot('sidebar.files.navigator', { useTabInfo, page: false, onOpen })`、`NavigatorToggleSeat` 调 `renderFactorySlot('sidebar.files.navigator.toggle', { useTabInfo })`（`FilesBody` 整页不画开关）；`FileNavigator.tsx` 在树视图就绪时调 `renderFactorySlot('sidebar.files.tree', ...)`，否则只显示 loading。因此契约 `via`：navigator / toggle → `sidebar.right.pane.tab`，tree → `sidebar.files.navigator`，`surface: native`、`mode: right-dock`。
  - 实际右坞链路：`DesktopWorkspace.ets` 对 `tab.kind === FILES || PREVIEW` 挂原生 `DesktopFilesPane`（`PREVIEW` 另挂 `DesktopOriginalFilePreview`，仅当原包 `dsh-better-sidebar` 启用时挂 `DESKTOP_NATIVE_PLUGIN_MODE_FILE_VIEWER`，不是 stock right-dock 工厂链）；只有 `tab.kind === PLUGIN` 挂 `DesktopNativePluginSurface({ mode: DESKTOP_NATIVE_PLUGIN_MODE_RIGHT_DOCK })`，由右坞指南入口 `openDockPlugin` 打开。宿主 `applyRightDockMode` 经 `readDockTabs` 读 `ctx.sidebarRightTabs.entries()`、`syncDock` / `openDockTab` 调 `ctx.sidebarRight.openTabIn(boundSession, kind, {})`，原版 rightbar 渲染对应 keyed 页签正文后才进入上述工厂。宿主 `rightDockFactoryFacts` 与 `SIDEBAR_FACTORY_SLOT_IDS` / `SIDEBAR_RIGHT_DOCK_FACTORY_IDS` 只读 `slots.factory` 定义与 DOM 事实，不重画；`SidebarShell.ets` 不直挂三者。
  - 边界：原生 `FILES` / `PREVIEW` 页签不得据这三个工厂判通过；PLUGIN 右坞可达性依赖 `ui-sidebar-files` / `ui-sidebar-documentpreview` 启用且无第三方接管 `files` / `text` 页签定义，tree 还要求 navigator 已打开且树已加载。以上是源码链路确认，真实设备上的工厂 DOM/几何、会话切换与 Better Sidebar 接管后的替代链仍未验证。

## 7. 边界

- 不改生产代码、不改既有门禁、不改契约来「消红」；本工具只读契约与两侧源码。
- 不把 static / synthetic / real DOM 的结果写成真机通过；不把 `webui-fallback` 写成 native。
- 只依赖 Node 内建模块，不新增依赖。
- 无解包核心树时不做 id/scope 对账，输出明确「跳过」，不把契约当核心事实。
