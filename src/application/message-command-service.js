import { Err, Ok } from "../core/result.js";
import { encryptE2EMedia } from "../security/e2e/media-crypto.js";
import {
  MESSAGE_BODY_MAX_LENGTH,
  MESSAGE_IMAGE_MAX_BYTES,
  MESSAGE_IMAGE_EXTENSIONS,
  normalizeMessageBody,
  createClientMessageId,
  normalizeClientMessageId
} from "../domain/message.js";
import { evaluateSendAllowed, recordSendTimestamp } from "../domain/send-policy.js";
import { prepareChatImage } from "./avatar-image-processor.js";
const MAX_BODY_LENGTH = MESSAGE_BODY_MAX_LENGTH;
const MAX_IMAGE_BYTES = MESSAGE_IMAGE_MAX_BYTES;
const IMAGE_EXTENSIONS = MESSAGE_IMAGE_EXTENSIONS;
class MessageCommandService {
  repository;
  storage;
  getUser;
  getConversation;
  getReplyTarget;
  getTopicId;
  getMessages;
  canSend;
  prepareImage;
  preparedImageFiles = /* @__PURE__ */ new WeakMap();
  pendingImageUploads = /* @__PURE__ */ new WeakMap();
  constructor({ repository, storage, getUser, getConversation, getReplyTarget = () => null, getTopicId = () => null, getMessages = () => [], setMessages = null, canSend = async () => true, e2eScopeRepository = null, e2eRuntime = null, e2eEncryptedMediaStorageEnabled = false, prepareImage = prepareChatImage, notify = () => {
  }, reload = async () => {
  }, refreshReactions = null, applyLocal = null, clearReply = () => {
  }, onSent = null, notifyPush = null }) {
    this.repository = repository;
    this.storage = storage;
    this.getUser = getUser;
    this.getConversation = getConversation;
    this.getReplyTarget = getReplyTarget;
    this.getTopicId = getTopicId;
    this.getMessages = getMessages;
    this.setMessages = setMessages;
    this.canSend = canSend;
    this.prepareImage = prepareImage;
    this.e2eScopeRepository = e2eScopeRepository;
    this.e2eRuntime = e2eRuntime;
    this.e2eMessageStore = e2eRuntime?.messageStore || null;
    this.lastKnownE2EScopes = /* @__PURE__ */ new Map();
    this.e2eEncryptedMediaStorageEnabled = e2eEncryptedMediaStorageEnabled === true;
    this.notify = notify;
    this.reload = reload;
    this.refreshReactions = refreshReactions;
    this.applyLocal = applyLocal;
    this.clearReply = clearReply;
    this.onSent = onSent;
    this.notifyPush = notifyPush;
    this.inFlight = /* @__PURE__ */ new Set();
    this.sendTimestampsByConversation = /* @__PURE__ */ new Map();
  }
  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    this.inFlight.add(key);
    try {
      return await operation();
    } catch (error) {
      return Err(error);
    } finally {
      this.inFlight.delete(key);
    }
  }
  context() {
    const user = this.getUser();
    const conversation = this.getConversation();
    if (!user?.id) return Err(new Error("\u041D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C\u043E \u0432\u043E\u0439\u0442\u0438 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442."));
    if (!conversation?.id) return Err(new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u044B\u0431\u0435\u0440\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443."));
    return Ok({ user, conversation });
  }
  clearReplyIfUnchanged(conversationId, replyId) {
    if (replyId && String(this.getConversation()?.id) === String(conversationId) && String(this.getReplyTarget()?.id) === String(replyId)) this.clearReply();
  }
  async refreshIfCurrent(conversationId, sentMessage = null) {
    if (String(this.getConversation()?.id) !== String(conversationId)) return;
    try {
      if (sentMessage && typeof this.applyLocal === "function") {
        await this.applyLocal(sentMessage, conversationId);
        try {
          await this.onSent?.(sentMessage, conversationId);
        } catch {
        }
        return;
      }
      await this.reload();
    } catch (error) {
      this.notify(`\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E, \u043D\u043E \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C: ${error?.message || error}`);
    }
  }
  messageInCurrentConversation(messageId, conversationId) {
    return (this.getMessages() || []).some((row) => String(row.id) === String(messageId) && String(row.conversation_id) === String(conversationId));
  }
  isLocalE2EMessage(messageId) {
    return (this.getMessages() || []).some((row) => String(row.id) === String(messageId) && (row._rimLocalOnly === true || row._rimE2E === true));
  }
  e2eScopeInput(conversation) {
    if (!conversation?.id) return null;
    if (conversation.type === "direct") return { type: "direct", id: conversation.id };
    if (conversation.type === "group") {
      if (typeof conversation.is_private !== "boolean") {
        throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u043E\u0432\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u0433\u043E \u0442\u0435\u043A\u0441\u0442\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
      }
      return { type: "group", id: conversation.id, is_private: conversation.is_private };
    }
    return null;
  }
  async inspectE2EScope(conversation, user) {
    if (typeof this.e2eScopeRepository?.getScope !== "function") {
      return Err(new Error("\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u0440\u0435\u0436\u0438\u043C\u0430 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
    }
    let input;
    try {
      input = this.e2eScopeInput(conversation);
    } catch (error) {
      return Err(error);
    }
    if (!input) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
    try {
      const result = await this.e2eScopeRepository.getScope(input, user?.id);
      if (!result?.ok) return Err(result?.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C E2E."));
      if (typeof result.value?.enabled !== "boolean") {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C E2E; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
      }
      this.lastKnownE2EScopes.set(String(conversation.id), { userId: String(user?.id || ""), value: result.value });
      if (result.value.enabled === true && typeof this.e2eMessageStore?.putScopeMetadata === "function") {
        const scopeType = conversation.type === "direct" ? "direct" : conversation.type === "group" && conversation.is_private === true ? "group" : null;
        const scopeEpoch = Number(result.value.scope?.e2e_epoch ?? 0);
        if (scopeType && Number.isSafeInteger(scopeEpoch) && scopeEpoch >= 0) {
          try {
            await this.e2eMessageStore.putScopeMetadata({ conversationId: String(conversation.id), scopeType, scopeEpoch }, { expectedUserId: String(user?.id || "") });
          } catch (error) {
            this.logger?.warn?.("e2e.scope_metadata.persist_failed", { conversationId: String(conversation.id), message: error?.message || String(error) });
          }
        }
      }
      if (result.value.pendingActivation === true && result.value.enabled !== true) {
        return Err(new Error("\u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u044F E2E \u043F\u0440\u043E\u0442\u0438\u0432\u043E\u0440\u0435\u0447\u0438\u0432\u043E; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
      }
      return result;
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C E2E.")));
    }
  }
  async canQueueE2EOutbox(conversation = this.getConversation?.(), user = this.getUser?.()) {
    if (!conversation?.id || !user?.id) return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0431\u0435\u0437 \u0442\u0435\u043A\u0443\u0449\u0435\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    const scopeType = conversation.type === "direct" ? "direct" : conversation.type === "group" && conversation.is_private === true ? "group" : null;
    if (!scopeType) return Err(new Error("\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u0430\u044F \u043E\u0444\u043B\u0430\u0439\u043D-\u043E\u0447\u0435\u0440\u0435\u0434\u044C \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0442\u043E\u043B\u044C\u043A\u043E \u0434\u043B\u044F \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0445 \u043B\u0438\u0447\u043D\u044B\u0445 \u0447\u0430\u0442\u043E\u0432 \u0438 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u044B\u0445 E2E-\u0433\u0440\u0443\u043F\u043F."));
    if (typeof this.e2eMessageStore?.putPendingOutgoing !== "function") {
      return Err(new Error("\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 E2E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E."));
    }
    const cached = this.lastKnownE2EScopes.get(String(conversation.id));
    if (cached?.userId === String(user.id) && cached.value?.enabled === true) {
      const scopeEpoch = Number(cached.value.scope?.e2e_epoch ?? 0);
      if (Number.isSafeInteger(scopeEpoch) && scopeEpoch >= 0) return Ok({ scopeType, scopeEpoch });
    }
    try {
      const metadata = await this.e2eMessageStore.getScopeMetadata?.(String(conversation.id), { expectedUserId: String(user.id) });
      if (metadata?.scopeType === scopeType && Number.isSafeInteger(Number(metadata.scopeEpoch)) && Number(metadata.scopeEpoch) >= 0) {
        return Ok({ scopeType, scopeEpoch: Number(metadata.scopeEpoch) });
      }
      const rows = await this.e2eMessageStore.getConversation(String(conversation.id), { limit: 500, expectedUserId: String(user.id) });
      const previous = [...rows || []].reverse().find(
        (row) => row.scopeType === scopeType && row.scopeEpoch != null && Number.isSafeInteger(Number(row.scopeEpoch))
      );
      if (previous) return Ok({ scopeType, scopeEpoch: Number(previous.scopeEpoch) });
    } catch {
    }
    const refreshed = await this.inspectE2EScope(conversation, user);
    if (refreshed.ok && refreshed.value?.enabled === true) {
      const scopeEpoch = Number(refreshed.value.scope?.e2e_epoch ?? 0);
      if (Number.isSafeInteger(scopeEpoch) && scopeEpoch >= 0) return Ok({ scopeType, scopeEpoch });
    }
    return Err(new Error("\u0414\u043B\u044F \u043E\u0444\u043B\u0430\u0439\u043D-\u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0440\u0430\u043D\u0435\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D\u043D\u0430\u044F E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D."));
  }
  async canQueuePlaintextOutbox(conversation = this.getConversation?.(), user = this.getUser?.()) {
    if (!conversation?.id || !user?.id) return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0431\u0435\u0437 \u0442\u0435\u043A\u0443\u0449\u0435\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    if (!["direct", "group"].includes(conversation.type)) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438."));
    if (!this.e2eScopeRepository) return Err(new Error("\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u0440\u0435\u0436\u0438\u043C\u0430 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438."));
    const scope = await this.inspectE2EScope(conversation, user);
    if (!scope.ok) return Err(scope.error);
    if (scope.value?.enabled) return Err(new Error("\u042D\u0442\u0430 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0442\u0440\u0435\u0431\u0443\u0435\u0442 E2E. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u0432 \u043E\u0444\u043B\u0430\u0439\u043D-\u043E\u0447\u0435\u0440\u0435\u0434\u0438."));
    return Ok(true);
  }
  async assertLegacyPayloadAllowed(conversation, user) {
    if (!["direct", "group"].includes(conversation?.type)) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E."));
    const scopeResult = await this.inspectE2EScope(conversation, user);
    if (!scopeResult.ok) return Err(scopeResult.error);
    if (scopeResult.value?.enabled) return Err(new Error(scopeResult.value.readiness?.reason || "\u042D\u0442\u0430 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0442\u0440\u0435\u0431\u0443\u0435\u0442 E2E. \u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u043C \u0441\u043F\u043E\u0441\u043E\u0431\u043E\u043C."));
    return Ok(true);
  }
  assertSendPolicy(conversationId) {
    const key = String(conversationId || "");
    const recent = this.sendTimestampsByConversation.get(key) || [];
    const decision = evaluateSendAllowed(recent, Date.now());
    if (!decision.ok) return Err(new Error(decision.error));
    return Ok(true);
  }
  noteSuccessfulSend(conversationId) {
    const key = String(conversationId || "");
    const recent = this.sendTimestampsByConversation.get(key) || [];
    this.sendTimestampsByConversation.set(key, recordSendTimestamp(recent, Date.now()));
  }
  async prepareSend() {
    const context = this.context();
    if (!context.ok) return context;
    const allowed = await this.canSend(context.value);
    if (allowed !== true) return Err(allowed instanceof Error ? allowed : new Error("\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u0432 \u044D\u0442\u0443 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0441\u0435\u0439\u0447\u0430\u0441 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430."));
    return context;
  }
  async sendTextToConversation(rawBody, targetConversation, {
    expectedUserId = null,
    clientMessageId = null,
    replyToMessageId = null,
    topicId = null,
    optimisticId = null
  } = {}) {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    if (!targetConversation?.id || !["direct", "group"].includes(targetConversation.type)) {
      return Err(new Error("\u041C\u043E\u0436\u043D\u043E \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0432 \u043B\u0438\u0447\u043D\u044B\u0435 \u0447\u0430\u0442\u044B \u0438 \u0433\u0440\u0443\u043F\u043F\u044B."));
    }
    if (expectedUserId && String(user.id) !== String(expectedUserId)) {
      return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
    }
    if (targetConversation.type === "group" && typeof targetConversation.is_private !== "boolean") {
      return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u0438 \u0446\u0435\u043B\u0435\u0432\u043E\u0439 \u0433\u0440\u0443\u043F\u043F\u044B; \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E."));
    }
    const policy = this.assertSendPolicy(targetConversation.id);
    if (!policy.ok) return policy;
    let stableClientMessageId;
    try {
      stableClientMessageId = normalizeClientMessageId(clientMessageId || createClientMessageId(), 90);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
    const result = await this.sendText(rawBody, {
      fromOutbox: true,
      conversationId: String(targetConversation.id),
      conversationType: targetConversation.type,
      ...targetConversation.type === "group" ? { conversationIsPrivate: targetConversation.is_private } : {},
      outboxId: stableClientMessageId,
      clientMessageId: stableClientMessageId,
      expectedUserId: String(user.id),
      replyToMessageId: replyToMessageId || void 0,
      topicId: topicId || void 0,
      optimisticId: optimisticId || void 0
    });
    if (result?.ok) this.noteSuccessfulSend(targetConversation.id);
    return result;
  }
  async sendText(rawBody, options = {}) {
    const normalized = normalizeMessageBody(rawBody);
    if (!normalized.ok) return Err(new Error(normalized.error));
    const body = normalized.body;
    if (Array.from(body).length > MAX_BODY_LENGTH) return Err(new Error(`\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C ${MAX_BODY_LENGTH} \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.`));
    let clientMessageId;
    try {
      clientMessageId = normalizeClientMessageId(options.clientMessageId || options.outboxId || createClientMessageId(), 90);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
    const fromOutbox = Boolean(options.fromOutbox);
    const reply = fromOutbox ? options.replyToMessageId ? { id: options.replyToMessageId } : null : this.getReplyTarget();
    const topicId = fromOutbox ? options.topicId || null : this.getTopicId();
    const activeConversationId = String(options.conversationId || this.getConversation?.()?.id || "unknown");
    const exclusiveKey = fromOutbox ? `send-outbox:${options.outboxId || body.slice(0, 24)}` : `send:${activeConversationId}`;
    return this.exclusive(exclusiveKey, async () => {
      let user;
      let conversationId;
      let currentConversation;
      if (fromOutbox && options.conversationId) {
        user = this.getUser?.();
        if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
        if (options.expectedUserId && String(user.id) !== String(options.expectedUserId)) return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041E\u0447\u0435\u0440\u0435\u0434\u044C \u0434\u0440\u0443\u0433\u043E\u0433\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u043D\u0435 \u0431\u0443\u0434\u0435\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430."));
        conversationId = String(options.conversationId);
        currentConversation = {
          id: conversationId,
          type: options.conversationType || "unknown",
          ...typeof options.conversationIsPrivate === "boolean" ? { is_private: options.conversationIsPrivate } : {}
        };
      } else {
        const context = this.context();
        if (!context.ok) return context;
        user = context.value.user;
        currentConversation = context.value.conversation;
        conversationId = currentConversation.id;
        const policy = this.assertSendPolicy(conversationId);
        if (!policy.ok) return policy;
      }
      if (!["direct", "group"].includes(currentConversation?.type)) {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438; \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
      }
      const [allowed, scopeResult] = await Promise.all([
        Promise.resolve().then(() => this.canSend({ user, conversation: currentConversation })),
        this.inspectE2EScope(currentConversation, user)
      ]);
      if (allowed !== true) {
        return Err(allowed instanceof Error ? allowed : new Error("\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u0432 \u044D\u0442\u0443 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0441\u0435\u0439\u0447\u0430\u0441 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430."));
      }
      if (options.expectedUserId && String(this.getUser?.()?.id) !== String(options.expectedUserId)) {
        return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438. \u041F\u043E\u0432\u0442\u043E\u0440\u043D\u0430\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
      }
      if (!scopeResult.ok) return Err(scopeResult.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C E2E \u044D\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
      if (options.expectedE2E === true && scopeResult.value?.enabled !== true) {
        return Err(new Error("\u042D\u0442\u0430 \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u0441\u043E\u0437\u0434\u0430\u043D\u0430 \u0434\u043B\u044F E2E. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u043C \u0442\u0435\u043A\u0441\u0442\u043E\u043C \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u0430."));
      }
      if (scopeResult.value?.enabled) {
        let protectedScope = scopeResult.value;
        let readiness = protectedScope.readiness;
        if (!readiness?.transportReady && Array.isArray(readiness?.missingUserIds) && readiness.missingUserIds.length === 0 && typeof this.e2eRuntime?.startIncoming === "function") {
          try {
            await this.e2eRuntime.startIncoming();
            if (typeof this.e2eRuntime.isTransportReady === "function" && !this.e2eRuntime.isTransportReady()) {
              throw new Error("\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 Signal Relay \u043F\u043E\u043A\u0430 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D.");
            }
            const refreshed = await this.inspectE2EScope(currentConversation, user);
            if (!refreshed.ok) return Err(refreshed.error);
            protectedScope = refreshed.value;
            readiness = protectedScope.readiness;
          } catch (error) {
            return Err(new Error(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0443\u044E \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0443 Signal: ${error?.message || error}. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D.`));
          }
        }
        const currentScopeEpoch = Number(protectedScope.scope?.e2e_epoch ?? 0);
        if (options.expectedScopeEpoch != null && currentScopeEpoch !== Number(options.expectedScopeEpoch)) {
          return Err(new Error("\u0412\u0435\u0440\u0441\u0438\u044F E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0430\u0441\u044C \u043F\u043E\u0441\u043B\u0435 \u043F\u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u044C. \u041E\u0442\u043A\u0440\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0438 \u043E\u0442\u043F\u0440\u0430\u0432\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0437\u0430\u043D\u043E\u0432\u043E."));
        }
        if (!readiness?.ready) {
          return Err(new Error(readiness?.reason || "\u042D\u0442\u0430 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0442\u0440\u0435\u0431\u0443\u0435\u0442 E2E, \u043D\u043E \u043D\u0435\u0442 \u0430\u043A\u0442\u0438\u0432\u043D\u044B\u0445 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 \u0438\u043B\u0438 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F Signal Relay. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
        }
        if (typeof this.e2eRuntime?.isTransportReady === "function" && !this.e2eRuntime.isTransportReady()) {
          return Err(new Error("Signal Relay \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D. \u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E, \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043B\u0441\u044F."));
        }
        const isDirect = currentConversation.type === "direct";
        if (isDirect && (!protectedScope.peerUserId || !this.e2eRuntime?.sendDirect)) {
          return Err(new Error("\u0414\u043B\u044F \u044D\u0442\u043E\u0439 E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0439 \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
        }
        if (!isDirect && (currentConversation.type !== "group" || !this.e2eRuntime?.sendGroup || !Array.isArray(protectedScope.memberUserIds))) {
          return Err(new Error("\u0414\u043B\u044F \u044D\u0442\u043E\u0439 E2E-\u0433\u0440\u0443\u043F\u043F\u044B \u043D\u0435 \u0433\u043E\u0442\u043E\u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0439 \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
        }
        if (fromOutbox && options.expectedUserId && String(this.getUser?.()?.id) !== String(options.expectedUserId)) {
          return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 E2E. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0438\u0437 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
        }
        if (String(this.getUser?.()?.id || "") !== String(user.id)) {
          return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 E2E-\u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438. \u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E."));
        }
        const encryptedOptions = {
          conversationId,
          scopeType: isDirect ? "direct" : "group",
          scopeEpoch: Number(protectedScope.scope?.e2e_epoch ?? 0),
          replyTo: reply?.id || null,
          clientMessageId
        };
        const encryptedResult = isDirect ? await this.e2eRuntime.sendDirect(protectedScope.peerUserId, body, encryptedOptions) : await this.e2eRuntime.sendGroup(protectedScope.memberUserIds, body, encryptedOptions);
        const messageId = String(encryptedResult?.messageId || encryptedResult?.id || "");
        if (!messageId) return Err(new Error("SDK \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
        const failedRecipientCount = Math.max(0, Number(encryptedResult?.failedRecipientCount ?? encryptedResult?.failedRecipients?.length ?? 0) || 0);
        const acceptedRecipientCount = Math.max(0, Number(encryptedResult?.acceptedRecipientCount ?? (isDirect ? 1 : 0)) || 0);
        if (!isDirect && failedRecipientCount > 0) {
          this.notify(`E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0434\u043E\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043E \u043D\u0435 \u0432\u0441\u0435\u043C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C: \u0443\u0441\u043F\u0435\u0448\u043D\u043E \u2014 ${acceptedRecipientCount}, \u0441 \u043E\u0448\u0438\u0431\u043A\u043E\u0439 \u2014 ${failedRecipientCount}. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E: \u0447\u0430\u0441\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 \u0443\u0436\u0435 \u043C\u043E\u0433\u043B\u0430 \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435.`);
        }
        if (String(this.getUser?.()?.id || "") !== String(user.id)) {
          this.notify("E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0431\u044B\u043B\u043E \u043F\u0440\u0438\u043D\u044F\u0442\u043E \u0442\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442\u043E\u043C, \u043D\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0441\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0434\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u043A\u043E\u043F\u0438\u0438. \u041E\u043D\u043E \u043D\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043E \u0432 \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u043D\u043E\u0432\u043E\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430; \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
          return Ok({ id: messageId, conversation_id: conversationId, _rimE2E: true, _rimLocalOnly: true, _rimAcceptedBeforeAccountSwitch: true });
        }
        let local = encryptedResult.localMessage || null;
        try {
          const localRows = await this.e2eRuntime.getLocalConversation(conversationId, { limit: 500 });
          local = (localRows || []).find((row) => String(row.messageId) === messageId) || local;
        } catch {
        }
        if (!local) return Err(new Error("SDK \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043B \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0443, \u043D\u043E \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u043A\u043E\u043F\u0438\u044E. \u041D\u0435 \u043F\u043E\u0432\u0442\u043E\u0440\u044F\u0439 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0443 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438; \u043F\u0440\u043E\u0432\u0435\u0440\u044C \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
        if (encryptedResult.localPersisted === false) this.notify("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u043E E2E-\u0434\u043E\u0441\u0442\u0430\u0432\u043A\u043E\u0439, \u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0430\u044F \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u043B\u0430\u0441\u044C \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
        const sentMessage = {
          id: messageId,
          conversation_id: conversationId,
          sender_id: String(user.id),
          body: String(local.body || body),
          created_at: new Date(Number(local.timestamp || Date.now())).toISOString(),
          reply_to_message_id: local.replyTo || null,
          _rimE2E: true,
          _rimLocalOnly: true,
          _rimEncrypted: true,
          ...options.optimisticId ? { _rimOptimisticId: String(options.optimisticId) } : {},
          ...failedRecipientCount > 0 ? { _rimE2EPartialDelivery: true, _rimE2EAcceptedRecipientCount: acceptedRecipientCount, _rimE2EFailedRecipientCount: failedRecipientCount } : {}
        };
        try {
          void this.notifyPush?.(sentMessage);
        } catch {
        }
        this.clearReplyIfUnchanged(conversationId, reply?.id);
        if (!fromOutbox) this.noteSuccessfulSend(conversationId);
        await this.refreshIfCurrent(conversationId, sentMessage);
        return Ok(sentMessage);
      }
      if (String(this.getUser?.()?.id || "") !== String(user.id)) {
        return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438. \u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E."));
      }
      const result = await this.repository.insert({
        conversation_id: conversationId,
        sender_id: user.id,
        body,
        client_message_id: clientMessageId,
        reply_to_message_id: reply?.id || null,
        ...topicId ? { topic_id: topicId } : {}
      });
      if (!result.ok) return result;
      try {
        void this.notifyPush?.(result.value);
      } catch {
      }
      if (!fromOutbox) this.noteSuccessfulSend(conversationId);
      this.clearReplyIfUnchanged(conversationId, reply?.id);
      const timelineMessage = options.optimisticId ? { ...result.value, _rimOptimisticId: String(options.optimisticId) } : result.value;
      await this.refreshIfCurrent(conversationId, timelineMessage);
      return result;
    });
  }
  async sendSticker(sticker, options = {}) {
    const value = String(sticker ?? "").trim();
    if (!value || value.length > 64) return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0441\u0442\u0438\u043A\u0435\u0440."));
    let clientMessageId;
    try {
      clientMessageId = normalizeClientMessageId(options.clientMessageId || createClientMessageId(), 90);
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error)));
    }
    const initial = this.context();
    if (!initial.ok) return initial;
    const userId = String(initial.value.user.id);
    const conversationId = String(options.conversationId || initial.value.conversation.id);
    if (conversationId !== String(initial.value.conversation.id) || options.expectedUserId && String(options.expectedUserId) !== userId) {
      return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C \u0434\u043E \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0441\u0442\u0438\u043A\u0435\u0440\u0430."));
    }
    const replyToMessageId = options.replyToMessageId !== void 0 ? options.replyToMessageId : this.getReplyTarget()?.id || null;
    const topicId = options.topicId !== void 0 ? options.topicId : this.getTopicId();
    return this.exclusive(`send:${conversationId}`, async () => {
      const context = await this.prepareSend();
      if (!context.ok) return context;
      const { user, conversation } = context.value;
      if (String(user.id) !== userId || String(conversation.id) !== conversationId) {
        return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0430\u0441\u044C. \u0421\u0442\u0438\u043A\u0435\u0440 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
      }
      const policy = this.assertSendPolicy(conversation.id);
      if (!policy.ok) return policy;
      const e2ePolicy = await this.assertLegacyPayloadAllowed(conversation, user);
      if (!e2ePolicy.ok) return e2ePolicy;
      if (String(this.getUser?.()?.id || "") !== userId || String(this.getConversation?.()?.id || "") !== conversationId) {
        return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0430\u0441\u044C. \u0421\u0442\u0438\u043A\u0435\u0440 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
      }
      const result = await this.repository.insert({
        conversation_id: conversation.id,
        sender_id: user.id,
        body: "",
        sticker_id: value,
        client_message_id: clientMessageId,
        reply_to_message_id: replyToMessageId,
        ...topicId ? { topic_id: topicId } : {}
      });
      if (!result.ok) return result;
      try {
        void this.notifyPush?.(result.value);
      } catch {
      }
      this.noteSuccessfulSend(conversation.id);
      this.clearReplyIfUnchanged(conversation.id, replyToMessageId);
      await this.refreshIfCurrent(conversation.id, result.value);
      return result;
    });
  }
  async sendE2EImageFile(file, { user, conversation, reply, topicId, contextIsCurrent, protectedScope }) {
    const userId = String(user?.id || "");
    const conversationId = String(conversation?.id || "");
    if (!userId || !conversationId || !contextIsCurrent()) return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C. E2E-\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E."));
    if (!this.e2eEncryptedMediaStorageEnabled) return Err(new Error("E2E-\u043C\u0435\u0434\u0438\u0430 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u043E \u0434\u043E \u0440\u0430\u0437\u0432\u0451\u0440\u0442\u044B\u0432\u0430\u043D\u0438\u044F Storage RLS-\u0437\u0430\u0449\u0438\u0442\u044B. \u0424\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
    if (Number(file?.size) > MAX_IMAGE_BYTES - 16) return Err(new Error("\u0414\u043B\u044F E2E-\u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0439 \u043B\u0438\u043C\u0438\u0442 \u043D\u0435\u043C\u043D\u043E\u0433\u043E \u043D\u0438\u0436\u0435 \u0438\u0437-\u0437\u0430 \u0442\u0435\u0433\u0430 \u0430\u0443\u0442\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0438 AES-GCM."));
    const isDirect = conversation.type === "direct";
    if (!this.storage?.from || (isDirect ? !this.e2eRuntime?.sendDirect : !this.e2eRuntime?.sendGroup) || typeof this.e2eRuntime.isTransportReady !== "function" || !this.e2eRuntime.isTransportReady()) {
      return Err(new Error("\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0430\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0439 \u043F\u043E\u043A\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430: Signal Relay \u043D\u0435 \u0433\u043E\u0442\u043E\u0432."));
    }
    let readiness = protectedScope?.readiness;
    if (!readiness?.transportReady && Array.isArray(readiness?.missingUserIds) && readiness.missingUserIds.length === 0 && typeof this.e2eRuntime.startIncoming === "function") {
      try {
        await this.e2eRuntime.startIncoming();
        if (typeof this.e2eRuntime.isTransportReady === "function" && !this.e2eRuntime.isTransportReady()) {
          throw new Error("\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 Signal Relay \u043F\u043E\u043A\u0430 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D.");
        }
        const refreshed = await this.inspectE2EScope(conversation, user);
        if (!refreshed.ok) return Err(refreshed.error);
        protectedScope = refreshed.value;
        if (!protectedScope?.enabled) return Err(new Error("E2E-\u0440\u0435\u0436\u0438\u043C \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F."));
        readiness = protectedScope.readiness;
      } catch (error) {
        return Err(new Error(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C Signal \u0434\u043B\u044F E2E-\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F: ${error?.message || error}`));
      }
    }
    if (!readiness?.ready && !readiness?.transportReady) {
      return Err(new Error(readiness?.reason || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u0438\u043B\u0438 Signal Relay \u043F\u043E\u043A\u0430 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432\u044B \u043A \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0439 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0435."));
    }
    if (typeof this.e2eRuntime.isTransportReady === "function" && !this.e2eRuntime.isTransportReady()) {
      return Err(new Error("Signal Relay \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D. \u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E."));
    }
    if (isDirect && !protectedScope?.peerUserId) return Err(new Error("\u041D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0439 \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u043A \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0443."));
    if (!isDirect && (conversation.type !== "group" || !Array.isArray(protectedScope?.memberUserIds))) {
      return Err(new Error("\u041D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D \u0441\u043E\u0441\u0442\u0430\u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0439 \u0433\u0440\u0443\u043F\u043F\u044B."));
    }
    const messageId = globalThis.crypto?.randomUUID?.();
    if (!messageId) return Err(new Error("\u0411\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 \u0433\u0435\u043D\u0435\u0440\u0430\u0442\u043E\u0440 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440\u043E\u0432 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const context = { userId, conversationId, messageId };
    let plaintextBytes = null;
    let ciphertextBlob = null;
    let uploaded = false;
    let accepted = false;
    const path = `${userId}/${conversationId}/e2e/${messageId}.bin`;
    try {
      plaintextBytes = new Uint8Array(await file.arrayBuffer());
      const encrypted = await encryptE2EMedia(plaintextBytes, {
        ...context,
        mimeType: file.type,
        maxBytes: MAX_IMAGE_BYTES - 16
      });
      plaintextBytes.fill(0);
      plaintextBytes = null;
      const media = { ...encrypted.descriptor, messageId, senderId: userId, path };
      ciphertextBlob = new Blob([encrypted.ciphertext.slice().buffer], { type: "application/octet-stream" });
      encrypted.ciphertext.fill(0);
      this.notify("\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u044E \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435\u2026");
      const upload = await this.storage.from("chat-files").upload(path, ciphertextBlob, {
        contentType: "application/octet-stream",
        upsert: false
      });
      if (upload.error) throw upload.error;
      uploaded = true;
      if (!contextIsCurrent()) throw new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438. \u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E.");
      const encryptedOptions = {
        conversationId,
        scopeType: isDirect ? "direct" : "group",
        scopeEpoch: Number(protectedScope.scope?.e2e_epoch ?? 0),
        replyTo: reply?.id || null,
        clientMessageId: messageId,
        media
      };
      const result = isDirect ? await this.e2eRuntime.sendDirect(protectedScope.peerUserId, "", encryptedOptions) : await this.e2eRuntime.sendGroup(protectedScope.memberUserIds, "", { ...encryptedOptions, scopeType: "group" });
      accepted = true;
      const stableId = String(result?.messageId || result?.localMessage?.messageId || `${userId}:${messageId}`);
      if (!stableId) throw new Error("Signal \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 E2E-\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F.");
      if (!contextIsCurrent()) {
        this.notify("E2E-\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u043E \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0439 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u043E\u0439, \u043D\u043E \u0442\u0435\u043A\u0443\u0449\u0438\u0439 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
        return Ok({
          id: stableId,
          conversation_id: conversationId,
          sender_id: userId,
          body: "",
          created_at: new Date(Date.now()).toISOString(),
          _rimE2E: true,
          _rimLocalOnly: true,
          _rimEncrypted: true,
          _rimE2EMedia: media,
          _rimAcceptedBeforeAccountSwitch: true
        });
      }
      const localRows = await this.e2eRuntime.getLocalConversation(conversationId, { limit: 500 }).catch(() => []);
      const local = (localRows || []).find((row) => String(row.messageId) === stableId) || result.localMessage || null;
      const sentMessage = {
        id: stableId,
        conversation_id: conversationId,
        sender_id: userId,
        body: "",
        created_at: new Date(Number(local?.timestamp || Date.now())).toISOString(),
        reply_to_message_id: local?.replyTo || reply?.id || null,
        _rimE2E: true,
        _rimLocalOnly: true,
        _rimEncrypted: true,
        _rimE2EMedia: local?.media || media
      };
      if (result?.localPersisted === false) {
        this.notify("\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E, \u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0430\u044F E2E-\u0438\u0441\u0442\u043E\u0440\u0438\u044F \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u043B\u0430\u0441\u044C. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.");
      }
      const failed = Math.max(0, Number(result?.failedRecipientCount || 0) || 0);
      if (!isDirect && failed > 0) {
        this.notify(`E2E-\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0434\u043E\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043E \u043D\u0435 \u0432\u0441\u0435\u043C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C: \u043E\u0448\u0438\u0431\u043E\u043A \u2014 ${failed}. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.`);
      }
      this.clearReplyIfUnchanged(conversationId, reply?.id);
      this.noteSuccessfulSend(conversationId);
      await this.refreshIfCurrent(conversationId, sentMessage);
      return Ok(sentMessage);
    } catch (error) {
      if (uploaded && !accepted) {
        try {
          const cleanup = await this.storage.from("chat-files").remove([path]);
          if (cleanup.error) this.logger?.warn?.("e2e.media.upload_cleanup_failed", { message: cleanup.error.message, path });
        } catch (cleanupError) {
          this.logger?.warn?.("e2e.media.upload_cleanup_failed", { message: cleanupError?.message || String(cleanupError), path });
        }
      }
      return Err(error instanceof Error ? error : new Error(String(error || "E2E media send failed.")));
    } finally {
      plaintextBytes?.fill?.(0);
      ciphertextBlob = null;
    }
  }
  async prepareImageOnce(file) {
    let pending = this.preparedImageFiles.get(file);
    if (!pending) {
      pending = this.prepareImage(file).catch((error) => {
        this.preparedImageFiles.delete(file);
        throw error;
      });
      this.preparedImageFiles.set(file, pending);
    }
    return pending;
  }
  async sendImage(file, options = {}) {
    if (!file) return Ok(null);
    if (!IMAGE_EXTENSIONS[file.type]) return Err(new Error("\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044E\u0442\u0441\u044F JPG, PNG, WEBP \u0438 GIF."));
    if (file.size > MAX_IMAGE_BYTES) return Err(new Error("\u041C\u0430\u043A\u0441\u0438\u043C\u0430\u043B\u044C\u043D\u044B\u0439 \u0440\u0430\u0437\u043C\u0435\u0440 \u0444\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0438 \u2014 5 \u041C\u0411."));
    const initial = this.context();
    if (!initial.ok) return initial;
    const { user: initialUser, conversation: initialConversation } = initial.value;
    const userId = String(initialUser.id);
    const conversationId = String(options.conversationId || initialConversation.id);
    if (conversationId !== String(initialConversation.id) || options.expectedUserId && String(options.expectedUserId) !== userId) {
      return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C \u0434\u043E \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0444\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0438."));
    }
    const replyToMessageId = options.replyToMessageId !== void 0 ? options.replyToMessageId : this.getReplyTarget()?.id || null;
    const topicId = options.topicId !== void 0 ? options.topicId : this.getTopicId();
    return this.exclusive(`send:${conversationId}`, async () => {
      const context = await this.prepareSend();
      if (!context.ok) return context;
      if (!this.storage?.from) return Err(new Error("\u0425\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 \u0444\u0430\u0439\u043B\u043E\u0432 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E."));
      const { user, conversation } = context.value;
      if (String(user.id) !== userId || String(conversation.id) !== conversationId) {
        return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438. \u0424\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044F \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430."));
      }
      const contextIsCurrent = () => String(this.getUser?.()?.id || "") === userId && String(this.getConversation?.()?.id || "") === conversationId;
      const scopeResult = await this.inspectE2EScope(conversation, user);
      if (!scopeResult.ok) return Err(scopeResult.error);
      let preparedFile;
      try {
        preparedFile = await this.prepareImageOnce(file);
      } catch (error) {
        return Err(error instanceof Error ? error : new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C \u0444\u043E\u0442\u043E."));
      }
      if (!preparedFile || preparedFile.type !== file.type) {
        return Err(new Error("\u041E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D\u043D\u043E\u0435 \u0444\u043E\u0442\u043E \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u043B\u043E \u0438\u0441\u0445\u043E\u0434\u043D\u044B\u0439 MIME-\u0442\u0438\u043F. \u0424\u0430\u0439\u043B \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D."));
      }
      if (scopeResult.value?.enabled) {
        return this.sendE2EImageFile(preparedFile, {
          user,
          conversation,
          reply: replyToMessageId ? { id: replyToMessageId } : null,
          topicId,
          contextIsCurrent,
          protectedScope: scopeResult.value
        });
      }
      const e2ePolicy = await this.assertLegacyPayloadAllowed(conversation, user);
      if (!e2ePolicy.ok) return e2ePolicy;
      if (!contextIsCurrent()) return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 E2E. \u0424\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044F \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430."));
      const previous = this.pendingImageUploads.get(file);
      let clientMessageId;
      try {
        clientMessageId = normalizeClientMessageId(
          options.clientMessageId || (previous?.userId === userId && previous?.conversationId === conversationId ? previous.clientMessageId : createClientMessageId()),
          90
        );
      } catch (error) {
        return Err(error instanceof Error ? error : new Error(String(error)));
      }
      let pending = previous;
      if (!pending || pending.userId !== userId || pending.conversationId !== conversationId || pending.clientMessageId !== clientMessageId) {
        pending = {
          clientMessageId,
          userId,
          conversationId,
          path: `${userId}/${conversationId}/${clientMessageId}.${IMAGE_EXTENSIONS[file.type]}`,
          uploaded: false,
          uploadAttempted: false
        };
        this.pendingImageUploads.set(file, pending);
      }
      this.notify("\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u044E \u0444\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044E...");
      if (!pending.uploaded) {
        const upsert = pending.uploadAttempted;
        pending.uploadAttempted = true;
        const upload = await this.storage.from("chat-files").upload(pending.path, preparedFile, {
          contentType: preparedFile.type,
          upsert
        });
        if (upload.error) return Err(upload.error);
        pending.uploaded = true;
      }
      if (!contextIsCurrent()) {
        try {
          const cleanup = await this.storage.from("chat-files").remove([pending.path]);
          if (!cleanup.error) {
            pending.uploaded = false;
            pending.uploadAttempted = false;
          }
        } catch {
        }
        return Err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0438\u0441\u044C \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438. \u0424\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044F \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430."));
      }
      const result = await this.repository.insert({
        conversation_id: conversation.id,
        sender_id: user.id,
        body: "",
        image_path: pending.path,
        client_message_id: clientMessageId,
        reply_to_message_id: replyToMessageId,
        ...topicId ? { topic_id: topicId } : {}
      });
      if (!result.ok) {
        const sendError = result.error;
        const ambiguousTimeout = sendError?.code === "TIMEOUT" || sendError?.cause?.code === "TIMEOUT";
        if (ambiguousTimeout) {
          if (typeof this.repository.getByClientMessageId !== "function") {
            return Err(new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043B \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0438\u0437-\u0437\u0430 \u0442\u0430\u0439\u043C-\u0430\u0443\u0442\u0430. \u0417\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u043D\u044B\u0439 \u0444\u0430\u0439\u043B \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D; \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u0430\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0441 \u0442\u0435\u043C \u0436\u0435 client_message_id \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u0430 \u043F\u043E\u0441\u043B\u0435 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u044F.", { cause: result.error }));
          }
          const lookup = await this.repository.getByClientMessageId(clientMessageId, userId, conversationId);
          if (!lookup.ok) {
            return Err(new Error("\u0420\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u043F\u043E\u043A\u0430 \u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u0435\u043D. \u0424\u0430\u0439\u043B \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D, \u0447\u0442\u043E\u0431\u044B \u043D\u0435 \u043F\u043E\u0442\u0435\u0440\u044F\u0442\u044C \u0443\u0436\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u044F.", { cause: lookup.error }));
          }
          if (lookup.value) {
            if (String(lookup.value.image_path || "") !== pending.path) {
              return Err(new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043F\u0440\u0438\u043D\u044F\u043B client_message_id, \u043D\u043E \u043F\u0443\u0442\u044C \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u0435\u0442. \u0424\u0430\u0439\u043B \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u0434\u043B\u044F \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0433\u043E \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F."));
            }
            this.pendingImageUploads.delete(file);
            try {
              void this.notifyPush?.(lookup.value);
            } catch {
            }
            this.clearReplyIfUnchanged(conversation.id, replyToMessageId);
            await this.refreshIfCurrent(conversation.id, lookup.value);
            return Ok(lookup.value);
          }
        }
        try {
          const cleanup = await this.storage.from("chat-files").remove([pending.path]);
          if (cleanup.error) {
            return Err(new Error(`${result.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435."}; \u0444\u0430\u0439\u043B \u043E\u0441\u0442\u0430\u043B\u0441\u044F \u0432 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435: ${pending.path}`, { cause: result.error }));
          }
          pending.uploaded = false;
          pending.uploadAttempted = false;
        } catch (cleanupError) {
          return Err(new Error(`${result.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435."}; \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0430\u044F \u043E\u0447\u0438\u0441\u0442\u043A\u0430 \u0444\u0430\u0439\u043B\u0430 \u0442\u0430\u043A\u0436\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u043B\u0430\u0441\u044C \u043E\u0448\u0438\u0431\u043A\u043E\u0439: ${cleanupError?.message || cleanupError}`, { cause: result.error }));
        }
        return result;
      }
      this.pendingImageUploads.delete(file);
      try {
        void this.notifyPush?.(result.value);
      } catch {
      }
      this.clearReplyIfUnchanged(conversation.id, replyToMessageId);
      await this.refreshIfCurrent(conversation.id, result.value);
      return result;
    });
  }
  async edit(messageId, rawBody) {
    const normalized = normalizeMessageBody(rawBody);
    if (!normalized.ok) return Err(new Error(normalized.error));
    const body = normalized.body;
    const context = this.context();
    if (!context.ok) return context;
    if (!this.messageInCurrentConversation(messageId, context.value.conversation.id)) return Err(new Error("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E \u0432 \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435."));
    if (this.isLocalE2EMessage(messageId)) return Err(new Error("E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E; \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0447\u0435\u0440\u0435\u0437 \u0441\u0442\u0430\u0440\u044B\u0439 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u044B\u0439 API \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E."));
    return this.exclusive(`message-mutation:${messageId}`, async () => {
      const result = await this.repository.update(messageId, context.value.user.id, body, context.value.conversation.id);
      if (result.ok) await this.refreshIfCurrent(context.value.conversation.id);
      return result;
    });
  }
  async remove(messageId) {
    const context = this.context();
    if (!context.ok) return context;
    if (!this.messageInCurrentConversation(messageId, context.value.conversation.id)) return Err(new Error("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E \u0432 \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435."));
    if (this.isLocalE2EMessage(messageId)) return Err(new Error("E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E; \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0447\u0435\u0440\u0435\u0437 \u0441\u0442\u0430\u0440\u044B\u0439 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u044B\u0439 API \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E."));
    return this.exclusive(`message-mutation:${messageId}`, async () => {
      const result = await this.repository.remove(messageId, context.value.user.id, context.value.conversation.id);
      if (result.ok) {
        const value = result.value;
        const cleanupPending = typeof value === "object" && value !== null && "storageCleanupPending" in value && value.storageCleanupPending === true;
        if (cleanupPending) this.notify("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0443\u0434\u0430\u043B\u0435\u043D\u043E, \u043D\u043E \u0447\u0430\u0441\u0442\u044C \u0444\u0430\u0439\u043B\u043E\u0432 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0434\u0430\u043B\u0438\u0442\u044C.");
        await this.refreshIfCurrent(context.value.conversation.id);
      }
      return result;
    });
  }
  async react(messageId, emoji) {
    const context = this.context();
    if (!context.ok) return context;
    if (!messageId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435."));
    const value = String(emoji ?? "").trim();
    if (!value || value.length > 16) return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u0440\u0435\u0430\u043A\u0446\u0438\u044F."));
    if (!this.messageInCurrentConversation(messageId, context.value.conversation.id)) {
      return Err(new Error("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E \u0432 \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435."));
    }
    if (this.isLocalE2EMessage(messageId)) return Err(new Error("\u0420\u0435\u0430\u043A\u0446\u0438\u0438 \u0434\u043B\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0445 E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u0435\u0449\u0451 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u044B."));
    return this.exclusive(`message-react:${messageId}:${value}`, async () => {
      const result = await this.repository.react({
        messageId,
        userId: context.value.user.id,
        emoji: value
      });
      if (result.ok) {
        const conversationId = context.value.conversation.id;
        if (String(this.getConversation()?.id) !== String(conversationId)) return result;
        if (typeof this.refreshReactions === "function") {
          try {
            await this.refreshReactions(conversationId);
          } catch {
            await this.refreshIfCurrent(conversationId);
          }
        } else {
          await this.refreshIfCurrent(conversationId);
        }
      }
      return result;
    });
  }
}
export {
  MessageCommandService
};
