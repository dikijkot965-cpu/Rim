const DB_NAME = 'rim-offline-message-cache';
const DB_VERSION = 1;
const KEY_STORE = 'account_keys';
const MESSAGE_STORE = 'conversation_messages';

function openDatabase(indexedDBRef) {
  return new Promise((resolve, reject) => {
    if (!indexedDBRef?.open) return reject(new Error('IndexedDB недоступна.'));
    const request = indexedDBRef.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE, { keyPath: 'userId' });
      if (!db.objectStoreNames.contains(MESSAGE_STORE)) db.createObjectStore(MESSAGE_STORE, { keyPath: ['userId', 'conversationId'] });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Не удалось открыть локальный кэш переписок.'));
    request.onblocked = () => reject(new Error('Локальный кэш занят другой вкладкой.'));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Ошибка локального хранилища.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Транзакция локального кэша завершилась ошибкой.'));
    transaction.onabort = () => reject(transaction.error || new Error('Транзакция локального кэша отменена.'));
  });
}

function isPlainConversation(conversation) {
  return !!conversation?.id
    && ['direct', 'group'].includes(conversation.type)
    && conversation.is_secret !== true
    && conversation.e2e_mode === 'off';
}

/**
 * Encrypted local cache for ordinary (non-E2E) conversation history.
 * A non-extractable AES-GCM key is stored in IndexedDB per account.
 * E2E conversations are deliberately excluded; their dedicated local store remains authoritative.
 */
export class OfflineMessageCache {
  constructor({ indexedDBRef = globalThis.indexedDB, cryptoRef = globalThis.crypto, logger = null, maxMessages = 500 } = {}) {
    this.indexedDB = indexedDBRef;
    this.crypto = cryptoRef;
    this.logger = logger;
    this.maxMessages = Math.max(50, Math.min(1000, Math.trunc(maxMessages) || 500));
  }

  async getKey(db, userId) {
    const readTx = db.transaction(KEY_STORE, 'readonly');
    const readDone = transactionDone(readTx);
    const existing = await requestResult(readTx.objectStore(KEY_STORE).get(userId));
    await readDone;
    if (existing?.key) return existing.key;
    if (!this.crypto?.subtle) throw new Error('WebCrypto недоступен: офлайн-кэш не может быть зашифрован.');
    const key = await this.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const writeTx = db.transaction(KEY_STORE, 'readwrite');
    const writeDone = transactionDone(writeTx);
    writeTx.objectStore(KEY_STORE).add({ userId, key, createdAt: new Date().toISOString() });
    try {
      await writeDone;
      return key;
    } catch {
      const retryTx = db.transaction(KEY_STORE, 'readonly');
      const retryDone = transactionDone(retryTx);
      const raced = await requestResult(retryTx.objectStore(KEY_STORE).get(userId));
      await retryDone;
      if (raced?.key) return raced.key;
      throw new Error('Не удалось создать ключ шифрования офлайн-кэша.');
    }
  }

  async read(userId, conversation) {
    // A conversation ID alone is not sufficient authorization to read this
    // cache: the caller must prove that the current conversation is ordinary
    // (non-E2E). This prevents stale plaintext cache entries from being
    // surfaced if a conversation changes its security mode.
    if (!userId || !isPlainConversation(conversation)) return [];
    const conversationId = conversation.id;
    if (!conversationId) return [];
    let db;
    try {
      db = await openDatabase(this.indexedDB);
      const tx = db.transaction(MESSAGE_STORE, 'readonly');
      const done = transactionDone(tx);
      const record = await requestResult(tx.objectStore(MESSAGE_STORE).get([String(userId), String(conversationId)]));
      await done;
      if (!record?.ciphertext || !record?.iv) return [];
      const key = await this.getKey(db, String(userId));
      const plain = await this.crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv }, key, record.ciphertext);
      const rows = JSON.parse(new TextDecoder().decode(plain));
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      this.logger?.warn?.('offline.messages.read.failed', { conversationId: String(conversationId), message: error?.message || String(error) });
      return [];
    } finally {
      db?.close?.();
    }
  }

  async write(userId, conversation, messages) {
    if (!userId || !isPlainConversation(conversation) || !Array.isArray(messages)) return false;
    let db;
    try {
      if (!this.crypto?.subtle || typeof TextEncoder !== 'function') throw new Error('WebCrypto недоступен.');
      const rows = messages.slice(-this.maxMessages);
      if (!rows.length) return false;
      const user = String(userId);
      const conversationId = String(conversation.id);
      db = await openDatabase(this.indexedDB);
      const key = await this.getKey(db, user);
      const iv = this.crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(JSON.stringify(rows));
      const ciphertext = await this.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
      const tx = db.transaction(MESSAGE_STORE, 'readwrite');
      const done = transactionDone(tx);
      tx.objectStore(MESSAGE_STORE).put({ userId: user, conversationId, iv, ciphertext, count: rows.length, updatedAt: new Date().toISOString() });
      await done;
      return true;
    } catch (error) {
      this.logger?.warn?.('offline.messages.write.failed', { conversationId: String(conversation.id), message: error?.message || String(error) });
      return false;
    } finally {
      db?.close?.();
    }
  }

  async clearConversation(userId, conversationId) {
    if (!userId || !conversationId) return false;
    let db;
    try {
      db = await openDatabase(this.indexedDB);
      const tx = db.transaction(MESSAGE_STORE, 'readwrite');
      const done = transactionDone(tx);
      tx.objectStore(MESSAGE_STORE).delete([String(userId), String(conversationId)]);
      await done;
      return true;
    } catch (error) {
      this.logger?.warn?.('offline.messages.clear.failed', { message: error?.message || String(error) });
      return false;
    } finally {
      db?.close?.();
    }
  }
}
