# dsh-official-brand

> ## ⚠️ 仅限 DSHM 用户安装
>
> 本插件针对的是 **DSHM（把 dsh 装进鸿蒙的那个应用）** 的品牌垫片，依赖它的注入时序与
> `html[data-dshm-brand]` 开关。在官方 dsh（Windows / macOS / CLI）、其他 dsh 客户端、
> 或其它平台的移植端上**效果未知**（大概率是空转，也可能与那边的品牌实现互相打架）。
> **非 DSHM 用户请勿安装。**
>
> 它不修改任何文件、不发起任何网络请求、不注入第三方代码。

把 DSHM 替换掉的 **dsh 官方界面素材还原成官方原版** 的 dsh 插件。用户自行下载安装，不随应用分发、不进核心树、不内置进 HAP。

```
插件 id / 包名：dsh-official-brand
形态：dsh 标准插件（宿主半边 + 浏览器半边）
运行位置：应用内 Web 客户端的页面里
```

---

## 1. 它还原的是什么

DSHM 在没有官方授权的前提下，用 ArkTS 侧的品牌垫片（`dshcompat/src/main/ets/WebBrand.ets` 的 `BRAND_SHIM_JS`，由 ArkWeb 的 `javaScriptOnDocumentStart` 在**文档开始**注入）把上游的品牌面整体盖掉了：

| 上游原样 | 垫片做法 |
|---|---|
| `sidebar.brand.mark` 的官方鲸鱼 | 铺一张 DSHM 彩色标盖住，槽位里的官方 SVG 用 `visibility:hidden` 藏掉 |
| `sidebar.brand.name` 官方字标 | `display:none`，另用 `::after` 补一段「DSHM」文字 |
| 侧栏折叠轨上的 mark（`_railMark`） | `display:none` |
| 会话 Hero 的鱼（`_fishHitbox`） | `display:none` |
| 会话 Hero 标题 | 字号归零 + `::after` 换成「Let's Vibe Coding」，前面再塞一个 DSHM 标 |
| `document.title` | 「DeepSeek Harness」被逐次改写成「DSHM」 |
| 页面图标（favicon / apple-touch-icon） | 未改（仍是官方） |

关键事实：**上游的品牌面从来没有被删**。`@deepseek-ai/dsh-client-ui-brand-official` 一直在加载，鲸鱼、字标、点击触发的像素鲸背景都在 DOM 里 —— 只是被上面那层 CSS 挡住。所以"还原"不需要重画任何素材，只要把垫片的**总开关**关掉。

## 2. 它怎么关

垫片所有 CSS 规则都带同一个前缀选择器 `html[data-dshm-brand="dshm"]`，也就是说它只有一个开关：`<html>` 上的 `data-dshm-brand` 属性。

本插件做两件事：

1. 把已存在的 `data-dshm-brand` 摘掉；
2. 接管 `Element.prototype.setAttribute`，让针对 `documentElement` 的 `data-dshm-brand` 写入变成空操作。

于是垫片照常每 500ms 跑，但它写不进开关 ⇒ 整张样式表一条都不匹配 ⇒ 官方品牌面原样显示。

另外接管 `Document.prototype.title` 的 setter，把垫片改写出来的「DSHM」换回「DeepSeek Harness」（只认整串等于 `DSHM` 的写入，会话标题照常放行），并把页面图标换成 `assets/icon-*.png`。

**不删那段 `<style>` 节点**是有意的：垫片的 `ensureStyle()` 用 `MutationObserver` 盯着 `document.head` 的 childList，判据是「`#dshm-brand-style` 不存在就重建」。去删节点会同时触发它的观察器 ⇒ 它重建、我们再删 ⇒ 两个观察器乒乓成 100% CPU 的空转。留着节点、只关开关，零对抗。

## 3. 它不做的事（能力边界，请先读这一段）

**桌面图标与系统启动窗口图标改不了。**

这两处是 HAP 内的静态度量（`AppScope/resources/.../background|foreground.png`、`module.json5` 的 `icon` / `startWindowIcon`、`entry|tablet|phone` 各自的 `startIcon.png`、`logo_dark.png`），由系统在拉起应用时按 `(bundleName, versionCode)` 解析并缓存 —— 那时 JS 一行都还没跑。dsh 插件运行在 Web 层，能改的只有页面里的东西。

要换桌面图标 / 启动画面，只能重新出包。`assets/icon-512.png` 就是按你给的那张图（鲸鱼 + dSHM 字标）生成的 512 方图，可以直接喂给原生资源流水线。

> 注意一处冲突：`tools/check-icon-assets.mjs` 的判据是"启动资源**不得**回退成历史鲸鱼"（对应 AGC 1.1.6 第 4 项：消除与 DeepSeek 应用的名称/图标混淆）。把原生图标换回鲸鱼会让这条门禁变红，且属于**要重新过审**的改动。插件这条路不碰这道门禁，因为它是用户自己装的。

## 4. 安装（推荐：直接从 GitHub 装）

打开应用 → **设置 → 插件**，在安装框里粘贴仓库地址：

```
https://github.com/sol5766/origin_dshm
```

或等价的 dsh spec：

```
dsh plugin add github:sol5766/origin_dshm
```

装完后**重启应用**。插件会出现在插件列表里，默认启用。

> 之所以能装完直接生效，是因为本包的 `package.json` 声明了
> `dsh.bundle.patch`（`cordis.patch.yml`）。DSHM 安装器只把声明 `dsh.bundle`
> 的包登记进 `dsh.profile.bundles`；没有这一项的包只会落进 `node_modules`，
> 启动时不挂载 —— 表现就是"装成功但插件列表里没有 / 界面毫无变化"。

### 手动装本地 tarball

1. 把 `dsh-official-brand-1.0.1.tgz` 放到设备上任意可读目录，例如：
   `/storage/Users/currentUser/Download/dsh-official-brand-1.0.1.tgz`
2. 设置 → 插件，在安装框里输入（整行，绝对路径）：

   ```
   dsh plugin add /storage/Users/currentUser/Download/dsh-official-brand-1.0.1.tgz
   ```

3. 装完**重启应用**。

只输入裸路径 `/storage/.../dsh-official-brand-1.0.1.tgz` 也可以，面板接受裸 spec。

本仓库**只放这一个插件**，包就在仓库根目录（`package.json` 在根上），所以 spec 不需要
子目录形态，也不需要 `&path:`。如果要钉版本，可以在地址后加 tag：
`github:sol5766/origin_dshm#dsh-official-brand-v1.0.1`。

## 5. 卸载 / 回退

在插件页关掉或移除 `dsh-official-brand`，重启应用即回到 DSHM 品牌 —— 垫片每页都会重新注入，本插件不写任何持久状态，天然可逆。

## 6. 自查

页面控制台执行：

```js
__DSH_OFFICIAL_BRAND__.state()
```

期望：

```js
{ restored: true, attributeGuarded: true, titleGuarded: true, iconApplied: true,
  shimPresent: true, brandOpen: false, title: 'DeepSeek Harness', at: 1764... }
```

`brandOpen: false` 是关键项：垫片的开关关着。`shimPresent: true` 说明垫片样式节点仍在（正常，它一条规则都不匹配）。

## 7. 开发

```bash
node tools/build-official-brand-plugin.mjs   # 图标灌进模板 → lib/client.js
node tools/check-official-brand-plugin.mjs   # 行为门禁（31 项，含对照臂）
```

源码分两层：

| 文件 | 说明 |
|---|---|
| `cordis.patch.yml` | **安装入口**：向 profile 插入 `dsh-official-brand` 条目（缺它就不会被挂载） |
| `lib/index.js` | 宿主半边，空 `apply()`（与上游 brand-official 同构） |
| `lib/client.src.js` | 浏览器半边**模板**，含 `__BRAND_ICON_DATA_URI__` 占位符 |
| `lib/client.js` | 构建产物，占位符已替换成图标 data URI，**不要手改** |
| `assets/icon-*.png` | 页面图标源件（128 / 192 / 512） |

门禁自带对照臂：先证明「不加载插件时垫片确实能打开开关、改掉标题」，再验证插件能挡住 —— 否则绿灯可能只是测试自己没测到东西。

## 8. 许可

MIT。上游 dsh 的鲸鱼与字标属于 DeepSeek，本插件只把**已经随核心树分发**的官方素材重新显示出来，不分发额外素材、不删除任何 LICENSE / NOTICE。
