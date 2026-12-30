#!/usr/bin/env node
/**
 * 门禁：手机鸿蒙原生移动 UI 首期垂直线（2026-12-19）。
 *
 * 覆盖：界面风格偏好与默认策略、原生壳共享 SessionHub / 主机切换 / 会话与输入区、
 * WebApp 热切换与账号菜单入口、远端代理路径前缀与 Origin 兼容。
 * 用法：node tools/check-mobile-ui.mjs [--self-test]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const problems = [];
const passed = [];
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const must = (cond, label) => { if (cond) passed.push(label); else problems.push(label); };
const has = (text, needle) => text.includes(needle);

const prefs = read('platform/src/main/ets/system/LocalPrefs.ets');
must(has(prefs, "export enum UiStyle") && has(prefs, "HARMONY = 'harmony'") && has(prefs, "DSH = 'dsh'"), 'LocalPrefs 定义 UiStyle 两档');
must(has(prefs, "export const KEY_UI_STYLE: string = 'dshMobileUiStyle'"), 'AppStorage 界面风格键单点定义');
must(has(prefs, "loadUiStyle") && has(prefs, "saveUiStyle") && has(prefs, "loadActiveHost") && has(prefs, "saveActiveHost"), '偏好持久化含界面风格与当前主机');
must(has(prefs, 'loadUiStyleSync') && has(prefs, 'saveUiStyleSync') && has(prefs, 'getPreferencesSync'), '界面风格支持建窗前同步读取/落盘（避免首帧误挂 ArkWeb）');
must(has(prefs, "PREF_KEY_UI_STYLE") && has(prefs, 'return undefined;'), '界面风格无记录返回 undefined（交给首次启动策略）');
must(!has(prefs, "const KEY_UI_STYLE: string = 'uiStyle'"), '内部偏好键与导出 AppStorage 键不重名');

const ability = read('phone/src/main/ets/entryability/EntryAbility.ets');
must(has(ability, 'KEY_UI_STYLE') && has(ability, 'KEY_UI_STYLE_NOTICE'), 'EntryAbility 启动发布界面风格与一次性提示');
must(has(ability, 'upgraded = bundle.updateTime > bundle.installTime + 1000'), '新装/升级用 installTime/updateTime 判定');
must((ability.split('style = UiStyle.DSH;').length - 1) === 2 && !has(ability, 'style = upgraded ? UiStyle.DSH : UiStyle.HARMONY'), '新装与升级均默认官方 DSH 原生界面');
must(has(prefs, 'PREF_KEY_UI_STYLE_POLICY') && has(prefs, 'UI_STYLE_POLICY_VERSION') && has(prefs, 'loadUiStylePolicyVersionSync') && has(prefs, 'saveUiStylePolicyVersionSync'), '界面风格默认策略版本支持同步读写');
must(has(ability, 'policy !== UI_STYLE_POLICY_VERSION') && has(ability, 'previous !== UiStyle.DSH'), '旧版自动落盘的鸿蒙原生偏好一次性归一为 DSH，之后保留用户手动选择');
must(has(ability, 'this.bootstrapUiStyleSync()') && has(ability, 'bootstrapUiStyleSync(): void'), 'EntryAbility 在 loadContent 前同步引导界面风格');
must(has(ability, "AppStorage.get<string>(KEY_UI_STYLE) === UiStyle.HARMONY") && has(ability, 'warmWebEngineOnce'), '原生界面启动不预热 ArkWeb 引擎');
must(has(ability, 'KEY_APP_FOREGROUND') && has(ability, 'fgTick + 1'), 'EntryAbility 回前台递增刷新信号');
must(has(ability, 'KEY_ACTIVE_HOST_ID') && has(ability, 'loadActiveHost'), '启动恢复上次当前主机');

const shell = read('phone/src/main/ets/mobile/MobileShell.ets');
const helpers = read('phone/src/main/ets/mobile/MobileHelpers.ets');
const theme = read('phone/src/main/ets/mobile/MobileTheme.ets');
const controls = read('phone/src/main/ets/mobile/MobileControls.ets');
must(existsSync(join(ROOT, 'phone/src/main/ets/mobile/MobileHostClient.ets')), '存在移动端 Host 管理客户端');
const client = read('phone/src/main/ets/mobile/MobileHostClient.ets');
must(has(client, '/dshm-hosts/api/list') && has(client, '/dshm-hosts/api/connect') && has(client, 'AuthSession'), 'Host 客户端复用本机 cookie 鉴权调 hosts API');
must(has(shell, 'SessionHub.shared()') && has(shell, 'subscribe(this.listener)'), '原生壳复用共享 SessionHub');
must(has(shell, '/__dshm_remote/') && has(shell, 'connectUrlFor'), '远端主机经本机同源代理接入 SessionHub');
must(has(shell, 'selectHost') && has(shell, 'LOCAL_HOST_ID'), '主机切换使用非空哨兵规避 @Builder 空串实参问题');
must(has(shell, 'onActiveHostStorageChanged') && has(shell, 'startOrRefresh'), '主机选择经 AppStorage @Watch 触发重连');
must(has(shell, 'switchStyle') && has(shell, 'UiStyle.HARMONY') && has(shell, 'UiStyle.DSH'), '原生壳提供两档界面风格切换');
must(has(shell, 'quickSend') && has(shell, 'sendDraft') && has(shell, 'cancelTurn'), '首期输入区含快捷新建发送、会话发送与停止');
must(has(shell, 'decideApproval') && has(shell, 'answerQuestion'), '待处理审批/提问可处理');
must(has(shell, "startsWith('<system-reminder>')"), '会话区过滤系统注入的 system-reminder');
must(has(shell, 'conversationEntries()') && has(shell, 'AssistantTurnCard') && has(shell, 'InlineToolRow'), '同轮助手多段输出合并到一张卡并收纳工具与思考');
must(!has(shell, "Text('DSH 助手')"), '助手回答卡片不再显示「DSH 助手」角标');
must(has(shell, 'conversationEntryHasContent') && has(shell, 'current.tools.push(item)') && has(shell, "if (item.reasoning.length > 0)"), '空内容助手消息不单独成卡，工具并入同轮卡片');
// 限定在挂载的根页、详情目标页和对应列表中检查，避免其他控件或旧注释掩盖接线回归。
function conversationChecks(page) {
  const methods = new Map();
  for (const [body, name] of page.matchAll(/^  (?:private )?(?:async )?(\w+)\([^\n]*\)[^{}\n]*\{[\s\S]*?^  \}/gm)) {
    methods.set(name, body.replace(/^\s*\/\/[^\n]*|\/\*[\s\S]*?\*\//gm, '').replace(/\s+/g, ''));
  }
  const get = name => methods.get(name) ?? '';
  const root = get('build');
  const tabs = get('RootTabsStack');
  const route = get('onChromeLayoutChanged');
  const destination = get('ConversationDestination');
  const view = get('ConversationView');
  const title = get('detailTitleBarContent');
  const scroll = get('scrollConversationToBottom');
  const composer = get('ConversationComposer');
  const surface = get('ConversationBarSurface');
  const banner = get('ConversationGoalBanner');
  const tools = get('conversationTools');
  const answer = get('AssistantTurnCard');
  const row = get('ConversationEntryRow');
  const part = get('ConversationPartView');
  const reasoning = get('ConversationReasoning');
  const activity = get('InlineToolRow');
  const fullDetail = activity.split('if(this.isToolExpanded(item.id)){')[1] ?? '';
  const selections = get('selectComposer');
  const homeBlock = get('HomeComposerBlock');
  const homeDictation = get('HomeDictationButton');
  const conversationDictation = get('ConversationDictationButton');
  const homeMenu = get('homeTools');
  const conversationMenu = get('conversationTools');
  const composerChip = get('onComposerChip');
  const menuOptions = get('addMenuOptions');
  const titleStyle = get('immersiveTitleBarStyle');
  const homeTab = get('HomeTab');
  const sessionsTab = get('SessionsTab');
  const tasksTab = get('TasksTab');
  const meTab = get('MeTab');
  return [
    [root.includes('HdsNavigation(this.hdsStack){') && root.includes('.mode(NavigationMode.Stack)')
      && root.includes('.navDestination(this.ConversationDestination)') && root.includes('.hideTitleBar(true,false)')
      && root.includes('this.RootTabsStack(') && !root.includes('this.ConversationView()')
      && destination.includes('HdsNavDestination(){this.ConversationView()'),
    '四个主页隐藏根标题栏，详情通过 HDS 导航栈独立进出'],
    [/@Watch\('onChromeLayoutChanged'\)\s+private detailOpen:/.test(page)
      && /if\(this\.detailOpen\)\{if\(this\.hdsStack\.size\(\)===0\)\{this\.hdsStack\.pushPathByName\('conversation',this\.snap\.selectedSessionId,true\)/.test(route)
      && /else\{[^{}]*if\(this\.hdsStack\.size\(\)>0\)\{this\.hdsStack\.pop\(true\)/.test(route)
      && destination.includes('.onBackPressed(():boolean=>{this.onShellBackTick();returntrue;})'),
    '详情栈只进一层，系统返回沿用浮层优先的返回链'],
    [route.includes('this.rootKeyboardOpen=!this.detailOpen&&this.keyboardOpen;')
      && get('onComposerKeyboardChanged').includes('this.rootKeyboardOpen=!this.detailOpen&&this.keyboardOpen;')
      && tabs.includes('.barHeight(this.rootKeyboardOpen?0:56)')
      && tabs.includes('.barFloatingStyle(this.rootKeyboardOpen?undefined:{')
      && tabs.includes('systemMaterialEffect:{materialType:hdsMaterial.MaterialType.IMMERSIVE'),
    '根页键盘展开时隐藏悬浮页签，详情输入不改变根页布局'],
    [root.includes('.bindToScrollable([this.homeScroller,this.sessionsScroller,this.tasksScroller,this.meScroller])')
      && destination.includes('.bindToScrollable([this.detailScroller])'),
    '根页和详情标题各自绑定滚动容器'],
    [destination.includes('.titleMode(HdsNavDestinationTitleMode.MINI)')
      && destination.includes('.titleBar({') && destination.includes('avoidLayoutSafeArea:true')
      && destination.includes('enableComponentSafeArea:true')
      && destination.includes('content:this.detailTitleBarContent()')
      && destination.includes('style:this.immersiveTitleBarStyle()')
      && titleStyle.includes('MaterialType.IMMERSIVE') && titleStyle.includes('ScrollEffectType.IMMERSIVE_GRADIENT_BLUR')
      && titleStyle.includes('maskExtraHeight:0') && titleStyle.includes('BlurStrategy.ENABLE'),
    '详情使用 HDS 小标题、沉浸材质和无黑边的滚动渐变模糊'],
    [view.includes('.contentStartOffset(0)') && view.includes('.clip(false)') && view.includes('.cachedCount(4,true)')
      && !view.includes('this.detailGoalHeight')
      && titleStyle.includes('thermoCtrl:true') && titleStyle.includes('materialLevel:hdsMaterial.MaterialLevel.ADAPTIVE')
      && titleStyle.split('systemMaterialEffect:').length === 2
      && !(view + destination + composer + surface).includes('.backdropBlur('),
    '消息滚到标题下方，顶部系统自适应材质只模糊一次'],
    [tabs.includes('LayoutPolicy.matchParent') && tabs.includes('.clip(false)')
      && tabs.includes('.ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM],[LayoutSafeAreaEdge.TOP,LayoutSafeAreaEdge.BOTTOM])')
      && [homeTab, sessionsTab, tasksTab, meTab].every(tabView => tabView.includes('HdsNavigation(){')
        && tabView.includes('avoidLayoutSafeArea:true') && tabView.includes('style:this.immersiveTitleBarStyle()')),
    '根页签全屏贯通且四个页签各自接入原生 HDS 标题栏沉浸光感'],
    [!view.includes('this.ConversationGoalBanner()') && /Column\(\)\{this\.ConversationGoalBanner\(\)Column\(\{[^}]*\}\)\{/.test(surface)
      && banner.includes('if(this.snap.planActive)') && banner.includes("this.onComposerChip('plan')")
      && banner.includes('Text(this.snap.goalText)') && banner.includes('this.showGoalText()')
      && get('showGoalText').includes('message:this.snap.goalText')
      && get('goalStripHeight').includes('this.snap.goalText.length>0||this.snap.planActive')
      && get('conversationBarHeight').includes('this.goalStripHeight()') && composer.includes('this.goalStripHeight()')
      && get('detailComposerContentHeight').includes('this.conversationBarHeight()'),
    '目标和计划位于输入浮层上方，可查看完整目标，预留高度同步变化'],
    [view.includes('this.ConversationComposer()') && !view.includes('HdsTabs()')
      && composer.includes('HdsTabs(){TabContent(){}.tabBar(this.ConversationBarSurface())}')
      && /\.barBackgroundBlurStyle\(BlurStyle\.NONE\)(?:\.focusOnTouch\(false\))?TextInput\(\{text:this\.editorText\(this\.editorRevision\),placeholder:/.test(composer)
      && composer.includes('.id(COMPOSER_INPUT_ID_CONVERSATION)')
      && composer.includes('.enableKeyboardOnFocus(true)')
      && composer.includes('this.editSessionInput(text)') && composer.includes('this.sendDraft()')
      && !surface.includes('TextInput(') && get('editorText').includes('this.sessionInput.text')
      && composer.includes('.onSubmit(') && composer.includes('.onChange('),
    '原生输入框独立覆盖在 HDS 底栏上，保留编辑和键盘提交'],
    [/\.bindPopup\(this\.chatToolsVisible,this\.addMenuOptions\(false\)\)/.test(surface)
      && surface.includes('ConversationSendButton({')
      && surface.includes('this.sendDraft()') && surface.includes(".systemMaterial(tintedMaterial('regular',false,")
      && surface.includes('this.ConversationDictationButton()') && ['model', 'permission'].every(k => surface.includes("this.onComposerChip('" + k + "')")) &&
      ['attach', 'camera', 'image', 'goal', 'files', 'commands', 'plan'].every(k => tools.includes("this.onComposerChip('" + k + "')")),
    '消息输入栏保留模型、权限、语音和发送，加号浮层提供附件等七项工具'],
    [row.includes('Text(entry.body)') && row.includes('.fontSize(this.chatBodyFontSize)')
      && row.includes(".backgroundColor(this.nativeDark?'#292929':'#F0F3F9')")
      && row.includes('.copyOption(CopyOptions.LocalDevice)') && !row.includes('.maxLines(')
      && row.includes('this.AssistantTurnCard(entry)'),
    '用户消息使用明暗中性底色，保留完整正文、字号和复制'],
    [answer.includes('if(entry.reasoning.length>0){this.ConversationReasoning(entry)}if(entry.parts.length===1)')
      && reasoning.includes('this.toggleReasoning(entry.id)')
      && reasoning.includes('if(this.isReasoningExpanded(entry.id)){Text(entry.reasoning)')
      && reasoning.includes('.copyOption(CopyOptions.LocalDevice)') && !reasoning.includes('.maxLines(')
      && get('isReasoningExpanded').includes('this.expandedReasons.indexOf(id)>=0')
      && selections.includes('this.expandedReasons=[]'),
    '思考独立置顶，切换会话默认收起，展开保留完整内容'],
    [answer.includes('this.ConversationPartView(entry.parts[0])')
      && answer.includes('ForEach(entry.parts,(part:ConversationPart)=>{this.ConversationPartView(part)}')
      && part.includes("if(part.kind==='tool'){this.InlineToolRow(part.item)")
      && part.includes("if(part.kind==='error'){Text(part.text)") && part.includes('.fontColor(Light.DANGER)')
      && part.includes('this.AnswerText(part.text)') && !part.includes('.maxLines(')
      && get('AnswerText').includes('MarkdownView({text:body,') && !get('AnswerText').includes('.maxLines('),
    '同轮正文、工具和错误按片段次序绘制，保留 Markdown 和完整错误提示'],
    [row.includes("if(entry.role==='item'){this.InlineToolRow(entry.item)")
      && get('activitySymbol').includes('isCommandTool(item)')
      && get('activityLabel').includes('expanded?activityDetail(item,ctx):activitySummary(item,ctx)')
      && activity.includes('Text(this.activityLabel(item,false))') && activity.includes('.maxLines(1)')
      && activity.includes('sys.symbol.chevron_right') && activity.includes('this.toggleTool(item.id)')
      && get('isToolExpanded').includes('this.expandedTools.indexOf(id)>=0') && selections.includes('this.expandedTools=[]')
      && fullDetail.startsWith('Text(this.activityLabel(item,true))')
      && fullDetail.includes('.copyOption(CopyOptions.LocalDevice)') && !fullDetail.includes('.maxLines('),
    '命令、工具与特殊事件使用一行摘要，各自按需展开完整详情'],
    [answer.includes('this.toggleReadAloud(entry)') && answer.includes('this.shareAssistantText(entry)') &&
      ['chat_read', 'chat_read_stop', 'chat_share'].every(id => answer.includes('app.string.' + id)),
    '精简消息卡保留朗读、停止和分享及读屏标签'],
    [title.includes('mainTitle:this.snap.selectedTitle') && title.includes('subTitle:this.composerHint()')
      && title.includes('menu:{value:items') && title.includes('if(this.snap.running){items.push(')
      && title.includes('this.stopTurn()') && title.includes('this.archiveCurrentSession()')
      && !title.includes('stackBuilder:') && !title.includes('bottomBuilder:'),
    '详情标题、副标题和操作菜单由系统标题栏承载'],
    [destination.includes('.systemTransition(NavigationSystemTransitionType.DEFAULT)')
      && !/\.custom(?:NavContent)?Transition\(/.test(root + destination)
      && !/\.translate\(\{x:/.test(root + destination + view)
      && !/setTimeout\(|\.animateTo\(/.test(route + destination + title)
      && !/\b(?:detailShift|detailSlideOffset|detailTitleIn|detailBackIn|syncDetailTitleAnimation|detailTitleEnterToken)\b/.test(page),
    '标题与内容使用同一系统转场，移除手写分层位移和延时淡入'],
    [/List\(\{[^}]*initialIndex:this\.conversationRowSource\.totalCount\(\)/.test(view)
      && view.includes('scroller:this.detailScroller')
      && /LazyForEach\(this\.conversationRowSource,[\s\S]*?ListItem\(\)\{Column\(\)\.width\('100%'\)\.height\(this\.detailComposerContentHeight\(\)\+12\)/.test(view),
    '会话从末尾输入浮层留白项开始排版，避免首屏先出现历史顶部'],
    [scroll.includes('this.detailScrollFrame=frame;this.getUIContext().postFrameCallback(frame)')
      && scroll.includes('this.detailScrollFrame!==undefined') && scroll.includes('this.detailScrollFrame!==frame')
      && scroll.includes('!this.detailAtBottom') && scroll.includes('sessionId!==this.snap.selectedSessionId')
      && scroll.includes('this.conversationRowSource.totalCount()')
      && scroll.includes('this.detailScroller.scrollToIndex(total,false,ScrollAlign.END)')
      && /\.onScrollStart\(\(\)=>\{[^{}]*this\.detailScrollFrame=undefined;/.test(view)
      && !scroll.includes('setTimeout(') && !view.includes('.onAppear(()=>{this.scrollConversationToBottom()'),
    '按帧合并滚动，贴底时跟随至对话及待答项尾部，阅读历史时保留位置'],
    [(homeBlock.match(/this\.HomeDictationButton\(\)/g) || []).length === 1
      && homeBlock.includes('this.editHomeInput(text)')
      && homeDictation.includes('this.homeDictationActive()')
      && homeDictation.includes('this.toggleHomeDictation()')
      && homeDictation.includes('.backgroundColor(Color.Transparent)')
      && homeDictation.includes('mobile_dictation_listening') && homeDictation.includes('mobile_dictation_start')
      && get('homeDictationActive').includes('this.dictationActive()&&this.dictationTargetHome')
      && get('toggleHomeDictation').includes('this.toggleDictationFor(true)'),
    '首页输入卡保留空心麦克风语音按钮，听写中切换停止且不误触'],
    [!page.includes('sys.symbol.mic_fill')
      && homeDictation.includes("SymbolGlyph($r('sys.symbol.mic'))")
      && conversationDictation.includes("SymbolGlyph($r('sys.symbol.mic'))")
      && homeDictation.includes("SymbolGlyph($r('sys.symbol.square_fill'))")
      && conversationDictation.includes("SymbolGlyph($r('sys.symbol.square_fill'))"),
    '首页与会话语音按钮统一使用空心麦克风图标，听写中显示停止'],
    [/\.onClick\(\(\)=>\{this\.homeToolsVisible=true;\}\)\.bindPopup\(this\.homeToolsVisible,this\.addMenuOptions\(true\)\)/.test(homeBlock)
      && /\.onClick\(\(\)=>\{this\.chatToolsVisible=true;\}\)\.bindPopup\(this\.chatToolsVisible,this\.addMenuOptions\(false\)\)/.test(surface)
      && !homeBlock.includes('this.openComposerSheet()')
      && !page.includes('.bindMenu(')
      && menuOptions.includes('builder:home?():void=>this.homeTools():():void=>this.conversationTools()')
      && menuOptions.includes('placement:Placement.TopLeft')
      && menuOptions.includes('enableArrow:false')
      && menuOptions.includes('focusable:false')
      && menuOptions.includes('keyboardAvoidMode:KeyboardAvoidMode.DEFAULT')
      && page.includes("keyboardAvoidMode: this.sheet === 'model' || this.sheet === 'permission'")
      && page.includes('? SheetKeyboardAvoidMode.NONE : SheetKeyboardAvoidMode.TRANSLATE_AND_SCROLL')
      && get('onFeatureSheetDisappear').includes('this.scheduleComposerFocusRestore(')
      && menuOptions.includes('autoCancel:true')
      && menuOptions.includes('radius:22')
      && menuOptions.includes('targetSpace:6')
      && menuOptions.includes('systemMaterial:this.sheetSystemMaterial()')
      && menuOptions.includes('onStateChange:(event:PopupStateChangeParam):void=>{if(!event.isVisible){')
      && menuOptions.includes('if(home){this.homeToolsVisible=false;}else{this.chatToolsVisible=false;}')
      && menuOptions.includes('this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS)')
      && menuOptions.includes('options.popupColor=Light.CARD_STRONG')
      && homeBlock.includes('.focusOnTouch(false)') && surface.includes('.focusOnTouch(false)'),
    '首页与会话加号改用 focusable:false 的浮层菜单保持键盘，保留系统材质并在收起时复位可见态与输入焦点'],
    [['photo', 'image', 'file'].every(k => homeMenu.includes("this.pickHomeStaged('" + k + "')"))
      && homeMenu.includes('this.openHomeGoalEditor()')
      && homeMenu.includes('this.toggleHomePlanNext()')
      && homeMenu.includes('this.openCommandsSheet()')
      && ["camera", "picture", "doc_text", "scope", "list_bullet", "code"].every(k => homeMenu.includes("$r('sys.symbol." + k + "')"))
      && (homeMenu.match(/this\.AddToolDivider\(\)/g) || []).length === 2,
    '首页加号菜单分发拍照/图片/文件、目标与计划、斜杠命令'],
    [['attach', 'camera', 'image', 'goal', 'files', 'commands', 'plan'].every(k => conversationMenu.includes("this.onComposerChip('" + k + "')"))
      && ["camera", "picture", "doc_text", "scope", "list_bullet", "folder", "code"].every(k => conversationMenu.includes("$r('sys.symbol." + k + "')"))
      && conversationMenu.includes("$r('app.string.mobile_add_workspace')")
      && (conversationMenu.match(/this\.AddToolDivider\(\)/g) || []).length === 2,
    '会话加号菜单分发相机/相册/文件、目标与计划、工作区与命令七项'],
    [composerChip.includes("kind==='commands'){this.openCommandsSheet();")
      && composerChip.includes("kind==='files'){this.openFilesSheet();")
      && composerChip.includes("kind==='attach'){this.addAttachment().catch(")
      && composerChip.includes("kind==='camera'){this.addPhoto().catch(")
      && composerChip.includes("kind==='image'){this.addAttachment(true).catch(")
      && composerChip.includes("kind==='plan'){this.togglePlan().catch(")
      && composerChip.includes("kind==='goal'){this.openSessionGoalEditor();")
      && get('submitSessionGoal').includes('this.hub.createGoal(objective)')
      && get('currentGoalEditor').includes('this.goalSession===this.hub.snapshot().selectedSessionId'),
    '会话工具按类型分发，相册走图片附件，目标在当前会话确认后提交'],
    [get('sendDraft').includes('if((!text&&!hasAttachments)||!sid||this.sending')
      && get('sendDraft').includes('constpendingAttachments:PendingAttachment[]=this.hub.snapshot().attachments.slice();')
      && get('sendDraft').includes('consthasAttachments:boolean=pendingAttachments.length>0;')
      && get('sendDraft').includes('if(text.length>0){constcommand:CommandCandidate|undefined=this.findCommandForText(text);')
      && get('sendDraft').includes("constpromptText:string=text.length>0?text:'请查看附件';")
      && get('sendDraft').includes('this.hub.sendPrompt(promptText,')
      && surface.includes('ready:(this.sessionHasText||this.snap.attachments.length>0)&&!this.dictationActive()&&!this.sending&&!this.attachBusy&&!this.connectBusy')
      && get('homeCanSend').includes('return(this.homeInput.text.trim().length>0||this.homeInput.files.length>0)'),
    '消息允许仅附件无文字发送，听写、上传与发送中禁用']
  ];
}
for (const [condition, message] of conversationChecks(shell)) must(condition, message);
if (process.argv.includes('--self-test')) {
  const regressions = [
    ['HdsNavigation(this.hdsStack)', 'HdsNavigation()'],
    ['.navDestination(this.ConversationDestination)', ''],
    ['this.hdsStack.pop(true)', 'this.hdsStack.pop(false)'],
    ['.barHeight(this.rootKeyboardOpen', '.barHeight(this.keyboardOpen'],
    ['.bindToScrollable([this.detailScroller])', ''],
    ['.contentStartOffset(0)\n          .cachedCount(4, true)', '.contentStartOffset(68)\n          .cachedCount(4)'],
    ['avoidLayoutSafeArea: true,\n      enableComponentSafeArea: true,\n      content: this.detailTitleBarContent(),', 'avoidLayoutSafeArea: false,\n      enableComponentSafeArea: true,\n      content: this.detailTitleBarContent(),'],
    ['this.ConversationGoalBanner()', ''],
    ['this.showGoalText()', ''],
    ['keyboardAvoidMode: KeyboardAvoidMode.DEFAULT', 'keyboardAvoidMode: KeyboardAvoidMode.NONE'],
    ['? SheetKeyboardAvoidMode.NONE', '? SheetKeyboardAvoidMode.RESIZE_ONLY'],
    ['.bindPopup(this.homeToolsVisible, this.addMenuOptions(true))', '.bindMenu(this.homeToolsVisible, this.addMenuOptions(true))'],
    ['.bindPopup(this.chatToolsVisible, this.addMenuOptions(false))', '.bindPopup(this.chatToolsVisible, this.addMenuOptions(true))'],
    ['      builder: home ? (): void => this.homeTools() : (): void => this.conversationTools(),', '      builder: home ? (): void => this.homeTools() : (): void => this.homeTools(),'],
    ['      focusable: false,', '      focusable: true,'],
    ['if (!event.isVisible) {', 'if (event.isVisible) {'],
    ['      targetSpace: 6,\n      systemMaterial: this.sheetSystemMaterial(),\n      onStateChange:', '      targetSpace: 6,\n      systemMaterial: undefined,\n      onStateChange:'],
    ['options.popupColor = Light.CARD_STRONG;', 'options.backgroundColor = Light.CARD_STRONG;'],
    ['          this.scheduleComposerFocusRestore(COMPOSER_FOCUS_RESTORE_DELAY_MS);\n        }\n      }\n    };', '          this.scheduleComposerFocusRestore(0);\n        }\n      }\n    };'],
    ['ready: (this.sessionHasText || this.snap.attachments.length > 0) && !this.dictationActive()', 'ready: this.sessionHasText && !this.dictationActive()'],
    ["const promptText: string = text.length > 0 ? text : '请查看附件';", 'const promptText: string = text;'],
    ['this.homeInput.text.trim().length > 0 || this.homeInput.files.length > 0', 'this.homeInput.text.trim().length > 0'],
    ['this.hub.createGoal(objective)', 'this.hub.createGoal(other)'],
    ['this.goalStripHeight() + COMPOSER_SHADOW_TOP_ROOM', 'COMPOSER_SHADOW_TOP_ROOM'],
    ['.tabBar(this.ConversationBarSurface())', '.tabBar(this.ConversationComposer())'],
    ['this.editorText(this.editorRevision)', 'this.sessionInput.text'],
    ['  ConversationBarSurface() {', '  ConversationBarSurface() {\n    TextInput({})'],
    ['  ConversationView() {', '  ConversationView() {\n    Column().backdropBlur(12)'],
    ["'#292929' : '#F0F3F9'", "'#0000FF' : '#0000FF'"],
    ['this.ConversationReasoning(entry)', ''],
    ['if (this.isReasoningExpanded(entry.id))', 'if (true)'],
    ['Text(entry.reasoning)', 'Text(entry.reasoning).maxLines(200)'],
    ['this.ConversationPartView(entry.parts[0])', ''],
    ['this.ConversationPartView(part)', ''],
    ['this.AnswerText(part.text)', 'this.AnswerText(part.text.slice(0, 100))'],
    ['this.InlineToolRow(entry.item)', ''],
    ['this.InlineToolRow(part.item)', ''],
    ['if (this.isToolExpanded(item.id))', 'if (true)'],
    ['Text(this.activityLabel(item, true))', 'Text(this.activityLabel(item, true)).maxLines(200)'],
    ['this.expandedTools = [];', ''],
    ['thermoCtrl: true', 'thermoCtrl: false'],
    ["this.pickHomeStaged('file')", "this.pickHomeStaged('photo')"],
    ["this.onComposerChip('camera')", ''],
    ['app.string.chat_read_stop', 'app.string.chat_read'],
    ['HdsNavDestinationTitleMode.MINI', 'HdsNavDestinationTitleMode.FULL'],
    ['subTitle: this.composerHint()', "subTitle: ''"],
    ['menu: { value: items', 'menu: { value: []'],
    ['NavigationSystemTransitionType.DEFAULT', 'NavigationSystemTransitionType.NONE'],
    ['  ConversationView() {', '  ConversationView() {\n    Row().translate({ x: 200 })'],
    ['  private onChromeLayoutChanged(): void {', '  private onChromeLayoutChanged(): void {\n    setTimeout(() => {}, 16);'],
    ['initialIndex: this.conversationRowSource.totalCount()', 'initialIndex: 0'],
    ['this.detailScrollFrame !== undefined', 'false'],
    ['.postFrameCallback(', '.postDelayedFrameCallback('],
    ['this.HomeDictationButton()', ''],
    ["$r('sys.symbol.mic')", "$r('sys.symbol.mic_fill')"],
    ['this.toggleHomeDictation();', 'this.toggleDictation();'],
    ['if ((!text && !hasAttachments) || !sid || this.sending || this.attachBusy || this.connectBusy ||', 'if (!text || !sid || this.sending || this.attachBusy || this.connectBusy ||'],
    ["this.onComposerChip('image')", "this.onComposerChip('attach')"],
    ['() => { this.openHomeGoalEditor(); }', '() => { this.showGoalText(); }'],
    ['true, () => { this.toggleHomePlanNext(); })', "true, () => { this.notice = ''; })"],
    ["kind === 'goal'", "kind === 'goal-removed'"]
  ];
  for (const [before, after] of regressions) {
    const mutant = shell.replace(before, after);
    must(mutant !== shell && conversationChecks(mutant).some(([ok, label]) => !ok && passed.includes(label)),
      '检出会话回归 ' + before);
  }
}
must(has(shell, "from '@kit.UIDesignKit'"), '原生壳使用 HDS / ArkUI API 26 能力');
must(has(shell, '@Watch(\'onAppForeground\')') && has(shell, 'resumeAfterForeground()'), '回前台补拉当前会话历史与运行态（补齐后台期间完成的消息）');
must(has(shell, 'bottomInset') && has(shell, 'align(Alignment.TopStart)'), '首期布局处理底部安全区与顶对齐');
must(has(shell, 'selectSessionModel') && has(shell, 'ModelSheetContent') && has(shell, 'modelPickEfforts'), '原生会话支持模型与推理强度选择');
must(has(shell, 'openPermissionSheet') && has(shell, 'PermissionSheetContent') && has(shell, 'refreshPermissionCatalog') && has(shell, 'setDefaultPermission'), '原生会话支持权限预设选择');
must(has(shell, 'executeCommand') && has(shell, 'CommandSheetContent') && has(shell, 'findCommandForText'), '原生输入区支持斜杠命令面板与直接执行');
must(has(shell, 'openWorkspace') && has(shell, 'toggleDirectory') && has(shell, 'openFile') && has(shell, 'FilesSheetContent'), '原生会话支持工作区文件树与文本预览');
must(has(shell, 'pickDocument') && has(shell, 'attachLocalFile') && has(shell, 'removeAttachment'), '原生输入区支持附件选择/上传/移除');
must(has(shell, 'steerQueuedItem') && has(shell, 'removeQueuedItem') && has(shell, 'queued.slice(0, 2)'), '原生会话支持排队项插话与移除');
must(has(shell, 'refreshGoal') && has(shell, 'goalText'), '原生会话读取并展示当前目标');
must(has(shell, 'togglePlan') && has(shell, 'planActive'), '原生会话支持计划模式切换');
must(has(shell, 'onComposerChip') && has(shell, 'FeatureSheetLayer'), '原生输入区工具条与功能 Sheet 已接入');
must(has(shell, 'SettingsSheetContent') && has(shell, 'SettingsModelsContent') && has(shell, 'SettingsCredentialsContent'), '原生设置中心含模型与凭据分区');
must(has(shell, 'SettingsPluginsContent') && has(shell, 'SettingsSkillsContent') && has(shell, 'SettingsPresetsContent'), '原生设置中心含插件、技能与预设分区');
must(has(shell, 'setDefaultModel') && has(shell, 'setCredential') && has(shell, 'unsetCredential') && has(shell, 'deleteAgentPreset'), '设置中心提供默认模型、凭据读写与预设删除');
must(has(shell, 'NewSessionSheetContent') && has(shell, 'confirmNewSession') && has(shell, 'ensureWorkspace'), '新建会话支持工作区与模型选择');
must(has(shell, 'sessionQuery') && has(shell, 'showArchived') && has(shell, 'archivedGroups') && has(shell, 'archiveSession'), '会话列表支持搜索与归档视图');
const appstateHub = read('appstate/src/main/ets/store/SessionHub.ets');
must(has(appstateHub, 'clearWorkspaceSelection()'), 'SessionHub 支持清除工作区选择以使用 Host 默认工作区');
must(has(appstateHub, 'resumeAfterForeground(): Promise<void>') && has(appstateHub, 'this.running = selectedRunning'), 'SessionHub 回前台刷新列表/轨迹并恢复运行态');
const materialKit = read('platform/src/main/ets/ui/ImmersiveMaterialKit.ets');
must(has(materialKit, 'export function tintedMaterial') && has(materialKit, 'uiMaterial.isImmersiveMaterialSupported'), '平台层提供 API 26 沉浸光感材质工厂与兼容保护');
must(has(shell, "from '@kit.UIDesignKit'") && has(shell, 'HdsNavigation') && has(shell, 'HdsTabs') && has(shell, 'hdsMaterial'), '移动原生壳采用官方 Demo 的 HDS 沉浸光感轨道');
must(has(shell, 'barOverlap(true)') && has(shell, 'vertical(false)') && has(shell, 'barPosition(BarPosition.End)'), '底部悬浮页签满足 HDS 材质生效三条件');
const phoneWebForShim = read('phone/src/main/ets/pages/WebApp.ets');
const tabletWebForShim = read('tablet/src/main/ets/pages/WebApp.ets');
must(phoneWebForShim.includes('dshm-extra-actions') && tabletWebForShim.includes('dshm-extra-actions') && phoneWebForShim.includes('shellKeyboardOpen'), 'DSH 原生 UI 的新增动作按钮统一收进输入卡片第二行（不挤占模型选择/第一行）');
must(has(shell, 'pickFolder') && has(shell, 'refreshWorkspaceRegistry') && has(shell, 'WorkspaceSheetContent'), '原生工作空间支持选择/创建并刷新注册表');
must(has(shell, 'permissionTarget') && has(shell, 'choosePermission') && has(shell, 'applyPermission') && has(shell, 'permissionNeedsConfirm') && has(shell, 'permissionConfirmOpen'), '权限弹层支持新会话默认权限选择与风险确认');
must(has(shell, 'this.mainRunningSessions()') && has(shell, 'buildSubagentRoster(mainRunning, this.snap.sessions,')
  && has(shell, 'this.subagentRoster()') && has(shell, 'this.subagentTrajectoryItems()')
  && has(shell, 'isSubagentSession(item)') && has(helpers, 'export function isSubagentSession(')
  && ['taskRunSource', 'taskSubSource', 'taskTrajSource'].every(source => has(shell, 'LazyForEach(this.' + source + ',')),
  '任务页展示运行中会话、子智能体名册与轨迹');
must(has(shell, 'SettingsGeneralContent') && has(shell, 'SettingsPermissionsContent') && has(shell, 'SettingsUsageContent') && has(shell, 'SettingsDiagnosticsContent'), '设置中心接入通用设置、权限、用量与诊断');
const header = shell.slice(shell.indexOf('  SessionsHeaderRow() {'), shell.indexOf('  SessionsHeaderTabBar() {'));
must(has(shell, 'stackBuilder: (): void => { this.SessionsHeaderTabBar(); }') && has(shell, 'this.SessionsHeaderRow()')
  && has(header, 'TextInput({ text: this.sessionQuery') && has(header, 'SessionAddButton({')
  && has(shell, "Image($r('app.media.logo_dark'))"), '会话页独立承载搜索和新建控件');
const invalidMaterialUses = shell.split('\n').filter((line) => line.includes('.systemMaterial(this.')
  && !line.includes('modelDefaultDone') && !line.includes('permissionDone'));
must(invalidMaterialUses.length === 0, '内容区普通组件不再误挂无效 systemMaterial（仅 Sheet 主按钮条件材质例外）');
must(has(shell, '.bindSheet($$this.hostPickerOpen') && has(shell, '.bindSheet($$this.featureSheetVisible'), '主机选择与功能面板改为系统原生 bindSheet');
must(has(shell, 'systemMaterial: this.sheetSystemMaterial()') && has(materialKit, 'export function adaptiveMaterial')
  && has(shell, 'this.sheetMaterialDark !== this.nativeDark') && has(shell, 'adaptiveMaterial(false, Light.GLASS_SHADE)')
  && has(theme, 'static get GLASS_SHADE(): string { return nativeDarkValue ?'), '原生抽屉浮层使用随明暗主题变化的系统自适应沉浸材质');
must(has(shell, "SectionTitle('外观与个性化'") && has(shell, 'this.ThemeSheetContent()') && has(shell, 'this.StyleSheetContent()')
  && has(shell, 'this.openAboutFromSettings()') && has(shell, '.bindSheet($$this.aboutOpen, this.ProjectAboutSheet()')
  && has(shell, 'AboutPanel({'), '设置中心含外观与个性化分类与独立关于页');
const modelStack = shell.match(/  ModelsSettingsStack\(\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
must(has(shell, "MeFeatureRow('appearance'") && has(shell, "MeFeatureRow('presets'") && has(shell, "MeFeatureRow('model'")
  && /this\.ModelsHomeRow\([^\n]*'credentials',/.test(shell) && has(shell, 'this.openModelsPage(action)')
  && has(modelStack, 'this.SettingsCredentialsContent()') && has(modelStack, ".hitTestBehavior(this.modelsSubActive('credentials')")
  && has(shell, "MeFeatureRow('about'") && !has(shell, 'SettingsHubContent'), '设置项整合在我的页，凭据从模型设置进入，无抽屉里的设置中心首页');
must(has(shell, "from './MobileTheme'") && has(shell, 'setNativeDark(this.nativeDark)')
  && ['BG', 'GRAD_1'].every(name => has(theme, 'static get ' + name + "(): string { return nativeDarkValue ? '#000000'"))
  && has(theme, "static get SURFACE(): string { return nativeDarkValue ? '#14151A'"), '原生暗黑主题使用纯黑 OLED 背景与中性深灰表面');
must(has(shell, 'this.materialSupported') && has(shell, '.systemMaterial(tintedMaterial(') && has(shell, 'immersiveTitleBarStyle') && has(shell, 'immersiveMaterialSupported') && !has(shell, 'TopGlassOverlay'), '全局沉浸光感：顶栏/输入区/会话面板接入 API 26 HDS 与 systemMaterial 并移除旧 TopGlassOverlay');
must(has(shell, 'linearGradient') && has(shell, 'radialGradient'), '背景氛围层为悬浮页签与顶部玻璃提供可透视色层');
must(has(shell, 'detectHosts') && has(shell, 'hostsChecking') && has(shell, '检测在线并连接'), '远端主机支持在线检测并自动连接');
must(has(shell, 'visiblePlugins') && has(shell, 'experimentalPluginModules') && has(shell, '用户自行安装'), '插件列表只显示官方实验性插件与用户自行安装插件');
const homeComposer = shell.slice(shell.indexOf('  HomeComposerBlock() {'), shell.indexOf('  HomeComposerTabBar() {'));
const addButton = controls.slice(controls.indexOf('export struct SessionAddButton'), controls.indexOf('export struct HomeSendButton'));
must([homeComposer, addButton].every(source => has(source, "SymbolGlyph($r('sys.symbol.plus'))"))
  && has(shell, "from './MobileControls'") && has(addButton, ".accessibilityText('新建会话')")
  && has(shell, "SymbolGlyph($r('sys.symbol.plus_circle'))") && has(shell, "MeFeatureRow('pair', '新增主机'"),
  '首页附件和会话页新建按钮使用纯加号（新增主机入口保留带圈加号）');
const webIcon = read('phone/src/main/ets/mobile/WebUiIcon.ets');
must(has(shell, "from './WebUiIcon'") && has(shell, 'WebUiGlyph.MODEL') && has(shell, 'WebUiGlyph.PLUGIN') && has(shell, 'WebUiGlyph.SETTINGS') && has(shell, 'permissionWebGlyph(') && has(shell, 'app.media.webui_plugin_row') && has(webIcon, 'plugin-pinwheel-outline') && has(webIcon, 'data-outline') && has(webIcon, 'settings-outline') && has(webIcon, 'PermissionIcon.tsx') && existsSync(join(ROOT, 'phone/src/main/resources/base/media/webui_plugin_row.svg')), '模型/会话模式/插件/设置使用 WebUI 原始自定义图标路径（非系统符号）');
must(!has(shell, 'sys.symbol.AI_model') && !has(shell, 'sys.symbol.checkmark_shield') && !has(shell, 'sys.symbol.puzzle') && !has(shell, 'sys.symbol.gearshape'), '已移除对应的系统图标近似替代');
must(has(shell, "from './MobileHelpers'") && has(shell, 'experimentalPluginModules()')
  && has(helpers, "'@deepseek-ai/dsh-experimental-session-inspector'") && has(helpers, "'@deepseek-ai/dsh-terminal-panel'")
  && !has(helpers + shell, 'dsh-experimental-terminal-bundle'), '官方实验性插件按实际模块名匹配（非 bundle 别名）');
must(has(shell, 'const enabled: boolean | undefined = getBoolean(body, \'enabled\')') && has(shell, 'const phase: string | undefined = getString(body, \'state\')'), '悬浮球设置回包按字段局部更新，不覆盖运行态');
must(has(shell, 'PairingSheetContent') && has(shell, 'scanBarcode') && has(shell, 'QRCode(this.hostPairUri)') && has(shell, 'connectRemote'), '新增主机支持扫码配对与本机配对码');
must(has(shell, 'DeviceControlSheetContent') && has(shell, 'deviceAuthorize') && has(shell, 'deviceControlState'), '设备控制接入无线调试授权');
must(has(shell, 'discoverDevicePort') && has(client, 'deviceDiscover()') && has(client, '/dshm-device-control/discover'), '设备控制支持自动发现无线调试端口');
const deviceHost = read('hostcore/app/dshm-device-control.cjs');
must(has(deviceHost, 'normalized(node.label)') && has(deviceHost, 'haystack.toLowerCase().includes(wantedLower)'), '设备点击同时匹配 text/label（修复“知道了”按钮找不到）');
must(has(shell, 'HarmonySheetContent') && has(shell, 'floatingSave') && has(shell, 'openNativeCloudSync'), '鸿蒙特性接入云同步与悬浮球');
must(has(shell, "getString(body, 'sessionTitle')") && has(shell, "getString(body, 'content')") && has(shell, 'floatingContent') && has(shell, 'floatingPollTimer'), '手机原生面板按 Host 两行口径同步会话标题/任务状态并轮询刷新');
must(has(shell, "Text('后台继续任务')") && has(shell, 'BackgroundTransfer.confirm(isOn)') && has(shell, 'backgroundTransferEnabled'), '鸿蒙特性提供后台继续任务开关并写入后台保活偏好');
must(has(shell, 'AddModelSheetContent') && has(shell, 'submitAddModel') && has(shell, 'writeSettingPath') && has(shell, 'setCredential'), '模型设置支持新增自定义模型提供方与模型');
must(has(shell, 'setNativeTheme') && has(shell, 'KEY_NATIVE_DARK') && has(shell, '跟随系统') && has(shell, '浅色') && has(shell, '深色'), '主题支持明暗两套与跟随系统');
// DevEco 会将配置写成单引号和裸键。只归一化工程所用 JSON5 子集，保留字符串中的注释符号。
function parseProjectConfig(text) {
  const normalized = text.replace(/^\uFEFF/, '').replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[\w$]+(?=\s*:)/g, token => {
      if (token.startsWith('/')) return ' ';
      if (token.startsWith('"')) return token;
      if (token.startsWith("'")) {
        return '"' + token.slice(1, -1).replace(/\\.|"/g, part =>
          part === "\\'" ? "'" : (part === '"' ? '\\"' : part)) + '"';
      }
      return JSON.stringify(token);
    }).replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, token => token === ',' ? '' : token);
  try {
    return JSON.parse(normalized);
  } catch {
    // 不在异常中回显本机配置片段。
    throw new Error('工程 JSON5 解析失败，请检查模块和产品配置');
  }
}
const phoneModule = parseProjectConfig(read('phone/src/main/module.json5')).module;
must(phoneModule.metadata?.some(item => item.name === 'ohos.arkui.UIMaterial.state' && item.value === 'enable'),
  '手机模块开启应用级沉浸光感开关');
const buildProfile = parseProjectConfig(read('build-profile.json5'));
/* 本仓正式 build-profile 使用单一 default product（三端共用该 targetSdkVersion）；
   若本机/后继配置拆出 phone product 则优先核对该项。 */
const phoneProduct = buildProfile.app.products.find(product => product.name === 'phone')
  ?? buildProfile.app.products.find(product => product.name === 'default');
must(phoneProduct?.targetSdkVersion === '26.0.0', 'phone 产品 targetSdkVersion 为 26.0.0（ArkUI 沉浸光感硬前提）');

const web = read('phone/src/main/ets/pages/WebApp.ets');
must(has(web, "import { MobileShell } from '../mobile/MobileShell'"), 'WebApp 挂载移动原生壳');
must(has(web, '@StorageProp(KEY_UI_STYLE)') && has(web, 'applyUiStyle'), 'WebApp 订阅并热切换界面风格');
must(has(web, 'openUiStyleSwitch') && has(web, "'platformActiveHost'") && has(web, "'platformSetActiveHost'"), 'Web 桥暴露风格入口与当前主机同步');
must(has(web, "methodList: ['startPick'") && has(web, "'openUiStyleSwitch', 'platformActiveHost', 'platformActiveHostName', 'platformSetActiveHost'"), '新桥方法已登记 methodList');
must(has(web, "'setHorizontalGesture': (blocked: string)") && has(web, "'setHorizontalGesture'"), 'Web 桥暴露横向内容手势阻塞标记');
must(has(web, 'isHorizontalScrollTarget') && has(web, 'horizontalDragging') && has(web, 'overflowX'), 'Web 垫片识别表格/代码块/横向滚动容器并阻止误触侧栏');
must(has(web, 'if (dx > 0 && adx >= 72') && has(web, 'this.runSwipeShim(-1)') && has(web, "return 'noop';"), '手机侧栏手势只保留左滑（右滑不再打开右侧栏）');
must(has(web, "if (this.uiStyle === 'harmony')") && has(web, 'return;'), '原生激活时忽略隐藏 WebView 的主机回写');
must(has(web, 'syncWebActiveHost') && has(web, "sessionStorage.setItem('dshm.activeHostId'"), '切回 Web 时同步当前主机到 sessionStorage 并重载');
must(has(web, 'UiStyleSheet') && has(web, '界面风格'), '账号菜单原生 Sheet 提供风格卡片');
must(has(web, 'visibility(this.uiStyle === \'harmony\' ? Visibility.Visible : Visibility.None)'), '原生壳隐藏时保留状态（热切换不销毁）');
must(has(web, "if (this.uiStyle !== 'harmony' &&\n        (this.phase !== WebPhase.BOOTING || this.startupWebPrepared))"), '鸿蒙原生界面不挂载主 ArkWeb（不孵化 render 进程）');
must(has(web, 'releaseWebViewForNative()') && has(web, 'prepareWebViewForDsh()'), '原生模式卸载 Web 状态，切回 DSH 时重建并重新加载');
must(has(web, 'this.startupWebPrepared = false;') && has(web, 'this.startupControllerAttached = false;'), '重建 Web 时清理预挂状态避免停在 about:blank');
const httpClient = read('connection/src/main/ets/protocol/HttpClient.ets');
must(has(httpClient, 'body=[redacted]') && has(httpClient, 'const safeUrl'), 'HTTP 请求日志对配对/令牌/凭据体脱敏');

const menu = read('dshcompat/src/main/ets/WebAccountMenu.ets');
must(has(menu, 'function addUiStyle') && has(menu, "typeof b.openUiStyleSwitch !== 'function'"), '账号菜单按桥方法能力追加界面风格项');
must(has(menu, "label.textContent = '界面风格'") && has(menu, 'b.openUiStyleSwitch()'), '界面风格菜单项调用原生入口');
must(has(menu, "button[data-collapsed][aria-haspopup=\"menu\"]") && !has(menu, "button[data-signed-out][data-collapsed]"), '账号菜单触发匹配同时覆盖已登录/未登录态');
must(has(menu, 'items.length < 2 || items.length > 8') && has(menu, 'looksAccount'), '账号菜单项数量不写死并校验账号语义');
const remotePlugin = read('hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
must(has(remotePlugin, "UI_STYLE_PANEL_ID = 'dshm-ui-style'") && has(remotePlugin, 'function UiStylePanel'), 'DSH 侧栏插件提供界面风格面板');
must(has(remotePlugin, "label: () => '界面风格'") && has(remotePlugin, 'openUiStyleSwitch'), 'DSH 侧栏界面可直达原生风格切换');
must(has(remotePlugin, 'if (!uiStyleBridgeAvailable()) return;'), '界面风格侧栏项仅手机桥可用时注册');

const proxy = read('hostcore/app/dshm-host-proxy.cjs');
must(has(proxy, "split(',')") && has(proxy, '.some((item) => item === allowed)'), '远端代理接受 ArkTS 追加的逗号 Origin 列表');
must(has(proxy, "origins.length === 0 || !origins.some"), '远端代理仍拒绝无同源项的 Origin');

const addr = read('connection/src/main/ets/protocol/HostAddress.ets');
must(has(addr, 'origin: string;') && has(addr, 'pathPrefix: string;'), 'HostAddress 支持 origin/pathPrefix');
must(has(addr, 'const baseUrl: string = `${origin}${pathPrefix}`;') && has(addr, '`${wsScheme}://${authority}${pathPrefix}`'), 'HTTP/WS 基址都携带路径前缀');
const auth = read('connection/src/main/ets/protocol/AuthSession.ets');
must(has(auth, '${this.address.origin}/?token='), '认证交换仍打在站点根路径');
const mux = read('connection/src/main/ets/protocol/RemoteMux.ets');
must(has(mux, "this.origin.startsWith('http://')") && has(mux, "header['origin'] = this.origin"), 'RemoteMux 支持 http(s) 站点根的 Origin');
must(has(mux, 'Promise.race') && has(mux, '1200'), 'mux.close 有超时上限，主机切换不悬挂');
const conn = read('connection/src/main/ets/protocol/Connection.ets');
must(has(conn, 'new RemoteMux(base, () => this.jar.headerFor(authority), this.surface, origin)'), 'Connection 向 RemoteMux 传入站点根 Origin');
must(has(conn, '${address.origin}/'), '可达性探测使用站点根');

const plugin = read('hostcore/plugins/dshm-host-switch/lib/client.js');
must(has(plugin, 'platformActiveHost') && has(plugin, 'platformActiveHostName'), 'Web 主机插件可回退读取原生当前主机');
must(has(plugin, 'platformSetActiveHost'), 'Web 主机插件切换后同步原生当前主机');
const transport = read('phone/src/main/ets/pages/WebApp.ets');
must(has(transport, 'hb.platformActiveHost') && has(transport, 'sessionStorage.setItem(\'dshm.activeHostId\', id)'), '传输垫片在首次加载时采用原生当前主机');

if (problems.length === 0) {
  console.log(`# 门禁：手机鸿蒙原生移动 UI\nPASS ${passed.length} 项：风格/默认策略、原生壳、热切换、主机切换、代理路径前缀与 Origin 兼容。`);
  process.exit(0);
}
console.error(`# 门禁：手机鸿蒙原生移动 UI\n❌ ${problems.length} 项缺失：`);
for (const p of problems) console.error(`   - ${p}`);
process.exit(1);
