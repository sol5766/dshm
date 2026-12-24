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
 *                          产物 application/json；未命中 → REJECTED（fail-closed，不自作主张执行）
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
import fs from '@ohos.file.fs';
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
/**
 * 应用开场白 —— base 资源值与 agent_config.json 的 extension.opening 逐字一致（手工同步）；
 * en_US 资源为英文。资源取不到时回落英文常量（不出现中文字面量）。
 */
const OPENING_FALLBACK: string = 'Hi, I am the DSHM agent. I can start a new AI session for you.';

interface AgentPairHandshake {
  token?: string;
}

/** Execute 产物负载（application/json） */
interface ExecuteResult {
  code: number;
  msg: string;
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
    let expected: string = '';
    try {
      const path: string = `${this.context.filesDir}/agentext-pair-token`;
      if (fs.accessSync(path)) {
        expected = fs.readTextSync(path).trim();
      }
    } catch (err) {
      expected = '';
    }
    let provided: string = '';
    try {
      const parsed = JSON.parse(handshakeData) as AgentPairHandshake;
      provided = typeof parsed.token === 'string' ? parsed.token : '';
    } catch (err) {
      provided = '';
    }
    if (expected.length < 16 || provided !== expected) {
      hilog.warn(DOMAIN, TAG, 'onAuth 拒绝：缺少或错误的配对令牌');
      return;
    }
    try {
      proxy.authorize('{"code":0,"msg":"accepted"}');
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

  /** 取本地化文案；资源不可用时回落英文常量。 */
  private t(id: Resource, fallback: string): string {
    try {
      const text: string = this.context.resourceManager.getStringSync(id.id);
      return text.length > 0 ? text : fallback;
    } catch (e) {
      return fallback;
    }
  }

  /** Execute：白名单唯一动作 = 新建会话（fail-closed，识别不出就 REJECTED） */
  private handleExecute(context: RequestContext): void {
    const taskId: string = context.getTaskId() ?? '';
    if (taskId.length === 0) {
      hilog.warn(DOMAIN, TAG, 'Execute 无 taskId，忽略');
      return;
    }
    const userInput: string = context.getUserInput();
    /* 中文与英文口语都命中（小写化后匹配；保留既有 new-session 连字符写法）。 */
    const lowered: string = userInput.toLowerCase();
    const hit: boolean = userInput.indexOf('新建会话') >= 0 ||
      lowered.indexOf('new-session') >= 0 || lowered.indexOf('new session') >= 0 ||
      lowered.indexOf('new chat') >= 0 || lowered.indexOf('start a new session') >= 0;
    this.server?.updateStatus(taskId, this.buildStatus(TaskState.WORKING,
      this.t($r('app.string.platform_agent_processing'), 'DSHM received the command, processing…')));
    if (!hit) {
      this.server?.updateStatus(taskId,
        this.buildStatus(TaskState.REJECTED,
          this.t($r('app.string.platform_agent_unsupported'), 'Unsupported command. Only "New session" is supported.')));
      hilog.info(DOMAIN, TAG, 'Execute 未命中白名单，已 REJECTED');
      return;
    }
    // 复用桌面快捷方式/意图框架验证过的通道：页面侧消费点接住后注入点击
    AppStorage.setOrCreate<string>('dshLaunchAction', 'new-session');
    hilog.info(DOMAIN, TAG, '命中新建会话，已发布 dshLaunchAction');
    const payload: ExecuteResult = { code: 0, msg: 'session creation started' };
    const part: Part = { mediaType: 'application/json', data: payload };
    const artifact: TaskArtifactParam = {
      artifactId: this.newUuid(),
      name: 'new-session-result',
      parts: [part],
      append: false,
      lastChunk: true
    };
    this.server?.addArtifact(taskId, artifact);
    this.server?.updateStatus(taskId, this.buildStatus(TaskState.COMPLETED,
      this.t($r('app.string.platform_agent_session_started'), 'A new session has been started in DSHM.')));
  }

  /** PerceptionSuggest：小艺初始化期间来询推荐 chips（AgentChips 报文格式） */
  private handleChips(context: RequestContext): void {
    const taskId: string = context.getTaskId() ?? '';
    if (taskId.length === 0) {
      hilog.warn(DOMAIN, TAG, 'PerceptionSuggest 无 taskId，忽略');
      return;
    }
    const candidate: SuggestionCandidate = {
      text: this.t($r('app.string.platform_agent_chip_text'), 'New DSHM session'),
      reply: this.t($r('app.string.platform_agent_chip_reply'), 'Open DSHM and start a new session')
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
    this.server?.updateStatus(taskId, this.buildStatus(TaskState.COMPLETED,
      this.t($r('app.string.platform_agent_chips_done'), 'Suggestions ready')));
  }

  /** GetOpening：小艺初始化期间来询开场白（与 AgentCard extension.opening 一致） */
  private handleOpening(context: RequestContext): void {
    const taskId: string = context.getTaskId() ?? '';
    if (taskId.length === 0) {
      hilog.warn(DOMAIN, TAG, 'GetOpening 无 taskId，忽略');
      return;
    }
    const opening: string = this.t($r('app.string.platform_agent_opening'), OPENING_FALLBACK);
    const part: Part = { mediaType: 'text/plain', text: opening };
    const artifact: TaskArtifactParam = {
      artifactId: this.newUuid(),
      name: 'opening',
      parts: [part],
      append: false,
      lastChunk: true
    };
    this.server?.addArtifact(taskId, artifact);
    this.server?.updateStatus(taskId, this.buildStatus(TaskState.COMPLETED,
      this.t($r('app.string.platform_agent_opening_done'), 'Opening returned')));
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
