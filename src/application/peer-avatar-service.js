/**
 * Signed avatar URL cache + sequence-safe DOM paint for peer/header avatars.
 */
export class PeerAvatarService {
  constructor({
    storage,
    logger = null,
    signedTtlMs = 25 * 60 * 1000,
    signTtlSec = 1800
  } = {}) {
    this.storage = storage;
    this.logger = logger;
    this.signedTtlMs = signedTtlMs;
    this.signTtlSec = signTtlSec;
    this.cache = new Map();
    this.pendingSignRequests = new Map();
    this.signFlushScheduled = false;
    this.headerSequence = 0;
  }

  setHeaderSequence(sequence) {
    this.headerSequence = sequence;
  }

  getHeaderSequence() {
    return this.headerSequence;
  }

  async urlFor(peer) {
    if (peer?.avatar_url) {
      try {
        const url = new URL(peer.avatar_url, globalThis.location?.href || 'https://local.invalid');
        if (url.protocol === 'https:' || url.origin === globalThis.location?.origin) return url.href;
      } catch { /* fall through to Storage path */ }
    }
    if (!peer?.avatar_path) return null;
    const key = String(peer.avatar_path);
    const cached = this.cache.get(key);
    if (cached?.url && cached.expiresAt > Date.now()) return cached.url;
    if (cached?.promise) return cached.promise;

    const promise = new Promise(resolve => {
      this.pendingSignRequests.set(key, resolve);
    });
    this.cache.set(key, { promise, expiresAt: Date.now() + 30_000 });
    if (!this.signFlushScheduled) {
      this.signFlushScheduled = true;
      queueMicrotask(() => { void this.#flushSignRequests(); });
    }
    return promise;
  }

  async #flushSignRequests() {
    this.signFlushScheduled = false;
    const pending = [...this.pendingSignRequests.entries()];
    this.pendingSignRequests.clear();
    if (!pending.length) return;
    const paths = pending.map(([path]) => path);
    const resolved = new Map();
    const batches = [];
    for (let offset = 0; offset < paths.length; offset += 100) batches.push(paths.slice(offset, offset + 100));
    try {
      await Promise.all(batches.map(async batch => {
        try {
          const storage = this.storage.from('avatars');
          const result = typeof storage.createSignedUrls === 'function'
            ? await storage.createSignedUrls(batch, this.signTtlSec)
            : await Promise.all(batch.map(async path => {
              const single = await storage.createSignedUrl(path, this.signTtlSec);
              return { path, signedUrl: single?.data?.signedUrl || null, error: single?.error || null };
            }));
          for (const item of result?.data || result || []) {
            if (item?.path) resolved.set(String(item.path), item.signedUrl || null);
          }
        } catch (error) {
          this.logger?.warn?.('chat.avatar.sign.batch.failed', { count: batch.length, message: error?.message });
        }
      }));
    } catch (error) {
      this.logger?.warn?.('chat.avatar.sign.batch.failed', { count: paths.length, message: error?.message });
    }
    for (const [path, resolve] of pending) {
      const url = resolved.get(path) || null;
      if (url) this.cache.set(path, { url, expiresAt: Date.now() + this.signedTtlMs });
      else this.cache.delete(path);
      resolve(url);
    }
  }

  async apply(node, peer, fallback = 'П', sequence = this.headerSequence) {
    if (!node) return;
    const peerId = String(peer?.id ?? '');
    const avatarPath = String(peer?.avatar_path ?? '');
    const avatarUrl = String(peer?.avatar_url ?? '');
    const signature = [peerId, avatarPath, avatarUrl].join(':');
    const hasAvatarDescriptor = Boolean(peer && (
      Object.prototype.hasOwnProperty.call(peer, 'avatar_path')
      || Object.prototype.hasOwnProperty.call(peer, 'avatar_url')
    ));
    if (node.dataset.rimAvatarAppliedSignature === signature && node.querySelector?.('img')) return;
    if (node.dataset.rimAvatarPendingSignature === signature
      && node.dataset.rimAvatarPendingSequence === String(sequence)) return;

    const requestId = (Number(node.dataset.rimAvatarRequest) || 0) + 1;
    node.dataset.rimAvatarRequest = String(requestId);
    node.dataset.rimAvatarPendingSignature = signature;
    node.dataset.rimAvatarPendingSequence = String(sequence);
    const isCurrent = () => node.isConnected
      && sequence === this.headerSequence
      && node.dataset.rimAvatarRequest === String(requestId)
      && node.dataset.rimAvatarPendingSignature === signature
      && node.dataset.rimAvatarPendingSequence === String(sequence);

    const src = await this.urlFor(peer);
    if (!isCurrent()) return;
    if (!src) {
      const currentPeerId = String(node.dataset.rimAvatarPeerId || '');
      if (!hasAvatarDescriptor && peerId && currentPeerId === peerId && node.querySelector?.('img')) {
        delete node.dataset.rimAvatarPendingSignature;
        delete node.dataset.rimAvatarPendingSequence;
        return;
      }
      node.replaceChildren();
      node.textContent = (fallback || 'П').trim().slice(0, 1).toUpperCase();
      node.dataset.rimAvatarPeerId = peerId;
      node.dataset.rimAvatarAppliedSignature = signature;
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingSequence;
      return;
    }

    const img = (node.ownerDocument || globalThis.document).createElement('img');
    img.alt = '';
    img.loading = 'eager';
    img.fetchPriority = 'high';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit';
    const commit = () => {
      if (!isCurrent()) return;
      node.replaceChildren(img);
      node.dataset.rimAvatarPeerId = peerId;
      node.dataset.rimAvatarAppliedSignature = signature;
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingSequence;
    };
    img.onload = commit;
    img.onerror = () => {
      if (!isCurrent()) return;
      if (!node.querySelector?.('img')) {
        node.textContent = (fallback || 'П').trim().slice(0, 1).toUpperCase();
        node.dataset.rimAvatarPeerId = peerId;
        node.dataset.rimAvatarAppliedSignature = signature;
      }
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingSequence;
    };
    img.src = src;
    if (img.complete && Number(img.naturalWidth) > 0) commit();
  }
  dispose() {
    for (const resolve of this.pendingSignRequests.values()) resolve(null);
    this.pendingSignRequests.clear();
    this.cache.clear();
  }
}
