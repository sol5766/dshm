/**
 * 华为账号中心（三端共用）：账号登录/退出、云同步动作与浮层调度只保留这一份。
 *
 * ── 为什么单独收口 ────────────────────────────────────────────────────
 * 此前 entry / tablet / phone 三个壳各自复制了一套：
 *   · 账号登录确认框与 `silentSignIn()` / `fetchAccountDisplayName()` 调用；
 *   · `cloudSyncState` / `cloudSyncAction` / `openCloudSync` / `openHuaweiAccount` 桥接分派；
 *   · 云备份系统页跳转与失败兜底提示；
 *   · 账号中心/云同步面板的打开状态。
 * 任何一处口径改动都会造成三端行为漂移。现在三个壳只保留：
 *   ① 页面上的一个 `accountCenterMode` 状态；
 *   ② 对外的桥方法一行委托；
 *   ③ 挂载共享的 `HuaweiAccountOverlay`。
 *
 * ── 边界 ──────────────────────────────────────────────────────────────
 * · 不直接读写会话/附件数据，同步执行仍在 `SyncEngine`；
 * · 不落盘凭据：unionId 只交给 `SyncEngine`，授权码/idToken 不读取；
 * · 账号展示名只经 `fetchAccountDisplayName()`（内部已二次脱敏）。
 *
 * @module platform/account/HuaweiAccountCenter
 */
import { common } from '@kit.AbilityKit';
import { UIContext } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { silentSignIn, SilentSignInKind, fetchAccountDisplayName } from '../system/HuaweiCloud';
import type { SilentSignInResult, AccountDisplayNameResult } from '../system/HuaweiCloud';
import { SyncEngine, SyncEngineState } from '../sync/SyncEngine';
import { SyncRoot, encodeCloudState, hostOriginOf } from '../sync/SyncState';
import {
  CLOUD_ACTION_LOGIN,
  CLOUD_ACTION_SIGNOUT,
  CLOUD_ACTION_ENABLE,
  CLOUD_ACTION_DISABLE,
  CLOUD_ACTION_UPLOAD,
  CLOUD_ACTION_PULL,
  CLOUD_ACTION_RESTORE,
  decideCloudAction,
  encodeCloudActionReply
} from '../sync/SyncActions';
import type { CloudActionDecision } from '../sync/SyncActions';
import { openCloudBackupSettings } from '../system/CloudBackupSettings';
import { dialogMaterial } from '../ui/ImmersiveMaterialKit';

/** 账号中心浮层模式（壳的 `@State accountCenterMode` 取值）。 */
export const ACCOUNT_PANEL_NONE: string = '';
export const ACCOUNT_PANEL_ACCOUNT: string = 'account';
export const ACCOUNT_PANEL_CLOUD: string = 'cloud';
export const ACCOUNT_PANEL_PLUGIN_RESTORE: string = 'plugins';

/** 登录流程回执：供面板/网页桥按同一口径提示。 */
export interface HuaweiSignInFeedback {
  ok: boolean;
  canceled: boolean;
  message: string;
  isError: boolean;
}

/** 同步统计刷新最小间隔（毫秒）：桥是每秒轮询的同步契约，避免连续查库。 */
const CLOUD_STATS_MIN_GAP_MS: number = 3000;

export class HuaweiAccountCenter {
  private static statsInFlight: boolean = false;
  private static statsAt: number = 0;

  /** 从 UIContext 取宿主 UIAbilityContext（拿不到返回 undefined，不抛异常）。 */
  private static abilityContext(ui: UIContext): common.UIAbilityContext | undefined {
    try {
      const ctx: common.UIAbilityContext = ui.getHostContext() as common.UIAbilityContext;
      return ctx === undefined || ctx === null ? undefined : ctx;
    } catch (e) {
      return undefined;
    }
  }

  /** 注入同步根目录、恢复已保存账号并记录宿主回环地址（三端共用一份口径）。 */
  static attach(ui: UIContext, launchUrl: string): void {
    try {
      const ctx: common.UIAbilityContext | undefined = HuaweiAccountCenter.abilityContext(ui);
      SyncRoot.attach(ctx === undefined ? '' : ctx.filesDir);
      if (ctx !== undefined) {
        SyncEngine.attachAccount(ctx);
        SyncEngine.attachHostOrigin(hostOriginOf(launchUrl));
      }
    } catch (e) {
      /* 读不到上下文就留空：面板会如实显示"尚未统计"，不伪造数据 */
    }
  }

  /** 账号中心面板自身也用它同步账号状态；不依赖 launchUrl。 */
  static attachAccount(ui: UIContext): void {
    try {
      const ctx: common.UIAbilityContext | undefined = HuaweiAccountCenter.abilityContext(ui);
      if (ctx !== undefined) {
        SyncEngine.attachAccount(ctx);
      }
    } catch (e) {
      /* 面板状态轮询失败不阻断界面展示 */
    }
  }

  /** 打开账号/云同步浮层并返回桥契约（'ok' / 'fail:…'）。 */
  static openPanel(ui: UIContext, launchUrl: string, mode: string,
    setMode: (mode: string) => void): string {
    if (mode !== ACCOUNT_PANEL_ACCOUNT && mode !== ACCOUNT_PANEL_CLOUD && mode !== ACCOUNT_PANEL_PLUGIN_RESTORE) {
      return '';
    }
    try {
      HuaweiAccountCenter.attach(ui, launchUrl);
      setMode(mode);
      return 'ok';
    } catch (e) {
      return `fail:${e}`;
    }
  }

  /** 云同步状态读数（桥 `cloudSyncState` 的唯一实现）。 */
  static stateJson(ui: UIContext, launchUrl: string): string {
    HuaweiAccountCenter.attach(ui, launchUrl);
    const ctx: common.UIAbilityContext | undefined = HuaweiAccountCenter.abilityContext(ui);
    if (ctx !== undefined) {
      HuaweiAccountCenter.refreshStats(ctx);
    }
    return encodeCloudState();
  }

  /** 云同步动作入口（桥 `cloudSyncAction` 的唯一实现）：受理即返回，结果由状态回流。 */
  static dispatchCloudAction(action: string, ui: UIContext, launchUrl: string,
    onOpenPanel: (mode: string) => void): string {
    try {
      HuaweiAccountCenter.attach(ui, launchUrl);
      const st: SyncEngineState = SyncEngine.state();
      const decision: CloudActionDecision = decideCloudAction(action,
        { signedIn: st.signedIn, enabled: st.enabled, running: SyncEngine.isRunning() });
      if (!decision.ok) {
        return encodeCloudActionReply(decision);
      }
      switch (action) {
        case CLOUD_ACTION_LOGIN:
          /* 就地确认并登录，不打开整页面板；结果由 cloudSyncState() 回流 */
          HuaweiAccountCenter.confirmSignIn(ui, (feedback: HuaweiSignInFeedback): void => {
            if (feedback.message.length > 0) {
              HuaweiAccountCenter.toast(ui, feedback.message);
            }
          });
          break;
        case 'cancel':
          SyncEngine.cancelCurrent();
          break;
        case CLOUD_ACTION_SIGNOUT:
          SyncEngine.signOut();
          break;
        case CLOUD_ACTION_ENABLE:
        case CLOUD_ACTION_DISABLE:
          HuaweiAccountCenter.applyEnabled(action === CLOUD_ACTION_ENABLE, ui);
          break;
        case CLOUD_ACTION_UPLOAD:
        case CLOUD_ACTION_PULL:
          HuaweiAccountCenter.runCloudTask(action, ui);
          break;
        case CLOUD_ACTION_RESTORE:
          /* 插件恢复要逐项勾选：只开精简面板，不重复整页云备份 UI */
          onOpenPanel(ACCOUNT_PANEL_PLUGIN_RESTORE);
          break;
        default:
          break;
      }
      return encodeCloudActionReply(decision);
    } catch (e) {
      const msg: string = e === undefined || e === null ? '未知错误' : String((e as BusinessError).message);
      return JSON.stringify({ ok: false, message: '执行失败：' + msg });
    }
  }

  /** 登录前二次确认；确认后由同一个共享登录流程拉起华为账号授权并回填展示名。 */
  static confirmSignIn(ui: UIContext, onResult: (feedback: HuaweiSignInFeedback) => void,
    onStart?: () => void): void {
    try {
      ui.showAlertDialog({
        title: '登录华为账号',
        message: '登录后将使用华为账号识别你的账号，用于账号信息、云同步与后续会员服务。'
          + '若尚未登录，系统会打开华为账号登录/授权页面，完成后返回本应用。'
          + '应用还会请求 profile 授权以显示昵称或脱敏手机号/邮箱；可以取消，取消后不会登录。',
        autoCancel: true,
        systemMaterial: dialogMaterial(),
        primaryButton: {
          value: '取消',
          action: (): void => {
            onResult({ ok: false, canceled: true, message: '', isError: false });
          }
        },
        secondaryButton: {
          value: '登录',
          action: (): void => {
            if (onStart !== undefined) {
              onStart();
            }
            HuaweiAccountCenter.signIn(ui, onResult);
          }
        }
      });
    } catch (e) {
      /* 弹不出确认框时不静默登录：宁可这次不登录，也不绕过用户确认 */
    }
  }

  private static async signIn(ui: UIContext,
    onResult: (feedback: HuaweiSignInFeedback) => void): Promise<void> {
    const ctx: common.UIAbilityContext | undefined = HuaweiAccountCenter.abilityContext(ui);
    if (ctx === undefined) {
      onResult({ ok: false, canceled: false, message: '登录失败，请稍后重试', isError: true });
      return;
    }
    const request: number = SyncEngine.beginLogin();
    try {
      const result: SilentSignInResult = await silentSignIn(ctx);
      if (request !== SyncEngine.currentGeneration()) {
        /* 登录期间已退出/切换账号：丢弃结果，但要回调一次让调用方释放 loginBusy */
        onResult({ ok: false, canceled: true, message: '', isError: false });
        return;
      }
      if (result.kind === SilentSignInKind.OK) {
        SyncEngine.adoptLogin(result.unionId);
        const generation: number = SyncEngine.currentGeneration();
        onResult({ ok: true, canceled: false, message: '已登录华为账号', isError: false });
        fetchAccountDisplayName(ctx).then((profile: AccountDisplayNameResult): void => {
          if (profile.ok && generation === SyncEngine.currentGeneration()) {
            SyncEngine.adoptAccountLabel(profile.label);
          }
        }).catch((): void => {
          /* 资料读取失败不阻断登录：展示层退回「已登录」 */
        });
      } else if (result.kind === SilentSignInKind.CANCELED) {
        SyncEngine.noteLoginResult(result.reason);
        onResult({ ok: false, canceled: true, message: result.reason, isError: false });
      } else {
        SyncEngine.noteLoginResult(result.reason);
        onResult({ ok: false, canceled: false, message: result.reason, isError: true });
      }
    } catch (e) {
      if (request === SyncEngine.currentGeneration()) {
        SyncEngine.noteLoginResult('登录失败，请稍后重试');
        onResult({ ok: false, canceled: false, message: '登录失败，请稍后重试', isError: true });
      } else {
        onResult({ ok: false, canceled: true, message: '', isError: false });
      }
    } finally {
      SyncEngine.endLogin(request);
    }
  }

  static signOut(): void {
    SyncEngine.signOut();
  }

  /** 退出前确认（三端共用同一份告知与按钮口径）；确认后清登录态并回调刷新界面。 */
  static confirmSignOut(ui: UIContext, onDone: () => void): void {
    try {
      ui.showAlertDialog({
        title: '退出华为账号',
        message: '退出后将同时关闭本机云同步开关，本机会话与数据不会被删除；再次使用需要重新登录。',
        autoCancel: true,
        systemMaterial: dialogMaterial(),
        primaryButton: {
          value: '取消',
          action: (): void => {
          }
        },
        secondaryButton: {
          value: '退出登录',
          action: (): void => {
            HuaweiAccountCenter.signOut();
            onDone();
          }
        }
      });
    } catch (e) {
      /* 弹不出确认框时不静默退出 */
    }
  }

  /** 直达系统「云空间 → 云同步」页；失败时按统一文案提示手动路径。 */
  static openCloudBackup(ui: UIContext): void {
    try {
      const ctx: common.UIAbilityContext | undefined = HuaweiAccountCenter.abilityContext(ui);
      if (ctx === undefined) {
        HuaweiAccountCenter.showCloudBackupGuide(ui);
        return;
      }
      openCloudBackupSettings(ctx).then((ok: boolean): void => {
        if (!ok) {
          HuaweiAccountCenter.showCloudBackupGuide(ui);
        }
      }).catch((): void => {
        HuaweiAccountCenter.showCloudBackupGuide(ui);
      });
    } catch (e) {
      HuaweiAccountCenter.showCloudBackupGuide(ui);
    }
  }

  private static showCloudBackupGuide(ui: UIContext): void {
    try {
      ui.showAlertDialog({
        title: '开启云备份',
        message: '请前往：设置 → 华为账号 → 云空间 → 云同步 → 打开 DSHM 开关。',
        confirm: {
          value: '知道了',
          action: (): void => {
          }
        }
      });
    } catch (e) {
      /* 没有 UI 上下文：静默忽略 */
    }
  }

  private static toast(ui: UIContext, message: string): void {
    try {
      ui.getPromptAction().showToast({ message: message, duration: 2500 });
    } catch (e) {
      /* 没有 UI 上下文：状态里仍有原因 */
    }
  }

  private static applyEnabled(on: boolean, ui: UIContext): void {
    SyncEngine.setEnabled(on).then((reason: string): void => {
      if (reason.length > 0) {
        HuaweiAccountCenter.toast(ui, reason);
      }
    }).catch((): void => {
      /* 状态里已记录：不做假成功处理 */
    });
  }

  private static runCloudTask(which: string, ui: UIContext): void {
    const ctx: common.UIAbilityContext | undefined = HuaweiAccountCenter.abilityContext(ui);
    if (ctx === undefined) {
      HuaweiAccountCenter.toast(ui, '同步目录未就绪');
      return;
    }
    const generation: number = SyncEngine.currentGeneration();
    const task: Promise<string> = which === CLOUD_ACTION_UPLOAD
      ? SyncEngine.syncNow(ctx)
      : SyncEngine.pullAndImport(ctx);
    task.then((result: string): void => {
      if (generation !== SyncEngine.currentGeneration()) {
        return;
      }
      if (result.length > 0) {
        HuaweiAccountCenter.toast(ui, result);
      }
    }).catch((e: BusinessError): void => {
      if (generation !== SyncEngine.currentGeneration()) {
        return;
      }
      const msg: string = e === undefined || e === null || e.message === undefined ? '未知错误' : e.message;
      HuaweiAccountCenter.toast(ui, `同步失败：${msg}`);
    });
  }

  private static refreshStats(ctx: common.UIAbilityContext): void {
    if (HuaweiAccountCenter.statsInFlight) {
      return;
    }
    const now: number = Date.now();
    if (now - HuaweiAccountCenter.statsAt < CLOUD_STATS_MIN_GAP_MS) {
      return;
    }
    HuaweiAccountCenter.statsAt = now;
    HuaweiAccountCenter.statsInFlight = true;
    SyncEngine.refreshStat(ctx).then((): void => {
      HuaweiAccountCenter.statsInFlight = false;
    }).catch((): void => {
      HuaweiAccountCenter.statsInFlight = false;
    });
  }
}
