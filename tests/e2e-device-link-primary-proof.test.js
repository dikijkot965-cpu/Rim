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
  const sql = read('supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql');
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
  const sql = read('supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql');
  assert.match(sql, /p_device_link_approval_public_key/);
  assert.match(sql, /device_link_approval_public_key,state,created_at,expires_at/);
  assert.match(sql, /v_link\.device_link_approval_public_key/);
  assert.match(sql, /registered,device_link_approval_public_key/);
  assert.match(sql, /false,v_link\.device_link_approval_public_key/);
  assert.match(sql, /primary_device_approval_key_required/);
});

test('secondary device redemption is idempotent but never reactivates revoked slots', () => {
  const sql = read('supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql');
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
  assert.match(vault, /indexedDbPut/);
});

test('runtime primary-proof enforcement is feature-gated and fails closed on key mismatch', () => {
  const runtime = read('src/security/e2e/signal-protocol-runtime.js');
  const app = read('src/app.js');
  assert.match(runtime, /requirePrimaryDeviceLinkProof/);
  assert.match(runtime, /This local store does not own the primary E2E device key|Это локальное хранилище не владеет ключом основного E2E-устройства/);
  assert.match(app, /e2eDeviceLinkPrimaryProofEnabled === true/);
  assert.match(app, /getDeviceLinkClient: \(\) => container\.get\('e2eDeviceLinkClient'\)/);
});
