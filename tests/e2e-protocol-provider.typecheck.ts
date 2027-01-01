import {
  assertE2EProtocolClient,
  assertE2EProtocolProvider,
  createOpenE2EEProtocolProvider,
  inspectE2EProtocolRelayAdapter,
  RIM_E2E_PROTOCOL_PROFILE
} from '../src/security/e2e/protocol-provider.ts';
import type {
  E2EProtocolClient,
  E2EProtocolModules,
  E2EProtocolProvider,
  ProtocolClientConfig
} from '../src/security/e2e/protocol-provider.ts';

const client = {
  send() {},
  syncToServer() {},
  startRelaySubscription() {},
  stopRelaySubscription() {},
  rotatePreKeys() {},
  checkPreKeyStatus() {}
} satisfies E2EProtocolClient;
assertE2EProtocolClient(client);

const provider = createOpenE2EEProtocolProvider({
  importSdk: async () => ({ createSignalProtocolClient: async () => client }),
  importWebSqliteStore: async () => ({ webSqliteStore: async () => ({}) }),
  importWebStore: async () => ({ IndexedDbSignalProtocolStore: class { async initialize() {} } }),
  importClientModule: async () => ({ bindSignalProtocolRelayLifecycle: () => null })
});
const providerContract: E2EProtocolProvider = assertE2EProtocolProvider(provider);
const config: ProtocolClientConfig = { protocolProfile: RIM_E2E_PROTOCOL_PROFILE };
void providerContract.load().then(modules => providerContract.createClient(modules, config));
void inspectE2EProtocolRelayAdapter(null);

// @ts-expect-error only the RIM-owned post-quantum profile is supported
const unsupportedConfig: ProtocolClientConfig = { protocolProfile: 'other-profile' };
// @ts-expect-error the runtime requires the complete protocol client surface
const incompleteClient: E2EProtocolClient = { send() {} };
// @ts-expect-error the protocol module bundle must include both primary modules
const incompleteModules: E2EProtocolModules = { sdk: {} };
void unsupportedConfig;
void incompleteClient;
void incompleteModules;
