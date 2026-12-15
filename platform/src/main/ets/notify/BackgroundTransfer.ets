// 只持久化用户选择。最近一次系统事件留在当前进程，不记录会话或错误详情。
const KEY: string = 'dshmPhoneBackgroundTransfer';

export class BackgroundTransfer {
  private static ready: boolean = false;
  private static event: string = '';
  private static at: number = 0;

  static init(): void {
    if (BackgroundTransfer.ready) { return; }
    try {
      PersistentStorage.persistProp<boolean>(KEY, true);
      BackgroundTransfer.ready = AppStorage.has(KEY);
    } catch (e) {
      // 存储不可用时保留旧版按需申请逻辑，隐藏不可用的开关。
    }
  }

  static enabled(): boolean {
    return AppStorage.get<boolean>(KEY) !== false;
  }

  static confirm(enabled: boolean): void {
    if (BackgroundTransfer.ready) { AppStorage.set<boolean>(KEY, enabled); }
  }

  static record(event: string): void {
    BackgroundTransfer.event = event;
    BackgroundTransfer.at = Date.now();
  }

  static snapshot(): string {
    if (!BackgroundTransfer.ready) { return ''; }
    return JSON.stringify({
      enabled: BackgroundTransfer.enabled(),
      event: BackgroundTransfer.event,
      at: BackgroundTransfer.at
    });
  }
}
