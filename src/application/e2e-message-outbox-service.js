import { isNetworkLikeError } from "./message-outbox-service.js";
function ok(value) {
  return Object.freeze({ ok: true, value });
}
function err(error) {
  return Object.freeze({ ok: false, error: error instanceof Error ? error : new Error(String(error)) });
}
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) return String(error.message ?? error);
  return String(error);
}
function createClientMessageId(cryptoRef) {
  if (typeof cryptoRef?.randomUUID === "function") return cryptoRef.randomUUID();
  if (typeof cryptoRef?.getRandomValues !== "function") throw new Error("Secure random generation is unavailable for the E2E outbox.");
  const bytes = cryptoRef.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
class E2EMessageOutboxService {
  store;
  sendText;
  getUser;
  windowRef;
  logger;
  crypto;
  flushPromise = null;
  disposed = false;
  onlineHandler;
  authSource = null;
  authSubscription = null;
  onlineBound = false;
  relaySource = null;
  relayUnsubscribe = null;
  constructor({ store, sendText, getUser, windowRef = globalThis.window, logger = console }) {
    this.store = store;
    this.sendText = sendText;
    this.getUser = getUser;
    this.windowRef = windowRef;
    this.logger = logger;
    this.crypto = windowRef?.crypto || globalThis.crypto;
    this.onlineHandler = () => {
      void this.flush();
    };
  }
  #userId() {
    return String(this.getUser?.()?.id || "");
  }
  #online() {
    return this.windowRef?.navigator?.onLine !== false;
  }
  async enqueueText({ conversationId, body, scopeType, scopeEpoch, replyToMessageId = null, clientMessageId: requestedClientMessageId = null, clientCreatedAt = null }) {
    const userId = this.#userId();
    let id;
    let type;
    let epoch;
    let text;
    try {
      id = String(conversationId || "");
      type = String(scopeType || "");
      epoch = Number(scopeEpoch);
      text = String(body ?? "");
    } catch (error) {
      return err(error);
    }
    if (!userId || !id || !["direct", "group"].includes(type) || scopeEpoch == null || !Number.isSafeInteger(epoch) || epoch < 0 || !text.trim() || text.length > 1e4) {
      return err(new Error("\u041D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u043F\u0440\u043E\u0432\u0435\u0440\u0435\u043D\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445 \u0434\u043B\u044F \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0439 \u043E\u0444\u043B\u0430\u0439\u043D-\u043E\u0447\u0435\u0440\u0435\u0434\u0438."));
    }
    if (typeof this.store?.putPendingOutgoing !== "function") return err(new Error("\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 E2E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E."));
    try {
      let clientMessageId;
      try {
        clientMessageId = String(requestedClientMessageId || createClientMessageId(this.crypto));
      } catch (error) {
        return err(error);
      }
      if (!/^[A-Za-z0-9_-]{1,90}$/.test(clientMessageId)) return err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 ID E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
      const messageId = `${userId}:${clientMessageId}`;
      const requestedTimestamp = Number(clientCreatedAt);
      const timestamp = Number.isSafeInteger(requestedTimestamp) && requestedTimestamp > 0 ? requestedTimestamp : Date.now();
      const queued = await this.store.putPendingOutgoing({
        messageId,
        clientMessageId,
        conversationId: id,
        body: text,
        senderId: userId,
        recipientId: "",
        direction: "outgoing",
        scopeType: type,
        scopeEpoch: epoch,
        replyTo: replyToMessageId,
        timestamp
      }, { expectedUserId: userId });
      if (this.#userId() !== userId) return err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F; E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043E \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043D\u043E\u0432\u043E\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430."));
      return ok(queued);
    } catch (error) {
      return err(error);
    }
  }
  async flush() {
    if (this.disposed) return err(new Error("E2E outbox is disposed."));
    const store = this.store;
    if (!store) return err(new Error("\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 E2E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E."));
    if (this.flushPromise) return this.flushPromise;
    const userId = this.#userId();
    if (!userId) return err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C \u0434\u043B\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 E2E-\u043E\u0447\u0435\u0440\u0435\u0434\u0438."));
    if (!this.#online()) return ok({ sent: 0, offline: true });
    const run = async () => {
      if (this.#userId() !== userId) return err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u043F\u0435\u0440\u0435\u0434 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u043E\u0439 E2E-\u043E\u0447\u0435\u0440\u0435\u0434\u0438."));
      const pending = await store.listPendingOutgoing({ expectedUserId: userId, limit: 100 });
      let sent = 0;
      let failed = 0;
      for (const item of pending) {
        if (this.disposed || this.#userId() !== userId || !this.#online()) break;
        const conversationType = item.scopeType === "direct" ? "direct" : "group";
        let result;
        try {
          result = await this.sendText?.(item.body, {
            fromOutbox: true,
            outboxId: item.clientMessageId,
            conversationId: item.conversationId,
            conversationType,
            conversationIsPrivate: conversationType === "group",
            expectedUserId: userId,
            expectedE2E: true,
            expectedScopeEpoch: item.scopeEpoch,
            replyToMessageId: item.replyTo || null
          });
        } catch (error) {
          result = { ok: false, error };
        }
        if (!result?.ok) {
          failed += 1;
          const error = result?.error || new Error("E2E outbox send failed.");
          this.logger?.warn?.("e2e.outbox.delivery_failed", { conversationId: item.conversationId, messageId: item.messageId, message: errorMessage(error) });
          if (isNetworkLikeError(error) || !this.#online()) break;
          try {
            await store.updateOutgoingDeliveryState(item.messageId, "failed", {
              expectedUserId: userId,
              expectedCurrentState: "pending",
              lastError: errorMessage(error)
            });
          } catch (stateError) {
            this.logger?.warn?.("e2e.outbox.mark_failed_failed", { messageId: item.messageId, message: errorMessage(stateError) });
          }
          continue;
        }
        if (this.#userId() !== userId) break;
        try {
          await store.updateOutgoingDeliveryState(item.messageId, "sent", { expectedUserId: userId });
        } catch (error) {
          this.logger?.warn?.("e2e.outbox.mark_sent_failed", { messageId: item.messageId, message: errorMessage(error) });
        }
        sent += 1;
      }
      if (this.#userId() !== userId) return err(new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 E2E-\u043E\u0447\u0435\u0440\u0435\u0434\u0438."));
      const remaining = await store.listPendingOutgoing({ expectedUserId: userId, limit: 100 });
      return ok({ sent, failed, remaining: remaining.length });
    };
    this.flushPromise = (async () => {
      try {
        const locks = this.windowRef?.navigator?.locks;
        return locks?.request ? await locks.request(`rim-e2e-outbox:${userId}`, { mode: "exclusive" }, run) : await run();
      } catch (error) {
        return err(error);
      } finally {
        this.flushPromise = null;
      }
    })();
    return this.flushPromise;
  }
  bindRelayListener(relay) {
    if (!relay?.subscribeRelayConnectionState || this.relaySource === relay) return false;
    try {
      this.relayUnsubscribe?.();
    } catch {
    }
    this.relayUnsubscribe = null;
    this.relaySource = relay;
    try {
      this.relayUnsubscribe = relay.subscribeRelayConnectionState((state) => {
        if (state?.state === "connected" && this.#online() && this.#userId()) queueMicrotask(() => {
          void this.flush();
        });
      }) || null;
      return Boolean(this.relayUnsubscribe);
    } catch (error) {
      this.relaySource = null;
      this.logger?.warn?.("e2e.outbox.relay.subscribe.failed", { message: errorMessage(error) });
      return false;
    }
  }
  async retry(messageId) {
    const userId = this.#userId();
    if (!userId || !messageId) return err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0430\u043A\u0442\u0438\u0432\u043D\u044B\u0439 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0434\u043B\u044F \u043F\u043E\u0432\u0442\u043E\u0440\u0430."));
    if (!this.store) return err(new Error("\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 E2E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E."));
    if (!this.#online()) return ok({ sent: 0, offline: true });
    try {
      const restored = await this.store.updateOutgoingDeliveryState(String(messageId), "pending", { expectedUserId: userId, expectedCurrentState: "failed" });
      if (!restored) return err(new Error("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E \u0438\u043B\u0438 \u0443\u0436\u0435 \u043D\u0435 \u043E\u0436\u0438\u0434\u0430\u0435\u0442 \u0440\u0443\u0447\u043D\u043E\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u0430."));
      return this.flush();
    } catch (error) {
      return err(error);
    }
  }
  bindOnlineListener() {
    if (this.onlineBound) return false;
    this.windowRef?.addEventListener?.("online", this.onlineHandler);
    this.onlineBound = true;
    return true;
  }
  bindAuthListener(auth) {
    if (!auth?.onAuthStateChange || this.authSource === auth) return false;
    try {
      this.authSubscription?.unsubscribe?.();
    } catch {
    }
    this.authSubscription = null;
    this.authSource = null;
    let registration;
    try {
      registration = auth.onAuthStateChange((event, session) => {
        if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session?.user?.id && String(session.user.id) === this.#userId()) queueMicrotask(() => {
          void this.flush();
        });
      });
    } catch (error) {
      this.logger?.warn?.("e2e.outbox.auth.subscribe.failed", { message: errorMessage(error) });
      return false;
    }
    this.authSource = auth;
    this.authSubscription = registration?.data?.subscription || null;
    if (this.#userId()) queueMicrotask(() => {
      void this.flush();
    });
    return true;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.onlineBound) this.windowRef?.removeEventListener?.("online", this.onlineHandler);
    this.onlineBound = false;
    try {
      this.authSubscription?.unsubscribe?.();
    } catch {
    }
    this.authSubscription = null;
    this.authSource = null;
    try {
      this.relayUnsubscribe?.();
    } catch {
    }
    this.relayUnsubscribe = null;
    this.relaySource = null;
  }
}
export {
  E2EMessageOutboxService
};
