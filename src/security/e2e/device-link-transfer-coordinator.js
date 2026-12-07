let curvesPromise = null;

async function loadCurves() {
  curvesPromise ||= import('@noble/curves/ed25519.js');
  return curvesPromise;
}
import {
  openDeviceLinkEnvelope,
  sealDeviceLinkEnvelope,
  wipeDeviceLinkReceiverKeys
} from './device-link-transfer-crypto.js';

const encoder = new TextEncoder();

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value, expectedLength, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new TypeError(`${label} is malformed.`);
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes.length !== expectedLength || toBase64Url(bytes) !== value) throw new TypeError(`${label} has a non-canonical encoding.`);
  return bytes;
}

function decodeIdentityKey(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) {
    throw new Error(`${label} is not valid Base64 key material.`);
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/g, '');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  let bytes;
  try {
    const binary = atob(padded);
    bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch { throw new Error(`${label} is not valid Base64 key material.`); }
  if (bytes.length !== 32) throw new Error(`${label} must contain exactly 32 bytes.`);
  const standard = btoa(String.fromCharCode(...bytes));
  const url = standard.replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
  if (value !== standard && value !== url) throw new Error(`${label} has a non-canonical Base64 encoding.`);
  return bytes;
}

async function validateIdentity(identity, label) {
  const { ed25519, x25519 } = await loadCurves();
  const dhPublic = decodeIdentityKey(identity?.dhKey?.publicKey, `${label} DH public key`);
  const dhPrivate = decodeIdentityKey(identity?.dhKey?.privateKey, `${label} DH private key`);
  const signingPublic = decodeIdentityKey(identity?.signingKey?.publicKey, `${label} signing public key`);
  const signingPrivate = decodeIdentityKey(identity?.signingKey?.privateKey, `${label} signing private key`);
  try {
    const expectedDh = x25519.getPublicKey(dhPrivate);
    const expectedSigning = ed25519.getPublicKey(signingPrivate);
    if (expectedDh.some((byte, index) => byte !== dhPublic[index])) {
      throw new Error(`${label} DH public/private key pair does not match.`);
    }
    if (expectedSigning.some((byte, index) => byte !== signingPublic[index])) {
      throw new Error(`${label} signing public/private key pair does not match.`);
    }
  } finally {
    dhPrivate.fill(0);
    signingPrivate.fill(0);
    dhPublic.fill(0);
    signingPublic.fill(0);
  }
  return identity;
}

function stableSerialize(value) {
  if (value instanceof Uint8Array) return `{"$bytes":"${toBase64Url(value)}"}`;
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableSerialize(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function identityFingerprint(identity, cryptoRef) {
  await validateIdentity(identity, 'Signal identity');
  const canonical = {
    dhKey: { publicKey: identity.dhKey.publicKey, privateKey: identity.dhKey.privateKey },
    signingKey: { publicKey: identity.signingKey.publicKey, privateKey: identity.signingKey.privateKey }
  };
  const digest = new Uint8Array(await cryptoRef.subtle.digest('SHA-256', encoder.encode(stableSerialize(canonical))));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function exportGroups(groupStore) {
  if (!groupStore) return [];
  if (typeof groupStore.listGroupReceiveRecords !== 'function' || typeof groupStore.getMasterKey !== 'function') {
    throw new TypeError('The configured Signal group store does not expose its public master-key contract.');
  }
  const groups = [];
  for (const groupId of await groupStore.listGroupReceiveRecords()) {
    const masterKey = await groupStore.getMasterKey(groupId);
    if (masterKey === null) continue;
    if (typeof groupId !== 'string' || !groupId || groupId.length > 256 ||
        !(masterKey instanceof Uint8Array) || masterKey.length !== 32) {
      throw new Error('A local Signal group master-key record is malformed.');
    }
    groups.push({ groupId, masterKey: toBase64Url(masterKey) });
  }
  groups.sort((a, b) => a.groupId.localeCompare(b.groupId));
  return groups;
}

async function importGroups(groups, groupStore) {
  if (!Array.isArray(groups) || groups.length > 1000) throw new Error('Transferred Signal group list is invalid.');
  if (groups.length && (!groupStore || typeof groupStore.storeMasterKey !== 'function')) {
    throw new Error('The linked device cannot import the account group keys with its current group-store adapter.');
  }
  const seen = new Set();
  for (const group of groups) {
    if (!group || typeof group.groupId !== 'string' || !group.groupId || group.groupId.length > 256 || seen.has(group.groupId)) {
      throw new Error('Transferred Signal group identifiers are invalid or duplicated.');
    }
    seen.add(group.groupId);
    const masterKey = fromBase64Url(group.masterKey, 32, 'Transferred group master key');
    const existing = await groupStore.getMasterKey?.(group.groupId);
    if (existing && (existing.length !== masterKey.length || existing.some((byte, index) => byte !== masterKey[index]))) {
      masterKey.fill(0);
      existing.fill?.(0);
      throw new Error('A local Signal group key conflicts with the approved account transfer.');
    }
    if (!existing) await groupStore.storeMasterKey(group.groupId, masterKey);
    masterKey.fill(0);
    existing?.fill?.(0);
  }
}

async function validatePayload(payload, expected) {
  if (!payload || payload.version !== 1 || payload.userId !== expected.userId ||
      Number(payload.deviceId) !== expected.deviceId || payload.address !== expected.address ||
      Number(payload.expiresAt) !== expected.expiresAt ||
      typeof payload.linkToken !== 'string' || payload.linkToken.length < 32 || payload.linkToken.length > 256) {
    throw new Error('Decrypted device-link payload does not match the server-assigned request.');
  }
  await validateIdentity(payload.identity?.aci, 'Transferred ACI identity');
  if (payload.identity.pni != null) await validateIdentity(payload.identity.pni, 'Transferred PNI identity');
  if (!Array.isArray(payload.groups)) throw new Error('Transferred group-key collection is invalid.');
  return payload;
}

/**
 * Coordinates the full RIM-native device-link transaction. The Relay stores
 * only public receiver keys and an opaque hybrid ciphertext; account identity
 * private keys and group master keys remain inside the X25519 + ML-KEM sealed
 * envelope until the new device opens it locally.
 */
export class RimE2EDeviceLinkTransferCoordinator {
  constructor({
    userId,
    deviceLinkClient,
    approvalVault,
    transferVault = null,
    storage = null,
    groupStore = null,
    cryptoRef = globalThis.crypto,
    clock = () => Date.now()
  } = {}) {
    if (typeof userId !== 'string' || !userId) throw new TypeError('A signed-in RIM account is required for device linking.');
    for (const [name, value] of Object.entries({ deviceLinkClient, approvalVault })) {
      if (!value) throw new TypeError(`${name} is required for device linking.`);
    }
    if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) throw new Error('Web Crypto is required for device linking.');
    this.userId = userId;
    this.deviceLinkClient = deviceLinkClient;
    this.approvalVault = approvalVault;
    this.transferVault = transferVault;
    this.storage = storage;
    this.groupStore = groupStore;
    this.crypto = cryptoRef;
    this.clock = clock;
  }

  async begin() {
    if (!this.transferVault) throw new Error('A local transfer vault is required to begin a secondary-device request.');
    const approval = await this.approvalVault.getOrCreate();
    if (approval.deviceId !== null) throw new Error('This local approval key is already bound to a device; a new linked-device key is required.');
    const address = toBase64Url(this.crypto.getRandomValues(new Uint8Array(16)));
    const receiver = await this.transferVault.create(address);
    try {
      const request = await this.deviceLinkClient.begin({
        address,
        x25519PublicKey: receiver.x25519PublicKey,
        kemPublicKey: receiver.kemPublicKey,
        deviceLinkApprovalPublicKey: approval.publicKey,
        approvalVault: this.approvalVault
      });
      await this.transferVault.bindRequest(address, {
        deviceId: request.deviceId,
        expiresAt: request.expiresAt,
        deviceLinkApprovalPublicKey: approval.publicKey
      });
      return Object.freeze({ address, deviceId: request.deviceId, expiresAt: request.expiresAt });
    } catch (error) {
      await this.transferVault.delete(address).catch(() => {});
      throw error;
    }
  }

  async approve({ address }) {
    if (!this.storage || typeof this.storage.getIdentityKey !== 'function') throw new Error('The primary Signal store is required to approve a device link.');
    const primary = await this.approvalVault.getOrCreate();
    if (primary.deviceId !== 1) throw new Error('Only the locally bound primary E2E device can approve a link.');
    const request = await this.deviceLinkClient.getRequest(address);
    if (request.state !== 'pending' || Number(request.expiresAt) <= this.clock()) {
      throw new Error('The secondary-device request is not pending or has expired.');
    }
    const aci = await validateIdentity(await this.storage.getIdentityKey('aci'), 'Primary ACI identity');
    const pni = await this.storage.getIdentityKey('pni');
    if (pni) await validateIdentity(pni, 'Primary PNI identity');
    const linkToken = toBase64Url(this.crypto.getRandomValues(new Uint8Array(32)));
    const payload = {
      version: 1,
      userId: this.userId,
      deviceId: Number(request.deviceId),
      address: request.address,
      expiresAt: Number(request.expiresAt),
      linkToken,
      identity: { aci, ...(pni ? { pni } : {}) },
      groups: await exportGroups(this.groupStore),
      createdAt: this.clock()
    };
    const context = {
      userId: this.userId,
      deviceId: Number(request.deviceId),
      address: request.address,
      expiresAt: Number(request.expiresAt),
      newDeviceApprovalPublicKey: request.deviceLinkApprovalPublicKey
    };
    const envelope = await sealDeviceLinkEnvelope(payload, {
      recipientX25519PublicKey: fromBase64Url(request.x25519PublicKey, 32, 'New-device X25519 public key'),
      recipientKemPublicKey: fromBase64Url(request.kemPublicKey, 1184, 'New-device ML-KEM public key'),
      context,
      cryptoRef: this.crypto
    });
    return this.deviceLinkClient.approveWithPrimaryVault({
      userId: this.userId,
      address: request.address,
      envelope,
      linkToken,
      deviceId: Number(request.deviceId),
      expiresAt: Number(request.expiresAt),
      newDeviceApprovalPublicKey: request.deviceLinkApprovalPublicKey,
      approvalVault: this.approvalVault
    });
  }

  async redeem({ address }) {
    if (!this.storage || !this.transferVault) throw new Error('The secondary Signal store and transfer vault are required to redeem a device link.');
    const receiver = await this.transferVault.get(address);
    if (!receiver) throw new Error('This browser has no persisted private keys for the requested device-link session.');
    try {
      if (!receiver.deviceId || !receiver.expiresAt || !receiver.deviceLinkApprovalPublicKey) {
        throw new Error('The persisted device-link request metadata is incomplete.');
      }
      const approval = await this.approvalVault.getOrCreate();
      if (approval.deviceId !== null && Number(approval.deviceId) !== receiver.deviceId) {
        throw new Error('The local approval key is already bound to another device slot.');
      }
      if (approval.publicKey !== receiver.deviceLinkApprovalPublicKey) {
        throw new Error('The local approval key does not match the pending transfer request.');
      }
      const status = await this.deviceLinkClient.getStatus(address);
      if (status.deviceId !== receiver.deviceId || !['approved','redeemed'].includes(status.state) ||
          typeof status.envelope !== 'string' || status.expiresAt !== receiver.expiresAt) {
        throw new Error('The server-side device-link status does not match the local request.');
      }
      if (status.state !== 'redeemed' && status.expiresAt <= this.clock()) {
        throw new Error('The approved device-link request has expired.');
      }
      const context = {
        userId: this.userId,
        deviceId: receiver.deviceId,
        address,
        expiresAt: receiver.expiresAt,
        newDeviceApprovalPublicKey: approval.publicKey
      };
      const payload = await validatePayload(await openDeviceLinkEnvelope(status.envelope, {
        receiverKeys: receiver,
        context,
        cryptoRef: this.crypto
      }), {
        userId: this.userId,
        deviceId: receiver.deviceId,
        address,
        expiresAt: receiver.expiresAt
      });

      const fingerprint = await identityFingerprint(payload.identity.aci, this.crypto);
      const markerKey = `rim-e2e-device-link-import:v1:${address}`;
      const priorMarker = await this.storage.getMetadata(markerKey);
      const existingIdentity = await this.storage.getIdentityKey('aci');
      if (existingIdentity) {
        if (!priorMarker) throw new Error('The secondary Signal store is not empty and has no matching transfer marker.');
        let marker;
        try { marker = JSON.parse(priorMarker); } catch { throw new Error('The local device-link import marker is malformed.'); }
        if (marker.userId !== this.userId || marker.deviceId !== receiver.deviceId || marker.fingerprint !== fingerprint ||
            await identityFingerprint(existingIdentity, this.crypto) !== fingerprint) {
          throw new Error('The existing local Signal identity does not match this device-link transfer.');
        }
      } else if (priorMarker) {
        let marker;
        try { marker = JSON.parse(priorMarker); } catch { throw new Error('The local device-link import marker is malformed.'); }
        if (marker.userId !== this.userId || marker.deviceId !== receiver.deviceId || marker.fingerprint !== fingerprint) {
          throw new Error('The pending local import marker belongs to another device-link transaction.');
        }
      } else {
        await this.storage.setMetadata(markerKey, JSON.stringify({
          version: 1, phase: 'importing', userId: this.userId,
          deviceId: receiver.deviceId, fingerprint, address
        }));
      }

      const localIdentity = await this.storage.getIdentityKey('aci');
      if (!localIdentity) await this.storage.storeIdentityKey(payload.identity.aci, 'aci');
      const localPni = await this.storage.getIdentityKey('pni');
      if (payload.identity.pni) {
        if (localPni && await identityFingerprint(localPni, this.crypto) !== await identityFingerprint(payload.identity.pni, this.crypto)) {
          throw new Error('The existing local PNI identity conflicts with the approved device transfer.');
        }
        if (!localPni) await this.storage.storeIdentityKey(payload.identity.pni, 'pni');
      } else if (localPni) {
        throw new Error('The new device contains an unexpected PNI identity not present in the approved transfer.');
      }
      await importGroups(payload.groups, this.groupStore);
      await this.storage.setMetadata(markerKey, JSON.stringify({
        version: 1, phase: 'imported', userId: this.userId,
        deviceId: receiver.deviceId, fingerprint, address
      }));

      const registeredDeviceId = await this.deviceLinkClient.register({
        userId: this.userId,
        address,
        deviceId: receiver.deviceId,
        expiresAt: receiver.expiresAt,
        envelope: status.envelope,
        linkToken: payload.linkToken,
        approvalVault: this.approvalVault
      });
      if (Number(registeredDeviceId) !== receiver.deviceId) {
        throw new Error('The server registered a different E2E device slot than the approved request.');
      }
      await this.storage.setMetadata(markerKey, JSON.stringify({
        version: 1, phase: 'registered', userId: this.userId,
        deviceId: receiver.deviceId, fingerprint, address
      }));
      await this.transferVault.delete(address);
      return Object.freeze({ deviceId: receiver.deviceId, state: 'registered' });
    } finally {
      wipeDeviceLinkReceiverKeys(receiver);
    }
  }
}
