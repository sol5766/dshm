/**
 * 问题反馈（本地脱敏日志 + 飞书共享表单）契约。
 *
 * 面板只抓取本地日志并打开飞书表单，由用户自己填写问题描述、设备机型、系统版本
 * 并上传日志文件：
 *   https://my.feishu.cn/share/base/form/shrcnEf3XifGs9zEmw6lczQ2rDr
 *
 * 日志固定带上：版本、系统信息、环境、工具、插件情况、最近日志
 * （统一脱敏 token/cookie/密钥等），且只保存在本地。
 */
export const FEISHU_FEEDBACK_FORM_URL: string =
  'https://my.feishu.cn/share/base/form/shrcnEf3XifGs9zEmw6lczQ2rDr';

export interface FeedbackDefaults {
  deviceModel: string;
  osVersion: string;
  appVersion: string;
  coreVersion: string;
  formUrl: string;
}

export interface FeedbackReportPreview {
  ok: boolean;
  message: string;
  name: string;
  reportId: string;
  sizeBytes: number;
  localPath: string;
  sections: string[];
  generatedAt: string;
}

export interface FeedbackControllerApi {
  loadDefaults(): FeedbackDefaults;
  prepareReport(): Promise<FeedbackReportPreview>;
  formUrl(): string;
}

export function emptyFeedbackPreview(): FeedbackReportPreview {
  return {
    ok: false,
    message: '',
    name: '',
    reportId: '',
    sizeBytes: 0,
    localPath: '',
    sections: [],
    generatedAt: '',
  };
}
