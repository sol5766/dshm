/**
 * 系统相机拍照 → 会话附件（三端共用，2026-12-21 F3）。
 *
 * 使用 CameraKit 的 `cameraPicker.pick()`（系统相机 UI，无需 CAMERA 权限）。
 * 为保证 ArkWeb/宿主都能读取结果，拍摄前先在应用沙箱 `filesDir/dsh/camera/` 建好
 * 目标文件并通过 `PickerProfile.saveUri` 交给系统写入；随后按附件上限读取并编码 base64。
 * 不新增任何权限（module.json5 不声明 CAMERA）。
 */
import { camera, cameraPicker } from '@kit.CameraKit';
import { common } from '@kit.AbilityKit';
import { fileIo as fs, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { MAX_ATTACHMENT_BYTES, PickOutcome } from './FilePicker';
import type { PickedFile } from './FilePicker';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'platform/camera-picker';

async function captureAt(context: common.UIAbilityContext, position: camera.CameraPosition,
  path: string): Promise<cameraPicker.PickerResult> {
  const profile: cameraPicker.PickerProfile = {
    cameraPosition: position,
    saveUri: fileUri.getUriFromPath(path)
  };
  return cameraPicker.pick(context, [cameraPicker.PickerMediaType.PHOTO], profile);
}

// Pairing photos never enter the attachment path. Only our own temporary file is removed.
export async function readFrontPhoto(context: common.UIAbilityContext,
  decode: (uri: string) => Promise<string>): Promise<string> {
  const path = context.cacheDir + '/watch-' + util.generateRandomUUID() + '.jpg';
  const file = fs.openSync(path, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE);
  fs.closeSync(file);
  try {
    const result = await captureAt(context, camera.CameraPosition.CAMERA_POSITION_FRONT, path);
    if (result.resultCode !== 0) return '';
    return await decode(result.resultUri || fileUri.getUriFromPath(path));
  } finally {
    try { fs.unlinkSync(path); } catch (_) { /* Cache already cleared. */ }
  }
}

function failed(outcome: PickOutcome, uri: string, name: string, reason: string): PickedFile {
  return {
    outcome: outcome, uri: uri, name: name, mediaType: 'image/jpeg',
    bytes: 0, base64: '', reason: reason
  };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 拉起系统相机拍照并读成 PickedFile（与 pickDocument 同形，调用方复用附件上传链路）。
 * 用户取消返回 PICKED 以外的 CANCELLED；失败返回 FAILED 且 reason 可直接展示。
 */
export async function takePhoto(context: common.UIAbilityContext): Promise<PickedFile> {
  if (!canIUse('SystemCapability.Multimedia.Camera.Core')) {
    return failed(PickOutcome.FAILED, '', '', '当前设备不支持系统相机');
  }
  const dir: string = `${context.filesDir}/dsh/camera`;
  const stamp: number = Date.now();
  const name: string = `photo-${stamp}.jpg`;
  const path: string = `${dir}/${name}`;
  let created: boolean = false;
  try {
    if (!fs.accessSync(dir)) {
      fs.mkdirSync(dir, true);
    }
    /* saveUri 要求目标文件已存在且可写。 */
    const seed: fs.File = fs.openSync(path, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
    fs.closeSync(seed);
    created = true;
  } catch (e) {
    const err = e as BusinessError;
    hilog.warn(DOMAIN, TAG, '相机沙箱目标创建失败：%{public}s', err.message ?? String(e));
    return failed(PickOutcome.FAILED, '', '', '无法准备拍照文件');
  }

  try {
    const result = await captureAt(context, camera.CameraPosition.CAMERA_POSITION_BACK, path);
    if (result.resultCode !== 0) {
      try { fs.unlinkSync(path); } catch (_e) { /* ignore */ }
      return failed(PickOutcome.CANCELLED, '', '', '');
    }
    /*
     * saveUri 生效时 resultUri 与它相同；若系统返回了其它 URI，复制回我们的沙箱目标，
     * 保证后续 handleFileList / base64 读取都不依赖媒体库授权。
     */
    const resultUri: string = result.resultUri !== undefined ? result.resultUri : '';
    if (resultUri.length > 0 && resultUri !== fileUri.getUriFromPath(path)) {
      let src: fs.File | undefined = undefined;
      let dst: fs.File | undefined = undefined;
      try {
        src = fs.openSync(resultUri, fs.OpenMode.READ_ONLY);
        dst = fs.openSync(path, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
        fs.copyFileSync(src.fd, dst.fd);
      } catch (e) {
        const err = e as BusinessError;
        hilog.warn(DOMAIN, TAG, '相机结果复制失败：%{public}s', err.message ?? String(e));
        try { fs.unlinkSync(path); } catch (_e) { /* ignore */ }
        return failed(PickOutcome.FAILED, '', name, '读取拍照结果失败');
      } finally {
        if (src !== undefined) { try { fs.closeSync(src); } catch (_e) { /* ignore */ } }
        if (dst !== undefined) { try { fs.closeSync(dst); } catch (_e) { /* ignore */ } }
      }
    }
    let file: fs.File | undefined = undefined;
    try {
      file = fs.openSync(path, fs.OpenMode.READ_ONLY);
      const size: number = fs.statSync(file.fd).size;
      if (size <= 0) {
        try { fs.unlinkSync(path); } catch (_e) { /* ignore */ }
        return failed(PickOutcome.CANCELLED, '', '', '');
      }
      if (size > MAX_ATTACHMENT_BYTES) {
        try { fs.unlinkSync(path); } catch (_e) { /* ignore */ }
        return failed(PickOutcome.TOO_LARGE, '', name,
          `照片 ${formatBytes(size)} 超过端侧附件上限 ${formatBytes(MAX_ATTACHMENT_BYTES)}`);
      }
      const buffer: ArrayBuffer = new ArrayBuffer(size);
      const read: number = fs.readSync(file.fd, buffer);
      const bytes: Uint8Array = new Uint8Array(buffer, 0, read);
      const base64: string = new util.Base64Helper().encodeToStringSync(bytes);
      return {
        outcome: PickOutcome.PICKED,
        uri: fileUri.getUriFromPath(path),
        name: name,
        mediaType: 'image/jpeg',
        bytes: read,
        base64: base64,
        reason: ''
      };
    } finally {
      if (file !== undefined) { try { fs.closeSync(file); } catch (_e) { /* ignore */ } }
    }
  } catch (e) {
    const err = e as BusinessError;
    /* 用户取消在部分系统上表现为 reject（无固定 code）：按取消处理，不弹失败文案。 */
    const msg: string = err.message !== undefined ? err.message : String(e);
    hilog.info(DOMAIN, TAG, 'cameraPicker 结束/取消：%{public}s', msg);
    try { if (created) fs.unlinkSync(path); } catch (_e) { /* ignore */ }
    if (msg.toLowerCase().indexOf('cancel') >= 0) {
      return failed(PickOutcome.CANCELLED, '', '', '');
    }
    return failed(PickOutcome.FAILED, '', name, '无法打开系统相机');
  }
}
