/**
 * DeepSeek 账号投影：把 Host 的 account/getState、account/getProfile、account/getBalance
 * 结果收敛为原生界面可直接消费的只读快照（字段口径对齐官方 WebUI 账号页）。
 */
import { getArray, getNumber, getRecord, getString } from 'connection';

export interface AccountWallet {
  currency: string;
  balance: string;
}

export interface AccountOverview {
  signedIn: boolean;
  name: string;
  contact: string;
  avatarUrl: string;
  usageUrl: string;
  topUpUrl: string;
  accountInfoUrl: string;
  rechargeWallets: AccountWallet[];
  bonusWallets: AccountWallet[];
  profileLoaded: boolean;
  balanceLoaded: boolean;
  profileFailed: boolean;
  balanceFailed: boolean;
  /** 浏览器登录尝试（来自 account/getState 的 attempt，只含公开字段）。 */
  loginAttemptId: string;
  loginPhase: string;
  loginAuthorizeUrl: string;
  loginExpiresAt: number;
}

export const ACCOUNT_SIGNED_IN_LABEL: string = '已登录 DeepSeek';

export function emptyAccountOverview(): AccountOverview {
  return {
    signedIn: false,
    name: '',
    contact: '',
    avatarUrl: '',
    usageUrl: '',
    topUpUrl: '',
    accountInfoUrl: '',
    rechargeWallets: [],
    bonusWallets: [],
    profileLoaded: false,
    balanceLoaded: false,
    profileFailed: false,
    balanceFailed: false,
    loginAttemptId: '',
    loginPhase: '',
    loginAuthorizeUrl: '',
    loginExpiresAt: 0
  };
}

function originRoot(url: string): string {
  const scheme: number = url.indexOf('://');
  if (scheme < 0) {
    return url;
  }
  const slash: number = url.indexOf('/', scheme + 3);
  return slash < 0 ? `${url}/` : url.substring(0, slash + 1);
}

function readWallets(raw: Object[] | undefined, positiveOnly: boolean): AccountWallet[] {
  const out: AccountWallet[] = [];
  if (raw === undefined) {
    return out;
  }
  for (let i = 0; i < raw.length; i++) {
    const item: Object = raw[i];
    const currency: string = getString(item, 'currency') ?? '';
    const balance: string = getString(item, 'balance') ?? '';
    if (currency.length === 0 || balance.length === 0) {
      continue;
    }
    if (positiveOnly) {
      const value: number = Number(balance);
      if (!Number.isFinite(value) || value <= 0) {
        continue;
      }
    }
    const wallet: AccountWallet = { currency: currency, balance: balance };
    out.push(wallet);
  }
  return out;
}

export function projectAccountOverview(stateValue: Object | undefined,
  profileValue: Object | undefined, balanceValue: Object | undefined): AccountOverview {
  const out: AccountOverview = emptyAccountOverview();
  out.signedIn = getString(stateValue, 'status') === 'credential-stored';
  const links: Object | undefined = getRecord(stateValue, 'links');
  if (links !== undefined) {
    out.usageUrl = getString(links, 'usageUrl') ?? '';
    out.topUpUrl = getString(links, 'topUpUrl') ?? '';
    if (out.usageUrl.length > 0) {
      out.accountInfoUrl = originRoot(out.usageUrl);
    }
  }
  const attempt: Object | undefined = getRecord(stateValue, 'attempt');
  if (attempt !== undefined) {
    out.loginAttemptId = getString(attempt, 'id') ?? '';
    out.loginPhase = getString(attempt, 'phase') ?? '';
    out.loginAuthorizeUrl = getString(attempt, 'authorizeUrl') ?? '';
    out.loginExpiresAt = getNumber(attempt, 'expiresAt') ?? 0;
  }
  if (!out.signedIn) {
    return out;
  }

  if (profileValue !== undefined && getString(profileValue, 'status') === 'ready') {
    const profile: Object | undefined = getRecord(profileValue, 'value');
    if (profile !== undefined) {
      out.name = getString(profile, 'name') ?? '';
      out.contact = getString(profile, 'contact') ?? '';
      out.avatarUrl = getString(profile, 'avatarUrl') ?? '';
      out.profileLoaded = true;
    } else {
      out.profileFailed = true;
    }
  } else {
    out.profileFailed = true;
  }

  if (balanceValue !== undefined && getString(balanceValue, 'status') === 'ready') {
    out.rechargeWallets = readWallets(getArray(balanceValue, 'value'), false);
    out.bonusWallets = readWallets(getArray(balanceValue, 'bonusWallets'), true);
    out.balanceLoaded = true;
  } else {
    out.balanceFailed = true;
  }
  return out;
}

function addCommas(integer: string): string {
  let out: string = '';
  let count: number = 0;
  for (let i = integer.length - 1; i >= 0; i--) {
    out = integer.charAt(i) + out;
    count++;
    if (count % 3 === 0 && i > 0) {
      out = ',' + out;
    }
  }
  return out;
}

/** 与官方 WebUI formatBalance 同口径：两位小数向下取整、千分位、不足一分显示 <¥0.01。 */
export function formatAccountBalance(amount: string, currency: string): string {
  const symbol: string = currency === 'CNY' ? '¥' : '$';
  const value: number = Number(amount);
  if (!Number.isFinite(value)) {
    return `${symbol}0.00`;
  }
  if (value === 0) {
    return `${symbol}0.00`;
  }
  if (value < 0) {
    const abs: number = -value;
    if (abs < 0.01) {
      return `-${symbol}0.01`;
    }
    const cents: number = Math.floor(abs * 100 + 1e-9);
    const whole: string = Math.floor(cents / 100).toString();
    const fraction: number = cents % 100;
    const fracText: string = fraction < 10 ? `0${fraction}` : `${fraction}`;
    return `-${symbol}${addCommas(whole)}.${fracText}`;
  }
  if (value < 0.01) {
    return `<${symbol}0.01`;
  }
  const cents: number = Math.floor(value * 100 + 1e-9);
  const whole: string = Math.floor(cents / 100).toString();
  const fraction: number = cents % 100;
  const fracText: string = fraction < 10 ? `0${fraction}` : `${fraction}`;
  return `${symbol}${addCommas(whole)}.${fracText}`;
}