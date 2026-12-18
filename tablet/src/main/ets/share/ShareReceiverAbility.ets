/**
 * 系统分享接收（ShareExtensionAbility，2026-12-07）。
 *
 * 其他应用「分享 → DSHM」时由系统拉起本扩展：
 *   · 文本 → 写入系统剪贴板（回到 DSHM 后直接粘贴）；
 *   · 图片/文件 → 复制到本模块沙箱 <filesDir>/shared-in/；
 *   · 然后拉起 EntryAbility（dshAction=shared）并结束分享页。
 * 不上传任何内容，也不申请额外权限（分享扩展由系统管理生命周期）。
 */
import { ShareExtensionAbility, UIExtensionContentSession, Want } from '@kit.AbilityKit';
import { systemShare } from '@kit.ShareKit';
import { pasteboard, BusinessError } from '@kit.BasicServicesKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'DSHM-Share';
const MAX_SHARE_FILES: number = 20;
const MAX_SHARE_FILE_BYTES: number = 16 * 1024 * 1024;
const MAX_SHARE_TEXT_CHARS: number = 64 * 1024;

export default class ShareReceiverAbility extends ShareExtensionAbility {
  onSessionCreate(want: Want, session: UIExtensionContentSession): void {
    let files: number = 0;
    let text: string = '';
    systemShare.getSharedData(want).then((data: systemShare.SharedData) => {
      const records: systemShare.SharedRecord[] = data.getRecords();
      for (const record of records) {
        if (typeof record.content === 'string' && record.content.length > 0
          && text.length < MAX_SHARE_TEXT_CHARS) {
          const remain: number = MAX_SHARE_TEXT_CHARS - text.length;
          const piece: string = record.content.slice(0, remain);
          text = text.length > 0 ? text + '\n' + piece : piece;
        }
        if (typeof record.uri === 'string' && record.uri.length > 0 && files < MAX_SHARE_FILES) {
          try {
            const dir: string = this.context.filesDir + '/shared-in';
            fs.mkdirSync(dir, true);
            const name: string = 'shared-' + Date.now() + '-' + files + '.bin';
            const dest: string = dir + '/' + name;
            const src = fs.openSync(record.uri, fs.OpenMode.READ_ONLY);
            try {
              const size: number = fs.statSync(src.fd).size;
              if (size > MAX_SHARE_FILE_BYTES) {
                hilog.warn(DOMAIN, TAG, '分享文件超过 16MiB 上限，跳过：%{public}d', size);
              } else {
                fs.copyFileSync(src.fd, dest);
                files += 1;
              }
            } finally {
              fs.closeSync(src);
            }
          } catch (e) {
            hilog.warn(DOMAIN, TAG, '复制分享文件失败：%{public}s', String(e));
          }
        }
      }
      if (text.length > 0) {
        try {
          const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
          pasteboard.getSystemPasteboard().setData(data);
        } catch (e) {
          hilog.warn(DOMAIN, TAG, '写入剪贴板失败：%{public}s', String(e));
        }
      }
      this.openMain(files, text.length > 0);
      try { session.terminateSelf(); } catch (e) { /* 已结束 */ }
    }).catch((error: BusinessError) => {
      hilog.warn(DOMAIN, TAG, '读取分享数据失败：%{public}s', String(error));
      try { session.terminateSelf(); } catch (e) { /* 已结束 */ }
    });
  }

  private openMain(files: number, hasText: boolean): void {
    try {
      const info = this.context.extensionAbilityInfo;
      const want: Want = {
        abilityName: 'EntryAbility',
        moduleName: info.moduleName,
        bundleName: info.bundleName,
        parameters: {
          dshAction: 'shared',
          dshSharedFiles: files,
          dshSharedText: hasText,
        },
      };
      this.context.startAbility(want).catch((error: BusinessError) => {
        hilog.warn(DOMAIN, TAG, '拉起主窗失败：%{public}s', String(error));
      });
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '拉起主窗异常：%{public}s', String(e));
    }
  }
}
