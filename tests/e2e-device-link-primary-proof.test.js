import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('primary approval uses a device-bound public key, not the shared account identity key', () => {
  const edge = read('supabase/functions/rim-e2e-device-link/index.ts');
  const approveStart = edge.indexOf('if(action==="approve")');
  const registerStart = edge.indexOf('if(action==="register")', approveStart);
  assert.ok(approveStart >= 0 && registerStart > approveStart);
  const approve = edge.slice(approveStart, registerStart);
  assert.match(approve, /device_id",1/);
  assert.match(approve, /device_link_approval_public_key/);
  assert.match(approve, /RIM-E2E-DEVICE-LINK-APPROVAL-V2/);
  assert.doesNotMatch(approve, /identity\.ed25519PublicKey/);
});

test('primary approval key enrollment is restricted to a single active registered primary device', () => {
  const sql = read('supabase/migrations/20261209101443_rim_e2e_primary_device_link_proof.sql');
  assert.match(sql, /rim_e2e_relay_set_primary_device_link_key/);
  assert.match(sql, /device_id = 1/);
  assert.match(sql, /v_count <> 1/);
  assert.match(sql, /primary_device_key_enrollment_requires_single_device/);
  const countBlock = sql.slice(sql.indexOf('select count(*) into v_count'), sql.indexOf('if v_count <> 1'));
  assert.match(countBlock, /where user_id = p_user_id;/);
  assert.doesNotMatch(countBlock, /status|enabled|registered/);
  assert.match(sql, /primary_device_approval_key_already_bound/);
  assert.match(sql, /drop function if exists public\.rim_e2e_relay_approve_device_link\(uuid,text,text,text,text\)/);
  assert.match(sql, /p_approval_device_id smallint/);
  assert.match(sql, /p_approval_device_public_key text/);
  assert.match(sql, /v_primary_key is distinct from p_approval_device_public_key/);
});

test('secondary device approval key is bound at begin and copied on redemption', () => {
  const sql = read('supabase/migrations/20261209101443_rim_e2e_primary_device_link_proof.sql');
  assert.match(sql, /p_device_link_approval_public_key/);
  assert.match(sql, /device_link_approval_public_key,state,created_at,expires_at/);
  assert.match(sql, /v_link\.device_link_approval_public_key/);
  assert.match(sql, /registered,device_link_approval_public_key/);
  assert.match(sql, /false,v_link\.device_link_approval_public_key/);
  assert.match(sql, /primary_device_approval_key_required/);
});

test('secondary device redemption is idempotent but never reactivates revoked slots', () => {
  const sql = read('supabase/migrations/20261209101443_rim_e2e_primary_device_link_proof.sql');
  assert.match(sql, /if v_link\.state = 'redeemed' then/);
  assert.match(sql, /device_link_approval_public_key = v_link\.device_link_approval_public_key/);
  assert.match(sql, /status = 'active'[\s\S]*enabled = true/);
  assert.match(sql, /raise exception 'device_slot_already_used'/);
});

test('new device approval proof is stored and returned by the server request endpoint', () => {
  const edge = read('supabase/functions/rim-e2e-device-link/index.ts');
  assert.match(edge, /deviceLinkApprovalPublicKey/);
  assert.match(edge, /device_link_approval_public_key/);
  assert.match(edge, /set_primary_key/);
  assert.match(edge, /get_primary_key/);
});

test('device approval private keys are non-exportable and never serialized', () => {
  const vault = read('src/security/e2e/device-link-approval-vault.js');
  assert.match(vault, /generateKey\(\{ name: 'Ed25519' \}, false/);
  assert.match(vault, /privateKey\.extractable !== false/);
  assert.doesNotMatch(vault, /privateKeyPkcs8/);
  assert.match(vault, /indexedDbAdd/);
  assert.match(vault, /indexedDbBind/);
  assert.match(vault, /store\.bind\(this\.userId, slot\)/);
});

test('new device proves possession of its own approval key before redemption', () => {
  const edge = read('supabase/functions/rim-e2e-device-link/index.ts');
  const start = edge.indexOf('if(action==="register")');
  const end = edge.indexOf('return json({error:"unsupported_action"}', start);
  const register = edge.slice(start, end);
  assert.match(edge, /RIM-E2E-DEVICE-LINK-REDEEM-V1/);
  assert.match(register, /rim_e2e_relay_get_device_link_request/);
  assert.match(register, /crypto\.subtle\.verify/);
  assert.match(register, /device_link_redeem_signature_invalid/);
  assert.match(register, /p_new_device_approval_public_key/);

  const sql = read('supabase/migrations/20261209101443_rim_e2e_primary_device_link_proof.sql');
  assert.match(sql, /drop function if exists public\.rim_e2e_relay_register_linked_device\(uuid,smallint,text,text,text\)/);
  assert.match(sql, /p_new_device_approval_public_key text/);
  assert.match(sql, /v_link\.device_link_approval_public_key is distinct from p_new_device_approval_public_key/);
  assert.match(sql, /v_row\.state <> 'redeemed'/);
});

test('device-link Edge Function rejects non-canonical base64url values before cryptographic verification', () => {
  const edge = read('supabase/functions/rim-e2e-device-link/index.ts');
  for (const fragment of [
    'function decUrl(v:string):Uint8Array',
    'encUrl(bytes)!==v',
    'decUrl(publicKey)',
    'decUrl(identityProof)',
    'decUrl(address)',
    'decUrl(approval)',
    'decUrl(signature)',
    'decUrl(proof)'
  ]) assert.ok(edge.includes(fragment), `missing strict decoder use: ${fragment}`);

  const migration = read('supabase/migrations/20261209101443_rim_e2e_primary_device_link_proof.sql');
  assert.ok(migration.includes("decode(translate(device_link_approval_public_key, '-_', '+/') || '=', 'base64')"));
  assert.ok(migration.includes("rtrim("));
});

test('runtime primary-proof enforcement is feature-gated and fails closed on key mismatch', () => {
  const runtime = read('src/security/e2e/signal-protocol-runtime.js');
  const app = read('src/app.js');
  assert.match(runtime, /requirePrimaryDeviceLinkProof/);
  assert.match(runtime, /This local store does not own the primary E2E device key|Это локальное хранилище не владеет ключом основного E2E-устройства/);
  assert.match(app, /e2eDeviceLinkPrimaryProofEnabled === true/);
  assert.match(app, /globalThis\.RIM_CONFIG\?\.e2eDeviceLinkPrimaryProofEnabled === true/);
  assert.match(app, /dataset\?\.e2eDeviceLinkPrimaryProofEnabled === 'true'/);
  assert.match(app, /getDeviceLinkClient: \(\) => container\.get\('e2eDeviceLinkClient'\)/);
});

test('pending link requests reserve distinct slots and expiry values are integral milliseconds', () => {
  const sql = read('supabase/migrations/20261209101443_rim_e2e_primary_device_link_proof.sql');
  assert.match(sql, /r\.state in \('pending','approved'\)[\s\S]*r\.expires_at > now\(\)/);
  assert.match(sql, /floor\(extract\(epoch from v_row\.expires_at\)\*1000\)::bigint/);
  assert.match(sql, /floor\(extract\(epoch from now\(\)\+interval '10 minutes'\)\*1000\)::bigint/);
});

test('client refuses expired or seconds-based device-link expiry values', () => {
  const client = read('src/security/e2e/supabase-e2e-device-link-client.js');
  assert.match(client, /Number\.isSafeInteger\(timestamp\)/);
  assert.match(client, /timestamp <= now/);
  assert.match(client, /maxFutureMs = 15 \* 60 \* 1000/);
});

test('pending slot allocator rejects duplicate device approval keys', () => {
  const sql = read('supabase/migrations/20261209101443_rim_e2e_primary_device_link_proof.sql');
  assert.match(sql, /device_link_approval_key_reused/);
  assert.match(sql, /r\.state in \('pending','approved'\)[\s\S]*r\.expires_at > now\(\)/);
});

test('idempotent redemption retry requires server-confirmed redeemed state', () => {
  const client = read('src/security/e2e/supabase-e2e-device-link-client.js');
  const vault = read('src/security/e2e/device-link-approval-vault.js');
  assert.match(client, /const status = await this\.getStatus\(requestAddress\)/);
  assert.match(client, /allowExpiredForRetry = status\.state === 'redeemed'/);
  assert.match(vault, /allowExpiredForRetry = false/);
  assert.match(vault, /input\.allowExpiredForRetry === true/);
});

test('primary-proof runtime requires the complete self-only device directory', () => {
  const runtime = read('src/security/e2e/signal-protocol-runtime.js');
  const relay = read('src/security/e2e/supabase-signal-relay.js');
  const edge = read('supabase/functions/rim-e2e-relay/index.ts');
  assert.match(runtime, /getDeviceDirectory\(userId\)/);
  assert.match(runtime, /complete device directory/);
  assert.match(relay, /getDeviceDirectory\(userId\)/);
  assert.match(edge, /action === "get_device_directory"/);
  assert.match(edge, /select\("device_id,status,registered,enabled,created_at,linked_at,device_link_approval_public_key"\)/);
});
