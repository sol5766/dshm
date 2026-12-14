/**
 * settings / connectors 域的槽位台账（机器可核对）。
 *
 * 【为什么单独一份】本轮 142 槽契约里，`settings.*` / `connectors.*` / `connector.account`
 * 共 17 项。它们分属四种真实宿主：
 *   1. 原版**设置窗口的 chrome**（`SettingsRoot.tsx` 的 header / close / actions / notice /
 *      launcher / trigger / onboarding / section.icon）；
 *   2. 原版**设置分区正文**（models / remote-connection 的 renderSlot）；
 *   3. 原版**插件管理器页签**（`connectors.actions` / `connectors.custom` / `connector.account`，
 *      只存在于 `plugins.tab` 里）；
 *   4. 原版**首启弹窗**（`settings.models.sign-in` 只在 `DeepSeekOnboardingDialog` 里渲染）。
 *
 * 【本轮转正方式】四类都由同一个宿主模式 `settings-domain` 承接：
 *   · 分区正文槽：专用 main 面板里用原版 `settings.section.view` 渲染该分区，再按
 *     `[data-slot="<id>"]` 精确选中，其余 DOM `visibility:hidden`；
 *   · chrome 槽：用原版账号菜单（`settings.launcher` → 菜单精确设置项）打开设置窗口，再按槽精确选中；
 *     `settings.section.icon` 按映射后的原版分区 id 挂在 `desktopNavCell` 的已注册导航行图标位，空态保留原生图标兜底；
 *   · Connectors 槽：`layout.selectPanel('plugins')` 后点原版 Connectors 页签，再按槽选中；
 *   · `connector.account`：原生插件详情里的 `DesktopConnectorAccountView` 已经是这条工厂
 *     的原生投影（宿主把账号态投影成 `DesktopConnectorAccount`），不再另开 ArkWeb。
 *
 * 所以这份台账给每一项钉四件事：
 *   · `stock`：原版渲染点（文件 + 代码锚点），是"真实 Host 原版 UI"的唯一证据；
 *   · `verdict`：`native`（原生区确有对应位置且原版区域可精确隔离）/ `fallback`；
 *   · `target`：原生挂载点（哪个组件的哪一段）；
 *   · `reason`：native 时**怎么**隔离、边界是什么；fallback 时**为什么**没有位置。
 *
 * 台账只描述事实，不声明契约分类。契约分类由 `tools/check-settings-domain-slots.mjs`
 * 与契约逐行对账：台账说 fallback 的槽在契约里不许是 native（反之亦然）。
 */

/** 原版渲染点所在仓的相对根（解包核心树；`check` 在该树存在时才做锚点存在性对账）。 */
export const CORE_ROOT_SEGMENT =
  'dist/core/work/dsh-core-0.2.3-alpha.3+dshm.28/node_modules/@deepseek-ai';

/**
 * 一台宿主里的四类位置。
 * @type {ReadonlyArray<{id:string, stock:string, anchor:string, verdict:'native'|'fallback',
 *   reason:string, target?:string, order?:number}>}
 */
export const SETTINGS_DOMAIN_SLOTS = [
  // ── 一、设置窗口 chrome：原生设置面板补出 chrome 承接条 ─────────────────────────
  {
    id: 'settings.header',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.header', {})",
    verdict: 'native',
    target: '原生设置面板顶部 chrome 条（SettingsPane.settingsDomainChrome）的标题位',
    reason: '用 settings-domain 的设置壳路由打开原版窗口，只放行 [data-slot="settings.header"] 子树；' +
      '原生标题仍由设置壳自绘，这一格只承接插件追加的标题内容，空时高度 0'
  },
  {
    id: 'settings.close',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.close', {})",
    verdict: 'native',
    target: '原生设置面板顶部 chrome 条右侧关闭动作位',
    reason: '原版 close 槽在 hiddenLabel 里；隔离该槽子树并把内容站进 chrome 条右侧，' +
      '原生关闭钮不复刻、也不会被这块覆盖'
  },
  {
    id: 'settings.action',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.action', {})",
    verdict: 'native',
    target: '原生设置面板顶部 chrome 条右侧动作带',
    reason: '隔离 [data-slot="settings.action"] 子树，按原版动作带宽度站进 chrome 条；' +
      '未注册时槽内无节点、高度 0'
  },
  {
    id: 'settings.notice',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.notice', { openSettings })",
    verdict: 'native',
    target: '原生设置面板 chrome 条第二行（整宽）',
    reason: '原版 noticeRow 只在 wide 档显示；原生按同一宽度整行隔离该槽，' +
      '注释里说清它不替代原生提示条'
  },
  {
    id: 'settings.launcher',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.launcher', {",
    verdict: 'native',
    target: '原生设置左栏导航底部（desktopNavigation 非紧凑列，导航列表之后）',
    reason: '原版账号启动器整行迁到原生导航列底部；隔离该槽子树，' +
      '账号信息仍由原生「账号」分区负责，启动器只承接插件追加内容'
  },
  {
    id: 'settings.launcher.notifications',
    stock: 'dsh-client-ui-settings-account/src/client/AccountNotices.tsx',
    anchor: "renderSlot('settings.launcher.notifications', {",
    verdict: 'native',
    target: '原生设置左栏 launcher 挂载点下方（同一导航列）',
    reason: '通知槽嵌在原版 launcher 里；原生在 launcher 下方补一条同宽区域并按槽隔离，' +
      '使通知仍紧贴启动器，不搬进设置正文'
  },
  {
    id: 'settings.trigger',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.trigger', { wide })",
    verdict: 'native',
    target: '原生设置面板顶部 chrome 条的入口位',
    reason: '原版触发钮槽只承接插件追加的入口内容；原生隔离该槽子树，' +
      '设置入口本身仍是原生按钮，不在这里再画第二个设置按钮；宿主打开设置窗口只能从 settings.trigger 槽' +
      '所在按钮进入，禁止退化为全页第一个 aria-haspopup=dialog 按钮'
  },
  {
    id: 'settings.onboarding',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.onboarding', {",
    verdict: 'native',
    target: '原生设置面板 chrome 条下方的首启步骤区',
    reason: '原版首启步骤只在步骤活动时渲染；原生打开设置壳后隔离该槽，' +
      '非活动态为空、高度 0，不占位也不遮挡原生设置正文'
  },
  {
    id: 'settings.section.icon',
    stock: 'dsh-client-ui-settings-general/src/client/SettingsRoot.tsx',
    anchor: "renderSlot('settings.section.icon', { size: 16, active: row.id === active }",
    verdict: 'native',
    target: '原生设置导航行 desktopNavCell 的图标位（16vp，仅已注册的原版分区行挂槽）',
    reason: '原版图标按导航行 key 分发（`only: row.id`）。原生把 16vp 槽挪进 desktopNavCell：' +
      '先用 desktopDomainSectionId 把原生 id 映射成原版行 id（general/models/plugins/agent-presets，' +
      'plugin-section:xxx 去掉前缀取原 id），仅该行确有注册项时挂槽；未注册时保留 sectionGlyph 原生图标兜底，' +
      '不再在 chrome 条里挂当前分区图标'
  },

  // ── 二、设置分区正文 / 首启登录 ────────────────────────────────────────────────
  {
    id: 'settings.models.sign-in',
    stock: 'dsh-client-ui-settings-models/src/client/DeepSeekOnboardingDialog.tsx',
    anchor: "renderSlot('settings.models.sign-in', { complete, useApiKey",
    verdict: 'native',
    target: '原生「账号」分区未登录块顶部（DesktopAccountSettings 的 SignedOut 之前）',
    reason: '该槽只在原版首启弹窗里渲染。原生账号分区打开原版设置壳并隔离此槽：' +
      '原版步骤处于活动态时显示，非活动态高度 0；不把原生登录按钮替换成原版弹窗'
  },
  {
    id: 'settings.models.provider-card',
    stock: 'dsh-client-ui-settings-models/src/client/ModelsSection.tsx',
    anchor: '{ provider: row.entry, configured: row.configured, keyConfigured: keyConfiguredOf(row) },',
    hits: 2,
    verdict: 'native',
    target: 'SettingsModels 的每个 NativeProviderRow 卡片内（提供方头之后）',
    reason: 'keyed 槽（`entryKey = adapterNs`）。宿主用分区正文路由渲染原版 Models 分区，' +
      '注册项键必须与请求 key 精确匹配（大小写不敏感），未匹配时不得回退到其他 key 的注册项，' +
      '再按 `domainKey` + 显示名在 `li` 里选中对应卡片的槽子树；原生不重画提供方卡，只在其内部追加插件内容'
  },
  {
    id: 'settings.models.footer',
    stock: 'dsh-client-ui-settings-models/src/client/ModelsSection.tsx',
    anchor: "renderSlot('settings.models.footer', {})",
    verdict: 'native',
    target: 'SettingsModels 正文末尾（分布后、添加控件之后）',
    reason: '单 list、唯一锚点。宿主渲染原版 Models 分区并隔离 footer 子树，' +
      '挂在原生模型页末尾；没有插件内容时高度 0'
  },
  {
    id: 'settings.remoteConnection.content',
    stock: 'dsh-client-remote-connection/src/client/RemoteConnectionSettings.tsx',
    anchor: "renderSlot('settings.remoteConnection.content', { close })",
    verdict: 'native',
    target: '原生「远程连接」分区正文末尾（DesktopRemoteConnection 的配对卡之后）',
    reason: 'single、唯一锚点。宿主用分区正文路由渲染 remote-connection 并隔离该槽，' +
      '排在原生地址/邀请/配对卡之后，不替换原生正文'
  },
  {
    id: 'settings.remoteConnection.extensions',
    stock: 'dsh-client-remote-connection/src/client/RemoteConnectionSettings.tsx',
    anchor: "renderSlot('settings.remoteConnection.extensions', { close })",
    verdict: 'native',
    target: '原生「远程连接」分区正文之后（content 挂载点之后）',
    reason: 'list、唯一锚点，与 content 同页顺序渲染；原生同一分区承载，' +
      '隔离后按原版顺序排在正文槽之后'
  },

  // ── 三、插件管理器页签：原生插件页顶部补出承接区 ───────────────────────────────
  {
    id: 'connectors.actions',
    stock: 'dsh-client-ui-connectors/src/client/ConnectorsTab.tsx',
    anchor: "props.renderSlot('connectors.actions', { setView: setCustomView })",
    verdict: 'native',
    target: '原生「插件」设置页顶部动作条（SettingsPlugins 列表之前）',
    reason: '原版动作条在 Connectors 页签第一行。宿主 selectPanel(plugins) 后点原版' +
      ' Connectors 页签，再隔离 [data-slot="connectors.actions"]；原生插件页自带摘要行不复刻'
  },
  {
    id: 'connectors.custom',
    stock: 'dsh-client-ui-connectors/src/client/ConnectorsTab.tsx',
    anchor: "props.renderSlot('connectors.custom', { view: customView, setView: setCustomView })",
    verdict: 'native',
    target: '原生「插件」设置页顶部正文区（动作条之后）',
    reason: '原版自定义服务器正文。宿主用同一 Connectors 页签路由隔离该槽，' +
      '放在原生插件清单之前；空态高度 0，不遮挡原生清单'
  },
  {
    id: 'connector.account',
    stock: 'dsh-client-ui-connectors/src/client/CustomServersSection.tsx',
    anchor: "renderFactorySlot('connector.account', { account: `mcp:${running.name}`, presentation: 'section' })",
    verdict: 'native',
    target: '原生插件详情的 DesktopConnectorAccountView（DesktopPluginsPane 的 BundleOverview）',
    reason: '工厂按连接器账号渲染在自定义服务器卡内。原生侧已有同一账号态的原生投影：' +
      'DesktopConnectorAccountView 用宿主投影的 DesktopConnectorAccount 画出标题 / 状态 /' +
      '动作 / 提示；因此不再另开 ArkWeb，避免同一账号出现两份界面'
  }
];

/** id 集合（供门禁做白名单对账；重复 id 直接判红）。 */
export function settingsDomainSlotIds() {
  const ids = SETTINGS_DOMAIN_SLOTS.map((row) => row.id);
  return ids;
}

/** 按 id 取台账行。 */
export function settingsDomainSlot(id) {
  return SETTINGS_DOMAIN_SLOTS.find((row) => row.id === String(id)) ?? null;
}

/** 本域应当 native 的槽（台账判 native 且给了 target）。 */
export function convertibleSlots() {
  return SETTINGS_DOMAIN_SLOTS.filter((row) => row.verdict === 'native' && typeof row.target === 'string');
}
