import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const wrangler = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const marketDocs = await readFile(new URL('../docs/RIM_MARKET_V1.md', import.meta.url), 'utf8');

test('Cloudflare production worker config targets the deployed RIM worker', () => {
  assert.equal(wrangler.name, 'rim');
  assert.equal(wrangler.assets?.directory, './dist');
  assert.match(packageJson.scripts['build:cloudflare'], /build-cloudflare/);
  assert.match(packageJson.scripts['deploy:wrangler'], /wrangler@4\.165\.0 deploy/);
});

test('Market rollout documentation does not claim a frontend deployment before GitHub authorization', () => {
  assert.match(marketDocs, /npm run build:cloudflare/);
  assert.match(marketDocs, /npm run deploy:wrangler/);
  assert.match(marketDocs, /grant_id: null/);
});
