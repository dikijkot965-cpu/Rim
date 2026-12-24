/** Coordinates navigation preflight and latest-request-only post-open effects. */

export type MaybePromise<T> = T | Promise<T>;

export interface ConversationOpenContext<TId extends string | number = string> {
  readonly id: TId;
  readonly sequence: number;
}

export interface ConversationOpenAfterContext<TId extends string | number = string>
  extends ConversationOpenContext<TId> {
  readonly result: unknown;
  readonly isCurrent: () => boolean;
}

export interface ConversationOpenLogger {
  error?: (event: string, error: unknown, context?: Record<string, unknown>) => void;
}

export type ConversationOpener<TId extends string | number = string> =
  (id: TId) => MaybePromise<unknown>;

export type ConversationBeforeOpen<TId extends string | number = string> =
  (context: ConversationOpenContext<TId>) => MaybePromise<boolean | void>;

export type ConversationAfterOpen<TId extends string | number = string> =
  (context: ConversationOpenAfterContext<TId>) => MaybePromise<void>;

export interface ConversationOpenOptions<TId extends string | number = string> {
  readonly beforeOpen?: ConversationBeforeOpen<TId>;
  readonly afterOpen?: ConversationAfterOpen<TId>;
  readonly logger?: ConversationOpenLogger | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class ConversationOpenCoordinator<TId extends string | number = string> {
  private readonly beforeOpen: ConversationBeforeOpen<TId>;
  private readonly afterOpen: ConversationAfterOpen<TId>;
  private readonly logger: ConversationOpenLogger | null | undefined;
  private sequence = 0;
  private disposed = false;

  constructor({
    beforeOpen = async () => true,
    afterOpen = async () => {},
    logger
  }: ConversationOpenOptions<TId> = {}) {
    this.beforeOpen = beforeOpen;
    this.afterOpen = afterOpen;
    this.logger = logger;
  }

  isCurrent(sequence: number): boolean {
    return !this.disposed && sequence === this.sequence;
  }

  async open({ id, opener }: { readonly id: TId; readonly opener: ConversationOpener<TId> }): Promise<unknown | undefined> {
    if (this.disposed) return undefined;
    if (typeof opener !== 'function') throw new TypeError('Conversation opener must be a modular function');

    const sequence = ++this.sequence;
    const context: ConversationOpenContext<TId> = { id, sequence };
    let canContinue: boolean | void;
    try {
      canContinue = await this.beforeOpen(context);
    } catch (error: unknown) {
      this.logger?.error?.('chat.open.preflight.failed', error, { conversationId: id, sequence });
      return undefined;
    }
    if (canContinue === false || !this.isCurrent(sequence)) return undefined;

    const result = await opener(id);
    const resultRecord = isRecord(result) ? result : null;
    const resultValue = isRecord(resultRecord?.value) ? resultRecord.value : null;
    if (
      !this.isCurrent(sequence)
      || resultRecord?.ok === false
      || resultValue?.cancelled === true
      || resultValue?.stale === true
    ) return result;

    try {
      await this.afterOpen({
        ...context,
        result,
        isCurrent: () => this.isCurrent(sequence)
      });
    } catch (error: unknown) {
      this.logger?.error?.('chat.open.after.failed', error, { conversationId: id, sequence });
    }
    return result;
  }

  invalidate(): void {
    this.sequence += 1;
  }

  dispose(): void {
    this.disposed = true;
    this.sequence += 1;
  }
}
