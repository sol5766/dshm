export const JIT_PERMISSION = 'ohos.permission.kernel.ALLOW_WRITABLE_CODE_MEMORY';

const network = ['INTERNET', 'KEEP_BACKGROUND_RUNNING'];
const tools = ['STORE_PERSISTENT_DATA', 'VIBRATE', 'READ_PASTEBOARD'];
/* 2026-12-07：闪控球（受限权限，需 Profile ACL）。三端都声明。 */
/* 2026-12-11：会话防截屏需要 PRIVACY_WINDOW（系统权限，随包声明后由系统校验授权）。 */
const floatingBall = ['USE_FLOAT_BALL', 'PRIVACY_WINDOW'];
const directories = ['READ_WRITE_DOCUMENTS_DIRECTORY', 'READ_WRITE_DOWNLOAD_DIRECTORY', 'READ_WRITE_DESKTOP_DIRECTORY'];
const device = ['MICROPHONE', 'GET_NETWORK_INFO', 'RUNNING_LOCK'];
/* 2026-12-17 复核：CUSTOM_SCREEN_CAPTURE 仅由 entry 的电脑控制实际调用；
   tablet/phone 不启用电脑控制，不声明该 user_grant 权限，避免无功能权限与审核风险。 */
const screenCapture = ['CUSTOM_SCREEN_CAPTURE'];
const largeScreen = ['kernel.ALLOW_WRITABLE_CODE_MEMORY', ...network, 'PREPARE_APP_TERMINATE'];
const largeScreenTools = [...tools, ...directories, ...device, 'WINDOW_TOPMOST'];
/* 2026-12-15：全盘权限评审通过，仅 entry（2in1）声明；tablet/phone 不声明。 */
const entryTools = [...tools, ...directories, 'ACCESS_USER_FULL_DISK', ...device, 'WINDOW_TOPMOST'];
const phone = [...network, 'FILE_ACCESS_PERSIST', ...tools, ...device, ...floatingBall];
const tablet = [...largeScreen, 'FILE_ACCESS_PERSIST', ...largeScreenTools, ...floatingBall, 'DETECT_GESTURE', 'SET_WINDOW_TRANSPARENT'];
/* 2026-12-16：电脑控制 CUA 的辅助操作（CONTROL_DEVICE）仅 entry/2in1：manual_settings 受限权限
   （Profile ACL 已含，AGC eligible 仅 2in1）；截屏权限也只在 entry 声明。 */
const entryOnlyComputerControl = ['CONTROL_DEVICE'];
/* 2026-12-22：PC/2in1 本地应用调测（仅 entry；Release Profile DSHM1222 已含 ACL）。 */
const entryOnlyDevDebug = ['ALLOW_USE_BM', 'LOCAL_DEBUG_OTHER_APPS'];
/* 2026-12-23：经系统 cliManager.execCmd 在 HAP token 下执行 aa/bm（normal/system_grant，无需 ACL）。 */
const entryOnlyCliTool = ['EXEC_PUBLIC_CLI_TOOL'];
const entry = [...largeScreen, 'ALLOW_EXTERNAL_NATIVE_CODE', 'FILE_ACCESS_PERSIST', 'CUSTOM_SANDBOX',
  'kernel.IGNORE_LIBRARY_VALIDATION', 'kernel.EXEMPT_ANONYMOUS_EXECUTABLE_MEMORY', ...entryTools, ...floatingBall,
  'DETECT_GESTURE', ...entryOnlyComputerControl, ...screenCapture, 'SET_WINDOW_TRANSPARENT', ...entryOnlyDevDebug,
  ...entryOnlyCliTool];
const qualify = names => ['ACCESS_NEARLINK', 'DISTRIBUTED_DATASYNC', ...names].map(name => `ohos.permission.${name}`);
export const permissions = { entry: qualify(entry), tablet: qualify(tablet), phone: qualify(phone), hostruntime: [] };

export function assertPermissions(name, module) {
  const actual = (module.requestPermissions ?? []).map(item => item.name).sort();
  const expected = [...permissions[name]].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${name} permission mismatch: ${JSON.stringify(actual)}; expected ${JSON.stringify(expected)}`);
  }
}
