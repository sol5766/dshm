import { createHash } from 'node:crypto';

// Collect from the final ZIP stream, after all package rewrites and omissions.
// Never include profiles, user plugins or arbitrary package.json fixtures.
const packagePath = /^(?:node_modules\/(?:@[\w.-]+\/)?[\w-][\w.-]*\/)+package\.json$/;
export function bundledManifests() {
  const entries = [];
  return {
    add(relative, bytes) {
      if (relative.endsWith('/package.json') && bytes.length <= 65536 && packagePath.test(relative)) {
        entries.push([relative, bytes.toString('utf8')]);
      }
    },
    encode() {
      const body = Buffer.from(JSON.stringify(entries));
      const digest = createHash('sha256').update(body).digest();
      return Buffer.concat([digest, body]);
    },
  };
}
