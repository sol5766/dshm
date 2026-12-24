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

- **就绪口径（r205-p3 修正）**：启动前先记录 `node-output.log` / `dshm-host.log` 的基线文本；拉起后只在本次启动新增的日志内容上匹配 ready 标记，上一轮残留的旧 `READY` 行不再计入。日志被轮转 / 重写时，增量结果带 `truncated` / `rotated` 标记，判读从宽但需人工复核。
- **严格模式**：加 `--strict-ready` 后，基线缺失或日志轮转 / 截断时不把现有内容判成本次就绪（`readySource=baseline-invalid`）。
- **首帧口径（r221-p3）**：端侧 `StartupMarks` 把 S3（`load_content_callback`）与 S3F（页面可见帧回调）连同 `epochMs` 落盘到 `files/dsh/logs/startup/<originMs>-<pid>.jsonl`。采集脚本优先读取最新一轮 JSONL，取最早的 `S_first_frame` 标记相对 `aa start` 墙钟算 `firstFrameDelayMs`（`firstFrameSource=startup-marks-jsonl`）；JSONL 缺失时回退 hilog dump 正则匹配，两者都未命中记 `marker-not-found`，不臆造首帧。报告同时给 `startupMarks` 各阶段延迟对照。
- 记录：进程出现延迟、就绪标记延迟、冷启后管理槽 / 行槽承载面计数。报告内 `readySource`、`readyNote`、`limitations` 标明来源与限制；首帧以 JSONL 打点为准，仍需配合 `snapshot_display` 截图时间戳或录屏帧采样复核，脚本不臆造帧率。

### 3.2 稳态 CPU 与内存

```powershell
node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase steady --duration 20 --interval 250
```

- 稳态：停留首页 / 会话列表，不操作；脚本按间隔采样 RSS 与 CPU，输出均值 / 峰值。

### 3.3 长历史滚动（scroll）

```powershell
node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase scroll --scroll-swipes 10 --duration 20 --interval 250
```

- 脚本通过 `uitest uiInput swipe` 在应用内容区按固定节奏上下滑动，同时采样 CPU / RSS，记录均值、峰值与全部样本。
- 坐标缺省按屏幕尺寸百分比落在内容区中段（x≈0.55W，y 0.72H→0.28H，避开顶栏 / 侧栏边缘）；`wm size` 不可用时回退 2560×1600。可配置项：
  - `--scroll-swipes`：滑动次数（默认 10）；`--scroll-duration`：单次滑动时长 ms（默认 250）；`--scroll-pause`：两次滑动间隔 ms（默认 350）。
  - `--scroll-x1 --scroll-y1 --scroll-x2 --scroll-y2`：覆盖为绝对坐标；`--scroll-width --scroll-height`：覆盖屏幕尺寸。
- 滚动前请先打开一个长历史会话，确保内容区可滚动；峰值 CPU 对应滚动段，帧率仍以帧采样面板复核。

### 3.4 切会话回收

```powershell
node tools/measure-device-perf.mjs --device 7ZU0226403000317 --phase session-switch --iterations 3 --duration 10 --switch-action manual
```

- **脚本不伪造真实切换**：`--switch-action` 标明切换方式。缺省 `manual`（`switchMarker=manual-required`）表示需要人工在设备旁切换到另一个会话；`none` 表示本轮不切换、只做静态采样；`scripted:<id>` 为预留入口，当前同样不驱动切换，不回填虚构的切换结果。
- 每一轮在切换前后各取一次布局并采样稳态，统计四类槽位（`desktopPluginManagerSlot-` / `desktopSessionRowLeadingSlot-` / `desktopSessionRowTrailingSlot-` / `desktopSessionRowActionSlot-`）挂载计数，对比挂载计数回落、轮次间行槽涨幅与 RSS 变化。

### 3.5 产物

JSON 报告落在 `dist/perf/perf-<时间戳>.json`，含各阶段样本、布局计数、冷启日志基线信息、切换标记与门禁判定；布局原始 dump 同目录 `layout-*.json`。滚动阶段报告内含 `scroll`（坐标 / 时长 / 间隔）、`screenSize` 与 `samples` 明细。

## 4. 指标定义与初始判据

阈值为初始基线，需用首份真机剖面校准后再固化为门禁；未达阈值先判读为“待观察”，不直接等同回归。

| 指标 | 定义 | 初始判据（平板） | 采集点 |
|---|---|---|---|
| 冷启首帧 | `aa start` → 端侧 JSONL 首帧标记（S3/S3F `epochMs`）的墙钟；JSONL 缺失时回退 hilog 就绪标记（旧日志基线不计入；首帧需截图 / 录屏复核） | ≤ 2500 ms（二次暖启 ≤ 1500 ms） | 3.1 |
| 稳态 CPU | 空闲期 `/proc/<pid>/stat` utime+stime 折算占比均值 | ≤ 8% | 3.2 稳态段 |
| 滚动 CPU | 长历史滚动段 CPU 峰值 | ≤ 25% | 3.3 滚动段 |
| RSS 增长 | 切会话后 RSS 均值相对上一轮稳态的幅度 | 绝对值 ≤ 15% | 3.4 |
| 行槽承载面 | 单个可见会话行 leading + trailing + action 承载面合计 | ≤ 3 | 3.4 切换后布局 |
| 挂载回收 | 切换 / 离开后隐藏面是否被停表 / 卸载，计数不随重复切换爬升 | 轮次间挂载计数涨幅 ≤ 0 | 3.4 |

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
- 会话切换目前由人工在设备旁完成；`scripted:<id>` 驱动入口预留未实现，真实切换前的布局 / RSS 数据仅作静态对照。
- 滚动坐标缺省按屏幕百分比落到内容区中段；不同分辨率 / 折叠形态需先对照首屏安全区，必要时用绝对坐标参数覆盖。

## 7. 自测与离线门禁

- 采集器纯函数自测（不连设备）：`node tools/measure-device-perf.mjs --self-test`，覆盖日志增量匹配、严格模式判定、样本统计、阈值判定、布局挂载计数、启动标记 JSONL 解析 / 首帧选取 / 阶段汇总。
- 录屏抽帧自测：`python tools/perf/analyze-screenrecord.py --self-test`，覆盖分位 / 掉帧 / 扫光判定与首个内容帧（`firstContentFrame`）索引；`measure-cold-start-frames.mjs --self-test` 覆盖 blackdetect 区间解析与首帧偏移对齐，ffmpeg 优先取 `DSHM_FFMPEG_EXE`，其次 pylibs `imageio_ffmpeg` 二进制，再回退 PATH。
- 离线门禁主跑：`node tools/check-p3-performance-redundancy.mjs`；变异体自检：`node tools/check-p3-performance-redundancy.mjs --self-test`（12 个变异体必须逐条判红）。
- 真机首帧 / 帧率 / CPU / 内存 / 挂载计数 / 回收仍以上述真机剖面为准，离线门禁不能替代真机验收。
