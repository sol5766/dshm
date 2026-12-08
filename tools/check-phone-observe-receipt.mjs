// Offline acceptance predicate for the phone-only, synthetic target experiment.
// The native adapter must independently establish peer identity and window ownership.
// This predicate cannot authenticate a device or upgrade unscoped UI data into a receipt.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function acceptReceipt(expected, receipt) {
  if (!expected || !receipt || receipt.connected !== true || !expected.peer ||
      expected.peer !== receipt.peer || !expected.bundle || expected.bundle !== receipt.bundle ||
      !Number.isSafeInteger(expected.windowId) || expected.windowId < 0 ||
      expected.windowId !== receipt.windowId || !/^[0-9a-f]{32}$/.test(expected.challenge) ||
      receipt.truncated !== false || !Array.isArray(receipt.items)) return false;
  const {width, height} = receipt;
  if (![width,height].every(x => Number.isSafeInteger(x) && x > 0)) return false;
  const hits = receipt.items.filter(n => n?.text === `DSHM-OBS-${expected.challenge}`);
  if (hits.length !== 1 || typeof hits[0].bounds !== 'string') return false;
  const m = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(hits[0].bounds);
  if (!m) return false;
  const [x1,y1,x2,y2] = m.slice(1).map(Number);
  return x1 < x2 && y1 < y2 && x2 <= width && y2 <= height;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const e = {peer:'synthetic-peer', bundle:'com.example.target', windowId:7, challenge:randomBytes(16).toString('hex')};
  const node = {text:`DSHM-OBS-${e.challenge}`, bounds:'[4,8][90,25]'};
  const r = {...e, connected:true, truncated:false, width:100,height:50,items:[node]};
  assert.equal(acceptReceipt(e,r), true);
  for (const patch of [{connected:false},{peer:'other'},{bundle:'com.dshm.dshmbeta'},
      {windowId:8},{windowId:undefined},{truncated:true},{items:[]},{items:[node,node]},
      {items:[{...node,text:'DSHM-OBS-old'}]},{items:[{...node,bounds:'[4,8][101,25]'}]}]) {
    assert.equal(acceptReceipt(e,{...r,...patch}), false);
  }
  console.log('Offline receipt tests: 1 positive, 10 negative passed; no device accessed.');
}
