'use strict';

const { spawnSync } = require('node:child_process');
const { join } = require('node:path');

const systemSh = '/system/bin/sh';
const relay = ['/system/bin/toybox', 'env', systemSh];

// 只执行固定探针。选定后走原 subprocess/PTY，绝不拿用户命令试错或重放。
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
  function select() {
    // bin/bash 有时只是 ash 的垫片。确认为 Bash 才在菜单中显示 Bash。
    const bash = join(home, 'bin', 'bash');
    if (ok(probe([bash], 'test -n "$BASH_VERSION" && echo DSHM-BASH-OK'), 'DSHM-BASH-OK')) {
      return { path: bash, argv: [bash], name: 'bash' };
    }
    if (ok(probe([systemSh], 'echo DSHM-SYSTEM-SH-OK'), 'DSHM-SYSTEM-SH-OK')) {
      return { path: systemSh, argv: [systemSh], name: 'sh' };
    }
    if (ok(relayProbe(), 'DSHM-RELAY-SH-OK')) return { path: systemSh, argv: relay, name: 'sh' };
    return null;
  }
  const host = { active: null, relayProbe, install };
  return host;

  function install(ctx, log) {
    const runtime = ctx.subprocess;
    if (host.active || typeof runtime?.spawn !== 'function') return;
    const shell = select();
    if (!shell) {
      log('本机 Shell 探测失败，保留原执行路径');
      return;
    }
    const restore = [];
    function wrap(key, make) {
      if (typeof runtime[key] !== 'function') return;
      const original = runtime[key];
      const wrapped = make(original.bind(runtime));
      runtime[key] = wrapped;
      restore.push(() => {
        if (runtime[key] === wrapped) runtime[key] = original;
      });
    }
    host.active = shell;
    ctx.effect(() => () => {
      for (const undo of restore) undo();
      host.active = null;
    });
    // Agent 的普通单次命令由 dsh-bash-local 统一发出 bash -c。保留原始参数边界、
    // 工作目录、环境、取消信号和输出限制；不改脚本文件、控制管道或其他程序。
    wrap('spawn', spawn => spec => {
      const argv = spec?.argv;
      if (spec?.stdio?.control !== 'pipe' && Array.isArray(argv) &&
          argv.length === 3 && argv[0] === 'bash' && argv[1] === '-c') {
        return spawn({ ...spec, argv: [...shell.argv, '-c', argv[2]] });
      }
      return spawn(spec);
    });
    wrap('terminalEnvironment', () => async signal => {
      signal?.throwIfAborted();
      return { platform: 'posix', defaultShell: shell.path };
    });
    wrap('resolveExecutable', resolve => async (command, env, signal) => {
      signal?.throwIfAborted();
      if (command === shell.path || command === shell.name) return shell.path;
      if (command === 'bash' && shell.name === 'sh') {
        const error = new Error('本机没有可执行的 Bash');
        error.name = 'SubprocessExecutableNotFoundError';
        throw error;
      }
      return resolve(command, env, signal);
    });
    wrap('spawnTerminal', launch => spec => {
      if (spec?.argv?.[0] !== shell.path) return launch(spec);
      return launch({ ...spec, argv: [...shell.argv, ...spec.argv.slice(1)] });
    });
    log(`UML 资产缺失，使用本机 ${shell.name}（${shell.argv.join(' ')}），只支持用户终端及完全访问命令`);
  }
}

module.exports = { createHostShell };
