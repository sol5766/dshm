# 设计说明（r19.5 真机验收候选）

> 本文描述当前代码（包版本 1.2.0 / r19.5 真机验收候选的重复救援标记 fail-closed 修复）的实际实现和边界，
> 不把设计意图写成已验证结果。当前**不是 r17 候选，不是 stable，也不是生产可用版本**。
> r19.4 外部独立审验发现重复标记未全部 fail closed，r19.4 未通过；r19.5 修复尚未经过
> 外部独立桌面复跑，且**真实 DSHM／ArkWeb／HarmonyOS 真机验收仍未执行**。
> 恢复写入成功只代表文件级校验/复验通过，不代表目标核心的冷启动兼容性已验收。

## 1. 形态

- 纯宿主插件，无 `dsh.client`、无静态 inject、零第三方运行依赖；
- `lib/index.js` 负责挂载和路由组合；
- `lib/rescue.js` 负责启动失败页注入、救援 rows 写入与回滚；
- `lib/backup-service.js` 负责备份/恢复服务的任务、状态、HTTP 子路由、自动基线与触发来源审计；
- `lib/backup.js`、`lib/restore.js`、`lib/zip.js`、`lib/format.js`、`lib/util.js`
  分别负责打包、恢复、ZIP、格式和通用文件操作；
- `lib/client.js` 是 webServer `tapIndex` 注入的单文件 UI。

## 2. 版本分类与恢复模式

### 2.1 四个版本字段

`RESTORE_VERSION_FIELDS` 固定为：

| 字段 | 含义 |
|---|---|
| `coreVersion` | 安装核心版本 |
| `upstreamDshVersion` | 上游 DSH 版本 |
| `sessionFormatVersion` | 会话格式版本（数字） |
| `workspaceDomainVersion` | 工作区注册表格式版本（数字） |

`describeVersionComparison(source, target)` 除原有 `level/warnings` 外，新增
`reasons[]`、`source`、`target`、`differences[]`、`restoreMode`、`crossVersionRequired`、
`crossVersionAllowed`、`coreKnown`、`formatsKnown`、`formatsMatch`。

### 2.2 四类 level

| level | 判定 | 恢复处理 |
|---|---|---|
| `exact` | 四个版本字段一致 | `restoreMode=exact`，常规同版本恢复 |
| `core-mismatch` | 核心版本不同，或上游 DSH 版本不同（两者均可确认时） | 仅当核心可确认且 `formatsMatch` 时 `restoreMode=cross-version`、`crossVersionRequired=true`；否则不允许跨版本 |
| `format-mismatch` | 会话格式或工作区格式不同 | 拒绝 |
| `unknown` | 核心版本未知（`unknown`/空/未确认），或会话/工作区格式版本未知 | 拒绝 |

- **跨版本只限“核心/上游不同但备份格式可识别、会话格式与工作区格式明确且一致”**；
- 核心未知、格式不同、格式未知都不进入跨版本流程；
- 只有格式明确且相等（`formatsKnown && formatsMatch`）才设置 `crossVersionAllowed=true`；
- 新增导出：`RESTORE_MODE_EXACT`、`RESTORE_MODE_CROSS_VERSION`、`RESTORE_VERSION_FIELDS`、
  `CROSS_VERSION_RISK_ITEMS`、`crossVersionRisks()`、`pickVersionFields()`、
  `versionTupleOf()`、`diffVersionTuples()`。

### 2.3 版本元组冻结

预览时把 `{source, target}` 的四个字段冻结为 `internal.versionTuple`；执行恢复前重新
`describeVersionComparison` 并逐字段比对。任何字段变化、`exact ↔ cross-version` 模式变化、
或退化为 `unknown` / `format-mismatch`，都在 staging/目录/写入之前拒绝。

## 3. 备份

- 目标为当前 profile 对应的 DSHM home；
- 排除凭据、临时文件、`.virtfs_metadata`、会话临时文件等已声明规则；
- 备份包内含明文聊天和工作区内容，manifest 只记录插件 name/version 等元数据；
- 打包前汇总容量、条目数、单条目和 manifest 上限；写后重新读取并校验；
- 会话采用两阶段：先只读计算 size/SHA 和结构检查，容量预检通过后重读并比对
  size/SHA/稳定状态，再写 staging；变化时 fail closed 并清理 staging；
- 备份任务和校验/预览/恢复共用单任务槽，避免并发写；
- 每条新备份的来源由服务端生成并记录（见第 4 节），不信任客户端提交的来源字符串。

## 4. 触发来源、自动基线与异常抢备

### 4.1 五类 triggerSource

`TRIGGER_SOURCES` 只允许以下常量：

| 常量 | 值 | 产生方式 |
|---|---|---|
| `USER_MANUAL` | `user-manual` | 公开 `POST /backup/api/backup`（只允许 manual） |
| `STARTUP_BASELINE` | `startup-baseline` | 内部自动基线调度 |
| `HOST_LOADER_FAILURE` | `host-loader-failure` | Host loader 检测到 `fiber.state=3` 后自动异常抢备 |
| `USER_EMERGENCY_NORMAL` | `user-emergency-normal` | `POST /backup/api/emergency` 且 `origin=normal` |
| `USER_EMERGENCY_FAILURE_PAGE` | `user-emergency-failure-page` | `POST /backup/api/emergency` 且 `origin=failure-page` |

- 服务端把来源写入 `state.backupOrigins`，有界保留 50 条（按 `at` 取最新）；
- 任务开始/完成/失败日志都带 `triggerSource`；
- `buildState()` 提供 `baselineConfig`、`emergencyConfig`、`recentBackupOrigins`（最近 10 条）、
  `hostFailureDiagnosis`；备份列表项新增 `triggerSource`、`triggerSourceKnown`、`triggerJobId`、`triggerAt`；
- 历史备份没有来源记录时前端显示“历史备份，来源未记录”。

### 4.2 自动基线默认关闭

- `DEFAULT_CONFIG.baseline = { enabled: false, delayMs: 90000, minIntervalMs: 24h }`；
- `config.json` 不存在：不创建配置文件、不调度自动基线、不写基线；
- 只有 `config.json` 明确写 `baseline.enabled === true` 才注册调度；缺失、`false`、
  字符串 `"true"`、数字 `1` 等一律关闭；
- `buildState().baselineConfig` 暴露 `enabled`、`explicitlyEnabled`、`delayMs`、
  `minIntervalMs`、`sourcePresent`、`autoWritePaused`、`loadError`、`lastTriggerSource`、`lastTriggerAt`。

### 4.3 配置损坏行为

`config.json` 读取失败、JSON 解析失败或顶层不是 JSON 对象时，进入 `pauseAutoWrites()`：

- `baseline.enabled=false`、`emergency.enabled=false`；
- `config.__autoWritePaused=true`，`config.__loadError` 记录原因；
- 自动基线与自动异常抢备都暂停；**手动备份与手动紧急备份仍可用**；
- 启动调度直接跳过，不会把自动任务回退成“默认开启”；
- 状态页显示“配置损坏：本次运行已暂停自动基线 / 自动基线与自动异常抢备已暂停”。

### 4.4 基线间隔与轮换

- 间隔判断取 `state.lastBaseline` 与备份目录中最新 baseline 文件的**较新者**；
- `state` 缺失/损坏/字段不可解析时退回磁盘记录；两者都没有才允许生成；
- 两者记录不一致（相差超过 1 分钟）时按更近的一次跳过并记日志；
- **手动备份与自动基线分别计时**：手动备份不会更新 `lastBaseline`，也不会重置 24h 基线间隔；
- 自动基线关闭时不执行基线轮换；手动备份永不被轮换删除；emergency 轮换只处理 emergency。

### 4.5 Host loader 软失败判定

- 只有 `entry.fiber.state === 3`（FAILED）触发自动异常抢备；
- `no-fiber`（fiber 不存在且未 disabled）只写 `hostFailureDiagnosis`，`decision=diagnostic-only`，
  **不再单独触发自动抢备**；
- 两者并存时只按 `state=3` 触发，并在诊断结果 `failedEntries` 列出具体条目；
- `failedCount` 只统计 `state=3`，no-fiber 计入 `noFiberCount`；
- 诊断只读，不修改任何插件状态。

## 5. 校验与预览

- 校验/预览是后台任务（POST 返回 202 + jobId，经 `/api/state` 轮询）；
- 校验逐条目检查大小、CRC32、声明 SHA-256 和整包 SHA-256；有旁文件时再比对；
- 预览确认 manifest、来源版本、目标是否全新、路径映射和冲突；
- 版本处理（`inspectBackup`）：
  - `format-mismatch` → `BACKUP_FORMAT_INCOMPATIBLE`（422）；
  - `unknown` → `BACKUP_VERSION_UNKNOWN`（422）；
  - `core-mismatch` 且 `crossVersionAllowed !== true` → `BACKUP_FORMAT_INCOMPATIBLE`（422）；
  - `core-mismatch` 且允许时，生成**只读预览**，要求用户后续显式跨版本确认；
- 预览仍要求：目标全新、无冲突、容量/完整性校验通过、TTL 30 分钟、`previewId` 身份一致；
- preview 新增字段：`restoreMode`、`crossVersionRequired`、`crossVersion`、`versionLevel`、
  `versionWarnings`、`versionDifferences`、`versions:{source,target}`、`crossVersionRisks[]`、
  `crossVersionNotice`；
- internal（服务端）新增：`versionTuple`、`restoreMode`、`crossVersionRequired`、
  `versionLevel`、`versionWarnings`、`sourceVersions`、`targetVersionFields`、
  `versionDifferences`、`crossVersionRisks`；
- 跨版本风险由服务端生成 7 条固定项（会话、工作区/注册表、引用关系、不恢复插件/凭据、
  复验成功≠兼容性验收、冷启动风险、回滚不保证完整）。

## 6. 恢复执行

`executeRestore(runtime, internal, { onProgress, crossVersionConfirm })`：

1. 预览必须是可恢复状态且无冲突；
2. `restoreMode=cross-version` 且 `crossVersionConfirm !== true` →
   `CROSS_VERSION_CONFIRM_REQUIRED`（409），**在 staging 解压、目录创建、目标写入之前**；
3. 重新计算版本关系，并与 `internal.versionTuple` 逐字段比对；变化时
   `RESTORE_VERSION_CHANGED`（409，消息列出哪一项变化），退化为未知/格式不兼容时返回
   `BACKUP_VERSION_UNKNOWN` / `BACKUP_FORMAT_INCOMPATIBLE`；
4. 复核备份文件路径、大小、整包 SHA-256；
5. 重新检查目标全新、目标指纹、映射和冲突；
6. staging 解压并逐条目校验 CRC/大小/SHA-256；
7. 写目标前保存 registry 快照并回读比对；
8. 用内存 journal 记录本次创建的文件/目录和 registry 三态；
9. 写会话、附件、工作区文件和 registry；
10. 以 staging 为可信源做恢复后逐项复验；
11. 成功返回 `needsColdRestart=true` 并设置 `pendingRestart`；失败尽力回滚。

成功报告新增：`restoreMode`、`crossVersion`、`versionLevel`、`sourceVersions`、
`targetVersions`、`versionDifferences`、`crossVersionNotice`、`stage`。
失败报告新增：`restoreMode`、`crossVersion`、`versionLevel`、`sourceVersions`、
`targetVersions`、`stage`；仍含 `code`、`rolledBack`、`noTargetChanges`、`rollbackFailures`、
`rollbackWarnings`、`registrySnapshotPath`、`needsColdRestart`。

跨版本成功提示原文：

> 跨版本恢复写入及文件复验成功。此结果不代表目标核心已通过兼容性验收。必须立即冷重启，并在重启后核对会话、工作区、附件和文件。

**成功不代表冷启动兼容性验收**：文件写入和恢复后复验只证明本工具的文件级一致性，
不证明目标核心能正确打开会话、识别工作区/注册表和附件引用。

## 7. HTTP 契约

### `POST /backup/api/restore`

- 必须 `confirm:true`，否则 `CONFIRM_REQUIRED`；
- 预览为 cross-version 时必须 `crossVersionConfirm:true`，否则
  `CROSS_VERSION_CONFIRM_REQUIRED`（409，且**不创建任务、不删除预览**）；
- `allowVersionMismatch` 等未知字段一律无效，不能替代 `crossVersionConfirm`；
- 预览的版本级别不是 exact/core-mismatch 时按格式不兼容或版本未知拒绝；
- 任务提交后删除对应预览；执行前服务端还会独立重算版本元组。

### `POST /backup/api/backup`（公开接口）

- 只创建 manual；`kind:"baseline"` 或任何非 manual → `BACKUP_KIND_NOT_ALLOWED`（400）；
- 必须 `confirm:true`，否则 `CONFIRM_REQUIRED`（400）；
- 缺省 kind 视为 manual，来源固定 `user-manual`。

### `POST /backup/api/emergency`

- body 可带 `origin: "normal" | "failure-page"`；其他值 → `INVALID_ORIGIN`（400）；
- 映射常量：`user-emergency-normal` / `user-emergency-failure-page`，不接受任意客户端字符串；
- 自动异常抢备（`host-loader-failure`）只由内部 loader 扫描触发，公开接口不能指定。

## 8. 前端（lib/client.js）

- 预览：cross-version 显示固定危险提示“核心版本不一致，本次属于跨版本恢复，不属于同版本恢复。”
  + 四项版本对照 + 7 条风险 + 复选框“我已阅读并理解上述跨版本风险”；
- 勾选后仍需再点一次“再次点击确认恢复”才提交，提交带 `crossVersionConfirm:true`；
- 勾选/二次确认绑定 `previewId` + 版本元组；换备份、重预览、版本变化即清除；
- 恢复结果：`ok !== true` 时绝不出现“恢复已完成”；分三支（未写目标 / 已完整回滚 /
  回滚未完成）；跨版本成功显示兼容性未验收提示；
- 手动备份提交 `{kind:"manual",confirm:true}`；紧急备份带 `origin`；
- 安全中心显示自动基线状态（关闭（默认）/已明确开启 + 延迟/间隔/最近来源）、
  触发来源映射、宿主失败诊断（含 `fiber.state=3` 触发条目与 no-fiber 仅诊断结论）。
- 入口：DSHM 侧边栏“安全中心”由 DOM 注入的低频补挂入口打开；浮动气泡默认不显示，可在气泡设置中开启，开启后是同一面板的快捷入口。
  侧边栏入口只在健康页、Host `/health` 通过且侧边栏 DOM 可挂载时存在；找不到侧边栏时可退化为
  右缘悬浮入口，但用户隐藏气泡后该兜底入口也不得再出现。隐藏气泡只移除气泡 DOM，
  不改变任何安全逻辑或自动任务。
- 五标签页：`救援`、`备份/恢复`、`状态/诊断`、`使用说明`、`气泡设置`；沿用
  `.dshm-sec-tabs` / `.dshm-sec-tab` / `active`，并补 `role=tablist|tab|tabpanel`、
  `aria-selected`、`aria-controls`、`aria-labelledby` 和方向键/Home/End。
  每次只渲染当前标签主体；全局状态提示与任务卡片放在标签内容之外，切换标签不重置任务、
  不重复提交、不中断轮询。
- 两态：正常态默认 `状态/诊断`；`救援`页不渲染停用操作，仅存在历史救援写入时保留必要的
  回滚清理入口（仅状态可写且无任务冲突时可点击，仍走原 `/restore` 与 confirm）。
  真实紧急态默认 `救援`；完整救援操作保留，说明在本页上部，其他标签不重复长文。
- 使用说明：气泡入口为简洁版、侧边栏为详细版，默认折叠；失败页救援说明在真实异常时自动展开。
  紧急安全中心的详细说明只在首次进入紧急态时自动展开一次，用户收起后重渲染不得再次展开；
  关闭面板后重新进入可重新默认展开。原“使用注意事项”区块已删除，必要警示并入新说明。
- 恢复结果：摘要直接可见；文件路径、清单和完整报告放入默认折叠的 `<details>`，内容不截断。
- 颜色：背景色/文字色分别提供预设色块（`aria-pressed` + 蓝色边框）和 `#RRGGBB` 输入；
  合法值立即更新预览/真实气泡并同步色块，非法值显示错误且不改变原有效颜色；
  不再使用原生 `input[type=color]`。渲染时捕获/恢复活动输入，避免刷新导致焦点丢失。
- 图片：标准 file input + `FileReader` 在本机页面读取 PNG/JPEG/WebP/GIF，单张 ≤2 MiB；
  读取后用 `Image` 实际解码，只有 `naturalWidth/height > 0` 才提交；MIME 伪造、损坏或
  尺寸无效时显示错误并保留旧图。异步读取/解码带单调递增选择序号，旧回调不得覆盖新图、
  清除后的空状态或更新错误；清除/恢复默认同时使在途操作失效，读取中显示状态。
  图片模式透明、无边框/圆角/内边距/阴影，等比 `contain`、不叠文字、文字仅作 aria/title；
  可清除。图片以受限 data URL 保存到 Host 私有外观文件，不发起网络上传，不进入会话/工作区/备份包。
- 大小：50%～200%，滑块调整真实气泡的宽高/内边距/字号（非 `transform`），可点击区域随盒子同步。
- 气泡外观持久化：新增窄化 `GET/PUT /dshm-boot-rescue/ui-prefs`，只读写
  `$DSH_HOME/dshm-boot-rescue/bubble-ui.json`；字段白名单为
  `text/bg/fg/scale/hideBubble/image`。Host 独立校验文字长度、`#RRGGBB`、50–200 整数、
  布尔 hideBubble、允许类型 data URL、原始 ≤2 MiB、精确 `size`、禁止额外字段/SVG/远程 URL/路径；
  请求体上限 3 MiB。写入用临时文件 + rename 原子替换，单次只保留一份设置；损坏或非法文件
  回退默认并记录不含图片内容的日志，不暂停自动备份/异常检测/救援。
  GET/PUT 均要求本机回环、Host 回环、同源和 `sec-fetch-site`，PUT 复用现有 mutation 校验。
  客户端按字段跟踪 dirty：旧 GET 只填充未修改字段，已修改字段保留本页值；首次 PUT 等待
  本次 GET 完成后再提交完整合并结果，GET 失败时不写入默认快照并显示保存失败；
  当前页面不自动重试初始 GET，用户需刷新页面后重试。
  持久化图片用独立 `pendingStoredImage`/`storedImageToken` 管理：解码期间修改文字、颜色、
  大小或隐藏状态不取消图片，保存负载暂用待解码图片元数据，避免写成 `image:null`；
  只有清除、换图、恢复默认才使待解码图片失效。连续修改串行保存，旧 PUT 不覆盖新状态，
  保存失败显示“本页已生效，但保存失败，重启后可能恢复”。
  图片模式预览与真实气泡同为 `round(48 × scale)`，并显式覆盖 CSS `min-width:88px` /
  `min-height:36px` 为 0；回到文字模式时恢复文字预览最小值。
  不使用任何浏览器持久化存储；只影响外观与显隐，不参与任何安全判定。

## 9. 救援与回滚

- 只写 `<profile>/.dshm-plugin-rows.yml`，不回退到 `cordis.patch.yml`；
- profile 无法确认、连接非本机回环、结构无法解析、外部并发修改时 fail closed；
- 写入前保存快照，写后回读校验；
- 标记分三类：活跃（精确标记 + 匹配 id + 严格 `disabled: true` + 无额外缩进字段）、
  遗留（同样精确结构但 `disabled: false`）、异常（id 不匹配/缺行/非法值/额外字段）。
  只有活跃块计入 `disabledByRescue`；
- 恢复只删除活跃精确三行块；遗留块只移除本插件标记注释，保留 id 和 `disabled: false`，
  单独返回 `cleanedMarkers`，不伪报为恢复启用；异常块不自动删除或改写；
- 对遗留精确块再次停用时复用同一块改为 `disabled: true`，不追加重复 id/标记；
- `renderDisableRows()` 在纯函数内部对请求 ids 去重；即使绕过 HTTP 层直接传
  `["x","x","x"]`，也只生成一个标记块，`added/already/reactivated` 不重复计数；
- 救援列表不再提供行内恢复按钮；失败页底部统一入口按活跃/遗留数量显示，并保留 5 秒二次确认；
- 不自动停用/卸载插件，不删除用户数据；
- 写入/回滚成功后必须冷重启，重启后只读确认是否生效。

## 10. 任务与状态

- 备份、校验、预览、恢复共用一个运行中任务槽；重复提交返回 409；
- 任务状态包含真实 `running`、`failedPhase`、`warnings`、`stateSaveError`、
  `lockReleaseError`，终态后不再显示为运行中；
- 恢复成功或未确认干净回滚的失败会要求冷重启；
- 成功结果持久化到 state，刷新页面仍可读取。

## 11. 共存与写入权限

- 检测到旧 `dshm-backup` 时只读共存，备份写入、恢复、轮换和基线禁用；
- 只有明确 `absent` 且 profile 可确认时才允许写入；
- 状态未知一律 fail closed；不自动停用/卸载旧插件。

## 12. 当前边界与验收状态

- 包版本 1.2.0；当前为 **r19.5 真机验收候选（重复救援标记 fail-closed 修复）**，
  **不是 r17 候选，不是 stable，不是生产可用**；
- **r19.3 已完成外部独立桌面审验（历史）**：Node 24 核心 135/135、Host `/ui-prefs` 8/8、
  新增真实 Chromium 11 组、原有 Chromium 21/21、60,000 条目长任务通过、契约 167、
  静态 115/1、Python 108/2、原始制品 `npm pack` 17 个并与原始上传 ZIP 逐字节一致。
  这些是**r19.3 的外部独立桌面结果，不能写成 r19.4/r19.5 复跑，也不是真机结果**；
- **r19.4 外部独立审验发现“有效块＋异常重复标记没有全部 fail closed”，r19.4 未通过**；
  r19.5 改为先统计全部原始标记行，同一非空 id 出现多次时移除该 id 的全部 active/legacy，
  并保留异常位置/原因；
- 本轮修改同时涉及运行代码和文档，新 ZIP 必须重新计算 SHA-256 并重新核对发布清单；
  **不能沿用原始 ZIP 的“逐字节一致”结论**；
- **r19.5 真机验收仍未执行**；文件选择器、GIF、触摸、大图内存和透明图片呈现仍需设备复核；
- 修订方本机自测：42 项 DOM 契约、Node 22 核心 156/156、Python 115/2、
  `check.mjs` 167、`check_static.py` 115/1；本机无 `CHROMIUM_BIN`，未执行真实 Chromium、
  Node 24 或 60,000 条目长任务，也未执行真机验收；
- 用户于 2026-12-04 回报：r17 计划内其余手机和平板检验均已通过；自动基线显式开启、间隔、
  轮换、配置损坏四项真机测试按用户决定跳过；因存在跳过项，不宣称 r17 完整真机验收已执行。
  **r17 是历史结果，不能写成 r19.3 验收**；
- 跨版本仅限核心/上游不同但备份格式可识别、会话格式与工作区格式明确且一致的场景；
  核心未知、格式不同、格式未知仍不支持；不承诺任意版本可恢复；
- 跨版本成功不代表冷启动兼容性验收；`allowVersionMismatch` 等旁路无效；
- 自动基线默认关闭，配置损坏不会自动开启任务；no-fiber 不触发自动异常抢备；
- 单会话整文件读、单帧 zstd 完整解压、恢复端整读和长行内存风险仍存在；
- 完整恢复链、主力平板和崩溃后自动回滚未验收；不宣称“绝对安全”或“全部功能已验收”。
