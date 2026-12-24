import { abilityAccessCtrl, common, PermissionRequestResult, Permissions } from '@kit.AbilityKit';
import { audio } from '@kit.AudioKit';
import { accessibility } from '@kit.AccessibilityKit';
import { DesktopVoiceCapture, DesktopVoiceMicrophoneUnavailable, describeDesktopVoiceMicrophone,
  resolveDesktopVoiceMicrophone } from '../speech/DesktopVoiceCapture';
import type { DesktopVoiceMicrophone } from '../speech/DesktopVoiceCapture';
import { controlMaterial } from 'platform';
import { DesktopSettingsChoiceItem, desktopMenuOptions, desktopSettingsChoiceMenu } from './DesktopMenuOptions';
import { readDesktopVoiceMicrophone, saveDesktopVoiceMicrophone } from './DesktopVoiceSettingsPreferences';
import { Fs, Radius } from 'appstate';
import { desktopFocusBox } from './DesktopFocus';

const MICROPHONE_PERMISSION: Permissions = 'ohos.permission.MICROPHONE';
const SEGMENTS: number[] = [0, 1, 2, 3, 4, 5, 6, 7];
const MIC_USAGE: audio.DeviceUsage = audio.DeviceUsage.MEDIA_INPUT_DEVICES;

@Component
export struct DesktopVoiceSettingsMicrophone {
  @StorageProp('dshDesktopVoiceForeground') @Watch('foregroundChanged') private foreground: boolean = true;
  @State private devices: DesktopVoiceMicrophone[] = [];
  @State private selected?: DesktopVoiceMicrophone = undefined;
  @State @Watch('matchedChanged') private matchedId: number = -1;
  @State private defaultName: string = '';
  @State private live: boolean = false;
  @State private level: number = 0;
  @State @Watch('problemChanged') private problem: ResourceStr = '';
  @State private saving: boolean = false;
  private context?: common.UIAbilityContext;
  private lastProblem: string = '';
  private unavailableAnnounced: boolean = false;
  private routing?: audio.AudioSessionManager;
  private visible: boolean = true;
  private mounted: boolean = false;
  private capture?: DesktopVoiceCapture;
  private releasing: Promise<void> = Promise.resolve();
  private generation: number = 0;
  private permission?: Promise<boolean>;
  private readonly deviceChanged = (_: audio.DeviceChangeAction): void => {
    const before = this.matchedId;
    this.readDevices();
    if (this.selected !== undefined && before !== this.matchedId) { this.preview(); }
  };

  aboutToAppear(): void {
    this.mounted = true;
    this.context = this.getUIContext().getSharedLocalStorage()?.get<common.UIAbilityContext>('dshDesktopPreviewContext');
    if (this.context !== undefined) { this.selected = readDesktopVoiceMicrophone(this.context); }
    try {
      this.routing = audio.getAudioManager().getSessionManager();
      this.routing.on('availableDeviceChange', MIC_USAGE, this.deviceChanged);
    } catch (_) {}
    this.readDevices();
    this.preview();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.releasePreview();
    this.lastProblem = '';
    this.unavailableAnnounced = false;
    try { this.routing?.off('availableDeviceChange', this.deviceChanged); } catch (_) {}
  }

  /** 麦克风预览/保存错误单次动态播报（SDK 无 live region，用官方 announce 事件）。 */
  private announce(value: ResourceStr): void {
    if (value === '') { return; }
    const context = this.getUIContext().getHostContext();
    if (context === undefined) { return; }
    try {
      const event = new accessibility.EventInfo('announceForAccessibilityNotInterrupt',
        context.applicationInfo.name, 'common');
      if (typeof value === 'string') { event.textAnnouncedForAccessibility = value; }
      else { event.textResourceAnnouncedForAccessibility = value; }
      accessibility.sendAccessibilityEvent(event).catch((): void => {});
    } catch (_) {}
  }

  private problemChanged(): void {
    if (this.problem === '') { this.lastProblem = ''; return; }
    const key = typeof this.problem === 'string' ? 's:' + this.problem : 'r:' + String(this.problem.id);
    if (key === this.lastProblem) { return; }
    this.lastProblem = key;
    this.announce(this.problem);
  }

  private matchedChanged(): void {
    if (!this.unavailable()) { this.unavailableAnnounced = false; return; }
    if (this.unavailableAnnounced) { return; }
    this.unavailableAnnounced = true;
    this.announce($r('app.string.desktop_voice_device_lost'));
  }

  private readDevices(): void {
    if (!this.mounted) { return; }
    try {
      const devices = this.routing?.getAvailableDevices(MIC_USAGE) ?? [];
      this.devices = devices.map((device: audio.AudioDeviceDescriptor): DesktopVoiceMicrophone =>
        describeDesktopVoiceMicrophone(device));
      const matched = this.selected === undefined ? undefined : resolveDesktopVoiceMicrophone(devices, this.selected);
      this.matchedId = matched?.id ?? -1;
      if (this.selected === undefined) {
        const details: audio.AudioCapturerInfo = { source: audio.SourceType.SOURCE_TYPE_MIC, capturerFlags: 0 };
        const current = audio.getAudioManager().getRoutingManager().getPreferredInputDeviceForCapturerInfoSync(details);
        this.defaultName = current[0]?.displayName || current[0]?.name || '';
      }
    } catch (_) {}
  }

  private foregroundChanged(): void {
    if (this.foreground) { this.preview(); }
    else { this.releasePreview(); }
  }

  private releasePreview(): number {
    const generation = ++this.generation;
    if (this.capture !== undefined) {
      this.releasing = this.capture.cancel();
      this.capture = undefined;
    }
    this.live = false;
    this.level = 0;
    return generation;
  }

  private requestPermission(context: common.UIAbilityContext): Promise<boolean> {
    if (this.permission !== undefined) { return this.permission; }
    this.permission = abilityAccessCtrl.createAtManager().requestPermissionsFromUser(context, [MICROPHONE_PERMISSION])
      .then((result: PermissionRequestResult): boolean => result.authResults[0] === 0)
      .catch((): boolean => false)
      .finally((): void => { this.permission = undefined; });
    return this.permission;
  }

  private async preview(): Promise<void> {
    const generation = this.releasePreview();
    const context = this.context;
    this.problem = '';
    if (!this.mounted || !this.foreground || !this.visible || context === undefined || this.unavailable()) { return; }
    try {
      await this.releasing;
      if (generation !== this.generation) { return; }
      const allowed = await this.requestPermission(context);
      if (generation !== this.generation) { return; }
      if (!allowed) { this.problem = $r('app.string.desktop_voice_permission'); return; }
      this.readDevices();
      if (this.unavailable()) { return; }
      const capture = new DesktopVoiceCapture((microphoneLost?: boolean): void => {
        if (generation === this.generation) {
          this.releasePreview();
          this.problem = microphoneLost ? $r('app.string.desktop_voice_device_lost') :
            $r('app.string.desktop_voice_preview_failed');
        }
      });
      this.capture = capture;
      const started = await capture.start(0, (level: number): void => {
        if (generation === this.generation) {
          const decibels = 20 * Math.log10(Math.max(0.00001, level));
          this.level = Math.ceil(Math.max(0, Math.min(1, (decibels + 60) / 60)) * SEGMENTS.length);
        }
      }, this.selected);
      if (generation !== this.generation) { return; }
      if (!started) {
        this.releasePreview();
        this.problem = $r('app.string.desktop_voice_busy');
        return;
      }
      this.live = true;
    } catch (error) {
      if (generation === this.generation) {
        this.releasePreview();
        this.problem = error instanceof DesktopVoiceMicrophoneUnavailable ?
          $r('app.string.desktop_voice_device_lost') : $r('app.string.desktop_voice_preview_failed');
      }
    }
  }

  private async select(device?: DesktopVoiceMicrophone): Promise<void> {
    const context = this.context;
    if (context === undefined || this.saving) { return; }
    this.saving = true;
    const saved = await saveDesktopVoiceMicrophone(context, device);
    if (!this.mounted) { return; }
    this.saving = false;
    if (!saved) { this.problem = $r('app.string.desktop_voice_device_save_failed'); return; }
    this.selected = device;
    this.readDevices();
    this.preview();
  }

  private unavailable(): boolean { return this.selected !== undefined && this.matchedId < 0; }

  private deviceLabel(device?: DesktopVoiceMicrophone): ResourceStr {
    if (device === undefined) {
      return this.defaultName ? $r('app.string.desktop_voice_system_microphone_named', this.defaultName) :
        $r('app.string.desktop_voice_system_microphone');
    }
    const index = this.devices.findIndex((item: DesktopVoiceMicrophone): boolean => item.id === device.id);
    return device.name || (index < 0 ? $r('app.string.desktop_voice_unnamed_microphone') :
      $r('app.string.desktop_voice_numbered_microphone', index + 1));
  }

  private microphoneChoices(): DesktopSettingsChoiceItem[] {
    const choices: DesktopSettingsChoiceItem[] = [{
      key: 'desktopVoiceMic-system', label: this.deviceLabel(),
      selected: this.selected === undefined,
      action: (): void => { this.select(); }
    }];
    for (const device of this.devices) {
      choices.push({ key: 'desktopVoiceMic-' + device.id, label: this.deviceLabel(device),
        selected: device.id === this.matchedId,
        action: (): void => { this.select(device); } });
    }
    return choices;
  }

  build() {
    Column({ space: 5 }) {
      Row({ space: 12 }) {
        Text($r('app.string.desktop_voice_input_device')).fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.font_primary')).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.NORMAL }) {
          Row({ space: 8 }) {
            Text(this.deviceLabel(this.selected)).fontSize(Fs.SECONDARY).maxLines(1)
              .fontColor($r('sys.color.font_primary')).textOverflow({ overflow: TextOverflow.Ellipsis })
            if (this.live) {
              Row({ space: 2 }) {
                ForEach(SEGMENTS, (segment: number): void => {
                  Blank().width(2).height(10).borderRadius(1)
                    .backgroundColor(segment < this.level ? $r('app.color.desktop_state_success_primary') : $r('app.color.desktop_hairline_l1'))
                }, (segment: number): string => segment.toString())
              }.key('desktopVoiceMicLevel').accessibilityText($r('app.string.desktop_voice_input_level'))
            }
            Image($r('app.media.dsh_queue_chevron_down_outline')).width(12).height(12).supportSvg2(true)
              .accessibilityLevel('no')
          }
        }.height(34).borderRadius(Radius.S).constraintSize({ maxWidth: 250 }).systemMaterial(controlMaterial())
          .key('desktopVoiceMicrophone').enabled(!this.saving && this.context !== undefined)
          .focusBox(desktopFocusBox()).focusOnTouch(false)
          .accessibilityDescription($r('app.string.desktop_voice_input_device'))
          .bindMenu(desktopSettingsChoiceMenu(this.microphoneChoices()), desktopMenuOptions(Placement.BottomLeft)).hoverEffect(HoverEffect.Auto).fontSize(Fs.SECONDARY)
      }.width('100%')
      if (this.unavailable()) {
        Text($r('app.string.desktop_voice_device_lost')).key('desktopVoiceMicrophoneUnavailable')
          .fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary'))
      } else if (this.problem !== '') {
        Row({ space: 8 }) {
          Text(this.problem).fontSize(Fs.CAPTION).fontColor($r('app.color.desktop_state_error_primary')).layoutWeight(1)
          Button($r('app.string.desktop_voice_preview_retry'), { type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL })
            .key('desktopVoicePreviewRetry').focusBox(desktopFocusBox()).focusOnTouch(false)
            .onClick((): void => { this.preview(); }).hoverEffect(HoverEffect.Auto).borderRadius(Radius.M).height(36).fontSize(Fs.SECONDARY)
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
      .onVisibleAreaChange([0], (visible: boolean): void => {
        if (this.visible === visible) { return; }
        this.visible = visible;
        if (visible) { this.preview(); }
        else { this.releasePreview(); }
      })
  }
}
