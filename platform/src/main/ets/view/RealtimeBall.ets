import { FloatingBallOverlay } from './FloatingBallOverlay';
import { common, wantAgent } from '@kit.AbilityKit';
import { backgroundTaskManager } from '@kit.BackgroundTasksKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { http } from '@kit.NetworkKit';
import { FloatingVoice } from '../voice/FloatingVoice';

// 语音只回本机 Host，远程连接继续走原有的 session/prompt。
async function postVoice(target: string, id: string, action: string, text: string): Promise<boolean> {
  const url: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
  const host: RegExpMatchArray | null = url.match(/^http:\/\/127\.0\.0\.1:\d+(?=\/|$)/);
  const token: string = AppStorage.get<string>('dshLastHostToken') ?? '';
  if (host === null || !token || (!target && action !== 'exit')) return false;
  const req = http.createHttp();
  try {
    const result = await req.request(host[0] + '/dshm-floating/api/voice', {
      method: http.RequestMethod.POST,
      header: { 'Content-Type': 'application/json', 'x-dshm-token': token },
      extraData: JSON.stringify({ target, id, action, text }),
      connectTimeout: 1200,
      readTimeout: 2500
    });
    return result.responseCode === 200;
  } catch (_e) {
    return false;
  } finally {
    req.destroy();
  }
}

// 电脑模式由独立子窗挂载，手机和平板全屏由主页面挂载。两种模式共用同一套收音和指令队列。
@Component
export struct RealtimeBall {
  embedded: boolean = false;
  @State private note: string = '';
  @State private listening: boolean = false;
  @State private hearing: boolean = false;
  @State private caption: string = '';
  @State private deliveryWarning: string = '';
  @StorageProp('dshRealtimeMicBlocked') @Watch('onMicBlocked') private micBlocked: boolean = false;
  private captionTimer: number = -1;
  private warningTimer: number = -1;
  private mic: FloatingVoice = new FloatingVoice();
  private target: string = '';
  private generation: number = 0;
  private retryTimer: number = -1;
  private retryDelay: number = 800;
  private permissionDenied: boolean = false;
  private exiting: boolean = false;
  private utteranceId: string = '';
  private pending: Promise<void> = Promise.resolve();
  private releaseRecording: (() => void) | undefined = undefined;

  aboutToDisappear(): void {
    this.exiting = true;
    this.stopVoice();
  }

  private onMicBlocked(): void {
    if (this.micBlocked) this.bind('');
  }

  private showCaption(text: string, done: boolean = false): void {
    if (this.captionTimer >= 0) clearTimeout(this.captionTimer);
    this.captionTimer = -1;
    this.caption = text;
    if (done) {
      this.captionTimer = setTimeout((): void => { this.caption = ''; }, 1800);
    }
  }

  // 字幕优先。上一句的失败提示在字幕消失后仍可见，不被下一句的成功回执清掉。
  private showWarning(message: string = ''): void {
    if (this.warningTimer >= 0) clearTimeout(this.warningTimer);
    this.warningTimer = -1;
    this.deliveryWarning = message;
    if (message) {
      this.warningTimer = setTimeout((): void => { this.deliveryWarning = ''; }, 6500);
    }
  }

  private stopVoice(reason: string = ''): void {
    this.generation++;
    if (this.retryTimer >= 0) clearTimeout(this.retryTimer);
    this.retryTimer = -1;
    void this.mic.stop();
    this.releaseRecording?.();
    this.releaseRecording = undefined;
    if (this.utteranceId) this.send('quiet');
    this.listening = false;
    this.hearing = false;
    this.showCaption('');
    this.showWarning();
    this.note = reason;
  }

  // 全屏模式离开主界面后没有独立置顶窗。仅在实际收音期间申请带通知的录音任务。
  private async keepRecording(ctx: common.UIAbilityContext, generation: number): Promise<void> {
    try {
      const request = new backgroundTaskManager.ContinuousTaskRequest();
      request.backgroundTaskModes = [backgroundTaskManager.BackgroundTaskMode.MODE_AUDIO_RECORDING];
      request.backgroundTaskSubmodes = [backgroundTaskManager.BackgroundTaskSubmode.SUBMODE_NORMAL_NOTIFICATION];
      request.wantAgent = await wantAgent.getWantAgent({
        wants: [{ bundleName: ctx.abilityInfo.bundleName, abilityName: ctx.abilityInfo.name }],
        actionType: wantAgent.OperationType.START_ABILITY,
        requestCode: 19
      });
      if (generation !== this.generation) return;
      request.combinedTaskNotification = false;
      request.continuousTaskId = -1;
      const task = await backgroundTaskManager.startBackgroundRunning(ctx, request);
      const taskId: number = task.continuousTaskId ?? -1;
      if (taskId < 0) return;
      const release = (): void => {
        backgroundTaskManager.stopBackgroundRunning(ctx, taskId).catch((_e: Object): void => {});
      };
      if (generation === this.generation) this.releaseRecording = release;
      else release();
    } catch (_e) {
      hilog.warn(0x0000, 'DSHM-Speech', 'realtime background recording unavailable');
      if (generation === this.generation) this.showWarning('后台收音暂不可用');
    }
  }

  // 只有壳层通过认证且目标唯一时才接入。换会话不能把上一句的尾音送到新会话。
  private bind(key: string): void {
    if (this.exiting || (this.micBlocked && key.length > 0) || this.target === key) return;
    this.stopVoice();
    this.target = key;
    if (key) this.listen();
  }

  private recover(reason: string): void {
    this.stopVoice(reason);
    if (reason === '需要麦克风权限') {
      this.permissionDenied = true;
      return;
    }
    // 服务短暂中断时恢复收音，不重复提交未获回执的句子。
    this.retryTimer = setTimeout((): void => {
      this.retryTimer = -1;
      if (this.target) this.listen();
    }, this.retryDelay);
    this.retryDelay = Math.min(10000, this.retryDelay * 2);
  }

  private stopTask(): void {
    const target = this.target;
    if (!target || this.exiting) return;
    this.stopVoice('正在停止任务');
    const generation = this.generation;
    postVoice(target, '', 'stop', '').then((ok: boolean): void => {
      if (generation !== this.generation) return;
      if (ok) this.listen();
      else this.recover('停止未确认，请核对任务');
    });
  }

  private exitMode(): void {
    this.stopVoice('正在退出实时操控');
    this.target = '';
    AppStorage.setOrCreate<boolean>('dshRealtimeMicBlocked', true);
    postVoice('', '', 'exit', '').then((ok: boolean): void => {
      if (!ok) this.note = '退出未确认，请重试';
    });
  }

  private listen(): void {
    if (this.exiting || this.micBlocked) return;
    if (this.permissionDenied) {
      this.note = '需要麦克风权限';
      return;
    }
    this.note = '正在接入语音';
    const generation = this.generation;
    const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.mic.start(ctx,
      (): void => {
        if (generation !== this.generation) return;
        this.utteranceId = util.generateRandomUUID(true);
        this.showCaption('');
        this.hearing = true;
        this.note = '正在听你说';
        this.send('begin');
      },
      (text: string): void => {
        if (generation !== this.generation) return;
        this.showCaption(text, true);
        this.send('final', text);
      },
      (): void => {
        if (generation !== this.generation) return;
        this.showCaption('');
        this.send('quiet');
      },
      (reason: string): void => { if (generation === this.generation) this.recover(reason); },
      (text: string): void => {
        if (generation === this.generation && this.hearing) this.showCaption(text);
      },
      (reason: string): void => { if (generation === this.generation) this.showWarning(reason); }
    ).then((ok: boolean): void => {
      if (generation !== this.generation) return;
      if (!ok) {
        this.recover('语音未接入');
        return;
      }
      this.listening = true;
      if (this.embedded) void this.keepRecording(ctx, generation);
      this.retryDelay = 800;
      this.note = '';
    });
  }

  private send(action: string, text: string = ''): void {
    const id = this.utteranceId;
    if (!id) return;
    const key = this.target;
    const generation = this.generation;
    if (action !== 'begin') {
      this.utteranceId = '';
      this.hearing = false;
    }
    // 保持句首拦截和定稿的顺序。关闭期间未送达的定稿只释放门禁。
    this.pending = this.pending.then(async (): Promise<void> => {
      const stale = generation !== this.generation;
      if (stale && action === 'begin') return;
      const ok = await postVoice(key, id, stale ? 'quiet' : action, stale ? '' : text).catch((): boolean => false);
      if (generation !== this.generation) return;
      // 单句未确认时不中断收音、不重放，也不作废队列里的下一句。目标切换仍由 bind 处理。
      if (!ok && action === 'final') this.showWarning('有指令未确认，请核对会话');
      if (action !== 'begin' && !this.utteranceId) this.note = '';
    });
  }

  build() {
    Column() {
      FloatingBallOverlay({
        voiceControl: true,
        embedded: this.embedded,
        hearing: this.hearing,
        caption: this.caption,
        micNote: this.deliveryWarning || this.note,
        micActive: this.listening,
        onVoiceTarget: (target: string): void => { this.bind(target); },
        onStopTask: (): void => { this.stopTask(); },
        onExitMode: (): void => { this.exitMode(); }
      })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(Color.Transparent)
  }
}
