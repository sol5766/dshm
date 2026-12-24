import { getArray, getNumber, getRecord, getString } from 'connection';

export const DESKTOP_COT_TRANSLATION_NS: string = 'cot-translation';
export const DESKTOP_COT_TRANSLATION_BUNDLE: string = '@deepseek-ai/dsh-experimental-cot-translation-bundle';
export const COT_TRANSLATION_LIMITS_ENDPOINT: string = 'cotTranslation/limits';

export type DesktopCotTranslationProvider = 'bing' | 'google' | 'deepseek-account' | 'deepseek-official';

export interface DesktopCotTranslationSnapshot {
  maxTextChars: number;
  provider: DesktopCotTranslationProvider;
  targetLanguage: string;
  availableProviders: DesktopCotTranslationProvider[];
}

const LANGUAGE_PREFERENCE = new RegExp('^(?:auto|[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*)$');

export function desktopCotTranslationLanguage(value: string): boolean {
  return LANGUAGE_PREFERENCE.test(value.trim());
}

function providerOf(value: string | undefined): DesktopCotTranslationProvider | undefined {
  if (value === 'bing' || value === 'google' || value === 'deepseek-account' || value === 'deepseek-official') { return value; }
  return undefined;
}

export function readDesktopCotTranslationLimits(value?: Object): DesktopCotTranslationSnapshot | undefined {
  const preferences = getRecord(value, 'preferences');
  const provider = providerOf(getString(preferences, 'provider'));
  const targetLanguage = getString(preferences, 'targetLanguage') ?? '';
  const maxTextChars = getNumber(value, 'maxTextChars');
  const raw = getArray(value, 'availableProviders');
  if (provider === undefined || !LANGUAGE_PREFERENCE.test(targetLanguage) || maxTextChars === undefined ||
      !Number.isSafeInteger(maxTextChars) || maxTextChars < 2 || raw === undefined) { return undefined; }
  const availableProviders: DesktopCotTranslationProvider[] = [];
  for (const item of raw) {
    const available = typeof item === 'string' ? providerOf(item) : undefined;
    if (available !== undefined && !availableProviders.includes(available)) { availableProviders.push(available); }
  }
  return { maxTextChars: maxTextChars, provider: provider, targetLanguage: targetLanguage, availableProviders: availableProviders };
}
