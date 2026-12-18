# dshm-webcompute — ArkWeb 计算视图（superfast_js）

Dshm 的 Node 是 `--jitless` 的（不申请 JIT 权限），所以纯 JS 数值代码在宿主里很慢。
本插件把 agent 代码送进应用内一个**独立的、JIT 可用的 ArkWeb 页面**执行，并把
`console` 输出与完成值回传成 `superfast_js` 工具结果。

> **验证范围（先说清楚）**：只在**手机**真机上跑通过；用于真机的包来自**另一套
> 构建环境**，不是本仓 `tools/node-runtime` 的产物；**2-in-1 未验证**。
> 详见文末「验证状态」。

## 架构

```
agent
  └─ superfast_js(code, timeout_ms)          [host plugin, lib/index.js]
       └─ service.run()                     [lib/server.mjs]
            ├─ GET  /next?token=...         长轮询取任务（20s，204=无任务）
            └─ POST /result?token=...       页面回传结果

ArkTS (entry/src/main/ets/common/ComputeView.ets)
  └─ 1×1 Web  ←  http://127.0.0.2:<port>/page?token=...
        └─ 计算页（lib/page.mjs）
             ├─ fetch /next
             ├─ Blob Worker 执行 code（AsyncFunction，console 捕获）
             └─ fetch /result
```

**ArkTS 只负责容器**：读 `<filesDir>/dsh/home/webcompute-ready.json`，把 URL 放进
一个 1×1 的 `Web`。没有 `runJavaScript`、没有 `javaScriptProxy`、ArkTS 侧没有任务
队列——任务与结果都在页面 ↔ 宿主插件之间完成。因此宿主侧可以在 Linux 上完整测试
（`tools/check-webcompute-bridge.mjs`）。

## 工具契约

```
superfast_js({
  code: string,          // async function body；允许 top-level await / return
  timeout_ms?: number    // 100..120000，默认 30000；超时 terminate worker
}) -> {
  output: string,        // console.* 捕获，≤64K
  completion: string,    // 完成值摘要，≤4K
  truncated: boolean,
  duration_ms: number,
  engine: string         // ArkWeb UA
}
```

## 安全边界（如实写）

- 计算页是 **127.0.0.2 的独立 origin**，不共享 127.0.0.1 上 DSH UI 的 cookie；
  CSP `default-src 'none'; connect-src 'self'` 禁止外网与任意 fetch。
- 它是**便利边界**，不是敌意代码沙箱：agent 代码能读自己的页面、能消耗 CPU；
  超时只能 terminate Worker，不能中断同步循环以外的原生调用。
- 每个任务新建一个 Blob Worker；页面崩溃/重载时任务失败，下一次轮询恢复。
- 没有文件系统访问；媒体（Canvas）是后续独立入口，不复用本页的文件权限。

## 渲染进程隔离

`EntryAbility.applyWebMemoryProfile()` 把 ArkWeb 设为
`RenderProcessMode.MULTIPLE`（2026-12-02 从 SINGLE 改来）：计算页与 DSH UI
各一个渲染进程，计算页的崩溃/死循环不会带走 UI。代价是每个 Web 一个渲染进程；
`onMemoryLevel` 的 `trimMemoryByPressureLevel` 仍是兜底，真机读数落
`files/diag-mem`。

## 测试

```bash
node tools/check-webcompute-bridge.mjs
```

无设备、无 DSH：模拟计算页的 `/next` → `/result`，断言工具结果、超时/未连接路径。

## 验证状态（如实记录）

- **手机真机：通过。** HarmonyOS 7 手机；`superfast_js` 正常返回，8M `Float64Array`
  求和 12.7 ms、sqrt-sum 15.5 ms。
- **构建环境：不同，不能直接外推。** 上述真机包不是按本仓 `tools/node-runtime`
  的口径构建的（版本矩阵与混合 clang 18 的说明见该目录的构建文档）。换用本仓
  脚本重建后，同一批用例需要重跑，上列数字只代表那次构建。
- **2-in-1：未验证。** 没有在 2-in-1（PC / 平板二合一）上跑过；
  `RenderProcessMode.MULTIPLE` 与 1×1 常驻 Web 在该形态下的行为未知。
- **自动化门禁只覆盖宿主侧。** `tools/check-webcompute-bridge.mjs` 断言的是
  `/next` → `/result` 协议与超时/未连接路径，不覆盖 ArkWeb 真机行为；
  真机结论只能由设备用例给出。

## 打包

- `tools/pack-core.mjs` 的 `DSHM 自带插件` 清单已登记本目录；
- `hostcore/profile/ondevice/cordis.patch.yml` 的 `⑰` 行插入 `webcompute`；
- ArkTS 容器在 `entry/src/main/ets/common/ComputeView.ets`，由 `pages/WebApp.ets`
  的根 Stack 最后挂载（1×1，`zIndex(1000)`，`opacity(0.01)`）。
