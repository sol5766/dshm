/**
 * 端侧 A2A：AgentUIExtensionAbility（API 26）。
 *
 * 小艺在收到 Execute 产物中的 uiExtensionCard 后，拉起本扩展，宿主通过
 * Want.parameters['ability.want.params.payload'] 透传卡片 payload。
 * 本扩展读取 payload，注入 LocalStorage 后加载 pages/AgentSessionCard。
 */
import { AgentUIExtensionAbility, UIExtensionContentSession, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0xD5A1;
const TAG: string = 'DSHM-A2A-UI';
const A2A_PAYLOAD_KEY: string = 'ability.want.params.payload';

interface AgentCardPayload {
  view?: string;
  query?: string;
}

export default class AgentUIExtAbility extends AgentUIExtensionAbility {
  onSessionCreate(want: Want, session: UIExtensionContentSession): void {
    let raw: string = '';
    try {
      const value = want.parameters ? want.parameters[A2A_PAYLOAD_KEY] : undefined;
      raw = typeof value === 'string' ? value : '';
    } catch (e) {
      raw = '';
    }
    let view: string = 'newSession';
    let query: string = '';
    try {
      if (raw.length > 0) {
        const parsed = JSON.parse(raw) as AgentCardPayload;
        if (typeof parsed.view === 'string' && parsed.view.length > 0) {
          view = parsed.view;
        }
        if (typeof parsed.query === 'string') {
          query = parsed.query;
        }
      }
    } catch (e) {
      hilog.warn(DOMAIN, TAG, 'payload 解析失败：%{public}s', String(e));
    }
    const storage: LocalStorage = new LocalStorage();
    storage.setOrCreate('agentView', view);
    storage.setOrCreate('agentQuery', query);
    try {
      session.loadContent('pages/AgentSessionCard', storage);
    } catch (e) {
      hilog.warn(DOMAIN, TAG, '加载 AgentSessionCard 失败：%{public}s', String(e));
      try {
        session.terminateSelf().catch(() => {});
      } catch (err) { /* 已结束 */ }
    }
  }
}
