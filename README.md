<div align="center">

<img src="docs/brand/app-icon-512.png" alt="DSHM" width="112" />

# DSHM

**在 HarmonyOS 上自足运行 DeepSeek Harness 的应用**

</div>

DSHM 把 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）的**运行本体**装进一个鸿蒙应用：HAP 内自带 Node 运行时与 dsh 核心树，核心在本机 `127.0.0.1` 上起 Host，应用内的原生 ArkUI 页面就是这个本地 Host 的客户端。

**PC 排障**：若当前环境无法使用 `bm`、`aa`、`hilog`、`hidumper` 或 `hdc`，本应用的状态以 PC「连接诊断」页为准。点「导出日志」可复制应用诊断报告；报告不模拟系统命令，也不代表整机日志。定位工作区请看当前会话的 `pwd`，PC 默认的用户可见目录是 `/storage/Users/currentUser/Download/<包名>/`。

HAP `libs/` 下的 ELF 不能作为命令直接 `exec`。可写目录中的原生库禁止 `dlopen`；正式加载必须使用随包签名的 HAP `libs/` 库。

**它不是 PC 上 dsh 的遥控器**，也不需要在电脑上常驻任何服务：装上即用，数据只在本机应用沙箱内。

**当前版本**：`1.2.5 / 1010047`，端侧核心 `0.4.0-rc.1+dshm.64`（真源分别为 `AppScope/app.json5` 与 `hostcore/core-recipe.json`）。

支持 HarmonyOS 手机 / 折叠屏 / 平板 / 2in1。三端各自独立 HAP（2026-12-01 起，经 AGC 包解析实测）：**`entry` = 2in1**、**`tablet` = 平板**、**`phone` = 手机**，共享 `hostruntime` HSP。三端各自改各自的：平板与手机（移动端）ArkTS 壳保持一致，entry（PC/2in1）不向移动端同步；共性功能三端同步落地。

> 旧"平板不能单独出 HAP（AGC 包解析拒绝拆分）"的口径已作废：2026-11-28 的合并口径（entry=[tablet,2in1]）已被 2026-12-01 三端分离取代并通过 AGC 包解析（successStatus=0）。结构判据见 `tools/check-pc-tablet-parity.mjs` 头注。

> **这是一次平台移植**：把官方面向桌面（Electron）的运行时，搬到 OpenHarmony arm64 上自足运行。
> **两条根本约束**决定了后面几乎所有设计：`jitless ⇒ WebAssembly === undefined`，
> 以及 **execve 受签名域管辖 ⇒ 所有端侧原生二进制必须构建期自签名**。

---

## 为什么需要它：官方没有鸿蒙端

上游 DeepSeek Harness 面向的是**桌面端（Windows / macOS，Electron）与 CLI**。它的运行前提有两条，在鸿蒙应用沙箱里**一条都不成立**：

1. 系统里有可执行的 Node 运行时；
2. 进程能直接 `execve` 任意二进制。

本仓库做的事，就是在官方未覆盖的平台上把这两条前提**逐条补出来**，并提供一个原生宿主：

| 官方形态依赖的前提 | 鸿蒙端侧现状 | 本仓库的补法 |
|---|---|---|
| 系统提供 Node 运行时 | 沙箱内无 Node，且只能执行**自己签名域内**的原生二进制 | 运行时与原生库随包分发（Node、koffi、node-pty、（已移除：语音走系统 Core Speech Kit）、libvips 等），构建期自签名；Host 跑在应用进程内，只监听 `127.0.0.1` |
| 上游直接 `import('undici')` 可用 | 端侧 `jitless ⇒ WebAssembly === undefined`，而 undici 的 HTTP 解析器是 WASM | 增加 `undici` 模块名解析钩子与全局 `fetch` 垫片，**不改上游源码、不改核心树**，由 `tools/check-web-fetch-jitless.mjs` 守着（自带对照实验） |
| 桌面工具链随手可用 | 沙箱里没有可执行文件 | git、Python 3.12、busybox、ripgrep 随包分发并自签名，启动时逐项 `exec` 探测 |
| Electron 提供窗口 / 托盘 / 文件选择器 | 平台是 ArkUI | 由 ArkUI 宿主提供窗口、菜单、托盘、系统文件选择器、剪贴板、通知与多形态布局 |
| 单机单形态 | 手机、折叠屏、平板、2in1 的设备类型不同 | 三个独立 entry HAP：`entry`（2in1）、`tablet`（平板）、`phone`（手机），共用 `hostruntime` HSP；侧载按单设备目录安装，布局形态另由断点判定 |

具体落成四件事：

- **运行时不依赖系统，随包分发。** HAP 内自带 Node 运行时与全部原生库，构建期完成自签名以进入应用签名域。当前 AGC 合并 .app 约 599 MB（2026-12-29 的 1.2.5 / 1010047 + 0.4.0-rc.1+dshm.63 构建，628,929,910 字节（飞书反馈修复版；同日 .62 为 628,926,730 / 628,592,218 / 628,470,550 字节）；此前 2026-12-29 的 1.2.5 / 1010047 + 0.4.0-rc.1+dshm.61 为 628,421,323 字节；此前 2026-12-29 的 1.2.5 / 1010047 + 0.4.0-rc.1+dshm.60 为 628,380,114 字节；此前 2026-12-29 的 1.2.5 / 1010047 + 0.4.0-rc.1+dshm.58 为 628,267,980 字节；此前 2026-12-27 的 1.2.4 / 1010046 为 627,791,034 字节；此前 1.2.3 / 1010045 + dshm.57 为 627,780,744 字节；此前 dshm.54 为 627,376,142 字节；1.2.3 / 1010045 早期为 627,025,665 字节；1.2.2 / 1010045 为 627,025,592 字节；2026-12-25 的 1.2.2 构建为 625,305,830 字节；2026-12-24 的 1.2.1 / 1010043 为 625,223,911 字节；2026-11-06 瘦身后的旧读数 566 MB 已作废），换来"装上就能跑，不必先配环境"。
- **核心树可切换、可回滚。** dsh 核心树以归档形式随包分发，首次启动解包进应用数据目录下的版本仓库（`dsh/cores/<version>`），通过激活事务切换版本，失败可回滚 ⇒ **升级上游 = 换一个核心归档**，App 代码不动。
- **宿主重写，界面不重写。** 界面内容仍是官方 Web 前端；ArkUI 侧只承担平台宿主职责，设计令牌从官方 `--dsw-*` 映射到鸿蒙语义色与系统符号，不做 Web CSS 的像素级翻译——官方主题更新时不需要重做整套界面。
- **上架友好、数据保全优先。** 权限面为 **entry 29 条 / tablet 19 条 / phone 11 条**（entry 与 tablet 自 2026-12-20 起含 `DETECT_GESTURE`、自 2026-12-21 起含 `SET_WINDOW_TRANSPARENT`，均为普通 `normal/system_grant` 权限、无需 ACL；其余含已审批 ACL：`ALLOW_EXTERNAL_NATIVE_CODE`、`FILE_ACCESS_PERSIST`、`CUSTOM_SANDBOX`、`READ_PASTEBOARD`、三个目录读写、`kernel.ALLOW_WRITABLE_CODE_MEMORY` 与 `USE_FLOAT_BALL`；2026-12-15 全盘权限评审通过，`ACCESS_USER_FULL_DISK` 仅 entry/2in1 声明；2026-12-22 起新增 `ALLOW_USE_BM`（`bm` 包管理）与 `LOCAL_DEBUG_OTHER_APPS`（`aa` 调试）两项仅 entry/PC 的已审批 ACL，release Profile 为 `DSHM1222Release.p7b`；2026-12-23 起新增 `EXEC_PUBLIC_CLI_TOOL`（经系统 cliManager 在 HAP token 下执行 aa/bm，normal/system_grant、仅 2in1、无需 ACL）），逐项见 `entry/src/main/module.json5`、`tablet/src/main/module.json5` 与 `phone/src/main/module.json5`；**不接受**任何未获批的受限条目。装机一律 `hdc install -r` 覆盖安装，应用数据原地保留（详见下文「真机数据保全」）。

端侧与官方的逐项对照（哪些对齐、哪些存在边界）由 `tools/check-parity.mjs` 强制维护。

### 已知边界

- **WASM 缺席是可回退的形态，不是全局前提（2026-11-30 起）。** PC / 平板在 ACL `kernel.ALLOW_WRITABLE_CODE_MEMORY` 已授予时走原生 JIT（WASM 可用、原生 fetch/undici）；手机与无 ACL 的 debug/beta 仍以 `--jitless` 启动，此时凡是上游直接 `import('undici')` 的功能都必须走垫片。垫片覆盖由门禁守住，不靠自觉。
- **API 23 手持档不能选择任意系统目录。** HarmonyOS 6.1.0 没有 `FolderSelection`，应用会退到 `Download/<包名>` 专属工作区；2in1 和 API 26 手持档不受影响。
- **浏览器自动化三端可用但后端不同。** PC / 2in1 通过海泰浏览器内置调试接口（CDP 127.0.0.1:9222）驱动，需保持海泰浏览器可用；手机 / 平板使用应用内 ArkWeb 浏览器面。
- **平板与 API 23 仍需真机复验。** 手机和 PC 已覆盖安装验证，不能把两端读数替代缺失设备。
- **A2A 等待平台审核。** 端侧骨架和 AgentCard 已落位，真实协议联调必须等开放平台和应用上线条件满足。

## 平板实时操控（试验功能）

先在「设备与连接」完成无线调试授权，打开要继续的聊天，点左下角的「实时操控」。例如，先在聊天中说「用华为浏览器查一款平板」，操作过程中说「只看官网」来纠正当前步骤，或说「然后打开计算器」把下一件事排到后面。切换聊天不会改变收音目标，换任务时先退出，再从目标聊天开启。

下表对比 [1.2.2 原版平板入口](https://github.com/sol5766/dshm/tree/cc74006b777a78cb6d9ba4f7a4566ea84c42f31b) 与本次改动。平板切到电脑模式后仍使用本机无线调试。

| 操作 | 原版 | 本版带来的变化 |
| --- | --- | --- |
| 边操作边改口 | 支持文字、语音输入和耳机按键听写 | 主动开启后持续收音，悬浮窗显示字幕和操作意图。补充指令沿用当前聊天的历史与模型，用户无需抢回屏幕输入 |
| 说出应用名 | 启动工具需要包名 | 可直接按桌面名称启动。名称不确定时在本机查询，错字、简称和重名会返回候选，不必猜包名 |
| 指向任务栏或图标 | 主要通过控件树定位，图形按钮可能缺少可读标签 | 可查看全屏并放大局部，按图点击系统任务栏。实时操控的侧栏退出按钮受保护，用户仍能手动退出 |
| 在同一页面连续操作 | 点击、按键、输入分别调用，运行命令时反复建立调试连接 | 可一次提交「点击、全选、输入、回车」，复用连接，返回执行步数和新画面。中途改口可拦下尚未派发的动作 |
| 等待界面更新 | 通过重新读取控件确认状态 | 先比较小图，定位或核对具体文字时再读控件。画面稳定只说明界面暂时没有变化 |

**使用提示**　持续收音会接收周围人声。语音识别在本机进行，定稿会发给所选模型。视觉工具可发送含其他窗口的全屏图，调用应用清单工具时模型也可读到应用名称。请先收起私人内容，使用结束后点「退出实时操控」。详见[操作方法和限制](docs/companion-realtime.md)。

## 能力

| 领域 | 说明 |
|---|---|
| **本地核心** | 内置 Node 运行时（自建；PC / 平板在 JIT 权限已授予时开启 JIT，其余按 `jitless`）与 dsh 核心树；Host 仅监听 `127.0.0.1`，随应用生命周期起停 |
| **对话与轨迹** | 对话视图（问答，思考过程折叠在回答上方）与轨迹视图（工具调用、子代理、目标/任务、交付物、错误）分开呈现 |
| **工作区** | 工作区为组、会话挂在组下；可在设备上选择文件夹作为工作区（系统文件夹选择器），并在其中浏览文件 |
| **模型与密钥** | 按提供方管理：API 密钥（只写）、`baseURL` 与模型目录；默认模型与推理强度可选 |
| **插件** | 查看随包插件清单与运行阶段；按行启用/禁用，并可恢复部署默认 |
| **核心版本** | 同时安装多个核心版本，一键**切换 / 回滚**（停旧起新，逐版本校验后激活） |
| **恢复模式** | Host 未启动也能进入的原生恢复页（快捷方式或启动失败页入口）：查看失败原因、导出脱敏诊断、回滚核心、禁用最近插件/重置用户插件行、回到上次可用配置或 3 个检查点、进入安全模式；修改前自动备份 |
| **问题反馈** | DSH 左下角账号菜单的「意见反馈」改为「问题反馈」，打开原生反馈面板：填写 bug 场景、自动带出设备机型与系统版本，自动生成脱敏日志（版本 / 系统信息 / 环境与工具 / 插件情况 / 最近日志）并上传到飞书共享表单 |
| **多语言** | 界面文案跟随系统语言，默认中文 |
| **上架友好** | 权限面 **entry 29 / tablet 19 / phone 11**（全盘、电脑控制、`ALLOW_USE_BM` / `LOCAL_DEBUG_OTHER_APPS` 与 `EXEC_PUBLIC_CLI_TOOL` 仅 entry/2in1 声明；桌宠透明窗权限 `SET_WINDOW_TRANSPARENT` 仅 entry/tablet），由 `node tools/check-permission-surface.mjs` **三端逐条**强制（含顺序与 reason 字符串）；PC / 平板按授权开启 JIT，手机按 `jitless` 运行 |

## 架构

```text
┌─ DSHM（三个 HAP）──────────────────────────────────────────────┐
│  ArkUI 原生页面（客户端）                                       │
│        │  HTTP /api/*        WebSocket /api/remote.mux          │
│        ▼                                                        │
│  端侧 dsh Host（Node 运行时运行在**本应用进程内**）              │
│        │  DSH_HOME = <应用沙箱>/dsh/home（跨版本共享的唯一数据）  │
│        ▼                                                        │
│  核心版本仓库（多个版本可并存，切换 = 停旧 + 起新 + 校验）        │
└─────────────────────────────────────────────────────────────────┘
```

三个独立 HAP（`entry` = 2in1、`tablet` = 平板、`phone` = 手机）共享 `hostruntime` HSP；上图画出的是其中一个 HAP 内的结构。

同进程带来的是**安全语义的简化**：客户端与 Host 走回环，不需要把服务暴露到局域网，也不需要跨设备转发。

### 端侧运行时的硬约束：`jitless` ⇒ 没有 WASM

在手机以及未获 JIT 授权的 PC / 平板上，Host 以 `--jitless` 运行，而 V8 的 `--jitless` 与 `--expose_wasm` **互斥**
（启动即打印 `disabling flag --expose_wasm`），因此端侧 `typeof WebAssembly === 'undefined'`——这是恒定的，
不是配置问题（在 `--jitless` 形态下恒定）。由此推出一条对上游代码的判据：

> **凡是上游直接 `import('undici')` 的功能，在端侧都会失败**，因为 undici 的 HTTP 解析器是 WASM
> （`lib/llhttp/llhttp-wasm.js`）。

已实测证实的一个实例：`dsh-web-fetch-http` 不用全局 `fetch`，而是 `await import('undici')` 自建 `Agent`
再传 `dispatcher`，于是 `web_fetch` 打不开任何网页和 IP，而走本仓纯 JS `node:http` 垫片的 `web_search` 照常工作。
同一核心树、同一个本地 HTTP 服务下，只有 `--jitless` 一个变量就能复现两组结果（有 WASM → 200；
无 WASM → `fetch failed / WebAssembly is not defined`）。

因此新增/升级核心版本时，除了跑既有门禁，还要**搜一遍核心树里对 `undici` 的直接依赖**，并把垫片覆盖率当作一项验收项。

对付它需要**两层**，缺一层就会出现"Host 起来了、模型也能回话，但某个工具静默坏掉"：

| 层 | 做什么 | 不做的后果 |
|---|---|---|
| 全局 fetch 垫片（`fetch-shim.js`） | 用 `node:http/https`（原生 llhttp）重写 `fetch/Request/Response/Headers/FormData` | 调模型就走不通（dsh 调模型就是用 fetch） |
| `undici` **模块名**解析钩子（`undici-shim.mjs` + `undici-loader.mjs`） | 让上游的 `await import("undici")` 拿到同一个垫片，并把 `dispatcher` 翻译成 `lookup` | **`web_fetch` 打不开任何网页**（`web_search` 却正常，因为后者走第一层） |

第二层由 `main.js` 的 `installUndiciNameHook()` 在 `WebAssembly` 不可用时注册；**不改上游源码、不改核心树**。
这条路径由 `tools/check-web-fetch-jitless.mjs` 守着——它自带对照实验：不注册钩子时必须失败（并给出
WASM 因果证据），注册后必须全过，且**跨源跳转仍须被拒**。

## 构建

前置：DevEco Command Line Tools（含 hvigor / ohpm / codelinter / SDK）、JDK 17、Node.js
（仅用于仓库内的构建与检查脚本）、**Python 3**（`tools/sign-tar-elf.py` 用它的 `tarfile`
改写工具链归档——Windows 上只有它能在保住归档内 symlink 的前提下改字节；缺失时
`place-toolchain` 会告警跳过签名，归档仍可用，只是端侧 `git`/`python3.12` 真身继续被执行策略拒绝）。

> **SDK 版本口径**：`compatibleSdkVersion` 为 **`6.1.0(23)`**（2026-10-17 下探）；
> `targetSdkVersion` 为 **`26.0.0`**（API 26 档不带括号）⇒ 产物 minAPIVersion 60100023 / targetAPIVersion 260000026。
> 代价是启用 API 26 的 3 条 ArkUI 行为变更（弹层沉浸材质默认开 / 按钮热区 28→32vp / 内置文本换行优化）；沉浸光感材质**已接入**（`module.json5` 的 `ohos.arkui.UIMaterial.state = enable`，`HarmonyMaterial.IMMERSIVE_ENABLED = true`，2026-10-11 拍板；设备 API < 26 时被平台忽略），另已接入带执行结果的窗口朝向设置。

**构建产物与机器绑定材料**（标注「已入库」的随仓库分发；其余新克隆必须先备齐，否则编不过）：

| 产物 | 路径 | 说明 |
|---|---|---|
| Node 头文件 | `hostruntime/src/main/cpp/node-headers/`（已入库；`phone/src/main/cpp/node-headers/` 另有一份相同副本） | 编 `libdshhost` 只需要它（`libnode` **不参与链接**） |
| 手机 Node 启动快照（可选实验） | `hostruntime/src/main/resources/resfile/node-startup/` | [在隔离的 arm64 手机模拟器上生成](tools/node-runtime/README.md#手机-node-启动快照)，未提供时按原路径启动 |
| 原生库 | `hostruntime/libs/<abi>/` | 运行期需要（含 `libnode.so.147`）；也是"编不编 koffi/flock"的门 |
| git 兼容垫片 | `entry/libs/arm64-v8a/libdshm-gitcompat.so` | 由 CMake 从 `entry/src/main/cpp/gitcompat.c`（**源码在库里**）编出；git 子进程类命令的 `LD_PRELOAD` 垫片 |
| 核心包 | `hostruntime/src/main/resources/resfile/*.zip` | 首启解包出端侧核心树 |
| 工具链归档 | `hostruntime/src/main/resources/resfile/toolchain/`（python、git、bash、tmux、gh、node、npm、pnpm） | 由 `node tools/place-toolchain.mjs` 从 `third_party/` 放置并**自签名**（端侧 execve 只放行带 `.codesign` 的 ELF） |
| 入口脚本 | `hostruntime/src/main/resources/resfile/resources/app/`（生成物，**不入库**） | 由 `node tools/place-host-app.mjs` 从 `hostcore/app/` 生成，构建与 CI 前必须先运行；`node tools/assert-resfile-sync.mjs` 保证生成副本与 `hostcore/app/` 一致 |
| 顶栏按钮 SVG | `entry/src/main/resources/base/media/sidebar_toggle.svg` | 顶栏左上角侧栏开关图标（`Image.fillColor` 按主题着色）。同目录原有的 `fish_logo.svg`（官方鲸鱼）已不在仓库中，`node tools/gen-fish-logo.mjs` 仅保留脚本 |

```powershell
# 1) 打完整体（HAP + 原生库 + 内置核心资源）
# 先由 tools/lib/deveco-home.ps1 解析 DevEco 安装根，再调用当前 hvigorw。
# Windows 开发端可跑 .\tools\update-device.ps1；hdc 随 DevEco Command Line Tools 提供。离线门禁与包结构核验不等于真机验证。
.\tools\update-device.ps1

# 2) 需要重新打包核心树时（素材来自 dist/core/，产物落到应用资源目录）
node tools/pack-core.mjs --skip-install --place-in-app
node tools/place-host-app.mjs

# 2b) 需要重建工具链归档时（放置 + 自签名；会就地改写 resfile/toolchain/ 下的归档）
node tools/place-toolchain.mjs

# 2c) 刷新 README 展示图（由 AppScope 的 background + foreground 合成 512²）
python3 -c "from PIL import Image as I;bg=I.open('AppScope/resources/base/media/background.png').convert('RGBA');fg=I.open('AppScope/resources/base/media/foreground.png').convert('RGBA');I.alpha_composite(bg,fg).convert('RGB').resize((512,512),I.LANCZOS).save('docs/brand/app-icon-512.png',optimize=True)"

# 3) 使用已签名 HAP 覆盖安装（不要 uninstall）
hdc install -r <hap>（hdc 随 DevEco Command Line Tools 提供）
```

## 设计体系：Web 语义 + HarmonyOS 原生表达

**产品语义对齐官方 Web，视觉与交互用 HarmonyOS 原生表达**——不是把 Web 的 CSS 机械翻译成 ArkUI：

| 层 | 落点 | 作用 |
|---|---|---|
| 尺度原语 | `appstate/src/main/ets/ui/Tokens.ets` | `Sp` / `Radius` / `Border` / `Fs` / `Sz` / `Dur`（"有哪些档位"） |
| 语义令牌 | `appstate/src/main/ets/ui/HarmonyTheme.ets` | 角色 → 系统语义资源（`sys.color.*`）+ 排版成套角色 + 层级/动效/触控；**`WEB_TOKEN_MAP`** 逐条映射官方 `--dsw-*` |
| 原生原语 | `entry/src/main/ets/view/NativePrimitives.ets` | `NativeChip` / `NativeCard` / `NativeButton` / `NativeActionBar` / `NativeSectionTitle` + Sheet 参数助手 |

**四条已经定下来的规则**（都是踩过或查证后写的，不是偏好）：

1. **浮层用系统形态**：半模态一律 `bindSheet`（`NativePrimitives.harmonySheetOptions` 统一参数），
   不再手写"整屏 Column + 自制遮罩"。原因：原生 Sheet 自带"非全屏、底层父视图可见"、拖拽关闭、
   遮罩与键盘避让——手写那套要逐个补回来，且必然补不全。
   > 注意 `bindSheet` 是**组件属性**，同一节点只能绑一个。本项目因此用**单一浮层宿主**：
   > 全应用只在根节点挂一次 `bindSheet`，由 `sheetKind()`（**从既有状态派生**，不另立字段）
   > 决定显示哪个浮层、`closeSheet()` 一处复位。这样结构上**不可能同时开出两个浮层**，
   > 复位逻辑也只写一次。
2. **遮罩交给系统**：不再手写 `rgba(...)` 遮罩（35% 黑在深色主题下观感就是错的），全部由原生 Sheet 提供。
3. **图标用系统符号**：`SymbolGlyph` 只支持系统预置资源，**不引入 Web SVG**（这条是 API 约束，不是偏好）。
4. **裸值只许变少**：`tools/check-design-tokens.mjs` 是棘轮门禁，管的是
   `fontSize`/圆角/描边/颜色字面量（含 `rgb()/rgba()/hsl()`——首版漏检过，已补）。

## 仓库结构

| 目录 | 作用 |
|---|---|
| `entry/` | PC / 2in1 壳：ArkUI 页面与视图（含**原生原语** `view/NativePrimitives.ets`）与 PC 专属能力（原生 PTY 终端、电脑控制、托盘） |
| `tablet/` | 平板壳。与 `phone/` 同属移动端，两端的纯共享文件逐字节一致，由 `tools/check-mobile-shell-parity.mjs` 约束 |
| `phone/` | 手机壳（移动端，bash 与终端走 UML） |
| `hostcore/` | 端侧 Host 的入口脚本与 profile（`cordis.patch.yml`）、`fetch` 垫片，以及为绕开"端侧无 WASM"而做的 `undici` 模块名解析钩子 |
| `hostruntime/` | 三端共享的 HSP：核心版本仓库、激活事务、运行时载体（`RuntimePort` → `NodeRuntime`）、原生桥 `libdshhost` 的源码，以及随包资产（`libnode`、工具链归档、核心包） |
| `appstate/` | 客户端状态中枢与投影（会话、轨迹、工作区、设置、凭据、插件、核心视图）。**纯逻辑层**（不 import ArkUI，可在本机直接测）：设计令牌与布局/导航决策（`src/main/ets/ui/` 下的 `Tokens`、`HarmonyTheme`、`Breakpoints`、`LayoutController`、`NavigationController`）、回合与时间线、贴底跟随、输入模态（策略与事实）、工具呈现与改动对照。由 `tools/check-layout-fixtures.mjs` 逐条断言 |
| `platform/` | 系统能力封装（文件选择、剪贴板、通知、窗口记忆等） |
| `dshcompat/` | 与上游协议有关的**全部**事实：端点、参数形状、事件类型与投影键 |
| `hostkit/` | PC 侧可选的桥接服务：托管本地 dsh 进程、局域网发现、配对白名单、隧道接入 |
| `connection/` | 客户端连接层：到本地 Host 的回环 HTTP / WebSocket 连接、鉴权会话与重连退避 |
| `plugins-external/` | 不随包分发的外部插件源码（`dsh-official-brand`） |
| `tools/` | 构建与检查脚本（核心打包、依赖闭包、上架红线、协议往返、死按钮扫描等） |
| `docs/` | 品牌资源（`docs/brand/`），README 顶部图标即 `docs/brand/app-icon-512.png` |

## 设计原则

1. **不 fork、不魔改 dsh**：端侧差异只通过 dsh 自己的组合面（profile / `cordis.patch.yml` / bundle）表达。
2. **JIT 只按平台授权启用**：`kernel.ALLOW_WRITABLE_CODE_MEMORY` 已在 entry 与 tablet 声明并获 Profile 授权，PC / 平板在权限实际授予时开启 JIT，手机与其余情况回退 `--jitless`（这是 `--jitless` 仍然保留的原因）。当前权限面 entry 29 / tablet 19 / phone 11；全盘权限、PC 开发权限（`ALLOW_USE_BM` / `LOCAL_DEBUG_OTHER_APPS`）与 `EXEC_PUBLIC_CLI_TOOL` 仅 entry/2in1 声明；**不新增未获批的受限条目**（声明了也拿不到，反而让整包按 `PERMISSION_ACL_RULE` 拒装）。
3. **界面不撒谎**：失败必须给出下一步；空态说明"可以做什么"；不可用的动作把原因写在旁边，而不是给一个点了没反应的入口。
4. **上游知识只出现在 `dshcompat`**：字段名、端点形状、事件类型集中一处，升级上游时改一个地方。
5. **产品语义跟 Web，视觉与交互用鸿蒙原生**：信息架构与行为对齐官方 Web（对等矩阵逐行登记），
   但视觉不用 Web CSS 的像素级翻译——用系统语义色、系统符号、原生控件（Sheet/菜单）、触控目标与多窗口语义表达。
   这样官方主题更新时不需要重做整套界面。

## 快速开始

### 只想装上用

当前 Beta 交付件在 `dist/beta/DSHM-beta-<版本>-<版本码>-<时间戳>/`（`node tools/build-beta.mjs --combined-app` 产出，含 `SHA256SUMS`）：

```text
DSHM-beta-<version>-<versionCode>-combined-debug.app
```

然后覆盖安装：

```powershell
hdc install -r <当前交付件>（hdc 随 DevEco Command Line Tools 提供）
```

首次启动会解包核心树，期间会显示启动/初始化状态。
下载后请用同目录的 `SHA256SUMS.txt` 校验。

> 该件是 Beta 调试签名侧载包，只用于内测和真机覆盖安装；正式分发走 AGC 发布签名链路。

### 想从源码构建

见上面的「构建」一节。注意**本仓库不含**原生库、核心包、工具链归档与签名材料
（判据见「构建产物与机器绑定材料」表）—— 它们是构建产物或机器绑定材料，不入库；Node 头文件已入库，生成的入口脚本不入库（构建 / CI 前由 `node tools/place-host-app.mjs` 生成）。

## 问题反馈（飞书共享表单收集）

三端 DSH 账号菜单（左下角设置入口）中的「意见反馈」已改为「问题反馈」；PC / 平板的原生账号菜单和手机端 Web 菜单兜底都接入同一个原生反馈面板。点击后不直接打开上游联系表单，而是：

- **原生表单**：问题描述（bug 场景，必填）、设备机型（默认自动填入，可修改）、系统版本（单选，对齐飞书表单选项 `6.1.0` / `6.1.1` / `7.0`，按设备系统版本自动选中）。
- **自动生成脱敏日志**：宿主生成 `dshm-feedback-<时间>.json`，固定包含 `version`（客户端版本、核心版本、profile 等）、`systemInfo`（设备机型 / 系统版本 / 屏幕 / 形态）、`environment`（设备形态、Host 运行时与启动信息、shell 环境）、`tools`（PC 工具链探针、原生依赖、包装器）、`plugins`（用户插件行、profile 依赖、市场状态、启动失败记录）、`logs`（`node-output.log` / `dshm-host.log` / 启动救援日志尾部等）。所有文本统一脱敏 token、cookie、Authorization、密码与用户目录，不含会话消息正文。
- **飞书收集**：宿主用共享表单的匿名访客会话（`shrcnEf3XifGs9zEmw6lczQ2rDr`，字段 `bug场景` / `设备机型` / `系统版本` / `日志文件上传`）上传日志附件并提交表单；端侧不保存任何飞书 App Secret / PAT。同一份日志同时复制到 `Download/<包名>/` 供用户留存。
- **降级**：宿主不可用或飞书提交失败时，面板保留本地日志路径，并可一键「打开飞书表单」手动填写/上传。

接线与载荷形状由 `node tools/check-feedback.mjs` 强制（含飞书字段结构、脱敏、上传/提交协议与三端菜单入口）。

## 原生恢复模式（Host 起不来时的人工入口）

三端都提供「恢复模式」快捷方式（`dshAction=recovery`），启动失败页也会给出「恢复模式」按钮。恢复模式**跳过核心预检与整个 Host 启动链**，只由 ArkTS 直接读写本地文件，因此 Host 崩溃、启动超时或插件把配置写坏时仍然可用：

- **失败原因 / 导出诊断**：读取 `.dshm-boot-failed`、最近的 `boot-fail-*.json`、核心版本与插件行状态；诊断导出为 `Download/<包名>/recovery-export-<时间>.json`，对 URL/JSON 中的 token、密钥、密码、Authorization、Cookie 等做脱敏。
- **回滚核心版本**：调用核心仓库已有的切换/回滚能力，回到上一已安装版本。
- **禁用最近启用的插件 / 重置用户插件行**：只改 `profiles/ondevice/.dshm-plugin-rows.yml`，内置核心行与救援插件行受保护；重置后写回空行文件。
- **上次可用配置 / 检查点**：Host 每次在 `ondevice` 正常就绪且非安全模式时，把声明式配置（`state.json`、profile 的 `package.json` / `cordis.patch.yml` / `.dshm-plugin-rows.yml` / `.dsh-market/state.json`、home 的 `cordis.patch.yml`）写入 `last-good`，并维护 `slot-1..3` 三个轮换槽位；不复制 `node_modules`、会话或工作区。恢复前校验清单版本、文件大小与 sha256，恢复后写 `skip-next-healthy.json`，让下一次健康启动只消费标记而不立刻覆盖检查点。
- **安全模式**：写入 `safe-mode.flag` 后重启，`DshHost` / `NodeRuntime` 注入 `DSHM_SAFE_MODE=1` 并把 `DSHM_HOME` 指向隔离的 `recovery/safe-home`；Host 不读取真实用户配置/插件，也跳过恢复快照写入。恢复页可退出安全模式并重启回正常配置。
- **动作前备份**：所有修改类动作（回滚、禁用/重置插件行、恢复快照、进入安全模式）先把当前配置备份到 `<files>/dsh/recovery/backups/<时间>-<动作>/`；备份失败则动作不执行。

恢复数据统一位于应用私有目录 `<filesDir>/dsh/recovery/`：`last-good/`、`checkpoints/slot-{1,2,3}/`、`backups/`、`exports/`、`safe-mode.flag` 与 `skip-next-healthy.json`。三端接线与 Host 侧轮换/跳过标记/安全模式行为由 `node tools/check-recovery.mjs` 强制。

## 真机数据保全（动手前务必读）

**绝对不要**执行 `hdc uninstall` / `bm uninstall`，或任何删除 `el2` 下用户数据的命令。
真机 `el2`（`files/dsh/home`）里的**会话 / 插件 / 工作区没有任何可用备份通道**
（`hdc` 读不到、`smode` 被拒、`run-as` 不存在），删掉不可恢复。

装机一律用**覆盖安装** —— 它只换 `el1`（代码与资源），不动 `el2`（用户数据）：

```bash
hdc install -r <hap>
```

判据：这条命令会不会碰 `el2`？会，就是禁止的。

## 许可

见 [`LICENSE`](LICENSE) 与 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

本项目是**移植**：把官方面向桌面的 dsh 运行时搬到鸿蒙。`dsh` / DeepSeek Harness 的商标与上游代码版权归其各自所有者，
MIT 许可只授予代码权利，不授予商标、Logo、官方背书或合作关系。DSHM 是独立客户端，
用户可见品牌使用 DSHM 自有标识；上游版权和第三方许可见随包声明。

## 赞赏支持

<table>
  <tr>
    <td align="center"><img src="docs/sponsor/wechat.jpg" alt="微信赞赏码" width="320"><br><sub>微信</sub></td>
    <td align="center"><img src="docs/sponsor/alipay.jpg" alt="支付宝赞赏码" width="320"><br><sub>支付宝</sub></td>
  </tr>
</table>
