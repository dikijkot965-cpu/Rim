const RECORD_VERSION = 2;
const RECORD_PREFIX = 'open-e2ee:group-state:v2:';
const V1_RECORD_PREFIX = 'open-e2ee:group-state:v1:';
const INDEX_KEY = 'open-e2ee:group-state:v2-index';
const BYTES_TAG = '__openE2eeGroupBytes';

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function encodeRecord(record) {
  return JSON.stringify(record, (_key, value) => {
    if (value instanceof Uint8Array) return { [BYTES_TAG]: bytesToBase64(value) };
    return value;
  });
}

function decodeRecord(encoded) {
  return JSON.parse(encoded, (_key, value) => {
    if (value && typeof value === 'object' && Object.keys(value).length === 1 &&
        typeof value[BYTES_TAG] === 'string') return base64ToBytes(value[BYTES_TAG]);
    return value;
  });
}

function newReceiveRecord(source = 'local') {
  return { requiredRevision: 0, source, init: { attempts: 0, nextAttemptAt: 0 } };
}

function receivePart(record) {
  const { version: _version, masterKey: _masterKey, state: _state, senderKeyRotationBarrier: _barrier, ...receive } = record;
  return JSON.parse(JSON.stringify(receive));
}

function parseIndex(encoded) {
  if (encoded === null) return [];
  const parsed = JSON.parse(encoded);
  if (!Array.isArray(parsed) || !parsed.every(id => typeof id === 'string' && id.length > 0)) {
    throw new Error('The Signal group-state index is malformed.');
  }
  return [...new Set(parsed)];
}

/**
 * RIM adapter for the SDK's public GroupStateStore contract. It deliberately
 * uses the SDK v14.7 metadata keys and record encoding so existing local group
 * keys and receive state remain readable when the app injects the adapter.
 */
export class RimSignalGroupStateStore {
  constructor(storage) {
    if (!storage || typeof storage.getMetadata !== 'function' ||
        typeof storage.setMetadata !== 'function' || typeof storage.deleteMetadata !== 'function') {
      throw new TypeError('A Signal local store with metadata operations is required for group state.');
    }
    this.storage = storage;
    this.locks = new Map();
    this.indexLock = Promise.resolve();
    this.migrated = new Set();
    this.indexed = new Set();
  }

  #validateGroupId(groupId) {
    if (typeof groupId !== 'string' || !groupId || groupId.length > 256) {
      throw new TypeError('Signal group ID is invalid.');
    }
    return groupId;
  }

  #key(groupId) { return `${RECORD_PREFIX}${groupId}`; }
  #legacyKey(groupId) { return `${V1_RECORD_PREFIX}${groupId}`; }

  async #withLock(groupId, operation) {
    const previous = this.locks.get(groupId) || Promise.resolve();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const tail = previous.then(() => gate);
    this.locks.set(groupId, tail);
    await previous;
    try { return await operation(); }
    finally {
      release();
      if (this.locks.get(groupId) === tail) this.locks.delete(groupId);
    }
  }

  async #index() {
    return parseIndex(await this.storage.getMetadata(INDEX_KEY));
  }

  async #changeIndex(apply) {
    const previous = this.indexLock;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    this.indexLock = previous.then(() => gate);
    await previous;
    try {
      const ids = await this.#index();
      const next = apply(ids);
      if (!Array.isArray(next) || !next.every(id => typeof id === 'string')) {
        throw new Error('Signal group-state index update is invalid.');
      }
      await this.storage.setMetadata(INDEX_KEY, JSON.stringify([...new Set(next)].sort()));
      this.indexed.clear();
      for (const id of next) this.indexed.add(id);
    } finally {
      release();
    }
  }

  async #write(groupId, record) {
    await this.#changeIndex(ids => ids.includes(groupId) ? ids : [...ids, groupId]);
    await this.storage.setMetadata(this.#key(groupId), encodeRecord({ ...record, version: RECORD_VERSION }));
    await this.storage.deleteMetadata(this.#legacyKey(groupId));
    this.migrated.add(groupId);
  }

  async #remove(groupId) {
    await this.storage.deleteMetadata(this.#legacyKey(groupId));
    await this.storage.deleteMetadata(this.#key(groupId));
    await this.#changeIndex(ids => ids.filter(id => id !== groupId));
    this.migrated.delete(groupId);
    this.indexed.delete(groupId);
  }

  async #load(groupId) {
    const encoded = await this.storage.getMetadata(this.#key(groupId));
    if (encoded !== null) {
      const record = decodeRecord(encoded);
      if (record?.version !== RECORD_VERSION) throw new Error('Unsupported Signal group-state record version.');
      if (!this.migrated.has(groupId)) {
        await this.storage.deleteMetadata(this.#legacyKey(groupId));
        this.migrated.add(groupId);
      }
      return record;
    }
    const legacy = await this.storage.getMetadata(this.#legacyKey(groupId));
    if (legacy === null) return null;
    const old = decodeRecord(legacy);
    if (old?.version !== 1) throw new Error('Unsupported legacy Signal group-state record version.');
    const { version: _version, ...fields } = old;
    const migrated = { ...fields, ...newReceiveRecord('local'), version: RECORD_VERSION };
    await this.#write(groupId, migrated);
    return migrated;
  }

  async #update(groupId, apply) {
    this.#validateGroupId(groupId);
    return this.#withLock(groupId, async () => {
      const current = await this.#load(groupId) || { ...newReceiveRecord('local'), version: RECORD_VERSION };
      const next = apply(current);
      await this.#write(groupId, next);
      return next;
    });
  }

  async storeMasterKey(groupId, masterKey) {
    if (!(masterKey instanceof Uint8Array) || masterKey.length !== 32) throw new TypeError('Signal group master key must contain 32 bytes.');
    await this.#update(groupId, record => ({ ...record, masterKey: new Uint8Array(masterKey) }));
  }

  async getMasterKey(groupId) {
    this.#validateGroupId(groupId);
    const record = await this.#withLock(groupId, () => this.#load(groupId));
    return record?.masterKey ? new Uint8Array(record.masterKey) : null;
  }

  async deleteMasterKey(groupId) {
    await this.#update(groupId, record => {
      const next = { ...record };
      delete next.masterKey;
      return next;
    });
  }

  async storeGroupState(groupId, state) {
    await this.#update(groupId, record => {
      const next = { ...record, state: decodeRecord(encodeRecord(state)) };
      delete next.unverified;
      return next;
    });
  }

  async storeGroupStateWithSenderKeyRotationBarrier(groupId, state) {
    await this.#update(groupId, record => {
      const next = { ...record, state: decodeRecord(encodeRecord(state)), senderKeyRotationBarrier: state.revision };
      delete next.unverified;
      return next;
    });
  }

  async getGroupState(groupId) {
    this.#validateGroupId(groupId);
    const record = await this.#withLock(groupId, () => this.#load(groupId));
    return record?.state ? decodeRecord(encodeRecord(record.state)) : null;
  }

  async getSenderKeyRotationBarrier(groupId) {
    this.#validateGroupId(groupId);
    const record = await this.#withLock(groupId, () => this.#load(groupId));
    return record?.senderKeyRotationBarrier ?? null;
  }

  async clearSenderKeyRotationBarrier(groupId, expectedRevision) {
    await this.#update(groupId, record => {
      const next = { ...record };
      if (next.senderKeyRotationBarrier === expectedRevision) delete next.senderKeyRotationBarrier;
      return next;
    });
  }

  async deleteGroupState(groupId) {
    await this.#update(groupId, record => {
      const next = { ...record };
      delete next.state;
      delete next.senderKeyRotationBarrier;
      return next;
    });
  }

  async getGroupReceiveRecord(groupId) {
    this.#validateGroupId(groupId);
    const record = await this.#withLock(groupId, () => this.#load(groupId));
    return record ? receivePart(record) : null;
  }

  async updateGroupReceiveRecord(groupId, apply) {
    this.#validateGroupId(groupId);
    if (typeof apply !== 'function') throw new TypeError('Group receive-record updater must be a function.');
    return this.#withLock(groupId, async () => {
      const current = await this.#load(groupId);
      const nextReceive = apply(current ? receivePart(current) : null);
      if (nextReceive === null) {
        if (current) await this.#remove(groupId);
        return null;
      }
      if (!nextReceive || !Number.isInteger(nextReceive.requiredRevision) || nextReceive.requiredRevision < 0 ||
          typeof nextReceive.source !== 'string' || !nextReceive.init || !Number.isFinite(nextReceive.init.attempts) ||
          !Number.isFinite(nextReceive.init.nextAttemptAt)) {
        throw new Error('Signal group receive record is invalid.');
      }
      const next = {
        ...(current?.masterKey ? { masterKey: current.masterKey } : {}),
        ...(current?.state ? { state: current.state } : {}),
        ...(current?.senderKeyRotationBarrier !== undefined ? { senderKeyRotationBarrier: current.senderKeyRotationBarrier } : {}),
        ...JSON.parse(JSON.stringify(nextReceive)),
        version: RECORD_VERSION
      };
      await this.#write(groupId, next);
      return receivePart(next);
    });
  }

  async listGroupReceiveRecords() {
    return this.#index();
  }
}
