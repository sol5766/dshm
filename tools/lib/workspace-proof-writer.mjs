import { createHash } from 'node:crypto';

export const workspaceB71Sha256 = '39e6857f984570267a96fc52c08c04e520b15c322336f6f95838554f6ce16dec';
export const workspaceV11Sha256 = '8b460398039cea2e95b64672a4a92dcd64a6e2b6158ab72c20e954f9ded92a54';

export const workspaceRc2V11Sha256 = '45bf65506feba2bde49ef11032c2eba6e6a03f9a04dae6cd04a02f94295fcd88';

function edit(source, before, after) {
  if (source.split(before).length !== 2) {
    throw new Error(`Workspace proof writer expected one V11 anchor: ${before}`);
  }
  return source.replace(before, () => after);
}

/** Add the proof notification to an already verified V11 workspace module. */
export function addWorkspaceProofWriter(source) {
  const observed = createHash('sha256').update(source).digest('hex');
  if (observed !== workspaceV11Sha256 && observed !== workspaceRc2V11Sha256) {
    throw new Error(`Workspace proof writer expected V11 SHA-256 ${workspaceV11Sha256} or ${workspaceRc2V11Sha256}, found ${observed}`);
  }
  let text = String(source);
  text = edit(text, '    const result = await write(beforeAuthorityWrite);',
    '    const result = await write(beforeAuthorityWrite, lease);');
  text = edit(text, 'async function writeAtomic(path, data, beforeAuthorityWrite) {',
    'async function writeAtomic(path, data, beforeAuthorityWrite, workspaceLease) {');
  text = edit(text, '\t\tbeforeAuthorityWrite?.();\n\t\tawait rename(tmp, path);',
    '\t\tif (workspaceLease !== undefined) {\n' +
    '\t\t\ttry {\n' +
    '\t\t\t\tconst stage = workspaceLease.stageWorkspaceWrite;\n' +
    '\t\t\t\tif (typeof stage === "function") await Reflect.apply(stage, workspaceLease, [tmp, data]);\n' +
    '\t\t\t} catch (_proofUnavailable) {\n' +
    '\t\t\t\t// Failure to stage a proof leaves the ordinary atomic write in charge.\n' +
    '\t\t\t}\n' +
    '\t\t}\n' +
    '\t\tbeforeAuthorityWrite?.();\n\t\tawait rename(tmp, path);');
  return edit(text,
    'dshmWithAuthorityWriter("workspace", this.path, "publish", (mark) => writeAtomic(this.path, data, mark))',
    'dshmWithAuthorityWriter("workspace", this.path, "publish", (mark, lease) => writeAtomic(this.path, data, mark, lease))');
}
