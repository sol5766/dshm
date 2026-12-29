import assert from 'node:assert/strict';
import { localTap } from '../hostcore/app/dshm-device-local.cjs';

const bundle = 'com.huawei.hmos.clock';
const node = (id, type, bounds, text = '', clickable = false) =>
  ({ id, type, bounds, text, label: '', clickable });
// GEM-W00 电脑模式下的窗口偏移、时钟图片和底栏边界。只保留与点击相关的节点。
const saved = {
  ok: true, bundle, page: 'clock', accessibilityDoubleTap: false,
  window: { id: '184', focused: true, bundle, bounds: '[417,253][2583,1697]' },
  nodes: [
    node('1', 'root', '[417,253][2583,1697]'),
    node('2', 'Image', '[690,911][1289,920]'),
    node('3', 'Image', '[690,901][1289,910]'),
    node('4', 'TabBarItem', '[839,1562][989,1658]', '世界时钟', true),
    { ...node('5', 'TabBar', '[988,1562][1138,1658]', '', true), label: '秒表' },
    node('6', 'Image', '[1040,1572][1086,1617]'),
    node('7', 'Text', '[1043,1624][1083,1647]', '秒表'),
  ],
};
const fresh = structuredClone(saved);
fresh.nodes[1].bounds = '[695,910][1294,919]';
fresh.nodes[2].bounds = '[690,920][1289,929]';
const byText = { text: '秒表' };
const center = { x: 1063, y: 1610 };
const byPoint = { x: 1064, y: 1634 };
const tap = (a, b, p = byText) => localTap(a, b, p);
assert.deepEqual(tap(saved, saved), center);
assert.deepEqual(tap(saved, fresh), center);
assert.deepEqual(tap(saved, fresh, byPoint), byPoint);
for (const p of [{ text: '' }, { ...byText, ...byPoint }, { x: 1138, y: 1658 },
  { ...byText, doubleClick: true }, { ...byText, beats: [] }, { ...byText, action: 'swipe' }]) {
  assert.equal(tap(saved, fresh, p), null);
}
console.log('OK  目标外装饰图片移动仍可点唯一标签，嵌套文字和物理坐标均可核对');

for (const mutation of [
  f => { f.ok = false; }, f => { f.page = 'another'; }, f => { f.window.id = '185'; },
  f => { f.window.focused = false; }, f => { f.bundle = 'other'; }, f => { f.window.bundle = 'other'; },
  f => { f.window.bounds = '[417,254][2583,1698]'; }, f => { f.accessibilityDoubleTap = true; },
  f => { f.nodes[4].label = '时钟'; }, f => { f.nodes[4].id = '51'; },
  f => { f.nodes[4].selected = 'true'; }, f => { f.nodes[4].enabled = 'false'; },
  f => { f.nodes[4].bounds = '[989,1562][1139,1658]'; }, f => { f.nodes[4].clickable = false; },
  f => { f.nodes[6].text = '计时器'; }, f => { f.nodes[6].bounds = '[1044,1624][1084,1647]'; },
  f => { f.nodes[3].text = '别的标签'; }, f => { f.nodes.splice(0, 1); },
  f => { f.nodes[1].bounds = '[690,1562][1289,1572]'; },
  f => { f.nodes[1].bounds = '[690,1675][1289,1680]'; }, // 端点都在区域外，移动路径穿过标签。
  f => { f.nodes[1].bounds = '[690,1540][1289,1550]'; },
  f => { f.nodes[1].bounds = 'malformed'; }, f => { f.nodes[1].id = '8'; },
  f => { f.nodes[5].bounds = '[1040,1573][1086,1618]'; },
  f => { f.nodes.push(node('9', 'Text', '[2,2][10,10]', '标题')); },
]) {
  const changed = structuredClone(fresh);
  mutation(changed);
  assert.equal(tap(saved, changed), null, mutation.toString());
  assert.equal(tap(saved, changed, byPoint), null, mutation.toString());
}
console.log('OK  换窗、失焦、改页、标签位移、任意文字变化、遮挡路径均拒绝');

for (const mutation of [
  f => { f.nodes[1].clickable = true; }, f => { f.nodes[1].label = '装饰'; },
  f => { f.nodes[1].focusable = 'true'; }, f => { f.nodes[1].focused = true; },
  f => { f.nodes[1].type = 'Button'; }, f => { f.nodes[1].id = ''; },
  f => { f.nodes[4].visible = false; }, f => { f.nodes[4].enabled = 'false'; },
  f => { f.nodes[4].type = 'TextInput'; }, f => { f.nodes[4].id = ''; },
  f => { f.nodes[3].text = '删除'; }, f => { f.nodes[3].type = 'Dialog'; },
  f => { f.nodes[3].type = 'Popup'; }, f => { f.nodes[3].type = 'Password'; },
  f => { f.nodes.push(node('9', 'Button', '[988,1562][1138,1658]', '更多', true)); },
  f => { f.nodes.push(node('9', 'Image', '[800,1300][1150,1700]')); },
  f => { f.nodes.push(node('9', 'Text', '[800,1550][1150,1650]', '遮挡')); },
  f => { f.nodes.push(node('9', 'Text', '[800,1550][1150,1670]', '遮挡')); },
]) {
  const a = structuredClone(saved), b = structuredClone(fresh);
  mutation(a);
  mutation(b);
  assert.equal(tap(a, b), null, mutation.toString());
}
const duplicate = structuredClone(fresh);
duplicate.nodes.push(node('9', 'Text', '[660,700][700,760]', '秒表'));
assert.equal(tap(duplicate, duplicate), null);
console.log('OK  已有弹窗、危险输入、重复标签、叠放控件、非装饰图片均不放行');
