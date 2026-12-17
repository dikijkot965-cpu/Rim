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
  assert.match(edge, /order\("created_at", \{ ascending: true \}\)\.limit\(500\)/);
});

test("RIN browser history is partitioned by signed-in user and in-flight replies stay with their originating chat", async () => {
  const htmlPath = new URL("../../RIN/public/index.html", import.meta.url);
  const html = await readFile(htmlPath, "utf8");
  assert.match(html, /rin\.chats\.v2:/);
  assert.match(html, /state\.user\?\.id/);
  assert.match(html, /const chatId=state\.activeId/);
  assert.match(html, /if\(state\.activeId===chatId\)state\.messages=chat\.messages/);
});
