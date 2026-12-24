import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

export const nativeInputOverlayWelcomeFile =
  'node_modules/@deepseek-ai/dsh-client-ui-settings-models/lib/client.js';

const WELCOME_MARKER = '/* DSHM_NATIVE_INPUT_OVERLAY_SKIP_PREVIEW_NOTICE */';
const WELCOME_REGISTER =
  'if(!nativeShell)ctx.slots.inject(`settings.onboarding`,()=>ctx.slots.register({name:`settings.onboarding`,id:`welcome-notice`,order:-100,inject:welcomeInjected},WelcomeNotice));';
const WELCOME_REGISTER_BODY = WELCOME_REGISTER.slice('if(!nativeShell)'.length);
const WELCOME_GUARD =
  '!nativeShell&&globalThis.__DSHM_NATIVE_PLUGIN_SURFACE_MODE__!==`input-overlay`';
const OFFICIAL_ONBOARDING_ID = 'id:`deepseek-official`';

/** Skip only the product preview notice inside the native input-overlay WebView. */
export function nativeInputOverlayWelcomeSource(source) {
  if (source.includes(WELCOME_MARKER)) return source;
  const hits = source.split(WELCOME_REGISTER).length - 1;
  if (hits !== 1) {
    throw new Error(`Native input-overlay preview notice anchor changed: hits=${hits}, expected 1`);
  }
  const officialHits = source.split(OFFICIAL_ONBOARDING_ID).length - 1;
  if (officialHits !== 1) {
    throw new Error(`Native input-overlay official onboarding anchor changed: hits=${officialHits}, expected 1`);
  }
  const guarded = `${WELCOME_MARKER}if(${WELCOME_GUARD})${WELCOME_REGISTER.slice('if(!nativeShell)'.length)}`;
  const next = source.replace(WELCOME_REGISTER, () => guarded);
  if (next.split(OFFICIAL_ONBOARDING_ID).length - 1 !== officialHits) {
    throw new Error('Native input-overlay preview patch changed official onboarding registration');
  }
  return next;
}

export function patchNativeInputOverlayWelcome(stage, log = () => {}) {
  const file = join(stage, nativeInputOverlayWelcomeFile);
  if (!existsSync(file)) throw new Error(`[pack-core] Native input-overlay welcome: missing ${file}`);
  const source = readFileSync(file, 'utf8');
  const patched = nativeInputOverlayWelcomeSource(source);
  if (patched === source) return false;
  writeFileSync(file, patched, 'utf8');
  log('[pack-core] Native input-overlay mode skips only the stock preview welcome notice');
  return true;
}

function selfTest() {
  const fixture = [
    WELCOME_REGISTER,
    'ctx.slots.inject(`settings.onboarding`,()=>ctx.slots.register({name:`settings.onboarding`,id:`deepseek-official`},DeepSeekOnboardingDialog));',
  ].join('');
  const patched = nativeInputOverlayWelcomeSource(fixture);
  assert.ok(patched.includes(`${WELCOME_MARKER}if(${WELCOME_GUARD})`));
  assert.equal(patched.split(WELCOME_REGISTER_BODY).length - 1, 1,
    'normal registration body remains, guarded only by the input-overlay mode predicate');
  assert.equal(patched.split(OFFICIAL_ONBOARDING_ID).length - 1, 1,
    'the official DeepSeek onboarding registration must remain untouched');
  assert.equal(nativeInputOverlayWelcomeSource(patched), patched, 'the patch must be idempotent');

  const shouldRegister = runInNewContext(`(function(nativeShell,globalThis){return ${WELCOME_GUARD}})`, {});
  for (const mode of [undefined, 'settings', 'shell-overlay', 'native-menu', 'command-menu']) {
    assert.equal(shouldRegister(false, { __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: mode }), true,
      `preview remains available outside dedicated input-overlay mode (${String(mode)})`);
  }
  assert.equal(shouldRegister(false, { __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'input-overlay' }), false,
    'only the dedicated input-overlay surface skips the passive preview notice');
  assert.equal(shouldRegister(true, { __DSHM_NATIVE_PLUGIN_SURFACE_MODE__: 'input-overlay' }), false,
    'the existing native-shell policy remains in force');
  assert.throws(() => nativeInputOverlayWelcomeSource(fixture.replace(WELCOME_REGISTER, '')),
    /preview notice anchor changed/);
  assert.throws(() => nativeInputOverlayWelcomeSource(fixture.replace(OFFICIAL_ONBOARDING_ID, 'id:`changed`')),
    /official onboarding anchor changed/);
}

if (process.argv.includes('--self-test')) selfTest();
