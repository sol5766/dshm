import { getArray, getRecord, getString } from 'connection';
import type { RpcResult } from 'connection';
import { Fs, Radius } from 'appstate';

export interface DesktopPluginCompatibilityIssue {
  name: string;
  version: string;
  runtimeVersion: string;
  requirements: string[];
}

export interface DesktopPluginCompatibilityProblem {
  installing: boolean;
  issues: DesktopPluginCompatibilityIssue[];
}

export function desktopPluginCompatibility(result: RpcResult, installing: boolean): DesktopPluginCompatibilityProblem | undefined {
  return result.ok && getString(result.value, 'application') === 'failed' ?
    desktopPluginCompatibilityError(getRecord(result.value, 'error'), installing) : undefined;
}

export function desktopPluginCompatibilityError(error: Object | undefined,
  installing: boolean): DesktopPluginCompatibilityProblem | undefined {
  if (getString(error, 'code') !== 'incompatible-version') { return undefined; }
  const issues: DesktopPluginCompatibilityIssue[] = [];
  for (const row of getArray(error, 'incompatible') ?? []) {
    const name = getString(row, 'name') ?? '';
    const version = getString(row, 'version') ?? '';
    const runtimeVersion = getString(row, 'runtimeVersion') ?? '';
    if (!name || !version || !runtimeVersion) { continue; }
    const unmet = getRecord(row, 'requirements');
    const requirements: string[] = [];
    if (unmet !== undefined) {
      for (const key of Object.keys(unmet)) {
        const range = getString(unmet, key);
        if (key && range) { requirements.push(key + ' ' + range); }
      }
    }
    issues.push({ name: name, version: version, runtimeVersion: runtimeVersion, requirements: requirements });
  }
  return { installing: installing, issues: issues };
}

@Component
export struct DesktopPluginCompatibilityNotice {
  @Prop problem?: DesktopPluginCompatibilityProblem = undefined;

  build() {
    // WebUI 的兼容性提示是「warning 底色卡片 + 图标」（`dsh-client-ui-plugin-market/src/client/
    // DiscoverSection.module.css:84-101` `.notice{padding:10px 12px;border-radius:md(12);
    // background:state-warn-tertiary;font-size:12;line-height:18;color:label-secondary}`、
    // `> svg{color:state-warn-primary}`）。此前原生只有一列无容器文本，语义层级与 WebUI 不一致。
    // 底色用既有 `desktop_surface_warn_tertiary`（= WebUI state-warn-tertiary；D7-01 收口），不新增令牌。
    Row({ space: 8 }) {
      Image($r('app.media.dsh_action_card_warning')).width(14).height(14).supportSvg2(true)
        .colorFilter($r('app.color.desktop_state_warn_primary')).draggable(false).accessibilityLevel('no').margin({ top: 2 })
      Column({ space: 4 }) {
        if ((this.problem?.issues.length ?? 0) === 0) {
          Text($r('app.string.desktop_plugin_compatibility_unnamed')).width('100%').fontSize(Fs.CAPTION).lineHeight(18)
            .fontColor($r('sys.color.font_secondary'))
        }
        ForEach(this.problem?.issues ?? [], (issue: DesktopPluginCompatibilityIssue, index: number): void => {
          Column({ space: 2 }) {
            Text($r('app.string.desktop_plugin_compatibility_issue', issue.name + '@' + issue.version, issue.runtimeVersion))
              .key('desktopPluginCompatibilityIssue-' + index).width('100%').fontSize(Fs.CAPTION).lineHeight(18)
              .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.InApp)
            if (issue.requirements.length > 0) {
              Text($r('app.string.desktop_plugin_compatibility_requirements', issue.requirements.join(', ')))
                .key('desktopPluginCompatibilityRequirements-' + index).width('100%').fontSize(Fs.CAPTION).lineHeight(18)
                .fontColor($r('sys.color.font_secondary')).copyOption(CopyOptions.InApp)
            }
          }.width('100%').alignItems(HorizontalAlign.Start)
        }, (issue: DesktopPluginCompatibilityIssue, index: number): string =>
          issue.name + ':' + issue.version + ':' + issue.runtimeVersion + ':' + index)
        Text($r('app.string.desktop_plugin_compatibility_risk')).width('100%').fontSize(Fs.CAPTION).lineHeight(18)
          .fontColor($r('sys.color.font_secondary'))
        Text(this.problem?.installing === true ? $r('app.string.desktop_plugin_compatibility_install') :
          $r('app.string.desktop_plugin_compatibility_installed')).key('desktopPluginCompatibilityNextStep')
          .width('100%').fontSize(Fs.CAPTION).lineHeight(18).fontColor($r('sys.color.font_primary'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
    }.key('desktopPluginCompatibilityNotice').width('100%').alignItems(VerticalAlign.Top)
      .padding({ left: 12, right: 12, top: 10, bottom: 10 }).borderRadius(Radius.M)
      .backgroundColor($r('app.color.desktop_surface_warn_tertiary'))
  }
}
