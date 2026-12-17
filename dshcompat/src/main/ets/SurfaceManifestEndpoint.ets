import { ArgsShape, DshEndpoint } from './CompatTypes';

export const SURFACE_MANIFEST_ENDPOINT: string = 'dshmSurface/manifest';

/** DSHM core extension. Upstream compatibility tables remain generated from upstream descriptors. */
export const DSHM_SURFACE_MANIFEST_DESCRIPTOR: DshEndpoint = {
  id: '@deepseek-ai/dshm-surface-manifest#dshmSurface/manifest',
  ns: 'dshmSurface',
  method: 'manifest',
  shape: ArgsShape.NONE,
  params: [],
  stream: false,
  cancellable: false,
  source: 'hostcore/plugins/dshm-surface-manifest/lib/index.js',
  capability: '',
  capabilities: []
};