import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const hubHtml = () => fs.readFileSync('out/index.html', 'utf8');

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

test('shop hub uses the kit header with no pill buttons', () => {
  const html = hubHtml();
  const header = html.match(/<header data-oriz-header[\s\S]*?<\/header>/)?.[0];
  assert.ok(header, 'kit header (data-oriz-header) is missing');
  assert.doesNotMatch(header, /rounded-full/, 'header must not use rounded-full pills');
  assert.doesNotMatch(header, /\bsticky\b/, 'header must not be sticky');
  assert.match(header, /aria-current="page"[^>]*class="[^"]*bg-muted|class="[^"]*bg-muted[^"]*"[^>]*aria-current="page"/, 'current nav item must get bg-muted');
});

test('shop hub has the kit sidebar with the shop links', () => {
  const html = hubHtml();
  const sidebar = html.match(/<nav aria-label="Sidebar"[\s\S]*?<\/nav>/)?.[0];
  assert.ok(sidebar, 'kit sidebar nav is missing');
  assert.match(sidebar, /href="\/shop\/"[^>]*aria-current="page"/, 'shop home must be the current sidebar item');
  assert.match(sidebar, /href="\/shop\/janaushadhi\/kendra\/"/);
  assert.match(sidebar, /data-oriz-sidebar-heading[^>]*>Jan Aushadhi</);
});

test('shop hub link grid uses kit link cards with descriptions', () => {
  const html = hubHtml();
  assert.match(html, /<a href="\/shop\/janaushadhi\/" class="group\/card /, 'janaushadhi card must be a kit LinkCard');
  assert.match(html, /data-oriz-card-description/, 'cards need a one-line description');
});

test('shop hub has the kit footer with AGPL-3.0-or-later and no MIT wording', () => {
  const html = hubHtml();
  const footer = html.match(/<footer[\s\S]*?<\/footer>/)?.[0];
  assert.ok(footer, 'footer is missing');
  assert.match(footer, /Open source under <a[^>]*>AGPL-3\.0-or-later<\/a>/);
  assert.match(footer, /href="\/legal\/cookies\/"[^>]*>Cookies</);
  assert.doesNotMatch(html, /\bMIT\b/);
  assert.doesNotMatch(html, /Cookie policy/);
});

test('shop hub landmark labels are unique', () => {
  const labels = [...hubHtml().matchAll(/<nav aria-label="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(labels).size, labels.length, `duplicate nav labels: ${labels.join(', ')}`);
});

test('shop CSS includes the kit shell classes (ghost nav buttons have h-9)', () => {
  const dir = 'out/shop/_astro';
  const css = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.css'))
    .map(f => fs.readFileSync(`${dir}/${f}`, 'utf8'))
    .join('\n');
  assert.match(css, /\.h-9\s*\{/, 'h-9 class missing: shell.css not imported');
  assert.match(css, /\.rounded-\\\[0\\\.5rem\\\]/, 'fixed nav radius class missing');
});
