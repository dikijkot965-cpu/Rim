import * as sdk from '@open-e2ee/signal-protocol-sdk';
import packageJson from '../package.json' with { type: 'json' };

const expectedVersion = '14.7.0';
if (packageJson.dependencies?.['@open-e2ee/signal-protocol-sdk'] !== expectedVersion) {
  throw new Error(`RIM E2E device-link audit expected SDK ${expectedVersion}.`);
}

const required = [
  'createHostedSignalProtocolClient',
  'joinHostedSignalProtocolRelayAccount',
  'approveHostedSignalProtocolRelayDeviceLink',
  'linkHostedSignalProtocolRelayDevice',
  'listHostedSignalProtocolRelayDevices',
  'removeHostedSignalProtocolRelayDevice',
  'createSignalProtocolClientConfig'
];
const missing = required.filter(name => typeof sdk[name] !== 'function');
if (missing.length) {
  throw new Error(`Installed Signal SDK ${expectedVersion} is missing device-link exports: ${missing.join(', ')}`);
}

const secondaryConfig = sdk.createSignalProtocolClientConfig({
  identity: { userId: 'rim-sdk-contract-check', deviceId: 2 },
  adapters: { storage: {} }
});
if (secondaryConfig.deviceId !== 2) {
  throw new Error(`Signal SDK ${expectedVersion} did not map identity.deviceId to the protocol device ID.`);
}

console.log(`Signal SDK ${expectedVersion} exposes the required device-link APIs and maps identity.deviceId correctly.`);
