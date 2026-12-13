---
name: deveco-cli
description: DSHM 仓库内的 DevEco 命令行统一入口（tools/deveco）。在需要 hvigor 构建、devecocli 出包/预览、ohpm 依赖、或确认本机 DevEco/SDK 装在哪时使用；不依赖 PATH 里有 node。
whenToUse: 要跑 hvigor / devecocli / ohpm、要看 DevEco 安装根与 SDK API 级别、或构建报「找不到 node / 找不到 hvigor」时。
---

# DevEco 命令行统一入口（`tools/deveco`）

**先读这一条**：本仓所有 DevEco 相关命令都走 `tools/deveco`，**不要**自己拼
`/data/service/hnp/...`、`D:\Program Files\Huawei\DevEco Studio`、`~/.deveco/bin/devecocli`
这类绝对路径。装机目录会变（换盘、CLT 升级、换机器），写死路径的脚本当场失效。

## 为什么不是直接敲 `hvigorw` / `devecocli`

- 鸿蒙 PC 的 CLT 自带 node，但**不在 PATH**；`~/.deveco/bin/devecocli` 的 shebang 是
  `#!/usr/bin/env node` ⇒ 直接执行必然是 `env: node: No such file or directory`。
- hvigor 启动脚本同样要求 `NODE_HOME` 或 PATH 里有 node。
- ⇒ `tools/deveco` 先解析安装根、node、组件路径，再**显式用 node 执行 .js**，
  子进程环境里注入 `PATH/NODE_HOME/DEVECO_SDK_HOME/JAVA_HOME`，调用方什么都不用准备。

## 常用命令

```sh
./tools/deveco doctor              # 只读体检：安装根 / node / hvigor / devecocli / ohpm / sdk / java
./tools/deveco doctor --json       # 同一份信息，供脚本消费
./tools/deveco which node          # node|hvigor|devecocli|ohpm|sdk
./tools/deveco env                 # 输出可 eval 的环境变量（--ps 给 PowerShell）
./tools/deveco hvigor --version            # hvigor 原样参数转发
./tools/deveco devecocli --version         # devecocli 原样参数转发
./tools/deveco devecocli build --product default --build-mode debug
./tools/deveco ohpm -v
```

退出码：`0` 可用；`2` 参数错；`3` 环境不满足（找不到安装根 / node / 组件）；`1` 内部错误。
**`3` 不是构建失败**，是「这台机器没有可用的 DevEco」——据实上报，不要重试、不要自己猜路径。

## 纪律

- 构建、签名、安装、发布一律是**显式动作**：`deveco` 只转发参数，不做任何隐式行为，
  也不打印 `.env` 里的 token/口令。要不要跑、跑哪个 product，由用户拍板。
- 出包请走仓库既有脚本（`tools/build-agc.mjs`、`tools/build-beta.mjs`），它们内部
  仍经 `tools/lib/deveco-exec.mjs` 解析命令；不要绕过它们直接调 hvigor 出交付件。
- `doctor` 报 `ok=false` 时先看 `errors`；`warnings` 里的 SDK API 级别不匹配是提示，
  不是失败——但出包前要确认 `targetSdkVersion` 在 `sdk.levels` 里。
- 本机没有 DevEco（例如 CI 的 Linux runner、手机/平板上的应用沙箱）时 `doctor` 会
  如实返回 `ok=false` 且 exit 3：**这是正确答案**，不要为了「让它绿」去改判据。

## 相关门禁

- `node tools/check-deveco-cli.mjs`：`doctor` schema / 退出码 / 候选顺序不许漂移。
- `node tools/check-deveco-paths.mjs`：`tools/` 下再写死安装根就判红。
- `node tools/check-deveco-skill.mjs`：本文件（单源）与各 Agent 技能根的副本必须逐字一致。
