#!/usr/bin/env node
/**
 * 门禁：碰一碰收文件（Share Kit）的**接线契约**必须仍在位。
 *
 * 【为什么要有这条（2026-11-18）】
 * `docs/FEATURES.md` 的台账规则要求：每个在版功能都要有可执行判据，没有门禁就必须
 * 写成分步验收。碰一碰是唯一一个此前只靠"真机判据见 archive"兜底的功能，
 * 而它的失败方式是**静默**的：能力面少一条 → 系统直接不投递；窗口 id 取错 →
 * 会话窗收不到；页面销毁就 `off` → 关页后立刻失效；垫片没注入 → 文件到了也投不进输入框。
 * 这些都不会让构建失败，所以必须由门禁守住。
 *
 * 判据（全部离线，读源码）：
 *   A 仅 PC 档注册：entry 的 `startKnockReceiver` 先判 `desktopForced`（form=desktop）；phone 壳零引用。
 *   B 一窗一实例：按 `getWindowId()` 取本窗 id，经 `acquire(ctx, winId)` 取实例；
 *     注册表按 windowId 索引（`byWindow`）。
 *   C 能力面：宽集合必须含 `general.object` + `general.file`；窄回退保留四类。
 *   D 生命周期：页面销毁只 `detachPage()`（不 off）；窗口销毁才 `release()`。
 *   E 页面侧垫片：`KNOCK_SHIM_JS` 定义并注入到 document-start 清单；
 *     垫片按 `defaultPrevented` 判定投递是否真被接住。
 *
 * 用法：
 *   node tools/check-knock-share-wiring.mjs
 *   node tools/check-knock-share-wiring.mjs --self-test
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

const F = {
  receiver: 'entry/src/main/ets/system/KnockShareReceiver.ets',
  entryShell: 'entry/src/main/ets/pages/WebApp.ets',
  phoneShell: 'phone/src/main/ets/pages/WebApp.ets',
  ability: 'entry/src/main/ets/entryability/EntryAbility.ets',
  desktop: 'entry/src/main/ets/pages/DesktopWorkspace.ets',
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

/** 取 `needle` 起第一个 `{}` 块的内容（粗略平衡括号；源码里没有花括号字符串）。 */
function bodyOf(text, needle) {
  const at = text.indexOf(needle)
  if (at < 0) return ''
  const open = text.indexOf('{', at)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}') {
      depth -= 1
      if (depth === 0) return text.slice(open + 1, i)
    }
  }
  return ''
}

function checkNativeClaim(receiverSource) {
  const methods = [
    ['takePending', ''],
    ['claimPending', 'token: string, owner: string'],
    ['ackClaimed', 'owner: string, file: object'],
    ['finishClaim', 'owner: string'],
  ].map(([name, args]) => `${name}(${args}) {${bodyOf(receiverSource, '  ' + name + '(')}}`)
  const source = `class Claim {
    pending = []; claimed = []; claimedToken = ''; claimWorker = '';
    onFilesOwner = 'native:1'; onFiles; writeDiag() {}
    ${methods.join('\n')}
  }`
  const receiver = new Function(stripTypeScriptTypes(source) + '\nreturn new Claim()')()
  const first = { name: 'same.txt' }
  const second = { name: 'same.txt' }
  receiver.pending.push(first, second)
  assert.deepEqual(receiver.claimPending('host/A', 'native:1'), [first, second])
  assert.equal(receiver.ackClaimed('native:1', first), true)
  assert.equal(receiver.ackClaimed('native:1', first), false)
  receiver.onFilesOwner = 'native:2'
  let wakeups = 0
  receiver.onFiles = () => { wakeups++ }
  assert.deepEqual(receiver.claimPending('host/A', 'native:2'), [])
  receiver.finishClaim('native:1')
  assert.equal(wakeups, 1)
  assert.deepEqual(receiver.takePending(), [])
  assert.deepEqual(receiver.claimPending('host/B', 'native:2'), [])
  assert.deepEqual(receiver.claimPending('host/A', 'native:2'), [second])
  assert.equal(receiver.ackClaimed('native:2', second), true)
  receiver.finishClaim('native:2')
  receiver.pending.push(first)
  assert.deepEqual(receiver.claimPending('host/B', 'native:2'), [first])
}

/** 截取 `needle` 之后 `n` 个字符，找不到返回空串。 */
function windowAfter(text, needle, n) {
  const at = text.indexOf(needle)
  return at < 0 ? '' : text.slice(at, at + n)
}

/**
 * @param {{receiver:string, entryShell:string, phoneShell:string, ability:string, desktop:string}} f
 * @returns {string[]} 问题描述（空数组 = 通过）
 */
export function judge(f) {
  const out = []

  /* A 仅 PC 档注册 */
  const starter = bodyOf(f.entryShell, 'private startKnockReceiver')
  if (starter.length === 0) {
    out.push('entry 壳找不到 startKnockReceiver()（碰一碰注册入口缺失）')
  } else if (!starter.includes('if (!this.desktopForced)')) {
    out.push('startKnockReceiver() 没有 desktopForced 档位闸（会把碰一碰注册到手机/普通平板）')
  }
  if (f.phoneShell.includes('KnockShareReceiver')) {
    out.push('phone 壳出现 KnockShareReceiver 引用（碰一碰只允许 PC 档注册）')
  }

  /* B 一窗一实例 */
  if (!f.entryShell.includes('getWindowId()')) {
    out.push('entry 壳未用 getWindowId() 取本窗 id（会话窗会收不到）')
  }
  if (!/KnockShareReceiver\.acquire\(\s*ctx\s*,\s*winId\s*\)/.test(f.entryShell)) {
    out.push('entry 壳未按 acquire(ctx, winId) 取本窗实例（一窗一实例契约被破坏）')
  }
  if (!f.receiver.includes('byWindow')) {
    out.push('接收器缺少按 windowId 的实例表（byWindow）')
  }

  /* C 能力面 */
  const wide = windowAfter(f.receiver, 'const wide: harmonyShare.RecvCapability[]', 500)
  const narrow = windowAfter(f.receiver, 'const narrow: harmonyShare.RecvCapability[]', 700)
  if (!wide.includes('UniformDataType.OBJECT') || !wide.includes('UniformDataType.FILE')) {
    out.push('宽能力面必须是 general.object + general.file（漏一条 ⇒ 系统不投递对应类型）')
  }
  for (const t of ['TEXT', 'COMPOSITE_OBJECT', 'ARCHIVE', 'FILE']) {
    if (!narrow.includes(`UniformDataType.${t}`)) {
      out.push(`窄回退能力面缺少 ${t}（OBJECT 被拒时的回退不完整）`)
    }
  }

  /* D 生命周期 */
  const detach = bodyOf(f.receiver, 'detachPage(owner?: string): void')
  if (detach.length === 0) {
    out.push('接收器缺少 detachPage()（页面销毁只能摘钩子）')
  } else if (detach.includes('this.stop()') || detach.includes('harmonyShare.off')) {
    out.push('detachPage() 里注销了系统监听（关页会永久失效；只允许 release() 这么做）')
  }
  const release = bodyOf(f.receiver, 'release(): void')
  if (release.length === 0 || !release.includes('this.stop()')) {
    out.push('release() 未真正注销监听（窗口销毁后监听泄漏）')
  }
  if (!f.ability.includes('KnockShareReceiver.release(')) {
    out.push('EntryAbility 的窗口销毁路径未调用 KnockShareReceiver.release()')
  }
  const pageCleanup = bodyOf(f.entryShell, '  aboutToDisappear(): void')
  if (!pageCleanup.includes('this.knockReceiver.detachPage()')) {
    out.push('entry 壳 aboutToDisappear 未调用 detachPage()（页面销毁未摘钩子）')
  }

  /* E 页面侧垫片 */
  const shimStart = f.entryShell.indexOf('const KNOCK_SHIM_JS')
  if (shimStart < 0) {
    out.push('entry 壳缺少 KNOCK_SHIM_JS（文件到了也投不进输入框）')
  } else {
    const shim = f.entryShell.slice(shimStart, shimStart + 6000)
    if (!shim.includes('__DSHM_KNOCK__')) {
      out.push('KNOCK_SHIM_JS 没有暴露 __DSHM_KNOCK__ 入口')
    }
    if (!shim.includes('defaultPrevented')) {
      out.push('KNOCK_SHIM_JS 未按 defaultPrevented 判定投递是否被官方 intake 接住')
    }
    if (!shim.includes('ClipboardEvent')) {
      out.push('KNOCK_SHIM_JS 未构造 ClipboardEvent（合成 paste 通道缺失）')
    }
  }
  if (!/script:\s*KNOCK_SHIM_JS\s*,\s*scriptRules:\s*\['\*'\]/.test(f.entryShell)) {
    out.push('KNOCK_SHIM_JS 未注册进 document-start 注入清单')
  }

  /* F 原生桌面投递：共用已 bootstrap 的接收器，按 owner 接管，真实字节只入草稿 */
  if (!f.desktop.includes("import { KnockShareReceiver }")) {
    out.push('原生桌面壳未引入 KnockShareReceiver')
  }
  if (!/KnockShareReceiver\.existing\(\s*winId\s*\)/.test(f.desktop)) {
    out.push('原生桌面壳未用 existing(winId) 接管已 bootstrap 的接收器')
  }
  if (f.desktop.includes('KnockShareReceiver.acquire(') || /receiver\.start\(/.test(f.desktop)) {
    out.push('原生桌面壳自行 acquire/start（破坏 PC 档注册边界）')
  }
  if (!/setOnFiles\([\s\S]{0,200}this\.knockOwner/.test(f.desktop) ||
      !f.desktop.includes("const KNOCK_OWNER_PREFIX: string = 'desktop:'") ||
      !f.desktop.includes('randomUuid()')) {
    out.push('原生回调未按页面实例 owner 绑定（successive instance 会互相误摘）')
  }
  if (!f.desktop.includes('detachPage(this.knockOwner)')) {
    out.push('原生页面销毁未按实例 owner 摘钩')
  }
  const claim = bodyOf(f.receiver, '  claimPending(')
  if (!claim.includes('this.claimWorker') || !claim.includes('this.claimedToken !== token') ||
      !claim.includes('owner !== this.onFilesOwner') || !f.receiver.includes('ackClaimed(owner') ||
      !f.receiver.includes('finishClaim(owner')) {
    out.push('接收器缺少按 origin|session 的认领/ack 契约')
  }
  try { checkNativeClaim(f.receiver) }
  catch (error) { out.push('原生附件批次认领行为错误：' + error.message) }
  if (!f.receiver.includes('diag(detail: string)')) {
    out.push('接收器缺少统一 diag 入口（原生页不应另写诊断文件）')
  }
  if (!f.desktop.includes('KNOCK_MIME_FALLBACK') || !f.desktop.includes("'application/octet-stream'")) {
    out.push('空 MIME 未回退到 application/octet-stream')
  }
  if (!f.receiver.includes('static existing(')) {
    out.push('接收器缺少 existing(windowId) 安全查找')
  }
  if (detach.length > 0 && !detach.includes('this.onFilesOwner !== expected')) {
    out.push('接收器 detachPage 未按 owner 隔离（Web↔原生互相误摘）')
  }
  if (!f.desktop.includes('KNOCK_LOOKUP_DELAY_MS') || !f.desktop.includes('this.knockLookupRetried = true')) {
    out.push('接收器查找缺少单次有界重试')
  }

  const deliver = bodyOf(f.desktop, 'private deliverKnockFiles(receiver: KnockShareReceiver): void')
  const stage = bodyOf(f.desktop, 'private async stageKnockFiles(')
  if (deliver.length === 0 || stage.length === 0) {
    out.push('原生桌面壳缺少 deliverKnockFiles()/stageKnockFiles()')
  } else {
    if (!deliver.includes('claimPending(token, this.knockOwner)')) {
      out.push('原生排水未走认领批次（会污染无作用域 pending FIFO）')
    }
    if (!deliver.includes('this.knockDraining') || !deliver.includes('this.knockArrivalPending = true')) {
      out.push('原生排水未防并发重入或丢失排水期间的到达')
    }
    if (!stage.includes('this.knockArrivalPending = false') ||
        !stage.includes('this.deliverKnockFiles(receiver)')) {
      out.push('排水完成未补跑一次被推迟的到达')
    }
    if (!deliver.includes('subagentAddresses.has(id)') ||
        !deliver.includes("this.chatError = this.localized($r('app.string.desktop_knock_unsupported'))")) {
      out.push('原生附件未拒绝子会话并用既有 chatError 提示')
    }
    if (/conversation\.send\(|submitFrozenDraft\(/.test(deliver + stage)) {
      out.push('原生碰一碰投递包含自动提交（只允许入草稿）')
    }
    if (/copyFile|uriFromPath|pickDocumentUris|buildKnockEmitScript/.test(stage)) {
      out.push('原生碰一碰投递走了伪 picker/重复原始拷贝')
    }
    if (!stage.includes('receiver.ackClaimed(this.knockOwner, file)') ||
        !stage.includes("this.chatError = this.localized($r('app.string.desktop_knock_upload_failed'))")) {
      out.push('永久失败未精确 ack 并通过 chatError 提示')
    }
    if (/requeue\(/.test(stage + deliver)) {
      out.push('原生批次退回无作用域 FIFO（会被下一会话/宿主取走）')
    }
    if (!stage.includes('this.knockDraining = false') || !stage.includes('receiver.finishClaim(this.knockOwner)')) {
      out.push('原生排水未释放并发标记')
    }
  }
  const valid = bodyOf(f.desktop, 'private knockComposerValid(receiver: KnockShareReceiver): boolean')
  if (valid.length === 0 ||
      !valid.includes('mainComposerActionGuard(data, id)(id, FILE_UPLOAD_ENDPOINT)') ||
      !valid.includes('this.workbenchSessionId() !== id')) {
    out.push('原生附件未复用 mainComposerActionGuard + FILE_UPLOAD_ENDPOINT 校验选中会话')
  }
  if (!f.desktop.includes('new util.Base64Helper().decode(base64)') ||
      !f.desktop.includes('new Uint8Array(array).set(bytes)')) {
    out.push('真实 KnockFile 字节未按 ArkTS 安全写法解码为 ArrayBuffer')
  }
  if (!stage.includes('this.stageAttachment(data, id, file.name, bytes, mime')) {
    out.push('原生附件未复用 stageAttachment 安全暂存管线')
  }
  const upload = bodyOf(f.desktop, 'private async stageAttachment(')
  if (!/this\.setAttachments\(id, \[\.\.\.\(this\.attachmentsBySession\.get\(id\) \?\? \[\]\), uploaded\]\);\s*onComplete\?\.\(\)/.test(upload)) {
    out.push('成功暂存未在 setAttachments 处即时 ack')
  }
  if (!/setOnFiles\(\(\): void => \{\s*this\.deliverKnockFiles\(receiver\);/.test(f.desktop)) {
    out.push('文件到达回调未标记到达并触发排水')
  }
  const pageShow = bodyOf(f.desktop, '  onPageShow(): void')
  if (!pageShow.includes('this.startKnockReceiver()') || !pageShow.includes('this.syncDraftSend()')) {
    out.push('页面显示未触发碰一碰接管/补发')
  }
  const sync = bodyOf(f.desktop, 'private syncDraftSend(): void')
  if (!sync.includes('this.deliverKnockFiles(receiver)')) {
    out.push('选中会话/权限更新未触发碰一碰补发')
  }
  if (!sync.includes('this.knockComposerValid(receiver)') || /knockReady[\s\S]{0,200}sessionSendable/.test(sync)) {
    out.push('碰一碰就绪判定未用 FILE_UPLOAD_ENDPOINT 真实权限')
  }
  if (/setTimeout\(\(\): void => \{[\s\S]{0,200}this\.deliverKnockFiles/.test(f.desktop)) {
    out.push('原生投递使用了定时重试循环（应保持事件驱动）')
  }

  return out
}

/* ───────────────────────── 运行 ───────────────────────── */

function load() {
  return {
    receiver: read(F.receiver),
    entryShell: read(F.entryShell),
    phoneShell: read(F.phoneShell),
    ability: read(F.ability),
    desktop: read(F.desktop),
  }
}

let pass = 0
let fail = 0
const failures = []

function ok(cond, msg) {
  if (cond) {
    pass += 1
    console.log('  PASS  ' + msg)
  } else {
    fail += 1
    failures.push(msg)
    console.log('  FAIL  ' + msg)
  }
}

const files = load()
const baseIssues = judge(files)

console.log('# 碰一碰接线门禁：PC 档注册 · 一窗一实例 · 能力面 · 生命周期 · 垫片\n')
ok(baseIssues.length === 0,
  `基线：接线契约完整${baseIssues.length ? `（${baseIssues.join('；')}）` : ''}`)

let mutationCount = 0
if (process.argv.includes('--self-test')) {
  console.log('\n## 变异体（每条都必须判红）\n')

  const mutations = [
    {
      name: '去掉 desktopForced 档位闸',
      apply: (f) => ({
        ...f,
        entryShell: f.entryShell.replace('if (!this.desktopForced) {', 'if (false) {'),
      }),
    },
    {
      name: 'phone 壳也注册碰一碰',
      apply: (f) => ({
        ...f,
        phoneShell: f.phoneShell
          + "\nimport { KnockShareReceiver } from '../system/KnockShareReceiver';\n",
      }),
    },
    {
      name: '宽能力面漏 general.object',
      apply: (f) => ({
        ...f,
        receiver: f.receiver.replace(
          'utd: uniformTypeDescriptor.UniformDataType.OBJECT,',
          'utd: uniformTypeDescriptor.UniformDataType.TEXT,'),
      }),
    },
    {
      name: '页面销毁时注销监听',
      apply: (f) => ({
        ...f,
        receiver: f.receiver.replace(
          'detachPage(owner?: string): void {',
          'detachPage(owner?: string): void {\n    this.stop();'),
      }),
    },
    {
      name: '窗口销毁不 release',
      apply: (f) => ({
        ...f,
        ability: f.ability.replace('KnockShareReceiver.release(this.knockWindowId);', ''),
      }),
    },
    {
      name: '页面销毁不 detachPage',
      apply: (f) => ({
        ...f,
        entryShell: f.entryShell.replace('this.knockReceiver.detachPage();', ''),
      }),
    },
    {
      name: '垫片未注册进 document-start 清单',
      apply: (f) => ({
        ...f,
        entryShell: f.entryShell.replace(
          "{ script: KNOCK_SHIM_JS, scriptRules: ['*'] },", ''),
      }),
    },
    {
      name: 'acquire 用固定 -1 代替代本窗 id',
      apply: (f) => ({
        ...f,
        entryShell: f.entryShell.replace('KnockShareReceiver.acquire(ctx, winId)',
          'KnockShareReceiver.acquire(ctx, -1)'),
      }),
    },
    {
      name: '原生页自行 acquire 接收器（破坏 PC 档边界）',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace('KnockShareReceiver.existing(winId)',
          'KnockShareReceiver.acquire(ctx, winId)'),
      }),
    },
    {
      name: '原生回调不按 owner 绑定',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace('}, this.knockOwner);', '});'),
      }),
    },
    {
      name: '接收器 detachPage 不按 owner 隔离',
      apply: (f) => ({
        ...f,
        receiver: f.receiver.replace('    if (this.onFilesOwner !== expected) {\n      return;\n    }\n', ''),
      }),
    },
    {
      name: '原生碰一碰投递自动提交',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace('    const files: Array<KnockFile> = receiver.claimPending(token, this.knockOwner);',
          '    data.conversation.send(id, \'\', []);\n    const files: Array<KnockFile> = receiver.claimPending(token, this.knockOwner);'),
      }),
    },
    {
      name: '原生附件改错端点（不校验上传权限）',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace('mainComposerActionGuard(data, id)(id, FILE_UPLOAD_ENDPOINT)',
          'mainComposerActionGuard(data, id)(id, SESSION_PROMPT_ENDPOINT)'),
      }),
    },
    {
      name: '原生附件永久失败不提示',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace("this.chatError = this.localized($r('app.string.desktop_knock_upload_failed'));", "this.chatError = '';"),
      }),
    },
    {
      name: '认领批次退回无作用域 FIFO',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace('receiver.ackClaimed(this.knockOwner, file);\n          this.chatError = this.localized($r(\'app.string.desktop_knock_upload_failed\'));',
          'receiver.requeue([file]);\n          this.chatError = \'\';'),
      }),
    },
    {
      name: '原生附件走伪 picker/重复拷贝',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace('this.stageAttachment(data, id, file.name, bytes, mime,',
          'pickDocumentUris(context, file.name, bytes, mime,'),
      }),
    },
    {
      name: '原生附件不拒绝子会话',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace("this.chatError = this.localized($r('app.string.desktop_knock_unsupported'));", "this.chatError = '';"),
      }),
    },
    {
      name: '页面显示不触发碰一碰补发',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace(
          'this.syncArchivedAccess();\n    this.startKnockReceiver();\n    this.syncDraftSend();',
          'this.syncArchivedAccess();\n    this.syncDraftSend();'),
      }),
    },
    {
      name: 'owner 退化为全局桌面常量',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace("const KNOCK_OWNER_PREFIX: string = 'desktop:';",
          "const KNOCK_OWNER_PREFIX: string = 'desktop';"),
      }),
    },
    {
      name: '就绪判定退回 prompt 端点',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace(
          'this.knockComposerValid(receiver) ? this.knockDestination',
          'true ? this.knockDestination'),
      }),
    },
    {
      name: '排水期间到达不补跑',
      apply: (f) => ({
        ...f,
        desktop: f.desktop.replace('      this.knockArrivalPending = true;\n      return;',
          '      return;'),
      }),
    },
    {
      name: '原生页面换代时重复认领正在上传的文件',
      apply: (f) => ({
        ...f,
        receiver: f.receiver.replace(' || this.claimWorker) { return []; }', ') { return []; }'),
      }),
    },
  ]

  mutationCount = mutations.length
  for (const m of mutations) {
    const mutated = m.apply(files)
    const issues = judge(mutated)
    ok(issues.length > 0, `${m.name} ⇒ 判红${issues.length ? '' : '（漏检！）'}`)
  }
}

console.log(fail === 0
  ? `\n✅ 通过：${pass} 项（${mutationCount > 0 ? `含 ${mutationCount} 个变异体` : '基线'}）`
  : `\n❌ 失败 ${fail} 项：\n  - ${failures.join('\n  - ')}`)
process.exit(fail === 0 ? 0 : 1)
