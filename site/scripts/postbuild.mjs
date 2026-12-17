import { execSync } from 'node:child_process';
import fs from 'node:fs';

// Jan Aushadhi is a child site (base /shop/janaushadhi/) served inside the shop output.
const ja = '../subs/oriz-shop-janaushadhi/site';
if (!fs.existsSync(`${ja}/package.json`)) throw new Error(`missing ${ja}: run git submodule update --init`);
if (!fs.existsSync(`${ja}/node_modules`)) execSync('pnpm install --frozen-lockfile', { cwd: ja, stdio: 'inherit' });
execSync('pnpm build', { cwd: ja, stdio: 'inherit' });
if (!fs.existsSync(`${ja}/out/index.html`)) throw new Error(`janaushadhi build produced no ${ja}/out/index.html`);
fs.rmSync('out/shop/janaushadhi', { recursive: true, force: true });
fs.cpSync(`${ja}/out`, 'out/shop/janaushadhi', { recursive: true });
if (!fs.existsSync('out/shop/janaushadhi/index.html'))
  throw new Error('out/shop/janaushadhi/index.html missing after copy');
console.log('janaushadhi copied');
