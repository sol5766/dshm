/**
 * 本机能不能真的跑 `workspace-write` 这种「命令只能动工作区」的沙箱。
 *
 * 【为什么这里是常量 false，而不是探测】端侧内核是 HarmonyOS（HongMeng Kernel 1.13.0），
 * 不是 Linux：没有 Landlock LSM、没有 `/sys/kernel/security/lsm`、也没有非特权 user/mount
 * namespace（`unshare` 是 toybox 的 Unknown command）。上游 `@deepseek-ai/dsh-sandbox`
 * 的 `PLATFORM_CHAINS` 只有 bwrap/landlock（linux）、seatbelt（darwin）、windows-acl（win32）
 * 三条链，端侧一条都命中不了，于是 `confine()` 直接抛 `SandboxUnavailableError`
 * （"refusing to run the command unconfined"），bash 与终端在 workspace-write 下全废。
 * 正因为如此，随包的 `hostcore/profile/ondevice/cordis.patch.yml` 把 `sandbox-policy`
 * 固定成 `danger-full-access`，并把「真正的安全闸」放在 approval escalation 流上。
 *
 * 【唯一现成的替代为什么没有接】`hostcore/plugins/dshm-vm-bash` 有一条 QEMU guest
 * （Alpine + 9p 共享）可用，但它只服务手持档（能 spawn 就完全惰性），桌面上要换成它得
 * 随包带 100 MB 级 VM 资产并接受 TCG 模拟的启动与执行开销，属产品取舍，暂不做。
 *
 * 【维护约定】将来端侧给了 confinement 后端（或 permission-presets 重设计），
 * 把这里换成真实探测/宿主回报即可；调用方只认 `desktopWorkspaceWriteUnavailable`，
 * 不要在各处另写判据。
 */
export function desktopWorkspaceWriteSandboxAvailable(): boolean {
  return false;
}

/** 这一档在本机是不是「选了就废掉命令与终端」的那一档。 */
export function desktopWorkspaceWriteUnavailable(value: string): boolean {
  return value === 'workspace-write' && !desktopWorkspaceWriteSandboxAvailable();
}
