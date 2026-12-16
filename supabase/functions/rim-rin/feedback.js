const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function submitRinFeedback({ db, actor, body, now = new Date().toISOString() }) {
  const storageMode = body?.storage_mode;
  if (!["server", "browser"].includes(storageMode)) {
    throw new Error("feedback_storage_mode_required");
  }

  const actorId = typeof actor?.id === "string" ? actor.id : "";
  const messageId = typeof body?.message_id === "string" ? body.message_id : "";
  const conversationId = typeof body?.conversation_id === "string" ? body.conversation_id : "";
  const rating = body?.rating;
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";

  if (!UUID_PATTERN.test(actorId) || !UUID_PATTERN.test(messageId) ||
      (storageMode === "server" && !UUID_PATTERN.test(conversationId)) ||
      !Number.isInteger(rating) || ![1, -1].includes(rating)) {
    throw new Error("invalid_feedback");
  }
  if (rating === -1 && !reason) throw new Error("feedback_reason_required");

  let responseExcerpt = "";
  if (storageMode === "server") {
    const { data: conversation, error: conversationError } = await db
      .from("rim_rin_conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("user_id", actorId)
      .maybeSingle();
    if (conversationError) throw new Error("feedback_lookup_failed");
    if (!conversation) throw new Error("chat_not_found");

    const { data: message, error: messageError } = await db
      .from("rim_rin_messages")
      .select("id,role,content")
      .eq("id", messageId)
      .eq("conversation_id", conversationId)
      .eq("user_id", actorId)
      .maybeSingle();
    if (messageError) throw new Error("feedback_lookup_failed");
    if (!message || message.role !== "assistant") throw new Error("chat_not_found");
    responseExcerpt = typeof message.content === "string" ? message.content.slice(0, 3000) : "";
  } else {
    // Browser-mode messages are intentionally not mirrored to the server.
    // Accept only the excerpt attached to this authenticated user's own rating.
    responseExcerpt = typeof body?.response_excerpt === "string"
      ? body.response_excerpt.slice(0, 3000)
      : "";
  }

  const { error: writeError } = await db.from("rim_rin_feedback").upsert({
    user_id: actorId,
    message_id: messageId,
    conversation_id: storageMode === "server" ? conversationId : null,
    rating,
    reason: reason || null,
    response_excerpt: responseExcerpt,
    updated_at: now
  }, { onConflict: "user_id,message_id" });
  if (writeError) throw new Error("feedback_write_failed");
  return { saved: true };
}
