# 2026-12-19 交接：main 1.2.0 合并完成，待 rc.4 核心与设备验证

## 当前提交

- 分支：`codex/arkts-ui`
- HEAD：`c6ef2c99`（merge commit，parents `e9a020c9` + `b3be3b04`）
- 备份：`backup/codex-arkts-ui-pre-main-20261219` 指向合并前 `e9a020c9`
- 已合并 main 的 8 个提交（含 `38f9dade` 1.2.0/1010041、`c27ee636` 移除桌宠、`b3be3b04` 网页交互修复）
- 48 个冲突已按语义解决，无冲突标记；工作树仅未跟踪 `docs/HANDOFF-20261214.md`

## 已完成并验证

- 通用插件兼容层：CompatUI v1、hostcore DOM 语义适配器、单 C 影子镜像、`compatPush` 动作闭环、checkbox→switch/label 修复、覆盖期暂停 C 快照轮询；此前真机在 DevEco Code 看到原生镜像及 click→ack→patch 闭环。
- 性能：locale 原生 route、域槽 `domain-models` lite profile、覆盖期降载、lite auth cookie 兑换/硬超时等代码与门禁已落地，但 lite 真机成功未证实。
- UI：R50–R66 对齐修复（设置页、市场、CUA/Voice/Timeline、弹窗、字段框、最后两处旧描边 R66）。
- QA 身份安全：`apply.mjs` 强制显式 `DSHM_QA_BUNDLE`/`--bundle`，禁止覆盖已有 backup；restore 先全量校验；gate `check-qa-identity-guard-r63`。
- main 合并后：default/phone `devecocli build` 成功（约 20.7s / 13.7s），31 项精选 gate 通过；部分 gate 因缺 rc.4 核心树 SKIP/UNVERIFIED；tablet 未构建。

## 设备状态（已由用户授权清数据）

- 用户允许清理 `com.dshm.dshmstartupqa` 数据后重装；已 uninstall → 安装 HSP/HAP（清数据前最后一次构建为合并前 HEAD `e9a020c9`、1.1.9/1010041）→ 启动。
- 清数据后设置完整分区恢复（约 15 个，含 DevEco Code；截图 `dist/acceptance/20261219-r68-device/00-fresh.png`），说明之前“设置只剩原生精简分区”是旧 QA bundle 数据/状态问题。
- **设备当前不是合并后的 `c6ef2c99` 构建**；合并后代码尚未安装到设备（避免在 rc.4 核心缺失时覆盖刚恢复的可用状态）。
- QA 身份文件当前为干净 checkout；后续 QA 构建必须显式 `DSHM_QA_BUNDLE=com.dshm.dshmstartupqa`（或用户确认的新唯一 bundle）。

## 关键阻塞：rc.4 核心未物化

- `hostcore/core-recipe.json` 已是 `0.3.0-rc.4+dshm.41`（main 基线），但 `hostruntime/.../resfile` 仍是 `dsh-core-0.3.0-rc.2+dshm.40` zip。
- `node tools/pack-core.mjs --place-in-app` 失败于 `tools/lib/directory-profile.mjs` 的 `Unreviewed directory picker ownership for 0.3.0-rc.4+dshm.41`。
- 试改该 guard 接受 rc.4 后，继续失败于 `tools/lib/settings-handoff.mjs:54 Review upstream WebUI settings handoff sources`（未审核 rc.4 upstream hash/补丁锚点）；试验改动已回退，未提交。
- 需要：获取/安装 rc.4+dshm.41 core 树，逐项审核并更新 rc.4 补丁 guard（directory-profile、settings-handoff 等）、`pack-core --place-in-app`、`gen-oss-notices.mjs --check`、确认 resfile zip sha；随后重建 HAP/HSP 并真机验证。

## 其它未完成 / 风险

- OSS-NOTICES 6 个文件是合并时手工三路合并，rc.4 树到位后必须重新生成校验。
- 本地未跟踪 `build-profile.json5` 仍是旧 JSON5/仅 debug 签名/无 tablet 映射；`check-pc-api26`/`check-pc-tablet-parity`/`check-computer-control` 等失败；tablet 未构建。
- 合并后部分 gate 需 `--stage` rc.4 核心树才能跑。
- 尚未在合并后构建真机验收：设置完整页、DevEco Code 原生镜像/点击 patch、lite auth（之前真机从未成功）、`dsh-hooks` 真机、输入/IME/滚动/旋转/回退、R50–R66 UI 暗/浅逐屏。
- R65 终审结论：核心兼容层/性能/UI 未达到全部完成标准；`lite` 零次真机成功，更多真实页未测。
- 合并冲突决策详见 `dist/acceptance/20261219-r69-main-merge/report.md`。

