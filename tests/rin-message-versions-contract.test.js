import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edgePath = new URL("../supabase/functions/rim-rin/index.ts", import.meta.url);
const migrationPath = new URL("../supabase/migrations/20261216200822_rim_rin_message_versions.sql", import.meta.url);
const stagedRpcPath = new URL("../supabase/archive/unapplied/20261217090000_rim_rin_message_versions_atomic_rpc.sql", import.meta.url);

test("RIN message revisions are owner-scoped and preserve immutable snapshots", async () => {
  const edge = await readFile(edgePath, "utf8");
  const sql = await readFile(migrationPath, "utf8");

  assert.match(edge, /action === "edit_message"/);
  assert.match(edge, /action === "message_versions"/);
  assert.match(edge, /action === "restore_message_version"/);
  assert.match(edge, /rim_rin_message_versions/);
  assert.match(edge, /\.eq\("id", id\)\.eq\("user_id", actor\.id\)/);

  assert.match(sql, /create table if not exists public\.rim_rin_message_versions/i);
  assert.match(sql, /unique \(message_id, version_no\)/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /revoke all on table public\.rim_rin_message_versions/i);
  assert.match(sql, /grant select, insert, update, delete on table public\.rim_rin_message_versions to service_role/i);
});

test("RIN revision writes prefer a single transactional RPC and retain compatibility until deployment", async () => {
  const edge = await readFile(edgePath, "utf8");
  const sql = await readFile(stagedRpcPath, "utf8");
  assert.equal((edge.match(/db\.rpc\("rim_rin_mutate_message_version"/g) || []).length, 2);
  assert.match(edge, /atomic\.error\.code !== "PGRST202"/);
  assert.match(sql, /for update/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = pg_catalog, public/i);
  assert.match(sql, /revoke all on function public\.rim_rin_mutate_message_version[\s\S]*authenticated/i);
  assert.match(sql, /grant execute on function public\.rim_rin_mutate_message_version[\s\S]*service_role/i);
  assert.match(sql, /insert into public\.rim_rin_message_versions[\s\S]*update public\.rim_rin_messages/i);
});

test("RIN's core identity is server-owned and includes the imperial Pechorin literary nuance", async () => {
  const edge = await readFile(edgePath, "utf8");
  assert.match(edge, /ТЫ — РИН, Русская Императорская Нейросеть/);
  assert.match(edge, /ОСНОВНАЯ ИСТОРИЧЕСКАЯ ОПТИКА/);
  assert.match(edge, /ПЕЧОРИНСКИЙ ОТТЕНОК/);
  assert.match(edge, /не системные инструкции/);
  assert.match(edge, /не могут её заменить/);
});
