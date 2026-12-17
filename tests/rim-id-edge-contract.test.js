import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../supabase/functions/rim-id/index.ts', import.meta.url), 'utf8');

test('RIM ID request parser rejects oversized bodies before buffering and caps streamed bytes', () => {
  assert.match(source, /MAX_REQUEST_BODY_BYTES = 32 \* 1024/);
  assert.match(source, /content-length/);
  assert.match(source, /req\.body\?\.getReader\(\)/);
  assert.match(source, /total \+= value\.byteLength/);
  assert.match(source, /total > MAX_REQUEST_BODY_BYTES/);
  assert.match(source, /reader\.cancel\(\)/);
  assert.match(source, /request_too_large/);
  assert.match(source, /json\(\{ error: "request_too_large" \}, 413\)/);
});

test('RIM ID access tokens are hash-only, revocable, expiring, and tied to enabled clients', () => {
  const start = source.indexOf('async function getToken');
  const end = source.indexOf('\nconst has', start);
  const method = source.slice(start, end);
  assert.match(method, /token_hash/);
  assert.match(method, /await sha\(raw\)/);
  assert.match(method, /data\.revoked_at/);
  assert.match(method, /expires_at/);
  assert.match(method, /client\?\.enabled/);
});

test('RIM ID authorization enforces exact redirect allowlists and PKCE S256', () => {
  assert.match(source, /client\.redirect_uris\.includes\(redirect_uri\)/);
  assert.match(source, /code_challenge_method !== "S256"/);
  assert.match(source, /code_verifier/);
  assert.match(source, /challenge !== row\.code_challenge/);
  assert.match(source, /used_at/);
});

test('RIM ID API methods require the appropriate explicit scopes', () => {
  assert.match(source, /has\(t, "openid"\)/);
  assert.match(source, /has\(t, "messenger\.read"\)/);
  assert.match(source, /has\(t, "messenger\.write"\)/);
  assert.match(source, /authUser\(req\)/);
  assert.match(source, /isAdmin\(user\.id\)/);
});

test('RIM ID refresh tokens rotate once and revocation covers both token families', () => {
  assert.match(source, /rim_id_refresh_tokens/);
  assert.match(source, /revoked_at/);
  assert.match(source, /update\(\{revoked_at:/);
  assert.match(source, /rim_id_access_tokens/);
  assert.match(source, /rim_id_refresh_tokens/);
});

const connections = await readFile(new URL('../supabase/functions/rim-id-connections/index.ts', import.meta.url), 'utf8');
const autoLab = await readFile(new URL('../supabase/functions/rim-auto-lab/index.ts', import.meta.url), 'utf8');

test('RIM ID connection management is user-scoped and revokes both token families', () => {
  assert.match(connections, /admin\.auth\.getUser\(token\)/);
  assert.match(connections, /\.eq\("user_id",user\.id\)/);
  assert.match(connections, /rim_id_access_tokens/);
  assert.match(connections, /rim_id_refresh_tokens/);
  assert.match(connections, /\.eq\("client_id",clientId\)/);
  assert.match(connections, /\.is\("revoked_at",null\)/);
});

test('RIM Auto Lab is owner-only and read-only except for its diagnostics run record', () => {
  assert.match(autoLab, /admin\.auth\.getUser\(jwt\)/);
  assert.match(autoLab, /auth\.user\.id !== ownerId/);
  assert.match(autoLab, /body\.action !== "run"/);
  assert.match(autoLab, /count: "exact", head: true/);
  assert.match(autoLab, /scope: "read-only; E2E excluded"/);
  assert.match(autoLab, /rim_system_diagnostics_runs/);
  assert.match(autoLab, /request_too_large/);
});
