# 2026-12-19 交接：main 1.2.0 + rc.4 核心已安装，设备为合并后构建

## 当前提交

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

## 设备当前状态

- 设备运行的是 **合并 main + rc.4 的 QA 构建**（1.2.0/1010041），QA bundle `com.dshm.dshmstartupqa`，数据为清空后的干净 profile。
- 用户已明确允许清理该 QA bundle 数据并覆盖安装；不要动其它 bundle。
- 后续 QA 构建必须显式 `DSHM_QA_BUNDLE=com.dshm.dshmstartupqa`（或用户确认的新唯一 bundle）；`tools/qa-identity/apply.mjs` 默认已禁用。

## 下一步（交接后）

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
