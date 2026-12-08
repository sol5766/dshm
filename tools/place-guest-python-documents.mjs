import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const target = fileURLToPath(new URL('../third_party/uml-ohos/python-documents.pack', import.meta.url));
const lock = {
  'openpyxl-3.1.5-py2.py3-none-any.whl': '5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2',
  'pypdf-7.2.0-py3-none-any.whl': '5edb9b033dd55cecead9303370e6854c1a3b979669bde1c46024cde0228405b1',
  'python_docx-1.2.0-py3-none-any.whl': '3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7',
  'python_pptx-1.0.2-py3-none-any.whl': '160838e0b8565a8b1f67947675886e9fea18aa5e795db7ae531606d68e785cba',
  'pillow-12.2.0-cp312-cp312-musllinux_1_2_aarch64.whl': '01afa7cf67f74f09523699b4e88c73fb55c13346d212a59a2db1f86b0a63e8c5',
  'lxml-6.1.3-cp312-cp312-musllinux_1_2_aarch64.whl': '38fc4e4e4e084e0bd491949482527d406788045c546d4f8789e93fc527b91385',
  'et_xmlfile-2.0.0-py3-none-any.whl': '7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa',
  'typing_extensions-4.15.0-py3-none-any.whl': 'f0fa19c6845758ab08074a0cfa8b7aecb71c999ca73d62883bc25cc018c4e548',
  'xlsxwriter-3.2.9-py3-none-any.whl': '9a5db42bc5dff014806c58a20b9eae7322a134abb6fce3c92c181bfb275ec5b3',
};
const hash = data => createHash('sha256').update(data).digest('hex');
const checking = process.argv.includes('--check');
const existing = checking ? readFileSync(target) : null;
const parts = [];
let offset = 0;
for (const [filename, digest] of Object.entries(lock)) {
  let data;
  if (checking) {
    const size = existing.readUInt32BE(offset);
    data = existing.subarray(offset + 4, offset + 4 + size);
    offset += 4 + size;
  } else {
    const [project, version] = filename.split('-');
    const meta = await (await fetch(`https://pypi.org/pypi/${project}/${version}/json`)).json();
    const url = new URL(meta.urls.find(f => f.filename === filename).url);
    if (url.origin !== 'https://files.pythonhosted.org') throw Error('Unexpected wheel source');
    data = Buffer.from(await (await fetch(url, { redirect: 'error' })).arrayBuffer());
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    parts.push(length, data);
  }
  if (hash(data) !== digest) throw Error(`Invalid wheel: ${filename}`);
}
if (checking && offset !== existing.length) throw Error('Invalid pack length');
const pack = existing || Buffer.concat(parts);
if (!checking) {
  const dir = mkdtempSync(join(dirname(target), '.python-documents-'));
  try {
    writeFileSync(join(dir, 'pack'), pack);
    renameSync(join(dir, 'pack'), target);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log(`${pack.length} bytes, sha256 ${hash(pack)}`);
