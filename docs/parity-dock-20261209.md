# 右侧坞与预览：ArkUI ↔ WebUI 逐项复核（2026-12-09）

> 范围：12-07 阶段审计里「右侧坞面板与预览」域的 14 条差异（`原生ArkUI与WebUI差异审查-阶段性-20261207.md` §2.1）。
> 口径：逐条对照 **当前工作树**（`codex/arkts-ui`）与随包 WebUI 源码（`dist/core/work/dsh-core-0.2.3-alpha.2+dshm.1/node_modules/@deepseek-ai/`）。
> 结论只写代码里查得到的，不引用历史报告的自述。

## 结果表

| # | 差异 | 当前状态 | 证据 |
|---|---|---|---|
| 1 | 文件树缺逐目录状态 | **已对齐** | `DesktopFileNavigator.ets:15-38` 定义 loading / failed / empty / emptyHidden / truncated 五种 note；`DesktopFilesPane.ets:1691-1696` 逐条映射到资源键 |
| 2 | 预览不能按行号定位 | **已对齐** | `DesktopFilesPane.ets:285` `previewPageStart(line)` 居中换页；`DesktopFileCodePreview.ets:88-104` 滚到目标行并 600ms 保持 + 1400ms 淡出 |
| 3 | 文本预览分页模型不同 | **已对齐（累计追加）** | `onReachEnd` 滚到底自动续读（WebUI `TextPreview.tsx:384-385`）；面板侧 `previewText` 累加正文、`previewFirst` 保持首行号；视图侧新增 `DesktopFileCodeData.append()`，用 `onDataAdd` 增量插入而不是 `onDataReloaded`，滚动位置不被拉回顶部。到底判定改用宿主回执的 `eof`；末尾正好整页时再请求会返回空页，用 `previewEnded` + 空页保护避免清空正文。换文件/跳行/刷新/上一页仍走替换并重置累加 |
| 4 | diff 无语法高亮 / 无截断提示 / 无悬停预览 | **已对齐** | 截断：`DesktopChangesPane.ets` 的 `truncatedCount` + `desktopReviewDiffTruncated`；高亮：`highlightRows()` / `tokensFor()` 按文件语言上色（WebUI `FileDiff.tsx:224`）；悬停预览：`DesktopArtifactsPane.ets` 的 `ChangeHoverCard`（`onHover` + `bindPopup`，列出文件名与前 8 行，二进制/超大不弹），对齐 `ChangedFiles.tsx:79-80` 的 `HoverCard variant="preview"` |
| 5 | 轨迹总览时间轴缩水 | **已对齐** | `DesktopTrajectoryPane.ets:14` 三泳道投影，`:95` 缩放与中心，`:184` 泳道归属按 WebUI `timeline.ts:51` |
| 6 | 内置浏览器无沙箱开关 | **不实施（上游契约允许）** | WebUI 的沙箱是**可选的 iframe 嵌入策略**，不是进程沙箱（`BrowserFrame.ts:23` 原文 "Optional iframe policy control, not an Electron process-sandbox switch"）；`BrowserFrame.ts:19-20` 明确 `sandboxEnabled: boolean \| undefined`，"provider 不暴露该控件时为 undefined"，`BrowserController.ts:132` 也是 `if (sandbox !== undefined)` 才下发。原生 ArkWeb 不是 iframe、没有 `frame.sandbox`，按同一契约就是 `undefined` ⇒ 不该渲染开关。侧载页面仍受原生侧管：权限请求一律拒绝（`DesktopBrowserPane` 的权限处理），地址校验与恢复页在。结论见下节 |
| 7 | 终端错误文案硬编码中文 | **已对齐** | `DesktopTerminalClient.ets:634` 等改用 `app.string.desktop_terminal_invalid_output`；值与 WebUI `sidebar-terminal/locales.ts:24` 逐字一致 |
| 8 | Office 默认查看器不同 | **本轮补齐入口** | `SYSTEM_PREVIEW_SUFFIXES` 补 `odt/ods/odp`（`platform/src/main/ets/system/FilePreview.ets:54-70`）并对齐 9 项认领面；`xls/xlsx` 仍走原生内联表格（原生有实现，不降级成系统预览） |
| 9 | 图片预览缺拖出与右键菜单 | **右键三项已齐，拖出保留** | `ImageContextMenu` 现有三项：复制图片（`copyDesktopImageFile`）、下载（`saveCachedDownload`，复用网页下载的系统保存框）、在文件夹中显示（`openFileLocation`）。WebUI 的三项至此对齐。**拖出仍 `draggable(false)`**：正文鼠标左键已被平移手势占用，开拖出会把平移变成拖拽 |
| 10 | 查看器切换只有两态 | **已对齐** | Markdown、HTML 和 HTM 使用查看器菜单。按钮显示当前模式，菜单列出渲染与源码，对应 WebUI 的查看器选单。MatePad Edge 已用合成 HTML 验证源码与预览往返。 |
| 11 | 时间线缺「定时报告已关闭」提示 | **已对齐** | `DesktopTimelinePane.ets:68` `reportsEnabled`，`:1487` 关闭时渲染提示 |
| 12 | 文件页搜索栏常驻 | **已对齐** | `DesktopFilesPane.ets:172` `searchBarOpen`、`:411` 切换、`:1881` 按状态渲染 |
| 13 | 时间线多一个 WebUI 逃生按钮 | **仍多（保留，R202 已登记边界）** | `DesktopTimelinePane.ets` `.key('desktopTimelineOpenWeb')`，点击经 `onWeb` → 工作台 `openWeb(false)` 切到 WebUI，无独立桥方法/插件动作。上游 WebUI 时间线面板无此入口；本轮不移除、不对齐上游，删除需产品拍板并真机复核。门禁 `check-timeline-web-entry.mjs` 锁定唯一入口、路由接线与文档登记；R202 记录见 `PARITY-AND-PLUGIN-GAPS.md`「时间线 WebUI 逃生入口」。 |
| 14 | 文件树空态/截断文案漂移 | **已对齐** | `desktop_files_empty` = 「空目录」、`desktop_files_list_truncated` = 「条目太多，只显示了一部分。」、`desktop_files_empty_hidden` = 「隐藏项未显示」，与 `sidebar-files/locales.ts:28-30` 逐字一致 |

## 本轮的代码改动

- `entry/src/main/ets/desktop/DesktopChangesPane.ets`：diff 正文按语言上色（#4）。左右两栏各按自己的行序取 token，`row.id → ordinal` 反查，不改 `DesktopDiffCell/Row` 的公共结构；取不到语法包或 resourceManager 时退回纯文本。
- `entry/src/main/ets/desktop/DesktopArtifactsPane.ets`：改动文件行的悬停预览卡（#4）。
- `entry/src/main/ets/desktop/DesktopImageFilePreview.ets` + `DesktopReferenceActions.ets`：图片右键菜单与 `copyDesktopImageFile`（#9）。
- `entry/src/main/ets/desktop/DesktopFilesPane.ets`：查看器候选菜单（#10）、图片预览传入绝对路径。
- `platform/src/main/ets/system/FilePreview.ets`：`SYSTEM_PREVIEW_SUFFIXES` 与 MIME 表补 `odt/ods/odp`（#8）。

## #6 的产品结论：原生内置浏览器不提供"关闭沙箱"开关

WebUI 里那个开关只在 **纯 iframe 渲染提供方**上出现。它的类型定义写得很直白：

- `sidebar-browser/src/client/browser/BrowserFrame.ts:19-20`：`sandboxEnabled: boolean | undefined`，"provider 不暴露该控件时为 undefined"；
- `BrowserFrame.ts:23`：注释原文 "Optional iframe policy control, not an Electron process-sandbox switch"；
- `BrowserController.ts:132`：`const sandbox = this.page.frame.sandbox; if (sandbox !== undefined) ...`。

原生用的是 ArkWeb 的 `Web` 组件，主页面不是本应用文档里的 iframe，没有 `frame.sandbox` 可以切；按同一契约它的 `sandboxEnabled` 就是 `undefined`，因此**不渲染开关、不显示"已关闭沙箱"警示条**才是契约要求的行为，而不是实现缺口。反过来做"关闭沙箱"意味着给侧载页面放开应用内嵌限制，与原生既有的权限一律拒绝策略直接冲突，属于安全回退，不做。

若产品坚持要一个可见开关，可行路径是新增**"仅此页允许脚本/弹窗"**这类更窄、可审计的开关，而不是照搬 WebUI 的 sandbox 语义——那需要单独立项。

## 仍然挂起的项

| 项 | 性质 | 为什么没做 |
|---|---|---|

### #9 拖出：像素级验证的阻塞点（2026-12-09 实测）

拖出本身已实现并随包装机（`36af5760`），但"打开图片 → 按住 → 拖到桌面 → 松手"这条链在自动化下没跑通，卡点已定位：

- 侧栏文件树的行是"整行可点 + 右侧箭头热区"两个节点：行体 `[381,905][794,966]`（`clickable=true`），箭头在 `[719,905][779,966]` 一带；
- 点行体（587,935）只选中/无展开；两次 dump 的字节数完全一致（886,919），子项没出现；
- 点 `RSSN`（587,1193）同样不展开；且两次 dump 的树内容不同（一次是 `ohos/Images/Desktop`，一次是 `Documents/MKIDE/RSSN/Download/Desktop`），说明侧栏有两种树态，自动化需要更稳的定位（按 accessibilityText + 箭头热区，而不是坐标猜）。

结论：不是拖出实现的问题，是**自动化驱动没打到展开热区**。下一步先点箭头热区展开目录，再对图片行做"按下—移动—松开"（`uinput -M`：先把指针移到 (0,0) 归零，再用相对位移构造手势）。

追记（同日）：按上面的方法点了 `Images` 行的箭头热区（770,936），`dumpLayout` 字节数从 886,919 变为 882,027（界面确有变化），但树里仍是
`Images / Documents / MKIDE / RSSN / Download / Desktop` 六个目录、**没有出现子项**（行距均为 64，无嵌套行）。两种解释：该树的展开态没被 dump 覆盖（虚拟化），
或点击命中的是选中态而非展开。无论哪种，**靠坐标猜驱动这条路已走到头**，拖出要做到像素级需要二选一：

1. 人工在设备上做一次「打开图片 → 拖到桌面」（最省事，也最可信）；
2. 加一个只在调试构建里存在的"打开指定路径预览"入口，让自动化能稳定进入图片预览态，再配合 `uinput -M` 构造手势。

本轮不新造产品入口，故未做第 2 项。

追记二：区分两棵树。**右侧文件坞是可以导航的**——点 `ohos > config` 的 `config` 行进入了目录（breadcrumb 变化、列出
`default_MyApplication…`、`material` 等子目录，布局树字节数 882,027 → 928,471 → 943,059），再点 `material` 也能进入。
之前"点不动"只发生在**左侧工作区树**（行体无展开、箭头热区也不展开）。

`config` 与 `material` 下都没有图片（工作区是构建/源码树），所以拖出验证还差"找到一张图片"这一步；要么继续在工作区深处找
（不可控），要么人工在桌面侧打开一张图片再切回应用，要么加调试入口。三条路里只有第二条不需要改产品代码。

追记三（同日，更正前述两处判断）：之前的"左树不展开"是**对象认错**。实测结论：

| 观察 | 更正后的解释 |
|---|---|
| 左侧「工作区」下面是 `Images / Documents / MKIDE / RSSN / Download / Desktop` | 这不是文件树，是**按工作区分组的会话列表**：组名下的行是会话标题 + 相对时间。点行体即展开/折叠该组（点 `Desktop` 后确实展开出 3 行） |
| 点 `Images` 无子项 | 该分组下没有会话，不是"展开失败" |
| 文件坞 `ohos > config` | 文件坞才是唯一文件浏览器；根是 workspace `ohos`，其下只有 `config/`（`config/material/` 是构建素材），**没有图片** |

同一轮拿到的三条可复用事实：

1. **工作区绝对路径 = `/storage/Users/currentUser/Documents/ohos`**，由应用内终端（`zsh`）的提示符直接读出。注意 `hdc shell`（uid 2000）看不到 `/storage/Users/**`，从宿主机放文件这条路不通，但**应用内终端可以读写**。
2. **`uinput -M -g x1 y1 x2 y2 [ms]` 是绝对坐标拖拽**（`-M -m` 才是相对移动，`-M -q` 可查指针）。此前只用 `-T`（触摸）构造手势，本来就不可能产生鼠标拖拽——这是拖出验证一直失败的工具层原因。
3. **`uinput -K -t` 会被系统输入法的拼音引擎改写**：`echo iVBOR…` 实际输入成中文，命令直接 `command not found`。要向终端注入 ASCII，必须先把输入法切到英文，或改用 `-K -d/-u <keycode>` 逐键注入。

据此，拖出的一次性验证步骤收敛为：应用内终端 `cd ~/Documents/ohos && cp ~/Desktop/*.png .`（或用 `printf` 写一张 PNG）→ 文件坞刷新 → 点图片打开预览 → `uinput -M -g <图片中心> <桌面坐标> 800`。下一步只需把输入法切英文或逐键注入，链路本身已无未知环节。

### #9 拖出：像素级验证的设备配方（2026-12-09 实测，已跑到"预览已打开"）

**已确证（截图 `.screenshots/drag-27/31/33.jpeg`）**：工作区里被放进了一张真实 PNG，文件坞能列出并打开它的预览。
剩下的只有"按住拖出去"这一个手势。

**怎么把文件放进工作区**（`hdc shell` 是 uid 2000，看不到 `/storage/Users/**`，所以只能借应用内终端）：

1. 工具栏 `终端` → 欢迎页卡片「**工作区文件 / 新建终端**」或 `>_zsh` 标签，得到 `zsh`；
2. 提示符直接给出工作区绝对路径：`/storage/Users/currentUser/Documents/ohos`；
3. 从桌面拷一张：`cp RSSN_Logo.png /storage/Users/currentUser/Desktop/` 反过来也行；本轮用的是
   `cp RSSN_Logo.png <工作区绝对路径>/`（源在前，见下面第 2 条坑）。

**四个必须知道的坑**（都踩过，记下来省时间）：

| 坑 | 现象 | 对策 |
|---|---|---|
| 输入法拼音化 | `uinput -K -t` 把 `echo iVBOR…` 变成中文，`command not found` | 先 `uinput -K -d 2047 -u 2047`（Shift）把 IME 切到 `英`；或逐键注入 |
| 空格被改写 | `cp /storage/...` 被输入成 `cp/ storage/...`（空格与斜杠换位）；`cd ../../Desktop` → `cd.` | 让 `/` 不紧跟空格：源路径在前、目标在后；或整条命令逐键注入 |
| 大写打不出 | `CapsLock`(2074) 与 `Shift`(2047)+字母都不产生大写（2047 是 IME 中/英切换） | 只用小写 ASCII，路径里的大写段用 glob（`*sers`/`current*`/`*ocuments`）或直接用 `-K -t`（它能原样输入大写，只要避开坑 2） |
| `..` 不可用 | 终端 cwd 是 bind-mount 视图，`ls ..` 报 `Operation not permitted` | 一律用绝对路径；绝对路径可读可写 |

**逐键注入的键码**（`uinput -K -d <k> -u <k>`）：`a`-`z` = 2017-2042、`/` = 2064、`.` = 2044、`*` = 2010、空格 = 2050、回车 = 2054、Shift = 2047（切 IME）、CapsLock = 2074（无效）。

**拖拽手势**：`uinput -M -g <x1> <y1> <x2> <y2> [ms]` 是绝对坐标拖拽（`-M -m` 是相对移动、`-M -q` 查指针）。下一步只需：打开文件坞 → 点 `drag-test-9x.png` → `uinput -M -g <图片中心> <桌面空地> 1200`，再回到终端 `ls /storage/Users/currentUser/desktop` 看是否多出该文件。

**另一个已知不稳**：重启后窗口不会恢复文件坞（`aa start` 每次都新建窗口），需手动点 `终端` →「工作区文件」卡片才能回到文件列表；本轮最后一次重启后该路径没能稳定命中，故手势尚未执行。

### 设备自动化的第五个坑：多窗口 + dump 只认聚焦窗口

`hdc shell aa start -a EntryAbility -b com.dshm.dshclient` **每次都会新建一个窗口**，而新窗口默认是「未选择工作区」的空态（`暂无会话` + `选择一个工作区开始`），并且它盖在原来的工作区窗口之上。`uitest dumpLayout` **只导出当前聚焦的那个窗口**。

后果：此前很多次"点了没反应"其实是**在空窗口上点**——空窗口没有 `终端`/`文件` 工具栏按钮，dump 里自然找不到它们，点击坐标也就落在空白处。同一时期在正确的窗口上操作（终端、文件坞、图片预览）全部成功，就是证据。

所以设备 QA 的前置动作应当是：先确认 `dumpLayout` 里出现了工作区内容（`工作区` 树 + `新会话`），否则先把空窗口关掉（`×` 在它自己的标题栏），或直接在空窗口里点「选择工作区」建立工作区，不要盲目按坐标点。

追记四：既然设备上的入口在自动化下不可达，本轮把 #9 的**接线契约**钉进门禁，避免"实现悄悄退化成不可拖"。

`tools/check-desktop-continuation.mjs` 新增第三块判据（`DesktopImageFilePreview.ets`）：

| 判据 | 防的回退 |
|---|---|
| `.draggable(this.path.length > 0)` | 有人把它改回 `draggable(false)`（= 拖不出） |
| `onDragStart` + `unifiedDataChannel.File` + `record.uri = uriFromPath(this.path)` | 载荷从文件 URI 退回纯文本/空载荷（外部应用收不到文件） |
| `event.setData(data)` + `DragResult.DROP_ENABLED` / `DROP_DISABLED` | 构造失败时给空拖拽（无任何提示） |
| 平移 `allowedTypes([SourceTool.Finger])` 且不得出现 `MOUSE` | 鼠标左键被平移重新占用（与拖出抢手势） |
| 右键三项 `copy_image` / `download` / `show_in_folder` 在源码与中英资源里都在 | 菜单少一项（不报错，只是消失） |

自检 13 个变异体全红，覆盖上面每一条。

**证据等级仍要分清**：这是**接线级**（静态契约）证据，不等于"设备上真拖成功"。像素级证据仍缺那一次手势。

### #9 拖出：设备侧已能打开预览，但合成鼠标触发不了 `onDragStart`（2026-12-09 实测）

这一轮把入口全部打通并做了埋点，结论分成两段：

**能做的部分（已验证）**

1. 右侧坞开关在**工具栏右端**（当前几何 `(2366,224)`），此前一直在标题栏 `y≈220` 上点，所以"没反应"；
2. 坞内竖向图标条有 `收起右侧边栏` / `显示文件树`，`文件` 页签可切回列表；
3. 文件列表里能看到 `config`、`drag-test-9x.png`、`RSSN_Logo.png`，点 `drag-test-9x.png` **预览正常打开**（`.screenshots/drag-44.jpeg`）；
4. `uitest uiInput click` 与 `uinput -M`（绝对坐标）都能点原生控件，`uinput -M -m` 是相对移动，`-M -d/-u` 是按下/松开。

**做不到的部分（确定性结论）**

在预览上分别试了三种合成手势：`-M -g 图片中心→桌面 1200ms`、`-M -g` 到输入卡投放区、以及"按下 → 停 1s → 分 6 次相对移动 → 松开"。行为上都没有任何变化，且**`hilog` 里一条 `DSHM-DRAG` 都没有**（`hilog -x` 本身正常，能看到系统日志）。

为此本轮给 `DesktopImageFilePreview.onDragStart` 加了埋点：

```
hilog.info(0x0000, 'DSHM-DRAG', 'drag-out ready uri=%{public}s', record.uri);
hilog.error(0x0000, 'DSHM-DRAG', 'drag-out failed %{public}s', message);
```

于是结论是**确定**的：不是 `uriFromPath` 失败、也不是 `setResult` 走了 DISABLED，而是 **ArkUI 的拖拽没有被合成鼠标事件触发**（`onDragStart` 压根没跑）。所以自动化脚本无法闭合这一项；下次人工拖一次，`hilog -x | grep DSHM-DRAG` 会直接给出"事件到没到、载荷成不成"。

证据等级：入口与预览是**像素级**（截图），拖拽本身仍是**未验证**；埋点让下一次人工验证变成一条命令。

### #9 拖出：像素级验收通过（2026-12-09），过程中修掉两个真缺陷

**结论：拖出可用。** 证据链：

1. `uitest uiInput drag <预览图中心> <输入卡投放区> 200` 能触发 `onDragStart`（`hilog` 有 `DSHM-DRAG` 记录）；
2. 首轮投放被接收方接受，但立刻报错：
   `读取文件失败：No such file or directory. Open failed, path is: file://com***.../dr***9x.p**（code=13900002）`；
3. 定位到**两个真缺陷**并修复后重测，输入卡出现图片附件缩略图、发送键变蓝、**无任何错误**（`.screenshots/drag-53.jpeg`）。

**缺陷 1：传进预览的是相对路径**

`DesktopFilesPane` 把 `selected.path`（工作区内相对路径，如 `drag-test-9x.png`）直接给了
`DesktopImageFilePreview.path`，于是 `fileUri.getUriFromPath` 生成 `file://<bundle>/drag-test-9x.png`
——目录层级全丢，接收方当然打不开。修法：面板新增 `absolutePathOf()`，用 `fileRoot()` 拼成绝对路径
再传给预览。**同一处修复也顺手修好右键菜单**（复制图片、在文件夹中显示此前同样拿相对路径，必然失败）。

**缺陷 2：URI 形态与读权限**

- 用户目录文件（`/storage/Users/...`）必须用 `file://docs/storage/...` 形态；`getUriFromPath` 对它
  不可靠，所以预览里加了 `dragFileUri()`：`/storage/` 开头一律拼 `file://docs`；
- 载荷还要显式授予读权限，否则接收方即使拿到正确 URI 也读不到：
  `record.uriAuthorizationPolicies = [unifiedDataChannel.UriPermission.READ]`（API 26）。

修复后的日志：`path=/storage/Users/currentUser/Documents/ohos/drag-test-9x.png uri=file://docs/storage/Users/currentUser/Documents/ohos/drag-test-9x.png`。

**门禁**：`check-desktop-continuation` 扩到 16 个变异体，新增"预览回退成相对路径""用户文件不用
file://docs""载荷去掉读权限"三臂，全判红；判据锚点同时覆盖 `absolutePathOf(`、`'file://docs'`、
`UriPermission.READ`。

**边界**：本次投放目标是**应用自己的输入卡**（同一进程，天然可读）。跨应用（文件管理器/桌面）仍需
一次实测——真机上桌面不接受应用拖入（拖完无反应，无报错），要用文件管理器窗口做目标才可判定。

### 追记：#9 跨应用投放也通过了（2026-12-09）

上一节留的边界"跨应用投放仍待实测"已经实测完毕，结论是**通过**：

1. 预览 → 桌面空白处 `uitest uiInput drag`，系统文件服务接住并弹出「正在拖拽 1 项到 桌面」；
2. 第二次拖同一文件时系统提示「此位置已包含同名文件 drag-test-9x.png，是否替换？」——这一句本身就证明**第一次已成功落盘**（当时桌面图标被窗口遮住，才误判为"没反应"）；
3. 选「保留两者」后再用应用内终端 `ls /storage/Users/currentUser/desktop`，输出含：
   - `drag-test-9x.png`
   - `drag-test-9x (2).png`

即：**从原生图片预览拖到系统桌面，文件真的落在了桌面目录**。到这一步 #9 的证据是完整的——手势（`onDragStart` 有日志）、载荷（`file://docs/...` + READ 授权）、落点（系统复制进度与桌面实体文件）三层都对得上。
