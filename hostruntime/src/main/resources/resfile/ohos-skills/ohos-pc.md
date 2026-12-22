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
- PC 版已获批 `ALLOW_USE_BM`（`bm` 安装/更新/查询/清缓存）与 `LOCAL_DEBUG_OTHER_APPS`（`aa` 启动/停止本机 Ability 调试），可在设置「开发环境（PC / 2in1）」查看实时授权读数；`bm` 覆盖安装仍保留应用数据，绝不执行 `bm uninstall`。
- `run_code` 以当前会话的预设和工具列表为准。`standard` 只支持有限算术或返回字符串；`ptc` 才支持通过绑定的工具编排操作。`return "ok"` 在两者中均可用，不能据此判定 PTC 已启用。PTC 不是文件系统沙箱：代码没有 Node API，但可调用的绑定工具按各自权限策略执行文件操作。
