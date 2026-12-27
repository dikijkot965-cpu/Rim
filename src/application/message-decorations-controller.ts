import { findElementByDataValue } from './message-list-renderer.js';

export interface MessageDecorationMessage {
  readonly id: string | number;
  readonly sender_username?: string | null;
  readonly forwarded_from_message_id?: string | number | null;
  readonly forwarded_hide_sender?: boolean;
  readonly attachment_path?: string | null;
  readonly attachment_kind?: 'video' | 'audio' | string | null;
  readonly attachment_name?: string | null;
  readonly _rimLocalOnly?: boolean;
  readonly _rimPending?: boolean;
}

export interface MessageDecorationUser {
  readonly id?: string | number | null;
}

export interface MessageDecorationReactionRow {
  readonly message_id: string | number;
  readonly user_id: string | number;
  readonly emoji: string;
}

export interface MessageDecorationQueryResult<T> {
  readonly data: T | null;
  readonly error: unknown;
}

export interface MessageDecorationQueryBuilder<T> extends PromiseLike<MessageDecorationQueryResult<T>> {
  select(columns: string): MessageDecorationQueryBuilder<T>;
  in(column: string, values: readonly string[]): MessageDecorationQueryBuilder<T>;
}

export interface MessageDecorationStorageBucket {
  createSignedUrl(path: string, expiresIn: number): Promise<{
    readonly data: { readonly signedUrl: string } | null;
    readonly error: unknown;
  }>;
}

export interface MessageDecorationsClient {
  from?<T = unknown>(table: string): MessageDecorationQueryBuilder<T>;
  storage?: {
    from(bucket: string): MessageDecorationStorageBucket;
  };
}

export interface MessageDecorationsWindow {
  pinMessage?: (messageId: string) => void;
  openReportForm?: (payload: { username: string }) => void;
  rimOpenMessageActions?: (messageId: string) => void;
  reactToMessage?: (messageId: string, emoji: string) => unknown;
  toast?: (message: string) => void;
  notify?: (message: string) => void;
  notifyMsg?: (message: string) => void;
}

export interface MessageDecorationsLogger {
  warn?: (event: string, details?: Record<string, unknown>) => void;
}

export interface MessageDecorationsControllerOptions {
  readonly client?: MessageDecorationsClient | null;
  readonly getUser?: () => MessageDecorationUser | null | undefined;
  readonly getMessages?: () => readonly MessageDecorationMessage[];
  readonly documentRef?: Document | null;
  readonly windowRef?: MessageDecorationsWindow | null;
  readonly logger?: MessageDecorationsLogger | null;
}

/**
 * Post-render message decorations that used to be stacked as successive
 * window.renderMessages wrappers in legacy modules 06 / 18 / 24.
 * Keeps existing CSS classes and action entrypoints.
 */
export class MessageDecorationsController {
  private readonly client: MessageDecorationsClient | null | undefined;
  private readonly getUser: (() => MessageDecorationUser | null | undefined) | undefined;
  private readonly getMessages: (() => readonly MessageDecorationMessage[]) | undefined;
  private readonly document: Document | null;
  private readonly window: MessageDecorationsWindow | null;
  private readonly logger: MessageDecorationsLogger | null | undefined;
  private sequence = 0;
  private disposed = false;
  private reactionRoot: HTMLElement | null = null;
  private reactionUserId: string | null = null;
  private readonly reactionClickHandler: (event: Event) => void;

  constructor({
    client,
    getUser,
    getMessages,
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as MessageDecorationsWindow,
    logger = null
  }: MessageDecorationsControllerOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getMessages = getMessages;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.reactionClickHandler = event => {
      const target = event.target as Element | null;
      const button = target?.closest<HTMLElement>('[data-rim-reaction]');
      if (!button || !this.reactionRoot?.contains(button)) return;
      const messageId = button.dataset.messageId || '';
      const emoji = button.dataset.emoji || '';
      if (messageId && emoji) void this.window?.reactToMessage?.(messageId, emoji);
    };
  }

  invalidate(): void {
    this.sequence += 1;
  }

  async decorate(root: HTMLElement | null = null): Promise<void> {
    if (this.disposed) return;
    const sequence = ++this.sequence;
    const box = root || this.document?.getElementById('messages') || null;
    if (!box) {
      this.#bindReactionRoot(null);
      return;
    }

    const userId = this.#currentUserId();
    this.#decorateAdvancedActions(box);
    this.#decorateForwardLabels(box);
    await this.#decorateReactions(box, sequence, userId);
    await this.#decorateAttachments(box, sequence, userId);
  }

  #currentUserId(): string {
    try {
      const id = this.getUser?.()?.id;
      return id === null || id === undefined ? '' : String(id);
    } catch {
      return '';
    }
  }

  #bindReactionRoot(root: HTMLElement | null): void {
    if (this.reactionRoot === root) return;
    this.reactionRoot?.removeEventListener?.('click', this.reactionClickHandler);
    this.reactionRoot = root;
    if (!this.disposed) this.reactionRoot?.addEventListener?.('click', this.reactionClickHandler);
  }

  #syncReactionUser(box: HTMLElement, userId: string): void {
    if (this.reactionUserId === userId) return;
    for (const button of box.querySelectorAll<HTMLElement>('.rim-message-reaction.is-own')) {
      button.classList.remove('is-own');
      button.setAttribute('aria-pressed', 'false');
    }
    this.reactionUserId = userId;
  }

  #decorateAdvancedActions(box: HTMLElement): void {
    if (!this.document) return;
    const nodes = box.querySelectorAll<HTMLElement>('.message[data-id]');
    for (const el of nodes) {
      const actions = el.querySelector<HTMLElement>('.message-actions');
      const id = el.dataset.id || '';
      if (!actions || !id) continue;

      if (!actions.querySelector('[data-pin-action]')) {
        const pin = this.document.createElement('button');
        pin.type = 'button';
        pin.textContent = '📌';
        pin.title = 'Сохранить в закреплённом';
        pin.dataset.pinAction = '1';
        pin.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          this.window?.pinMessage?.(id);
        });
        actions.append(pin);
      }

      if (!el.classList.contains('mine') && !actions.querySelector('[data-rim-report]')) {
        const report = this.document.createElement('button');
        report.type = 'button';
        report.textContent = '⚑';
        report.title = 'Пожаловаться';
        report.dataset.rimReport = '1';
        report.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          const rows = this.getMessages?.() || [];
          const message = rows.find(row => String(row.id) === String(id));
          const username = message?.sender_username || '';
          this.window?.openReportForm?.({ username });
        });
        actions.append(report);
      }

      if (!actions.querySelector('[data-rim-advanced]')) {
        const button = this.document.createElement('button');
        button.type = 'button';
        button.dataset.rimAdvanced = '1';
        button.title = 'Дополнительные действия';
        button.textContent = '⋯';
        button.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          this.window?.rimOpenMessageActions?.(id);
        });
        actions.append(button);
      }
    }
  }

  #decorateForwardLabels(box: HTMLElement): void {
    if (!this.document) return;
    const rows = this.getMessages?.() || [];
    for (const message of rows) {
      if (!message.forwarded_from_message_id) continue;
      const el = findElementByDataValue(box, '.message[data-id]', 'id', message.id);
      if (!el) continue;
      let label = el.querySelector<HTMLElement>('.rim-forward-source');
      if (message.forwarded_hide_sender) {
        if (!label) {
          label = this.document.createElement('div');
          label.className = 'rim-forward-source';
          el.insertBefore(label, el.firstChild);
        }
        label.textContent = 'Пересланное сообщение';
      }
    }
  }

  async #decorateReactions(box: HTMLElement, sequence: number, userId: string): Promise<void> {
    this.#bindReactionRoot(box);
    this.#syncReactionUser(box, userId);
    const rows = (this.getMessages?.() || []).filter(message =>
      message?.id && message._rimLocalOnly !== true && message._rimPending !== true
    );
    if (!rows.length || typeof this.client?.from !== 'function') return;

    const ids = rows.map(message => String(message.id));
    try {
      const { data, error } = await this.client.from<MessageDecorationReactionRow[]>('message_reactions')
        .select('message_id,user_id,emoji')
        .in('message_id', ids);
      if (sequence !== this.sequence || this.disposed) return;
      const activeUserId = this.#currentUserId();
      if (activeUserId !== userId) {
        this.#syncReactionUser(box, activeUserId);
        return;
      }
      if (error) throw error;
      const grouped = new Map<string, Map<string, { count: number; own: boolean }>>();
      for (const reaction of data || []) {
        const messageId = String(reaction.message_id || '');
        const emoji = String(reaction.emoji || '');
        if (!messageId || !emoji) continue;
        if (!grouped.has(messageId)) grouped.set(messageId, new Map());
        const bucket = grouped.get(messageId)!;
        const item = bucket.get(emoji) || { count: 0, own: false };
        item.count += 1;
        if (String(reaction.user_id) === userId) item.own = true;
        bucket.set(emoji, item);
      }
      for (const message of rows) {
        if (sequence !== this.sequence || this.disposed || this.#currentUserId() !== userId) return;
        const el = findElementByDataValue(box, '.message[data-id]', 'id', message.id);
        if (!el) continue;
        let host = el.querySelector<HTMLElement>('.rim-message-reactions');
        const items = grouped.get(String(message.id));
        if (!items?.size) {
          host?.remove();
          continue;
        }
        if (!host) {
          host = this.document?.createElement('div') || null;
          if (!host) continue;
          host.className = 'rim-message-reactions';
          host.setAttribute('aria-label', 'Реакции на сообщение');
          el.append(host);
        }
        host.innerHTML = [...items.entries()].map(([emoji, item]) =>
          '<button type="button" class="rim-message-reaction' + (item.own ? ' is-own' : '') +
          '" data-rim-reaction="1" data-message-id="' + escapeAttr(message.id) +
          '" data-emoji="' + escapeAttr(emoji) + '" aria-label="' + escapeAttr(emoji) + ': ' +
          item.count + '" aria-pressed="' + (item.own ? 'true' : 'false') +
          '"><span>' + escapeHtml(emoji) + '</span><b>' + item.count + '</b></button>'
        ).join('');
      }
    } catch (error) {
      this.logger?.warn?.('messages.reactions.load.failed', { message: errorMessage(error) });
    }
  }

  async #decorateAttachments(box: HTMLElement, sequence: number, userId: string): Promise<void> {
    const storage = this.client?.storage;
    if (!storage || !this.document || typeof storage.from !== 'function') return;
    const rows = (this.getMessages?.() || []).filter(message => message?.attachment_path);
    if (!rows.length) return;

    for (const message of rows) {
      if (sequence !== this.sequence || this.disposed || this.#currentUserId() !== userId) return;
      const id = String(message.id);
      const el = findElementByDataValue(box, '.message[data-id]', 'id', message.id);
      if (!el || el.querySelector('.rim-file-chip')) continue;

      try {
        const { data, error } = await storage.from('chat-files').createSignedUrl(message.attachment_path!, 3600);
        if (sequence !== this.sequence || this.disposed || this.#currentUserId() !== userId) return;
        if (error) throw error;
        if (!data?.signedUrl) continue;

        const currentMessage = (this.getMessages?.() || []).find(row =>
          String(row.id) === id && row.attachment_path === message.attachment_path
        );
        const currentElement = findElementByDataValue(box, '.message[data-id]', 'id', id);
        if (!currentMessage || !currentElement || currentElement.isConnected === false
          || currentElement.querySelector('.rim-file-chip')) continue;

        const chip = this.document.createElement('div');
        chip.className = 'rim-file-chip';
        const url = escapeAttr(data.signedUrl);
        if (message.attachment_kind === 'video') {
          chip.innerHTML = '<video class="rim-chat-media" controls preload="metadata" src="' + url + '"></video>';
        } else if (message.attachment_kind === 'audio') {
          chip.innerHTML = '<audio controls preload="none" src="' + url + '"></audio>';
        } else {
          const name = escapeHtml(message.attachment_name || 'Открыть файл');
          chip.innerHTML = '<a href="' + url + '" target="_blank" rel="noopener">📎 ' + name + '</a>';
        }
        const meta = currentElement.querySelector('.message-meta');
        if (meta) currentElement.insertBefore(chip, meta);
        else currentElement.append(chip);
      } catch (error) {
        this.logger?.warn?.('messages.decoration.attachment.failed', {
          message: errorMessage(error), id
        });
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.invalidate();
    this.#bindReactionRoot(null);
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message || error);
  }
  return String(error);
}

function escapeAttr(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
