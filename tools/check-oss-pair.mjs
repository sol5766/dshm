#!/usr/bin/env node
/*
 * check-oss-pair.mjs —— 开源方案（ds-harness-remote）· 自研配对链路门禁
 *
 * 【为什么需要】2026-12-09 二次裁决：开源/原生双档并存，开源档只保留免登录扫码配对
 * （受控端出码 → 控制端扫码 → 8 位验证码 → 绑定），并自研完整客户端。配对链路是
 * 自研代码里唯一已可用的部分，必须钉死：X25519/HKDF/HMAC proof 的算法面、双端路由、
 * 面板两档结构、插件内置与 profile 启用、以及「不得残留 DSH Go 字样」。
 *
 * 【用法】node tools/check-oss-pair.mjs [--self-test]
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SELF_TEST = process.argv.includes('--self-test');
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const panel = read('../hostcore/plugins/dshm-remote-pc-entry/lib/client.js');
const pair = read('../hostcore/app/dshm-oss-pair.cjs');
const connectMod = read('../hostcore/app/dshm-oss-connect.cjs');
const hostMod = read('../hostcore/app/dshm-oss-host.cjs');
const secureMod = read('../hostcore/app/oss-secure-transport.mjs');
const profile = read('../hostcore/profile/ondevice/cordis.patch.yml');
const packCore = read('../tools/pack-core.mjs');
const mainJs = read('../hostcore/app/main.js');
const placeHost = read('../tools/place-host-app.mjs');
const vendorManifest = read('../hostcore/thirdparty/ds-harness-remote/package.json');
const vendorClient = read('../hostcore/thirdparty/ds-harness-remote/dist/client.js');

const RISK = [
  '开源协议栈 ds-harness-remote 为第三方 MIT 项目，非本应用代码，其缺陷、漏洞与演进由上游项目与使用者自行承担。',
  '跨网连接需要你自行部署的第三方服务器（会合点）：本应用本地及云端均不设置、不运营任何服务器。',
  '连接信令与可能的中继/TURN 转发经过该服务器；路径暴露程度与可用性取决于你选择的服务器。',
  '同意后为双向开放：本设备可远程其他设备，其他设备也可远程本设备。',
  '因使用开源方案造成的任何损失与本应用无关。',
];

function evaluate({ panelCode, pairCode, profileCode, packCode, mainCode, placeCode = '', vendorCode = '', vendorClientCode = '', connectCode = '', secureCode = '', hostCode = '' }) {
  const fails = [];
  const need = (cond, label) => { if (!cond) fails.push(label); };
  RISK.forEach((text, i) => need(panelCode.includes(text), `P1 风险文案第 ${i + 1} 句缺失`));
  need(panelCode.includes('本地及云端均不设置服务器；因开源方案造成的损失与本应用无关。'), 'P2 免责文案缺失');
  need(panelCode.includes('我已知晓并同意') && panelCode.includes('查看风险并启用') && panelCode.includes('撤回同意'), 'P3 同意门槛/撤回缺失');
  need(panelCode.includes("'鸿蒙设备间（原生）'") && panelCode.includes("'开源方案（扫码配对）'"), 'P4 双档选项卡缺失');
  need(panelCode.includes("activePlan === 'native' ? remoteGroup : ossSection"), 'P5 选项卡切换逻辑缺失');
  /* 2026-12-10 用户裁决（官方-only）：配对 UI 交还插件，本区只保留说明 + 打开 Remote + 重置。 */
  need(panelCode.includes('扫码配对') && panelCode.includes('粘贴配对二维码内容') && panelCode.includes('打开 Remote 界面'), 'P6 远程端扫码/粘贴入口或官方 Remote 入口缺失');
  need(panelCode.includes('重置 Remote 状态'), 'P7 缺少重置 Remote 状态入口（清插件存储与服务器绑定）');
  need(!panelCode.includes('DSH Go') && !panelCode.includes('dsh go'), 'P8 不得出现 DSH Go 字样');
  need(!/DSH Go|dsh-go/.test(vendorClientCode), 'P28 上游 Remote 客户端不得出现 DSH Go/dsh-go 品牌');
  need(vendorClientCode.includes('DSHM'), 'P29 上游 Remote 客户端必须显示 DSHM 品牌');
  need(pairCode.includes('crypto.diffieHellman') && pairCode.includes('hkdfSync') && pairCode.includes("createHmac('sha256'"), 'P9 proof 必须是 X25519+HKDF+HMAC');
  for (const route of ['/dshm-oss/api/host/create', '/dshm-oss/api/host/confirm', '/dshm-oss/api/host/status', '/dshm-oss/api/pair', '/dshm-oss/api/pair/status']) {
    need(pairCode.includes(route), `P10 缺少路由 ${route}`);
  }
  need(pairCode.includes('device-pairing/sessions') && pairCode.includes('/resolve') && pairCode.includes('/claim'), 'P11 配对协议端点缺失');
  need(/^- insert:\s*\n[ \t]+- id: ds-harness-remote\s*$/m.test(profileCode) && profileCode.includes('enabled: true') && /role: both/.test(profileCode), 'P12 profile 未启用 ds-harness-remote（A 路要求 insert/enabled/role=both）');
  need(packCode.includes('embedOssRemotePlugin') && packCode.includes("'hostcore', 'thirdparty'"), 'P13 pack-core 未内置 vendor');
  need(mainCode.includes('registerOssPair(ctx'), 'P14 宿主未注册配对模块');
  need(placeCode.includes("FILES.push('dshm-oss-pair.cjs')") && placeCode.includes("FILES.push('vendor-qrcode.cjs')"), 'P15 宿主打包清单缺少配对模块/QR 库（漏掉=启动即崩）');
  let vendorDsh = null;
  try { vendorDsh = JSON.parse(vendorCode).dsh; } catch (e) { vendorDsh = null; }
  /* A 路（2026-12-10 用户裁决）：必须启用上游官方 Web 客户端（完整 Remote UI），
   * 且 platform=web + inject 声明齐全（缺 inject 客户端加载即崩）。 */
  need(vendorDsh !== null && vendorDsh.client !== undefined && vendorDsh.client.platform === 'web'
    && Array.isArray(vendorDsh.client.inject) && vendorDsh.client.inject.length >= 8, 'P16 插件必须声明 dsh.client（platform=web + inject 齐全，A 路官方 Remote UI）');
  /* S3: 远程会话连接 */
  for (const route of ['/dshm-oss/api/connect', '/dshm-oss/api/session/history', '/dshm-oss/api/session/send']) {
    need(connectCode.includes(route), 'P17 missing session route ' + route);
  }
  need(connectCode.includes('AdaptiveTransport') && connectCode.includes('RemoteClientCore') && connectCode.includes('HarnessAlphaClient'), 'P18 client stack not assembled');
  need(connectCode.includes('forceRelay: true'), 'P19 forceRelay required on device');
  need(secureCode.includes('NoiseIkSession') && secureCode.includes('SecureMessageCodec'), 'P20 noise wrapper missing');
  need(placeCode.includes("FILES.push('dshm-oss-connect.cjs')") && placeCode.includes("FILES.push('oss-secure-transport.mjs')"), 'P21 packaging missing connect modules');
  need(placeCode.includes("FILES.push('dshm-oss-plugin-bridge.cjs')"), 'P26 宿主打包清单缺少插件桥接模块（漏掉=配对同步崩溃）');
  need(pairCode.includes('syncPluginState') && connectCode.includes('syncPluginState'), 'P27 配对/客户端启动未接插件同步（A 路 Remote UI 不可见）');
  /* A 路（2026-12-10 裁决）：开源方案区改为配对/被远程网关 + 一键打开官方 Remote UI。 */
  need(panelCode.includes('打开 Remote 界面') && panelCode.includes('重置 Remote 状态')
    && panelCode.includes('扫码配对') && !panelCode.includes('/dshm-oss/api/host/create'), 'P22 开源方案区缺件（远程端扫码/被远程打开 Remote/重置；受控端自建出码应已移除）');
  /* 平板矮屏：登录方式页签（DSHM/各扫码/密码）必须在可视区，不能被弹窗滚动挤出。 */
  need(panelCode.includes('.dshRemoteLoginTabs{display:flex !important')
    && panelCode.includes('@media (max-height:760px)')
    && panelCode.includes('.dshRemoteEnable{min-height:0 !important')
    && panelCode.includes('.dshRemoteLoginContent{height:auto !important')
    && panelCode.includes('watchRemoteLoginUi'), 'P30 远程登录弹窗缺少平板矮屏适配（页签可见性/紧凑布局）');
  /* S3 受控端 host 侧：自动上线 */
  need(mainCode.includes('registerOssHost(ctx'), 'P23 宿主未注册受控端模块');
  need(placeCode.includes("FILES.push('dshm-oss-host.cjs')"), 'P24 打包清单缺少受控端模块（漏掉=require 崩）');
  need(hostCode.includes("new cryptoMod.NoiseIkSession") && hostCode.includes("role: 'responder'")
    && hostCode.includes('connect.incoming') && hostCode.includes("'relay.attach'")
    && hostCode.includes('dispatchRpc') && hostCode.includes('openWireStream')
    && hostCode.includes('CALL_ALLOWLIST') && hostCode.includes('STREAM_ALLOWLIST')
    && hostCode.includes('/dshm-oss/api/host/state') && hostCode.includes('/api/v1/auth/refresh'),
    'P25 受控端 host 侧缺件（Noise responder/relay 数据腿/本地网关分派/令牌刷新）');
  /* 远程登录页三端紧凑排版：去掉与页头重复的标题/说明、调小字号，保留开源项目链接。 */
  need(panelCode.includes('.dshRemoteLoginHeading{display:none !important')
    && panelCode.includes('.dshRemotePage:has(.dshRemoteEnable) .dshRemotePageHeader p{display:none !important')
    && panelCode.includes('.dshRemotePage:has(.dshRemoteEnable) .dshRemotePageHeader strong{font-size:14px !important')
    && panelCode.includes('.dshRemotePage .dshRemoteStarLink{font-size:11px !important')
    && !/\.dshRemoteStarLink\{[^}]*display:none/.test(panelCode),
    'P31 远程登录页紧凑排版缺失（重复标题/说明隐藏、字号压缩、保留开源链接）');
  return fails;
}

function proofTest() {
  const { pairingProof } = require('../hostcore/app/dshm-oss-pair.cjs');
  const crypto = require('node:crypto');
  const b = crypto.generateKeyPairSync('x25519', { publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'der' } });
  const a = crypto.generateKeyPairSync('x25519', { publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'der' } });
  const identity = { privateDer: a.privateKey.toString('base64url'), publicKey: a.publicKey.subarray(-32).toString('base64url') };
  const serverPub = b.publicKey.subarray(-32).toString('base64url');
  const p1 = pairingProof(identity, serverPub, 'sess-1', 'mobile', '/api/v1/x', '{}');
  const p2 = pairingProof(identity, serverPub, 'sess-1', 'mobile', '/api/v1/x', '{}');
  assert.equal(p1, p2, 'proof 必须确定性');
  assert.match(p1, /^[A-Za-z0-9_-]{43}$/, 'proof 必须是 32 字节 base64url');
  const p3 = pairingProof(identity, serverPub, 'sess-2', 'mobile', '/api/v1/x', '{}');
  assert.notEqual(p1, p3, 'sessionId 必须影响 proof');
}

if (SELF_TEST) {
  const base = { panelCode: panel, pairCode: pair, profileCode: profile, packCode: packCore, mainCode: mainJs, placeCode: placeHost, vendorCode: vendorManifest, vendorClientCode: vendorClient, connectCode: connectMod, secureCode: secureMod, hostCode: hostMod };
  if (evaluate(base).length > 0) { console.error('FAIL：未变异即红：' + evaluate(base).join('；')); process.exit(1); }
  const mutations = [
    ['M1 删一条风险文案', () => ({ ...base, panelCode: panel.replace(RISK[4], '') })],
    ['M2 删双档选项卡', () => ({ ...base, panelCode: panel.replaceAll('开源方案（扫码配对）', '开源') })],
    ['M3 删 proof 算法', () => ({ ...base, pairCode: pair.replace('crypto.diffieHellman', 'fake') })],
    ['M4 profile 停用', () => ({ ...base, profileCode: profile.replace('enabled: true', 'enabled: false') })],
    ['M5 移除官方 Web 客户端', () => ({ ...base, vendorCode: vendorManifest.replace('"client"', '"clientDisabled"') })],
    ['M6 拆掉会话连接', () => ({ ...base, connectCode: connectMod.replaceAll('AdaptiveTransport', 'NoopTransport') })],
    ['M7 打包漏连接模块', () => ({ ...base, placeCode: placeHost.replaceAll("FILES.push('dshm-oss-connect.cjs');", '') })],
    ['M8 打包漏受控端模块', () => ({ ...base, placeCode: placeHost.replaceAll("FILES.push('dshm-oss-host.cjs');", '') })],
    ['M9 宿主不注册受控端', () => ({ ...base, mainCode: mainJs.replaceAll('registerOssHost(ctx', 'noopOssHost(ctx') })],
    ['M10 受控端缺 Noise responder', () => ({ ...base, hostCode: hostMod.replaceAll("role: 'responder'", "role: 'initiator'") })],
    ['M11 面板删重置入口', () => ({ ...base, panelCode: panel.replaceAll('重置 Remote 状态', '清空') })],
  ['M12 打包漏插件桥接', () => ({ ...base, placeCode: placeHost.replaceAll("FILES.push('dshm-oss-plugin-bridge.cjs');", '') })],
  ['M13 恢复 DSH Go 品牌', () => ({ ...base, vendorClientCode: vendorClient.replace('DSHM', 'DSH Go') })],
  ['M14 删平板矮屏登录页签适配', () => ({ ...base, panelCode: panel.replace('@media (max-height:760px)', '@media (max-height:1px)') })],
  ];
  let passed = 0;
  for (const [label, mutate] of mutations) {
    if (evaluate(mutate()).length === 0) { console.error(`FAIL：${label} 没有判红`); process.exit(1); }
    passed += 1;
  }
  console.log(`OK：check-oss-pair --self-test ${passed}/${mutations.length} 个变异体全部判红`);
  process.exit(0);
}

const fails = evaluate({ panelCode: panel, pairCode: pair, profileCode: profile, packCode: packCore, mainCode: mainJs, placeCode: placeHost, vendorCode: vendorManifest, vendorClientCode: vendorClient, connectCode: connectMod, secureCode: secureMod, hostCode: hostMod });
if (fails.length > 0) { console.error('FAIL：' + fails.join('；')); process.exit(1); }
const home = mkdtempSync(join(tmpdir(), 'oss-pair-'));
try { proofTest(); } finally { rmSync(home, { recursive: true, force: true }); }
console.log('PASS 开源档·自研配对链路：双档/同意门槛/五条风险/双端路由/X25519 proof 确定性。');
