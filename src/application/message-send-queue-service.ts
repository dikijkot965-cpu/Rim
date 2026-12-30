export interface MessageSendQueueTask<T = unknown> {
  readonly run: () => Promise<T> | T;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
}

interface ConversationQueue {
  running: boolean;
  tasks: MessageSendQueueTask[];
}

/**
 * Serializes sends within one conversation while allowing independent
 * conversations to send concurrently. Each caller gets its own result.
 */
export class MessageSendQueueService {
  readonly #queues = new Map<string, ConversationQueue>();
  #disposed = false;

  enqueue<T>(conversationId: string | number, operation: () => Promise<T> | T): Promise<T> {
    const key = String(conversationId ?? '').trim();
    if (!key) return Promise.reject(new Error('Conversation ID is required.'));
    if (this.#disposed) return Promise.reject(new Error('Message send queue is disposed.'));

    let queue = this.#queues.get(key);
    if (!queue) {
      queue = { running: false, tasks: [] };
      this.#queues.set(key, queue);
    }

    const result = new Promise<T>((resolve, reject) => {
      queue!.tasks.push({
        run: () => Promise.resolve().then(operation),
        resolve: resolve as (value: unknown) => void,
        reject
      });
    });

    if (!queue.running) void this.#drain(key, queue);
    return result;
  }

  pendingCount(conversationId: string | number): number {
    const queue = this.#queues.get(String(conversationId ?? '').trim());
    return queue ? queue.tasks.length + (queue.running ? 1 : 0) : 0;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const error = new Error('Message send queue was disposed before the message started.');
    for (const queue of this.#queues.values()) {
      for (const task of queue.tasks.splice(0)) task.reject(error);
    }
    this.#queues.clear();
  }

  async #drain(key: string, queue: ConversationQueue): Promise<void> {
    if (queue.running || this.#disposed) return;
    queue.running = true;
    try {
      while (!this.#disposed && queue.tasks.length > 0) {
        const task = queue.tasks.shift()!;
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
