# P1.2 逐组真机同屏对照：设备拍摄 / 核对计划

> 工作树：`D:\Temp\dshm-r205-p12-device`，分支 `r205-p12-device`，基线 `6f79227b`。
> 上游基线工作流见 [parity-paired-baseline.md](parity-paired-baseline.md)；逐屏可执行步骤见 gitignored 运行手册 `dist/acceptance/20261222-r203-paired/device-runbook.md`（本仓不入库，设备会话时在对应批次目录生成）。
> 本轮只制定计划，**未连接、未操作真机**；离线证据不构成原生一致性结论。

## 1. 范围与边界

- 分组优先级沿用基线：G1 加号 / 斜杠及子菜单 → G2 文件 / 页签 / 右坞 → G3 设置 / 插件管理 → G4 其余壳层和内容，共 30 屏，明细以 `tools/parity-paired/groups.json` 为准。
- 设备：平板 `7ZU0226403000317`，QA 包 `com.dshm.dshmstartupqa`；探针已卸载，保留 `@local/dsh-deveco-code` 与 `dsh-hooks`；核心含 R198 / R200 / R204 修复；界面中文、浅色；壳层含主栏 / 右坞 / 侧栏 / 文件页签 / 设置 / 插件页。
- 边界（沿用 AGENTS.md §2、§5 与基线 §1）：不跑 DevEco 构建、不改版本号 / 签名 / resfile / 核心容器 / 真实数据；不登录、不保存凭据、不执行 Hook；真机只读观察与截图，不新增宿主 DOM 读取或几何观察协议。
- 状态口径沿用基线 §6：`done` / `fixture-ready` / `anchor-mapped` / `blocked`；配对核对前不得把 `fixture-ready` 改标 `done`。

## 2. 既有证据基线（已确认落位）

### 2.1 离线 WebUI 基线（只读参考）

- 批次 `20261222-r203-paired`（参考工作树 `D:\Temp\dshm-r203-p12`）：8 屏 fixture-ready，每屏 light/dark × narrow/tablet-qapair/wide 共 6 张 `webui-*.png` + 6 指标 JSON + `manifest.json`。
- 批次 `20261221-r202-paired`（参考工作树 `D:\Temp\dshm-r202-paired`）：3 屏 done，18 张 `webui-*.png` + 21 JSON。
- 两批合计 66 张离线截图；`blockedRequests = 0`、`cssMissing = []`、`elementMissing = []`；fixture 仅静态结构与合成样本，不替代真机结论。
- 视口：`tablet-qapair` 2090×1394（与真机平板 QA 窗同窗）、`narrow` 320×640、`wide` 768×640；主题 `light` / `dark`。

### 2.2 既有真机记录（线索，不等同配对基线）

目录：`D:\Temp\dshm-native-web-menus\dist\acceptance\20261221-r202-device\`，覆盖 R196/R202 添加菜单正例、R198 outline 镜像渲染正例、R200 侧栏常驻行正例、R201/R204 右坞提交与附件 / 引用载荷正例。这些截图命名与 `webui-*` 不一一对应，复用前须复核状态、主题、视口与样本；可复用配对点见 §5 差距表。

## 3. 三十屏分类总览

分类口径：

- **A 可直接配对**：离线基线已就位（done / fixture-ready），现有隔离 QA 数据可在真机复现同状态；需记录真实样本与差异。
- **B 待补 fixture**：锚点已定位（anchor-mapped），设备可采，但离线 `webui-*` 基线未就位，先补 fixture 再配对。
- **C 阻塞**：依赖运行时数据 / 后端 / 账号 / 网络，离线不可复现；本轮只登记前置条件，不拍摄、不判绿。

### 3.1 G1 加号 / 斜杠及子菜单（6）

| 屏 | 离线状态 | 本轮分类 | 真机要点 | 阻塞 / 缺口 |
|---|---|---|---|---|
| `g1-trigger-menu-root` | done | A | 斜杠菜单根视图：分组 / 分区 / 选项行；idle/active/selected/disabled/skeleton | 真实候选来自宿主命令 / 插件注册；进场动画与 overflow 渐变未采动画帧 |
| `g1-trigger-menu-drill` | fixture-ready | A | 钻取子菜单：两级面包屑 + 下级列表；side/page 定位真机复核 | 离线只静态复现锚点；需真机存在可钻取候选 |
| `g1-add-menu` | fixture-ready | A | 加号添加菜单：图标 / 文案 / 顺序 / 禁用态 / 弹层宽度 | 真机贡献清单随宿主注册；滚轮与 WebView 内完整 Tab 序未证实 |
| `g1-menu-state-matrix` | done | A | 菜单七态矩阵：idle/hover/pressed/focused/selected/disabled/skeleton | 键盘焦点顺序与读屏留真机；触屏无 hover |
| `g1-commands-popup` | anchor-mapped | B | 命令弹出层候选分组、选中行、键盘导航 | commands 包 CSS 资产未列入；需先锚定 `PopupSelectView.tsx` 与其样式表 |
| `g1-model-pane` | anchor-mapped | B（部分后端依赖） | 模型行 / 标签 / 选项：已选标记、分组、不可用样式 | 模型目录来自后端订阅；真实分组与不可用态留真机 |

### 3.2 G2 文件 / 页签 / 右坞（7）

| 屏 | 离线状态 | 本轮分类 | 真机要点 | 阻塞 / 缺口 |
|---|---|---|---|---|
| `g2-files-navigator` | fixture-ready | A | 文件导航树：标题区 / 搜索 / 目录树；展开收起、选中行、文件类型图标 | 真实文件树来自工作区目录；长文件名省略规则待实测 |
| `g2-guide-tab` | fixture-ready | A | 引导页签：罗盘 Hero、入口胶囊、More 锚点、空态 | 引导条目来自后端 / 包清单 |
| `g2-rightbar-tabs` | anchor-mapped | B | 右坞三页签切换：选中 / 悬停、栏宽 / 栏高 | 图标为占位字形，图标描边 / 着色真机核对 |
| `g2-document-preview` | anchor-mapped | B | 四类预览：原生办公 / PDF / 表格 / 不可预览占位；头部动作与空态文案 | 预览渲染来自宿主文档渲染器；真实排版留真机 |
| `g2-session-header` | anchor-mapped | B | 会话头部视图页签与右侧操作；选中态 / 溢出菜单 | 头部视图随会话状态变化 |
| `g2-deliverables` | blocked | C | 交付物 / 审批文件列表 | 会话产物驱动；需含交付物的隔离样本会话 |
| `g2-forge-changes` | blocked | C | 变更 / 差异工具条与文件菜单；diff 配色 | 差异来自真实变更集；离线无法复现行级高亮 |

### 3.3 G3 设置 / 插件管理（7）

| 屏 | 离线状态 | 本轮分类 | 真机要点 | 阻塞 / 缺口 |
|---|---|---|---|---|
| `g3-settings-general` | fixture-ready | A | 通用设置：外观立方体、开关行（开 / 关）、版本行；卡片内距 / 行间距 / 开关尺寸 | 版本号 / 更新状态来自宿主；系统级开关取值留真机 |
| `g3-plugin-manager-page` | fixture-ready | A | 已安装列表：卡片三态、详情、版本、审批提示、失败重试 | 插件清单与构建状态来自宿主 / 目录；离线不代表启停与审批结果 |
| `g3-plugin-market` | fixture-ready | A（卡片列表受网络约束） | 市场：搜索框、分类 Pill、工具条、卡片；pill-selected / search-focus / card-hover | 卡片来自远程目录；无网络时仅采结构，卡片列表记 `blocked` |
| `g3-settings-models` | anchor-mapped | B | 供应商卡片、模型行、密钥掩码、展开 / 收起、编辑入口 | 密钥与已配置模型来自后端；离线不写真凭据 |
| `g3-settings-misc` | anchor-mapped | B | 会话日志 / 子代理 / agent-loop / 设备 / 关于 / 开源声明 / 兼容模式 / 第三方设置 | 设备 / 关于 / 开源锚点待补；第三方设置随插件变化 |
| `g3-plugin-install-dialog` | anchor-mapped | B | 安装对话框：规格 / 安装中 / 成功 / 失败 | 安装结果与权限清单来自宿主流程；需走含失败分支的安装流程 |
| `g3-settings-account` | blocked | C | 账号区：未登录 / 已登录两态、配额、公告 | 登录态、配额、公告来自后端；需授权账号 |

### 3.4 G4 其余壳层和内容（10）

| 屏 | 离线状态 | 本轮分类 | 真机要点 | 阻塞 / 缺口 |
|---|---|---|---|---|
| `g4-context-menu` | done | A | 右键上下文菜单：普通项 / 选中标记 / 分隔线 / 危险项 / 禁用项；定位翻转 | 菜单项随上下文变化；锚点 / 靠边翻转真机复核 |
| `g4-toast-tooltip` | fixture-ready | A | 通知条（图标 + 文案 + 动作）、提示气泡（文案 + 键位帽） | 通知时机与文案来自宿主事件；停留 / 退场动画留真机 |
| `g4-sidebar-shell` | anchor-mapped | B | 侧栏：品牌 / 工作区 / 会话列表 / 底部菜单；折叠 / 展开 | 真实会话数据；折叠态栏宽与拖动区 |
| `g4-session-row` | anchor-mapped | B | 会话行 idle/hover/selected/操作菜单；底色与操作入口 | hover 槽按 HoverCard 策略未行内承载；R200 常驻 leading/trailing 已有真机正例旁证 |
| `g4-conversation-empty-hero` | anchor-mapped | B | 空态 Hero：位置 / 尺寸、与输入卡避让、目录流入口 | Hero 光感 / 动画离线静态复现；真实目录流留真机 |
| `g4-composer` | anchor-mapped | B | 输入卡：空态 / 输入态 / 计划 / 权限 / 活动条；占位文案与工具位 | IME 合成态与光标行为留真机；高度随内容伸缩 |
| `g4-workspace-picker` | anchor-mapped | B | 工作区选择 / 目录流：列表、路径、确认 / 取消 | 目录读取来自宿主文件系统 |
| `g4-shell-topbar` | anchor-mapped | B | 顶栏 / 底栏 / 覆盖层 / 配额提示；层级与遮罩 token | 覆盖层由宿主路由挂载 |
| `g4-message-bubbles` | blocked | C | 用户 / 助手 / 推理区 / 工具调用卡；markdown 渲染 | 依赖真实会话；代码块 / 图片 / 引用卡片留真机 |
| `g4-connectors` | blocked | C | 连接器 / 自定义入口；清单与配置状态 | 宿主连接器环境 |

汇总：A 11 屏（done 3 + fixture-ready 8）、B 14 屏（anchor-mapped）、C 5 屏（blocked），共 30 屏。

## 4. 拍摄批次与判读规则

### 4.1 批次顺序

1. **批次 A**：按 G1 → G2 → G3 → G4 顺序采 11 屏；每屏先 `light` 后 `dark`，触屏采 idle/pressed/focused/selected/disabled，hover 仅 PC/鼠标链路补采。
2. **批次 B**：先在 `groups.json` 补锚点 / 样式资产并生成离线 `webui-*` 证据，再按批次 A 同口径配对。
3. **批次 C**：只登记前置条件与所需样本；不拍摄、不判绿。

### 4.2 配对条件与判读（沿用基线 §5）

- 同主题、同视口与缩放（`deviceScaleFactor=1`）、同数据（离线合成样本字段 / 标签语义对齐；真机记录隔离 QA 样本）、同输入模态；键盘焦点态与指针悬停态分别采集，不混采。
- 几何：弹层 / 卡片主尺寸与位置误差 ≤2 CSS px；行高、字号、间距以离线测得 CSS 像素为准；窄窗断点两侧行为一致。
- 色值：WebUI alias token 与原生资源 / 系统色一一对应；同一交互态底色、字色、图标色一致；hover/pressed/focused/selected/disabled 各自独立成对。
- 结构：菜单层级、分组标题、分区标题、选项顺序、钻取子菜单、空态 / 骨架态与原版对齐。
- 状态保真：禁用行不亮 hover；选中态不与悬停态互相覆盖。
- 离线不可判：真实插件清单、登录 / 配额态、网络数据、进场 / 退场动画、振动、原生弹窗壳与系统级遮罩；记入缺口，留真机复核。

## 5. 八屏 fixture-ready 现状差距与既有真机复用配对点

| 屏 | 离线基线产物（`20261222-r203-paired`） | 离线已测度量 / 口径 | 既有真机线索（`20261221-r202-device`） | 现状差距 |
|---|---|---|---|---|
| `g1-trigger-menu-drill` | `webui-g1-trigger-menu-drill-*`（6 图 + 6 JSON + manifest） | 两级面包屑（上级返回 / `crumbCurrent`）、下级普通 / 高亮 / 禁用行；子菜单结构 | 无专项真机截图 | side/page 锚点定位与翻转未真机复核；离线候选为合成样本 |
| `g1-add-menu` | `webui-g1-add-menu-*` | 行高 72、圆角 12、内距 `6px 12px`；图标 16×16；标签 13/20、描述 12/18；禁用行 0.4 透明度；宽度六档断点复用 r193 门禁结论 | R196/R202 正例：16 项贡献、关闭请求收起回焦、限高滚动到末项可点、Esc 收起（`qa-r202-p01-after-close.png`、`qa-r202-p02-scrolled.png` 等） | 真机贡献清单与离线合成行不同；滚轮注入与 WebView 内完整 Tab 序未证实；无同状态 `native-*` 配对截图 |
| `g2-files-navigator` | `webui-g2-files-navigator-*` | 标题区、搜索框、两层目录树（展开目录 + 两文件、收起目录、选中行）；行缩进 / 展开箭头 / 图标位 | 无专项真机截图 | 真实工作区文件树未对照；长文件名省略规则未实测 |
| `g2-guide-tab` | `webui-g2-guide-tab-*` | 罗盘 Hero 56×56；三入口胶囊（图标 26×26 + 标题 / 摘要）；More 锚点 | 右坞引导页签冒烟截图（`r203-dock-plugin-guide-click.png`、`r203-dock-close-guide.png`），非配对基线 | 引导条目来自后端 / 包清单；空态与动作入口未同屏对照 |
| `g3-settings-general` | `webui-g3-settings-general-*` | 分组标题、外观三立方体（选中态）、开关行（开 / 关）、版本行；卡片内距 / 行间距 / 开关尺寸 | `r205-settings-open.png`（设置打开态，非通用分区裁切） | 版本号 / 更新状态为离线占位；系统级开关取值未真机核对；无分区内同状态截图 |
| `g3-plugin-manager-page` | `webui-g3-plugin-manager-page-*` | 页头工具条、已安装卡片（启用 / 停用 / 失败三态）、审批提示条；卡片图标 22×22、状态徽标 / 启停开关 | `r205-plugin-manager-top.png`、`r203-plugin-list-check.png`、`r203-plugin-list-local.png`；R198 outline idle/disabled 裁切作按钮态旁证 | 真机清单 / 构建状态 / 审批结果未对照；失败与 busy 态缺样本 |
| `g3-plugin-market` | `webui-g3-plugin-market-*` | 搜索框 h32/r12；Pill h24/r999/12-18；工具条 sm 按钮 h28/r8/12-18/500；卡片图标 36×36；不可安装行 disabled | 无专项真机截图 | 市场卡片来自远程目录；分类 / 排序 / 来源按钮真实选项未对照；离线为合成卡片 |
| `g4-toast-tooltip` | `webui-g4-toast-tooltip-*` | 通知条（图标 + 文案 + 动作）、提示气泡（文案 + 键位帽）；fixture 内复位固定定位与动画 | 无专项真机截图 | 通知触发时机 / 文案与停留 / 退场动画未真机核对；无触发事件的气泡缺样本 |

另外三屏 done 离线基线：`g1-trigger-menu-root`（行高 34、圆角 12、内距 `6px 8px`、字号 13/20；高亮底色 `rgba(38,49,72,0.06)` light；禁用 0.4；骨架条）、`g1-menu-state-matrix`（七态并列）、`g4-context-menu`（危险字色 `rgb(236,19,19)` light `state-error-primary`）；既有键盘焦点旁证 `qa-r203-arrowdown-focus03.png`，上下文菜单旁证 `r203-session-context-menu.png` ×4。

## 6. 证据命名与落盘字段

### 6.1 文件命名

```
dist/acceptance/<batch>/<group>/<screen>/
  webui-<screen>-<theme>-<viewport>.png / .json      # 既有离线基线
  native-<screen>-<state>-<theme>-<viewport>.png    # 真机补齐
  native-<screen>-<state>-<theme>-<viewport>.json
  manifest.json
```

- 真机截图命名口径：`native-<screen>-<state>-<theme>-<viewport>.png`；state 取 `groups.json` 各屏 `states`（idle/hover/pressed/focused/selected/disabled/checked/skeleton 等）。
- 离线基线文件名不含 state（各态在 fixture 内并列）；同一 `screen/state/theme/viewport` 下 `webui-*` 与 `native-*` 一一对应。
- 视口：设备平板窗采 `tablet-qapair`；`narrow` / `wide` 仅在窗口可缩放时补采，否则记 `not-shot`。

### 6.2 真机指标 JSON 字段

对齐离线指标 schema（`selector/tag/role/aria/text/dataKey/disabled/selected/active/skeleton/rect/style`），追加设备与配对块：

- `device`：`serial`、`product`、`qaPackage`、`coreVersion`、`locale`、`deviceScaleFactor`、`capturedAt`。
- `pairedWebui`：对应 `webui-*.png` / `.json` 文件名。
- `pairing`：`verdict`（`match | diff | blocked | not-shot`）、`modality`（`keyboard | pointer`）、`geometryMaxDeltaPx=2`、`diffs[]`（selector/field/webui/native/note）、`reviewer`、`notes`。

### 6.3 manifest 回填

每屏 `manifest.json` 对应变体追加 `devicePairing`：`nativePng`、`nativeJson`、`capturedAt`、`verdict`、`blockedReason`。

完整字段模板与逐屏操作步骤见运行手册 `dist/acceptance/20261222-r203-paired/device-runbook.md`（gitignored）。

## 7. 阻塞清单（解除前置）

| 屏 | 阻塞原因 | 解除前置 |
|---|---|---|
| `g2-deliverables` | 会话产物驱动，状态流转来自真实产物 | 含交付物 / 审批文件的隔离样本会话 |
| `g2-forge-changes` | 差异来自真实变更集，离线无法复现 diff 行级高亮 | 含变更集的隔离工作区；added/deleted 配色样本 |
| `g3-settings-account` | 登录态、配额、公告来自后端 | 已登录与未登录两态授权账号；配额公告样本 |
| `g4-message-bubbles` | 消息内容与 markdown 依赖真实会话 | 含多轮用户 / 助手 / 推理 / 工具调用卡的隔离会话 |
| `g4-connectors` | 连接器清单与配置状态来自宿主 | 已配置连接器的宿主环境 |

部分受限（非完全阻塞，拍摄时记录受限项）：`g1-model-pane`、`g3-settings-models`（后端模型 / 密钥）、`g3-plugin-market`（远程目录）、`g4-workspace-picker`（宿主文件系统）。

## 8. 未决项

- 批次 B 的 14 屏 fixture 待按锚点补建；补建优先静态结构稳定、样式资产齐备的屏（右坞标签栏、侧栏壳层、输入卡空态）。
- 真机配对未开始；现有离线证据与既有 R196–R204 真机记录均不构成 P1.2 逐屏同屏对照结论。
- 某屏若要固化为可重复门禁，需补 `--self-test` 变异臂并接入 `.github/workflows/gates.yml`，本轮不改门禁。
- 设备当前为浅色；深色主题对照需在设置切换后重采；hover 态归 PC / 鼠标链路，触屏不采 hover 正例。
