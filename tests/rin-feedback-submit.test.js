import test from "node:test";
import assert from "node:assert/strict";
import { submitRinFeedback } from "../supabase/functions/rim-rin/feedback.js";

const actor = { id: "11111111-1111-4111-8111-111111111111" };
const conversationId = "22222222-2222-4222-8222-222222222222";
const messageId = "33333333-3333-4333-8333-333333333333";

function makeDb({ conversation = { id: conversationId }, message = { id: messageId, role: "assistant", content: "server-authored answer" }, conversationError = null, messageError = null, writeError = null } = {}) {
  const calls = [];
  const db = {
    from(table) {
      const query = { table, filters: [], columns: null };
      query.select = columns => { query.columns = columns; return query; };
      query.eq = (key, value) => { query.filters.push([key, value]); return query; };
      query.maybeSingle = async () => {
        calls.push({ type: "select", table, columns: query.columns, filters: [...query.filters] });
        if (table === "rim_rin_conversations") return { data: conversation, error: conversationError };
        if (table === "rim_rin_messages") return { data: message, error: messageError };
        throw new Error("unexpected maybeSingle table: " + table);
      };
      query.upsert = async (record, options) => {
        calls.push({ type: "upsert", table, record, options });
        return { error: writeError };
      };
      return query;
    }
  };
  return { db, calls };
}

test("server feedback requires an owned conversation and an assistant message", async () => {
  const { db, calls } = makeDb();
  const result = await submitRinFeedback({
    db, actor,
    body: {
      storage_mode: "server",
      conversation_id: conversationId,
      message_id: messageId,
      rating: 1,
      response_excerpt: "spoofed client excerpt"
    },
    now: "2026-12-09T12:00:00.000Z"
  });
  assert.deepEqual(result, { saved: true });
  const conversationQuery = calls.find(call => call.table === "rim_rin_conversations");
  const messageQuery = calls.find(call => call.table === "rim_rin_messages");
  const write = calls.find(call => call.type === "upsert");
  assert.ok(conversationQuery.filters.some(([key, value]) => key === "user_id" && value === actor.id));
  assert.ok(messageQuery.filters.some(([key, value]) => key === "conversation_id" && value === conversationId));
  assert.ok(messageQuery.filters.some(([key, value]) => key === "user_id" && value === actor.id));
  assert.equal(write.record.response_excerpt, "server-authored answer");
  assert.notEqual(write.record.response_excerpt, "spoofed client excerpt");
  assert.equal(write.record.updated_at, "2026-12-09T12:00:00.000Z");
});

test("browser-storage feedback is saved without requiring a server conversation", async () => {
  const { db, calls } = makeDb();
  const result = await submitRinFeedback({
    db, actor,
    body: {
      storage_mode: "browser",
      conversation_id: "local-chat-id",
      message_id: messageId,
      rating: 1,
      response_excerpt: "browser-only assistant answer"
    },
    now: "2026-12-09T12:00:00.000Z"
  });
  assert.deepEqual(result, { saved: true });
  const write = calls.find(call => call.type === "upsert");
  assert.equal(write.record.conversation_id, null);
  assert.equal(write.record.message_id, messageId);
  assert.equal(write.record.response_excerpt, "browser-only assistant answer");
});

test("feedback cannot be attached to a conversation owned by another user", async () => {
  const { db, calls } = makeDb({ conversation: null });
  await assert.rejects(
    submitRinFeedback({ db, actor, body: { storage_mode: "server", conversation_id: conversationId, message_id: messageId, rating: 1 } }),
    /chat_not_found/
  );
  assert.equal(calls.some(call => call.table === "rim_rin_messages"), false);
  assert.equal(calls.some(call => call.type === "upsert"), false);
});

test("feedback cannot target a user message or another user's message", async () => {
  const { db, calls } = makeDb({ message: { id: messageId, role: "user", content: "user input" } });
  await assert.rejects(
    submitRinFeedback({ db, actor, body: { storage_mode: "server", conversation_id: conversationId, message_id: messageId, rating: 1 } }),
    /chat_not_found/
  );
  assert.equal(calls.some(call => call.type === "upsert"), false);
});

test("feedback validates rating and requires a reason for negative ratings", async () => {
  const { db } = makeDb();
  await assert.rejects(
    submitRinFeedback({ db, actor, body: { storage_mode: "server", conversation_id: conversationId, message_id: messageId, rating: "1" } }),
    /invalid_feedback/
  );
  await assert.rejects(
    submitRinFeedback({ db, actor, body: { storage_mode: "server", conversation_id: conversationId, message_id: messageId, rating: -1, reason: "   " } }),
    /feedback_reason_required/
  );
});

test("feedback reason and server-derived excerpt respect database bounds", async () => {
  const { db, calls } = makeDb({ message: { id: messageId, role: "assistant", content: "x".repeat(4000) } });
  await submitRinFeedback({
    db, actor,
    body: { storage_mode: "server", conversation_id: conversationId, message_id: messageId, rating: -1, reason: "r".repeat(700) }
  });
  const write = calls.find(call => call.type === "upsert");
  assert.equal(write.record.reason.length, 500);
  assert.equal(write.record.response_excerpt.length, 3000);
});
