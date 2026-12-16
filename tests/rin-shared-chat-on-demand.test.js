import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edgePath = new URL("../supabase/functions/rim-rin/index.ts", import.meta.url);
const bridgePath = new URL("../assets/js/rim-rin-bridge.js", import.meta.url);

test("shared RIM conversations are read-only and analyzed only on explicit request", async () => {
  const edge = await readFile(edgePath, "utf8");
  const bridge = await readFile(bridgePath, "utf8");

  assert.match(edge, /source === "shared_analysis"/);
  assert.match(edge, /enable_rin_read_access_for_this_chat_first/);
  assert.match(edge, /analysis_available: ownConsent\?\.read_enabled === true/);
  assert.doesNotMatch(edge, /all_participants_must_grant_read_access/);\n  assert.match(edge, /\.in\("conversation_id", conversationIds\)\.eq\("user_id", userId\)/);
  assert.match(edge, /"enable_rin_read_access_for_this_chat_first"/);
  assert.match(edge, /forbidden\.has\(message\)/);
  assert.match(edge, /read_enabled: true, write_enabled: false, trigger_enabled: false/);
  assert.match(edge, /eq\("user_id", actor\.id\)\.maybeSingle\(\)/);
  assert.match(edge, /automatic_processing: false/);
  assert.match(edge, /reason: "on_demand_only"/);
  assert.match(edge, /is_rin_direct/);
  assert.match(bridge, /c\.id === state\.conversationId/);
  assert.doesNotMatch(bridge, /c\.consent\?\.trigger_enabled/);
});

test("shared analysis never reads protected secret or E2E conversations", async () => {
  const edge = await readFile(edgePath, "utf8");
  assert.match(edge, /conversation\.is_secret === true \|\| conversation\.e2e_mode !== "off"/);
  assert.match(edge, /encryption_version/);
  assert.match(edge, /encrypted_payload/);
});
