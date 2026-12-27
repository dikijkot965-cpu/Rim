import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const wrangler = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('Cloudflare production worker config targets the deployed RIM worker', () => {
  assert.equal(wrangler.name, 'rim');
  assert.equal(wrangler.assets?.directory, './dist');
  assert.match(packageJson.scripts['build:cloudflare'], /build-cloudflare/);
  assert.match(packageJson.scripts['deploy:wrangler'], /wrangler@4\.165\.0 deploy/);
});
