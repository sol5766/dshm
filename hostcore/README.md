# hostcore —— 端侧 dsh 核心的构建期事实来源

> 这个目录**不是** ArkTS 模块（没有 `oh-package.json5`），它是**打包期**的数据与配方。
> 运行期的 ArkTS 代码在 `hostruntime/`；本目录由 `tools/pack-core.mjs`（核心配方与 profile）和 `tools/place-host-app.mjs`（`app/` 入口脚本）读取。

## 内容

| 文件 | 作用 |
|---|---|
| `core-recipe.json` | **唯一事实来源**：核心版本、平台（openharmony/arm64）、把硬原生依赖别名到鸿蒙移植版的 overrides、裁剪规则、必需原生产物清单 |
| `profile/ondevice/package.json` | 端侧 profile 的组合（`dsh.profile.bundles` = base + web-app，`patchReload: startup`） |
| `profile/ondevice/cordis.patch.yml` | 端侧 profile 的 patch 层：登记 DSHM 插件行并覆盖 dsh 组件配置。每次启动按种子重新播种，用户自定义行保留（种子与合并逻辑在 `app/dshm-user-rows.js`） |
| `app/` | 端侧 Host 的入口脚本（`main.js`、`fetch` 垫片、`undici` 解析钩子、插件安装器等）。由 `tools/place-host-app.mjs` 同步到 `hostruntime/src/main/resources/resfile/resources/app/`，两处须逐字节一致（`tools/assert-resfile-sync.mjs`） |
| `plugins/` | 随包的 DSHM 插件（`dshm-vm-bash`、`dshm-boot-rescue`、`dshm-market-bridge` 等），随核心树打包 |

## 终端与 Agent 命令

侧栏终端和 Agent 普通命令共用一次选择。PC 优先探测 `/usr/bin/zsh`，手机和平板优先探测随包 Bash。探针验证解释器版本、管道和外部 grep 的回显，避免把转发到 ash 的垫片识别成 Bash。

1. 优先使用通过探测的原生 Bash 或 zsh，侧栏默认打开对应的 PTY。
2. 原生环境不可用时使用支持 hostfs 的 UML。工作区尚未授权时仍需授权。
3. 缺少可用的 UML 组件时尝试系统 sh，直接启动失败再探测 toybox。sh 和 zsh 对 Bash 专用语法的支持有差异。

本机 Shell 使用应用自身权限，适用于用户打开的终端和已获完全访问权限的 Agent。手机和平板的工作区写入仍需 UML 隔离，PC 保留原有应用沙箱策略。不会将命令转交无线调试，也不会在命令失败后自动换 Shell 重跑。

准备好对应版本的 `dist/core/work` 后，运行 `node tools/check-pc-shell-menu.mjs` 可用核心包的侧栏和终端控制器检查默认启动、手动选 Bash 和用户配置保留。

## 用法

```sh
# 物化 + 裁剪 + 校验签名 + 打包（约 5 分钟，主要花在 npm install）
node tools/pack-core.mjs

# 只重打包（复用已有 node_modules，秒级）
node tools/pack-core.mjs --skip-install

# 产物
# 产物（放 dist/ 而不是根 build/：根 build/ 属于 HarmonyOS 构建，devecocli build 会清掉它）
#   dist/core/dsh-core-<ver>-openharmony-arm64.zip     ← 随应用分发的容器（zip，见 D6 §4.2 R5）
#   dist/core/dsh-core-<ver>.manifest.json             ← 版本/体积/条目数/sha256/原生签名清单
#
# 加 --place-in-app 会把 zip 复制到 hostruntime/src/main/resources/resfile/（随共享 HSP 分发；该文件不入库）
node tools/pack-core.mjs --place-in-app
```

`build/` 已被 `.gitignore` 忽略：**分发产物不进版本库**，进版本库的是"如何生产它"。

## 为什么是这些选择（都有实测依据）

| 选择 | 依据 |
|---|---|
| `npm install --os=openharmony --cpu=arm64` | 让 npm 按鸿蒙平台解析依赖，宿主（Windows）也能物化出端侧形态 |
| `overrides` 别名到 `@ohos-ports/*` | dsh 的 `node-pty` / `koffi` / `sharp` 是**硬**原生依赖，缺失会让 dsh 的 `boot()` 直接 `exit(1)`（fail-loud，见 D6 §5） |
| 裁剪非鸿蒙二进制 | `koffi` 一个包自带 19 个平台的 `.node`；裁剪后解包体积 292.8 MB → 207.3 MB |
| 校验 `.codesign` | 鸿蒙商用版拦截未签名 ELF；**只有 `.note.ohos.ident` 不算已签名**（实测对照见 D6 §4.2 R4） |
| 容器用 zip | 鸿蒙侧只有 `@ohos.zlib.decompressFile`（zip），没有 tar/gzip 等价 API |
| 自带最小 zip 写入器 | 避免依赖外部 `zip` 工具；固定时间戳 ⇒ 同输入产出逐字节相同的包。已用独立的 .NET `ZipFile` 读取器交叉验证（28982 条目一致、内容往返正确） |

## 已知的、尚未处理的事（不要当成已完成）

- **`--ignore-scripts`**：目标平台的原生模块 postinstall 在宿主上跑不了，所以跳过。若某个包依赖 postinstall 产物，需要在配方里显式补。
- **硬原生依赖的版本约束**：`koffi`、`node-pty` 等通过 `core-recipe.json` 的 `overrides` 固定到鸿蒙移植版；升级核心版本时须重新核对它们的版本约束与 API 兼容性。
- **裁剪清单**：`node-pty/scripts`、`node-pty/third_party` 等按 `prune` 规则裁掉；调整裁剪规则后必须在设备上冒烟，静态判断不足以确认。
- **签名校验**：打包期只确认 ELF 带 `.codesign` 签名段；签名与 HAP 签名链是否匹配，由装机后的真机加载确认。
