#!/usr/bin/env python3
"""构建 UML Linux 工具链 initramfs；复用 BusyBox 和随包 Linux 包，不使用宿主可执行文件。"""
import argparse
import gzip
import hashlib
import io
import json
import pathlib
import stat
import tarfile
import urllib.request

BASE = 'https://dl-cdn.alpinelinux.org/alpine/v3.22/main/aarch64'
INIT = b'''#!/bin/busybox sh
PATH=/usr/local/bin:/usr/bin:/bin:/sbin; export PATH
/bin/busybox mount -t proc proc /proc
/bin/busybox mount -t sysfs sysfs /sys
/bin/busybox mount -t devtmpfs devtmpfs /dev
/bin/busybox mkdir -p /dev/pts /dev/shm /root /tmp
/bin/busybox mount -t devpts devpts /dev/pts
/bin/busybox mount -t tmpfs tmpfs /dev/shm
exec 0</dev/console 1>/dev/console 2>&1
printf '%s\\n' UML_SHELL_READY
while :; do
  /bin/busybox sh
  printf 'UML_SHELL_EXIT=%s\\n' "$?"
  /bin/busybox sleep 1
done
'''


def parse_cpio(raw):
    entries = {}
    pos = 0
    while raw[pos:pos + 6] == b'070701':
        header = raw[pos:pos + 110]
        fields = [int(header[i:i + 8], 16) for i in range(6, 110, 8)]
        size, namesize = fields[6], fields[11]
        name = raw[pos + 110:pos + 110 + namesize - 1].decode()
        body = (pos + 110 + namesize + 3) & ~3
        if name == 'TRAILER!!!':
            return entries
        entries[name.lstrip('./')] = (fields[1], raw[body:body + size], fields[9], fields[10])
        pos = (body + size + 3) & ~3
    raise ValueError('无效 newc 归档')


def encode_cpio(entries):
    out = bytearray()
    for ino, (name, (mode, body, major, minor)) in enumerate(list(sorted(entries.items())) + [('TRAILER!!!', (0, b'', 0, 0))], 1):
        encoded = name.encode() + b'\0'
        fields = [ino, mode, 0, 0, 2 if stat.S_ISDIR(mode) else 1, 0, len(body), 0, 0, major, minor, len(encoded), 0]
        out.extend(('070701' + ''.join(f'{field:08x}' for field in fields)).encode())
        out.extend(encoded)
        out.extend(b'\0' * (-len(out) % 4))
        out.extend(body)
        out.extend(b'\0' * (-len(out) % 4))
    out.extend(b'\0' * (-len(out) % 512))
    return bytes(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=pathlib.Path)
    parser.add_argument('destination', type=pathlib.Path)
    parser.add_argument('--packages', type=pathlib.Path, required=True)
    parser.add_argument('--python', type=pathlib.Path, required=True)
    parser.add_argument('--cache', type=pathlib.Path, required=True)
    args = parser.parse_args()
    entries = parse_cpio(gzip.decompress(args.source.read_bytes()))
    sources = []

    def add(name, mode, data=b''):
        p = pathlib.PurePosixPath(name)
        if p.is_absolute() or '..' in p.parts:
            raise ValueError(f'包内非法路径：{name}')
        for parent in reversed(p.parents):
            if str(parent) != '.':
                entries[str(parent)] = (stat.S_IFDIR | 0o755, b'', 0, 0)
        entries[str(p)] = (mode, data, 0, 0)

    def package(file, prefix=''):
        raw = file.read_bytes()
        sources.append({'file': file.name, 'size': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()})
        with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
            members = archive.getmembers()
            for item in members:
                name = item.name.removeprefix('./')
                if name.startswith('.') or not name:
                    continue
                if prefix:
                    if not name.startswith(prefix):
                        continue
                    name = name[len(prefix):]
                    if not name or name.startswith('include/') or '/test/' in name or '/tests/' in name:
                        continue
                    name = 'usr/local/' + name
                if item.isdir():
                    add(name, stat.S_IFDIR | 0o755)
                elif item.issym():
                    add(name, stat.S_IFLNK | 0o777, item.linkname.encode())
                elif item.isfile() or item.islnk():
                    add(name, stat.S_IFREG | (item.mode & 0o777), archive.extractfile(item).read())
            metadata = next((item for item in members if item.name == '.PKGINFO'), None)
            if metadata:
                add('usr/share/dshm-packages/' + file.name + '.txt', stat.S_IFREG | 0o644, archive.extractfile(metadata).read())

    # 缺少的 Linux Node 与 musl 从既有官方包源解析闭包；缓存记录完整摘要，后续可离线复建。
    args.cache.mkdir(parents=True, exist_ok=True)
    index_path = args.cache / 'APKINDEX.tar.gz'
    if not index_path.exists():
        index_path.write_bytes(urllib.request.urlopen(BASE + '/APKINDEX.tar.gz', timeout=60).read())
    with tarfile.open(index_path) as archive:
        index = archive.extractfile('APKINDEX').read().decode()
    by_name, providers = {}, {}
    for block in index.split('\n\n'):
        fields = dict(line.split(':', 1) for line in block.splitlines() if ':' in line)
        if 'P' not in fields:
            continue
        by_name[fields['P']] = fields
        for provided in fields.get('p', '').split():
            providers.setdefault(provided.split('=')[0], fields['P'])
    providers['icu-data'] = 'icu-data-en'
    # coreutils：busybox ls 把非 ASCII 文件名按字符替换成 '?'（真机确认 2026-12-11），
    # GNU ls 原样输出 UTF-8；/usr/bin 在 PATH 中先于 /bin。
    queue, selected = ['musl', 'nodejs', 'git', 'ca-certificates', 'coreutils'], set()
    while queue:
        name = queue.pop(0)
        if name in selected:
            continue
        selected.add(name)
        fields = by_name[name]
        filename = f"{name}-{fields['V']}.tar.gz"
        file = args.cache / filename
        if not file.exists():
            print('下载 Linux 包', filename, flush=True)
            file.write_bytes(urllib.request.urlopen(f"{BASE}/{name}-{fields['V']}.apk", timeout=120).read())
        package(file)
        for dep in fields.get('D', '').split():
            if dep.startswith(('/', '!')):
                continue
            key = dep.split('=')[0].split('>')[0].split('<')[0].split('~')[0]
            queue.append(providers.get(key, key))
    for file in sorted(args.packages.glob('*.tar.gz')):
        if file.name.startswith('dsh-guest-'):
            continue
        package(file)
    package(args.python, 'python/')
    # CPython's pip3 launchers use `realpath --`, unsupported by BusyBox realpath.
    # Patch the bundled scripts in the generated guest image; keep the upstream archive intact.
    for pip_name in ['usr/local/bin/pip3', 'usr/local/bin/pip3.12']:
        if pip_name in entries:
            mode, body, major, minor = entries[pip_name]
            body = body.replace(b'realpath -- "$0"', b'realpath "$0"')
            entries[pip_name] = (mode, body, major, minor)
    add('usr/local/bin/python3', stat.S_IFLNK | 0o777, b'python3.12')
    add('usr/local/bin/pnpm', stat.S_IFLNK | 0o777, b'/opt/dshm/pnpm/bin/pnpm.cjs')
    add('usr/local/bin/pnpx', stat.S_IFLNK | 0o777, b'/opt/dshm/pnpm/bin/pnpx.cjs')
    # 所有 BusyBox 命令显式提供；不再依赖原 initramfs 的五个稀疏链接。
    for name in 'ash awk base64 basename cat chmod chown cmp cp cut date dd df dirname du echo env expr false find grep head hostname id kill ln ls md5sum mkdir mktemp mount mv od printf ps pwd readlink realpath rm rmdir sed sha256sum sleep sort stat stty sync tail tar tee test timeout touch tr true uname uniq unzip wc which xargs'.split():
        if f'bin/{name}' not in entries:
            add(f'bin/{name}', stat.S_IFLNK | 0o777, b'busybox')
    add('init', stat.S_IFREG | 0o755, INIT)
    # mconsole orderly_poweroff 调用该路径；PID1 是诊断 shell，不能依赖传统 init 信号。
    add('sbin/poweroff', stat.S_IFREG | 0o755, b'#!/bin/busybox sh\nexec /bin/busybox poweroff -f\n')
    # 发行版标识：部分自检/兼容判据依赖 /etc/os-release（不要把"Alpine"当成必须靠 /init 推断）。
    add('etc/alpine-release', stat.S_IFREG | 0o644, b'3.22.0\n')
    add('etc/os-release', stat.S_IFREG | 0o644,
        b'NAME="Alpine Linux"\nID=alpine\nVERSION_ID=3.22.0\n'
        b'PRETTY_NAME="Alpine Linux v3.22"\nHOME_URL="https://alpinelinux.org/"\n'
        b'BUG_REPORT_URL="https://gitlab.alpinelinux.org/alpine/aports/-/issues"\n')
    add('etc/passwd', stat.S_IFREG | 0o644, b'root:x:0:0:root:/root:/bin/bash\n')
    add('etc/group', stat.S_IFREG | 0o644, b'root:x:0:\n')
    add('etc/ssl/cert.pem', stat.S_IFLNK | 0o777, b'certs/ca-certificates.crt')
    for name in ['root', 'tmp', 'dev/pts', 'dev/shm', 'mnt']:
        add(name, stat.S_IFDIR | (0o1777 if name == 'tmp' else 0o755))
    add('dev/zero', stat.S_IFCHR | 0o666)
    entries['dev/zero'] = (stat.S_IFCHR | 0o666, b'', 1, 5)
    manifest = {'profile': 'hostfs-bash-node-python', 'sources': sources}
    add('etc/dshm-uml-toolchain.json', stat.S_IFREG | 0o644, json.dumps(manifest, sort_keys=True).encode())
    data = gzip.compress(encode_cpio(entries), compresslevel=6, mtime=0)
    args.destination.write_bytes(data)
    print(json.dumps({'file': str(args.destination), 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'entries': len(entries), 'sources': sources}, indent=2))


if __name__ == '__main__':
    main()
