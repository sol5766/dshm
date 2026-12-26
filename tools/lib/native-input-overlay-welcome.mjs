import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

export const nativeInputOverlayWelcomeFile = 'node_modules/@deepseek-ai/dsh-client-ui-settings-models/lib/client.js';

const PREVIEW = '/* DSHM_NATIVE_INPUT_OVERLAY_SKIP_PREVIEW_NOTICE */';
const SURFACE = 'globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__';
const skip = mode => `${SURFACE}!==\`${mode}\``;
const guard = (...modes) => `if(!nativeShell${modes.map(mode => `&&${skip(mode)}`).join('')})`;
const BODY = 'ctx.slots.inject(`settings.onboarding`,()=>ctx.slots.register({name:`settings.onboarding`,id:`welcome-notice`,order:-100,inject:welcomeInjected},WelcomeNotice));';
const WELCOME = {
  original: `${guard()}${BODY}`,
  legacy: `${PREVIEW}${guard('input-overlay')}${BODY}`,
  canonical: `${PREVIEW}${guard('input-overlay', 'plugin-manager-slot')}${BODY}`,
};
const AUTO = {
  original: 'getSnapshot:()=>!nativeShell&&(config.credentialOnboarding.get()??ABSENT_CREDENTIAL_ONBOARDING)',
  canonical: `getSnapshot:()=>!nativeShell&&${skip('plugin-manager-slot')}&&(config.credentialOnboarding.get()??ABSENT_CREDENTIAL_ONBOARDING)`,
};
const OFFICIAL = {
  id: 'id:`deepseek-official`',
  register: 'ctx.slots.inject(`settings.onboarding`,()=>ctx.slots.register({name:`settings.onboarding`,id:`deepseek-official`,children:{"settings.models.sign-in":{kind:`single`,scope:`root`}},order:0,inject:deepSeekOnboardingInjected},DeepSeekOnboardingDialog))',
};

const ANCHORS = {
  preview: PREVIEW, body: BODY, welcomeOriginal: WELCOME.original, welcomeLegacy: WELCOME.legacy, welcomeCanonical: WELCOME.canonical,
  autoOriginal: AUTO.original, autoCanonical: AUTO.canonical, officialId: OFFICIAL.id, officialRegister: OFFICIAL.register,
};
const count = (source, needle) => source.split(needle).length - 1;
const countsOf = source => Object.fromEntries(Object.entries(ANCHORS).map(([key, needle]) => [key, count(source, needle)]));
const same = (actual, expected) => Object.keys(expected).every(key => actual[key] === expected[key]);

// Valid states: original -> legacy (input-overlay only) -> canonical (input-overlay + plugin-manager-slot).
const STATE = {
  original: { preview: 0, body: 1, welcomeOriginal: 1, welcomeLegacy: 0, welcomeCanonical: 0, autoOriginal: 1, autoCanonical: 0, officialId: 1, officialRegister: 1 },
  legacy: { preview: 1, body: 1, welcomeOriginal: 0, welcomeLegacy: 1, welcomeCanonical: 0, autoOriginal: 1, autoCanonical: 0, officialId: 1, officialRegister: 1 },
  canonical: { preview: 1, body: 1, welcomeOriginal: 0, welcomeLegacy: 0, welcomeCanonical: 1, autoOriginal: 0, autoCanonical: 1, officialId: 1, officialRegister: 1 },
};

function stateOf(counts) {
  const state = Object.keys(STATE).find(name => same(counts, STATE[name]));
  if (state) return state;
  const detail = JSON.stringify(counts);
  if (counts.officialId !== 1 || counts.officialRegister !== 1) throw new Error(`Native welcome official onboarding anchor changed: id hits=${counts.officialId}, register hits=${counts.officialRegister}, expected 1`);
  if (Object.values(counts).some(hits => hits > 1)) throw new Error(`Native welcome anchor duplicated: ${detail}`);
  if (counts.welcomeOriginal + counts.welcomeLegacy + counts.welcomeCanonical === 0) throw new Error(`Native welcome registration anchor missing: ${detail}`);
  if (counts.autoOriginal + counts.autoCanonical === 0) throw new Error(`Native welcome automatic snapshot anchor missing: ${detail}`);
  throw new Error(`Native welcome patch state is partial or invalid: ${detail}`);
}

// input-overlay skips only the passive preview notice. plugin-manager-slot also skips the welcome notice
// and automatic official onboarding snapshot; deepseek-official, explicit login and other modes stay untouched.
// Original, legacy and canonical sources are accepted; missing, duplicated or partial anchors throw.
export function nativeInputOverlayWelcomeSource(source) {
  if (typeof source !== 'string') throw new TypeError('Native welcome source must be a string');
  const state = stateOf(countsOf(source));
  if (state === 'canonical') return source;
  const next = source.replace(WELCOME[state], () => WELCOME.canonical).replace(AUTO.original, () => AUTO.canonical);
  const after = countsOf(next);
  if (!same(after, STATE.canonical)) throw new Error(`Native welcome patch did not produce the canonical state: ${JSON.stringify(after)}`);
  return next;
}

export function patchNativeInputOverlayWelcome(stage, log = () => {}) {
  const file = join(stage, nativeInputOverlayWelcomeFile);
  if (!existsSync(file)) throw new Error(`[pack-core] Native input-overlay welcome: missing ${file}`);
  const source = readFileSync(file, 'utf8');
  const patched = nativeInputOverlayWelcomeSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native welcome: input-overlay skips preview; plugin-manager-slot skips welcome notice and automatic official onboarding');
  return true;
}

const compile = (params, body) => runInNewContext(`(function(${params}){${body}})`, {});
const guardFn = condition => compile('nativeShell,globalThis', `return ${condition}`);
const autoFn = expression => compile('nativeShell,globalThis,config,ABSENT_CREDENTIAL_ONBOARDING', `const getSnapshot=${expression};return getSnapshot()`);

function selfTest() {
  const shell = 'const nativeShell=`dshDesktop`in globalThis;';
  const fixture = `${shell}const automatic={${AUTO.original},subscribe:listener=>config.credentialOnboarding.subscribe(listener)};${WELCOME.original}${OFFICIAL.register}`;
  const legacyFixture = fixture.replace(WELCOME.original, () => WELCOME.legacy);
  const patched = nativeInputOverlayWelcomeSource(fixture);
  assert.equal(nativeInputOverlayWelcomeSource(legacyFixture), patched, 'legacy input converges to canonical');
  assert.equal(nativeInputOverlayWelcomeSource(patched), patched, 'canonical input is idempotent');
  assert.ok(patched.includes(`${PREVIEW}${guard('input-overlay', 'plugin-manager-slot')}`), 'welcome guard covers both modes');
  assert.ok(patched.includes(AUTO.canonical) && patched.includes(shell), 'automatic guard added; dshDesktop not faked');
  assert.deepEqual([count(patched, BODY), count(patched, OFFICIAL.id), count(patched, OFFICIAL.register)], [1, 1, 1], 'welcome body and official anchors retained');
  assert.ok(patched.includes('subscribe:listener=>config.credentialOnboarding.subscribe(listener)'), 'subscription untouched');

  const bad = [
    ['missing welcome anchor', fixture.replace(WELCOME.original, ''), /registration anchor missing/],
    ['duplicate welcome anchor', `${fixture}${WELCOME.original}`, /anchor duplicated/],
    ['missing automatic anchor', fixture.replace(AUTO.original, ''), /automatic snapshot anchor missing/],
    ['duplicate automatic anchor', `${fixture}${AUTO.original}`, /anchor duplicated/],
    ['missing official anchor', fixture.replace(OFFICIAL.register, ''), /official onboarding anchor changed/],
    ['duplicate official anchor', `${fixture}${OFFICIAL.register}`, /official onboarding anchor changed/],
    ['changed official id', fixture.replace(OFFICIAL.id, 'id:`changed`'), /official onboarding anchor changed/],
    ['marker only', fixture.replace(WELCOME.original, () => `${PREVIEW}${BODY}`), /registration anchor missing/],
    ['canonical welcome with original automatic', fixture.replace(WELCOME.original, () => WELCOME.canonical), /partial or invalid/],
    ['legacy welcome with canonical automatic', legacyFixture.replace(AUTO.original, () => AUTO.canonical), /partial or invalid/],
    ['original welcome with canonical automatic', fixture.replace(AUTO.original, () => AUTO.canonical), /partial or invalid/],
    ['patched welcome with original automatic', patched.replace(AUTO.canonical, () => AUTO.original), /partial or invalid/],
    ['duplicate preview marker', `${patched}${PREVIEW}`, /anchor duplicated/],
    ['non-string source', null, TypeError],
  ];
  for (const [name, input, pattern] of bad) assert.throws(() => nativeInputOverlayWelcomeSource(input), pattern, name);

  const shouldRegister = guardFn(guard('input-overlay', 'plugin-manager-slot').slice(3, -1));
  const auto = autoFn(AUTO.canonical.slice('getSnapshot:'.length));
  const configWith = value => ({ credentialOnboarding: { get: () => value } });
  const g = mode => ({ __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode });
  const choices = [[undefined, true], [false, false], [true, true]];
  for (const mode of [undefined, 'settings', 'shell-overlay', 'native-menu', 'command-menu']) {
    assert.equal(shouldRegister(false, g(mode)), true, `welcome kept outside native surfaces (${String(mode)})`);
    for (const [choice, expected] of choices) assert.equal(auto(false, g(mode), configWith(choice), true), expected, `automatic unchanged (${String(mode)}, ${String(choice)})`);
  }
  for (const mode of ['input-overlay', 'plugin-manager-slot']) assert.equal(shouldRegister(false, g(mode)), false, `${mode} skips welcome notice`);
  assert.equal(shouldRegister(true, g('plugin-manager-slot')), false, 'nativeShell policy preserved');
  for (const [choice, expected] of choices) {
    assert.equal(auto(false, g('input-overlay'), configWith(choice), true), expected, `input-overlay automatic unchanged (${String(choice)})`);
    assert.equal(auto(false, g('plugin-manager-slot'), configWith(choice), true), false, `plugin-manager-slot automatic false (${String(choice)})`);
  }
  assert.equal(auto(true, g('settings'), configWith(true), true), false, 'nativeShell automatic unchanged');
}

if (process.argv.includes('--self-test')) selfTest();