/**
 * 问题反馈控制器（三端共享，ArkTS 侧）。
 *
 * 只负责：
 *   · 读取设备机型 / 系统版本默认值 / 版本信息；
 *   · 调宿主 /dshm-feedback/prepare 在本机生成脱敏日志并取回预览；
 *   · 把生成的日志副本放到公共 Download/<包名>/ 供用户留存与手动上传。
 *
 * 日志内容在宿主侧生成（见 hostcore/app/dshm-feedback.cjs）；
 * 本类不直接访问飞书，也不持有任何 App Secret / PAT。
 */
import { common } from '@kit.AbilityKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { http } from '@kit.NetworkKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  FEISHU_FEEDBACK_FORM_URL,
  publicDownloadFolder,
  readAppVersionText,
  readBundleName,
  readDeviceFacts,
  readFamilyModel
} from 'platform';
import type {
  FeedbackControllerApi,
  FeedbackDefaults,
  FeedbackReportPreview
} from 'platform';
import { CoreStore } from '../core/CoreStore';
import { newestVersion } from '../core/Naming';
import { CoreState } from '../core/Types';

const DOMAIN: number = 0x0000;
const TAG: string = 'DSHM-Feedback';
const PREPARE_TIMEOUT_MS: number = 8000;
const FEISHU_OS_VERSIONS: string[] = ['6.1.0', '6.1.1', '7.0'];

interface FeedbackFactsPayload {
  rawType: string;
  form: string;
  brand: string;
  model: string;
  productModel: string;
  family: string;
  osFullName: string;
  density: number;
  screenWidthVp: number;
  screenHeightVp: number;
  keyboardLikely: boolean;
  desktopForced: boolean;
  nativeTerminalOnly: boolean;
}

interface FeedbackRequestPayload {
  appVersion: string;
  bundleName: string;
  moduleName: string;
  deviceFacts: FeedbackFactsPayload;
  deviceModel: string;
  osVersion: string;
}

interface HostPrepareReply {
  ok?: boolean;
  message?: string;
  reportId?: string;
  name?: string;
  localPath?: string;
  sizeBytes?: number;
  sections?: string[];
  generatedAt?: string;
}

function pathExists(path: string): boolean {
  try {
    return fs.accessSync(path);
  } catch (_e) {
    return false;
  }
}

function detectOsVersion(osFullName: string): string {
  const text: string = osFullName.trim();
  if (text.length === 0) {
    return '';
  }
  for (let i: number = 0; i < FEISHU_OS_VERSIONS.length; i++) {
    if (text.indexOf(FEISHU_OS_VERSIONS[i]) >= 0) {
      return FEISHU_OS_VERSIONS[i];
    }
  }
  return '';
}

function failedPreview(message: string): FeedbackReportPreview {
  return {
    ok: false,
    message: message,
    name: '',
    reportId: '',
    sizeBytes: 0,
    localPath: '',
    sections: [],
    generatedAt: '',
  };
}

export class FeedbackController implements FeedbackControllerApi {
  private readonly filesDir: string;
  private readonly context: common.UIAbilityContext | undefined;

  constructor(filesDir: string, context?: common.UIAbilityContext) {
    this.filesDir = filesDir;
    this.context = context;
  }

  formUrl(): string {
    return FEISHU_FEEDBACK_FORM_URL;
  }

  private bundleName(): string {
    try {
      const fromContext: string = this.context === undefined ? '' : this.context.abilityInfo.bundleName;
      if (fromContext.length > 0) {
        return fromContext;
      }
    } catch (_e) { /* ignore */ }
    return readBundleName();
  }

  private moduleName(): string {
    try {
      return this.context === undefined ? '' : this.context.abilityInfo.moduleName;
    } catch (_e) {
      return '';
    }
  }

  private deviceFactsPayload(): FeedbackFactsPayload {
    const facts = readDeviceFacts();
    return {
      rawType: facts.rawType,
      form: facts.form,
      brand: facts.brand,
      model: facts.model,
      productModel: facts.productModel,
      family: readFamilyModel(),
      osFullName: facts.osFullName,
      density: facts.density,
      screenWidthVp: facts.screenWidthVp,
      screenHeightVp: facts.screenHeightVp,
      keyboardLikely: facts.keyboardLikely,
      desktopForced: facts.desktopForced,
      nativeTerminalOnly: facts.nativeTerminalOnly,
    };
  }

  loadDefaults(): FeedbackDefaults {
    const facts = readDeviceFacts();
    let coreVersion: string = '';
    try {
      const store: CoreStore = new CoreStore(this.filesDir);
      const state: CoreState = store.readState();
      const installed: string[] = store.listInstalled();
      coreVersion = state.current.length > 0 && installed.includes(state.current)
        ? state.current : (installed.length > 0 ? newestVersion(installed) : '');
    } catch (_e) {
      coreVersion = '';
    }
    const model: string = facts.model.length > 0
      ? facts.model : (facts.productModel.length > 0 ? facts.productModel : facts.rawType);
    return {
      deviceModel: model,
      osVersion: detectOsVersion(facts.osFullName),
      appVersion: readAppVersionText(),
      coreVersion: coreVersion,
      formUrl: FEISHU_FEEDBACK_FORM_URL,
    };
  }

  private origin(): string {
    try {
      const raw: string = AppStorage.get<string>('dshLastHostUrl') ?? '';
      const match: RegExpMatchArray | null = raw.trim().match(/^http:\/\/127\.0\.0\.1:[0-9]+/);
      return match === null ? '' : match[0];
    } catch (_e) {
      return '';
    }
  }

  private async hostPost(payload: FeedbackRequestPayload, timeoutMs: number): Promise<string> {
    const origin: string = this.origin();
    if (origin.length === 0) {
      return '';
    }
    let token: string = '';
    try {
      token = AppStorage.get<string>('dshLastHostToken') ?? '';
    } catch (_e) {
      token = '';
    }
    const request = http.createHttp();
    try {
      const body: string = JSON.stringify(payload);
      const header: Record<string, string> = { 'content-type': 'application/json', 'x-dshm-token': token };
      // 与 connection/HttpClient 同源约束（E74）：ArkTS 的 extraData 可能以 chunked 发送，
      // dsh 的 web 层会在进入路由前直接回空体 400。纯 ASCII 请求体显式声明字节数。
      if (/^[\x00-\x7F]*$/.test(body)) {
        header['content-length'] = String(body.length);
      }
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.POST,
        header: header,
        extraData: body,
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: 2000,
        readTimeout: timeoutMs,
        usingCache: false
      };
      const response: http.HttpResponse = await request.request(origin + '/dshm-feedback/prepare', options);
      const text: string = typeof response.result === 'string' ? response.result : String(response.result);
      const code: number = Number(response.responseCode);
      if (code !== 200 || text.length === 0) {
        hilog.warn(DOMAIN, TAG, '宿主反馈接口异常：HTTP %{public}d 响应长度 %{public}d', code, text.length);
      }
      return text;
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '宿主反馈接口不可用：%{public}s', String(e));
      return '';
    } finally {
      request.destroy();
    }
  }

  private async copyToDownload(source: string, name: string): Promise<string> {
    if (this.context === undefined || source.length === 0 || name.length === 0 || !pathExists(source)) {
      return source;
    }
    try {
      /* 抓日志不能弹权限框/系统 picker：只复用已可写的公共下载目录，拿不到就保留沙箱副本 */
      const folder = await publicDownloadFolder(this.context, false);
      if (folder.path.length > 0) {
        const dest: string = `${folder.path}/${name}`;
        fs.copyFileSync(source, dest);
        return dest;
      }
    } catch (_e) {
      /* 公共目录不可写时保留沙箱副本 */
    }
    return source;
  }

  async prepareReport(): Promise<FeedbackReportPreview> {
    const defaults: FeedbackDefaults = this.loadDefaults();
    const payload: FeedbackRequestPayload = {
      appVersion: readAppVersionText(),
      bundleName: this.bundleName(),
      moduleName: this.moduleName(),
      deviceFacts: this.deviceFactsPayload(),
      deviceModel: defaults.deviceModel,
      osVersion: defaults.osVersion,
    };
    const text: string = await this.hostPost(payload, PREPARE_TIMEOUT_MS);
    if (text.length === 0) {
      return failedPreview('宿主尚未就绪，无法抓取完整日志；可稍后重试，或直接打开飞书表单手动填写。');
    }
    let reply: HostPrepareReply = {};
    try {
      reply = JSON.parse(text) as HostPrepareReply;
    } catch (_e) {
      return failedPreview('宿主返回了无法识别的日志预览');
    }
    if (reply.ok !== true) {
      return failedPreview(reply.message !== undefined && reply.message.length > 0 ? reply.message : '抓取日志失败');
    }
    const name: string = reply.name !== undefined ? reply.name : '';
    const source: string = reply.localPath !== undefined ? reply.localPath : '';
    const displayPath: string = await this.copyToDownload(source, name);
    const sections: string[] = Array.isArray(reply.sections) ? reply.sections : [];
    return {
      ok: true,
      message: '',
      name: name,
      reportId: reply.reportId !== undefined ? reply.reportId : name,
      sizeBytes: typeof reply.sizeBytes === 'number' ? reply.sizeBytes : 0,
      localPath: displayPath,
      sections: sections,
      generatedAt: reply.generatedAt !== undefined ? reply.generatedAt : '',
    };
  }
}
