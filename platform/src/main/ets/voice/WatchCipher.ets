// Remote shared/dshrc/crypto.ets — AES-GCM frame helpers only.
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
export const AAD_PREFIX: string = 'dshrc|';
export const IV_LEN: number = 12;
export const TAG_LEN: number = 16;
// AES-GCM 的 padding 字段被算法忽略；官方示例统一带 PKCS7 后缀。
const AES_GCM_ALG: string = "AES256|GCM|PKCS7";
const GCM_PARAMS_ALG: string = 'GcmParamsSpec';

const encHelper: util.Base64Helper = new util.Base64Helper();
const textEncoder: util.TextEncoder = new util.TextEncoder();
const textDecoder: util.TextDecoder = new util.TextDecoder();

/** UTF-8 编码。 */
export function utf8Encode(s: string): Uint8Array {
  return textEncoder.encodeInto(s);
}

/** UTF-8 解码。 */
export function utf8Decode(b: Uint8Array): string {
  return textDecoder.decodeToString(b);
}

/** base64url（RFC 4648 §5，无填充）编码。 */
export function base64UrlEncode(b: Uint8Array): string {
  const std: string = encHelper.encodeToStringSync(b, util.Type.BASIC);
  return std.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** base64url 解码（兼容有/无填充）。 */
export function base64UrlDecode(s: string): Uint8Array {
  let std: string = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad: number = std.length % 4;
  if (pad === 2) {
    std += '==';
  } else if (pad === 3) {
    std += '=';
  } else if (pad === 1) {
    // 非法 base64：交给 decodeSync 抛错
  }
  return encHelper.decodeSync(std, util.Type.BASIC);
}

/** 字节数组拼接。 */
export function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out: Uint8Array = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** 随机字节（CSPRNG）。注意 generateRandomSync 返回 DataBlob，取 .data。 */
export function randomBytes(len: number): Uint8Array {
  const rand: cryptoFramework.Random = cryptoFramework.createRandom();
  const blob: cryptoFramework.DataBlob = rand.generateRandomSync(len);
  return blob.data;
}

export function aadOf(role: string, seq: number, sid?: string): Uint8Array {
  let s: string = AAD_PREFIX + role + '|' + seq.toString();
  if (sid !== undefined && sid.length > 0) {
    s = s + '|' + sid;
  }
  return utf8Encode(s);
}

/** 导入 32 字节裸 key 为 AES256 SymKey。 */
async function importAesKey(key: Uint8Array): Promise<cryptoFramework.SymKey> {
  const gen: cryptoFramework.SymKeyGenerator = cryptoFramework.createSymKeyGenerator('AES256');
  return await gen.convertKey({ data: key });
}

/**
 * AES-256-GCM 加密，返回 ct||tag（tag 恒为末 16 字节）。
 * 官方示例模式：initSync(ENCRYPT) → updateSync(pt) 得密文，doFinalSync(null) 得 authTag。
 */
async function gcmEncrypt(key: Uint8Array, ivBuf: Uint8Array, aad: Uint8Array,
  ptBuf: Uint8Array): Promise<Uint8Array> {
  const symKey: cryptoFramework.SymKey = await importAesKey(key);
  const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher(AES_GCM_ALG);
  const params: cryptoFramework.GcmParamsSpec = {
    iv: { data: ivBuf },
    aad: { data: aad },
    authTag: { data: new Uint8Array(TAG_LEN) },
    algName: GCM_PARAMS_ALG
  };
  cipher.initSync(cryptoFramework.CryptoMode.ENCRYPT_MODE, symKey, params);
  // 真机语义（SDK d.ts doFinalSync 文档）：GCM 单次加密中 updateSync 与 doFinalSync
  // 的输出「拼接后」才是 ct||tag（authTag 恒为末 16 字节）；且真机上 updateSync 对
  // 小数据可能返回 null（输出被缓冲推迟到 doFinal）——两处都必须判空再拼接。
  const mid: cryptoFramework.DataBlob | null = cipher.updateSync({ data: ptBuf });
  const fin: cryptoFramework.DataBlob | null = cipher.doFinalSync(null);
  const out: Uint8Array = concatBytes(mid === null ? new Uint8Array(0) : mid.data,
    fin === null ? new Uint8Array(0) : fin.data);
  if (out.length < TAG_LEN) {
    throw new Error('gcm encrypt: output shorter than authTag');
  }
  return out;
}

/**
 * AES-256-GCM 解密，入参 ct||tag（tag 为末 16 字节），返回明文。
 * 认证失败在 doFinalSync 抛 BusinessError 17630001（调用方丢弃该帧）。
 */
async function gcmDecrypt(key: Uint8Array, ivBuf: Uint8Array, aad: Uint8Array,
  ctAndTag: Uint8Array): Promise<Uint8Array> {
  if (ctAndTag.length < TAG_LEN) {
    throw new Error('gcm decrypt: ciphertext too short');
  }
  const ct: Uint8Array = ctAndTag.slice(0, ctAndTag.length - TAG_LEN);
  const tag: Uint8Array = ctAndTag.slice(ctAndTag.length - TAG_LEN);
  const symKey: cryptoFramework.SymKey = await importAesKey(key);
  const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher(AES_GCM_ALG);
  const params: cryptoFramework.GcmParamsSpec = {
    iv: { data: ivBuf },
    aad: { data: aad },
    authTag: { data: tag },
    algName: GCM_PARAMS_ALG
  };
  cipher.initSync(cryptoFramework.CryptoMode.DECRYPT_MODE, symKey, params);
  // 同 gcmEncrypt：update/doFinal 输出拼接才是明文；真机任一侧都可能返回 null。
  // 认证失败在 doFinalSync 抛 BusinessError 17630001（调用方丢弃该帧）。
  const mid: cryptoFramework.DataBlob | null = cipher.updateSync({ data: ct });
  const fin: cryptoFramework.DataBlob | null = cipher.doFinalSync(null);
  return concatBytes(mid === null ? new Uint8Array(0) : mid.data,
    fin === null ? new Uint8Array(0) : fin.data);
}

/**
 * 加密明文为 frame.data（契约 §7 v1.0.1）：base64url( iv(12) || ct || tag(16) )。
 * AAD = UTF8("dshrc|" + role + "|" + seq)（加固模式再追加 "|" + sid）。
 * iv 缺省时用 CSPRNG 随机 12 字节；KAT 传固定 iv。
 * sid 缺省（兼容模式）→ 旧 AAD 格式。
 */
export async function seal(key: Uint8Array, role: string, seq: number, plaintext: string,
  iv?: Uint8Array, sid?: string): Promise<string> {
  const ivBuf: Uint8Array = iv !== undefined ? iv : randomBytes(IV_LEN);
  const aad: Uint8Array = aadOf(role, seq, sid);
  const ctTag: Uint8Array = await gcmEncrypt(key, ivBuf, aad, utf8Encode(plaintext));
  return base64UrlEncode(concatBytes(ivBuf, ctTag));
}

/**
 * 解密 frame.data（iv||ct||tag 布局）。role 为发送方 role（对 client 收帧而言是 "host"），
 * seq 为该消息的 frame.seq。认证失败抛错（调用方丢弃该帧）。
 * sid 缺省（兼容模式）→ 旧 AAD 格式；加固模式传**发送方**的 sid。
 */
export async function open(key: Uint8Array, role: string, seq: number, data: string,
  sid?: string): Promise<string> {
  const raw: Uint8Array = base64UrlDecode(data);
  if (raw.length < IV_LEN + TAG_LEN) {
    throw new Error('open: ciphertext too short');
  }
  const ivBuf: Uint8Array = raw.slice(0, IV_LEN);
  const ctTag: Uint8Array = raw.slice(IV_LEN);
  const aad: Uint8Array = aadOf(role, seq, sid);
  const pt: Uint8Array = await gcmDecrypt(key, ivBuf, aad, ctTag);
  return utf8Decode(pt);
}
