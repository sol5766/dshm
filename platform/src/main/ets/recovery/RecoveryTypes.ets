/**
 * 原生恢复模式（Host 未启动时的本地修复入口）共享类型。
 *
 * 分层：
 *   · 本文件与 view/RecoveryView.ets 在 platform（UI + 契约）；
 *   · 文件操作实现 hostruntime/recovery/RecoveryController.ets（依赖 CoreStore / PluginRows）；
 *   · 三端 EntryAbility/WebApp 只负责入口开关与挂载，不重复业务逻辑。
 */
export interface RecoveryPluginRow {
  id: string;
  disabled: boolean;
}

export interface RecoveryCheckpointSummary {
  slotId: string;
  label: string;
  available: boolean;
  created: string;
  coreVersion: string;
  reason: string;
  fileCount: number;
}

export interface RecoveryState {
  /** 最近一次致命启动失败的原因（来自 boot-fail / .dshm-boot-failed） */
  failureReason: string;
  /** 失败阶段/时间等补充 */
  failureDetail: string;
  /** .dshm-boot-failed 标记原文（空串=无标记） */
  marker: string;
  currentCore: string;
  previousCore: string;
  installedCores: string[];
  canRollback: boolean;
  userRows: RecoveryPluginRow[];
  /** 最近启用的非内置用户插件行（没有为空串） */
  recentPluginId: string;
  hasUserRows: boolean;
  lastGood: RecoveryCheckpointSummary;
  checkpoints: RecoveryCheckpointSummary[];
  safeMode: boolean;
  recoveryDir: string;
  profileDir: string;
}

export interface RecoveryActionResult {
  ok: boolean;
  message: string;
  backupPath?: string;
  exportPath?: string;
}

export function emptyCheckpointSummary(slotId: string, label: string): RecoveryCheckpointSummary {
  return {
    slotId: slotId,
    label: label,
    available: false,
    created: '',
    coreVersion: '',
    reason: '',
    fileCount: 0,
  };
}

export function emptyRecoveryState(): RecoveryState {
  return {
    failureReason: '',
    failureDetail: '',
    marker: '',
    currentCore: '',
    previousCore: '',
    installedCores: [],
    canRollback: false,
    userRows: [],
    recentPluginId: '',
    hasUserRows: false,
    lastGood: emptyCheckpointSummary('last-good', '上次可用配置'),
    checkpoints: [
      emptyCheckpointSummary('slot-1', '检查点 1'),
      emptyCheckpointSummary('slot-2', '检查点 2'),
      emptyCheckpointSummary('slot-3', '检查点 3'),
    ],
    safeMode: false,
    recoveryDir: '',
    profileDir: '',
  };
}

/** 恢复页与真正执行层之间的契约（WebApp 负责用 hostruntime 的类实现并注入）。 */
export interface RecoveryControllerApi {
  loadState(): RecoveryState;
  rollbackCore(): Promise<RecoveryActionResult>;
  disableRecentPlugin(): Promise<RecoveryActionResult>;
  resetUserRows(): Promise<RecoveryActionResult>;
  restoreLastGood(): Promise<RecoveryActionResult>;
  restoreCheckpoint(slotId: string): Promise<RecoveryActionResult>;
  exportDiagnostics(): Promise<RecoveryActionResult>;
  enterSafeMode(): Promise<RecoveryActionResult>;
  exitSafeMode(): Promise<RecoveryActionResult>;
}
