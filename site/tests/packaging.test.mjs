import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { packageJanaushadhi } from '../scripts/postbuild.mjs';

function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function tree(directory) {
  return Object.fromEntries(fs.readdirSync(directory).sort().map((name) => {
    const file = path.join(directory, name);
    return [name, fs.lstatSync(file).isDirectory() ? tree(file) : fs.readFileSync(file, 'utf8')];
  }));
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oriz-shop-package-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const siteDir = path.join(root, 'site');
  const child = path.join(root, 'subs', 'oriz-shop-janaushadhi', 'site');
  const destination = path.join(siteDir, 'out', 'shop', 'janaushadhi');
  put(path.join(siteDir, 'out', 'index.html'), 'hub');
  put(path.join(siteDir, 'out', 'shop', '_astro', 'hub.css'), 'hub css');
  put(path.join(destination, 'index.html'), 'old child');
  put(path.join(destination, 'old.txt'), 'old asset');
  put(path.join(child, 'package.json'), '{"type":"module"}');
  put(path.join(child, 'astro.config.mjs'), 'export default {};');
  put(path.join(child, 'src', 'data', 'meds.csv'), 'public snapshot');
  put(path.join(child, 'public', 'sample.txt'), 'public asset');
  // Exercise the subprocess contract without invoking Astro or a package manager.
  put(path.join(child, 'node_modules', 'astro', 'bin', 'astro.mjs'), `
import assert from 'node:assert/strict';
import fs from 'node:fs';
assert.deepEqual(process.argv.slice(2), ['build']);
assert.equal(process.env.ASTRO_TELEMETRY_DISABLED, '1');
assert.equal(process.env.CI, 'true');
assert.equal(process.env.ORIZ_TEST_SECRET, undefined);
assert.equal(process.env.NODE_OPTIONS, undefined);
fs.writeFileSync('build-ran', 'yes');
if (fs.existsSync('fail-build')) process.exit(7);
fs.mkdirSync('out/_astro', { recursive: true });
if (!fs.existsSync('omit-index')) fs.writeFileSync('out/index.html', 'new child');
if (!fs.existsSync('omit-data')) fs.writeFileSync('out/meds.json', '{"rows":[]}');
fs.writeFileSync('out/_astro/child.css', 'child css');
fs.copyFileSync('public/sample.txt', 'out/sample.txt');
`);
  const before = tree(path.join(siteDir, 'out'));
  const preserved = () => {
    assert.deepEqual(tree(path.join(siteDir, 'out')), before);
    assert.deepEqual(fs.readdirSync(path.join(siteDir, 'out', 'shop')).filter((name) => name.startsWith('.janaushadhi-')), []);
  };
  return { root, siteDir, child, destination, before, preserved };
}

test('packaging replaces the child and preserves the hub and public data', (t) => {
  const f = fixture(t);
  const inherited = { ORIZ_TEST_SECRET: process.env.ORIZ_TEST_SECRET, NODE_OPTIONS: process.env.NODE_OPTIONS };
  process.env.ORIZ_TEST_SECRET = 'synthetic-do-not-inherit';
  process.env.NODE_OPTIONS = '--invalid-packaging-test-option';
  try {
    assert.equal(packageJanaushadhi({ siteDir: f.siteDir }), f.destination);
  } finally {
    for (const [key, value] of Object.entries(inherited)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  assert.deepEqual(tree(path.join(f.siteDir, 'out')), {
    'index.html': 'hub',
    shop: {
      _astro: { 'hub.css': 'hub css' },
      janaushadhi: {
        _astro: { 'child.css': 'child css' },
        'index.html': 'new child',
        'meds.json': '{"rows":[]}',
        'sample.txt': 'public asset',
      },
    },
  });
});

test('packaging passes mixed-case allowed environment variables to the build', (t) => {
  const f = fixture(t);
  const key = 'TmPdIr';
  const previous = process.env[key];
  fs.appendFileSync(path.join(f.child, 'node_modules', 'astro', 'bin', 'astro.mjs'), `\nassert.equal(process.env.${key}, 'mixed-case-temp');\n`);
  process.env[key] = 'mixed-case-temp';
  try {
    packageJanaushadhi({ siteDir: f.siteDir });
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
  assert.equal(fs.readFileSync(path.join(f.destination, 'index.html'), 'utf8'), 'new child');
});

for (const kind of ['node_modules', 'astro', 'CLI']) {
  test(`escaping ${kind} link is rejected before executing or replacing output`, (t) => {
    const f = fixture(t);
    const external = fs.mkdtempSync(path.join(os.tmpdir(), 'oriz-shop-external-'));
    t.after(() => fs.rmSync(external, { recursive: true, force: true }));
    const modules = path.join(f.child, 'node_modules');
    const link = kind === 'node_modules' ? modules : kind === 'astro' ? path.join(modules, 'astro') : path.join(modules, 'astro', 'bin', 'astro.mjs');
    const target = path.join(external, kind === 'CLI' ? 'astro.mjs' : kind);
    const externalCli = kind === 'node_modules' ? path.join(target, 'astro', 'bin', 'astro.mjs') : kind === 'astro' ? path.join(target, 'bin', 'astro.mjs') : target;
    const marker = path.join(external, 'executed');
    put(externalCli, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'yes');`);
    fs.rmSync(link, { recursive: true, force: true });
    try {
      fs.symlinkSync(target, link, kind === 'CLI' ? 'file' : process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if (kind === 'CLI' && process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) {
        t.skip('File symlinks require Windows permission');
        return;
      }
      throw error;
    }
    assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), kind === 'node_modules' ? /Symlink in packaging path/ : /Astro CLI escapes node_modules/);
    assert.ok(!fs.existsSync(marker));
    assert.ok(!fs.existsSync(path.join(f.child, 'build-ran')));
    f.preserved();
  });
}

test('contained pnpm-style Astro package junction is accepted', (t) => {
  const f = fixture(t);
  const modules = path.join(f.child, 'node_modules');
  const astro = path.join(modules, 'astro');
  const target = path.join(modules, '.pnpm', 'astro@fixture', 'node_modules', 'astro');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.renameSync(astro, target);
  fs.symlinkSync(target, astro, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(packageJanaushadhi({ siteDir: f.siteDir }), f.destination);
  assert.equal(fs.readFileSync(path.join(f.child, 'build-ran'), 'utf8'), 'yes');
  assert.equal(fs.readFileSync(path.join(f.destination, 'index.html'), 'utf8'), 'new child');
  assert.equal(fs.readFileSync(path.join(f.destination, 'meds.json'), 'utf8'), '{"rows":[]}');
});

for (const [name, relative] of [
  ['hub entry', 'out/index.html'],
  ['child manifest', '../subs/oriz-shop-janaushadhi/site/package.json'],
  ['child config', '../subs/oriz-shop-janaushadhi/site/astro.config.mjs'],
  ['public snapshot', '../subs/oriz-shop-janaushadhi/site/src/data/meds.csv'],
  ['installed Astro', '../subs/oriz-shop-janaushadhi/site/node_modules/astro/bin/astro.mjs'],
]) {
  test(`missing ${name} preserves hub and previous child before building`, (t) => {
    const f = fixture(t);
    fs.rmSync(path.resolve(f.siteDir, relative));
    assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), /ENOENT|Missing/);
    if (relative === 'out/index.html') put(path.join(f.siteDir, relative), 'hub');
    f.preserved();
    assert.ok(!fs.existsSync(path.join(f.child, 'build-ran')));
  });
}

test('failed child build preserves the hub and previous child', (t) => {
  const f = fixture(t);
  put(path.join(f.child, 'fail-build'), '');
  assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), /Command failed/);
  f.preserved();
});

for (const missing of ['index', 'data']) {
  test(`missing child ${missing} output preserves the hub and previous child`, (t) => {
    const f = fixture(t);
    put(path.join(f.child, `omit-${missing}`), '');
    assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), /ENOENT|Missing/);
    f.preserved();
  });
}

test('partial staged copy failure preserves the hub and previous child', (t) => {
  const f = fixture(t);
  const copy = fs.cpSync;
  t.mock.method(fs, 'cpSync', (source, destination, options) => {
    if (source === path.join(f.child, 'out', 'index.html')) {
      fs.writeFileSync(destination, 'partial');
      throw new Error('injected copy failure');
    }
    return copy(source, destination, options);
  });
  assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), /injected copy failure/);
  f.preserved();
});

test('failed install rolls back the previous child', (t) => {
  const f = fixture(t);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (source, destination) => {
    if (path.basename(source) === 'next' && destination === f.destination) throw new Error('injected install failure');
    return rename(source, destination);
  });
  assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), /injected install failure/);
  f.preserved();
});

test('failed rollback retains the previous child for recovery and preserves the hub', (t) => {
  const f = fixture(t);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (source, destination) => {
    if (destination === f.destination) throw new Error('injected rename failure');
    return rename(source, destination);
  });
  assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), /injected rename failure/);
  const mount = path.dirname(f.destination);
  const [transaction] = fs.readdirSync(mount).filter((name) => name.startsWith('.janaushadhi-'));
  assert.ok(transaction);
  assert.deepEqual(tree(path.join(mount, transaction, 'previous')), f.before.shop.janaushadhi);
  assert.equal(fs.readFileSync(path.join(f.siteDir, 'out', 'index.html'), 'utf8'), 'hub');
  assert.equal(fs.readFileSync(path.join(mount, '_astro', 'hub.css'), 'utf8'), 'hub css');
});

for (const relative of ['out/shop/janaushadhi', '../subs/oriz-shop-janaushadhi/site/out', '../subs/oriz-shop-janaushadhi/site/public']) {
  test(`linked packaging tree at ${relative} is rejected`, (t) => {
    const f = fixture(t);
    const link = path.resolve(f.siteDir, relative);
    const external = path.join(f.root, 'external');
    put(path.join(external, 'sentinel'), 'untouched');
    fs.rmSync(link, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(external, link, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => packageJanaushadhi({ siteDir: f.siteDir }), /Symlink/);
    assert.deepEqual(tree(external), { sentinel: 'untouched' });
    assert.ok(!fs.existsSync(path.join(f.child, 'build-ran')));
    if (relative !== 'out/shop/janaushadhi') f.preserved();
  });
}
