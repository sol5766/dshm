import { AbilityConstant, UIAbility, wantConstant } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';

const PARAM_SESSION_ID = 'dshSessionId';
const PARAM_TITLE = 'dshTitle';

export default class WatchAbility extends UIAbility {
  onWindowStageCreate(stage: window.WindowStage): void {
    stage.loadContent('pages/Index');
  }

  onForeground(): void {
    try {
      this.context.setMissionContinueState(AbilityConstant.ContinueState.ACTIVE).catch((): void => {});
    } catch (_) {}
  }

  onContinue(wantParam: Record<string, Object>): AbilityConstant.OnContinueResult {
    wantParam[wantConstant.Params.SUPPORT_CONTINUE_PAGE_STACK_KEY] = false;
    wantParam[wantConstant.Params.SUPPORT_CONTINUE_SOURCE_EXIT_KEY] = false;
    const sid: string = AppStorage.get<string>('dshActiveSessionId') ?? '';
    const title: string = AppStorage.get<string>('dshActiveSessionTitle') ?? '';
    if (sid.length > 0 && !/^(local-|draft-)/.test(sid)) {
      wantParam[PARAM_SESSION_ID] = sid;
      if (title.length > 0) {
        wantParam[PARAM_TITLE] = title;
      }
    }
    return AbilityConstant.OnContinueResult.AGREE;
  }
}
