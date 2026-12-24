/**
 * Owns the active-conversation selection transition.
 * The legacy opener remains responsible for DOM rendering; this controller is
 * the single typed writer for active conversation state and reply-target reset.
 */
export interface ConversationIdentity {
  readonly id: string | number;
  readonly [key: string]: unknown;
}

export interface ConversationNavigationToken {
  readonly sequence: number;
  readonly conversationId: string;
}

export interface NavigationLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
  error?: (event: string, error: unknown, context?: Record<string, unknown>) => void;
}

export interface ConversationNavigationOptions<TConversation extends ConversationIdentity> {
  readonly getActiveConversation?: () => TConversation | null;
  readonly setActiveConversation?: (conversation: TConversation) => void;
  readonly setReplyTarget?: (target: unknown) => void;
  readonly onCommit?: (next: TConversation, previous: TConversation | null) => void;
  readonly logger?: NavigationLogger | null;
}

export class ConversationNavigationController<TConversation extends ConversationIdentity = ConversationIdentity> {
  private readonly getActiveConversation: () => TConversation | null;
  private readonly setActiveConversation: (conversation: TConversation) => void;
  private readonly setReplyTarget: (target: unknown) => void;
  private readonly onCommit: (next: TConversation, previous: TConversation | null) => void;
  private readonly logger: NavigationLogger | null | undefined;
  private sequence = 0;
  private disposed = false;

  constructor({
    getActiveConversation,
    setActiveConversation,
    setReplyTarget,
    onCommit,
    logger
  }: ConversationNavigationOptions<TConversation> = {}) {
    this.getActiveConversation = getActiveConversation || (() => null);
    this.setActiveConversation = setActiveConversation || (() => {});
    this.setReplyTarget = setReplyTarget || (() => {});
    this.onCommit = onCommit || (() => {});
    this.logger = logger;
  }

  begin(conversationId: unknown): ConversationNavigationToken | null {
    if (this.disposed) return null;
    const sequence = ++this.sequence;
    return Object.freeze({ sequence, conversationId: String(conversationId ?? '') });
  }

  isCurrent(token: ConversationNavigationToken | null | undefined): boolean {
    return !this.disposed && Boolean(token) && token!.sequence === this.sequence;
  }

  commit(
    token: ConversationNavigationToken | null | undefined,
    conversation: TConversation | null | undefined
  ): boolean {
    if (!this.isCurrent(token)) return false;
    if (!conversation?.id || String(conversation.id) !== token!.conversationId) {
      this.logger?.warn?.('chat.navigation.commit.rejected', {
        expectedConversationId: token!.conversationId,
        actualConversationId: conversation?.id ?? null
      });
      return false;
    }

    try {
      const previousConversation = this.getActiveConversation() || null;
      this.setActiveConversation(conversation);
      this.setReplyTarget(null);
      this.onCommit(conversation, previousConversation);
      return true;
    } catch (error: unknown) {
      this.logger?.error?.('chat.navigation.commit.failed', error, { conversationId: conversation.id });
      return false;
    }
  }

  invalidate(): void {
    this.sequence += 1;
  }

  dispose(): void {
    this.disposed = true;
    this.sequence += 1;
  }
}
