#!/usr/bin/env node
/**
 * 文件管理直达只向两个已知系统应用发送 fileUri，先选本形态，再尝试另一形态。
 * 守住三壳桥、插件用户可见路径边界和 Office A4 的禁用选择器回退约定。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')

function read(relative) {
  return readFileSync(join(ROOT, relative), 'utf8')
}

/** 纯判据：返回错误清单（空数组 = 通过）。变异体也走同一份判据。 */
export function analyze(sources) {
  const errors = []
  const picker = sources.picker || ''
  const platformIndex = sources.platformIndex || ''
  const client = sources.client || ''

  const code = picker.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const routing = code.slice(code.indexOf('function openWithFileManager')).replace(/\s+/g, ' ')
  for (const [role, destination] of Object.entries({
    FILE_MANAGER_BUNDLE: 'com.huawei.hmos.files', FILE_MANAGER_ABILITY: 'EntryAbility',
    PC_FILE_MANAGER_BUNDLE: 'com.huawei.hmos.filemanager', PC_FILE_MANAGER_ABILITY: 'MainAbility',
  })) {
    if (!code.includes("const " + role + ": string = '" + destination + "';")) errors.push('文件管理目标不符 ' + role)
  }
  if (!routing.includes('bundleName: bundleName, abilityName: abilityName, parameters: { fileUri: uri }') ||
      !routing.includes('context.startAbility(want)') || !routing.includes('const uri: string = uriFromPath(target);') ||
      !routing.includes('revealInFileManager(abilityCtx, uri)') || !code.includes('fileUri.getUriFromPath(target)')) {
    errors.push('FilePreview 必须传递系统生成的文件 URI')
  }
  const first = 'const first: boolean = await openWithFileManager(context, uri, handheld ? FILE_MANAGER_BUNDLE : PC_FILE_MANAGER_BUNDLE, handheld ? FILE_MANAGER_ABILITY : PC_FILE_MANAGER_ABILITY);'
  const second = 'const second: boolean = await openWithFileManager(context, uri, handheld ? PC_FILE_MANAGER_BUNDLE : FILE_MANAGER_BUNDLE, handheld ? PC_FILE_MANAGER_ABILITY : FILE_MANAGER_ABILITY);'
  if (!routing.includes('const handheld: boolean = isHandheldForm(); ' + first + ' if (first) { return; } ' + second)) {
    errors.push('文件管理应先尝试本形态，仅在未受理时尝试另一形态')
  }
  if (/DocumentViewPicker|DocumentSelectMode|openWithPicker|viewData|DesktopPathPickerAbility/.test(routing)) {
    errors.push('禁用选择器回退、非定位动作和私有选择器入口')
  }
  const locationStart = picker.indexOf('export function openFileLocation')
  const locationBody = locationStart < 0 ? '' : picker.slice(locationStart)
  if (locationStart < 0) {
    errors.push('缺少 openFileLocation 实现')
  }
  if (/\b(?:viewData|filemanager|fileManager|file-manager)\b/i.test(locationBody)) {
    errors.push('openFileLocation 混入了未承诺可定位的文件管理器深链')
  }
  if (!platformIndex.includes('openFileLocation')) {
    errors.push('platform Index 未导出 openFileLocation')
  }

  if (!client.includes('compat.call("openFileLocation"')) {
    errors.push('预览插件未通过适配层调用 openFileLocation 能力')
  }
  if (!client.includes('const root = "/storage/Users/currentUser/"')
    || !client.includes('target.startsWith(root)')) {
    errors.push('预览插件未限制为用户可见目录')
  }
  if (!client.includes('segment === ".."') || !client.includes('segment === "."')) {
    errors.push('用户可见路径判据未拒绝点段')
  }

  const webApps = sources.webApps || []
  if (webApps.length !== 3 || !['entry', 'tablet', 'phone'].every(name => webApps.some(app => app.name === name))) {
    errors.push(`应检查entry、tablet 和 phone 三个 WebApp，实得 ${webApps.length}`)
  }
  for (const app of webApps) {
    const name = app.name || '(unknown)'
    if (!app.source.includes('openFileLocation as openFileLocationPicker')) {
      errors.push(`${name}: 未从 platform 导入 openFileLocation`)
    }
    if (!app.source.includes("'openFileLocation': (path: string): string => this.openFileLocation(path)")) {
      errors.push(`${name}: bridges 未注册 openFileLocation`)
    }
    // 只看 methodList 数组本身：垫片的能力表里也有同名字面量，数全文出现次数会被它干扰。
    const list = app.source.match(/methodList:\s*\[([\s\S]*?)\]/)
    if (list === null || !list[1].includes("'openFileLocation'")) {
      errors.push(`${name}: bridges 与 methodList 未同时接线`)
    }
    if (!app.source.includes("diag-file-location")) {
      errors.push(`${name}: 未写 diag-file-location 诊断`)
    }
  }
  return errors
}

function loadSources() {
  return {
    picker: read('platform/src/main/ets/system/FilePreview.ets'),
    platformIndex: read('platform/src/main/ets/Index.ets'),
    client: read('hostcore/plugins/dshm-office-system-preview/lib/client.js'),
    webApps: [
      { name: 'entry', source: read('entry/src/main/ets/pages/WebApp.ets') },
      { name: 'tablet', source: read('tablet/src/main/ets/pages/WebApp.ets') },
      { name: 'phone', source: read('phone/src/main/ets/pages/WebApp.ets') },
    ],
  }
}

function runMutationTests(base) {
  const cases = [
    {
      name: '去掉 fileUri（必须判红）',
      mutate: (s) => {
        s.picker = s.picker.replace('parameters: { fileUri: uri }', '')
      },
    },
    ...[
      ['篡改系统目标', 'com.huawei.hmos.files\'', 'other.app\''],
      ['无条件跨形态重开', 'if (first)', 'if (false)'],
      ['错误的 PC 回退目标', 'handheld ? PC_FILE_MANAGER_BUNDLE', 'handheld ? FILE_MANAGER_BUNDLE'],
      ['重新引入选择器', 'if (second)', 'openWithPicker(context, uri); if (second)'],
      ['绕过路径转换', 'uriFromPath(target);', 'target;'],
    ].map(([name, before, after]) => ({ name, mutate: s => { s.picker = s.picker.replace(before, after) } })),
    {
      name: '用户可见路径改宽（必须判红）',
      mutate: (s) => {
        s.client = s.client.replace('target.startsWith(root)', 'target.length > 0')
      },
    },
    {
      name: 'methodList 漏掉新桥（必须判红）',
      mutate: (s) => {
        const app = s.webApps[0]
        // 源码里 methodList 跨多行：'openFilePreview' 与 'openFileLocation' 不在同一行，
        // 锚点按实际邻接项 'openFileLocation', 'writeGlassDiag' 定位（夹具锚点滞后）。
        app.source = app.source.replace(
          "'openFileLocation', 'writeGlassDiag'",
          "'writeGlassDiag'",
        )
      },
    },
  ]
  let failed = 0
  for (const item of cases) {
    const copy = structuredClone(base)
    item.mutate(copy)
    const ok = JSON.stringify(copy) !== JSON.stringify(base) && analyze(copy).length > 0
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${item.name}`)
    if (!ok) failed += 1
  }
  return failed
}

const sources = loadSources()
console.log('# 文件管理直达门禁\n')
const mutationFailures = runMutationTests(sources)
console.log('\n# 主体检查')
const errors = analyze(sources)
if (errors.length === 0) {
  console.log('PASS  系统文件管理双形态路由 / 三壳桥接 / 用户可见路径限制均一致')
} else {
  for (const error of errors) console.error(`FAIL  ${error}`)
}

if (mutationFailures > 0 || errors.length > 0) {
  console.error(`\nRESULT: FAIL（变异体失败 ${mutationFailures}，主体错误 ${errors.length}）`)
  process.exit(1)
}
console.log('\nRESULT: PASS')
