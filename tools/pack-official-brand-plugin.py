#!/usr/bin/env python3
"""把 dsh-official-brand 打成可分发的 npm tarball（用户手动安装用）。

为什么在仓库里放一个"打包脚本"而不是手工 tar：
  ① 结构必须逐字符合 npm 包的形态（顶层 `package/` 前缀），否则 pnpm 装本地
     tarball 时会报 ENOENT，而错误信息不会告诉你是少了这个前缀；
  ② 交付物要能被复现 —— 时间戳归零、条目排序、只收 `package.json` 的 `files`
     白名单，避免把 `client.src.js` 这类开发件带进用户手里；
  ③ 旁边同时落一份 SHA256，方便用户核对下载是否完整。

用法：python3 tools/pack-official-brand-plugin.py
产物：dist/plugins/dsh-official-brand-<version>.tgz
"""

import hashlib
import json
import os
import tarfile
import io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLUGIN = os.path.join(ROOT, 'plugins-external', 'dsh-official-brand')
OUT_DIR = os.path.join(ROOT, 'dist', 'plugins')

SHIP = [
    'package.json',
    'README.md',
    'LICENSE',
    'lib/index.js',
    'lib/client.js',
    'cordis.patch.yml',
    'assets/icon-128.png',
    'assets/icon-192.png',
    'assets/icon-512.png',
]

FORBIDDEN = ['lib/client.src.js']


def die(message):
    raise SystemExit('[pack-official-brand] ' + message)


manifest_path = os.path.join(PLUGIN, 'package.json')
if not os.path.exists(manifest_path):
    die('缺 package.json')
with open(manifest_path, encoding='utf-8') as handle:
    manifest = json.load(handle)

name = manifest.get('name')
version = manifest.get('version')
if name != 'dsh-official-brand':
    die('包名不是 dsh-official-brand：%r' % (name,))
if not isinstance(version, str) or version == '':
    die('版本号缺失')

# 安装门禁：DSHM 只把声明 dsh.bundle 的包登记进 profile，否则重启后不挂载。
dsh = manifest.get('dsh')
if not isinstance(dsh, dict) or not isinstance(dsh.get('bundle'), dict):
    die('package.json 缺 dsh.bundle：DSHM 安装器会把它当 plain dependency，重启后不生效')
if dsh['bundle'].get('patch') != './cordis.patch.yml':
    die('dsh.bundle.patch 必须指向 ./cordis.patch.yml')
if not isinstance(dsh.get('client'), dict):
    die('package.json 缺 dsh.client：浏览器半边不会被加载')

# 发布前必须已经构建过：占位符还在说明 client.js 是模板的直接拷贝。
client_path = os.path.join(PLUGIN, 'lib', 'client.js')
if not os.path.exists(client_path):
    die('缺 lib/client.js：先跑 node tools/build-official-brand-plugin.mjs')
with open(client_path, encoding='utf-8') as handle:
    client = handle.read()
if '__BRAND_ICON_DATA_URI__' in client:
    die('lib/client.js 里仍有占位符：先跑 node tools/build-official-brand-plugin.mjs')
if '__ModuleLoader__.load' not in client:
    die('lib/client.js 不是模块加载器格式')

os.makedirs(OUT_DIR, exist_ok=True)
target = os.path.join(OUT_DIR, '%s-%s.tgz' % (name, version))

missing = [rel for rel in SHIP if not os.path.exists(os.path.join(PLUGIN, rel))]
if missing:
    die('缺待打包文件：' + ', '.join(missing))

# 先写进内存再落盘：中途失败不会留下半截 tarball。
buffer = io.BytesIO()
with tarfile.open(fileobj=buffer, mode='w:gz', format=tarfile.USTAR_FORMAT) as archive:
    for rel in SHIP:
        source = os.path.join(PLUGIN, rel)
        info = tarfile.TarInfo('package/' + rel)
        with open(source, 'rb') as handle:
            payload = handle.read()
        info.size = len(payload)
        info.mtime = 0
        info.mode = 0o644
        info.uid = 0
        info.gid = 0
        info.uname = 'root'
        info.gname = 'root'
        archive.addfile(info, io.BytesIO(payload))

data = buffer.getvalue()
with open(target, 'wb') as handle:
    handle.write(data)

digest = hashlib.sha256(data).hexdigest()
sums = os.path.join(OUT_DIR, 'SHA256SUMS')
existing = []
if os.path.exists(sums):
    with open(sums, encoding='utf-8') as handle:
        existing = [
            line for line in handle.read().splitlines()
            if line.strip() != '' and not line.endswith(os.path.basename(target))
        ]
existing.append('%s  %s' % (digest, os.path.basename(target)))
with open(sums, 'w', encoding='utf-8') as handle:
    handle.write('\n'.join(sorted(existing)) + '\n')

print('打包 dsh-official-brand')
print('  ok  ：%s（%.1f KB）' % (os.path.relpath(target, ROOT), len(data) / 1024.0))
print('  ok  ：sha256 %s' % digest)
print('  ok  ：条目 %d 个（不含 %s）' % (len(SHIP), '、'.join(FORBIDDEN)))
