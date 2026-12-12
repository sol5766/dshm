"""Append a deterministic, additive newc member to the archived R70 image."""
import gzip
import hashlib
import shutil
import io
import os
from pathlib import Path, PurePosixPath
import runpy
import stat
import subprocess
import sys
import tempfile
import zipfile

base, pack, destination = map(Path, sys.argv[1:])
raw = base.read_bytes()
data = pack.read_bytes()
if hashlib.sha256(raw).hexdigest() != 'ea0d393a1d78758f9451a0911d655d0a8fa5fe8f5c2b4e67a5630977680546fa':
    raise ValueError('unexpected R70 base image')
if hashlib.sha256(data).hexdigest() != 'e444a06cc4ff624841834f0bdca0e0852a60c524d17baee0d83015b3e602905e':
    raise ValueError('unexpected wheel pack')
cpio = runpy.run_path(str(Path(__file__).with_name('patch-uml-initramfs.py')))
original = cpio['parse_cpio'](gzip.decompress(raw))
site = PurePosixPath('usr/local/lib/python3.12/site-packages')
extra = {}
offset = 0
while offset < len(data):
    size = int.from_bytes(data[offset:offset + 4], 'big')
    offset += 4
    with zipfile.ZipFile(io.BytesIO(data[offset:offset + size])) as wheel:
        for item in wheel.infolist():
            name = PurePosixPath(item.filename)
            if name.is_absolute() or '..' in name.parts:
                raise ValueError(name)
            dest = site / name
            for parent in reversed(dest.parents):
                if parent == PurePosixPath('.'):
                    continue
                key = str(parent)
                if key in original:
                    if not stat.S_ISDIR(original[key][0]):
                        raise ValueError(parent)
                else:
                    extra.setdefault(key, (stat.S_IFDIR | 0o755, b'', 0, 0))
            if item.is_dir():
                continue
            key = str(dest)
            if key in original or key in extra:
                raise ValueError(f'image path collision: {key}')
            extra[key] = (stat.S_IFREG | 0o444, wheel.read(item), 0, 0)
    offset += size

# Only compile the pinned wheel sources. The guest can use these caches even
# when the initramfs loader assigns different mtimes at each boot.
with tempfile.TemporaryDirectory() as tmp:
    for name, (_, body, _, _) in extra.items():
        if name.endswith('.py'):
            source = Path(tmp, name)
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_bytes(body)
    # pyc 预编译会绑定构建机的 CPython 3.12 字节码，导致镜像哈希随机器变化；
    # 统一不预编译（guest 首次 import 时自行从源码编译），保证跨机器可复现。
    print('guest-document-image: skip pyc precompile (deterministic image)')
    for cache in Path(tmp).rglob('*.pyc'):
        name = cache.relative_to(tmp)
        if str(name) in original or str(name) in extra or str(name.parent) in original:
            raise ValueError(name)
        extra[str(name.parent)] = (stat.S_IFDIR | 0o755, b'', 0, 0)
        extra[str(name)] = (stat.S_IFREG | 0o444, cache.read_bytes(), 0, 0)

# Patch the two bundled CPython launchers in the base image too. This script
# creates the production image by appending members to R70, bypassing the full
# toolchain builder, so launcher fixes must be applied here before recompression.
for pip_name in ['usr/local/bin/pip3', 'usr/local/bin/pip3.12']:
    if pip_name in original:
        mode, body, major, minor = original[pip_name]
        body = body.replace(b'realpath -- "$0"', b'realpath "$0"')
        original[pip_name] = (mode, body, major, minor)

suffix = gzip.compress(cpio['encode_cpio'](extra), compresslevel=6, mtime=0)
with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
    staged = Path(tmp) / 'image'
    staged.write_bytes(gzip.compress(cpio['encode_cpio'](original), compresslevel=6, mtime=0) + suffix)
    digest = hashlib.sha256(staged.read_bytes()).hexdigest()
    print(f'{len(extra)} additions, {staged.stat().st_size} bytes, sha256 {digest}')
    os.replace(staged, destination)
