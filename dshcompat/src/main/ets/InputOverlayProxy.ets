/**
 * 原生输入覆盖层（`conversation.input.overlay` / `conversation.input.right`）代理对象。
 * 与 dshcompat methodList 登记的方法一一对应；两端签名必须保持一致。
 */

/** 右槽独立提交：暂存附件的安全外形（按回执引用，不含本体字节）。 */
export interface InputRightSubmitAttachment {
  receiptId: string;
  name: string;
  bytes: number;
  mediaType: string;
}

/** 右槽独立提交：引用片段的安全外形。 */
export interface InputRightSubmitReference {
  start: number;
  end: number;
  kind: string;
  label: string;
}

/** 右槽独立提交的整包载荷：本次一并发出的暂存附件与引用片段。 */
export interface InputRightSubmitPayload {
  attachments: InputRightSubmitAttachment[];
  references: InputRightSubmitReference[];
}

/** 载荷 JSON 文本上限（字符数）。 */
export const INPUT_RIGHT_PAYLOAD_MAX_CHARS: number = 8192;
/** 单次独立提交允许携带的附件条数上限。 */
export const INPUT_RIGHT_PAYLOAD_MAX_ATTACHMENTS: number = 32;
/** 单次独立提交允许携带的引用片段条数上限。 */
export const INPUT_RIGHT_PAYLOAD_MAX_REFERENCES: number = 32;

/** methodList 登记的代理方法；契约之外不得新增公开方法。 */
export const INPUT_OVERLAY_PROXY_METHODS: string[] = [
  'captureInputOverlay',
  'insertInputOverlayText',
  'captureInputRightAction',
  'submitInputRightAction',
  'setInputRightPreedit'
];

/** 输入覆盖层代理：捕获一次性插入/右槽动作令牌，提交时逐项回比。 */
export interface InputOverlayProxy {
  /** 捕获当前输入区令牌；空串表示当前不允许插入。 */
  captureInputOverlay(): string;
  /** 一次性把捕获区间替换为给定文本；任何前置条件变化都返回 false。 */
  insertInputOverlayText(snapshot: string, text: string): boolean;
  /** 捕获当前右槽动作令牌；空串表示当前不允许提交。 */
  captureInputRightAction(): string;
  /**
   * 右槽独立提交。旧调用方只传 `snapshot`/`text` 仍然成立；第三个参数是可选的整包载荷
   * JSON，携带本次一并发出的暂存附件与引用片段。畸形、超限或缺字段一律拒发，不改动
   * 宿主侧草稿与附件。
   */
  submitInputRightAction(snapshot: string, text: string, payloadJson?: string): boolean;
  /**
   * 合成预编辑态测试桥（QA 验证用）：native 输入组字态通常由 IME 私有持有，
   * 页面无法伪造；本方法只切换输入区右键动作捕获/提交的预编辑拒发标记，
   * 不写入草稿、不发送消息。active=false 恢复后需重新捕获令牌再提交。
   */
  setInputRightPreedit(active: boolean): boolean;
}
