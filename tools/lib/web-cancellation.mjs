import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webSteeringSource } from './web-steering.mjs';

export const webCancellationClient = 'node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js';

function createDshmWebStop(sessions, shellFor, t) {
  const requests = new Map();
  return sessionId => {
    const existing = requests.get(sessionId);
    if (existing !== undefined) return existing;
    const binding = sessions.binding(sessionId);
    const state = binding?.session.getSnapshot();
    if (!state?.running || state.removed) return;
    const request = Promise.resolve().then(async () => {
      if (sessions.binding(sessionId) !== binding) return;
      const current = binding.session.getSnapshot();
      if (!current.running || current.removed) return;
      let result;
      try {
        result = await binding.session.cancel();
      } catch {
        if (sessions.binding(sessionId) === binding) shellFor(binding).notify('error', t('input.stopFailed'));
        return;
      }
      if (!result.ok || sessions.binding(sessionId) !== binding) return;
      const latest = binding.session.getSnapshot();
      if (!latest.running || latest.removed) return;
      const shell = shellFor(binding);
      shell.notify('info', t('input.stopRequested'));
      const notice = shell.notices.getSnapshot();
      setTimeout(() => {
        if (shell.notices.getSnapshot() === notice) shell.notices.set(null);
      }, 2500);
    }).finally(() => {
      setTimeout(() => requests.delete(sessionId), 750);
    });
    requests.set(sessionId, request);
    return request;
  };
}

const originalStop = 'const stop=sessionId=>{scopedConversation(sessions,sessionId).cancel().catch(_error=>{})};';
const stopDeclaration = 'const stop=createDshmWebStop(sessions,binding=>inputHub.shellFor(binding),t);';
const edits = [
  [originalStop, `${createDshmWebStop.toString()}\n${stopDeclaration}`],
  ['const interruptible=running&&steeringAvailable&&sending;',
    'const interruptible=running&&steeringAvailable&&!primaryStops;'],
  ['"input.stop":`\u505c\u6b62\u751f\u6210`,',
    '"input.stop":`\u505c\u6b62\u751f\u6210`,"input.stopRequested":`\u5df2\u8bf7\u6c42\u505c\u6b62`,"input.stopFailed":`\u65e0\u6cd5\u8bf7\u6c42\u505c\u6b62\uff0c\u8bf7\u91cd\u8bd5\u3002`,'],
  ['"input.stop":`Stop generating`,',
    '"input.stop":`Stop generating`,"input.stopRequested":`Stop requested`,"input.stopFailed":`Could not request a stop. Try again.`,'],
];

export function webCancellationSource(source) {
  const alreadyPatched = source.includes(stopDeclaration);
  for (const [before, after] of edits) {
    const anchor = alreadyPatched ? after : before;
    if (source.split(anchor).length !== 2) throw new Error(`Unexpected web cancellation anchor: ${anchor.slice(0, 80)}`);
    if (!alreadyPatched) source = source.replace(before, () => after);
  }
  return source;
}

export function patchWebCancellation(stage) {
  const file = join(stage, webCancellationClient);
  const source = readFileSync(file, 'utf8');
  const patched = webSteeringSource(webCancellationSource(source));
  if (patched !== source) writeFileSync(file, patched, 'utf8');
}
