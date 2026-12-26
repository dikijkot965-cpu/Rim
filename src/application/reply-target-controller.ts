export interface ReplyMessage {
  readonly id?: string | number | null;
  readonly body?: string | null;
}

export interface ReplyTargetDocumentPort {
  getElementById?(id: string): HTMLElement | null;
}

export interface ReplyTargetLoggerPort {
  warn?(event: string, context?: Record<string, unknown>): void;
}

export interface ReplyTargetControllerOptions {
  readonly getMessages?: () => readonly ReplyMessage[];
  readonly setReplyTarget?: (message: ReplyMessage | null) => void;
  readonly documentRef?: ReplyTargetDocumentPort;
  readonly logger?: ReplyTargetLoggerPort | null;
}

/**
 * Owns reply-bar UI and reply target selection for the composer.
 * State is written through the legacy compatibility setters when provided.
 */
export class ReplyTargetController {
  private readonly getMessages: (() => readonly ReplyMessage[]) | undefined;
  private readonly setReplyTarget: (message: ReplyMessage | null) => void;
  private readonly document: ReplyTargetDocumentPort | undefined;
  private readonly logger: ReplyTargetLoggerPort | null | undefined;
  private disposed = false;

  constructor({
    getMessages,
    setReplyTarget,
    documentRef = globalThis.document,
    logger = null
  }: ReplyTargetControllerOptions = {}) {
    this.getMessages = getMessages;
    this.setReplyTarget = setReplyTarget || (() => {});
    this.document = documentRef;
    this.logger = logger;
  }

  setReply(messageId: string | number | null | undefined): boolean {
    if (this.disposed || messageId == null || String(messageId).trim() === '') return false;
    const rows = this.getMessages?.() || [];
    const requestedId = String(messageId);
    const message = rows.find(row => row?.id != null && String(row.id) === requestedId);
    if (!message) return false;

    this.setReplyTarget(message);
    const text = this.document?.getElementById?.('replyText');
    if (text) text.textContent = 'Ответ: ' + (message.body || 'Вложение');
    this.document?.getElementById?.('replyBar')?.classList?.remove?.('hidden');
    this.document?.getElementById?.('messageInput')?.focus?.();
    return true;
  }

  cancel(): void {
    if (this.disposed) return;
    this.setReplyTarget(null);
    this.document?.getElementById?.('replyBar')?.classList?.add?.('hidden');
    const text = this.document?.getElementById?.('replyText');
    if (text) text.textContent = '';
  }

  dispose(): void {
    this.disposed = true;
  }
}
