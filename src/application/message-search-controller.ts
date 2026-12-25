import { escapeHtml } from '../core/html.js';

export interface MessageSearchConversation {
  readonly id: string | number;
  readonly is_secret?: boolean;
  readonly e2e_mode?: string;
}
export interface MessageSearchRow {
  readonly id?: unknown;
  readonly messageId?: unknown;
  readonly conversation_id?: unknown;
  readonly conversationId?: unknown;
  readonly created_at?: string;
  readonly timestamp?: number;
  readonly body?: string | null;
  readonly _rimLocalOnly?: boolean;
}
export interface MessageSearchRepositoryPort {
  searchInConversation(
    conversationId: string | number,
    query: string,
    options: { readonly limit: number }
  ): Promise<{ readonly ok: boolean; readonly value?: readonly MessageSearchRow[]; readonly error?: Error }>;
}
export interface MessageSearchE2EStorePort {
  searchConversation(
    conversationId: string | number,
    query: string,
    options: { readonly limit: number }
  ): Promise<readonly MessageSearchRow[]>;
}
export interface MessageSearchTimelinePort {
  loadAround(target: MessageSearchRow & { readonly conversation_id: string; readonly created_at: string }): Promise<unknown>;
}
interface SearchWindowPort {
  toast?(message: string): void;
  CSS?: { escape?(value: string): string };
}
interface SearchLoggerPort {
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface MessageSearchControllerOptions {
  readonly repository: MessageSearchRepositoryPort;
  readonly e2eMessageStore?: MessageSearchE2EStorePort | null;
  readonly getConversation: () => MessageSearchConversation | null | undefined;
  readonly timeline: MessageSearchTimelinePort;
  readonly documentRef?: Document;
  readonly windowRef?: SearchWindowPort;
  readonly logger?: SearchLoggerPort | null;
}
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Searches one conversation; E2E plaintext matching stays on the current device. */
export class MessageSearchController {
  private readonly repository: MessageSearchRepositoryPort;
  private readonly e2eMessageStore: MessageSearchE2EStorePort | null;
  private readonly getConversation: () => MessageSearchConversation | null | undefined;
  private readonly timeline: MessageSearchTimelinePort;
  private readonly document: Document | undefined;
  private readonly window: SearchWindowPort | undefined;
  private readonly logger: SearchLoggerPort | null | undefined;
  private root: HTMLElement | null = null;
  private sequence = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor({
    repository, e2eMessageStore = null, getConversation, timeline,
    documentRef = globalThis.document, windowRef = globalThis.window, logger = null
  }: MessageSearchControllerOptions) {
    this.repository = repository;
    this.e2eMessageStore = e2eMessageStore;
    this.getConversation = getConversation;
    this.timeline = timeline;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
  }

  #isCurrent(sequence: number, conversationId: string): boolean {
    return sequence === this.sequence && Boolean(this.root) &&
      String(this.getConversation?.()?.id ?? '') === conversationId;
  }

  open(): void {
    if (this.disposed || !this.document?.body) return;
    const conversation = this.getConversation?.();
    if (!conversation?.id) { this.window?.toast?.('Сначала открой переписку.'); return; }
    this.close();
    const root = this.document.createElement('section');
    root.className = 'rim-chat-search';
    root.innerHTML = `<div class="rim-chat-search-backdrop" data-rim-search-close="1"></div>
      <div class="rim-chat-search-panel" role="dialog" aria-modal="true" aria-label="Поиск по переписке">
        <header><b>Поиск по переписке</b><button type="button" class="icon-btn" data-rim-search-close="1" aria-label="Закрыть">×</button></header>
        <input class="field" id="rimConversationSearchInput" maxlength="100" autocomplete="off" placeholder="Найти сообщение…">
        <div class="rim-chat-search-hint">Поиск ограничен текущей перепиской. В секретных чатах поиск выполняется локально на устройстве.</div>
        <div class="rim-chat-search-results" id="rimConversationSearchResults"><div class="empty-state">Введите минимум два символа.</div></div>
      </div>`;
    this.document.body.append(root);
    this.root = root;
    root.addEventListener('click', event => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-rim-search-close]')) this.close();
      const hit = target.closest<HTMLElement>('[data-rim-search-hit]');
      if (hit) void this.openHit(hit.dataset.rimSearchHit || '');
    });
    const input = root.querySelector<HTMLInputElement>('#rimConversationSearchInput');
    input?.addEventListener('input', () => this.schedule());
    input?.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); this.schedule(0); }
    });
    input?.focus();
  }

  schedule(delay = 300): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.run(); }, delay);
  }

  async run(): Promise<void> {
    if (this.disposed || !this.root) return;
    const sequence = ++this.sequence;
    const query = String(this.root.querySelector<HTMLInputElement>('#rimConversationSearchInput')?.value || '').trim();
    const out = this.root.querySelector<HTMLElement>('#rimConversationSearchResults');
    if (!out) return;
    if (query.length < 2) { out.innerHTML = '<div class="empty-state">Введите минимум два символа.</div>'; return; }
    out.innerHTML = '<div class="notice">Поиск…</div>';
    const conversation = this.getConversation?.();
    if (!conversation?.id) { out.innerHTML = '<div class="notice">Переписка уже закрыта.</div>'; return; }
    const conversationId = String(conversation.id);
    try {
      const protectedScope = conversation.is_secret === true || conversation.e2e_mode === 'required';
      let rows: readonly MessageSearchRow[];
      if (protectedScope) {
        if (typeof this.e2eMessageStore?.searchConversation !== 'function') {
          throw new Error('Локальный поиск E2E-истории недоступен.');
        }
        rows = await this.e2eMessageStore.searchConversation(conversation.id, query, { limit: 30 });
      } else {
        const result = await this.repository.searchInConversation(conversation.id, query, { limit: 30 });
        if (!result.ok) throw result.error || new Error('Не удалось выполнить поиск.');
        rows = result.value || [];
      }
      if (!this.#isCurrent(sequence, conversationId)) return;
      out.innerHTML = rows.length ? rows.map(row => {
        const id = row.id || row.messageId || '';
        const createdAt = row.created_at || new Date(row.timestamp || Date.now()).toISOString();
        return '<button type="button" class="rim-chat-search-hit" data-rim-search-hit="' + escapeHtml(id) + '"><span>' +
          escapeHtml(new Date(createdAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })) +
          '</span><b>' + escapeHtml(row.body || 'Вложение') + '</b></button>';
      }).join('') : '<div class="empty-state">Совпадений не найдено.</div>';
    } catch (error) {
      if (!this.#isCurrent(sequence, conversationId)) return;
      this.logger?.warn?.('messages.search.failed', { message: messageOf(error) });
      out.innerHTML = `<div class="notice">${escapeHtml(messageOf(error))}</div>`;
    }
  }

  async openHit(messageId: string): Promise<void> {
    const conversation = this.getConversation?.();
    if (!conversation?.id || !messageId || !this.root) return;
    const sequence = this.sequence;
    const conversationId = String(conversation.id);
    const query = String(this.root.querySelector<HTMLInputElement>('#rimConversationSearchInput')?.value || '').trim();
    const protectedScope = conversation.is_secret === true || conversation.e2e_mode === 'required';
    try {
      let target: (MessageSearchRow & { conversation_id: string; created_at: string }) | undefined;
      if (protectedScope) {
        const rows = await this.e2eMessageStore?.searchConversation?.(conversation.id, query, { limit: 500 }) || [];
        const match = rows.find(item => String(item.messageId || item.id) === String(messageId));
        if (match) target = {
          ...match,
          id: String(match.messageId || match.id),
          conversation_id: String(match.conversationId || conversation.id),
          created_at: new Date(Number(match.timestamp || Date.now())).toISOString()
        };
      } else {
        const results = await this.repository.searchInConversation(conversation.id, query, { limit: 30 });
        if (!results.ok) throw results.error || new Error('Не удалось открыть найденное сообщение.');
        target = results.value?.find(item => String(item.id) === String(messageId)) as typeof target;
      }
      if (!this.#isCurrent(sequence, conversationId)) return;
      if (!target) { this.window?.toast?.('Сообщение больше недоступно в локальной истории.'); return; }
      await this.timeline.loadAround(target);
      if (!this.#isCurrent(sequence, conversationId)) return;
      this.close();
      const safeId = this.window?.CSS?.escape?.(messageId) || messageId.replace(/[^a-zA-Z0-9_-]/g, '');
      const node = this.document?.querySelector<HTMLElement>(`.message[data-id="${safeId}"]`);
      node?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      node?.classList?.add('rim-search-hit-active');
      setTimeout(() => node?.classList?.remove('rim-search-hit-active'), 2200);
    } catch (error) {
      if (!this.#isCurrent(sequence, conversationId)) return;
      this.logger?.warn?.('messages.search.open_hit.failed', { message: messageOf(error) });
      this.window?.toast?.(messageOf(error) || 'Не удалось перейти к сообщению.');
    }
  }

  close(): void {
    this.sequence += 1;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.root?.remove();
    this.root = null;
  }

  dispose(): void { this.disposed = true; this.close(); }
}
