import { escapeHtml } from "./channel-feed-render-utils.js";
import { formatPostDay, formatPostTime } from "./channel-feed-formatters.js";
import { renderChannelPostMedia } from "./channel-media-renderer.js";
const DEFAULT_REACTIONS = Object.freeze(["\u{1F44D}", "\u2764\uFE0F", "\u{1F525}", "\u{1F44F}", "\u{1F389}"]);
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function safeDate(value) {
  try {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  } catch {
    return null;
  }
}
function renderChannelPublicationList(options = {}) {
  const input = isRecord(options) ? options : {};
  const posts = Array.isArray(input.posts) ? input.posts.filter(isRecord) : [];
  const channel = isRecord(input.channel) ? input.channel : null;
  const profileById = isRecord(input.profileById) ? input.profileById : {};
  const reactions = Array.isArray(input.reactions) ? input.reactions.filter(isRecord) : [];
  const userId = input.userId ?? "";
  const manager = Boolean(input.manager);
  const joined = Boolean(input.joined);
  const reactionsByPost = /* @__PURE__ */ new Map();
  for (const row of reactions) {
    const key = String(row.post_id || "");
    if (!reactionsByPost.has(key)) reactionsByPost.set(key, []);
    reactionsByPost.get(key)?.push(row);
  }
  let previousPostDay = "";
  const cards = posts.map((post) => {
    const date = safeDate(post.created_at);
    const dayKey = date ? [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-") : "unknown";
    const dayHeader = dayKey !== previousPostDay ? '<div class="rim-cf-date-separator"><span>' + escapeHtml(formatPostDay(post.created_at)) + "</span></div>" : "";
    previousPostDay = dayKey;
    const rx = reactionsByPost.get(String(post.id)) || [];
    const author = isRecord(profileById[String(post.author_id)]) ? profileById[String(post.author_id)] : {};
    const channelTitle = escapeHtml(channel?.title || "\u041A\u0430\u043D\u0430\u043B");
    const authorLabel = escapeHtml(author.display_name || author.username || channel?.title || "\u041A\u0430\u043D\u0430\u043B");
    const e2ePost = channel?.e2e_mode === "required" || channel?.e2e_mode === "pending" || post._rimE2E === true;
    const postId = escapeHtml(post.id);
    const visibleReactionEmoji = [...new Set([...rx.map((row) => String(row.emoji || "")), ...DEFAULT_REACTIONS].filter((value) => value.length > 0))].slice(0, 8);
    const reactionButtons = e2ePost ? "" : visibleReactionEmoji.map((emoji) => {
      const count = rx.filter((row) => row.emoji === emoji).length;
      const mine = rx.some((row) => row.emoji === emoji && String(row.user_id) === String(userId));
      const safeEmoji = escapeHtml(emoji);
      return '<button class="rim-cf-reaction ' + (mine ? "active" : "") + '" type="button" data-rim-cf-action="react" data-post-id="' + postId + '" data-emoji="' + safeEmoji + '">' + safeEmoji + "<span>" + (count || "") + "</span></button>";
    }).join("") + `<button class="rim-cf-reaction-more" type="button" data-rim-cf-action="toggle-reactions" aria-expanded="false" aria-label="\u0412\u0441\u0435 \u0440\u0435\u0430\u043A\u0446\u0438\u0438">\u{1F64C}</button><div class="rim-cf-reaction-picker" hidden><input type="search" class="rim-cf-emoji-search" data-rim-emoji-search data-rim-cf-action="filter-reactions" placeholder="\u041D\u0430\u0439\u0442\u0438 \u044D\u043C\u043E\u0434\u0437\u0438 \u0438\u043B\u0438 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435\u2026" aria-label="\u041D\u0430\u0439\u0442\u0438 \u044D\u043C\u043E\u0434\u0437\u0438 \u043F\u043E \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044E"><div class="rim-cf-emoji-custom"><input type="text" maxlength="16" inputmode="text" data-rim-cf-custom-emoji placeholder="\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u044D\u043C\u043E\u0434\u0437\u0438 \u0441 \u043A\u043B\u0430\u0432\u0438\u0430\u0442\u0443\u0440\u044B" aria-label="\u0421\u0432\u043E\u044F \u0440\u0435\u0430\u043A\u0446\u0438\u044F"><button type="button" data-rim-cf-action="react-custom" data-post-id="${postId}">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C</button></div><nav class="rim-cf-emoji-categories" aria-label="\u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438 \u044D\u043C\u043E\u0434\u0437\u0438"><button type="button" class="active" data-rim-cf-action="emoji-category" data-category="all" aria-pressed="true">\u0412\u0441\u0435</button><button type="button" data-rim-cf-action="emoji-category" data-category="faces" aria-pressed="false">\u041B\u0438\u0446\u0430</button><button type="button" data-rim-cf-action="emoji-category" data-category="hearts" aria-pressed="false">\u0421\u0435\u0440\u0434\u0446\u0430</button><button type="button" data-rim-cf-action="emoji-category" data-category="animals" aria-pressed="false">\u0416\u0438\u0432\u043E\u0442\u043D\u044B\u0435</button><button type="button" data-rim-cf-action="emoji-category" data-category="nature" aria-pressed="false">\u041F\u0440\u0438\u0440\u043E\u0434\u0430</button><button type="button" data-rim-cf-action="emoji-category" data-category="food" aria-pressed="false">\u0415\u0434\u0430</button><button type="button" data-rim-cf-action="emoji-category" data-category="activity" aria-pressed="false">\u0421\u043F\u043E\u0440\u0442</button><button type="button" data-rim-cf-action="emoji-category" data-category="travel" aria-pressed="false">\u0422\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442</button><button type="button" data-rim-cf-action="emoji-category" data-category="symbols" aria-pressed="false">\u0417\u043D\u0430\u043A\u0438</button></nav><div class="rim-cf-emoji-grid"></div><small class="rim-cf-emoji-results" aria-live="polite"></small></div>`;
    const commentForm = e2ePost ? '<div class="rim-update-muted">\u041A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438 \u0434\u043B\u044F E2E-\u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B.</div>' : joined || channel?.is_public ? `<form class="rim-cf-comment-form" data-post-id="${postId}"><div class="rim-cf-comment-reply-preview" data-rim-cf-reply-preview hidden><span></span><button type="button" data-rim-cf-action="cancel-comment-reply" aria-label="\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u043E\u0442\u0432\u0435\u0442">\xD7</button></div><input type="hidden" data-rim-cf-reply-target><input id="rimChannelComment-${postId}" class="field" maxlength="2000" placeholder="\u041D\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439\u2026"><button class="primary-btn" type="submit">\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C</button></form>` : '<div class="rim-update-muted">\u041F\u043E\u0434\u043F\u0438\u0448\u0438\u0442\u0435\u0441\u044C \u043D\u0430 \u043A\u0430\u043D\u0430\u043B, \u0447\u0442\u043E\u0431\u044B \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C.</div>';
    const postMenu = e2ePost ? "" : `<div class="rim-cf-post-context" hidden><button type="button" data-rim-cf-action="copy-post" data-post-id="${postId}">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0442\u0435\u043A\u0441\u0442</button><button type="button" data-rim-cf-action="share-post" data-post-id="${postId}">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443</button><button type="button" data-rim-cf-action="forward-post" data-post-id="${postId}">\u041F\u0435\u0440\u0435\u0441\u043B\u0430\u0442\u044C \u0432 \u0447\u0430\u0442</button>${manager ? `<button type="button" data-rim-cf-action="pin" data-post-id="${postId}">${post.is_pinned ? "\u041E\u0442\u043A\u0440\u0435\u043F\u0438\u0442\u044C" : "\u0417\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C"}</button><button type="button" data-rim-cf-action="edit-post" data-post-id="${postId}">\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C</button><button type="button" class="is-danger" data-rim-cf-action="delete-post" data-post-id="${postId}">\u0423\u0434\u0430\u043B\u0438\u0442\u044C</button>` : ""}</div>`;
    const editedAt = safeDate(post.edited_at);
    const createdAt = safeDate(post.created_at);
    const edited = Boolean(editedAt && createdAt && editedAt.getTime() > createdAt.getTime());
    return `${dayHeader}<article class="rim-cf-post ${post.is_pinned ? "is-pinned" : ""}" data-rim-post-id="${postId}" aria-label="\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u043A\u0430\u043D\u0430\u043B\u0430 ${channelTitle}, \u0430\u0432\u0442\u043E\u0440 ${authorLabel}">
      ${post.is_pinned ? '<div class="rim-cf-pinned-label">\u{1F4CC} \u0417\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u0430\u044F \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F</div>' : ""}
      <div class="rim-cf-post-topline">
        <span class="rim-cf-post-channel-label">${channelTitle}</span>
        ${e2ePost ? "" : '<button class="rim-cf-post-menu" type="button" data-rim-cf-action="post-menu" data-post-id="' + postId + '" aria-label="\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0441 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0435\u0439">\u22EE</button>'}
      </div>
      ${postMenu}
      ${renderChannelPostMedia(post)}
      <div class="rim-cf-post-body">${escapeHtml(post.body || "")}</div>
      <div class="rim-cf-post-meta"><time datetime="${escapeHtml(post.created_at || "")}">${formatPostTime(post.created_at)}</time>${edited ? '<span class="rim-cf-post-edited">\u0438\u0437\u043C\u0435\u043D\u0435\u043D\u043E</span>' : ""}</div>
      <div class="rim-cf-post-footer"><div class="rim-cf-reactions">${reactionButtons}</div>${manager && !e2ePost ? `<span class="rim-cf-post-admin-actions"><button class="rim-cf-pin-action" type="button" data-rim-cf-action="pin" data-post-id="${postId}">${post.is_pinned ? "\u041E\u0442\u043A\u0440\u0435\u043F\u0438\u0442\u044C" : "\u{1F4CC}"}</button><button class="rim-cf-pin-action" type="button" data-rim-cf-action="edit-post" data-post-id="${postId}">\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C</button><button class="rim-cf-pin-action" type="button" data-rim-cf-action="delete-post" data-post-id="${postId}">\u0423\u0434\u0430\u043B\u0438\u0442\u044C</button></span>` : ""}</div>
      ${e2ePost ? "" : '<button type="button" class="rim-cf-comment-toggle" aria-expanded="false" data-rim-cf-action="comments" data-post-id="' + postId + '">\u041A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438</button>'}
      <div class="rim-cf-comments"><div class="rim-update-muted">\u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438, \u0447\u0442\u043E\u0431\u044B \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0438\u0445.</div>${commentForm}</div>
    </article>`;
  }).join("");
  return cards || '<div class="rim-cf-empty"><b>\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0439 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442</b><span>\u0417\u0434\u0435\u0441\u044C \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u043D\u043E\u0432\u044B\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u043A\u0430\u043D\u0430\u043B\u0430.</span></div>';
}
export {
  renderChannelPublicationList
};
