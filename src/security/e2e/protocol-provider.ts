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
] as const);

const REQUIRED_PROVIDER_METHODS = Object.freeze([
  'load',
  'openPrimaryStorage',
  'openFallbackStorage',
  'createClient',
  'createGroupStateStore',
  'inspectRelayAdapter',
  'bindLifecycle'
] as const);

const REQUIRED_CLIENT_METHODS = Object.freeze([
  'send',
  'syncToServer',
  'startRelaySubscription',
  'stopRelaySubscription',
  'rotatePreKeys',
  'checkPreKeyStatus'
] as const);

type UnknownRecord = Record<string, unknown>;
type ModuleImporter = () => Promise<unknown>;

export interface E2EProtocolModules {
  readonly sdk: UnknownRecord;
  readonly webSqlite: UnknownRecord;
  webStore?: UnknownRecord;
  clientModule?: UnknownRecord;
}

export interface RelayAdapterInspection {
  readonly valid: boolean;
  readonly missing: string[];
}

export interface E2EProtocolClient {
  readonly [key: string]: unknown;
  send: (...args: unknown[]) => unknown;
  syncToServer: (...args: unknown[]) => unknown;
  startRelaySubscription: (...args: unknown[]) => unknown;
  stopRelaySubscription: (...args: unknown[]) => unknown;
  rotatePreKeys: (...args: unknown[]) => unknown;
  checkPreKeyStatus: (...args: unknown[]) => unknown;
}

export interface E2EProtocolProvider {
  readonly id: string;
  readonly contractVersion: number;
  readonly primaryStorageBackend: string;
  readonly fallbackStorageBackend: string;
  load: () => Promise<E2EProtocolModules>;
  openPrimaryStorage: (modules: E2EProtocolModules, options: unknown) => Promise<unknown>;
  openFallbackStorage: (modules: E2EProtocolModules, options?: { readonly name?: string }) => Promise<unknown>;
  createGroupStateStore: (modules: E2EProtocolModules, options?: { readonly storage?: unknown }) => Promise<unknown>;
  inspectRelayAdapter: (relay: unknown) => RelayAdapterInspection;
  createClient: (modules: E2EProtocolModules, config: ProtocolClientConfig) => Promise<unknown>;
  bindLifecycle: (modules: E2EProtocolModules, client: unknown, appState: unknown) => Promise<unknown>;
}

export interface ProtocolClientConfig {
  readonly protocolProfile: typeof RIM_E2E_PROTOCOL_PROFILE;
  readonly [key: string]: unknown;
}

export interface OpenE2EEProtocolProviderImports {
  readonly importSdk?: ModuleImporter;
  readonly importWebSqliteStore?: ModuleImporter;
  readonly importWebStore?: ModuleImporter;
  readonly importClientModule?: ModuleImporter;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asModuleRecord(value: unknown, label: string): UnknownRecord {
  if (!isRecord(value)) throw new TypeError(`E2E protocol provider ${label} module is invalid.`);
  return value;
}

export function inspectE2EProtocolRelayAdapter(relay: unknown): RelayAdapterInspection {
  if (!isRecord(relay)) {
    return { valid: false, missing: [...REQUIRED_RELAY_METHODS, 'relayConnectionState'] };
  }
  const missing: string[] = REQUIRED_RELAY_METHODS.filter(name => typeof relay[name] !== 'function');
  const connection = relay.relayConnectionState;
  if (!isRecord(connection)
    || typeof connection.state !== 'string'
    || !['stopped', 'connecting', 'connected', 'reconnecting'].includes(connection.state)
    || !Number.isFinite(connection.since)) {
    missing.push('relayConnectionState');
  }
  return { valid: missing.length === 0, missing };
}

export function assertE2EProtocolProvider(provider: unknown): E2EProtocolProvider {
  if (!isRecord(provider)) {
    throw new TypeError(`E2E protocol provider is incomplete: ${REQUIRED_PROVIDER_METHODS.join(', ')}.`);
  }
  const missing = REQUIRED_PROVIDER_METHODS.filter(name => typeof provider[name] !== 'function');
  const missingMetadata = ['id', 'primaryStorageBackend', 'fallbackStorageBackend']
    .filter(name => typeof provider[name] !== 'string' || !(provider[name] as string).trim());
  if (missing.length || missingMetadata.length) {
    throw new TypeError(`E2E protocol provider is incomplete: ${[...missing, ...missingMetadata].join(', ')}.`);
  }
  if (provider.contractVersion !== RIM_E2E_PROTOCOL_CONTRACT_VERSION) {
    throw new TypeError('Unsupported RIM E2E protocol-provider contract version.');
  }
  return provider as unknown as E2EProtocolProvider;
}

export function assertE2EProtocolClient(client: unknown): E2EProtocolClient {
  if (!isRecord(client)) {
    throw new TypeError(`E2E protocol client is incomplete: ${REQUIRED_CLIENT_METHODS.join(', ')}.`);
  }
  const missing = REQUIRED_CLIENT_METHODS.filter(name => typeof client[name] !== 'function');
  if (missing.length) {
    throw new TypeError(`E2E protocol client is incomplete: ${missing.join(', ')}.`);
  }
  return client as unknown as E2EProtocolClient;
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
}: OpenE2EEProtocolProviderImports = {}): E2EProtocolProvider {
  let modulesPromise: Promise<E2EProtocolModules> | null = null;
  let webStorePromise: Promise<UnknownRecord> | null = null;
  let clientModulePromise: Promise<UnknownRecord> | null = null;

  const load = (): Promise<E2EProtocolModules> => {
    if (!modulesPromise) {
      modulesPromise = Promise.all([importSdk(), importWebSqliteStore()])
        .then(([sdk, webSqlite]) => ({
          sdk: asModuleRecord(sdk, 'SDK'),
          webSqlite: asModuleRecord(webSqlite, 'WebSQLite')
        }))
        .catch(error => {
          modulesPromise = null;
          throw error;
        });
    }
    return modulesPromise;
  };

  const loadWebStore = async (modules?: E2EProtocolModules): Promise<UnknownRecord> => {
    if (modules?.webStore) return modules.webStore;
    if (!webStorePromise) {
      webStorePromise = importWebStore()
        .then(module => asModuleRecord(module, 'WebStore'))
        .catch(error => {
          webStorePromise = null;
          throw error;
        });
    }
    const webStore = await webStorePromise;
    if (modules) modules.webStore = webStore;
    return webStore;
  };

  const loadClientModule = async (modules?: E2EProtocolModules): Promise<UnknownRecord> => {
    if (modules?.clientModule) return modules.clientModule;
    if (!clientModulePromise) {
      clientModulePromise = importClientModule()
        .then(module => asModuleRecord(module, 'client'))
        .catch(error => {
          clientModulePromise = null;
          throw error;
        });
    }
    const clientModule = await clientModulePromise;
    if (modules) modules.clientModule = clientModule;
    return clientModule;
  };

  const provider: E2EProtocolProvider = {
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
      const Store = webStore.IndexedDbSignalProtocolStore;
      if (typeof Store !== 'function') {
        throw new Error('The selected protocol provider has no encrypted IndexedDB fallback store.');
      }
      const storage = new (Store as new () => {
        dbName?: string;
        storeIdentity?: string;
        initialize: () => Promise<unknown>;
      })();
      storage.dbName = String(name || '');
      storage.storeIdentity = String(name || '');
      await storage.initialize();
      return storage;
    },

    async createGroupStateStore(_modules, { storage } = {}) {
      if (!isRecord(storage) || typeof storage.getMetadata !== 'function'
        || typeof storage.setMetadata !== 'function'
        || typeof storage.deleteMetadata !== 'function') return null;
      // @ts-expect-error The group-state adapter remains JavaScript-only; its runtime contract is checked above.
      const { RimSignalGroupStateStore } = await import('./signal-group-state-store.js');
      return new RimSignalGroupStateStore(storage);
    },

    inspectRelayAdapter: inspectE2EProtocolRelayAdapter,

    async createClient(modules, config) {
      if (config?.protocolProfile !== RIM_E2E_PROTOCOL_PROFILE) {
        throw new Error('Unsupported RIM E2E protocol profile.');
      }
      const createClient = modules?.sdk?.createSignalProtocolClient;
      if (typeof createClient !== 'function') {
        throw new Error('The selected Signal provider cannot create a protocol client.');
      }
      const { protocolProfile: _protocolProfile, ...rimConfig } = config;
      return Reflect.apply(createClient, modules.sdk, [{
        ...rimConfig,
        protocol: { postQuantum: 'required', braid: 'required' }
      }]);
    },

    async bindLifecycle(modules, client, appState) {
      const clientModule = await loadClientModule(modules);
      const bind = clientModule.bindSignalProtocolRelayLifecycle;
      return typeof bind === 'function' ? bind(client, appState) : null;
    }
  };
  return Object.freeze(provider);
}
