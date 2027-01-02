import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

// 只恢复 Node 内置环境。签名 HSP 内的库、blob 和清单在打包前一起校验。
// 禁止把沙箱、插件目录或环境变量里的路径交给 --snapshot-blob。
interface SnapshotManifest {
  sha256: string;
  size: number;
  flags: string[];
}

export function prepareNodeSnapshot(argv: string[], moduleName: string, safeMode: boolean,
  resources: string, files: string, port: number): string {
  if (moduleName !== 'phone' || safeMode || argv[0] !== '--jitless' || !resources || !files) {
    return '';
  }
  const dir: string = resources + '/node-startup';
  const blob: string = dir + '/phone.blob';
  try {
    if (!fs.accessSync(blob)) {
      return '';
    }
    const meta = JSON.parse(fs.readTextSync(dir + '/phone.json')) as SnapshotManifest;
    if (!/^[a-f0-9]{64}$/.test(meta.sha256) || fs.statSync(blob).size !== meta.size ||
      JSON.stringify(argv.slice(0, -1)) !== JSON.stringify(meta.flags)) {
      return '';
    }
    // V8 在进入 JS 前就可能终止进程，不能在同一进程重试 node::Start。
    // 未成功监听时保留标记，此后该端口跳过这份快照，换快照后再试。
    const pending: string = files + '/.node-startup-' + port + '-' + meta.sha256;
    if (fs.accessSync(pending)) {
      hilog.warn(0x0000, 'DSHM-Node', '跳过尚未确认启动成功的 Node 快照');
      return '';
    }
    fs.mkdirSync(pending);
    argv.splice(argv.length - 1, 0, '--snapshot-blob=' + blob);
    hilog.info(0x0000, 'DSHM-Node', '启用随包 Node 启动快照');
    return pending;
  } catch (_) {
    return '';
  }
}

export function confirmNodeSnapshot(pending: string): void {
  if (pending.length > 0) {
    try {
      fs.rmdirSync(pending);
    } catch (_) {
      hilog.warn(0x0000, 'DSHM-Node', '无法清除 Node 快照启动标记');
    }
  }
}
