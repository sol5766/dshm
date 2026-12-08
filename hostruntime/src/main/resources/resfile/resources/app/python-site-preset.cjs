'use strict';
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function provision(site, marker, archive, nativeDir, tar) {
  const revision = 'docx1.2-pypdf7.2-lxml6.1.3-v1';
  fs.mkdirSync(site, { recursive: true });
  if (!fs.lstatSync(site).isDirectory()) throw Error('invalid py-site');
  let old;
  try { old = JSON.parse(fs.readFileSync(marker, 'utf8')); } catch (_) { /* old or absent */ }
  if (old?.revision === revision && old.nativeDir === nativeDir) return;
  const initial = fs.readdirSync(site).filter(n => n !== path.basename(marker));
  const stage = fs.mkdtempSync(site + '.preset-');
  try {
    await tar.extractTarGzFile(archive, stage, { stripPrefixes: ['site'], yieldEvery: 16, maxOutputLength: 512 * 1024 * 1024 });
    const groups = [['typing_extensions.py'], ['lxml'], ['docx', 'python_docx-1.2.0.dist-info'], ['pypdf', 'pypdf-7.2.0.dist-info']];
    if (!initial.length || old?.freshPending) {
      fs.writeFileSync(path.join(stage, '.pending'), JSON.stringify({ freshPending: true }));
      fs.renameSync(path.join(stage, '.pending'), marker);
      for (const name of fs.readdirSync(stage)) {
        if (!groups.some(g => g.includes(name))) groups.push([name]);
      }
    }
    // Only a byte-identical legacy initializer from our own preset is migrated.
    const lxml = path.join(site, 'lxml');
    const installedLxml = fs.lstatSync(lxml, { throwIfNoEntry: false });
    const init = installedLxml ? path.join(lxml, '__init__.py') : path.join(stage, 'lxml', '__init__.py');
    const hasUserLxml = fs.readdirSync(site).some(n => /^lxml(?:\.py$|[-.].*info$)/i.test(n));
    if (!hasUserLxml && (!installedLxml || (old?.preset === 'dshm-pysite' && installedLxml.isDirectory()))) {
      const bundledInit = fs.readFileSync(path.join(stage, 'lxml', '__init__.py'));
      const current = fs.lstatSync(init, { throwIfNoEntry: false });
      if (current?.isFile()) {
        const names = ['_elementpath', 'etree'];
        for (const name of names) fs.accessSync(path.join(nativeDir, `libdshm_lxml_${name}.so`));
        const loader = dir => `\nfrom importlib.util import spec_from_file_location, module_from_spec\nimport sys\nfor _name in ${JSON.stringify(names)}:\n    _full = __name__ + '.' + _name\n    _spec = spec_from_file_location(_full, ${JSON.stringify(dir)} + '/libdshm_lxml_' + _name + '.so')\n    _module = module_from_spec(_spec)\n    sys.modules[_full] = _module\n    _spec.loader.exec_module(_module)\n    globals()[_name] = _module\n`;
        const tmp = path.join(stage, '.lxml-init');
        const original = fs.readFileSync(init);
        if (original.equals(bundledInit) || (old?.nativeDir && original.equals(Buffer.concat([bundledInit, Buffer.from(loader(old.nativeDir))])))) {
          fs.writeFileSync(tmp, Buffer.concat([bundledInit, Buffer.from(loader(nativeDir))]));
          fs.renameSync(tmp, init);
        }
      }
    }
    for (const [pkg, metadata] of groups) {
      const entries = fs.readdirSync(site);
      const stem = pkg.replace(/\.py$/, '');
      if (entries.includes(pkg) || entries.includes(stem) || entries.includes(stem + '.py')) continue;
      if (metadata && entries.some(n => n.startsWith(metadata.split('-')[0] + '-') && n !== metadata)) continue;
      // Publish metadata first so retry after interruption can still finish the package.
      if (metadata && !entries.includes(metadata)) fs.renameSync(path.join(stage, metadata), path.join(site, metadata));
      fs.renameSync(path.join(stage, pkg), path.join(site, pkg));
    }
    const tmp = path.join(stage, '.marker');
    fs.writeFileSync(tmp, JSON.stringify({ preset: 'dshm-pysite', revision, nativeDir }));
    fs.renameSync(tmp, marker);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
};
