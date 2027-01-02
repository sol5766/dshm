/** 仅使用合成的 WindowManagerService -inspector 输出，不需要 HDC 或真机。 */
import assert from 'node:assert/strict';
import { refreshFrame } from '../hostcore/app/dshm-device-inspector.cjs';

const bundle = 'demo.local';
const bounds = '[0,78][3000,1871]';
const frame = {
  ok: true, bundle, page: 'pages/Index', snapshotId: 's1', capturedAt: 1, accessibilityDoubleTap: false,
  window: { bundle, id: '144', focused: true, bounds },
  nodes: [
    { type: 'root', id: '0', bounds, text: '', label: '', clickable: false },
    { type: 'Text', id: '12', bounds: '[10,120][160,160]', text: '调整中', label: '', clickable: false },
    { type: 'Button', id: '23', bounds: '[10,220][150,260]', text: '标记 0', label: '已点零次', clickable: true },
  ],
};
const original = structuredClone(frame);

function row(type, id, top, left, width, height, text = '', label = '', children = 0) {
  const pad = type === 'root' ? '  ' : '    ';
  const fields = {
    ID: id, compid: '', text, accessibilityText: label, accessibilityGroup: 0, accessibilityLevel: 'auto',
    accessibilityCustomRole: '', top: top.toFixed(6), left: left.toFixed(6), width: width.toFixed(6),
    height: height.toFixed(6), visible: 1, debugLine: '', clickable: Number(type === 'Button'),
    longclickable: 0, checkable: 0, scrollable: 0, checked: 0, hint: '', childTree: -1,
    accessibilitySelected: 0, accessibilityRole: '',
  };
  return [`${pad}|-> ${type} childSize:${children}`,
    ...Object.entries(fields).map(([k, v]) => `${pad}  | ${k}: ${v}`)].join('\n');
}

const status = row('Text', 12, 120, 10, 150, 40, '调整中');
const button = row('Button', 23, 220, 10, 140, 40, '标记 0', '已点零次');
function dump(...children) {
  return `
-------------------------------[ability]-------------------------------

----------------------------------WindowManagerService----------------------------------
WindowName: demo0
DisplayId: 0
WinId: 144
Pid: 101
Type: 1
Mode: 1
Flag: 0
Orientation: 0
FirstFrameCallbackCalled: 1
IsVisible: true
isRSVisible: true
Focusable: true
DecoStatus: true
isPrivacyMode: false
WindowRect: [ 0, 78, 3000, 1793 ]
scaleX: 1
scaleY: 1
Offset: [ 0, 0 ]
Scale: [ 1, 1, 0.5, 0.5 ]
ParentWindowId: 0
bundleName:${bundle}
moduleName:entry
 UINodeCount:${children.length + 1}
${row('root', 0, 78, 0, 3000, 1793, '', '', children.length)}
${children.join('\n')}
`;
}

const raw = dump(status, button);
const now = Date.now();
const initial = refreshFrame(raw, frame);
assert.ok(initial && initial.capturedAt >= now && initial.capturedAt <= Date.now());
assert.deepEqual(initial, { ...original, capturedAt: initial.capturedAt });
const updated = refreshFrame(raw.replace('调整中', '就绪').replace('标记 0', '标记 4').replace('已点零次', '已点四次'), frame);
const expected = structuredClone(original);
expected.nodes[1].text = '就绪';
Object.assign(expected.nodes[2], { text: '标记 4', label: '已点四次' });
assert.ok(updated && updated.capturedAt >= now);
assert.deepEqual(updated, { ...expected, capturedAt: updated.capturedAt });
assert.deepEqual(frame, original, '刷新不得污染源快照');
console.log('OK  带窗口偏移的原始布局匹配，文本和无障碍描述更新，源快照保持不变');

for (const [name, changed] of [
  ['子树增加', dump(status, button, row('Text', 36, 310, 10, 140, 40, '弹窗'))],
  ['子树消失', dump(button)],
  ['子树不完整', raw.replace('childSize:2', 'childSize:3')],
  ['隐藏节点编号重复', dump(status, button, button.replace('visible: 1', 'visible: 0'))],
  ['窗口编号变化', raw.replace('WinId: 144', 'WinId: 145')],
  ['包名变化', raw.replace(bundle, 'other.local')],
  ['窗口移动', raw.replace('WindowRect: [ 0, 78', 'WindowRect: [ 0, 88')],
  ['目标移动', raw.replace('top: 220.', 'top: 250.')],
  ['窗口不可见', raw.replace('IsVisible: true', 'IsVisible: false')],
  ['隐私窗口', raw.replace('isPrivacyMode: false', 'isPrivacyMode: true')],
  ['多行文本', raw.replace('标记 0', '标记 0\n确认支付')],
  ['文本伪造属性', raw.replace('标记 0', '标记 0\n      | ID: 99')],
  ['末节点文本截断', raw.slice(0, raw.indexOf('标记 0') + 1)],
]) {
  assert.equal(refreshFrame(changed, frame), null, name);
  assert.deepEqual(frame, original, name + '后源快照仍应保持不变');
}
console.log('OK  布局、窗口和隐私状态变化，重复编号、多行或截断数据均拒绝刷新');
