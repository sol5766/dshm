import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { preferences } from '@kit.ArkData';
import { getArray, getNumber, getString, parseJson } from 'connection';
import { desktopNormalizeDraftCommand, EMPTY_DESKTOP_DRAFT, sameDesktopDraft } from './DesktopDraftReferences';
import type { DesktopComposerDraft, DesktopDraftReference } from './DesktopDraftReferences';

const PREFERENCES: string = 'dshm_desktop_composer_drafts';
/**
 * 键入路径的去抖窗口（ms，qP2-1）。
 *
 * 原先 `write` 每敲一个字符就 `JSON.stringify + putSync`（同步序列化在 UI 线程上）
 * 加一次 `flush()` 请求（`flush` 是把整个 `dshm_desktop_composer_drafts` 落盘），
 * 8 字符/秒就是 8 次 putSync + 最多 8 次落盘请求。改成 400ms 尾随去抖后，
 * 键入期写盘 ≤2.5 次/秒，且松手 400ms 内必落盘；仍在 `flush()` 调用点
 * （onPageHide / aboutToDisappear / 失焦）同步排空，所以"停手即落盘"的保证不变。
 */
const DRAFT_WRITE_DEBOUNCE_MS: number = 400;
const FENCE_PREFIX: string = 'draftFence:';
const SHA256_HEX: RegExp = new RegExp('^[0-9a-f]{64}$');
const REFERENCE_KINDS: Set<string> = new Set<string>(['file', 'directory', 'session', 'skill', 'quote', 'command']);

/**
 * In-process authority for the durable fence. A second DesktopComposerDraftStore
 * instance must observe the same generation, and a failed/invalid preferences
 * write must never let this process fall back to pre-boundary text. The shared
 * record is mutated only at a confirmed boundary and wins over disk on read.
 */
const PROCESS_FENCES: Map<string, StoredDraftFence> = new Map<string, StoredDraftFence>();

interface StoredDesktopComposerDraft {
  version: number;
  text: string;
  references: DesktopDraftReference[];
}

/**
 * Durable boundary record for one canonical Host.
 *
 * `generation` is the draft namespace: 0 is the pre-change legacy key/data and
 * is still read exactly as before until a boundary is actually observed. A
 * confirmed boundary increments it without touching old keys - those bytes are
 * never deleted or overwritten, they simply become unreachable through the
 * generation-scoped key. `profile` is a one-way fingerprint of the last known
 * nonempty account id (empty means unknown), so no raw account id is persisted.
 * `account` marks that a signed-in account was seen for this generation, which
 * is what turns a later sign-out into a confirmed boundary rather than a guess.
 */
interface StoredDraftFence {
  generation: number;
  profile: string;
  account: number;
  pendingWrite?: boolean;
}

function emptyDraftFence(): StoredDraftFence {
  return { generation: 0, profile: '', account: 0 };
}

/**
 * No raw account id is stored or logged; only this SHA-256 fingerprint lives in
 * preferences. Empty means unknown (or a hashing failure), never a raw id.
 */
function fingerprintProfile(profileId: string): string {
  if (!profileId) { return ''; }
  try {
    const bytes: Uint8Array = new util.TextEncoder().encodeInto(profileId);
    const input: cryptoFramework.DataBlob = { data: bytes };
    const md: cryptoFramework.Md = cryptoFramework.createMd('SHA256');
    md.updateSync(input);
    const value: Uint8Array = md.digestSync().data;
    if (value.length !== 32) { return ''; }
    let hex: string = '';
    for (let i: number = 0; i < value.length; i++) {
      hex += value[i].toString(16).padStart(2, '0');
    }
    return hex;
  } catch (_) {
    return '';
  }
}

export function readDesktopComposerDraft(raw: string): DesktopComposerDraft {
  if (!raw) { return EMPTY_DESKTOP_DRAFT; }
  const encoded = parseJson(raw);
  const text = getString(encoded, 'text');
  if (getNumber(encoded, 'version') !== 1 || text === undefined || !text) { return EMPTY_DESKTOP_DRAFT; }
  const references: DesktopDraftReference[] = [];
  let lastEnd = 0;
  for (const value of getArray(encoded, 'references') ?? []) {
    const start = getNumber(value, 'start');
    const end = getNumber(value, 'end');
    const kind = getString(value, 'kind');
    const label = getString(value, 'label');
    if (start === undefined || end === undefined || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < lastEnd || end <= start || end > text.length || kind === undefined || !REFERENCE_KINDS.has(kind) ||
      label === undefined) { continue; }
    references.push({ start: start, end: end, label: label, kind: kind });
    lastEnd = end;
  }
  return desktopNormalizeDraftCommand({ text: text, references: references });
}

/** Native text drafts are local to the application and isolated by the canonical Host origin. */
export class DesktopComposerDraftStore {
  private readonly context?: common.Context;
  private readonly cache = new Map<string, DesktopComposerDraft>();
  private prefs?: preferences.Preferences;
  private pendingFlush: boolean = false;
  private flushing: boolean = false;
  /** 去抖窗口内待落盘的草稿（key → 该键的最新值）；读回一律走 `cache`，与是否已落盘无关。 */
  private pendingDrafts: Map<string, DesktopComposerDraft> = new Map<string, DesktopComposerDraft>();
  /** 去抖计时器句柄（-1 = 没有挂着的窗口）。 */
  private pendingTimer: number = -1;

  constructor(context?: common.Context) { this.context = context; }

  private storage(): preferences.Preferences | undefined {
    if (this.prefs === undefined && this.context !== undefined) {
      try { this.prefs = preferences.getPreferencesSync(this.context, { name: PREFERENCES }); } catch (_) {}
    }
    return this.prefs;
  }

  /**
   * The first touch of a Host costs one extra synchronous metadata lookup; the
   * record is then shared process-wide. Generation 0 still uses the original
   * draft key and original stored bytes, so the pre-change cold read/write path
   * (and its data) is byte-for-byte unchanged until a boundary is confirmed.
   */
  private fence(host: string): StoredDraftFence {
    const processKey = JSON.stringify([this.context?.filesDir ?? '', host]);
    const shared = PROCESS_FENCES.get(processKey);
    if (shared !== undefined) { return shared; }
    const record = emptyDraftFence();
    try {
      const raw = this.storage()?.getSync(FENCE_PREFIX + host, '');
      if (typeof raw === 'string' && raw) {
        const encoded = parseJson(raw);
        const generation = getNumber(encoded, 'generation');
        if (generation !== undefined && Number.isSafeInteger(generation) && generation >= 0) {
          record.generation = generation;
        } else {
          // A fence is present but unreadable. Use a fresh namespace rather than
          // re-exposing a legacy draft whose owner can no longer be established.
          record.generation = Date.now();
          record.pendingWrite = true;
        }
        const profile = getString(encoded, 'profile');
        if (profile !== undefined && SHA256_HEX.test(profile)) { record.profile = profile; }
        record.account = getNumber(encoded, 'account') === 1 ? 1 : 0;
      }
    } catch (_) {
      record.generation = Date.now();
      record.pendingWrite = true;
    }
    // Publish before any persistence attempt: a failed write still leaves this
    // process on the bumped generation instead of falling back to old text.
    PROCESS_FENCES.set(processKey, record);
    return record;
  }

  /**
   * Report the account state observed for this Host. Returns true only when a
   * boundary is confirmed: a signed-out account that was known here, or a
   * distinct nonempty profile fingerprint on the same Host. A missing/empty
   * profileId is unknown and never switches the draft namespace.
   *
   * Behavioral replay:
   * - cold signed-out start: account=0, no boundary -> legacy drafts still read;
   * - signed in, profile loads: account=1, profile fingerprint latched, no boundary;
   * - same profile again: identical fingerprint, no boundary -> drafts survive restart;
   * - profile missing for a poll: fingerprint '' -> unknown, no boundary;
   * - account signs out: account 1 -> 0, generation++ -> legacy drafts hidden;
   * - new profile on same Host: fingerprint differs, generation++ -> hidden;
   * - process restart: record is reloaded from preferences, still hidden.
   */
  noteAccount(host: string, profileId: string, signedIn: boolean): boolean {
    if (!host) { return false; }
    const record = this.fence(host);
    const fingerprint = fingerprintProfile(profileId);
    let changed = false;
    let boundary = false;
    if (profileId && !fingerprint && record.profile) {
      // Hashing failed for a nonempty id: fail closed, never reuse pre-boundary text.
      boundary = true;
      record.generation = record.generation + 1;
      record.profile = '';
      changed = true;
    }
    if (signedIn) {
      if (fingerprint) {
        if (record.profile && record.profile !== fingerprint) {
          boundary = true;
          record.generation = record.generation + 1;
          changed = true;
        }
        if (record.profile !== fingerprint) { record.profile = fingerprint; changed = true; }
      }
      if (record.account !== 1) { record.account = 1; changed = true; }
    } else if (record.account === 1) {
      boundary = true;
      record.generation = record.generation + 1;
      record.account = 0;
      changed = true;
    }
    if (boundary) {
      // Old entries stay on disk; only this process's view of them is dropped.
      this.cache.clear();
    }
    if (changed) { record.pendingWrite = true; }
    if (record.pendingWrite) {
      const local = this.storage();
      if (local !== undefined) {
        try {
          const saved: StoredDraftFence = {
            generation: record.generation, profile: record.profile, account: record.account
          };
          local.putSync(FENCE_PREFIX + host, JSON.stringify(saved));
          record.pendingWrite = false;
          this.pendingFlush = true;
          this.flush();
        } catch (_) {}
      }
    } else {
      this.flush();
    }
    return boundary;
  }

  /** Generation-scoped key. Generation 0 is the untouched pre-change key. */
  generation(host: string): number {
    return host ? this.fence(host).generation : 0;
  }

  private draftKey(host: string, session: string): string {
    const generation = this.generation(host);
    if (generation === 0) { return JSON.stringify([host, session]); }
    return JSON.stringify([host, session, generation]);
  }

  read(host: string, session: string): DesktopComposerDraft {
    if (!host || !session) { return EMPTY_DESKTOP_DRAFT; }
    const key = this.draftKey(host, session);
    const cached = this.cache.get(key);
    if (cached !== undefined) { return cached; }
    let draft = EMPTY_DESKTOP_DRAFT;
    try {
      const raw = this.storage()?.getSync(key, '');
      if (typeof raw === 'string') { draft = readDesktopComposerDraft(raw); }
    } catch (_) {}
    this.cache.set(key, draft);
    return draft;
  }

  /**
   * 记账式写入：内存态（`cache`）当场更新，磁盘写在 400ms 尾随去抖后统一落（qP2-1）。
   *
   * 读回一致性由 `cache` 保证 —— `read()` 先看 `cache`，所以窗口内"刚写进去还没落盘"
   * 的草稿读回来与写入值完全一致；进程在去抖窗口内被杀，最坏是丢最后 ≤400ms 的键入，
   * 而 `onPageHide` / `aboutToDisappear` / 失焦都会调 `flush()` 同步排空，正常路径不丢。
   * 内容与上次相同时不再排队（原先不必要地又 `flush` 一次）。
   */
  write(host: string, session: string, draft: DesktopComposerDraft): void {
    if (!host || !session) { return; }
    const key = this.draftKey(host, session);
    const previous = this.cache.get(key);
    this.cache.set(key, draft);
    if (previous !== undefined && sameDesktopDraft(previous, draft)) { return; }
    this.pendingDrafts.set(key, draft);
    this.scheduleDraftWrite();
  }

  /** 尾随去抖：每次写入都重置窗口，松手 400ms 后一次落盘（qP2-1）。 */
  private scheduleDraftWrite(): void {
    if (this.pendingTimer >= 0) {
      clearTimeout(this.pendingTimer);
    }
    this.pendingTimer = setTimeout((): void => {
      this.pendingTimer = -1;
      this.flush();
    }, DRAFT_WRITE_DEBOUNCE_MS);
  }

  /**
   * 同步排空去抖窗口（qP2-1）。
   *
   * 返回"是否真的写了盘"。`flush()` 调它之前先把待写同步落掉，所以
   * `onPageHide`/`aboutToDisappear` 调用 `flush()` 的语义仍是"此刻就落盘"。
   * 单键失败（putSync 抛）时把该键放回待写集并重排窗口，绝不丢内存态。
   */
  private drainPendingDrafts(): boolean {
    const entries: Map<string, DesktopComposerDraft> = this.pendingDrafts;
    if (entries.size === 0) { return false; }
    const local = this.storage();
    if (local === undefined) { return false; }
    this.pendingDrafts = new Map<string, DesktopComposerDraft>();
    let wrote: boolean = false;
    entries.forEach((draft: DesktopComposerDraft, key: string): void => {
      try {
        if (draft.text) {
          // Recalled prompt position and attachment handles only belong to the live editor.
          const saved: StoredDesktopComposerDraft = { version: 1, text: draft.text, references: draft.references };
          local.putSync(key, JSON.stringify(saved));
        } else {
          local.deleteSync(key);
        }
        wrote = true;
      } catch (_) {
        this.pendingDrafts.set(key, draft);
        this.scheduleDraftWrite();
      }
    });
    return wrote;
  }

  async flush(): Promise<void> {
    // 先把去抖窗口关掉并同步落掉待写，再走 preferences 的异步落盘。
    // 顺序很重要：先清计时器再排空 —— 排空里的单键失败会重排一个新窗口，不能被这里再清掉。
    if (this.pendingTimer >= 0) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = -1;
    }
    if (this.drainPendingDrafts()) { this.pendingFlush = true; }
    const local = this.prefs;
    if (local === undefined || this.flushing || !this.pendingFlush) { return; }
    this.flushing = true;
    this.pendingFlush = false;
    let succeeded = false;
    try {
      await local.flush();
      succeeded = true;
    } catch (_) {
      this.pendingFlush = true;
    } finally {
      this.flushing = false;
      if (succeeded && this.pendingFlush) { this.flush(); }
    }
  }
}
