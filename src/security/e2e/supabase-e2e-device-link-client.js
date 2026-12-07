const BASE64URL = /^[A-Za-z0-9_-]+$/;
const DEVICE_LINK_STATES = new Set(['pending', 'approved', 'redeemed', 'expired', 'cancelled']);

function requireString(value, name, maxLength) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw new TypeError(`Invalid E2E device-link ${name}.`);
  }
  return value;
}

function requireBase64Url(value, name, expectedBytes, maxLength = 4096) {
  const normalized = requireString(value, name, maxLength);
  if (!BASE64URL.test(normalized)) throw new TypeError(`Invalid E2E device-link ${name} encoding.`);
  const padded = normalized.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - normalized.length % 4) % 4);
  let decoded;
  try { decoded = atob(padded); } catch { throw new TypeError(`Invalid E2E device-link ${name} encoding.`); }
  if (expectedBytes !== null && decoded.length !== expectedBytes) {
    throw new TypeError(`Invalid E2E device-link ${name} length.`);
  }
  return normalized;
}

function requireTimestamp(value, name, now, maxFutureMs = 15 * 60 * 1000) {
  const timestamp = Number(value);
  if (!Number.isSafeInteger(timestamp) || timestamp <= now || timestamp > now + maxFutureMs) {
    throw new Error(`RIM device-link server returned an invalid or expired ${name}.`);
  }
  return timestamp;
}

function requireDeviceId(value) {
  const deviceId = Number(value);
  if (!Number.isInteger(deviceId) || deviceId < 2 || deviceId > 5) {
    throw new Error('RIM device-link server returned an invalid secondary device slot.');
  }
  return deviceId;
}

function normalizeResult(data, action) {
  if (data?.error) throw new Error(String(data.error));
  const result = data?.result;
  if (result === undefined || result === null
    || (action !== 'register' && (typeof result !== 'object' || Array.isArray(result)))) {
    throw new Error(`RIM device-link ${action} returned an invalid response.`);
  }
  return result;
}

/**
 * Authenticated client for the server-side trusted secondary-device link flow.
 *
 * This adapter deliberately transports already-created public keys, encrypted
 * envelopes and signatures. It never creates, exports, logs or persists private
 * key material, link tokens, or decrypted envelope contents.
 */
export class SupabaseE2EDeviceLinkClient {
  constructor({ client, clock = () => Date.now() }) {
    if (typeof client?.functions?.invoke !== 'function') {
      throw new TypeError('An authenticated Supabase Functions client is required for E2E device linking.');
    }
    if (typeof clock !== 'function') throw new TypeError('A device-link clock function is required.');
    this.client = client;
    this.clock = clock;
  }

  async #invoke(action, payload) {
    const { data, error } = await this.client.functions.invoke('rim-e2e-device-link', {
      body: { action, ...payload }
    });
    if (error) {
      let message = error.message || `RIM E2E device-link action failed: ${action}.`;
      try {
        const response = error.context;
        if (typeof response?.json === 'function') {
          const body = await response.json();
          if (typeof body?.error === 'string' && body.error) message = body.error;
        }
      } catch { /* preserve the original transport error */ }
      throw new Error(String(message));
    }
    return normalizeResult(data, action);
  }

  async begin({ address, x25519PublicKey, kemPublicKey, deviceLinkApprovalPublicKey }) {
    const result = await this.#invoke('begin', {
      address: requireBase64Url(address, 'address', 16, 64),
      x25519PublicKey: requireBase64Url(x25519PublicKey, 'X25519 public key', 32, 64),
      kemPublicKey: requireBase64Url(kemPublicKey, 'KEM public key', 1184, 2048),
      deviceLinkApprovalPublicKey: requireBase64Url(deviceLinkApprovalPublicKey, 'new device approval public key', 32, 64)
    });
    return Object.freeze({
      deviceId: requireDeviceId(result.deviceId),
      expiresAt: requireTimestamp(result.expiresAt, 'expiry timestamp', this.clock())
    });
  }

  async getRequest(address) {
    const requestedAddress = requireBase64Url(address, 'address', 16, 64);
    const result = await this.#invoke('request', { address: requestedAddress });
    const returnedAddress = requireBase64Url(result.address, 'request address', 16, 64);
    if (returnedAddress !== requestedAddress) {
      throw new Error('RIM device-link server returned a different request address.');
    }
    const deviceId = requireDeviceId(result.deviceId);
    const state = String(result.state || '');
    if (!DEVICE_LINK_STATES.has(state)) throw new Error('RIM device-link server returned an unknown request state.');
    return Object.freeze({
      deviceId,
      address: returnedAddress,
      x25519PublicKey: requireBase64Url(result.x25519PublicKey, 'X25519 public key', 32, 64),
      kemPublicKey: requireBase64Url(result.kemPublicKey, 'KEM public key', 1184, 2048),
      deviceLinkApprovalPublicKey: requireBase64Url(result.deviceLinkApprovalPublicKey, 'new device approval public key', 32, 64),
      expiresAt: requireTimestamp(result.expiresAt, 'expiry timestamp', this.clock()),
      state
    });
  }

  async getStatus(address) {
    const result = await this.#invoke('status', {
      address: requireBase64Url(address, 'address', 16, 64)
    });
    const state = String(result.state || '');
    if (!DEVICE_LINK_STATES.has(state)) throw new Error('RIM device-link server returned an unknown request state.');
    return Object.freeze({
      deviceId: requireDeviceId(result.deviceId),
      state,
      envelope: result.envelope == null ? null : requireString(result.envelope, 'encrypted envelope', 400000),
      expiresAt: requireTimestamp(result.expiresAt, 'expiry timestamp', this.clock())
    });
  }


  async getPrimaryApprovalKey() {
    const result = await this.#invoke('get_primary_key', {});
    if (Number(result.deviceId) !== 1) throw new Error('RIM device-link server did not return primary device slot 1.');
    return Object.freeze({
      deviceId: 1,
      publicKey: result.publicKey == null
        ? null
        : requireBase64Url(result.publicKey, 'primary approval public key', 32, 64)
    });
  }

  async setPrimaryApprovalKey({ publicKey, identityProof }) {
    const requestedKey = requireBase64Url(publicKey, 'primary approval public key', 32, 64);
    const proof = requireBase64Url(identityProof, 'primary identity enrollment proof', 64, 128);
    const result = await this.#invoke('set_primary_key', { publicKey: requestedKey, identityProof: proof });
    if (Number(result.deviceId) !== 1 || result.publicKey !== requestedKey) {
      throw new Error('RIM device-link server did not confirm the requested primary approval key.');
    }
    return Object.freeze({ deviceId: 1, publicKey: requestedKey });
  }

  async approve({ address, envelope, linkToken, signature }) {
    const result = await this.#invoke('approve', {
      address: requireBase64Url(address, 'address', 16, 64),
      envelope: requireString(envelope, 'encrypted envelope', 400000),
      linkToken: requireString(linkToken, 'link token', 256),
      signature: requireBase64Url(signature, 'approval signature', 64, 128)
    });
    if (result.approved !== true) throw new Error('RIM device-link server did not confirm approval.');
    return Object.freeze({ approved: true, deviceId: requireDeviceId(result.deviceId) });
  }

  async register({ deviceId, deviceType = 'web', encryptedDeviceName = null, linkToken }) {
    const slot = requireDeviceId(deviceId);
    const type = requireString(deviceType, 'device type', 32);
    if (encryptedDeviceName !== null) requireString(encryptedDeviceName, 'encrypted device name', 2048);
    const token = requireString(linkToken, 'link token', 256);
    const result = await this.#invoke('register', {
      device: {
        deviceId: slot,
        deviceType: type,
        ...(encryptedDeviceName === null ? {} : { encryptedDeviceName })
      },
      linkToken: token
    });
    const registeredSlot = requireDeviceId(result);
    if (registeredSlot !== slot) throw new Error('RIM device-link server registered a different device slot.');
    return registeredSlot;
  }
}
