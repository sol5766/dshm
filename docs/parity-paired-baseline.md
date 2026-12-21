# P1.2 逐组同屏对照：原版 WebUI 离线基线工作流

> 适用轮次：R202 配对基线（worktree `D:\Temp\dshm-r202-paired`，分支 `codex/r202-paired`，基线 commit `2ea32fc1`，核心 `0.3.0-rc.4+dshm.41`）。
> 分组顺序沿用 `docs/PARITY-AND-PLUGIN-GAPS.md` 的 P1.2：加号/斜杠及子菜单 → 文件/页签/右坞 → 设置/插件管理 → 其余壳层和内容。

## 1. 任务与边界

本轮只推进 P1.2 的**离线基线**部分：为四组界面建立可复用的成对截图/证据工作流与清单，能离线生成的原版 WebUI 截图/DOM 证据落本地 `dist/`，不污染 tracked 源码。

明确不做（沿用 AGENTS.md §2、§5）：

- 不跑 DevEco 构建，不碰真机 `7ZU0226403000317`；
- 不改版本号、签名、`resfile/`、核心容器、真实数据；不推送；
- 离线证据必须 0 网络请求；核心树 `@deepseek-ai` 只做只读引用；
- 不新增 DOM 读取或几何观察协议；既有槽位边界以 `docs/slot-runtime-acceptance.md` 为准。

## 2. 复用的既有 harness（不重造轮子）

| 既有能力 | 位置/口径 | 本轮复用方式 |
|---|---|---|
| Edge + playwright-core 离线回放 | 既有落位 `D:/Temp/dshm-goal2-samples/browser/node_modules/playwright-core`；`channel: 'msedge'`；context `offline: true` + `route('**/*')` abort | 采集驱动 `tools/parity-paired/capture-offline.mjs` 直接沿用，不引新浏览器依赖 |
| 核心树只读源码/样式 | `<repo>/dist/core/work/dsh-core-*/node_modules/@deepseek-ai`；本轮引用基线工作树 rc.4+dshm.41 | 按屏幕锚点注入对应 `.module.css` 与 theme token 表 |
| 添加菜单宽度断点结论 | 既有 r193 离线回放：256/280/320/367/368/768 六档；surface 圆角 16、行高 72、圆角 12、内距 `6px 12px` | 清单 `g1-add-menu` 直接引用，不重复测量 |
| 市场控件度量 | 既有 r51 记录：Pill h24/r999/12-18；搜索框 h32/r12；工具条 sm 按钮 h28/r8/12-18/500 | 清单 `g3-plugin-market` 直接引用 |
| 槽位契约 | `tools/lib/webui-slot-contract.json`（151 槽位 root/session/session-maybe） | 四组槽位归属以契约为准，不在清单里另造槽名 |
| QA RPC 模式 | 既有 acceptance 目录 `qa-rpc.mjs`（127.0.0.1:13131 + `DSHM_QA_TOKEN`） | 真机配对阶段沿用，本轮不调用 |
| 既有视觉/状态门禁 | `tools/check-pixel-state-parity.mjs`、`check-plugin-page-parity.mjs`、`check-settings-pixel-scale.mjs` 等 | 本轮不重复实现；新增屏幕若要固化为门禁，另走门禁评审与 `--self-test` |

## 3. 产物布局与命名

### 3.1 离线证据（`dist/` 已 gitignore，不入库）

```
dist/acceptance/<batch>/<group>/<screen>/
  webui-<screen>-<theme>-<viewport>.png    原版基线截图（headless Edge，fullPage）
  webui-<screen>-<theme>-<viewport>.json   DOM / 几何 / 排版 / 色值 / 状态指标
  manifest.json                            环境、核心版本、锚点、变体、缺口、产物清单
```

- `theme`：`light` / `dark`（`body[data-ds-dark-theme]`）。
- `viewport`：`tablet-qapair`（2090×1394，与真机平板 QA 窗同窗）、`narrow`（320×640，窄菜单/窄栏断点）、`wide`（768×640，宽态对照）。
- 真机配对阶段补齐 `native-<screen>-<theme>-<viewport>.png`，与 `webui-*` 一一对应；状态差异（idle/hover/pressed/focused/selected/disabled/skeleton）记录在指标 JSON 的元素状态字段里，并列状态行在同一 fixture 内采集。

### 3.2 可入库物

| 文件 | 内容 |
|---|---|
| `tools/parity-paired/groups.json` | 四组 30 屏清单：WebUI 真源锚点（包/路径/选择器）、样式资产、状态、合成数据说明、采集选择器、离线状态、缺口、真机步骤 |
| `tools/parity-paired/capture-offline.mjs` | 离线采集驱动：解析核心树、注入真实 CSS、按主题×视口采集截图与指标、写 manifest；含 `--self-test` |
| `tools/parity-paired/fixtures/` | 离线静态 fixture（DOM 锚定随包源码，不含网络请求） |
| 本文件 | 工作流、采集项、判读规则、边界与后续步骤 |

## 4. 采集项

每屏按以下五类采集（字段明细见 `groups.json` 的 `sharedRules.collection`）：

- **DOM**：标签、role、`aria-label/selected/checked/disabled/current`、文本与别名、`data-key/data-source` 锚点、子项数与顺序。
- **几何**：bounding rect（x/y/width/height）、相对卡片原点偏移、行高、gap、内距、圆角、窄窗收缩与断点。
- **排版**：fontSize、fontWeight、lineHeight、fontFamily、字色、对齐与省略。
- **色值**：背景 fill、hover/pressed fill、描边颜色与宽度、图标色、透明度、弹层材质/底色 token。
- **状态/可见性**：idle、hover、pressed、focused、selected、disabled、checked、skeleton/空态；display/visibility/opacity、滚动溢出、宽度贴合、尾项渐变提示。

## 5. 判读规则（与原生截图对照）

1. **配对条件**：同主题、同视口与缩放（`deviceScaleFactor=1`）、同合成数据、同输入模态；键盘焦点态与指针悬停态分别采集，不混采。
2. **几何**：弹层/卡片主尺寸与位置误差 ≤2 CSS px；行高、字号、间距以离线测得的 CSS 像素为准；窄窗断点两侧行为一致。
3. **色值**：WebUI alias token 与原生资源/系统色一一对应；同一交互态底色、字色、图标色一致；hover/pressed/focused/selected/disabled 各自独立成对，禁止一态代表另一态。
4. **结构**：菜单层级、分组标题、分区标题、选项顺序、钻取子菜单、空态/骨架态与原版对齐。
5. **状态保真**：保留各控件自己的 hover、pressed、focused、selected、disabled 与材质；禁用行不亮 hover；选中态不与悬停态互相覆盖。
6. **离线不可判**：真实插件清单、登录/配额态、网络数据、进场/退场动画、振动、原生弹窗壳与系统级遮罩；一律记入缺口，留真机复核。

## 6. 四组清单与本轮离线状态

明细以 `tools/parity-paired/groups.json` 为准（每屏含锚点、采集项、缺口、真机步骤）。状态口径：

- `done`：离线 fixture 与 WebUI 证据已闭环，且已按 §7 与真机配对核对；本轮之前入库的 3 屏为离线基线口径，真机配对仍待办。
- `fixture-ready`：fixture 与离线 WebUI 截图/指标已生成，**真机配对尚未完成**；不得在配对核对前改标 `done`。
- `anchor-mapped`：锚点（包/路径/选择器）已定位，fixture 未建。
- `blocked`：需要运行时数据，离线不可复现。

汇总（done 3 / fixture-ready 8 / anchor-mapped 14 / blocked 5，共 30 屏）：

| 组 | 槽位族 | 屏数 | 状态分布 |
|---|---|---|---|
| G1 加号/斜杠及子菜单 | `conversation.input.overlay`、`input.model.pane`、`plugins.add.actions` | 6 | done：`g1-trigger-menu-root`、`g1-menu-state-matrix`；fixture-ready：钻取子菜单、添加菜单；anchor-mapped：命令弹出层、模型弹层 |
| G2 文件/页签/右坞 | `rightbar`、`rightbar.session`、`sidebar.right.pane.tab`、`sidebar.right.tab.*`、`deliverables.*`、`forge.*` | 7 | fixture-ready：文件导航树、引导页签；anchor-mapped：标签栏、预览页签、会话头部；blocked：交付物、变更差异 |
| G3 设置/插件管理 | `settings.*`、`plugins.*` | 7 | fixture-ready：通用设置、插件管理页、插件市场；anchor-mapped：模型、其余设置、安装对话框；blocked：账号区 |
| G4 其余壳层和内容 | `shell.*`、`sidebar.*`、`conversation.chat.*`、`contextMenu.*`、`connectors.*`、`workspace.picker.*` | 10 | done：`g4-context-menu`；fixture-ready：通知提示；anchor-mapped：侧栏、会话行、空态 Hero、输入卡、工作区选择、顶栏；blocked：消息气泡、连接器 |

### 6.1 已生成离线证据

**批次 20261221-r202-paired（既有离线基线）**

- `dist/acceptance/20261221-r202-paired/g1/g1-trigger-menu-root/`：斜杠菜单根视图，light/dark × 3 视口，共 6 截图 + 6 指标 JSON + manifest。实测行高 34、圆角 12、内距 `6px 8px`、字号 13/行高 20；高亮行底色 `rgba(38,49,72,0.06)`（light）；禁用行 `aria-disabled` + 0.4 透明度；骨架条 `bg-skeleton` token。
- `dist/acceptance/20261221-r202-paired/g1/g1-menu-state-matrix/`：同 fixture 的状态矩阵变体（idle/active/selected/disabled/skeleton）。
- `dist/acceptance/20261221-r202-paired/g4/g4-context-menu/`：右键上下文菜单，普通项/选中标记/分隔线/危险项/禁用项；危险字色 `rgb(236,19,19)`（light `state-error-primary`）。

**批次 20261222-r203-paired（本轮新补 fixture-ready）**，输出根 `dist/acceptance/20261222-r203-paired/`，每屏 light/dark × narrow/tablet-qapair/wide 共 6 截图 + 6 指标 JSON + manifest：

- `g1/g1-trigger-menu-drill/`：钻取子菜单，两级面包屑（上级返回 / 当前级 `crumbCurrent`）+ 下级列表（普通/高亮/禁用行）。
- `g1/g1-add-menu/`：加号添加菜单，插件/工具/技能/本地文件合成行；行高 72、圆角 12、内距 `6px 12px`。
- `g2/g2-files-navigator/`：文件导航树，标题区、搜索框、两层目录树（展开目录 + 两个文件、收起目录、当前选中行）。
- `g2/g2-guide-tab/`：引导页签，罗盘 Hero + 三个合成入口胶囊 + More 锚点。
- `g3/g3-settings-general/`：通用设置，外观三立方体、开关行（开/关）、版本行。
- `g3/g3-plugin-manager-page/`：插件管理页，页头工具条 + 已安装卡片（启用/停用/失败三态）+ 审批提示条。
- `g3/g3-plugin-market/`：插件市场，搜索框 + 分类 Pill + 三张合成卡片（含不可安装对照行）。
- `g4/g4-toast-tooltip/`：通知条（图标 + 文案 + 动作）+ 提示气泡（文案 + 键位帽）；离线在 fixture 内复位固定定位与进场/退场动画。

- 两批全部变体 `blockedRequests = 0`，`cssMissing = []`，`elementMissing = []`；fixture 只放静态结构与合成样本，不替代真机结论。

### 6.2 各组关键缺口（明细见清单）

- **G1**：真实候选来自宿主命令/插件注册，离线为合成样本；子菜单 side/page 锚点定位与翻转由真机复核；进场动画与 overflow 渐变未采动画帧。
- **G2**：文件树、预览内容、会话头部视图随真实工作区/会话变化；交付物与变更差异依赖真实产物与变更集，离线只留结构位。
- **G3**：插件清单、构建状态、密钥与已配置模型来自后端/宿主；账号登录态与配额公告离线不可复现；市场卡片来自远程目录。
- **G4**：消息内容与 markdown 渲染、连接器配置状态依赖真实会话/宿主；Hero 光感与进场动画离线静态复现；弹层锚点、焦点顺序与读屏、IME 合成态留真机。

## 7. 后续真机配对执行步骤

> 逐屏分类（A 可直接配对 / B 待补 fixture / C 阻塞）、证据字段与既有真机复用配对点见 [parity-paired-device-plan.md](parity-paired-device-plan.md)；可执行拍摄步骤见 gitignored 运行手册 `dist/acceptance/20261222-r203-paired/device-runbook.md`。

1. **准备**：覆盖安装隔离 QA 包与样本数据；记录主题、语言、缩放、视口（2090×1394）；沿用既有 QA RPC 与截图口径，不改设备配置。
2. **复现状态**：按 `groups.json` 各屏 `deviceSteps` 逐条复现；同一屏的 hover/pressed/focused/selected/disabled 分别停留截图。
3. **落盘配对**：`native-<screen>-<state>-<theme>-<viewport>.png`（命名口径见 `parity-paired-device-plan.md` §6.1）与离线 `webui-*` 一一对应；截图后回填对应 manifest 的配对记录。
4. **对照判读**：按 §5 规则核对几何（≤2px）、色值 token 对应、状态保真与结构顺序；差值记入配对报告，超出既有离线结论的条目先查是否需要补门禁。
5. **关闭缺口**：清单中 `blocked`/`anchor-mapped` 屏逐条补 fixture 或真机证据；真实数据态以真机为准，离线合成样本不替代真机结论。
6. **回归**：改动 ArkTS 后按 AGENTS.md §4 跑 `check_ets_files`/`check_cpp_files` 与相关既有门禁；不得借对照新增宿主 DOM 读取或几何观察。

## 8. 采集驱动用法

```bash
# 列出全部分组/屏幕与离线状态
node tools/parity-paired/capture-offline.mjs --list

# 采集指定屏（默认输出到 dist/acceptance/20261221-r202-paired/）
node tools/parity-paired/capture-offline.mjs --group g1 --screen g1-trigger-menu-root

# 指定核心树 / 批次 / 输出根
node tools/parity-paired/capture-offline.mjs --webui-root <@deepseek-ai 目录> --batch <目录名> --out <输出根>

# 自检：离线启动 Edge、渲染内联 fixture、复测悬停底色变化
node tools/parity-paired/capture-offline.mjs --self-test
```

退出码：0 通过；1 采集/断言失败；3 缺核心树或 Edge 不可用。核心树解析顺序：`--webui-root` → `<repo>/dist/core/work/dsh-core-*/node_modules/@deepseek-ai`（最新修改）→ 基线参考树。

## 9. 未决项

- 其余 27 屏 fixture 待按清单锚点补建；补建时优先静态结构稳定、样式资产齐备的屏（设置通用分组、侧栏壳层、右坞标签栏）。
- 真机配对未开始；离线证据不构成原生一致性结论。
- 若后续某屏要固化为可重复门禁，需补 `--self-test` 变异臂并接入 `.github/workflows/gates.yml`，本轮不改动门禁。
