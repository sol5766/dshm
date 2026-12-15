---
name: ohos-deveco
description: 端侧 DevEco 命令行（hvigor/devecocli/ohpm）在本机的真实可用性：手机/平板档不可用、PC 档要看是否装了 DevEco Studio 或 CLT。在本会话想执行构建、出包、ohpm 装依赖时先读本技能。
whenToUse: 用户要求在本机构建 HAP/APP、跑 hvigor、用 devecocli 出包或预览、用 ohpm 装依赖时；或 bash 报 `hvigorw: not found`、`env: node: No such file` 时。
---

# 端侧 DevEco 命令行：先判定"这一档到底有没有"

**结论先行**：DSHM 的应用沙箱里**没有** DevEco 工具链。端侧能不能用，取决于
「设备形态」+「这台机器有没有装 DevEco Studio / CLT」两件事，**不是靠猜**。

## 三档判定

| 档位 | DevEco 工具链可用性 | 原因 |
|---|---|---|
| 手机 / 平板（`phone`/`tablet`） | **不可用** | 系统级工具链不随应用分发；随包 ELF 与脚本入口在 `exec` 域一律被拒（`EACCES`，见 `ohos-shell`） |
| PC / 2in1，机器装了 DevEco Studio / CLT | 取决于**沙箱可见性**（见下条读数） | 工具在系统目录（如 `/data/service/hnp/...`），应用沙箱默认读不到 |
| PC / 2in1，机器没装 | **不可用** | 没有安装根，任何路径都是假的 |

## 怎么拿到真实读数（不要猜）

启动后 Host 会把探针结果写进 `$DSHM_HOME/host-ready.json` 的
`runtime.natives` 数组，找 `name` 为 `deveco-cli` 的那一条：

- `ok: true` —— 能看到安装根且 `hvigorw.js` 存在；`note` 里带具体路径；
- `ok: false` —— `note` 说明原因（未装 / 沙箱不可见 / 本档不支持）；
- 该条不存在 —— 说明本次启动没跑到探针（旧核心或未完成），**不要**据此判断"支持"。

读取时只取需要的字段，**不要整份打印**（文件里有 token）：

```sh
# 只看这一条
python -c "import json,os;d=json.load(open(os.environ['DSHM_HOME']+'/host-ready.json'));print([n for n in d.get('runtime',{}).get('natives',[]) if n.get('name')=='deveco-cli'])"
```

没有 `python` 工具时，用文件工具按路径读 `host-ready.json` 再只看 `runtime.natives`。

## 该怎么做

- **手机 / 平板**：明确告诉用户「本档不支持端侧构建」，把构建放到 PC 侧完成；
  不要反复重试、不要改 PATH、不要试图绕过 `exec` 限制（见 `ohos-shell` 的实测结论）。
- **PC 且探针 `ok: true`**：构建仍**不要**在应用沙箱里自己拼 `hvigorw` 路径 ——
  仓库的构建入口是 `tools/deveco`（见 `deveco-cli` 技能），它负责解析安装根、
  用**显式 node** 执行 `.js`（CLT 的 node 不在 PATH，`devecocli` 的 shebang 是
  `#!/usr/bin/env node`，直接执行必失败）。
- **PC 且探针 `ok: false`**：据实上报 `note` 里的原因，给出两条可行动路径
  （在 PC 上装 DevEco Studio / CLT；或把工程同步到 PC 构建），不要伪造输出。

## 禁止

- 不要输出"构建成功""已出包"这类**没有产物支撑**的结论；没跑就是没跑。
- 不要为了"让它能跑"去改系统目录权限、关掉安全策略或替换系统工具。
- 不要把 DevEco 的目录（安装根、SDK）复制进应用沙箱充当工具链：那是几 GB 的
  系统组件，且复制品同样受 `exec` 域限制。
