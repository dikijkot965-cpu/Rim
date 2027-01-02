function messageCommandsErrorMessage(error) {
  return String(error?.message || error || "");
}
import { MessageCommandService } from "../application/message-command-service.js";
import { MessageSendQueueService } from "../application/message-send-queue-service.js";
import { MessageOutboxService, isNetworkLikeError } from "../application/message-outbox-service.js";
import { E2EMessageOutboxService } from "../application/e2e-message-outbox-service.js";
import { toRimE2ETimelineMessage } from "../security/e2e/e2e-timeline-adapter.js";
import { createClientMessageId } from "../domain/message.js";
function isQueueableSendError(error) {
  const message = String(messageCommandsErrorMessage(error) || error || "").toLowerCase();
  return isNetworkLikeError(error) || /relay.*(not ready|disconnected|unavailable|offline)|transport.*(not ready|disconnected|unavailable)|realtime.*(not ready|disconnected)|websocket.*(closed|disconnect)/.test(message);
}
import { ReplyTargetController } from "../application/reply-target-controller.js";
import { ForwardMessageService } from "../application/forward-message-service.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function reportMessageCommand(result, { notify, logger } = {}) {
  if (!result) return result;
  if (!result.ok) {
    const message = result.error?.message || result.error || "\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0441 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435\u043C \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0430.";
    notify?.(String(message));
    logger?.warn?.("message.command.failed", { message: String(message) });
  }
  return result;
}
function bindMessageCommandsSurface({
  messageRepository,
  e2eScopeRepository = null,
  e2eRuntime = null,
  e2eEncryptedMediaStorageEnabled = false,
  storage,
  getUser,
  getConversation,
  getConversations,
  getReplyTarget,
  getMessages,
  setMessages,
  getTopicId = () => null,
  noteOutgoing = async () => {
  },
  client,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  renderMessages = null,
  loadMessages = null,
  resizeComposer = null,
  cancelReply = null,
  setReplyTarget = () => {
  },
  replyTargets: sharedReplyTargets = null
} = {}) {
  const win = windowRef;
  const doc = documentRef;
  const renderTimeline = async () => typeof renderMessages === "function" ? renderMessages() : win.renderMessages?.();
  const reloadTimeline = async () => typeof loadMessages === "function" ? loadMessages() : win.loadMessages?.();
  const resizeMessageComposer = (input) => typeof resizeComposer === "function" ? resizeComposer(input) : win.resizeComposer?.(input);
  const clearReplyTarget = () => typeof cancelReply === "function" ? cancelReply() : win.cancelReply?.();
  const globalCleanups = [];
  function bindGlobal(key, handler) {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  }
  const messageSendQueue = new MessageSendQueueService();
  const lastClientCreatedAtByConversation = /* @__PURE__ */ new Map();
  const pendingImageClientIds = /* @__PURE__ */ new WeakMap();
  const nextClientCreatedAt = (conversationId) => {
    const now = Date.now();
    const key = String(conversationId);
    const next = Math.max(now, Number(lastClientCreatedAtByConversation.get(key) || 0) + 1);
    lastClientCreatedAtByConversation.set(key, next);
    return next;
  };
  lifecycle?.add?.(() => {
    messageSendQueue.dispose();
    lastClientCreatedAtByConversation.clear();
  });
  const canSendCache = /* @__PURE__ */ new Map();
  const messageCommands = new MessageCommandService({
    repository: messageRepository,
    storage,
    getUser,
    getConversation,
    getReplyTarget,
    getTopicId,
    getMessages,
    e2eScopeRepository,
    e2eRuntime,
    e2eEncryptedMediaStorageEnabled,
    setMessages,
    applyLocal: async (message, conversationId) => {
      if (!message?.id) {
        await reloadTimeline();
        return;
      }
      const activeId = getConversation?.()?.id;
      if (String(activeId) !== String(conversationId)) return;
      const current = getMessages?.() || [];
      const updated = message._rimOptimisticId ? current.filter((row) => String(row.id) !== String(message.id)) : [...current];
      const optimisticIndex = message._rimOptimisticId ? updated.findIndex((row) => row?._rimPending === true && String(row.id) === String(message._rimOptimisticId)) : -1;
      const existingIndex = updated.findIndex((row) => String(row.id) === String(message.id));
      const targetIndex = optimisticIndex >= 0 ? optimisticIndex : existingIndex;
      if (targetIndex >= 0) {
        const reconciled2 = { ...updated[targetIndex], ...message };
        delete reconciled2._rimPending;
        delete reconciled2._rimOptimisticId;
        updated[targetIndex] = reconciled2;
        setMessages?.(updated);
        await renderTimeline();
        const box2 = doc.getElementById("messages");
        if (box2) box2.scrollTop = box2.scrollHeight;
        return;
      }
      const reconciled = { ...message };
      delete reconciled._rimOptimisticId;
      setMessages?.([...updated, reconciled]);
      const box = doc.getElementById("messages");
      const stickBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 120 : true;
      await renderTimeline();
      const stick = () => {
        const box2 = doc.getElementById("messages");
        if (box2 && stickBottom) box2.scrollTop = box2.scrollHeight;
      };
      stick();
      requestAnimationFrame(() => {
        stick();
        requestAnimationFrame(stick);
      });
    },
    onSent: async (message, conversationId) => {
      try {
        await noteOutgoing(message, conversationId);
      } catch {
      }
    },
    notifyPush: (message) => {
      if (!message?.id || !client?.functions?.invoke) return;
      const isE2E = message._rimE2E === true;
      const body = isE2E ? { action: "send_e2e_message", conversation_id: message.conversation_id, message_id: message.id } : { action: "send_message", message_id: message.id };
      void client.functions.invoke("rim-push", { body }).then((response) => {
        const { error, data } = response;
        if (error || data?.error) logger?.warn?.("push.message.delivery.failed", { message: String(messageCommandsErrorMessage(error) || data?.error || "unknown") });
      }).catch((error) => logger?.warn?.("push.message.delivery.failed", { message: String(messageCommandsErrorMessage(error) || error) }));
    },
    canSend: async ({ user, conversation }) => {
      if (conversation.type === "group") return true;
      if (conversation.type !== "direct") return new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u0434\u043B\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0438\u0437 \u043E\u0447\u0435\u0440\u0435\u0434\u0438.");
      if (!client?.from) return true;
      const cacheKey = String(conversation.id);
      const cached = canSendCache.get(cacheKey);
      if (cached && Date.now() - cached.at < 3e4) return cached.ok;
      const { data: members, error: membersError } = await client.from("conversation_members").select("user_id").eq("conversation_id", conversation.id);
      if (membersError) return membersError;
      const peerId = (members || []).map((row) => row.user_id).find((id) => String(id) !== String(user.id));
      if (!peerId) return new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430.");
      const [ownRes, revRes] = await Promise.all([
        client.from("user_blocks").select("blocked_id").eq("blocker_id", user.id).eq("blocked_id", peerId).maybeSingle(),
        client.from("user_blocks").select("blocker_id").eq("blocker_id", peerId).eq("blocked_id", user.id).maybeSingle()
      ]);
      if (ownRes.error) return ownRes.error;
      if (ownRes.data) {
        const err = new Error("\u0412\u044B \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043B\u0438 \u044D\u0442\u043E\u0433\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F. \u0420\u0430\u0437\u0431\u043B\u043E\u043A\u0438\u0440\u0443\u0439\u0442\u0435 \u0435\u0433\u043E, \u0447\u0442\u043E\u0431\u044B \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
        canSendCache.set(cacheKey, { ok: err, at: Date.now() });
        return err;
      }
      if (revRes.error) return revRes.error;
      if (revRes.data) {
        const err = new Error("\u042D\u0442\u043E\u0442 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u043B \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0441 \u0432\u0430\u043C\u0438.");
        canSendCache.set(cacheKey, { ok: err, at: Date.now() });
        return err;
      }
      canSendCache.set(cacheKey, { ok: true, at: Date.now() });
      return true;
    },
    notify,
    reload: async () => {
      await reloadTimeline();
    },
    refreshReactions: async () => {
      const decorations = container?.get?.("messageDecorations");
      if (typeof decorations?.decorate === "function") await decorations.decorate();
    },
    clearReply: () => clearReplyTarget()
  });
  container?.value?.("messageCommands", messageCommands);
  const report = (result) => reportMessageCommand(result, { notify, logger });
  const listForwardConversations = () => {
    const rows = getConversations?.();
    return Array.isArray(rows) ? rows : [];
  };
  const sendTextToConversation = async (body, target) => report(await messageCommands.sendTextToConversation(body, target));
  bindGlobal("rimGetConversations", listForwardConversations);
  bindGlobal("rimSendTextToConversation", sendTextToConversation);
  const outbox = new MessageOutboxService({
    sendText: async (body, options = {}) => messageCommands.sendText(body, options),
    notify,
    logger,
    windowRef: win,
    getUserId: () => getUser?.()?.id || null
  });
  outbox.bindOnlineListener();
  outbox.bindAuthListener(client?.auth);
  container?.value?.("messageOutbox", outbox);
  bindGlobal("__rimMessageOutbox", outbox);
  bindGlobal("__RIM_MESSAGE_OUTBOX_OWNED", true);
  const e2eOutbox = new E2EMessageOutboxService({
    store: e2eRuntime?.messageStore,
    sendText: (body, options) => messageCommands.sendText(body, options),
    getUser,
    windowRef: win,
    logger
  });
  e2eOutbox.bindOnlineListener();
  e2eOutbox.bindAuthListener(client?.auth);
  e2eOutbox.bindRelayListener(e2eRuntime);
  container?.value?.("e2eMessageOutbox", e2eOutbox);
  bindGlobal("__rimE2EMessageOutbox", e2eOutbox);
  const onE2EOutboxRetry = (event) => {
    const button = event.target?.closest?.("[data-rim-e2e-outbox-retry]");
    if (!button) return;
    event.preventDefault?.();
    const messageId = button.getAttribute("data-rim-e2e-outbox-retry");
    void e2eOutbox.retry(messageId).then((result) => {
      if (!result?.ok) notify?.(result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0443 E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
      else if (result.value?.sent) notify?.("E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E.");
    });
  };
  doc.addEventListener?.("click", onE2EOutboxRetry);
  lifecycle?.add?.(() => doc.removeEventListener?.("click", onE2EOutboxRetry));
  bindGlobal("rimFlushOutbox", async () => {
    const [plain, encrypted] = await Promise.all([outbox.flush(), e2eOutbox.flush()]);
    return { plain, encrypted };
  });
  lifecycle?.add?.(() => {
    outbox.dispose();
    e2eOutbox.dispose();
  });
  bindGlobal("sendMessage", async () => {
    const input = doc.getElementById("messageInput");
    const submittedText = (input?.value || "").trim();
    if (!submittedText) return null;
    const activeConversation = getConversation?.();
    const conversationId = String(activeConversation?.id || "");
    const activeUser = getUser?.();
    if (!conversationId || !activeUser?.id) return reportMessageCommand({
      ok: false,
      error: new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438 \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443.")
    }, { notify, logger });
    const conversation = { ...activeConversation, id: conversationId };
    const user = { ...activeUser, id: String(activeUser.id) };
    const sendQueueKey = `${user.id}:${conversationId}`;
    const reply = getReplyTarget?.();
    const replyToMessageId = reply?.id ? String(reply.id) : null;
    const topicId = getTopicId?.() || null;
    const clientCreatedAt = nextClientCreatedAt(sendQueueKey);
    let clientMessageId;
    try {
      clientMessageId = createClientMessageId(win.crypto || globalThis.crypto);
    } catch (error) {
      notify?.(messageCommandsErrorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.");
      return null;
    }
    const optimisticId = "rim-pending-" + clientMessageId;
    const optimistic = {
      id: optimisticId,
      conversation_id: conversationId,
      sender_id: user.id,
      body: submittedText,
      created_at: new Date(clientCreatedAt).toISOString(),
      _rimPending: true
    };
    setMessages?.([...getMessages?.() || [], optimistic]);
    void renderTimeline();
    if (input) {
      input.value = "";
      input.style.height = "40px";
      resizeMessageComposer(input);
      try {
        input.focus({ preventScroll: true });
      } catch {
        try {
          input.focus();
        } catch {
        }
      }
    }
    doc.getElementById("stickerPanel")?.classList.add("hidden");
    const isCurrentConversation = () => String(getConversation?.()?.id || "") === conversationId;
    const isCurrentUser = () => String(getUser?.()?.id || "") === user.id;
    const runSend = async () => {
      let result = typeof messageCommands.sendTextToConversation === "function" ? await messageCommands.sendTextToConversation(submittedText, conversation, {
        expectedUserId: user.id,
        clientMessageId,
        replyToMessageId,
        topicId,
        optimisticId
      }) : await messageCommands.sendText(submittedText, { clientMessageId, optimisticId });
      if (!result?.ok) {
        if (isCurrentConversation()) {
          setMessages?.((getMessages?.() || []).filter((row) => String(row.id) !== String(optimisticId)));
          try {
            await renderTimeline();
          } catch {
          }
        }
        const err = result?.error;
        if (isQueueableSendError(err) || win.navigator?.onLine === false) {
          const e2eQueuePolicy = await messageCommands.canQueueE2EOutbox(conversation, user);
          if (e2eQueuePolicy.ok) {
            const queued = await e2eOutbox.enqueueText({
              conversationId,
              body: submittedText,
              scopeType: e2eQueuePolicy.value.scopeType,
              scopeEpoch: e2eQueuePolicy.value.scopeEpoch,
              replyToMessageId,
              clientMessageId,
              clientCreatedAt
            });
            if (queued.ok) {
              const local = toRimE2ETimelineMessage(queued.value, user.id);
              if (local) await messageCommands.applyLocal?.(local, conversationId);
              messageCommands.clearReplyIfUnchanged?.(conversationId, replyToMessageId);
              notify?.("\u041D\u0435\u0442 \u0441\u0435\u0442\u0438. \u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043E \u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E; \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u0441\u044F \u043F\u043E\u0441\u043B\u0435 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0441\u0432\u044F\u0437\u0438.");
              return queued;
            }
            result = queued;
          } else {
            const queuePolicy = await messageCommands.canQueuePlaintextOutbox(conversation, user);
            if (queuePolicy.ok) {
              const queued = outbox.enqueueText({
                userId: user.id,
                conversationId,
                conversationType: conversation.type || "",
                conversationIsPrivate: conversation.is_private ?? null,
                body: submittedText,
                replyToMessageId,
                topicId,
                clientMessageId,
                clientCreatedAt
              });
              if (queued.ok) {
                messageCommands.clearReplyIfUnchanged?.(conversationId, replyToMessageId);
                notify?.("\u041D\u0435\u0442 \u0441\u0435\u0442\u0438. \u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0438 \u0443\u0439\u0434\u0451\u0442 \u043F\u0440\u0438 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0438 \u0441\u0432\u044F\u0437\u0438.");
                if (isCurrentConversation()) {
                  try {
                    await renderTimeline();
                  } catch {
                  }
                }
                return queued;
              }
              result = queued;
            } else {
              result = queuePolicy;
            }
          }
        }
        if (input && isCurrentConversation() && isCurrentUser() && !input.value) {
          input.value = submittedText;
          resizeMessageComposer(input);
        }
      }
      return reportMessageCommand(result, { notify, logger });
    };
    return messageSendQueue.enqueue(sendQueueKey, runSend).catch(
      (error) => reportMessageCommand({ ok: false, error }, { notify, logger })
    );
  });
  bindGlobal("sendSticker", async (sticker, options = {}) => {
    const activeUser = getUser?.();
    const activeConversation = getConversation?.();
    if (!activeUser?.id || !activeConversation?.id) {
      return reportMessageCommand({ ok: false, error: new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438 \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443.") }, { notify, logger });
    }
    const userId = String(activeUser.id);
    const conversationId = String(activeConversation.id);
    let clientMessageId;
    try {
      clientMessageId = options.clientMessageId || createClientMessageId(win.crypto || globalThis.crypto);
    } catch (error) {
      return reportMessageCommand({ ok: false, error }, { notify, logger });
    }
    const replyToMessageId = options.replyToMessageId !== void 0 ? options.replyToMessageId : getReplyTarget?.()?.id ? String(getReplyTarget().id) : null;
    const topicId = options.topicId !== void 0 ? options.topicId : getTopicId?.() || null;
    let result;
    try {
      result = await messageSendQueue.enqueue(
        `${userId}:${conversationId}`,
        () => messageCommands.sendSticker(sticker, {
          ...options,
          clientMessageId,
          expectedUserId: userId,
          conversationId,
          replyToMessageId,
          topicId
        })
      );
    } catch (error) {
      result = { ok: false, error };
    }
    result = report(result);
    if (result?.ok && String(getConversation?.()?.id) === conversationId) {
      doc.getElementById("stickerPanel")?.classList.add("hidden");
    }
    return result;
  });
  bindGlobal("sendImage", async (file, options = {}) => {
    if (!file) return null;
    const activeUser = getUser?.();
    const activeConversation = getConversation?.();
    if (!activeUser?.id || !activeConversation?.id) {
      return reportMessageCommand({ ok: false, error: new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438 \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443.") }, { notify, logger });
    }
    const userId = String(activeUser.id);
    const conversationId = String(activeConversation.id);
    let clientMessageId;
    try {
      clientMessageId = options.clientMessageId || pendingImageClientIds.get(file) || createClientMessageId(win.crypto || globalThis.crypto);
      pendingImageClientIds.set(file, clientMessageId);
    } catch (error) {
      return reportMessageCommand({ ok: false, error }, { notify, logger });
    }
    const replyToMessageId = options.replyToMessageId !== void 0 ? options.replyToMessageId : getReplyTarget?.()?.id ? String(getReplyTarget().id) : null;
    const topicId = options.topicId !== void 0 ? options.topicId : getTopicId?.() || null;
    let result;
    try {
      result = await messageSendQueue.enqueue(
        `${userId}:${conversationId}`,
        () => messageCommands.sendImage(file, {
          ...options,
          clientMessageId,
          expectedUserId: userId,
          conversationId,
          replyToMessageId,
          topicId
        })
      );
    } catch (error) {
      result = { ok: false, error };
    }
    result = report(result);
    if (result?.ok) {
      pendingImageClientIds.delete(file);
      const input = doc.getElementById("imageInput");
      if (input) input.value = "";
    }
    return result;
  });
  bindGlobal("editMessage", async (id) => {
    const message = (getMessages?.() || []).find((row) => String(row.id) === String(id));
    if (!message) return notify?.("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.");
    const next = win.prompt?.("\u0418\u0437\u043C\u0435\u043D\u0438 \u0442\u0435\u043A\u0441\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F:", message.body || "");
    if (next === null || next === void 0) return;
    return report(await messageCommands.edit(id, next));
  });
  bindGlobal("deleteMessage", async (id) => {
    if (!win.confirm?.("\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u044D\u0442\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435?")) return;
    return report(await messageCommands.remove(id));
  });
  bindGlobal("reactToMessage", async (id, emoji) => {
    const result = report(await messageCommands.react(id, emoji));
    if (result?.ok) notify?.(result.value?.active === false ? "\u0420\u0435\u0430\u043A\u0446\u0438\u044F \u0441\u043D\u044F\u0442\u0430." : "\u0420\u0435\u0430\u043A\u0446\u0438\u044F \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0430.");
    return result;
  });
  const replyTargets = sharedReplyTargets || new ReplyTargetController({
    getMessages,
    setReplyTarget,
    logger
  });
  if (!sharedReplyTargets) {
    container?.value?.("replyTargets", replyTargets);
    lifecycle?.add?.(() => replyTargets.dispose?.());
  }
  bindGlobal("setReply", (id) => replyTargets.setReply(id));
  bindGlobal("cancelReply", () => replyTargets.cancel());
  const resolveMessageById = (id) => {
    const rows = getMessages?.() || [];
    return rows.find((row) => String(row.id) === String(id)) || null;
  };
  bindGlobal("rimOpenMessageActions", (id) => {
    const rows = getMessages?.() || [];
    const m = rows.find((row) => String(row.id) === String(id));
    if (!m) return notify?.("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0443\u0436\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.");
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => entities[c] || c);
    const body = esc(m.body || "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435").slice(0, 800);
    const sid = esc(id);
    win.showModal?.(`<h2 class="modal-title">\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0441 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435\u043C</h2>
      <div class="rim-update-card" style="white-space:pre-wrap;overflow-wrap:anywhere;margin-bottom:10px">${body}</div>
      <div class="rim-page-grid">
        <button class="action-btn" type="button" data-rim-message-action="copy" data-message-id="${sid}">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C</button>
        <button class="action-btn" type="button" data-rim-message-action="favorite" data-message-id="${sid}">\u0412 \u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435</button>
        <button class="action-btn" type="button" data-rim-message-action="forward" data-message-id="${sid}">\u041F\u0435\u0440\u0435\u0441\u043B\u0430\u0442\u044C</button>
        <button class="action-btn" type="button" data-rim-message-action="reply" data-message-id="${sid}">\u041E\u0442\u0432\u0435\u0442\u0438\u0442\u044C</button>
        <button class="action-btn" type="button" data-rim-message-action="react" data-message-id="${sid}" data-emoji="\u{1F44D}">\u{1F44D}</button>
        <button class="action-btn" type="button" data-rim-message-action="react" data-message-id="${sid}" data-emoji="\u2764\uFE0F">\u2764\uFE0F</button>
      </div>
      <button class="action-btn" style="width:100%;margin-top:10px" type="button" data-rim-message-action="close">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
  });
  bindGlobal("rimCopyMessage", async (id) => {
    const m = resolveMessageById(id);
    if (!m) return;
    try {
      await navigator.clipboard.writeText(m.body || "");
      notify?.("\u0422\u0435\u043A\u0441\u0442 \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D.");
      win.closeModal?.();
    } catch {
      notify?.("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u0440\u0430\u0437\u0440\u0435\u0448\u0438\u043B \u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435.");
    }
  });
  const forwardService = new ForwardMessageService({
    client,
    e2eScopeRepository,
    getUser,
    getMessages,
    getConversations: listForwardConversations,
    getActiveConversation: getConversation,
    notify,
    windowRef: win,
    documentRef: doc,
    logger,
    reloadMessages: async () => {
      await reloadTimeline();
    }
  });
  bindGlobal("rimForwardChoose", (id) => forwardService.chooseTarget(id));
  const doForwardMessage = async (id, targetId, hideSender = false, caption = "") => {
    const result = await forwardService.forward(id, targetId, hideSender, caption);
    if (!result?.ok) notify?.(result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0435\u0440\u0435\u0441\u043B\u0430\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435.");
    return result;
  };
  bindGlobal("rimDoForward", doForwardMessage);
  bindGlobal("rimForwardMessage", doForwardMessage);
  lifecycle?.add?.(() => forwardService.dispose());
  const messageActionRoot = doc.getElementById?.("modalRoot");
  const messageActionHandler = (event) => {
    const forwardButton = event.target?.closest?.("[data-rim-forward-target]");
    if (forwardButton && messageActionRoot?.contains?.(forwardButton)) {
      const item = forwardButton.closest?.("[data-rim-forward-item]");
      const messageId2 = forwardButton.dataset?.messageId || "";
      const targetId = forwardButton.dataset?.rimForwardTarget || "";
      const hideSender = !!item?.querySelector?.("[data-rim-forward-hide]")?.checked;
      if (messageId2 && targetId) void win.rimForwardMessage?.(messageId2, targetId, hideSender);
      return;
    }
    const button = event.target?.closest?.("[data-rim-message-action]");
    if (!button || !messageActionRoot?.contains?.(button)) return;
    const action = button.dataset?.rimMessageAction;
    const messageId = button.dataset?.messageId || "";
    if (action === "close") win.closeModal?.();
    else if (action === "copy" && messageId) void win.rimCopyMessage?.(messageId);
    else if (action === "favorite" && messageId) {
      void win.rimSaveMessageToFavorites?.(messageId);
      win.closeModal?.();
    } else if (action === "forward" && messageId) win.rimForwardChoose?.(messageId);
    else if (action === "reply" && messageId) {
      win.setReply?.(messageId);
      win.closeModal?.();
    } else if (action === "react" && messageId) {
      void win.reactToMessage?.(messageId, button.dataset?.emoji || "");
      win.closeModal?.();
    }
  };
  messageActionRoot?.addEventListener?.("click", messageActionHandler);
  lifecycle?.add?.(() => messageActionRoot?.removeEventListener?.("click", messageActionHandler));
  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.("composition.messageCommandsSurface.bound", {});
  return { messageCommands, replyTargets, e2eOutbox };
}
export {
  bindMessageCommandsSurface
};
