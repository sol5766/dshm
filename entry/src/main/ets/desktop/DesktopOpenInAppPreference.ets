import { common } from '@kit.AbilityKit';
import { desktopOpenInAppFirst } from './DesktopOpenInApp';
import { desktopPreferences } from './DesktopPreferencesCache';

const PREFERENCES: string = 'dshm_desktop_workspace';
const CHOICE_PREFIX: string = 'openInAppChoice:';

export function readDesktopOpenInAppChoice(context: common.Context | undefined, host: string): string {
  if (context === undefined || host === '') { return ''; }
  try {
    const value = desktopPreferences(context, PREFERENCES).getSync(CHOICE_PREFIX + host, '');
    if (typeof value !== 'string') { return ''; }
    return desktopOpenInAppFirst([value]);
  } catch (_) {
    return '';
  }
}

export async function saveDesktopOpenInAppChoice(context: common.Context | undefined, host: string,
  id: string): Promise<void> {
  const app = desktopOpenInAppFirst([id]);
  if (app === '' || context === undefined || host === '') { return; }
  try {
    const prefs = desktopPreferences(context, PREFERENCES);
    prefs.putSync(CHOICE_PREFIX + host, app);
    await prefs.flush();
  } catch (_) {}
}