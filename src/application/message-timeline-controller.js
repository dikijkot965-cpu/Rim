import { messageCursor, mergeMessageEvent } from "../infrastructure/supabase/message-repository.js";
import { mergeRimE2ETimelineMessages } from "../security/e2e/e2e-timeline-adapter.js";
class MessageTimelineController {
  constructor({ repository, getConversation, getMessages, setMessages, render, logger, pageSize = 50, documentRef = globalThis.document, loadLocalMessages = null, getUser = null, offlineCache = null, requestTimeoutMs = 15e3 }) {
    this.repository = repository;
    this.getConversation = getConversation;
    this.getMessages = getMessages;
    this.setMessages = setMessages;
    this.render = render;
    this.logger = logger;
    this.pageSize = Math.max(1, Math.min(200, Math.trunc(Number(pageSize)) || 50));
    this.documentRef = documentRef;
    this.loadLocalMessages = loadLocalMessages;
    this.getUser = getUser;
    this.offlineCache = offlineCache;
    this.requestTimeoutMs = Math.max(100, Math.min(3e4, Number(requestTimeoutMs) || 15e3));
    this.offlineFallback = false;
    this.channel = null;
    this.channelId = null;
    this.detachPromise = Promise.resolve();
    this.subscribeRequestSequence = 0;
    this.generation = 0;
    this.subscriptionEpoch = 0;
    this.hasOlder = false;
    this.hasNewer = false;
    this.historyWindows = /* @__PURE__ */ new Map();
    this.activeHistoryWindowIds = /* @__PURE__ */ new Map();
    this.loadingOlderConversationIds = /* @__PURE__ */ new Set();
    this.loadingNewerConversationIds = /* @__PURE__ */ new Set();
    this.realtimeSequence = 0;
    this.realtimeJournal = [];
    this.memoryTimelineCache = /* @__PURE__ */ new Map();
  }
  memoryCacheKey(conversation, userId = this.getUser?.()?.id) {
    return userId && conversation?.id ? String(userId) + ":" + String(conversation.id) : null;
  }
  rememberRows(conversation, rows, userId = this.getUser?.()?.id) {
    const key = this.memoryCacheKey(conversation, userId);
    if (!key || !Array.isArray(rows)) return;
    this.memoryTimelineCache.delete(key);
    this.memoryTimelineCache.set(key, rows.slice(-Math.max(this.pageSize, 50)));
    while (this.memoryTimelineCache.size > 80) {
      const oldestKey = this.memoryTimelineCache.keys().next().value;
      if (oldestKey === void 0) break;
      this.memoryTimelineCache.delete(oldestKey);
    }
  }
  clearMemoryCache() {
    this.memoryTimelineCache.clear();
  }
  historyWindowKey(conversation, userId = this.getUser?.()?.id) {
    return userId && conversation?.id ? String(userId) + ":" + String(conversation.id) : null;
  }
  activeHistoryWindow(conversation = this.getConversation(), userId = this.getUser?.()?.id) {
    const key = this.historyWindowKey(conversation, userId);
    if (!key) return null;
    const activeId = this.activeHistoryWindowIds.get(key);
    return (this.historyWindows.get(key) || []).find((window) => window.id === activeId) || null;
  }
  rememberHistoryWindow(conversation, rows, { hasOlder = false, hasNewer = false, anchorId = null } = {}, userId = this.getUser?.()?.id) {
    const key = this.historyWindowKey(conversation, userId);
    if (!key || !Array.isArray(rows) || !rows.length) return null;
    const ordered = rows.slice().sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime() || String(a.id).localeCompare(String(b.id)));
    const serverRows = ordered.filter((row) => row?._rimLocalOnly !== true);
    const first = serverRows[0] || ordered[0];
    const last = serverRows.at(-1) || ordered.at(-1);
    if (!first || !last) return null;
    const startCursor = messageCursor(first);
    const endCursor = messageCursor(last);
    const compare = (a, b) => {
      if (!a || !b) return 0;
      const delta = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return delta || String(a.id).localeCompare(String(b.id));
    };
    const overlaps = (left, right) => !left.startCursor || !left.endCursor || !right.startCursor || !right.endCursor || compare(left.endCursor, right.startCursor) >= 0 && compare(right.endCursor, left.startCursor) >= 0;
    const incoming = {
      id: String(anchorId || `window:${startCursor?.id || first.id}:${endCursor?.id || last.id}`),
      startCursor,
      endCursor,
      hasOlder: hasOlder === true,
      hasNewer: hasNewer === true,
      rows: ordered,
      updatedAt: Date.now()
    };
    const windows = (this.historyWindows.get(key) || []).slice();
    const overlapIndex = windows.findIndex((window) => overlaps(window, incoming));
    let active = incoming;
    if (overlapIndex >= 0) {
      const previous = windows[overlapIndex];
      const byId = new Map([...previous.rows, ...incoming.rows].map((row) => [String(row.id), row]));
      const mergedRows = [...byId.values()].sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime() || String(a.id).localeCompare(String(b.id)));
      const startOrder = compare(incoming.startCursor, previous.startCursor);
      const endOrder = compare(incoming.endCursor, previous.endCursor);
      active = {
        ...previous,
        startCursor: startOrder < 0 ? incoming.startCursor : previous.startCursor,
        endCursor: endOrder > 0 ? incoming.endCursor : previous.endCursor,
        hasOlder: startOrder < 0 ? incoming.hasOlder : startOrder === 0 ? previous.hasOlder || incoming.hasOlder : previous.hasOlder,
        hasNewer: endOrder > 0 ? incoming.hasNewer : endOrder === 0 ? previous.hasNewer || incoming.hasNewer : previous.hasNewer,
        rows: mergedRows,
        updatedAt: Date.now()
      };
      windows[overlapIndex] = active;
    } else {
      windows.push(incoming);
    }
    while (windows.length > 20) {
      const removable = windows.findIndex((window) => window.id !== active.id);
      if (removable < 0) break;
      windows.splice(removable, 1);
    }
    this.historyWindows.set(key, windows);
    this.activeHistoryWindowIds.set(key, active.id);
    this.hasOlder = active.hasOlder;
    this.hasNewer = active.hasNewer;
    return active;
  }
  isRequestCurrent(conversation, generation, userId) {
    return generation === this.generation && String(this.getConversation()?.id ?? "") === String(conversation?.id ?? "") && String(this.getUser?.()?.id ?? "") === String(userId ?? "");
  }
  get loadingOlder() {
    const activeId = this.getConversation()?.id;
    return activeId != null && this.loadingOlderConversationIds.has(String(activeId));
  }
  async persistOfflineRows(rows, conversation = this.getConversation(), expectedUserId = this.getUser?.()?.id) {
    if (!this.offlineCache || !conversation?.id || conversation.type !== "direct" && conversation.type !== "group" || conversation.is_secret === true || conversation.e2e_mode !== "off") return false;
    const userId = String(expectedUserId ?? "");
    if (!userId || String(this.getUser?.()?.id ?? "") !== userId) return false;
    const existing = await this.offlineCache.read(userId, conversation);
    if (String(this.getUser?.()?.id ?? "") !== userId) return false;
    const byId = /* @__PURE__ */ new Map();
    for (const row of [...existing || [], ...rows || []]) {
      if (row?.id != null) byId.set(String(row.id), row);
    }
    const merged = [...byId.values()].sort((left, right) => {
      const a = Date.parse(left?.created_at || "") || 0;
      const b = Date.parse(right?.created_at || "") || 0;
      return a - b;
    });
    return this.offlineCache.write(userId, conversation, merged);
  }
  async refreshCachedTimeline(conversation, generation, sequenceAtStart, userId, serverRequest) {
    let timer = null;
    let outcome;
    try {
      outcome = await Promise.race([serverRequest, new Promise((resolve) => {
        timer = setTimeout(() => resolve({ kind: "error", error: new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B \u0437\u0430 " + Math.round(this.requestTimeoutMs / 1e3) + " \u0441\u0435\u043A\u0443\u043D\u0434.") }), this.requestTimeoutMs);
      })]);
    } finally {
      if (timer != null) clearTimeout(timer);
    }
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    const result = outcome.kind === "result" ? outcome.value : { ok: false, error: outcome.error };
    if (!result?.ok) {
      this.offlineFallback = true;
      this.logger?.warn?.("messages.timeline.refresh.failed", { conversationId: conversation.id, message: result.error?.message || String(result.error) });
      await this.render();
      return;
    }
    const rows = await this.mergeLocalRows(this.applyJournal(result.value, sequenceAtStart), conversation);
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    this.offlineFallback = false;
    this.setMessages(rows);
    this.rememberRows(conversation, rows, userId);
    this.hasOlder = result.value.length === this.pageSize;
    this.hasNewer = false;
    this.rememberHistoryWindow(conversation, rows, { hasOlder: this.hasOlder, hasNewer: false }, userId);
    await this.render();
    void this.persistOfflineRows(rows, conversation, userId).catch((error) => this.logger?.warn?.("messages.offline_cache.persist.failed", { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) }));
  }
  async loadLatest() {
    const conversation = this.getConversation();
    if (!conversation?.id) return;
    const generation = ++this.generation;
    this.hasOlder = false;
    this.hasNewer = false;
    const sequenceAtStart = this.realtimeSequence;
    const userId = String(this.getUser?.()?.id || "");
    const memoryKey = this.memoryCacheKey(conversation, userId);
    const remembered = memoryKey ? this.memoryTimelineCache.get(memoryKey) : void 0;
    let cached = Array.isArray(remembered) && remembered.length ? remembered : null;
    const cacheRead = Promise.resolve().then(() => this.offlineCache?.read?.(userId, conversation)).catch((error) => {
      this.logger?.warn?.("messages.offline_cache.read.failed", { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
      return [];
    });
    const serverRequest = Promise.resolve().then(() => this.repository.getLatest(conversation.id, { limit: this.pageSize })).then((value) => ({ kind: "result", value }), (error) => ({ kind: "error", error: error instanceof Error ? error : new Error(String(error)) }));
    let outcome = null;
    if (!cached) {
      let timer = null;
      try {
        const early = await Promise.race([
          cacheRead.then((rows2) => ({ kind: "cache", rows: rows2 })),
          serverRequest,
          new Promise((resolve) => {
            timer = setTimeout(() => resolve({ kind: "continue" }), 300);
          })
        ]);
        if (early.kind === "cache" && early.rows?.length) cached = early.rows;
        else if (early.kind === "result" || early.kind === "error") outcome = early;
      } finally {
        if (timer != null) clearTimeout(timer);
      }
    }
    if (cached?.length) {
      if (!this.isRequestCurrent(conversation, generation, userId)) return;
      this.setMessages(cached);
      this.hasOlder = cached.length >= this.pageSize;
      this.hasNewer = false;
      this.offlineFallback = false;
      this.rememberRows(conversation, cached, userId);
      this.rememberHistoryWindow(conversation, cached, { hasOlder: this.hasOlder, hasNewer: false }, userId);
      await this.render();
      void this.refreshCachedTimeline(conversation, generation, sequenceAtStart, userId, serverRequest).catch((error) => {
        this.logger?.warn?.("messages.timeline.background_refresh.failed", { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
      });
      return cached;
    }
    if (!outcome) {
      let timer = null;
      try {
        outcome = await Promise.race([serverRequest, new Promise((resolve) => {
          timer = setTimeout(() => resolve({ kind: "error", error: new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B \u0437\u0430 " + Math.round(this.requestTimeoutMs / 1e3) + " \u0441\u0435\u043A\u0443\u043D\u0434.") }), this.requestTimeoutMs);
        })]);
      } finally {
        if (timer != null) clearTimeout(timer);
      }
    }
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    const result = outcome?.kind === "result" ? outcome.value : { ok: false, error: outcome?.error instanceof Error ? outcome.error : new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438.") };
    if (!result?.ok) {
      if (!cached?.length) {
        let timer = null;
        try {
          const persisted = await Promise.race([cacheRead, new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), 1500);
          })]);
          if (persisted?.length) cached = persisted;
        } finally {
          if (timer != null) clearTimeout(timer);
        }
      }
      if (!this.isRequestCurrent(conversation, generation, userId)) return;
      if (!cached?.length) throw result.error;
      if (!this.isRequestCurrent(conversation, generation, userId)) return;
      this.setMessages(cached);
      this.hasOlder = cached.length >= this.pageSize;
      this.hasNewer = false;
      this.offlineFallback = true;
      this.rememberRows(conversation, cached, userId);
      this.rememberHistoryWindow(conversation, cached, { hasOlder: this.hasOlder, hasNewer: false }, userId);
      await this.render();
      return cached;
    }
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    this.offlineFallback = false;
    const rows = await this.mergeLocalRows(this.applyJournal(result.value, sequenceAtStart), conversation);
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    this.setMessages(rows);
    this.rememberRows(conversation, rows, userId);
    this.hasOlder = result.value.length === this.pageSize;
    this.hasNewer = false;
    this.rememberHistoryWindow(conversation, rows, { hasOlder: this.hasOlder, hasNewer: false }, userId);
    await this.render();
    void this.persistOfflineRows(rows, conversation, userId).catch((error) => {
      this.logger?.warn?.("messages.offline_cache.persist.failed", { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
    });
    return rows;
  }
  async loadAround(target) {
    const conversation = this.getConversation();
    if (!conversation?.id || !target?.id) return [];
    const generation = ++this.generation;
    const userId = String(this.getUser?.()?.id ?? "");
    this.hasOlder = false;
    const e2eDirect = conversation.type === "direct" && (conversation.is_secret === true || conversation.e2e_mode === "required");
    const e2ePrivateGroup = conversation.type === "group" && conversation.is_private === true && conversation.e2e_mode === "required";
    if (target._rimLocalOnly === true && (e2eDirect || e2ePrivateGroup) && typeof this.loadLocalMessages === "function") {
      const localRows = await this.loadLocalMessages(conversation, { limit: 5e3 });
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      const merged = mergeRimE2ETimelineMessages([], localRows || [], String(this.getUser?.()?.id || ""));
      const index = merged.findIndex((row) => String(row.id) === String(target.id));
      if (index < 0) return [];
      const halfWindow = Math.max(10, Math.floor(this.pageSize / 2));
      const rows2 = merged.slice(Math.max(0, index - halfWindow), Math.min(merged.length, index + halfWindow + 1));
      this.setMessages(rows2);
      this.hasOlder = false;
      this.hasNewer = false;
      this.rememberHistoryWindow(conversation, rows2, { hasOlder: false, hasNewer: false, anchorId: target.id }, userId);
      await this.render();
      return rows2;
    }
    const result = await this.repository.getAround(conversation.id, target, { limit: Math.max(10, Math.floor(this.pageSize / 2)) });
    if (!this.isRequestCurrent(conversation, generation, userId)) return [];
    if (!result.ok) throw result.error;
    const rows = await this.mergeLocalRows(result.value.rows || [], conversation);
    if (!this.isRequestCurrent(conversation, generation, userId)) return [];
    this.setMessages(rows);
    this.hasOlder = result.value.hasOlder === true;
    this.hasNewer = result.value.hasNewer === true;
    this.rememberHistoryWindow(conversation, rows, { hasOlder: this.hasOlder, hasNewer: this.hasNewer, anchorId: target.id }, userId);
    await this.render();
    void this.persistOfflineRows(rows, conversation, userId).catch((error) => {
      this.logger?.warn?.("messages.offline_cache.persist.failed", { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
    });
    return rows;
  }
  async loadOlder() {
    const conversation = this.getConversation();
    const conversationId = conversation?.id == null ? null : String(conversation.id);
    const rows = this.getMessages() || [];
    const cursor = messageCursor(rows.find((row) => !row?._rimLocalOnly));
    if (!conversation || !conversationId || !cursor || !this.hasOlder || this.loadingOlderConversationIds.has(conversationId)) return [];
    this.loadingOlderConversationIds.add(conversationId);
    const generation = this.generation;
    const userId = String(this.getUser?.()?.id ?? "");
    try {
      const result = await this.repository.getBefore(conversationId, cursor, { limit: this.pageSize });
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      if (!result.ok) throw result.error;
      const currentRows = this.getMessages() || rows;
      const existing = new Set(currentRows.map((row) => String(row.id)));
      const older = result.value.filter((row) => !existing.has(String(row.id)));
      const merged = await this.mergeLocalRows([...older, ...currentRows], conversation);
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      this.setMessages(merged);
      this.hasOlder = result.value.length === this.pageSize;
      this.rememberHistoryWindow(conversation, merged, { hasOlder: this.hasOlder, hasNewer: this.hasNewer }, userId);
      await this.render();
      void this.persistOfflineRows(merged, conversation, userId).catch((error) => {
        this.logger?.warn?.("messages.offline_cache.persist.failed", { conversationId, message: error instanceof Error ? error.message : String(error) });
      });
      return older;
    } finally {
      this.loadingOlderConversationIds.delete(conversationId);
    }
  }
  async loadNewer() {
    const conversation = this.getConversation();
    const conversationId = conversation?.id == null ? null : String(conversation.id);
    const rows = this.getMessages() || [];
    const serverRows = rows.filter((row) => row?._rimLocalOnly !== true);
    const cursor = messageCursor(serverRows.at(-1));
    if (!conversation || !conversationId || !cursor || !this.hasNewer || this.loadingNewerConversationIds.has(conversationId)) return [];
    this.loadingNewerConversationIds.add(conversationId);
    const generation = this.generation;
    const userId = String(this.getUser?.()?.id ?? "");
    try {
      const result = await this.repository.getAfter(conversationId, cursor, { limit: this.pageSize });
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      if (!result.ok) throw result.error;
      const currentRows = this.getMessages() || rows;
      const byId = new Map(currentRows.map((row) => [String(row.id), row]));
      for (const row of result.value) byId.set(String(row.id), { ...byId.get(String(row.id)), ...row });
      const merged = await this.mergeLocalRows([...byId.values()].sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime() || String(a.id).localeCompare(String(b.id))), conversation);
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      this.setMessages(merged);
      this.hasNewer = result.value.length === this.pageSize;
      this.rememberHistoryWindow(conversation, merged, { hasOlder: this.hasOlder, hasNewer: this.hasNewer }, userId);
      await this.render();
      void this.persistOfflineRows(merged, conversation, userId).catch((error) => this.logger?.warn?.("messages.offline_cache.persist.failed", { conversationId, message: error instanceof Error ? error.message : String(error) }));
      return result.value;
    } finally {
      this.loadingNewerConversationIds.delete(conversationId);
    }
  }
  async mergeLocalRows(serverRows, conversation = this.getConversation()) {
    const e2eDirect = conversation?.type === "direct" && (conversation?.is_secret === true || conversation?.e2e_mode === "required");
    const e2ePrivateGroup = conversation?.type === "group" && conversation?.is_private === true && conversation?.e2e_mode === "required";
    if (!(e2eDirect || e2ePrivateGroup) || typeof this.loadLocalMessages !== "function") return serverRows;
    try {
      const localRows = await this.loadLocalMessages(conversation);
      return mergeRimE2ETimelineMessages(serverRows, localRows || [], String(this.getUser?.()?.id || ""));
    } catch (error) {
      this.logger?.warn?.("e2e.timeline.local_history.unavailable", { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
      return serverRows;
    }
  }
  async refreshLocalMessages(conversationId = this.getConversation()?.id) {
    const conversation = this.getConversation();
    const generation = this.generation;
    const userId = String(this.getUser?.()?.id ?? "");
    const e2eDirect = conversation?.type === "direct" && (conversation?.is_secret === true || conversation?.e2e_mode === "required");
    const e2ePrivateGroup = conversation?.type === "group" && conversation?.is_private === true && conversation?.e2e_mode === "required";
    if (!conversation?.id || String(conversation.id) !== String(conversationId) || !(e2eDirect || e2ePrivateGroup)) return [];
    const merged = await this.mergeLocalRows(this.getMessages() || [], conversation);
    if (!this.isRequestCurrent(conversation, generation, userId) || String(conversation.id) !== String(conversationId)) return [];
    this.setMessages(merged);
    await this.render();
    return merged;
  }
  applyJournal(rows, afterSequence) {
    let next = rows;
    for (const entry of this.realtimeJournal) {
      if (entry.sequence > afterSequence) next = mergeMessageEvent(next, entry.payload);
    }
    return next;
  }
  async applyRealtime(payload) {
    const conversation = this.getConversation();
    if (!conversation?.id) return;
    const record = payload?.eventType === "DELETE" ? payload?.old : payload?.new;
    if (record?.conversation_id && String(record.conversation_id) !== String(conversation.id)) return;
    this.realtimeSequence++;
    this.realtimeJournal.push({ sequence: this.realtimeSequence, payload });
    if (this.realtimeJournal.length > 300) this.realtimeJournal.splice(0, this.realtimeJournal.length - 300);
    const rows = this.getMessages() || [];
    const next = mergeMessageEvent(rows, payload);
    if (next !== rows) {
      this.setMessages(next);
      this.rememberRows(conversation, next);
      await this.render();
    }
  }
  async subscribe({ force = false } = {}) {
    const conversation = this.getConversation();
    const userId = String(this.getUser?.()?.id ?? "");
    if (!conversation?.id || !force && this.channelId === String(conversation.id) && this.channelUserId === userId) return;
    const conversationId = String(conversation.id);
    const request = ++this.subscribeRequestSequence;
    await this.detachSubscription();
    if (request !== this.subscribeRequestSequence || String(this.getConversation()?.id) !== conversationId || String(this.getUser?.()?.id ?? "") !== userId) return;
    this.channelId = conversationId;
    this.channelUserId = userId;
    const subscriptionGeneration = this.subscriptionEpoch;
    this.channel = this.repository.client.channel(`rim-message-timeline-${conversation.id}`).on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: `conversation_id=eq.${conversation.id}` }, (payload) => {
      if (subscriptionGeneration !== this.subscriptionEpoch || this.channelId !== String(conversation.id) || this.channelUserId !== String(this.getUser?.()?.id ?? "")) return;
      this.applyRealtime(payload).catch((error) => this.logger?.warn?.("messages.realtime.apply.failed", { message: error instanceof Error ? error.message : String(error) }));
    }).subscribe((status) => {
      if (subscriptionGeneration !== this.subscriptionEpoch || this.channelId !== String(conversation.id) || this.channelUserId !== String(this.getUser?.()?.id ?? "")) return;
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") this.logger?.warn?.("messages.realtime.status", { status, conversationId: conversation.id });
      if (status === "SUBSCRIBED") this.catchUp(conversation.id, userId, subscriptionGeneration).catch((error) => this.logger?.warn?.("messages.realtime.catchup.failed", { message: error instanceof Error ? error.message : String(error) }));
    });
  }
  async catchUp(conversationId, userId = String(this.getUser?.()?.id ?? ""), expectedSubscriptionEpoch = this.subscriptionEpoch) {
    const isCurrent = () => expectedSubscriptionEpoch === this.subscriptionEpoch && String(this.getConversation()?.id) === String(conversationId) && String(this.getUser?.()?.id ?? "") === userId;
    if (!isCurrent()) return;
    const sequenceAtStart = this.realtimeSequence;
    const currentRows = this.getMessages() || [];
    const serverRows = currentRows.filter((row) => row?._rimLocalOnly !== true && row?._rimPending !== true && row?._rimOutboxPending !== true && row?._rimOptimisticId == null);
    let cursor = messageCursor(serverRows.at(-1));
    const latest = await this.repository.getLatest(conversationId, { limit: this.pageSize });
    if (!isCurrent()) return;
    if (!latest.ok) throw latest.error;
    const currentIds = serverRows.map((row) => row.id);
    const refreshedCurrent = await this.repository.getByIds(conversationId, currentIds);
    if (!isCurrent()) return;
    if (!refreshedCurrent.ok) throw refreshedCurrent.error;
    const fetched = [...latest.value, ...refreshedCurrent.value];
    let hasMore = false;
    if (cursor) {
      const maxCatchUpPages = 100;
      let page = 0;
      let exhausted = false;
      let cursorStalled = false;
      while (page < maxCatchUpPages) {
        const result = await this.repository.getAfter(conversationId, cursor, { limit: this.pageSize });
        if (!isCurrent()) return;
        if (!result.ok) throw result.error;
        if (!result.value.length) {
          exhausted = true;
          break;
        }
        fetched.push(...result.value);
        const nextCursor = messageCursor(result.value.at(-1));
        if (!nextCursor || nextCursor.id === cursor.id && nextCursor.created_at === cursor.created_at) {
          this.logger?.warn?.("messages.realtime.catchup.cursor_stalled", { conversationId, cursor });
          cursorStalled = true;
          break;
        }
        cursor = nextCursor;
        page += 1;
        if (result.value.length < this.pageSize) {
          exhausted = true;
          break;
        }
      }
      hasMore = cursorStalled || !exhausted && page >= maxCatchUpPages;
    }
    const byId = new Map(currentRows.map((row) => [String(row.id), row]));
    for (const row of fetched) byId.set(String(row.id), { ...byId.get(String(row.id)), ...row });
    const merged = [...byId.values()].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || String(a.id).localeCompare(String(b.id)));
    const withLocal = await this.mergeLocalRows(this.applyJournal(merged, sequenceAtStart), this.getConversation());
    if (!isCurrent()) return;
    this.setMessages(withLocal);
    this.hasOlder = this.hasOlder || latest.value.length === this.pageSize;
    this.hasNewer = hasMore;
    this.rememberRows(this.getConversation(), withLocal);
    this.rememberHistoryWindow(this.getConversation(), withLocal, { hasOlder: this.hasOlder, hasNewer: this.hasNewer }, userId);
    await this.render();
  }
  async detachSubscription() {
    this.subscriptionEpoch++;
    const channel = this.channel;
    this.channel = null;
    this.channelId = null;
    this.channelUserId = null;
    if (channel) {
      const previous = this.detachPromise;
      this.detachPromise = previous.catch(() => {
      }).then(async () => {
        try {
          await this.repository.client.removeChannel(channel);
        } catch (error) {
          this.logger?.warn?.("messages.realtime.dispose.failed", { message: error instanceof Error ? error.message : String(error) });
        }
      });
    }
    await this.detachPromise;
  }
  async unsubscribe() {
    this.generation++;
    this.subscribeRequestSequence++;
    await this.detachSubscription();
  }
}
export {
  MessageTimelineController
};
