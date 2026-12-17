/**
 * RIM-owned protocol-provider boundary.
 *
 * The application runtime depends on this contract, not on a vendor SDK's
 * package paths or initialization options. A replacement provider must map
 * its implementation to the same RIM client/storage contracts.
 */
import { RimSignalGroupStateStore } from './signal-group-state-store.js';

export const RIM_E2E_PROTOCOL_CONTRACT_VERSION = 1;
export const RIM_E2E_PROTOCOL_PROFILE = 'rim-pq-v1';

const REQUIRED_PROVIDER_METHODS = Object.freeze([
  'load',
  'openPrimaryStorage',
  'openFallbackStorage',
  'createClient',
  'createGroupStateStore',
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
  const load = () => {
    if (!modulesPromise) {
      modulesPromise = Promise.all([
        importSdk(), importWebSqliteStore(), importWebStore(), importClientModule()
      ]).then(([sdk, webSqlite, webStore, clientModule]) => ({
        sdk, webSqlite, webStore, clientModule
      })).catch(error => {
        modulesPromise = null;
        throw error;
      });
    }
    return modulesPromise;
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
      const Store = modules?.webStore?.IndexedDbSignalProtocolStore;
      if (typeof Store !== 'function') {
        throw new Error('The selected protocol provider has no encrypted IndexedDB fallback store.');
      }
      const storage = new Store();
      storage.dbName = String(name || '');
      storage.storeIdentity = String(name || '');
      await storage.initialize();
      return storage;
    },

    createGroupStateStore(_modules, { storage } = {}) {
      return new RimSignalGroupStateStore(storage);
    },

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

    bindLifecycle(modules, client, appState) {
      const bind = modules?.clientModule?.bindSignalProtocolRelayLifecycle;
      return typeof bind === 'function' ? bind(client, appState) : null;
    }
  });
}
