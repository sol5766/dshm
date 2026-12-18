#!/usr/bin/env node
/**
 * 浏览器 ArkWeb 文件队列桥门禁（2026-12-17，反馈 #133）。
 *
 * 固定住 2026-12-17 反馈的根因：ArkTS 写 status/ack 带尾换行，而宿主 readJson 只认 `endsWith('}')`
 * ⇒ 宿主永远读不到心跳与回执。这里同时验证：
 *   · 带/不带尾换行、损坏文件、过期心跳都能被正确区分；
 *   · ack 成功/失败/格式错误都能被消费（不再等到超时）；
 *   · 超时报错包含 mounted/ready/active/available/ack=missing 诊断；
 *   · ArkTS 写入端不再追加 `\n`，两端都带 protocolVersion。
 */
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { create } = require(join(ROOT, 'hostcore/app/dshm-browser-arkweb.cjs'));
const SURFACE = join(ROOT, 'platform/src/main/ets/view/BrowserSurface.ets');
const HOST = join(ROOT, 'hostcore/app/dshm-browser-arkweb.cjs');
const PLUGIN = join(ROOT, 'hostcore/plugins/dshm-tool-browser/lib/index.js');

const problems = [];
function expect(condition, message) {
  if (!condition) problems.push(message);
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCmd(queueDir, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const name = readdirSync(queueDir).find((n) => n.startsWith('cmd-'));
    if (name) return name;
    await sleep(20);
  }
  return '';
}

async function main() {
  const home = mkdtempSync(join(tmpdir(), 'dshm-arkweb-gate-'));
  const queueDir = join(home, 'browser-arkweb');
  mkdirSync(queueDir, { recursive: true });
  const bridge = create({ home });
  try {
    /* 1) 缺失 / 带换行 / 损坏 / 过期状态 */
    const missing = bridge.status();
    expect(missing.available === false && missing.statusReason === 'missing', `缺失 status.json 应报 missing：${JSON.stringify(missing)}`);

    const now = Date.now();
    writeFileSync(join(queueDir, 'status.json'), `${JSON.stringify({
      updatedAt: now, mounted: true, active: false, ready: true, url: 'https://example.com/', title: 'Example', loading: false
    })}\n`);
    const fresh = bridge.status();
    expect(fresh.available === true && fresh.fresh === true, `带尾换行的 status.json 应可读且新鲜：${JSON.stringify(fresh)}`);
    expect(fresh.mounted === true && fresh.ready === true && fresh.active === false, 'status 字段应如实投影');
    expect(fresh.url === 'https://example.com/', 'status url 应保留');

    writeFileSync(join(queueDir, 'status.json'), '{"updatedAt":123');
    const malformed = bridge.status();
    expect(malformed.available === false && malformed.statusReason === 'malformed', `损坏 status.json 应报 malformed：${JSON.stringify(malformed)}`);

    writeFileSync(join(queueDir, 'status.json'), JSON.stringify({ updatedAt: now - 60000, mounted: true, active: true, ready: true }));
    const stale = bridge.status();
    expect(stale.available === false && stale.statusReason === 'stale', `过期 status.json 应报 stale：${JSON.stringify(stale)}`);

    /* 2) ack 成功（带尾换行，模拟旧版 ArkTS）应快速返回，不等超时 */
    writeFileSync(join(queueDir, 'status.json'), JSON.stringify({ updatedAt: Date.now(), mounted: true, active: true, ready: true, url: 'https://example.com/' }));
    const t0 = Date.now();
    const okPromise = bridge.invoke('get_text', {}, 3000);
    const cmdFile = await waitForCmd(queueDir, 2000);
    expect(cmdFile.length > 0, 'invoke 应写入 cmd-*.json');
    const cmd = cmdFile ? JSON.parse(readFileSync(join(queueDir, cmdFile), 'utf8')) : null;
    expect(cmd && cmd.id, 'cmd 文件应能解析且带 id');
    if (cmd) {
      writeFileSync(join(queueDir, `ack-${cmd.id}.json`), `${JSON.stringify({ protocolVersion: 1, id: cmd.id, ok: true, result: { text: 'hello' } })}\n`);
      const result = await okPromise;
      expect(result && result.text === 'hello', `成功 ack 应返回 result：${JSON.stringify(result)}`);
      expect(Date.now() - t0 < 2500, '成功 ack 应在超时前立即返回');
      expect(!existsSync(join(queueDir, `ack-${cmd.id}.json`)), '消费后 ack 文件应被删除');
    }

    /* 3) ack 失败应抛出 ack 内的真实错误 */
    const failPromise = bridge.invoke('screenshot', {}, 3000);
    await sleep(150);
    const cmdFile2 = readdirSync(queueDir).find((n) => n.startsWith('cmd-'));
    const cmd2 = cmdFile2 ? JSON.parse(readFileSync(join(queueDir, cmdFile2), 'utf8')) : null;
    expect(cmd2 && cmd2.tool === 'screenshot', '第二个 cmd 应为 screenshot');
    if (cmd2) {
      writeFileSync(join(queueDir, `ack-${cmd2.id}.json`), `${JSON.stringify({ id: cmd2.id, ok: false, error: '浏览器面未显示，无法截图' })}\n`);
      let failure = '';
      try {
        await failPromise;
      } catch (error) {
        failure = String(error && error.message || error);
      }
      expect(failure.includes('浏览器面未显示'), `失败 ack 应抛出真实原因，实为：${failure}`);
    }

    /* 4) 损坏 ack 应立即报格式错误，而不是等到超时 */
    const badPromise = bridge.invoke('get_text', {}, 3000);
    await sleep(150);
    const cmdFile3 = readdirSync(queueDir).find((n) => n.startsWith('cmd-'));
    const cmd3 = cmdFile3 ? JSON.parse(readFileSync(join(queueDir, cmdFile3), 'utf8')) : null;
    if (cmd3) {
      writeFileSync(join(queueDir, `ack-${cmd3.id}.json`), '{"id":');
    }
    let badMessage = '';
    try {
      await badPromise;
    } catch (error) {
      badMessage = String(error && error.message || error);
    }
    expect(badMessage.includes('回执格式错误'), `损坏 ack 应报回执格式错误，实为：${badMessage}`);
    expect(!badMessage.includes('超时'), `损坏 ack 不应走到超时文案，实为：${badMessage}`);

    /* 5) 缺失 ack 的超时文案需带足诊断字段 */
    let timeoutMessage = '';
    try {
      await bridge.invoke('get_text', {}, 3000);
    } catch (error) {
      timeoutMessage = String(error && error.message || error);
    }
    expect(timeoutMessage.includes('超时'), '缺失 ack 应报超时');
    expect(timeoutMessage.includes('mounted=true') && timeoutMessage.includes('active=true')
      && timeoutMessage.includes('available=true') && timeoutMessage.includes('ack=missing'),
      `超时文案应包含 mounted/active/available/ack=missing：${timeoutMessage}`);

    /* 6) 源码约束：宿主不再用 endsWith('}') 判断；ArkTS 写入不带尾换行并带协议版本 */
    const hostSource = readFileSync(HOST, 'utf8');
    expect(!hostSource.includes("text.endsWith('}')"), '宿主不应再用 endsWith(\'}\') 判断 JSON');
    expect(hostSource.includes('protocolVersion'), '宿主状态/回执应包含 protocolVersion');
    const surfaceSource = readFileSync(SURFACE, 'utf8');
    expect(!/status\.json`[^;]*JSON\.stringify\(status\)\}\s*\\n/.test(surfaceSource), 'ArkTS 写 status.json 不应带尾换行');
    expect(!/ack-\$\{id\}\.json`[^;]*JSON\.stringify\(ack\)\}\s*\\n/.test(surfaceSource), 'ArkTS 写 ack 不应带尾换行');
    expect(surfaceSource.includes('BRIDGE_PROTOCOL_VERSION'), 'ArkTS 应写 protocolVersion');
    const pluginSource = readFileSync(PLUGIN, 'utf8');
    expect(pluginSource.includes('mounted=') && pluginSource.includes('statusReason'), 'browser_status 应输出 mounted/ready/active 与不可用原因');
    expect(pluginSource.includes('当前未显示（active=false）'), '截图隐藏态应有明确可操作提示');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }

  if (problems.length > 0) {
    console.error('check-browser-arkweb-bridge FAILED:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log('check-browser-arkweb-bridge: PASS');
}

main().catch((error) => {
  console.error(error && error.stack || error);
  process.exit(1);
});
