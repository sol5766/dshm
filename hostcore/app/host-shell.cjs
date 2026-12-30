'use strict';

const { spawnSync } = require('node:child_process');
const { join } = require('node:path');

const systemSh = '/system/bin/sh';
const relay = ['/system/bin/toybox', 'env', systemSh];

// 只执行固定探针。不可用时不重放用户命令，也不永久缓存随包工具解压前的结果。
function createHostShell(home, spawn = spawnSync) {
  function probe([file, ...args], script) {
    try {
      return spawn(file, [...args, '-c', script], { encoding: 'utf8', timeout: 1000, maxBuffer: 4096 });
    } catch (error) {
      return { error };
    }
  }
  const ok = (result, marker) => !result.error && result.status === 0 && result.stdout?.trim() === marker;
  let cachedRelay;
  const relayProbe = () => cachedRelay ??= probe(relay, 'echo DSHM-RELAY-SH-OK');

  function nativeShell() {
    // bin/bash 可能只是 ash 垫片。检查解释器版本、管道和外部工具能否实际运行。
    const candidates = [join(home, 'bin', 'bash'), '/usr/bin/bash', '/system/bin/bash'];
    if (process.env.DSHM_BASH_EXECUTABLE === '/usr/bin/zsh') candidates.unshift('/usr/bin/zsh');
    else candidates.push('/usr/bin/zsh');
    for (const path of candidates) {
      const name = path.endsWith('/zsh') ? 'zsh' : 'bash';
      const version = name.toUpperCase();
      const marker = `DSHM-${version}-OK`;
      const script = `test -n "$${version}_VERSION" && printf "%s\\n" ${marker} | grep -Fx ${marker}`;
      if (ok(probe([path], script), marker)) return { name, path, argv: [path] };
    }
    return null;
  }

  function fallbackShell() {
    if (ok(probe([systemSh], 'echo DSHM-SYSTEM-SH-OK'), 'DSHM-SYSTEM-SH-OK')) {
      return { name: 'sh', path: systemSh, argv: [systemSh] };
    }
    if (ok(relayProbe(), 'DSHM-RELAY-SH-OK')) return { name: 'sh', path: systemSh, argv: relay };
    return null;
  }

  return { nativeShell, fallbackShell, relayProbe, route: null };
}

module.exports = { createHostShell };
