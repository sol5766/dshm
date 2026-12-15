/*
 * 开源方案 S3 · Noise 安全通道（客户端）。
 *
 * 适配自上游 MIT `packages/app-core/src/services/secure-transport.ts` 的最小实现：
 *   · 只处理 relay 单向帧（端侧无 WebRTC，forceRelay），不做 WebRTC 升级腿/重排缓冲；
 *   · Noise IK（@dsh-remote/crypto）+ SecureMessageCodec 分片重组（@dsh-remote/protocol）；
 *   · 接口满足 @dsh-remote/client-core 的 RemoteTransport 契约。
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/* 核心树由宿主通过 DSHM_CORE_DIR 指定；回退到打包布局的 ../../node_modules。 */
const CORE_MODULES = process.env.DSHM_CORE_DIR
  ? join(process.env.DSHM_CORE_DIR, 'node_modules')
  : join(__dirname, '..', '..', 'node_modules');

let cached = null;
async function loadModules() {
  if (cached !== null) return cached;
  const imp = (p) => import(new URL('file://' + join(CORE_MODULES, ...p)).href);
  const cryptoMod = await imp(['@dsh-remote', 'crypto', 'dist', 'index.js']);
  const protocolMod = await imp(['@dsh-remote', 'protocol', 'dist', 'index.js']);
  cached = { cryptoMod, protocolMod };
  return cached;
}

export class NoiseSecureTransport {
  constructor(inner, identity, host) {
    this.inner = inner;
    this.identity = identity;
    this.host = host;
    this.noise = undefined;
    this.incoming = null;
    this.outgoing = null;
    this.messageCb = undefined;
    this.unsubscribeInner = undefined;
    this.unsubscribeClose = undefined;
    this.closeHandlers = new Set();
    this.closed = false;
    this.sendTail = Promise.resolve();
  }

  async connect() {
    const { cryptoMod, protocolMod } = await loadModules();
    this.incoming = new protocolMod.SecureMessageCodec();
    this.outgoing = new protocolMod.SecureMessageCodec();
    this.protocolMod = protocolMod;
    await this.inner.connect();
    const info = this.inner.connectionInfo();
    if (info.localDeviceId !== this.identity.deviceId || info.remoteDeviceId !== this.host.deviceId) {
      await this.inner.close();
      throw new Error('unexpected relay device');
    }
    const noise = new cryptoMod.NoiseIkSession({
      role: 'initiator',
      localPrivateKey: this.identity.privateKey,
      localPublicKey: this.identity.publicKey,
      remotePublicKey: this.host.identityKey,
      prologue: cryptoMod.createNoisePrologue(info.connectionId, this.host.deviceId, this.identity.deviceId),
    });
    this.noise = noise;
    await this.waitForResponder(noise);
    this.inner.markSecureReady?.();
    this.unsubscribeClose = this.inner.onClose?.((err) => {
      void this.failAndClose(err ?? new Error('Control transport closed.'));
    });
  }

  waitForResponder(noise) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => finish(new Error('secure handshake timed out')), 15000);
      const unsubscribe = this.inner.onHandshake((step, data) => {
        if (settled) return;
        try {
          if (step !== 2) throw new Error('secure handshake order');
          noise.readHandshake(data);
          if (!noise.complete) throw new Error('secure handshake incomplete');
          finish();
        } catch (error) { finish(error); }
      });
      const unsubscribeClose = this.inner.onClose?.((error) => finish(error ?? new Error('secure handshake failed')));
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        unsubscribeClose?.();
        if (error === undefined) resolve(); else reject(error);
      };
      Promise.resolve(this.inner.sendHandshake(1, noise.writeHandshake())).catch((error) => finish(error));
    });
  }

  requireNoise() {
    if (this.noise === undefined || !this.noise.complete || this.closed) throw new Error('secure channel not connected');
    return this.noise;
  }

  async send(data) {
    const run = this.sendTail.then(() => this.sendNow(data));
    this.sendTail = run.catch(() => undefined);
    return run;
  }

  async sendNow(data) {
    const frames = this.outgoing.encode(data);
    for await (const plaintext of frames) {
      const noise = this.requireNoise();
      const ciphertext = noise.encrypt(plaintext);
      await this.inner.send(ciphertext);
    }
  }

  onMessage(cb) {
    this.messageCb = cb;
    this.unsubscribeInner?.();
    const handler = (data) => {
      try {
        const noise = this.noise;
        if (noise === undefined || !noise.complete || this.closed) return;
        const plaintext = noise.decrypt(data);
        const message = this.incoming.decode(plaintext);
        if (message !== undefined && this.messageCb !== undefined) this.messageCb(message);
      } catch (error) {
        void this.failAndClose(error instanceof Error ? error : new Error('secure receive failed'));
      }
    };
    this.unsubscribeInner = this.inner.onMessage(handler);
    return () => {
      if (this.messageCb === cb) this.messageCb = undefined;
      this.unsubscribeInner?.();
      this.unsubscribeInner = undefined;
    };
  }

  onClose(cb) {
    this.closeHandlers.add(cb);
    return () => this.closeHandlers.delete(cb);
  }

  getStats() {
    return this.inner.getStats();
  }

  connectionInfo() {
    return this.inner.connectionInfo();
  }

  async failAndClose(error) {
    const wasClosed = this.closed;
    await this.close();
    if (!wasClosed) for (const cb of this.closeHandlers) cb(error);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribeInner?.();
    this.unsubscribeClose?.();
    this.incoming?.reset();
    this.outgoing?.reset();
    this.noise?.destroy?.();
    this.noise = undefined;
    await this.inner.close().catch(() => undefined);
  }
}
