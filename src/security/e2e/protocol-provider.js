/**
 * RIM-owned protocol-provider boundary.
 *
 * The application runtime depends on this contract, not on a vendor SDK's
 * package paths or initialization options. A replacement provider must map
 * its implementation to the same RIM client/storage contracts.
 */
export const RIM_E2E_PROTOCOL_CONTRACT_VERSION = 1;
export const RIM_E2E_PROTOCOL_PROFILE = 'rim-pq-v1';

const REQUIRED_RELAY_METHODS = Object.freeze([
  'send', 'subscribe', 'subscribeRelayConnectionState', 'markDelivered',
  'getDevices', 'registerDevice', 'setCurrentDevice', 'removeDevice', 'provisionIdentityKey',
  'rotateIdentityKey', 'getIdentityKey', 'uploadPreKeys', 'fetchPreKeyBundle',
  'getPreKeyCount', 'getPreKeyInventory', 'clearStaleKemPreKeys',
  'publishPlannedPreKeys', 'getActiveDevices', 'getEcSignedPreKeyMetadata',
  'getKemLastResortPreKeyMetadata'
]);

export function inspectE2EProtocolRelayAdapter(relay) {
  if (!relay || typeof relay !== 'object') {
    return { valid: false, missing: [...REQUIRED_RELAY_METHODS, 'relayConnectionState'] };
  }
  const missing = REQUIRED_RELAY_METHODS.filter(name => typeof relay[name] !== 'function');
  const connection = relay.relayConnectionState;
  if (!connection || typeof connection !== 'object'
    || !['stopped', 'connecting', 'connected', 'reconnecting'].includes(connection.state)
    || !Number.isFinite(connection.since)) {
    missing.push('relayConnectionState');
  }
  return { valid: missing.length === 0, missing };
}

const REQUIRED_PROVIDER_METHODS = Object.freeze([
  'load',
  'openPrimaryStorage',
  'openFallbackStorage',
  'createClient',
  'createGroupStateStore',
  'inspectRelayAdapter',
  'bindLifecycle'
]);

export function assertE2EProtocolProvider(provider) {
  const missing = REQUIRED_PROVIDER_METHODS.filter(name => typeof provider?.[name] !== 'function');
  if (missing.length) {
    throw new TypeError(`E2E protocol provider is incomplete: ${missing.join(', ')}.`);
  }
  if (provider.contractVersion !== RIM_E2E_PROTOCOL_CONTRACT_VERSION) {
    throw new TypeError('Unsupported RIM E2E protocol-provider contract version.');
  }
  return provider;
}

const REQUIRED_CLIENT_METHODS = Object.freeze([
  'send',
  'syncToServer',
  'startRelaySubscription',
  'stopRelaySubscription',
  'rotatePreKeys',
  'checkPreKeyStatus'
]);

export function assertE2EProtocolClient(client) {
  const missing = REQUIRED_CLIENT_METHODS.filter(name => typeof client?.[name] !== 'function');
  if (missing.length) {
    throw new TypeError(`E2E protocol client is incomplete: ${missing.join(', ')}.`);
  }
  return client;
}

/**
 * Default vendor adapter. All OpenE2EE package imports, storage constructors,
 * and vendor-specific protocol flags live here instead of in the RIM runtime.
 */
export function createOpenE2EEProtocolProvider({
  importSdk = () => import('@open-e2ee/signal-protocol-sdk'),
  importWebSqliteStore = () => import('@open-e2ee/signal-protocol-sdk/local/store/web-sqlite'),
  importWebStore = () => import('@open-e2ee/signal-protocol-sdk/local/store/web'),
  importClientModule = () => import('@open-e2ee/signal-protocol-sdk/client')
} = {}) {
  let modulesPromise = null;
  let webStorePromise = null;
  let clientModulePromise = null;
  const load = () => {
    if (!modulesPromise) {
      modulesPromise = Promise.all([importSdk(), importWebSqliteStore()])
        .then(([sdk, webSqlite]) => ({ sdk, webSqlite }))
        .catch(error => {
          modulesPromise = null;
          throw error;
        });
    }
    return modulesPromise;
  };
  const loadWebStore = async modules => {
    if (modules?.webStore) return modules.webStore;
    if (!webStorePromise) {
      webStorePromise = importWebStore().catch(error => {
        webStorePromise = null;
        throw error;
      });
    }
    const webStore = await webStorePromise;
    if (modules && typeof modules === 'object') modules.webStore = webStore;
    return webStore;
  };
  const loadClientModule = async modules => {
    if (modules?.clientModule) return modules.clientModule;
    if (!clientModulePromise) {
      clientModulePromise = importClientModule().catch(error => {
        clientModulePromise = null;
        throw error;
      });
    }
    const clientModule = await clientModulePromise;
    if (modules && typeof modules === 'object') modules.clientModule = clientModule;
    return clientModule;
  };
  return Object.freeze({
    id: 'open-e2ee-signal',
    contractVersion: RIM_E2E_PROTOCOL_CONTRACT_VERSION,
    primaryStorageBackend: 'web-sqlite-opfs',
    fallbackStorageBackend: 'indexeddb-record-cipher-fallback',

    load,

    async openPrimaryStorage(modules, options) {
      const factory = modules?.webSqlite?.webSqliteStore;
      if (typeof factory !== 'function') {
        throw new Error('The selected protocol provider has no encrypted primary browser store.');
      }
      return factory(options);
    },

    async openFallbackStorage(modules, { name } = {}) {
      const webStore = await loadWebStore(modules);
      const Store = webStore?.IndexedDbSignalProtocolStore;
      if (typeof Store !== 'function') {
        throw new Error('The selected protocol provider has no encrypted IndexedDB fallback store.');
      }
      const storage = new Store();
      storage.dbName = String(name || '');
      storage.storeIdentity = String(name || '');
      await storage.initialize();
      return storage;
    },

    async createGroupStateStore(_modules, { storage } = {}) {
      if (!storage || typeof storage.getMetadata !== 'function'
        || typeof storage.setMetadata !== 'function'
        || typeof storage.deleteMetadata !== 'function') return null;
      const { RimSignalGroupStateStore } = await import('./signal-group-state-store.js');
      return new RimSignalGroupStateStore(storage);
    },

    inspectRelayAdapter: inspectE2EProtocolRelayAdapter,

    async createClient(modules, config) {
      if (config?.protocolProfile !== RIM_E2E_PROTOCOL_PROFILE) {
        throw new Error('Unsupported RIM E2E protocol profile.');
      }
      if (typeof modules?.sdk?.createSignalProtocolClient !== 'function') {
        throw new Error('The selected Signal provider cannot create a protocol client.');
      }
      const { protocolProfile: _protocolProfile, ...rimConfig } = config;
      const client = await modules.sdk.createSignalProtocolClient({
        ...rimConfig,
        protocol: { postQuantum: 'required', braid: 'required' }
      });
      return client;
    },

    async bindLifecycle(modules, client, appState) {
      const clientModule = await loadClientModule(modules);
      const bind = clientModule?.bindSignalProtocolRelayLifecycle;
      return typeof bind === 'function' ? bind(client, appState) : null;
    }
  });
}
