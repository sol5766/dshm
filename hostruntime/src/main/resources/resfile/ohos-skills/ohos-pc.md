---
name: ohos-pc
description: HarmonyOS PC 设备实况（设备形态、个人磁盘入口、存储与权限边界）。在本会话目标为 HarmonyOS PC 设备时阅读。
whenToUse: 用户提及"鸿蒙设备/个人磁盘/大小屏/沙箱"时；建模设备存储前先读本技能。
---

# HarmonyOS PC 设备实况（DSHM）

先按本次运行的 `DSHM_DEVICE_FORM` 确认设备形态。以下路径描述 HarmonyOS PC 的宿主文件系统。
模型在执行任何"本机操作"前，先对照本文件核对事实，避免使用不存在的能力。

> **适用范围（先确认本会话是哪一档）**：本技能描述 **PC/2in1 档**（`deviceType=2in1`）。
> DSHM 也跑在 **手机 / 平板档**（`deviceType` 为 `phone`/`tablet`）上，两档的**可执行性判据不同**：
> 本档"沙箱内 ELF 可执行"这一条**不适用于**手机 / 平板档。若本会话并非 PC，请以
> `ohos-shell.md` 的三档口径与 `docs/104` 的真机读数为准。

## 设备与存储

- **个人目录一律在 `/storage/Users/currentUser/` 下**（`Documents` / `Download` / `Desktop` 等），这是本机实测存在的一层。
  例如，图片目录是 `/storage/Users/currentUser/Images`。不要假定另外挂载了媒体目录或云盘。
  读写仍受授权范围限制；本应用自己认领的 `Download/<包名>/` 是唯一稳定的发布落点（见下条）。
- 应用沙箱：DSHM 只能自由读写自己的沙箱目录（HOME）。公共目录按**包名归属**：属于本应用的 `Download/<包名>/` 可直接按路径读写，其它包名的目录会被系统拒绝。
- 工作区就是本应用认领到的 `Download/<包名>/`，**按路径**直接读写（相对会话 cwd，或普通绝对路径 `/storage/.../Download/<包名>/...`）——没有"同步到沙箱副本"这回事。写不进时的三步顺序（工作区 → 沙箱 → `publish` 发布）见 ohos-workspace.md。

## 权限与安全
- 涉及系统状态（重启、删除、配置修改）的命令先确认影响范围，读取选明确"看"优先。
- **符号链接/硬链接：本档（PC/2in1）实测允许**（2026-10-05 真机：`ln -s` 成功；hardlink 两文件 inode 相同）。
  但**不要**据此假定所有档位都允许 —— 手机档此前的探针结论是禁止（`EACCES`），且跨目录搬运/解包等
  场景仍可能被系统拒绝 ⇒ 能复制就别建链接（优先 `cp` 语义或 `busybox` 工具），不要把链接当多命令之间的
  传递手段。

## 常用适配
- 在当前执行环境中用 `command -v` 查询工具位置。系统终端、应用 Host 和 guest 的 PATH 与目录授权各自独立。
- 在应用 Host 中用 `pwd` 确认当前工作区，用 `$DSHM_SANDBOX_HOME` 定位应用私有目录。需要读取工作区以外的个人文件时，请用户通过文件选择器授权或将文件放入工作区。
- PC Host 实测可写的个人子目录包括 `data`、`Images`、`Music` 和 `Videos`。`Documents`、`Desktop` 和 `Download` 根目录可能返回 `EPERM`。以会话 cwd 和实际读写结果为准，完整目录表见 `ohos-workspace.md`。
- 在 ondevice Host 的 `$DSHM_HOME/host-ready.json` 中只读取所需的 `runtime` 字段，避免输出含 token 的整份文件。`runtime.natives.bundle-dlopen` 记录随包签名 HAP 原生库的正式加载结果；正式加载必须来自 HAP `libs/`，不能从可写数据目录 `dlopen`。`sandbox-dlopen` 仅记录数据目录 `pty.node` 的诊断探测结果，不代表受支持的加载方式；默认 `ok: null` 表示未探测，设置 `DSHM_PTY_DLOPEN_PROBE=on` 后启动 Host 可实测。验证终端能否启动请查看 `pty-spawn`。检查 Python 桥可访问本次启动的 `baseUrl` 下的 `/dshm-python/status`。bash 输出截断时，可用宿主文件工具按返回的 spill 路径分段读取全文。
- 若 `bm`、`aa`、`hilog`、`hidumper` 或 `hdc` 在当前环境不可用，如实报告未取得该项结果，不模拟命令或输出。本应用的诊断以 PC 诊断页为准；点击「导出日志」可将报告复制到剪贴板，它不是系统日志。
- 用户要反馈问题时，使用 DSH 账号菜单（左下角设置入口）的「问题反馈」：原生面板只在本地生成脱敏日志 `dshm-feedback-*.json`（含版本、系统信息、环境与工具、插件情况、最近日志），副本保存在 `Download/<包名>/`；面板提供「打开飞书反馈表单」按钮，问题描述/设备机型/系统版本和日志附件由用户在飞书表单中自行填写上传。宿主接口为 `/dshm-feedback/{status,prepare}`（仅回环 + host token）；不要直接暴露 App Secret/PAT，也不要伪造已提交结果。
- Host 起不来时不要手删 `files/dsh` 数据：三端都提供「恢复模式」快捷方式（`dshAction=recovery`）和启动失败页入口，恢复页不启动 Host，只做本地修复（查看 `home/.dshm-boot-failed` / `boot-fail-*.json` 原因、导出脱敏诊断到 `Download/<包名>/recovery-export-*.json`、回滚核心、禁用最近插件/重置用户插件行、回到 `dsh/recovery/last-good` 或 `checkpoints/slot-{1,2,3}`、进入安全模式）。所有修改前会备份到 `dsh/recovery/backups/`；安全模式使用隔离的 `dsh/recovery/safe-home` 且不读用户配置、不写快照。排查恢复文件时优先读 `dsh/recovery/` 下的 `last-good` / `checkpoints` 清单，不要把含 token 的 `host-ready.json` 整份输出。
- PC 版已获批 `ALLOW_USE_BM`（`bm` 安装/更新/查询/清缓存）与 `LOCAL_DEBUG_OTHER_APPS`（`aa` 启动/停止本机 Ability 调试），可在设置「开发环境（PC / 2in1）」查看实时授权读数；`bm` 覆盖安装仍保留应用数据，绝不执行 `bm uninstall`。
- 本机终端 / Agent 里的 `aa`、`bm` 是 DSHM 包装器（`bm install/clean/help`、`aa start/help` 经系统 `cliManager` / `ohos-aa`，`aa force-stop` 经 `appManager`；只读查询与 aa 调试子命令优先走本机已授权的 hdcd shell）：支持 `aa start -a <ability> -b <bundle>`（含 `--ps` 等参数）、`aa force-stop <bundle>`、`aa help`、`bm install -r -p <hap> [hsp]`（工作区文件会自动暂存到沙箱可见目录）、`bm clean`、`bm help`；`bm dump / bm get -u / bm dump-*`、`aa dump -l / aa appdebug / aa pre-start` 走本机 hdcd 通道返回原生输出（`pre-start` 可能因系统权限 10107101 被拒，属系统限制）。PC/2in1 的 `hdc` 包装器把 `list targets / shell / file / install` 映射到本机 hdcd 目标 `127.0.0.1:<port>`，`devecocli device list`、`devecocli run --skip-build`、`devecocli log/ui` 可直接使用。不要绕过包装器直接调 `/bin/aa`、`/bin/bm`；包装器报桥超时先检查设置「开发环境（PC / 2in1）」授权与 `$DSHM_SANDBOX_HOME/cli-bridge/heartbeat`；报本机 HDC 调试通道未就绪时检查无线调试与设备控制 hdcd 授权。
- `run_code` 以当前会话的预设和工具列表为准。`standard` 只支持有限算术或返回字符串；`ptc` 才支持通过绑定的工具编排操作。`return "ok"` 在两者中均可用，不能据此判定 PTC 已启用。PTC 不是文件系统沙箱：代码没有 Node API，但可调用的绑定工具按各自权限策略执行文件操作。
