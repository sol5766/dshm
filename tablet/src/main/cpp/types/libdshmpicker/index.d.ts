export interface PickerResult { stage: number; sdkError: number; }
export const testLocalPort: (port: number) => Promise<PickerResult>;
export const testPicker: () => Promise<PickerResult>;
/** stage 30 = found (sdkError = port), 31 = no reply, 32 = unusable reply, 33 = local error, 34 = listen table unreadable. */
export const discoverLocalDebug: () => Promise<PickerResult>;
