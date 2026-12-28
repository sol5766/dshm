import { wearEngine } from '@kit.WearEngine';
import { common, bundleManager } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { utf8Decode, utf8Encode, randomBytes, base64UrlEncode } from './WatchCipher';

type Receiver = (sender: string, data: string) => void;

// One subscription per companion app. Only address the same bundle and signing certificate.
class WatchWear {
  private client?: wearEngine.P2pClient;
  private param?: wearEngine.P2pAppParam;
  private attached: Map<string, (m: wearEngine.P2pMessage) => void> = new Map();
  private routes: Map<string, Receiver> = new Map();
  private context?: common.Context;
  private loading?: Promise<void>;
  private available: string[] = [];
  offer: string = '';
  code: string = '';

  start(ctx: common.Context): void {
    this.context = ctx;
    this.refresh();
  }

  private async subscribe(ctx: common.Context): Promise<void> {
    try {
      if (!canIUse('SystemCapability.Health.WearEngine')) return;
      const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_SIGNATURE_INFO);
      const param: wearEngine.P2pAppParam = {
        remoteApp: { bundleName: info.name, fingerprint: info.signatureInfo.fingerprint }
      };
      const devices = await wearEngine.getDeviceClient(ctx).getConnectedDevices();
      const client = wearEngine.getP2pClient(ctx);
      this.client = client;
      this.param = param;
      this.available = [];
      for (const device of devices) {
        const id = device.randomId;
        if (!this.attached.has(id)) {
          const callback = (m: wearEngine.P2pMessage): void => {
            const data = utf8Decode(m.content);
            if (!data.startsWith('dw1:')) return;
            const end = data.indexOf(':', 4);
            if (end < 0) return;
            const route = data.slice(4, end);
            const value = data.slice(end + 1);
            if (route === 'pair' && this.code && this.offer && value === this.code) {
              this.send(id, 'offer', value + this.offer).catch(() => {});
            } else this.routes.get(route)?.(id, value);
          };
          await client.registerMessageReceiver(id, param, callback);
          this.attached.set(id, callback);
        }
        this.available.push(id);
      }
      console.info('[WatchLink] Wear Engine peers ' + this.available.length);
    } catch (e) {
      this.available = [];
      console.warn('[WatchLink] Wear Engine unavailable ' + (e as BusinessError).code);
    }
  }

  private async refresh(): Promise<void> {
    if (!this.context) return;
    if (!this.loading) this.loading = this.subscribe(this.context).finally(() => { this.loading = undefined; });
    await this.loading;
  }

  on(route: string, handler: Receiver): void { this.routes.set(route, handler); }
  off(route: string, handler: Receiver): void {
    if (this.routes.get(route) === handler) this.routes.delete(route);
  }

  async send(id: string, route: string, data: string): Promise<void> {
    if (!this.client || !this.param) throw new Error('No companion');
    // Split the ASCII encrypted stream before handing it to Wear Engine.
    for (let offset = 0; offset < data.length; offset += 3000) {
      const content = utf8Encode('dw1:' + route + ':' + data.slice(offset, offset + 3000));
      await this.client.sendMessage(id, this.param, { content });
    }
  }

  async find(route: string, payload: string, reply: string): Promise<string[]> {
    const nonce = base64UrlEncode(randomBytes(8));
    const request = payload || nonce;
    return new Promise<string[]>((resolve) => {
      const receive: Receiver = (id: string, value: string): void => {
        if (!value.startsWith(request)) return;
        clearTimeout(timer);
        this.off(reply, receive);
        resolve([id, value]);
      };
      const timer = setTimeout(() => { this.off(reply, receive); resolve([]); }, 1700);
      this.on(reply, receive);
      this.refresh().then(() => {
        if (!this.available.length) { clearTimeout(timer); this.off(reply, receive); resolve([]); return; }
        this.available.forEach(id => { this.send(id, route, request).catch(() => {}); });
      });
    });
  }
}

export const companion = new WatchWear();
