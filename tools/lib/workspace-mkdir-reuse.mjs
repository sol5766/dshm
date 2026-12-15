import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const workspaceBeforeMkdirReuseSha256 =
  'f9ab98d099f801bebfbfcdab33c96e1e845c456e6fd8150cc58b37ecf505c347';

export const workspaceRc2BeforeMkdirReuseSha256 =
  'cf3dde8e84104bd553fcddf717f0d231137b17c70eb357bd03919e8f8f40c256';

const anchor = '\tasync openUnit(descriptor) {\n\t\tawait mkdir(this.root, {\n\t\t\trecursive: true,\n\t\t\tmode: 448\n\t\t});';
const replacement = `\tasync openUnit(descriptor) {
\t\tconst root = this.root;
\t\tconst home = process.env.DSHM_HOME;
\t\tconst trustedWorkbenchRoot = process.env.DSHM_PLATFORM === "ohos" &&
\t\t\tprocess.env.DSHM_PROFILE === "ondevice" && process.env.DSHM_DEVICE_FORM === "desktop" &&
\t\t\tprocess.env.DSHM_WORKBENCH_STARTUP === "1" && home && root === join(home, "storages") &&
\t\t\ttypeof globalThis[dshmAuthorityWriterKey]?.retireWorkspaceWrites === "function" &&
\t\t\t(descriptor.name === "workspace" || descriptor.name === "schedule" || descriptor.name === "session_projcache");
\t\tif (trustedWorkbenchRoot) {
\t\t\tconst active = this.dshmPendingRoot;
\t\t\tif (active?.root === root) {
\t\t\t\ttry {
\t\t\t\t\tawait active.task;
\t\t\t\t} catch (_) {
\t\t\t\t\t// An overlapping opener keeps its own attempt if the first one failed.
\t\t\t\t\tawait mkdir(root, { recursive: true, mode: 448 });
\t\t\t\t}
\t\t\t} else {
\t\t\t\tconst pending = { root, task: mkdir(root, { recursive: true, mode: 448 }) };
\t\t\t\tthis.dshmPendingRoot = pending;
\t\t\t\ttry {
\t\t\t\t\tawait pending.task;
\t\t\t\t} finally {
\t\t\t\t\tif (this.dshmPendingRoot === pending) this.dshmPendingRoot = undefined;
\t\t\t\t}
\t\t\t}
\t\t} else {
\t\t\tawait mkdir(this.root, {
\t\t\t\trecursive: true,
\t\t\t\tmode: 448
\t\t\t});
\t\t}`;

export function addWorkspaceMkdirReuse(source) {
  const observed = createHash('sha256').update(source).digest('hex');
  assert.ok(observed === workspaceBeforeMkdirReuseSha256 || observed === workspaceRc2BeforeMkdirReuseSha256,
    'Workspace mkdir reuse requires the finalized authority writer');
  const text = String(source);
  assert.equal(text.split(anchor).length, 2, 'Unexpected workspace writer mkdir anchor');
  return text.replace(anchor, () => replacement);
}
