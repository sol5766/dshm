/**
 * 设置 · 通用（P4-4：从 `SettingsPane` 拆出的第二个域组件）。
 *
 * ## 这一个域回答什么
 *
 * 官方 General 段的内容（矩阵 `settings-general` 行）：**用户面向的功能包设置**
 * （外观 / 语言 / 会话显示…）——由宿主按命名空间策展后传进来（白名单整组显示 +
 * "其他已修改项"归拢），以及**端侧的设备事实**（权限模式只读展示）。
 * 另外带上本地调试入口（连接诊断 + 协议往返验证，E96 合并）。
 *
 * ## 边界
 *
 *  · 设置分组与权限事实由宿主给；
 *  · 写入（改设置、恢复默认）由回调交回宿主 —— 组件不决定"写失败要不要提示"（回执由宿主统一显示）；
 *  · 行渲染复用 `SettingRow`（模型域也用同一份）。
 */

import {
  Fs,
  PermissionOption,
  Radius,
  SettingGroup,
  SettingItem,
  Sp,
  permissionConfirmCopy,
  permissionLabel,
  permissionLabelOf,
  permissionNeedsConfirm
} from 'appstate';
import { SettingRow } from './SettingRow';
import { SettingsUsage } from './SettingsUsage';
import {
  AppIconOption,
  AppIconQueryResult,
  controlMaterial,
  disableDynamicIconSafe,
  queryDynamicIconsSafe,
  selectDynamicIconSafe
} from 'platform';


/**
 * 模型目录按提供方分组后的一组（E96）。
 *
 * 【为什么要有这个类型】官方 Models 页以"提供方"为单位组织（密钥、端点、模型清单都挂它上面）；
 * 拉平成一个模型列表就看不出"这个模型要用哪把密钥"。
 */

@Component
export struct SettingsGeneral {

  /** 通用段的设置分组（宿主已按官方口径策展：白名单整组 + 其他已修改项） */
  @Prop groups: SettingGroup[] = [];
  /** 当前会话的权限模式（只读信息） */
  @Prop permissionCurrent: string = '';
  /** 当前会话可选权限目录（展示用） */
  @Prop permissionOptions: PermissionOption[] = [];
  /** 新会话默认权限可选项（官方 `defaultOptions`） */
  @Prop permissionDefaultOptions: PermissionOption[] = [];
  /** 新会话默认权限（settings `permission.defaultPreset`） */
  @Prop permissionDefaultPreset: string = '';
  @Prop permissionDefaultPresent: boolean = false;
  @Prop permissionDefaultWritable: boolean = false;
  @Prop permissionCatalogLoaded: boolean = false;
  @Prop permissionSaving: boolean = false;
  @Prop permissionError: string = '';
  /** 保存新会话默认权限 */
  onSetDefaultPermission: (preset: string) => void = () => {
  };
  /** 重新拉取权限目录 */
  onRefreshPermissionCatalog: () => void = () => {
  };

  /** 打开本地调试（连接诊断 + 协议往返验证） */
  onOpenDiagnostics: () => void = () => {
  };
  /** 以下五个转给 `SettingRow` */
  onToggleSetting: (key: string, value: boolean) => void = () => {
  };
  onPickChoice: (key: string, current: string) => void = () => {
  };
  onEditText: (item: SettingItem) => void = () => {
  };
  onEditStruct: (item: SettingItem) => void = () => {
  };
  onResetSetting: (key: string) => void = () => {
  };

  /** 待确认的风险默认权限（空串=未在确认） */
  @State pendingPreset: string = '';
  @State pendingAck: boolean = false;

  /** 应用图标（AppGallery 动态图标）验证状态 */
  @State appIcons: AppIconOption[] = [];
  @State appIconNote: string = '尚未查询动态图标';
  @State appIconBusy: boolean = false;

  aboutToAppear(): void {
    this.refreshAppIcons();
  }

  /** 查询 AppGallery 动态图标列表 */
  private refreshAppIcons(): void {
    if (this.appIconBusy) {
      return;
    }
    this.appIconBusy = true;
    this.appIconNote = '正在查询动态图标…';
    queryDynamicIconsSafe().then((res: AppIconQueryResult) => {
      this.appIcons = res.icons;
      this.appIconNote = res.message;
      this.appIconBusy = false;
    });
  }

  /** 切换动态图标 */
  private selectAppIcon(iconId: string): void {
    if (this.appIconBusy) {
      return;
    }
    this.appIconBusy = true;
    this.appIconNote = `正在切换到 ${iconId}…`;
    selectDynamicIconSafe(iconId).then((errorText: string) => {
      this.appIconBusy = false;
      if (errorText.length === 0) {
        this.appIconNote = `切换成功：${iconId}`;
        this.refreshAppIcons();
      } else {
        this.appIconNote = `切换失败：${errorText}`;
      }
    });
  }

  /** 恢复默认图标 */
  private restoreDefaultAppIcon(): void {
    if (this.appIconBusy) {
      return;
    }
    this.appIconBusy = true;
    this.appIconNote = '正在恢复默认图标…';
    disableDynamicIconSafe().then((errorText: string) => {
      this.appIconBusy = false;
      if (errorText.length === 0) {
        this.appIconNote = '已恢复默认图标';
        this.refreshAppIcons();
      } else {
        this.appIconNote = `恢复默认失败：${errorText}`;
      }
    });
  }

  // 【ArkUI 约束】组件的 build() 只能有一个根节点 ⇒ 多段内容包进 Column
  build() {
    Column({ space: Sp.L }) {
          /* 用量统计（docs/178）：桌面卡片同源数据，应用内也能看四档 token 用量 */
          SettingsUsage()
          /* 权限模式：官方 permission-presets 语义（设置页控制新会话默认，当前会话在输入区切换） */
          Column({ space: Sp.XS }) {
            Row({ space: Sp.XS }) {
              Text('权限模式')
                .fontSize(Fs.BODY)
              Text(this.permissionDefaultPresent ? '设置' : '未报告')
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                .borderRadius(Radius.S)
                .backgroundColor($r('sys.color.background_primary'))
            }
            .width('100%')
            if (this.permissionCurrent.length > 0) {
              Text(`当前会话：${permissionLabelOf(this.permissionCurrent, this.permissionOptions)}`)
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_secondary'))
                .width('100%')
            }
            if (!this.permissionDefaultPresent) {
              Text(this.permissionCatalogLoaded
                ? '宿主没有报告 permission 设置命名空间；当前无法设置新会话默认权限。'
                : '尚未读取权限目录或宿主未提供 permission-presets 插件。')
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
              if (!this.permissionCatalogLoaded) {
                Text('重新读取权限目录')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.brand'))
                  .onClick(() => {
                    this.onRefreshPermissionCatalog();
                  })
              }
            } else {
              Text(`新会话默认：${permissionLabelOf(this.permissionDefaultPreset, this.permissionDefaultOptions)}`)
                .fontSize(Fs.SECONDARY)
                .fontColor($r('sys.color.font_secondary'))
                .width('100%')
              if (!this.permissionDefaultWritable) {
                Text('该设置当前为只读（由部署基线或环境变量提供），不能在此修改。')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
              }
              if (this.permissionSaving) {
                Text('正在保存…')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
              }
              if (this.permissionError.length > 0) {
                Text(`保存失败：${this.permissionError}`)
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.alert'))
                  .width('100%')
              }
              if (this.pendingPreset.length > 0) {
                this.defaultPermissionConfirm()
              } else {
                ForEach(this.permissionDefaultOptions, (option: PermissionOption) => {
                  Column({ space: 2 }) {
                    Row({ space: Sp.S }) {
                      Text(permissionLabel(option.value, option.name))
                        .fontSize(Fs.SECONDARY)
                        .fontColor($r('sys.color.font_primary'))
                      if (option.value === this.permissionDefaultPreset) {
                        Text('当前')
                          .fontSize(Fs.CAPTION_XS)
                          .fontColor($r('sys.color.brand'))
                      }
                    }
                    .width('100%')
                    if (option.description.length > 0) {
                      Text(option.description)
                        .fontSize(Fs.CAPTION)
                        .fontColor($r('sys.color.font_tertiary'))
                        .width('100%')
                    }
                  }
                  .width('100%')
                  .padding(Sp.S)
                  .borderRadius(Radius.S)
                  .backgroundColor(option.value === this.permissionDefaultPreset
                    ? $r('sys.color.background_primary')
                    : $r('sys.color.background_secondary'))
                  .opacity(this.permissionDefaultWritable && !this.permissionSaving ? 1 : 0.5)
                  .onClick(() => {
                    if (!this.permissionDefaultWritable || this.permissionSaving) {
                      return;
                    }
                    if (permissionNeedsConfirm(option.value)) {
                      this.pendingPreset = option.value;
                      this.pendingAck = false;
                      return;
                    }
                    this.onSetDefaultPermission(option.value);
                  })
                }, (option: PermissionOption) => option.value)
              }
              if (this.permissionDefaultOptions.length === 0) {
                Text('宿主没有给出可设置的默认权限选项。')
                  .fontSize(Fs.CAPTION)
                  .fontColor($r('sys.color.font_tertiary'))
                  .width('100%')
              }
            }
          }
          .width('100%')
          .padding(Sp.M)
          .borderRadius(Radius.M)
          .backgroundColor($r('sys.color.background_secondary'))

          ForEach(this.groups, (group: SettingGroup) => {
            Column({ space: Sp.XS }) {
              Text(group.title)
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.font_tertiary'))
                .width('100%')
              ForEach(group.items, (item: SettingItem) => {
                SettingRow({
                    item: item,
                    onToggleSetting: (key: string, value: boolean) => {
                      this.onToggleSetting(key, value);
                    },
                    onPickChoice: (key: string, current: string) => {
                      this.onPickChoice(key, current);
                    },
                    onEditText: (it: SettingItem) => {
                      this.onEditText(it);
                    },
                    onEditStruct: (it: SettingItem) => {
                      this.onEditStruct(it);
                    },
                    onResetSetting: (key: string) => {
                      this.onResetSetting(key);
                    }
                  })
              }, (item: SettingItem) => item.key)
            }
            .width('100%')
          }, (group: SettingGroup) => group.title)

          this.dynamicIconSection()
          this.diagnosticsEntry()
    }
    .width('100%')
  }

  /** 应用图标验证入口（AppGallery 动态图标） */
  @Builder
  dynamicIconSection() {
    Column({ space: Sp.XS }) {
      Row({ space: Sp.XS }) {
        Text('应用图标')
          .fontSize(Fs.BODY)
          .fontWeight(FontWeight.Medium)
          .layoutWeight(1)
        Text(this.appIconBusy ? '查询中…' : '刷新')
          .fontSize(Fs.CAPTION)
          .fontColor(this.appIconBusy ? $r('sys.color.font_tertiary') : $r('sys.color.brand'))
          .onClick(() => {
            this.refreshAppIcons();
          })
      }
      .width('100%')

      Text(this.appIconNote)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')

      if (this.appIcons.length > 0) {
        ForEach(this.appIcons, (icon: AppIconOption) => {
          Row({ space: Sp.S }) {
            if (icon.iconUrl.length > 0) {
              Image(icon.iconUrl)
                .width(40)
                .height(40)
                .borderRadius(Radius.S)
                .objectFit(ImageFit.Cover)
                .backgroundColor($r('sys.color.background_primary'))
            }
            Column({ space: 2 }) {
              Text(icon.iconId)
                .fontSize(Fs.SECONDARY)
                .fontColor($r('sys.color.font_primary'))
                .width('100%')
              Text(icon.iconUrl)
                .fontSize(Fs.CAPTION_XS)
                .fontColor($r('sys.color.font_tertiary'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .width('100%')
            }
            .layoutWeight(1)

            if (icon.enabled) {
              Text('当前')
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.brand'))
            } else {
              Text('使用')
                .fontSize(Fs.CAPTION)
                .fontColor($r('sys.color.brand'))
                .padding({ left: 8, right: 8, top: 4, bottom: 4 })
                .onClick(() => {
                  this.selectAppIcon(icon.iconId);
                })
            }
          }
          .width('100%')
          .padding(Sp.S)
          .borderRadius(Radius.S)
          .backgroundColor($r('sys.color.background_primary'))
        }, (icon: AppIconOption) => icon.iconId)
      }

      Row({ space: Sp.S }) {
        Text('恢复默认图标')
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.brand'))
          .onClick(() => {
            this.restoreDefaultAppIcon();
          })
      }
      .width('100%')
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  /** 风险默认权限的确认（与官方 PermissionRow 一致：勾选风险确认后才可启用） */
  @Builder
  defaultPermissionConfirm() {
    Column({ space: Sp.S }) {
      Text(permissionConfirmCopy(this.pendingPreset).title)
        .fontSize(Fs.BODY)
        .fontWeight(FontWeight.Medium)
        .width('100%')
      Text(permissionConfirmCopy(this.pendingPreset).description)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')
      Row({ space: Sp.XS }) {
        Checkbox({ name: 'default-permission-risk-ack' })
          .select(this.pendingAck)
          .onChange((checked: boolean) => {
            this.pendingAck = checked;
          })
          .width(24)
          .height(24)
          .borderRadius(Radius.M)
          .systemMaterial(controlMaterial())
        Text(permissionConfirmCopy(this.pendingPreset).ack)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .layoutWeight(1)
      }
      .width('100%')
      Row({ space: Sp.S }) {
        Text(permissionConfirmCopy(this.pendingPreset).cancel)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.brand'))
          .onClick(() => {
            this.pendingPreset = '';
            this.pendingAck = false;
          })
        Blank()
        Text(permissionConfirmCopy(this.pendingPreset).enable)
          .fontSize(Fs.SECONDARY)
          .fontColor(this.pendingAck ? $r('sys.color.alert') : $r('sys.color.font_tertiary'))
          .enabled(this.pendingAck)
          .onClick(() => {
            if (!this.pendingAck) {
              return;
            }
            const preset: string = this.pendingPreset;
            this.pendingPreset = '';
            this.pendingAck = false;
            this.onSetDefaultPermission(preset);
          })
      }
      .width('100%')
    }
    .width('100%')
  }

  @Builder
  diagnosticsEntry() {
    Row({ space: Sp.S }) {
      SymbolGlyph($r('sys.symbol.bell')).fontSize(16)   // token-exempt: 行内图标尺寸（搬迁不改视觉）
        .fontColor([$r('sys.color.brand')])
      Column({ space: 2 }) {
        // 原「连接诊断」与「POC 协议验证」合并（E96）：它们都在回答"这台设备上的核心通不通"，
        // 一个给结论、一个给逐步证据；进同一个页面就能从结论下钻到证据。
        Text('本地调试')
          .fontSize(Fs.BODY)
          .width('100%')
        Text('连接诊断（五项判定）+ 协议往返验证（token → cookie → /api → WS 逐步证据）')
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
      }
      .layoutWeight(1)
      Text('进入')
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.brand'))
    }
    .width('100%')
    .padding(Sp.M)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
    .onClick(() => {
      this.onOpenDiagnostics();


    })
  }
}
