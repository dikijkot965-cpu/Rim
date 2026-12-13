import { RimE2EDeviceLinkTransferCoordinator } from './device-link-transfer-coordinator.js';
import { RimSignalGroupStateStore } from './signal-group-state-store.js';

function createDocumentAppState(environment) {
  const document = environment?.document;
  if (!document || typeof document.addEventListener !== 'function') return null;
  return {
    currentState: document.visibilityState === 'hidden' ? 'background' : 'active',
    addEventListener(type, listener) {
      if (type !== 'change') throw new TypeError('Unsupported application lifecycle event.');
      const onVisibilityChange = () => listener(document.visibilityState === 'hidden' ? 'background' : 'active');
      document.addEventListener('visibilitychange', onVisibilityChange);
      return {
        remove() {
          document.removeEventListener?.('visibilitychange', onVisibilityChange);
        }
      };
    }
  };
}

function bindDocumentRelayLifecycleFallback(client, appState) {
  let stoppedByBinding = false;
  const apply = state => {
    if (state === 'background') {
      if (stoppedByBinding || client.relayConnectionState?.state === 'stopped') return;
      stoppedByBinding = true;
      try { client.stopRelaySubscription?.(); } catch { /* SDK lifecycle binding is best effort */ }
    } else if (state === 'active' && stoppedByBinding) {
      stoppedByBinding = false;
      try {
        Promise.resolve(client.startRelaySubscription?.()).catch(() => {});
      } catch { /* SDK lifecycle binding is best effort */ }
    }
  };
  const subscription = appState.addEventListener('change', apply);
  apply(appState.currentState);
  return () => {
    if (typeof subscription === 'function') subscription();
    else subscription?.remove?.();
  };
}
import {
  RimE2EDeviceLinkApprovalVault,
  createPrimaryApprovalKeyEnrollmentChallenge,
  signSignalIdentityChallenge
} from './device-link-approval-vault.js';

/**
 * OpenE2EE Signal Protocol SDK adapter for the browser runtime.
 *
 * Direct chats, private groups and private channels use pairwise Signal SDK
 * fan-out and a device-local encrypted timeline. A scope is ready only after
 * a real production challenge/ack exchange has been verified for its members.
 */
const REQUIRED_RELAY_METHODS = Object.freeze([
  'send', 'subscribe', 'subscribeRelayConnectionState', 'markDelivered',
  'getDevices', 'registerDevice', 'setCurrentDevice', 'removeDevice', 'provisionIdentityKey',
  'rotateIdentityKey', 'getIdentityKey', 'uploadPreKeys', 'fetchPreKeyBundle',
  'getPreKeyCount', 'getPreKeyInventory', 'clearStaleKemPreKeys',
  'publishPlannedPreKeys', 'getActiveDevices', 'getEcSignedPreKeyMetadata',
  'getKemLastResortPreKeyMetadata'
]);

/** Reject partial/mock transports before the SDK can mistake them for a relay. */
export function inspectSignalRelayContract(relay) {
  if (!relay || typeof relay !== 'object') return { valid: false, missing: [...REQUIRED_RELAY_METHODS, 'relayConnectionState'] };
  const missing = REQUIRED_RELAY_METHODS.filter(name => typeof relay[name] !== 'function');
  const connection = relay.relayConnectionState;
  if (!connection || typeof connection !== 'object' || !['stopped', 'connecting', 'connected', 'reconnecting'].includes(connection.state) || !Number.isFinite(connection.since)) missing.push('relayConnectionState');
  return { valid: missing.length === 0, missing };
}

export class RimSignalProtocolRuntime {
  constructor({ getUser, relayFactory = null, getDeviceLinkClient = null, requirePrimaryDeviceLinkProof = false, deviceLinkApprovalKeyStore = null, deviceLinkApprovalVaultFactory = null, groupStoreFactory = null, messageStore = null, onDecryptedMessage = null, onOutgoingMessage = null, authorizePeerVerification = null, diagnostics = null, logger = null,
    importSdk = () => import('@open-e2ee/signal-protocol-sdk'),
    importWebSqliteStore = () => import('@open-e2ee/signal-protocol-sdk/local/store/web-sqlite'),
    importWebStore = () => import('@open-e2ee/signal-protocol-sdk/local/store/web'),
    importClientModule = () => import('@open-e2ee/signal-protocol-sdk/client'),
    environment = globalThis } = {}) {
    this.getUser = getUser;
    this.relayFactory = relayFactory;
    this.getDeviceLinkClient = getDeviceLinkClient;
    this.requirePrimaryDeviceLinkProof = requirePrimaryDeviceLinkProof === true;
    this.deviceLinkApprovalKeyStore = deviceLinkApprovalKeyStore;
    this.deviceLinkApprovalVaultFactory = deviceLinkApprovalVaultFactory;
    this.groupStoreFactory = groupStoreFactory;
    this.groupStore = null;
    this.deviceLinkApprovalVault = null;
    this.onDecryptedMessage = onDecryptedMessage;
    this.onOutgoingMessage = onOutgoingMessage;
    this.authorizePeerVerification = authorizePeerVerification;
    this.diagnostics = diagnostics;
    this.messageStore = messageStore;
    this.logger = logger;
    this.importSdk = importSdk;
    this.importWebSqliteStore = importWebSqliteStore;
    this.importWebStore = importWebStore;
    this.importClientModule = importClientModule;
    this.environment = environment;
    this.client = null;
    this.storage = null;
    this.relay = null;
    this.userId = null;
    this.deviceId = 1;
    this.lastSentTimestamp = 0;
    this.initializing = null;
    this.incomingStarting = null;
    this.incomingClient = null;
    this.disposing = null;
    this.preopenedDeviceStore = null;
    this.preopeningDeviceStore = null;
    // Invalidates any in-flight initialization/startup when the runtime is
    // explicitly disposed, even if the authenticated account did not change.
    this.lifecycleGeneration = 0;
    this.pendingPeerVerifications = new Map();
    this.relayStateUnsubscribe = null;
    this.relayConnectionListeners = new Set();
    this.relayLifecycleUnsubscribe = null;
    this.preKeyMaintenancePromise = null;
    this.verifiedScopes = new Set();
    this.state = 'stopped';
    this.protocolReady = false;
  }

  getDeviceLinkApprovalVault() {
    const userId = String(this.getUser?.()?.id || '');
    if (!userId) throw new Error('Для E2E-привязки требуется авторизация в RIM.');
    if (!this.requirePrimaryDeviceLinkProof) throw new Error('Защищённая привязка вторичных устройств выключена до применения серверной миграции.');
    if (!this.deviceLinkApprovalVault || this.deviceLinkApprovalVault.userId !== userId) {
      this.deviceLinkApprovalVault = this.#createDeviceLinkApprovalVault(userId);
    }
    return this.deviceLinkApprovalVault;
  }

  createDeviceLinkTransferCoordinator({ transferVault = null, storage = this.storage, groupStore = this.groupStore || this.preopenedDeviceStore?.groupStore || null } = {}) {
    const userId = String(this.getUser?.()?.id || '');
    if (!userId) throw new Error('Для E2E-привязки требуется авторизация в RIM.');
    const deviceLinkClient = this.getDeviceLinkClient?.();
    if (!deviceLinkClient) throw new Error('Supabase E2E device-link client is unavailable.');
    return new RimE2EDeviceLinkTransferCoordinator({
      userId,
      deviceLinkClient,
      approvalVault: this.getDeviceLinkApprovalVault(),
      transferVault,
      storage,
      groupStore,
      cryptoRef: this.environment.crypto
    });
  }

  async openLinkedDeviceStore(deviceId) {
    const userId = String(this.getUser?.()?.id || '');
    const slot = Number(deviceId);
    if (!userId) throw new Error('Для привязки E2E-устройства требуется авторизация в РИМ.');
    if (!this.requirePrimaryDeviceLinkProof) throw new Error('Защищённая привязка вторичных устройств выключена до применения серверной миграции.');
    if (!Number.isInteger(slot) || slot < 2 || slot > 5) throw new TypeError('Номер вторичного E2E-устройства должен находиться в диапазоне 2–5.');
    if (this.client || this.initializing) throw new Error('Нельзя открыть хранилище привязки после запуска Signal runtime.');
    if (this.preopenedDeviceStore) {
      if (this.preopenedDeviceStore.userId !== userId || this.preopenedDeviceStore.deviceId !== slot) {
        throw new Error('Для этого аккаунта уже открыто хранилище другого E2E-устройства.');
      }
      return this.preopenedDeviceStore.storage;
    }
    if (this.preopeningDeviceStore) {
      if (this.preopeningDeviceStore.userId !== userId || this.preopeningDeviceStore.deviceId !== slot) {
        throw new Error('Параллельно открывается хранилище другого E2E-устройства.');
      }
      return this.preopeningDeviceStore.task;
    }
    const generation = this.lifecycleGeneration;
    const task = (async () => {
      if (!this.environment.isSecureContext || !this.environment.indexedDB || !this.environment.crypto?.subtle) {
        throw new Error('Для E2E нужны HTTPS, IndexedDB и Web Crypto в браузере.');
      }
      const webSqlite = await this.importWebSqliteStore();
      this.#assertActiveAccount(userId, 'загрузка хранилища привязки устройства', generation);
      if (typeof webSqlite.webSqliteStore !== 'function') throw new Error('OPFS SQLite store недоступен в установленной версии Signal SDK.');
      const digest = await this.environment.crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId));
      const suffix = Array.from(new Uint8Array(digest).slice(0, 12), byte => byte.toString(16).padStart(2, '0')).join('');
      const name = `rim-signal-${suffix}-d${slot}.db`;
      let storage;
      let storageBackend = 'web-sqlite-opfs';
      try {
        storage = await webSqlite.webSqliteStore({
          name,
          encryptionAtRest: true,
          workerUrl: new URL('./e2e/sqlite-worker.js', import.meta.url),
          wasmUrl: new URL('./e2e/sqlite3.wasm', import.meta.url)
        });
        this.#assertActiveAccount(userId, 'открытие OPFS-хранилища привязки устройства', generation);
      } catch (error) {
        const code = error?.code || error?.cause?.code || '';
        if (code !== 'OPFS_UNAVAILABLE') {
          try { await storage?.close?.(); } catch { /* preserve the original error */ }
          throw error;
        }
        try {
          const webStore = await this.importWebStore();
          this.#assertActiveAccount(userId, 'загрузка IndexedDB-хранилища привязки устройства', generation);
          if (typeof webStore.IndexedDbSignalProtocolStore !== 'function') throw new Error('IndexedDB fallback is unavailable in the installed Signal SDK.');
          storage = new webStore.IndexedDbSignalProtocolStore();
          storage.dbName = name;
          storage.storeIdentity = name;
          await storage.initialize();
          this.#assertActiveAccount(userId, 'открытие IndexedDB-хранилища привязки устройства', generation);
          storageBackend = 'indexeddb-record-cipher-fallback';
        } catch (fallbackError) {
          try { await storage?.close?.(); } catch { /* preserve the original error */ }
          throw fallbackError;
        }
      }
      let groupStore = null;
      try {
        groupStore = this.groupStoreFactory ? await this.groupStoreFactory({ userId, storage }) : null;
        if (!groupStore && typeof storage.getMetadata === 'function' &&
            typeof storage.setMetadata === 'function' && typeof storage.deleteMetadata === 'function') {
          groupStore = new RimSignalGroupStateStore(storage);
        }
      } catch (error) {
        try { await storage?.close?.(); } catch { /* preserve the group-store error */ }
        throw error;
      }
      this.preopenedDeviceStore = { userId, deviceId: slot, storage, storageBackend, groupStore };
      return storage;
    })();
    this.preopeningDeviceStore = { userId, deviceId: slot, task };
    try { return await task; }
    finally { if (this.preopeningDeviceStore?.task === task) this.preopeningDeviceStore = null; }
  }

  async initialize() {
    // A caller must never open a new SDK client while a previous client's
    // stop/close sequence is still running.
    if (this.disposing) await this.disposing.catch(() => {});
    if (this.preopeningDeviceStore) await this.preopeningDeviceStore.task;
    if (this.initializing) {
      const pending = this.initializing;
      await pending.catch(() => {});
      const activeUserId = String(this.getUser?.()?.id || '');
      if (this.client && this.userId === activeUserId) return this.client;
      // Another waiter may already have started initialization for the newly
      // active account. Join it instead of opening a second SDK/store pair.
      if (this.initializing && this.initializing !== pending) return this.initialize();
    }
    const requestedUserId = String(this.getUser?.()?.id || '');
    if (!requestedUserId) throw new Error('Для E2E требуется авторизация в РИМ.');
    if (this.client && this.userId !== requestedUserId) await this.dispose();
    if (this.disposing) await this.disposing.catch(() => {});
    if (this.client && this.userId === requestedUserId) return this.client;
    // Re-check after disposal because another caller may have started a new
    // initialization while stop/close awaited asynchronous SDK work.
    if (this.initializing) return this.initialize();
    const generation = this.lifecycleGeneration;
    const task = this.#initialize(requestedUserId, generation);
    this.initializing = task;
    try {
      const result = await task;
      void this.diagnostics?.record?.('runtime_start', { status: 'success', deviceId: this.deviceId, metadata: { state: this.state } });
      return result;
    } catch (error) {
      void this.diagnostics?.record?.('runtime_error', { status: 'error', code: 'initialize_failed', deviceId: this.deviceId, metadata: { phase: 'initialize' } });
      throw error;
    } finally { if (this.initializing === task) this.initializing = null; }
  }

  #assertActiveAccount(userId, phase, generation = this.lifecycleGeneration) {
    if (generation !== this.lifecycleGeneration) {
      throw new Error(`Инициализация E2E отменена закрытием runtime (${phase}).`);
    }
    if (String(this.getUser?.()?.id || '') !== userId) {
      throw new Error(`Аккаунт изменился во время инициализации E2E (${phase}). Инициализация остановлена.`);
    }
  }

  #createDeviceLinkApprovalVault(userId) {
    if (typeof this.deviceLinkApprovalVaultFactory === 'function') {
      return this.deviceLinkApprovalVaultFactory({ userId, indexedDBRef: this.environment.indexedDB, cryptoRef: this.environment.crypto, store: this.deviceLinkApprovalKeyStore });
    }
    return new RimE2EDeviceLinkApprovalVault({
      userId,
      indexedDBRef: this.environment.indexedDB,
      cryptoRef: this.environment.crypto,
      store: this.deviceLinkApprovalKeyStore
    });
  }

  async #ensurePrimaryDeviceLinkApprovalKey(userId, storage, generation, vault = null, local = null) {
    const client = this.getDeviceLinkClient?.();
    if (!client || typeof client.getPrimaryApprovalKey !== 'function' || typeof client.setPrimaryApprovalKey !== 'function') {
      throw new Error('Защищённая привязка E2E-устройств не настроена в клиенте RIM.');
    }
    vault ||= this.#createDeviceLinkApprovalVault(userId);
    local ||= await vault.getOrCreate();
    this.#assertActiveAccount(userId, 'создание локального ключа подтверждения устройства', generation);
    if (local.deviceId !== null && local.deviceId !== 1) {
      throw new Error('Локальный ключ подтверждения уже привязан к вторичному устройству и не может стать ключом основного устройства.');
    }

    const remote = await client.getPrimaryApprovalKey();
    this.#assertActiveAccount(userId, 'проверка серверного ключа основного устройства', generation);
    if (remote.publicKey) {
      if (remote.publicKey !== local.publicKey) {
        throw new Error('Это локальное хранилище не владеет ключом основного E2E-устройства. Нужна защищённая процедура привязки или восстановления.');
      }
    } else {
      if (typeof storage.getIdentityKey !== 'function') {
        throw new Error('Signal SDK local store не предоставляет ключ идентичности для первичной регистрации устройства.');
      }
      const identity = await storage.getIdentityKey('aci');
      this.#assertActiveAccount(userId, 'получение ключа идентичности для регистрации устройства', generation);
      const identityPrivateKey = identity?.signingKey?.privateKey;
      if (typeof identityPrivateKey !== 'string' || !identityPrivateKey) {
        throw new Error('Локальный Signal Ed25519 identity key недоступен; первичная регистрация ключа устройства запрещена.');
      }
      const challenge = createPrimaryApprovalKeyEnrollmentChallenge(userId, local.publicKey);
      const identityProof = await signSignalIdentityChallenge(identityPrivateKey, challenge, this.environment.crypto);
      this.#assertActiveAccount(userId, 'подписание регистрации ключа основного устройства', generation);
      const enrolled = await client.setPrimaryApprovalKey({ publicKey: local.publicKey, identityProof });
      if (enrolled.publicKey !== local.publicKey || Number(enrolled.deviceId) !== 1) {
        throw new Error('Сервер не подтвердил регистрацию ключа основного E2E-устройства.');
      }
    }

    await vault.bindDeviceId(1);
    this.#assertActiveAccount(userId, 'завершение проверки ключа основного устройства', generation);
    this.deviceLinkApprovalVault = vault;
  }

  async #initialize(userId, generation) {
    if (!userId) throw new Error('Для E2E требуется авторизация в РИМ.');
    if (!this.environment.isSecureContext || !this.environment.indexedDB || !this.environment.crypto?.subtle) {
      throw new Error('Для E2E нужны HTTPS, IndexedDB и Web Crypto в браузере.');
    }

    const [sdk, webSqlite] = await Promise.all([this.importSdk(), this.importWebSqliteStore()]);
    this.#assertActiveAccount(userId, 'загрузка SDK', generation);
    if (typeof sdk.createSignalProtocolClient !== 'function' || typeof webSqlite.webSqliteStore !== 'function') {
      throw new Error('Установленная версия Signal Protocol SDK не содержит ожидаемого browser API.');
    }
    let approvalVault = null;
    let approvalRecord = null;
    let requestedDeviceId = 1;
    if (this.requirePrimaryDeviceLinkProof) {
      approvalVault = this.#createDeviceLinkApprovalVault(userId);
      approvalRecord = await approvalVault.getOrCreate();
      this.#assertActiveAccount(userId, 'чтение локальной привязки E2E-устройства', generation);
      if (approvalRecord.deviceId !== null) {
        const boundDeviceId = Number(approvalRecord.deviceId);
        if (!Number.isInteger(boundDeviceId) || boundDeviceId < 1 || boundDeviceId > 5) {
          throw new Error('Локальное хранилище содержит недопустимый номер E2E-устройства.');
        }
        requestedDeviceId = boundDeviceId;
      } else if (this.preopenedDeviceStore?.userId === userId) {
        requestedDeviceId = this.preopenedDeviceStore.deviceId;
      }
    }
    if (this.preopenedDeviceStore && (this.preopenedDeviceStore.userId !== userId || this.preopenedDeviceStore.deviceId !== requestedDeviceId)) {
      throw new Error('Предварительно открытое хранилище не соответствует аккаунту или слоту привязываемого E2E-устройства.');
    }

    const accountDigest = await this.environment.crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId));
    const accountSuffix = Array.from(new Uint8Array(accountDigest).slice(0, 12), byte => byte.toString(16).padStart(2, '0')).join('');
    // Each linked device must own an independent ratchet/session database.
    // Device 1 keeps its historical database name to preserve existing state.
    const storageName = requestedDeviceId === 1
      ? `rim-signal-${accountSuffix}.db`
      : `rim-signal-${accountSuffix}-d${requestedDeviceId}.db`;

    // Prefer the encrypted SQLite database in OPFS. Fall back only when OPFS
    // itself is unavailable; do not hide Wasm/CSP or transient lock failures.
    // Both backends are namespaced by a hash of the account ID so signing into
    // a second account cannot reuse the first account's local identity/session DB.
    let storage;
    let groupStore = null;
    let storageBackend = 'web-sqlite-opfs';
    if (this.preopenedDeviceStore) {
      storage = this.preopenedDeviceStore.storage;
      storageBackend = this.preopenedDeviceStore.storageBackend;
      groupStore = this.preopenedDeviceStore.groupStore;
      this.preopenedDeviceStore = null;
    } else {
      try {
        storage = await webSqlite.webSqliteStore({
          name: storageName,
          encryptionAtRest: true,
          // These same-origin assets are emitted by scripts/build-cloudflare.mjs.
          // The SDK's worker and Wasm are not discovered automatically by the main app bundle.
          workerUrl: new URL('./e2e/sqlite-worker.js', import.meta.url),
          wasmUrl: new URL('./e2e/sqlite3.wasm', import.meta.url)
        });
        this.#assertActiveAccount(userId, 'открытие OPFS-хранилища', generation);
      } catch (error) {
        const code = error?.code || error?.cause?.code || '';
        if (code !== 'OPFS_UNAVAILABLE') {
          try { await storage?.close?.(); } catch { /* preserve the initialization error */ }
          throw error;
        }
        try {
          const webStore = await this.importWebStore();
          this.#assertActiveAccount(userId, 'загрузка IndexedDB-хранилища', generation);
          if (typeof webStore.IndexedDbSignalProtocolStore !== 'function') {
            throw new Error('IndexedDB fallback is unavailable in the installed Signal Protocol SDK.');
          }
          storage = new webStore.IndexedDbSignalProtocolStore();
          storage.dbName = storageName;
          storage.storeIdentity = storageName;
          await storage.initialize();
          this.#assertActiveAccount(userId, 'открытие IndexedDB-хранилища', generation);
          storageBackend = 'indexeddb-record-cipher-fallback';
        } catch (fallbackError) {
          try { await storage?.close?.(); } catch { /* preserve the initialization error */ }
          throw fallbackError;
        }
      }
    }
    let relay = null;
    let client = null;
    try {
      groupStore ||= this.groupStoreFactory ? await this.groupStoreFactory({ userId, storage, sdk }) : null;
      if (!groupStore && typeof storage.getMetadata === 'function' &&
          typeof storage.setMetadata === 'function' && typeof storage.deleteMetadata === 'function') {
        groupStore = new RimSignalGroupStateStore(storage);
      }
      let deviceId = requestedDeviceId;
      if (this.relayFactory) {
        relay = await this.relayFactory({ userId, storage, sdk, deviceId });
        const contract = inspectSignalRelayContract(relay);
        if (!contract.valid) throw new Error(`E2E relay не реализует обязательный контракт SDK: ${contract.missing.join(', ')}.`);
        let deviceRows;
        if (this.requirePrimaryDeviceLinkProof) {
          if (typeof relay.getDeviceDirectory !== 'function') {
            throw new Error('Primary-device proof requires the complete device directory; the deployed relay Edge Function is outdated.');
          }
          deviceRows = await relay.getDeviceDirectory(userId);
        } else {
          deviceRows = await relay.getDevices(userId);
        }
        this.#assertActiveAccount(userId, 'проверка зарегистрированных устройств', generation);
        if (!Array.isArray(deviceRows)) {
          throw new Error('RIM relay returned an invalid device directory; automatic primary registration is blocked.');
        }
        const isEnabled = device => (device.status == null || device.status === 'active') && device.enabled !== false;
        const isRegistered = device => device.registered !== false;
        const primary = deviceRows.find(device => Number(device.deviceId) === 1 && isEnabled(device) && isRegistered(device));
        // A just-redeemed linked slot is intentionally unregistered until the
        // imported identity has been provisioned by the SDK on first sync.
        const selected = deviceRows.find(device => Number(device.deviceId) === requestedDeviceId && isEnabled(device));
        const hasLocalIdentity = typeof storage.hasIdentityKey === 'function' ? await storage.hasIdentityKey('aci') : false;
        this.#assertActiveAccount(userId, 'проверка локальной идентичности', generation);

        if (requestedDeviceId > 1) {
          if (!this.requirePrimaryDeviceLinkProof || !approvalRecord || approvalRecord.deviceId !== requestedDeviceId) {
            throw new Error('Вторичное E2E-устройство требует локального ключа, привязанного к серверному слоту.');
          }
          if (!selected) {
            throw new Error('Привязанное E2E-устройство отсутствует в активном серверном каталоге. Повторная регистрация слота запрещена.');
          }
          if (selected.deviceLinkApprovalPublicKey !== approvalRecord.publicKey) {
            throw new Error('Локальный ключ подтверждения не совпадает с ключом зарегистрированного E2E-устройства.');
          }
          if (!hasLocalIdentity) {
            throw new Error('Локальное хранилище вторичного устройства не содержит перенесённую Signal-идентичность. Создание новой идентичности в занятом слоте запрещено.');
          }
          deviceId = requestedDeviceId;
        } else {
          if (primary && !hasLocalIdentity) {
            throw new Error('У аккаунта уже есть основное E2E-устройство. Для нового браузера сначала нужна защищённая процедура привязки или переноса ключей; перезаписывать устройство нельзя.');
          }
          if (!primary && deviceRows.length > 0) {
            throw new Error('У аккаунта остались записи E2E-устройств, но основное устройство недоступно; автоматическая регистрация основного устройства запрещена. Требуется явная процедура восстановления.');
          }
          if (!primary) {
            const allocated = await relay.registerDevice(userId, { deviceId: 1, deviceType: 'web' });
            this.#assertActiveAccount(userId, 'регистрация устройства', generation);
            if (Number(allocated) !== 1) throw new Error('Relay не подтвердил регистрацию основного устройства RIM.');
          }
          deviceId = 1;
        }
        relay.setCurrentDevice(userId, deviceId);
        this.#assertActiveAccount(userId, 'выбор активного E2E-устройства', generation);
      }

      const adapters = { storage };
      if (relay) adapters.relay = relay;
      this.#assertActiveAccount(userId, 'создание криптографического клиента', generation);
      client = await sdk.createSignalProtocolClient({
        // SDK 14.7.0 reads deviceId from identity.deviceId, not the top-level config.
        identity: { userId, deviceId },
        adapters,
        // RIM currently delivers private-group messages by pairwise Signal fan-out.
        // Do not activate the SDK's group-session manager unless the relay exposes
        // its complete groupServer contract; a store alone is not sufficient.
        ...(groupStore && relay?.groupServer ? { groups: { store: groupStore } } : {}),
        protocol: { postQuantum: 'required', braid: 'required' },
        hooks: {
          onMessageDecrypted: async message => {
            // Control frames are processed only after Signal SDK decryption and
            // never enter the visible chat timeline or local message history.
            if (await this.#handlePeerVerificationFrame(message, userId)) return;
            void this.diagnostics?.record?.('message_received', { status: 'success', deviceId: this.deviceId, metadata: { transport: 'signal_sdk' } });
            // Persist in the app before acknowledging/finishing the SDK receive.
            await this.onDecryptedMessage?.(message, { userId });
          }
        }
      });
      this.#assertActiveAccount(userId, 'завершение создания криптографического клиента', generation);
      if (this.requirePrimaryDeviceLinkProof && deviceId === 1) {
        await this.#ensurePrimaryDeviceLinkApprovalKey(userId, storage, generation, approvalVault, approvalRecord);
      }
    } catch (error) {
      try { await client?.stop?.(); } catch { /* preserve the initialization error */ }
      try { await client?.close?.(); } catch { /* preserve the initialization error */ }
      try { await relay?.stop?.(); } catch { /* preserve the initialization error */ }
      try { await storage?.close?.(); } catch { /* preserve the initialization error */ }
      throw error;
    }

    this.client = client;
    this.storage = storage;
    this.groupStore = groupStore;
    this.relay = relay;
    this.userId = userId;
    this.deviceLinkApprovalVault = approvalVault;
    this.deviceId = requestedDeviceId;
    this.protocolReady = false;
    this.state = relay ? 'client-ready-relay-unverified' : 'local-client-ready';
    this.logger?.info?.('e2e.signal_sdk.initialized', {
      sdk: '14.7.0', relayConfigured: Boolean(relay), storageBackend, userId
    });
    return client;
  }

  async #verifySecondaryDeviceRegistration(userId, generation) {
    if (!this.requirePrimaryDeviceLinkProof || this.deviceId <= 1) return;
    if (typeof this.relay?.getDeviceDirectory !== 'function') {
      throw new Error('Невозможно проверить регистрацию вторичного E2E-устройства: серверный каталог недоступен.');
    }
    const rows = await this.relay.getDeviceDirectory(userId);
    this.#assertActiveAccount(userId, 'проверка регистрации вторичного устройства', generation);
    const device = Array.isArray(rows) ? rows.find(row => Number(row.deviceId) === this.deviceId) : null;
    if (!device || device.status !== 'active' || device.enabled !== true || device.registered !== true) {
      throw new Error('Вторичное E2E-устройство не завершило регистрацию ключей и prekeys на сервере.');
    }
    const local = await this.deviceLinkApprovalVault?.getOrCreate?.();
    if (!local || local.deviceId !== this.deviceId || local.publicKey !== device.deviceLinkApprovalPublicKey) {
      throw new Error('После синхронизации ключ подтверждения устройства не совпадает с серверной записью.');
    }
  }

  startIncoming() {
    // A call made during teardown must join the teardown boundary and then
    // retry against the new runtime generation, never join a stale start.
    if (this.disposing) return this.disposing.then(() => this.startIncoming());
    // initialize() itself is concurrency-safe, but the subsequent server sync
    // and SDK subscription are not guaranteed to be idempotent. Publish the
    // in-flight promise synchronously so parallel auth/startup events join it.
    if (this.incomingStarting) return this.incomingStarting;
    const task = this.#startIncoming().catch(error => {
      void this.diagnostics?.record?.('runtime_error', { status: 'error', code: 'incoming_start_failed', deviceId: this.deviceId, metadata: { phase: 'incoming_start' } });
      throw error;
    });
    this.incomingStarting = task;
    task.finally(() => {
      if (this.incomingStarting === task) this.incomingStarting = null;
    }).catch(() => {});
    return task;
  }

  async #startIncoming() {
    const client = await this.initialize();
    const userId = String(this.getUser?.()?.id || '');
    const generation = this.lifecycleGeneration;
    this.#assertActiveAccount(userId, 'запуск входящего relay', generation);
    if (this.incomingClient === client) {
      return { state: this.state, protocolReady: this.protocolReady };
    }
    if (!this.relay) throw new Error('E2E-клиент создан, но защищённый relay ещё не подключён. Доставка сообщений недоступна.');
    if (typeof client.startRelaySubscription !== 'function') throw new Error('SDK не предоставляет relay subscription API.');
    if (typeof client.syncToServer === 'function') await client.syncToServer();
    this.#assertActiveAccount(userId, 'синхронизация входящих сообщений', generation);
    if (this.client !== client) throw new Error('E2E-клиент был закрыт во время запуска входящей доставки.');
    await this.#verifySecondaryDeviceRegistration(userId, generation);
    // SDK 14.7 does not rotate signed/KEM prekeys on a timer. Run its unified
    // maintenance API after the linked-device proof has been checked.
    await this.#maintainPreKeys(client, userId, generation, 'startup', { sync: false });
    await client.startRelaySubscription();
    try {
      this.#assertActiveAccount(userId, 'подключение входящей подписки', generation);
      if (this.client !== client) throw new Error('E2E-клиент был закрыт во время подключения входящей доставки.');
    } catch (error) {
      try { await client.stopRelaySubscription?.(); } catch { /* preserve stale-start error */ }
      throw error;
    }
    this.incomingClient = client;
    this.state = 'relay-connected-unverified';
    this.protocolReady = false;
    try { this.relayStateUnsubscribe?.(); } catch { /* best effort */ }
    this.relayStateUnsubscribe = this.relay?.subscribeRelayConnectionState?.(state => {
      if (this.incomingClient !== client) return;
      this.#notifyRelayConnectionState(state);
      if (state?.state !== 'connected') {
        this.protocolReady = false;
        this.verifiedScopes.clear();
        this.state = 'relay-reconnecting';
        return;
      }
      const reconnected = this.state === 'relay-reconnecting';
      if (this.state !== 'relay-verified') {
        this.protocolReady = false;
        this.state = 'relay-connected-unverified';
      }
      if (reconnected) {
        void this.#maintainPreKeys(client, userId, generation, 'relay_reconnected', { sync: true });
      }
    }) || null;
    this.#notifyRelayConnectionState(this.relay?.relayConnectionState);
    // Keep the socket lifecycle aligned with browser foreground/background.
    // The SDK helper stops delivery in background and resumes it on foreground;
    // reconnect then triggers the same prekey maintenance path as a network loss.
    await this.#bindRelayLifecycle(client, userId, generation);
    this.#assertActiveAccount(userId, 'привязка жизненного цикла relay', generation);
    void this.diagnostics?.record?.('relay_state', { status: 'connected', deviceId: this.deviceId, metadata: { state: this.state } });
    return { state: this.state, protocolReady: this.protocolReady };
  }

  async #maintainPreKeys(client, userId, generation, reason, { sync = true } = {}) {
    if (this.preKeyMaintenancePromise) return this.preKeyMaintenancePromise;
    const task = (async () => {
      try {
        this.#assertActiveAccount(userId, 'обслуживание Signal prekeys', generation);
        let rotation = null;
        if (typeof client.rotatePreKeys === 'function') rotation = await client.rotatePreKeys();
        this.#assertActiveAccount(userId, 'ротация Signal prekeys', generation);
        if (sync && typeof client.syncToServer === 'function') await client.syncToServer();
        this.#assertActiveAccount(userId, 'публикация Signal prekeys', generation);
        const preKeyStatus = typeof client.checkPreKeyStatus === 'function'
          ? await client.checkPreKeyStatus()
          : null;
        const remaining = Number.isSafeInteger(preKeyStatus?.oneTimePreKeysRemaining)
          && preKeyStatus.oneTimePreKeysRemaining >= 0
          ? preKeyStatus.oneTimePreKeysRemaining
          : null;
        const rotationErrorCount = Array.isArray(rotation?.errors) ? rotation.errors.length : 0;
        const needsReplenishment = typeof preKeyStatus?.needsReplenishment === 'boolean'
          ? preKeyStatus.needsReplenishment
          : null;
        const syncStatus = ['synced', 'failed', 'none'].includes(client.syncStatus) ? client.syncStatus : null;
        const warning = rotationErrorCount > 0 || needsReplenishment === true || syncStatus === 'failed';
        void this.diagnostics?.record?.('runtime_ready', {
          status: warning ? 'warning' : 'success',
          code: 'prekey_maintenance',
          deviceId: this.deviceId,
          metadata: {
            reason,
            signedRotated: rotation?.signedRotated === true,
            kyberRotated: rotation?.kyberRotated === true,
            oneTimeReplenished: rotation?.oneTimeReplenished === true,
            rotationErrorCount,
            remainingOneTimeCount: remaining,
            needsReplenishment,
            syncStatus
          }
        });
        return { ok: !warning, rotation, preKeyStatus };
      } catch (error) {
        if (this.lifecycleGeneration === generation && this.client === client) {
          const errorName = typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
            ? error.name
            : 'Error';
          this.logger?.warn?.('e2e.prekey_maintenance.failed', { reason, errorName });
          void this.diagnostics?.record?.('runtime_error', {
            status: 'warning',
            code: 'prekey_maintenance_failed',
            deviceId: this.deviceId,
            metadata: { reason, errorName }
          });
        }
        return { ok: false };
      }
    })();
    this.preKeyMaintenancePromise = task;
    task.finally(() => {
      if (this.preKeyMaintenancePromise === task) this.preKeyMaintenancePromise = null;
    }).catch(() => {});
    return task;
  }

  async #bindRelayLifecycle(client, userId, generation) {
    const appState = createDocumentAppState(this.environment);
    if (!appState) return false;
    try {
      const clientModule = await this.importClientModule();
      this.#assertActiveAccount(userId, 'загрузка relay lifecycle binding', generation);
      if (this.client !== client) return false;
      if (typeof clientModule?.bindSignalProtocolRelayLifecycle !== 'function') {
        throw new Error('SDK relay lifecycle binding is unavailable.');
      }
      try { this.relayLifecycleUnsubscribe?.(); } catch { /* best effort */ }
      this.relayLifecycleUnsubscribe = clientModule.bindSignalProtocolRelayLifecycle(client, appState);
      return true;
    } catch (error) {
      const errorName = typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : 'Error';
      this.logger?.warn?.('e2e.relay_lifecycle.binding_fallback', { errorName });
      void this.diagnostics?.record?.('runtime_error', {
        status: 'warning',
        code: 'relay_lifecycle_binding_fallback',
        deviceId: this.deviceId,
        metadata: { errorName }
      });
      this.relayLifecycleUnsubscribe = bindDocumentRelayLifecycleFallback(client, appState);
      return false;
    }
  }

  async #handlePeerVerificationFrame(message, localUserId) {
    const raw = message?.content ?? message?.body ?? null;
    if (typeof raw !== 'string' || raw.length > 4096) return false;
    let frame;
    try { frame = JSON.parse(raw); } catch { return false; }
    if (frame?.type !== 'rim.e2e.peer-verification.v1' || frame.version !== 1 || typeof frame.nonce !== 'string' || !/^[a-f0-9]{32,128}$/i.test(frame.nonce)) return false;
    const sender = String(message?.senderId || message?.senderUserId || '');
    const conversationId = String(frame.conversationId || '');
    const scopeType = ['direct', 'group', 'private_channel'].includes(String(frame.scopeType || 'direct')) ? String(frame.scopeType || 'direct') : '';
    if (!sender || sender === localUserId || !conversationId || conversationId.length > 128 || !scopeType || this.relay?.isProductionRelay !== true) return true;
    if (frame.phase === 'challenge') {
      if (!this.client || this.userId !== localUserId || typeof this.client.send !== 'function') return true;
      // The relay proves that the two users share some protected scope, but
      // the encrypted frame names one exact scope. Confirm sender membership
      // against that exact scope before acknowledging or marking it verified.
      let authorized = false;
      try {
        authorized = typeof this.authorizePeerVerification === 'function'
          && await this.authorizePeerVerification({ scopeType, conversationId, senderUserId: sender, localUserId });
      } catch (error) {
        this.logger?.warn?.('e2e.peer_verification.scope_check_failed', { conversationId, scopeType, message: error?.message || String(error) });
      }
      if (authorized !== true) {
        void this.diagnostics?.record?.('peer_exchange_failed', { status: 'error', code: 'peer_scope_membership_rejected', conversationId, deviceId: this.deviceId, metadata: { scopeType } });
        return true;
      }
      const ack = JSON.stringify({ type: 'rim.e2e.peer-verification.v1', version: 1, phase: 'ack', nonce: frame.nonce, conversationId, scopeType });
      // A decrypted challenge proves this peer can receive; the accepted
      // encrypted ACK proves it can respond. Only direct scopes can be marked
      // here because groups/channels require every member to be checked.
      this.protocolReady = true;
      this.state = 'relay-verified';
      try { await this.client.send(sender, ack, { clientMessageId: `rim-e2e-ack-${frame.nonce}`, timestamp: Date.now() }); }
      catch (error) { this.protocolReady = false; this.verifiedScopes.delete(`${scopeType}:${conversationId}`); this.state = 'relay-connected-unverified'; throw error; }
      // In a direct chat, the decrypted challenge plus accepted encrypted ACK
      // proves the bidirectional pairwise path for this exact scope. A group
      // or channel challenge proves only one peer, so those scopes still need
      // the full all-members exchange initiated by verifyScopeExchange().
      if (scopeType === 'direct') this.verifiedScopes.add(`${scopeType}:${conversationId}`);
      void this.diagnostics?.record?.('runtime_ready', { status: 'success', conversationId, deviceId: this.deviceId, metadata: { verification: 'peer_challenge_ack', scopeType, responder: true } });
      return true;
    }
    if (frame.phase === 'ack') {
      const pending = this.pendingPeerVerifications.get(frame.nonce);
      if (!pending || pending.peerUserId !== sender || pending.conversationId !== conversationId || pending.scopeType !== scopeType) return true;
      this.pendingPeerVerifications.delete(frame.nonce);
      this.protocolReady = true;
      this.state = 'relay-verified';
      pending.resolve({ verified: true, peerUserId: sender, conversationId });
      void this.diagnostics?.record?.('runtime_ready', { status: 'success', conversationId, deviceId: this.deviceId, metadata: { verification: 'peer_challenge_ack' } });
      return true;
    }
    return true;
  }

  subscribeRelayConnectionState(listener) {
    if (typeof listener !== 'function') return () => {};
    this.relayConnectionListeners.add(listener);
    const current = this.relay?.relayConnectionState;
    if (current && typeof current.state === 'string') {
      try { listener(current); } catch (error) {
        this.logger?.warn?.('e2e.relay.external_listener_failed', { message: error?.message || String(error) });
      }
    }
    return () => this.relayConnectionListeners.delete(listener);
  }

  #notifyRelayConnectionState(state) {
    if (!state || typeof state.state !== 'string') return;
    for (const listener of this.relayConnectionListeners) {
      try { listener(state); } catch (error) {
        this.logger?.warn?.('e2e.relay.external_listener_failed', { message: error?.message || String(error) });
      }
    }
  }

  isTransportReady() {
    const activeUserId = String(this.getUser?.()?.id || '');
    return Boolean(
      activeUserId
      && this.userId === activeUserId
      && this.client
      && this.incomingClient === this.client
      && this.relay?.isProductionRelay === true
      && typeof this.client.send === 'function'
      && (this.state === 'relay-connected-unverified' || this.state === 'relay-verified')
    );
  }

  async verifyPeerExchange(peerUserId, conversationId, { timeoutMs = 10000, scopeType = 'direct', deferScopeMark = false } = {}) {
    const client = await this.initialize();
    const userId = String(this.getUser?.()?.id || '');
    const peer = String(peerUserId || '');
    const scope = String(conversationId || '');
    const normalizedScopeType = String(scopeType || 'direct');
    if (!['direct', 'group', 'private_channel'].includes(normalizedScopeType)) throw new Error('Неподдерживаемый тип E2E-переписки.');
    if (!userId || this.userId !== userId || !peer || peer === userId || !scope || scope.length > 128 || !['direct', 'group', 'private_channel'].includes(scopeType)) throw new Error('Для проверки E2E нужны действующие аккаунт, собеседник и ID защищённой переписки.');
    if (!this.relay || this.relay.isProductionRelay !== true || this.state !== 'relay-connected-unverified' && this.state !== 'relay-verified') throw new Error('Сначала подключи production Signal Relay на устройстве.');
    if (typeof client.send !== 'function') throw new Error('Signal SDK не предоставляет защищённую отправку для проверки.');
    const nonceBytes = this.environment.crypto.getRandomValues?.(new Uint8Array(24));
    const nonce = nonceBytes ? Array.from(nonceBytes, b => b.toString(16).padStart(2, '0')).join('') : String(this.environment.crypto.randomUUID()).replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 48);
    const timeout = Math.max(1000, Math.min(30000, Number(timeoutMs) || 10000));
    const startedAt = Date.now();
    let failurePhase = 'ack_timeout';
    let result;
    try {
      result = await new Promise((resolve, reject) => {
        let timer = null;
        let pending = null;
        let settled = false;
        const settle = (callback, value) => {
          if (settled) return;
          settled = true;
          if (timer !== null) clearTimeout(timer);
          if (pending && this.pendingPeerVerifications.get(nonce) === pending) this.pendingPeerVerifications.delete(nonce);
          callback(value);
        };
        timer = setTimeout(() => {
          failurePhase = 'ack_timeout';
          settle(reject, new Error('Истекло время ожидания зашифрованного подтверждения собеседника.'));
        }, timeout);
        pending = {
          peerUserId: peer,
          conversationId: scope,
          scopeType: normalizedScopeType,
          deferScopeMark: deferScopeMark === true,
          timer,
          resolve: value => settle(resolve, value),
          reject: error => {
            failurePhase = 'runtime_cancelled';
            settle(reject, error);
          }
        };
        this.pendingPeerVerifications.set(nonce, pending);
        const challenge = JSON.stringify({
          type: 'rim.e2e.peer-verification.v1',
          version: 1,
          phase: 'challenge',
          nonce,
          conversationId: scope,
          scopeType: normalizedScopeType
        });
        // Observe the send promise explicitly; async Promise executors discard
        // their returned promise and can leak late rejections after a timeout.
        Promise.resolve()
          .then(() => client.send(peer, challenge, {
            clientMessageId: `rim-e2e-challenge-${nonce}`,
            timestamp: Date.now()
          }))
          .catch(error => {
            failurePhase = 'send';
            settle(reject, error);
          });
      });
    } catch (error) {
      const errorName = typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name)
        ? error.name
        : 'Error';
      void this.diagnostics?.record?.('runtime_error', {
        status: 'error',
        code: 'peer_verification_failed',
        conversationId: scope,
        deviceId: this.deviceId,
        latencyMs: Date.now() - startedAt,
        metadata: { scopeType: normalizedScopeType, failurePhase, errorName }
      });
      throw error;
    }
    return result;
  }

  async verifyScopeExchange(scope, memberUserIds, { timeoutMs = 10000 } = {}) {
    const type = String(scope?.type || scope?.scopeType || '');
    const id = String(scope?.id || scope?.scopeId || '');
    const self = String(this.getUser?.()?.id || '');
    if (!['direct', 'group', 'private_channel'].includes(type) || !id || !self) throw new Error('Некорректная E2E-область или аккаунт.');
    const peers = [...new Set((Array.isArray(memberUserIds) ? memberUserIds : []).map(value => String(value || '')).filter(value => value && value !== self))];
    if (!peers.length || peers.length > 200) throw new Error('Для проверки E2E требуется список участников защищённой переписки.');
    const verified = [];
    for (let offset = 0; offset < peers.length; offset += 10) {
      const batch = peers.slice(offset, offset + 10);
      const results = await Promise.all(batch.map(peer => this.verifyPeerExchange(peer, id, { timeoutMs, scopeType: type })));
      verified.push(...results.map(result => result.peerUserId));
    }
    this.verifiedScopes.add(`${type}:${id}`);
    return { verified: true, scopeType: type, conversationId: id, verifiedPeerCount: verified.length };
  }

  isScopeVerified(scope) {
    const type = String(scope?.type || scope?.scopeType || '');
    const id = String(scope?.id || scope?.scopeId || '');
    return ['direct', 'group', 'private_channel'].includes(type) && Boolean(id) && this.verifiedScopes.has(`${type}:${id}`);
  }

  async sendDirect(recipientUserId, plaintext, { conversationId, replyTo = null, clientMessageId = null, timestamp = null, media = null, scopeEpoch = null } = {}) {
    const client = await this.initialize();
    const senderUserId = String(this.getUser?.()?.id || '');
    if (!senderUserId || senderUserId !== this.userId) throw new Error('Аккаунт изменился перед E2E-отправкой. Отправка остановлена.');
    if (!this.relay) throw new Error('Отправка E2E пока заблокирована: relay доставки не подключён.');
    const recipient = String(recipientUserId || '');
    const conversation = String(conversationId || '');
    const content = String(plaintext ?? '');
    if (!recipient || recipient === this.userId) throw new Error('Укажи корректного собеседника.');
    if (!conversation || conversation.length > 128) throw new Error('Для E2E требуется корректный ID диалога РИМа.');
    if ((!content && !media) || content.length > 10000) throw new Error('E2E-сообщение должно содержать текст или зашифрованное вложение.');
    timestamp = timestamp == null ? Math.max(Date.now(), this.lastSentTimestamp + 1) : Number(timestamp);
    if (!Number.isSafeInteger(timestamp) || timestamp < Date.now() - 86400000 || timestamp > Date.now() + 300000) throw new Error('Некорректная временная метка E2E-сообщения.');
    this.lastSentTimestamp = Math.max(this.lastSentTimestamp, timestamp);
    if (typeof client.send !== 'function') throw new Error('SDK не предоставляет метод защищённой отправки.');
    if (typeof this.messageStore?.put !== 'function' || typeof this.messageStore?.getConversation !== 'function') throw new Error('Для E2E-отправки обязательно локальное зашифрованное хранилище истории.');
    const operationId = String(clientMessageId || this.environment.crypto.randomUUID());
    if (!operationId || operationId.length > 90) throw new Error('Некорректный идентификатор E2E-сообщения.');
    const localMessageId = `${senderUserId}:${operationId}`;
    const epoch = scopeEpoch == null ? null : Number(scopeEpoch);
    if (epoch !== null && (!Number.isSafeInteger(epoch) || epoch < 0)) throw new Error('Некорректная версия E2E-области.');
    const payload = JSON.stringify({
      type: media ? 'rim.chat.media.v1' : 'rim.chat.text.v1',
      version: 1, messageId: operationId, conversationId: conversation, scopeType: 'direct',
      ...(epoch !== null ? { scopeEpoch: epoch } : {}),
      recipientId: recipient, body: content, ...(media ? { media } : {}),
      replyTo: replyTo ? String(replyTo) : null, timestamp,
    });
    const result = await client.send(recipient, payload, { clientMessageId: operationId, timestamp });
    try { await this.relay.touchScope?.('direct', conversation); } catch (error) { this.logger?.warn?.('e2e.scope.touch_failed', { message: error?.message || String(error) }); }
    void this.diagnostics?.record?.('message_send', { status: 'success', conversationId: conversation, deviceId: this.deviceId, metadata: { transport: 'signal_sdk' } });
    const localMessage = {
      messageId: localMessageId, conversationId: conversation,
      body: content, ...(media ? { media } : {}), senderId: this.userId, recipientId: recipient,
      replyTo: replyTo ? String(replyTo) : null, direction: 'outgoing',
      scopeType: 'direct', scopeEpoch: epoch, clientMessageId: operationId,
      timestamp: Number(result.clientTimestamp || timestamp),
    };
    if (String(this.getUser?.()?.id || '') !== senderUserId || this.userId !== senderUserId) {
      // The relay accepted the message, but a different account is now active.
      // Never write the old account's plaintext into the newly active local DB.
      return { ...result, messageId: localMessageId, ...(result?.messageId ? { transportMessageId: String(result.messageId) } : {}), localMessage, localPersisted: false, accountChanged: true };
    }
    let localPersisted = false;
    try {
      await this.messageStore?.put?.(localMessage, { expectedUserId: senderUserId });
      if (String(this.getUser?.()?.id || '') !== senderUserId || this.userId !== senderUserId) {
        return { ...result, localMessage, localPersisted: true, accountChanged: true };
      }
      localPersisted = true;
    } catch (error) {
      // Relay acceptance has already happened. Do not report a generic send
      // failure that encourages a duplicate retry; return the accepted local
      // representation and explicitly mark that durable local history failed.
      this.logger?.error?.('e2e.local_outgoing_store_failed', { message: error?.message || String(error), messageId: localMessage.messageId });
    }
    try { await this.onOutgoingMessage?.(localMessage); } catch (error) {
      this.logger?.warn?.('e2e.local_outgoing_event_failed', { message: error?.message || String(error), messageId: localMessage.messageId });
    }
    return { ...result, messageId: localMessageId, ...(result?.messageId ? { transportMessageId: String(result.messageId) } : {}), localMessage, localPersisted };
  }

  async sendGroup(memberUserIds, plaintext, { conversationId, scopeType = 'group', replyTo = null, clientMessageId = null, timestamp = null, media = null, scopeEpoch = null } = {}) {
    const client = await this.initialize();
    const senderUserId = String(this.getUser?.()?.id || '');
    if (!senderUserId || senderUserId !== this.userId) throw new Error('Аккаунт изменился перед E2E-отправкой группы.');
    if (!this.relay || typeof client.send !== 'function') throw new Error('Отправка E2E пока заблокирована: relay доставки не подключён.');
    if (!['group', 'private_channel'].includes(String(scopeType))) throw new Error('Неверный тип защищённой групповой переписки.');
    const conversation = String(conversationId || '');
    const content = String(plaintext ?? '');
    if (!conversation || conversation.length > 128) throw new Error('Для E2E требуется корректный ID группы.');
    if ((!content && !media) || content.length > 10000) throw new Error('E2E-сообщение должно содержать текст или зашифрованное вложение.');
    const recipients = [...new Set((Array.isArray(memberUserIds) ? memberUserIds : []).map(value => String(value || '').trim()).filter(value => value && value !== senderUserId))];
    if (!recipients.length || recipients.length > 200) throw new Error('Для E2E-группы нужны от 1 до 200 других участников.');
    timestamp = timestamp == null ? Math.max(Date.now(), this.lastSentTimestamp + 1) : Number(timestamp);
    const finalSendTimestamp = timestamp + recipients.length - 1;
    if (!Number.isSafeInteger(timestamp) || !Number.isSafeInteger(finalSendTimestamp)
      || timestamp < Date.now() - 86400000 || finalSendTimestamp > Date.now() + 300000) {
      throw new Error('Некорректная временная метка E2E-сообщения.');
    }
    // Signal SDK requires a distinct send timestamp for each message emitted
    // by this device. A group/channel fan-out is N pairwise messages, not one
    // multicast packet; reusing the same timestamp makes later recipients fail.
    this.lastSentTimestamp = Math.max(this.lastSentTimestamp, finalSendTimestamp);
    if (typeof client.send !== 'function') throw new Error('SDK не предоставляет защищённую отправку.');
    if (typeof this.messageStore?.put !== 'function' || typeof this.messageStore?.getConversation !== 'function') throw new Error('Для E2E требуется локальное зашифрованное хранилище истории.');
    const operationId = String(clientMessageId || this.environment.crypto.randomUUID());
    if (!operationId || operationId.length > 90) throw new Error('Некорректный идентификатор E2E-сообщения.');
    const localMessageId = `${senderUserId}:${operationId}`;
    const epoch = scopeEpoch == null ? null : Number(scopeEpoch);
    if (epoch !== null && (!Number.isSafeInteger(epoch) || epoch < 0)) throw new Error('Некорректная версия E2E-области.');
    const deliveries = [];
    for (let offset = 0; offset < recipients.length; offset += 10) {
      const batch = recipients.slice(offset, offset + 10);
      deliveries.push(...await Promise.allSettled(batch.map(async (recipient, batchIndex) => {
        const recipientIndex = offset + batchIndex;
        const sendTimestamp = timestamp + recipientIndex;
        const payload = JSON.stringify({ type: media ? 'rim.chat.media.v1' : 'rim.chat.text.v1', version: 1, messageId: operationId, conversationId: conversation, scopeType, ...(epoch !== null ? { scopeEpoch: epoch } : {}), recipientId: recipients.join(','), body: content, ...(media ? { media } : {}), replyTo: replyTo ? String(replyTo) : null, timestamp });
        const result = await client.send(recipient, payload, { clientMessageId: `${operationId}:${recipient}`, timestamp: sendTimestamp });
        return { recipient, messageId: String(result.messageId || ''), result };
      })));
    }
    const accepted = deliveries.filter(item => item.status === 'fulfilled').map(item => item.value);
    const failed = deliveries.filter(item => item.status === 'rejected').map((item, index) => ({ recipient: recipients[deliveries.findIndex(entry => entry === item)] || recipients[index], error: String(item.reason?.message || item.reason || 'delivery_failed').slice(0, 180) }));
    if (!accepted.length) throw new Error(`Не удалось доставить E2E-сообщение ни одному участнику: ${failed[0]?.error || 'relay_error'}`);
    try { await this.relay.touchScope?.(scopeType, conversation); } catch (error) { this.logger?.warn?.('e2e.scope.touch_failed', { message: error?.message || String(error) }); }
    const localMessage = {
      messageId: localMessageId, conversationId: conversation, body: content, ...(media ? { media } : {}),
      senderId: senderUserId, recipientId: recipients.join(','), replyTo: replyTo ? String(replyTo) : null,
      direction: 'outgoing', scopeType, scopeEpoch: epoch, clientMessageId: operationId, timestamp
    };
    if (String(this.getUser?.()?.id || '') !== senderUserId || this.userId !== senderUserId) return { messageId: operationId, acceptedRecipientCount: accepted.length, failedRecipientCount: failed.length, failedRecipients: failed, localMessage, localPersisted: false, accountChanged: true };
    let localPersisted = false;
    try {
      await this.messageStore.put(localMessage, { expectedUserId: senderUserId });
      localPersisted = true;
    } catch (error) { this.logger?.error?.('e2e.local_group_outgoing_store_failed', { message: error?.message || String(error), messageId: operationId }); }
    try { await this.onOutgoingMessage?.(localMessage); } catch (error) { this.logger?.warn?.('e2e.local_outgoing_event_failed', { message: error?.message || String(error) }); }
    void this.diagnostics?.record?.('message_send', { status: failed.length ? 'warning' : 'success', conversationId: conversation, deviceId: this.deviceId, metadata: { transport: 'signal_sdk', scope: scopeType, acceptedRecipients: accepted.length, failedRecipients: failed.length } });
    return { messageId: localMessage.messageId, acceptedRecipientCount: accepted.length, failedRecipientCount: failed.length, failedRecipients: failed, localMessage, localPersisted };
  }

  async getLocalConversation(conversationId, options = {}) {
    if (!this.messageStore?.getConversation) throw new Error('Локальное хранилище E2E-сообщений не подключено.');
    const userId = String(this.getUser?.()?.id || '');
    if (!userId || userId !== this.userId) throw new Error('Аккаунт изменился; локальная E2E-история не будет прочитана.');
    const rows = await this.messageStore.getConversation(conversationId, { ...options, expectedUserId: userId });
    if (String(this.getUser?.()?.id || '') !== userId || this.userId !== userId) throw new Error('Аккаунт изменился во время чтения E2E-истории.');
    return rows;
  }

  async stop() {
    try { this.relayLifecycleUnsubscribe?.(); } catch { /* best effort */ }
    this.relayLifecycleUnsubscribe = null;
    try { this.relayStateUnsubscribe?.(); } catch { /* best effort */ }
    this.relayStateUnsubscribe = null;
    this.protocolReady = false;
    this.verifiedScopes.clear();
    this.state = 'stopping';
    try {
      if (typeof this.client?.stop === 'function') await this.client.stop();
      else this.client?.stopRelaySubscription?.();
    } catch (error) {
      this.logger?.warn?.('e2e.signal_sdk.stop.failed', { message: error?.message || String(error) });
    }
    this.state = 'stopped';
  }

  async dispose() {
    if (this.disposing) return this.disposing;
    // Invalidate in-flight initialize/startIncoming work before awaiting any
    // SDK operation. This also covers disposal without an account switch.
    this.lifecycleGeneration += 1;
    // A pending initial sync may not be cancellable by the SDK. Detach its
    // promise so a fresh caller can queue behind disposal; generation checks
    // prevent the stale operation from subscribing if it eventually resumes.
    this.incomingStarting = null;
    const task = (async () => {
      try { await this.preopeningDeviceStore?.task; } catch { /* an invalidated pre-open must not block teardown */ }
      await this.stop();
      try { await this.client?.close?.(); } catch { /* SDK versions may not expose close */ }
      try { await this.storage?.close?.(); } catch { /* best effort */ }
      try { await this.preopenedDeviceStore?.storage?.close?.(); } catch { /* best effort */ }
      this.preopenedDeviceStore = null;
      this.preopeningDeviceStore = null;
      try { this.relayStateUnsubscribe?.(); } catch { /* best effort */ }
      this.relayStateUnsubscribe = null;
      for (const pending of this.pendingPeerVerifications.values()) { clearTimeout(pending.timer); pending.reject?.(new Error('E2E runtime закрыт до завершения проверки устройства.')); }
      this.pendingPeerVerifications.clear();
      this.client = null;
      this.storage = null;
      this.groupStore = null;
      this.deviceLinkApprovalVault = null;
      this.relay = null;
      this.incomingClient = null;
      this.preKeyMaintenancePromise = null;
      this.userId = null;
      this.deviceId = 1;
      this.lastSentTimestamp = 0;
      this.protocolReady = false;
      this.verifiedScopes.clear();
    })();
    this.disposing = task;
    try { await task; }
    finally { if (this.disposing === task) this.disposing = null; }
  }
}
