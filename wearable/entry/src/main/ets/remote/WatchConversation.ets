import { WatchArcRow } from './WatchMarkdown';

export interface DshrcEffortOption {
  id: string;
  name: string;
}
export interface DshrcModelOption {
  id: string;
  name: string;
  provider: string;
  model: string;
  efforts?: DshrcEffortOption[];
  defaultEffort?: string;
  unavailable?: boolean;
}

@ObservedV2
export class WatchConversation {
  @Trace title: string = '';
  @Trace activeModel: string = '';
  @Trace activeEffort: string = '';
  @Trace activeProvider: string = '';
  @Trace modelChoices: DshrcModelOption[] = [];
  @Trace pendingModel?: DshrcModelOption;
  @Trace selectingModel: boolean = false;
  reload: () => void = () => {};
  back: () => void = () => {};
  select: (model: DshrcModelOption, effort: string) => void = () => {};

  isActive(model: DshrcModelOption): boolean {
    return model.model === this.activeModel && model.provider === this.activeProvider;
  }
  currentModel(): DshrcModelOption | undefined {
    return this.modelChoices.find(m => this.isActive(m));
  }
  currentEffort(): string {
    const model = this.currentModel();
    return this.activeEffort || model?.defaultEffort || '';
  }
  effortLabel(): string {
    const model = this.currentModel();
    if (model?.unavailable) return '读取失败';
    const id = this.currentEffort();
    return model?.efforts?.find(e => e.id === id)?.name || id || '默认';
  }
  chosen(id: string): boolean {
    const model = this.pendingModel;
    return !!model && (this.isActive(model) ? this.currentEffort() : model.defaultEffort) === id;
  }
  openEfforts(): void {
    const model = this.currentModel();
    if (model?.efforts?.length) this.pendingModel = model;
  }
  modelLabel(): string {
    return this.modelChoices.find(m => this.isActive(m))?.name || this.activeModel || 'DSHM';
  }
  switchModel(model: DshrcModelOption, effort: string = ''): void {
    if (this.selectingModel || this.sending || model.unavailable) return;
    if (!effort && model.efforts?.length) {
      this.pendingModel = model;
      return;
    }
    this.select(model, effort);
  }

  @Trace visible: boolean = true;
  @Trace composerEditing: boolean = false;
  @Trace composerOpen: boolean = false;
  @Trace recording: boolean = false;
  @Trace starting: boolean = false;
  @Trace recordSeconds: number = 0;
  @Trace hasAsr: boolean = false;
  @Trace transcribing: boolean = false;
  @Trace sending: boolean = false;
  @Trace chatRunning: boolean = false;
  @Trace voiceSlideAction: string = 'none';
  @Trace draftText: string = '';
  @Trace feedRows: WatchArcRow[] = [];
  sendText: (text: string) => void = () => {};
  stopCurrentChat: () => void = () => {};
  beginVoiceRecord: () => void = () => {};
  finishVoiceRecord: (action: string) => void = () => {};
  closeComposer(): void {
    this.composerOpen = false;
    this.composerEditing = false;
  }
}
