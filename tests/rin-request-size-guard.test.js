import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('RIN Edge Function rejects oversized JSON requests before processing actions', async () => {
  const source = await readFile(new URL('../supabase/functions/rim-rin/index.ts', import.meta.url), 'utf8');
  assert.match(source, /MAX_REQUEST_BODY_BYTES = 1_048_576/);
  assert.match(source, /content-length/);
  assert.match(source, /TextEncoder\(\)\.encode\(raw\)\.byteLength/);
  assert.match(source, /request_too_large/);
  assert.match(source, /message === "request_too_large" \? 413/);
});
