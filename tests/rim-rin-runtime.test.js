import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('RIN opens as a true full-viewport overlay and receives the existing RIM session', () => {
  const bridge = read('assets/js/rim-rin-bridge.js');
  const html = read('index.html');
  assert.match(bridge, /position:fixed/);
  assert.match(bridge, /'inset:0'/);
  assert.match(bridge, /width:100vw/);
  assert.match(bridge, /height:100dvh/);
  assert.match(bridge, /window\.openToolsPage/);
  assert.match(bridge, /RIN_AUTH_REQUEST/);
  assert.match(bridge, /postMessage\(\{ type: 'RIN_AUTH', access_token: token \}/);
  assert.ok(bridge.indexOf('state.frame = frame') < bridge.indexOf('frame.src = RIN_URL'),
    'iframe reference must exist before its first navigation/auth request');
  assert.match(html, /rim-rin-bridge\\.js\\?v=4\\.1\\.8\\.\\d+-rin-feedback-forward/);
  assert.doesNotMatch(bridge, /height:calc\(100dvh - 170px\)|min-height:560px|65vh/);
});

test('RIN conversation opener is rebound after the application bundle becomes available', () => {
  const bridge = read('assets/js/rim-rin-bridge.js');
  assert.match(bridge, /window\.setInterval\(\(\) =>/);
  assert.match(bridge, /patchOpenConversation\(\);/);
  assert.match(bridge, /window\.openConversation = wrapped/);
  assert.match(bridge, /window\.rimOpenRinChat = \(\) => openRinChat\('tools'\)/);
  assert.match(bridge, /embedded=1&v=0\\.3\\.0-20261209/);
});

test('RIN shared-chat trigger does not fetch message text before unanimous consent', () => {
  const edge = read('supabase/functions/rim-rin/index.ts');
  const bridge = read('assets/js/rim-rin-bridge.js');
  const migration = read('supabase/migrations/20261208182236_rim_rin_trigger_runtime.sql');
  const consentCheck = edge.indexOf('if (!ready) return { ignored: true, reason: "all_members_must_consent" }');
  const messageRead = edge.indexOf('select("id,sender_id,body,created_at")');
  assert.match(edge, /!\[\"direct\", \"group\"\]\.includes\(conversation\.type\)/);
  assert.ok(consentCheck >= 0 && messageRead > consentCheck,
    'Edge Function must check all participants before selecting message body');
  assert.match(edge, /\[\^\\p\{L\}\\p\{N\}_\]/);
  assert.match(migration, /c\.read_enabled is true[\s\S]*c\.write_enabled is true[\s\S]*c\.trigger_enabled is true/);
  assert.match(migration, /return v_member_count = v_consented_count/);
  assert.match(bridge, /write_enabled === true/);
  const contextFunction = migration.slice(migration.indexOf('function public.rim_rin_get_trigger_context'));
  assert.ok(contextFunction.indexOf('rim_rin_trigger_access_allowed') < contextFunction.indexOf('select m.created_at,m.sender_id'),
    'Context RPC must re-check access before reading message content');
  assert.match(migration, /encryption_version is null and m\.encrypted_payload is null/);
});

test('RIN internal RPCs are service-role-only and worker tokens are short-lived', () => {
  const migration = read('supabase/migrations/20261208182236_rim_rin_trigger_runtime.sql');
  for (const name of [
    'rim_rin_issue_worker_token','rim_rin_consume_worker_token',
    'rim_rin_trigger_access_allowed','rim_rin_claim_trigger',
    'rim_rin_get_trigger_context','rim_rin_complete_trigger','rim_rin_fail_trigger'
  ]) {
    assert.match(migration, new RegExp('revoke all on function public\\.' + name));
    assert.match(migration, new RegExp('grant execute on function public\\.' + name + '.*to service_role'));
  }
  assert.match(migration, /p_ttl_seconds\s*<\s*30\s+or\s+p_ttl_seconds\s*>\s*600/);
  assert.match(migration, /t\.remaining_uses\s*>\s*0/);
});
