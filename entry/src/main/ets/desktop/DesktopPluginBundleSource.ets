import { getBoolean, getRecord, getString } from 'connection';
import { Fs } from 'appstate';

interface DesktopPluginSourceTarget {
  spec: string;
  version: string;
}

export interface DesktopPluginSourceFacts {
  source?: string;
  version?: string;
  target?: DesktopPluginSourceTarget;
  availability: string;
  installed: boolean;
}

export function desktopPluginSourceFacts(value: Object): DesktopPluginSourceFacts | undefined {
  const source = getString(value, 'source');
  const installed = getBoolean(value, 'installed') === true;
  const availability = getString(value, 'availability') ?? '';
  if (source === undefined && !installed && availability === 'installation' && getBoolean(value, 'optional') !== true) {
    return undefined;
  }
  const target = getRecord(value, 'installTarget');
  return { source: source, version: getString(value, 'version'), installed: installed, availability: availability,
    target: target === undefined ? undefined : { spec: getString(target, 'spec') ?? '', version: getString(target, 'version') ?? '' } };
}

@Component
export struct DesktopPluginBundleSource {
  @Prop facts: DesktopPluginSourceFacts | undefined = undefined;

  private sourceText(facts: DesktopPluginSourceFacts): ResourceStr {
    if (facts.source !== undefined) { return facts.source; }
    if (facts.availability !== 'missing') { return $r('app.string.desktop_plugin_source_builtin'); }
    return facts.installed ? $r('app.string.desktop_plugin_source_unavailable') : $r('app.string.desktop_plugin_source_not_installed');
  }

  @Builder
  private Fact(label: Resource, value: ResourceStr, key: string, code: boolean) {
    Row({ space: 16 }) {
      Text(label).fontSize(Fs.COMPACT).lineHeight(20).fontColor($r('sys.color.font_secondary')).flexShrink(0)
      Text(value).key(key).fontSize(code ? 12 : 13).lineHeight(20)
        .fontFamily(code ? 'monospace' : '')
        .padding({ left: code ? 6 : 0, right: code ? 6 : 0, top: code ? 2 : 0, bottom: code ? 2 : 0 })
        .borderRadius(code ? 4 : 0).backgroundColor(code ? $r('app.color.workspace_panel') : Color.Transparent)
        .textAlign(TextAlign.End).wordBreak(WordBreak.BREAK_ALL).flexShrink(1).copyOption(CopyOptions.LocalDevice)
    }.width('100%').constraintSize({ minHeight: 44 }).justifyContent(FlexAlign.SpaceBetween)
      .padding({ left: 2, right: 2, top: 8, bottom: 8 })
      .borderWidth({ bottom: 0.5 }).borderColor($r('app.color.workspace_border'))
  }

  build() {
    if (this.facts !== undefined) {
      Column({ space: 12 }) {
        Text($r('app.string.desktop_plugin_source_title')).fontSize(Fs.SECONDARY).lineHeight(20).fontWeight(FontWeight.Medium)
        Column() {
          this.Fact($r('app.string.desktop_plugin_source_code'), this.sourceText(this.facts),
            'desktopPluginSourceCode', this.facts.source !== undefined)
          if (this.facts.version !== undefined) {
            this.Fact($r('app.string.desktop_plugin_source_current_version'), this.facts.version, 'desktopPluginSourceVersion', false)
          }
          if (this.facts.target !== undefined) {
            this.Fact($r('app.string.desktop_plugin_source_target_code'), this.facts.target.spec, 'desktopPluginSourceTargetCode', true)
            this.Fact($r('app.string.desktop_plugin_source_target_version'), this.facts.target.version, 'desktopPluginSourceTargetVersion', false)
          }
        }.width('100%')
      }.key('desktopPluginSource').width('100%').alignItems(HorizontalAlign.Start).margin({ top: 20 })
    }
  }
}
