/**
 * Pure Telegram-style channel publication card renderer.
 *
 * Feed lifecycle, authorization and mutations stay in ChannelFeedController /
 * Supabase repositories. This module owns only deterministic escaped markup.
 */
import { escapeHtml } from './channel-feed-render-utils.ts';
import { formatPostDay, formatPostTime } from './channel-feed-formatters.ts';
import { renderChannelPostMedia } from './channel-media-renderer.ts';

export interface ChannelPublicationListOptions {
  readonly posts?: readonly unknown[] | null;
  readonly channel?: unknown;
  readonly profileById?: unknown;
  readonly reactions?: readonly unknown[] | null;
  readonly userId?: unknown;
  readonly manager?: boolean;
  readonly joined?: boolean;
}
type PublicationRecord = Record<string, unknown>;
const DEFAULT_REACTIONS: readonly string[] = Object.freeze(['👍', '❤️', '🔥', '👏', '🎉']);

function isRecord(value: unknown): value is PublicationRecord {
  return typeof value === 'object' && value !== null;
}

function safeDate(value: unknown): Date | null {
  try {
    const date = new Date(value as string | number);
    return Number.isFinite(date.getTime()) ? date : null;
  } catch {
    return null;
  }
}

export function renderChannelPublicationList(options: ChannelPublicationListOptions | null = {}): string {
  const input: PublicationRecord = isRecord(options) ? options : {};
  const posts = Array.isArray(input.posts) ? input.posts.filter(isRecord) : [];
  const channel = isRecord(input.channel) ? input.channel : null;
  const profileById = isRecord(input.profileById) ? input.profileById : {};
  const reactions = Array.isArray(input.reactions) ? input.reactions.filter(isRecord) : [];
  const userId = input.userId ?? '';
  const manager = Boolean(input.manager);
  const joined = Boolean(input.joined);

  const reactionsByPost = new Map<string, PublicationRecord[]>();
  for (const row of reactions) {
    const key = String(row.post_id || '');
    if (!reactionsByPost.has(key)) reactionsByPost.set(key, []);
    reactionsByPost.get(key)?.push(row);
  }

  let previousPostDay = '';
  const cards = posts.map(post => {
    const date = safeDate(post.created_at);
    const dayKey = date
      ? [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
      : 'unknown';
    const dayHeader = dayKey !== previousPostDay
      ? '<div class="rim-cf-date-separator"><span>' + escapeHtml(formatPostDay(post.created_at)) + '</span></div>'
      : '';
    previousPostDay = dayKey;

    const rx = reactionsByPost.get(String(post.id)) || [];
    const author = isRecord(profileById[String(post.author_id)]) ? profileById[String(post.author_id)] as PublicationRecord : {};
    const channelTitle = escapeHtml(channel?.title || 'Канал');
    const authorLabel = escapeHtml(author.display_name || author.username || channel?.title || 'Канал');
    const e2ePost = channel?.e2e_mode === 'required' || channel?.e2e_mode === 'pending' || post._rimE2E === true;
    const postId = escapeHtml(post.id);
    const visibleReactionEmoji = [...new Set([...rx.map(row => String(row.emoji || '')), ...DEFAULT_REACTIONS].filter(value => value.length > 0))].slice(0, 8);

    const reactionButtons = e2ePost ? '' : visibleReactionEmoji.map(emoji => {
      const count = rx.filter(row => row.emoji === emoji).length;
      const mine = rx.some(row => row.emoji === emoji && String(row.user_id) === String(userId));
      const safeEmoji = escapeHtml(emoji);
      return '<button class="rim-cf-reaction ' + (mine ? 'active' : '') + '" type="button" data-rim-cf-action="react" data-post-id="' + postId + '" data-emoji="' + safeEmoji + '">' + safeEmoji + '<span>' + (count || '') + '</span></button>';
    }).join('') + `<button class="rim-cf-reaction-more" type="button" data-rim-cf-action="toggle-reactions" aria-expanded="false" aria-label="Все реакции">🙌</button><div class="rim-cf-reaction-picker" hidden><input type="search" class="rim-cf-emoji-search" data-rim-emoji-search data-rim-cf-action="filter-reactions" placeholder="Найти эмодзи или название…" aria-label="Найти эмодзи по названию"><div class="rim-cf-emoji-custom"><input type="text" maxlength="16" inputmode="text" data-rim-cf-custom-emoji placeholder="Введите эмодзи с клавиатуры" aria-label="Своя реакция"><button type="button" data-rim-cf-action="react-custom" data-post-id="${postId}">Добавить</button></div><nav class="rim-cf-emoji-categories" aria-label="Категории эмодзи"><button type="button" class="active" data-rim-cf-action="emoji-category" data-category="all" aria-pressed="true">Все</button><button type="button" data-rim-cf-action="emoji-category" data-category="faces" aria-pressed="false">Лица</button><button type="button" data-rim-cf-action="emoji-category" data-category="hearts" aria-pressed="false">Сердца</button><button type="button" data-rim-cf-action="emoji-category" data-category="animals" aria-pressed="false">Животные</button><button type="button" data-rim-cf-action="emoji-category" data-category="nature" aria-pressed="false">Природа</button><button type="button" data-rim-cf-action="emoji-category" data-category="food" aria-pressed="false">Еда</button><button type="button" data-rim-cf-action="emoji-category" data-category="activity" aria-pressed="false">Спорт</button><button type="button" data-rim-cf-action="emoji-category" data-category="travel" aria-pressed="false">Транспорт</button><button type="button" data-rim-cf-action="emoji-category" data-category="symbols" aria-pressed="false">Знаки</button></nav><div class="rim-cf-emoji-grid"></div><small class="rim-cf-emoji-results" aria-live="polite"></small></div>`;

    const commentForm = e2ePost
      ? '<div class="rim-update-muted">Комментарии для E2E-публикаций недоступны.</div>'
      : joined || channel?.is_public
        ? `<form class="rim-cf-comment-form" data-post-id="${postId}"><div class="rim-cf-comment-reply-preview" data-rim-cf-reply-preview hidden><span></span><button type="button" data-rim-cf-action="cancel-comment-reply" aria-label="Отменить ответ">×</button></div><input type="hidden" data-rim-cf-reply-target><input id="rimChannelComment-${postId}" class="field" maxlength="2000" placeholder="Написать комментарий…"><button class="primary-btn" type="submit">Отправить</button></form>`
        : '<div class="rim-update-muted">Подпишитесь на канал, чтобы комментировать.</div>';

    const postMenu = e2ePost ? '' : `<div class="rim-cf-post-context" hidden><button type="button" data-rim-cf-action="copy-post" data-post-id="${postId}">Копировать текст</button><button type="button" data-rim-cf-action="share-post" data-post-id="${postId}">Копировать ссылку</button><button type="button" data-rim-cf-action="forward-post" data-post-id="${postId}">Переслать в чат</button>${manager ? `<button type="button" data-rim-cf-action="pin" data-post-id="${postId}">${post.is_pinned ? 'Открепить' : 'Закрепить'}</button><button type="button" data-rim-cf-action="edit-post" data-post-id="${postId}">Изменить</button><button type="button" class="is-danger" data-rim-cf-action="delete-post" data-post-id="${postId}">Удалить</button>` : ''}</div>`;

    const editedAt = safeDate(post.edited_at);
    const createdAt = safeDate(post.created_at);
    const edited = Boolean(editedAt && createdAt && editedAt.getTime() > createdAt.getTime());
    return `${dayHeader}<article class="rim-cf-post ${post.is_pinned ? 'is-pinned' : ''}" data-rim-post-id="${postId}" aria-label="Публикация канала ${channelTitle}, автор ${authorLabel}">
      ${post.is_pinned ? '<div class="rim-cf-pinned-label">📌 Закреплённая публикация</div>' : ''}
      <div class="rim-cf-post-topline">
        <span class="rim-cf-post-channel-label">${channelTitle}</span>
        ${e2ePost ? '' : '<button class="rim-cf-post-menu" type="button" data-rim-cf-action="post-menu" data-post-id="' + postId + '" aria-label="Действия с публикацией">⋮</button>'}
      </div>
      ${postMenu}
      ${renderChannelPostMedia(post)}
      <div class="rim-cf-post-body">${escapeHtml(post.body || '')}</div>
      <div class="rim-cf-post-meta"><time datetime="${escapeHtml(post.created_at || '')}">${formatPostTime(post.created_at)}</time>${edited ? '<span class="rim-cf-post-edited">изменено</span>' : ''}</div>
      <div class="rim-cf-post-footer"><div class="rim-cf-reactions">${reactionButtons}</div>${manager && !e2ePost ? `<span class="rim-cf-post-admin-actions"><button class="rim-cf-pin-action" type="button" data-rim-cf-action="pin" data-post-id="${postId}">${post.is_pinned ? 'Открепить' : '📌'}</button><button class="rim-cf-pin-action" type="button" data-rim-cf-action="edit-post" data-post-id="${postId}">Изменить</button><button class="rim-cf-pin-action" type="button" data-rim-cf-action="delete-post" data-post-id="${postId}">Удалить</button></span>` : ''}</div>
      ${e2ePost ? '' : '<button type="button" class="rim-cf-comment-toggle" aria-expanded="false" data-rim-cf-action="comments" data-post-id="' + postId + '">Комментарии</button>'}
      <div class="rim-cf-comments"><div class="rim-update-muted">Откройте комментарии, чтобы загрузить их.</div>${commentForm}</div>
    </article>`;
  }).join('');

  return cards || '<div class="rim-cf-empty"><b>Публикаций пока нет</b><span>Здесь появятся новые записи канала.</span></div>';
}
