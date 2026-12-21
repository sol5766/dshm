# P3 性能与冗余真机测量清单（平板 7ZU0226403000317）

> 对应 `docs/PARITY-AND-PLUGIN-GAPS.md` 的 P3。离线可确认的源码不变量由门禁
> `tools/check-p3-performance-redundancy.mjs` 守住（主跑 + `--self-test` 12 个变异体判红）；
> 本清单只负责在受控平板上采集首帧、帧率、CPU、内存、挂载计数与回收表现，供后续判读与固化阈值。

## 1. 范围与边界

本次审计覆盖四条路径：

| 路径 | 关注的冗余 | 离线门禁锚点 |
|---|---|---|
| 冷启 | 重复扫描 / 重复重建 / 重复订阅；延后任务并发重复执行 | F1 `hostcore/app/startup-work.cjs` 单飞登记 + done/available 守卫 |
| 长历史滚动 | 一次性重建整段历史；行键每次序列化；结构不变前缀行不复用 cell | D1/D2 `DesktopConversationPane.ets` LazyForEach + 行/cell 缓存 + 稳定键 |
| 切会话 | 订阅 / 流未撤销；迟到回调触碰已销毁组件；历史定时器残留 | E1/E2 面板 `aboutToDisappear` 清定时器、撤销 schedule watch；会话模型撤销 follow / 投影流 |
| 插件兼容槽位挂载 / 卸载 | 每行多块 ArkWeb；隐藏镜像页常驻；探测面留在排版流；隐藏保活仍写 enabled(false) | A2/A3 镜像关闭态零 Web / 零订阅；B1–B4 管理槽单共享面、隐藏停表、空态卸载探针；C1/C2 侧栏双闸、空清单不挂载 |

不在本次改动内：版本号、签名、`resfile/`、核心容器、真实数据、AGC 发布。若后续改动 `hostcore/plugins/**`、核心树或核心配方，必须先重打核心容器并检查单容器与资源同步（步骤见工程交接手册）。

## 2. 前置条件

1. 设备已授权并连接：`hdc list targets` 可见 `7ZU0226403000317`。
2. 应用已用 `hdc install -r` 覆盖安装（先 HSP 后 HAP）；不卸载、不清数据、不删 `el2`。
3. 后台无其它重载应用；屏幕常亮、亮度固定；关闭悬浮球 / 录屏等叠加层。
4. 采集脚本只读设备：不调用 `hdc uninstall`、不清除应用数据；`force-stop` / `aa start` 仅在冷启阶段由脚本发起。

> 包名 `com.dshm.dshclient`，入口 `EntryAbility`（见 `entry/src/main/module.json5`、`AppScope/app.json5`）。

## 3. 采集步骤

在工程根执行（`DSHM_HDC` 可指向 `hdc.exe`；缺省探测常见 SDK 路径）：

### 3.1 冷启首帧

```powershell
node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase cold-start --duration 20
```

记录：进程出现延迟、就绪标记延迟（首帧尽力而为，需配合 `snapshot_display` 截图或帧采样面板复核）、冷启后管理槽 / 行槽承载面计数。

### 3.2 稳态 / 滚动 CPU 与内存

```powershell
node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase steady --duration 20 --interval 250
```

- 稳态：停留首页 / 会话列表，不操作。
- 滚动：在长历史会话内上下滚动，脚本按间隔采样；峰值 CPU 对应滚动段。

### 3.3 切会话回收

```powershell
node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase session-switch --iterations 3 --duration 10
```

每一轮在真机上手动切换到另一个会话；脚本在动作前后各取一次布局并采样稳态，对比挂载计数回落与 RSS 变化。

### 3.4 产物

JSON 报告落在 `dist/perf/perf-<时间戳>.json`，含各阶段样本、布局计数与门禁判定；布局原始 dump 同目录 `layout-*.json`。

## 4. 指标定义与初始判据

阈值为初始基线，需用首份真机剖面校准后再固化为门禁；未达阈值先判读为“待观察”，不直接等同回归。

| 指标 | 定义 | 初始判据（平板） | 采集点 |
|---|---|---|---|
| 冷启首帧 | `aa start` → 设备侧持久日志出现就绪标记的墙钟 | ≤ 2500 ms（二次暖启 ≤ 1500 ms） | 3.1 |
| 稳态 CPU | 空闲期 `/proc/<pid>/stat` utime+stime 折算占比均值 | ≤ 8% | 3.2 稳态段 |
| 滚动 CPU | 长历史滚动段 CPU 峰值 | ≤ 25% | 3.2 滚动段 |
| RSS 增长 | 切会话后 RSS 均值相对上一轮稳态的幅度 | 绝对值 ≤ 15% | 3.3 |
| 行槽承载面 | 单个可见会话行 leading + trailing + action 承载面合计 | ≤ 3 | 3.3 切换后布局 |
| 挂载回收 | 切换 / 离开后隐藏面是否被停表 / 卸载，计数不随重复切换爬升 | 轮次间挂载计数涨幅 ≤ 0 | 3.3 |

### 手动复核项（脚本不臆造帧率）

- **首帧**：冷启后到首个可读会话/首页画面的时间，与截图时间戳对齐。
- **帧率**：用帧采样面板（既有 desktop frame sampler）观察滚动段是否掉帧；记录最低帧与平均帧，不在脚本内估算 FPS。
- **挂载计数核对**：布局 dump 中 `desktopPluginManagerSlot-*`、`desktopSessionRowLeadingSlot-*`、`desktopSessionRowTrailingSlot-*`、`desktopSessionRowActionSlot-*` 的节点数；隐藏 / 归档会话行不应贡献承载面。
- **回收核对**：离开会话、归档、切到另一个工作区后，上一轮行槽节点是否消失；重复切换 3 轮，计数不应单调上涨。

## 5. 回归判读

- 冷启首帧、稳态 / 滚动 CPU、RSS 增长、行槽计数、挂载回收六项任一越线，先对照离线门禁 `check-p3-performance-redundancy.mjs` 主跑与自检是否通过，再回到对应路径查重复扫描 / 重建 / 订阅 / 多余承载面。
- 真机数据与离线结论冲突时，以设备剖面为准并记录差异；不要为压指标删除必要的原生兜底或可访问性挂载。
- 采集报告随结论追加到 `.workbuddy/memory/YYYY-MM-DD.md`，注明设备、版本、未验证项与既有失败。

## 6. 未覆盖 / 待后续

- 真实 ArkWeb 控制器数量无法从布局直接读出；当前以承载面节点数代理，最终以调试态 WebView 计数 / 内存剖面复核。
- 长历史极限长度（数百轮）与超长文档的滚动帧率，需在真机造数后复测；离线只守住结构身份与复用缓存。
- 镜像隐藏页面的保活与回收时长，待真机对照 R53 既有门禁做剖面确认。
