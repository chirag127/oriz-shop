import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

test('janaushadhi child site is in the shop build output', () => {
  assert.ok(fs.existsSync('out/shop/janaushadhi/index.html'), 'out/shop/janaushadhi/index.html is missing');
});

test('shop hub links to janaushadhi', () => {
  const hub = fs
    .readdirSync('out', { recursive: true })
    .filter(f => String(f).endsWith('index.html') && !String(f).includes('janaushadhi'));
  const html = hub.map(f => fs.readFileSync(`out/${f}`, 'utf8')).join('\n');
  assert.match(html, /href="\/shop\/janaushadhi\/"/);
});
