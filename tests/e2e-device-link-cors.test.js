import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const deviceLinkSource = readFileSync(join(root, 'supabase/functions/rim-e2e-device-link/index.ts'), 'utf8');
const relaySource = readFileSync(join(root, 'supabase/functions/rim-e2e-relay/index.ts'), 'utf8');

function allowedHeaders(source) {
  const match = source.match(/Access-Control-Allow-Headers["']?\s*[:,]\s*["']([^"']+)["']/);
  assert.ok(match, 'Edge Function must define an explicit CORS allow-header list');
  return new Set(match[1].split(',').map(value => value.trim().toLowerCase()));
}

test('E2E device-link Edge Function allows the browser Supabase client headers', () => {
  const allowed = allowedHeaders(deviceLinkSource);
  for (const header of ['authorization', 'apikey', 'content-type', 'x-client-info']) {
    assert.ok(allowed.has(header), 'missing CORS allow-header: ' + header);
  }
  assert.match(deviceLinkSource, /req\.method\s*===\s*["']OPTIONS["']/);
});

test('E2E relay and device-link use compatible browser CORS allowlists', () => {
  const deviceLink = allowedHeaders(deviceLinkSource);
  const relay = allowedHeaders(relaySource);
  for (const header of ['authorization', 'apikey', 'content-type', 'x-client-info']) {
    assert.equal(deviceLink.has(header), true);
    assert.equal(relay.has(header), true);
  }
});
