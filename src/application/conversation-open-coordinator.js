/** Coordinates navigation preflight and latest-request-only post-open effects. */
export class ConversationOpenCoordinator {
  constructor({ beforeOpen = async () => true, afterOpen = async () => {}, logger } = {}) {
    this.beforeOpen = beforeOpen;
    this.afterOpen = afterOpen;
    this.logger = logger;
    this.sequence = 0;
    this.disposed = false;
  }

  isCurrent(sequence) {
    return !this.disposed && sequence === this.sequence;
  }

  async open({ id, opener }) {
    if (this.disposed) return undefined;
    if (typeof opener !== 'function') throw new TypeError('Conversation opener must be a modular function');

    const sequence = ++this.sequence;
    const context = { id, sequence };
    let canContinue;
    try {
      canContinue = await this.beforeOpen(context);
    } catch (error) {
      this.logger?.error?.('chat.open.preflight.failed', error, { conversationId: id, sequence });
      return undefined;
    }
    if (canContinue === false || !this.isCurrent(sequence)) return undefined;

    const result = await opener(id);
    if (!this.isCurrent(sequence) || result?.ok === false || result?.value?.cancelled === true || result?.value?.stale === true) return result;

    try {
      await this.afterOpen({ ...context, result, isCurrent: () => this.isCurrent(sequence) });
    } catch (error) {
      this.logger?.error?.('chat.open.after.failed', error, { conversationId: id, sequence });
    }
    return result;
  }

  invalidate() {
    this.sequence += 1;
  }

  dispose() {
    this.disposed = true;
    this.sequence += 1;
  }
}
