#!/usr/bin/env node
/**
 * 无设备测试：webcompute 的队列 + loopback 页面协议。
 *
 * 不启动 DSH、不需要 ArkWeb、不需要 HAP。它模拟"计算页"的行为：
 * 先发一个 /next 长轮询，再 enqueue 任务，收到任务后 POST /result。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWebComputeService } from '../hostcore/plugins/dshm-webcompute/lib/server.mjs';

const dir = mkdtempSync(join(tmpdir(), 'dshm-webcompute-'));
const service = createWebComputeService({ homeDir: dir });
await service.start();

const info = service.info();
const ready = JSON.parse(readFileSync(join(dir, 'webcompute-ready.json'), 'utf8'));
assert.equal(ready.port, info.port);
assert.equal(ready.token, info.token);
assert.ok(ready.url.includes('token=' + info.token));

const base = `http://127.0.0.2:${info.port}`;
const tokenQuery = `?token=${encodeURIComponent(info.token)}`;

// 1) The page starts its long poll; the host must hold it.
const nextPromise = fetch(base + '/next' + tokenQuery);
await new Promise((resolve) => setTimeout(resolve, 150));

// 2) Enqueue a job. The waiting /next must deliver it.
const runPromise = service.run('console.log("hi"); return 42;', 2000);
const nextResponse = await nextPromise;
assert.equal(nextResponse.status, 200);
const job = await nextResponse.json();
assert.equal(typeof job.id, 'string');
assert.match(job.code, /return 42/);
assert.equal(job.timeout_ms, 2000);

// 3) The page posts the result; the tool promise resolves with the same shape.
const resultResponse = await fetch(base + '/result' + tokenQuery, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    id: job.id,
    ok: true,
    output: 'hi',
    completion: '42',
    duration_ms: 12,
    engine: 'test-engine',
  }),
});
assert.equal(resultResponse.status, 200);
const result = await runPromise;
assert.equal(result.output, 'hi');
assert.equal(result.completion, '42');
assert.equal(result.duration_ms, 12);
assert.equal(result.engine, 'test-engine');
assert.equal(result.truncated, false);

// 4) A late/unknown result id is acknowledged without crashing.
const late = await fetch(base + '/result' + tokenQuery, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ id: 'nope', ok: true }),
});
const lateBody = await late.json();
assert.equal(lateBody.ok, false);

// 4b) Binary file channel: same-origin page can read input bytes and write output bytes.
const inputBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
writeFileSync(join(dir, 'sample.bin'), inputBytes);
const inputResponse = await fetch(base + '/input' + tokenQuery + '&path=' + encodeURIComponent(join(dir, 'sample.bin')));
assert.equal(inputResponse.status, 200);
assert.deepEqual(Buffer.from(await inputResponse.arrayBuffer()), inputBytes);

const outputBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);
const outputResponse = await fetch(base + '/output' + tokenQuery + '&path=' + encodeURIComponent(join(dir, 'out.jpg')), {
  method: 'POST',
  headers: { 'content-type': 'application/octet-stream' },
  body: outputBytes,
});
assert.equal(outputResponse.status, 200);
const outputBody = await outputResponse.json();
assert.equal(outputBody.ok, true);
assert.equal(outputBody.bytes, outputBytes.length);
assert.deepEqual(readFileSync(join(dir, 'out.jpg')), outputBytes);

// 4c) Path traversal outside the allowed roots is rejected.
const outside = await fetch(base + '/input' + tokenQuery + '&path=' + encodeURIComponent('/etc/hostname'));
assert.equal(outside.status, 400);

// 5) Status reports a connected client and no active job.
const status = await (await fetch(base + '/status')).json();
assert.equal(status.connected, true);
assert.equal(status.active, null);

// 6) A fresh service with no page fails fast with an actionable message.
const emptyDir = mkdtempSync(join(tmpdir(), 'dshm-webcompute-empty-'));
const idle = createWebComputeService({ homeDir: emptyDir, clientWaitMs: 200 });
await idle.start();
await assert.rejects(
  () => idle.run('return 1;', 1000),
  /compute view is not connected/,
);
await idle.close();
rmSync(emptyDir, { recursive: true, force: true });

await service.close();
rmSync(dir, { recursive: true, force: true });
console.log('webcompute bridge: ok');
