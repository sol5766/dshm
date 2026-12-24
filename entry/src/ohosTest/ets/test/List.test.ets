/**
 * List.test.ets —— ohosTest 用例总入口。
 */

import connectionTest from './Connection.test';
import trajectoryProjectionTest from './Trajectory.test';
import settingsProjectionTest from './Settings.test';
import muxProbeTest from './MuxProbe.test';
import liveWireTest from './LiveWire.test';
import onDeviceProbeTest from './OnDeviceProbe.test';
import coreDecisionTest from './CoreDecision.test';
import desktopPromptHistoryTest from './DesktopPromptHistory.test';

export default function testsuite() {
  connectionTest();
  trajectoryProjectionTest();
  settingsProjectionTest();
  muxProbeTest();
  liveWireTest();
  desktopPromptHistoryTest();
  // 设备侧架构探针（P5）：沙箱符号链接能力 + 同进程回环可达性。见 OnDeviceProbe.test.ets
  onDeviceProbeTest();
  // 判据类纯函数（核心版本激活/回滚/清理、插件三态、诊断分流、空态分档）
  coreDecisionTest();
  // 会议纯逻辑（方案 Task 2）：累计转写去重合并、时长、文件名时间戳、Markdown 结构
}
