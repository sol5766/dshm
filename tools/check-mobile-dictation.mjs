#!/usr/bin/env node
/**
 * 手机端会话输入栏 · 离线语音听写自测（纯离线桩，不触碰设备/网络/真实数据）。
 *
 * 默认：校验 MobileShell 接线、文案资源、ArkTS 约束，并用离线桩运行
 *       MobileDictation.ets PURE 区间的状态机（权限、采集分块、去重、超时、
 *       取消/迟到回调、并发编辑草稿保护等）。
 * 用法：node tools/check-mobile-dictation.mjs [--self-test]
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { setImmediate as nextTurn } from 'node:timers/promises';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICTATION = 'phone/src/main/ets/mobile/MobileDictation.ets';
const SHELL = 'phone/src/main/ets/mobile/MobileShell.ets';
const STRINGS = 'phone/src/main/resources/base/element/mobile_dictation.json';
const OLD_SPEECH = 'phone/src/main/ets/speech/SystemSpeechRecognizer.ets';

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function extractMethod(source, name) {
  const re = new RegExp(`^  (?:private )?(?:async )?${name}\\([^\\n]*\\)[^{}\\n]*\\{`, 'm');
  const m = re.exec(source);
  if (!m) return '';
  let i = m.index + m[0].length - 1;
  let depth = 0;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(m.index, i + 1);
    }
  }
  return '';
}

// ---------------------------------------------------------------------------
// 轻量 TS→JS 类型剥离：只处理 MobileDictation PURE 区块（由本仓库自控语法）。
// Node 20 没有 stripTypeScriptTypes，这里不依赖外部编译器。
// ---------------------------------------------------------------------------

function stripParams(params) {
  if (!params.trim()) return '';
  return params.split(',').map((part) => {
    const trimmed = part.trim();
    const colon = trimmed.indexOf(':');
    return colon >= 0 ? trimmed.slice(0, colon).trim() : trimmed;
  }).join(', ');
}

function stripPure(source) {
  const start = source.indexOf('// ==== MOBILE_DICTATION_PURE_BEGIN ====');
  const end = source.indexOf('// ==== MOBILE_DICTATION_PURE_END ====');
  if (start < 0 || end < 0 || end <= start) {
    throw new Error('MobileDictation.ets 缺少 PURE 区间标记');
  }
  const lines = source.slice(start, end).split('\n');
  const out = [];
  let skippingInterface = false;
  let depth = 0;
  for (const raw of lines) {
    let line = raw;
    if (!skippingInterface && /^\s*(export\s+)?interface\s+\w+\s*\{/.test(line)) {
      skippingInterface = true;
      depth = 0;
    }
    if (skippingInterface) {
      for (const ch of line) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (depth <= 0) skippingInterface = false;
      continue;
    }
    line = line.replace(/\(([^()]*)\)\s*:\s*[A-Za-z0-9_$.<>\[\]|\s]+\s*=>/g, (_m, params) => {
      return '(' + stripParams(params) + ') =>';
    });
    const method = line.match(/^(\s*)(?:export\s+)?(?:private\s+|public\s+|protected\s+)?(?:async\s+)?([A-Za-z_$][\w$]*)\s*\((.*)\)\s*(?::\s*[A-Za-z0-9_$.<>\[\]|\s]+)?\s*\{\s*$/);
    if (method) {
      const name = method[2];
      const keywords = new Set(['if', 'while', 'for', 'switch', 'catch', 'else', 'do']);
      if (!keywords.has(name)) {
        line = method[1] + name + '(' + stripParams(method[3]) + ') {';
      }
    }
    line = line.replace(
      /^(\s*)(?:(?:private|readonly|public|protected)\s+)+([A-Za-z_$][\w$]*)\s*:\s*[A-Za-z0-9_$.<>\[\]|\s]+?(=|;)/,
      '$1$2$3'
    );
    line = line.replace(
      /^(\s*)(?:export\s+)?(const|let)\s+([A-Za-z_$][\w$]*)\s*:\s*[A-Za-z0-9_$.<>\[\]|\s]+?\s*(=|;)/,
      '$1$2 $3$4'
    );
    line = line.replace(/^\s*export\s+class\s+/, 'class ');
    out.push(line);
  }
  return out.join('\n');
}

function createClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    setTimeout(fn, ms) {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn, id });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      const target = now + ms;
      let guard = 0;
      for (;;) {
        let next = null;
        for (const timer of timers.values()) {
          if (timer.at <= target && (next === null || timer.at < next.at || (timer.at === next.at && timer.id < next.id))) {
            next = timer;
          }
        }
        if (next === null) break;
        timers.delete(next.id);
        now = next.at;
        next.fn();
        if (++guard > 1000) throw new Error('timer loop');
      }
      now = target;
    },
    pending() {
      return [...timers.values()].map((t) => t.at - now);
    },
  };
}

function loadPure(source, clock) {
  const js = stripPure(source);
  const exports = [
    'MobileDictationController',
    'MOBILE_DICTATION_CHUNK_BYTES',
    'MOBILE_DICTATION_MAX_MS',
    'MOBILE_DICTATION_START_TIMEOUT_MS',
    'MOBILE_DICTATION_FINISH_WAIT_MS',
    'MOBILE_DICTATION_FINISH_GUARD_MS',
    'MOBILE_DICTATION_IDLE',
    'MOBILE_DICTATION_REQUESTING',
    'MOBILE_DICTATION_STARTING',
    'MOBILE_DICTATION_RECORDING',
    'MOBILE_DICTATION_FINISHING',
    'MOBILE_DICTATION_CODE_EMPTY',
    'MOBILE_DICTATION_CODE_BUSY',
    'MOBILE_DICTATION_CODE_PERMISSION_DENIED',
    'MOBILE_DICTATION_CODE_PERMISSION_FAILED',
    'MOBILE_DICTATION_CODE_UNAVAILABLE',
    'MOBILE_DICTATION_CODE_ERROR',
    'MOBILE_DICTATION_CODE_TIMEOUT',
  ];
  const script = new vm.Script(js + '\n;({' + exports.join(',') + '});');
  const sandbox = {
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    console,
  };
  const context = vm.createContext(sandbox);
  return script.runInContext(context);
}

class StubRecognizer {
  constructor(events) {
    this.events = events;
    this.started = 0;
    this.finishCalls = [];
    this.cancelled = 0;
    this.released = 0;
    this.appended = [];
    this.appendConcurrent = 0;
    this.maxAppendConcurrent = 0;
    this.appendMode = 'ok';
    this.appendResolvers = [];
    this.finishMode = 'ok';
    this.finishPromise = null;
    this.finishText = '';
    this.current = '';
    this.startPromise = Promise.resolve();
  }
  start() {
    this.started++;
    return this.startPromise;
  }
  appendPcm(chunk) {
    this.appendConcurrent++;
    this.maxAppendConcurrent = Math.max(this.maxAppendConcurrent, this.appendConcurrent);
    this.appended.push(Array.from(chunk));
    let p;
    if (this.appendMode === 'reject') p = Promise.reject(new Error('append-reject'));
    else if (this.appendMode === 'manual') {
      p = new Promise((resolve, reject) => {
        this.appendResolvers.push({ resolve, reject });
      });
    } else p = Promise.resolve();
    return p.then((value) => {
      this.appendConcurrent--;
      return value;
    }, (err) => {
      this.appendConcurrent--;
      throw err;
    });
  }
  finish(timeoutMs) {
    this.finishCalls.push(timeoutMs);
    if (this.finishMode === 'reject') return Promise.reject(new Error('finish-reject'));
    if (this.finishMode === 'gate') return this.finishPromise;
    return Promise.resolve(this.finishText.length > 0 ? this.finishText : this.current);
  }
  cancel() {
    this.cancelled++;
  }
  release() {
    this.released++;
  }
  currentText() {
    return this.current;
  }
}

class StubCapture {
  constructor() {
    this.startCalls = 0;
    this.stopCalls = 0;
    this.releaseCalls = 0;
    this.onChunk = null;
    this.startPromise = Promise.resolve();
    this.stopPromise = Promise.resolve();
    this.startReject = false;
  }
  start(onChunk) {
    this.startCalls++;
    this.onChunk = onChunk;
    if (this.startReject) return Promise.reject(new Error('capture-start'));
    return this.startPromise;
  }
  stop() {
    this.stopCalls++;
    return this.stopPromise;
  }
  release() {
    this.releaseCalls++;
    return Promise.resolve();
  }
  emit(bytes) {
    if (this.onChunk) this.onChunk(new Uint8Array(bytes));
  }
}

function createHarness(source, options = {}) {
  const clock = createClock();
  const mod = loadPure(source, clock);
  const record = {
    permissionRequests: 0,
    states: [],
    transcripts: [],
    finished: [],
    recognizers: [],
    captures: [],
  };
  const env = {
    isEngineBusy() {
      return options.busy === true;
    },
    requestMicPermission() {
      record.permissionRequests++;
      if (options.permissionThrow) throw new Error('perm-sync');
      if (options.permission === 'deny') return Promise.resolve(false);
      if (options.permission === 'reject') return Promise.reject(new Error('perm-async'));
      if (options.permission === 'gate') {
        return new Promise((resolve, reject) => {
          record.resolvePermission = resolve;
          record.rejectPermission = reject;
        });
      }
      return Promise.resolve(true);
    },
    createRecognizer(events) {
      const r = new StubRecognizer(events);
      if (options.setupRecognizer) options.setupRecognizer(r, record);
      record.recognizers.push(r);
      return r;
    },
    createCapture() {
      const c = new StubCapture();
      if (options.setupCapture) options.setupCapture(c, record);
      record.captures.push(c);
      return c;
    },
  };
  const listener = {
    onState(state, detail) {
      record.states.push([state, detail]);
    },
    onTranscript(text) {
      record.transcripts.push(text);
    },
    onFinished(text, cancelled, code) {
      record.finished.push([text, cancelled, code]);
    },
  };
  const controller = new mod.MobileDictationController(env, listener);
  return { mod, clock, record, controller };
}

async function flush(turns = 8) {
  for (let i = 0; i < turns; i++) {
    await nextTurn();
  }
}

function makeBytes(length, seed = 1) {
  const out = new Array(length);
  for (let i = 0; i < length; i++) out[i] = (i * 7 + seed) % 251;
  return out;
}

// ---------------------------------------------------------------------------
// 运行时用例（仅离线桩）
// ---------------------------------------------------------------------------

async function runRuntimeCases(source, fails) {
  const test = async (label, fn) => {
    try {
      await fn();
    } catch (err) {
      fails.push(`T ${label}: ${err && err.message ? err.message : String(err)}`);
    }
  };
  const same = (actual, expected, label) => {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a !== b) throw new Error(`${label}: 实际=${a} 期望=${b}`);
  };

  await test('拒权', async () => {
    const h = createHarness(source, { permission: 'deny' });
    h.controller.start();
    same(h.controller.currentState(), 'requesting', '先进入 requesting');
    await flush();
    same(h.record.finished, [['', false, 'permission-denied']], '拒权结果');
    same(h.record.recognizers.length, 0, '拒权不创建引擎');
    same(h.controller.currentState(), 'idle', '回到 idle');
    same(h.clock.pending().length, 0, '无残留计时器');
  });

  await test('授权异常', async () => {
    const sync = createHarness(source, { permissionThrow: true });
    sync.controller.start();
    await flush();
    same(sync.record.finished, [['', false, 'permission-failed']], '同步异常');
    const asyncErr = createHarness(source, { permission: 'reject' });
    asyncErr.controller.start();
    await flush();
    same(asyncErr.record.finished, [['', false, 'permission-failed']], '异步异常');
  });

  await test('互斥占用', async () => {
    const h = createHarness(source, { busy: true });
    h.controller.start();
    same(h.record.finished, [['', false, 'busy']], '占用提示');
    same(h.record.permissionRequests, 0, '占用时不申请权限');
    same(h.controller.currentState(), 'idle', '回到 idle');
  });

  await test('引擎启动忙/失败', async () => {
    const options = { setupRecognizer(r) { r.startPromise = Promise.reject(new Error('busy')); } };
    const h = createHarness(source, options);
    h.controller.start();
    await flush();
    same(h.record.finished, [['', false, 'error']], '非占用失败');
    same(h.record.captures.length, 0, '不启动采集');
    same(h.record.recognizers[0].released >= 1, true, '释放引擎');
    same(h.clock.pending().length, 0, '清理启动定时器');

    const busyOptions = { setupRecognizer(r) { r.startPromise = Promise.reject(new Error('busy')); busyOptions.busy = true; } };
    const h2 = createHarness(source, busyOptions);
    h2.controller.start();
    await flush();
    same(h2.record.finished, [['', false, 'busy']], '启动时互斥占用');
  });

  await test('完整流程/PCM分块/去重/停止', async () => {
    const h = createHarness(source);
    h.controller.start();
    await flush();
    same(h.controller.currentState(), 'recording', '进入录音态');
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    same(h.record.states.map((s) => s[0]), ['requesting', 'starting', 'recording'], '显式状态序列');
    r.events.onTranscript('你好');
    r.events.onTranscript('你好世界');
    r.events.onTranscript('你好世界');
    same(h.record.transcripts, ['你好', '你好世界'], '累计结果去重且不重复分句');
    r.current = '你好世界';
    r.finishText = '你好世界';
    const first = makeBytes(1000, 3);
    const second = makeBytes(700, 9);
    c.emit(first);
    c.emit(second);
    h.controller.stop();
    same(h.controller.currentState(), 'finishing', '停止进入 finishing');
    h.controller.stop();
    await flush();
    same(h.record.finished, [['你好世界', false, '']], '定稿一次');
    const expectedChunks = 3;
    same(r.appended.length, expectedChunks, '640B 分块数量');
    same(r.appended.every((chunk) => chunk.length === 640), true, '每块 640B');
    same(r.maxAppendConcurrent, 1, 'appendPcm 串行');
    same(r.finishCalls, [h.mod.MOBILE_DICTATION_FINISH_WAIT_MS], 'finish 等待上限');
    const flat = r.appended.flat();
    const all = first.concat(second);
    same(flat.slice(0, all.length), all, 'PCM 顺序与内容完整');
    same(flat.slice(all.length).every((b) => b === 0), true, '尾块补零');
    same(c.stopCalls >= 1, true, '停止采集');
    same(c.releaseCalls >= 1, true, '释放采集');
    same(r.released >= 1, true, '释放引擎');
    same(h.controller.currentState(), 'idle', '回到 idle');
    same(h.clock.pending().length, 0, '清理全部计时器');
    // 迟到回调必须被忽略
    const transcriptCount = h.record.transcripts.length;
    const appendCount = r.appended.length;
    r.events.onTranscript('迟到');
    r.events.onError('late');
    c.emit(makeBytes(640, 1));
    await flush();
    same(h.record.transcripts.length, transcriptCount, '停止后忽略迟到转写');
    same(r.appended.length, appendCount, '停止后忽略迟到 PCM');
    same(h.record.finished.length, 1, '只结束一次');
  });

  await test('appendPcm 串行等待', async () => {
    const h = createHarness(source, { setupRecognizer(r) { r.appendMode = 'manual'; } });
    h.controller.start();
    await flush();
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    c.emit(makeBytes(1280, 5));
    await flush();
    same(r.appended.length, 1, '第一块在写时第二块不能并发');
    same(r.maxAppendConcurrent, 1, '最大并发=1');
    r.appendResolvers.shift().resolve();
    await flush();
    same(r.appended.length, 2, '第一块完成后才写第二块');
    r.appendResolvers.shift().resolve();
    await flush();
    same(r.maxAppendConcurrent, 1, '仍保持串行');
    h.controller.cancel();
  });

  await test('授权中取消并忽略迟到授权', async () => {
    const h = createHarness(source, { permission: 'gate' });
    h.controller.start();
    h.controller.stop();
    same(h.record.finished, [['', true, '']], '取消不产出文本');
    same(h.controller.currentState(), 'idle', '立即 idle');
    h.record.resolvePermission(true);
    await flush();
    same(h.record.recognizers.length, 0, '迟到授权不得启动引擎');
    same(h.record.finished.length, 1, '不重复结束');
  });

  await test('启动中取消释放设备且忽略迟到回调', async () => {
    let resolveCaptureStart = null;
    const h = createHarness(source, {
      setupCapture(c) {
        c.startPromise = new Promise((resolve) => {
          resolveCaptureStart = resolve;
        });
      },
    });
    h.controller.start();
    await flush();
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    same(h.controller.currentState(), 'starting', '等待采集启动');
    h.controller.stop();
    same(h.controller.currentState(), 'idle', '取消后 idle');
    same(r.cancelled >= 1, true, '取消引擎');
    same(r.released >= 1, true, '释放引擎');
    same(c.releaseCalls >= 1, true, '释放采集');
    resolveCaptureStart();
    await flush();
    same(c.releaseCalls >= 2, true, '迟到启动完成再次释放采集');
    const before = h.record.finished.length;
    r.events.onTranscript('迟到');
    c.emit(makeBytes(640, 2));
    await flush();
    same(h.record.transcripts.length, 0, '取消后忽略迟到转写');
    same(r.appended.length, 0, '取消后忽略迟到 PCM');
    same(h.record.finished.length, before, '不重复结束');
    same(h.clock.pending().length, 0, '清理计时器');
  });

  await test('启动超时释放', async () => {
    let resolveCaptureStart = null;
    const h = createHarness(source, {
      setupCapture(c) {
        c.startPromise = new Promise((resolve) => {
          resolveCaptureStart = resolve;
        });
      },
    });
    h.controller.start();
    await flush();
    h.clock.advance(h.mod.MOBILE_DICTATION_START_TIMEOUT_MS);
    await flush();
    same(h.record.finished, [['', false, 'unavailable']], '启动超时');
    same(h.record.recognizers[0].released >= 1, true, '释放引擎');
    same(h.record.captures[0].releaseCalls >= 1, true, '释放采集');
    same(h.controller.currentState(), 'idle', '回到 idle');
    resolveCaptureStart();
    await flush();
    same(h.record.finished.length, 1, '迟到启动不再产生结果');
  });

  await test('录音时长超时自动停止', async () => {
    const h = createHarness(source);
    h.controller.start();
    await flush();
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    r.current = '自动消失前的文本';
    r.events.onTranscript('自动');
    h.clock.advance(h.mod.MOBILE_DICTATION_MAX_MS);
    await flush();
    same(h.record.finished, [['自动消失前的文本', false, 'timeout']], '超时自动收尾');
    same(c.releaseCalls >= 1, true, '释放麦克风');
    same(r.released >= 1, true, '释放引擎');
    same(h.controller.currentState(), 'idle', '回到 idle');
    c.emit(makeBytes(640, 4));
    await flush();
    same(r.appended.length, 0, '超时后不再接收 PCM');
    same(h.clock.pending().length, 0, '清理计时器');
  });

  await test('收尾卡死强制释放并忽略迟到结果', async () => {
    let resolveFinish = null;
    const h = createHarness(source, {
      setupRecognizer(r) {
        r.finishMode = 'gate';
        r.finishPromise = new Promise((resolve) => {
          resolveFinish = resolve;
        });
      },
    });
    h.controller.start();
    await flush();
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    r.current = '部分结果';
    r.events.onTranscript('部分结果');
    h.controller.stop();
    await flush();
    same(h.controller.currentState(), 'finishing', '停在中途');
    h.clock.advance(h.mod.MOBILE_DICTATION_FINISH_GUARD_MS);
    await flush();
    same(h.record.finished, [['部分结果', false, 'error']], '守卫超时释放');
    same(r.cancelled >= 1, true, '强制取消引擎');
    same(r.released >= 1, true, '强制释放引擎');
    same(c.releaseCalls >= 1, true, '释放麦克风');
    resolveFinish('迟到文本');
    await flush();
    same(h.record.finished.length, 1, '迟到 finish 不重复结束');
    same(h.controller.currentState(), 'idle', '回到 idle');
    same(h.clock.pending().length, 0, '清理计时器');
  });

  await test('识别报错保留已识别文本并释放', async () => {
    const h = createHarness(source);
    h.controller.start();
    await flush();
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    r.current = '半句';
    r.events.onTranscript('半句');
    r.events.onError('engine');
    await flush();
    same(h.record.finished, [['半句', false, 'error']], '报错返回部分文本');
    same(c.stopCalls >= 1, true, '停止采集');
    same(c.releaseCalls >= 1, true, '释放采集');
    same(r.released >= 1, true, '释放引擎');
    same(h.controller.currentState(), 'idle', '回到 idle');
    same(h.clock.pending().length, 0, '清理计时器');
  });

  await test('采集启动失败释放引擎', async () => {
    const h = createHarness(source, { setupCapture(c) { c.startReject = true; } });
    h.controller.start();
    await flush();
    same(h.record.finished, [['', false, 'error']], '采集失败');
    same(h.record.recognizers[0].cancelled >= 1, true, '取消引擎');
    same(h.record.recognizers[0].released >= 1, true, '释放引擎');
    same(h.record.captures[0].releaseCalls >= 1, true, '释放采集');
    same(h.controller.currentState(), 'idle', '回到 idle');
    same(h.clock.pending().length, 0, '清理计时器');
  });

  await test('PCM 写入失败走错误收尾', async () => {
    const h = createHarness(source, { setupRecognizer(r) { r.appendMode = 'reject'; } });
    h.controller.start();
    await flush();
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    c.emit(makeBytes(640, 6));
    await flush();
    same(h.record.finished, [['', false, 'error']], '写入失败错误收尾');
    same(c.releaseCalls >= 1, true, '释放采集');
    same(r.released >= 1, true, '释放引擎');
    same(h.controller.currentState(), 'idle', '回到 idle');
    same(h.clock.pending().length, 0, '清理计时器');
  });

  await test('录音中取消忽略迟到回调', async () => {
    const h = createHarness(source);
    h.controller.start();
    await flush();
    const r = h.record.recognizers[0];
    const c = h.record.captures[0];
    r.events.onTranscript('部分');
    h.controller.cancel();
    same(h.record.finished, [['', true, '']], '取消不算成功写入');
    same(h.controller.currentState(), 'idle', '回到 idle');
    same(r.cancelled >= 1, true, '取消引擎');
    same(r.released >= 1, true, '释放引擎');
    same(c.releaseCalls >= 1, true, '释放采集');
    r.events.onTranscript('迟到');
    r.events.onError('late-error');
    c.emit(makeBytes(1280, 7));
    await flush();
    same(h.record.transcripts, ['部分'], '取消后忽略转写');
    same(r.appended.length, 0, '取消后忽略 PCM');
    same(h.record.finished.length, 1, '不重复结束');
    same(h.clock.pending().length, 0, '清理计时器');
  });
}

// ---------------------------------------------------------------------------
// 静态接线 / 文案 / ArkTS 约束检查
// ---------------------------------------------------------------------------

function runStaticChecks(shell, dictationSource, stringsRaw, oldSpeech) {
  const fails = [];
  const need = (cond, label) => {
    if (!cond) fails.push(label);
  };

  need(shell.includes("from './MobileDictation'"), 'S1 MobileShell 未接入 MobileDictation');
  need(shell.includes('new MobileDictationSystemEnv('), 'S2 未使用系统离线环境装配');
  need(shell.includes('this.toggleDictation()'), 'S3 未绑定语音切换');
  need(shell.includes('sys.symbol.mic_fill') && shell.includes('sys.symbol.square_fill'), 'S4 缺少语音/停止图标');

  const surface = extractMethod(shell, 'ConversationBarSurface');
  need(surface.length > 0, 'S5 找不到 ConversationBarSurface');
  need(surface.includes("this.onComposerChip('attach')"), 'S6 展开态保留原有附件按钮');
  need(surface.includes("this.onComposerChip('model')") && surface.includes("this.onComposerChip('permission')"),
    'S7 展开态保留模型与权限');
  need(surface.includes('ConversationSendButton({'), 'S8 展开态保留发送按钮');
  need(surface.includes('this.dictationActive()'), 'S9 听写中需切换停止按钮');
  const buttonUses = (surface.match(/this\.ConversationDictationButton\(\)/g) || []).length;
  need(buttonUses >= 2, 'S10 收起/展开两种形态都要保持停止按钮可达');
  need(shell.includes('ConversationDictationButton()') && shell.includes('.onClick(() => { this.toggleDictation(); })'),
    'S11 语音按钮回调缺失');
  need(surface.includes('tintedMaterial('), 'S12 未保留沉浸光感材质');
  need(surface.includes("tintedMaterial('regular', false,"), 'S13 输入栏材质参数被破坏');

  const composer = extractMethod(shell, 'ConversationComposer');
  need(composer.includes("TextInput({ text: this.editorText(this.editorRevision), placeholder: '给 DSH 发消息…' })"),
    'S14 输入框原始绑定/占位不得改动');
  const badMaterials = shell.split('\n').filter((line) => line.includes('.systemMaterial(this.')
    && !line.includes('modelDefaultDone') && !line.includes('permissionDone'));
  need(badMaterials.length === 0, 'S15 不得新增无效的 .systemMaterial(this.*) 条件材质');

  const editor = extractMethod(shell, 'editorText');
  need(editor.includes('this.dictationPreview'), 'S16 输入框未展示听写预览');

  const onFinished = extractMethod(shell, 'onDictationFinished');
  need(onFinished.length > 0, 'S17 缺少 onDictationFinished');
  need(!onFinished.includes('sendDraft') && !onFinished.includes('sendPrompt'), 'S18 听写结束不得自动发送');
  need(onFinished.includes('targetDraft !== this.sessionInput'), 'S19 未校验目标草稿，可能写入错会话');
  need(onFinished.includes('startsWith(this.dictationBaseText)'), 'S20 未保护并发编辑草稿');
  need(onFinished.includes('this.composerHost !== this.dictationTargetHost'), 'S21 未校验主机归属');
  need(onFinished.includes('this.composerSession !== this.dictationTargetSession'), 'S22 未校验会话归属');
  need(onFinished.includes('syncEditor()'), 'S23 写入草稿后未刷新编辑器状态');

  const editInput = extractMethod(shell, 'editSessionInput');
  need(editInput.includes('text === this.dictationPreview'), 'S24 未忽略听写预览回流');
  need(editInput.includes('cancelDictation()'), 'S25 并发编辑时未取消听写保护草稿');

  const sendDraft = extractMethod(shell, 'sendDraft');
  need(sendDraft.includes('this.dictationActive()'), 'S26 听写中未拦截发送');

  for (const name of ['onShellBackTick', 'closeDetail', 'onActiveChanged', 'onForegroundActiveChanged',
    'bindComposerHost', 'selectComposer', 'aboutToDisappear', 'onChromeLayoutChanged']) {
    const body = extractMethod(shell, name);
    need(body.includes('cancelDictation()'), `S27 ${name} 未在切换/后台/返回时停止听写`);
  }

  // 新 ArkTS 文件约束（去注释后扫描表达式区，PURE 区间之外也不允许禁用构造）
  need(!/:\s*any\b/.test(dictationSource) && !/:\s*unknown\b/.test(dictationSource), 'D1 含 any/unknown');
  const noBlock = dictationSource.replace(/\/\*[\s\S]*?\*\//g, '');
  need(!/\bas\s+[A-Za-z_$]/.test(noBlock), 'D2 含类型断言 as');
  need(!/\.prototype\b/.test(noBlock), 'D3 含原型访问');
  need(dictationSource.includes("import { isSystemSpeechBusy, SystemSpeechRecognizer } from '../speech/SystemSpeechRecognizer'"),
    'D4 未复用 SystemSpeechRecognizer 离线引擎与互斥');
  need(!dictationSource.includes('speechRecognizer.createEngine'), 'D5 不得绕过旧离线引擎自建识别');
  need(!/https?:\/\/|fetch\(|axios|http\.createHttp/.test(noBlock), 'D6 不得存在云端兜底/联网');
  need(dictationSource.includes("ohos.permission.MICROPHONE"), 'D7 缺少麦克风运行时授权');
  need(dictationSource.includes('SAMPLE_RATE_16000') && dictationSource.includes('CHANNEL_1')
    && dictationSource.includes('SAMPLE_FORMAT_S16LE') && dictationSource.includes('ENCODING_TYPE_RAW')
    && dictationSource.includes('SOURCE_TYPE_MIC'), 'D8 PCM 采集参数不完整');
  need(dictationSource.includes('new Uint8Array(view.length)') && dictationSource.includes('copy.set(view)'),
    'D9 未拷贝系统复用缓冲');
  need(dictationSource.includes("new SystemSpeechRecognizer('long'"), 'D10 未使用 long 模式防首停顿截断');
  need(!dictationSource.includes('sendDraft') && !dictationSource.includes('sendPrompt'), 'D11 听写控制器不得发送');
  need(dictationSource.includes('MOBILE_DICTATION_CHUNK_BYTES: number = 640'), 'D12 PCM 分块必须 640B');
  need(dictationSource.includes('MOBILE_DICTATION_MAX_MS') && dictationSource.includes('MOBILE_DICTATION_FINISH_GUARD_MS')
    && dictationSource.includes('MOBILE_DICTATION_START_TIMEOUT_MS'), 'D13 缺少超时释放');
  need(dictationSource.includes('isEngineBusy()'), 'D14 未接入旧语音互斥状态');
  need(dictationSource.includes('mobileDictationStartPending = true;')
    && dictationSource.includes('return isSystemSpeechBusy() || mobileDictationStartPending;')
    && dictationSource.includes('.finally((): void => {'), 'D17 启动未落定取消时缺少迟到引擎回收/启动互斥保护');
  need(oldSpeech.includes('online: 1'), 'D15 旧 SystemSpeechRecognizer 离线参数被改动');
  need(oldSpeech.includes('let speechEngineBusy: boolean = false'), 'D16 旧语音互斥实现被改动');

  let strings = [];
  try {
    const parsed = JSON.parse(stringsRaw);
    strings = Array.isArray(parsed.string) ? parsed.string : [];
  } catch (err) {
    fails.push('R1 mobile_dictation.json 无法解析');
  }
  const map = new Map();
  for (const item of strings) {
    if (!item || typeof item.name !== 'string' || typeof item.value !== 'string' || item.value.trim().length === 0) {
      fails.push('R2 文案条目名称/内容为空');
      continue;
    }
    if (map.has(item.name)) fails.push(`R3 文案重复: ${item.name}`);
    map.set(item.name, item.value);
  }
  const refs = new Set();
  for (const m of shell.matchAll(/app\.string\.(mobile_dictation_[a-z_]+)/g)) refs.add(m[1]);
  for (const m of dictationSource.matchAll(/app\.string\.(mobile_dictation_[a-z_]+)/g)) refs.add(m[1]);
  for (const name of refs) {
    if (!map.has(name)) fails.push(`R4 缺少文案资源: ${name}`);
  }
  for (const name of ['mobile_dictation_start', 'mobile_dictation_stop', 'mobile_dictation_listening',
    'mobile_dictation_permission_denied', 'mobile_dictation_busy', 'mobile_dictation_timeout',
    'mobile_dictation_empty', 'mobile_dictation_no_session', 'mobile_dictation_draft_changed']) {
    if (!map.has(name)) fails.push(`R5 缺少必需文案: ${name}`);
  }
  return fails;
}

async function verify(shell, dictationSource, stringsRaw, oldSpeech) {
  const fails = runStaticChecks(shell, dictationSource, stringsRaw, oldSpeech);
  await runRuntimeCases(dictationSource, fails);
  return fails;
}

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const shell = read(SHELL);
  const dictationSource = read(DICTATION);
  const stringsRaw = read(STRINGS);
  const oldSpeech = read(OLD_SPEECH);

  const fails = await verify(shell, dictationSource, stringsRaw, oldSpeech);
  if (fails.length > 0) {
    console.error(`check-mobile-dictation FAIL (${fails.length})`);
    for (const fail of fails) console.error(' - ' + fail);
    process.exit(1);
  }

  if (selfTest) {
    const mutants = [
      {
        label: '分块大小改为 1280',
        shell,
        dictation: dictationSource.replace('MOBILE_DICTATION_CHUNK_BYTES: number = 640', 'MOBILE_DICTATION_CHUNK_BYTES: number = 1280'),
        strings: stringsRaw,
      },
      {
        label: '去掉转子写去重',
        shell,
        dictation: dictationSource.replace('if (text.length === 0 || text === this.transcript) {', 'if (text.length === 0) {'),
        strings: stringsRaw,
      },
      {
        label: '听写结束自动发送',
        shell: shell.replace(
          '    this.syncEditor();\n    if (code.length > 0) {\n      this.showDictationNotice(code);\n    }',
          '    this.syncEditor();\n    this.sendDraft();\n    if (code.length > 0) {\n      this.showDictationNotice(code);\n    }'),
        dictation: dictationSource,
        strings: stringsRaw,
      },
      {
        label: '切换会话不取消听写',
        shell: shell.replace(
          "    if (this.dictation !== undefined) {\n      this.cancelDictation();\n    }\n    if (this.composerKey.length > 0",
          '    if (this.composerKey.length > 0'),
        dictation: dictationSource,
        strings: stringsRaw,
      },
      {
        label: '缺少停止文案资源',
        shell,
        dictation: dictationSource,
        strings: stringsRaw.replace('mobile_dictation_stop', 'mobile_dictation_stop_removed'),
      },
      {
        label: '取消启动中缺少迟到引擎回收',
        shell,
        dictation: dictationSource.replace('return isSystemSpeechBusy() || mobileDictationStartPending;',
          'return isSystemSpeechBusy();'),
        strings: stringsRaw,
      },
    ];
    for (const mutant of mutants) {
      const mutantFails = await verify(mutant.shell, mutant.dictation, mutant.strings, oldSpeech);
      if (mutantFails.length === 0) {
        console.error(`check-mobile-dictation SELF-TEST FAIL: 变异未被捕获 -> ${mutant.label}`);
        process.exit(1);
      }
    }
    console.log(`check-mobile-dictation self-test OK (${mutants.length} mutants rejected)`);
  }
  console.log('check-mobile-dictation OK');
}

main().catch((err) => {
  console.error('check-mobile-dictation ERROR:', err && err.stack ? err.stack : err);
  process.exit(1);
});