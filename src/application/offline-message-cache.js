const DB_NAME = "rim-offline-message-cache";
const DB_VERSION = 1;
const CACHE_AAD_VERSION = 1;
const KEY_STORE = "account_keys";
const MESSAGE_STORE = "conversation_messages";
function openDatabase(indexedDBRef) {
  return new Promise((resolve, reject) => {
    if (!indexedDBRef || typeof indexedDBRef.open !== "function") {
      reject(new Error("IndexedDB \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430."));
      return;
    }
    const request = indexedDBRef.open(DB_NAME, DB_VERSION);
    let settled = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE, { keyPath: "userId" });
      }
      if (!db.objectStoreNames.contains(MESSAGE_STORE)) {
        db.createObjectStore(MESSAGE_STORE, { keyPath: ["userId", "conversationId"] });
      }
    };
    request.onsuccess = () => {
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
      reject(request.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u044D\u0448 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A."));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error("\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u044D\u0448 \u0437\u0430\u043D\u044F\u0442 \u0434\u0440\u0443\u0433\u043E\u0439 \u0432\u043A\u043B\u0430\u0434\u043A\u043E\u0439."));
    };
  });
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("\u041E\u0448\u0438\u0431\u043A\u0430 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0430."));
  });
}
function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("\u0422\u0440\u0430\u043D\u0437\u0430\u043A\u0446\u0438\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u043A\u044D\u0448\u0430 \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u043B\u0430\u0441\u044C \u043E\u0448\u0438\u0431\u043A\u043E\u0439."));
    transaction.onabort = () => reject(transaction.error || new Error("\u0422\u0440\u0430\u043D\u0437\u0430\u043A\u0446\u0438\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u043A\u044D\u0448\u0430 \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430."));
  });
}
function isPlainConversation(conversation) {
  if (!conversation || typeof conversation !== "object") return false;
  const candidate = conversation;
  return candidate.id !== void 0 && candidate.id !== null && String(candidate.id).length > 0 && ["direct", "group"].includes(candidate.type || "") && candidate.is_secret !== true && candidate.e2e_mode === "off";
}
class OfflineMessageCache {
  indexedDB;
  crypto;
  logger;
  maxMessages;
  constructor({
    indexedDBRef = globalThis.indexedDB,
    cryptoRef = globalThis.crypto,
    logger = null,
    maxMessages = 500
  } = {}) {
    this.indexedDB = indexedDBRef;
    this.crypto = cryptoRef;
    this.logger = logger;
    this.maxMessages = Math.max(50, Math.min(1e3, Math.trunc(maxMessages) || 500));
  }
  async getKey(db, userId) {
    const readTx = db.transaction(KEY_STORE, "readonly");
    const readDone = transactionDone(readTx);
    const existing = await requestResult(readTx.objectStore(KEY_STORE).get(userId));
    await readDone;
    if (existing?.key) return existing.key;
    if (!this.crypto?.subtle) throw new Error("WebCrypto \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D: \u043E\u0444\u043B\u0430\u0439\u043D-\u043A\u044D\u0448 \u043D\u0435 \u043C\u043E\u0436\u0435\u0442 \u0431\u044B\u0442\u044C \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D.");
    const key = await this.crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const writeTx = db.transaction(KEY_STORE, "readwrite");
    const writeDone = transactionDone(writeTx);
    writeTx.objectStore(KEY_STORE).add({ userId, key, createdAt: (/* @__PURE__ */ new Date()).toISOString() });
    try {
      await writeDone;
      return key;
    } catch {
      const retryTx = db.transaction(KEY_STORE, "readonly");
      const retryDone = transactionDone(retryTx);
      const raced = await requestResult(retryTx.objectStore(KEY_STORE).get(userId));
      await retryDone;
      if (raced?.key) return raced.key;
      throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u043B\u044E\u0447 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u044F \u043E\u0444\u043B\u0430\u0439\u043D-\u043A\u044D\u0448\u0430.");
    }
  }
  async read(userId, conversation) {
    if (userId === null || userId === void 0 || String(userId).length === 0 || !isPlainConversation(conversation)) return [];
    const conversationId = String(conversation.id);
    let db;
    try {
      db = await openDatabase(this.indexedDB);
      const tx = db.transaction(MESSAGE_STORE, "readonly");
      const done = transactionDone(tx);
      const record = await requestResult(tx.objectStore(MESSAGE_STORE).get([String(userId), conversationId]));
      await done;
      if (!record?.ciphertext || !record?.iv || record.aadVersion !== CACHE_AAD_VERSION) return [];
      const user = String(userId);
      const key = await this.getKey(db, user);
      if (!this.crypto?.subtle) throw new Error("WebCrypto \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
      const additionalData = new TextEncoder().encode(JSON.stringify([user, conversationId]));
      const plain = await this.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: new Uint8Array(record.iv), additionalData },
        key,
        record.ciphertext
      );
      const rows = JSON.parse(new TextDecoder().decode(plain));
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      this.logger?.warn?.("offline.messages.read.failed", {
        conversationId,
        message: error instanceof Error ? error.message : String(error)
      });
      return [];
    } finally {
      db?.close();
    }
  }
  async write(userId, conversation, messages) {
    if (userId === null || userId === void 0 || String(userId).length === 0 || !isPlainConversation(conversation) || !Array.isArray(messages)) return false;
    const conversationId = String(conversation.id);
    let db;
    try {
      if (!this.crypto?.subtle || typeof TextEncoder !== "function") throw new Error("WebCrypto \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
      const rows = messages.slice(-this.maxMessages);
      if (!rows.length) return false;
      const user = String(userId);
      db = await openDatabase(this.indexedDB);
      const key = await this.getKey(db, user);
      const iv = this.crypto.getRandomValues(new Uint8Array(12));
      const ivBuffer = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength);
      const encoded = new TextEncoder().encode(JSON.stringify(rows));
      const additionalData = new TextEncoder().encode(JSON.stringify([user, conversationId]));
      const ciphertext = await this.crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        key,
        encoded
      );
      const tx = db.transaction(MESSAGE_STORE, "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(MESSAGE_STORE).put({
        userId: user,
        conversationId,
        iv: ivBuffer,
        ciphertext,
        count: rows.length,
        aadVersion: CACHE_AAD_VERSION,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      await done;
      return true;
    } catch (error) {
      this.logger?.warn?.("offline.messages.write.failed", {
        conversationId,
        message: error instanceof Error ? error.message : String(error)
      });
      return false;
    } finally {
      db?.close();
    }
  }
  async clearConversation(userId, conversationId) {
    if (userId === null || userId === void 0 || String(userId).length === 0 || conversationId === null || conversationId === void 0 || String(conversationId).length === 0) return false;
    let db;
    try {
      db = await openDatabase(this.indexedDB);
      const tx = db.transaction(MESSAGE_STORE, "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(MESSAGE_STORE).delete([String(userId), String(conversationId)]);
      await done;
      return true;
    } catch (error) {
      this.logger?.warn?.("offline.messages.clear.failed", {
        message: error instanceof Error ? error.message : String(error)
      });
      return false;
    } finally {
      db?.close();
    }
  }
}
export {
  OfflineMessageCache
};
