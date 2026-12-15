import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source = readFileSync('entry/src/main/ets/pages/WebApp.ets', 'utf8');
const panel = readFileSync('entry/src/main/ets/view/AboutPanel.ets', 'utf8').replace(/\r\n/g, '\n');
const theme = readFileSync('appstate/src/main/ets/ui/HarmonyTheme.ets', 'utf8');
function method(text, name, next) {
  const start = text.indexOf(`  private ${name}(`);
  const end = text.indexOf(next, start);
  assert(start >= 0 && end > start);
  return text.slice(start, end).replace(`private ${name}`, `function ${name}`)
    .replaceAll(': Array<MenuElement>', '').replaceAll(': void', '')
    .replaceAll(': MenuOptions | undefined', '').replaceAll(': MenuOptions', '');
}
function check(text, panelText, themeText = theme) {
  const optionsCode = method(text, 'menuMaterialOptions', '\n  /**');
  for (const api of [23, 25, 26]) {
    for (const available of [false, true]) {
      let constructed = 0;
      const materialClass = class { constructor(value) { constructed++; this.style = value.style; } };
      const options = vm.runInNewContext(`${optionsCode}\nmenuMaterialOptions`, {
        deviceInfo: { sdkApiVersion: api },
        uiMaterial: {
          ImmersiveStyle: available ? { THIN: 'thin', THICK: 'thick' } : undefined,
          ImmersiveMaterial: materialClass,
          isImmersiveMaterialSupported: () => available
        },
        immersiveMaterialOf: (style, subWindow) => style === undefined ? undefined : new materialClass({ style })
      })();
      assert.equal(constructed, api >= 26 && available ? 1 : 0);
      if (api < 26 || !available) assert.equal(options, undefined);
      else {
        assert.equal(options.systemMaterial.style, 'thick');
        assert.equal(options.showInSubWindow, undefined);
      }
    }
  }
  const menuCode = method(text, 'aboutMenu', '\n  /**');
  const menu = vm.runInNewContext(`${menuCode}\naboutMenu`, { $r: (name) => ({ id: name }) });
  for (const [index, tab] of [[0, 'version'], [1, 'oss']]) {
    const state = { aboutOpen: false, aboutTab: '', themeMode: 'light', topBarBg: '#FFFFFF' };
    menu.call(state)[index].action();
    assert.deepEqual(state, { aboutOpen: true, aboutTab: tab, themeMode: 'light', topBarBg: '#FFFFFF' });
    const close = /onClose: \(\): void => \{([\s\S]*?)\}/.exec(text.slice(text.indexOf('        AboutPanel({')));
    assert(close);
    vm.runInNewContext(`(function () {${close[1]}})`).call(state);
    assert.equal(state.aboutOpen, false);
    assert.equal(state.themeMode, 'light');
    assert.equal(state.topBarBg, '#FFFFFF');
  }
  assert(text.includes("WithTheme({ colorMode: this.themeMode === 'dark' ? ThemeColorMode.DARK : ThemeColorMode.LIGHT })"));
  /*
   * 【2026-12-08 晚第五次收口】关于面板回退**实底卡**（原「版本声明」页样式）：
   *   · 上午的 THICK systemMaterial 版真机反馈"太透、字看不清"（自绘 Column 无
   *     AlertDialog 的系统底衬）⇒ 面板内**禁止**再出现 systemMaterial/材质构造；
   *   · 实底双套（浅 96% 白 / 深 96% 深灰）+ backdropBlur + 描边 + 阴影，可读性优先；
   *   · 深浅跟随应用外观（themeDark 入参由 WebApp 按 themeMode 传入）；
   *   · 遮罩保持全透明（用户 2026-11-11「背景不要做其他变化」裁决）。
   */
  assert(!/CustomDialog|window\.blur|\.onBlur\(/.test(panelText));
  assert(!/systemMaterial|dialogMaterial|immersiveMaterialOf|ImmersiveMaterial/.test(panelText),
    '关于面板禁用 systemMaterial（2026-12-08 真机实测过透，字不可读，已裁决回退实底卡）');
  assert(panelText.includes('.backgroundColor(Color.Transparent)'), '遮罩必须保持全透明');
  assert(panelText.includes('@Prop themeDark: boolean'), '面板必须有 themeDark 入参（深浅跟随应用外观）');
  assert(panelText.includes('.backgroundColor(HarmonyAppColor.surface(this.themeDark))'), '实底卡必须跟随应用外观');
  const palette = themeText.match(/export class HarmonyAppColor\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(palette, /static surface\(dark: boolean\): string\s*\{\s*return dark \? '#F71C1C1E' : '#F7FFFFFF';\s*\}/,
    '实底卡必须双套（浅 96% 白 / 深 96% 深灰）');
  assert(panelText.includes('.backdropBlur(12)'), '实底卡保留 backdropBlur(12) 轻透光');
}
check(source, panel);
console.log('PASS native menu options: API/capability fallback, THICK material, default subwindow policy; About actions/close preserve theme; '
  + 'About panel solid readable card (material reverted) with app-appearance theming');
if (process.argv.includes('--self-test')) {
  const mutants = [
    text => text.replace('private menuMaterialOptions(): MenuOptions | undefined {\n    if (deviceInfo.sdkApiVersion < 26)', 'private menuMaterialOptions(): MenuOptions | undefined {\n    if (deviceInfo.sdkApiVersion < 23)'),
    text => text.replace("this.aboutTab = 'version';", "this.aboutTab = 'version'; this.topBarBg = '#000000';"),
    text => text.replace('this.aboutOpen = false;', "this.aboutOpen = false; this.themeMode = 'dark';")
  ];
  for (const mutate of mutants) {
    const changed = mutate(source);
    assert.notEqual(changed, source);
    assert.throws(() => check(changed, panel));
  }
  const panelMutants = [
    p => p.replace(/\n      \.backdropBlur\(12\)\n      \.border\(/, '\n      .border('),
    p => p.replace('HarmonyAppColor.surface(this.themeDark)', 'HarmonyAppColor.surface(false)'),
    p => p.replace('.backgroundColor(Color.Transparent)', ".backgroundColor('#4D000000')"),
    p => p.replace('@Prop themeDark: boolean = false;', '').concat('\n  .systemMaterial(undefined)\n')
  ];
  for (const color of ['#F71C1C1E', '#F7FFFFFF']) {
    const changed = theme.replaceAll(color, '#FFFFFFFF');
    assert.notEqual(changed, theme);
    assert.throws(() => check(source, panel, changed));
  }
  for (const mutate of panelMutants) {
    const changed = mutate(panel);
    assert.notEqual(changed, panel);
    assert.throws(() => check(source, changed));
  }
  console.log(`PASS self-test: ${mutants.length} native menu + ${panelMutants.length} about panel + 2 theme mutations rejected`);
}
