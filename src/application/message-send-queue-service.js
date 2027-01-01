class MessageSendQueueService {
  #queues = /* @__PURE__ */ new Map();
  #disposed = false;
  enqueue(conversationId, operation) {
    const key = String(conversationId ?? "").trim();
    if (!key) return Promise.reject(new Error("Conversation ID is required."));
    if (this.#disposed) return Promise.reject(new Error("Message send queue is disposed."));
    let queue = this.#queues.get(key);
    if (!queue) {
      queue = { running: false, tasks: [] };
      this.#queues.set(key, queue);
    }
    const result = new Promise((resolve, reject) => {
      queue.tasks.push({
        run: () => Promise.resolve().then(operation),
        resolve,
        reject
      });
    });
    if (!queue.running) void this.#drain(key, queue);
    return result;
  }
  pendingCount(conversationId) {
    const queue = this.#queues.get(String(conversationId ?? "").trim());
    return queue ? queue.tasks.length + (queue.running ? 1 : 0) : 0;
  }
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    const error = new Error("Message send queue was disposed before the message started.");
    for (const queue of this.#queues.values()) {
      for (const task of queue.tasks.splice(0)) task.reject(error);
    }
    this.#queues.clear();
  }
  async #drain(key, queue) {
    if (queue.running || this.#disposed) return;
    queue.running = true;
    try {
      while (!this.#disposed && queue.tasks.length > 0) {
        const task = queue.tasks.shift();
        try {
          task.resolve(await task.run());
        } catch (error) {
          task.reject(error);
        }
      }
    } finally {
      queue.running = false;
      if (this.#disposed || queue.tasks.length === 0) this.#queues.delete(key);
      else void this.#drain(key, queue);
    }
  }
}
export {
  MessageSendQueueService
};
