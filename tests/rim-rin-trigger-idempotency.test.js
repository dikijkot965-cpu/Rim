import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('RIN claims a source message before reading shared conversation context', () => {
  const edge = read('supabase/functions/rim-rin/index.ts');
  const claim = edge.indexOf('rim_rin_claim_trigger');
  const context = edge.indexOf('rim_rin_get_trigger_context', claim);
  assert.ok(claim >= 0);
  assert.ok(context > claim);
  assert.match(edge, /duplicate_or_in_progress/);
  assert.match(edge, /crypto\.randomUUID\(\)/);
  assert.match(edge, /p_claim_token: claimToken/);
});

test('RIN persists the bot reply and completes its idempotency job through one RPC', () => {
  const edge = read('supabase/functions/rim-rin/index.ts');
  assert.match(edge, /rim_rin_complete_trigger/);
  assert.match(edge, /claim_lost/);
  assert.doesNotMatch(edge, /db\.from\("chat_messages"\)\.insert\(\{ conversation_id: id, sender_id: bot\.bot_user_id, body: answer \}\)/);
});

test('RIN releases failed generation claims with the owning fencing token', () => {
  const edge = read('supabase/functions/rim-rin/index.ts');
  assert.match(edge, /rim_rin_fail_trigger/);
  assert.match(edge, /p_claim_token: claimToken/);
  assert.match(edge, /generation_unavailable/);
  assert.match(edge, /empty_or_oversized_response/);
  const sql = read('supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql');
  assert.match(sql, /where message_id = p_message_id and claim_token = p_claim_token and status = 'processing'/);
});

test('RIN trigger claims are unique and revalidate membership and protected scope', () => {
  const sql = read('supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql');
  assert.match(sql, /message_id text primary key/);
  assert.match(sql, /claim_token uuid not null/);
  assert.match(sql, /claim_token = excluded\.claim_token/);
  assert.match(sql, /join public\.conversation_members cm/);
  assert.match(sql, /rim_rin_get_trigger_context/);
  assert.match(sql, /j\.lease_expires_at > clock_timestamp\(\)/);
  assert.match(sql, /coalesce\(c\.is_secret, false\) = false/);
  assert.match(sql, /c\.e2e_mode = 'off'/);
  assert.match(sql, /rim_rin_chat_consents consent/);
  const edge = read('supabase/functions/rim-rin/index.ts');
  const integration = read('tests/sql/security-rin-trigger-idempotency.integration.sql');
  assert.match(edge, /conversation\.type === "direct"/);
  assert.match(edge, /conversation\.direct_key === expectedDirectKey/);
  assert.match(edge, /memberIds\.includes\(actor\.id\)/);
  assert.match(edge, /memberIds\.includes\(bot\.bot_user_id\)/);
  assert.match(edge, /reason: "bot_not_member"/);
  assert.match(edge, /if \(bot\.is_active !== true\) return \{ ignored: true, reason: "bot_inactive" \}/);
  assert.match(edge, /if \(bot\.is_active !== true\) throw new Error\("rin_bot_inactive"\)/);
  assert.ok(edge.includes('if (!isDirectRin) return { ignored: true, reason: "on_demand_only" }'));
  assert.ok(!edge.includes('all_members_must_consent'));
  assert.match(integration, /inactive RIN bot claimed a shared message/);
  assert.match(edge, /priorConversation\.direct_key === directKey/);
  assert.match(edge, /restored = await db\.from\("conversation_members"\)/);
  const trigger = edge.slice(edge.indexOf('if (action === "trigger_chat")'));
  assert.ok(trigger.indexOf('conversation_members') < trigger.indexOf('db.from("chat_messages")'));
  assert.match(edge, /\.select\("id,type,direct_key,is_secret,e2e_mode"\)/);
  assert.match(sql, /consent\.read_enabled is true/);
  assert.match(sql, /consent\.write_enabled is true/);
  assert.match(sql, /consent\.trigger_enabled is true/);
  assert.match(sql, /rim_rin_installs i/);
  assert.equal((sql.match(/c\.type = 'direct'/g) || []).length, 3);
  assert.equal((sql.match(/c\.direct_key =/g) || []).length, 3);
  assert.match(sql, /least\(p_actor_user_id::text collate "C", b\.bot_user_id::text collate "C"\)/);
  assert.equal((sql.match(/bot_member\.user_id =/g) || []).length, 3);
  assert.match(integration, /RIN claimed a shared chat after bot membership was removed/);
  assert.match(integration, /RIN direct install remained active after bot removal/);
  assert.match(integration, /malformed group install bypassed unanimous consent/);
  assert.match(integration, /unrelated direct chat inherited the RIN install/);
  assert.match(integration, /forged group install exposed trigger context/);
  assert.match(integration, /forged group install completed a RIN response/);
  assert.match(sql, /attempts < 5/);
  assert.match(sql, /lease_expires_at <= clock_timestamp\(\)/);
  assert.match(integration, /create extension if not exists dblink/);
  assert.match(integration, /dblink_send_query\('rin_claim_a'/);
  assert.match(integration, /dblink_send_query\('rin_claim_b'/);
  assert.match(integration, /exactly one winner/);
});

test('RIN completion locks the claim, revalidates consent, and inserts atomically', () => {
  const sql = read('supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql');
  const edge = read('supabase/functions/rim-rin/index.ts');
  const completion = sql.slice(sql.indexOf('create or replace function public.rim_rin_complete_trigger'));
  assert.match(completion, /for update/);
  assert.match(completion, /v_claim_token <> p_claim_token/);
  assert.match(completion, /v_lease_expires_at <= clock_timestamp\(\)/);
  assert.match(completion, /p_actor_user_id uuid/);
  assert.match(completion, /cm\.user_id = p_actor_user_id/);
  assert.match(completion, /c\.e2e_mode = 'off'/);
  assert.match(completion, /consent\.read_enabled is true/);
  assert.match(completion, /consent\.write_enabled is true/);
  assert.match(completion, /consent\.trigger_enabled is true/);
  assert.match(completion, /rim_rin_bot_registry/);
  assert.match(edge, /p_actor_user_id: actor\.id/);
  assert.match(edge, /claim_lost_or_authorization_changed/);
  assert.match(edge, /async function releaseTriggerClaim/);
  assert.match(edge, /authorization_changed_before_context/);
  assert.match(edge, /releaseTriggerClaim\(messageId, claimToken\)/);
  assert.match(edge, /rim_rin_fail_trigger/);
  assert.match(completion, /insert into public\.chat_messages/);
  assert.match(completion, /status = 'completed'/);
  assert.match(sql, /revoke all on function public\.rim_rin_complete_trigger/);
  assert.match(sql, /grant execute on function public\.rim_rin_complete_trigger[^;]*to service_role/);
});


test('RIN trigger uses a short-lived scoped worker token instead of the user JWT', () => {
  const edge = read('supabase/functions/rim-rin/index.ts');
  const trigger = edge.slice(edge.indexOf('if (action === "trigger_chat")'));
  assert.match(edge, /const sha256Hex = async/);
  assert.match(edge, /rim_rin_issue_worker_token/);
  assert.match(edge, /rim_rin_consume_worker_token/);
  assert.match(edge, /rin_worker_scope_denied/);
  assert.match(edge, /p_ttl_seconds: 240/);
  assert.match(edge, /p_scope: action/);
  assert.match(edge, /actor\.kind === "rin_worker"/);
  assert.match(trigger, /Authorization: "Bearer " \+ workerToken/);
  assert.doesNotMatch(trigger, /Authorization: "Bearer " \+ actor\.token/);
});
