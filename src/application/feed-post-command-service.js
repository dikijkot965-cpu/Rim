import { Err, Ok } from "../core/result.js";
const ALLOWED_MEDIA = Object.freeze({
  "image/jpeg": ["image", "jpg"],
  "image/png": ["image", "png"],
  "image/webp": ["image", "webp"],
  "image/gif": ["image", "gif"],
  "video/mp4": ["video", "mp4"],
  "video/webm": ["video", "webm"],
  "video/quicktime": ["video", "mov"],
  "audio/mpeg": ["audio", "mp3"],
  "audio/mp4": ["audio", "m4a"],
  "audio/ogg": ["audio", "ogg"],
  "audio/wav": ["audio", "wav"],
  "audio/webm": ["audio", "webm"],
  "application/pdf": ["document", "pdf"],
  "text/plain": ["document", "txt"]
});
function toError(value) {
  return value instanceof Error ? value : new Error(String(value ?? "Unknown error"));
}
class FeedPostCommandService {
  client;
  getUser;
  document;
  window;
  notify;
  logger;
  maxFiles;
  maxFileBytes;
  inFlight = false;
  constructor({ client, getUser, documentRef = globalThis.document, windowRef = globalThis.window, notify = () => {
  }, logger = null, maxFiles = 5, maxFileBytes = 25 * 1024 * 1024 } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
    this.logger = logger;
    this.maxFiles = Math.max(1, Math.min(10, Number(maxFiles) || 5));
    const configuredMaxFileBytes = Number(maxFileBytes);
    this.maxFileBytes = Math.max(1024, Number.isFinite(configuredMaxFileBytes) && configuredMaxFileBytes > 0 ? configuredMaxFileBytes : 25 * 1024 * 1024);
  }
  #context() {
    const user = this.getUser?.();
    if (!user?.id) return null;
    return { userId: String(user.id) };
  }
  #safeLog(level, event, details = {}) {
    try {
      this.logger?.[level]?.(event, details);
    } catch {
    }
  }
  async #runUiEffect(event, operation, details = {}) {
    try {
      await operation();
      return true;
    } catch (error) {
      this.#safeLog("warn", `feed.${event}.failed`, { ...details, message: toError(error).message });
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
    const storage = this.client.storage.from("feed-media");
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const mime = String(file?.type || "").toLowerCase();
        const spec = ALLOWED_MEDIA[mime];
        if (!spec) throw new Error("\u0424\u043E\u0440\u043C\u0430\u0442 \u0444\u0430\u0439\u043B\u0430 \xAB" + String(file?.name || "\u0431\u0435\u0437 \u0438\u043C\u0435\u043D\u0438") + "\xBB \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F.");
        if (!Number.isFinite(file.size) || file.size < 1 || file.size > this.maxFileBytes) {
          throw new Error(`\u041A\u0430\u0436\u0434\u044B\u0439 \u0444\u0430\u0439\u043B \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0440\u0430\u0437\u043C\u0435\u0440\u043E\u043C \u043E\u0442 1 \u0431\u0430\u0439\u0442\u0430 \u0434\u043E ${this.maxFileBytes} \u0431\u0430\u0439\u0442.`);
        }
        if (!isCurrent()) throw new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438. \u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430.");
        const id = globalThis.crypto?.randomUUID?.() || Date.now() + "-" + index + "-" + Math.random().toString(36).slice(2);
        const path = userId + "/" + postId + "/" + id + "." + spec[1];
        const up = await storage.upload(path, file, { contentType: mime, cacheControl: "3600", upsert: false });
        if (up.error) throw up.error;
        uploaded.push(path);
        if (!isCurrent()) throw new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u043F\u043E\u0441\u043B\u0435 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438. \u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430.");
        const prior = await this.client.from("rim_feed_post_media").select("id").eq("post_id", postId);
        if (prior.error) throw prior.error;
        const meta = await this.client.from("rim_feed_post_media").insert({
          post_id: postId,
          owner_id: userId,
          storage_path: path,
          media_type: spec[0],
          mime_type: mime,
          byte_size: file.size,
          alt_text: String(file.name || "").slice(0, 240),
          sort_order: (prior.data || []).length
        });
        if (meta.error) throw meta.error;
        const signed = await storage.createSignedUrl(path, 1800);
        if (signed.error || !signed.data?.signedUrl) throw signed.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443 \u043D\u0430 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435.");
        mediaItems.push({ path, url: signed.data.signedUrl, mediaType: spec[0], mediaName: String(file.name || "").slice(0, 240) });
      }
      if (uploaded.length) {
        const existing = await this.client.from("feed_posts").select("media_paths").eq("id", postId).eq("author_id", userId).maybeSingle();
        if (existing.error || !existing.data) throw existing.error || new Error("\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430.");
        const paths = [.../* @__PURE__ */ new Set([...Array.isArray(existing.data.media_paths) ? existing.data.media_paths : [], ...uploaded])];
        const updated = await this.client.from("feed_posts").update({ media_paths: paths }).eq("id", postId).eq("author_id", userId);
        if (updated.error) throw updated.error;
      }
      return Ok(mediaItems);
    } catch (error) {
      if (uploaded.length) {
        try {
          const cleanup = await this.client.from("rim_feed_post_media").delete().eq("post_id", postId).eq("owner_id", userId).in("storage_path", uploaded);
          if (cleanup?.error) this.#safeLog("warn", "feed.publish.media_metadata_cleanup.failed", { postId, mediaCount: uploaded.length, message: cleanup.error.message || String(cleanup.error) });
        } catch (cleanupError) {
          this.#safeLog("warn", "feed.publish.media_metadata_cleanup.failed", { postId, mediaCount: uploaded.length, message: toError(cleanupError).message });
        }
        try {
          const cleanup = await storage.remove(uploaded);
          if (cleanup?.error) this.#safeLog("warn", "feed.publish.media_storage_cleanup.failed", { postId, mediaCount: uploaded.length, message: cleanup.error.message || String(cleanup.error) });
        } catch (cleanupError) {
          this.#safeLog("warn", "feed.publish.media_storage_cleanup.failed", { postId, mediaCount: uploaded.length, message: toError(cleanupError).message });
        }
      }
      return Err(toError(error));
    }
  }
  #cachePublishedPost({ postId, userId, body, createdAt, topicIds, mediaItems = [] }) {
    try {
      const key = "rim_feed_posts_v1";
      const current = this.getUser?.() || {};
      const profile = this.window?.currentProfile || {};
      const stored = JSON.parse(this.window?.localStorage?.getItem?.(key) || "[]");
      const posts = Array.isArray(stored) ? stored : [];
      const created = new Date(createdAt || Date.now()).getTime();
      const post = {
        id: String(postId),
        author: String(profile.display_name || current.display_name || current.user_metadata?.display_name || current.username || current.email || "\u0412\u044B"),
        authorId: String(userId),
        authorAvatarUrl: profile.avatar_url || current.avatar_url || null,
        title: "",
        text: String(body || ""),
        createdAt: Number.isFinite(created) ? created : Date.now(),
        views: 0,
        likesCount: 0,
        likedByMe: false,
        commentsCount: 0,
        savedByMe: false,
        fromChannel: false,
        visibility: "public",
        topicIds: Array.isArray(topicIds) ? topicIds.slice(0, 8) : [],
        mediaItems: Array.isArray(mediaItems) ? mediaItems : [],
        mediaUrl: mediaItems[0]?.url || null,
        mediaType: mediaItems[0]?.mediaType || null,
        mediaName: mediaItems[0]?.mediaName || null,
        _remote: false
      };
      const next = [post, ...posts.filter((item) => String(item?.id) !== String(postId))].slice(0, 100);
      this.window?.localStorage?.setItem?.(key, JSON.stringify(next));
    } catch (error) {
      this.#safeLog("warn", "feed.publish.optimistic_cache.failed", { postId, message: toError(error).message });
    }
  }
  #closeComposer(userId) {
    const modal = this.document?.getElementById?.("rimFeedComposeModal");
    if (modal) {
      modal.classList?.add?.("hidden");
      modal.setAttribute?.("aria-hidden", "true");
      modal._pendingMedia = null;
      modal._pendingFile = null;
      modal._pendingFiles = [];
    }
    for (const id of ["rimFeedComposeText", "rimFeedImageInput", "rimFeedFileInput"]) {
      const node = this.document?.getElementById?.(id);
      if (node) node.value = "";
    }
    this.document?.getElementById?.("rimFeedComposePreview")?.classList?.add?.("hidden");
    try {
      this.window?.localStorage?.removeItem?.("rim_feed_draft_v2:" + userId);
    } catch {
    }
  }
  async publishFromComposer() {
    if (this.inFlight) return Err(new Error("\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F."));
    const context = this.#context();
    if (!context) {
      const error = new Error("\u0414\u043B\u044F \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0420\u0418\u041C.");
      this.notify(error.message);
      return Err(error);
    }
    if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const { userId } = context;
    const textInput = this.document?.getElementById?.("rimFeedComposeText");
    const modal = this.document?.getElementById?.("rimFeedComposeModal");
    const body = String(textInput?.value || "").trim();
    const files = this.#files(modal);
    if (!body && !files.length) {
      const error = new Error("\u041D\u0430\u043F\u0438\u0448\u0438\u0442\u0435 \u0442\u0435\u043A\u0441\u0442 \u0438\u043B\u0438 \u0434\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u0444\u0430\u0439\u043B.");
      this.notify(error.message);
      return Err(error);
    }
    if (body.length > 8e3) {
      const error = new Error("\u0422\u0435\u043A\u0441\u0442 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 \u043D\u0435 \u0434\u043E\u043B\u0436\u0435\u043D \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 8000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.");
      this.notify(error.message);
      return Err(error);
    }
    if (files.length > this.maxFiles) {
      const error = new Error("\u041A \u043E\u0434\u043D\u043E\u0439 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 \u043C\u043E\u0436\u043D\u043E \u043F\u0440\u0438\u043A\u0440\u0435\u043F\u0438\u0442\u044C \u043D\u0435 \u0431\u043E\u043B\u0435\u0435 " + this.maxFiles + " \u0444\u0430\u0439\u043B\u043E\u0432.");
      this.notify(error.message);
      return Err(error);
    }
    const topicIds = [...new Set(Array.from(this.document?.querySelectorAll?.("[data-feed-compose-topic]:checked") || []).map((node) => String(node.value || "")).filter(Boolean))].slice(0, 8);
    const isCurrent = () => String(this.getUser?.()?.id || "") === userId;
    const button = this.document?.getElementById?.("rimFeedPublishBtn");
    this.inFlight = true;
    if (button) {
      button.disabled = true;
      button.setAttribute?.("aria-busy", "true");
      button.textContent = "\u041F\u0443\u0431\u043B\u0438\u043A\u0443\u0435\u043C\u2026";
    }
    let postId = null;
    let publicationCommitted = false;
    try {
      const { data, error } = await this.client.from("feed_posts").insert({
        author_id: userId,
        body,
        topic_ids: topicIds,
        visibility: "public",
        comments_enabled: true,
        published_at: (/* @__PURE__ */ new Date()).toISOString()
      }).select("id,created_at").maybeSingle();
      if (error) throw error;
      if (!data?.id) throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438.");
      postId = String(data.id);
      if (!isCurrent()) throw new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u043F\u043E\u0441\u043B\u0435 \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F \u0437\u0430\u043F\u0438\u0441\u0438. \u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
      let mediaItems = [];
      if (files.length) {
        const uploaded = await this.#uploadMedia(postId, userId, files, isCurrent);
        if (!uploaded.ok) throw uploaded.error;
        mediaItems = uploaded.value;
      }
      if (!isCurrent()) throw new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0434\u043E \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0438\u044F \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438.");
      publicationCommitted = true;
      await this.#runUiEffect("cache", () => this.#cachePublishedPost({ postId, userId, body, createdAt: data.created_at, topicIds, mediaItems }), { postId });
      await this.#runUiEffect("composer.close", () => this.#closeComposer(userId), { postId });
      await this.#runUiEffect("notify", () => this.notify("\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0430 \u0432 \u041B\u0435\u043D\u0442\u0435."), { postId });
      await this.#runUiEffect("refresh", () => this.window?.renderFeedList?.(), { postId });
      this.#safeLog("info", "feed.post.published", { postId, mediaCount: mediaItems.length });
      return Ok({ id: postId, mediaCount: mediaItems.length });
    } catch (error) {
      if (postId && !publicationCommitted && isCurrent()) {
        try {
          const cleanup = await this.client.from("feed_posts").delete().eq("id", postId).eq("author_id", userId);
          if (cleanup?.error) this.#safeLog("warn", "feed.publish.post_cleanup.failed", { postId, message: cleanup.error.message || String(cleanup.error) });
        } catch (cleanupError) {
          this.#safeLog("warn", "feed.publish.post_cleanup.failed", { postId, message: toError(cleanupError).message });
        }
      }
      this.#safeLog("error", "feed.publish.failed", { postId, message: toError(error).message, code: error?.code || null });
      await this.#runUiEffect("failure.notify", () => this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0443\u0431\u043B\u0438\u043A\u043E\u0432\u0430\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C: " + toError(error).message), { postId });
      return Err(toError(error));
    } finally {
      this.inFlight = false;
      try {
        if (button?.isConnected) {
          button.disabled = false;
          button.removeAttribute?.("aria-busy");
          button.textContent = "\u041E\u043F\u0443\u0431\u043B\u0438\u043A\u043E\u0432\u0430\u0442\u044C";
        }
      } catch (error) {
        this.#safeLog("warn", "feed.publish.button_cleanup.failed", { message: toError(error).message });
      }
    }
  }
}
export {
  FeedPostCommandService
};
