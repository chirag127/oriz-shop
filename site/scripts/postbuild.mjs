import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const siteDirectory = fileURLToPath(new URL('../', import.meta.url));
const inside = (root, directory) => {
  const relative = path.relative(root, directory);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

// Packaging paths must stay within the shop checkout and must not traverse links.
function safeDirectory(root, directory) {
  if (!inside(root, directory)) throw new Error(`Path escapes Shop root: ${directory}`);
  const parts = path.relative(root, directory).split(path.sep).filter(Boolean);
  let current = root;
  const canonicalRoot = fs.realpathSync(root);
  for (let index = 0; index <= parts.length; index++) {
    let stat;
    try { stat = fs.lstatSync(current); } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error(`Symlink in packaging path: ${current}`);
    if (!stat.isDirectory()) throw new Error(`Expected a directory: ${current}`);
    if (!inside(canonicalRoot, fs.realpathSync(current))) throw new Error(`Path escapes Shop root: ${current}`);
    if (index < parts.length) current = path.join(current, parts[index]);
  }
  return true;
}

function requireFile(root, file) {
  if (!safeDirectory(root, path.dirname(file))) throw new Error(`Missing prerequisite directory: ${path.dirname(file)}`);
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink()) throw new Error(`Symlink in packaging source: ${file}`);
  if (!stat.isFile()) throw new Error(`Expected a file: ${file}`);
}

function filesIn(directory, relative = '') {
  const files = [];
  for (const entry of fs.readdirSync(path.join(directory, relative), { withFileTypes: true })) {
    const file = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symlink in packaging tree: ${path.join(directory, file)}`);
    if (entry.isDirectory()) files.push(...filesIn(directory, file));
    else if (entry.isFile()) files.push(file);
    else throw new Error(`Unsupported packaging asset: ${path.join(directory, file)}`);
  }
  return files;
}

function buildEnvironment() {
  const allowed = new Set(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']);
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (allowed.has(key.toUpperCase()) && value !== undefined) env[key] = value;
  }
  env.CI = 'true';
  env.ASTRO_TELEMETRY_DISABLED = '1';
  return env;
}

export function packageJanaushadhi({ siteDir = siteDirectory } = {}) {
  siteDir = path.resolve(siteDir);
  const root = path.dirname(siteDir);
  const hub = path.join(siteDir, 'out');
  const mount = path.join(hub, 'shop');
  const destination = path.join(mount, 'janaushadhi');
  const child = path.join(root, 'subs', 'oriz-shop-janaushadhi', 'site');
  const childOutput = path.join(child, 'out');
  const modules = path.join(child, 'node_modules');
  const astro = path.join(modules, 'astro', 'bin', 'astro.mjs');

  for (const directory of [hub, mount, child]) {
    if (!safeDirectory(root, directory)) throw new Error(`Missing prerequisite directory: ${directory}`);
  }
  for (const file of [path.join(hub, 'index.html'), path.join(child, 'package.json'), path.join(child, 'astro.config.mjs'), path.join(child, 'src', 'data', 'meds.csv')]) {
    requireFile(root, file);
  }
  if (!safeDirectory(root, modules)) throw new Error(`Missing prerequisite directory: ${modules}`);
  // Package-manager links are expected inside node_modules, but must not escape it.
  if (!fs.statSync(astro, { throwIfNoEntry: false })?.isFile()) throw new Error(`Missing installed Astro CLI: ${astro}; dependencies must already be installed`);
  if (!inside(fs.realpathSync(modules), fs.realpathSync(astro))) throw new Error(`Astro CLI escapes node_modules: ${astro}`);
  const publicDir = path.join(child, 'public');
  if (safeDirectory(root, publicDir)) filesIn(publicDir);
  const hadDestination = safeDirectory(root, destination);
  if (hadDestination) filesIn(destination);
  if (safeDirectory(root, childOutput)) filesIn(childOutput);

  execFileSync(process.execPath, [astro, 'build'], { cwd: child, env: buildEnvironment(), stdio: 'inherit', shell: false });
  if (!safeDirectory(root, childOutput)) throw new Error(`Missing child build output: ${childOutput}`);
  for (const file of ['index.html', 'meds.json']) requireFile(root, path.join(childOutput, file));
  const childFiles = filesIn(childOutput);

  // Stage beside the destination so renames stay on the same filesystem.
  const transaction = fs.mkdtempSync(path.join(mount, '.janaushadhi-'));
  const next = path.join(transaction, 'next');
  const previous = path.join(transaction, 'previous');
  let backedUp = false;
  let installed = false;
  try {
    fs.mkdirSync(next);
    for (const file of childFiles) {
      const source = path.join(childOutput, file);
      requireFile(root, source);
      const target = path.join(next, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.cpSync(source, target, { force: false, errorOnExist: true });
    }
    if (safeDirectory(root, destination) !== hadDestination) throw new Error('Child destination changed during packaging');
    if (hadDestination) {
      filesIn(destination);
      fs.renameSync(destination, previous);
      backedUp = true;
    }
    fs.renameSync(next, destination);
    installed = true;
  } catch (error) {
    if (backedUp && !installed) {
      fs.renameSync(previous, destination);
      backedUp = false;
    }
    throw error;
  } finally {
    if (!backedUp || installed) fs.rmSync(transaction, { recursive: true, force: true });
  }
  return destination;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  packageJanaushadhi();
  console.log('janaushadhi copied');
}
