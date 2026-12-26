export interface PeerAvatarDescriptor {
  readonly id?: string | number | null;
  readonly avatar_url?: string | null;
  readonly avatar_path?: string | null;
}

export interface SignedAvatarUrl {
  readonly path?: string;
  readonly signedUrl?: string | null;
  readonly error?: unknown;
}

export type AvatarStorageBatchResult = AvatarStorageResult | readonly SignedAvatarUrl[];

export interface AvatarStorageResult {
  readonly data?: readonly SignedAvatarUrl[] | null;
  readonly error?: unknown;
}

export interface AvatarStorageBucketPort {
  createSignedUrls?(paths: readonly string[], expiresIn: number): Promise<AvatarStorageBatchResult>;
  createSignedUrl?(
    path: string,
    expiresIn: number
  ): Promise<{ readonly data?: { readonly signedUrl?: string | null } | null; readonly error?: unknown }>;
}

export interface AvatarStoragePort {
  from(bucket: 'avatars'): AvatarStorageBucketPort;
}

export interface PeerAvatarLoggerPort {
  warn?(event: string, context?: Record<string, unknown>): void;
}

export interface PeerAvatarServiceOptions {
  readonly storage?: AvatarStoragePort | null;
  readonly logger?: PeerAvatarLoggerPort | null;
  readonly signedTtlMs?: number;
  readonly signTtlSec?: number;
}

interface AvatarCacheEntry {
  readonly url?: string;
  readonly expiresAt: number;
  readonly promise?: Promise<string | null>;
}

type AvatarResolver = (url: string | null) => void;

/**
 * Signed avatar URL cache + sequence-safe DOM paint for peer/header avatars.
 * Disposal is terminal and settles both queued and already in-flight lookups.
 */
export class PeerAvatarService {
  private readonly storage: AvatarStoragePort | null;
  private readonly logger: PeerAvatarLoggerPort | null | undefined;
  private readonly signedTtlMs: number;
  private readonly signTtlSec: number;
  private readonly cache = new Map<string, AvatarCacheEntry>();
  private readonly pendingSignRequests = new Map<string, AvatarResolver>();
  private readonly activeResolvers = new Set<AvatarResolver>();
  private signFlushScheduled = false;
  private headerSequence = 0;
  private generation = 0;
  private disposed = false;

  constructor({
    storage = null,
    logger = null,
    signedTtlMs = 25 * 60 * 1000,
    signTtlSec = 1800
  }: PeerAvatarServiceOptions = {}) {
    this.storage = storage;
    this.logger = logger;
    this.signedTtlMs = Math.max(0, Number(signedTtlMs) || 0);
    this.signTtlSec = Math.max(1, Number(signTtlSec) || 1800);
  }

  private warn(event: string, context: Record<string, unknown>): void {
    try { this.logger?.warn?.(event, context); } catch { /* diagnostics must not break avatar recovery */ }
  }

  setHeaderSequence(sequence: number): void {
    this.headerSequence = sequence;
  }

  getHeaderSequence(): number {
    return this.headerSequence;
  }

  async urlFor(peer: PeerAvatarDescriptor | null | undefined): Promise<string | null> {
    if (this.disposed) return null;
    if (peer?.avatar_url) {
      try {
        const location = globalThis.location;
        const url = new URL(peer.avatar_url, location?.href || 'https://local.invalid');
        if (url.protocol === 'https:' || url.origin === location?.origin) return url.href;
      } catch { /* fall through to Storage path */ }
    }
    if (!peer?.avatar_path) return null;
    const key = String(peer.avatar_path);
    const cached = this.cache.get(key);
    if (cached?.url && cached.expiresAt > Date.now()) return cached.url;
    if (cached?.promise) return cached.promise;

    const promise = new Promise<string | null>(resolve => {
      this.pendingSignRequests.set(key, resolve);
    });
    this.cache.set(key, { promise, expiresAt: Date.now() + 30_000 });
    if (!this.signFlushScheduled) {
      this.signFlushScheduled = true;
      queueMicrotask(() => { void this.flushSignRequests(); });
    }
    return promise;
  }

  private async flushSignRequests(): Promise<void> {
    this.signFlushScheduled = false;
    const pending = [...this.pendingSignRequests.entries()];
    this.pendingSignRequests.clear();
    if (!pending.length) return;
    const generation = this.generation;
    for (const [, resolve] of pending) this.activeResolvers.add(resolve);
    const paths = pending.map(([path]) => path);
    const resolved = new Map<string, string>();
    const batches: string[][] = [];
    for (let offset = 0; offset < paths.length; offset += 100) batches.push(paths.slice(offset, offset + 100));
    await Promise.all(batches.map(async batch => {
      try {
        const storage = this.storage?.from('avatars');
        if (!storage) throw new Error('Avatar storage is unavailable.');
        let result: AvatarStorageBatchResult;
        if (typeof storage.createSignedUrls === 'function') {
          result = await storage.createSignedUrls(batch, this.signTtlSec);
        } else {
          if (typeof storage.createSignedUrl !== 'function') {
            throw new Error('Avatar storage does not support signed URLs.');
          }
          result = {
            data: await Promise.all(batch.map(async path => {
              const single = await storage.createSignedUrl!(path, this.signTtlSec);
              return { path, signedUrl: single.data?.signedUrl || null, error: single.error || null };
            }))
          };
        }
        const items = Array.isArray(result)
          ? result as readonly SignedAvatarUrl[]
          : (result as AvatarStorageResult).data || [];
        for (const item of items) {
          if (item.path) resolved.set(String(item.path), item.signedUrl || '');
        }
      } catch (error) {
        this.warn('chat.avatar.sign.batch.failed', {
          count: batch.length,
          message: error instanceof Error ? error.message : String(error)
        });
      }
    }));

    for (const [path, resolve] of pending) {
      this.activeResolvers.delete(resolve);
      if (this.disposed || generation !== this.generation) {
        resolve(null);
        continue;
      }
      const url = resolved.get(path) || null;
      if (url) this.cache.set(path, { url, expiresAt: Date.now() + this.signedTtlMs });
      else this.cache.delete(path);
      resolve(url);
    }
  }

  async apply(
    node: HTMLElement | null | undefined,
    peer: PeerAvatarDescriptor | null | undefined,
    fallback = 'П',
    sequence = this.headerSequence
  ): Promise<void> {
    if (!node || this.disposed) return;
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
    const isCurrent = (): boolean => !this.disposed && node.isConnected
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

    const image = (node.ownerDocument || globalThis.document).createElement('img');
    image.alt = '';
    image.loading = 'eager';
    image.fetchPriority = 'high';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit';
    const commit = (): void => {
      if (!isCurrent()) return;
      node.replaceChildren(image);
      node.dataset.rimAvatarPeerId = peerId;
      node.dataset.rimAvatarAppliedSignature = signature;
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingSequence;
    };
    image.onload = commit;
    image.onerror = (): void => {
      if (!isCurrent()) return;
      if (!node.querySelector?.('img')) {
        node.textContent = (fallback || 'П').trim().slice(0, 1).toUpperCase();
        node.dataset.rimAvatarPeerId = peerId;
        node.dataset.rimAvatarAppliedSignature = signature;
      }
      delete node.dataset.rimAvatarPendingSignature;
      delete node.dataset.rimAvatarPendingSequence;
    };
    image.src = src;
    if (image.complete && Number(image.naturalWidth) > 0) commit();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.signFlushScheduled = false;
    for (const resolve of this.pendingSignRequests.values()) resolve(null);
    this.pendingSignRequests.clear();
    for (const resolve of this.activeResolvers) resolve(null);
    this.activeResolvers.clear();
    this.cache.clear();
  }
}
