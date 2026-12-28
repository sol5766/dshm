import { preferences } from '@kit.ArkData';
import { companion } from './WatchWear';
import { base64UrlEncode, randomBytes } from './WatchCipher';
import { deviceInfo } from '@kit.BasicServicesKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { WatchLan } from './WatchLan';
import { common, abilityAccessCtrl } from '@kit.AbilityKit';
import { distributedDataObject } from '@kit.ArkData';
import { readFrontPhoto } from '../system/CameraPicker';
import { detectBarcode, scanBarcode, scanCore } from '@kit.ScanKit';
import { http } from '@kit.NetworkKit';

import { SecretStore, SecretLoadState } from '../system/SecretStore';

const VOICE_ALIAS = 'watch-asr-v1';
const DEEPSEEK_ASR = 'https://api.deepseek.com/v1/tools/asr';
const BAILIAN_ASR = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';

class Fields {
  request: string = '';
  response: string = '';
}
interface Channel extends distributedDataObject.DataObject {
  request: string;
  response: string;
}
class Command {
  since?: number;
  revision: number = -1;
  device: string = '';
  action: string = '';
  seq: number = 0;
  id: string = '';
  audio: string = '';
  text: string = '';
  url: string = '';
  model: string = '';
  key: string = '';
}
interface HistoryItem {
  id: string;
}
class Reply {
  items?: HistoryItem[];
  stream?: string;
  prefix?: number;
  running?: boolean;
  revision: number = 0;
  remember: string = '';
  device: string = '';
  ok: boolean = false;
  seq: number = 0;
  voice: boolean = false;
}

// Only this local call carries the host token. Never forward arbitrary watch JSON.
async function callHost(command: Command): Promise<Reply> {
  const origin = (AppStorage.get<string>('dshLastHostUrl') ?? '').match(/^http:\/\/127\.0\.0\.1:[0-9]+/);
  const token = AppStorage.get<string>('dshLastHostToken') ?? '';
  if (!origin || !token) throw new Error('Host unavailable');
  const request = http.createHttp();
  try {
    const response = await request.request(origin[0] + '/dshm-watch/control', {
      method: http.RequestMethod.POST, extraData: JSON.stringify(command),
      header: { 'content-type': 'application/json', 'x-dshm-token': token },
      connectTimeout: 2000, readTimeout: 24000, expectDataType: http.HttpDataType.STRING
    });
    if (response.responseCode !== 200) throw new Error('Host rejected request');
    return JSON.parse(response.result as string) as Reply;
  } finally { request.destroy(); }
}

async function savedVoice(): Promise<Command | undefined> {
  const saved = await SecretStore.load(VOICE_ALIAS);
  if (saved.state === SecretLoadState.UNAVAILABLE) throw new Error('Voice storage unavailable');
  if (saved.state !== SecretLoadState.FOUND) return undefined;
  const config = JSON.parse(saved.value) as Command;
  // Reuse a saved preset key only for the same provider and region.
  if (config.url === 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions' && config.model === 'qwen3-asr-flash') {
    config.url = BAILIAN_ASR;
    config.model = 'qwen-audio-3.1-asr-flash';
  }
  config.action = 'configure';
  return config;
}

const NEAR_FIRST = '星闪优先';
const LAN_FIRST = '局域网优先';
const NEAR_ONLY = '仅星闪';
const LAN_ONLY = '仅局域网';

class WatchHost {
  mode: string = NEAR_FIRST;
  private upgrade: number = -1;
  private idleSince: number = 0;

  private scheduleUpgrade(wait: number = 45000): void {
    clearTimeout(this.upgrade);
    const lane = this.lan;
    if (!lane || !this.approved || this.mode !== NEAR_FIRST || this.transport !== '局域网') return;
    this.upgrade = setTimeout(async () => {
      if (this.lan !== lane || this.mode !== NEAR_FIRST || !this.context) return;
      if (!this.remembered || this.busy || this.streamActive || Date.now() - this.idleSince < 15000) {
        this.scheduleUpgrade();
        return;
      }
      const found = await lane.probeNear(this.context).catch(() => false);
      if (this.lan !== lane || this.mode !== NEAR_FIRST) return;
      if (!found || this.busy || this.streamActive || Date.now() - this.idleSince < 15000) {
        this.scheduleUpgrade(Math.min(wait * 2, 300000));
        return;
      }
      // Give the watch time to release the TCP session before re-authenticating.
      this.stop();
      this.retryDelay = 1200;
      this.retry();
    }, wait);
  }

  private streamActive: boolean = false;
  private reroute: number = -1;

  loadPreference(ctx: common.Context): void {
    try {
      const store = preferences.getPreferencesSync(ctx, { name: 'watch_transport' });
      const mode = store.getSync('mode', '');
      this.mode = mode === LAN_FIRST || mode === NEAR_ONLY || mode === LAN_ONLY ? mode :
        mode === '' && store.getSync('lanFirst', false) === true ? LAN_FIRST : NEAR_FIRST;
    } catch (_) {}
  }

  async prefer(ctx: common.Context, mode: string): Promise<void> {
    const store = preferences.getPreferencesSync(ctx, { name: 'watch_transport' });
    store.putSync('mode', mode);
    await store.flush();
    this.mode = mode;
    clearTimeout(this.upgrade);
    this.publish();
    const reselect = (): void => {
      if (!this.remembered) {
        if (this.code && !this.approved) this.stop();
        return;
      }
      if (this.approved &&
        this.transport === (this.mode === LAN_FIRST || this.mode === LAN_ONLY ? '局域网' : '星闪直连')) return;
      if (this.approved && this.mode === NEAR_FIRST && this.transport === '局域网') {
        this.scheduleUpgrade(500);
        return;
      }
      if (this.busy || this.streamActive) {
        this.reroute = setTimeout(reselect, 1000);
        return;
      }
      this.stop();
      this.retry();
    };
    clearTimeout(this.reroute);
    this.reroute = setTimeout(reselect, 500);
  }

  code: string = '';
  remembered: string = '';
  device: string = '';
  transport: string = '';
  private savedModel(value?: string): string {
    if (!this.context) return '';
    try {
      const prefs = preferences.getPreferencesSync(this.context, { name: 'watch_transport' });
      if (value !== undefined) {
        prefs.putSync('pairedModel', value);
        prefs.flush().catch(() => {});
        return value;
      }
      const model = prefs.getSync('pairedModel', '');
      return typeof model === 'string' ? model : '';
    } catch (_) { return ''; }
  }

  private publish(): void {
    const summary = this.approved ? this.device + ' · ' + this.transport :
      this.remembered ? (this.device || '已配对') + (this.mode === NEAR_ONLY ? ' · 等待星闪' : this.mode === LAN_ONLY ? ' · 等待局域网' : ' · 等待连接') : '配对与语音输入';
    AppStorage.setOrCreate<boolean>('dshmWatchConnected', this.approved);
    AppStorage.setOrCreate<string>('dshmWatchSummary', summary);
    this.changed();
  }
  context?: common.Context;
  private endpoint: string = '';
  private reconnectTimer: number = -1;
  private restoring: boolean = false;

  async restore(): Promise<void> {
    if (this.restoring || this.code || this.lan || this.approved) return;
    this.restoring = true;
    const gen = this.generation;
    try {
      const saved = await SecretStore.load('dshm-watch-peer');
      if (gen !== this.generation || saved.state === SecretLoadState.ABSENT) return;
      if (saved.state === SecretLoadState.UNAVAILABLE) {
        this.reconnectTimer = setTimeout(() => this.restore(), 8000);
        return;
      }
      this.remembered = saved.value;
      if (!this.device) this.device = this.savedModel();
      this.publish();
      if (!AppStorage.get<string>('dshLastHostToken')) { this.retry(); return; }
      await this.start(undefined, this.remembered, true);
    } catch (_) {
      if (!this.code || this.code === 'saved') { this.stop(); this.retry(); }
    } finally { this.restoring = false; }
  }

  private retryDelay: number = 600;

  private retry(): void {
    clearTimeout(this.reconnectTimer);
    if (!this.remembered) return;
    this.reconnectTimer = setTimeout(() => this.restore(), this.retryDelay);
    this.retryDelay = Math.min(5000, this.retryDelay * 2);
  }

  async forget(): Promise<void> {
    AppStorage.setOrCreate<number>('dshmWatchRetryUntil', 0);
    this.remembered = '';
    this.device = '';
    this.savedModel('');
    this.stop();
    await SecretStore.remove('dshm-watch-peer');
    if (this.context) await this.prefer(this.context, NEAR_FIRST);
  }

  pending: boolean = false;
  approved: boolean = false;
  private link?: Channel;
  private lan?: WatchLan;
  private lastSeq: number = 0;
  private peer: string = '';
  private discovery: number = -1;
  private timer: number = -1;
  private following: string = '';
  private followGeneration: number = 0;
  private follow(id: string, incremental: boolean = false): void {
    if (id === this.following) return;
    this.following = id;
    this.streamActive = false;
    const generation = ++this.followGeneration;
    const lan = this.lan;
    if (!lan || !id) return;
    const cmd = new Command();
    cmd.id = id;
    cmd.action = 'follow';
    // Each revision is a full snapshot. While one is in flight retain just the newest.
    let delivered = '';
    let pending: Reply | undefined;
    let sending = false;
    const drain = async (): Promise<void> => {
      if (sending) return;
      sending = true;
      try {
        while (pending && generation === this.followGeneration && lan === this.lan) {
          const next: Reply = pending;
          pending = undefined;
          const full = next.stream || '';
          if (incremental && delivered && full.startsWith(delivered)) {
            next.prefix = delivered.length;
            next.stream = full.slice(delivered.length);
          }
          await lan.send(JSON.stringify(next));
          delivered = full;
        }
      } catch (_) { if (lan === this.lan) lan.fail(); }
      finally { sending = false; }
    };
    const read = async (): Promise<void> => {
      if (generation !== this.followGeneration || lan !== this.lan || !this.approved) return;
      try {
        const reply = await callHost(cmd);
        if (generation !== this.followGeneration || lan !== this.lan) return;
        if (reply.revision !== cmd.revision) {
          pending = reply;
          void drain();
        }
        cmd.revision = reply.revision;
        setTimeout(() => read(), 0);
      } catch (_) {
        if (generation === this.followGeneration) setTimeout(() => read(), 500);
      }
    };
    read();
  }

  private busy: boolean = false;
  private generation: number = 0;
  private first?: Command;
  changed: () => void = () => {};

  stop(): void {
    clearTimeout(this.upgrade);
    clearTimeout(this.reroute);
    this.streamActive = false;
    clearTimeout(this.reconnectTimer);
    this.follow('');
    this.generation++;
    clearInterval(this.discovery);
    clearTimeout(this.timer);
    this.lan?.close();
    this.lan = undefined;
    const old = this.link;
    this.link = undefined;
    this.approved = false;
    this.pending = false;
    this.first = undefined;
    this.code = '';
    this.peer = '';
    this.busy = false;
    this.lastSeq = 0;
    this.publish();
    if (old) {
      old.off('change');
      old.off('status');
      old.setSessionId('').catch(() => {});
    }
  }

  async start(ctx: common.UIAbilityContext | undefined, code: string, resume: boolean = false): Promise<void> {
    this.stop();
    const gen = this.generation;
    if (/^[0-9]{8}$/.test(code)) {
      if (this.mode === NEAR_ONLY || this.mode === LAN_ONLY) throw new Error('Scan watch QR');
      const peer = await companion.find('pair', code, 'offer');
      if (gen !== this.generation) return;
      if (peer.length) code = peer[1];
    }
    const parts = code.split(':');
    if (!resume && !/^[0-9]{8}$/.test(parts[0])) throw new Error('Invalid code');
    const accept = (raw: string): void => {
      if (gen !== this.generation || !raw || this.busy || this.pending) return;
      try {
        const cmd = JSON.parse(raw) as Command;
        if (!Number.isSafeInteger(cmd.seq) || cmd.seq <= this.lastSeq ||
          !['list', 'page', 'send', 'voice', 'stop', 'create', 'models', 'selectModel', 'answer', 'unfollow'].includes(cmd.action)) return;
        if (!this.approved) {
          if (cmd.action !== 'list') return;
          clearInterval(this.discovery);
          console.info('[WatchLink] received discovery');
          const model = typeof cmd.device === 'string' ? cmd.device.trim().slice(0, 64) : '';
          if (model && model !== '鸿蒙手表') this.device = model;
          else if (!resume || !this.device) this.device = '鸿蒙手表';
          if (resume && this.device !== this.savedModel()) this.savedModel(this.device);
          this.transport = this.lan?.transport() || '鸿蒙多设备协同';
          this.first = cmd;
          this.pending = true;
          if (resume) { this.approve(); return; }
          this.publish();
          return;
        }
        if (cmd.action === 'unfollow') { this.follow(''); this.lastSeq = cmd.seq; return; }
        this.forward(cmd);
      } catch (_) { /* Ignore malformed requests. */ }
    };
    if (parts.length === 4) {
      const lan = new WatchLan();
      this.lan = lan;
      lan.receive = accept;
      lan.lost = () => {
        if (this.lan !== lan) return;
        // Only a previously authenticated connection can start a bounded retry window.
        if (this.approved && this.remembered) {
          AppStorage.setOrCreate<number>('dshmWatchRetryUntil', Date.now() + 90000);
        }
        this.stop();
        this.retry();
      };
      this.endpoint = 'saved:' + parts[1] + ':' + parts[2] + ':';
      this.code = parts[0];
      this.timer = setTimeout(() => this.stop(), 120000);
      await lan.connect(parts[2], parts[3], Number(parts[1]), resume ? this.context : undefined, ctx ?? this.context, this.mode);
      if (this.lan === lan) this.publish();
      return;
    }
    if (!ctx) throw new Error();
    const p = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(ctx,
      ['ohos.permission.DISTRIBUTED_DATASYNC']);
    if (gen !== this.generation) return;
    if (p.authResults[0] !== 0) throw new Error('Permission denied');
    if (!/^[0-9]{8}$/.test(code)) throw new Error('Invalid code');
    this.code = code;
    const link = distributedDataObject.create(ctx, new Fields()) as Channel;
    this.link = link;
    link.on('status', (_s: string, net: string, status: string) => {
      if (this.link !== link) return;
      if (status === 'offline' || (this.peer && this.peer !== net)) { this.stop(); return; }
      this.peer = net;
      console.info('[WatchLink] peer status ' + status);
    });
    const readRequest = (): void => {
      if (this.link === link) accept(link.request);
    };
    link.on('change', (_s: string, fields: string[]) => {
      if (fields.includes('request')) readRequest();
    });
    this.timer = setTimeout(() => this.stop(), 120000);
    await link.setSessionId('dshm_watch_' + this.code);
    if (this.link !== link) return;
    // The first request may already be in the snapshot at join time.
    if (!this.pending && !this.approved) {
      this.discovery = setInterval(readRequest, 1500);
      readRequest();
    }
    this.publish();
  }

  approve(): void {
    if (!this.first || !this.pending || (!this.link && !this.lan?.ready)) return;
    this.pending = false;
    this.approved = true;
    this.retryDelay = 600;
    AppStorage.setOrCreate<number>('dshmWatchRetryUntil', 0);
    clearTimeout(this.timer);

    this.publish();
    this.scheduleUpgrade();
    this.forward(this.first);
  }

  private async forward(cmd: Command): Promise<void> {
    const link = this.link;
    const lan = this.lan;
    if ((!link && !lan?.ready) || !this.approved) return;
    if (cmd.action === 'list') this.follow('');
    if (cmd.action === 'page') this.follow(cmd.id, cmd.since !== undefined);
    this.busy = true;
    this.lastSeq = cmd.seq;
    let result = new Reply();
    try { result = await callHost(cmd); } catch (_) { result.ok = false; }
    if (link !== this.link || lan !== this.lan) return;
    if (result.ok && cmd.action === 'list') {
      // A restarted host has no in-memory ASR settings until its first connection.
      if (!result.voice) {
        try {
          const saved = await savedVoice();
          if (saved) result.voice = (await callHost(saved)).voice;
        } catch (_) { /* Keep text chat available when the keystore is locked. */ }
        if (link !== this.link || lan !== this.lan) return;
      }
      result.device = deviceInfo.marketName || deviceInfo.productModel || deviceInfo.deviceType;
    }
    if (lan && result.ok && cmd.action === 'list') {
      if (this.code !== 'saved' && !this.remembered) {
        const key = base64UrlEncode(randomBytes(32));
        const record = this.endpoint + key;
        if (await SecretStore.save('dshm-watch-peer', record)) {
          if (lan !== this.lan) return;
          this.remembered = record;
          this.savedModel(this.device);
          result.remember = key;
          this.publish();
        }
      }
    }
    if (result.ok && cmd.action === 'page') {
      this.streamActive = result.running === true;
      const since = cmd.since ?? -1;
      if (since >= 0 && Number.isSafeInteger(since) && result.items) {
        result.items = result.items.filter((item: HistoryItem) => Number(item.id) > since);
      }
    }
    if (result.ok && cmd.action === 'send') this.streamActive = true;
    if (result.ok && cmd.action === 'stop') this.streamActive = false;
    this.idleSince = Date.now();
    this.busy = false;
    result.seq = cmd.seq;
    if (lan) lan.send(JSON.stringify(result)).catch(() => lan.fail());
    else if (link) link.response = JSON.stringify(result);
  }
}

const host = new WatchHost();
export function restoreWatch(ctx: common.Context): void {
  host.context = ctx;
  host.loadPreference(ctx);
  companion.start(ctx);
  host.restore();
}

@CustomDialog
export struct WatchDialog {
  controller?: CustomDialogController;
  desktop: boolean = false;
  initialCode: string = '';

  build() {
    WatchPanel({ desktop: this.desktop, initialCode: this.initialCode, onClose: (): void => { this.controller?.close(); } })
  }
}

@Component
export struct WatchPanel {
  desktop: boolean = false;
  initialCode: string = '';
  sheet: boolean = false;
  dragHandle: boolean = false;
  onClose: () => void = () => {};
  onEdit: (editing: boolean) => void = () => {};
  @State private mode: string = host.mode;
  @State private routes: boolean = false;
  @State private savingRoute: boolean = false;
  @State private manual: boolean = false;
  @State private digits: string = '';
  @State private code: string = '';
  @State private pending: boolean = false;
  @State private remembered: boolean = false;
  @State private watchName: string = '';
  @State private method: string = '';
  @State private active: boolean = false;
  @State private busy: boolean = false;
  @State private edit: boolean = false;
  @State private voice: boolean = false;
  private savedUrl: string = '';
  @State private savedModel: string = '';
  @State private provider: string = '';
  @State private url: string = '';
  @State private model: string = '';
  @State private secret: string = '';
  @State private note: string = '';

  aboutToAppear(): void {
    host.changed = () => {
      this.mode = host.mode;
      this.code = host.code;
      this.pending = host.pending;
      this.remembered = !!host.remembered;
      this.active = host.approved;
      this.watchName = host.device;
      this.method = host.transport;
    };
    host.changed();
    this.manual = this.desktop;
    this.configure('state').then(() => {
      if (!host.code && this.initialCode) {
        this.digits = this.initialCode.split(':')[0];
        this.connect(false, this.initialCode);
      }
    });
  }

  aboutToDisappear(): void {
    this.secret = '';
    host.changed = () => {};
    if (!host.approved && !host.remembered) host.stop();
  }

  private async configure(action: string): Promise<void> {
    this.busy = true;
    const cmd = new Command();
    cmd.action = action;
    if (action === 'configure') {
      cmd.url = this.url.trim();
      cmd.model = this.model.trim();
      cmd.key = this.secret.trim();
    }
    try {
      this.note = '';
      if (action === 'state') {
        const config = await savedVoice();
        if (config) {
          cmd.action = 'configure';
          cmd.url = config.url;
          cmd.model = config.model;
          cmd.key = config.key;
        }
      }
      this.voice = (await callHost(cmd)).voice;
      if (cmd.action === 'configure') {
        this.savedUrl = cmd.url;
        this.savedModel = cmd.model;
      }
      if (action === 'configure' && !await SecretStore.save(VOICE_ALIAS, JSON.stringify(cmd))) {
        this.note = '系统未能保存密钥，本次运行仍可用';
      }
      if (action === 'clear') {
        await SecretStore.remove(VOICE_ALIAS);
        this.savedUrl = this.url = '';
        this.savedModel = this.model = '';
        if ((await SecretStore.load(VOICE_ALIAS)).state !== SecretLoadState.ABSENT) {
          this.note = '本次已停用，系统保存的配置未确认删除';
        }
      }
      this.setEditing(false);
      this.secret = '';
    } catch (_) { this.note = '请检查本机服务和 API 设置'; }
    finally { this.busy = false; }
  }

  private async connect(scan: boolean, scanned: string = ''): Promise<void> {
    this.busy = true;
    this.note = '';
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      if (scan) {
        let text = '';
        if (this.desktop) {
          text = await readFrontPhoto(ctx, async (uri: string): Promise<string> => {
            const results = await detectBarcode.decode({ uri: uri }, { scanTypes: [scanCore.ScanType.QR_CODE] });
            return results.find(r => /^dshm-watch:[0-9]{8}(?::[0-7]:[0-9.]+:[A-Za-z0-9_-]{43})?$/.test(r.originalValue))?.originalValue ?? '';
          });
        } else {
          const result = await scanBarcode.startScanForResult(ctx, { scanTypes: [scanCore.ScanType.QR_CODE] });
          text = result.originalValue;
        }
        const match = text.match(/^dshm-watch:([0-9]{8}(?::[0-7]:[0-9.]+:[A-Za-z0-9_-]{43})?)$/);
        if (!match) { this.note = '请扫描 DSHM 手表配对码'; return; }
        scanned = match[1];
      }
      await host.start(ctx, scanned || this.digits);
      this.digits = '';
    } catch (e) {
      host.stop();
      console.warn('[WatchLink] connect failed ' + (e as BusinessError).code);
      this.note = host.mode === NEAR_ONLY ? '请开启两端星闪并扫描手表圆码' : host.mode === LAN_ONLY ? '请连接同一局域网并扫描手表圆码' : scanned.includes(':') ? '未连上手表，请检查星闪或连接同一 Wi-Fi 后重试' : '请检查配对码及多设备协同权限';
    }
    finally { this.busy = false; }
  }

  @Builder
  routeRow(title: string) {
    Row({ space: 12 }) {
      Text(title).fontSize(16).fontWeight(500).layoutWeight(1).fontColor($r('sys.color.font_primary'))
      Radio({ value: title, group: 'watch-transport' })
        .checked(this.mode === title).width(24).height(24).hitTestBehavior(HitTestMode.None)
    }.width('100%').height(54).padding({ left: 18, right: 16 })
      .enabled(!this.savingRoute)
      .onClick(() => {
        if (this.mode === title) return;
        this.savingRoute = true;
        this.note = '';
        host.prefer(this.getUIContext().getHostContext() as common.UIAbilityContext, title)
          .catch(() => { this.note = '连接偏好保存失败'; })
          .finally(() => { this.savingRoute = false; })
      })
  }

  @Builder
  menuRow(title: string, detail: string, action: () => void, danger: boolean = false) {
    Row({ space: 12 }) {
      Column({ space: 3 }) {
        Text(title).fontSize(16).fontWeight(600).fontColor(danger ? '#D43847' : $r('sys.color.font_primary'))
        if (detail) { Text(detail).fontSize(12).fontColor($r('sys.color.font_secondary')) }
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14).fontColor([$r('sys.color.font_secondary')])
    }.width('100%').padding({ left: 18, right: 18, top: 15, bottom: 15 })
      .onClick(action).enabled(!this.busy)
  }

  private chooseVoice(provider: string): void {
    if (provider !== this.provider) this.secret = '';
    this.provider = provider;
    this.url = provider || (this.savedUrl !== DEEPSEEK_ASR && this.savedUrl !== BAILIAN_ASR ? this.savedUrl : '');
    this.model = provider === BAILIAN_ASR ? 'qwen-audio-3.1-asr-flash' :
      provider === DEEPSEEK_ASR ? 'DeepSeek ASR' : this.url ? this.savedModel : '';
    this.note = '';
  }

  @Builder
  voiceOption(provider: string, title: string, detail: string) {
    Row({ space: 10 }) {
      Column({ space: 3 }) {
        Text(title).fontSize(16).fontWeight(600).fontColor($r('sys.color.font_primary'))
        Text(detail).fontSize(13).fontColor($r('sys.color.font_secondary'))
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Radio({ value: provider || 'custom', group: 'watch-asr-provider' })
        .checked(this.provider === provider)
        .radioStyle({ checkedBackgroundColor: $r('sys.color.brand'),
          uncheckedBorderColor: $r('sys.color.font_tertiary'), indicatorColor: Color.White })
        .width(24).height(24).hitTestBehavior(HitTestMode.None)
    }.width('100%').constraintSize({ minHeight: 64 })
      .padding({ left: 16, right: 14, top: 10, bottom: 10 })
      .enabled(!this.busy).onClick(() => this.chooseVoice(provider))
  }

  private deviceStatus(): string {
    if (this.active) return '已连接 · ' + this.method;
    if (this.mode === NEAR_ONLY) return '已配对 · 等待星闪';
    if (this.mode === LAN_ONLY) return '已配对 · 等待局域网';
    return '已配对 · 等待连接';
  }

  private openDevice(): void {
    this.routes = true;
    this.note = '';
    this.setEditing(true);
  }

  private setEditing(editing: boolean): void {
    if (this.edit === editing) return;
    this.edit = editing;
    this.secret = '';
    this.onEdit(editing);
  }

  @Builder
  headerButton(back: boolean) {
    Button({ type: ButtonType.Circle }) {
      SymbolGlyph(back ? $r('sys.symbol.chevron_left') : $r('sys.symbol.xmark'))
        .fontSize(back ? 20 : 16).fontWeight(FontWeight.Bold).fontColor([$r('sys.color.font_secondary')])
    }.width(40).height(40).backgroundColor($r('sys.color.comp_background_primary'))
      .accessibilityText(back ? '返回' : '关闭')
      .responseRegion({ x: -6, y: -6, width: 52, height: 52 })
      .onClick(() => {
        if (back) { this.note = ''; this.routes = false; this.setEditing(false); }
        else this.onClose();
      })
  }

  build() {
    Column({ space: 12 }) {
      if (this.dragHandle) {
        Row().width(36).height(4).borderRadius(2).backgroundColor($r('sys.color.font_tertiary'))
      }
      Row({ space: 12 }) {
        if (this.edit) { this.headerButton(true) }
        Text(this.routes ? (this.watchName || '鸿蒙手表') : this.edit ? '手表语音转写' : '手表遥控').fontSize(22).fontWeight(700)
          .fontColor($r('sys.color.font_primary')).maxLines(1).layoutWeight(1)
        this.headerButton(false)
      }.width('100%').padding({ left: 4, right: 4 })
      Scroll() {
        Column({ space: 16 }) {
          if (this.routes) {
            Text(this.deviceStatus()).width('100%').padding({ left: 16 })
              .fontSize(14).fontColor($r('sys.color.font_secondary'))
            Column() {
              this.routeRow(NEAR_FIRST)
              Divider().margin({ left: 18, right: 18 }).opacity(0.35)
              this.routeRow(LAN_FIRST)
              Divider().margin({ left: 18, right: 18 }).opacity(0.35)
              this.routeRow(NEAR_ONLY)
              Divider().margin({ left: 18, right: 18 }).opacity(0.35)
              this.routeRow(LAN_ONLY)
            }.width('100%').borderRadius(22).backgroundColor($r('sys.color.comp_background_primary'))
          } else if (this.edit) {
            Column() {
              this.voiceOption(BAILIAN_ASR, '阿里云百炼', '千问 3.1 ASR Flash · 北京')
              Divider().margin({ left: 18, right: 18 }).opacity(0.35)
              this.voiceOption(DEEPSEEK_ASR, 'DeepSeek', 'DeepSeek ASR · 自动识别语种')
              Divider().margin({ left: 18, right: 18 }).opacity(0.35)
              this.voiceOption('', '自定义', '兼容 OpenAI 音频转写接口')
            }.borderRadius(22).backgroundColor($r('sys.color.comp_background_primary'))
            Column({ space: 10 }) {
              if (!this.provider) {
                TextInput({ placeholder: '转写服务地址', text: this.url }).onChange(v => { this.url = v; })
                TextInput({ placeholder: '转写模型', text: this.model }).onChange(v => { this.model = v; })
              }
              TextInput({ placeholder: 'API Key', text: this.secret }).type(InputType.Password)
                .enableAutoFill(false).onChange(v => { this.secret = v; })
              Button('保存').width('100%').enabled(!this.busy && !!this.secret.trim() && !!this.model.trim() && !!this.url.trim())
                .onClick(() => this.configure('configure'))
              if (this.voice) { this.menuRow('移除配置', '', () => this.configure('clear'), true) }
            }.padding(14).borderRadius(22).backgroundColor($r('sys.color.comp_background_primary'))
            Text('录音由本机发送至你配置的转写服务。').fontSize(12).fontColor($r('sys.color.font_secondary'))
          } else {
            Column() {
              if (this.active || this.remembered) {
                this.menuRow(this.watchName || '鸿蒙手表', this.deviceStatus(), () => this.openDevice())
                Divider().margin({ left: 18, right: 18 }).opacity(0.35)
                this.menuRow('解除配对', '', () => host.forget(), true)
              } else if (this.code) {
                Column({ space: 10 }) {
                  Text(this.code.slice(0, 4) + ' ' + this.code.slice(4)).fontSize(30).fontWeight(700)
                  Text(this.pending ? '允许 ' + this.watchName + ' 通过' + this.method + '查看会话、收发消息和切换模型？' : '等待手表连接…')
                    .fontSize(14).textAlign(TextAlign.Center)
                  if (this.pending) { Button('允许遥控').width('100%').onClick(() => host.approve()) }
                  Button('取消配对', { buttonStyle: ButtonStyleMode.TEXTUAL }).onClick(() => host.stop())
                }.padding(18)
              } else {
                this.menuRow(this.desktop ? '前置摄像头扫码' : '扫码配对', '扫描手表上的圆码', () => this.connect(true))
                if (this.mode !== NEAR_ONLY && this.mode !== LAN_ONLY) {
                  Divider().margin({ left: 18, right: 18 }).opacity(0.35)
                  this.menuRow('输入配对码', '使用 8 位数字', () => { this.manual = !this.manual; })
                  if (this.manual) {
                    Row({ space: 8 }) {
                      TextInput({ placeholder: '8 位配对码', text: this.digits }).type(InputType.Number)
                        .maxLength(8).onChange(v => { this.digits = v; }).layoutWeight(1)
                      Button('连接').enabled(!this.busy && this.digits.length === 8).onClick(() => this.connect(false))
                    }.padding({ left: 14, right: 14, bottom: 14 })
                  }
                }
              }
            }.width('100%').borderRadius(22).backgroundColor($r('sys.color.comp_background_primary'))
            Column() {
              this.menuRow('语音输入', this.voice ? this.savedModel : '配置语音 API', () => {
                this.chooseVoice(!this.savedUrl ? BAILIAN_ASR :
                  this.savedUrl === BAILIAN_ASR || this.savedUrl === DEEPSEEK_ASR ? this.savedUrl : '');
                this.setEditing(true);
              })
            }.width('100%').borderRadius(22).backgroundColor($r('sys.color.comp_background_primary'))
          }
          if (this.note) { Text(this.note).fontSize(13).fontColor($r('sys.color.font_secondary')) }
        }.width('100%')
      }.width('100%').layoutWeight(this.sheet ? 1 : 0).align(Alignment.TopStart)
        .constraintSize({ maxHeight: this.sheet ? '100%' : '74%' }).scrollBar(BarState.Off)
    }.width('100%').height(this.sheet ? '100%' : 'auto').constraintSize({ maxWidth: 540 })
      .padding({ left: 16, right: 16, top: this.dragHandle ? 8 : 20, bottom: 28 })
      .backgroundColor(this.sheet ? Color.Transparent : $r('sys.color.background_secondary'))
      .borderRadius(this.sheet ? 0 : 28)
  }
}
