import { fileIo as fs } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { getNumber, getRecord, getString, parseJson } from 'connection';
import { CoreStore } from 'hostruntime';
import direct, { StorageBindingConfigPath } from 'libdshdirect.so';
import { BundledStorageAuthority } from './BundledStorageAuthority';
import { DesktopStorageBinding, desktopStorageBindingScope, readDesktopStorageBinding } from './DesktopStorageBindingReceipt';
import { StorageConfigDefinition, StorageConfigFileStamp, StorageConfigIo, StorageConfigScope, StorageConfigSnapshot,
  parseStorageConfigDefinition, readColdStorageConfigGeneration, recheckColdStorageConfigWitnesses }
  from './DesktopStorageConfigGeneration';

const POLICY_FILE: string = 'resources/app/dshm-storage-binding-policy.json';
const POLICY_MAX_BYTES: number = 32768;
const SHA256: RegExp = new RegExp('^[a-f0-9]{64}$');

export interface DesktopStorageBindingPolicy {
  readonly launcherSha256: string;
  readonly configuration: StorageConfigDefinition;
}

export class DesktopStartupStorageBinding {
  readonly receipt: DesktopStorageBinding;
  private readonly config: StorageConfigSnapshot;
  private readonly cwd: string;
  private readonly io: StorageConfigIo;

  constructor(receipt: DesktopStorageBinding, config: StorageConfigSnapshot, cwd: string, io: StorageConfigIo) {
    this.receipt = receipt;
    this.config = config;
    this.cwd = cwd;
    this.io = io;
  }

  stillCurrent(): boolean {
    return direct.readStorageBindingWorkingDirectory() === this.cwd && recheckColdStorageConfigWitnesses(this.config, this.io);
  }
}

export async function readBundledStorageBindingPolicy(resourceDir: string): Promise<DesktopStorageBindingPolicy | undefined> {
  try {
    const file: string = resourceDir + '/' + POLICY_FILE;
    const stat: fs.Stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size <= 0 || stat.size > POLICY_MAX_BYTES) { return undefined; }
    const policy: Object | undefined = parseJson(await fs.readText(file, { length: POLICY_MAX_BYTES }));
    const launcherSha256: string = getString(policy, 'launcherSha256') ?? '';
    const configuration: StorageConfigDefinition | undefined = parseStorageConfigDefinition(getRecord(policy, 'configuration'));
    if (getNumber(policy, 'version') !== 1 || !SHA256.test(launcherSha256) ||
      configuration === undefined) { return undefined; }
    return { launcherSha256: launcherSha256, configuration: configuration };
  } catch (_) {
    return undefined;
  }
}

class DesktopStorageConfigIo implements StorageConfigIo {
  directoryIdentity(path: string): string | undefined {
    return direct.stampStorageBindingConfigDirectory(path);
  }

  inspect(path: string, readMode: string): StorageConfigFileStamp | undefined {
    const inspected: StorageBindingConfigPath | undefined = direct.inspectStorageBindingConfigPath(path, readMode === 'document');
    if (inspected === undefined) { return undefined; }
    const stamp: StorageConfigFileStamp = { state: inspected.state, identity: inspected.identity, size: inspected.size };
    return stamp;
  }

  async readStableDocument(path: string, prior: StorageConfigFileStamp, maximum: number): Promise<ArrayBuffer | undefined> {
    return direct.readStorageBindingConfigDocument(path, prior.identity, maximum);
  }

  async sha256(bytes: Uint8Array): Promise<string | undefined> {
    try {
      const digest: cryptoFramework.Md = cryptoFramework.createMd('SHA256');
      const input: cryptoFramework.DataBlob = { data: bytes };
      await digest.update(input);
      const output: Uint8Array = (await digest.digest()).data;
      let hex: string = '';
      for (let index: number = 0; index < output.length; index++) {
        hex += output[index].toString(16).padStart(2, '0');
      }
      return hex;
    } catch (_) {
      return undefined;
    }
  }
}

export async function readDesktopStartupStorageBinding(dataDir: string, origin: string, capability: BundledStorageAuthority,
  policy: DesktopStorageBindingPolicy): Promise<DesktopStartupStorageBinding | undefined> {
  try {
    const store: CoreStore = new CoreStore(dataDir);
    const home: string = store.homeDir();
    if (direct.readDirectBindingReceipt(home) === undefined) { return undefined; }
    const cwd: string | undefined = direct.readStorageBindingWorkingDirectory();
    if (cwd === undefined) { return undefined; }
    const configuration: StorageConfigDefinition = policy.configuration;
    const profile: string = configuration.defaultProfile;
    const coreDigest: string = capability.identity.substring('sha256:'.length);
    const io: DesktopStorageConfigIo = new DesktopStorageConfigIo();
    const scope: StorageConfigScope = {
      kind: configuration.kind, profile: profile, origin: origin, home: home, appFiles: dataDir,
      core: store.coreDir(capability.version), cwd: cwd, profileDirectory: home + '/' + configuration.profileRelative,
      coreArchiveSha256: coreDigest, launcherSha256: policy.launcherSha256, overlayPaths: [],
    };
    const config: StorageConfigSnapshot | undefined = await readColdStorageConfigGeneration(scope, configuration, io);
    const scopeKey: string | undefined = desktopStorageBindingScope(dataDir, profile, origin);
    if (config === undefined || scopeKey === undefined) { return undefined; }
    const receipt: DesktopStorageBinding | undefined = readDesktopStorageBinding(home, scopeKey, coreDigest, config.generation);
    if (receipt === undefined) { return undefined; }
    return new DesktopStartupStorageBinding(receipt, config, cwd, io);
  } catch (_) {
    return undefined;
  }
}
