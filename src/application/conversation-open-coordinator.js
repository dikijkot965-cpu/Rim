function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
class ConversationOpenCoordinator {
  beforeOpen;
  afterOpen;
  logger;
  sequence = 0;
  disposed = false;
  constructor({
    beforeOpen = async () => true,
    afterOpen = async () => {
    },
    logger
  } = {}) {
    this.beforeOpen = beforeOpen;
    this.afterOpen = afterOpen;
    this.logger = logger;
  }
  isCurrent(sequence) {
    return !this.disposed && sequence === this.sequence;
  }
  async open({ id, opener }) {
    if (this.disposed) return void 0;
    if (typeof opener !== "function") throw new TypeError("Conversation opener must be a modular function");
    const sequence = ++this.sequence;
    const context = { id, sequence };
    let canContinue;
    try {
      canContinue = await this.beforeOpen(context);
    } catch (error) {
      this.logger?.error?.("chat.open.preflight.failed", error, { conversationId: id, sequence });
      return void 0;
    }
    if (canContinue === false || !this.isCurrent(sequence)) return void 0;
    const result = await opener(id);
    const resultRecord = isRecord(result) ? result : null;
    const resultValue = isRecord(resultRecord?.value) ? resultRecord.value : null;
    if (!this.isCurrent(sequence) || resultRecord?.ok === false || resultValue?.cancelled === true || resultValue?.stale === true) return result;
    try {
      await this.afterOpen({
        ...context,
        result,
        isCurrent: () => this.isCurrent(sequence)
      });
    } catch (error) {
      this.logger?.error?.("chat.open.after.failed", error, { conversationId: id, sequence });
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
export {
  ConversationOpenCoordinator
};
