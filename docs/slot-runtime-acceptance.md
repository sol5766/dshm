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

## 6. 边界

- 不改生产代码、不改既有门禁、不改契约来「消红」；本工具只读契约与两侧源码。
- 不把 static / synthetic / real DOM 的结果写成真机通过；不把 `webui-fallback` 写成 native。
- 只依赖 Node 内建模块，不新增依赖。
- 无解包核心树时不做 id/scope 对账，输出明确「跳过」，不把契约当核心事实。
