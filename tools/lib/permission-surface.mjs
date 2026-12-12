export const JIT_PERMISSION = 'ohos.permission.kernel.ALLOW_WRITABLE_CODE_MEMORY';

const network = ['INTERNET', 'KEEP_BACKGROUND_RUNNING'];
const tools = ['STORE_PERSISTENT_DATA', 'VIBRATE', 'READ_PASTEBOARD'];
/* 2026-12-07：闪控球（受限权限，需 Profile ACL）。三端都声明。 */
/* 2026-12-11：会话防截屏需要 PRIVACY_WINDOW（系统权限，随包声明后由系统校验授权）。 */
const floatingBall = ['USE_FLOAT_BALL', 'PRIVACY_WINDOW'];
const directories = ['READ_WRITE_DOCUMENTS_DIRECTORY', 'READ_WRITE_DOWNLOAD_DIRECTORY', 'READ_WRITE_DESKTOP_DIRECTORY'];
const device = ['MICROPHONE', 'GET_NETWORK_INFO', 'RUNNING_LOCK'];
const largeScreen = ['kernel.ALLOW_WRITABLE_CODE_MEMORY', ...network, 'PREPARE_APP_TERMINATE'];
const largeScreenTools = [...tools, ...directories, ...device, 'WINDOW_TOPMOST'];
const phone = [...network, 'FILE_ACCESS_PERSIST', ...tools, ...device, ...floatingBall];
const tablet = [...largeScreen, 'FILE_ACCESS_PERSIST', ...largeScreenTools, ...floatingBall];
const entry = [...largeScreen, 'ALLOW_EXTERNAL_NATIVE_CODE', 'FILE_ACCESS_PERSIST', 'CUSTOM_SANDBOX',
  'kernel.IGNORE_LIBRARY_VALIDATION', 'kernel.EXEMPT_ANONYMOUS_EXECUTABLE_MEMORY', ...largeScreenTools, ...floatingBall];
const qualify = names => names.map(name => `ohos.permission.${name}`);
export const permissions = { entry: qualify(entry), tablet: qualify(tablet), phone: qualify(phone), hostruntime: [] };

export function assertPermissions(name, module) {
  const actual = (module.requestPermissions ?? []).map(item => item.name).sort();
  const expected = [...permissions[name]].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${name} permission mismatch: ${JSON.stringify(actual)}; expected ${JSON.stringify(expected)}`);
  }
}
