# 2026-12-19 交接：main 1.2.0 + rc.4 核心已安装，设备为合并后构建

> 下方开篇记录的是 R70 当时的判断。R71 发现旧壳与新 HSP 混装，R74 修复 tablet 产品并核实了真机清单。平板真机验证见 R74–R86，三产品构建与全量回归见 R87，插件字段和搜索设置修复见 R88。

## R70 交接提交

- 分支：`codex/arkts-ui`
- HEAD：`53e78b2a`（rc.4+dshm.41 core 安装；main merge `c6ef2c99`，parents `e9a020c9` + `b3be3b04`）
- 备份：`backup/codex-arkts-ui-pre-main-20261219` → `e9a020c9`
- main 1.2.0/1010041 的 8 个提交已合并，48 个冲突已按语义解决。
- QA 身份文件已 restore 为 shipping 默认；工作树仅未跟踪 `docs/HANDOFF-20261214.md`。

## 已完成并验证

- 通用插件兼容层：CompatUI v1、hostcore DOM 语义适配器、单 C 影子镜像、`compatPush` 动作闭环、checkbox→switch/label 修复、覆盖期暂停 C 快照轮询；此前（旧 QA 数据、合并前分支）在 DevEco Code 真机看到原生镜像及 click→ack→patch 闭环。
- 性能：locale 原生 route、域槽 `domain-models` lite profile、覆盖期降载、lite auth cookie 兑换/硬超时等代码与门禁已落地。lite 真机成功仍未证实。
- UI：R50–R66 对齐修复，R66 清零最后两处旧 `workspace_border` 描边。
- QA 身份安全：`apply.mjs` 要求显式 `DSHM_QA_BUNDLE`/`--bundle`，已有 backup 时拒绝重复 apply；restore 先全量校验；gate `check-qa-identity-guard-r63`。
- **rc.4+dshm.41 核心已装完**：
  - `pack-core --place-in-app` rc=0；resfile 仅 1 份 `dsh-core-0.3.0-rc.4+dshm.41-openharmony-arm64.zip`（137,467,590 B），sha256 `0afcb54e4ec8aa57a45f114f0ac2b0a72d5a626b37506fee75bfbae5023a332d`；旧 rc.2 zip 已清。
  - R70 修复：Windows bsdtar `--force-local` 兼容；`authority-writers` 增 rc.4 契约；`usage` 门禁 stub 补 `react.useState`；directory-profile 版本读配方；settings-handoff 加 rc.4 upstream hash；surface-manifest peer 改 rc.4；`place-host-app` 刷新 storage-binding-policy。
  - 通过：`check-resfile-core-zip`、`assert-resfile-sync`（47 件）、`gen-oss-notices --check`、`check-core-openharmony-patches`（274/0）、directory-profile（含 staged）、桥契约/面/清单/对称性门禁；报告 `dist/acceptance/20261219-r70-core-install/report.md`。
- 合并后 + rc.4 核心真机构建：
  - default `BUILD SUCCESSFUL 20.345 s`、phone `14.934 s`；update-device rc=0（Host HTTP 7→9）；QA 身份用显式 `DSHM_QA_BUNDLE=com.dshm.dshmstartupqa` apply，构建后已 restore。
  - 设备安装成功，启动进入 main 1.2.0 新 UI；清数据后的空 QA profile 中打开“设置”显示完整 C 分区（通用/模型/远程连接/插件/插件清单/插件接口/云同步/核心/预设/技能/设备/关于/开源声明），截图 `dist/acceptance/20261219-r70-device/01-settings-merged.png`。
  - 因为清数据，第三方插件（DevEco Code、dsh-hooks 等）尚未重新安装/启用；DevEco 分区当前不出现属预期。未在合并后构建复测兼容镜像/lite auth。

## R70 设备记录（已由 R74 更新）

- 设备运行的是 **合并 main + rc.4 的 QA 构建**（1.2.0/1010041），QA bundle `com.dshm.dshmstartupqa`，数据为清空后的干净 profile。
- 用户已明确允许清理该 QA bundle 数据并覆盖安装；不要动其它 bundle。
- 后续 QA 构建必须显式 `DSHM_QA_BUNDLE=com.dshm.dshmstartupqa`（或用户确认的新唯一 bundle）；`tools/qa-identity/apply.mjs` 默认已禁用。

## R70 交接时的待办

1. 在此干净 QA profile 中重新安装/启用 DevEco Code、`dsh-hooks`（以及需要的插件），验证：
   - 完整设置中的第三方插件分区与通用 Compat 原生镜像；
   - click→ack→patch、checkbox→switch、select/input、滚动；
   - lite auth 是否真机成功（`DshLiteAuth stage=ready`、`surface.lite.page.begin` 不再 8s timeout）；此前 lite 真机从未成功，非本次合并能证明。
   - 受控输入/IME/旋转分屏/整面回退/暖池恢复、UI 暗/浅逐屏。
2. 观察 rc.4 合并后 main 新特性（账号菜单、网页粘贴/拖选/滚动条、移除桌宠等）与分支兼容层/性能/UI 改动是否互相回归；新 main UI 可能需要重新套用 R50–R66 的部分样式对齐（本次合并后仅构建/设置冒烟，未逐屏对照）。
3. 一些 gate 限制仍需接手者处理：check-settings-domain-slots / post-startup-imports 在本机 Node v20 无法运行（环境限制）；`check-gate-inventory` 既有 2 项清单差异；tablet 未构建；本地未跟踪 `build-profile.json5` 仍是旧格式/仅 debug 签名/无 tablet 映射；`check-pc-api26`/`check-pc-tablet-parity`/`check-computer-control` 等可能受其影响。
4. R65 终审结论：核心兼容层/性能/UI 未达到全部完成标准；本交接不宣称目标全部完成。
5. 合并冲突决策详见 `dist/acceptance/20261219-r69-main-merge/report.md`；rc.4 核心安装详情见 `dist/acceptance/20261219-r70-core-install/report.md`。


## R71 更正与进展（2026-12-19）

**设备仍为旧 entry 壳 1.1.9 / 1010041，配合新版 hostruntime 和 rc.4 核心。** 上文 R70 的 1.2.0 是构建产物版本。此前“覆盖安装成功”和 Host 就绪不能证明新版 entry 生效。

- 设备安装器先更新了 hostruntime，随后因 `ohos.permission.ACCESS_USER_FULL_DISK` 拒绝 entry（BMS 8519711 / BM 9568289）。现用 QA Profile 没有该 ACL。另两份同包名含该 ACL 的调试 Profile 与当前开发证书公钥不匹配。没有替换签名、删除权限或清理数据。继续新壳验收须先解决 QA 签名与授权匹配。
- 旧壳实测：`dsh-hooks@0.14.5` 要求旧版会话依赖。改用正常安装流程安装和启用未修改的 `0.14.9`，在设置侧栏底部看到 Hooks。原生镜像覆盖时停止轮询，点击编辑收到 ack 和 patch（17 → 20 行），新增临时项触发 `patch:invalid-options` 并回退原版。已取消编辑，未保存或执行 Hook。旧壳还观察到重新载入后 15 秒超时和外观切换后局部低对比度。
- 新代码允许唯一的空字符串选项，继续拒绝缺值、非法类型、重复和过长选项。实际协议解析、增量更新与合并测试通过。旧壳出现的原生请求 303 / NetStack 2300047 比 8 秒超时更早。新代码对现有会话发同源受保护 HEAD，兑换分支停止跟随重定向并校验首个 303 和唯一会话 Cookie。8 组模拟传输测试通过。真机是否在零重定向限制下回调拦截器、是否出现 `stage=ready` 和 lite 页面就绪仍待验证。
- `tools/update-device.mjs` 现在优先判失败，合并安装结果不明确时不再用时间戳判成功，启动前比对实装包名、版本码和版本名。设备实读版本差异和混合结果测试通过。
- Node 22.23.4 下设置域槽、rc.4 启动后导入（jitless）、门禁清单及自检通过。18 个 compat/lite 脚本主跑及自检通过。default 调试构建通过，HAP/HSP 均为 QA 1.2.0 / 1010041，身份已恢复。使用 Git 随附 unzip 后，移动升级门禁含实际包检查 51 项通过。账号菜单、网页菜单、粘贴、滚动条已跑相关静态门禁。
- 本地工具链签名检查仍缺 tmux、gh、bash、npm、pnpm 五个目录。未重建 phone/tablet，未验证新版 entry、DevEco Code、IME、旋转分屏、暖池及逐屏深浅色。证据在本机 `dist/acceptance/20261219-r71/`，不纳入版本库。

## R72 合并后兼容修复与产物核查（2026-12-19）

- 原生镜像保留分组禁用状态，提交前复查选项，拒绝失效、多义或禁用的选择。多选框和超出动作值上限的选项使用原版交互。一次扫描内复用已解析的选项，避免重复读取。文本提交遇到受控字段同步还原或拒绝时撤销对应草稿，旧回执不影响后来的编辑，切换 surface 或世代后不复用旧输入组件。输入框、下拉框与按钮按既有 l4 / l3 描边对齐。
- 对齐三壳已注册桥与 41 项能力表，开发环境分区改走兼容层。补回 tablet 源码的账号菜单注入，并在 entry 原生菜单拒绝或撤回时复用独立的“关于DSHM”按钮。删除两处残留桌宠英文理由，补齐暗色透明资源。没有改动权限或产品归属。
- 按 rc.4 重扫得到 151 槽与 23 工厂，172 项有原生挂载，另两项走原版 WebUI。新增的 `app-cast.overlay` 由视频预览按键渲染，原生工作台暂无对应视频层。静态接线与 2902 项合成检查通过，DOM 集成覆盖 5 个模式的 854 项断言。27 个挂载点仍缺少静态尺寸证据，不能由合成结果推定真机几何通过。
- 9 个 ArkTS 文件静态检查无错误，有 181 条警告。重打核心后单容器、47 件同步、274 项补丁及 OSS 核查通过。三个 debug 产品编译成功，包内核心 SHA-256 均为 `e9a0d70f31efb9dd4ad795d7c2ddcefa0ced96e4bf9a4f086ee293cfd9f67e17`。核对了实际入包的插件文件及生成的 198 项模块表。
- 更正本机配置记录：当前本地构建配置含 tablet，三个产品包名均为 QA。default 和 tablet 都产出 `entry`，实际设备类型均为 `2in1`，都声明全盘访问权限。phone 产出 `phone`。独立 tablet 源码通过文件检查，不在该 tablet 产品构建图中。没有再次侧载，R71 真机阻塞仍在。
- 本机回放工作流 762 条 Node 命令，基线 59 条失败，改后 714 通过、48 条既有失败，无新增失败。工具链、平台分配、AI 声明观察器、部分尺寸和旧 UI 契约仍有失败。详见本地 `dist/acceptance/20261219-r72/` 下的 baseline.json、final.json、inspect.log 及构建日志。设备上的核心不含 R72 改动。

## R73 弹层交互与装机预检（2026-12-19）

- 使用 SDK 的 `verify-app` 与 `verify-profile` 核对实际签名 HAP，确认 entry 内嵌的是当前 QA 调试 Profile。SDK 权限表将 **ACCESS_USER_FULL_DISK、CONTROL_DEVICE** 均列为 system_basic，两个授权均缺失。本机另外三份同包名 Profile 也都缺 CONTROL_DEVICE。先前系统只报告了第一项。CUSTOM_SCREEN_CAPTURE 是 normal，不计入此清单。
- `node tools/update-device.mjs --check-only --hap <签名HAP>` 仅在本机检查，不调用 HDC。安装流程也会在提交 HSP/HAP 前检查。有 SDK 权限表与验签工具时拦截验签失败、包名不匹配、非调试 Profile 及缺失的受控权限。缺少工具时离线检查失败，常规流程明确提示未执行预检。装机前须先解决授权与产品适配问题。没有变更权限、签名、版本、产品归属或设备数据。
- 关于、目录选择与云同步弹层允许子控件接收点击，底层 Web 保持焦点和读屏隔离。关于弹层支持 Escape 关闭及还焦。同轮页面与 Ability 返回只消费顶层弹窗，三壳提取行为测试覆盖两种顺序及嵌套弹窗。关于页链接及浏览器返回聊天按钮使用普通按钮圆角。rc.4 AI 标识测试按正文工厂修正，三壳各 63 个场景通过。
- ArkTS 检查 9 个文件无错误，183 条警告。default、phone、tablet 调试构建及核心一致性检查通过，只有 phone 包通过本机 ACL 预检。tablet 产品仍构建 entry / 2in1。没有用 phone 包替代平板原生工作台验收。
- 回放 762 条命令，741 条直接通过。21 条失败含 20 条 R72 既有失败，另 1 条 office-transfer 在并行运行时遇到 Windows rename EPERM，独立重跑 3 次均通过。残余失败涉及宿主脚本、工具链、启动任务、平台及发布配置。证据在本机 `dist/acceptance/20261219-r73/`。新壳实际插件镜像、lite ready、输入法、旋转分屏、暖池和深浅色逐屏仍未真机确认。

## R74 平板原生工作台与第三方设置实测（2026-12-19）

**R71–R73 装机阻塞已解除。** 对照 `main` 的 `b3be3b04`，全盘访问、电脑控制和辅助截屏只属于 PC 产品。旧构建把 tablet 映射到 entry 时同时继承了 PC 清单。修复见 `c0797841`。没有改签名、版本或 PC 授权。

- `entry/hvigorfile.ts` 仅在 tablet 产品使用 `tablet/src/main/module.json5` 的设备、权限和 ability 声明。保留 entry 原生代码、资源、工作台路由和 `haps/entry/files`。Host 从安装包设备声明识别平板，采用手持端终端策略，不启动 PC 电脑控制助手。此变更覆盖三种调试产品，不涉及 AGC 或 beta 合包。
- 三产品调试构建、真实 HAP 清单、工作台字节码和核心容器核验通过。default 为 entry / 2in1 / 23 项权限，tablet 为 entry / tablet / 16 项，phone 为 phone / phone / 11 项。按 `tools/qa-identity/README.md` 的平板路径执行。安装器自动按设备选择产品和对应 HSP。独立运行 `node tools/check-triple-shell-parity.mjs --artifacts` 可校验产物。
- 平板 QA 覆盖升级后设备实读 1.2.0 / 1010041，entry 为 tablet，16 项权限，无 ACCESS_USER_FULL_DISK、CONTROL_DEVICE。home 子目录计数保持 15，Host HTTP 就绪。原生工作台启动，Hooks 与 DevEco Code 均在原设置位置。最终记录为 DshLiteAuth ready 200，surface.lite.ready 511 ms，未触发 8 秒超时。此读数为单次实测。
- 兼容层支持普通 details/summary 的原生展开与折叠，拒绝已折叠内容的迟到动作，复杂交互标题走整面回退。v1 增量消息无法表示中间插入时发送有序树，普通字段变化仍发 patch。真机覆盖空值选择、滚动、展开、中文输入提交和失焦、checkbox 映射的开关、关闭重开及窗口最大化。未修改第三方源码，未登录、粘贴凭据、保存或执行 Hook。已取消草稿，显示 0 条 Hook。
- 本地插件安装支持应用私有 `files/plugin-imports/<包目录>` 的已构建包，入口为插件页“添加插件”里的绝对路径。导入使用副本，拒绝符号链接和越界目录，保留现有目录链接与注册表完整性检查。DevEco Code 0.1.0 按原包安装并启用。隔离 QA 目录下保留导入源和首次传输的中转文件，不进入仓库。
- 设置页按系统配置实际生效的颜色更新，避免从浅色切回跟随系统时留住旧前景色。实测浅色及恢复跟随系统深色，恢复了原设置。主题写入队列 40 个反例、外观检查 51 个反例通过。
- 证据位于本地 `dist/acceptance/20261219-r74/`。核心 SHA-256 为 `e7b53dd01beecc2409f40e42ff67e48300f503dbe0fa97aabd429a7b6606d600`。回放 762 条 Node 命令，743 条通过，19 条为此前已存在的失败，详见 applied-regression.json。未逐屏验收全部主题，未实测物理旋转、系统分屏、未登录时的首次 303 换取及真实账号服务。

## R75 启动任务顺序与跨平台回归（2026-12-19）

- Host 空闲队列串行执行。将 PC 版本探测与 DevEco 包装器探测排到工作区恢复、存储绑定发布之后，保留同步准备包装器的时机。手机和平板不注册这两项 PC 任务。离线回放让版本探测保持未完成，验证存储任务已先执行，并覆盖任务去重、取消、活动期间延后和 17 个回归变异。
- UML 门禁补验 `buildHostEnv` 的授权根路径与入口形态参数顺序，删除或交换参数均能检出。未修改设备目录授权逻辑。
- 三产品 debug 构建通过。检查了各 HSP 内的启动脚本、配置策略和三个 HAP 的设备及权限声明。策略文件只有启动文件集合的摘要变化。此次没有重复装机，真机仍保留 R74 已验证的平板版本。
- 762 条门禁中 749 条用 Windows Node 22.23.4，13 条依赖 POSIX、进程信号或 Node 内置网络库的命令使用 WSL Ubuntu 的 Node 24.15.0。实际 760 条退出码 0。剩余 2 条分别是本机未布置 tmux、gh、bash、npm、pnpm 五组工具链归档，以及独立 PC 发布配置缺少指定的 CONTROL_DEVICE 发布 Profile。没有更改权限、发布配置或签名文件。详见本地 `dist/acceptance/20261219-r75/replay.json`。

## R76 平板设置窗口缩放（2026-12-19）

- 在平板 QA 包复现窗口变窄后 DevEco Code 正文仍在、选中标签却移出可见区域。横向和纵向列表都从选中项创建，按滚动轴长度、布局方向、索引和分区重新定位，忽略已卸载列表的回调及无关尺寸波动。
- ArkTS 单文件检查 0 错误、637 警告，default、tablet 调试构建通过。三产品 HAP 声明检查和 17 项相关门禁通过。R32 直接执行导航方法，覆盖延迟回调、列表重排和重复滚动，17 个变异均能检出。
- 覆盖安装隔离 QA 包，lite ready 约 2.39 秒。窗口从 2090×1394 缩至 1140×1501 再恢复，DevEco Code 标签与正文保持一致，手动滚动不会被拉回。核对浅色与深色下的通用、模型、插件接口、云同步、核心、预设、技能、设备、关于、开源声明、兼容模式及两个第三方设置页。已恢复原窗口和跟随系统。证据仅保留在本机 dist/acceptance/20261219-r76/。
- 自由窗口缩放未覆盖物理旋转或系统分屏，中文文本注入未覆盖输入法候选词组合。仍未验证真实账号服务、首次无登录态 303 换取和全量像素一致性。R75 的两个 PC 环境缺项仍在。

## R77 插件镜像的迟到消息与列表更新（2026-12-19）

- 同一订阅内，旧版本的完整快照和回退消息不再覆盖较新的补丁。动作回执保持独立，允许旧版核心不带版本号的回执。
- 列表项按补丁应用后的父子关系选择文本或行布局。子控件移走、删除、重新添加时，即使父项本身没有重发，也会更新布局并保留原标签和旧快照。整组删除不会重建已删除的父项。同步修正三处文件中描述开关默认值的旧注释。
- R52 直接回放协调器代码，修复前复现迟到快照和列表布局错误，修复后通过，27 个变异均能检出。13 项相关门禁通过。ArkTS 三文件检查 0 错误、637 条警告。未再次覆盖安装，平板仍为 R76。证据位于本地 dist/acceptance/20261219-r77/。
- default、tablet 调试构建通过，三产品 HAP 检查通过。独立 tablet 源码目录与 entry 的差异仍有提示，该目录只为平板提供清单。

## R78 插件根节点重建与回退恢复（2026-12-19）

- 设置页的稳定 React ref 在根挂载或卸载时标脏。合并到下一轮扫描后重新定位同源受控根，切换观察器，保留原有观察范围。没有增加定时轮询、全局 DOM 监听或桥方法。
- 少数 unsupported 节点也会使原生协调器放弃基线。最后一个不支持的节点消失时发送完整树，恢复后继续发送增量。R57 使用实际适配器和 ArkTS 协调器回放，旧实现无法恢复，修复后通过。R51 通过模拟 React 挂载回调覆盖延迟挂载、同帧替换、空窗重建、迟到点击、退订。R51、R52、R57 分别检出 13、28、16 个变异。R52 新增默认开关注释漂移检查。历史临时文件 docs/HANDOFF-20261214.md 保持本地未跟踪。
- 重新打包 rc.4+dshm.41，SHA-256 为 6122db8fc0483a1638d1ebf6f7cec11965c51e7740e6a01049ab2d46cc2f16fa。47 项资源同步、274 项核心补丁、单容器及 OSS 声明通过。三产品 debug 构建及 HAP 检查通过，逐个检查已签名 HSP 中的核心哈希一致。容器内 compat-ui.js 与源码一致，client.js 仅有 pack-core 注入的 198 项模块清单差异。用容器内的 client.js 再跑 R51 通过。
- 全量回放 762 条，760 条退出码为 0，失败摘要与 R75 完全相同。PC 工具链缺少五组归档，电脑控制发布配置与发布 Profile 门禁未过。未更动授权或签名。证据在本地 dist/acceptance/20261219-r78/。本轮未重复装机，平板仍是 R76，回退自动恢复为离线验证。

## R79 原生镜像输入法与受控字段（2026-12-19）

- TextInput 与 TextArea 读取 SDK 的 PreviewText，候选未确认时保留上次已确认的草稿。组合中提交不会把候选串传给插件，失焦只回送已确认的编辑。单纯聚焦后如果页面更新了值，失焦不会再写回旧值。
- R54 执行实际编辑方法，修复前复现未确认文本泄漏，修复后覆盖候选确认、组合中失焦、多行粘贴值、清空、受控回执和拒绝。25 个变异全部检出。相关 19 项门禁通过。ArkTS 单文件 0 错误、86 警告，default、tablet 调试构建及三产品 HAP 声明检查通过。
- 平板 QA 包签名、权限预检及覆盖安装通过，已恢复工作树身份文件。设备内实际运行目录的 client.js 与 compat-ui.js 哈希均与 R78 容器相符。home 目录指纹不变，Host HTTP 就绪。手持档 toybox 探测通过，git、python 等直接执行仍有 EPERM，未以此推断 guest VM 工具链可用。
- 实测未修改的 Hooks 0.14.9。键盘逐键输入拼音，看到系统候选框，两次用空格确认“你好”，候选阶段只有 focus。回车后 commit 与 blur 分别收到成功回执，期间收到单节点 patch。已切回原输入模式并取消草稿，显示 0 条 Hook。未保存或执行命令，已回到通用页跟随系统。未实测系统剪贴板粘贴、物理旋转和系统分屏。
- 本轮已有会话认证 200，lite 页面开始 188 ms、就绪 774 ms。镜像显示及 15 秒后 watchdog 均记录 paused=1、polling=0，退出时解除暂停。无独立语言目录请求次数证据。详见本地 dist/acceptance/20261219-r79/ 的 candidate-crop.png、committed-crop.png、actions.log、cover.log 和 DshLiteTiming.log。

## R80 通用页语言目录重连与停表（2026-12-19）

- 平板冷启动时，设置窗口首次连接失败清空了本地地址。中枢自动重连后语言行仍无实时来源。诊断包实测 connecting → disconnected → host-mismatch，语言行收到两个空地址。已移除临时诊断。现保留可见性、通用分区、连接完成和地址一致性检查，并通过中枢核对已认证的协议、主机、端口、会话与读权限。首连失败后允许从相同认证目标恢复。未修改零第三方插件时的原有回退策略。
- 隐藏、换宿主和卸载时终止定时器、作废旧任务并释放请求。旧请求的失败与清理不再触发当前页面的 Web 回退或释放新连接。只在首次成功、停表和备用 Web 组件挂载时记录状态或计数。
- R55 回放实际 ArkTS 方法，修复前复现隐藏后误回退。覆盖延迟会话读取、重连、旧回调、401、构造失败、目标变化和未就绪连接。21 个静态变异和 5 个运行时变异通过。新增平板入口几何与定时器测试，验证连续缩放、重复事件、0/120/240 ms 回正、键盘期间暂停、分屏顶部零值与返回全屏。使用模拟窗口，未实测物理旋转和系统分屏。
- 平板 QA 覆盖升级后，通用页原生目录于 20:11:22.739 返回 200。20:12:15.418 切至模型，停止时 11 次请求全部成功。隐藏 11 秒复读日志无新增，20:12:33.905 返回通用页再次 200。此进程未记录备用语言 Web 组件挂载。home 指纹未变，已恢复工程身份。证据位于本机 dist/acceptance/20261219-r80/ 的 hidden.log、hidden-11s.log、return.log 和 recovery/。
- 4 个 ArkTS 文件检查 0 错误、637 条警告。25 项相关门禁、三产品 debug 构建及 HAP 产物检查通过。

## R81 平板系统分屏、粘贴与兼容模式（2026-12-19）

- 平板产品由 entry 编译。修复了 Web 兼容模式下账号菜单被 desktopForced 拦截的问题。账号菜单按设备分档使用平板 THIN 或桌面 THICK，保留主窗、页面、来源、API、材质与坐标检查。平板的其他类别仍由 Web 处理。网页已有“关于DSHM”时只保留一个原生入口，其他项目保留网页原始序号，关于动作不触发登录或退出。只有从原生带有效交接切入 WebUI 时才显示返回按钮。
- QA 平板实测原生账号菜单，首次发现两条关于，修复后只显示一条。点击打开 1.2.0 (1010041) 版本信息，关闭后从 WebUI 返回 ArkUI 工作台。没有登录或退出账号。门禁直接执行实际 entry 桥处理函数，回放不同设备和菜单类别、失效来源、低版本、材质缺失及重复关于项的动作索引。
- Hooks 临时草稿用系统 Ctrl+V 粘贴中英文测试文本，确认输入和失焦后的值一致，commit 与 blur 收到成功回执及一个节点的更新。测试前确认剪贴板为空，仅在仍是测试值时清除，复核已恢复空状态。已取消草稿，0 条 Hook。系统窗口菜单选择左侧分屏，窗口管理器实读模式 100，内容区域 1549×1940，Hooks 选中标签、正文和编辑按钮可见。恢复到原模式 102 和原位置、尺寸。DevEco CLI 旋转命令返回成功，但复读方向仍为 270，显示屏仍为 3120×2080，未证明物理旋转，未切换旋转锁。
- 补齐 entry 的平板鼠标选区事件转发和原生右键菜单选区保留标记。原门禁仅查 tablet 源目录的转发，现同时回放 entry 和 tablet，覆盖鼠标按下、移动、抬起、取消、过滤手指和笔、桌面路径隔离。保留 ArkUI 标题拖动逻辑。Web 粘贴与触摸滚动条自检通过，三壳清单及工作台入口未发现桌宠注册。
- R80 全量复跑发现快照测试截入新增方法、两处按钮行号偏移，已修正提取范围并按实际按钮核对台账，不增加豁免。最新 762 条回放 760 条通过，2 条失败摘要与 R78 一致，涉及 PC 工具链归档及发布签名配置。ArkTS 单文件 0 错误、147 条警告。default 和 tablet 调试构建、三产品 HAP 声明检查通过。本地证据见 dist/acceptance/20261219-r81/，含 paste.log、split-confirmed.json、split-crop.png、dedup/ 与 mouse/replay.json。
- 最终包再次核对原生账号菜单只有一个关于项，打开版本页后返回原生工作台。拖选对照中，插件页的说明文字在 data-window-drag 标题区，按设计排除；不能用它作为修复前失败的证据。正文“内置插件配置”正反向拖选均观察到实际选区，见 drag-heading-crop.png、drag-reverse-crop.png。右键弹出后焦点转移到系统子窗，未确认原生右键菜单蓝色选区保持。没有点击复制、登录或退出。

## R82 原生右键选区复核与插件滑块（2026-12-19）

- R81 平板 QA 包复测右键。在插件正文拖选“内置插件配置”后，在同一个 uinput 调用中定位鼠标并按下、松开右键（设备像素，示例 uinput -M -m 1215 570 1222 570 170 --trace -d 1 -i 75 -u 1）。原生菜单日志 sel=6、items=2、mat=1 和 appear，画面显示复制、全选，取样选区底色 #2e4b7f、文字 #f9fafb。已关闭菜单并返回原生工作台。证据在本地 dist/acceptance/20261219-r82/menu-selection-crop.png、colors.txt 和 menu.log。
- 系统模拟旋转前后实读仍为 3120×2080。用户暂时无法转动设备，物理旋转保留未验。插件接口的 Providers 进入 JSON 编辑器，取消后未保存。没有将其计为通用结构化编辑器真机验收。
- 兼容镜像支持具备名称和可表示离散步长的标准横向 range。透传 min、max、step、value，在点击或拖动结束时提交，使用原生 setter 与 input、change，受控字段拒绝后恢复快照。非数值、越界、偏离步长、禁用和已切换类型的目标拒绝。无标签、任意步长、复杂刻度、敏感字段等保留回退。没有改第三方包。滑块未用真机插件实测。
- 三个 ArkTS 文件检查 0 错误、86 条警告。R54 直接回放 Slider 构建器、镜像与回执，26 个变异全部检出。R57 回放真实适配器和协调器，含小数精度、控制器回写和旧目标拒绝，19 个变异全部检出。使用容器中的脚本复跑 R57 通过。
- 三产品 debug 构建、HAP 声明、单容器、47 件资源同步、274 项核心补丁与 OSS 声明检查通过。三个签名 HSP 内核心 SHA-256 均为 0b4c006eeeac6d179072d122513991c4d552f1dbbeee0908f8e2d0222aa85957。全量回放 760/762，余下 PC 工具链和发布配置失败摘要与 R81 一致。详见本地 dist/acceptance/20261219-r82/artifacts.log 和 replay.json。平板未重复覆盖安装，保留 R81。

## R83 结构化插件设置草稿与数组操作（2026-12-19）

- 平板 QA 的文档预览插件 Office 设置复现了行复用错误。将 Max cached entries 从 8 改为 9 后，草稿已变，界面仍显示 8。ForEach 的行标识现包含重建版本，避免保留旧字段和按钮闭包，标识不含草稿值。原包验证输入 0 被下限检查拒绝；修复包验证显示 9，放弃后恢复 8，保存和放弃均禁用。
- 数组项操作传入父数组路径与独立下标。标量数组、嵌套数组及对象数组均有移动、复制和删除入口。首次添加可初始化已有对象缺失的数组字段，不覆盖无效值或创建越界父项。R51 测试直接执行按钮的参数表达式，覆盖未知键保留与缺失字段，21 项变异检出；R56 改为核对正确的父数组路径，21 项变异检出。
- 平板实际使用随包 subagent-model-selection-settings 的空 allowedModels 草稿，新增后复制，给第一项 provider 设置临时标记并下移，核对第二项出现标记；删除第一项后标记回到首位。放弃后恢复空数组，保存禁用，已退出设置回到原生工作台。未向 Host 提交、启用或执行任何模型配置。Providers 的 JSON 编辑器此前也已取消。
- QA 覆盖安装成功，home 指纹未变，设备运行目录内 R82 两个插件脚本与打包内容哈希一致。未在第三方真机页面找到标准滑块，R82 滑块仍是离线回放。用户暂时无法转动设备，未继续旋转操作。
- ArkTS 1 文件 0 错误、105 条警告。default、tablet 调试构建及三产品 HAP 核对通过。全量 760/762，PC 工具链和发布签名两项摘要与 R82 一致。证据位于本机 dist/acceptance/20261219-r83/，包含 draft-later.log、fixed-input-9.log、discard-after.log、array-*.log、replay.json。

## R84 滑块、整页回退与暖重开（2026-12-19）

- 仅在隔离 QA 应用中使用自建本地样本 @local/compat-fixture-r84，使用 React 控件及内存状态，不访问网络或用户数据。通过插件页正常导入，核对了四个文件的哈希。验证结束用插件页停用并移除了这个样本，重启后核对测试分区已消失，Hooks 显示 0 条且可编辑，DevEco Code 显示登录入口，原生镜像 ready。没有卸载应用、清数据或改动原有插件。测试源目录仍留在 QA 私有 files/plugin-imports/compat-fixture-r84，不随仓库提交。
- 修复前单击 0.75 产生两个 edit。修复后，以当前显示值去重，0.25 → 0.75 只产生一个 edit、一次成功回执和一条双节点 patch。页面临时加入 canvas 后返回 unsupported 整页 Web，移除后新树恢复原生 Slider，两次切换及暖重开后数值均为 0.75。可复核本机 dist/acceptance/20261219-r84/ 的 value-events.log、fixed-events.log、fixed-web.log、fixed-native.log 和 warm.log。
- 复用时设置页原先仍被标记为不可见，第二次关闭失效。现在只响应所属窗口的有效复用命令，恢复页面可见性和快捷键。列表尺寸未变也会按新命令重新定位，不复放旧命令。真机连续三次关闭，复用两次都能看到选中的通用分区。见 verified/close-cycles.log。
- 首次安装样本后出现一次 ArkWeb 导航中止。认证 200，但页面没有开始加载，完整 Web 回退也超时。重启 QA 应用后恢复。宿主启动日志未显示此前发生过进程重启，无法确认根因。另一次冷启 page.begin 6786 ms、8000 ms 超时，完整页面随后接管成功。移除测试插件后重启实测 page.begin 1741 ms、ready 2355 ms。不能保证所有冷启动均在 8 秒内完成。详见 DshLiteTiming-initial.log 和 verified/ 下的 DshLiteTiming.log、after-cleanup-timing.log。
- ArkTS 3 个文件 0 错误、637 条警告。R54 27 个变异、R28 17 个变异及导航重开回放通过。default 和 tablet 调试构建及三产品 HAP 检查通过。中间回放的 office-transfer 重命名失败单独重跑三次均通过；最终全量回放 760/762，两项 PC 环境问题与 R83 相同。详见 verified/replay.json。物理旋转按用户回复暂缓。

## R85 隔离已回退 Lite 页面迟到的通知（2026-12-19）

- R84 真机日志中，Lite 在第 6786 ms 开始页面加载，第 8000 ms 触发回退。回退后 201 ms，旧页面的结束事件仍被当成完整页面接收，并在 8 ms 后收到完整页开始事件。依据为上轮本机 verified/DshLiteTiming.log 和 verified/DshCompatShadow.log 的事件顺序及地址长度，不记录实际地址或凭据。
- 设置插件页和模型域槽都在复用现有控制器回退后忽略同源 Lite 路径的开始、结束、网络错误和 HTTP 错误通知。模型槽不再把空白占位文档标为可轮询。保留 8 秒上限、单次回退、当前页面错误处理和真实渲染进程退出处理。未放宽同源限制。
- R57 提取实际 ArkTS 回调，回放两类页面的迟到事件与正常事件。修复前八项失败，修复后自检 14 项通过。R60 和 settings-domain-slots 的 HTTP 变异检查也通过。静态检查 2 个文件 0 错误、116 条警告。default、tablet 调试构建及三产品 HAP 声明检查通过。没有为模拟迟到事件重复覆盖安装，设备仍为 R84。
- 本机 50 次独立回环请求使用打包暂存区真实处理函数及 HTML 模板，模拟 404 个图条目、无额外注入，选入 22 项。首个请求约 14.5 ms，中位数 1.26 ms，全部返回 200。此样本不包含真机宿主依赖解析、插件注入和 ArkWeb 渲染，不能据此推断真机首载耗时。R84 中另一次导航被取消及冷启延迟的根因仍未定位。
- 中间回放 Windows Office 文件传输遇到临时重命名错误。最终将该命令单独串行执行，核对命令集合与 R84 一致，760/762 通过，PC 工具链和发布配置两项失败摘要未变。证据见本地 dist/acceptance/20261219-r85/ 下的 baseline.log、late-self.log、perf.log 和 final.json。

## R86 让可见插件页优先加载（2026-12-19）

- 通用页的扩展区域仅展示第三方注册项。无兼容插件时不创建这块 WebView，清单查询失败时保留原有兼容入口。扩展区首次进入视口才挂载，冷启时如果原生语言行尚未到达，先等布局稳定，移出视口或卸载就取消。即使语言行始终不可用，持续可见 3 秒也会加载。旧包在通用页顶部已有 general-extensions 启动记录。平板复测冷启及前三次滚动为 0，滚到页尾时为 1，滚离再返回仍为 1。此计数仅指扩展页。见 stable/general-stats.log。
- 共享设置页隐藏时不导航。首次显示后重新计算 12 秒的注册表兜底期限，已确认无注册表的页面仍立即保留独立探测。校验过且签名匹配的镜像不会被到期定时器误判缺失；镜像失效后仍有回退。修复了 R28 负向测试把找不到变异位置当成预期失败的问题。
- 只做上述改动时仍能复现超时。认证 200 且 onLoadIntercept 放行，但 ArkWeb 主文档请求取消时发送和接收均为 0 字节。关闭面板释放其他页面后，等待中的导航得以提交。以上现象与加载竞争一致，未据此判断具体网络栈根因。
- 最终实现只在可见 Lite 页调用 loadUrl 后 2 秒仍没有开始导航时，暂停尚未显示可交互内容的辅助槽。已有交互内容的槽保留，页面就绪、回退或销毁时撤销等待。保留同一主控制器、8 秒硬期限、同源校验和原有备用页面。R57 回放覆盖过期回调、正常快速导航、隐藏、停放、不同文档和槽恢复。
- 平板 QA 两次先在通用页停留超过 12 秒再进入 Hooks，第二次在关闭超过 45 秒后重新打开。两次都触发等待保护，认证 200；page.begin 分别为 3215 与 3211 ms，ready 为 3847 与 3854 ms，没有发生超时或完整页回退。DevEco Code 切换后镜像正常。已关闭设置回到原生工作台。两次成功不能保证所有设备和负载下的时延。证据在本地 dist/acceptance/20261219-r86/，参见 covered/nav.log、yield/nav.log、after-expiry/DshLiteTiming.log。
- ArkTS 四文件检查 0 错误、637 条警告。default 和 tablet 调试构建以及三产品 HAP 声明检查通过。QA 覆盖安装前通过权限及签名预检，home 指纹未变。 R26 19、R27 15、R28 17、R57 17 项变异全部检出。更新了 R23 与 R24 的 active 传参变异定位，分别 13、23 项通过。最终全量 760/762，命令集与 R85 一致，缺少 PC 工具链归档和发布签名配置的失败摘要未变。见 yield/verified.json。物理旋转继续按用户要求暂缓。


## R87 补齐本地工具链和签名失败处理（2026-12-19）

- 在 Windows 复现 tools/fetch-alpine-toolchain.mjs 的依赖解析失败。Alpine v3.22 aarch64 的 bash 5.2.37-r0 声明 /bin/sh，索引使用 cmd:sh 发布提供者。改为从提供表选取并保留仓库优先级，缺少提供者仍会失败。实测默认采集解析出 12 个包，覆盖 tmux、gh 和 bash 各自需要的依赖。
- 使用项目原有版本 npm 11.21.1 和 pnpm 9.15.9，从 npm 官方 registry 执行 npm pack --ignore-scripts。按 pack 返回的 SHA-512 核对，移除归档外层 package/ 后分别放在隔离目录的 dist/npm-stage/npm 和 dist/npm-stage/pnpm，未打入 Windows 和 macOS 的二进制附件。两个归档解包后的命令行版本与预期一致。
- tools/sign-tar-elf.py 遇到缺失归档或任一 ELF 签名失败时返回非零，失败归档保留原文件，并防止复用上一个 ELF 的签名输出。tools/place-toolchain.mjs 替换 Python、Git 归档前撤销旧标记，只有签名成功才生成新标记。用临时目录回放等长旧标记和失败签名器，连同单文件失败、缺包、输出残留、全部成功，共 5 项测试通过。运行方式为 python tools/test-sign-tar-elf.py 和 node tools/fetch-alpine-toolchain.mjs --self-test。
- 在隔离目录复用既有 Python 和 Git 归档副本，使用工程脚本与 SDK 签名工具准备缺失的 5 组资源。逐个用 SDK display-sign 核对新增 66 个 ELF（55 个不同文件内容），均识别为自签名。只向忽略的 toolchain 目录增加缺失的五组，原有 20 个文件的 SHA-256 均未改变。7 组签名门禁通过。未修改应用签名材料、权限、版本或产品映射。其他检出仍须本地准备归档，仓库不提交生成物。
- default、tablet、phone 调试构建和三产品 HAP 清单检查通过。签名 HSP 内每个产品的 40 个工具链文件与工程资源逐件一致。未重复装机，真机保留 R86。本机证据位于 dist/acceptance/20261219-r87/，包括 checked.log、signatures.json、hsp-verification.log、test-final.log 和 verified.json。
- 最终回放与 R86 的 762 条命令一致，761 条通过。唯一失败为 check-computer-control。本地缺少 signing/release/dshm1216Release.p7b，release 配置未指向该 Profile，无法验证 CONTROL_DEVICE 发布授权。未更改发布配置，未制作分发包。

## R88 插件字段和 Web 搜索设置对齐（2026-12-19）

- 对照 rc.4 的 fields.module.css、Button.module.css、WebSearchCard.tsx 与 WebSearchCard.module.css，原生插件镜像的单行、多行输入和选择器使用 layer3 与禁用文字色。有效空值选项保留正常前景。标准按钮左右内边距 14，小号链接按钮字号 12、内边距 10。搜索及抓取的标题至选择框 8，框内间距 12，说明间距 6，节间距 32。
- 选项变更会替换槽位的 options 数组。菜单动作提交前核对数组身份，防止旧菜单提交已删除或刚被禁用的值。真实视图方法回放在修改前复现，修改后通过。原包未改。radio 组仍由原 WebView 承载，未扩展协议。
- 独立平板 QA 覆盖安装保留用户数据。第一轮 Hooks 草稿从 completed 选到空值“全部原因”，取消后 0 条，未保存、未执行。首轮截图发现选择框直角且无箭头，改为约束宽度并在材质之后应用圆角。第二轮同一窗口验证箭头和圆角，点击箭头打开菜单，web 选项已勾选。裁剪图中间采样 RGB(53,54,56)，与 design-platform.css 深色 layer3 一致。关闭菜单后左侧导航曾回到顶部，右侧仍是 Hooks，原因待定位。
- DevEco ArkTS 两文件 0 错误、132 警告。31 项相关门禁通过，动作门禁 29 个变异与焦点门禁 87 个变异、插件 follow-up 5 自检通过。default 和 tablet 调试构建、三端清单检查通过，phone 沿用既有产物。未做全量逐屏比对、物理旋转或 PC 发布授权检查。Web 搜索分区本轮只做源码和门禁比对。
- 本机证据在 dist/acceptance/20261219-r88/，含 empty-detail.png、settled-detail.png、finalmenu-s.png、related.txt、update2.log 和 artifacts.log。

## R89 修复第三方设置菜单关闭后导航回顶（2026-12-19）

- R88 遗留已复现。只调整选择框触摸焦点没有效果，设备焦点树显示收起菜单后焦点回到 settings.general。撤回该尝试。在 SettingsPane 点击第三方分区时以导航行的 key 请求焦点，保留原有按键滚动、官方分区与点击处理。窗口关闭导致焦点请求异常时仍执行分区选择。
- 平板独立 QA 实测从通用进入原包 dsh-hooks，打开 profile 菜单并点空白关闭，Hooks 导航项保留在可视区域，焦点树仍指向 dsh-hooks。Tab 激活键盘导航后，上下键焦点依次移至 DevEco Code 和 Hooks。没有保存或执行 Hook。见本地 dist/acceptance/20261219-r89/focus.txt 及 fix/ 下的 fromGeneral-s.png、menu-s.png、after-s.png、end.txt、tab-2012.txt 与 tab-2013.txt。
- R32 增加点击方法回放及错误目标变异。R51 限定每个按钮检查范围，避免后续构建器的字号掩盖当前按钮错误。两项自检各检出 18、21 个变异。64 项相关检查通过，DevEco 静态检查 0 错误、637 警告，default 和 tablet 调试构建通过，三端清单检查通过，phone 沿用既有包。QA 身份已恢复。

## R90 工作台悬停、消息操作与镜像隔离（2026-12-20）

- 依据随包 rc.4 的 Rows、SidebarRoot、Marquee、InputBar、MessageIconActions、Button 和 WebSearchCard 样式校正选中、菜单展开、悬停、按下与禁用状态。系统材质路径保留光感并切换发送按钮悬停色。标题溢出超过 8 才滚动，速度每秒 30，边缘渐隐宽 12。助手尾栏按正文字号联动，朗读期间保持可见，较早消息按 80ms 渐显并响应系统减动效。
- 合并兼容镜像错误和不支持页面的重复布局。保留控件键中的表面和世代，纯值补丁复用槽位数组。镜像动作和预选分区按订阅或请求序号丢弃迟到回执。修改前 12 项跨目标回放失败，修改后通过。VM 对照 d33c755d 的 256 节点卡片，行数组读写 197626 → 1020 次，24 个纯值补丁重建数组 24 → 0 次。属于操作计数，未测设备运行时长。
- 平板 QA 覆盖安装后用鼠标轨迹复验。2090×1394 的深色窗口中，侧栏从 #1B1B1B 悬停到 #2D2D2D，选中底色也为 #2D2D2D。原包 dsh-hooks 编辑按钮悬停 #232323 → #343434，移出后复原，选择框 #353638 → #343434。切换 DevEco Code 和 Hooks 后能返回 Hooks。未登录或执行插件命令。QA 安装后将标题的 20 改用同值令牌，并收窄预选成功清理提示的范围，这两处仅复跑静态检查、构建和本地测试。
- 跳过 PC 发布 Profile。工作流其余 761 条首轮仅设计令牌失败，修复后单独重跑通过。R41 按钮行号核验在隔离下一批改动后通过。default 和 tablet 调试构建与三端产物检查通过。151 槽和 23 工厂对账，172 项由原生区域承载，app-cast.overlay 与 directory.browser.web 仍回退。未逐槽逐屏验收。额外的 check-layout-fixtures 发现早期模型目录路径错误，转 R91 处理。
- 本机证据位于 dist/acceptance/20261220-r90/，含 results.json、before-stale.log、colors.txt、hooks-hover-crop.png、plugins-back-crop.png、r41-clean.log 和 artifacts.log。

## R91 模型目录、模型页、设置选择器和市场详情（2026-12-20）

- 对照 main 的 b3be3b04，081fd4e3 曾把 piAiModelsPath 改成负测 D 的错误路径。恢复 providers/<route>/models 整数组写回，避免按字符串下标写入或重置。改前 801 条布局断言中对应项失败，改后 801 条通过。tools/neg-test-piai.mjs 的四个反例改为只变异 dist 中的编译副本，必须命中目标错误，实际检查前后源码哈希相同。未用真实供应商或密钥写入。
- 原生模型行补缺失密钥的可见文字，校正按钮字号、悬停、禁用、焦点和添加入口间距。Map 分组和 Set 筛选保留候选顺序。Node 22 回放 3072 个模型、256 个提供方、512 个候选，8 轮中位耗时约 68.8 → 2.2ms，输出相同。性能数值只适用该合成输入。
- 偏好选择器按窄屏调整沟槽，复用系统材质，退出、权限变化和选项移除后不接受旧菜单回调。市场详情按钮和版本行对齐随包样式；不兼容安装保持禁止操作，悬停时 300ms 后说明，离开取消。
- 独立 QA 平板覆盖安装后首轮 exec 探测超时，脚本重拉后探测、数据留存和 Host HTTP 通过。模型编辑按钮中心从约 #2C2C2E 到 #353638。后补的缺失密钥文案、编辑和添加入口圆角与间距已编译，待随下一批复验。深色同窗 2090×1394 对照见 dist/acceptance/20261220-r91/ 下 web- 和 native- 开头图片。通用页分组和标题、预设说明和 chat 分类、第三方镜像间距与横排仍不一致。工作步骤展示由 DesktopTranscriptPreferences 单独实现，悬停实测 #5D5E60，仍用系统 Auto。
- 三产品调试构建、实际清单、ArkTS 6 文件（0 错误，379 警告）通过。跳过 PC 发布 Profile 后回放 761 条，最后一轮仅 check-a11y-misc 自检依赖 CRLF，修为兼容两种换行后该门禁及 33 项变异复跑通过。证据包括 verified.json、a11y-last.log、negative.log、final-layout.log、artifacts.log 和 colors.txt。

## R92 设置分组、预设文本和第三方分区尺寸（2026-12-20）

- 以 rc.4 的 GeneralSection、PreferenceRow、AgentPresetSection 以及同一 QA 浮窗截图为对照。语言、外观、字号合为常规组，默认权限放到会话偏好首行。保留“本机命令不可用”摘要和可展开说明，菜单提示及风险确认保留。单独使用原生工作台标题资源，三壳共享字符串保持一致。
- 工作步骤行关闭默认灰色高亮，跟随通用页共用的 767vp 媒体断点，常态、悬停与权限撤销状态用真实方法回放。权限选择器保留系统光感并显式设置底色，平板实拍出现过的默认蓝色已消失。预设选择、分组和说明共用五种内置数据，聊天模式回到内置组。自定义名称、说明和顺序保持 Host 值。
- 去掉第三方设置重复内边距，刷新按钮移入原生设置标题栏。发送和接收两侧检查当前分区，停放时忽略请求，保留单一常驻页面。平板核验刷新按钮悬停和点击，dsh-hooks 重新加载并恢复，原包 DevEco Code 正常打开。未登录、执行 Hook 或写入真实配置。
- 本机 dist/acceptance/20261220-r92/ 保留 general-stable、transcript-hover、start、models、hooks、deveco2、reload-hover 和 reloaded 等裁剪图。R91 的 web- 图为相同 2090×1394 窗口下的 WebUI 对照，R90 或 R91 的旧原生截图作为修复前基线。本地独立对照页 DSHM-R92.html 支持五屏、两种参照与拖动分界线，离线浏览器回放验证图片尺寸、切换和窄屏。截图和对照页不入库。
- 遗留：原生工作台在平板额外渲染 38vp TopBar，侧栏底部有相同菜单。需对照 AppFrame 的 drawer / shell.leading 条件去重，保留窄屏真实插件入口及 PC 行为。设置面板顶部仍有间距差异。Hooks、DevEco Code 原生镜像尚未保留横排按钮、卡片和徽章布局。普通平板旋转、PC 发布 Profile 按要求跳过。
- default、tablet 调试构建与三产品清单核验通过，phone 使用 R91 构建。13 个 ArkTS 文件 0 错误、638 警告。布局断言 801 条通过。除 PC 发布检查外，最后 761 条并发回放 760 条通过，唯一失败为 check-office-transfer 在 Windows 临时目录 rename 报 EPERM，单独复跑通过。详见 complete.json、office-isolated.log、arkts-last.log、artifacts.log 和 update-final.log。

## R93 平板顶栏、插件布局和控件身份（2026-12-20）

- 普通平板由 DeviceFacts 的 FormFactor.TABLET 判定，移除和页脚重复的 38vp 自绘顶栏及内容区左上圆角。PC 保留原路径，窄屏真实注册 shell.leading 时保留单独入口，全屏坞在首窗格补回窗口菜单。设置窗口的插件槽加载期间不预占空白，仅真实可见时计高度与间距。未改系统材质或手动补偿系统窗口高度。
- 同源设置订阅显式请求 nativeLayout。DOM 适配器只复用本次可见性样式读取，投影相邻卡片、横排、标题徽章、间距、纵向和成对字段、按钮类型等有限提示。双侧白名单限定枚举、布尔和整数范围，旧版默认关闭。无新几何扫描和样式观察，超预算时先丢提示。原生按行组合并保留控件与草稿，纯值补丁沿用分行数组。对交互节点以目标、订阅代次、根和元素实例区分，修复同一位置重挂的控件接收旧点击。未改第三方插件原包。
- 离线 Edge 以三组页面和 320/548 两宽回放，使用样本 CSS，不运行插件原包，0 网络请求。修复前同位置换根/换按钮后旧操作生效，修复后旧动作拒绝、新动作通过。R51 协议 21 静态 + 15 运行时反例、R54 动作 40 个、R57 页面回放 35 个反例通过。rc.4 远程侧栏目录版本判断改为精确允许 rc.2/rc.4，保留 HTTPS、同源、owner 和 browse 校验。两版离线 Edge 弹窗及 R23 的 24 个反例通过，未连远程 Host 或创建真实目录。
- 重打 0.3.0-rc.4+dshm.41，最终 SHA-256 为 1c4fbda74d2c897954c0f40b595458d7b077f7ba5bdc6109a0598e78f56158ca。47 件资源同步、274 项核心补丁、单容器及 OSS 检查通过。打包器报告 7 件未检出 .codesign，逐件核对新旧核心的 12 个 .node 文件内容均未改变。三端调试构建、三端 HAP 清单和签名 HSP 内单容器哈希一致。7 个 ArkTS 文件检查无错误。跳过 PC 发布 Profile，最后一轮 761 条命令均返回 0，Windows 临时文件重命名曾报 EPERM 的 check-office-transfer 单独调度。
- 独立平板 QA 覆盖安装验证顶部去重、通用页空槽收拢、DevEco Code 账号/额度卡片及登录按钮悬停、Hooks 横排徽章和编辑、空值选择“全部原因”、取消后 0 条。未登录、提交配置或执行 Hook。证据在 dist/acceptance/20261220-r93/ 的 verified.json、native-zip-second.log、offline-layout-results.json、update-second.log、workspace-final-crop.png、deveco-final-crop.png、hooks-final-crop.png、empty-final-crop.png、cancel-final-crop.png。远程入口离线证据在 dist/acceptance/20261220-external-directory/。本地 DSHM-R93.html 提供六屏实拍对照，浏览器验证两种来源及窄屏。
- 遗留：插件颜色和字体按角色近似，Hooks 截断长度输入偏宽，命令输入占位文字和全宽下拉弹出位置仍需处理。面板高度和导航次序未完全一致。app-cast.overlay 及 directory.browser.web 仍走回退，后者仅现有远程侧栏入口经版本修复，另两处原生入口仍需核实。未作全主题全槽逐像素验收，跳过物理旋转。

## R94 设置导航、表单细节与远程首页目录（2026-12-20）

- 依据 rc.4 的 settings.section 有效注册项和稳定 order 排序。随包模块只用作顺序锚点，不把官方分区重复导入插件目录。保持旧 v2 编码兼容，分隔符转义。设置页缓存解析后的标签、顺序和索引，轨道与紧凑导航共用稳定键及焦点定位。真机确认可见顺序为通用设置、模型、Agent 预设、DevEco Code、云同步、技能与命令、Hooks，随后保留原生附加功能。
- 按输入语义处理仅占位提示、标题提示和独立标签，保留读屏、aria-describedby 及表单提交行为。双层徽章间距分别保留 10 与 6。受限浅深前景角色区分不同插件的主按钮。两种宽度的 Edge 离线样式实测数字框 144.70，改为仅对符合收缩条件的单个数字框给出 144 的宽度上限。伸展对照组保持整行。未新增几何读取。实机里命令提示只出现一次且无裁剪，长菜单位于字段下方、可滚动，空值切至“全部原因”后已取消草稿，0 条 Hook。没有执行、保存或登录。
- 首页工作区选择器在满足已认证 HTTPS 连接、owner 基线和代次检查时才启用远程分支。用户主动打开后请求目录，显式选择后交给首页的创建工作区与新会话流程。列表、创建和工作区创建请求标为敏感，未新增路径回传给插件。切换会话、连接更新、关闭时旧回执失效。远程只用合成回放验证，未连接真实 Host 或创建真实目录。该页面尚未实现 WebUI 的多列浏览、完整路径筛选与嵌套新建对话框；不可直接复用首页动作处理第三方导入的选择回调。
- 核心 0.3.0-rc.4+dshm.41，SHA-256 为 385432b6b08a1cf96a71f1923394c6e29775eb933c97252591c715dfbff1b3e2。47 件资源同步、274 项补丁与单容器、OSS 检查通过。打包器 7 个未检出 .codesign 的告警仍在，12 个 .node 文件内容与旧核心一致。平板 QA 后另将数字框宽度限制从整列收窄到控件自身以免标题换行，并完善远程目录生命周期、按钮状态与样式，最后这些调整仅做构建和回放。物理旋转和 PC 发布 Profile 跳过。
- 证据在 dist/acceptance/20261220-r94/，重点为 field-measures.json、settings-crop.png、hooks-crop.png、draft-crop.png、options-crop.png、choice-crop.png、cancel-crop.png、deveco-final-crop.png、native.log。DSHM-R94.html 是本地八组实拍对照，草稿和菜单两项只比较修复前后，其他项目含 WebUI 参照，已检查切换及窄屏显示。
- 最终静态检查 10 个 ArkTS 文件 0 错误、2084 个警告，三产品调试构建与实际 HAP 清单通过，三个签名 HSP 中的单容器哈希均与新核心相符。801 条布局断言和除 PC 发布授权外的 761 条命令全部通过。最终证据为 final.json、layout.log、hsp-verified.log、arkts-last.log。目录专属前后对照见 dist/acceptance/20261220-r94-remote/。
- 后续对齐线索：未选工作区且侧栏已有工作区时，DesktopWorkspace.SessionPane 的首页卡片与 rc.4 InputBar 仍有宽高、按钮和悬停描边差异。应对照同一状态，不用已选工作区截图作为逐像素判据。原版导入流程选中工作区后应返回导入目标，不应直接创建会话。app-cast.overlay 和 directory.browser.web 仍未完成独立原生槽验收。

## R95 首页输入卡、工作区选择器与插件旧事件（2026-12-20）

- 对照 rc.4 的 HeroShell、InputBar、WorkspacePickFlow 和 Menu 实现，首页卡片复用会话宽度偏好，补齐侧栏拖动区和右侧滚动槽，保留沉浸光感。QA 窗口 2090×1394 的冷启动预览中，卡片由 (641,733) 1353×160 变为 (628,718) 1351×219。Edge 使用上游 CSS 做 12 档宽度离线测量，1100×696 按 1.9 倍加标题栏推算 (628,718) 1353×220。标题内容不同，卡片轮廓阈值、字体和缩放存在误差，未验证整屏等同或首页实机悬停。
- 工作区菜单按行 ID 与本次弹窗校验事件，禁用权限时不再选到隐藏的添加行，搜索框 Enter 选第一条工作区，方向键先聚焦首尾再移动，Esc 还焦。Ctrl+O 与侧栏共用路由。远程目录加入惰性双列、面包屑、路径前缀和隐藏项、可取消预览、带焦点循环的新建弹窗及返回路径校验。38 个远程反例和 10 个本地事件变异通过，未写入真实远端。
- 原样第三方控件在 DOM 隐藏后至下一帧前仍可接收旧点击和输入。派发时复核目标到当前根的可见性和折叠状态，40 组合成时序的异常数由 12 降为 0，R57 的 53 项变异通过。平板原包 Hooks 标签已恢复单行，核实编辑按钮鼠标悬停，无写入和执行。槽位口径仍为 172/174，app-cast.overlay 和 directory.browser.web 保留回退。
- 重打核心 SHA-256 b028b8bce6c09babfc31f3ea0c44955894167a7999df2551875bb158e9f3f351，12 个 .node 与上轮相同，7 个未检出 .codesign 告警仍在，单容器、47 件资源与 OSS 检查通过。ArkTS 3 文件 0 错误、2084 警告，三产品调试构建、实际设备清单、三个 HSP 内核心哈希、801 条布局和跳过 PC 发布 Profile 后的 761 条命令均通过。独立 QA 覆盖后首次 boot 有增加但 90 秒无新 exec，脚本重启后数据留存、exec 和 Host HTTP 通过。未做物理旋转。
- 本机 dist/acceptance/20261220-r95/ 下有 home-report.md、r95-final.json、fixed1-crop.png、hooks-final-crop.png、hooks-hover-crop.png、compat-audit、events.log、compare.log、hsp-verified.log、update-fixed.log 和 final.json。后续核对菜单搜索框和嵌套徽章换行。

## R96 插件标题嵌套排版和工作区搜索菜单（2026-12-20）

- 从原包 dsh-hooks 0.14.9 提取样式，重建普通计数和带失败按钮的标题。保留至多一级子组，横排最多 8 项，组内和组外分别处理间距、伸展、两端对齐和换行。排除表单、跨父项及已有面板边界。沿用原控件、事件 ID 和可见性校验。未分组的树继续使用原平铺方式，同结构只变值时复用行与控件。
- 4 种形状 × 5 档宽度（144、190、240、270、548），其中两种是两端对齐的合成变体。实际适配器、协调器、协议和 ArkTS 分组搭配等叶子尺寸的 Edge 布局模型，按 0.1 CSS 像素误差核对位置和总高度，符合原样式的组合从 1/20 到 20/20。没有几何读取和外部请求。未实测窄屏原生换行、真实失败计数或全量第三方包。
- 工作区菜单改为实测文字宽度，分次缓存，216vp 搜索下限、144vp 默认下限和 360vp 上限均受可用窗口宽度约束。补 14vp 搜索图标、透明输入、底线和 16vp 菜单圆角，沿用系统 THICK 材质。该菜单仅构建与离线回放，未实拍。R51 21+34 项、R54 44 项、R57 61 项变异自检通过。
- 本轮平板 QA 覆盖后第 10 秒出现新 exec，数据指纹与 HTTP 通过，无重拉。Hooks 宽屏标题与三枚徽章保持同行，点击空执行历史后展开并收起成功，未执行命令、发送会话或保存。上轮两次缺少新 exec 的首次启动均有新 mux 记录，尚不能确认延迟原因。
- 核心 SHA-256 20a6211e109fbd0cf8728786c3bb43d3fa23db5c559e3f57e88aeaf322636e8f，三产品调试构建、实际 HAP 和 HSP、单容器、47 件同步和 OSS 检查通过。12 个 .node 哈希保持不变，仍有 7 个未检出 .codesign 的告警。ArkTS 4 文件 0 错误、93 警告，801 条布局断言和 761 条回归命令通过，跳过物理旋转和 PC 发布 Profile。槽位仍为 172/174。
- 证据在 dist/acceptance/20261220-r96/ 下 inline/inline-results.json、inline/native-projection.json、check-viz.mjs、hooks96-crop.png、history96-crop.png、history-closed96-crop.png、final.json、hsp-verified.log、arkts-verified.log 和 update.log。已选工作区的空会话入口另由 DesktopConversationPane 渲染。与 R91 的 web-home-crop.png 对照，ready96-crop.png 中的输入卡较宽，标题、工作区入口和预设仍有差异。

## R97 已选工作区的空会话首页（2026-12-20）

- 对照 rc.4 ConversationContent.tsx、ConversationMainPanel.tsx、WebBrand.ets 和 R91 的 web-home-crop.png。主工作台使用应用品牌标题，选择器、Agent 预设和原版插件选项放入同一行。工作区槽改用真实按钮坐标，预设和品牌槽仍可接管，离开时撤回矩形。移除五个退役键及其十条资源记录。仍保留全局工具和原版插件入口、命令可用性说明及语音按钮。
- 空会话采用现有理想宽度、滚动留白和会话面板避让，不显示正文宽度手柄。实测同为深色 Desktop 空会话、2090×1394 浮窗，侧栏会话名称不同。R96 输入卡 (607,735) 1421×224，R97 (634,717) 1353×224，WebUI (633,717) 1354×223。底色均为 #2C2C2E。只核对该状态的外框和底色，仍有字体、工具栏和侧栏差异。
- 已选工作区复用原生菜单，打开时校验当前连接、会话、可用权限和目录路径。未选页和空白会话页复用同一目录流程，选择回执必须属于原会话。保持各会话原有草稿和附件归属，不自动跨会话搬移。100 次相同投影回放复用同一快照。平板实测当前入口、悬停、展开、行悬停和关闭。未实际切换目录、多工作区搜索、发送消息或搬移草稿。
- ArkTS 两文件 0 错误、2084 警告，default 和 tablet 调试构建、三个产品的实际清单及核心哈希、801 条布局断言和 761 条回归命令通过。phone 沿用 R96 同核心产物。按要求跳过物理旋转和 PC 发布 Profile。
- 本机 dist/acceptance/20261220-r97/ 保留 hero-metrics.json、ready97-crop.png、workspace-hover-crop.png、workspace-open-crop.png、workspace-row-hover-crop.png、workspace-dismiss-crop.png、hero-events-final.log、update.log 与 final.json。DSHM-R97.html 含 14 组实拍对照。
- 初次启动 boot 与 mux 有新记录，已能使用工作区菜单，150 秒没有新增 exec。脚本重拉后命令、数据保留与 HTTP 通过。startup-replay 仅以离线双页面回放确认空轮询可阻塞启动诊断，尚未确定设备上超时的唯一原因。

## R98 Office 空轮询与启动诊断（2026-12-20）

- 复用真实 Office 预览脚本、鉴权后路由、HTTP 完成回调和 startup-work 调度器做离线计时。两份可见页面各按 1200ms 周期轮询，错峰 600ms，90 秒共 151 次请求。原实现可能在此期间始终没有 1 秒空闲执行诊断。当前实现仍处理全部请求，首次诊断在虚拟时钟 1600ms 执行。新增 5 项变异自检通过。
- 只有通过原路由校验、规范 since 等于当前序号、无返回事件、无导航或用户操作标记的成功轮询，才通过对应响应对象标记为后台活动。初次读取、真实事件、相似路径、其他响应和用户操作仍按原规则调度。未改鉴权、READY 和 exec 验收条件。安装脚本超时时分别显示 boot、mux 计数及缺少的 exec 读数。
- 最后一次独立平板 QA 覆盖后第 5 秒读到新 exec，未重拉，数据目录指纹、手持端命令和 Host HTTP 通过。单次读数无法证明 R95 和 R97 设备上的延迟全部来自此机制。
- 三个本机调试产品的包名仍来自忽略的本地 QA 配置，AppScope 已恢复。HAP 的 default、tablet、phone 分别为 entry 2in1 23 项、entry tablet 16 项、phone phone 11 项，HSP 共享三个设备类型。三个 HSP 的宿主入口、Office 路由、调度器、绑定策略共 12 项摘要和核心容器哈希全部匹配。本次只更新容器外宿主，核心沿用 R96。策略文件只有 launcherSha256 变化，48 件宿主快照同步通过。
- 跳过物理旋转及 PC 发布 Profile，801 条布局断言通过。回归首轮 760/761，OSS 清点与 phone HSP 写入并发发生 EBUSY，出包结束后独立复查一致。证据在 dist/acceptance/20261220-r98/ 的 replay.log、office-idle.log、host-scripts.log、device-matrix.json、update.log、final.json、verified.json 和 oss-retry.log。
- 当前契约 151 槽及 23 工厂中 172 项具备原生接线。directory.browser.web 要求拥有 browse 能力的 WebUI 上下文，导入页选择目标不能复用首页创建会话动作。app-cast.overlay 依赖真实投屏帧和目标环境。两项仍保留原版回退。

## R99 侧栏、定向面板、权限入口与搜索（2026-12-20）

- 同为深色平板 2090×1394 窗口。按 rc.4 SidebarRoot 及 WebBrand 修正标题和首项间距，新会话按钮左上角从 (23,170) 改为 (23,197)，与 R91 WebUI 一致。尺寸 487×72，WebUI 486×73。静止 #44454A、悬停 #353638，面板行悬停 #2D2D2D。工具顺序调整为搜索、筛选、添加。主输入卡仍为 (634,717) 1353×224，WebUI (633,717) 1354×223。权限选择器使用随包中等线宽的四档图标，保留本机能力提示。平板文字下限 16fp，以设备类型近似原版粗指针样式，未测外接键盘鼠标切换字号。
- 侧栏根据实时注册清单恢复设备与连接、鸿蒙特性设置，要求两个登记位置具有同一官方归属，按原版顺序处理真实标题和第三方图标、尾部槽。主区在文档启动前接收准确面板 ID。根接管、迟到、移除、冲突、队列旧回调及 Cordis 优先级通过回放。真机点击第二项选中鸿蒙特性设置，返回会话，无开关变化和授权操作。功能页仍由原包承载，不增加控制权限。无第三方时的零页面策略不变，完全无插件探针的入口覆盖仍需核对。
- 搜索结果统一选中与悬停底色，保留键盘恢复入口，重排时清除旧悬停。元数据按实际存储标题匹配，排除空白、side 和 subagent。空白会话在侧栏显示新会话。用真实 rc.4 网关、处理器和原生信封离线复现默认全文索引关闭。仅精确匹配该已知失败时沿用本地匹配，真正的传输或授权失败仍提示。替换和关闭查询会取消在途请求。QA 搜索 desktop 从历史不可用变为无匹配会话。没有开启索引、写入真实会话或改变工作区。
- 通过工作区 ID 到首个位置的索引和状态去重减少重复工作。512 组各 16 会话的本机合成未命中测试中，组 ID 读取 131328 → 512，当前会话求值 8192 → 512；100 组相同快照对两个字段的赋值次数 200 → 2。以操作次数回归，不外推为设备帧率。
- 核心 0.3.0-rc.4+dshm.41，SHA-256 566f20dc8f23fdff29f7710b46eec00a0cdc245e088b6c7a386cd32949fe1dd9。12 个 .node 未变，仍有 7 项未检出 .codesign 的告警。单容器、48 件宿主资源及三端 OSS 检查通过。最终 QA 覆盖后第 15 秒读到 exec，数据指纹和 HTTP 通过。证据在 dist/acceptance/20261220-r99/ 的 sidebar/final.txt、hover.json、feature-panel-crop.png、search-host/replay.json、search-final-crop.png、home-final-crop.png、perf/result.txt、update-search.log 和 report.mjs。实拍对照含 20 项，检查通过。
- 剩余差异包括安全中心的动态入口、原生工具栏与扩展入口占位、侧栏右沿、字体栅格、零第三方时的官方面板发现，以及 directory.browser.web、app-cast.overlay 两个原版回退项。未做物理旋转和 PC 发布 Profile。
- 最终 7 个 ArkTS 文件静态检查为 0 错误、2084 警告。三产品 debug 构建、HAP 设备与权限、三个签名 HSP 核心及 12 项宿主脚本与策略摘要、801 条布局断言和 761 条回归均通过。以 verified.json、arkts-search.log、device-matrix.json、hsp-verified.log、host-scripts.log 和 layout.log 为准。槽位覆盖仍为 172/174。

## R100 安全中心、内置面板和侧栏收敛（2026-12-20）

- 原生侧栏使用随包的盾勾路径、36vp 行高、8vp 圆角和 600 字重。入口依赖本机回环 Host、认证会话、当前 owner 基线及 /dshm-boot-rescue/health 的路由与注入检查。随连接、页面、权限和插件代次撤销。首次健康探测失败时最多补查一次。安全中心与气泡偏好独立。
- 只有点击后才挂载隔离页面，原插件负责面板内容、确认和操作。没有新增原生代理或后台探针页。要求主文档同源、正常页面、无救援状态、原版按钮及唯一正常面板到位。原生读取有限状态信号，兼容带引号的 ArkWeb 结果，加载中和失败时不放行内容层，关闭后释放。首版在平板未就绪，补主文档复核、加载期有限检查及回执兼容后复测成功。真机从状态切至使用说明、返回状态、点关闭与在网页内按 Esc 关闭均通过。未测试写操作、文件选择、备份、恢复或救援。
- 零第三方时仅根据当前已认证的宿主清单和经校验的本机核心生成设备与连接、鸿蒙特性设置两个候选项。选择后复核真实侧栏与 main 的成对归属，撤销后的旧文档失效。离线真实网关加合成注册表回放覆盖禁用、缺少实例、owner 变更、冒用、重名、过期结果、无第三方时不创建隐藏页。真机仍是带插件的 QA 环境，未为测试卸载插件。
- 从常驻侧栏移除两处重复入口。通用插件面板目录移至“更多”，设置保留在“更多”和底部菜单，第三方 settings 替换及面板行原位保留。平板已核对菜单显示、从菜单打开设置、定向鸿蒙特性设置。未启动可能恢复外部会话的通用目录首项。深色 2090×1394 同窗下，工作区标题中心从 y=803.5 调整到 749.5，WebUI 为 750.5。选中会话底色均为 #2D2D2D、高度 61px，原生宽度还少 10px。侧栏分隔线和顶部工具仍不同。
- 未将合成可达性计为真实接线。导入对话框实际持有自己的工作区回调，原包回放只有显式 browse、非内嵌及无原生桥时进入 directory.browser.web，7 个场景通过。app-cast.overlay 需要真实共享纹理与帧接收能力；当前壳无此能力，纯合成两窗口与拒绝分支回放不含真实帧。仍为 172/174。
- 证据在 dist/acceptance/20261220-r100/，包括 final-measure.txt、home-key-crop.png、center-key-crop.png、help-key-crop.png、esc-key-crop.png、more-final-crop.png、settings-via-more-crop.png、manifest/post-pack.log、import/import-report.json、app-cast/result.json、update-key.log、device-matrix.json 和 hsp-verified.log。DSHM-R100.html 的 25 组对照、三档滑杆及窄屏检查通过。
- 核心摘要 1239d0de5384dd8a6fccecf5f1592cdffb8f68786a41d91a1a36dc0b4b8e843f。单容器、48 件宿主资源和 OSS 核验通过。12 个 .node 与 R99 相同，保留 7 个未检出 .codesign 的告警。ArkTS 检查 7 文件 0 错误、2090 警告。三产品调试构建、实际设备声明、三个签名 HSP 的核心及 12 份宿主文件摘要正确。末轮 entry 改动复建 default、tablet，phone 沿用本轮共享改动后的产物。801 条布局断言与 761 条回归全部通过，见 menu-layout.log、final.json 和 arkts-key.log。按要求跳过物理旋转和 PC 发布 Profile。

## R101 通用设置中的 DeepSeek 会话导入（2026-12-20）

- 通用设置的数据管理组按随包注册、当前连接和拥有者权限显示导入入口。弹窗按 rc.4 的账号和 ZIP 来源绘制，复用登录入口和工作区控件，目标独立回传 ID 与路径。新增目录沿用本机授权选择或已发布的 HTTPS 外部主机目录接口，取消、失效与缺回调不会触发首页新会话。修复拥有者权限快照重放时的形状漂移。
- 单次导入固定到当前认证连接。用户选择的 .zip 按文件描述符分块读取，响应按 UTF-8 行限量解码并验证结局。换主机、撤权和关闭时取消，不重定向、不自动重发。发起后刷新会话，未知结果提示先核实已写入的会话。设备端要求 .zip 后缀，未支持仅 MIME 符合的无后缀文件。
- 独立平板 QA 覆盖保留数据。实拍验证从数据管理进入导入、切换 ZIP、选回现有工作区、悬停及取消。修正分段控件和按钮圆角后复测，按 Esc 依次收起选择菜单、返回设置。2090×1394 窗口下弹窗宽 798px，ZIP 卡片和工作区字段四边与原版样式离线投影相差 0–2px。原版 CSS 离线明暗 8 态与设备深色实拍分别记录。未在真机登录、选择文件、上传或写入会话，真实长流、取消后的部分写入与远程创建目录仍待专用环境验证。
- 原包外部目录工厂离线 28 例和启动对照 4 例显示，完整 WebUI 冷启动可自行创建空会话。当前由原生选择器提供独立路径，未启动无选择专页的外部 WebUI。契约仍为 172/174，directory.browser.web 和 app-cast.overlay 保留回退。没有真实投屏帧验收。
- ArkTS 检查 14 文件 0 错误、2097 警告，三产品调试构建通过。default、tablet、phone 的 HAP 分别为 entry 2in1 23 项、entry tablet 16 项、phone phone 11 项。平板沿用原生 entry，未声明 PC 的全盘、设备控制与自定义截屏权限。三个签名 HSP 核心摘要与 R100 相同，12 份宿主文件摘要一致，48 件快照及 OSS 核验通过。修复共享设置探针调用顺序后回归 761/761，布局断言 801/801。按要求跳过物理旋转和 PC 发布 Profile。
- 证据在 dist/acceptance/20261220-r101/ 的 transport/README.md、external/README.md、visual/import-edge.json、visual/final-pixels.json、update-visual.log、device-matrix.json、arkts-visual.log、verified.json 和 lastresults.txt。DSHM-R101.html 的 31 组对照、滑杆与窄屏检查通过。

## R102 通用设置分组、控件与插件停表（2026-12-20）

- 按随包 rc.4 的注册顺序合并会话偏好与交互卡。个性化推荐移至工作步骤和代码视图之间，接入已提供配置的新版文件预览开关。繁忙时发送移至链接和快捷键之前，旧菜单的来源或现值变化时不再写入。内部并发上传上限默认隐藏，已修改项保留重置入口。欢迎提示版本按新旧命名空间本地化，原生偏好行去掉重复 Host 键名。切换来源时丢弃旧文档，延迟响应不得改写新来源。
- 设置关闭保活或透明预热时暂停通用扩展页测量，取消延迟挂载，恢复时重新检查视口。用实际 ArkTS 方法离线重放，45 秒稳态停放的脚本调用由 11 次降为 0 次，恢复后立即刷新一次。计数只覆盖该模块，不代表整机功耗或其他插件开销。新版预览读写回放含只读、撤回、预期版本、冲突补读、失败恢复、重复点击及跨来源响应。分组与分隔线覆盖 128 组可见性条件。
- 保留原生控件与系统材质，调整外观行高、语言箭头、字号图标、开关、滚动边缘和说明悬停。外观卡改为容器宽度 359vp 及以下纵排。原版明暗和 4 种宽度用离线 Edge 核对。深色平板 QA 同窗实拍，语言按钮宽从 152px 变为 155px，外观第一张卡顶部从 y=621 调至 633，原版同高投影 y=636。开关约 68×38px，发送选择器悬停由 #353638 变为 #3D3D3D。验证推荐说明浮层、预览开关与交互顺序、关闭再开、权限菜单展开及取消，未切换真实设置。末轮修正了性能与用量说明。默认权限选择器文字在部分截图偏暗，实测仍可打开菜单。未验原生超窄窗口、浅色真机、预览持久化或 CodeMirror 实际渲染。
- ArkTS 检查 9 文件 0 错误、768 警告。复建 default 与 tablet 调试产品，phone 沿用 R101。解包仍为 2in1、tablet、phone 各 23、16、11 项，三份 HSP 核心摘要及 12 份宿主脚本一致，48 件同步及 OSS 核验通过。首轮 758/761，替换两处裸行高并同步语言箭头尺寸断言后 761/761，布局 801/801。R41 仅同步 8 个按钮行号。插件契约仍为 172/174，外部 Web 目录和投屏保留回退。跳过物理旋转及 PC 发布 Profile。
- 证据见 dist/acceptance/20261220-r102/ 的 visual/general-edge.json、visual/latest.json、perf/report.json、interaction-final-crop.png、permission-check-crop.png、reopen-crop.png、update-final.log、postresults.txt、verified.json、device-matrix.json、hsp-verified.log 及 arkts.log。DSHM-R102.html 共 38 组对照，图片尺寸、三档滑杆和窄屏检查通过。

## R103 空会话首页、右栏卡片与轨迹挂载条件（2026-12-20）

- 按 rc.4 ConversationSession 的 hideChrome 和 headerCorner，空白首页收起会话工具，展开右栏后可用文件、终端、原版会话工具等入口。右栏开关补齐负外距、15vp 图标和指针悬停底色。首页按插件能力或右栏展开状态保留原版新会话选项，同时保留语音按钮、本机权限说明及沉浸材质。工作区列表补齐 5vp 滚动槽宽度。原生编辑器占位字补 3vp，发送钮沿用原生禁用效果，移除额外 0.4 透明度。
- 深色平板 QA 本轮窗口为 2081×1388，R91 原版和 R102 旧原生为 2090×1394。选中会话背景行宽 491px 调到 500px，原版 501px。右栏图标中心距右边缘约 49px，原版 48px。占位文字顶部相对输入卡由 25px 调至 31px，原版 31px。实拍仍有字体与色差，未宣称整屏一致。
- 右栏终端入口原先按整个滚动区取高，挤走后续工具。背景点击层改用实测正文高度和 56vp 下限，文件、终端和更多工具使用主题悬停色，Shell 选择按钮保持独立。真机打开、悬停、收回，未创建终端或执行命令。离线回放 8 组高度，覆盖增大、缩小、无效值。
- 轨迹视图仅在有兼容插件且当前会话和启动地址有效时创建透明宿主。禁止迟到的 ready 在撤销后再隐藏原生轨迹。实际方法离线回放 32 种组合，只有完整条件允许挂载。显式打开的原版命令与诊断入口仍保留。插件接线口径为 172/174，directory.browser.web 与 app-cast.overlay 仍回退。
- 末轮 QA 冷启动首张图中设备与连接、鸿蒙特性设置两行尚未出现，下一次采样已恢复，工作区随后下移。需继续检查注册清单到达前的布局稳定性。未用陈旧的插件身份提前开放入口。未做浅色真机、实际命令、物理旋转和 PC 发布 Profile 验收。
- ArkTS 3 文件 0 错误、2099 警告。复建 default、tablet，phone 沿用 R101。HAP 分别为 entry 2in1 23 项、entry tablet 16 项、phone phone 11 项。三份 HSP 核心与 12 份宿主脚本核对通过，OSS 与 48 件快照同步。修复旧尺寸断言和点击层自适应高度后全量回归 761/761、布局 801/801。
- 证据在 dist/acceptance/20261220-r103/ 的 composer/fit.json、composer/regions.json、replay.json、home-fit-crop.png、home-steady-crop.png、dock-fit-crop.png、fit-hover-crop.png、update-fit.log、verified.json、device-matrix.json 和 arkts.log。DSHM-R103.html 共 43 组对照，实际尺寸、滑杆和窄屏验证通过。

## R104 首次绑定保留待校验缓存，侧栏分阶段占位（2026-12-20）

- 冷启动会先经过 onHostChanged 和 resetSurfaceCacheState，原实现连上主机前就会删掉上一轮完整记录。首次绑定本机时保留待验证记录，只有实时清单的主机、修订号、发行标识和域行检查均通过才应用。实际切换、重连、撤销插件、零第三方或旧协议仍走原清理路径。子窗首次打开不再直接清空主窗的共享记录。
- 本机主窗只使用有效历史记录中 1–4 行的数量计算匿名高度，侧栏根接管时不预留。插件清单和本机安全中心分别占位，不创建可聚焦节点、动作、文字或图标。4 秒后释放剩余空间。无记录、变更注册数、探测超时和超出占位上限时仍可能移动。首次安装、切换真实账号和超慢设备未验。离线回放覆盖首连空地址、本机启动链接、子窗、换主机、修订和发行变化、域行缺失、撤销、失效回调与超时，含九个变异。
- R103 设备日志中曾发生约 4.97 秒的刷新轮，R104 两次独立 QA 覆盖冷启均为 cache-hit，没有把这段时间等同于首屏提速。相同深色 2081×1388 窗口，初版只预留两个面板时，安全中心出现令工作区标题上缘 y=663→738。最终版 10 次采样为 739→738，自动化任务和更多不变。未操作真实权限、账号或会话。旧首屏快照与稳定版的标题、输入内容及入口可用时机仍有差异。
- 证据在 dist/acceptance/20261220-r104/ 的 cache-events.txt、entry-samples.json、final-samples.json、measure.ps1、update-final.log、last-self.log、verified.json、arkts.log 和 device-matrix.json。DSHM-R104.html 46 组对照、尺寸、三档滑杆与窄屏检查通过。
- ArkTS 1 文件 0 错误、2099 警告。复建 default、tablet，phone 沿用 R101。HAP 分别为 entry 2in1 23 项、entry tablet 16 项、phone phone 11 项。三份 HSP 核心及 12 份宿主脚本摘要符合预期，OSS 与 48 件快照检查通过。回归 761/761，布局断言 801/801，插件接线仍为 172/174，外部 Web 目录和投屏仍保留回退。跳过物理旋转与 PC 发布 Profile。

## R105 首页品牌与工作区名称、缓存面板完整性（2026-12-20）

- 参照 rc.4 ConversationContent、HeroShell 和原生空会话页，启动阶段统一使用应用品牌标题与字体。通过既有来源及选择版本检查的待恢复名称显示在工作区选择器。名称只参与显示，选中项、打开能力、目录和导入行为仍取当前快照。没有待恢复项时仍使用选择工作区提示。
- 面板缓存解码复用原生标签校验。旧格式缺失标签、非布尔标记、非法 ID、重复项、控制字符和超限均使整条缓存未命中，避免只恢复部分入口后抑制实时探测。离线回放合法双面板、空列表和坏记录，覆盖 3 个新增变异。仍需核查注册清单修订不变时插件晚于刷新轮注册或撤销的路径，避免重启后重复使用陈旧记录。
- 深色平板 QA 覆盖、Host HTTP 和手持档检查通过。冷启动 9 次采样，命中缓存，首屏和恢复后品牌文字一致，选择器显示工作区名称。两阶段标志左缘相差约 7 个设备像素，预览卡和正式输入卡仍有明暗及位置差异。点击侧栏第二个面板成功打开原版鸿蒙特性设置并返回，未修改配置。未做物理旋转和 PC 发布 Profile 验收。
- ArkTS 3 文件 0 错误、2099 警告。default、tablet 调试构建通过，phone 沿用 R101。HAP 分别是 entry 2in1 23 项、entry tablet 16 项、phone phone 11 项。三份 HSP 核心与 12 份宿主文件一致，48 件资源和 OSS 核验通过。布局 801/801，全量回归 761/761，插件契约 172/174，外部 Web 目录及投屏回退未变。
- 证据在 dist/acceptance/20261220-r105/ 的 cache.log、fit.json、hero-0-crop.png、hero-8-crop.png、panel-hit-crop.png、returned-crop.png、update.log、verified.json、device-matrix.json 和 arkts.log。DSHM-R105.html 共 50 组对照，图片尺寸、滑杆与窄屏检查通过。

## R106 面板迟到注册、刷新轮隔离和首页横向对齐（2026-12-20）

- 刷新轮用独立递增序号，取消后旧期限回调无法收掉新一轮。分区、侧栏槽、面板行、Forge 状态或域就绪状态在收口前变化时，重新等 800ms 静默期。相同快照不续期，12 秒总期限不变。复用有序面板比较，去掉重复字段判断。
- 刷新结束后，当前完整设置页的已就绪、无错误、含域报告若与相同主机和版本的旧侧栏记录冲突，清掉旧磁盘记录，接收新行和槽位，包括新观察者首次上报空列表。保留当前已完成状态，下次清单校验按原规则重建。轻量页、未就绪和域缺失不能用这条路径作废缓存。没有增加常驻页面。没有任何活动观察者时仍无法获知尚未上报的动态注册变化。
- 虚拟时钟回放实际方法，旧回调误收口由 1 次降至 0 次。第 640ms 增加面板、第 799ms 收到相同报告，最终在 1440ms 而非 800ms 收口。持续变更在总期限结束，迟到增加、撤回、错误来源、轻量页均已离线覆盖。未在真机安装会动态变更注册的第三方插件。
- 首页预览与稳定会话统一在侧栏拖动区之后计算内容宽度和留白。深色平板 QA 2081×1388 同窗启动 9 次采样，命中缓存，首尾品牌图标左缘 x=1067、标题 x=1159，纵向差 1px。可输入状态、提示和右侧附加工具仍随会话及插件变化。未做物理旋转、PC 发布 Profile 验收。
- 证据在 dist/acceptance/20261220-r106/ 的 before.json、after.json、sim.log、cache.log、hero-0-crop.png、hero-8-crop.png、fit.json、update.log、verified.json、arkts.log 和 device-matrix.json。DSHM-R106.html 共 52 组对照，图片尺寸、滑杆及窄屏检查通过。
- ArkTS 2 文件 0 错误、2099 警告。default 和 tablet 复建成功，phone 沿用 R101。三个 HAP 分别为 entry 2in1 23 项、entry tablet 16 项、phone phone 11 项。三份 HSP 核心及 12 份宿主脚本摘要符合预期，OSS、48 件快照通过。761 条回归、801 条布局断言全部通过。插件接线仍为 172/174，外部 Web 目录和投屏仍回退。

## R107 远端目录路径编辑和创建回执（2026-12-20）

- 对齐随包 rc.4 DirectoryBrowser：初始失败或读取中可手动输入路径；缺省 home 使用第一条面包屑推断分隔符；原名空格保留。新建回执先核同名直接子项，再重读父级后读子级，提交期间防误关闭。
- 外部侧栏拒绝嵌入插件面。原版 directory.browser.web 工厂只在外部侧栏模拟回放中可达，不能计作原生接线；首页及导入走原生，仍为 172/174。
- 证据见 dist/acceptance/20261220-r107/factory/result.log。仅离线验证，未在真实远程 Host 创建目录或真机验证；跳过物理旋转和 PC 发布 Profile。

## R108 第三方表单控件状态（2026-12-20）

- 原生通用镜像输入框和多行框错误描边优先，正常可编辑获焦使用业务色，失焦恢复 l4；普通及非堆叠有效宽度提示优先；开关 36×20，复用主题和系统材质。
- 独立平板 QA 深色 Hooks v0.14.9：卡片截断长度值 300，点击输入后蓝色描边，失焦恢复，未输入、保存或运行 Hook。没有对第三方开关做真机切换。
- default/tablet 构建通过，ArkTS 1 文件 0 错误 90 警告。按用户要求仅专项验收，不称全量或全插件通过，跳过物理旋转及 PC 发布 Profile。证据 dist/acceptance/20261220-r108/ 的 hooks-crop.png、focused-crop.png、blurred-crop.png、update.log、arkts.log 和 device-matrix.json。

## R109 插件表单槽位身份与回执隔离（2026-12-20）

- 修复旧方法离线传入 A 源、B 目标时可误发，且拒收回执还会改动 A 的 revision。CompatMirrorSurface 在交互字段父级、secret 或可写变冻结时替换槽实例，按唯一键隔离旧回调；普通值、invalid 与纯排序仍复用实例。事件派发和迟到拒收查 Map，对 ID 与对象做双重验证。没有通过同值快照推断写入已确认。
- default/tablet 构建通过，ArkTS 1 文件 0 错误 90 警告。按用户要求仅做相关专项验收，无真机操作，跳过物理旋转与 PC 发布 Profile。证据见 dist/acceptance/20261220-r109/ 的 before.log、arkts.log、device-matrix.json。

## R110 第三方插件下拉菜单（2026-12-20）

- 原生兼容表单对堆叠选择器使用实测宽度，96 到 720vp 生效，宽度变化时才更新，保留系统材质。选项、选中值、可写状态或身份失效时不重复写入，保留空值复位。
- 独立 QA 深色平板 2081×1388，Hooks profile 字段触发框宽 532px，菜单轮廓估算由 287px 到 526px。中间扫描行边缘差 1 到 2px，含圆角的整体估算两侧各内缩 3px。Esc 收起保留 Web，未切换配置或执行 Hook。只验了当前单选项，长列表和其他系统未上机。
- 按要求只做专项验收，跳过旋转和 PC 发布 Profile。证据见 dist/acceptance/20261220-r110/ 的 measure.log、before-dropdown-crop.png、dropdown-crop.png、escape-crop.png、update-aligned.log。

## R111 外部目录弹层与访问生命周期（2026-12-20）

- 外部目录侧栏投影按 visit 重挂，旧回调、计时器及旧弹窗标记撤销；子对话框置顶时底层不接收交互，避免相同标记与 ready 重复写。关闭按钮保留系统材质和受控悬停。
- 真实 ArkTS 与 document-start 脚本以模拟 DOM、定时器和 Web 控制器离线验收，R23 门禁 33 变异通过。
- 外部侧栏原版 browse 仍属 WebUI 回退，未接真实远端、未新建目录，未计入原生槽位。投屏仍依赖真实转发帧，跳过物理旋转及 PC 发布 Profile。
- 证据：dist/acceptance/20261220-r111/ 的 regression.log、replay-current.log、self.log、stock.log、arkts.log。

## R112 编辑回执校验（2026-12-20）

- 比较 dee9ca18 与现方法的 8 种离线回放：空串、origin、坏 JSON、Promise 拒绝、同步抛错的拒收计数由 0 到 1。错序号走通用坏回执，合法 value-replaced 只撤销该次提交，双层 JSON 成功行为保持。
- 桥接脚本先检查标志和序号类型。不同步推断普通同值刷新一定拒绝；宿主微任务异步恢复原值且无差异推送的情况未解决。
- 只做专项回放，未用真实账号或操作设备，仍跳过物理旋转和 PC 发布 Profile。证据：dist/acceptance/20261220-r112/receipts.log。

## R113 插件受控字段微任务回执（2026-12-20）

- 旧版回放能复现输入框和滑块在微任务同步回写旧值且无差异推送后仍一直等待。新增可选数字 `editTicket`，不修改原 action DTO；仅普通文本或滑块的实际提交做一次微任务复核，复用 compatPush 的 ack，得到确认或 `value-replaced`，不追加字段值、不重复派发。未传票据的原调用保持同步，密码字段不延迟。
- 合成回放文本、滑块、密码三类的正常提交、同步或微任务还原、退订共 12 种情况，全部通过，见 dist/acceptance/20261220-r113/spot.log、late/log.txt（late 为旧版复现）。
- 没有覆盖更晚的网络回写、真实异步插件设备验收和密码内容确认。仅离线回放。

## R114 插件设置分区顺序（2026-12-20）

- 分区缓存按 `[id,label,before]` 保存七个原生锚点；旧非空二元组需重探一次，空列表仍可复用。迟到的完整设置报告即使只有排序信息变化也会撤销旧记录，静默期观察同样字段，只有权威空目录才清除旧插件分区。
- 浅色平板 QA 2081×1388：首次 round-complete，关闭再启动 cache-hit。两次均为通用、模型、Agent 预设、DevEco Code、云同步、技能与命令、Hooks，与随包顺序一致，额外原生入口保留。
- 未改账号配置，跳过物理旋转和 PC 发布 Profile。仅专项验收。证据：dist/acceptance/20261220-r114/ 的 cache.log、settings-crop.png、cached-crop.png、current-gate.log、arkts.log、device-matrix.json。

## R115 设置导航滚动条与标题栏悬停（2026-12-20）

- 宽窄桌面设置栏改为 5vp 二层滚动条并移除底部渐隐；分区移除时清掉旧悬停。标题栏关闭和 WebUI 按钮清理旧高亮，保留原生 CENTER 弹层及系统材质。
- 独立 QA 浅色平板 2081×1388：设备行恢复清晰，悬停两个按钮并验证关闭返回，未切换配置。原生节点实读 SheetWrapper 高 1316px，SheetPage 与 desktopSettingsSurfaceRoot 同为 1184px（约 90%），内容已填满系统分配高度，与 WebUI 按上下 24vp 留白计算的约 1225px 仍差约 41px；不能从这一个窗口推断所有设备都限高 90%。
- 未测窄屏实机、旋转和 PC 发布 Profile。仅专项验收。证据：dist/acceptance/20261220-r115/ 的 geometry.json、rail-crop.png、close-hover-crop.png、web-hover-crop.png、check32.log、sheet/actual.log、update.log。

## R116 模型、Agent 预设和插件推送解析（2026-12-20）

- Web Button 默认使用 md 36。Agent 预设底栏帮助按钮改为 36/r12，卡片网格从 548 vp 起排两列，悬停 160ms，正文只上圆角，保留光感。模型目录行距 12，摘要最小高 32、左距 10，编辑删除字重 Normal。
- 协调器 acceptPush 对 tree、patch、ack 复用解析。R52 计数旧版各 2 次、新版各 1 次，未测整页提速。
- 4 份 ArkTS 检查无错误有警告。预设、模型和插件专项通过，default、tablet debug 通过。tablet 为 entry tablet 16 权限，手机复用。平板 QA 单次覆盖安装，浅色模型添加按钮与非默认预设悬停实拍通过。未配置密钥，未验收已配置目录行。
- 证据在 dist/acceptance/20261220-r116/，63 组离线对照通过。明暗截图主题不同，未证明逐像素一致。172/174 范围未扩大，跳过物理旋转和 PC 发布 Profile。

## R117 外部目录访问失效与重复扫描（2026-12-20）

- 同一访问轮询发现失权即停页并清就绪与定时器，过期回调不影响新页。加载前校验绑定来源和启动地址前缀长度。轮询脚本按访问复用，单次可信点击每项插件 id 只读取一次，缺失、重复或 loading 时拦截。
- R23 专项与 33 项自检、R14/R41、default 与 tablet debug 通过。两份 ArkTS 检查无错误有警告。dist/acceptance/20261220-r117/verify-factory.mjs 仅更新旧回放加载断言后，原版 rc.4 工厂选择与取消离线通过，非真实远端接入。
- 仍 172/174，未额外装机，未验物理旋转与 PC 发布 Profile。

## R118 插件按钮尺寸与交互状态（2026-12-20）

- 兼容镜像按钮与链接的本地悬停按压态在身份、控件、动作或色调切换及禁用、只读、加载时清除，等价刷新保留。ghost 链接悬停字色与按钮一致，禁用透明度为 0.4。
- nativeLayout 通过 Typed OM 读取显式 px 高度，content-box 计入内距与描边，有效范围 20 到 64。缺失、不支持或 auto 时沿用旧算法。
- dist/acceptance/20261220-r118/height-browser.mjs 以离线 Edge 加载原版 Button CSS，实测 md 与 sm 为 36、28，a25e10a1 投影为 22、20，新版恢复 36、28。兼容专项通过。
- 核心单容器与 48 项宿主资源同步通过，47 项签名校验通过，7 项未检出 .codesign。三产品 debug 构建内核心哈希一致，为 72d61bef22751220。ArkTS 静态检查无错误有警告。未额外装机，未证实 ArkWeb 实机 Typed OM 及其他插件。插件接线仍为 172/174。

## R119 插件表单尺寸与下拉菜单（2026-12-20）

- 兼容镜像输入框、下拉框复用显式高度读取，保留 textarea 原算法。禁用输入移除额外半透明叠加。
- 选值 A→B→A、禁用/只读/加载恢复，旧菜单失效，等价刷新保留，选项清空时移除悬停。
- dist/acceptance/20261220-r119/fields-browser.mjs 以离线 Edge 对原版 fields.module.css 的 input 样式和使用同一类的测试 select 测得 34px/r12，旧投影 22/20，新版均 34，非真实设备。R54/R57 专项、核心单容器及 48 项同步、三产品 debug 通过，核心摘要 b44e81b6fba9a1cc，47 项签名通过，7 项未检出 .codesign，ArkTS 无错误有警告。
- 未额外装机，172/174 未扩大，物理旋转及 PC 发布 Profile 仍跳过。

## R120 第三方控件底色与禁用透明度（2026-12-20）

- 中性半透明灰映射为受限标记，禁用按钮和链接可按插件 20–90% 透明度提示，默认 0.4，保留材质且不传原始 CSS。
- 平板独立 QA 2081×1388 浅色 dsh-hooks 0.14.9，018a1f64 与修正后同窗。编辑按钮悬停采样范围内蓝色像素 427→0，底色常态 RGB(240,240,242) 悬停 RGB(227,228,232)，自动高度控件均保持 51 物理像素。未改配置，未执行 Hook。
- 原包 CSS 离线 Edge 38 项通过，禁用 0.5 仅离线。三产品调试构建、资源同步 48 项、兼容专项通过。ArkTS 无错误有警告，47 项签名通过，7 项未检出。
- 证据在 dist/acceptance/20261220-r120/ 下 colors.log、css-final.log、hooks-geo.log、updated-geo.log。未验证真机深色或显式高度控件，仍 172/174，跳过旋转及 PC 发布 Profile。

## R121 插件滑块与撤销输入（2026-12-20）

- 滑块协议只取一次范围字段，与原生提交共用步长、float32 与范围校验。等价刷新保留待确认值，范围或步长变化及失去可编辑性时清除旧值。
- 用户改动撤销后失焦不写回宿主刚刷新的值，禁用期间迟到的输入忽略。真正未撤销的修改仍按原行为失焦提交，未做多端冲突合并。
- dist/acceptance/20261220-r121/compare.mjs 对照宿主 5 组网格 825 项一致，R51/52/54/57 专项及重复提交、撤销反向回放通过。
- default/tablet 调试构建通过，手机复用，ArkTS 有警告无错误。未重复装机，接线 172/174，跳过物理旋转和 PC 发布 Profile。

## R122 侧栏图钉悬停与隐藏行计数（2026-12-20）

- 自动化任务入口保持整行高亮。图钉悬停改图标色，不叠加系统灰块。折叠按钮常驻 18vp 图标，保留 WebBrand。平板独立 QA 浅色 2081×1388 实拍，行内到图钉区域，行底色样本平均亮度旧 237.93→249.93，新 237.93→237.93。已收起再展开恢复，未取消固定。
- 优化只统计隐藏行时不复制会话列表。dist/acceptance/20261220-r122/overflow.mjs 对照 ad2982a2，43344 种状态 130032 次快照无差异，hiddenCount 切片 40224 降为 0。
- workspace-tokens 自检与侧栏专项、default 和 tablet 调试通过。ArkTS 有警告无错误。未测深色真机、PC 发布 Profile 和物理旋转。接线 172/174。

## R123 插件浮层回调归属（2026-12-20）

- 每轮打开按序号重挂浮层。七个菜单回调验证来源、目标与可见性。附件和草稿在关闭后执行前再检查浮层序号、当前选择版本与宿主，避免同会话重开后迟到写回。
- 隔离回放使用合成数据和模拟时钟。default、tablet debug 及浮层隔离/预加载专项通过，ArkTS 有警告无错误。
- dist/acceptance/20261220-r123/cast.md 核对原版 rc.4 app-cast 需客户端 sharedTexture 注入和 frameForwarding，连接远端不自动提供本地纹理。没有采集真实画面、打开系统选择器或装机，接线保持 172/174，跳过旋转及 PC 发布 Profile。

## R124 输入区插件几何和状态回执（2026-12-20）

- 输入区插件几何写入失败后保留待写状态，下次正常刷新可重试。A→B→A 往返时旧回执不会撤销新提交。命中区域按有界原文、会话和就绪槽复用，撤销时清空。
- 输入状态同一文档同一轮最多一个在途，跨文档或轮次切换后迟到回执不得解锁新发送。
- default、tablet debug 构建通过，手机沿用。ArkTS 有警告无错误。回放路径 tools/lib/qa-composer-injection.mjs，证据 dist/acceptance/20261220-r124/。未装机，未触发真实插件发送。插件接线 172/174 未变，跳过旋转和 PC 发布 Profile。

## R125 输入卡与左右槽位置同步（2026-12-20）

- 输入卡与左右槽动态更新共用精确 URL、会话、顶层同源校验。初始卡片与动态位置只转发四个有限数值，非法整卡不注入，非法侧槽用 null 收回。仅在同会话正常刷新时额外重试最多两次，过期回执与撤销后不重发，不增加计时器。
- tools/lib/qa-composer-injection.mjs 合成页面回放覆盖同源不同 URL、跨会话、失败重试、旧回执及左右独立，原生插件、DOM、零第三方、流式专项通过。
- 证据在 dist/acceptance/20261220-r125/。未装机或真实发送，接线 172/174 未变，跳过旋转与 PC 发布 Profile。

## R126 模型菜单与 Esc 焦点恢复（2026-12-20）

- 旧平板 QA 在模型列表按 Esc 返回上一级后再按 Esc 退出时，`DesktopModelPicker.focusAfterRender` 延迟 `requestFocus` 报错 150002（父组件不可聚焦）并重启。现在按会话、页面、展开状态与计时序号校验，异常安全退出。
- 行键增加长度前缀以修正连字符冲突。模型、推理强度、二级入口和清除按钮调整悬停与焦点。模型和权限箭头 120ms，保留系统材质。
- 浅色独立平板 QA 未配置模型。更新后两轮双 Esc 均回到工作台，进程与窗口未变。未实际选择模型、发送消息或修改权限。
- `dist/acceptance/20261220-r126/` 合成回放 42 项通过，旧版 3 项键冲突。R55 自检 22/22。default 与 tablet debug 及相关门禁通过。ArkTS 有警告无错误。74 组对照页通过。接线 172/174 未变。跳过物理旋转和 PC 发布 Profile。

## R127 添加插件菜单（2026-12-20）

- 菜单行标题 13/20、圆角 12、内距 6/12，14 图标用 desktop_menu_icon，键盘焦点与悬停共享底色，保留材质和插件槽。按计时器、打开序号及可用性校验延迟焦点，关闭与离开共用清理。
- 浅色平板独立 QA 实测展开、安装行悬停、Esc、重开无残留、返回工作台，未安装或创建插件。150002 与过期回调只做离线模拟。
- default 和 tablet debug 与专项通过，ArkTS 有警告无错误，R21 自检 19 项通过。dist/acceptance/20261220-r127/ 留存实拍，77 组对照页通过。
- 172/174 未变，未测深色真机，跳过旋转与 PC 发布 Profile。

## R128 插件列表卡片（2026-12-20）

- 内置配置行修正标题蓝色、说明与图标框、间距，移除原版没有的右箭头。包卡片标签支持换行。
- 原版 CSS 离线 Edge 实测卡片高 64、行间 2、步距 66、图标框 48。原生 Scroll 为防裁切，内容左缘对齐标题，高亮限制在可见区域，未复刻 Web 外扩 8。
- 浅色独立平板同窗 2081×1388 实测四行高度由 114 到 122 物理像素，行间由 15–16 到 3–4，悬停首行，未进入配置或改动。
- 证据在 dist/acceptance/20261220-r128/ 下 reference.log、old-geo.log、new-geo.log、newhover-crop.png。
- default/tablet debug 通过，ArkTS 无错误有警告，R21 自检 21 项通过，未验深色窄屏，跳过旋转及 PC 发布 Profile，接线 172/174 未变。

## R129 插件管理槽回调与超时（2026-12-20）

- 管理槽按请求epoch重挂，高度、贡献掩码、失败、关闭四种回调核对生命周期、挂载状态和epoch，旧计时器不会清掉新超时或空贡献宽限计时器。
- tools/lib/qa-manager-slot-ownership.mjs 离线回放及4个反向验证、R26自检23项、市场隐藏保活与零第三方专项通过，default/tablet debug构建通过，ArkTS无错误有警告。dist/acceptance/20261220-r129/ 留证。
- 未装机，真实切换与动态更新仍待验证，接线仍172/174，跳过旋转和PC发布Profile。

## R130 插件详情标题徽标与返回入口（2026-12-20）

- plugins.detail.badge 由正文之后移到内置配置标题行，按掩码只挂一次并去掉上间距。返回入口改用原生箭头和文字，悬停换色并保留键盘与读屏。
- 浅色平板独立 QA Agent 循环实测无可见徽标，进入详情、悬停返回、点击返回成功，标题、摘要、输入框、保存坐标前后一致，未修改配置。没有带徽标的真实插件验收，也没有窄屏验证。证据在 dist/acceptance/20261220-r130/ 下 before.geo、after.geo 与实拍。
- 三组插件门禁自检 49/27/14 通过，default 和 tablet debug 构建通过，ArkTS 有警告无错误。82 组对照页通过，接线 172/174 未变，跳过旋转与 PC 发布 Profile。

## R131 插件包详情标题与版本（2026-12-20）

- 第三方包徽标按掩码放到可换行标题末尾，横纵距 8，标题去掉两行截断，版本胶囊 19vp，包名三级色，操作区间距 16。
- 平板独立 QA 浅色语音输入包标题坐标未变，版本旧 35 物理像素，首版 34，明确高度后 37，状态标签 35，未改插件开关。dist/acceptance/20261220-r131/ 下 before.geo、first-after.geo、after.geo 为坐标证据。final-ref.json、long-ref.json 是离线 Edge 原版 CSS 在 240/360/600/960 四宽的短长标题与合成徽标对照，无越界，不代表原生窄屏和真实徽标验收。
- 插件管理 51 项自检通过，default/tablet debug 通过，ArkTS 有警告无错误，接线 172/174 未变，跳过旋转及 PC 发布 Profile。

## R132 插件详情冷启动导航（2026-12-20）

- 实际修复探针、plugins.item、plugins.detail.actions/badge/section 的 item 和 bundle 以及 plugins.bundle.config 各独立页从列表进入详情的路径。目标卡片和原版标题按钮必须唯一、可用并带 `_cardOpen` 后缀，卡片未到时不消耗点击，点击最多一次。不再用列表摘要充当正文。
- dist/acceptance/20261220-r132/navigation.json 以离线 Edge 合成 DOM 对照旧版 30b348a3 与当前实现，延迟详情能定位，未触碰开关。
- Node 10 个正例与 35 个拒绝、插件管理自检 53 项、三产品 debug、单容器与 48 项资源同步通过，核心摘要 af57640e2db937d9，47 项签名通过、7 项未检出。未装机，未执行第三方插件，未覆盖真实远端或行级 row.config 导航。接线 172/174，跳过物理旋转和 PC 发布 Profile。

## R133 组件行配置导航（2026-12-20）

- 原版插件管理器打包只在 plugin-manager-slot 模式额外标明 rowId，保留原 data-plugin-row，普通页面不写额外属性。
- plugins.row.config 及行详情探针和 actions、badge、section 按包名#行ID 分两层导航，仅唯一可用标题按钮各点一次，不按 entryId 或标题猜。修复探针正文出口。
- dist/acceptance/20261220-r133/row.json 以离线 Edge 覆盖 10 个场景，延迟样本从 6fa961a3 的缺详情变为准确返回行正文，未点击开关。Node 行级 5 个正例与 45 个拒绝、插件管理自检 53 项通过。
- 未装机，未执行真实插件，未扩展原生行入口，接线仍为 172/174。跳过物理旋转和 PC 发布 Profile。

## R134 原生组件行配置入口（2026-12-20）

- 复用现有包详情探针，只读列表收集真实可配置行，核对包、epoch、唯一行和规范目标。仅当前已启用包且有第三方时，通用组件可打开单个原版 plugins.row.config，保留 Worktree 专用入口，返回恢复详情滚动与焦点。未启用包、空或超限、未注册、含歧义时不补开。停用包仍有配置注册的情况与原版有差异。
- dist/acceptance/20261220-r134/rows.json 离线 Edge 合成 DOM 10 场景零点击，route.log 合成回放 95 项。相关专项和 default/tablet debug 通过，ArkTS 有警告无错误。未验真实插件和窄屏，未装机未保存配置，接线 172/174 未变，跳过物理旋转与 PC 发布 Profile。

## R135 停用包的配置入口与开关（2026-12-20）

- 配置入口与启用开关分开判定。当前宿主有管理权限、包已安装且文件可用、存在第三方环境、当前探针确认唯一配置行时，停用包也可查看配置。开关仍隐藏，拒绝旧开关回调。保留 Worktree 启用限制，缓存随权限变化失效。
- dist/acceptance/20261220-r135/route.log 186 项合成回放和插件管理 55 项自检通过。未操作真实设备或变更插件状态，未验证真实停用包的动态注册。172/174 未变，跳过旋转和 PC 发布 Profile。

## R136 插件详情与组件行（2026-12-20）

- 启用包装入行开关，缺entryId、无live、只读、歧义时禁用且配置入口独立，防迟到结果错行，索引替代逐行搜索。详情操作28高、卸载描边和悬停、返回悬停及组件描述样式，保留沉浸光感。包详情单轮探针复用DOM查询、同目标清空过期行、row探测plugins.row.config。
- dist/acceptance/20261220-r136/route.log 246项、rows.json 离线Edge合成DOM 9例、default/tablet debug、插件管理自检通过。QA平板覆盖安装，语音输入停用包详情与返回悬停查看（rest-crop.png、hover-crop.png），未操作开关、未实测第三方插件及卸载按钮或深色，172/174未变，跳过物理旋转和PC发布Profile。

## R137 详情样式与空探针恢复（2026-12-20）

- 调整状态标签、只读和错误提示、返回文字、组件标题计数、筛选框和行开关样式。空探针在收起后隐藏恢复可见时重新探测，不新增定时器。持续可见期间超宽限晚注册仍可能漏掉。
- default、tablet debug 构建通过，R20、R23 自检通过。QA 平板语音输入停用详情核对了标题计数和返回查看，证据在 dist/acceptance/20261220-r137/rest-crop.png。未切换插件，未实测真实插件或筛选框、深色。
- directory.browser.web 仍需真实 owner 回调，app-cast 仍缺真实帧传递，172/174 未变。跳过物理旋转和 PC 发布 Profile。

## R138 同步中的空探针（2026-12-20）

- 打包只对管理槽内官方 ClientSyncNotice 的实际 sync.syncing 行加标记。空探针回到加载中撤销 1.8 秒空态倒计时，15 秒总上限不变。保留骨架屏、inert、错误和普通页面行为。市场原生工具栏四按钮和卡片标题 hover 调整。
- dist/acceptance/20261220-r138/late.log 11 项、surface.log、edge.json 离线 9 例、compiled.log 真实编译函数和三产品 debug 通过，单容器及 48 件快照一致。未装机，未实测真实第三方、市场 hover 或超时后才注册。172/174 未变，跳过旋转及 PC 发布 Profile。

## R139 远端目录浏览（2026-12-20）

- 双栏最小宽 536.5，分隔两侧 12，底部按钮独立换行，空态显示隐藏开关。外部原版弹窗首次空帧清旧层，连续两次轮询无弹窗才关闭，撤权立即失效。default 和 tablet debug 通过。
- `dist/acceptance/20261220-r139/proof.log` 中未修改工厂的回调转接、`owner.log` 专用入口原型和 `isolate.log` 启动补丁均仅在离线桩中通过，没有打入核心。`entry.md` 与 `sideeffects.md` 说明本机系统选择器与外域原版页面边界，未发现获授权且能运行该补丁的原生入口。
- 未连真实远端或装机，未验证真实布局与忙时关闭。172/174 不变，跳过旋转和 PC 发布 Profile。

## R140 输入控件会话隔离与流式渲染（2026-12-20）

- 输入左右槽按会话匹配，测量和焦点隔离，切换时清捕获，旧事件不干扰当前回焦。输入停止和提交、侧栏图标、复制、重试样式与最后一步失败图标。流式按数组建索引。
- dist/acceptance/20261220-r140/ 的 prelive.log 和 live.log 离线1024块、320次方法调用，数组元素读取由 278912 降至首次 1024、复查 0，不代表帧率。geometry.log 与 edge.json 覆盖 3 个同页左右槽场景，retry.log 10 项，插件面自检和三产品 debug 通过。
- QA 平板覆盖安装，workspace-crop.png、more-crop.png、add-crop.png 仅检查工作区行与输入栏悬停，未发送、未测真实第三方切会话、重试或深色。172/174 不变，跳过旋转和 PC 发布 Profile。

## R141 会话附件与交付文件行（2026-12-20）

- 会话附件统一间距 8，多附件且含混合文件时使用 64 图块。折叠箭头随悬停取色。压缩运行保留图标，文字使用静态运行色，未做扫光。
- 交付文件行按会话和轮次保留标识。变更发布使用独立快照，行通过 liveTranscriptRow 取新值。触摸和鼠标复用相同矩形。
- `dist/acceptance/20261220-r141/list.log` 中万行纯前置原本就是一次 ADD，混合换 key 仍会重载。`lane.log` 中 4 矩形 128 次同值调用没有返回新数组或新矩形。
- default 和 tablet debug 通过。未装机，未验真实历史翻页、帧率以及插件空闲后撤销延迟。172/174 不变，跳过旋转和 PC 发布 Profile。

## R142 插件撤销通知与压缩动效（2026-12-20）

- node-lane 已发布的插件几何撤销时发送固定无数据标记。原生把它当作非可信提示，按当前页面、会话与可见性并结合去重限频和单飞条件重新拉取快照，保留空闲 4 秒兜底。
- 压缩运行文字增加可见时扫光，减弱动态或隐藏时取消。
- `dist/acceptance/20261220-r142/` 的 motion.log 扫光用例单独 9 项离线回放通过，另有 seat.log 页面撤销及 host.log 宿主回放，三产品 debug 与单容器验证通过。
- 未装机，未验证 ArkWeb 真机 debug 消息可达性、撤销到命中回收的真实时延和扫光逐帧效果，颜色沿用原生运行态。172/174 不变，跳过旋转和 PC 发布 Profile。

## R143 插件重排与侧栏搜索（2026-12-20）

- node-lane 跳过无关子树变动，观察 hidden/aria-hidden/inert，宿主按不可变命中表与几何序号去重，旧排队作废。
- 侧栏搜索横向内缩 4vp，列表右侧补偿 5vp，筛选会话菜单 16 圆角、30 高。
- `dist/acceptance/20261220-r143/perf.log` 离线无关子树样本布局读取 46 降到 0，非帧率，稳定快照仍测量。`composer.log` 中未修改 dsh-continue-button 及 dsh-editable-send 各 1.0.0 与真实输入适配代码、代理方法在合成会话联测共 38 项通过。
- 三产品 debug 和插件面自检通过。未装机，未测真实发送、WebView/IME、系统菜单实际行高，172/174 不变，跳过旋转和 PC 发布 Profile。

## R144 分组工具行裁剪与会话弹窗（2026-12-20）

- 过程组内层400vp滚动与外层正文视口合并裁剪，原始几何保持。Web clip-path与原生触摸、鼠标命中同步扣除上下裁剪，完全移出即收回，卸载和切会话清理。
- 归档确认中英文恢复指引、活动列表单复数、按钮和错误色，重命名输入框与关闭hover。
- dist/acceptance/20261220-r144/ 下 archive.log 73项、process.log、regions.log、seat.log离线回放通过，三产品debug和容器同步通过。
- 真机只读核对：当前正式、Beta和startupqa主包均只声明tablet，hostruntime为共享模块。本轮未装机，未在真机滚动或归档真实会话，未验证ArkWeb点位。172/174不变，跳过旋转和PC发布Profile。

## R145 分组滚动与命令清理（2026-12-20）

- 修正外层移动行先于视口回调时同一位移会叠加。复用已有遍历清命令座位，Diff行高和边距、工具步骤悬停与展开箭头调整。
- `dist/acceptance/20261220-r145/drift.log` 37项、`edge.json` 离线Edge合成DOM实际命中与clip-path恢复4例通过，`commands.log` 8组。万行样本命令清理额外cell.row读取10000降至0，原遍历仍需读命令，不代表帧率。
- default和tablet debug通过。未装机，未实测混合重排或真机滚动、第三方ArkWeb点击，172/174不变，跳过旋转和PC发布Profile。

## R146 输入框加号菜单与插件首帧（2026-12-20）

- 主菜单8个内置命令使用真实图标。标题旁显示裸命令名，英文同名去重，执行token保留。指针与键盘共享单一高亮。模型页和权限页沿用加号锚点，不跳到窗口最左侧。
- 插件几何只在文档验证后按版本推送，命中区域复核裁剪值。真机QA见 dist/acceptance/20261220-r146/ 的 plus-before-crop.png、main-final-crop.png、hover-final-crop.png、permissions-final-crop.png、models-final-crop.png。clip.log 与 start.log 离线通过，default 与 tablet debug 构建通过。
- 未更改实际权限或模型，未发送消息。未验证真实插件首帧、深色及有模型时的长列表。172/174 未变，跳过物理旋转与 PC 发布 Profile。

## R147 加号选择页与回车保护（2026-12-20）

- 加号菜单的模型选择页按供应商分组并只读展示失败原因，模型不可用时保留空态。权限页使用本地化文案并保留 auto EXP 标记。空输入、加载中和确认中的 Enter 不误发消息，同时保护长按连续回车、输入法候选、原始会话归属和权限目录校验。
- dist/acceptance/20261220-r147/ 的 choices.log 10 组、owner.log 6 组、enter.log 127 项、hold.log 154 项、fail.log 173 项均为离线合成测试通过，非真实发送。default 和 tablet debug 构建通过。
- QA 平板保留已有草稿，plus-crop.png、model-crop.png、dismiss-crop.png 记录非空输入状态下的加号菜单与模型空态位置。未实测真实权限切换、多供应商、IME 和暗色主题，未修改模型或权限，未发送消息。172/174 未变，跳过物理旋转和 PC 发布 Profile。

## R148 第三方命令与草稿回填（2026-12-21）

- 原版命令与停靠入口改成 entry:命名空间，精确区分大小写的 Host 名称优先，中文内置别名保留。图标按真实 kind，执行 token 用规范名。
- 同步授权的非文件菜单命令在自然关闭后才投影 consume，校验会话和草稿，一般选区及从加号打开的斜杠选区均不清除。
- dist/acceptance/20261220-r148/launcher.log 594 项、draft.log 254 项、native.log 离线通过，三产品 debug 和 48 件资源同步通过。
- 未实测真实插件发送、异步弹窗或真机，未将客户端贡献合并进主菜单。172/174 不变，跳过物理旋转和 PC 发布 Profile。

## R149 第三方命令分组键收尾（2026-12-21）

- `commandOptionRows` 删除未使用的 `const group` 与 `const name`，保留 `groupKey`。实际修正仅影响交错的无分组和显式空名分组，原版空搜索选择索引已对齐。
- `native-plugin-surface` 及其 `--self-test` 已通过，实例为合成回放，未进行真机操作。
- 后续风险：确认期间退出再打开可能残留确认状态，尚未修复。

## R150 原版命令菜单退出清理选项窗（2026-12-21）

- 退出原版插件命令菜单时，仅关闭本浮层打开且代次仍匹配的选项窗，避免重开残留确认。
- 当前使用随包控制器的 binding 身份，字段缺失不认领。非空搜索保持原状。
- 本记录仅记录实现，测试与真机结果未经本会话确认，待主线验证。

## R151 第三方命令筛选投影（2026-12-21）

- 插件命令投影复用随包 filterOptions 的结果与顺序。非空筛选行具有投影版本，过期行拒绝，缺失导出时保留回退。
- 新增运行时到达顺序声明。原生搜索输入仍无查询转发，当前覆盖共享原版状态里的非空查询。
- 仅记录实现，测试、构建与真机结果待主线验证。

## R152 原版命令菜单原生搜索输入（2026-12-21）

- 原版命令选择器提供搜索和筛选时显示原生输入，将已定稿查询经现有桥交 PopupSelectController.setSearch，输入上限 256 字符。
- 打开代次与会话校验沿用现有闸门，确认与提交期间停用，IME 组字期间暂不写桥也不回写旧快照。
- 仅记录实现，未进行真机操作，测试与构建结果待主线验证。

## R153 原版命令菜单搜索等待与取证边界（2026-12-21）

- 原生搜索保持 pending，直到最新搜索回执与快照一致后才允许选择旧行。查询校验脚本核对捕获的具体会话、URL、模式与顶层。
- 搜索输入聚焦期间避免无结果触发菜单自动移焦。
- 不预写测试与构建结论，未安装设备。真实模型与 IME 仍待验证。

## R154 原版模型搜索框关闭与取证边界（2026-12-21）

- 真机测试是 R153 产物的 QA 平板覆盖安装，只涉及原版模型搜索框的输入与重开清空。dist/acceptance/20261220-r154/ 下的 qa-model-crop.png、qa-typed-crop.png、qa-model-reset-crop.png 不证明 R154 的非组字物理 Escape 关闭。
- 非组字物理 Escape 已接通关闭，合成回归通过，未在真机实测。
- 中文输入法组字与多模型搜索仍缺真机证据，当前目录无可用模型。草稿保留，无执行或设置变化。

## R155 插件命令搜索框方向键（2026-12-21）

- 插件命令搜索框新增键盘方向键移动焦点，基于 `commandSearchKey` 到首条或末条已同步的可用结果。
- 空结果、旧查询待同步和组字期间维持原有输入行为，不执行指令。
- 已验证 ArkTS 检查无错误、`check-native-plugin-surface.mjs` 与 `--self-test` 退出码 0，证据在 `dist/acceptance/20261220-r155/`。未进行真机键盘验收，default 和 tablet 调试构建通过，签名产物设备类型分别是 2in1 与 tablet。

## R156 原版命令选择器搜索焦点与方向键（2026-12-21）

- 现有 ArkUI 原版插件命令选择器保留搜索焦点，方向键同步原版控制器 active；沿用已有高亮颜色，回车复用现有执行链。
- IME、查询与移动结果待同步期间拒绝执行旧结果，保留旧桥回退。
- 证据在 `dist/acceptance/20261221-r156/`。ArkTS 无错误（既有 119 警告），`check-native-plugin-surface` 主跑与自检、`core-place-atomic --self-test`、`core-openharmony-patches`、桥方法清单、单容器与资源同步均退出 0。
- default/tablet/phone 调试构建通过，签名 HAP 的 deviceTypes 分别为 2in1、tablet、phone；三个签名 HSP 内单核心一致，归档内变更桥与源码一致。
- 本机全量回放 762 项，初跑 72 项红：其中 5 项为本轮 VM/源签名锚点问题，已修复并重跑通过（4 个受快照签名影响的门禁主跑与自测均通过，详见 anchorsresults.txt）；其余包含 60 项在 1de685d0 隔离工作树重现相同退出码，以及需要物化核心才能比对的 disclosure bundle 校验和旧 lite require 未解析，另外 7 项也已在 1de685d0 基线复现，原命令 require 与 disclosure 摘要一致（原有 `@deepseek-ai/dsh-client-ui-commands` 依赖清单不变）。证据为 full-gates.json、baseline-results.txt、require-baseline.log、baseline-core-results.txt 和 baseline-core-*.log。不记为全绿。
- QA 平板未配置两条可用模型，唯一带搜索的内置选择器 `/model` 为无模型，未重复覆盖，也未验收实时高亮与滚动。
- Tab、Esc 回焦待处理。

## R157 Lite 原版命令筛选桥接（2026-12-21）

- 真实核心核对发现 settings 与 domain-models 的 lite 原桥静态 require 命令包。向原版 PopupSelectController 增加窄的只读 `dshmFilterOptions`，委托原算法。实测真实核心 settings lite 26/26 active、domain-models 27/27 active，require 未解析为 0；确认采用原版方法而非替代算法。
- `check-settings-lite-fix-r52`、`check-slot-lite-boot-r60`、`check-native-plugin-surface` 主跑与 `--self-test` 通过；补丁门禁 276/0、变异自检 254/0。修复 `check-settings-lite-r51`、`check-settings-lite-default-r52` 对 `aboutToDisappear` 锚点的误报并增加漏清理判红，两者主跑与自测均为 0。
- surface 使用已绑定的 controller，移除跨 popup 缓存；保留缺失能力或异常时的 fail-closed。既有 lite entry 集合与完整文档加载次序保持不变。
- 已重打唯一核心 SHA-256 `364492efe42320d773b2001e5b0eec6dd4c7e7a9fd0dd287a9fc6295e3ba56b8`，资源同步、三端签名 HSP 核心一致；phone/default/tablet 调试构建通过，HAP 设备类型分别为 phone/2in1/tablet。
- 已完成完整本机回放 762 项：703 通过、59 失败，与 R156 初跑 72 红逐项比较，剩余 59 项均复现且退出码不变、无新增失败；R156 有 5 个后来已修复的夹具/锚点，本轮新增解除 8 个失败（两套真实 lite 图与两个销毁期门禁的主跑/自测）。保留未做真机与调试包结果，不记为全绿。证据在 `dist/acceptance/20261221-r157/` 的 comparison-r156.json、full-gates.json 和 core-command-filter-proof.log。

## R158 原版命令选择器 Tab 行为（2026-12-21）

- 命令搜索框新增 Tab 键路径。无修饰 Tab 复用现有 Enter 路径选择当前可用高亮项；空态或查询未同步时放行；方向键状态待同步时只吃键不执行；Shift+Tab 走现有 Esc 关闭；Ctrl/Alt/Meta+Tab 与 IME 期间保持原行为。
- ArkTS 无错误，`native-plugin-surface` 主跑与自测均退出 0；没有新增真机键盘证据，关闭后的 composer 回焦仍待处理。
- 远程目录只读审计确认本机无现成 browse 授权入口，现有远端外部原版页与原生 RPC 路径仍不同，离线夹具缺真实鉴权栈；不更改授权或统计，172/174 不变。
- 构建结果已确认：default 和 tablet 调试构建通过，签名 HAP manifest 设备类型分别为 2in1、tablet，平板使用 entry 原生工作台。证据在 `dist/acceptance/20261221-r158/`。

## R159 命令菜单 Esc/Shift+Tab 关闭后回焦（2026-12-21）

- 命令菜单的 Esc 与 Shift+Tab 由键盘关闭请求进入 Workspace，按宿主、会话、当前浮层归属验证，并在下一帧复核；回调只定位打开它的 composer，不走草稿信号；过期与普通指针关闭不回焦。
- 新增真实方法 VM，`native-plugin-surface` 主跑与自检均退出 0；三份 ArkTS 检查无错误；default/tablet 调试构建通过，tablet 签名 HAP 为 entry/tablet。
- QA 平板用 HDC `-r` 先 HSP 后 HAP 覆盖，包管理清单证实 entry/tablet。物理键注入 Esc 2070 及 Shift+Tab 2047/2049；两个前态均为 `desktopNativePluginCommandSearch` focused=true、`desktopSlashComposer`=false，后态菜单消失、`desktopSlashComposer`=true。
- 未选择模型、发送消息或输入文字；处于模型空态，只证明回焦，不声称多结果、IME 实机或 172/174 扩大。
- 证据在 `dist/acceptance/20261221-r159/`：focus-search-focused.txt、focus-after-escape.txt、focus-before-shift-tab.txt、focus-after-shift-tab.txt、qa-installed-tablet.txt。本地 `.workbuddy/memory/2026-12-21.md` 同步记录，未提交。

## R160 可搜索命令选择器首次聚焦与重复快照（2026-12-21）

- 现有可搜索的原版命令选择器首次出现时自动聚焦搜索框，查询或高亮更新不会重新请求焦点，数据仍正常更新；保留同文档/会话校验，已退出挂载或用户改焦时不抢焦，无搜索或失败沿用原回退。
- 风险：搜寻时鼠标高亮目前不更新控制器 active；证据为 work-hoveraudit.log。
- ArkTS 检查无错误，default / tablet 调试构建通过，签名 HAP 的 deviceTypes 为 2in1 / tablet。
- QA 平板 HDC `-r` 先 HSP 后 HAP 覆盖安装。打开加号菜单 → 原版插件命令 → 模型空态后未点击搜索框，layout 证实 desktopNativePluginCommandSearch focused=true、composer=false；注入 Shift+Tab 后搜索消失且 composer focused=true，未发送消息或选择模型。证据：`dist/acceptance/20261221-r160/` 下 focus-auto.txt、focus-after-shift-tab.txt、qa-install.log。
- native-plugin-surface 主跑与自测均退出 0，覆盖首次聚焦、重复快照、用户移焦、旧回调失效及原有回退；模型多结果、IME 未真机验证，接线仍为 172/174。

## R161 选择器搜索悬停高亮与回执合并（2026-12-21）

- 原版选择器搜索框聚焦期间，悬停可用选项由新桥 `highlightSearch` 更新原版 active；搜索状态仅显示一个高亮，Enter/Tab 从已回读高亮选中。校验 query、会话、owner、binding、可用行及确认与提交守卫；悬停不执行，旧桥维持原行为。
- 多个悬停请求按最后一项合并，旧回执不会重复发送原项；桥复用 `opt` 解析，不分配整组投影行。
- 已重打单容器并核对实际归档、资源同步、桥方法与轻量设置/模型域两套真实 lite（26/27 包无未解析）；核心单容器、资源同步、桥表与两套真实 lite 通过。证据在 `dist/acceptance/20261221-r161/`。
- 三端 debug 构建通过，签名 HAP 类型 default=2in1、tablet=tablet、phone=phone；HSP 单核心一致，ArkTS 无错误，插件专项主跑与 `--self-test` 均为 0，桥表通过。
- 完整工作流首次实际跑 761 条，63 条红：59 条为与 R157 同退出码基线，额外 4 条为中途 fixture 语法带来的 tools-syntax/插件专项与 R159 台账行号主跑/自检。已修复并单独越过这 4 条，另外补跑被首条语法失败跳过的 `tools-syntax --self-test` 为 0，折合覆盖全部 762 条；59 项既有失败、无新增失败，不宣称全绿。
- 保留未做多结果悬停真机（测试平板无可用模型）。证据：`comparison-r157.json`、`syntaxresults.txt`、`surfaceresults.txt`、`buttonresults.txt`、`client-archive.log`。172/174 不变。

## R162 Agent 预设帮助按钮内嵌文字与令牌收尾（2026-12-21）

- Agent 预设帮助按钮把 12/18 排版放入内嵌 Text，按钮保留实测 R116 的 36/r12、6/5 间距与可访问名称、hover/focus。QA 平板 HDC -r 先 HSP 后 HAP 覆盖，打开「Agent 预设」「如何使用」帮助并用 Esc 关闭；8 个可见帮助按钮 layout 高 68px、文字高 34px 且居中，见 guide-metrics.json、guide-open.json、guide-closed.json。只检查该控件，未改预设。
- 市场 4 钮保持 r8 与显式受控 desktop_surface_hover、系统 HoverEffect.None，修正 R51/R56 过期锚点。第三方镜像表单 l4、无效错误色、可编辑焦点色契约已有，仅更新精确门禁；插件组件、市场、命令面板、归档等值令牌去掉裸值并移除死导入，design-tokens 检查 0。插件配置标题维持透明下划线源码，修正半径审计清单旧记录。
- ArkTS 6 文件无错误，default/tablet debug 构建通过，产物确认 2in1/tablet，phone 未重建。相关门禁证据在 `dist/acceptance/20261221-r162/`；不写全量或逐屏全主题通过，172/174 不变。

## R163 验证器修复与变异回归（2026-12-21）

- 修复 8 个验证器（各主跑与自检共 16 条全部退出 0）：工作区行图标语义色与受控 hover 锚点、composer 沉浸发送钮 hover 变异、控制面 compaction 错误色变异、进程分组 `Scroll(this.bodyScroller)` 400 高与 fadingEdge、命令搜索真实 IME/键盘路由；三个流式/稳定 key VM 补实际已初始化节点座位状态与不相关几何回调。r27 自测先跑正基线，26/14/13 项变异各通过。
- 未改 ArkTS、Host、core 或产品产物，未重建也未重复真机；仅证明静态/行为回归，接线 172/174 不变。证据在 `dist/acceptance/20261221-r163/` 的 shaperesults.txt、composerresults.txt、workspaceresults.txt、streamresults.txt。

## R164 验证器修复与控件实拍（2026-12-21）

- 8 个门禁主跑与自检共 16 项退出 0：settings-typography-r19、settings-dark-r21 的 36/32 居中及左右 4 内缩；plugins-pane-fanout-r25、market-slot-keepalive-r41 的零第三方/隐藏停表与可恢复守卫；settings-prewarm-r26 的真实停止 helper VM；plugin-followup-6、old-normal-button-radius-r35 的目录更新按钮 outline、sm h28/r8（受控 hover）；pixel-state-parity 的发送钮（非同名停止钮）原版沉浸色变异。仅改验证器/夹具，生产与包未变，无重建。
- 原已装平板 QA 包仅用 Ctrl+K 打开侧栏搜索、Esc 关闭，不输入或改设置；布局转储外框 69px、字段包裹 61px、上下各 4px，文本输入获得焦点。只验证该控件，不写逐屏/全主题通过；172/174 不变。证据在 `dist/acceptance/20261221-r164/` 的 visualresults.txt、slotsresults.txt、slotsfinalresults.txt、prewarmresults.txt、workspace-search-layout.json、workspace-search-closed.json。

## R165 工作区添加入口条件挂载与插件卡片按压态（2026-12-21）

- 工作区 header 的添加 Row 仅保留现有 `directoryAccessGranted||externalDirectoryAvailable` 条件为真时挂载，无能力时不再保留 28vp 行与 gap，权限、点击和搜索框保持不变。无授权分支只用条件挂载变异验证，未切换设备权限；172/174 不变。
- 插件 BundleCard 打开钮与 BasicSettingsCards 增加触屏 Down/Up/Cancel 受控 active 底色，保留 hover 优先以及 busy/开关/点击行为；未在真机测卡片按下状态。
- ArkTS 两文件检查 0 错误，default/tablet 调试构建通过，签名 HAP 设备类型为 2in1/tablet，HSP 单核心一致，phone 未重建。R19/R21、plugin-followup-6、design、button metrics 相关通过。
- 全量基线 `bf515171` 回放 762 项、22 失败；对照 R157 的 59 失败，39 项转绿，2 项为 R162 等值令牌旧锚点新报错，余 18 项为此前基线剩余。本轮单独验证 `plugin-dark-r21` 与既有 `lite-navigation-r57` 主跑/自检均为 0，未对修改后工作树重跑全量。
- 仅做必要 QA：QA 平板 HDC `-r` 先 HSP 后 HAP 覆盖，前/后截图转储 filter `[802,887][855,940]`，新包显示 `AddWorkspace enabled at [863,887][916,940]`；设备有可用目录入口，证明已授权布局不变。取证只覆盖该屏；无授权分支只用条件挂载变异验证，未切换权限，未真机测卡片按下态。证据在 `dist/acceptance/20261221-r165/` 的 comparison-r157.json、full-gates.json、header-before.json、header-after.json、header-controls.json、darkresults.txt、finalresults.txt。

## R166 工作区搜索头对齐与插件卡片按压清理（2026-12-21）

- 工作区未展开搜索头按 WebUI `WorkspaceBrowser.module.css:88-91` 非 rail 的右 padding 1、右 margin -4 语义，以 `calc` +4vp 和左对齐实现，保持展开 36/32、授权挂载、左起点和栏宽。插件卡 `onDisAppear` 只清同 id 的 `pressed`，`reportRoute` 清空非空 `pressed` 以覆盖列表仍保活切页，保留原点击与 hover。
- ArkTS 2 文件无错、default/tablet debug 通过，HAP 为 2in1/tablet，核心 HSP 一致；R19/R21、工作区行、插件 follow-up 与市场槽 keepalive 主跑/自测共 10 条退出 0。
- QA 先 HSP 后 HAP 覆盖安装，before/after 搜索/筛选/添加右移 12/12/11px，宽 53px 和垂直位置不变；展开外框 69、内 61 且输入焦点正常，Esc 退出，未改变权限或输入。
- R166 未真机验证插件卡按压清理，未做逐屏/主题全部验收，172/174 不变。证据在 `dist/acceptance/20261221-r166/` 的 toolbar-before.json、toolbar-after.json、toolbar-expanded.json、toolbar-deltas.json、workspaceresults.txt、pressedresults.txt。

## R167 右坞页签宽度与关闭钮、设置分组（2026-12-21）

- 右坞：WebUI `div.tab` 为 80–170 内容盒加 20 左右边距；原生整颗 100–190 宽度预算先扣关闭/更多独立动作靶的现有占宽，标题图标与字间 5、r8，活动页签 hover 优先。关闭钮仅在 active、hover 或页签内精确 focus-within 时显示且可命中，隐藏时不吃触屏，保留键盘与原命令行为。常规设置非策展空组隐藏，全部有字段时复用原数组。插件设置标签/帮助内距 4、与徽章/重置间距 8，行为不变。
- ArkTS 3 文件无错，default/tablet debug 通过，签名设备 2in1/tablet、HSP 核对一致；settings-chat-group、settings-pixel-scale、workspace-dock 主/自测与设计令牌/像素门禁通过，check-remaining-button-metrics-r41 主跑及 --self-test 均退出 0。
- QA 无现成适合验证可关闭多页签的布局，本轮不重装、不声称真机或逐屏通过，172/174 不变。证据在 `dist/acceptance/20261221-r167/`。备注：右坞 composer 宽度是另一个已静态发现的问题，未改。

## R168 右坞嵌入转录与输入卡宽度收束（2026-12-21）

- 右坞嵌入转录按 ChatView 左右各 24 内缩，列内容盒再减 32、上限 880；输入卡外缘左右各 8，`.root` 内框再减 16、上限 912。dock 限制由实际卡宽扣现有 inset 得到，主会话保留 748/688 回退；宽度 axis 与拖拽不变，仅复用已有量宽状态。计算基于原生可用宽度，不模拟 WebUI 浏览器滚动条预留，不声称逐屏像素等价。
- 夹具 600→转录 520/卡 568/dock 552，1400→880/912/896；覆盖未测/极窄与主链路。
- ArkTS 无错误；default/tablet 调试通过，HAP 设备类型为 2in1/tablet，HSP 核心一致。native-skin-lifecycle 主跑自测、design-tokens、workspace-dock、按钮度量主跑自测与流式/稳定 key 相关通过。
- 证据在 `dist/acceptance/20261221-r168/` 的 widthfinalresults.txt、ledgerresults.txt、prereqresults.txt。QA 只有一个已选的已有会话，未新建会话、未重装、未实测右坞宽度，172/174 不变。

## R169 右坞隐藏关闭钮、嵌入头部与设置悬停（2026-12-21）

- 右坞隐藏关闭钮时，等宽透明区域仅选中当前页签，不触发关闭；外层 Row 持有 hover（避免隐藏层显隐抖动），会话切换清旧 dock 焦点/hover，原关闭权限与普通键盘路径保持。Embedded 仅 Chat 视图去掉重复视图页签与无回调收展钮；空白头部 40，保留主区域动作；主会话与 R168 宽度不变。插件设置 reset 用受控启用悬停字色，无系统灰底，禁用保留 secondary，无写入逻辑变化。
- ArkTS 3 文件无错，default/tablet debug 通过，签名 HAP 为 2in1/tablet，phone 未重建；composer-hover、plugin-focus-batch-r24、native-skin-lifecycle、按钮台账等通过，workspace-dock 主跑与 --self-test 均退出 0，证据 dockfinalresults.txt。
- QA 仅探查并尝试正常空白新会话，仍无第二条可用会话；未调试导入、未发消息、未改设置、未重复安装，本轮无新右坞真机证据。日志 `dist/acceptance/20261221-r169/`，172/174 不变。

## R170 原版 input-overlay 重测合并与附件上下键放行（2026-12-21）

- 随核心原版 input-overlay 适配器将 MutationObserver/resize 的被动重测合并到同一 rAF；首次与主动 snapshot 照常，卸载取消且晚到不执行，缺 rAF 回同步，保持原 Portal 相关性与左右槽。附件存在时 native `recallComposerPrompt` 提前放行上下键，无正文/引用/附件/会话变更，未改 Input History 插件。
- 真实原包 `dsh-continue-button` / `dsh-editable-send` 与生成 shim/ArkTS 代理离线重放 38/38，未真实发送。overlay 自测、composer-attachments、native-plugin-surface、按钮台账及核心/lite 相关门禁通过；单容器资源同步及实际归档一致；三端调试构建、HAP 类型 phone/2in1/tablet、HSP 同核心已确认，ArkTS 无错。
- 全量初跑 762 项、32 失败；对照 R165 的 22 基线失败，4 项已在初跑转绿，14 项为前几轮遗留的新门禁问题。R170 补 DockTab 外 Row 显式 `HoverEffect.None`，并同步 native-surface、workspace tokens、plugin-surface、focus-ring、plugins-pane 与 remaining performance 锚点；14 项主跑与自检重跑均退出 0，折合覆盖全部 762 项，余 18 项为与 R165 同退出码的既有失败，不称全绿。按生产补行后 default/tablet debug 再次通过，phone 已基于同一核心通过；未装机、未真实发送、未测帧率/IME/真实 WebView 或右坞第三方提交，172/174 不变。证据在 `dist/acceptance/20261221-r170/` 相关的 comparison-r165.json、surfacesfinalresults.txt、relatedresults.txt、focusfinalresults.txt、original-plugins.log、overlay-archive.log、restoredresults.txt。

## R171 右坞独立输入绑定与插件槽位门（2026-12-21）

- 右坞仅在会话合法可见且确切绑定时接入现有 INPUT_OVERLAY（左右槽）与有贡献时才出现的 COMPOSER_SEATS；隐藏时收回页面、框与令牌，并继续校验宿主与会话，仍禁用嵌入 hero、头/正文工具及既有 InputTrigger。
- 右槽独立文本走自己的绑定 `conversation.send(同 id, 原文, [], ... false)`，复用现有 endpoint/审批与原子 busy admission；迟到回执重验 generation/action/binding/目标/可见/许可/stop/附件与引用，不调用主区、不清草稿、不附带附件。
- 现有真实方法 VM 覆盖可见同目标、撤许可/隐藏/旧页签/自有 busy 与互斥；native-plugin-surface 主跑与自测 0，workspace-dock 主跑与自测 0，native-skin、R41、hover-policy、design-tokens 相关通过。未修改的两个原版输入插件回放仍 38/38（既有路径，不能当成右坞真机）。
- ArkTS 3 文件无错误，default/tablet 调试构建通过，签名 manifest 2in1/tablet，复用同一 HSP 核心；phone 未重建。QA 没有第二条可用于右坞的会话，未装机、未实际发送或测右坞插件真机；172/174 仅沿既有静态计数，不宣称逐屏。
- 证据在 `dist/acceptance/20261221-r171/` 的 surfaceresults.txt、dockresults.txt、targetresults.txt、original-plugin-regression.log。

## R172 合成会话导入与冷启侧栏复核（2026-12-21）

- 真机实测：HEAD 源码 `bf80976c`（R171）签名 DEBUG 平板 QA 包 `com.dshm.dshmstartupqa`，先 HSP 后 HAP `hdc install -r` 通过。证据本机 `dist/acceptance/20261221-r172/` 的 qa-install.log 与浅层 device-summary.json。
- 用官方生成器新建 `_no-cwd` 合成样本（1 turn、1 step、6 events、475 B），官方格式目录恢复自检通过。经合法回环路径的 DEBUG 导入器写入，hilog 确认整份 475 B 写入；未改动其他包、会话或草稿，未连接 provider、未发送消息。
- 随后冷启侧栏仍只有 1 个已有会话，没有该合成 id 的行。仅记录当前负读数，不推断列不出的原因；`docs/HANDOFF.md:514` 为先前负证据，不作本轮原因断言。
- 已清理自己的 rport，随后 `fport ls` 为空且本地服务已停，临时布局已删。右坞几何与插件真机未验证；无代码改动、无新增槽位清点，物理旋转与 PC 发布 Profile 跳过。

## R173 右坞分栏与页签焦点（2026-12-21）

- 上游会话列表只收录有工作目录的冷会话。R172 的无目录样本未显示。R173 用 QA 沙箱的工作目录生成 509 B 合成会话，DEBUG 导入后冷启，展开「未分组」即可打开。
- 修复 `RightDock` 内层容器的布局方向。两栏共用水平空间，竖直分隔条保留水平拖动。页签左右键循环、Home/End 跳到两端，只移动焦点，按键激活仍由页签按钮处理。
- 平板修复前只显示占满右坞宽度的引导页签和分隔条。修复后两栏各 506 px，分隔条 14 px，主区和右坞编辑器分别宽 436 px 和 446 px。关闭 QA 页签后恢复单栏，原会话仍选中。未编辑草稿或发送消息，已撤回环映射。
- ArkTS 检查 1 个文件零错误，右坞门禁及自检、表面令牌门禁、双壳门禁和产物矩阵通过，`default` 与 `tablet` 调试构建通过。`phone` 沿用同核心产物。真机只复验了分栏、编辑器和关闭路径。键盘、第三方插件、物理旋转和 PC 发布 Profile 未做真机验证。
- 本机证据在 `dist/acceptance/20261221-r173/` 的 `dock-fixed.json`、`input-proof.json`、`restored.json`、`qa-install.log`、`dock-self.log` 与 `device-matrix.json`。

## R174 右坞关闭回焦与插件页签菜单门禁（2026-12-21）

- 平板实测通过 Shift+Tab 聚焦合成会话 pane 1 页签，Ctrl+W 关闭后折回单栏；首次尝试未回焦，改为提交后从 `@State` 读布局再捕获，复验 pane 0 活动引导页签 focused=true（仅原生页签按钮焦点，原会话/草稿未操作、零发送）。证据：`dist/acceptance/20261221-r174/focus-before-retest.json`、`focus-after-retest.json`。
- 原版插件页签菜单 gate 覆盖会话/折叠/非 dock/迟到页签/无有效 pane，主跑与自测通过，未做第三方真机。
- ArkTS 与原生右坞门禁、两端调试构建通过，QA tablet 覆盖安装。

## R175 标准 HTML 命名单选组 ArkUI Radio（2026-12-21）

- 兼容镜像新增标准 HTML 命名单选组 ArkUI Radio：同 form 同名成组，同组权威 checked 且互斥，不完整或 custom ARIA 保留原版。仅 change(true) 重验目标组；禁用 fieldset、已移除或状态被 DOM 拒绝时拒绝提交，ArkUI 拒绝交还原版避免假选中。
- 真实 Edge Chromium 两同名表单隔离通过，input/change/click 各 1；隐藏、禁用、过期与 ARIA 回退通过。R51/R54/R57 相关定向门禁、ArkTS 5 文件零错误、单核心重打与校验通过。
- phone、tablet、2in1 调试构建通过，三份 HSP 所带核心校验和一致。tablet QA 覆盖安装并冷启，原生工作台与现有会话正常。未测试真机单选、物理旋转及 PC 发布 Profile。证据在 dist/acceptance/20261221-r175 的 browser-radio.log、r57-final-self.log 和 tablet-smoke.json。
- 全量回放 762 项，初始 20 项失败。修正此前未跟随右坞改动的 R25 两处门禁，主跑与自检复验通过。余 18 项与 R170 基线退出码一致。证据见 compare-r170-final.json。

## R176 文件预览隐显退订与代码预览着色去重（2026-12-21）

- 版本已知的文件预览隐藏退订，重显等 watcher ready 后与 Host 版本对照，相同不读文件、不重建组件；旧 Host 无版本时保留 watcher，过期 host/session/path/revision 不生效，重显与临近 change 仅读一次。
- 代码预览对已完成着色的相同文件隐显跳过重复测量与着色；语言、间距、复制 hover 对照 `source/SourceBody.module.css`，源内查找未实现。
- 6 个 watcher VM、代码刷新 VM、ArkTS 2 文件无错误，两个预览专项门禁/自测、default 与 tablet 调试构建、产物校验通过。
- 无真机截图、未安装，按要求跳过旋转和 PC 发布 Profile；证据为 `dist/acceptance/20261221-r176/` 下 watch-runtime.log、code-refresh.log。

## R177 代码预览原生查找与焦点回退（2026-12-21）

- 右坞代码预览新增原生文件内查找：仅查当前已加载源，支持整词/大小写、上下匹配、逐字符高亮与计数。焦点修正：`PreviewWithNavigator` 使用 `tabStop(false)` 保持遮盖禁用与读屏隔离；Enter 走 pre-IME/safe submit，Escape 回到触发器。
- tablet QA 用随核心打包的只读 `package.json` 验证：查找输入自动获焦；输入 `dsh` 命中 1/7，Enter 到 2/7，Shift+Enter 回 1/7；Esc 关闭并回焦；Ctrl+F 重新打开后保留原查询，鼠标上下匹配通过。验收后已切回原工作区会话并收起合成分组。
- ArkTS 3 文件零错误；文件预览与两个焦点门禁主跑/自检、hover、tablet/default Debug 通过，phone 同既有核心。无发送，不旋转，不做 PC Profile。
- 正则与多处同时选中仍未实现，未做全屏像素对比。证据：`dist/acceptance/20261221-r177/` 的 `qa-find-proof.json`、`qa-pointer-find.json`。

## R178 代码预览正则查找与 Worker 隔离（2026-12-21）

- 正则查找只处理已加载源码，支持跨行、逐行锚点、零宽与整词。线程启动与计算分别限时，切换文件、关闭查找或晚到的回执不会更新当前预览。
- ArkTS 4 文件零错误，Worker 生命周期回归 5 组通过，预览门禁及 32 个变异通过。tablet 与 2in1 调试构建、设备类型和 HSP 核心产物校验通过。
- 平板 QA 用包内只读文件输入 `0`，正则模式显示 `1 / 3`。窄右坞选项支持换行，正则钮实测宽度从 16 px 恢复到 127 px。语法错误、取消和超时采用离线夹具验证。
- 选中所有命中项及其多选区复制仍待补齐。未发送消息，按要求跳过物理旋转和 PC 发布 Profile。本机证据见 `dist/acceptance/20261221-r178/` 的 `qa-regex-proof.json`、`qa-wrap-proof.json`、`regex-worker-proof.log` 与 `qa-restored.json`。

## R179 代码预览全选命中与手动复制（2026-12-21）

- 文件内查找可以选中已加载源码中的所有非零宽命中，最多 100000 处。Worker 返回原文顺序的范围和以换行分隔的片段。只有在源码区域或全选按钮上显式按 Ctrl/Meta+C 才复制这些片段。查找框继续处理自己的复制动作。
- 平板 QA 在随包只读文件中验证了 3 处命中全选、全选按钮获焦、Esc 清除选区并回到查找按钮。已切回原工作区会话并折起测试分组。未编辑草稿、发送消息或写入真机剪贴板。
- 本机夹具通过真实界面方法和模拟剪贴板，验证仅在明确请求时复制一次、查询输入不被接管，以及关闭或切换文件后忽略旧结果。共享二进制回包的跨行与 Unicode 往返、截断包拒绝同样通过。
- ArkTS 5 文件零错误，文件预览门禁与 33 个变异通过，tablet 和 2in1 调试构建及产物校验通过。按要求跳过旋转和 PC 发布 Profile。证据在 dist/acceptance/20261221-r179/ 下的 qa-selection-proof.json、selection-owner-and-wire.log 与 qa-restored.json。

## R180 插件镜像单选盘点与设置域写回（2026-12-21）

- 原生镜像盘点相关命名表单控件，保留表单归属、根外成员、可见性和动作复验。真实 Chromium 夹具外围有 2200 个装饰节点时，旧版回退，新版正常承载两组共四个单选项。
- 100 次相同的设置域报告只产生首轮四次写入。其他窗口改写共享状态后，当前权威报告仍可补回。原版计算出的禁用透明度可传到原生，禁用操作仍会被拒绝。Hooks 中性下拉框悬停时保留底色，普通下拉框仍使用悬停底色。
- ArkTS 四个文件零错误，phone、tablet、2in1 调试构建和三份 HSP 的核心校验通过。平板 QA 覆盖安装后启动原生工作台，打开 Hooks 设置入口并返回。未编辑插件设置或发送消息。单选细节和按钮状态用真实浏览器与定向回放验证。
- 全量回放 762 项，初始失败 21 项。补齐文件预览按钮度量台账并修复悬停自检标签后，三个项目定向复验通过。其余 18 项与 R175 基线退出码一致。目录浏览和 App Cast 的原生接线仍有缺口。
- 证据见 dist/acceptance/20261221-r180/ 下的 browser-settings-state.log、domain-writes.log、ghost-color.log、qa-settings-smoke.json 与 compare-r175.json。

## R181 兼容镜像可见标签与读屏名称分离（2026-12-21）

- 镜像协议 v1 增加可选读屏名称。按钮、链接和有明确关联标签的字段使用可见文字绘制。显式隐藏引用可继续命名控件，视觉文字排除隐藏后缀。纯图标按钮仍用原有文字兜底。
- 用 Chromium 对照原版 DOM 的可见文字和可访问名称。隐藏后缀显隐及只改读屏名称都能通过 MutationObserver 更新，名称更新时可见标签保持原样。Switch 与 Slider 接入统一键盘焦点框。
- ArkTS 三文件零错误，三端调试构建通过，运行时核心摘要一致。tablet QA 覆盖安装并打开 Hooks 设置后返回，未编辑插件设置或发送。未开启真机读屏或做全屏像素对比。按要求跳过物理旋转及 PC 发布 Profile。
- 全量回放 762 项，18 项失败均与 R180 基线退出码一致。证据见 dist/acceptance/20261221-r181/ 下的 labels-observer.log、r57-label-self.log、qa-settings-smoke.json 和 compare-r180.json。

## R182 插件镜像标准图标按钮（2026-12-21）

- 仅在原生镜像为关闭、添加、搜索三种 16×16 标准按钮复用仓内 SVG。WebUI 读屏名称保留在按钮上；未知图标、混合文字、尺寸不符及主题替换均沿用文字回退。协议 v1 只传白名单值，图标更新沿用原按钮槽位。
- Chromium 用原版 SVG 定义验证绘制尺寸和自动更新。主题替换、图标隐藏及引用改变通过既有合并调度补丁更新。普通 DOM 节点的样式和 class 属性变化不会因此发起镜像重扫。
- ArkTS 三文件零错误；phone、tablet、2in1 调试构建和产物检查通过，三份 HSP 的核心摘要一致。
- tablet QA 覆盖安装后打开 Hooks 设置并返回会话，未编辑设置或发送消息。图标专项用 Chromium 和 ArkUI 渲染回放验收，未在真机逐项验图。按要求跳过物理旋转和 PC 发布 Profile。
- 全量回放 762 项。适配观察器静态判据后，R51/R57 四条定向复验通过，其余 18 项失败与 R181 基线退出码一致。
- 证据见 dist/acceptance/20261221-r182/ 下的 icons-browser.log、r54-final-self.log、compiler-icon-observation.log、device-matrix.json、qa-settings-smoke.json 和 compare-r181.json。

## R183 插件输入描边与文件预览单行宽度（2026-12-21）

- 原生插件通用设置输入框按 WebUI 的无效、聚焦、普通顺序选择描边，禁用时使用低强调文字。焦点按命名空间和字段跟踪，前一字段迟到失焦不会清除当前字段描边。
- 文件预览关闭换行时每条源码保持单行，并用当前字体度量宽度。默认等宽字体的纯 ASCII 行合并成一次实测，完整行续读复用前页最大宽，源码中的 Tab 和复制偏移原样保留。
- Edge 复现旧版按字符数选宽度导致的 10 组低估。文件预览专项门禁覆盖宽字符、增量尾部、原始 Tab 和单行设置；设置回放覆盖 Chromium 样式和 ArkTS 状态切换，共 27 项通过。
- ArkTS 两文件零错误，tablet 与 2in1 调试构建和产物检查通过。证据见 dist/acceptance/20261221-r183/ 下的 preview-width-oracle.log、preview-typography-self.log、settings-field-state.log 和 device-matrix.json。
- tablet QA 覆盖安装后打开原生设置并返回会话。当前设置导航未匹配到子智能体入口，字段焦点及预览滚动以本机回放验收。未修改真机设置，按要求跳过物理旋转和 PC 发布 Profile。证据见 qa-settings-smoke.json。

## R184 文件预览跟随全局代码字号（2026-12-21）

- 源码正文及行号使用主题代码字号，行高为字号加 8，与随包 CodeMirror 字体令牌一致。变更时重新度量行号和正文，不重置着色、查找及选区；隐藏预览延后度量。
- Edge 加载原版样式，字号 10、11、16 px 的计算行高分别为 18、19、24 px。平板用随包只读 package.json 测出正文及行号行高均为 36 设备像素，与默认 19 vp 对齐。验收后已返回原工作区，未改设置或草稿。
- ArkTS 两文件零错误，文件预览主门禁和 33 个变异、R41 按钮台账、tablet 和 2in1 调试构建及产物校验通过。证据见 dist/acceptance/20261221-r184/ 下的 qa-browser-typography.log、qa-font-metric.json 和 preview-self.log。
- 未验收字体回退逐像素一致性、远程插件原包完整渲染、物理旋转及 PC 发布 Profile。

## R185 原版远程插件配置回放与文件预览行号间距（2026-12-21）

- 用随包 React 19.3.1 与逐字节未修改的 ds-harness-remote 0.6.11 离线执行注册和渲染。两个配置槽都注册成功。展开合成共享模型的原版折叠区后，出现一颗带原始 16×16 内联图标的删除按钮。只读 mock 接收四次读取，零写入；事件流请求在页面内拦截，未建立外部连接。
- 将真实 React DOM 交给独立镜像适配器，合拢和展开时都得到 `complex-disclosure`，因为多个折叠标题中还有独立链接、开关或输入框。现有原版 WebView 路径可完整呈现这些控件；未把离线 DOM 回放计为 ArkUI 原生接管或真机插件兼容。证据见 dist/acceptance/20261221-r185/ 下的 remote-register.log、remote-collapsed.json 和 remote-original.json。
- 文件预览行号到正文之间的距离由 12 调整为 16 vp，对齐随包 CodeMirror 排版。两侧内距各 16 vp，横向布局已缓存的 48 vp 外框余量对应三段之和。
- ArkTS 单文件零错误，文件预览门禁与 33 个变异、tablet 和 2in1 调试构建及产物检查通过。已确认平板包编译结果是 16 vp。真机覆盖安装后只读包内样本未稳定恢复，未取得间距实测。已返回原会话并折起测试分组，未改设置、草稿或发送消息。

## R186 可分离控件的折叠标题（2026-12-21）

- 原生兼容树可将受支持的折叠标题和其中具名的链接、开关和输入框投影为同级节点，动作仍绑定各自的原始 DOM 目标。正文随原版折叠状态出现或移除。隐藏、未知控件和新窗口链接保留原版回退；链接在动作派发前重新校验目标和下载属性。
- 真 Chromium 验证了子控件点击和输入不会误开合，点击标题可展开。原版 ds-harness-remote 0.6.11 共享模型分区从 `complex-disclosure` 变为 ready，其中 9 个节点通过真实 ArkTS 协调器；同一离线回放的完整配置页仍因复杂标题保留原版回退。数字输入沿用兼容文本字段，记录未覆盖真机数字键盘与分区像素。
- 证据见 dist/acceptance/20261221-r186/ 下的 remote-baseline.json、remote-original.json、qa-remote-protocol.log 与 disclosure-browser.log。
- 单核心归档和资源同步校验通过，phone、tablet、2in1 调试构建及包结构检查通过。平板 QA 覆盖安装后打开 Hooks 并回到原会话，未编辑设置。复合折叠交互采用离线回放验收，按要求跳过物理旋转及 PC 发布 Profile。
- 全量回放 762 项。补齐 R183 无效输入描边的语义色判据后，相关主门禁和自检定向复验通过，其余 18 项失败与 R181 基线退出码一致。

## R187 折叠标题图标与读屏状态（2026-12-21）

- 原生镜像增加可选展开状态，沿用旧版标签前缀作为视觉回退。ArkUI 用独立的本地化状态描述播报展开或折叠，读屏名称只保留标题。展开和关闭仍由原 DOM 处理。
- 只有匹配原包末尾装饰 SVG 的形状、尺寸和属性时，原生按钮才显示随包 20 vp 图标。打开旋转 180°，悬停提升图标墨色。图标资源保留 DSH Remote 的 MIT 署名。
- 随包 React 的隔离回放测得原包两态均为 20×20 px，展开旋转 180°。同一原包共享模型分区的开合树均通过 ArkTS 协调器；完整配置页仍保留原版回退。证据见 dist/acceptance/20261221-r187/ 下的 remote-original.json 和 qa-remote-protocol.log。
- ArkTS 两文件零错误，三端 Debug 构建及包结构检查通过，tablet HAP 含一份受控 SVG。平板覆盖安装后打开 Hooks 并回到原会话，未改设置或草稿。图标墨色和读屏属性采用离线渲染回放验收，未开启真机读屏。按要求跳过物理旋转和 PC 发布 Profile。
- 全量回放 762 项，18 项失败与 R181 基线退出码一致。证据见 compare-r181.json。

## R188 插件整数输入键盘（2026-12-21）

- 原生镜像对具有非负整数下限、步长为 1 且草稿只含数字的原版 number 输入启用数字键盘。空草稿同样适用，声明的上限须为有效整数。字段值通过 v1 传字符串，沿用原本的 input、blur 和表单校验。随原版节点属性变更，兼容树可撤销提示。
- 原包共享模型最大并发数（1–32）在隔离 Chromium 回放中通过 ArkTS 协调器接收整数键盘提示与字符串值。小数、负数范围、无明确下限及密码字段维持现有类型。复杂标题中的新窗口链接继续沿用原版配置页处理。
- 证据见 dist/acceptance/20261221-r188/ 下的 remote-original.json、qa-remote-protocol.log 和 qa-integer-browser.log。
- 三端调试构建和包结构检查通过。平板包的编译产物确认整数提示绑定为 InputType.Number。平板覆盖安装后打开 Hooks 并返回原会话，未编辑设置。实际软键盘界面采用编译产物和离线回放验收，未在真机改动插件字段。按要求跳过物理旋转和 PC 发布 Profile。
- ArkTS 三文件零错误；全量回放 762 项，18 项失败与 R181 基线退出码一致，见 compare-r181.json。

## R189 插件文本输入的定长宽度（2026-12-21）

- 原生镜像从输入自身的 CSS Typed OM 读取可用像素宽度。对定长最小和最大宽度进行约束，并把 content-box 换算成外框宽度。自动、百分比、弹性拉伸及越界值沿用既有布局。原生文本输入按此宽度限制上限，最小宽度为 0，容器变窄时可收缩。
- 逐字节未改的 ds-harness-remote 共享模型分区中，并发输入的原始外框 52 px 与 ArkTS 协调器接收的 52 vp 对应。合成 Chromium 夹具验证固定、百分比、内容盒、尺寸边界、禁用和动态撤销宽度，草稿与整数键盘提示保持。完整原版配置页保留 WebView 回退。
- 证据见 dist/acceptance/20261221-r189/ 下的 remote-width-baseline.json、remote-original.json、qa-remote-protocol.log 和 qa-field-width.log。
- ArkTS 三文件零错误。三端调试构建、包内单核心校验和一致。平板覆盖安装后打开 Hooks 并恢复原会话，未改设置。紧凑输入框以原包和 ArkTS 离线回放验收，真机仅做设置冒烟。按要求跳过物理旋转和 PC 发布 Profile。
- 全量回放 762 项，18 项失败与 R181 基线退出码一致。证据见 compare-r181.json。

## R190 插件工具栏按钮的悬停色（2026-12-21）

- 兼容层识别随包 Button 的 toolbar 变体及其默认配色。原生镜像使用同一色相的常态和悬停填充，透明度分别为 50% 与 60%；禁用时保持常态填充。普通按钮或带自定义悬停变量的按钮沿用既有语义，沉浸材质与动作路由保留。
- 离线 Chromium 使用随包的 Button 函数、真实 React 和官方样式渲染对照，确认工具栏变体进入对应 tone，普通 ghost 与自定义工具栏按钮维持原分支。证据见 dist/acceptance/20261221-r190/ 下的 qa-toolbar-stock.log、r51-self.log 与 r54.log。
- 发布样式会把两档半透明色压缩为 `#54555780` 和 `#54555799`。识别器接收这两个精确表示，经未修改的编译版 Button 与主题样式复验仍得到 toolbar tone。证据见 qa-toolbar-compiled.log。
- ArkTS 两文件零错误，三端调试构建和包结构检查通过。平板覆盖安装后打开 Hooks 并回到原会话，未编辑设置。工具栏色阶以浅色和深色离线回放验收，真机仅做设置冒烟。按要求跳过物理旋转和 PC 发布 Profile。
- 两项工具栏颜色已登记到原生表面令牌门禁，78 条自检全部通过。最终版全量回放 762 项，18 项失败与 R181 基线退出码一致，见 compare-r181.json。

## R191 文件、页签和选择菜单外框（2026-12-21）

- 文件右键、右坞页签右键和更多按钮、权限、模型与预设菜单的原生外框使用 16 vp。对应 WebUI 调用都使用默认 MenuSurface，原版 compact 场景使用 12 px。共用原生菜单默认圆角仍为 12 vp，各入口按原版语义显式选择尺寸。
- Chromium 使用随包 CSS 测得普通上下文、模型和输入菜单都是 16 px，compact 为 12 px。原生侧保留锚点、缓存、焦点和沉浸材质，专项回归覆盖文件菜单、右坞、预设和输入栏。证据见 dist/acceptance/20261221-r191/ 下的 qa-menu-stock.log 与各 self-test 日志。
- ArkTS 六文件零错误，tablet 和 2in1 调试构建、包结构校验通过，沿用已校验的单核心。平板覆盖安装后用全屏布局验证权限菜单展开并关闭，未选择权限项。文件和页签圆角通过源码回放及编译产物确认，未逐项真机测量。按要求跳过物理旋转和 PC 发布 Profile。

## R192 插件添加菜单外框和按下态（2026-12-21）

- 添加方式弹层显式使用 16 vp 外框，沿用沉浸材质。菜单行关闭系统按下材质，保留既有悬停和焦点填充、菜单焦点恢复与插件槽。
- Chromium 以随包 PluginManagerPage、MenuSurface 和 Menu 样式测得外框宽 320 px、圆角 16 px，行高 72 px、圆角 12 px。指针按住时与悬停使用同一底色，禁用行不亮。原版在 280 px 窗口收至 232 px，窄窗菜单宽度仍需单独对齐。证据见 dist/acceptance/20261221-r192/ 下的 qa-plugin-add-stock.log。
- ArkTS 单文件零错误，tablet 与 2in1 调试构建、原核心摘要和专项门禁通过。平板已验证添加菜单的两行可见及展开、关闭、回到原会话，未触发安装或创建。圆角及按下态以原版 Chromium 和 ArkTS 编译产物对照，真机未逐像素量测。证据见 qa-plugin-add.json 和 qa-add-compiled.log。

## R193 添加插件菜单随窗口收缩（2026-12-21）

- 插件管理页把已测量的工作台根宽度传给添加菜单。弹层宽度为窗口宽减 48 vp 后取最多 320 vp，保留小数尺寸；未完成测量时使用 320 vp。当前开合状态、贡献槽和行样式沿用既有逻辑。
- Chromium 原版样式与真实 ArkTS 宽度函数在 256、280、320、367、368 和 768 六档逐一一致。证据见 dist/acceptance/20261221-r193/ 下的 qa-add-viewport.log。窄窗对照是离线验收。
- ArkTS 三文件零错误，tablet 和 2in1 调试构建及专项门禁通过，沿用已校验的单核心。平板覆盖安装后打开与关闭添加菜单并回到原会话，未执行安装或创建。属性链和宽度计算见 viewport-compiled.log，真机烟测见 qa-plugin-add.json。按要求跳过物理旋转及 PC 发布 Profile。

## R194 添加插件菜单中的 Creator 去重（2026-12-21）

- 打包时为 renderer 的 `plugins.add.actions` 列表中 `create-plugin` 条目补齐只读 id。原生已有 Creator 行时，嵌入的投影只略过原版 `agent-preset` 模块中同时匹配此 id 的直接贡献。其它模块的同名条目、同模块的其它条目及旧版无标记条目继续显示。过滤后为空的出口会按空槽处理。
- 保留的原生 Creator 在 `cordis` 预设带 `broken` 状态时禁用，沿用原版可用性判定。Chromium 使用随包 renderer 生成真实 wrapper，验证了标记范围；兼容门禁覆盖不同 owner、同 owner 其它 id、深层包装、旧出口和空槽。证据见 dist/acceptance/20261221-r194/ 下的 qa-slot-wrapper.log 和 qa-creator-filter.log。
- 核心补丁自检 257 项通过。三端调试构建及单核心产物检查通过。平板覆盖安装后打开、关闭添加菜单并恢复原会话，未执行安装或创建。去重与异常预设采用离线回放和门禁验证，真机仅做菜单开合。按要求跳过物理旋转和 PC 发布 Profile。
- 全量回放 762 项。同步预设菜单的度量台账行号后，两条专项复验通过，其余 18 项失败与 R181 基线退出码一致。

## R196 添加菜单的第三方关闭请求与限高滚动（2026-12-21）

- P0.1：`plugins.add.actions` 嵌入面只在见过带 menuitem 的菜单后、菜单 DOM 真正消失时锁存一次 `closeRequested`；首帧、空槽、失败、重绘保持关闭请求为 false，旧挂载与重复轮询不重复上报。原生表面解析快照并经槽位 epoch 门控回调添加菜单，关闭弹层后延迟把焦点还给 `desktopPluginAddMore`；每轮挂载只消费一次，重新打开后新请求可再次生效。
- P0.2：工作台根把实测 `workbenchHeight` 传入插件管理页和添加菜单；弹层上限按原版 24vp 视口内扣，贡献列表进入独立 `Scroll`（上限为弹层限高减去两条固定原生行与 8vp 内边距），宽度公式、16vp 外框、圆角与沉浸材质保持不变。固定行不随贡献滚动移出，Esc 外层关闭逻辑保留。
- 离线回放使用真实 `client.js` + 假 DOM，覆盖首帧、空槽、触发失败、重绘保持打开、见过菜单后消失关闭一次、重复轮询幂等与重开再次关闭，共 10/10；`check-plugin-add-menu-r196.mjs --self-test` 4 条变异体全部判红。`check-plugin-slot-gating-r23.mjs --self-test` 的 optional 变异体模式随新缩进更新后 11 条全部判红。
- 核心重打并核验单容器摘要 `c4aa8a0ec30e022f8dd511efe25dadaed29e300c4a99019e9b9527b11662364b`，补丁自检 257 项通过。ArkTS 5 个改动文件零错误；tablet、default、phone 三端调试构建均成功。
- 平板覆盖安装（先 HSP 后 HAP）冷启后打开插件页与添加菜单，两行原生项可见；点击空白关闭后插件页保持并可再次打开；安装对话框可打开。真机用合成探针（`dist/acceptance/20261221-r196/probe-plugin`，未入库）尝试经本地目录安装以触发贡献项关闭与长列表滚动，但设备沙箱与共享文档路径对 Host 不可读/非有效包，未安装任何插件、未修改既有插件。贡献项 `onDismiss` 收起外层并回焦、长贡献列表触摸/鼠标滚动、末项可达与焦点跟随即真机未验证项。`devecocli press_key Escape` 走系统返回退出插件页，未作为弹层 Esc 判据。按要求跳过物理旋转和 PC 发布 Profile。
- 全量回放 762 项：20 项失败与 R194 基线退出码一致；回放期间唯一新增的 `check-plugin-slot-gating-r23.mjs --self-test` 已按上述修正并单独复跑通过。证据见 dist/acceptance/20261221-r196/ 下的 qa-plugin-add.json、compare-r194.json、gating23-selftest.log 与各构建/门禁日志。

## R197 右坞独立插件提交隔离与畸形暂存拒发（2026-12-21）

- 维持 R171 的纯文本独立提交契约：右坞插件独立提交继续走右槽自己的绑定与一次性令牌，迟到回执重验同一组判据；不调用主栏发送钩子、不清草稿、不触碰主栏草稿或附件暂存。
- 新增暂存附件回执/名称与引用偏移的畸形判拒，初检与迟到回执复用同一判据；附件/引用并入插件独立提交仍属跨模块协议项，需要扩展 `submitInputRightAction` 载荷、对齐主栏与原版语义后再放开，本轮未硬改。
- 新门禁 `tools/check-dock-plugin-submit.mjs` 以隔离回放覆盖主栏/右坞草稿、动作与回执隔离，以及隐藏、不兼容、旧目标、缺绑定、许可禁止、忙碌/停止、附件/引用、畸形与超限等不受理分支；`--self-test` 5 个静态与 1 个回放变异体全部判红。既有 `check-native-plugin-surface --self-test`、`check-workspace-dock --self-test` 与门禁清单一致性通过。
- ArkTS 单文件零错误；tablet、default、phone 三端调试构建成功。平板覆盖安装冷启后打开插件页与添加菜单、点空白关闭并保持页面；未改设置或执行 Hook。设备无可用兼容第三方插件，右坞独立提交与附件/引用边界采用离线隔离回放，真机两会话/IME/回执路径仍待专用样本。按要求跳过物理旋转和 PC 发布 Profile。证据见 dist/acceptance/20261221-r197/。

## R198 镜像 outline 按钮描边与各状态（2026-12-21）

- `visual.tone` 新增 wire 值 `outline`，只允许 button；link/switch/text-input/text 上在 wire、tree、patch 三路均拒绝。经 `compatWireNode`/`compatParseTree`/`compatParsePatch`/`compatApplyPatch` 往返一致，`compatSameVisual` 的相等/变更判定包含 tone。
- 原版实测（核心 `0.3.0-rc.4+dshm.41` 随包源码）：outline 使用透明填充 + `0.5px solid transparent` 边框 + inset `box-shadow` 描边（`--dsw-alias-border-l3` 浅 rgba(0,0,0,0.12) / 深 rgba(255,255,255,0.16)）；文字 `--dsw-alias-label-primary`；hover 仅换填充 `--dsw-alias-interactive-bg-hover`，描边/文字不变；无 pressed/selected 专属规则，disabled 继承透明度 0.4；focus 走全局 focus-visible。
- 原生 `CompatNodeView`：outline 空闲透明填充 + label-primary 文字 + hairline l3 内嵌描边；hover 仅换填充（与既有 ghost hover 同档）；disabled 保持空闲填充并忽略 hover。`compat-ui.js` 的 `isStockOutlineButton` 需同时满足精确 stock 类名 token、透明填充、0.5px 透明边框与 inset 阴影；缺任一项回落 ghost，主钮/普通钮不变。
- 门禁：`check-compat-ui-protocol-r51`、`check-compat-actions-r54`（87 变异）、`check-compat-real-pages-r57`、`check-compat-dom-adapter-r51`（18/18 变异）及既有按钮/控件/令牌门禁全部通过。
- 核心重打 sha256 `3e584a02ae978209607bcadde7dcead9b9a27874984725a9a5cb2952eaa12c34`，单容器与 resfile 同步核验、OpenHarmony 补丁自检 257 项通过。ArkTS 单文件检查无误；tablet/default/phone 三端构建成功；平板覆盖安装冷启后打开插件页与添加菜单可见。设备无可用兼容插件，outline 实际渲染与真实 DOM 类名回落仍待真机正例。证据见 dist/acceptance/20261221-r198/。
- QA 真机正例样本已备（2026-12-22，分支 `r203-r198-probe`，基线 `5d27e1b4`）：本地探针包 `@local/r203-r198-outline-probe` 位于 `dist/acceptance/20261222-r198-probe/probe/`（gitignored，不进核心树）；用兼容插件真实 DOM Button 复现 stock outline 口径，含 idle / disabled 两态与可切换 hover 填充（触屏无 hover，PC/鼠标验证）。安装与验收口径、证据字段见包内 `README.md` 与 `evidence-expected.json`。本轮未跑真机、未起真实 Host、未碰真实会话数据；相关离线门禁（`check-compat-ui-protocol-r51`、`check-compat-actions-r54`、`check-compat-real-pages-r57`、`check-compat-dom-adapter-r51`、`check-ui-last-outline-r66`、`check-plugin-module-format`、`check-plugin-manifest`、`check-import-path`）主跑与自检通过。真机 outline 渲染与真实 DOM 类名回落正例仍待采集。

## R199 运行状态扫光与侧栏常驻会话行契约（2026-12-21）

- 运行状态扫光：`DesktopChatRunningStatus.ets` 把上游 TextShimmer.module.css 参数（1500ms / 300ms 延迟 / steps(48,end) / 48 步、0..32 步行程、105deg）落到 ArkUI `Animator` + `ShaderStyle`；基色/高光从 `desktop_chat_running_label` / `desktop_chat_running_shimmer` 读取，失败兜底原静态值。只保留原有 1000ms 时钟，无新增定时器或 `requestAnimationFrame`；`aboutToDisappear` 取消动画、清空 `onFrame`、释放动效减弱监听，`onVisibleAreaChange` 隐藏时停动画，主题切换后重读配色。
- 集成修正：原 R199 的渐变采样点写成 `band + width * position` 再减 `band`，导致高光固定在中部不随 sweep 平移；已改为 `shimmerIntensity(width * position, band, width)`，并在 `check-chat-r16` 增加对应红臂变异体（自检 31 项）。
- 侧栏常驻会话行：只新增离线契约门禁 `tools/check-sidebar-session-row-contract.mjs`（白名单 / SessionRow 不得半成品挂载 leading、trailing、hover / action 必须绑定本行 sessionId / 原版 Rows.tsx 归属；5 变异体）。**未实现**原生常驻承载，缺口仍为实差。集成时修正门禁两处问题：优先按 `hostcore/core-recipe.json` 的 `coreVersion` 定位当前核心树（避免 `dist/core/work` 遗留旧核心抢命中），以及 leading 位于 `css.slot` 且早于 `css.rowResting` 的运算符优先级错误。
- 验证：ArkTS 单文件检查零错误；`check-chat-r16` 与 `--self-test`（31 变异）、`check-sidebar-session-row-contract` 与 `--self-test`（5 变异）、`check-gate-inventory`（754 步）通过；tablet/default/phone 三端构建成功。平板覆盖安装冷启后打开添加菜单、点空白关闭并保持插件页；未创建或改动会话，扫光实际观感/帧率与侧栏常驻行真机验证仍待办。证据见 dist/acceptance/20261221-r199/。
- 全量回放发现既有 `check-ui-last-outline-r66.mjs` 因 R198 新增 outline 分支（镜像 l3 处数由 3 变 4）而误报；已更新门禁期望并新增 outline 描边丢失变异体（自检 24/24）。复跑该两步骤后，762 步失败集与 R194 基线完全一致（20 项既有失败，无新增），对比见 dist/acceptance/20261221-r199/compare-r194.json 与 full-gates.json。

## R200 侧栏常驻会话行 leading/trailing 原生承载（2026-12-21）

- P1.2：`SidebarSessionDot` 在 16×20 标记格内承载 `sidebar.session.row.leading`；archived/blank 不渲染；行自带待批/运行/未读/日程状态点时让位给原生圆点，互占同一格。行体在相对时间之后、置顶之前承载 `sidebar.session.row.trailing`，20×32 裁切；仅 blank 不渲染，archived 保留（对齐原版 `Rows.tsx` / `Rows.module.css`）。
- 逐行落点 `SidebarRowSlotProjection` 泛化为 `(sessionId, slotId, widthVp)`，action、leading、trailing 共用既有 `DesktopSidebarSlotMount` 适配器，未另起 WebView；三支持入本行 `session.id`，外壳 `.key(...)` 带 `sessionId`。hover 槽保持原版悬停 HoverCard 策略，未挂进行内；action 行为不变。
- 门禁：`check-sidebar-session-row-contract` 从 R199 的基线断言改为 C1–C5 实现契约（常驻位置/条件、sessionId 绑定、key/回收、让位规则、复用适配器不点穿、几何/顺序），保留原版 Rows.tsx 事实臂，9 个变异体全红；`check-native-plugin-surface` 同步泛化后的落点签名与自检；`check-workspace-a11y` 焦点环扫描窗口 40→60 行（24 变异）。相关 13 个门禁主跑与自检均通过；主树有 `dist/core/work`，上游事实臂实际执行。
- 风险与未验证：每行最多三块 ArkWeb 的实例数/内存/长列表滚动帧率需真机剖面；挂载件只测高度，trailing 20vp、leading 16vp 对宽标签/图标的裁切与换行需真机贡献样本；第三方图标可访问名、焦点顺序与原生行焦点隔离未离线验证。平板覆盖安装后冷启、侧栏/插件页/添加菜单无回归；设备无该槽位兼容插件，常驻贡献正例待补。

## R201 右坞独立插件提交附件/引用载荷（2026-12-21）

- P1.1：`submitInputRightAction(snapshot, text, payloadJson?)` 向后兼容扩展（未新增桥方法名）；`InputRightSubmitAttachment/Reference/Payload` 进入 `dshcompat` 与 `InputOverlayProxy`，`DesktopConversationPane` 与 `DesktopNativePluginSurface` 透传第三参。表面层 `rightSubmitPayloadValid` 校验 JSON/总长 8192/附件与引用各 32 条/字段类型与偏移，一次性令牌先作废再回调。
- 右坞 `DesktopDockChatPane` 解码载荷，将预览附件按 `receiptId` 去重合并入发送包（暂存在前）、引用按 `start:end:kind:label` 去重；消息体取当前暂存草稿序列化（空则退回动作文本），载荷并入项不回写暂存草稿。受理后冻结快照；成功只清本右坞会话冻结前草稿与本次已发附件，失败/未知结果保留草稿与附件；主栏及其他会话任何臂不触碰。`client.js` 桥对象同步透传第三参（位于内嵌 compat 同步块外）。
- 门禁：`check-dock-plugin-submit` 重写为静态契约 + VM 回放，覆盖准入、成功只清右坞、失败保留、畸形/超限拒发、旧两参兼容、迟到回执/stale callback/旧目标旧会话与主栏隔离，5 变异全红；`check-native-plugin-surface` 右槽载荷校验回放与自检通过；`check-bridge-methodlist` 允许可选第三参并通过 19 变异自检；`check-bridge-contract`、`check-compat-ui-protocol-r51`、`check-plugin-controls-r17`、`check-sidebar-session-row-contract`、`check-workspace-a11y`、`check-gate-inventory` 主跑/自检均通过。
- 核心重打并核验单容器/resfile 同步/补丁自检 257 项；新容器 sha256=`bf535243dcf4c29e744f0516474f53faa36ebdae3c668c06215b0940f553d00c`（131.1 MB，21936 条目）。ArkTS 5 个改动文件检查零错误；tablet/default/phone 三端调试构建均成功。平板覆盖安装（HSP→HAP）冷启后插件页/添加菜单冒烟通过，未改设置或创建/发送会话。
- 未验证：右坞两会话隔离、实体键盘/中文 IME、附件/引用实际发送与回执撤销、迟到回执重验；设备无可用兼容插件，真机正例待补。载荷引用偏移与暂存草稿文本的对齐关系为当前设计假设；面板侧不重复校验载荷，由表面层负责（当前无绕过路径，后续新入口需复查）。

## R196–R201 设备探针结论（2026-12-21）

- 通过 `hdc file send -b com.dshm.dshmstartupqa` 写应用模块私有 `.../haps/entry/files/plugin-imports/r196-addprobe`，插件页安装对话框填写该路径可 inspect、安装、启用、重启；探针 `client.js` 在设备日志确认 `module evaluated`、`apply called, slots=yes`、16 项 `plugins.add.actions` 注册成功（`dispose=function`），但添加菜单原生两项之外仍无探针行，`render` 日志未出现。说明第三方客户端模块已加载并调用槽位注册，但贡献项未进入 native mirror 所读的页面 DOM；P0.1/P0.2 正例与侧栏常驻行真机正例仍缺。测试后已通过插件页卸载探针；未触碰既有 `dsh-hooks`、`@local/dsh-deveco-code`。
- 证据目录：`dist/acceptance/20261221-r200/`（构建日志、安装/冷启/插件页/添加菜单/探针截图与布局 JSON）与 `dist/acceptance/20261221-r196/probe-plugin/`（合成探针，未入库）。
- 全量回放 762 项：20 项失败与 R194 基线完全一致（added=[]，removed=[]），证据见 dist/acceptance/20261221-r200/ 下的 full-gates.json 与 compare-r194.json。

## R202 时间线入口实差与两处原版回退前置条件（2026-12-21）

- 工作树：`D:\Temp\dshm-r202-fallback`，分支 `codex/r202-fallback`，基线主树提交 `2ea32fc1`。本轮不跑 DevEco 构建、不碰设备、不改版本号/签名/resfile/核心容器/真实数据、未推送。
- 时间线额外 WebUI 入口：`DesktopTimelinePane.ets` 仅一颗逃生按钮 `.key('desktopTimelineOpenWeb')`，点击绑 `this.onWeb`，工作台接线为 `onWeb: (): void => { this.openWeb(false); }`（锚定其后的 `onLink` 行，区别于会话面板同类接线）。上游对照：仓内 rc.5 解包核心 `dsh-client-ui-trajectory` 无"切回原版壳"入口（openWeb/originalCard/webActions/popout/external 等口径均 0 命中；"original"仅为原始 JSON 文案，"ESCAPE"为 Esc 键处理）。契约基准核心为 rc.4+dshm.41，版本差异已记录。结论：**不移除、不对齐上游**——移除会少一条排障通道，需产品拍板并真机复核；在此之前按有意保留边界登记。新增离线门禁 `tools/check-timeline-web-entry.mjs`：唯一入口键、`onWeb` 路由、面板内无宿主桥/动作调用、字符串资源在册、文档登记一致；`--self-test` 5 条变异体全红。
- `directory.browser.web` 现状：宿主插件 `dshm-directory-flow/lib/client.js` 三入口槽（`conversation.hero.workspace.directoryFlow` / `sidebar.workspaces.directoryFlow` / `workspace.picker.directoryFlow`）；原生分支挂 `whenAccess('directoryPicker/pick')` 闸门，web 工厂只在 `backend === 'browse'` 且不在 `__DSHM_NATIVE_PLUGIN_SURFACE_MODE__` 时登记，桥与后端都不满足时直接不登记（不枚举宿主沙箱）。外部目录投影脚本 `DesktopExternalDirectoryScript.ets` 资格守卫：baseline 类型 + owner、browse 后端、rc.2/rc.4 版本白名单、已安装入口、无原生桥/面上下文，两条文档开始注入标记齐全。既有离线覆盖：`qa-slot-runtime` 目录 owner 回调/取消/过期隔离，`check-external-directory-modal-r23` 投影模态生命周期。
- `app-cast.overlay` 现状：ArkUI 壳层与宿主插件**零原生管线**，无视频层/overlay 桩；契约登记为 `webui-fallback`、`kind: keyed`、`scope: root`、owner `dsh-app-cast`，note 写明 entryKey 与视频层前置。离线阶段禁止预造原生空壳把回退蒙成已承接。
- 新增离线门禁 `tools/check-fallback-slots.mjs`（库 `tools/lib/qa-slot-runtime/fallback-slots.mjs`）：契约身份（回退行不得借 native mode/via）、目录分发与投影守卫、投屏禁桩扫描；纯内存合成模型覆盖目录活跃/退役/迟到/重复回调、拒绝分支与三态分发，投屏缺帧源/接收器/key 拒绝、stale entryKey 吊销、重复挂载拒绝、卸载幂等、合成帧不算真实帧证据；共 18 项合成检查。`--report` 输出验收清单，分列离线可验证项与真机/宿主阻塞项。
- 真机阻塞（未取证，不得判绿）：① 目录——真机已授权且声明 browse 的 WebUI 上下文；三入口各自独立 owner 与选目录后真实回填；端到端取消、旧 owner 迟到回调、会话/宿主变更/权限吊销隔离清空。② 投屏——真实帧源与接收器、稳定会话与 Host 绑定；原生视频层与 overlay 宿主（视频上方、控制栏下方按 entryKey 渲染）；真机几何/命中、切窗、断连重连、卸载清空与 entryKey 生命周期证据。
- 验证：`check-fallback-slots.mjs` / `--self-test`、`check-timeline-web-entry.mjs` / `--self-test` 主跑与自检通过；`check-gate-inventory.mjs` 复核工作流登记一致；`qa-slot-runtime.mjs`、`check-webui-slot-contract.mjs` 基线复跑通过。未执行全量回归（本轮无核心/构建改动）。

## R203 P1.1 加号一级菜单与客户端命令合并规则审计（2026-12-21）

- 工作树：`D:\Temp\dshm-r203-p11`，分支 `r203-plusmenu`，基线 `5d27e1b4`。本轮未改 ArkTS / 原生 / 核心 / 签名 / resfile / 真实数据，未推送。
- **审计结论**：原生加号命令表的唯一目录来源是 Host 会话命令目录（RPC `commands/list`，按 agentId，`DesktopConversation.fetchCommands` → `desktopCommandCatalog` → `snapshot.commands`），面板 `paletteCommands()` 在此之上只合入两条内置行 `file`/`model`。第三方 `commandUi.register` / decorate 贡献**未内联**进本面板命令表；它们由独立 `MODE_COMMAND_MENU` / `MODE_INPUT_TRIGGER_MENU` 表面投影（`commandCandidateRows` 命令控制器候选、`commandOptionRows` popupSelect 选项、确认门/重试/空态行），该表面自带 ArkUI 菜单渲染选中态/禁用/图标/说明/分隔线/键帽/危险色与点击路由。面板经两条保留回退入口路由到原版插件通道：`entry:desktop-original-plugin-commands` → `onOpenPluginCommandMenu` → 命令菜单表面；`entry:desktop-original-composer-dock` → composer dock 模式。
- **R202 规则逐条核对（当前代码满足）**：Host 目录行在前、贡献行在后；按 `name` 同名不重复挂载（目录行保留）；Add 区 `file→goal→plan→feedback`、Commands 区 `compact→permission→model→export`，名单之外收尾 Commands，分组/位次收口 `desktopPlusMenuSection` / `desktopPlusMenuOrderIndex`；名称 `label ?? name`，内置文案经 `desktopCommandFace` 按会话语言取面；别名仅当标题与命令名（忽略大小写）不同才显示；图标映射八类内置 kind，未知返回 `undefined`；model/permission 选中态在各自子面板，命令候选 `checked` 由投影透传。
- **缺口清单（解除边界后内联所需，本轮未做）**：① 复用既有表面快照/槽位把命令控制器候选送到面板命令表，不新增未登记桥方法；现有 `inputTriggerRows` 仅服务参考面板，且 `inputTriggerSnapshot` 仅在 `hit.trigger === '@'` 出候选行，命令菜单模式另走合成 `COMMAND_HIT(trigger:'/')` 直读 `controller.menu`。② 合并规则落地：Host 在前贡献在后、按名去重、分组/位次走 helper、`label ?? name`、别名去重、`iconKey`→本地图标、`checked/disabled` 透传，禁用/待同步行不可选。③ 点击路由既有命令菜单/输入触发桥（`pick(source,index)` / popupSelect `select(filteredIndex)`），保留会话/草稿/代次/stale 校验与回焦，不合成 submit/text。④ 生命周期随面板开合挂载/卸载，revision/epoch 守卫，不重复 ArkWeb，与命令菜单表面同名行不双重挂载。⑤ 门禁扩展 plus-menu 契约并复跑 bridge-methodlist、native-plugin-surface（含自检）、bridge-contract、bridge-surface、ArkTS 编译。
- **阻塞与未决**：本工作树缺 gitignore 生成的 `build-profile.json5`（内含签名口令，按规则不得从主树复制）与 `hvigor-config.json5`，同批 R203 工作树同样缺，故本轮未跑成真实 hvigor ArkTS 编译；ArkTS 结论以门禁判定器自检与既有主线构建为准，不得当作已编译通过。是否提升 R202 原生边界（贡献行 popup/action 留原版通道、两回退入口保留、原生不重复挂载同名贡献行）属既定方案变更，需明确授权，本轮未动。
- **门禁证据**：`dist/acceptance/20261221-r203-p11/`（目录 gitignored）：`plus-menu-self-test.txt`（静态 0 问题，7 变异全红）、`bridge-methodlist.txt`、`native-plugin-surface.txt`、`native-plugin-surface-self-test.txt`、`bridge-contract.txt`、`bridge-surface.txt`，均退出 0。
- **真机待验点**：可用兼容插件注册贡献在加号/命令菜单表面按 Host→贡献顺序出现；分组、标题/别名、图标、禁用/选中态、分隔线同屏对照；点击路由原版通道（授权 pick、文本回填、consume、确认门、错误/重试），关闭回焦；长列表、窄窗、实体键盘与中文 IME；model/permission 子面板选中态；多插件并存与启停/卸载后清单刷新。

## R205 P1.1 第三方 commandUi 贡献内联加号菜单与门禁（2026-12-21）

- 工作树：`D:\Temp\dshm-r205-p11-inline`，分支 `r205-p11-inline`，基线 `6f79227b`。本轮未改签名 / resfile / 真实数据 / 核心树，未推送。边界已获授权解除（R202 原先贡献走独立命令/输入触发表面、两回退入口保留），本轮做内联；两原版回退入口与 popup/action 兼容通道仍保留，未合成 submit/text，未新增未登记桥方法。
- **实现落点**（对照 R203 P1.1 审计缺口①–⑤，见上节）：
  - `entry/src/main/ets/desktop/DesktopCommands.ets`：`DesktopCommand` 增补 `disabled/checked/iconKey/rowId/source`；新增 `DesktopCommandContribution`。`commandCandidates(commands, query, leading, search?, contributions?)` 把 Host 目录行 + 内置 `file`/`model` 排在前，第三方贡献行收尾 Commands 区；同名（忽略大小写）命中目录/内置即丢弃贡献行、目录行保留；名称 `label ?? name`；`checked/disabled/iconKey/rowId/source` 透传。分组/位次仍走 `desktopPlusMenuSection` / `desktopPlusMenuOrderIndex`，贡献 kind 落在 Commands 未列名位次、保持输入序。
  - `entry/src/main/ets/desktop/DesktopConversationPane.ets`：新增 `commandContributionRows` / `commandContributionAction` 状态；`commandContributionChoices()` 按会话归属、快照会话一致与 `pluginCompatible` 守卫落表，命令名取快照 `commandId`（缺失退回标题），二次按名去重。`paletteCommands()` 并入贡献；命令行映射携带 `rowId/checked/disabled`，`commandIcon()` 优先按上游 `iconKey` 映射、未知回退 `undefined`。贡献行点选交既有命令菜单表面 `select` 桥（`inlineMenuAction` → 表面 `choose`），复用原版通道的会话/草稿/世代/stale 守卫与回焦回执；隐藏读取面仅在 `commands` 面板、当前会话、宿主兼容时挂载，`closePalette()` / 会话切换 / 草稿世代变化时清空。
  - `entry/src/main/ets/desktop/DesktopCommandPalette.ets`：`DesktopPaletteRow` 增补 `disabled`；禁用行不可点选、不承接 hover 高亮，透明度 0.4。
  - `entry/src/main/ets/desktop/DesktopNativePluginSurface.ets`：新增只读 `commandMenuRowsReport` 标记；命令菜单模式下把既有已校验快照 `menuItems` 经既有 `onInlineMenuRows` 回传面板；`inlineMenuActionChanged` 在该报告模式放行既有 `choose/select` 通道。原始命令浮层路径与既有 file-actions / 原生菜单内联路径不受影响。
  - `hostcore/plugins/dshm-native-plugin-surface/lib/client.js`：`commandMenuSnapshot` 的命令候选 `menuItems` 回传 `commandId: row.name`（供合并去重与回选）；`parentId` 仍按既有契约保持空串，未改桥方法签名。
- **门禁结果（本轮工作树实测退出码）**：
  - `tools/check-plus-menu-command-merge-r202.mjs --self-test`：静态 0 问题，13 条自检变异体全部判红（覆盖贡献合并、顺序、同名去重、分组、图标、别名、点击路由、禁用态、快照命令名回传、两回退入口保留）。
  - `tools/check-bridge-methodlist.mjs`：退出 0（methodList 覆盖全部桥调用，登记项均有定义）。
  - `tools/check-native-plugin-surface.mjs --self-test`：退出 0（settings / 右坞文件工厂 / 主面板 / 会话头 / 浮层 / 原生菜单 / 命令菜单 / 侧栏 More / 侧栏槽位 / 会话视图 / 助手动作 / 输入卡槽位 / hero 框 / 节点通道 / 会话区域全部通过）。
  - `tools/check-bridge-contract.mjs --self-test`：退出 0；`tools/check-bridge-surface.mjs --self-test`：退出 0。
  - `tools/check-dual-shell-parity.mjs`：退出 0；`tools/check-import-path.mjs`、`tools/check-module-path-guard.mjs`、`tools/check-fallback-slots.mjs`、`tools/check-plugin-add-menu-r196.mjs`：退出 0。
- **已知限制与未验项**：
  - 本工作树缺 gitignore 生成的 `build-profile.json5` 与 `hvigor/hvigor-config.json5`，`tools/check-arkts-entry.mjs` 未跑成（hvigor `00304004 Not Found`），**ArkTS 编译器未在本轮验证**；上述结论以静态门禁判定器与既有主线构建为准，不得当作已编译通过。
  - 隐藏读取面在命令菜单控制器尚未打开 popup 时能否取到候选行，需真机确认；贡献行从加号菜单直接预选并回落到原版表面 action 通道的衔接为后续项，当前点选先打开既有原版命令通道承接。
  - 贡献图标键复用既有 `desktopLauncherIcon` 八类映射；上游未收录的图标键回退不显示图标（与上游规则一致），后续如需补充键位映射再单独立项。
- **真机验证步骤**：① 装一款可注册 `/` 命令与 `@` 触发器的兼容插件，打开会话加号菜单，确认 Host 目录行在前、贡献行收尾 Commands 区，同名贡献不重复出现；② 对照标题/别名（标题与命令名不同才显别名）、图标、禁用/选中态、分隔线；③ 点选贡献行：确认走原版控制器 `pick(source,index)`，授权回填 / 文本回填 / consume / 确认门 / 错误与重试回执正常，关闭后焦点回到输入卡；④ 长列表、窄窗、实体键盘与中文 IME；⑤ 多插件并存、启停与卸载后清单刷新；⑥ 两条原版回退入口（原版插件命令、原版输入区扩展）仍可达。
## R205 R201/P1.1 剩余真机探针增强包（2026-12-21）

- 工作树：`D:\Temp\dshm-r205-r201-probe`，分支 `r205-r201-probe`，基线 `6f79227b`。本轮未改 ArkTS / 原生 / 核心 / 签名 / resfile / 真实数据，未接触设备，未推送。
- 探针包（gitignored，不入库）：`dist/acceptance/20261223-r205-r201-probe/probe/`，包名 `@local/r205-r201-probe` `0.1.0`；只注册 `conversation.input.right` 纯右槽正例，只调用既有桥方法 `captureInputRightAction()` / `submitInputRightAction(snapshot, text, payloadJson?)`，不新增桥方法；全部合成内存数据，不联网、不读用户数据、不写持久存储。
- 覆盖剩余真机正例：S1 两会话隔离（主栏与右坞、不同右坞会话草稿/附件/引用互不污染）；S2 IME 预编辑/组字拒发（真实中文输入法，拒绝代号 `argumentPreedit` / `imePreview`）；S3 实体键盘 Tab/Enter/Escape/方向键（键码与 `uitest`/`uinput` 步骤见包内 README）；S4 旧目标/过期快照撤销（A 捕获 → 切 B → 旧令牌重放必须拒发）；S5 合法附件/引用载荷成功提交回执核对。
- 探针增强点：可捕获并展示历史快照（`serial/sessionId/draftRev/长度`）、选中旧快照在当前会话重放、两会话标识显示、可选延迟提交（捕获后延时再提交，配合切会话验证撤销）、清空记录与载荷模式切换；面板自查口 `__DSHM_R205_R201_PROBE__`。
- 设备安装路径、逐项操作矩阵、每条预期 hilog token（`capture ok` / `capture refused: <代号>` / `submit accepted` / `submit refused`）、探针回执字段、截图证据与清理步骤见包内 `README.md`；场景预期与证据字段见 `evidence-expected.json`。
- 离线门禁复跑：`check-dock-plugin-submit` 主跑、`check-bridge-methodlist --self-test`（19 变异全红）、`check-native-plugin-surface --self-test` 均通过；真机正例（隔离、IME 组字、实体键、过期快照、载荷成功回执）待设备采集。

## R205 真机验收续做：P1.1 内联闭环修复与正例、P3 剖面、P1.2 初判（2026-12-21）

- 主工作树：`D:\Temp\dshm-native-web-menus`，分支 `codex/arkts-ui`，基线 `d1a28ceb`。本轮新增提交并已推 `gh443` / `fork`：
  - `4562137c`：P1.1 内联贡献行点选经 `onOpenPluginCommandMenu(..., action)` 传 `rowId` 到 `DesktopWorkspace`，新增 `pluginCommandInlineAction`，command-menu 浮层挂载时同时带 `commandMenuRowsReport` 与 `inlineMenuAction`，复用既有 `inlineMenuActionChanged → choose/select` 通道；`DesktopNativePluginSurface` 在首份 ready 快照落定后补发一次 `inlineMenuActionChanged()`（避免 Watch 早于 READY）；移除 pane 里被 `closePalette()` 过早清空的 `commandContributionAction`；门禁 C9 增补 2 条自检变异体（共 15 条全红）。
  - `eb386c80`：P3 `tools/measure-device-perf.mjs` 的 CPU 百分比改为按两次 `/proc` 实际采样时间差 `curr.at-prev.at` 归一，不再使用固定 `intervalMs`；自检新增 2 条断言通过。
- **真机正例（平板 `7ZU0226403000317`，QA 包 `com.dshm.dshmstartupqa`，新 HSP/HAP 覆盖安装重启）**：先复现并定位 P1.1 首次实现的两个真实缺陷——①点选贡献行时 `commandContributionAction` 刚赋值就被 `closePalette()` 清空；②`PluginShellOverlay` 的 command-menu 模式未接 `pluginCommandInlineAction` 且新挂载浮层在就绪前触发 Watch 会丢失动作。修复后重打 `devecocli build --product tablet` 退出 0（日志 `dist/acceptance/20261221-r202-device/r205-build-tablet-fix.log`），用探针 `@local/r205-plusmenu-probe` 实测：
  - 加号菜单布局文本顺序：`添加：文件/目标/计划/反馈` → `指令：压缩/权限/模型/下载日志(export)` → 贡献 `探针命令甲 r205-alpha`、`探针选项乙 r205-pick` → `原版插件命令`；截图 `r205-plusmenu-open.png`。
  - 点 `探针选项乙`：弹出原版 popupSelect 选项 `探针选项甲/第一项`、`探针选项乙/第二项 ✓`、搜索占位 `搜索探针选项` 与 `关闭`；点 `探针选项甲` 后浮层关闭（`stillOptions=False`）；截图 `r205-plusmenu-pick-options.png`。
  - 点 `探针命令甲`：不再残留原版命令浮层（`overlayCommandListOpen=False`），action 浮层自动收尾。
  - 仍待补真机：标题/别名/图标/禁用态、两条回退入口逐项、长列表/窄窗/实体键盘/IME、多插件启停/卸载刷新；`@local/r205-plusmenu-probe` 验收后已按插件页流程卸载（保留 `@local/dsh-deveco-code`、`dsh-hooks`）。
- **P3 真机增强剖面（QA 包，探针卸载后，`dist/acceptance/20261221-r202-device/perf-r205/`）**：
  - cold-start：`readyDelayMs=778`、`readySource=persistent-log-incremental-rotated`、`pid=26262`、`pidDelayMs=418`，`layout` 挂载计数全 0；仍为日志就绪口径，`firstFrameMeasurement=not-measured-directly`（未直接测首帧）。
  - steady（conversation）：CPU 均值 `34.3%`，阈值 8%，判红。
  - scroll（conversation，`--scroll-swipes 3 --duration 25`）：实际 `swipes=3`（单次 `uitest uiInput swipe` 阻塞数秒），11 样本，CPU 均值 `31.6%`/峰值 `43.9%`（阈值 25%，判红），RSS 均值 `857197 kB`/峰值 `866116 kB`；坐标 fallback `screenSize=2560×1600`。
  - session-switch：手动切 `DSHM synthetic session 1x1` 再回 `hello-r204`，2 iterations；row-slot-count 0、rss-growth `0.7%`、mount-growth 0 通过。
  - 采集器 `--help` 不支持，未知参数会进入默认全阶段采集；参数以 `parseArgs` 为准。`tools/measure-device-perf.mjs` CPU 修复已提交 `eb386c80`。
- **P1.2 真机配对进展（仅初判，未完成逐屏配对）**：设备布局根 bounds `0,0,2612,1658` 与原版 fixture 截图 `2090×1394` 不一致；`devecocli ui screenshot` 与 `hdc shell snapshot_display -f /data/local/tmp/x.jpeg` 均得到 `3120×2080` 桌面（含 QA 窗口/任务栏），不是 app-only 干净截图，需窗口裁切或记录视口限制。已拍 `r205-plugin-manager-top.png`、`r205-settings-open.png`，目视对照原版 `g3-settings-general` / `g3-plugin-manager-page`：原生为模态+侧栏+语言/字号/会话偏好，原版 fixture 是独立通用设置页（主题三按钮/开发者工具/启动恢复会话/当前版本），属真实差异，**不能标 done**。逐屏配对计划与命名规范见 `docs/parity-paired-device-plan.md`，可执行 runbook 在 `D:\Temp\dshm-r205-p12-device\dist\acceptance\20261222-r203-paired\device-runbook.md`（gitignored）。
- **鼠标滚轮注入仍无正例**：`uinput -M -q` 鼠标可见，`uinput -M -m` 移动后 `-s -3/-10/-20/+10` 在插件列表与设置模态均未使布局滚动（bounds 不变）。两处原版回退（`directory.browser.web` / `app-cast.overlay`）、R201 S1–S5 真机矩阵、R199 扫光帧率、P2 原包闭环矩阵仍未完成。
- **门禁**：`check-plus-menu-command-merge-r202.mjs --self-test`（静态 0 问题、15 变异全红）、`check-bridge-methodlist`、`check-dual-shell-parity`、`check-import-path`、`check-module-path-guard`、`check-fallback-slots`、`check-plugin-add-menu-r196`、`measure-device-perf.mjs --self-test` 均退出 0；`devecocli build --product tablet` 退出 0 并成功覆盖安装。基线既有失败不变：`check-doc-index.mjs` 缺未跟踪 `docs/README.md` ENOENT；`check-doc-refs.mjs` 旧 `docs/native-workbench.md` 128 处 dist 导航链接悬空。

## 同步源仓库 origin/main（2026-12-22）

- 工作树 `D:\Temp\dshm-native-web-menus`，分支 `codex/arkts-ui`，合并 `origin/main` e483af0d（上游 1.2.1 / 1010042、core `0.3.0-rc.4+dshm.47`、卡片重构、云同步 v2、手机原生 UI 等 13 个提交）；merge-base `c27ee636`，合并前备份分支 `backup/codex-arkts-ui-pre-sync-20261222`。`gh443/main`（be12ab71，含 12 个手机原生 UI style 提交）本轮未合并。
- 63 个冲突全部解决：壳层表单（entry/tablet/phone）合入上游卡片尺寸/余额逻辑并保留本地化与 CUA 守卫；协议 `HttpClient` 保留 ours 扩展参数并把 `origin` 放末位，日志同时保留脱敏查询与 token 掩码；云同步 v2 的 `SyncEngine/SyncStore/UploadRunner/ImportRunner/CloudSyncSettings/SyncPlanner` 以 theirs 流程为骨架保留资源化文案；`DshHost` 保留资源化文案并并入孤儿清理；工具/宿主/文档合并双方判据并按上游更新版本、权限面（entry 26 / tablet 19 / phone 11）与目录 profile。
- 合并后编译修复：`readLocalHostReadyUrl` 新签名、`SessionListItem` 新增必填 `parentSessionId/origin` 的 4 处构造、`MobileHostClient` 按新 `HttpClient` 签名末位传 `origin`、phone `EntryAbility` 合并 `onConfigurationUpdate`、`MeFeatureRow.subtitle` 改 `ResourceStr`、`check-mobile-ui` 兼容无引号 targetSdk、`check-usage-card` 臂 M 变异更新、`check-fix-review-behavior` 适配 v2 规划与 `resolveWorkspaceMappings`。
- 核心与构建：`node tools/pack-core.mjs --place-in-app` 产出 `dist/core/dsh-core-0.3.0-rc.4+dshm.47-openharmony-arm64.zip`（sha256 `6441140897ed34fdd1bd38364b287fe2b9e365458884e82f07745f8eedfef983`）；`devecocli build --product tablet` 与 `--product phone` 均 `BUILD SUCCESSFUL`（日志 `dist/merge-build-tablet.log`、`dist/merge-build-phone.log`）。
- 真机覆盖安装：`hdc install -r` 先装 HSP 报 `9568284 install version not compatible`（BMS `CheckVersionCompatibilityForApplication`：已装包含 entry 时，单装更高版本无 entry 的 HSP 会被拒）；改为 `hdc file send` 两包到 `/data/local/tmp` 后执行 `bm install -r -p hostruntime-default-signed.hsp entry-default-signed.hap` 同批安装成功，未卸载/清数据。设备 `com.dshm.dshmstartupqa` 已更新为 `1.2.1 / 1010042`。
- 真机冒烟发现并修复两处合并遗漏：① `git rm` 上游删除的 resfile 生成副本后未运行 `node tools/place-host-app.mjs`，HSP 内缺 `resources/resfile/resources/app/main.js`；② `hostcore/app/dshm-user-rows.js:1020` 合并后引用未定义的 `keyOf`（应为 `patchEntryKey`），导致 Host 在 `BOOT_21_STORAGE_AUTHORITY` 抛 `ReferenceError` 退出；③ 跨 HAP 边界的 `DshHost/CoreStore/Types` 资源化 `ResourceStr` 经 entry resourceManager 解析报 Invalid resource ID，已把 `HostStartResult/OpResult/ActivationDecision` 回落为 string（保留上游功能与孤儿清理），tablet/phone 均重新 `BUILD SUCCESSFUL`。修复后 QA 进程及 render 进程存活，布局可读到「DSHM / 新会话 / 插件 / 设备与连接 / 鸿蒙特性设置 / 自动化任务 / 安全中心」以及插件页「已安装」，证据 `dist/acceptance/20261222-main-merge-smoke/qa-home-ok.png`、`qa-layout-ok.json`。
- 门禁复核：`check-sync-engine`、`check-sync-update`、`check-cloud-sync-plugin`、`check-cloud-sync-policy`、`check-feature-batch-20261221`、`check-mobile-ui`、`check-mobile-shell-parity`、`check-dual-shell-parity`、`check-usage-card`、`check-fix-review-behavior --self-test`（6 变异全红）均退出 0。已知环境差异：`check-cloud-import` 在 Windows 宿主因 `path.join` 生成 `C:\...` 非 POSIX cwd 导致首轮导入失败（生产导入逻辑面向 OpenHarmony POSIX，未改生产代码）；`check-gate-inventory` 报上游 gates 重复项及新增门禁未登记（非本轮冲突引入）。

## R205 QA 真机 R201/P1.1 续测与探针清理（2026-12-22）

- 在 QA `com.dshm.dshmstartupqa`（1.2.1/1010042）用 `@local/r205-r201-probe` 继续 R201 矩阵：
  - S1：右坞 A `session-5ce32591-ae63-4731-876a-c374d87227d1` 与主栏合成 B 捕获记录 `captureSession == observedSession`，A 草稿在 B 捕获、切 guide 再回 A 后保留（`dist/qa-s1-*`、`dist/qa-back-a.json`、`dist/qa-s5-reopen.json`）；B 侧独立草稿/附件未可靠取证。
  - S3：注入 Tab/Escape/DPAD 后草稿不变、无插件 submit accepted/菜单误触；普通 Enter 走既有发送并清空草稿（`dist/qa-s3-*.json`）。
  - S4：对已消费一次性令牌重放返回 `reason:"replay-rejected"`（`dist/qa-s4-replay2.json`）；跨右坞会话 B 的重放/延迟臂未做。
  - S5：`valid` 载荷提交探针 `ok:true, reason:"submitted"`、`payloadLen:171`、hilog `capture ok`→`submit accepted`，发出 `/api/session/prompt` 后 Host 连接被拒/未确认，失败按语义保留草稿（`dist/qa-s5-post2.json`、`dist/qa-s5-logs.txt`）；真实成功清场待有可用 Host 的隔离会话补测。顺带修复 `submitInputRight` 成功清场在 actions 重建后跳过：`.then` 使用当前 `this.actions`，测试夹具在 send 时替换 actions 对象，`check-dock-plugin-submit` 主跑通过、5 变异自检全红。
  - S2：中文输入法组字预编辑需真实 IME，`uitest`/`ui text` 只能注入已提交文本，本轮未取得合法正例。
- 探针已按插件页详情「卸载」并重启 QA 核验：插件列表与右坞均无 `@local/r205-r201-probe`/面板（`dist/qa-plugin-list-after-remove.json`、`dist/qa-probe-gone.json`），未卸载应用、未清数据，`@local/dsh-deveco-code`、`dsh-hooks` 保留。
- 清单已同步补记到 `docs/PARITY-AND-PLUGIN-GAPS.md`「R205 真机矩阵补记」。

## R205 并行离线核对与 P1.2 口径突破（2026-12-22）

- 并行子任务（只落 `dist/subagents/` 证据与报告，未改 ArkTS）：
  - `p11-commandui-report.md`：P1.1 标题/别名/图标/禁用态、两条回退入口、长列表/窄窗/键盘/IME、多插件启停卸载刷新源码路径与门禁均核对；夹具补 `pluginCommandInlineAction: ''`（`tools/lib/qa-plugin-shell-ownership.mjs`），`check-plus-menu-command-merge-r202`、`check-fallback-slots`、`check-plugin-add-menu-r196`、`check-dock-plugin-submit`、`check-command-catalog-invalidation`、`check-plugin-toggle`、`check-plugin-manager-slot`、`check-webui-slot-contract`、`check-bridge-methodlist`、`check-bridge-contract`、`check-plugin-controls-r17`、`check-tools-syntax`、`check-arkts-entry` 均过；`check-native-plugin-surface` 仍因打包面板 dshm.41 常量过期判红。
  - `p12-compare-report.md` + `tools/parity-paired/compare-pairs.py`：点击 QA 窗口 `EnhanceMaximizeBtn` 后 layout 根 bounds=`0,0,3120,2080` 与 screenshot 一致，app-only 口径解决；新帧在 `dist/acceptance/20261222-p1-2-native/`，配对产物在 `dist/acceptance/20261222-p1-2-compare/`（旧帧 17 对 + 最大化 4 对=3 ok+1 blocked）。复核 core `dshm.47` 的 `SettingsRoot.tsx`：上游设置是居中模态 dialog，旧 fixture 仅 GeneralSection 正文，壳层口径滞后，原生设置模态并非错配。
  - `r199-p3-fallback-timeline-report.md`：R199 离线 60Hz 轨迹/降级分支、P3 定时器审计（`dist/subagents/evidence/p3-timer-scope-audit.json`，桌面 18 interval 均可回收）、两处回退 9+9 合成检查通过但真机阻塞 3+3 条、时间线入口仍为有意保留逃生按钮；`check-p3-performance-redundancy`、`check-chat-r16`、`check-fallback-slots`、`check-timeline-web-entry` 等自检通过。
  - `p2-matrix-report.md`/`p2-matrix.json`/`p2-evidence*.json`：56 项主跑 46 绿/10 红（环境 3：Windows symlink EPERM、Windows mkdtemp 路径、缺 unzip；离线可修/待核实 7：打包面板常量、compat 直摸桥、云同步测试期望、旧核心路径、工具链根断言、缺交接文档、漏挂弹窗材质），23 项自检全绿；离线不等于真机闭环。
- 新真机性能基线（QA 探针卸载后，`dist/acceptance/20261222-r205-clean/perf/`）：steady 31 样本 CPU 均值 29.1%/峰值 67.6%、RSS 均值 738304 kB/峰值 740872 kB；scroll 峰值 60.3%，仍判红。
- 该批 QA 已最大化并切浅色主题（QA profile 内），采集最大化后当前态截图；探针保持已卸载。

## R205 续推进：P2 红门、P3 优化、增强探针与本地 Host（2026-12-22）

- **P2 离线红门修复（R1–R10）**：`check-manager-catalog-transaction.mjs`、`check-native-plugin-surface.mjs`、`check-plugin-compat.mjs`、`check-plugin-ui-acceptance.mjs`、`check-manager-recovery.cjs`、`check-update-transaction.cjs`、`check-host-toolchain-fallback.mjs`、`check-plugin-state.mjs`、`check-mobile-upgrade-migration.mjs`、`check-immersive-material.mjs` 主跑与 `--self-test` 本轮复跑均退出 0；R2 按树内 `dshm-remote-pc-entry/lib/client.js` 真实数据重生成 `DesktopBundledPanels.ets` 打包面板常量（core `dshm.47`、digest `9b80fd…ede000`、bytes `135170`）；R3 门禁去注释误报并同步 7 个漏登记桥/三壳垫片，剩 2 处 `PLUGIN_MIGRATION_PENDING`（host-switch、remote-pc-entry）；R4 云同步期望迁到 remote-pc-entry；R5/R7 核心路径与工具链根断言按当前树/沙箱修正；R8 改引树内 memory 记录；R10 弹窗补 `dialogMaterial()`。Windows 宿主 R1/R6 的 symlink/junction 场景因 `cpSync` EPERM 跳过，需 OHOS/Linux 复跑；报告 `dist/subagents/p2-redfix-report.md`。全量 56 门未重跑，不能据此宣称全绿。
- **P3 性能补丁与首帧测量**：`platform/.../WebClipboard.ets` 的滚动条垫片由 900ms 无条件全树扫描改为静止周期只回收断连覆盖层，`engaged || layoutDirty || 5 拍兜底` 才全量扫描；`tools/check-web-touch-scrollbar.mjs` 新增计数断言与 2 个变异体（主跑/自检 0）。`tools/measure-device-perf.mjs` 新增 `lineEpochMs`/`parseFirstFrame` 与 `--first-frame`（未命中记 `marker-not-found` 不伪造）；新增 `tools/perf/measure-cold-start-frames.mjs`（screenrecord + ffmpeg blackdetect，自检 0）。相关性能/门禁脚本 14 项 PASS；报告 `dist/subagents/p3-opt-report.md`。
- **P3 真机复测（重装本轮 tablet HAP/HSP 后，探针已卸载）**：`dist/acceptance/20261222-p3-opt/perf/` 新采集 steady 两次 CPU 均值 `45.3%`/`39.4%`（峰值 `166.9%`/`84%`，RSS 均值 `869983`/`840962 kB`），仍判红且未优于 r205-clean 的 `29.1%` 基线；滚动主区峰值 `45.5%`、右坞长历史峰值 `56.2%`（r205-clean `60.3%`，仍高于 25% 阈值）；`cold-start --first-frame` 得 `readyDelayMs=567`（persistent log，非首帧），`firstFrameMeasurement=marker-not-found`。场景含 6 个 render 子进程/右坞长历史，非严格同态，不能据此宣称优化收益闭环。
- **增强探针 probe2 与本地 Host（离线 + 真机正例/阻塞）**：`@local/r205-r201-probe2` v0.2.0（源码 `D:\Temp\dshm-r205-r201-probe\dist\acceptance\20261224-r205-r201-probe2\probe\`，报告 `dist/subagents/r201-probe2-localhost-report.md`）经文件发送到设备 `plugin-imports/r203-dock-probe`，用 `ui cleartext` 清输入后以 **storage 真实路径** `/data/storage/el2/base/haps/entry/files/plugin-imports/r203-dock-probe` 成功安装并启用；host API 确认 Host 进程看不到 `/data/app/el2/100/base/...` 别名（`fs.existsSync` 返回路径不存在），必须输入 `/data/storage/el2/base/haps/entry/files/...`。真机结果：① 草稿落字返回 `insertOk:true`、`inserted`，主栏 composer 出现 `R201-PROBE2 草稿落字（独立草稿通道）`（`dist/qa-probe2-draft.json`、`qa-probe2-draft.png`）；② 预编辑探测记录桥仅暴露 4 个方法（`captureInputOverlay`/`captureInputRightAction`/`insertInputOverlayText`/`submitInputRightAction`）、`preeditApiPresent:false`，DOM 合成 `compositionstart/update/end` 已派发且仅 `eventsSeen` 回读、不触达原生 ArkUI TextInput，给出真实中文 IME 真机臂替代断言（`dist/qa-probe2-comp3.json`）；③ 输入目标 `session-5ce32591-ae63-4731-876a-c374d87227d1` 后面板转到该右坞会话并显示 `会话：session-5ce…`（`dist/qa-probe2-dock-panel.json`、`qa-probe2-max2.png`），但面板状态记录未单独导出（仅 UI/DOM 与日志证据）。S5 在重装后的 QA 上调用右坞提交：桥 `capture ok`→`submit accepted`、`ok:true, reason:"submitted", payloadLen:171`，Host 发出 `/api/session/prompt`，但会话无可用 API key 导致发送失败，按语义保留右坞草稿（`dist/qa-probe2-s5submit-newhap.json`）；成功清场仍缺可用 provider/Host。`@local/r205-r201-probe2` 已按插件页卸载并重启核验不在列表；`plugin-imports/r203-dock-probe` 导入源目录因 hdc shell 权限无法删除，保留在 QA 私有数据内。
- **本地隔离 Host 与原包生命周期矩阵（离线）**：`dist/subagents/p2-local-loop-report.md`、`dist/acceptance/20261224-p2-local-loop/`；隔离 Host 可用 `node --expose-internals hostcore/app/main.js` 裸 Node 启动（约 8.5–9.3s 写 `host-ready.json`，读回启动身份/运行时事实/种子开关/插件账本/市场目录）；15 个样本包 14 带 `client.js`、0 带 `node_modules`，7 个在 vm 沙箱装载并 `inject/register`，8 个缺 peer 依赖阻塞，1 个无 `client.js`；本地 `.tgz` 安装不是受支持形态，npm spec 可解析；56 门矩阵本地 47 通过/9 失败（既有失败同退出码）；`--jitless` 本机失败、`dev-host` 无上游核心、koffi/sharp OHOS 绑定加载失败。真机 8 类端到端仍未验证。
- **P1.1 / P1.2 真机补充**：本轮在 3120×2080 最大化浅色下补拍 `g3-plugin-manager-page-light-3120x2080.png`（已纠错覆盖为真实插件列表）、设置模态浅/跟随深、`g1-trigger-menu-root-light`（Add/模型、指令、原版插件命令与原版输入区扩展两条回退入口同屏）、`g2-guide-tab-light`、`g2-files-navigator-light`、`g4-conversation-empty-hero-light`（实为主栏合成空态+右坞 hello-r204，非纯空态）；插件页 `dsh-hooks` 两次 Toggle 日志存在，当前开关为关（结合两次反转推断原态为关，保留）；P1.2 最大化配对清单在 `dist/acceptance/20261222-p1-2-compare/`：9 对 = 7 ok + 2 blocked（M4 宿主设置壳页、M8 空态 Hero 缺 fixture）；新增浅色插件列表 M9 `g3-plugin-manager-light-01` 为 `partial-diff`（均值 5.015、p95 17、超阈值占比 0.04542），报告 `dist/subagents/p12-compare-report.md`。P1.1 标题/别名/图标/禁用态、两条回退入口逐项、长列表/窄窗/实体键盘/IME、多插件卸载刷新仍未全测。
- **验证边界**：未改核心树/配方、未提交凭据/日志；docs/PARITY-AND-PLUGIN-GAPS.md 与 §三矩阵仍为“部分，不勾”，真实一致性与端到端项目均未全部闭环。