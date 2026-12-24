import { MessageEvents, ThreadWorkerGlobalScope, worker } from '@kit.ArkTS';
import { decodeWorkerJob, DirectWorkspaceWorkerJob, encodeWorkerReply } from '../desktop/DirectWorkspaceWorkerWire';
import { DesktopDirectWorkspaceSnapshot } from '../desktop/DesktopDirectWorkspaceSeed';
import { readSelectedWorkspaceInWorker } from '../desktop/ReadSelectedWorkspaceInWorker';

const parentPort: ThreadWorkerGlobalScope = worker.workerPort;
let used: boolean = false;

parentPort.onmessage = async (event: MessageEvents): Promise<void> => {
  if (used) { return; }
  used = true;
  const job: DirectWorkspaceWorkerJob | undefined = decodeWorkerJob(event.data);
  if (job === undefined) { return; }
  try {
    const data: DesktopDirectWorkspaceSnapshot | undefined = await readSelectedWorkspaceInWorker(job,
      (workspace: DesktopDirectWorkspaceSnapshot): void => {
        const response = encodeWorkerReply(job.id, 'workspace', workspace);
        if (response !== undefined) { parentPort.postMessage(response); }
      });
    const response: string | undefined = encodeWorkerReply(job.id, 'history', data);
    if (response !== undefined) { parentPort.postMessage(response); }
  } catch (_) {
    const failed: string | undefined = encodeWorkerReply(job.id, 'history');
    if (failed !== undefined) {
      try { parentPort.postMessage(failed); } catch (_) {}
    }
  }
};
