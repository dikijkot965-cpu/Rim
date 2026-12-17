import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edgePath = new URL("../supabase/functions/rim-rin/index.ts", import.meta.url);

test("RIN dialogs persist independently and every history operation is owner-scoped", async () => {
  const edge = await readFile(edgePath, "utf8");
  assert.match(edge, /action === "list_chats"/);
  assert.match(edge, /from\("rim_rin_conversations"\)\.select\("id,title,created_at,updated_at"\)/);
  assert.match(edge, /eq\("user_id", actor\.id\)\.order\("updated_at", \{ ascending: false \}\)\.limit\(100\)/);
  assert.match(edge, /action === "create_chat"/);
  assert.match(edge, /insert\(\{ user_id: actor\.id, title \}\)/);
  assert.match(edge, /action === "delete_chat"/);
  assert.match(edge, /delete\(\)\.eq\("id", id\)\.eq\("user_id", actor\.id\)/);
  assert.match(edge, /action === "list_messages"/);
  assert.match(edge, /eq\("conversation_id", id\)\.eq\("user_id", actor\.id\)/);
  assert.match(edge, /body\.before/);
  assert.match(edge, /order\("created_at", \{ ascending: false \}\)\.limit\(101\)/);
  assert.match(edge, /has_more: page\.length > 100/);
  assert.match(edge, /page\.slice\(0, 100\)\.reverse\(\)/);
});
