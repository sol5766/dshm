/**
 * 输入区（Composer）—— D3 §3.6。
 *
 * 覆盖：多行输入、@ 引用弹层、斜杠命令弹层、附件、模型与推理强度 chip、
 * 发送/停止、草稿持久化（由宿主负责存储，本组件只上报变更）、
 * 离线排队提示、无障碍标签。
 *
 * 本组件不直接调用协议层：所有动作通过回调上报给宿主，便于接入真实连接时只改宿主。
 */

import {
  CommandCandidate,
  Fs,
  formatBytes,
  ModelSelection,
  modelSelectionLabel,
  ModelOption,
  PendingAttachment,
  PermissionOption,
  permissionConfirmCopy,
  permissionLabel,
  permissionNeedsConfirm,
  QueuedItem,
  Radius,
  ReferenceCandidate,
  Sp,
  Sz
} from 'appstate';
import { activateOnKey } from './KeyboardActivation';
import { NativeButton, NativeChip } from './NativePrimitives';
import { ImmersiveCheckbox } from 'platform';

/**
 * 附件条目的展示文本：`名字 · 大小`。
 *
 * 【为什么必须带大小】附件是「先上传、后随消息发出」两步。
 * 只显示文件名时，用户无法确认选中的到底是哪个文件（同名文件很常见），
 * 也无法察觉自己选错了版本。大小是最便宜的可辨识信息。
 */
function attachmentLabel(item: PendingAttachment): string {
  return item.bytes > 0 ? `${item.name} · ${formatBytes(item.bytes)}` : item.name;
}

/**
 * 排队项位置的展示文本。
 *
 * 【为什么未知位置要原样显示，而不是归到某一类】`placement` 的取值
 * （`queued` / `steering` / `context`）决定这条消息**会在什么时候**被处理：
 * 普通排队要等当前轮次结束，插话会打断当前轮次，context 是补充上下文。
 * 猜错会让用户以为点下"插话"才生效，而它其实已经会插话了。
 * 因此未知取值一律**原样带上**，让用户与日志都能看到真实值。
 */

@Component
export struct Composer {
  @Prop draft: string = '';
  @Prop running: boolean = false;
  @Prop offline: boolean = false;
  @Prop queuedCount: number = 0;
  @Prop attachments: PendingAttachment[] = [];
  /** 当前会话在 Host 侧的排队项（`session/control` 驱动；与会话一一对应） */
  @Prop queued: QueuedItem[] = [];
  @Prop models: ModelOption[] = [];
  @Prop selection: ModelSelection = { provider: '', modelId: '', effort: '' };
  @Prop references: ReferenceCandidate[] = [];
  @Prop commands: CommandCandidate[] = [];
  /**
   * 一次性提示（能力缺失说明等）。
   *
   * 【为什么需要它】D3 §4 要求「能力缺失时对应的入口置灰 + 说明原因（不隐藏）」。
   * 隐藏入口会让用户以为客户端没有这个功能；而入口点了没反应是**静默失败**，
   * 用户只会反复点。两者都劣于「点了之后明确告诉你为什么现在不能用」。
   */
  @Prop notice: string = '';
  /**
   * 计划模式的**生效**状态（官方 `ui-plan` 的一级 chip，E202）。
   *
   * `planPending` 表示"刚切换、等宿主确认"——此时生效值要取反，与官方判据一致：
   * `pending ? !active : active`。把这条判据放在 Composer 里，是因为**chip 显示的就是它**。
   */
  @Prop planActive: boolean = false;
  @Prop planPending: boolean = false;
  /** 当前会话的权限模式（展示名；空串=未投影，不显示 chip） */
  @Prop permissionLabel: string = '';
  /** 当前权限的原始值（用于在目录里标记选中项） */
  @Prop permissionCurrent: string = '';
  /** 宿主给出的权限预设目录（官方 `permissionPresets/catalog`） */
  @Prop permissionOptions: PermissionOption[] = [];
  /** 切换当前会话权限（宿主执行 `/permission <preset>`） */
  onSelectPermission: (preset: string) => void = () => {
  };

  /** 文本变化 */
  onDraftChange: (text: string) => void = () => {
  };
  /** 发送 */
  onSend: () => void = () => {
  };
  /** 停止当前轮次 */
  onStop: () => void = () => {
  };
  /** 添加附件（宿主负责拉起相册/文件选择器） */
  onAddAttachment: () => void = () => {
  };
  /**
   * 移除附件（参数是**回执 id**，不是文件名）。
   *
   * 为什么用回执而不是文件名：同名文件可以加两次，按名字移除会一次删掉两个，
   * 而用户只点了一个「×」。回执是这次上传的唯一身份。
   */
  onRemoveAttachment: (receiptId: string) => void = () => {
  };
  /** 切换模型（宿主弹出选择器） */
  onPickModel: () => void = () => {
  };

  /** 切换计划模式（执行 `/plan` 命令，宿主把它做成了一条命令） */
  onTogglePlan: () => void = () => {
  };
  /**
   * 把排队项**取回输入框**编辑（宿主实现为：移除该队列项 + 把正文填进草稿）。
   *
   * 【为什么不做"就地编辑"】就地编辑需要一个行内输入框 + 提交按钮，
   * 在手机上会与软键盘、弹层、滚动位置互相干扰；而"取回草稿"复用了已有的输入区，
   * 用户还能顺带改附件、改引用。代价是多一步（取回后要再点发送），
   * 换来的是**一条**编辑路径而不是两条各自有边界情况的路径。
   */
  onPullQueued: (itemId: string, text: string) => void = () => {
  };
  /** 移除一个排队项 */
  onRemoveQueued: (itemId: string) => void = () => {
  };
  /** 把排队项提前为插话（打断当前轮次立即处理） */
  onSteerQueued: (itemId: string) => void = () => {
  };
  /**
   * `@` 引用的查询词变化（宿主据此**向 Host 拉候选**）。
   *
   * 【为什么候选必须问 Host，而不是本地过滤一份固定清单】
   *   文件候选是「这个会话的工作区里有哪些路径」，只有 Host 知道；
   *   本地过滤一份固定清单只能给出编造的候选，用户选中一个不存在的路径后
   *   提示词会在 Host 侧静静失败（或退化成一个普通文本 `@xxx`）。
   *   因此这里把**查询串**交给宿主，由宿主去问 Host。
   */
  onReferenceQuery: (query: string) => void = () => {
  };

  /** 当前激活的弹层：'' / 'ref' / 'cmd'（避免与 ArkUI 基类属性重名，故用 panel） */
  @State panel: string = '';
  /** 弹层过滤词 */
  @State filter: string = '';
  /** 待确认的风险权限预设（空串=未在确认中） */
  @State permissionPending: string = '';
  /** 风险确认勾选（官方弹窗在勾选后才启用按钮） */
  @State permissionAck: boolean = false;

  build() {
    Column({ space: Sp.S }) {
      if (this.offline) {
        this.offlineNotice()
      }

      if (this.notice.length > 0) {
        this.capabilityNotice()
      }

      if (this.queued.length > 0) {
        this.queuePanel()
      }

      if (this.attachments.length > 0) {
        this.attachmentRow()
      }

      if (this.panel.length > 0) {
        this.overlayPanel()
      }

      this.toolRow()

      Row({ space: Sp.S }) {
        // E123：占位文案改用官方措辞（「发消息或创建任务, / 调用指令, @ 文件或对话」），
        // 走资源 ⇒ 跟随系统语言，默认中文
        TextArea({
          text: this.draft,
          placeholder: this.offline
            ? $r('app.string.composer_placeholder_offline')
            : $r('app.string.composer_placeholder')
        })
          .onChange((value: string) => {
            this.onDraftChange(value);
            this.updateOverlay(value);
          })
          .layoutWeight(1)
          .constraintSize({ minHeight: Sz.TOUCH_MIN, maxHeight: Sz.TOUCH_MIN * 5 })
          .accessibilityText($r('app.string.a11y_composer_input'))

        this.sendButton()
      }
      .width('100%')
      .alignItems(VerticalAlign.Bottom)
    }
    .width('100%')
    .padding(Sp.M)
    .backgroundColor($r('sys.color.background_primary'))
  }

  @Builder
  offlineNotice() {
    Row({ space: Sp.S }) {
      Image($r('app.media.dsh_account_notice')).width(16).height(16)
        .width(14).height(14)

      Text(this.queuedCount > 0
        ? $r('app.string.composer_offline_queued', this.queuedCount)
        : $r('app.string.composer_offline'))
        .fontSize(Fs.CAPTION)
        .fontColor($r('app.color.desktop_state_warn_label'))
        .layoutWeight(1)
    }
    .width('100%')
    .padding(Sp.S)
    .borderRadius(Radius.S)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  @Builder
  queuePanel() {
    Column({ space: Sp.XS }) {
      Row({ space: Sp.S }) {
        Text($r('app.string.composer_queue_count', this.queued.length))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .layoutWeight(1)
        Text($r('app.string.composer_queue_host'))
          .fontSize(Fs.CAPTION_XS)
          .fontColor($r('sys.color.font_tertiary'))
      }
      .width('100%')

      ForEach(this.queued, (item: QueuedItem) => {
        Column({ space: Sp.XS }) {
          Text(item.text)
            .fontSize(Fs.CAPTION)
            .fontColor($r('sys.color.font_primary'))
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
          Row({ space: Sp.L }) {
            Text($r('app.string.composer_pull_edit'))
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.brand'))
              .focusable(true)
              .onKeyEvent((event: KeyEvent): boolean => activateOnKey(event, (): void => { this.onPullQueued(item.id, item.text); }))
              .onClick(() => {
                this.onPullQueued(item.id, item.text);
              })
            Text(this.placementLabel(item.placement))
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.font_tertiary'))
            Blank()
            Text($r('app.string.composer_steer'))
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.brand'))
              .focusable(true)
              .onKeyEvent((event: KeyEvent): boolean => activateOnKey(event, (): void => { this.onSteerQueued(item.id); }))
              .onClick(() => {
                this.onSteerQueued(item.id);
              })
            Text($r('app.string.composer_remove'))
              .fontSize(Fs.CAPTION_XS)
              .fontColor($r('sys.color.alert'))
              .focusable(true)
              .onKeyEvent((event: KeyEvent): boolean => activateOnKey(event, (): void => { this.onRemoveQueued(item.id); }))
              .onClick(() => {
                this.onRemoveQueued(item.id);
              })
          }
          .width('100%')
        }
        .width('100%')
        .padding(Sp.S)
        .borderRadius(Radius.S)
        .backgroundColor($r('sys.color.background_secondary'))
      }, (item: QueuedItem) => item.id)
    }
    .width('100%')
  }

  @Builder
  capabilityNotice() {
    Row({ space: Sp.S }) {
      Image($r('app.media.dsh_action_card_warning')).width(16).height(16)
        .width(14).height(14)

      Text(this.notice)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .layoutWeight(1)
    }
    .width('100%')
    .padding(Sp.S)
    .borderRadius(Radius.S)
    .backgroundColor($r('sys.color.background_secondary'))
    .accessibilityText(this.notice)
  }

  @Builder
  attachmentRow() {
    Scroll() {
      Row({ space: Sp.S }) {
        ForEach(this.attachments, (item: PendingAttachment) => {
          Row({ space: Sp.XS }) {
            Image($r('app.media.dsh_reference_file')).width(12).height(12)

            Text(attachmentLabel(item))
              .fontSize(Fs.CAPTION)
              .maxLines(1)
              .constraintSize({ maxWidth: 160 })
            Image($r('app.media.dsh_dock_close_fill')).width(12).height(12).supportSvg2(true)

              .accessibilityText($r('app.string.a11y_remove_attachment_named', attachmentLabel(item)))
              .onClick(() => {
                // 以**回执**为键移除，而不是文件名：同名文件可以加两次，
                // 按名字移除会一次删掉两个（用户以为只删了一个）。
                this.onRemoveAttachment(item.receiptId);
              })
          }
          .padding({ left: Sp.S, right: Sp.S, top: Sp.XS, bottom: Sp.XS })
          .borderRadius(Radius.S)
          .backgroundColor($r('sys.color.background_secondary'))
        }, (item: PendingAttachment) => item.receiptId)
      }
    }
    .fadingEdge(true)
    .scrollable(ScrollDirection.Horizontal)
    .scrollBar(BarState.Off)
    .width('100%')
  }

  /** 计划模式的**生效**值（官方判据：`pending ? !active : active`） */
  private planOn(): boolean {
    return this.planPending ? !this.planActive : this.planActive;
  }

  /** 工具行：@ / / / 附件 / 计划 / 权限 / 模型（全部走 P1.5 的原生原语） */
  @Builder
  toolRow() {
    Row({ space: Sp.XS }) {
      NativeChip({
        label: this.resText($r('app.string.composer_ref_chip')),
        active: this.panel === 'ref',
        a11y: $r('app.string.a11y_composer_insert_ref'),
        onTap: () => {
          this.panel = this.panel === 'ref' ? '' : 'ref';
          this.filter = '';
        }
      })

      NativeChip({
        label: this.resText($r('app.string.composer_command_chip')),
        active: this.panel === 'cmd',
        a11y: $r('app.string.a11y_composer_run_command'),
        onTap: () => {
          this.panel = this.panel === 'cmd' ? '' : 'cmd';
          this.filter = '';
        }
      })

      Button() {
        Image($r('app.media.dsh_reference_file')).width(Sz.TOUCH_MIN / 2).height(Sz.TOUCH_MIN / 2)
          .accessibilityLevel('no')
      }
      .buttonStyle(ButtonStyleMode.TEXTUAL)
      .accessibilityText($r('app.string.a11y_composer_attach'))
      .onClick(() => {
        this.onAddAttachment();
      })

      // ── 计划模式（官方 ui-plan：输入区的一级 chip；E202 的判据）──
      NativeChip({
        label: this.resText($r('app.string.composer_plan_chip')),
        active: this.planOn(),
        a11y: this.planOn()
          ? $r('app.string.a11y_composer_plan')
          : $r('app.string.a11y_composer_plan_off'),
        onTap: () => {
          this.onTogglePlan();
        }
      })

      // ── 权限模式：与官方一致的输入区 chip，点开可选预设 ──
      if (this.permissionLabel.length > 0) {
        NativeChip({
          label: this.resText1($r('app.string.composer_permission_chip'), this.permissionLabel),
          active: this.panel === 'perm',
          disabled: this.permissionOptions.length === 0,
          maxWidth: 160,
          a11y: this.permissionOptions.length === 0
            ? $r('app.string.a11y_composer_permission', this.permissionLabel)
            : `当前权限模式：${this.permissionLabel}，点击切换`,
          onTap: () => {
            if (this.permissionOptions.length === 0) {
              return;
            }
            this.panel = this.panel === 'perm' ? '' : 'perm';
            this.permissionPending = '';
            this.permissionAck = false;
          }
        })
      }

      Blank()

      NativeChip({
        label: this.modelLabel(),
        maxWidth: 160,
        a11y: $r('app.string.a11y_composer_model', this.modelLabel()),
        onTap: () => {
          this.onPickModel();
        }
      })
    }
    .width('100%')
  }

  @Builder
  overlayPanel() {
    if (this.panel === 'perm') {
      this.permissionPanel()
    } else {
      Column() {
        Text(this.panel === 'ref'
          ? $r('app.string.composer_insert_ref') : $r('app.string.composer_run_command'))
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
          .padding({ bottom: Sp.XS })

        List({ space: Sp.XS }) {
          if (this.panel === 'ref') {
            ForEach(this.filteredReferences(), (c: ReferenceCandidate) => {
              ListItem() {
                Column({ space: 2 }) {
                  Row({ space: Sp.S }) {
                    Text(`@${c.kind}`)
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.brand'))
                    Text(c.label)
                      .fontSize(Fs.SECONDARY)
                      .layoutWeight(1)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                  }
                  .width('100%')
                  if (c.detail.length > 0) {
                    Text(c.detail)
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.font_tertiary'))
                      .width('100%')
                  }
                }
                .width('100%')
                .padding(Sp.S)
                .borderRadius(Radius.S)
                .onClick(() => {
                  this.onDraftChange(`${this.draft}${c.insert} `);
                  this.panel = '';
                })
              }
            }, (c: ReferenceCandidate) => `${c.kind}:${c.label}`)
          } else {
            ForEach(this.filteredCommands(), (c: CommandCandidate) => {
              ListItem() {
                Row({ space: Sp.S }) {
                  Text(c.name)
                    .fontSize(Fs.SECONDARY)
                    .fontColor($r('sys.color.brand'))
                  if (c.args.length > 0) {
                    Text(c.args)
                      .fontSize(Fs.CAPTION)
                      .fontColor($r('sys.color.font_tertiary'))
                  }
                  Text(c.detail)
                    .fontSize(Fs.CAPTION)
                    .fontColor($r('sys.color.font_secondary'))
                    .layoutWeight(1)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .width('100%')
                .padding(Sp.S)
                .borderRadius(Radius.S)
                .onClick(() => {
                  this.onDraftChange(`${c.name} `);
                  this.panel = '';
                })
              }
            }, (c: CommandCandidate) => c.name)
          }
        }
        .fadingEdge(true)
        .height(180)
        .width('100%')
        .scrollBar(BarState.Auto)
      }
      .width('100%')
      .padding(Sp.S)
      .borderRadius(Radius.M)
      .backgroundColor($r('sys.color.background_secondary'))
    }
  }

  /** 输入区的权限预设弹层（官方 PermissionSelect 语义） */
  @Builder
  permissionPanel() {
    Column({ space: Sp.XS }) {
      if (this.permissionPending.length > 0) {
        this.permissionConfirm()
      } else {
        Text('权限模式')
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_tertiary'))
          .width('100%')
        ForEach(this.permissionOptions, (option: PermissionOption) => {
          Column({ space: 2 }) {
            Row({ space: Sp.S }) {
              Text(permissionLabel(option.value, option.name))
                .fontSize(Fs.SECONDARY)
                .fontColor($r('sys.color.font_primary'))
              if (option.value === this.permissionCurrent) {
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
          .backgroundColor(option.value === this.permissionCurrent
            ? $r('sys.color.background_primary')
            : $r('sys.color.background_secondary'))
          .onClick(() => {
            if (permissionNeedsConfirm(option.value)) {
              this.permissionPending = option.value;
              this.permissionAck = false;
              return;
            }
            this.onSelectPermission(option.value);
            this.panel = '';
          })
        }, (option: PermissionOption) => option.value)
      }
    }
    .width('100%')
    .padding(Sp.S)
    .borderRadius(Radius.M)
    .backgroundColor($r('sys.color.background_secondary'))
  }

  /** 完全权限 / 自动审查的风险确认（勾选后才能点启用） */
  @Builder
  permissionConfirm() {
    Column({ space: Sp.S }) {
      Text(permissionConfirmCopy(this.permissionPending).title)
        .fontSize(Fs.BODY)
        .fontWeight(FontWeight.Medium)
        .width('100%')
      Text(permissionConfirmCopy(this.permissionPending).description)
        .fontSize(Fs.CAPTION)
        .fontColor($r('sys.color.font_secondary'))
        .width('100%')
      Row({ space: Sp.XS }) {
        ImmersiveCheckbox({
          checked: this.permissionAck,
          onChange: (checked: boolean): void => {
            this.permissionAck = checked;
          }
        })
        Text(permissionConfirmCopy(this.permissionPending).ack)
          .fontSize(Fs.CAPTION)
          .fontColor($r('sys.color.font_secondary'))
          .layoutWeight(1)
      }
      .width('100%')
      Row({ space: Sp.S }) {
        Text(permissionConfirmCopy(this.permissionPending).cancel)
          .fontSize(Fs.SECONDARY)
          .fontColor($r('sys.color.brand'))
          .onClick(() => {
            this.permissionPending = '';
            this.permissionAck = false;
          })
        Blank()
        Text(permissionConfirmCopy(this.permissionPending).enable)
          .fontSize(Fs.SECONDARY)
          .fontColor(this.permissionAck ? $r('sys.color.alert') : $r('sys.color.font_tertiary'))
          .enabled(this.permissionAck)
          .onClick(() => {
            if (!this.permissionAck) {
              return;
            }
            const preset: string = this.permissionPending;
            this.permissionPending = '';
            this.permissionAck = false;
            this.panel = '';
            this.onSelectPermission(preset);
          })
      }
      .width('100%')
    }
    .width('100%')
  }

  @Builder
  sendButton() {
    // 主操作按钮走 P1.5 原语：按下实效/焦点框/键盘可达性由 ArkUI 的 Button 提供；
    // 图标色用系统"底色之上"的语义色（此前写死 Color.White，换品牌色/深色模式就不一定对）。
    NativeButton({
      showIcon: true,
      iconSymbol: this.running ? $r('app.media.dsh_dock_close_fill') : $r('app.media.dsh_feedback_paper_plane_outline'),
      iconSize: 18,
      square: true,
      emphasis: 'solid',
      tone: this.running ? 'danger' : 'brand',
      disabled: !(this.running || this.draft.trim().length > 0),
      a11y: this.running
        ? $r('app.string.desktop_chat_stop')
        : $r('app.string.desktop_chat_send'),
      onTap: () => {
        if (this.running) {
          this.onStop();
        } else {
          this.onSend();
        }
      }
    })
  }

  /** 依据输入内容自动切换弹层（输入 @ 开引用，输入 / 开头开命令） */
  private updateOverlay(value: string): void {
    const trimmed: string = value.trimStart();
    const lastAt: number = trimmed.lastIndexOf('@');
    const atTail: boolean = lastAt >= 0 && trimmed.indexOf(' ') < lastAt && trimmed.indexOf('\n') < lastAt;
    if (trimmed.startsWith('/') && trimmed.indexOf(' ') < 0 && trimmed.indexOf('\n') < 0) {
      this.panel = 'cmd';
      this.filter = trimmed.substring(1);
      return;
    }
    if (atTail) {
      this.panel = 'ref';
      const tail: string = trimmed.substring(lastAt + 1);
      const next: string = tail.indexOf(' ') < 0 && tail.indexOf('\n') < 0 ? tail : '';
      const changed: boolean = next !== this.filter;
      this.filter = next;
      // 只有查询词真的变了才去问 Host：每次按键都发一次会在长查询上打出成串 RPC，
      // 而 Host 的候选端点本身就是**按 query 过滤**的（服务端筛选），本地不再二次筛。
      if (changed) {
        this.onReferenceQuery(this.filter);
      }
      return;
    }
    this.filter = '';
  }

  /**
   * 引用候选。
   *
   * **不再本地过滤**：候选由 Host 按查询词返回（见 `onReferenceQuery` 的说明），
   * 本地再筛一遍会与 Host 的匹配/排序规则不一致——表现为「Host 明明返回了 3 条，
   * 界面只显示 1 条」，而且这种分歧只在特定字符上出现，极难复现。
   */
  private filteredReferences(): ReferenceCandidate[] {
    return this.references;
  }

  private filteredCommands(): CommandCandidate[] {
    if (this.filter.length === 0) {
      return this.commands;
    }
    const q: string = this.filter.toLowerCase();
    const out: CommandCandidate[] = [];
    for (let i = 0; i < this.commands.length; i++) {
      const c: CommandCandidate = this.commands[i];
      if (c.name.toLowerCase().indexOf(q) >= 0 || c.detail.toLowerCase().indexOf(q) >= 0) {
        out.push(c);
      }
    }
    return out;
  }

  private placementLabel(placement: string): string {
    if (placement === 'queued') {
      return this.resText($r('app.string.composer_placement_queued'));
    }
    if (placement === 'steering') {
      return this.resText($r('app.string.composer_placement_steering'));
    }
    if (placement === 'context') {
      return this.resText($r('app.string.composer_placement_context'));
    }
    return placement.length > 0 ? placement : this.resText($r('app.string.composer_placement_unknown'));
  }

  private resText(res: Resource): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id) ?? '';
  }

  private resText1(res: Resource, a: string): string {
    return this.getUIContext().getHostContext()?.resourceManager.getStringSync(res.id, a) ?? '';
  }

  private modelLabel(): string {
    const label: string = modelSelectionLabel(this.selection, this.models);
    return this.selection.effort.length > 0 ? `${label} · ${this.selection.effort}` : label;
  }
}
