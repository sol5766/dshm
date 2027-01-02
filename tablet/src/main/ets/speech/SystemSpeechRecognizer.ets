/**
 * 兼容导出：实现已收口到 platform/voice/SystemSpeechRecognizer，
 * 这里仅保留原模块路径供 HmsSpeechBridge / MobileDictation 继续引用，确保
 * 进程内只有同一份识别引擎 lease（避免普通听写与实时操控各占一个引擎）。
 */
export type { SpeechTranscriptState, SystemSpeechMode, SystemSpeechEvents } from 'platform';
export {
  emptySpeechTranscript,
  updateSpeechTranscript,
  isSystemSpeechBusy,
  forceReleaseSystemSpeech,
  SystemSpeechRecognizer
} from 'platform';
