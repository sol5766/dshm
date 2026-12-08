#!/system/bin/sh
# Run from the application shell for profile evidence, or from hdc shell for system evidence.
bundle=${1:-com.dshm.dshclient}
case "$bundle" in com.dshm.dshclient|com.dshm.dshmbeta) ;; *) exit 2 ;; esac
files=${2:-/data/storage/el2/base/haps/entry/files}
probe() {
  printf '\n$'
  printf ' %s' "$@"
  printf '\n'
  "$@" 2>&1
  printf '\nrc=%s\n' "$?"
}
printf 'bundle=%s files=%s shell=%s bashExecutable=%s\n' "$bundle" "$files" "$0" "${DSHM_BASH_EXECUTABLE:-unreported}"
probe id
for cmd in bm aa; do probe command -v "$cmd"; done
probe bm dump -n "$bundle" | sed -n '/^\$ bm dump -n /p; /^[[:space:]]*"versionCode"[[:space:]]*:[[:space:]]*[0-9][0-9]*,\{0,1\}$/p; /^rc=[0-9][0-9]*$/p'
probe aa help
probe pidof "$bundle"
probe sha256sum "$files/bin/bash"
home="$files/dsh/home"
probe test -s "$home/runtime-facts.json"
for root in "$files"/dsh/cores/* "$home/profiles/ondevice"; do
  for pkg in dsh-tool-bash dsh-bash-local dsh-subprocess-local; do
    file="$root/node_modules/@deepseek-ai/$pkg/lib/index.js"
    probe realpath "$file"
    probe sha256sum "$file"
    if [ "$pkg" = dsh-tool-bash ]; then probe grep -c previewBashLines "$file"; fi
  done
done
probe grep -Ec 'BOOT_00_NODE_START|native-binding /|\[dshm-(vm-bash|market-bridge)\]|终端能力汇总|SYNC-WARN .*spawnSync .*pnpm' "$files/node-output.log"
