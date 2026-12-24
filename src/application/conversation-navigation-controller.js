/**
 * Owns the active-conversation selection transition.
 * The legacy opener remains responsible for DOM rendering; this controller is
 * the single application-level writer for active conversation state and reply-target reset.
 */
export class ConversationNavigationController {
  getActiveConversation;
  setActiveConversation;
  setReplyTarget;
  onCommit;
  logger;
  sequence = 0;
  disposed = false;

  constructor({ getActiveConversation, setActiveConversation, setReplyTarget, onCommit, logger } = {}) {
    this.getActiveConversation = getActiveConversation || (() => null);
    this.setActiveConversation = setActiveConversation || (() => {});
    this.setReplyTarget = setReplyTarget || (() => {});
    this.onCommit = onCommit || (() => {});
    this.logger = logger;
  }

  begin(conversationId) {
    if (this.disposed) return null;
    const sequence = ++this.sequence;
    return Object.freeze({ sequence, conversationId: String(conversationId ?? '') });
  }

  isCurrent(token) {
    return !this.disposed && Boolean(token) && token.sequence === this.sequence;
  }

  commit(token, conversation) {
    if (!this.isCurrent(token)) return false;
    if (!conversation?.id || String(conversation.id) !== token.conversationId) {
      this.logger?.warn?.('chat.navigation.commit.rejected', {
        expectedConversationId: token.conversationId,
        actualConversationId: conversation?.id ?? null
      });
      return false;
    }

    try {
      const previousConversation = this.getActiveConversation?.() || null;
      this.setActiveConversation(conversation);
      this.setReplyTarget(null);
      this.onCommit(conversation, previousConversation);
      return true;
    } catch (error) {
      this.logger?.error?.('chat.navigation.commit.failed', error, { conversationId: conversation.id });
      return false;
    }
  }

  invalidate() {
    this.sequence += 1;
  }

  dispose() {
    this.disposed = true;
    this.sequence += 1;
  }
}
