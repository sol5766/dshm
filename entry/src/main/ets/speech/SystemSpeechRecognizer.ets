/**
 * 兼容导出：实现已收口到 platform/voice/SystemSpeechRecognizer，
 * 这里仅保留原模块路径供伴随/听写等既有引用继续工作，确保进程内只有一份识别引擎 lease。
 */
export type { SpeechTranscriptState, SystemSpeechMode, SystemSpeechEvents } from 'platform';
export {
  emptySpeechTranscript,
  updateSpeechTranscript,
  isSystemSpeechBusy,
  forceReleaseSystemSpeech,
  SystemSpeechRecognizer
} from 'platform';
