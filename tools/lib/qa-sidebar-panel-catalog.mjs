import assert from 'node:assert/strict';

// The native sidebar consumes the existing settings snapshot. Verify the two
// official launchers without granting their module any third-party slot hits.
export function checkSidebarPanelCatalog(source, boot) {
  const owner = '@deepseek-ai/dshm-remote-pc-entry';
  const device = 'dshm-device-control', floating = 'dshm-floating-ball';
  const list = 'sidebar.panellist', trailing = list + '.trailing';
  const row = (id, module, label, order = 0) => ({ module, options: { id, label, order } });
  const main = (key, module = owner) => ({ module, options: { key } });
  const registry = new Map();
  const reads = new Map();
  const slots = {
    entriesOfSlot: name => {
      reads.set(name, (reads.get(name) ?? 0) + 1);
      return registry.get(name) ?? [];
    },
    entries: name => registry.get(name) ?? [],
    subscribe: () => () => {},
    inject: (_, register) => register(),
    register: () => () => {},
  };
  const panel = (panelId, label, icon = false, trailing = false) => ({ panelId, icon, trailing, label });
  const startup = boot(source, 'settings', { rows: [], ctx: { slots } });
  const snapshot = () => JSON.parse(JSON.stringify(startup.api.snapshot()));
  const panels = () => snapshot().sidebarPanelSlots;
  let title = 'Device', labelReads = 0;
  const devices = row(device, owner, () => { labelReads++; return title; }, 2);
  const features = row(floating, owner, 'Features', 3);
  registry.set(list, [features, devices]);
  assert.deepEqual(panels(), [], 'a sidebar registration alone does not create a launcher');
  registry.set('main', [main(device), main(floating)]);
  const initial = snapshot();
  assert.deepEqual(initial.sidebarPanelSlots, [panel(device, 'Device'), panel(floating, 'Features')]);
  assert.ok(!initial.sidebarSlots.includes('sidebar.panel.icon') && !initial.sidebarSlots.includes(list));
  title = 'Localized';
  assert.deepEqual(panels()[0], panel(device, title), 'locale thunk is read again');
  registry.set('main', [main(device, 'dyn/fake'), main(floating)]);
  assert.deepEqual(panels(), [panel(floating, 'Features')], 'a foreign main cannot claim a built-in launcher');
  registry.set('main', [main(device), main(device, 'dyn/fake')]);
  assert.deepEqual(panels(), [], 'ambiguous main');
  registry.set('main', [main(device)]);
  registry.set(list, [row(device, 'dyn/fake', 'Fake')]);
  assert.deepEqual(panels(), [], 'foreign list');
  registry.set(list, [devices, row(device, 'dyn/fake', 'Fake')]);
  assert.deepEqual(panels(), [], 'ambiguous list');
  registry.set(list, [row(device, owner, () => { throw Error('not ready'); })]);
  assert.deepEqual(panels(), [], 'no fabricated or stale label');
  registry.set(list, [row(device, owner, 'Fresh')]);
  const readWinners = slots.entriesOfSlot;
  slots.entriesOfSlot = undefined;
  assert.deepEqual(panels(), [], 'inspection rows are not a trusted registration');
  slots.entriesOfSlot = readWinners;
  const third = row('third', 'dyn/third', 'Third', 2);
  const stock = row('stock', '@deepseek-ai/dsh-client-ui-schedule', 'Stock', 5);
  registry.set(list, [stock, third, devices, features, row('ex', 'demo', 'Icon', 1), third]);
  registry.set('main', [main(floating), main(device)]);
  registry.set(trailing, [row(device, 'example'), row('stock', 'example'), row('third', 'example')]);
  assert.deepEqual(panels(), [
    panel('ex', 'Icon', true), panel('third', 'Third', true, true),
    panel(device, title, false, true), panel(floating, 'Features'), panel('stock', 'Stock', false, true)
  ], 'ordered unique entries including icon-only, trailing-only and tied order');
  registry.set('sidebar', [row('takeover', 'dyn/root', 'Root')]);
  assert.deepEqual(panels(), [], 'whole sidebar takeover');
  registry.delete('sidebar');
  registry.delete('main');
  assert.ok(!panels().some(entry => entry.panelId === device), 'unloaded official main removes the launcher');
  registry.set(list, Array.from({length: 64}, (_, i) => row('p' + i, 'dyn/p', () => { labelReads++; return 'Panel'; })));
  reads.clear();
  labelReads = 0;
  assert.equal(panels().length, 64);
  assert.equal(labelReads, 64, 'resolve each row once');
  assert.ok(reads.get(list) <= 4, 'do not reread the entire list for each label');
  for (const cleanup of startup.cleanups.reverse()) cleanup();
}
