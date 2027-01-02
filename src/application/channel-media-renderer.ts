/**
 * Safe channel-post media markup.
 *
 * The renderer is intentionally pure: URLs are allow-listed, text/attributes
 * are escaped, and unavailable signed media never suppresses the post body.
 */
import { escapeHtml } from './channel-feed-render-utils.ts';
import { sanitizeChannelMediaUrl } from './channel-feed-input-policy.ts';

export interface ChannelMediaPost {
  readonly media_items?: readonly unknown[] | null;
  readonly image_url?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function renderChannelPostMedia(post: ChannelMediaPost | null | undefined): string {
  const postRecord = isRecord(post) ? post : null;
  const rawItems = postRecord?.media_items;
  const sourceItems: unknown[] = Array.isArray(rawItems) ? rawItems : [];
  const items: readonly unknown[] = sourceItems.length
    ? sourceItems
    : postRecord?.image_url ? [{ kind: 'photo', mime_type: 'image/jpeg', media_url: postRecord.image_url, file_name: 'photo.jpg' }] : [];
  if (!items.length) return '';
  const rendered = items.map(item => {
    const media = isRecord(item) ? item : null;
    const url = sanitizeChannelMediaUrl(media?.media_url);
    const kind = String(media?.kind || 'document');
    const mime = String(media?.mime_type || '').toLowerCase();
    const name = escapeHtml(media?.file_name || 'telegram-media');
    const emoji = escapeHtml(media?.emoji || '');
    if (!url) return '<div class="rim-cf-media-unavailable">Вложение временно недоступно</div>';
    const safeUrl = escapeHtml(url);
    const video = mime.startsWith('video/') || ['video', 'animation', 'video_note'].includes(kind);
    const audio = mime.startsWith('audio/') || ['audio', 'voice'].includes(kind);
    const image = mime.startsWith('image/') || kind === 'photo' || (kind === 'sticker' && mime !== 'application/octet-stream');
    if (video) {
      const animated = kind === 'animation' || (kind === 'sticker' && Boolean(media?.is_animated));
      const round = kind === 'video_note';
      return '<div class="rim-cf-media-item ' + (round ? 'is-video-note' : '') + '">' +
        '<video class="rim-cf-post-video media-video ' + (round ? 'is-round' : '') + '" src="' + safeUrl + '" controls playsinline preload="metadata"' +
        (animated ? ' autoplay muted loop' : '') + '></video>' +
        '<button type="button" class="rim-cf-video-expand" data-rim-cf-action="open-media" data-media-url="' + safeUrl + '" data-media-alt="' + name + '" data-media-type="video" aria-label="Открыть видео">⛶</button>' +
        (kind === 'sticker' ? '<small class="rim-cf-sticker-label">' + (emoji || 'Стикер') + '</small>' : '') + '</div>';
    }
    if (audio) {
      return '<div class="rim-cf-media-item rim-cf-audio-item"><audio class="audio" controls preload="metadata" src="' + safeUrl + '"></audio><small>' + name + '</small></div>';
    }
    if (image) {
      return '<div class="rim-cf-media-item ' + (kind === 'sticker' ? 'is-sticker' : '') + '">' +
        '<button type="button" class="rim-cf-image-open" data-rim-cf-action="open-media" data-media-url="' + safeUrl + '" data-media-alt="' + (emoji || name) + '" aria-label="Открыть изображение">' +
        '<img class="rim-cf-post-image media-photo" src="' + safeUrl + '" alt="' + (emoji || name) + '" loading="lazy"></button>' +
        (kind === 'sticker' && emoji ? '<small class="rim-cf-sticker-label">' + emoji + '</small>' : '') + '</div>';
    }
    const label = kind === 'sticker' ? (emoji || 'Анимированный стикер (.tgs)') : name;
    const fileSize = Number(media?.file_size);
    const sizeLabel = Number.isFinite(fileSize) && fileSize > 0 ? ' · ' + Math.ceil(fileSize / 1024) + ' КБ' : '';
    return '<a class="rim-cf-media-download document" href="' + safeUrl + '" download="' + name + '" target="_blank" rel="noopener noreferrer">' +
      '<span class="rim-cf-media-download-icon">' + (kind === 'sticker' ? '🎭' : '📎') + '</span>' +
      '<span><b>' + label + '</b><small>' + name + sizeLabel + '</small></span>' +
      '<span aria-hidden="true">↓</span></a>';
  }).join('');
  return '<div class="rim-cf-post-media media-container" data-media-count="' + items.length + '">' + rendered + '</div>';
}
