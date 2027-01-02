import { escapeHtml } from "./channel-feed-render-utils.js";
import { sanitizeChannelMediaUrl } from "./channel-feed-input-policy.js";
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function renderChannelPostMedia(post) {
  const postRecord = isRecord(post) ? post : null;
  const rawItems = postRecord?.media_items;
  const sourceItems = Array.isArray(rawItems) ? rawItems : [];
  const items = sourceItems.length ? sourceItems : postRecord?.image_url ? [{ kind: "photo", mime_type: "image/jpeg", media_url: postRecord.image_url, file_name: "photo.jpg" }] : [];
  if (!items.length) return "";
  const rendered = items.map((item) => {
    const media = isRecord(item) ? item : null;
    const url = sanitizeChannelMediaUrl(media?.media_url);
    const kind = String(media?.kind || "document");
    const mime = String(media?.mime_type || "").toLowerCase();
    const name = escapeHtml(media?.file_name || "telegram-media");
    const emoji = escapeHtml(media?.emoji || "");
    if (!url) return '<div class="rim-cf-media-unavailable">\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E</div>';
    const safeUrl = escapeHtml(url);
    const video = mime.startsWith("video/") || ["video", "animation", "video_note"].includes(kind);
    const audio = mime.startsWith("audio/") || ["audio", "voice"].includes(kind);
    const image = mime.startsWith("image/") || kind === "photo" || kind === "sticker" && mime !== "application/octet-stream";
    if (video) {
      const animated = kind === "animation" || kind === "sticker" && Boolean(media?.is_animated);
      const round = kind === "video_note";
      return '<div class="rim-cf-media-item ' + (round ? "is-video-note" : "") + '"><video class="rim-cf-post-video media-video ' + (round ? "is-round" : "") + '" src="' + safeUrl + '" controls playsinline preload="metadata"' + (animated ? " autoplay muted loop" : "") + '></video><button type="button" class="rim-cf-video-expand" data-rim-cf-action="open-media" data-media-url="' + safeUrl + '" data-media-alt="' + name + '" data-media-type="video" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0432\u0438\u0434\u0435\u043E">\u26F6</button>' + (kind === "sticker" ? '<small class="rim-cf-sticker-label">' + (emoji || "\u0421\u0442\u0438\u043A\u0435\u0440") + "</small>" : "") + "</div>";
    }
    if (audio) {
      return '<div class="rim-cf-media-item rim-cf-audio-item"><audio class="audio" controls preload="metadata" src="' + safeUrl + '"></audio><small>' + name + "</small></div>";
    }
    if (image) {
      return '<div class="rim-cf-media-item ' + (kind === "sticker" ? "is-sticker" : "") + '"><button type="button" class="rim-cf-image-open" data-rim-cf-action="open-media" data-media-url="' + safeUrl + '" data-media-alt="' + (emoji || name) + '" aria-label="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435"><img class="rim-cf-post-image media-photo" src="' + safeUrl + '" alt="' + (emoji || name) + '" loading="lazy"></button>' + (kind === "sticker" && emoji ? '<small class="rim-cf-sticker-label">' + emoji + "</small>" : "") + "</div>";
    }
    const label = kind === "sticker" ? emoji || "\u0410\u043D\u0438\u043C\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u0441\u0442\u0438\u043A\u0435\u0440 (.tgs)" : name;
    const fileSize = Number(media?.file_size);
    const sizeLabel = Number.isFinite(fileSize) && fileSize > 0 ? " \xB7 " + Math.ceil(fileSize / 1024) + " \u041A\u0411" : "";
    return '<a class="rim-cf-media-download document" href="' + safeUrl + '" download="' + name + '" target="_blank" rel="noopener noreferrer"><span class="rim-cf-media-download-icon">' + (kind === "sticker" ? "\u{1F3AD}" : "\u{1F4CE}") + "</span><span><b>" + label + "</b><small>" + name + sizeLabel + '</small></span><span aria-hidden="true">\u2193</span></a>';
  }).join("");
  return '<div class="rim-cf-post-media media-container" data-media-count="' + items.length + '">' + rendered + "</div>";
}
export {
  renderChannelPostMedia
};
