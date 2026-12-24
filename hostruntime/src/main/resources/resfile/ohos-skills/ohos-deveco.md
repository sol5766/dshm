---
name: ohos-deveco
description: PC / 2in1 上的鸿蒙应用开发环境（DevEco CLT 的 devecocli / hvigorw / ohpm / hdc、Harmonybrew、登录 shell 环境、签名门禁）。在本会话要创建/构建/签名/安装/调试鸿蒙应用或排查开发环境时先读本技能。
whenToUse: 用户要求在本机创建鸿蒙工程、构建 HAP/APP、跑 hvigor、用 devecocli 出包或预览、用 ohpm 装依赖、用 hdc 安装/查看日志/调试时；或命令报 `hvigorw: not found`、`devecocli: not found`、`env: node: No such file` 时。
---

# PC 端鸿蒙应用开发环境（DSHM，仅 PC / 2in1）

**先分流**：手机 / 平板不支持端侧 DevEco 工具链（系统级工具链不随应用分发，且随包/系统 ELF 在 `exec` 域一律被拒），直接告诉用户「本档不支持端侧构建，请放到 PC 侧」；不要反复重试、不要改 PATH 绕过限制。

PC / 2in1 上，DSHM 会在启动时做两件事（仅 desktop 生效，手机/平板代码路径不变）：

1. 捕获用户登录 shell 环境（`PATH`、`JAVA_HOME`、`DEVECO_*`、`HARMONYBREW_*` 等白名单变量），合并进 Host 子进程环境；
2. 在应用 bin 目录生成运行时包装器：`devecocli`、`hvigorw`、`ohpm`、`hdc`，自动注入 CLT 根 / node / SDK / JAVA 与 `DEVECO_*` 环境。

## 0. 环境门禁（动手前执行）

```sh
command -v node || echo 缺少:node
for t in devecocli hvigorw ohpm hdc brew; do command -v "$t" || echo 缺少:$t; done
devecocli auth status 2>&1 | head -5
```

- `node`、`devecocli`、`hvigorw`、`ohpm` 应能由 PATH 命中；缺失时先看下面的诊断读数，不要自己猜安装路径。
- `hdc` 包装器在 PC/2in1 把 `list targets / shell / file send|recv / install` 接到 DSHM 已授权的本机 hdcd 通道（`hdc -v` 仍回退 CLT 客户端）；`hdc list targets` 会返回本机 `127.0.0.1:<port>` 目标，`devecocli device list/run --skip-build/log/ui` 可直接使用。若本机 hdcd 授权未建立，命令会明确报错，不要伪造 target。
- **签名材料先看**：`devecocli auth status` 不是已登录态时，先停下问用户要签名材料或完成 devecocli 登录，不要先构建再返工。

## 1. 真实读数（不要猜）

启动后 Host 会把探针结果写进 `$DSHM_HOME/host-ready.json`：

- `runtime.toolchain`（PC / 2in1，异步补写，刚启动几秒内可能为空）：
  - `shellEnv`：登录 shell 快照来源与已合并变量；
  - `clt`、`node`、`hvigor`、`ohpm`、`devecocli`：逐个记录 `exists/readable/executable/version/probe/detail`；
  - `devecocli.auth`：`state=logged_in/not_logged_in/error/unavailable`；
  - `sdk`：`apiVersion`、`version`、`source`（兼容 CLT 的 `ets/oh-uni-package.json`）；
  - `brew`：前缀、bin 统计与关键工具逐个可执行性；
  - `hdc`：是否发现开发用命令。
- 只读 HTTP 状态（仅 PC / 2in1 注册，不要求 token）：
  `GET /dshm-pc-env/status`（含 `shellEnv`、`toolchain`、`wrappers`）。
- 手动刷新：`POST /dshm-pc-env/refresh`（要求宿主 token 或同源 UI 请求），会重新捕获 `.zshenv/.zshrc`、重生成包装器并重跑探针。
  也可以在「设置 → 开发环境」点击「刷新环境与探针」。
- 仓库内也提供 `tools/deveco doctor --json`：其 `signature` 字段来自 `devecocli auth status`，`sdk.api` 为 CLT API 版本。
- 旧版 `runtime.natives` 里 `name=deveco-cli` 的条目仍保留为兼容摘要；`ok:false` 时读 `note`，不要当作"支持"。

读取 `host-ready.json` 时只取需要的字段，**不要整份打印**（文件里有 token）。

## 2. 创建 → 构建 → 签名 → 安装 → 调试

1. **创建工程**（路径必须纯 ASCII；不能含中文，父目录也不能含中文）：

   ```sh
   devecocli create --project-path ~/Documents/demo --app-name Demo --bundle-name com.example.demo
   ```

   `Desktop` 目录需要专用权限 `READ_WRITE_DESKTOP_DIRECTORY`；未授权时改用 `~/Documents`，不要硬闯。

2. **构建**：

   ```sh
   cd ~/Documents/demo
   devecocli build --build-mode debug
   ```

   若 devecocli 当前版本不可用，退回 CLT 的 hvigor：

   ```sh
   hvigorw --no-daemon assembleHap --mode module -p module=entry@default \
     -p product=default -p buildMode=debug --analyze=off --parallel --incremental
   ```

   包装器已注入 `NODE_HOME` / `DEVECO_SDK_HOME` / `JAVA_HOME` / PATH，不要手动拼 `/data/service/hnp/...` 路径。

3. **签名**：鸿蒙真机只安装华为调试材料签的 HAP。
   - `devecocli auth status` 非已登录时停下问用户；**不要**解析 `~/.ohos/config` 的 p7b 或反查 cli.js（p12 密码在加密材料库里，确定性失败）。
   - 需要生成材料时使用 `devecocli signature generate`（dev 组加 `--product dev`）；缺设备时补 `--udid <本机 UDID>`，不要猜。

4. **安装 / 启动 / 日志**：

   ```sh
   hdc list targets
   hdc -t <target> install <hap>
   hdc -t <target> shell "aa start -a EntryAbility -b <bundle>"
   hdc -t <target> shell "hilog -x | grep <bundle>"
   ```

   若 `hdc list targets` 为空，先确认设备已开启无线调试并在 DSHM 设备控制中完成 hdcd 授权；不要伪造 target 或安装成功。PC 本机目标由 DSHM hdc 包装器映射到本机 hdcd，首次使用前需已完成设备控制授权。
   同一设备调试可用 `bm install -r -p <hap> <hsp>`（保留应用数据；**绝不 `bm uninstall`**）。
   PC 版 release/beta 已获批 `ALLOW_USE_BM` 与 `LOCAL_DEBUG_OTHER_APPS`，可在设置「开发环境（PC / 2in1）」查看两项权限的实时授权状态；未授权时先如实报告，不要假设命令一定可用。
   DSHM 终端 / Agent 环境已内置 `aa`、`bm` 包装器（`bm install/clean/help`、`aa start/help` 经系统 `cliManager` / `ohos-aa`，`aa force-stop` 经 `appManager`；只读查询与 aa 调试子命令优先走本机已授权的 hdcd shell；**不要绕过包装器直接调 `/bin/aa`、`/bin/bm`**）：
   - `bm install -r -p <hap> [hsp]`（工作区里的 `.hap`/`.hsp`/`.app` 路径会自动暂存到沙箱可见的 `/tmp`，安装后清理）、`bm clean -n <bundle> -c`、`bm help` 可用；`bm dump`（`-a/-g/-n/-l` 等）、`bm get -u`、`bm dump-dependencies` / `dump-shared` / `dump-overlay` 在本机 hdcd 通道可用时按系统 shell 身份执行并返回原生输出。
   - `aa start -a <ability> -b <bundle> [-m <module>] [--ps key value ...]`（`--ps`/`--pi`/`--pb` 支持键值对或 JSON 对象）、`aa force-stop <bundle>`、`aa help` 可用；`aa dump`（如 `-l`）、`aa appdebug`（如 `-g`）、`aa pre-start` 经本机 hdcd 通道执行（`pre-start` 可能被系统权限 10107101 拒绝，属系统限制）；若本机无线调试未开启或 hdcd 授权未建立，包装器会明确提示需要本机 HDC 调试通道，不要伪造成功输出。
   - 包装器依赖 DSHM 前台运行；若报 `dshm-cli-bridge: timed out` / `请确认 ... CliToolBridge`，先检查设置「开发环境（PC / 2in1）」的实时授权以及 `$DSHM_SANDBOX_HOME/cli-bridge/heartbeat`；若报本机 HDC 调试通道未就绪，请确认本机无线调试已开启并在设备控制中完成 hdcd 授权，不要伪造成功输出。

5. **界面调试（仅本工作区构建的应用）**：

   ```sh
   hdc -t <target> shell "uitest dumpLayout -p /data/local/tmp/layout.json"
   hdc -t <target> file recv /data/local/tmp/layout.json "$TMPDIR/layout.json"
   hdc -t <target> shell "snapshot_display -i 0 -f /data/local/tmp/shot.jpeg"
   hdc -t <target> file recv /data/local/tmp/shot.jpeg "$TMPDIR/shot.jpeg"
   ```

   设备侧 `/data/local/tmp` 与本机路径不是同一个目录，必须 `file recv` 回本机再读。

6. **Harmonybrew**：登录 shell 的 `PATH` 已带 `~/.harmonybrew/bin`，直接 `brew` / `node` / `npm` / `pnpm` / `git` 等即可；若 `command -v brew` 失败，检查 `runtime.toolchain.brew` 与 `.zshenv/.zshrc` 的 `brew shellenv`，然后刷新环境。

## 3. 禁止与边界

- 不要输出"构建成功""已出包""安装成功"这类没有产物/命令输出支撑的结论。
- 不要复制整套 CLT/SDK 进应用沙箱；不要修改系统目录权限、关闭安全策略或替换系统工具。
- 不要在手机 / 平板上尝试运行 devecocli / hvigorw / hdc 二进制；这些档位不支持。
- 不要打印 `host-ready.json` 里的 token 或环境变量中的密钥。
