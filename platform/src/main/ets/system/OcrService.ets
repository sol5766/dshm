/**
 * 图片文字识别（Core Vision Kit · textRecognition，2026-12-07）。
 *
 * 相册选一张图 → PixelMap → 端侧 OCR → 纯文本。由壳层的 platformOcrStart 桥调用，
 * 结果经 runJavaScript 回传给「悬浮球」面板展示/复制。取消或失败返回空串。
 */
import { image } from '@kit.ImageKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { textRecognition } from '@kit.CoreVisionKit';
import { fileIo as fs } from '@kit.CoreFileKit';

export class OcrService {
  /** 选图并识别；用户取消返回空串，识别异常交给调用方。 */
  static async pickAndRecognize(): Promise<string> {
    const picker = new photoAccessHelper.PhotoViewPicker();
    const options: photoAccessHelper.PhotoSelectOptions = {
      MIMEType: photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE,
      maxSelectNumber: 1,
    };
    const result: photoAccessHelper.PhotoSelectResult = await picker.select(options);
    const uris: string[] = result.photoUris ?? [];
    if (uris.length === 0) return '';
    const file = fs.openSync(uris[0], fs.OpenMode.READ_ONLY);
    try {
      const source = image.createImageSource(file.fd);
      try {
        const pixelMap = await source.createPixelMap();
        try {
          const info: textRecognition.VisionInfo = { pixelMap: pixelMap };
          const config: textRecognition.TextRecognitionConfiguration = {
            isDirectionDetectionSupported: false,
          };
          const data: textRecognition.TextRecognitionResult = await textRecognition.recognizeText(info, config);
          return data.value ?? '';
        } finally {
          // 释放异常不能覆盖识别结果，也不能中断外层资源清理。
          try { await pixelMap.release(); } catch (e) { console.warn('OCR PixelMap 释放失败'); }
        }
      } finally {
        try { await source.release(); } catch (e) { console.warn('OCR ImageSource 释放失败'); }
      }
    } finally {
      fs.closeSync(file);
    }
  }
}
