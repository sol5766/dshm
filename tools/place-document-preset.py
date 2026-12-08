"""Verify the shipped document packages and place their HSP native dependencies.

Run with CPython 3.12. Optional argument: directory containing the pinned wheels
named docx.whl, pypdf.whl and lxml.whl. Otherwise fetch from the PyPI CDN.
"""
import hashlib
import io
import os
import subprocess
import sys
import tempfile
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'hostruntime'
PRESET = ROOT / 'src/main/resources/resfile/toolchain/python/dshm-pysite.tar.gz'
LIBS = ROOT / 'libs/arm64-v8a'
WHEELS = {
    'docx': ('d0/00/1e03a4989fa5795da308cd774f05b704ace555a70f9bf9d3be057b680bcf/python_docx-1.2.0-py3-none-any.whl', '3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7'),
    'pypdf': ('9d/b5/36b52010264f40f35fcd469f62586c0d88753c16682f2e156c42347f884b/pypdf-7.2.0-py3-none-any.whl', '5edb9b033dd55cecead9303370e6854c1a3b979669bde1c46024cde0228405b1'),
    'lxml': ('a3/18/1969f56763af24ce42ea156007b0b2d73fddea552e283b2010416394f0f4/lxml-6.1.3-cp312-cp312-musllinux_1_2_aarch64.whl', '38fc4e4e4e084e0bd491949482527d406788045c546d4f8789e93fc527b91385'),
}

packages = {}
with tarfile.open(PRESET) as preset:
    for name, (url, digest) in WHEELS.items():
        data = ((Path(sys.argv[1]) / (name + '.whl')).read_bytes() if len(sys.argv) > 1 else
                subprocess.check_output(['curl', '-fsS', 'https://files.pythonhosted.org/packages/' + url]))
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'{name} wheel SHA-256 mismatch')
        with zipfile.ZipFile(io.BytesIO(data)) as wheel:
            if name == 'lxml':
                for module in ('etree', '_elementpath'):
                    body = wheel.read(f'lxml/{module}.cpython-312-aarch64-linux-musl.so')
                    dest = LIBS / f'libdshm_lxml_{module}.so'
                    with tempfile.TemporaryDirectory() as tmp:
                        elf = Path(tmp) / dest.name
                        elf.write_bytes(body)
                        subprocess.run(['node', PRESET.parent / 'selfsign.js', elf], check=True)
                        signed = elf.read_bytes()
                    if not dest.exists() or dest.read_bytes() != signed:
                        dest.write_bytes(signed)
            else:
                for member in wheel.infolist():
                    if not member.is_dir():
                        packages['site/' + member.filename] = wheel.read(member)
        print(f'{name}: verified {digest}')
    def managed(name):
        root = name.split('/')[:2]
        return len(root) == 2 and root[0] == 'site' and (root[1] in ('docx', 'pypdf') or
            root[1].startswith(('python_docx-', 'pypdf-')) and root[1].endswith('.dist-info'))

    files = {m.name for m in preset if managed(m.name) and not m.isdir()}
    if files != packages.keys() or any(preset.extractfile(n).read() != b for n, b in packages.items()):
        with tempfile.TemporaryDirectory(dir=PRESET.parent) as tmp:
            output = Path(tmp) / PRESET.name
            with tarfile.open(output, 'w:gz') as result:
                for member in preset:
                    if not managed(member.name):
                        result.addfile(member, preset.extractfile(member) if member.isfile() else None)
                for name, body in sorted(packages.items()):
                    member = tarfile.TarInfo(name)
                    member.size = len(body)
                    result.addfile(member, io.BytesIO(body))
            os.replace(output, PRESET)
