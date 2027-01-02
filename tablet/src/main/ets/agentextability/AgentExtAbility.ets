/**
 * 端侧 A2A：AgentExtensionAbility 服务端 · 标准 A2A 协议栈（docs/172 §5.4）。
 *
 * ## 这是什么
 *
 * 端侧 A2A 框架（API 24+）的服务端载体：**系统侧客户端**（小艺 Client Agent）连接本组件后，
 * 走标准 A2A 协议（`@kit.AgentFrameworkKit` 的 `createA2AServer`，API 26）交互：
 *
 *   onCreate    → createA2AServer(agentCard, agentOnData, want) 创建协议 Server
 *   onConnect   → server.start()          启动服务端
 *   onData      → server.onMessage(...)   客户端请求交给协议栈，响应经 proxy.sendData 回传
 *   onDisconnect/onDestroy → server.stop()
 *
 * `agentOnData(method, context)` 按 A2A 消息指令分发：
 *   - Execute            → 白名单匹配「新建会话」→ 复用已验证通道
 *                          （AppStorage 'dshLaunchAction' → WebApp 消费 → 注入点击前端按钮），
 *                          产物 application/json；未命中 → COMPLETED + 能力提示（不出答复会被平台判失败）
 *   - Cancel             → 当前无长任务可取消，仅记日志
 *   - PerceptionSuggest  → 感知建议 chips（小艺初始化期间询问推荐词）
 *   - GetOpening         → 应用开场白（与 agent_config.json 的 extension.opening 保持一致）
 *
 * ## 接入三件套（官方口径）
 *
 * 1. 本文件（AgentExtensionAbility 生命周期实现）；
 * 2. `module.json5` 的 `extensionAbilities` 项：`type: "agent"` + `exported: true` +
 *    metadata `ohos.extension.agent` → `$profile:agent_config`；
 * 3. `resources/base/profile/agent_config.json`（AgentCard：agentId/name/skills/appInfo...）。
 *
 * ## 平台侧（不在本文件范围）
 *
 * 小艺开放平台"端 A2A 模式"需关联 AGC 已发布应用、填写**应用服务名称**（= module.json5 里
 * `type:"agent"` 那一项的 `name`，即 `AgentExtAbility`，**写错即无法通信**）、导入本模块
 * `agent_config.json`。
 *
 * ## 认证口径（首版）
 *
 * `onAuth` 直接放行（本地联调）；真正的 A2A 握手校验待平台联调阶段在 onAuth 内对齐 ——
 * 在此之前，本组件可被执行的只有 new-session 一个白名单动作，无更高破坏面。
 *
 * 真机判据：hilog 搜 `DSHM-A2A`（本组件）与 `DSHM-ACTION`（页面侧，被触发时）。
 */
import { AgentExtensionAbility, common, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import {
  createA2AServer,
  Message,
  OnDataCallback,
  Part,
  RequestContext,
  Role,
  Server,
  TaskArtifactParam,
  TaskState,
  TaskStatus
} from '@kit.AgentFrameworkKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'DSHM-A2A';

/** 应用开场白 —— ⚠ 与 agent_config.json 的 extension.opening 逐字一致（两处手工同步） */
const OPENING: string = '你好，我是 DSHM 智能体，可以帮你新建 AI 会话，开始一段对话。';
const OPENING_QUESTIONS: string[] = ['新建会话', '帮我新建一个 AI 会话'];
const UI_CARD_RENDER_GRACE_MS: number = 800;

/** 动态开场白数据（Part.data.openingTexts） */
interface OpeningTexts {
  openingText?: string;
  openingQuestions?: string[];
}

interface OpeningData {
  openingTexts: OpeningTexts;
}

/** UI 卡片数据（Part.data.uiExtensionCard） */
interface UIExtensionCardInfo {
  cardId: string;
  bundleName: string;
  moduleName: string;
  abilityName: string;
  payload: string;
  dimension: string;
  encrypted: boolean;
  summary: string;
}

interface UIExtensionCardData {
  uiExtensionCard: UIExtensionCardInfo;
}

/** PerceptionSuggest chips 候选（小艺 AgentChips 报文格式） */
interface SuggestionCandidate {
  text: string;
  reply: string;
}

interface ChipsData {
  suggestionCandidates: SuggestionCandidate[];
}

export default class AgentExtAbility extends AgentExtensionAbility {
  /** 连接代理（onConnect 保存、onDisconnect 清理；供将来主动推送用） */
  private hostProxy: common.AgentHostProxy | null = null;
  /** A2A 协议 Server（onCreate 创建；协议栈处理请求/状态/产物） */
  private server: Server | null = null;

  /**
   * A2A 指令分发（协议栈回调）：按 method 分发到各 handler。
   * 真正的业务动作只有 new-session 一个白名单（见 handleExecute）。
   */
  private agentOnData: OnDataCallback = (method: string, context: RequestContext): void => {
    switch (method) {
      case 'Execute': {
        this.handleExecute(context);
        break;
      }
      case 'Cancel': {
        hilog.info(DOMAIN, TAG, 'Cancel：当前无长任务可取消');
        break;
      }
      case 'PerceptionSuggest': {
        this.handleChips(context);
        break;
      }
      case 'GetOpening': {
        this.handleOpening(context);
        break;
      }
      default: {
        hilog.info(DOMAIN, TAG, '未处理的 A2A method=%{public}s', method);
        break;
      }
    }
  };

  async onCreate(want: Want): Promise<void> {
    hilog.info(DOMAIN, TAG, 'onCreate');
    try {
      this.server = createA2AServer(this.context.agentCard, this.agentOnData, want);
    } catch (err) {
      const e = err as BusinessError;
      hilog.error(DOMAIN, TAG, 'createA2AServer 失败 code=%{public}d msg=%{public}s', e.code, e.message);
    }
  }

  onConnect(want: Want, proxy: common.AgentHostProxy): void {
    hilog.info(DOMAIN, TAG, 'onConnect');
    this.hostProxy = proxy;
    this.server?.start();
  }

  onAuth(proxy: common.AgentHostProxy, handshakeData: string): void {
    hilog.info(DOMAIN, TAG, 'onAuth len=%{public}d', handshakeData.length);
    try {
      /* 标准 A2A 协议：由协议栈生成密钥协商应答，经 authorize 回传。 */
      const reply: string = this.server?.onAuth(handshakeData) ?? '';
      if (reply.length === 0) {
        hilog.warn(DOMAIN, TAG, 'onAuth 无协商应答');
        return;
      }
      proxy.authorize(reply);
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'authorize 失败 code=%{public}d msg=%{public}s', e.code, e.message);
    }
  }

  onData(proxy: common.AgentHostProxy, data: string): void {
    hilog.info(DOMAIN, TAG, 'onData len=%{public}d', data.length);
    this.server?.onMessage(data, (response: string): void => {
      try {
        proxy.sendData(response);
      } catch (err) {
        const e = err as BusinessError;
        hilog.warn(DOMAIN, TAG, 'sendData 失败 code=%{public}d msg=%{public}s', e.code, e.message);
      }
    });
  }

  onDisconnect(want: Want, proxy: common.AgentHostProxy): void {
    hilog.info(DOMAIN, TAG, 'onDisconnect');
    this.hostProxy = null;
    this.server?.stop();
  }

  onDestroy(): void {
    hilog.info(DOMAIN, TAG, 'onDestroy');
    this.hostProxy = null;
    this.server?.stop();
  }

  /** Execute：白名单唯一动作 = 新建会话；其他问题返回能力提示，保证有答复 */
  private handleExecute(context: RequestContext): void {
    const taskId: string = context.getTaskId() ?? '';
    if (taskId.length === 0) {
      hilog.warn(DOMAIN, TAG, 'Execute 无 taskId，忽略');
      return;
    }
    const userInput: string = context.getUserInput();
    const hit: boolean = userInput.indexOf('新建会话') >= 0 || userInput.indexOf('new-session') >= 0 ||
      userInput.indexOf('新建') >= 0;
    this.server?.updateStatus(taskId, this.buildStatus(TaskState.WORKING, 'DSHM 收到指令，正在处理…'));
    if (!hit) {
      /* 未命中白名单也要给出明确回复，避免小艺侧显示“不出答复”。 */
      this.server?.updateStatus(taskId,
        this.buildStatus(TaskState.COMPLETED,
          '我是 DSHM 智能体，可以在 DSHM 中新建 AI 会话。请说「新建会话」或「打开 DSHM 新建会话」。'));
      hilog.info(DOMAIN, TAG, 'Execute 未命中新建会话，已返回能力提示');
      return;
    }
    // 复用桌面快捷方式/意图框架验证过的通道：页面侧消费点接住后注入点击
    AppStorage.setOrCreate<string>('dshLaunchAction', 'new-session');
    hilog.info(DOMAIN, TAG, '命中新建会话，已发布 dshLaunchAction');
    const cardData: UIExtensionCardData = {
      uiExtensionCard: {
        cardId: this.newUuid(),
        bundleName: 'com.dshm.dshclient',
        moduleName: this.moduleName(),
        abilityName: 'AgentUIExtAbility',
        payload: JSON.stringify({ view: 'newSession', query: userInput }),
        dimension: '2x4',
        encrypted: false,
        summary: 'DSHM 新建 AI 会话'
      }
    };
    const textPart: Part = {
      mediaType: 'text/plain',
      text: '已准备在 DSHM 中新建会话，请点击下方卡片打开 DSHM。'
    };
    const cardPart: Part = { data: cardData };
    const artifact: TaskArtifactParam = {
      artifactId: this.newUuid(),
      name: 'new-session-result',
      parts: [textPart, cardPart],
      append: false,
      lastChunk: true
    };
    this.server?.addArtifact(taskId, artifact);
    /* 保持 WORKING 到卡片被接收并拉起，避免终态取消尚在队列中的 CardPart。 */
    setTimeout(() => {
      this.server?.updateStatus(taskId, this.buildStatus(TaskState.COMPLETED, '已在 DSHM 中新建会话。'));
    }, UI_CARD_RENDER_GRACE_MS);
  }

  /** PerceptionSuggest：小艺初始化期间来询推荐 chips（AgentChips 报文格式） */
  private handleChips(context: RequestContext): void {
    const taskId: string = context.getTaskId() ?? '';
    if (taskId.length === 0) {
      hilog.warn(DOMAIN, TAG, 'PerceptionSuggest 无 taskId，忽略');
      return;
    }
    const candidate: SuggestionCandidate = {
      text: '新建 DSHM 会话',
      reply: '打开 DSHM 新建会话'
    };
    const chips: ChipsData = { suggestionCandidates: [candidate] };
    const part: Part = { mediaType: 'application/json', data: chips };
    const artifact: TaskArtifactParam = {
      artifactId: this.newUuid(),
      name: 'agent-chips',
      parts: [part],
      append: false,
      lastChunk: true
    };
    this.server?.addArtifact(taskId, artifact);
    this.server?.updateStatus(taskId, this.buildStatus(TaskState.COMPLETED, '推荐已生成'));
  }

  /** GetOpening：小艺初始化期间来询开场白（与 AgentCard extension.opening 一致） */
  private handleOpening(context: RequestContext): void {
    const taskId: string = context.getTaskId() ?? '';
    if (taskId.length === 0) {
      hilog.warn(DOMAIN, TAG, 'GetOpening 无 taskId，忽略');
      return;
    }
    const openingTexts: OpeningTexts = {
      openingText: OPENING,
      openingQuestions: OPENING_QUESTIONS
    };
    const openingData: OpeningData = { openingTexts };
    const part: Part = { data: openingData };
    const artifact: TaskArtifactParam = {
      artifactId: this.newUuid(),
      name: 'opening',
      parts: [part],
      append: false,
      lastChunk: true
    };
    this.server?.addArtifact(taskId, artifact);
    this.server?.updateStatus(taskId, this.buildStatus(TaskState.COMPLETED, '开场白已返回'));
  }

  /** 当前 AgentExtAbility 所在模块名（phone / tablet），用于 uiExtensionCard.moduleName。 */
  private moduleName(): string {
    try {
      const info = this.context.extensionAbilityInfo;
      if (info && typeof info.moduleName === 'string' && info.moduleName.length > 0) {
        return info.moduleName;
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  /** 构造状态更新（AGENT 角色 + 单文本 part） */
  private buildStatus(state: TaskState, text: string): TaskStatus {
    const part: Part = { mediaType: 'text/plain', text: text };
    const msg: Message = {
      messageId: this.newUuid(),
      role: Role.AGENT,
      parts: [part]
    };
    const status: TaskStatus = { state: state, message: msg };
    return status;
  }

  /** A2A 协议要求 Message / Artifact 标识为 UUID；使用系统安全随机 RFC 4122 v4 UUID。 */
  private newUuid(): string {
    return util.generateRandomUUID(true);
  }
}
