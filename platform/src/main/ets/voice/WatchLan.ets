import { near } from './WatchNear';
import { companion } from './WatchWear';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { common } from '@kit.AbilityKit';
import { mdns } from '@kit.NetworkKit';
import { connection, socket } from '@kit.NetworkKit';
import { base64UrlDecode, base64UrlEncode, randomBytes, utf8Decode, seal, open } from './WatchCipher';

const PORT = 39665;

function privateIp(ip: string): boolean {
  if (!/^([0-9]{1,3}\.){3}[0-9]{1,3}$/.test(ip)) return false;
  const a = ip.split('.').map((s: string) => Number(s));
  return a.join('.') === ip && a.every(n => n <= 255) &&
    (a[0] === 10 || (a[0] === 192 && a[1] === 168) || (a[0] === 172 && a[1] >= 16 && a[1] <= 31));
}

function wifiIp(): string {
  for (const net of connection.getAllNetsSync()) {
    try {
      const props = connection.getConnectionPropertiesSync(net);
      if (!props.interfaceName.startsWith('wlan') &&
        !connection.getNetCapabilitiesSync(net).bearerTypes.includes(connection.NetBearType.BEARER_WIFI)) continue;
      for (const addr of props.linkAddresses) {
        if (privateIp(addr.address.address)) return addr.address.address;
      }
    } catch (_) {}
  }
  return '';
}

// The QR carries a fresh random key. Neither the display code nor API credentials are network keys.
export class WatchLan {
  private server?: socket.TCPSocketServer;
  private peer?: socket.TCPSocketConnection | socket.TCPSocket;
  private key: Uint8Array = new Uint8Array(0);
  private host: boolean = false;
  private buffer: string = '';
  private reading: boolean = false;
  private tx: number = 0;
  private rx: number = 0;
  private timer: number = -1;
  private closed: boolean = false;
  private challenge: string = '';
  ready: boolean = false;
  transport(): string {
    if (!this.ready || this.closed) return '';
    if (this.nativePeer.startsWith('nl:')) return '星闪直连';
    return this.nativePeer ? '华为穿戴互联' : '局域网';
  }
  receive: (raw: string) => void = () => {};
  lost: () => void = () => {};

  private nativePeer: string = '';
  private route: string = '';
  private endpoint?: mdns.LocalServiceInfo;
  private context?: common.Context;
  private health: number = -1;
  private last: number = 0;
  private writes: Promise<void> = Promise.resolve();
  private nearRead = (address: string, value: string): void => {
    const id = 'nl:' + address;
    if (!value) {
      if (this.nativePeer === id) this.fail();
      return;
    }
    if (value.startsWith('?')) {
      if (!this.host && !this.closed && !this.nativePeer && /^\?[A-Za-z0-9_-]{16}$/.test(value)) {
        near.send(address, 'ackv2' + this.route, value).catch(() => {});
      }
      return;
    }
    // Long audio uploads span many receipt windows before the complete authenticated frame.
    if (this.ready && this.nativePeer === id && !this.closed) this.last = Date.now();
    this.nativeRead(id, value);
  };

  private nativeRead = (id: string, value: string): void => {
    if (this.closed || this.peer || (this.nativePeer && this.nativePeer !== id)) return;
    if (value.startsWith('?') && !this.host && !this.nativePeer) {
      companion.send(id, 'ack' + this.route, value).catch(() => {});
      return;
    }
    if (!this.nativePeer) {
      this.nativePeer = id;
      this.timer = setTimeout(() => this.fail(), 8000);
    }
    this.append(value);
  };

  private append(value: string): void {
    this.buffer += value;
    if (this.buffer.length > 4000000) { this.fail(); return; }
    if (!this.reading) this.read().catch(() => this.fail());
  }

  private name(): string {
    const md = cryptoFramework.createMd('SHA256');
    md.updateSync({ data: this.key });
    return 'dshm-' + base64UrlEncode(md.digestSync().data).slice(0, 20);
  }

  private session: string = '';

  async listen(saved: string, slot: number, ctx: common.Context): Promise<string> {
    let address = '';
    try { address = wifiIp(); } catch (_) {}
    this.key = saved ? base64UrlDecode(saved) : randomBytes(32);
    this.route = this.name();
    companion.on(this.route, this.nativeRead);
    this.context = ctx;
    near.on('v2' + this.route, this.nearRead);
    near.listen(ctx).catch(() => {});
    const suffix = ':' + slot.toString() + ':' + (address || '0.0.0.0') + ':' + base64UrlEncode(this.key);
    if (!address) {
      this.health = setInterval(() => { if (!this.nativePeer && wifiIp()) this.fail(); }, 8000);
      return saved ? '' : suffix;
    }
    const server = socket.constructTCPSocketServerInstance();
    this.server = server;
    server.on('connect', (client: socket.TCPSocketConnection) => {
      if (this.closed || this.peer || this.nativePeer) { client.close().catch(() => {}); return; }
      this.attach(client);
    });
    await server.listen({ address, port: PORT + slot, family: 1 });
    console.info('[WatchLink] LAN listening');
    if (saved && canIUse('SystemCapability.Communication.NetManager.MDNS')) {
      const info: mdns.LocalServiceInfo = { serviceType: '_dshm-w._tcp', serviceName: this.route, port: PORT + slot };
      mdns.addLocalService(ctx, info).then((added: mdns.LocalServiceInfo) => {
        if (this.closed) mdns.removeLocalService(ctx, added).catch(() => {});
        else this.endpoint = added;
      }).catch(() => {});
    }
    this.health = setInterval(() => {
      try { if (!this.nativePeer && wifiIp() !== address) this.fail(); } catch (_) {}
    }, 12000);
    return saved ? '' : suffix;
  }

  private async resolveAddress(address: string, slot: number, ctx?: common.Context): Promise<string> {
    if (ctx && canIUse('SystemCapability.Communication.NetManager.MDNS')) {
      const info: mdns.LocalServiceInfo = { serviceType: '_dshm-w._tcp', serviceName: this.route };
      try {
        const remote = await Promise.race([mdns.resolveLocalService(ctx, info),
          new Promise<mdns.LocalServiceInfo>(resolve => setTimeout(() => resolve(info), 1400))]);
        if (remote.port === PORT + slot && remote.host && privateIp(remote.host.address)) address = remote.host.address;
      } catch (_) {}
    }
    return address;
  }

  // A previously paired watch may still be on the same LAN. Probe only the saved
  // private endpoint; the normal authenticated challenge is required on every path.
  private async dial(address: string, slot: number, timeout: number): Promise<socket.TCPSocket | undefined> {
    if (!privateIp(address) || this.closed) return undefined;
    const client = socket.constructTCPSocketInstance();
    try {
      await client.bind({ address: '0.0.0.0', family: 1, port: 0 });
      if (!this.closed) {
        await client.connect({ address: { address, port: PORT + slot, family: 1 }, timeout });
        if (!this.closed) return client;
      }
    } catch (_) {}
    client.close().catch(() => {});
    return undefined;
  }

  async probeNear(ctx: common.Context): Promise<boolean> {
    if (!this.host || !this.peer || this.closed || !this.ready) return false;
    const id = await near.find(ctx, 'v2' + this.route, '?' + base64UrlEncode(randomBytes(12)));
    return !!id && !this.closed;
  }

  async connect(address: string, secret: string, slot: number, ctx?: common.Context, nearbyContext?: common.Context, mode: string = '星闪优先'): Promise<void> {
    if (!Number.isInteger(slot) || slot < 0 || slot > 7) throw new Error('Not a LAN address');
    this.host = true;
    this.key = base64UrlDecode(secret);
    if (this.key.length !== 32) throw new Error('Invalid QR');
    this.route = this.name();
    const nonce = base64UrlEncode(randomBytes(12));
    const nearOnly = mode === '仅星闪';
    const lanOnly = mode === '仅局域网';
    const lanFirst = mode === '局域网优先' || lanOnly;
    const resolved = nearOnly ? Promise.resolve('') : this.resolveAddress(address, slot, ctx);
    let client: socket.TCPSocket | undefined;
    if (lanFirst) {
      client = await this.dial(address, slot, 700);
      if (!client && !this.closed) {
        const updated = await resolved;
        if (updated !== address) client = await this.dial(updated, slot, 700);
      }
    }
    if (!client && lanOnly) throw new Error('Private LAN unavailable');
    if (!client && !this.closed && nearbyContext) {
      const addressNL = await near.find(nearbyContext, 'v2' + this.route, '?' + nonce).catch(() => '');
      if (this.closed) return;
      if (addressNL) {
        this.nativePeer = 'nl:' + addressNL;
        near.on('v2' + this.route, this.nearRead);
        this.timer = setTimeout(() => this.fail(), 8000);
        this.challenge = base64UrlEncode(randomBytes(16));
        await this.send(this.challenge);
        return;
      }
    }
    if (nearOnly) throw new Error('NearLink unavailable');
    if (!client && !lanFirst && ctx && privateIp(address)) client = await this.dial(address, slot, 650);
    if (!client && !this.closed) {
      const native = await companion.find(this.route, '?' + nonce, 'ack' + this.route);
      if (this.closed) return;
      if (native.length) {
        this.nativePeer = native[0];
        companion.on(this.route, this.nativeRead);
        this.timer = setTimeout(() => this.fail(), 8000);
        this.challenge = base64UrlEncode(randomBytes(16));
        await this.send(this.challenge);
        return;
      }
      address = await resolved;
      if (!privateIp(address) || this.closed) throw new Error('No private LAN');
      client = await this.dial(address, slot, 2500);
      if (!client) throw new Error('Watch unavailable');
    }
    if (!client) return;
    if (this.closed) { client.close().catch(() => {}); return; }
    this.attach(client);
    this.challenge = base64UrlEncode(randomBytes(16));
    await this.send(this.challenge);
  }

  private attach(client: socket.TCPSocketConnection | socket.TCPSocket): void {
    this.peer = client;
    this.timer = setTimeout(() => this.fail(), 8000);
    client.on('message', (info: socket.SocketMessageInfo) => {
      if (this.closed || !privateIp(info.remoteInfo.address)) { this.fail(); return; }
      this.append(utf8Decode(new Uint8Array(info.message)));
    });
    client.on('close', () => this.fail());
    client.on('error', () => this.fail());
  }

  private async read(): Promise<void> {
    this.reading = true;
    while (!this.closed && this.buffer.includes('\n')) {
      const end = this.buffer.indexOf('\n');
      const frame = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 1);
      const data = await open(this.key, this.host ? 'watch' : 'host', ++this.rx, frame, this.session);
      if (this.closed) return;
      this.last = Date.now();
      if (!this.ready) {
        if (this.host) {
          if (!data.startsWith(this.challenge + '.') || data.length !== 45) throw new Error('Wrong challenge');
          this.session = data;
        } else {
          if (!/^[A-Za-z0-9_-]{22}$/.test(data)) throw new Error('Invalid challenge');
          const session = data + '.' + base64UrlEncode(randomBytes(16));
          await this.send(session);
          this.session = session;
        }
        clearTimeout(this.timer);
        this.ready = true;
        console.info('[WatchLink] authenticated ' + (this.nativePeer.startsWith('nl:') ? 'NearLink' : this.nativePeer ? 'Wear Engine' : 'LAN'));
        if (this.host) this.health = setInterval(() => {
          if (Date.now() - this.last > 65000) this.fail();
          else this.send('ping').catch(() => this.fail());
        }, this.nativePeer.startsWith('nl:') ? 6000 : 25000);
        if (!this.host && this.nativePeer.startsWith('nl:')) {
          clearInterval(this.health);
          this.health = setInterval(() => {
            if (Date.now() - this.last > 65000) this.fail();
          }, 15000);
        }
        if (!this.host) {
          // Do not enqueue the directory request in the same burst as the session response.
          if (this.nativePeer.startsWith('nl:')) await new Promise<void>(resolve => setTimeout(resolve, 250));
          if (!this.closed) this.receive('');
        }
      } else if (data === 'ping') this.send('pong').catch(() => this.fail());
      else if (data !== 'pong') this.receive(data);
    }
    this.reading = false;
  }

  send(raw: string): Promise<void> {
    this.writes = this.writes.then(() => this.write(raw));
    return this.writes;
  }

  private async write(raw: string): Promise<void> {
    const client = this.peer;
    if (this.closed) return;
    const frame = await seal(this.key, this.host ? 'host' : 'watch', ++this.tx, raw, undefined, this.session);
    if (this.closed) return;
    if (this.nativePeer.startsWith('nl:')) await near.send(this.nativePeer.slice(3), 'v2' + this.route, frame + '\n');
    else if (this.nativePeer) await companion.send(this.nativePeer, this.route, frame + '\n');
    else if (client) await client.send({ data: frame + '\n' });
  }

  fail(): void {
    if (this.closed) return;
    if (this.host && this.nativePeer.startsWith('nl:')) near.backOff();
    this.close();
    this.lost();
  }

  close(): void {
    this.closed = true;
    companion.off(this.route, this.nativeRead);
    near.off('v2' + this.route, this.nearRead);
    clearInterval(this.health);
    if (this.context && this.endpoint) mdns.removeLocalService(this.context, this.endpoint).catch(() => {});
    clearTimeout(this.timer);
    this.key.fill(0);
    this.peer?.close().catch(() => {});
    this.server?.close().catch(() => {});
  }
}
