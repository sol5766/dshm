/**
 * R54 字段状态专项门禁（离线）。
 * 静态核对 CompatNodeView 的边框 helper、输入框共用与 Switch 配置，
 * 再在 vm 中实际回放 fieldBorderColor 优先级与 SwitchControl 属性/只读事件。
 * 由 check-compat-actions-r54.mjs 调用；不读取 dist、设备或凭据。
 */

const TAG_FIELD = '[FIELD-STATES]';
const TAG_SWITCH = '[SWITCH]';
const COLOR = {
  error: 'app.color.desktop_state_error_primary',
  focus: 'app.color.desktop_state_business_primary',
  hairline: 'app.color.desktop_hairline_l4',
  actionFill: 'app.color.desktop_action_fill'
};

function stripAccess(method) {
  return method.replace(/^\s*(?:private|public|protected)\s+/, '');
}

export function checkCompatFieldStates(source, helpers) {
  const problems = [];
  const add = (tag, message) => { problems.push(`${tag} ${message}`); };
  if (typeof source !== 'string' || source.length === 0) {
    add(TAG_FIELD, 'CompatNodeView 源码为空');
    return problems;
  }
  const { matchBrace, sanitizeTs, vm } = helpers;
  const method = (name) => {
    const header = new RegExp('^[ \\t]*(?:private[ \\t]+)?' + name + '\\([^)]*\\)[^\\n{]*\\{', 'm');
    const match = header.exec(source);
    if (!match) { return ''; }
    const open = source.indexOf('{', match.index + match[0].length - 1);
    const close = matchBrace(source, open);
    return close < 0 ? '' : source.slice(match.index, close + 1);
  };

  const isEditable = method('isEditable');
  const fieldBorder = method('fieldBorderColor');
  const textInput = method('TextInputControl');
  const textarea = method('TextareaControl');
  const switchCtl = method('SwitchControl');

  if (!isEditable) { add(TAG_FIELD, '缺少 isEditable() 只读门禁'); }

  if (!fieldBorder) {
    add(TAG_FIELD, 'CompatNodeView 缺少 fieldBorderColor() 共享边框 helper');
  } else {
    if (!fieldBorder.includes('this.slot.invalid')) { add(TAG_FIELD, 'fieldBorderColor() 未判断 invalid'); }
    if (!fieldBorder.includes('this.focused')) { add(TAG_FIELD, 'fieldBorderColor() 未判断 focused'); }
    for (const pair of [['invalid', COLOR.error], ['focused', COLOR.focus], ['default', COLOR.hairline]]) {
      if (!fieldBorder.includes(`$r('${pair[1]}')`)) {
        add(TAG_FIELD, `fieldBorderColor() 缺少 ${pair[0]} 颜色 ${pair[1]}`);
      }
    }
    const invalidAt = fieldBorder.indexOf('this.slot.invalid');
    const primaryAt = fieldBorder.indexOf(COLOR.focus);
    if (invalidAt >= 0 && primaryAt >= 0 && invalidAt > primaryAt) {
      add(TAG_FIELD, 'fieldBorderColor() invalid 优先级必须高于聚焦态');
    }
  }

  for (const pair of [['TextInputControl', textInput], ['TextareaControl', textarea]]) {
    const name = pair[0];
    const body = pair[1];
    if (!body) { add(TAG_FIELD, `缺少 ${name}() Builder`); continue; }
    const border = /\.border\(\{[\s\S]*?\}\)/.exec(body);
    if (!border || !border[0].includes('width: DESKTOP_HAIRLINE_BORDER') ||
      !border[0].includes('color: this.fieldBorderColor()')) {
      add(TAG_FIELD, `${name}() 必须通过 this.fieldBorderColor() 复用边框色`);
    }
    if (body.includes(COLOR.error) || body.includes(COLOR.hairline)) {
      add(TAG_FIELD, `${name}() 不得内联边框颜色分支`);
    }
    if (!body.includes('.enabled(this.slot.isEditable())')) { add(TAG_FIELD, `${name}() 只读门禁丢失`); }
    if (!body.includes('.focusBox(desktopFocusBox())')) { add(TAG_FIELD, `${name}() 焦点框丢失`); }
    if (!body.includes('.onFocus(') || !body.includes('.onBlur(')) {
      add(TAG_FIELD, `${name}() 焦点事件门禁丢失`);
    }
  }

  if (!switchCtl) {
    add(TAG_SWITCH, '缺少 SwitchControl() Builder');
  } else {
    if (!/\.systemMaterial\(\s*controlMaterial\(\s*\)\s*\)/.test(switchCtl)) {
      add(TAG_SWITCH, 'Switch 必须保留 systemMaterial(controlMaterial())');
    }
    if (!/\.width\(\s*36\s*\)/.test(switchCtl) || !/\.height\(\s*20\s*\)/.test(switchCtl)) {
      add(TAG_SWITCH, 'Switch 尺寸必须为 36×20');
    }
    if (!/\.selectedColor\(\s*\$r\(\s*'app\.color\.desktop_action_fill'\s*\)\s*\)/.test(switchCtl)) {
      add(TAG_SWITCH, 'Switch selectedColor 必须为 desktop_action_fill');
    }
    if (!/\.switchStyle\(\s*desktopGeneralSwitchStyle\(\s*this\.slot\.boolValue\s*\)\s*\)/.test(switchCtl)) {
      add(TAG_SWITCH, 'Switch 必须使用 desktopGeneralSwitchStyle(this.slot.boolValue)');
    }
    if (!/\.enabled\(\s*this\.slot\.isEditable\(\s*\)\s*\)/.test(switchCtl)) {
      add(TAG_SWITCH, 'Switch 只读 enabled 门禁丢失');
    }
    if (!/on\s*===\s*this\.slot\.boolValue/.test(switchCtl) ||
      !/!\s*this\.slot\.isEditable\(\)/.test(switchCtl) ||
      !switchCtl.includes("this.emit('toggle', on)")) {
      add(TAG_SWITCH, 'Switch 同值/只读/toggle 回发门禁丢失');
    }
    if (!/import\s*\{[^}]*\bdesktopGeneralSwitchStyle\b[^}]*\}\s*from\s*['"]\.\/DesktopGeneralSwitch['"]/.test(source)) {
      add(TAG_SWITCH, 'CompatNodeView 必须从 ./DesktopGeneralSwitch 导入 desktopGeneralSwitchStyle');
    }
  }

  let SlotCtor = null;
  if (isEditable) {
    try {
      SlotCtor = vm.runInNewContext(sanitizeTs('(class Slot {\n' + isEditable + '\n})'));
    } catch (err) {
      add(TAG_FIELD, `isEditable 回放异常: ${err && err.message ? err.message : String(err)}`);
    }
  }

  if (fieldBorder && SlotCtor) {
    try {
      const FieldView = vm.runInNewContext(sanitizeTs('class View {\n' + stripAccess(fieldBorder) + '\n}\n;View'), {
        $r: (name) => name
      });
      const cases = [
        [true, false, false, false, true, COLOR.error],
        [true, false, false, false, false, COLOR.error],
        [true, true, false, false, true, COLOR.error],
        [false, false, false, false, true, COLOR.focus],
        [false, false, false, false, false, COLOR.hairline],
        [false, true, false, false, true, COLOR.hairline],
        [false, false, true, false, true, COLOR.hairline],
        [false, false, false, true, true, COLOR.hairline]
      ];
      for (const row of cases) {
        const slot = new SlotCtor();
        slot.invalid = row[0];
        slot.disabled = row[1];
        slot.readOnly = row[2];
        slot.loading = row[3];
        const view = new FieldView();
        view.slot = slot;
        view.focused = row[4];
        const actual = view.fieldBorderColor();
        if (actual !== row[5]) {
          add(TAG_FIELD, `fieldBorderColor(invalid=${row[0]},disabled=${row[1]},readOnly=${row[2]},` +
            `loading=${row[3]},focused=${row[4]}) 期望 ${row[5]} 实际 ${actual}`);
        }
      }
    } catch (err) {
      add(TAG_FIELD, `fieldBorderColor 回放异常: ${err && err.message ? err.message : String(err)}`);
    }
  }

  if (switchCtl && SlotCtor) {
    try {
      SlotCtor.prototype.a11yLabel = function () { return this.a11yName; };
      let current = null;
      const chain = () => new Proxy({}, {
        get(_target, prop) {
          if (prop === 'then') { return undefined; }
          return (...args) => {
            if (current) {
              current.calls.push([String(prop), args]);
              if (prop === 'hoverEffect') { current.hoverEffect = args[0]; }
              if (prop === 'onChange') { current.onChange = args[0]; }
            }
            return chain();
          };
        }
      });
      const SwitchView = vm.runInNewContext(sanitizeTs('class View {\n' + stripAccess(switchCtl) + '\n}\n;View'), {
        ToggleType: { Switch: 'Switch' },
        HoverEffect: { None: 'None' },
        Toggle: (props) => {
          if (current) { current.toggleProps = props; }
          return chain();
        },
        controlMaterial: () => 'material:control',
        desktopGeneralSwitchStyle: (on) => {
          if (current) { current.styleArg = on; }
          return { fixtureSwitch: on };
        },
        $r: (name) => name,
        desktopFocusBox: () => 'focus:box'
      });
      const scenarios = [
        { bool: true, disabled: false, readOnly: false, loading: false },
        { bool: false, disabled: false, readOnly: false, loading: false },
        { bool: false, disabled: true, readOnly: false, loading: false },
        { bool: false, disabled: false, readOnly: true, loading: false },
        { bool: false, disabled: false, readOnly: false, loading: true }
      ];
      for (const scenario of scenarios) {
        const state = { calls: [], events: [], onChange: null, toggleProps: null, styleArg: 'unset' };
        current = state;
        const view = new SwitchView();
        const slot = new SlotCtor();
        slot.boolValue = scenario.bool;
        slot.a11yName = 'Spoken switch';
        slot.description = 'Extra help';
        slot.disabled = scenario.disabled;
        slot.readOnly = scenario.readOnly;
        slot.loading = scenario.loading;
        view.slot = slot;
        view.emit = (type, value) => { state.events.push([type, value]); };
        view.SwitchControl();
        const editable = !scenario.disabled && !scenario.readOnly && !scenario.loading;
        const desc = `bool=${scenario.bool},disabled=${scenario.disabled},readOnly=${scenario.readOnly},` +
          `loading=${scenario.loading}`;
        if (!state.toggleProps || state.toggleProps.type !== 'Switch' ||
          state.toggleProps.isOn !== scenario.bool) {
          add(TAG_SWITCH, `${desc} Toggle 必须使用 ToggleType.Switch 与 isOn=slot.boolValue`);
        }
        const findCall = (name) => state.calls.find((entry) => entry[0] === name);
        const expectArg = (name, expected) => {
          const call = findCall(name);
          if (!call) { add(TAG_SWITCH, `${desc} 缺少 .${name}()`); return; }
          if (call[1][0] !== expected) {
            add(TAG_SWITCH, `${desc} .${name}() 期望 ${JSON.stringify(expected)} 实际 ${JSON.stringify(call[1][0])}`);
          }
        };
        expectArg('systemMaterial', 'material:control');
        expectArg('width', 36);
        expectArg('height', 20);
        expectArg('selectedColor', COLOR.actionFill);
        expectArg('enabled', editable);
        expectArg('accessibilityText', 'Spoken switch');
        expectArg('accessibilityDescription', 'Extra help');
        expectArg('focusBox', 'focus:box');
        expectArg('focusOnTouch', false);
        const styleCall = findCall('switchStyle');
        if (!styleCall) {
          add(TAG_SWITCH, `${desc} 缺少 .switchStyle()`);
        } else if (state.styleArg !== scenario.bool ||
          !styleCall[1][0] || styleCall[1][0].fixtureSwitch !== scenario.bool) {
          add(TAG_SWITCH, `${desc} switchStyle 必须使用 desktopGeneralSwitchStyle(this.slot.boolValue)`);
        }
        if (typeof state.onChange !== 'function') {
          add(TAG_SWITCH, `${desc} 缺少 onChange 回调`);
        } else {
          state.events.length = 0;
          state.onChange(scenario.bool);
          if (state.events.length !== 0) {
            add(TAG_SWITCH, `${desc} 同值变更仍回发 toggle`);
          }
          state.events.length = 0;
          state.onChange(!scenario.bool);
          const expectedEvents = editable ? [['toggle', !scenario.bool]] : [];
          if (JSON.stringify(state.events) !== JSON.stringify(expectedEvents)) {
            add(TAG_SWITCH, `${desc} 只读/回发事件异常 期望 ${JSON.stringify(expectedEvents)} ` +
              `实际 ${JSON.stringify(state.events)}`);
          }
        }
      }
    } catch (err) {
      add(TAG_SWITCH, `SwitchControl 回放异常: ${err && err.message ? err.message : String(err)}`);
    }
  }

  return problems;
}
