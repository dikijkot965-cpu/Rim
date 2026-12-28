const DB_NAME = 'rim-offline-message-cache';
const DB_VERSION = 1;
const CACHE_AAD_VERSION = 1;
const KEY_STORE = 'account_keys';
const MESSAGE_STORE = 'conversation_messages';

type CacheLogger = {
  warn?: (event: string, details?: Record<string, unknown>) => void;
} | null;

type CacheKeyRecord = {
  userId: string;
  key: CryptoKey;
  createdAt: string;
};

type CacheMessageRecord = {
  userId: string;
  conversationId: string;
  iv: ArrayBuffer;
  ciphertext: ArrayBuffer;
  count: number;
  aadVersion: number;
  updatedAt: string;
};

export interface OfflineCacheConversation {
  readonly id: string | number;
  readonly type: string;
  readonly is_secret?: boolean | null;
  readonly e2e_mode?: string | null;
}

export interface OfflineMessageCacheOptions {
  readonly indexedDBRef?: IDBFactory;
  readonly cryptoRef?: Crypto;
  readonly logger?: CacheLogger;
  readonly maxMessages?: number;
}

function openDatabase(indexedDBRef: IDBFactory | undefined): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!indexedDBRef || typeof indexedDBRef.open !== 'function') {
      reject(new Error('IndexedDB недоступна.'));
      return;
    }
    const request = indexedDBRef.open(DB_NAME, DB_VERSION);
    let settled = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE, { keyPath: 'userId' });
      }
      if (!db.objectStoreNames.contains(MESSAGE_STORE)) {
        db.createObjectStore(MESSAGE_STORE, { keyPath: ['userId', 'conversationId'] });
      }
    };
    request.onsuccess = () => {
      // An open request may succeed after onblocked has already rejected the
      // caller. Close that late connection instead of leaking it indefinitely.
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error || new Error('Не удалось открыть локальный кэш переписок.'));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error('Локальный кэш занят другой вкладкой.'));
    };
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Ошибка локального хранилища.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Транзакция локального кэша завершилась ошибкой.'));
    transaction.onabort = () => reject(transaction.error || new Error('Транзакция локального кэша отменена.'));
  });
}

function isPlainConversation(conversation: unknown): conversation is OfflineCacheConversation {
  if (!conversation || typeof conversation !== 'object') return false;
  const candidate = conversation as Partial<OfflineCacheConversation>;
  return candidate.id !== undefined
    && candidate.id !== null
    && String(candidate.id).length > 0
    && ['direct', 'group'].includes(candidate.type || '')
    && candidate.is_secret !== true
    && candidate.e2e_mode === 'off';
}

/**
 * Encrypted local cache for ordinary (non-E2E) conversation history.
 * A non-extractable AES-GCM key is stored in IndexedDB per account.
 * E2E conversations are deliberately excluded; their dedicated local store remains authoritative.
 */
export class OfflineMessageCache {
  readonly indexedDB: IDBFactory | undefined;
  readonly crypto: Crypto | undefined;
  readonly logger: CacheLogger;
  readonly maxMessages: number;

  constructor({
    indexedDBRef = globalThis.indexedDB,
    cryptoRef = globalThis.crypto,
    logger = null,
    maxMessages = 500
  }: OfflineMessageCacheOptions = {}) {
    this.indexedDB = indexedDBRef;
    this.crypto = cryptoRef;
    this.logger = logger;
    this.maxMessages = Math.max(50, Math.min(1000, Math.trunc(maxMessages) || 500));
  }

  async getKey(db: IDBDatabase, userId: string): Promise<CryptoKey> {
    const readTx = db.transaction(KEY_STORE, 'readonly');
    const readDone = transactionDone(readTx);
    const existing = await requestResult(readTx.objectStore(KEY_STORE).get(userId) as IDBRequest<CacheKeyRecord | undefined>);
    await readDone;
    if (existing?.key) return existing.key;
    if (!this.crypto?.subtle) throw new Error('WebCrypto недоступен: офлайн-кэш не может быть зашифрован.');
    const key = await this.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as CryptoKey;
    const writeTx = db.transaction(KEY_STORE, 'readwrite');
    const writeDone = transactionDone(writeTx);
    writeTx.objectStore(KEY_STORE).add({ userId, key, createdAt: new Date().toISOString() } satisfies CacheKeyRecord);
    try {
      await writeDone;
      return key;
    } catch {
      const retryTx = db.transaction(KEY_STORE, 'readonly');
      const retryDone = transactionDone(retryTx);
      const raced = await requestResult(retryTx.objectStore(KEY_STORE).get(userId) as IDBRequest<CacheKeyRecord | undefined>);
      await retryDone;
      if (raced?.key) return raced.key;
      throw new Error('Не удалось создать ключ шифрования офлайн-кэша.');
    }
  }

  async read(userId: string | number | null | undefined, conversation: OfflineCacheConversation | null | undefined): Promise<unknown[]> {
    // A conversation ID alone is not sufficient authorization to read this
    // cache: the caller must prove that the current conversation is ordinary
    // (non-E2E). This prevents stale plaintext cache entries from being
    // surfaced if a conversation changes its security mode.
    if (userId === null || userId === undefined || String(userId).length === 0 || !isPlainConversation(conversation)) return [];
    const conversationId = String(conversation.id);
    let db: IDBDatabase | undefined;
    try {
      db = await openDatabase(this.indexedDB);
      const tx = db.transaction(MESSAGE_STORE, 'readonly');
      const done = transactionDone(tx);
      const record = await requestResult(tx.objectStore(MESSAGE_STORE).get([String(userId), conversationId]) as IDBRequest<CacheMessageRecord | undefined>);
      await done;
      if (!record?.ciphertext || !record?.iv || record.aadVersion !== CACHE_AAD_VERSION) return [];
      const user = String(userId);
      const key = await this.getKey(db, user);
      if (!this.crypto?.subtle) throw new Error('WebCrypto недоступен.');
      // Bind each ciphertext to its account and conversation. This prevents a
      // valid encrypted record being copied to another IndexedDB key and then
      // displayed as belonging to a different conversation.
      const additionalData = new TextEncoder().encode(JSON.stringify([user, conversationId]));
      const plain = await this.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(record.iv), additionalData },
        key,
        record.ciphertext
      );
      const rows: unknown = JSON.parse(new TextDecoder().decode(plain));
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      this.logger?.warn?.('offline.messages.read.failed', {
        conversationId,
        message: error instanceof Error ? error.message : String(error)
      });
      return [];
    } finally {
      db?.close();
    }
  }

  async write(
    userId: string | number | null | undefined,
    conversation: OfflineCacheConversation | null | undefined,
    messages: readonly unknown[]
  ): Promise<boolean> {
    if (userId === null || userId === undefined || String(userId).length === 0
      || !isPlainConversation(conversation) || !Array.isArray(messages)) return false;
    const conversationId = String(conversation.id);
    let db: IDBDatabase | undefined;
    try {
      if (!this.crypto?.subtle || typeof TextEncoder !== 'function') throw new Error('WebCrypto недоступен.');
      const rows = messages.slice(-this.maxMessages);
      if (!rows.length) return false;
      const user = String(userId);
      db = await openDatabase(this.indexedDB);
      const key = await this.getKey(db, user);
      const iv = this.crypto.getRandomValues(new Uint8Array(12));
      const ivBuffer = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
      const encoded = new TextEncoder().encode(JSON.stringify(rows));
      const additionalData = new TextEncoder().encode(JSON.stringify([user, conversationId]));
      const ciphertext = await this.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData },
        key,
        encoded
      );
      const tx = db.transaction(MESSAGE_STORE, 'readwrite');
      const done = transactionDone(tx);
      tx.objectStore(MESSAGE_STORE).put({
        userId: user,
        conversationId,
        iv: ivBuffer,
        ciphertext,
        count: rows.length,
        aadVersion: CACHE_AAD_VERSION,
        updatedAt: new Date().toISOString()
      } satisfies CacheMessageRecord);
      await done;
      return true;
    } catch (error) {
      this.logger?.warn?.('offline.messages.write.failed', {
        conversationId,
        message: error instanceof Error ? error.message : String(error)
      });
      return false;
    } finally {
      db?.close();
    }
  }

  async clearConversation(
    userId: string | number | null | undefined,
    conversationId: string | number | null | undefined
  ): Promise<boolean> {
    if (userId === null || userId === undefined || String(userId).length === 0
      || conversationId === null || conversationId === undefined || String(conversationId).length === 0) return false;
    let db: IDBDatabase | undefined;
    try {
      db = await openDatabase(this.indexedDB);
      const tx = db.transaction(MESSAGE_STORE, 'readwrite');
      const done = transactionDone(tx);
      tx.objectStore(MESSAGE_STORE).delete([String(userId), String(conversationId)]);
      await done;
      return true;
    } catch (error) {
      this.logger?.warn?.('offline.messages.clear.failed', {
        message: error instanceof Error ? error.message : String(error)
      });
      return false;
    } finally {
      db?.close();
    }
  }
}
