import { manager, dataTransfer, scan, advertising, nearlinkConstant } from '@kit.ConnectivityKit';
import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit';
import { utf8Encode, utf8Decode } from './WatchCipher';

// Only carry the existing encrypted WatchLan protocol. Never send a pairing code or secret here.
const UUID = '91A2C340-59CD-4C7C-AB29-EE2581D74F93';
const MARKER = UUID.toLowerCase().replace(/-/g, '');
type Reader = (address: string, value: string) => void;

function warn(stage: string, error: BusinessError): void {
  console.warn('[DSNear] ' + stage + ' code=' + error.code);
}

class WindowParts {
  token: string = '';
  parts: string[] = [];
  complete: boolean = false;
}

class WatchNear {
  private counter: number = 0;
  private windows: Map<string, WindowParts> = new Map();
  private pending: Map<string, () => void> = new Map();

  private peers: Map<string, number> = new Map();
  private routes: Map<string, Reader> = new Map();
  private attempts: Map<string, number> = new Map();
  private scanning: boolean = false;
  private adv: number = -1;
  private listening?: common.Context;
  private restart: number = -1;
  private foreground: boolean = true;

  private async stopAd(id: number): Promise<void> {
    // A revoked advertising handle throws synchronously before returning a Promise.
    try { await advertising.stopAdvertising(id); } catch (e) { warn('stop ad', e as BusinessError); }
  }

  private async disconnect(address: string): Promise<void> {
    try { await dataTransfer.disconnect({ address: address, uuid: UUID }); } catch (_) {}
  }

  async visible(show: boolean): Promise<void> {
    this.foreground = show;
    const ctx = this.listening;
    if (!show || !ctx || !this.routes.size) return;
    if (this.adv >= 0 && !this.peers.size) {
      const id = this.adv;
      this.adv = -1;
      await this.stopAd(id);
    }
    if (this.foreground) await this.listen(ctx);
  }

  private ready: boolean = false;
  private opening?: Promise<boolean>;
  private asked: boolean = false;
  private retryAt: number = 0;

  private async register(ctx: common.Context): Promise<boolean> {
    try {
      if (deviceInfo.sdkApiVersion < 26 || !canIUse('SystemCapability.Communication.NearLink.Base') || !manager.isNearLinkSupported()) return false;
      const at = abilityAccessCtrl.createAtManager();
      if (!this.asked) {
        this.asked = true;
        const grants = await at.requestPermissionsFromUser(ctx, ['ohos.permission.ACCESS_NEARLINK']);
        if (grants.authResults[0] !== 0) return false;
      }
      if (manager.getState() !== manager.NearlinkState.STATE_ON) return false;
      dataTransfer.createPort(UUID);
      dataTransfer.onConnectionStateChanged((event: dataTransfer.ConnectionResult) => {
        if (event.uuid.toUpperCase() !== UUID) return;
        console.info('[DSNear] port state=' + event.state);
        if (event.state === nearlinkConstant.ConnectionState.STATE_CONNECTED && event.mtu > 64) {
          this.peers.set(event.address, event.mtu);
        } else if (event.state === nearlinkConstant.ConnectionState.STATE_DISCONNECTED) {
          this.peers.delete(event.address);
          this.windows.delete(event.address);
          Array.from(this.routes.values()).forEach((reader: Reader) => reader(event.address, ''));
        }
      });
      dataTransfer.onReadData((packet: dataTransfer.DataParams) => {
        if (packet.uuid.toUpperCase() !== UUID || !this.peers.has(packet.address)) return;
        const data = utf8Decode(new Uint8Array(packet.data));
        const end = data.indexOf(':');
        if (end < 1 || end > 36 || end === data.length - 1) return;
        this.accept(packet.address, data.slice(0, end), data.slice(end + 1));
      });
      advertising.onAdvertisingStateChange((event: advertising.AdvertisingStateChangeInfo) => {
        if (event.state !== advertising.AdvertisingState.STOPPED || this.adv !== event.advertisingId) return;
        this.adv = -1;
        console.info('[DSNear] advertising stopped');
        clearTimeout(this.restart);
        this.restart = setTimeout(() => {
          if (this.foreground && this.listening && this.routes.size) this.listen(this.listening).catch(() => {});
        }, 2000);
      });
      this.ready = true;
      return true;
    } catch (error) { warn('port', error as BusinessError); return false; }
  }

  private open(ctx: common.Context): Promise<boolean> {
    if (this.ready) return Promise.resolve(true);
    if (!this.opening) this.opening = this.register(ctx).finally(() => { this.opening = undefined; });
    return this.opening;
  }

  on(route: string, reader: Reader): void { this.routes.set(route, reader); }
  off(route: string, reader: Reader): void {
    if (this.routes.get(route) !== reader) return;
    this.routes.delete(route);
    if (!this.routes.size && !this.scanning) {
      this.peers.forEach((mtu: number, address: string) => {
        void this.disconnect(address);
      });
      this.peers.clear();
      this.windows.clear();
    }
    if (!this.routes.size) {
      this.listening = undefined;
      clearTimeout(this.restart);
      if (this.adv >= 0) {
        const id = this.adv;
        this.adv = -1;
        void this.stopAd(id);
      }
    }
  }

  async listen(ctx: common.Context): Promise<void> {
    this.listening = ctx;
    if (!await this.open(ctx) || this.adv !== -1 || !this.routes.size) return;
    this.adv = -2;
    try {
      const id = await advertising.startAdvertising({ advertisingSettings: { isConnectable: true, interval: 800 },
        advertisingData: { serviceUuids: [UUID] } });
      if (this.routes.size) this.adv = id;
      else { this.adv = -1; await this.stopAd(id); }
    } catch (error) { this.adv = -1; warn('advertise', error as BusinessError); }
  }

  private found = (items: scan.ScanResults[]): void => {
    for (const item of items) {
      const raw = Array.from(new Uint8Array(item.data)).map((v: number) => v.toString(16).padStart(2, '0'));
      if (!raw.join('').includes(MARKER) && !raw.reverse().join('').includes(MARKER)) continue;
      const id = item.address;
      if (this.peers.has(id) || Date.now() - (this.attempts.get(id) || 0) < 5000 || this.attempts.size >= 8) continue;
      this.attempts.set(id, Date.now());
      dataTransfer.connect({ address: id, uuid: UUID, transferMode: dataTransfer.TransferMode.RELIABLE }).catch((error: BusinessError) => warn('connect', error));
    }
  };

  async find(ctx: common.Context, route: string, request: string): Promise<string> {
    if (this.scanning || Date.now() < this.retryAt || !await this.open(ctx) || this.scanning) return '';
    this.scanning = true;
    let peer = '';
    const ack: Reader = (id: string, value: string): void => { if (value === request) peer = id; };
    const reply = 'ack' + route;
    this.on(reply, ack);
    this.attempts.clear();
    let started = false;
    try {
      scan.onDeviceFound(this.found);
      // Port readiness is asynchronous on each device. A first probe can arrive
      // before the remote read callback accepts this peer. Retry only discovery.
      const sent = new Map<string, number>();
      const writing = new Set<string>();
      const end = Date.now() + 4500;
      while (!peer && Date.now() < end + (this.attempts.size ? 1500 : 0)) {
        this.peers.forEach((mtu: number, id: string) => {
          if (writing.has(id) || Date.now() - (sent.get(id) || 0) < 450) return;
          sent.set(id, Date.now());
          writing.add(id);
          this.send(id, route, request).catch(() => {}).finally(() => { writing.delete(id); });
        });
        if (!started && (!sent.size || Date.now() > end - 3400)) {
          await scan.startScan(null, { scanMode: scan.ScanMode.SCAN_MODE_BALANCED });
          started = true;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 80));
      }
    } catch (error) { warn('scan', error as BusinessError); }
    finally {
      if (started) { try { await scan.stopScan(); } catch (_) {} }
      try { scan.offDeviceFound(this.found); } catch (_) {}
      this.off(reply, ack);
      this.scanning = false;
    }
    this.peers.forEach((mtu: number, address: string) => {
      if (peer !== address) {
        void this.disconnect(address);
        this.peers.delete(address);
      }
    });
    if (!peer) {
      console.info('[DSNear] discovery timeout candidates=' + this.attempts.size);
      this.retryAt = Date.now() + 8000;
    }
    return peer;
  }

  backOff(): void { this.retryAt = Date.now() + 15000; }

  private async write(id: string, route: string, value: string): Promise<void> {
    if (!this.peers.has(id)) throw new Error('NearLink disconnected');
    const bytes = utf8Encode(route + ':' + value);
    await dataTransfer.writeData({ address: id, uuid: UUID, data: bytes.buffer as ArrayBuffer });
  }

  // One bounded window per peer. Receipts only control pacing, never authorize a command.
  private accept(id: string, route: string, value: string): void {
    if (value.startsWith('!')) {
      this.pending.get(id + '/' + route + '/' + value.slice(1))?.();
      return;
    }
    const reader = this.routes.get(route);
    if (!reader) return;
    if (value.startsWith('?')) { reader(id, value); return; }
    if (!/^#[0-9a-z]{12}[0-5][1-6]/.test(value) || value.length <= 15 || value.length > 768) return;
    const index = Number(value[13]);
    const count = Number(value[14]);
    if (index >= count) return;
    const token = value.slice(1, 13);
    let win = this.windows.get(id);
    if (!win || win.token !== token) {
      if (index !== 0) return;
      win = new WindowParts();
      win.token = token;
      this.windows.set(id, win);
    }
    if (!win.complete && index === win.parts.length) win.parts.push(value.slice(15));
    if (index + 1 !== count || win.parts.length !== count) return;
    this.write(id, route, '!' + token).catch(() => {});
    if (win.complete) return;
    win.complete = true;
    reader(id, win.parts.join(''));
  }

  async send(id: string, route: string, value: string): Promise<void> {
    if (value.startsWith('?')) { await this.write(id, route, value); return; }
    // WATCH 6 Pro -> MatePad Edge stalls on long writes despite MTU 32736.
    const limit = deviceInfo.deviceType === 'wearable' ? 128 : 768;
    const size = Math.min(limit, this.peers.get(id) || 0) - route.length - 16;
    if (size <= 0) throw new Error('NearLink disconnected');
    for (let start = 0; start < value.length; start += size * 6) {
      const count = Math.min(6, Math.ceil((value.length - start) / size));
      const token = Date.now().toString(36).padStart(8, '0').slice(-8) +
        (++this.counter % 1679616).toString(36).padStart(4, '0');
      const key = id + '/' + route + '/' + token;
      let confirmed = false;
      try {
        for (let attempt = 0; attempt < 4 && !confirmed; attempt++) {
          if (!this.peers.has(id)) break;
          let wake: () => void = () => {};
          const ack = new Promise<void>(resolve => { wake = resolve; });
          this.pending.set(key, () => { confirmed = true; wake(); });
          try {
            for (let i = 0; i < count && !confirmed; i++) {
              const offset = start + i * size;
              if (i > 0) await new Promise<void>(resolve => setTimeout(resolve, 18));
              await this.write(id, route, '#' + token + i + count + value.slice(offset, offset + size));
            }
          } catch (e) { warn('write', e as BusinessError); }
          if (!confirmed) {
            const timer = setTimeout(wake, 1300 * (attempt + 1));
            await ack;
            clearTimeout(timer);
          }
        }
        if (!confirmed) throw new Error('NearLink receipt timeout');
      } finally { this.pending.delete(key); }
    }
  }
}
export const near = new WatchNear();
