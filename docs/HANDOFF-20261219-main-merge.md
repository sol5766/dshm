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

