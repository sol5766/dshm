import { FileUtil, getNode, hvigor } from '@ohos/hvigor';
import { hapTasks, OhosAppContext, OhosHapContext, OhosPluginId } from '@ohos/hvigor-ohos-plugin';
import { join } from 'node:path';

// The ArkUI workbench and its existing data directory belong to entry on
// both products. Only the tablet product uses the tablet platform contract.
const node = getNode(__filename);
hvigor.nodesEvaluated(() => {
  const app = hvigor.getRootNode().getContext(OhosPluginId.OHOS_APP_PLUGIN) as OhosAppContext;
  if (app.getCurrentProduct().getProductName() !== 'tablet') return;
  const hap = node.getContext(OhosPluginId.OHOS_HAP_PLUGIN) as OhosHapContext;
  const tablet = FileUtil.readJson5(join(app.getProjectPath(), 'tablet/src/main/module.json5')).module;
  const config = hap.getModuleJsonOpt();
  if (config.module.name !== 'entry' || tablet.name !== 'tablet' ||
      tablet.deviceTypes?.length !== 1 || tablet.deviceTypes[0] !== 'tablet') {
    throw new Error('Unexpected DSHM tablet manifest');
  }
  config.module.deviceTypes = tablet.deviceTypes;
  config.module.requestPermissions = tablet.requestPermissions;
  config.module.abilities = tablet.abilities;
  hap.setModuleJsonOpt(config);
  console.info('[DSHM tablet] native entry with tablet device and permission declarations');
});

export default {
  system: hapTasks,
  plugins: [],
};
