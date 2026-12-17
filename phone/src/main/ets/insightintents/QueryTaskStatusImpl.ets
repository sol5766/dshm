/**
 * 意图框架 · 自定义意图「查询 DSHM 任务状态」（2026-12-07）。
 *
 * 读取宿主写到 <filesDir>/dsh/home/task-status.json 的状态快照（由
 * hostcore/app/dshm-floating.cjs 在每次 /dshm-floating/api/status 时刷新），
 * 返回一句可直接被小艺播报的结论。不启动 UI、不读写用户内容。
 */
import { insightIntent, InsightIntentEntry, InsightIntentEntryExecutor } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { fileIo as fs } from '@kit.CoreFileKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'DSHM-Intent';
/* 本模块沙箱内的宿主状态文件（host 的 HOME 固定为 <filesDir>/dsh/home）。 */
const STATUS_PATH: string = '/data/storage/el2/base/haps/phone/files/dsh/home/task-status.json';

class QueryTaskStatusResultDef {
  public msg?: string = '';
}

interface TaskStatusFile {
  title?: string;
  content?: string;
  state?: string;
  running?: number;
  waiting?: number;
}

@InsightIntentEntry({
  intentName: 'QueryTaskStatus',
  domain: 'ToolsDomain',
  intentVersion: '1.0.1',
  displayName: '查询 DSHM 任务状态',
  displayDescription: '查询 DSHM 当前执行中的任务数与待授权情况',
  icon: $r('app.media.startIcon'),
  llmDescription: '当用户询问 DSHM 当前有几个会话在执行任务、是否有待授权的操作、或任务是否完成时，调用此意图。',
  keywords: ['任务状态', 'DSHM 在跑什么', '几个任务', '待授权', '任务完成没'],
  abilityName: 'EntryAbility',
  executeMode: [insightIntent.ExecuteMode.UI_ABILITY_FOREGROUND],
  parameters: {
    '$schema': 'http://json-schema.org/draft-07/schema#',
    'type': 'object',
    'properties': {},
    'required': []
  }
})
export default class QueryTaskStatusImpl extends InsightIntentEntryExecutor<QueryTaskStatusResultDef> {
  onExecute(): Promise<insightIntent.IntentResult<QueryTaskStatusResultDef>> {
    let msg: string = '暂时读不到 DSHM 的任务状态。';
    try {
      /* 第 14 轮 F11：优先用 EntryAbility.onCreate 发布的本模块 filesDir，不再写死 haps/phone 路径。 */
      let statusPath: string = STATUS_PATH;
      try {
        const dir: string | undefined = AppStorage.get<string>('dshHostFilesDir');
        if (dir !== undefined && dir.length > 0) {
          statusPath = `${dir}/dsh/home/task-status.json`;
        }
      } catch (e) {
        statusPath = STATUS_PATH;
      }
      const text: string = fs.readTextSync(statusPath);
      const data = JSON.parse(text) as TaskStatusFile;
      const running: number = typeof data.running === 'number' ? data.running : 0;
      const waiting: number = typeof data.waiting === 'number' ? data.waiting : 0;
      if (waiting > 0) {
        msg = `当前 ${running} 个会话在执行，${waiting} 个等待授权。`;
      } else if (running > 0) {
        msg = `当前 ${running} 个会话在执行任务。`;
      } else {
        msg = '当前没有执行中的任务。';
      }
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '读取任务状态失败（host 未运行？）：%{public}s', String(e));
    }
    const result: insightIntent.IntentResult<QueryTaskStatusResultDef> = {
      code: 0,
      result: { msg }
    };
    return Promise.resolve(result);
  }
}
