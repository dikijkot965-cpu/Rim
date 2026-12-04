import { Err, Ok } from '../core/result.js';

const ALLOWED_MEDIA = Object.freeze({
  'image/jpeg': ['image', 'jpg'], 'image/png': ['image', 'png'],
  'image/webp': ['image', 'webp'], 'image/gif': ['image', 'gif'],
  'video/mp4': ['video', 'mp4'], 'video/webm': ['video', 'webm'],
  'video/quicktime': ['video', 'mov'],
  'audio/mpeg': ['audio', 'mp3'], 'audio/mp4': ['audio', 'm4a'],
  'audio/ogg': ['audio', 'ogg'], 'audio/wav': ['audio', 'wav'],
  'audio/webm': ['audio', 'webm'],
  'application/pdf': ['document', 'pdf'], 'text/plain': ['document', 'txt']
});

export class FeedPostCommandService {
  constructor({ client, getUser, documentRef = globalThis.document, windowRef = globalThis.window, notify = () => {}, logger = null, maxFiles = 5, maxFileBytes = 25 * 1024 * 1024 } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
    this.logger = logger;
    this.maxFiles = Math.max(1, Math.min(10, Number(maxFiles) || 5));
    this.maxFileBytes = Math.max(1024, Number(maxFileBytes) || 25 * 1024 * 1024);
    this.inFlight = false;
  }

  #context() {
    const user = this.getUser?.();
    if (!user?.id) return null;
    return { userId: String(user.id) };
  }

  #safeLog(level, event, details = {}) {
    try { this.logger?.[level]?.(event, details); }
    catch { /* diagnostics must never alter a publication result */ }
  }

  async #runUiEffect(event, operation, details = {}) {
    try {
      await operation();
      return true;
    } catch (error) {
      this.#safeLog('warn', `feed.${event}.failed`, {
        ...details,
        message: error?.message || String(error)
      });
      return false;
    }
  }

  #files(modal) {
    const pending = Array.isArray(modal?._pendingFiles) ? modal._pendingFiles : modal?._pendingFile ? [modal._pendingFile] : [];
    return pending.filter(Boolean);
  }

  async #uploadMedia(postId, userId, files, isCurrent) {
    const uploaded = [];
    const mediaItems = [];
    const storage = this.client.storage.from('feed-media');
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const mime = String(file?.type || '').toLowerCase();
        const spec = ALLOWED_MEDIA[mime];
        if (!spec) throw new Error('Формат файла «' + String(file?.name || 'без имени') + '» не поддерживается.');
        if (!file.size || file.size > this.maxFileBytes) throw new Error('Каждый файл должен быть размером от 1 байта до 25 МБ.');
        if (!isCurrent()) throw new Error('Аккаунт изменился во время загрузки. Публикация отменена.');
        const id = globalThis.crypto?.randomUUID?.() || (Date.now() + '-' + index + '-' + Math.random().toString(36).slice(2));
        const path = userId + '/' + postId + '/' + id + '.' + spec[1];
        const up = await storage.upload(path, file, { contentType: mime, cacheControl: '3600', upsert: false });
        if (up.error) throw up.error;
        uploaded.push(path);
        if (!isCurrent()) throw new Error('Аккаунт изменился после загрузки. Публикация отменена.');
        const prior = await this.client.from('rim_feed_post_media').select('id').eq('post_id', postId);
        if (prior.error) throw prior.error;
        const meta = await this.client.from('rim_feed_post_media').insert({
          post_id: postId, owner_id: userId, storage_path: path,
          media_type: spec[0], mime_type: mime, byte_size: file.size,
          alt_text: String(file.name || '').slice(0, 240), sort_order: (prior.data || []).length
        });
        if (meta.error) throw meta.error;
        const signed = await storage.createSignedUrl(path, 1800);
        if (signed.error || !signed.data?.signedUrl) throw signed.error || new Error('Не удалось подготовить ссылку на вложение.');
        mediaItems.push({ path, url: signed.data.signedUrl, mediaType: spec[0], mediaName: String(file.name || '').slice(0, 240) });
      }
      if (uploaded.length) {
        const existing = await this.client.from('feed_posts').select('media_paths').eq('id', postId).eq('author_id', userId).maybeSingle();
        if (existing.error || !existing.data) throw existing.error || new Error('Публикация больше недоступна.');
        const paths = [...new Set([...(existing.data.media_paths || []), ...uploaded])];
        const updated = await this.client.from('feed_posts').update({ media_paths: paths }).eq('id', postId).eq('author_id', userId);
        if (updated.error) throw updated.error;
      }
      return Ok(mediaItems);
    } catch (error) {
      if (uploaded.length) {
        // Compensate only for objects created by this upload attempt. A post may
        // already contain media from earlier successful uploads; deleting every
        // row for (post_id, owner_id) would orphan those existing attachments.
        try {
          const cleanup = await this.client.from('rim_feed_post_media')
            .delete()
            .eq('post_id', postId)
            .eq('owner_id', userId)
            .in('storage_path', uploaded);
          if (cleanup?.error) {
            this.#safeLog('warn', 'feed.publish.media_metadata_cleanup.failed', {
              postId, mediaCount: uploaded.length,
              message: cleanup.error.message || String(cleanup.error)
            });
          }
        } catch (cleanupError) {
          this.#safeLog('warn', 'feed.publish.media_metadata_cleanup.failed', {
            postId, mediaCount: uploaded.length,
            message: cleanupError?.message || String(cleanupError)
          });
        }
        try {
          const cleanup = await storage.remove(uploaded);
          if (cleanup?.error) {
            this.#safeLog('warn', 'feed.publish.media_storage_cleanup.failed', {
              postId, mediaCount: uploaded.length,
              message: cleanup.error.message || String(cleanup.error)
            });
          }
        } catch (cleanupError) {
          this.#safeLog('warn', 'feed.publish.media_storage_cleanup.failed', {
            postId, mediaCount: uploaded.length,
            message: cleanupError?.message || String(cleanupError)
          });
        }
      }
      return Err(error);
    }
  }

  #cachePublishedPost({ postId, userId, body, createdAt, topicIds, mediaItems = [] }) {
    try {
      const key = 'rim_feed_posts_v1';
      const current = this.getUser?.() || {};
      const profile = this.window?.currentProfile || {};
      const stored = JSON.parse(this.window?.localStorage?.getItem?.(key) || '[]');
      const posts = Array.isArray(stored) ? stored : [];
      const created = new Date(createdAt || Date.now()).getTime();
      const post = {
        id: String(postId),
        author: String(profile.display_name || current.display_name || current.user_metadata?.display_name || current.username || current.email || 'Вы'),
        authorId: String(userId),
        authorAvatarUrl: profile.avatar_url || current.avatar_url || null,
        title: '',
        text: String(body || ''),
        createdAt: Number.isFinite(created) ? created : Date.now(),
        views: 0,
        likesCount: 0,
        likedByMe: false,
        commentsCount: 0,
        savedByMe: false,
        fromChannel: false,
        visibility: 'public',
        topicIds: Array.isArray(topicIds) ? topicIds.slice(0, 8) : [],
        mediaItems: Array.isArray(mediaItems) ? mediaItems : [],
        mediaUrl: mediaItems[0]?.url || null,
        mediaType: mediaItems[0]?.mediaType || null,
        mediaName: mediaItems[0]?.mediaName || null,
        _remote: false
      };
      const next = [post, ...posts.filter(item => String(item?.id) !== String(postId))].slice(0, 100);
      this.window?.localStorage?.setItem?.(key, JSON.stringify(next));
    } catch (error) {
      this.#safeLog('warn', 'feed.publish.optimistic_cache.failed', {
        postId, message: error?.message || String(error)
      });
    }
  }

  #closeComposer(userId) {
    const modal = this.document?.getElementById?.('rimFeedComposeModal');
    if (modal) {
      modal.classList?.add?.('hidden');
      modal.setAttribute?.('aria-hidden', 'true');
      modal._pendingMedia = null;
      modal._pendingFile = null;
      modal._pendingFiles = [];
    }
    for (const id of ['rimFeedComposeText', 'rimFeedImageInput', 'rimFeedFileInput']) {
      const node = this.document?.getElementById?.(id);
      if (node) node.value = '';
    }
    this.document?.getElementById?.('rimFeedComposePreview')?.classList?.add?.('hidden');
    try { this.window?.localStorage?.removeItem?.('rim_feed_draft_v2:' + userId); } catch { /* storage can be disabled */ }
  }

  async publishFromComposer() {
    if (this.inFlight) return Err(new Error('Публикация уже отправляется.'));
    const context = this.#context();
    if (!context) {
      const error = new Error('Для публикации войдите в аккаунт РИМ.');
      this.notify(error.message);
      return Err(error);
    }
    const { userId } = context;
    const textInput = this.document?.getElementById?.('rimFeedComposeText');
    const modal = this.document?.getElementById?.('rimFeedComposeModal');
    const body = String(textInput?.value || '').trim();
    const files = this.#files(modal);
    if (!body && !files.length) {
      const error = new Error('Напишите текст или добавьте файл.');
      this.notify(error.message);
      return Err(error);
    }
    if (body.length > 8000) {
      const error = new Error('Текст публикации не должен превышать 8000 символов.');
      this.notify(error.message);
      return Err(error);
    }
    if (files.length > this.maxFiles) {
      const error = new Error('К одной публикации можно прикрепить не более ' + this.maxFiles + ' файлов.');
      this.notify(error.message);
      return Err(error);
    }
    const topicIds = [...new Set(Array.from(this.document?.querySelectorAll?.('[data-feed-compose-topic]:checked') || [])
      .map(node => String(node.value || '')).filter(Boolean))].slice(0, 8);
    const isCurrent = () => String(this.getUser?.()?.id || '') === userId;
    const button = this.document?.getElementById?.('rimFeedPublishBtn');
    this.inFlight = true;
    if (button) { button.disabled = true; button.setAttribute?.('aria-busy', 'true'); button.textContent = 'Публикуем…'; }
    let postId = null;
    let publicationCommitted = false;
    try {
      const { data, error } = await this.client.from('feed_posts').insert({
        author_id: userId, body, topic_ids: topicIds, visibility: 'public',
        comments_enabled: true, published_at: new Date().toISOString()
      }).select('id,created_at').maybeSingle();
      if (error) throw error;
      if (!data?.id) throw new Error('Сервер не вернул идентификатор публикации.');
      postId = String(data.id);
      if (!isCurrent()) throw new Error('Аккаунт изменился после создания записи. Публикация остановлена.');
      let mediaItems = [];
      if (files.length) {
        const uploaded = await this.#uploadMedia(postId, userId, files, isCurrent);
        if (!uploaded.ok) throw uploaded.error;
        mediaItems = uploaded.value;
      }
      if (!isCurrent()) throw new Error('Аккаунт изменился до завершения публикации.');

      // The database row and all requested media are now committed. UI/cache
      // failures must not roll back a valid publication or invite duplicate retries.
      publicationCommitted = true;
      await this.#runUiEffect('cache', () => this.#cachePublishedPost({
        postId, userId, body, createdAt: data.created_at,
        topicIds, mediaItems
      }), { postId });
      await this.#runUiEffect('composer.close', () => this.#closeComposer(userId), { postId });
      await this.#runUiEffect('notify', () => this.notify('Публикация сохранена в Ленте.'), { postId });
      await this.#runUiEffect('refresh', () => this.window?.renderFeedList?.(), { postId });
      this.#safeLog('info', 'feed.post.published', { postId, mediaCount: mediaItems.length });
      return Ok({ id: postId, mediaCount: mediaItems.length });
    } catch (error) {
      if (postId && !publicationCommitted && isCurrent()) {
        try {
          const cleanup = await this.client.from('feed_posts')
            .delete()
            .eq('id', postId)
            .eq('author_id', userId);
          if (cleanup?.error) {
            this.#safeLog('warn', 'feed.publish.post_cleanup.failed', {
              postId, message: cleanup.error.message || String(cleanup.error)
            });
          }
        } catch (cleanupError) {
          this.#safeLog('warn', 'feed.publish.post_cleanup.failed', {
            postId, message: cleanupError?.message || String(cleanupError)
          });
        }
      }
      this.#safeLog('error', 'feed.publish.failed', { postId, message: error?.message || String(error), code: error?.code || null });
      await this.#runUiEffect('failure.notify', () => this.notify('Не удалось опубликовать запись: ' + (error?.message || String(error))), { postId });
      return Err(error);
    } finally {
      this.inFlight = false;
      try {
        if (button?.isConnected) {
          button.disabled = false;
          button.removeAttribute?.('aria-busy');
          button.textContent = 'Опубликовать';
        }
      } catch (error) {
        this.#safeLog('warn', 'feed.publish.button_cleanup.failed', { message: error?.message || String(error) });
      }
    }
  }
}
