function messageTimelineErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
import { escapeHtml } from "../core/html.js";
import { MessageTimelineController } from "../application/message-timeline-controller.js";
import { ReplyTargetController } from "../application/reply-target-controller.js";
import { MessageSearchController } from "../application/message-search-controller.js";
import { OfflineMessageCache } from "../application/offline-message-cache.js";
import { decryptE2EMedia } from "../security/e2e/media-crypto.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function bindMessageTimelineSurface({
  messageRepository,
  storageClient = null,
  getActiveConversation,
  loadLocalMessages = null,
  e2eMessageStore = null,
  getUser = null,
  getMessages,
  setMessages,
  setReplyTarget = () => {
  },
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  renderMessages = null,
  openConversation = null,
  markConversationRead = null,
  pageSize = 50
} = {}) {
  const win = windowRef;
  const doc = documentRef;
  const renderTimeline = async () => typeof renderMessages === "function" ? renderMessages() : win.renderMessages?.();
  const openChat = async (id) => typeof openConversation === "function" ? openConversation(id) : win.openConversation?.(id);
  const markActiveConversationRead = async () => typeof markConversationRead === "function" ? markConversationRead() : win.markConversationRead?.();
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };
  const messagesNode = doc.getElementById?.("messages");
  const historyButton = doc.createElement?.("button");
  const newerHistoryButton = doc.createElement?.("button");
  if (historyButton) {
    historyButton.type = "button";
    historyButton.className = "action-btn rim-history-button";
    historyButton.textContent = "\u0417\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0431\u043E\u043B\u0435\u0435 \u0440\u0430\u043D\u043D\u0438\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F";
    historyButton.hidden = true;
  }
  if (newerHistoryButton) {
    newerHistoryButton.type = "button";
    newerHistoryButton.className = "action-btn rim-history-button rim-history-button-newer";
    newerHistoryButton.textContent = "\u0417\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0431\u043E\u043B\u0435\u0435 \u043F\u043E\u0437\u0434\u043D\u0438\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F";
    newerHistoryButton.hidden = true;
  }
  const updateHistoryButton = () => {
    if (historyButton) {
      historyButton.hidden = !timeline.hasOlder;
      historyButton.disabled = timeline.loadingOlder;
      historyButton.textContent = timeline.loadingOlder ? "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430\u2026" : "\u0417\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0431\u043E\u043B\u0435\u0435 \u0440\u0430\u043D\u043D\u0438\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F";
    }
    if (newerHistoryButton) {
      const conversationId = String(getActiveConversation?.()?.id || "");
      newerHistoryButton.hidden = !timeline.hasNewer;
      newerHistoryButton.disabled = timeline.loadingNewerConversationIds.has(conversationId);
      newerHistoryButton.textContent = newerHistoryButton.disabled ? "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430\u2026" : "\u0417\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0431\u043E\u043B\u0435\u0435 \u043F\u043E\u0437\u0434\u043D\u0438\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F";
    }
  };
  const offlineCache = new OfflineMessageCache({ logger });
  container?.value?.("offlineMessageCache", offlineCache);
  const timeline = new MessageTimelineController({
    repository: messageRepository,
    getConversation: getActiveConversation,
    getMessages,
    setMessages,
    render: async () => {
      await renderTimeline();
      const existingBanner = doc.getElementById?.("rimOfflineChatBanner");
      if (timeline.offlineFallback) {
        const banner = existingBanner || doc.createElement?.("div");
        if (banner) {
          banner.id = "rimOfflineChatBanner";
          banner.className = "rim-offline-chat-banner";
          banner.textContent = "\u041E\u0444\u043B\u0430\u0439\u043D-\u043A\u043E\u043F\u0438\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438. \u041D\u043E\u0432\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u043F\u043E\u0441\u043B\u0435 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u044F.";
          messagesNode?.prepend?.(banner);
        }
      } else {
        existingBanner?.remove?.();
      }
      updateHistoryButton();
    },
    logger,
    pageSize,
    loadLocalMessages,
    getUser,
    offlineCache
  });
  container?.value?.("timeline", timeline);
  const e2eMediaInFlight = /* @__PURE__ */ new Set();
  const onE2EMediaClick = async (event) => {
    const button = event.target?.closest?.("[data-rim-e2e-media-id]");
    if (!button) return;
    const messageId = String(button.getAttribute("data-rim-e2e-media-id") || "");
    if (!messageId || e2eMediaInFlight.has(messageId)) return;
    const message = (getMessages?.() || []).find((row) => String(row.id) === messageId);
    const media = message?._rimE2EMedia;
    const userId = String(getUser?.()?.id || "");
    const conversationId = String(message?.conversation_id || "");
    if (!media || !userId || !conversationId || !storageClient?.from || media.path !== `${media.senderId}/${conversationId}/e2e/${media.messageId}.bin`) {
      notify?.("\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0435 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u0438\u043B\u0438 \u0435\u0433\u043E \u0430\u0434\u0440\u0435\u0441 \u043D\u0435 \u043F\u0440\u043E\u0448\u0451\u043B \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443.");
      return;
    }
    e2eMediaInFlight.add(messageId);
    const previousText = button.textContent;
    button.disabled = true;
    button.textContent = "\u0421\u043A\u0430\u0447\u0438\u0432\u0430\u044E \u0438 \u0440\u0430\u0441\u0448\u0438\u0444\u0440\u043E\u0432\u044B\u0432\u0430\u044E\u2026";
    let objectUrl = null;
    try {
      const result = await storageClient.from("chat-files").download(media.path);
      if (result?.error || !result?.data) throw result?.error || new Error("\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u0444\u0430\u0439\u043B \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0432 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435.");
      const encryptedBytes = new Uint8Array(await result.data.arrayBuffer());
      const decrypted = await decryptE2EMedia(encryptedBytes, media, {
        userId: String(media.senderId || ""),
        conversationId,
        messageId: media.messageId
      });
      const blob = new Blob([new Uint8Array(decrypted.bytes)], { type: decrypted.mimeType });
      decrypted.bytes.fill(0);
      objectUrl = win.URL.createObjectURL(blob);
      const extension = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/gif": "gif",
        "audio/webm": "webm",
        "audio/ogg": "ogg",
        "audio/mp4": "m4a",
        "application/pdf": "pdf"
      }[decrypted.mimeType] || "bin";
      if (decrypted.mimeType.startsWith("image/") && typeof win.showModal === "function") {
        win.showModal(`<h2 class="modal-title">\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0435 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435</h2><img src="${escapeHtml(objectUrl)}" alt="\u0420\u0430\u0441\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 E2E-\u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435" style="display:block;max-width:100%;max-height:70vh;margin:auto;object-fit:contain"><button class="action-btn" style="width:100%;margin-top:10px" onclick="closeModal()">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
      } else if (decrypted.mimeType.startsWith("audio/") && typeof win.showModal === "function") {
        win.showModal(`<h2 class="modal-title">\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0435 \u0430\u0443\u0434\u0438\u043E</h2><audio controls src="${escapeHtml(objectUrl)}" style="width:100%"></audio><button class="action-btn" style="width:100%;margin-top:10px" onclick="closeModal()">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
      } else {
        const link = doc.createElement("a");
        link.href = objectUrl;
        link.download = `RIM-E2E-${escapeHtml(String(media.messageId || messageId))}.${extension}`;
        doc.body?.append?.(link);
        link.click();
        link.remove?.();
      }
      notify?.("\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0440\u0430\u0441\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E. \u0421\u0435\u0440\u0432\u0435\u0440 \u0445\u0440\u0430\u043D\u0438\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u0444\u0430\u0439\u043B.");
      win.setTimeout?.(() => {
        if (objectUrl) win.URL.revokeObjectURL(objectUrl);
      }, 6e4);
      objectUrl = null;
    } catch (error) {
      notify?.(messageTimelineErrorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0438\u043B\u0438 \u0440\u0430\u0441\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u0442\u044C E2E-\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435.");
    } finally {
      if (objectUrl) win.URL.revokeObjectURL(objectUrl);
      button.disabled = false;
      button.textContent = previousText;
      e2eMediaInFlight.delete(messageId);
    }
  };
  messagesNode?.addEventListener?.("click", onE2EMediaClick);
  lifecycle?.add?.(() => messagesNode?.removeEventListener?.("click", onE2EMediaClick));
  if (newerHistoryButton) {
    newerHistoryButton.addEventListener("click", async () => {
      newerHistoryButton.disabled = true;
      newerHistoryButton.textContent = "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430\u2026";
      try {
        await timeline.loadNewer();
      } catch (error) {
        logger?.warn?.("messages.history.load_newer.failed", { message: messageTimelineErrorMessage(error) });
        notify?.(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0431\u043E\u043B\u0435\u0435 \u043F\u043E\u0437\u0434\u043D\u0438\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F: ${messageTimelineErrorMessage(error)}`);
      } finally {
        updateHistoryButton();
      }
    });
    if (messagesNode?.parentNode) messagesNode.parentNode.insertBefore(newerHistoryButton, messagesNode.nextSibling);
    lifecycle?.add?.(() => newerHistoryButton.remove?.());
  }
  if (historyButton) {
    historyButton.addEventListener("click", async () => {
      historyButton.disabled = true;
      historyButton.textContent = "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430\u2026";
      try {
        await timeline.loadOlder();
      } catch (error) {
        logger?.warn?.("messages.history.load.failed", { message: messageTimelineErrorMessage(error) });
        notify?.(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u044E: ${messageTimelineErrorMessage(error) || error}`);
      } finally {
        updateHistoryButton();
      }
    });
    if (messagesNode?.parentNode) {
      messagesNode.parentNode.insertBefore(historyButton, messagesNode);
    }
    lifecycle?.add?.(() => historyButton.remove?.());
  }
  const messageSearch = new MessageSearchController({
    repository: messageRepository,
    e2eMessageStore,
    getConversation: getActiveConversation,
    timeline,
    documentRef,
    windowRef: win,
    logger
  });
  bindGlobal("rimSearchInConversation", () => messageSearch.open());
  const jumpToMessage = async (messageId, conversationId = getActiveConversation?.()?.id || null, createdAt = null) => {
    const id = String(messageId || "");
    const targetConversationId = String(conversationId || "");
    if (!id || !targetConversationId) return [];
    if (String(getActiveConversation?.()?.id || "") !== targetConversationId) {
      await openChat(targetConversationId);
    }
    if (String(getActiveConversation?.()?.id || "") !== targetConversationId) return [];
    const loaded = (getMessages?.() || []).find((row) => String(row.id) === id);
    let target = loaded;
    if (target?._rimLocalOnly) {
      await messageSearch.openHit(id);
      return [];
    }
    if (!target?.created_at || !target?.sender_id || !Object.prototype.hasOwnProperty.call(target, "body")) {
      const fetched = await messageRepository.getById?.(targetConversationId, id);
      if (!fetched?.ok || !fetched.value) {
        if (createdAt) {
          const fallback = await messageSearch.openHit(id);
          return Array.isArray(fallback) ? fallback : [];
        }
        throw fetched?.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u043E\u043B\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0434\u043B\u044F \u043F\u0435\u0440\u0435\u0445\u043E\u0434\u0430.");
      }
      target = fetched.value;
    }
    try {
      const rows = await timeline.loadAround(target);
      const escape = win.CSS?.escape || ((value) => String(value).replace(/[^a-zA-Z0-9_-]/g, ""));
      const node = doc.querySelector?.('.message[data-id="' + escape(id) + '"]');
      node?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      node?.classList?.add("rim-search-hit-active");
      win.setTimeout?.(() => node?.classList?.remove("rim-search-hit-active"), 2200);
      return rows;
    } catch (error) {
      logger?.warn?.("messages.pinned.jump.failed", { messageId: id, message: messageTimelineErrorMessage(error) });
      notify?.(messageTimelineErrorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0435\u0440\u0435\u0439\u0442\u0438 \u043A \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044E.");
      return [];
    }
  };
  bindGlobal("jumpToMessage", jumpToMessage);
  const openGlobalMessageSearchResult = async (target) => {
    if (!target?.id || !target?.created_at || !target?.conversation_id) return [];
    if (String(getActiveConversation?.()?.id) !== String(target.conversation_id)) await openChat(target.conversation_id);
    if (String(getActiveConversation?.()?.id) !== String(target.conversation_id)) return [];
    const rows = await timeline.loadAround(target);
    const escape = win.CSS?.escape || ((value) => String(value).replace(/[^a-zA-Z0-9_-]/g, ""));
    const node = doc.querySelector?.('.message[data-id="' + escape(target.id) + '"]');
    node?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    node?.classList?.add("rim-search-hit-active");
    win.setTimeout?.(() => node?.classList?.remove("rim-search-hit-active"), 2200);
    return rows;
  };
  bindGlobal("rimOpenGlobalMessageSearchResult", openGlobalMessageSearchResult);
  lifecycle?.add?.(() => messageSearch.dispose());
  container?.value?.("messageSearch", messageSearch);
  const replyTargets = new ReplyTargetController({
    getMessages,
    setReplyTarget,
    logger
  });
  container?.value?.("replyTargets", replyTargets);
  bindGlobal("setReply", (id) => replyTargets.setReply(id));
  bindGlobal("cancelReply", () => replyTargets.cancel());
  lifecycle?.add?.(() => replyTargets.dispose());
  let activeTimelineLoadSequence = 0;
  const loadActiveTimeline = async (expectedConversationId = null) => {
    const conversation = getActiveConversation?.();
    if (!conversation?.id) return [];
    const conversationId = String(conversation.id);
    if (expectedConversationId != null && conversationId !== String(expectedConversationId)) return [];
    const sequence = ++activeTimelineLoadSequence;
    const isCurrent = () => sequence === activeTimelineLoadSequence && String(getActiveConversation?.()?.id ?? "") === conversationId;
    const node = () => documentRef?.getElementById?.("messages") || messagesNode;
    if (node()) node().innerHTML = '<div class="rim-msg-loading" role="status">\u041E\u0442\u043A\u0440\u044B\u0432\u0430\u0435\u043C \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443\u2026</div>';
    try {
      let rows = await timeline.loadLatest();
      if (!isCurrent()) return rows;
      if (rows === void 0 && isCurrent()) {
        logger?.warn?.("messages.latest.load.superseded", { conversationId, retry: 1 });
        rows = await timeline.loadLatest();
      }
      if (!isCurrent()) return rows;
      const currentNode = node();
      if (currentNode?.querySelector?.(".rim-msg-loading")) {
        await timeline.render();
      }
      if (isCurrent() && node()?.querySelector?.(".rim-msg-loading")) {
        const currentRows = getMessages?.() || [];
        node().innerHTML = currentRows.length ? '<div class="notice" role="status">\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0435\u0442\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0435 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438.</div>' : '<div class="empty-state">\u0417\u0434\u0435\u0441\u044C \u043F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439.<br>\u041D\u0430\u0447\u043D\u0438 \u0440\u0430\u0437\u0433\u043E\u0432\u043E\u0440.</div>';
      }
      return rows;
    } catch (error) {
      logger?.error?.("messages.latest.load.failed", error, { conversationId });
      if (isCurrent() && node()) {
        node().innerHTML = `<div class="notice" role="alert">\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F: ${escapeHtml(messageTimelineErrorMessage(error) || error)}</div>`;
      }
      throw error;
    }
  };
  const loadAndMarkActiveTimeline = async (expectedConversationId = null) => {
    const rows = await loadActiveTimeline(expectedConversationId);
    await markActiveConversationRead();
    return rows;
  };
  const onNetworkOnline = () => {
    if (!timeline.offlineFallback) return;
    void loadAndMarkActiveTimeline().catch(
      (error) => logger?.warn?.("offline.messages.reconnect.refresh.failed", { message: messageTimelineErrorMessage(error) || String(error) })
    );
  };
  win.addEventListener?.("online", onNetworkOnline);
  lifecycle?.add?.(() => win.removeEventListener?.("online", onNetworkOnline));
  bindGlobal("rimLoadMessagesStable", loadActiveTimeline);
  bindGlobal("loadMessages", loadAndMarkActiveTimeline);
  const onE2EMessage = (event) => {
    const message = event.detail?.message;
    const conversationId = message?.conversationId || message?.conversation_id;
    if (!conversationId || String(getActiveConversation?.()?.id) !== String(conversationId)) return;
    timeline.refreshLocalMessages(conversationId).catch((error) => logger?.warn?.("e2e.timeline.refresh.failed", { message: messageTimelineErrorMessage(error) || String(error) }));
  };
  win.addEventListener?.("rim:e2e-message", onE2EMessage);
  bindGlobal("subscribeToMessages", (options) => timeline.subscribe(options));
  const resetConversationTimeline = () => timeline.unsubscribe();
  bindGlobal("rimResetConversationTimeline", resetConversationTimeline);
  lifecycle?.add?.(() => {
    win.removeEventListener?.("rim:e2e-message", onE2EMessage);
    timeline.unsubscribe();
  });
  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.("composition.messageTimelineSurface.bound", {});
  return {
    timeline,
    replyTargets,
    loadActiveTimeline,
    loadAndMarkActiveTimeline,
    updateHistoryButton,
    historyButton
  };
}
export {
  bindMessageTimelineSurface
};
