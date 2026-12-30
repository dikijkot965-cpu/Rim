import { messageCursor, mergeMessageEvent } from '../infrastructure/supabase/message-repository.ts';
import type { MessageCursor, MessageEventPayload, MessageRepositoryClient, MessageRow } from '../infrastructure/supabase/message-repository.ts';
import { mergeRimE2ETimelineMessages } from '../security/e2e/e2e-timeline-adapter.js';

export interface TimelineMessage extends MessageRow { readonly _rimLocalOnly?: boolean }
export interface TimelineConversation { readonly id: string; readonly type?: string; readonly is_secret?: boolean; readonly is_private?: boolean; readonly e2e_mode?: string; readonly [field: string]: unknown }
export interface TimelineUser { readonly id?: string | number }
export interface TimelineLogger { warn?: (event: string, context?: Record<string, unknown>) => void }
export interface TimelineHistoryWindow { readonly id: string; readonly startCursor: MessageCursor | null; readonly endCursor: MessageCursor | null; readonly hasOlder: boolean; readonly hasNewer: boolean; readonly rows: TimelineMessage[]; readonly updatedAt: number }
export interface TimelineHistoryWindowOptions { readonly hasOlder?: boolean; readonly hasNewer?: boolean; readonly anchorId?: string | number | null }
export type TimelineResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error };
export interface TimelineMessageWindow { readonly rows: TimelineMessage[]; readonly hasOlder: boolean; readonly hasNewer: boolean }
export interface TimelineRealtimeChannel {
  on(event: string, filter: Record<string, string>, handler: (payload: MessageEventPayload) => void): TimelineRealtimeChannel;
  subscribe(handler: (status: string) => void): TimelineRealtimeChannel;
}
export interface TimelineRealtimeClient { channel(topic: string): TimelineRealtimeChannel; removeChannel(channel: TimelineRealtimeChannel): Promise<unknown> }
export interface TimelineOfflineCache {
  read(userId: string, conversation: TimelineConversation): Promise<TimelineMessage[] | null | undefined>;
  write(userId: string, conversation: TimelineConversation, rows: TimelineMessage[]): Promise<boolean>;
}
export interface TimelineRepository {
  readonly client: MessageRepositoryClient & TimelineRealtimeClient;
  getLatest(conversationId: string, options?: { readonly limit?: number }): Promise<TimelineResult<TimelineMessage[]>>;
  getBefore(conversationId: string, cursor: MessageCursor | null, options?: { readonly limit?: number }): Promise<TimelineResult<TimelineMessage[]>>;
  getAfter(conversationId: string, cursor: MessageCursor | null, options?: { readonly limit?: number }): Promise<TimelineResult<TimelineMessage[]>>;
  getByIds(conversationId: string, messageIds: readonly (string | number)[]): Promise<TimelineResult<TimelineMessage[]>>;
  getAround(conversationId: string, target: TimelineMessage, options?: { readonly limit?: number }): Promise<TimelineResult<TimelineMessageWindow>>;
}
export interface MessageTimelineOptions {
  readonly repository: TimelineRepository; readonly getConversation: () => TimelineConversation | null | undefined;
  readonly getMessages: () => TimelineMessage[]; readonly setMessages: (rows: TimelineMessage[]) => void;
  readonly render: () => Promise<void> | void; readonly logger?: TimelineLogger | null; readonly pageSize?: number;
  readonly documentRef?: Document;
  readonly loadLocalMessages?: ((conversation: TimelineConversation, options?: { readonly limit?: number }) => Promise<readonly unknown[]>) | null;
  readonly getUser?: (() => TimelineUser | null | undefined) | null; readonly offlineCache?: TimelineOfflineCache | null;
  readonly requestTimeoutMs?: number;
}
type TimelineServerOutcome = { readonly kind: 'result'; readonly value: TimelineResult<TimelineMessage[]> } | { readonly kind: 'error'; readonly error: Error };

export class MessageTimelineController {

  declare repository: TimelineRepository;
  declare getConversation: () => TimelineConversation | null | undefined;
  declare getMessages: () => TimelineMessage[];
  declare setMessages: (rows: TimelineMessage[]) => void;
  declare render: () => Promise<void> | void;
  declare logger: TimelineLogger | null | undefined;
  declare pageSize: number; declare documentRef: Document | undefined;
  declare loadLocalMessages: MessageTimelineOptions['loadLocalMessages'] | null;
  declare getUser: MessageTimelineOptions['getUser'] | null;
  declare offlineCache: TimelineOfflineCache | null; declare requestTimeoutMs: number;
  declare offlineFallback: boolean; declare channel: TimelineRealtimeChannel | null;
  declare channelId: string | null; declare channelUserId: string | null | undefined;
  declare detachPromise: Promise<void>; declare subscribeRequestSequence: number;
  declare generation: number; declare subscriptionEpoch: number;
  declare hasOlder: boolean; declare hasNewer: boolean;
  declare historyWindows: Map<string, TimelineHistoryWindow[]>;
  declare activeHistoryWindowIds: Map<string, string>;
  declare loadingOlderConversationIds: Set<string>; declare loadingNewerConversationIds: Set<string>;
  declare realtimeSequence: number;
  declare realtimeJournal: Array<{ sequence: number; payload: MessageEventPayload }>;
  declare memoryTimelineCache: Map<string, TimelineMessage[]>;

  constructor({ repository, getConversation, getMessages, setMessages, render, logger, pageSize = 50, documentRef = globalThis.document, loadLocalMessages = null, getUser = null, offlineCache = null, requestTimeoutMs = 15000 }: MessageTimelineOptions) {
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
    this.requestTimeoutMs = Math.max(100, Math.min(30000, Number(requestTimeoutMs) || 15000));
    this.offlineFallback = false;
    this.channel = null;
    this.channelId = null;
    this.detachPromise = Promise.resolve();
    this.subscribeRequestSequence = 0;
    this.generation = 0;
    this.subscriptionEpoch = 0;
    this.hasOlder = false;
    this.hasNewer = false;
    this.historyWindows = new Map();
    this.activeHistoryWindowIds = new Map();
    this.loadingOlderConversationIds = new Set();
    this.loadingNewerConversationIds = new Set();
    this.realtimeSequence = 0;
    this.realtimeJournal = [];
    this.memoryTimelineCache = new Map();
  }

  memoryCacheKey(conversation: TimelineConversation | null | undefined, userId: string | number | undefined = this.getUser?.()?.id): string | null {
    return userId && conversation?.id ? String(userId) + ':' + String(conversation.id) : null;
  }

  rememberRows(conversation: TimelineConversation | null | undefined, rows: TimelineMessage[], userId: string | number | undefined = this.getUser?.()?.id): void {
    const key = this.memoryCacheKey(conversation, userId);
    if (!key || !Array.isArray(rows)) return;
    this.memoryTimelineCache.delete(key);
    this.memoryTimelineCache.set(key, rows.slice(-Math.max(this.pageSize, 50)));
    while (this.memoryTimelineCache.size > 80) {
      const oldestKey = this.memoryTimelineCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.memoryTimelineCache.delete(oldestKey);
    }
  }

  clearMemoryCache() { this.memoryTimelineCache.clear(); }

  historyWindowKey(conversation: TimelineConversation | null | undefined, userId: string | number | undefined = this.getUser?.()?.id): string | null {
    return userId && conversation?.id ? String(userId) + ':' + String(conversation.id) : null;
  }

  activeHistoryWindow(conversation: TimelineConversation | null | undefined = this.getConversation(), userId: string | number | undefined = this.getUser?.()?.id): TimelineHistoryWindow | null {
    const key = this.historyWindowKey(conversation, userId);
    if (!key) return null;
    const activeId = this.activeHistoryWindowIds.get(key);
    return (this.historyWindows.get(key) || []).find(window => window.id === activeId) || null;
  }

  rememberHistoryWindow(conversation: TimelineConversation | null | undefined, rows: TimelineMessage[], { hasOlder = false, hasNewer = false, anchorId = null }: TimelineHistoryWindowOptions = {}, userId: string | number | undefined = this.getUser?.()?.id): TimelineHistoryWindow | null {
    const key = this.historyWindowKey(conversation, userId);
    if (!key || !Array.isArray(rows) || !rows.length) return null;
    const ordered = rows.slice().sort((a, b) =>
      new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime() ||
      String(a.id).localeCompare(String(b.id)));
    const serverRows = ordered.filter(row => row?._rimLocalOnly !== true);
    const first = serverRows[0] || ordered[0];
    const last = serverRows.at(-1) || ordered.at(-1);
    if (!first || !last) return null;
    const startCursor = messageCursor(first);
    const endCursor = messageCursor(last);
    const compare = (a: MessageCursor | null, b: MessageCursor | null): number => {
      if (!a || !b) return 0;
      const delta = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return delta || String(a.id).localeCompare(String(b.id));
    };
    const overlaps = (left: TimelineHistoryWindow, right: TimelineHistoryWindow): boolean => !left.startCursor || !left.endCursor || !right.startCursor || !right.endCursor ||
      (compare(left.endCursor, right.startCursor) >= 0 && compare(right.endCursor, left.startCursor) >= 0);
    const incoming = {
      id: String(anchorId || `window:${startCursor?.id || first.id}:${endCursor?.id || last.id}`),
      startCursor, endCursor, hasOlder: hasOlder === true, hasNewer: hasNewer === true,
      rows: ordered, updatedAt: Date.now()
    };
    const windows = (this.historyWindows.get(key) || []).slice();
    const overlapIndex = windows.findIndex(window => overlaps(window, incoming));
    let active = incoming;
    if (overlapIndex >= 0) {
      const previous = windows[overlapIndex];
      const byId = new Map([...previous.rows, ...incoming.rows].map(row => [String(row.id), row]));
      const mergedRows = [...byId.values()].sort((a, b) =>
        new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime() ||
        String(a.id).localeCompare(String(b.id)));
      const startOrder = compare(incoming.startCursor, previous.startCursor);
      const endOrder = compare(incoming.endCursor, previous.endCursor);
      active = {
        ...previous,
        startCursor: startOrder < 0 ? incoming.startCursor : previous.startCursor,
        endCursor: endOrder > 0 ? incoming.endCursor : previous.endCursor,
        hasOlder: startOrder < 0 ? incoming.hasOlder : startOrder === 0 ? previous.hasOlder || incoming.hasOlder : previous.hasOlder,
        hasNewer: endOrder > 0 ? incoming.hasNewer : endOrder === 0 ? previous.hasNewer || incoming.hasNewer : previous.hasNewer,
        rows: mergedRows, updatedAt: Date.now()
      };
      windows[overlapIndex] = active;
    } else {
      windows.push(incoming);
    }
    while (windows.length > 20) {
      const removable = windows.findIndex(window => window.id !== active.id);
      if (removable < 0) break;
      windows.splice(removable, 1);
    }
    this.historyWindows.set(key, windows);
    this.activeHistoryWindowIds.set(key, active.id);
    this.hasOlder = active.hasOlder;
    this.hasNewer = active.hasNewer;
    return active;
  }

  isRequestCurrent(conversation: TimelineConversation, generation: number, userId: string): boolean {
    return generation === this.generation
      && String(this.getConversation()?.id ?? '') === String(conversation?.id ?? '')
      && String(this.getUser?.()?.id ?? '') === String(userId ?? '');
  }

  get loadingOlder(): boolean {
    const activeId = this.getConversation()?.id;
    return activeId != null && this.loadingOlderConversationIds.has(String(activeId));
  }

  async persistOfflineRows(rows: TimelineMessage[], conversation: TimelineConversation | null | undefined = this.getConversation(), expectedUserId: string | number | undefined = this.getUser?.()?.id): Promise<boolean> {
    if (!this.offlineCache || !conversation?.id || (conversation.type !== 'direct' && conversation.type !== 'group') || conversation.is_secret === true || conversation.e2e_mode !== 'off') return false;
    const userId = String(expectedUserId ?? '');
    if (!userId || String(this.getUser?.()?.id ?? '') !== userId) return false;
    const existing = await this.offlineCache.read(userId, conversation);
    // The cache is account-scoped. Never persist rows into a different
    // account's namespace if an auth transition happens during IndexedDB IO.
    if (String(this.getUser?.()?.id ?? '') !== userId) return false;
    const byId = new Map();
    for (const row of [...(existing || []), ...(rows || [])]) {
      if (row?.id != null) byId.set(String(row.id), row);
    }
    const merged = [...byId.values()].sort((left, right) => {
      const a = Date.parse(left?.created_at || '') || 0;
      const b = Date.parse(right?.created_at || '') || 0;
      return a - b;
    });
    return this.offlineCache.write(userId, conversation, merged);
  }

  async refreshCachedTimeline(conversation: TimelineConversation, generation: number, sequenceAtStart: number, userId: string, serverRequest: Promise<TimelineServerOutcome>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let outcome: TimelineServerOutcome;
    try {
      outcome = await Promise.race([serverRequest, new Promise<{ kind: 'error'; error: Error }>(resolve => {
        timer = setTimeout(() => resolve({ kind: 'error', error: new Error('Сервер переписок не ответил за ' + Math.round(this.requestTimeoutMs / 1000) + ' секунд.') }), this.requestTimeoutMs);
      })]);
    } finally { if (timer != null) clearTimeout(timer); }
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    const result: TimelineResult<TimelineMessage[]> = outcome.kind === 'result' ? outcome.value : { ok: false, error: outcome.error };
    if (!result?.ok) {
      this.offlineFallback = true;
      this.logger?.warn?.('messages.timeline.refresh.failed', { conversationId: conversation.id, message: result.error?.message || String(result.error) });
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
    void this.persistOfflineRows(rows, conversation, userId).catch(error => this.logger?.warn?.('messages.offline_cache.persist.failed', { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) }));
  }

  async loadLatest(): Promise<TimelineMessage[] | undefined> {
    const conversation = this.getConversation();
    if (!conversation?.id) return;
    const generation = ++this.generation;
    // A history request for the previous chat may still be in flight. It must not
    // lock pagination for the newly selected conversation.
    this.hasOlder = false;
    this.hasNewer = false;
    const sequenceAtStart = this.realtimeSequence;
    const userId = String(this.getUser?.()?.id || '');
    const memoryKey = this.memoryCacheKey(conversation, userId);
    const remembered = memoryKey ? this.memoryTimelineCache.get(memoryKey) : undefined;
    let cached = Array.isArray(remembered) && remembered.length ? remembered : null;
    const cacheRead: Promise<TimelineMessage[] | null | undefined> = Promise.resolve().then(() => this.offlineCache?.read?.(userId, conversation)).catch(error => {
      this.logger?.warn?.('messages.offline_cache.read.failed', { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
      return [];
    });
    const serverRequest: Promise<TimelineServerOutcome> = Promise.resolve().then(() => this.repository.getLatest(conversation.id, { limit: this.pageSize }))
      .then(value => ({ kind: 'result' as const, value }), error => ({ kind: 'error' as const, error: error instanceof Error ? error : new Error(String(error)) }));
    let outcome: TimelineServerOutcome | null = null;
    if (!cached) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        const early: TimelineServerOutcome | { kind: 'cache'; rows: TimelineMessage[] | null | undefined } | { kind: 'continue' } = await Promise.race([
          cacheRead.then(rows => ({ kind: 'cache' as const, rows })),
          serverRequest,
          new Promise<{ kind: 'continue' }>(resolve => { timer = setTimeout(() => resolve({ kind: 'continue' }), 300); })
        ]);
        if (early.kind === 'cache' && early.rows?.length) cached = early.rows;
        else if (early.kind === 'result' || early.kind === 'error') outcome = early;
      } finally { if (timer != null) clearTimeout(timer); }
    }
    if (cached?.length) {
      if (!this.isRequestCurrent(conversation, generation, userId)) return;
      this.setMessages(cached); this.hasOlder = cached.length >= this.pageSize; this.hasNewer = false; this.offlineFallback = false;
      this.rememberRows(conversation, cached, userId);
      this.rememberHistoryWindow(conversation, cached, { hasOlder: this.hasOlder, hasNewer: false }, userId);
      await this.render();
      // Do not hold the conversation-open flow for a network refresh once a
      // usable snapshot is visible. The server result reconciles in the background.
      void this.refreshCachedTimeline(conversation, generation, sequenceAtStart, userId, serverRequest).catch(error => {
        this.logger?.warn?.('messages.timeline.background_refresh.failed', { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
      });
      return cached;
    }
    if (!outcome) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        outcome = await Promise.race([serverRequest, new Promise<{ kind: 'error'; error: Error }>(resolve => {
          timer = setTimeout(() => resolve({ kind: 'error', error: new Error('Сервер переписок не ответил за ' + Math.round(this.requestTimeoutMs / 1000) + ' секунд.') }), this.requestTimeoutMs);
        })]);
      } finally { if (timer != null) clearTimeout(timer); }
    }
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    const result: TimelineResult<TimelineMessage[]> = outcome?.kind === 'result' ? outcome.value : { ok: false, error: outcome?.error instanceof Error ? outcome.error : new Error('Не удалось получить историю переписки.') };
    if (!result?.ok) {
      if (!cached?.length) {
        let timer = null;
        try {
          const persisted = await Promise.race([cacheRead, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 1500); })]);
          if (persisted?.length) cached = persisted;
        } finally { if (timer != null) clearTimeout(timer); }
      }
      if (!this.isRequestCurrent(conversation, generation, userId)) return;
      if (!cached?.length) throw result.error;
      if (!this.isRequestCurrent(conversation, generation, userId)) return;
      this.setMessages(cached); this.hasOlder = cached.length >= this.pageSize; this.hasNewer = false; this.offlineFallback = true;
      this.rememberRows(conversation, cached, userId);
      this.rememberHistoryWindow(conversation, cached, { hasOlder: this.hasOlder, hasNewer: false }, userId);
      await this.render();
      return cached;
    }
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    this.offlineFallback = false;
    const rows = await this.mergeLocalRows(this.applyJournal(result.value, sequenceAtStart), conversation);
    if (!this.isRequestCurrent(conversation, generation, userId)) return;
    this.setMessages(rows); this.rememberRows(conversation, rows, userId);
    this.hasOlder = result.value.length === this.pageSize;
    this.hasNewer = false;
    this.rememberHistoryWindow(conversation, rows, { hasOlder: this.hasOlder, hasNewer: false }, userId);
    await this.render();
    // Offline cache is an optimization, never a prerequisite for showing server history.
    // A stalled IndexedDB transaction must not leave the chat on its loading screen.
    void this.persistOfflineRows(rows, conversation, userId).catch(error => {
      this.logger?.warn?.('messages.offline_cache.persist.failed', { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
    });
    return rows;
  }

  async loadAround(target: TimelineMessage): Promise<TimelineMessage[]> {
    const conversation = this.getConversation();
    if (!conversation?.id || !target?.id) return [];
    const generation = ++this.generation;
    const userId = String(this.getUser?.()?.id ?? '');
    this.hasOlder = false;
    const e2eDirect = conversation.type === 'direct' && (conversation.is_secret === true || conversation.e2e_mode === 'required');
    const e2ePrivateGroup = conversation.type === 'group' && conversation.is_private === true && conversation.e2e_mode === 'required';
    if (target._rimLocalOnly === true && (e2eDirect || e2ePrivateGroup) && typeof this.loadLocalMessages === 'function') {
      const localRows = await this.loadLocalMessages(conversation, { limit: 5000 });
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      const merged = mergeRimE2ETimelineMessages([], localRows || [], String(this.getUser?.()?.id || ''));
      const index = merged.findIndex(row => String(row.id) === String(target.id));
      if (index < 0) return [];
      const halfWindow = Math.max(10, Math.floor(this.pageSize / 2));
      const rows = merged.slice(Math.max(0, index - halfWindow), Math.min(merged.length, index + halfWindow + 1));
      this.setMessages(rows);
      this.hasOlder = false;
      this.hasNewer = false;
      this.rememberHistoryWindow(conversation, rows, { hasOlder: false, hasNewer: false, anchorId: target.id }, userId);
      await this.render();
      return rows;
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
    void this.persistOfflineRows(rows, conversation, userId).catch(error => {
      this.logger?.warn?.('messages.offline_cache.persist.failed', { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
    });
    return rows;
  }

  async loadOlder(): Promise<TimelineMessage[]> {
    const conversation = this.getConversation();
    const conversationId = conversation?.id == null ? null : String(conversation.id);
    const rows = this.getMessages() || [];
    // Local E2E IDs are not Supabase chat_messages cursors. Paginate using
    // the oldest server-backed row only.
    const cursor = messageCursor(rows.find(row => !row?._rimLocalOnly));
    if (!conversation || !conversationId || !cursor || !this.hasOlder || this.loadingOlderConversationIds.has(conversationId)) return [];

    this.loadingOlderConversationIds.add(conversationId);
    const generation = this.generation;
    const userId = String(this.getUser?.()?.id ?? '');
    // MessageListRenderer owns scroll anchoring across timeline DOM updates.
    // Do not also apply a scrollHeight delta here: that would correct the same
    // prepend twice and move the reader away from the visible message.
    try {
      const result = await this.repository.getBefore(conversationId, cursor, { limit: this.pageSize });
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      if (!result.ok) throw result.error;
      // Re-read after the await: Realtime may have changed the timeline while the older page was loading.
      const currentRows = this.getMessages() || rows;
      const existing = new Set(currentRows.map(row => String(row.id)));
      const older = result.value.filter(row => !existing.has(String(row.id)));
      const merged = await this.mergeLocalRows([...older, ...currentRows], conversation);
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      this.setMessages(merged);
      this.hasOlder = result.value.length === this.pageSize;
      this.rememberHistoryWindow(conversation, merged, { hasOlder: this.hasOlder, hasNewer: this.hasNewer }, userId);
      await this.render();
      void this.persistOfflineRows(merged, conversation, userId).catch(error => {
        this.logger?.warn?.('messages.offline_cache.persist.failed', { conversationId, message: error instanceof Error ? error.message : String(error) });
      });
      return older;
    } finally {
      this.loadingOlderConversationIds.delete(conversationId);
    }
  }

  async loadNewer(): Promise<TimelineMessage[]> {
    const conversation = this.getConversation();
    const conversationId = conversation?.id == null ? null : String(conversation.id);
    const rows = this.getMessages() || [];
    const serverRows = rows.filter(row => row?._rimLocalOnly !== true);
    const cursor = messageCursor(serverRows.at(-1));
    if (!conversation || !conversationId || !cursor || !this.hasNewer || this.loadingNewerConversationIds.has(conversationId)) return [];
    this.loadingNewerConversationIds.add(conversationId);
    const generation = this.generation;
    const userId = String(this.getUser?.()?.id ?? '');
    // Appending is incremental in MessageListRenderer and must not be
    // followed by a second scroll-height correction in the controller.
    try {
      const result = await this.repository.getAfter(conversationId, cursor, { limit: this.pageSize });
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      if (!result.ok) throw result.error;
      const currentRows = this.getMessages() || rows;
      const byId = new Map(currentRows.map(row => [String(row.id), row]));
      for (const row of result.value) byId.set(String(row.id), { ...byId.get(String(row.id)), ...row });
      const merged = await this.mergeLocalRows([...byId.values()].sort((a, b) =>
        new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime() ||
        String(a.id).localeCompare(String(b.id))), conversation);
      if (!this.isRequestCurrent(conversation, generation, userId)) return [];
      this.setMessages(merged);
      this.hasNewer = result.value.length === this.pageSize;
      this.rememberHistoryWindow(conversation, merged, { hasOlder: this.hasOlder, hasNewer: this.hasNewer }, userId);
      await this.render();
      void this.persistOfflineRows(merged, conversation, userId).catch(error =>
        this.logger?.warn?.('messages.offline_cache.persist.failed', { conversationId, message: error instanceof Error ? error.message : String(error) }));
      return result.value;
    } finally {
      this.loadingNewerConversationIds.delete(conversationId);
    }
  }

  async mergeLocalRows(serverRows: TimelineMessage[], conversation: TimelineConversation | null | undefined = this.getConversation()): Promise<TimelineMessage[]> {
    const e2eDirect = conversation?.type === 'direct' && (conversation?.is_secret === true || conversation?.e2e_mode === 'required');
    const e2ePrivateGroup = conversation?.type === 'group' && conversation?.is_private === true && conversation?.e2e_mode === 'required';
    if (!(e2eDirect || e2ePrivateGroup) || typeof this.loadLocalMessages !== 'function') return serverRows;
    try {
      const localRows = await this.loadLocalMessages(conversation);
      return mergeRimE2ETimelineMessages(serverRows, localRows || [], String(this.getUser?.()?.id || ''));
    } catch (error) {
      // A local E2E database failure must not prevent legacy/server history
      // from rendering. It is logged distinctly and never falls back to plaintext.
      this.logger?.warn?.('e2e.timeline.local_history.unavailable', { conversationId: conversation.id, message: error instanceof Error ? error.message : String(error) });
      return serverRows;
    }
  }

  async refreshLocalMessages(conversationId: string | undefined = this.getConversation()?.id): Promise<TimelineMessage[]> {
    const conversation = this.getConversation();
    const generation = this.generation;
    const userId = String(this.getUser?.()?.id ?? '');
    const e2eDirect = conversation?.type === 'direct' && (conversation?.is_secret === true || conversation?.e2e_mode === 'required');
    const e2ePrivateGroup = conversation?.type === 'group' && conversation?.is_private === true && conversation?.e2e_mode === 'required';
    if (!conversation?.id || String(conversation.id) !== String(conversationId) || !(e2eDirect || e2ePrivateGroup)) return [];
    const merged = await this.mergeLocalRows(this.getMessages() || [], conversation);
    if (!this.isRequestCurrent(conversation, generation, userId) || String(conversation.id) !== String(conversationId)) return [];
    this.setMessages(merged);
    await this.render();
    return merged;
  }

  applyJournal(rows: TimelineMessage[], afterSequence: number): TimelineMessage[] {
    let next = rows;
    for (const entry of this.realtimeJournal) {
      if (entry.sequence > afterSequence) next = mergeMessageEvent(next, entry.payload) as TimelineMessage[];
    }
    return next;
  }

  async applyRealtime(payload: MessageEventPayload): Promise<void> {
    const conversation = this.getConversation();
    if (!conversation?.id) return;
    const record = payload?.eventType === 'DELETE' ? payload?.old : payload?.new;
    if (record?.conversation_id && String(record.conversation_id) !== String(conversation.id)) return;
    this.realtimeSequence++;
    this.realtimeJournal.push({ sequence: this.realtimeSequence, payload });
    if (this.realtimeJournal.length > 300) this.realtimeJournal.splice(0, this.realtimeJournal.length - 300);
    const rows = this.getMessages() || [];
    const next = mergeMessageEvent(rows, payload) as TimelineMessage[];
    if (next !== rows) {
      this.setMessages(next);
      this.rememberRows(conversation, next);
      await this.render();
    }
  }

  async subscribe({ force = false }: { readonly force?: boolean } = {}): Promise<void> {
    const conversation = this.getConversation();
    const userId = String(this.getUser?.()?.id ?? '');
    if (!conversation?.id || (!force && this.channelId === String(conversation.id) && this.channelUserId === userId)) return;
    const conversationId = String(conversation.id);
    const request = ++this.subscribeRequestSequence;
    await this.detachSubscription();
    // A newer navigation or account switch may have won while the previous
    // channel was being removed. Bind only the still-current account/chat pair.
    if (request !== this.subscribeRequestSequence
      || String(this.getConversation()?.id) !== conversationId
      || String(this.getUser?.()?.id ?? '') !== userId) return;
    this.channelId = conversationId;
    this.channelUserId = userId;
    const subscriptionGeneration = this.subscriptionEpoch;
    this.channel = this.repository.client.channel(`rim-message-timeline-${conversation.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${conversation.id}` }, payload => {
        if (subscriptionGeneration !== this.subscriptionEpoch || this.channelId !== String(conversation.id)
          || this.channelUserId !== String(this.getUser?.()?.id ?? '')) return;
        this.applyRealtime(payload).catch(error => this.logger?.warn?.('messages.realtime.apply.failed', { message: error instanceof Error ? error.message : String(error) }));
      })
      .subscribe(status => {
        if (subscriptionGeneration !== this.subscriptionEpoch || this.channelId !== String(conversation.id)
          || this.channelUserId !== String(this.getUser?.()?.id ?? '')) return;
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') this.logger?.warn?.('messages.realtime.status', { status, conversationId: conversation.id });
        if (status === 'SUBSCRIBED') this.catchUp(conversation.id, userId, subscriptionGeneration).catch(error => this.logger?.warn?.('messages.realtime.catchup.failed', { message: error instanceof Error ? error.message : String(error) }));
      });
  }

  async catchUp(conversationId: string, userId: string = String(this.getUser?.()?.id ?? ''), expectedSubscriptionEpoch: number = this.subscriptionEpoch): Promise<void> {
    const isCurrent = () => expectedSubscriptionEpoch === this.subscriptionEpoch
      && String(this.getConversation()?.id) === String(conversationId)
      && String(this.getUser?.()?.id ?? '') === userId;
    if (!isCurrent()) return;

    const sequenceAtStart = this.realtimeSequence;
    const currentRows = this.getMessages() || [];
    const serverRows = currentRows.filter(row => row?._rimLocalOnly !== true && row?._rimPending !== true && row?._rimOutboxPending !== true && row?._rimOptimisticId == null);
    let cursor = messageCursor(serverRows.at(-1));
    const latest = await this.repository.getLatest(conversationId, { limit: this.pageSize });
    if (!isCurrent()) return;
    if (!latest.ok) throw latest.error;

    // getLatest refreshes the newest window (including edits); getAfter fills
    // every gap since the last visible server-backed message. A single latest
    // page is not sufficient after a long offline period.
    const currentIds = serverRows.map(row => row.id);
    const refreshedCurrent = await this.repository.getByIds(conversationId, currentIds);
    if (!isCurrent()) return;
    if (!refreshedCurrent.ok) throw refreshedCurrent.error;
    const fetched: TimelineMessage[] = [...latest.value, ...refreshedCurrent.value];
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
        if (!result.value.length) { exhausted = true; break; }
        fetched.push(...result.value);
        const nextCursor = messageCursor(result.value.at(-1));
        if (!nextCursor || (nextCursor.id === cursor.id && nextCursor.created_at === cursor.created_at)) {
          this.logger?.warn?.('messages.realtime.catchup.cursor_stalled', { conversationId, cursor });
          cursorStalled = true;
          break;
        }
        cursor = nextCursor;
        page += 1;
        if (result.value.length < this.pageSize) { exhausted = true; break; }
      }
      hasMore = cursorStalled || (!exhausted && page >= maxCatchUpPages);
    }

    const byId = new Map(currentRows.map(row => [String(row.id), row]));
    for (const row of fetched) byId.set(String(row.id), { ...byId.get(String(row.id)), ...row });
    const merged = [...byId.values()].sort((a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      || String(a.id).localeCompare(String(b.id)));
    const withLocal = await this.mergeLocalRows(this.applyJournal(merged, sequenceAtStart), this.getConversation());
    if (!isCurrent()) return;
    this.setMessages(withLocal);
    this.hasOlder = this.hasOlder || latest.value.length === this.pageSize;
    this.hasNewer = hasMore;
    this.rememberRows(this.getConversation(), withLocal);
    this.rememberHistoryWindow(this.getConversation(), withLocal, { hasOlder: this.hasOlder, hasNewer: this.hasNewer }, userId);
    await this.render();
  }

  async detachSubscription(): Promise<void> {
    this.subscriptionEpoch++;
    const channel = this.channel;
    this.channel = null;
    this.channelId = null;
    this.channelUserId = null;

    // Teardown is serialized. A second open of the same DM must not create a
    // new channel with the same topic while the previous removeChannel is still
    // pending; Supabase Realtime can otherwise race old/new channel lifecycles.
    if (channel) {
      const previous = this.detachPromise;
      this.detachPromise = previous.catch(() => {}).then(async () => {
        try { await this.repository.client.removeChannel(channel); }
        catch (error) {
          this.logger?.warn?.('messages.realtime.dispose.failed', { message: error instanceof Error ? error.message : String(error) });
        }
      });
    }
    await this.detachPromise;
  }

  async unsubscribe(): Promise<void> {
    this.generation++;
    this.subscribeRequestSequence++;
    await this.detachSubscription();
  }
}
