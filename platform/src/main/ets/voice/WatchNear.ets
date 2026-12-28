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

class WatchNear {
  private peers: Map<string, number> = new Map();
  private routes: Map<string, Reader> = new Map();
  private attempts: Map<string, number> = new Map();
  private scanning: boolean = false;
  private adv: number = -1;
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
          Array.from(this.routes.values()).forEach((reader: Reader) => reader(event.address, ''));
        }
      });
      dataTransfer.onReadData((packet: dataTransfer.DataParams) => {
        if (packet.uuid.toUpperCase() !== UUID || !this.peers.has(packet.address)) return;
        const data = utf8Decode(new Uint8Array(packet.data));
        const end = data.indexOf(':');
        if (end < 1 || end > 36 || end === data.length - 1) return;
        this.routes.get(data.slice(0, end))?.(packet.address, data.slice(end + 1));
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
        dataTransfer.disconnect({ address: address, uuid: UUID }).catch(() => {});
      });
      this.peers.clear();
    }
    if (!this.routes.size && this.adv >= 0) {
      advertising.stopAdvertising(this.adv).catch(() => {});
      this.adv = -1;
    }
  }

  async listen(ctx: common.Context): Promise<void> {
    if (!await this.open(ctx) || this.adv !== -1 || !this.routes.size) return;
    this.adv = -2;
    try {
      const id = await advertising.startAdvertising({ advertisingSettings: { isConnectable: true, interval: 800 },
        advertisingData: { serviceUuids: [UUID] } });
      if (this.routes.size) this.adv = id;
      else { this.adv = -1; advertising.stopAdvertising(id).catch(() => {}); }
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
      const sent = new Set<string>();
      const end = Date.now() + 4500;
      while (!peer && Date.now() < end) {
        this.peers.forEach((mtu: number, id: string) => {
          if (sent.has(id)) return;
          sent.add(id);
          this.send(id, route, request).catch(() => {});
        });
        if (!started && (!sent.size || Date.now() > end - 3400)) {
          await scan.startScan(null, { scanMode: scan.ScanMode.SCAN_MODE_BALANCED });
          started = true;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 80));
      }
    } catch (error) { warn('scan', error as BusinessError); }
    finally {
      if (started) await scan.stopScan().catch(() => {});
      try { scan.offDeviceFound(this.found); } catch (_) {}
      this.off(reply, ack);
      this.scanning = false;
    }
    this.peers.forEach((mtu: number, address: string) => {
      if (peer !== address) {
        dataTransfer.disconnect({ address: address, uuid: UUID }).catch(() => {});
        this.peers.delete(address);
      }
    });
    if (!peer) this.retryAt = Date.now() + 8000;
    return peer;
  }

  backOff(): void { this.retryAt = Date.now() + 15000; }

  async send(id: string, route: string, value: string): Promise<void> {
    // WATCH 6 Pro -> MatePad Edge can stall on long writes even with a negotiated MTU of 32736.
    const limit = deviceInfo.deviceType === 'wearable' ? 128 : 16384;
    const size = Math.min(limit, this.peers.get(id) || 0) - route.length - 1;
    if (size <= 0) throw new Error('NearLink disconnected');
    // Route and encrypted, newline-delimited payload are both ASCII.
    for (let i = 0; i < value.length; i += size) {
      const bytes = utf8Encode(route + ':' + value.slice(i, i + size));
      await dataTransfer.writeData({ address: id, uuid: UUID, data: bytes.buffer as ArrayBuffer });
    }
  }
}
export const near = new WatchNear();
