import importlib.util
import io
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('sign_tar', Path(__file__).with_name('sign-tar-elf.py'))
sign_tar = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sign_tar)


class SignArchiveTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.archive = Path(tmp.name) / 'fixture.tar.gz'
        with tarfile.open(self.archive, 'w:gz') as tar:
            for name, data in [('doc', b'plain'), ('one', b'\x7fELF1'), ('two', b'\x7fELF2')]:
                member = tarfile.TarInfo(name)
                member.size = len(data)
                tar.addfile(member, io.BytesIO(data))

    def invoke(self, signer, *archives):
        args = ['sign-tar-elf.py', __file__, '-', *map(str, archives)]
        with patch.object(sys, 'argv', args), patch.object(sign_tar, 'sign_one', signer):
            return sign_tar.main()

    def test_partial_failure_cannot_replace_archive(self):
        before = self.archive.read_bytes()

        def partial(_java, _jar, src, dst):
            if Path(src).read_bytes().endswith(b'2'):
                return False
            Path(dst).write_bytes(b'signed')
            return True

        self.assertNotEqual(self.invoke(partial, self.archive), 0)
        self.assertEqual(self.archive.read_bytes(), before)
        self.assertFalse(Path(str(self.archive) + '.resigned').exists())

    def test_missing_output_cannot_reuse_previous_elf(self):
        previous = self.archive.with_name('payload.signed')
        previous.write_bytes(b'previous payload')
        with patch.object(sign_tar.subprocess, 'run') as run:
            run.return_value.returncode = 0
            run.return_value.stdout = run.return_value.stderr = b''
            self.assertFalse(sign_tar.sign_one('-', 'signer', 'payload', str(previous)))
        self.assertFalse(previous.exists())

    def test_failed_placement_removes_stale_markers(self):
        root = self.archive.parent
        tools = root / 'tools'
        sdk = root / 'sdk'
        dest = root / 'hostruntime/src/main/resources/resfile/toolchain'

        def put(relative, contents=''):
            file = root / relative
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(contents, encoding='utf8')

        put('tools/lib/deveco-home.mjs',
            'export const devecoPath = () => null; '
            'export const devecoSdkHomeCandidates = () => [process.env.TEST_SDK];')
        put('sdk/default/openharmony/toolchains/lib/binary-sign-tool')
        put('tools/sign-tar-elf.py',
            "from pathlib import Path\nPath('signer-called').touch()\nraise SystemExit(1)\n")
        shutil.copyfile(Path(__file__).with_name('place-toolchain.mjs'), tools / 'place-toolchain.mjs')
        put('third_party/python/cpython-3.12.14-aarch64-musl-install_only_stripped.tar.gz')
        put('third_party/git/packages/git-2.47.3-r0.tar.gz')
        put('dist/npm-stage/npm/bin/npm-cli.js')
        put('dist/npm-stage/pnpm/bin/pnpm.cjs')
        for package in ['tmux', 'libevent', 'libncursesw', 'ncurses-terminfo-base',
                        'github-cli', 'libssl3', 'libcrypto3', 'bash', 'readline',
                        'utmps-libs', 'skalibs-libs']:
            put('dist/alpine-stage/' + package + '/fixture', 'fixture')
        for group in ['python', 'git', 'bash', 'tmux', 'gh', 'npm', 'pnpm']:
            put(dest / group / 'dshm-signed.txt', 'dshm-signed-v1+0')
        result = subprocess.run(['node', str(tools / 'place-toolchain.mjs')], cwd=root,
                                capture_output=True, env=dict(os.environ, TEST_SDK=str(sdk),
                                DSHM_HOST_PYTHON=sys.executable, DSHM_ALLOW_UNSIGNED_TOOLCHAIN='0',
                                DSHM_ALLOW_PARTIAL_TOOLCHAIN='0'))
        self.assertTrue((root / 'signer-called').exists(), result.stderr)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(list(dest.glob('*/dshm-signed.txt')), [])

    def test_missing_archive(self):
        self.assertNotEqual(self.invoke(None, self.archive.with_name('absent.tar.gz')), 0)

    def test_all_entries_signed(self):
        def sign(_java, _jar, src, dst):
            Path(dst).write_bytes(Path(src).read_bytes() + b'-signed')
            return True

        self.assertEqual(self.invoke(sign, self.archive), 0)
        with tarfile.open(self.archive) as tar:
            self.assertEqual(tar.extractfile('doc').read(), b'plain')
            for name in ['one', 'two']:
                self.assertTrue(tar.extractfile(name).read().endswith(b'-signed'))


if __name__ == '__main__':
    unittest.main()
