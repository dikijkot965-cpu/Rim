const DB_NAME_PREFIX = 'rim-e2e-content-';
const DB_VERSION = 2;
const KEY_STORE = 'keys';
const MESSAGE_STORE = 'messages';
const SAFE_E2E_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/webm', 'audio/ogg', 'audio/mp4', 'application/pdf']);
const CONTENT_KEY_ID = 'content-key-v1';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('E2E local message database request failed.'));
  });
}
function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('E2E local message transaction failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('E2E local message transaction aborted.'));
  });
}
function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(binary);
}
function fromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function validE2EMediaDescriptor(media, { senderId, conversationId, messageId }) {
  const safeSegment = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
  if (!safeSegment(senderId) || !safeSegment(conversationId) || !/^[A-Za-z0-9_-]{1,90}$/.test(messageId) ||
      !media || media.version !== 1 || media.algorithm !== 'AES-256-GCM' ||
      media.messageId !== messageId || media.senderId !== senderId || typeof media.path !== 'string' || media.path.length > 512 ||
      media.path !== `${senderId}/${conversationId}/e2e/${messageId}.bin` ||
      typeof media.mimeType !== 'string' || !SAFE_E2E_MEDIA_TYPES.has(media.mimeType.toLowerCase()) ||
      !Number.isSafeInteger(Number(media.size)) || Number(media.size) < 1 || Number(media.size) > 10 * 1024 * 1024 ||
      typeof media.key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(media.key) ||
      typeof media.iv !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(media.iv) ||
      typeof media.sha256 !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(media.sha256)) return false;
  if (media.mimeType.toLowerCase().startsWith('audio/') &&
      (!Number.isSafeInteger(Number(media.durationSeconds)) || Number(media.durationSeconds) < 1 || Number(media.durationSeconds) > 3600)) return false;
  return true;
}

function aad(conversationId, messageId) {
  return encoder.encode(`RIM-E2E-LOCAL-CONTENT-v1|${conversationId}|${messageId}`);
}

/** Device-local encrypted cache for already-decrypted chat content. It is not a protocol store. */
export class RimE2ELocalMessageStore {
  constructor({ indexedDBRef = globalThis.indexedDB, cryptoRef = globalThis.crypto, keyRangeRef = globalThis.IDBKeyRange, getUser = null, userId = null } = {}) {
    if (!indexedDBRef?.open || !cryptoRef?.subtle || !cryptoRef?.getRandomValues) {
      throw new Error('Encrypted E2E local message storage requires IndexedDB and Web Crypto.');
    }
    this.indexedDB = indexedDBRef;
    this.crypto = cryptoRef;
    this.keyRange = keyRangeRef;
    this.getUser = getUser;
    this.userId = userId ? String(userId) : null;
    this.dbUserId = null;
    this.dbName = null;
    this.dbPromise = null;
    this.keyPromise = null;
    this.keyPromiseUserId = null;
  }

  async #currentUserId() {
    const userId = String(this.userId || this.getUser?.()?.id || '');
    if (!userId) throw new Error('Для локальной E2E-истории требуется авторизованный пользователь.');
    return userId;
  }

  async open(expectedUserId = null) {
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) {
      throw new Error('Аккаунт изменился во время операции с локальной E2E-историей. Операция остановлена.');
    }
    if (this.dbPromise && this.dbUserId === userId) {
      const pending = this.dbPromise;
      const db = await pending;
      if (String(this.getUser?.()?.id || this.userId || '') !== userId) {
        throw new Error('Аккаунт изменился при открытии локальной E2E-базы.');
      }
      return db;
    }
    if (this.dbPromise && this.dbUserId !== userId) {
      const previous = this.dbPromise;
      this.dbPromise = null;
      this.keyPromise = null;
      this.keyPromiseUserId = null;
      try { (await previous).close(); } catch { /* best effort during account switch */ }
    }
    this.dbUserId = userId;
    const digest = await this.crypto.subtle.digest('SHA-256', encoder.encode(userId));
    if (String(this.getUser?.()?.id || this.userId || '') !== userId) {
      throw new Error('Аккаунт изменился при подготовке локальной E2E-базы.');
    }
    const suffix = Array.from(new Uint8Array(digest).slice(0, 12), byte => byte.toString(16).padStart(2, '0')).join('');
    const dbName = `${DB_NAME_PREFIX}${suffix}`;
    this.dbName = dbName;
    let wasBlocked = false;
    const pending = new Promise((resolve, reject) => {
      const request = this.indexedDB.open(dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(KEY_STORE)) db.createObjectStore(KEY_STORE, { keyPath: 'id' });
        let messages;
        if (!db.objectStoreNames.contains(MESSAGE_STORE)) {
          messages = db.createObjectStore(MESSAGE_STORE, { keyPath: 'messageId' });
          messages.createIndex('conversationId', 'conversationId', { unique: false });
          messages.createIndex('timestamp', 'timestamp', { unique: false });
        } else {
          messages = request.transaction.objectStore(MESSAGE_STORE);
        }
        // Compound index lets the sidebar read one latest encrypted record per
        // secret chat instead of loading/decrypting its entire local history.
        if (!messages.indexNames.contains('conversationTimestamp')) {
          messages.createIndex('conversationTimestamp', ['conversationId', 'timestamp'], { unique: false });
        }
      };
      request.onsuccess = () => {
        // An open request can eventually succeed after first emitting a blocked event.
        // Close that late connection because this attempt has already been rejected.
        if (wasBlocked) {
          try { request.result.close(); } catch { /* best effort */ }
          return;
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error('Could not open E2E local message database.'));
      request.onblocked = () => {
        wasBlocked = true;
        reject(new Error('E2E local message database is blocked by another tab.'));
      };
    });
    this.dbPromise = pending;
    let db;
    try {
      db = await pending;
    } catch (error) {
      // A rejected open promise must never poison all later retries for this account.
      // Clear only the state belonging to this exact attempt.
      if (this.dbPromise === pending) {
        this.dbPromise = null;
        this.dbUserId = null;
        this.dbName = null;
        this.keyPromise = null;
        this.keyPromiseUserId = null;
      }
      throw error;
    }
    const currentUserId = String(this.getUser?.()?.id || this.userId || '');
    if (currentUserId !== userId || (expectedUserId && currentUserId !== String(expectedUserId))) {
      try { db.close(); } catch { /* ignore stale connection */ }
      if (this.dbPromise === pending) {
        this.dbPromise = null;
        this.dbUserId = null;
        this.keyPromise = null;
        this.keyPromiseUserId = null;
      }
      throw new Error('Аккаунт изменился при открытии локальной E2E-базы.');
    }
    return db;
  }

  async #getContentKey(expectedUserId = null) {
    const userId = String(expectedUserId || await this.#currentUserId());
    if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился перед получением ключа локальной E2E-истории.');
    if (this.keyPromise && this.keyPromiseUserId === userId) return this.keyPromise;
    const pending = (async () => {
      const db = await this.open(userId);
      const readTx = db.transaction(KEY_STORE, 'readonly');
      const existing = await requestResult(readTx.objectStore(KEY_STORE).get(CONTENT_KEY_ID));
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился при чтении ключа локальной E2E-истории.');
      if (existing?.key) return existing.key;
      const key = await this.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился при создании ключа локальной E2E-истории.');
      // Multiple tabs can initialize the same account at the same time.
      // `put()` would let the last tab silently replace the key after
      // another tab had already encrypted rows with its own key. Use the
      // object store's unique primary key as an atomic first-writer-wins lock.
      const writeTx = db.transaction(KEY_STORE, 'readwrite');
      const writeRequest = writeTx.objectStore(KEY_STORE).add({ id: CONTENT_KEY_ID, key, createdAt: Date.now() });
      try {
        await Promise.all([requestResult(writeRequest), transactionDone(writeTx)]);
        return key;
      } catch (writeError) {
        // A competing tab may have committed the key first. Re-read it and
        // use that winner; never overwrite it or return the losing key.
        const winnerTx = db.transaction(KEY_STORE, 'readonly');
        // Completion of the get request is sufficient for this readonly
        // lookup. Avoid waiting on transaction.oncomplete after the request
        // has already completed (which can race with fast IndexedDB engines).
        const winner = await requestResult(winnerTx.objectStore(KEY_STORE).get(CONTENT_KEY_ID));
        if (winner?.key) return winner.key;
        throw writeError;
      }
    })();
    this.keyPromise = pending;
    this.keyPromiseUserId = userId;
    try {
      const key = await pending;
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился после получения ключа локальной E2E-истории.');
      return key;
    } catch (error) {
      if (this.keyPromise === pending) {
        this.keyPromise = null;
        this.keyPromiseUserId = null;
      }
      throw error;
    }
  }

  async put(message, { expectedUserId = null } = {}) {
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) throw new Error('Аккаунт не совпадает с владельцем E2E-сообщения.');
    const conversationId = String(message?.conversationId || '');
    const messageId = String(message?.messageId || '');
    if (!conversationId || !messageId || conversationId.length > 128 || messageId.length > 128) {
      throw new Error('E2E local message requires bounded conversation and message identifiers.');
    }
    const content = {
      body: String(message.body ?? ''),
      senderId: String(message.senderId || ''),
      recipientId: String(message.recipientId || ''),
      direction: message.direction === 'outgoing' ? 'outgoing' : 'incoming',
      replyTo: message.replyTo ? String(message.replyTo) : null,
      timestamp: Number.isFinite(message.timestamp) ? Number(message.timestamp) : Date.now(),
    };
    if (message.scopeType != null) {
      const scopeType = String(message.scopeType);
      if (!['direct', 'group', 'private_channel'].includes(scopeType)) throw new Error('E2E local message has an invalid scope type.');
      content.scopeType = scopeType;
    }
    if (message.scopeEpoch != null) {
      const scopeEpoch = Number(message.scopeEpoch);
      if (!Number.isSafeInteger(scopeEpoch) || scopeEpoch < 0) throw new Error('E2E local message has an invalid scope epoch.');
      content.scopeEpoch = scopeEpoch;
    }
    if (message.clientMessageId != null) {
      const clientMessageId = String(message.clientMessageId);
      if (!clientMessageId || clientMessageId.length > 128) throw new Error('E2E local message has an invalid client message ID.');
      content.clientMessageId = clientMessageId;
    }
    if (message.deliveryState != null) {
      const deliveryState = String(message.deliveryState);
      if (!['pending', 'sent', 'failed'].includes(deliveryState)) throw new Error('E2E local message has an invalid delivery state.');
      content.deliveryState = deliveryState;
    }
    if (message.lastDeliveryError != null) content.lastDeliveryError = String(message.lastDeliveryError).slice(0, 240);
    if (message.recordType != null) {
      if (String(message.recordType) !== 'scope') throw new Error('E2E local message has an invalid record type.');
      content.recordType = 'scope';
    }
    if (message.media !== undefined) {
      const logicalMessageId = messageId.startsWith(`${content.senderId}:`)
        ? messageId.slice(content.senderId.length + 1)
        : String(message.media?.messageId || '');
      if (!validE2EMediaDescriptor(message.media, {
        senderId: content.senderId, conversationId, messageId: logicalMessageId
      })) {
        throw new Error('E2E local media descriptor failed authentication-context validation.');
      }
      content.media = { ...message.media };
    }
    const iv = this.crypto.getRandomValues(new Uint8Array(12));
    const key = await this.#getContentKey(userId);
    if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился перед шифрованием локальной E2E-истории.');
    const encrypted = await this.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad(conversationId, messageId), tagLength: 128 },
      key,
      encoder.encode(JSON.stringify(content)),
    );
    if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился во время шифрования локальной E2E-истории. Запись отменена.');
    const db = await this.open(userId);
    const tx = db.transaction(MESSAGE_STORE, 'readwrite');
    tx.objectStore(MESSAGE_STORE).put({
      messageId, conversationId, timestamp: content.timestamp,
      iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)),
      createdAt: Date.now(), version: 1,
    });
    await transactionDone(tx);
    if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился после записи локальной E2E-истории.');
    return { messageId, conversationId, ...content };
  }

  async acceptIncoming(envelope, { expectedUserId = null } = {}) {
    let content;
    try { content = JSON.parse(String(envelope?.content || '')); } catch { return null; }
    const senderId = String(envelope?.senderId || '');
    const userId = await this.#currentUserId();

    // Signal's sent-sync transcript wraps the original serialized content in
    // base64. It is sent only to this account's linked devices; never accept a
    // sent transcript attributed to another account as an outgoing local row.
    const sync = content?.syncMessage;
    if (sync && typeof sync === 'object' && sync.type === 'sent') {
      const serializedContent = sync.sent?.serializedContent;
      if (senderId !== userId || typeof serializedContent !== 'string' || serializedContent.length > 24000) return null;
      try {
        content = JSON.parse(decoder.decode(fromBase64(serializedContent)));
      } catch {
        return null;
      }
    }

    const isText = content?.type === 'rim.chat.text.v1';
    const isMedia = content?.type === 'rim.chat.media.v1';
    if ((!isText && !isMedia) || !content.conversationId || typeof content.body !== 'string' || !senderId) return null;
    const logicalMessageId = typeof content.messageId === 'string' ? content.messageId.trim() : '';
    if (!logicalMessageId || logicalMessageId.length > 90) return null;
    if (isMedia && !validE2EMediaDescriptor(content.media, {
      senderId, conversationId: String(content.conversationId), messageId: logicalMessageId
    })) return null;
    const stableMessageId = `${senderId}:${logicalMessageId}`;
    if (stableMessageId.length > 128) return null;
    return this.put({
      messageId: stableMessageId,
      conversationId: content.conversationId,
      body: content.body,
      ...(isMedia ? { media: content.media } : {}),
      senderId,
      recipientId: content.recipientId || '',
      replyTo: content.replyTo || null,
      timestamp: Number(content.timestamp || envelope.timestamp || Date.now()),
      direction: senderId === userId ? 'outgoing' : 'incoming',
      ...(typeof content.scopeType === 'string' ? { scopeType: content.scopeType } : {}),
      ...(content.scopeEpoch != null ? { scopeEpoch: Number(content.scopeEpoch) } : {}),
      ...(content.clientMessageId ? { clientMessageId: String(content.clientMessageId) } : {}),
    }, { expectedUserId });
  }

  async putScopeMetadata({ conversationId, scopeType, scopeEpoch }, { expectedUserId = null } = {}) {
    const id = String(conversationId || '');
    const type = String(scopeType || '');
    const epoch = Number(scopeEpoch);
    if (!id || !['direct', 'group'].includes(type) || scopeEpoch == null || !Number.isSafeInteger(epoch) || epoch < 0) {
      throw new Error('E2E scope metadata requires a valid conversation, scope type and epoch.');
    }
    const userId = await this.#currentUserId();
    return this.put({
      messageId: `__rim_e2e_scope__:${id}`, conversationId: id,
      body: '', senderId: userId, recipientId: '', direction: 'incoming',
      scopeType: type, scopeEpoch: epoch, recordType: 'scope', timestamp: 0
    }, { expectedUserId: expectedUserId || userId });
  }

  async getScopeMetadata(conversationId, { expectedUserId = null } = {}) {
    const id = String(conversationId || '');
    if (!id) return null;
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) throw new Error('Аккаунт не совпадает с владельцем E2E scope metadata.');
    const db = await this.open(userId);
    const tx = db.transaction(MESSAGE_STORE, 'readonly');
    const completed = transactionDone(tx);
    const row = await requestResult(tx.objectStore(MESSAGE_STORE).get(`__rim_e2e_scope__:${id}`));
    await completed;
    if (!row) return null;
    const key = await this.#getContentKey(userId);
    try {
      const plaintext = await this.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromBase64(row.iv), additionalData: aad(row.conversationId, row.messageId), tagLength: 128 },
        key,
        fromBase64(row.ciphertext),
      );
      const content = JSON.parse(decoder.decode(plaintext));
      if (content.recordType !== 'scope' || !['direct', 'group'].includes(content.scopeType) || !Number.isSafeInteger(Number(content.scopeEpoch))) return null;
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился при чтении E2E scope metadata.');
      return { conversationId: id, scopeType: content.scopeType, scopeEpoch: Number(content.scopeEpoch) };
    } catch (error) {
      if (error?.message?.includes('Аккаунт изменился')) throw error;
      return null;
    }
  }

  async putPendingOutgoing(message, { expectedUserId = null } = {}) {
    if (!['direct', 'group'].includes(String(message?.scopeType || ''))) {
      throw new Error('Encrypted offline outbox supports only E2E direct chats and private groups.');
    }
    if (!message?.clientMessageId || message.scopeEpoch == null || !Number.isSafeInteger(Number(message.scopeEpoch)) || Number(message.scopeEpoch) < 0) {
      throw new Error('Encrypted offline outbox requires a stable client ID and scope epoch.');
    }
    return this.put({ ...message, direction: 'outgoing', deliveryState: 'pending' }, { expectedUserId });
  }

  async listPendingOutgoing({ limit = 100, expectedUserId = null } = {}) {
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) throw new Error('Аккаунт не совпадает с владельцем E2E-очереди.');
    const db = await this.open(userId);
    const tx = db.transaction(MESSAGE_STORE, 'readonly');
    const completed = transactionDone(tx);
    const rows = await requestResult(tx.objectStore(MESSAGE_STORE).getAll());
    await completed;
    if (rows.length > 5000) throw new Error('E2E local history exceeds the safe encrypted outbox scan limit.');
    const key = await this.#getContentKey(userId);
    const pending = [];
    for (const row of rows) {
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился при чтении E2E-очереди.');
      let content;
      try {
        const plaintext = await this.crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: fromBase64(row.iv), additionalData: aad(row.conversationId, row.messageId), tagLength: 128 },
          key,
          fromBase64(row.ciphertext),
        );
        content = JSON.parse(decoder.decode(plaintext));
      } catch {
        continue;
      }
      if (content.direction === 'outgoing' && content.deliveryState === 'pending' && content.clientMessageId) {
        pending.push({ messageId: row.messageId, conversationId: row.conversationId, ...content });
      }
    }
    return pending.sort((a, b) => Number(a.timestamp) - Number(b.timestamp)).slice(0, Math.max(1, Math.min(500, Number(limit) || 100)));
  }

  async updateOutgoingDeliveryState(messageId, deliveryState, { expectedUserId = null, lastError = null, expectedCurrentState = null } = {}) {
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) throw new Error('Аккаунт не совпадает с владельцем E2E-очереди.');
    if (!['pending', 'sent', 'failed'].includes(String(deliveryState))) throw new Error('Invalid E2E outbox delivery state.');
    const db = await this.open(userId);
    const readTx = db.transaction(MESSAGE_STORE, 'readonly');
    const readDone = transactionDone(readTx);
    const row = await requestResult(readTx.objectStore(MESSAGE_STORE).get(String(messageId)));
    await readDone;
    if (!row) return false;
    const key = await this.#getContentKey(userId);
    let content;
    try {
      const plaintext = await this.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromBase64(row.iv), additionalData: aad(row.conversationId, row.messageId), tagLength: 128 },
        key,
        fromBase64(row.ciphertext),
      );
      content = JSON.parse(decoder.decode(plaintext));
    } catch {
      return false;
    }
    if (content.direction !== 'outgoing') return false;
    if (expectedCurrentState != null && content.deliveryState !== String(expectedCurrentState)) return false;
    content.deliveryState = String(deliveryState);
    if (lastError != null) content.lastDeliveryError = String(lastError).slice(0, 240);
    else delete content.lastDeliveryError;
    const iv = this.crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await this.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad(row.conversationId, row.messageId), tagLength: 128 },
      key,
      encoder.encode(JSON.stringify(content)),
    );
    if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился перед обновлением статуса E2E-очереди.');
    const writeTx = db.transaction(MESSAGE_STORE, 'readwrite');
    const writeDone = transactionDone(writeTx);
    writeTx.objectStore(MESSAGE_STORE).put({
      ...row, iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)), createdAt: Date.now()
    });
    await writeDone;
    if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился после обновления статуса E2E-очереди.');
    return true;
  }

  async getLatestConversationMessage(conversationId, { expectedUserId = null } = {}) {
    const id = String(conversationId || '');
    if (!id) return null;
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) {
      throw new Error('Аккаунт не совпадает с владельцем запрашиваемой E2E-истории.');
    }
    const db = await this.open(userId);
    const tx = db.transaction(MESSAGE_STORE, 'readonly');
    const completed = transactionDone(tx);
    const index = tx.objectStore(MESSAGE_STORE).index('conversationTimestamp');
    let cursor;
    if (this.keyRange?.bound && index.openCursor) {
      cursor = await requestResult(index.openCursor(
        this.keyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]), 'prev'
      ));
    } else {
      // Compatibility fallback for constrained test/browser runtimes.
      const rows = await requestResult(tx.objectStore(MESSAGE_STORE).index('conversationId').getAll(id));
      cursor = rows.sort((a, b) => Number(a.timestamp) - Number(b.timestamp))
        .slice(-1).map(value => ({ value }))[0] || null;
    }
    await completed;
    const row = cursor?.value;
    if (!row || String(await this.#currentUserId()) !== userId) return null;
    const key = await this.#getContentKey(userId);
    let plaintext;
    try {
      plaintext = await this.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromBase64(row.iv), additionalData: aad(row.conversationId, row.messageId), tagLength: 128 },
        key,
        fromBase64(row.ciphertext)
      );
    } catch {
      return null;
    }
    if (String(await this.#currentUserId()) !== userId) {
      throw new Error('Аккаунт изменился при расшифровке последнего локального E2E-сообщения.');
    }
    const content = JSON.parse(decoder.decode(plaintext));
    if (content.recordType === 'scope') return null;
    return { messageId: row.messageId, conversationId: row.conversationId, ...content };
  }

  async getConversation(conversationId, { limit = 200, expectedUserId = null } = {}) {
    const id = String(conversationId || '');
    if (!id) return [];
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) throw new Error('Аккаунт не совпадает с владельцем запрашиваемой E2E-истории.');
    const db = await this.open(userId);
    const tx = db.transaction(MESSAGE_STORE, 'readonly');
    const rows = await requestResult(tx.objectStore(MESSAGE_STORE).index('conversationId').getAll(id));
    const key = await this.#getContentKey(userId);
    const messages = [];
    for (const row of rows.sort((a, b) => Number(a.timestamp) - Number(b.timestamp)).slice(-Math.max(1, Math.min(5000, limit)))) {
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился при чтении локальной E2E-истории.');
      let plaintext;
      try {
        plaintext = await this.crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: fromBase64(row.iv), additionalData: aad(row.conversationId, row.messageId), tagLength: 128 },
          key,
          fromBase64(row.ciphertext),
        );
      } catch {
        // A damaged or mismatched local row is skipped; it never falls back to plaintext.
        continue;
      }
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился при расшифровке локальной E2E-истории.');
      const content = JSON.parse(decoder.decode(plaintext));
      if (content.recordType === 'scope') continue;
      messages.push({ messageId: row.messageId, conversationId: row.conversationId, ...content });
    }
    return messages;
  }

  async searchConversation(conversationId, rawQuery, { limit = 30, expectedUserId = null } = {}) {
    const query = String(rawQuery ?? '').trim().toLocaleLowerCase();
    if (query.length < 2) throw new Error('Для поиска нужно не менее двух символов.');
    // Decrypt only this account's local cache. No plaintext query or result is sent to Supabase.
    const id = String(conversationId || '');
    if (!id) return [];
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) throw new Error('Аккаунт не совпадает с владельцем запрашиваемой E2E-истории.');
    const db = await this.open(userId);
    const tx = db.transaction(MESSAGE_STORE, 'readonly');
    const rows = await requestResult(tx.objectStore(MESSAGE_STORE).index('conversationId').getAll(id));
    if (rows.length > 5000) throw new Error('Для поиска переписка содержит более 5000 локальных сообщений. Поиск остановлен без неполного результата.');
    const key = await this.#getContentKey(userId);
    const matches = [];
    for (const row of rows) {
      if (String(await this.#currentUserId()) !== userId) throw new Error('Аккаунт изменился при поиске локальной E2E-истории.');
      try {
        const plaintext = await this.crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: fromBase64(row.iv), additionalData: aad(row.conversationId, row.messageId), tagLength: 128 },
          key,
          fromBase64(row.ciphertext),
        );
        const content = JSON.parse(decoder.decode(plaintext));
        if (content.recordType === 'scope') continue;
        const message = { messageId: row.messageId, conversationId: row.conversationId, ...content };
        if (String(message.body || '').toLocaleLowerCase().includes(query)) matches.push(message);
      } catch {
        // Corrupt local rows are skipped; they are never searched as raw bytes.
      }
    }
    return matches
      .sort((left, right) => Number(right.timestamp) - Number(left.timestamp))
      .slice(0, Math.max(1, Math.min(100, Number(limit) || 30)));
  }

  async removeConversation(conversationId, { expectedUserId = null } = {}) {
    const userId = await this.#currentUserId();
    if (expectedUserId && userId !== String(expectedUserId)) {
      throw new Error('Аккаунт изменился перед очисткой локальной E2E-истории.');
    }
    const db = await this.open(userId);
    const tx = db.transaction(MESSAGE_STORE, 'readwrite');
    const completed = transactionDone(tx);
    const store = tx.objectStore(MESSAGE_STORE);
    const rows = await requestResult(store.index('conversationId').getAllKeys(String(conversationId)));
    if (expectedUserId && String(await this.#currentUserId()) !== userId) {
      await completed;
      throw new Error('Аккаунт изменился во время очистки локальной E2E-истории.');
    }
    for (const key of rows) store.delete(key);
    await completed;
    return rows.length;
  }

  async clear() {
    const db = await this.open();
    const tx = db.transaction([KEY_STORE, MESSAGE_STORE], 'readwrite');
    tx.objectStore(KEY_STORE).clear();
    tx.objectStore(MESSAGE_STORE).clear();
    await transactionDone(tx);
    this.keyPromise = null;
  }

  close() {
    this.dbPromise?.then(db => db.close()).catch(() => {});
    this.dbPromise = null;
    this.keyPromise = null;
    this.keyPromiseUserId = null;
    this.dbUserId = null;
    this.dbName = null;
  }
}

export const __localMessageStoreInternals = Object.freeze({ toBase64, fromBase64, aad });
