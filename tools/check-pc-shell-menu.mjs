import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { createHostShell } from '../hostcore/app/host-shell.cjs';
import * as plugin from '../hostcore/plugins/dshm-vm-bash/lib/index.js';
import rows from '../hostcore/app/dshm-user-rows.js';

const root = new URL('../', import.meta.url);
const recipe = JSON.parse(readFileSync(new URL('hostcore/core-recipe.json', root)));
const core = createRequire(process.env.DSHM_CORE_DIR ? join(process.env.DSHM_CORE_DIR, 'package.json')
  : new URL(`dist/core/work/dsh-core-${recipe.coreVersion}/package.json`, root));
const { TerminalController } = await import(pathToFileURL(core.resolve('@deepseek-ai/dsh-api-terminal-controller')));
const sidebar = core.resolve('@deepseek-ai/dsh-client-ui-sidebar-terminal/client');
const yaml = core('js-yaml');
// Read Cordis expressions as inert strings.
const schema = yaml.DEFAULT_SCHEMA.extend(new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar' }));
const dir = mkdtempSync(join(tmpdir(), 'shell-menu-'));
const patch = join(dir, 'cordis.patch.yml');
const realGuest = process.argv.includes('--guest');
delete process.env.DSHM_NATIVE_TERMINAL_ONLY;
try {
  for (const native of [true, false]) {
    process.env.DSHM_PLATFORM = 'ohos';
    process.env.DSHM_ENTRY_MODULE = native ? 'entry' : 'tablet';
    process.env.DSHM_BASH_EXECUTABLE = native ? '/usr/bin/zsh' : '';
    globalThis.__DSHM_HOST_SHELL__ = createHostShell(dir, file => native && file === '/usr/bin/zsh'
      ? { status: 0, stdout: 'DSHM-ZSH-OK' } : { status: 1 });
    writeFileSync(patch, readFileSync(new URL('hostcore/profile/ondevice/cordis.patch.yml', root)));
    rows.composeUserRows(dir);
    const config = yaml.load(readFileSync(patch, 'utf8'), { schema }).find(row => row.id === 'terminal-controller').config;
    const controller = Object.create(TerminalController.prototype);
    controller.config = config;
    const bash = native ? '/sandbox/bin/bash' : '/bin/bash';
    const sh = native ? '/usr/bin/sh' : '/bin/sh';
    const subprocess = {
      terminalEnvironment: () => ({ defaultShell: sh }),
      resolveExecutable(command) {
        if (command === 'bash') return bash;
        if (command === 'sh' || command === sh) return sh;
        assert.ok(native && command === '/usr/bin/zsh');
        return command;
      },
    };
    if (native) {
      subprocess.spawn = () => assert.fail('unexpected command');
      subprocess.spawnTerminal = async spec => spec;
      plugin.apply({ subprocess, effect() {} });
    } else if (realGuest) {
      Object.assign(process.env, { DSHM_PLATFORM: 'ohos', DSHM_PUBLIC_DOWNLOAD: dir,
        DSHM_VM_DIR: join(dir, 'vm'), DSHM_UML_PREWARM: 'off',
        DSHM_VM_LIBS: new URL('hostruntime/libs/arm64-v8a', root).pathname,
        DSHM_VM_RESFILE: new URL('hostruntime/src/main/resources/resfile/vm', root).pathname });
      subprocess.spawn = subprocess.spawnTerminal = () => assert.fail('unexpected host execution');
      plugin.apply({ subprocess, effect() {} });
    }
    controller.execution = () => ({ workingDirectory: { ensure: () => dir }, subprocess });
    let guide, injected, menu, opened;
    const states = []; let cursor, pending;
    const jsx = (type, props) => { if (type === 'Menu') menu = props; return props; };
    const react = { lazy: () => {}, useCallback: fn => fn, useState(initial) {
      const index = cursor++;
      states[index] ??= initial;
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    }, useEffect(effect) { effect(); } };
    const ctx = { locale: { bind: () => String }, shortcuts: {},
      effect(fn, name) { if (name === 'ui-sidebar-terminal.guide') fn(); },
      slots: { inject: (_, fn) => fn(), register(slot, component) { guide = component; injected = slot.inject('session'); } },
      webTerminals: { selectShell() {}, launchShells(session, signal) {
        pending = controller.shells(session, signal).then(shells => ({shells, selectedShell: shells[0].path}));
        return pending;
      } },
    };
    runInNewContext(readFileSync(sidebar, 'utf8'), { AbortController, window: { __ModuleLoader__: { load(module) {
      module.factory(id => id === 'react' ? react : id === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : { Menu: 'Menu' }).apply(ctx);
    } } } });
    const render = () => { cursor = 0; guide({ ...injected, t: String, useShortcuts: () => undefined,
      useTabInfo: () => ({ tab: { actions: { openTab: (_, options) => { opened = options.params; } } } }) }); };
    render(); menu.anchor.onClick(); render(); await pending; render();
    const items = Array.from(menu.items, item => [item.label, item.id]);
    assert.deepEqual(items, native ? [['zsh', '/usr/bin/zsh'], ['bash', bash], ['sh', sh]] : [['sh', sh], ['bash', bash]]);
    assert.equal(menu.selectedId, items[0][1]);
    menu.onSelect(items.find(([name]) => name === 'bash')[1]);
    const launch = await controller.userLaunch({ id: 'session' }, opened, new AbortController().signal);
    assert.deepEqual(launch.argv, [bash, '-i']);
    if (native) {
      const preferred = await controller.userLaunch({ id: 'session' }, {}, new AbortController().signal);
      assert.deepEqual((await subprocess.spawnTerminal(preferred)).argv, ['/usr/bin/zsh', '-i']);
      assert.deepEqual((await subprocess.spawnTerminal(launch)).argv, [bash, '-i']);
    }
    if (realGuest && !native) {
      const terminal = await subprocess.spawnTerminal({ ...launch, cwd: dir });
      let output = '';
      terminal.output.on('data', chunk => { output += chunk.toString(); });
      const command = async (text, timeoutMs = 45000) => {
        output = '';
        let timer;
        try {
          await Promise.race([terminal.write(text + '\r'), new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`guest command exceeded ${timeoutMs}ms`)), timeoutMs);
          })]);
          return output;
        } catch (error) {
          await plugin.shutdown();
          throw error;
        } finally { clearTimeout(timer); }
      };
      try {
        assert.match(await command('a=(one two); printf "guest=%s\\n" "${a[1]}"'), /\r\nguest=two\r\n/);
        assert.match(await command('pwd'), new RegExp('\\r\\n' + dir + '\\r\\n'));
        await command(`mkdir -p node_modules/.bin; printf '%s\\n' '#!/bin/sh' 'printf "local=%s\\n" "$1"' > node_modules/.bin/r21; chmod +x node_modules/.bin/r21`);
        assert.match(await command('npx r21 "two words"'), /\r\nlocal=two words\r\n/);
        const start = performance.now();
        assert.match(await command('npx dshm-round21-absent', 5000), /offline guest[^\r\n]+[\s\S]*\[exit 1\]/);
        assert.ok(performance.now() - start < 5000, 'offline npx exceeded 5 seconds');
        assert.match(await command('npx r21 again'), /\r\nlocal=again\r\n/);
      } finally { await terminal.terminate(); }
    }
    console.log(native ? 'PC' : 'UML', JSON.stringify(items), launch.argv);
  }
  process.env.DSHM_BASH_EXECUTABLE = '/usr/bin/zsh';
  process.env.DSHM_CORE_DIR = dirname(core.resolve('./package.json'));
  const seed = readFileSync(new URL('hostcore/profile/ondevice/cordis.patch.yml', root));
  const custom = { id: 'terminal-controller', config: { shellCandidates: ['fish'], maxTerminals: 3 } };
  let previous = yaml.dump([custom]);
  for (let boot = 0; boot < 2; boot++) {
    writeFileSync(patch, seed);
    rows.composeUserRows(dir, { prevPatchText: previous });
    previous = readFileSync(patch, 'utf8');
    const overrides = yaml.load(previous, { schema }).filter(row => row.id === custom.id);
    assert.equal(overrides.length, 2);
    assert.deepEqual(overrides.at(-1), custom);
  }
} finally { await plugin.shutdown(); rmSync(dir, { recursive: true, force: true }); }
