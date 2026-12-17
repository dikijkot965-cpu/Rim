import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edgePath = new URL("../supabase/functions/rim-rin/index.ts", import.meta.url);
const bridgePath = new URL("../assets/js/rim-rin-bridge.js", import.meta.url);
const migrationPath = new URL("../supabase/migrations/20261217040136_rim_rin_realtime_shared_context.sql", import.meta.url);
const retentionMigrationPath = new URL("../supabase/migrations/20261217041526_rim_rin_shared_context_retention.sql", import.meta.url);
const auditMigrationPath = new URL("../supabase/migrations/20261217041949_rim_rin_background_read_audit_events.sql", import.meta.url);

test("shared RIM conversations are read-only and analyzed only on explicit request", async () => {
  const edge = await readFile(edgePath, "utf8");
  const bridge = await readFile(bridgePath, "utf8");
  const migration = await readFile(migrationPath, "utf8");
  const retentionMigration = await readFile(retentionMigrationPath, "utf8");
  const auditMigration = await readFile(auditMigrationPath, "utf8");

  assert.match(edge, /source === "shared_analysis"/);
  assert.match(edge, /enable_rin_read_access_for_this_chat_first/);
  assert.match(edge, /analysis_available: analysisAvailable/);
  assert.match(edge, /all_participants_must_enable_rin_read_access/);
  assert.match(edge, /\.in\("conversation_id", conversationIds\)\.range\(0, 9999\)/);
  assert.match(edge, /"enable_rin_read_access_for_this_chat_first"/);
  assert.match(edge, /forbidden\.has\(message\)/);
  assert.match(edge, /read_enabled: true, write_enabled: false, trigger_enabled: false/);
  assert.match(edge, /eq\("user_id", actor\.id\)\.maybeSingle\(\)/);
  assert.match(edge, /automatic_processing: false/);
  assert.match(edge, /reason: "on_demand_only"/);
  assert.match(edge, /is_rin_direct/);
  assert.match(bridge, /chat\.background_read_enabled === true/);
  assert.match(bridge, /capture_shared_message/);
  assert.match(edge, /action === "capture_shared_message"/);
  assert.match(edge, /background_read_enabled: backgroundReadAvailable/);
  assert.match(edge, /automatic_analysis: false/);
  assert.match(edge, /retention_days: 30/);
  assert.match(edge, /background_read_limit_reached/);
  assert.match(edge, /length >= 20/);
  assert.match(edge, /purgeError/);
  assert.match(edge, /\.limit\(500\)/);
  assert.match(edge, /rim_rin_shared_context/);
  assert.match(edge, /action === "set_background_read"/);
  assert.match(edge, /other_participant_consent_required/);
  assert.match(edge, /read_consented_count/);
  assert.match(edge, /background_read_consented_count/);
  assert.match(edge, /delete\(\)\.eq\("conversation_id", id\)/);
  assert.match(edge, /background_read_unsupported_conversation/);
  assert.match(edge, /\.gte\("captured_at"/);
  assert.match(migration, /add column if not exists background_read_enabled/i);
  assert.match(migration, /create table if not exists public\.rim_rin_shared_context/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.rim_rin_shared_context from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert, update, delete on table public\.rim_rin_shared_context to service_role/i);
  assert.doesNotMatch(bridge, /body:\s*row\.body/);
  assert.match(edge, /\.order\("created_at", \{ ascending: false \}\)\.limit\(500\)/);
  assert.match(edge, /ОГРАНИЧЕНИЕ ОХВАТА/);
  assert.match(retentionMigration, /cron\.schedule/i);
  assert.match(retentionMigration, /interval '30 days'/i);
  assert.match(auditMigration, /background_read_enabled/);
  assert.match(auditMigration, /background_read_disabled/);
  assert.match(edge, /if \(auditError\) throw auditError/);
  assert.doesNotMatch(bridge, /c\.consent\?\.trigger_enabled/);
});

test("shared analysis never reads protected secret or E2E conversations", async () => {
  const edge = await readFile(edgePath, "utf8");
  assert.match(edge, /conversation\.is_secret === true \|\| conversation\.e2e_mode !== "off"/);
  assert.match(edge, /encryption_version/);
  assert.match(edge, /encrypted_payload/);
});
