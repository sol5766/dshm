// HSP 模块：端侧核心运行层（核心版本仓库与激活事务 / 端侧 profile / 插件清单 / 运行时载体接口）。
// 零 UI 依赖、零上游业务知识——上游事实仍只允许出现在 dshcompat（见 D5 §1）。
import { hspTasks } from '@ohos/hvigor-ohos-plugin';

// 可选的 Node 快照必须与实际打包的库逐字节匹配。校验留在构建机，避免手机每次冷启动读完整个库。
require('../tools/node-runtime/startup-snapshot.cjs').verify(__dirname);

export default {
  system: hspTasks /* Built-in plugin of Hvigor. It cannot be modified. */,
  plugins: [] /* Custom plugin to extend the functionality of Hvigor. */,
};
