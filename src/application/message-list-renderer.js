import { escapeHtml } from "../core/html.js";
import { resolveDeliveryStatus, shouldShowDeliveryTicks } from "../domain/delivery.js";
function rendererErrorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && error.message) return String(error.message);
  return String(error);
}
function withTimeout(promise, timeoutMs, message) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    })
  ]).finally(() => {
    if (timer !== void 0) clearTimeout(timer);
  });
}
const MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS = 50;
function isSwipeReplyGesture(start, end, threshold = 56) {
  if (!start || !end) return false;
  const dx = Number(end.x) - Number(start.x);
  const dy = Number(end.y) - Number(start.y);
  return Number.isFinite(dx) && Number.isFinite(dy) && dx <= -Math.abs(threshold) && Math.abs(dx) > Math.abs(dy) * 1.25;
}
function formatTime(value) {
  if (!value) return "";
  try {
    return new Date(value instanceof Date ? value.getTime() : value).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "";
  }
}
function renderMentionsHtml(text) {
  const safe = escapeHtml(text);
  return safe.replace(/@([a-zA-Z0-9_]+)/g, (_match, username) => `<span class="rim-mention" data-rim-msg-action="find-user" data-username="${escapeHtml(username)}" style="color:var(--gold);font-weight:700;cursor:pointer">@${escapeHtml(username)}</span>`);
}
function buildMessageArticleHtml(message, {
  currentUserId,
  profiles = {},
  messages = [],
  imageUrls = {},
  messageById = null,
  peerReadAt = null,
  receiptsEnabled = true
} = {}) {
  const mine = message._rimOutboxPending || String(message.sender_id) === String(currentUserId);
  const profile = profiles[String(message.sender_id)] || { id: message.sender_id };
  const author = escapeHtml(profile.display_name || profile.username || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C");
  const deleted = Boolean(message.deleted_at);
  const reply = deleted || message.reply_to_message_id == null ? null : messageById instanceof Map ? messageById.get(String(message.reply_to_message_id)) : messages.find((row) => String(row.id) === String(message.reply_to_message_id));
  const body = deleted ? '<span class="message-deleted">\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0443\u0434\u0430\u043B\u0435\u043D\u043E</span>' : renderMentionsHtml(message.body || "");
  const id = escapeHtml(message.id);
  const image = deleted ? null : imageUrls[message.id] || imageUrls[String(message.id)];
  const e2eOutboxHint = message._rimE2EOutboxPending ? '<span class="rim-e2e-outbox-status" role="status"> \xB7 \u043E\u0436\u0438\u0434\u0430\u0435\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438</span>' : message._rimE2EOutboxFailed ? `<span class="rim-e2e-outbox-status" role="status" title="${escapeHtml(message.lastDeliveryError || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435")}"> \xB7 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E <button type="button" class="rim-e2e-outbox-retry" data-rim-e2e-outbox-retry="${id}">\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C</button></span>` : "";
  return `<article class="message ${mine ? "mine" : ""}" data-id="${id}" data-rim-msg="1"${deleted ? ' data-rim-deleted="true"' : ""}${message._rimPending ? ' data-rim-pending="true"' : ""}${message._rimLocalOnly ? ' data-rim-local-only="true" data-rim-e2e="true"' : ""}>
    ${!mine ? `<div class="message-author">${author}</div>` : ""}
    ${reply ? `<div class="reply-preview">\u041E\u0442\u0432\u0435\u0442 \u043D\u0430: ${escapeHtml(reply.body || "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435")}</div>` : ""}
    <div class="message-body">${body}</div>
    ${!deleted && message._rimE2EMedia ? `<button type="button" class="rim-e2e-media-download" data-rim-e2e-media-id="${id}">${String(message._rimE2EMedia.mimeType || "").startsWith("image/") ? "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0435 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435" : String(message._rimE2EMedia.mimeType || "").startsWith("audio/") ? "\u041F\u0440\u043E\u0441\u043B\u0443\u0448\u0430\u0442\u044C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0435 \u0430\u0443\u0434\u0438\u043E" : "\u0421\u043A\u0430\u0447\u0430\u0442\u044C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u0435 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435"}</button>` : ""}
    ${image ? `<img class="message-image" src="${escapeHtml(image)}" loading="lazy">` : !deleted && message.image_path ? `<span class="rim-message-media-pending" data-rim-image-slot="${id}">\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u0442\u0441\u044F\u2026</span>` : ""}
    ${!deleted && message.sticker_id ? `<div class="message-sticker">${escapeHtml(message.sticker_id)}</div>` : ""}
    <div class="message-meta">
      ${!deleted && message.edited_at ? "\u0438\u0437\u043C. \xB7 " : ""}${escapeHtml(formatTime(message.created_at || message.clientCreatedAt))}${message._rimPending ? ' <span class="rim-message-pending" role="status">\u25CC \u041E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F</span>' : ""}${e2eOutboxHint}
      ${(() => {
    if (message._rimLocalOnly || message._rimPending || !shouldShowDeliveryTicks(message, currentUserId)) return "";
    const d = resolveDeliveryStatus(message, { peerReadAt, receiptsEnabled });
    return ` <span class="rim-send-check" data-rim-delivery="${escapeHtml(d.status)}" title="${escapeHtml(d.label)}" aria-label="${escapeHtml(d.label)}">${d.ticks}</span>`;
  })()}
    </div>
  </article>`;
}
const EMOJI_GROUPS = [
  { id: "faces", label: "\u0421\u043C\u0430\u0439\u043B\u044B", items: [["\u{1F600}", "\u0440\u0430\u0434\u043E\u0441\u0442\u044C"], ["\u{1F603}", "\u0443\u043B\u044B\u0431\u043A\u0430"], ["\u{1F604}", "\u0441\u043C\u0435\u0445"], ["\u{1F601}", "\u0437\u0443\u0431\u044B"], ["\u{1F606}", "\u0445\u043E\u0445\u043E\u0442"], ["\u{1F605}", "\u043D\u0435\u043B\u043E\u0432\u043A\u043E"], ["\u{1F923}", "\u0440\u0436\u0443"], ["\u{1F602}", "\u0441\u043B\u0451\u0437\u044B \u0441\u043C\u0435\u0445\u0430"], ["\u{1F642}", "\u0443\u043B\u044B\u0431\u043A\u0430"], ["\u{1F643}", "\u043F\u0435\u0440\u0435\u0432\u0451\u0440\u043D\u0443\u0442\u044B\u0439"], ["\u{1F609}", "\u043F\u043E\u0434\u043C\u0438\u0433\u0438\u0432\u0430\u043D\u0438\u0435"], ["\u{1F60A}", "\u0434\u043E\u0432\u043E\u043B\u044C\u043D\u044B\u0439"], ["\u{1F60D}", "\u0432\u043B\u044E\u0431\u043B\u0451\u043D"], ["\u{1F970}", "\u043B\u044E\u0431\u043E\u0432\u044C"], ["\u{1F618}", "\u043F\u043E\u0446\u0435\u043B\u0443\u0439"], ["\u{1F617}", "\u043F\u043E\u0446\u0435\u043B\u0443\u0439"], ["\u{1F60B}", "\u0432\u043A\u0443\u0441\u043D\u043E"], ["\u{1F61B}", "\u044F\u0437\u044B\u043A"], ["\u{1F61C}", "\u043F\u043E\u0434\u043C\u0438\u0433\u043D\u0443\u043B \u044F\u0437\u044B\u043A"], ["\u{1F92A}", "\u0431\u0435\u0437\u0443\u043C\u0438\u0435"], ["\u{1F914}", "\u0434\u0443\u043C\u0430\u044E"], ["\u{1F9D0}", "\u0438\u0437\u0443\u0447\u0430\u044E"], ["\u{1F928}", "\u0441\u043A\u0435\u043F\u0441\u0438\u0441"], ["\u{1F60E}", "\u043A\u0440\u0443\u0442\u043E"], ["\u{1F973}", "\u043F\u0440\u0430\u0437\u0434\u043D\u0438\u043A"], ["\u{1F62D}", "\u043F\u043B\u0430\u0447\u0443"], ["\u{1F622}", "\u0433\u0440\u0443\u0441\u0442\u044C"], ["\u{1F621}", "\u0437\u043B\u043E\u0441\u0442\u044C"], ["\u{1F92C}", "\u044F\u0440\u043E\u0441\u0442\u044C"], ["\u{1F631}", "\u0448\u043E\u043A"], ["\u{1F62E}", "\u0443\u0434\u0438\u0432\u043B\u0435\u043D\u0438\u0435"], ["\u{1F634}", "\u0441\u043E\u043D"], ["\u{1F971}", "\u0437\u0435\u0432\u043E\u0442\u0430"], ["\u{1F917}", "\u043E\u0431\u044A\u044F\u0442\u0438\u044F"], ["\u{1F91D}", "\u0434\u043E\u0433\u043E\u0432\u043E\u0440\u0438\u043B\u0438\u0441\u044C"], ["\u{1F64F}", "\u0441\u043F\u0430\u0441\u0438\u0431\u043E"], ["\u{1F480}", "\u0447\u0435\u0440\u0435\u043F"], ["\u{1F921}", "\u043A\u043B\u043E\u0443\u043D"], ["\u{1F47B}", "\u043F\u0440\u0438\u0432\u0438\u0434\u0435\u043D\u0438\u0435"], ["\u{1F916}", "\u0440\u043E\u0431\u043E\u0442"]] },
  { id: "hands", label: "\u0416\u0435\u0441\u0442\u044B", items: [["\u{1F44D}", "\u043B\u0430\u0439\u043A"], ["\u{1F44E}", "\u0434\u0438\u0437\u043B\u0430\u0439\u043A"], ["\u{1F44F}", "\u0430\u043F\u043B\u043E\u0434\u0438\u0441\u043C\u0435\u043D\u0442\u044B"], ["\u{1F64C}", "\u0443\u0440\u0430"], ["\u{1F44C}", "\u043E\u043A"], ["\u270C\uFE0F", "\u043F\u043E\u0431\u0435\u0434\u0430"], ["\u{1F91E}", "\u0443\u0434\u0430\u0447\u0430"], ["\u{1F91F}", "\u0440\u043E\u043A"], ["\u{1F918}", "\u043C\u0435\u0442\u0430\u043B"], ["\u{1F919}", "\u043F\u043E\u0437\u0432\u043E\u043D\u0438"], ["\u{1F44B}", "\u043F\u0440\u0438\u0432\u0435\u0442"], ["\u{1FAE1}", "\u0443\u0432\u0430\u0436\u0435\u043D\u0438\u0435"], ["\u{1F4AA}", "\u0441\u0438\u043B\u0430"], ["\u{1FAF6}", "\u0441\u0435\u0440\u0434\u0446\u0435 \u0440\u0443\u043A\u0430\u043C\u0438"], ["\u{1F440}", "\u0441\u043C\u043E\u0442\u0440\u044E"], ["\u{1F590}\uFE0F", "\u043B\u0430\u0434\u043E\u043D\u044C"], ["\u270B", "\u0441\u0442\u043E\u043F"], ["\u{1FAF0}", "\u0449\u0435\u043B\u0447\u043E\u043A"]] },
  { id: "hearts", label: "\u0421\u0435\u0440\u0434\u0446\u0430", items: [["\u2764\uFE0F", "\u043A\u0440\u0430\u0441\u043D\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F9E1}", "\u043E\u0440\u0430\u043D\u0436\u0435\u0432\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F49B}", "\u0436\u0451\u043B\u0442\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F49A}", "\u0437\u0435\u043B\u0451\u043D\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F499}", "\u0441\u0438\u043D\u0435\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F49C}", "\u0444\u0438\u043E\u043B\u0435\u0442\u043E\u0432\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F5A4}", "\u0447\u0451\u0440\u043D\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F90D}", "\u0431\u0435\u043B\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F90E}", "\u043A\u043E\u0440\u0438\u0447\u043D\u0435\u0432\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F494}", "\u0440\u0430\u0437\u0431\u0438\u0442\u043E\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u2764\uFE0F\u200D\u{1F525}", "\u043F\u044B\u043B\u0430\u044E\u0449\u0435\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F495}", "\u0434\u0432\u0430 \u0441\u0435\u0440\u0434\u0446\u0430"], ["\u{1F49E}", "\u0432\u0440\u0430\u0449\u0430\u044E\u0449\u0438\u0435\u0441\u044F \u0441\u0435\u0440\u0434\u0446\u0430"], ["\u{1F493}", "\u0431\u044C\u044E\u0449\u0435\u0435\u0441\u044F \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F497}", "\u0440\u0430\u0441\u0442\u0443\u0449\u0435\u0435 \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F496}", "\u0438\u0441\u043A\u0440\u044F\u0449\u0435\u0435\u0441\u044F \u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F498}", "\u0441\u0435\u0440\u0434\u0446\u0435 \u0441\u043E \u0441\u0442\u0440\u0435\u043B\u043E\u0439"], ["\u{1F49D}", "\u0441\u0435\u0440\u0434\u0446\u0435 \u0441 \u043B\u0435\u043D\u0442\u043E\u0439"]] },
  { id: "animals", label: "\u0416\u0438\u0432\u043E\u0442\u043D\u044B\u0435", items: [["\u{1F436}", "\u0441\u043E\u0431\u0430\u043A\u0430"], ["\u{1F431}", "\u043A\u043E\u0448\u043A\u0430"], ["\u{1F42D}", "\u043C\u044B\u0448\u044C"], ["\u{1F439}", "\u0445\u043E\u043C\u044F\u043A"], ["\u{1F430}", "\u043A\u0440\u043E\u043B\u0438\u043A"], ["\u{1F98A}", "\u043B\u0438\u0441\u0430"], ["\u{1F43B}", "\u043C\u0435\u0434\u0432\u0435\u0434\u044C"], ["\u{1F43C}", "\u043F\u0430\u043D\u0434\u0430"], ["\u{1F428}", "\u043A\u043E\u0430\u043B\u0430"], ["\u{1F42F}", "\u0442\u0438\u0433\u0440"], ["\u{1F981}", "\u043B\u0435\u0432"], ["\u{1F42E}", "\u043A\u043E\u0440\u043E\u0432\u0430"], ["\u{1F437}", "\u0441\u0432\u0438\u043D\u044C\u044F"], ["\u{1F438}", "\u043B\u044F\u0433\u0443\u0448\u043A\u0430"], ["\u{1F435}", "\u043E\u0431\u0435\u0437\u044C\u044F\u043D\u0430"], ["\u{1F414}", "\u043A\u0443\u0440\u0438\u0446\u0430"], ["\u{1F427}", "\u043F\u0438\u043D\u0433\u0432\u0438\u043D"], ["\u{1F426}", "\u043F\u0442\u0438\u0446\u0430"], ["\u{1F989}", "\u0441\u043E\u0432\u0430"], ["\u{1F984}", "\u0435\u0434\u0438\u043D\u043E\u0440\u043E\u0433"], ["\u{1F41D}", "\u043F\u0447\u0435\u043B\u0430"], ["\u{1F98B}", "\u0431\u0430\u0431\u043E\u0447\u043A\u0430"], ["\u{1F422}", "\u0447\u0435\u0440\u0435\u043F\u0430\u0445\u0430"], ["\u{1F40D}", "\u0437\u043C\u0435\u044F"], ["\u{1F419}", "\u043E\u0441\u044C\u043C\u0438\u043D\u043E\u0433"], ["\u{1F42C}", "\u0434\u0435\u043B\u044C\u0444\u0438\u043D"], ["\u{1F988}", "\u0430\u043A\u0443\u043B\u0430"], ["\u{1F433}", "\u043A\u0438\u0442"], ["\u{1F996}", "\u0434\u0438\u043D\u043E\u0437\u0430\u0432\u0440"]] },
  { id: "food", label: "\u0415\u0434\u0430", items: [["\u{1F34E}", "\u044F\u0431\u043B\u043E\u043A\u043E"], ["\u{1F350}", "\u0433\u0440\u0443\u0448\u0430"], ["\u{1F34A}", "\u0430\u043F\u0435\u043B\u044C\u0441\u0438\u043D"], ["\u{1F34B}", "\u043B\u0438\u043C\u043E\u043D"], ["\u{1F34C}", "\u0431\u0430\u043D\u0430\u043D"], ["\u{1F349}", "\u0430\u0440\u0431\u0443\u0437"], ["\u{1F347}", "\u0432\u0438\u043D\u043E\u0433\u0440\u0430\u0434"], ["\u{1F353}", "\u043A\u043B\u0443\u0431\u043D\u0438\u043A\u0430"], ["\u{1FAD0}", "\u0447\u0435\u0440\u043D\u0438\u043A\u0430"], ["\u{1F352}", "\u0432\u0438\u0448\u043D\u044F"], ["\u{1F351}", "\u043F\u0435\u0440\u0441\u0438\u043A"], ["\u{1F951}", "\u0430\u0432\u043E\u043A\u0430\u0434\u043E"], ["\u{1F355}", "\u043F\u0438\u0446\u0446\u0430"], ["\u{1F354}", "\u0431\u0443\u0440\u0433\u0435\u0440"], ["\u{1F35F}", "\u043A\u0430\u0440\u0442\u043E\u0448\u043A\u0430"], ["\u{1F32D}", "\u0445\u043E\u0442\u0434\u043E\u0433"], ["\u{1F37F}", "\u043F\u043E\u043F\u043A\u043E\u0440\u043D"], ["\u{1F369}", "\u043F\u043E\u043D\u0447\u0438\u043A"], ["\u{1F36A}", "\u043F\u0435\u0447\u0435\u043D\u044C\u0435"], ["\u{1F382}", "\u0442\u043E\u0440\u0442"], ["\u{1F36B}", "\u0448\u043E\u043A\u043E\u043B\u0430\u0434"], ["\u2615", "\u043A\u043E\u0444\u0435"], ["\u{1F375}", "\u0447\u0430\u0439"], ["\u{1F964}", "\u043D\u0430\u043F\u0438\u0442\u043E\u043A"], ["\u{1F37A}", "\u043F\u0438\u0432\u043E"], ["\u{1F377}", "\u0432\u0438\u043D\u043E"], ["\u{1F942}", "\u0442\u043E\u0441\u0442"]] },
  { id: "activity", label: "\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C", items: [["\u26BD", "\u0444\u0443\u0442\u0431\u043E\u043B"], ["\u{1F3C0}", "\u0431\u0430\u0441\u043A\u0435\u0442\u0431\u043E\u043B"], ["\u{1F3C8}", "\u0430\u043C\u0435\u0440\u0438\u043A\u0430\u043D\u0441\u043A\u0438\u0439 \u0444\u0443\u0442\u0431\u043E\u043B"], ["\u26BE", "\u0431\u0435\u0439\u0441\u0431\u043E\u043B"], ["\u{1F3BE}", "\u0442\u0435\u043D\u043D\u0438\u0441"], ["\u{1F3D0}", "\u0432\u043E\u043B\u0435\u0439\u0431\u043E\u043B"], ["\u{1F3B1}", "\u0431\u0438\u043B\u044C\u044F\u0440\u0434"], ["\u{1F3D3}", "\u043F\u0438\u043D\u0433 \u043F\u043E\u043D\u0433"], ["\u{1F3C6}", "\u043A\u0443\u0431\u043E\u043A"], ["\u{1F947}", "\u0437\u043E\u043B\u043E\u0442\u043E"], ["\u{1F3AF}", "\u0446\u0435\u043B\u044C"], ["\u{1F3AE}", "\u0438\u0433\u0440\u0430"], ["\u{1F3B2}", "\u043A\u043E\u0441\u0442\u0438"], ["\u{1F3B8}", "\u0433\u0438\u0442\u0430\u0440\u0430"], ["\u{1F3B9}", "\u043F\u0438\u0430\u043D\u0438\u043D\u043E"], ["\u{1F3A7}", "\u043D\u0430\u0443\u0448\u043D\u0438\u043A\u0438"], ["\u{1F3A4}", "\u043C\u0438\u043A\u0440\u043E\u0444\u043E\u043D"], ["\u{1F3AC}", "\u043A\u0438\u043D\u043E"], ["\u{1F3A8}", "\u0438\u0441\u043A\u0443\u0441\u0441\u0442\u0432\u043E"], ["\u{1F381}", "\u043F\u043E\u0434\u0430\u0440\u043E\u043A"], ["\u{1F389}", "\u043A\u043E\u043D\u0444\u0435\u0442\u0442\u0438"], ["\u{1F38A}", "\u043F\u0440\u0430\u0437\u0434\u043D\u0438\u043A"], ["\u{1F525}", "\u043E\u0433\u043E\u043D\u044C"], ["\u2728", "\u0438\u0441\u043A\u0440\u044B"], ["\u2B50", "\u0437\u0432\u0435\u0437\u0434\u0430"], ["\u{1F31F}", "\u0441\u0438\u044F\u044E\u0449\u0430\u044F \u0437\u0432\u0435\u0437\u0434\u0430"], ["\u{1F4A5}", "\u0432\u0437\u0440\u044B\u0432"], ["\u{1F4AF}", "\u0441\u0442\u043E"]] },
  { id: "travel", label: "\u041C\u0435\u0441\u0442\u0430", items: [["\u{1F697}", "\u043C\u0430\u0448\u0438\u043D\u0430"], ["\u{1F695}", "\u0442\u0430\u043A\u0441\u0438"], ["\u{1F68C}", "\u0430\u0432\u0442\u043E\u0431\u0443\u0441"], ["\u{1F68E}", "\u0442\u0440\u043E\u043B\u043B\u0435\u0439\u0431\u0443\u0441"], ["\u{1F3CE}\uFE0F", "\u0433\u043E\u043D\u043A\u0430"], ["\u{1F693}", "\u043F\u043E\u043B\u0438\u0446\u0438\u044F"], ["\u{1F691}", "\u0441\u043A\u043E\u0440\u0430\u044F"], ["\u{1F692}", "\u043F\u043E\u0436\u0430\u0440\u043D\u0430\u044F"], ["\u{1F6B2}", "\u0432\u0435\u043B\u043E\u0441\u0438\u043F\u0435\u0434"], ["\u2708\uFE0F", "\u0441\u0430\u043C\u043E\u043B\u0451\u0442"], ["\u{1F680}", "\u0440\u0430\u043A\u0435\u0442\u0430"], ["\u{1F681}", "\u0432\u0435\u0440\u0442\u043E\u043B\u0451\u0442"], ["\u{1F6A2}", "\u043A\u043E\u0440\u0430\u0431\u043B\u044C"], ["\u26F5", "\u043F\u0430\u0440\u0443\u0441\u043D\u0438\u043A"], ["\u{1F682}", "\u043F\u043E\u0435\u0437\u0434"], ["\u{1F3F0}", "\u0437\u0430\u043C\u043E\u043A"], ["\u{1F3DB}\uFE0F", "\u0437\u0434\u0430\u043D\u0438\u0435"], ["\u{1F30D}", "\u0437\u0435\u043C\u043B\u044F"], ["\u{1F319}", "\u043B\u0443\u043D\u0430"], ["\u2600\uFE0F", "\u0441\u043E\u043B\u043D\u0446\u0435"], ["\u{1F308}", "\u0440\u0430\u0434\u0443\u0433\u0430"], ["\u2744\uFE0F", "\u0441\u043D\u0435\u0433"], ["\u26A1", "\u043C\u043E\u043B\u043D\u0438\u044F"], ["\u{1F30A}", "\u0432\u043E\u043B\u043D\u0430"]] },
  { id: "objects", label: "\u041F\u0440\u0435\u0434\u043C\u0435\u0442\u044B", items: [["\u{1F4F1}", "\u0442\u0435\u043B\u0435\u0444\u043E\u043D"], ["\u{1F4BB}", "\u043A\u043E\u043C\u043F\u044C\u044E\u0442\u0435\u0440"], ["\u231A", "\u0447\u0430\u0441\u044B"], ["\u{1F4F7}", "\u043A\u0430\u043C\u0435\u0440\u0430"], ["\u{1F4A1}", "\u043B\u0430\u043C\u043F\u043E\u0447\u043A\u0430"], ["\u{1F4DA}", "\u043A\u043D\u0438\u0433\u0438"], ["\u{1F4D6}", "\u043A\u043D\u0438\u0433\u0430"], ["\u270F\uFE0F", "\u043A\u0430\u0440\u0430\u043D\u0434\u0430\u0448"], ["\u{1F4DD}", "\u0437\u0430\u043C\u0435\u0442\u043A\u0430"], ["\u{1F4CC}", "\u043A\u043D\u043E\u043F\u043A\u0430"], ["\u{1F512}", "\u0437\u0430\u043C\u043E\u043A"], ["\u{1F511}", "\u043A\u043B\u044E\u0447"], ["\u{1F48E}", "\u0430\u043B\u043C\u0430\u0437"], ["\u{1F4B0}", "\u0434\u0435\u043D\u044C\u0433\u0438"], ["\u{1F9F8}", "\u0438\u0433\u0440\u0443\u0448\u043A\u0430"], ["\u{1F56F}\uFE0F", "\u0441\u0432\u0435\u0447\u0430"], ["\u2694\uFE0F", "\u043C\u0435\u0447\u0438"], ["\u{1F6E1}\uFE0F", "\u0449\u0438\u0442"], ["\u{1F451}", "\u043A\u043E\u0440\u043E\u043D\u0430"], ["\u{1F384}", "\u0451\u043B\u043A\u0430"], ["\u{1F385}", "\u0441\u0430\u043D\u0442\u0430"], ["\u{1F9E8}", "\u043F\u0435\u0442\u0430\u0440\u0434\u0430"], ["\u{1FA84}", "\u0432\u043E\u043B\u0448\u0435\u0431\u043D\u0430\u044F \u043F\u0430\u043B\u043E\u0447\u043A\u0430"]] },
  { id: "new-year", label: "\u{1F384} \u041D\u043E\u0432\u044B\u0439 \u0433\u043E\u0434", items: [
    ["\u{1F384}", "\u0451\u043B\u043A\u0430"],
    ["\u{1F381}", "\u043F\u043E\u0434\u0430\u0440\u043E\u043A"],
    ["\u{1F385}", "\u0441\u0430\u043D\u0442\u0430"],
    ["\u{1F936}", "\u043C\u0438\u0441\u0441\u0438\u0441 \u043A\u043B\u0430\u0443\u0441"],
    ["\u{1F9D1}\u200D\u{1F384}", "\u043D\u043E\u0432\u043E\u0433\u043E\u0434\u043D\u0438\u0439 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436"],
    ["\u26C4", "\u0441\u043D\u0435\u0433\u043E\u0432\u0438\u043A"],
    ["\u2603\uFE0F", "\u0441\u043D\u0435\u0433"],
    ["\u2744\uFE0F", "\u0441\u043D\u0435\u0436\u0438\u043D\u043A\u0430"],
    ["\u{1F328}\uFE0F", "\u0441\u043D\u0435\u0433\u043E\u043F\u0430\u0434"],
    ["\u{1F332}", "\u0445\u0432\u043E\u0439\u043D\u0430\u044F \u0435\u043B\u044C"],
    ["\u{1F98C}", "\u043E\u043B\u0435\u043D\u044C"],
    ["\u{1F6F7}", "\u0441\u0430\u043D\u0438"],
    ["\u{1F514}", "\u043A\u043E\u043B\u043E\u043A\u043E\u043B\u044C\u0447\u0438\u043A"],
    ["\u{1F56F}\uFE0F", "\u0441\u0432\u0435\u0447\u0430"],
    ["\u{1F9E6}", "\u0440\u043E\u0436\u0434\u0435\u0441\u0442\u0432\u0435\u043D\u0441\u043A\u0438\u0439 \u043D\u043E\u0441\u043E\u043A"],
    ["\u{1F380}", "\u0431\u0430\u043D\u0442"],
    ["\u{1F36C}", "\u043A\u043E\u043D\u0444\u0435\u0442\u0430"],
    ["\u{1F36D}", "\u043B\u0435\u0434\u0435\u043D\u0435\u0446"],
    ["\u{1F36A}", "\u043F\u0435\u0447\u0435\u043D\u044C\u0435"],
    ["\u{1F95B}", "\u043C\u043E\u043B\u043E\u043A\u043E"],
    ["\u2615", "\u0433\u043E\u0440\u044F\u0447\u0438\u0439 \u043D\u0430\u043F\u0438\u0442\u043E\u043A"],
    ["\u{1F36B}", "\u0448\u043E\u043A\u043E\u043B\u0430\u0434"],
    ["\u{1F942}", "\u043F\u0440\u0430\u0437\u0434\u043D\u0438\u0447\u043D\u044B\u0439 \u0442\u043E\u0441\u0442"],
    ["\u{1F37E}", "\u043F\u0440\u0430\u0437\u0434\u043D\u0438\u043A"],
    ["\u{1F389}", "\u043A\u043E\u043D\u0444\u0435\u0442\u0442\u0438"],
    ["\u{1F38A}", "\u0445\u043B\u043E\u043F\u0443\u0448\u043A\u0430"],
    ["\u{1F386}", "\u0444\u0435\u0439\u0435\u0440\u0432\u0435\u0440\u043A"],
    ["\u2728", "\u0438\u0441\u043A\u0440\u044B"],
    ["\u{1F31F}", "\u0437\u0432\u0435\u0437\u0434\u0430"],
    ["\u{1F534}", "\u043A\u0440\u0430\u0441\u043D\u044B\u0439 \u0448\u0430\u0440"],
    ["\u{1F7E1}", "\u0437\u043E\u043B\u043E\u0442\u043E\u0439 \u0448\u0430\u0440"],
    ["\u{1F7E2}", "\u0437\u0435\u043B\u0451\u043D\u044B\u0439 \u0448\u0430\u0440"],
    ["\u{1FA85}", "\u043F\u0438\u043D\u044C\u044F\u0442\u0430"],
    ["\u{1F9E3}", "\u0448\u0430\u0440\u0444"],
    ["\u{1F9E4}", "\u0432\u0430\u0440\u0435\u0436\u043A\u0438"],
    ["\u{1F9F6}", "\u0432\u044F\u0437\u0430\u043D\u0430\u044F \u0448\u0430\u043F\u043A\u0430"],
    ["\u{1F9F8}", "\u043F\u043B\u044E\u0448\u0435\u0432\u044B\u0439 \u043C\u0438\u0448\u043A\u0430"],
    ["\u{1F3E0}", "\u0437\u0438\u043C\u043D\u0438\u0439 \u0434\u043E\u043C\u0438\u043A"]
  ] },
  { id: "symbols", label: "\u0421\u0438\u043C\u0432\u043E\u043B\u044B", items: [["\u2764\uFE0F", "\u0441\u0435\u0440\u0434\u0446\u0435"], ["\u{1F4A4}", "\u0441\u043E\u043D"], ["\u{1F4AC}", "\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435"], ["\u{1F4AD}", "\u043C\u044B\u0441\u043B\u0438"], ["\u2757", "\u0432\u0430\u0436\u043D\u043E"], ["\u2753", "\u0432\u043E\u043F\u0440\u043E\u0441"], ["\u203C\uFE0F", "\u0432\u043E\u0441\u043A\u043B\u0438\u0446\u0430\u043D\u0438\u0435"], ["\u2049\uFE0F", "\u0432\u043E\u043F\u0440\u043E\u0441 \u0438 \u0432\u043E\u0441\u043A\u043B\u0438\u0446\u0430\u043D\u0438\u0435"], ["\u2705", "\u0433\u043E\u0442\u043E\u0432\u043E"], ["\u274C", "\u043D\u0435\u0442"], ["\u2B55", "\u043A\u0440\u0443\u0433"], ["\u{1F6AB}", "\u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E"], ["\u2795", "\u043F\u043B\u044E\u0441"], ["\u2796", "\u043C\u0438\u043D\u0443\u0441"], ["\u267B\uFE0F", "\u043F\u0435\u0440\u0435\u0440\u0430\u0431\u043E\u0442\u043A\u0430"], ["\u26A0\uFE0F", "\u0432\u043D\u0438\u043C\u0430\u043D\u0438\u0435"], ["\u{1F514}", "\u043A\u043E\u043B\u043E\u043A\u043E\u043B\u044C\u0447\u0438\u043A"], ["\u{1F515}", "\u0431\u0435\u0437 \u0437\u0432\u0443\u043A\u0430"], ["\u267E\uFE0F", "\u0431\u0435\u0441\u043A\u043E\u043D\u0435\u0447\u043D\u043E\u0441\u0442\u044C"], ["\u262E\uFE0F", "\u043C\u0438\u0440"]] }
];
function buildEmojiPickerHtml(messageId) {
  const id = escapeHtml(messageId);
  const filters = EMOJI_GROUPS.map(
    (group, index) => `<button type="button" class="rim-emoji-category${group.id === "new-year" ? " rim-holiday-category" : ""}${index === 0 ? " active" : ""}" data-rim-emoji-filter="${group.id}" aria-pressed="${index === 0 ? "true" : "false"}">${group.label}</button>`
  ).join("");
  const choices = EMOJI_GROUPS.flatMap((group) => group.items.map(
    ([emoji, label]) => `<button type="button" class="rim-emoji-choice${group.id === "new-year" ? " rim-holiday-reaction" : ""}" data-rim-emoji-choice="1" data-rim-msg-action="react" data-message-id="${id}" data-emoji="${escapeHtml(emoji)}" data-emoji-category="${group.id}" data-emoji-search="${escapeHtml(label)}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${emoji}</button>`
  )).join("");
  return `<section class="rim-emoji-picker hidden" data-rim-emoji-picker aria-label="\u0412\u044B\u0431\u043E\u0440 \u0440\u0435\u0430\u043A\u0446\u0438\u0438">
    <input class="rim-emoji-search" type="search" data-rim-emoji-search placeholder="\u041F\u043E\u0438\u0441\u043A \u044D\u043C\u043E\u0434\u0437\u0438\u2026" aria-label="\u041F\u043E\u0438\u0441\u043A \u044D\u043C\u043E\u0434\u0437\u0438">
    <div class="rim-emoji-custom"><input class="rim-emoji-custom-input" type="text" inputmode="text" maxlength="16" data-rim-emoji-custom-input placeholder="\u0418\u043B\u0438 \u0432\u0432\u0435\u0434\u0438\u0442\u0435 \u044D\u043C\u043E\u0434\u0437\u0438 \u0441 \u043A\u043B\u0430\u0432\u0438\u0430\u0442\u0443\u0440\u044B" aria-label="\u0421\u0432\u043E\u044F \u0440\u0435\u0430\u043A\u0446\u0438\u044F"><button type="button" class="rim-emoji-custom-send" data-rim-msg-action="react" data-rim-emoji-custom-send="1" data-message-id="${id}">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C</button></div>
    <nav class="rim-emoji-categories" aria-label="\u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438 \u044D\u043C\u043E\u0434\u0437\u0438">
      <button type="button" class="rim-emoji-category active" data-rim-emoji-filter="all" aria-pressed="true">\u0412\u0441\u0435</button>${filters}
    </nav>
    <div class="rim-emoji-grid" data-rim-emoji-grid>${choices}</div>
  </section>`;
}
function buildMessageActionSheetHtml(messageId, mine = false, conversationType = null) {
  const id = escapeHtml(messageId);
  return `
    <div class="rim-msg-sheet-backdrop" data-rim-sheet-close="1" aria-hidden="true"></div>
    <div class="rim-msg-sheet-panel" role="dialog" aria-modal="true" aria-label="\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0441 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435\u043C" tabindex="-1">
      <div class="rim-msg-sheet-grab" aria-hidden="true"></div>
      <div class="rim-msg-react-bar" aria-label="\u0411\u044B\u0441\u0442\u0440\u044B\u0435 \u0440\u0435\u0430\u043A\u0446\u0438\u0438">
        ${["\u{1F612}", "\u270D\uFE0F", "\u{1F44D}", "\u{1F601}", "\u{1F91D}", "\u{1F31A}", "\u{1F622}"].map((emoji) => `<button type="button" class="rim-msg-react" data-rim-msg-action="react" data-message-id="${id}" data-emoji="${emoji}" aria-label="\u0420\u0435\u0430\u043A\u0446\u0438\u044F ${emoji}">${emoji}</button>`).join("")}
        <button type="button" class="rim-msg-react rim-msg-react-more" data-rim-emoji-open="1" aria-label="\u0412\u0441\u0435 \u044D\u043C\u043E\u0434\u0437\u0438" title="\u0412\u0441\u0435 \u044D\u043C\u043E\u0434\u0437\u0438">\u2304</button>
      </div>
      ${buildEmojiPickerHtml(messageId)}
      <div class="rim-msg-menu-list" role="group" aria-label="\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0441 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435\u043C">
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="reply" data-message-id="${id}" aria-label="\u041E\u0442\u0432\u0435\u0442\u0438\u0442\u044C"><span class="rim-msg-menu-icon" aria-hidden="true">\u21B6</span><span>\u041E\u0442\u0432\u0435\u0442\u0438\u0442\u044C</span></button>
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="copy" data-message-id="${id}" aria-label="\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C"><span class="rim-msg-menu-icon" aria-hidden="true">\u25A2</span><span>\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C</span></button>
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="forward" data-message-id="${id}" aria-label="\u041F\u0435\u0440\u0435\u043F\u0440\u0430\u0432\u0438\u0442\u044C"><span class="rim-msg-menu-icon" aria-hidden="true">\u2197</span><span>\u041F\u0435\u0440\u0435\u043F\u0440\u0430\u0432\u0438\u0442\u044C</span></button>
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="pin" data-message-id="${id}" aria-label="\u0417\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C"><span class="rim-msg-menu-icon" aria-hidden="true">\u2316</span><span>\u0417\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C</span></button>
        ${mine ? `<button type="button" class="rim-msg-menu-item" data-rim-msg-action="edit" data-message-id="${id}" aria-label="\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C"><span class="rim-msg-menu-icon" aria-hidden="true">\u270E</span><span>\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C</span></button>` : ""}
        ${mine ? `<button type="button" class="rim-msg-menu-item danger" data-rim-msg-action="delete" data-message-id="${id}" aria-label="\u0421\u0436\u0435\u0447\u044C"><span class="rim-msg-menu-icon" aria-hidden="true">\u232B</span><span>\u0421\u0436\u0435\u0447\u044C</span></button>` : ""}
        <button type="button" class="rim-msg-menu-item" data-rim-msg-action="favorite" data-message-id="${id}" aria-label="\u0412 \u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435"><span class="rim-msg-menu-icon" aria-hidden="true">\u2606</span><span>\u0412 \u0418\u0437\u0431\u0440\u0430\u043D\u043D\u043E\u0435</span></button>
        ${!mine && conversationType === "group" ? `<button type="button" class="rim-msg-menu-item" data-rim-msg-action="report" data-message-id="${id}" aria-label="\u041F\u043E\u0436\u0430\u043B\u043E\u0432\u0430\u0442\u044C\u0441\u044F"><span class="rim-msg-menu-icon" aria-hidden="true">\u2691</span><span>\u041F\u043E\u0436\u0430\u043B\u043E\u0432\u0430\u0442\u044C\u0441\u044F</span></button>` : ""}
      </div>
    </div>`;
}
class MessageListRenderer {
  client;
  getUser;
  getMessages;
  getActiveConversation;
  getOutboxMessages;
  document;
  window;
  logger;
  peerReadAt;
  receiptsEnabled;
  renderSequence;
  disposed;
  boundRoot;
  profileCache;
  profileRequests;
  profileCacheTtlMs;
  renderedMessageIds;
  renderedMessageSignatures;
  renderedContextKey;
  renderedMessageOffsets;
  hasRenderedTimeline;
  clickHandler;
  pointerStart;
  longPressTimer;
  pendingSheetTimer;
  suppressClickUntil;
  pointerDownHandler;
  pointerMoveHandler;
  pointerUpHandler;
  pointerCancelHandler;
  contextMenuHandler;
  constructor({
    client,
    getUser,
    getMessages,
    getActiveConversation = () => null,
    getOutboxMessages = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  }) {
    this.client = client;
    this.getUser = getUser;
    this.getMessages = getMessages;
    this.getActiveConversation = getActiveConversation;
    this.getOutboxMessages = getOutboxMessages;
    this.peerReadAt = null;
    this.receiptsEnabled = true;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.renderSequence = 0;
    this.disposed = false;
    this.boundRoot = null;
    this.profileCache = /* @__PURE__ */ new Map();
    this.profileRequests = /* @__PURE__ */ new Map();
    this.profileCacheTtlMs = 5 * 60 * 1e3;
    this.renderedMessageIds = [];
    this.renderedMessageSignatures = [];
    this.renderedContextKey = null;
    this.renderedMessageOffsets = /* @__PURE__ */ new Map();
    this.hasRenderedTimeline = false;
    this.clickHandler = this.#onClick.bind(this);
    this.pointerStart = null;
    this.longPressTimer = null;
    this.pendingSheetTimer = null;
    this.suppressClickUntil = 0;
    this.pointerDownHandler = this.#onPointerDown.bind(this);
    this.pointerMoveHandler = this.#onPointerMove.bind(this);
    this.pointerUpHandler = this.#onPointerUp.bind(this);
    this.pointerCancelHandler = this.#onPointerCancel.bind(this);
    this.contextMenuHandler = this.#onContextMenu.bind(this);
  }
  #onClick(event) {
    const actionEl = event.target?.closest?.("[data-rim-msg-action]");
    if (actionEl && this.boundRoot?.contains?.(actionEl)) {
      const action = actionEl.dataset.rimMsgAction;
      const messageId = actionEl.dataset.messageId;
      void this.#runAction(action, messageId, actionEl.dataset.emoji);
      return;
    }
    const message = event.target?.closest?.(".message[data-id]");
    if (!message?.dataset.id || !this.boundRoot?.contains?.(message)) return;
    if (message.dataset.rimLocalOnly === "true" || message.dataset.rimPending === "true") return;
    if (Date.now() < this.suppressClickUntil) return;
    if (event.target?.closest?.("a,button,input,textarea,img")) return;
    if (String(this.window?.getSelection?.() || "").trim()) return;
    this.#openMessageSheet(message.dataset.id, message);
  }
  #onPointerDown(event) {
    const msg = event.target?.closest?.(".message[data-id]");
    if (!msg?.dataset.id || !this.boundRoot?.contains?.(msg)) return;
    if (msg.dataset.rimLocalOnly === "true" || msg.dataset.rimPending === "true") return;
    if (event.target?.closest?.("a,button,input,textarea,img")) return;
    if (this.pointerStart && this.pointerStart.pointerId !== event.pointerId) return;
    this.#clearPointerGesture();
    this.pointerStart = { x: event.clientX, y: event.clientY, id: msg.dataset.id, node: msg, pointerId: event.pointerId };
    if (event.pointerType !== "mouse") {
      this.longPressTimer = setTimeout(() => {
        if (!this.pointerStart || this.pointerStart.id !== msg.dataset.id) return;
        const selection = this.window?.getSelection?.();
        if (String(selection || "").trim()) {
          this.pointerStart = null;
          this.longPressTimer = null;
          return;
        }
        this.suppressClickUntil = Date.now() + 500;
        this.#openMessageSheet(msg.dataset.id, msg);
        this.pointerStart = null;
        this.longPressTimer = null;
      }, 520);
    }
  }
  #onPointerMove(event) {
    if (!this.pointerStart) return;
    if (Number.isFinite(event.pointerId) && this.pointerStart.pointerId !== event.pointerId) return;
    const dx = event.clientX - this.pointerStart.x;
    const dy = event.clientY - this.pointerStart.y;
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
      if (this.longPressTimer) clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }
  #onPointerUp(event) {
    const start = this.pointerStart;
    if (!start) return;
    if (Number.isFinite(event.pointerId) && start.pointerId !== event.pointerId) return;
    if (this.longPressTimer) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
    this.pointerStart = null;
    const msg = start.node;
    if (!msg?.isConnected || !this.boundRoot?.contains?.(msg)) return;
    const end = { x: event.clientX, y: event.clientY };
    if (isSwipeReplyGesture(start, end)) {
      this.suppressClickUntil = Date.now() + 450;
      this.window?.setReply?.(start.id);
      msg.classList?.add?.("rim-swipe-reply-confirmed");
      this.window?.setTimeout?.(() => msg.classList?.remove?.("rim-swipe-reply-confirmed"), 500);
      return;
    }
    const dx = Math.abs(Number(end.x) - Number(start.x));
    const dy = Math.abs(Number(end.y) - Number(start.y));
    const selection = this.window?.getSelection?.();
    if (event.pointerType !== "mouse" && dx <= 10 && dy <= 10 && !String(selection || "").trim() && !event.target?.closest?.("a,button,input,textarea,img")) {
      this.suppressClickUntil = Date.now() + 500;
      if (this.pendingSheetTimer) clearTimeout(this.pendingSheetTimer);
      this.pendingSheetTimer = setTimeout(() => {
        this.pendingSheetTimer = null;
        if (this.boundRoot?.contains?.(msg) && msg.isConnected) this.#openMessageSheet(start.id, msg);
      }, MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS);
    }
  }
  #onPointerCancel(event) {
    if (this.pointerStart && Number.isFinite(event?.pointerId) && this.pointerStart.pointerId !== event.pointerId) return;
    this.#clearPointerGesture();
  }
  #clearPointerGesture() {
    if (this.longPressTimer) clearTimeout(this.longPressTimer);
    if (this.pendingSheetTimer) clearTimeout(this.pendingSheetTimer);
    this.longPressTimer = null;
    this.pendingSheetTimer = null;
    this.pointerStart = null;
  }
  #onContextMenu(event) {
    const msg = event.target?.closest?.(".message[data-id]");
    if (!msg?.dataset.id || !this.boundRoot?.contains?.(msg)) return;
    if (msg.dataset.rimLocalOnly === "true" || msg.dataset.rimPending === "true") return;
    const selection = this.window?.getSelection?.();
    if (String(selection || "").trim()) return;
    event.preventDefault?.();
    this.#openMessageSheet(msg.dataset.id, msg);
  }
  async #runAction(action, messageId, emoji) {
    if (action === "react") {
      const sheet = this.document?.getElementById?.("rimMsgSheet");
      const status = sheet?.querySelector("[data-rim-reaction-status]");
      const buttons = [...sheet?.querySelectorAll('[data-rim-msg-action="react"]') || []];
      buttons.forEach((button) => {
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
      });
      let result;
      try {
        result = await this.window?.reactToMessage?.(messageId, emoji || "\u{1F44D}");
      } catch (error) {
        result = { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
      }
      if (result?.ok) {
        this.#closeSheet();
        return result;
      }
      buttons.forEach((button) => {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      });
      const resultError = result?.error;
      const message = resultError instanceof Error ? resultError.message : resultError || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0441\u0442\u0430\u0432\u0438\u0442\u044C \u0440\u0435\u0430\u043A\u0446\u0438\u044E. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.";
      if (status) status.textContent = String(message);
      else {
        const panel = sheet?.querySelector(".rim-msg-sheet-panel");
        const feedback = this.document?.createElement?.("div");
        if (feedback && panel) {
          feedback.dataset.rimReactionStatus = "1";
          feedback.setAttribute("role", "alert");
          feedback.className = "rim-reaction-feedback";
          feedback.textContent = String(message);
          panel.prepend(feedback);
        }
      }
      return result;
    }
    switch (action) {
      case "reply":
        this.window?.setReply?.(messageId);
        break;
      case "edit":
        this.window?.editMessage?.(messageId);
        break;
      case "delete":
        this.window?.deleteMessage?.(messageId);
        break;
      case "copy":
        this.window?.rimCopyMessage?.(messageId);
        break;
      case "forward":
        this.window?.rimForwardChoose?.(messageId);
        break;
      case "more":
        this.window?.rimOpenMessageActions?.(messageId);
        break;
      case "favorite":
        this.window?.rimSaveMessageToFavorites?.(messageId);
        break;
      case "pin":
        this.window?.pinMessage?.(messageId);
        break;
      case "report":
        this.window?.openReportForm?.({ messageId, conversationId: this.getActiveConversation?.()?.id });
        break;
      default:
        break;
    }
    this.#closeSheet();
  }
  #closeSheet() {
    this.document?.getElementById?.("rimMsgSheet")?.remove();
  }
  #openMessageSheet(messageId, anchor) {
    this.#closeSheet();
    const doc = this.document;
    const mine = anchor.classList.contains("mine");
    const sheet = doc.createElement("div");
    sheet.id = "rimMsgSheet";
    sheet.className = "rim-msg-sheet";
    sheet.innerHTML = buildMessageActionSheetHtml(messageId, mine, this.getActiveConversation?.()?.type || null);
    doc.body.appendChild(sheet);
    const panel = sheet.querySelector(".rim-msg-sheet-panel");
    const rect = anchor.getBoundingClientRect?.();
    const viewportWidth = Number(this.window?.visualViewport?.width || this.window?.innerWidth || doc.documentElement?.clientWidth || 360);
    const viewportHeight = Number(this.window?.visualViewport?.height || this.window?.innerHeight || doc.documentElement?.clientHeight || 640);
    if (panel) {
      const width = Math.max(220, Math.min(340, viewportWidth - 24));
      const preferredLeft = rect ? mine ? rect.right - width : rect.left : (viewportWidth - width) / 2;
      const left = Math.max(12, Math.min(preferredLeft, viewportWidth - width - 12));
      panel.style.position = "fixed";
      panel.style.width = width + "px";
      panel.style.left = left + "px";
      panel.style.right = "auto";
      panel.style.bottom = "auto";
      panel.style.maxHeight = "min(72dvh, 560px)";
      panel.style.overflowY = "auto";
      panel.style.transform = "none";
      const panelHeight = Number(panel.getBoundingClientRect?.().height) || 360;
      const below = rect ? viewportHeight - rect.bottom - 12 : 0;
      const above = rect ? rect.top - 12 : 0;
      if (!rect) {
        panel.style.top = Math.max(12, (viewportHeight - panelHeight) / 2) + "px";
      } else if (below >= Math.min(panelHeight, 260) || below >= above) {
        panel.style.top = Math.max(12, Math.min(rect.bottom + 8, viewportHeight - panelHeight - 12)) + "px";
      } else {
        panel.style.top = Math.max(12, rect.top - panelHeight - 8) + "px";
      }
      sheet.dataset.rimMenuAnchor = String(messageId);
    }
    try {
      panel?.focus?.({ preventScroll: true });
    } catch {
      panel?.focus?.();
    }
    sheet.addEventListener("click", (event) => {
      const eventTarget = event.target;
      if (eventTarget?.closest?.("[data-rim-sheet-close]")) {
        this.#closeSheet();
        return;
      }
      const openPicker = event.target?.closest?.("[data-rim-emoji-open]");
      if (openPicker) {
        const picker = sheet.querySelector("[data-rim-emoji-picker]");
        picker?.classList?.toggle?.("hidden");
        return;
      }
      const customSend2 = event.target?.closest?.("[data-rim-emoji-custom-send]");
      if (customSend2) {
        const input = sheet.querySelector("[data-rim-emoji-custom-input]");
        const emoji = String(input?.value || "").trim();
        const hasEmoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(emoji) || /[0-9#*]\uFE0F?\u20E3/u.test(emoji);
        const validEmoji = emoji.length <= 16 && hasEmoji && /^[\p{Emoji}\u200D\uFE0F\uFE0E\u20E3]+$/u.test(emoji);
        if (!validEmoji) {
          const status = sheet.querySelector("[data-rim-reaction-status]");
          if (status) status.textContent = "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043E\u0434\u0438\u043D \u044D\u043C\u043E\u0434\u0437\u0438 \u0438\u043B\u0438 \u043F\u043E\u0441\u043B\u0435\u0434\u043E\u0432\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C \u044D\u043C\u043E\u0434\u0437\u0438.";
          input?.focus?.();
          return;
        }
        void this.#runAction("react", customSend2.dataset.messageId, emoji);
        return;
      }
      const filter = event.target?.closest?.("[data-rim-emoji-filter]");
      if (filter) {
        const picker = sheet.querySelector("[data-rim-emoji-picker]");
        const selected = filter.dataset.rimEmojiFilter || "all";
        picker?.querySelectorAll("[data-rim-emoji-filter]")?.forEach((button) => {
          const active = button === filter;
          button.classList?.toggle?.("active", active);
          button.setAttribute?.("aria-pressed", active ? "true" : "false");
        });
        picker?.querySelectorAll("[data-rim-emoji-choice]")?.forEach((choice) => {
          choice.hidden = selected !== "all" && choice.dataset.emojiCategory !== selected;
        });
        return;
      }
      const actionEl = event.target?.closest?.("[data-rim-msg-action]");
      if (!actionEl) return;
      void this.#runAction(actionEl.dataset.rimMsgAction, actionEl.dataset.messageId, actionEl.dataset.emoji);
    });
    const customInput = sheet.querySelector("[data-rim-emoji-custom-input]");
    const customSend = sheet.querySelector("[data-rim-emoji-custom-send]");
    customInput?.addEventListener?.("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault?.();
        customSend?.click?.();
      }
    });
    const search = sheet.querySelector("[data-rim-emoji-search]");
    search?.addEventListener?.("input", () => {
      const query = String(search.value || "").trim().toLocaleLowerCase();
      const picker = sheet.querySelector("[data-rim-emoji-picker]");
      picker?.querySelectorAll("[data-rim-emoji-choice]")?.forEach((choice) => {
        const matches = !query || (choice.dataset.emojiSearch || "").toLocaleLowerCase().includes(query) || (choice.dataset.emoji || "").includes(query);
        choice.hidden = !matches;
      });
      if (query) picker?.querySelectorAll("[data-rim-emoji-filter]")?.forEach((button) => {
        button.classList?.toggle?.("active", button.dataset.rimEmojiFilter === "all");
        button.setAttribute?.("aria-pressed", button.dataset.rimEmojiFilter === "all" ? "true" : "false");
      });
    });
  }
  #bindRoot(root) {
    if (this.boundRoot === root) return;
    this.#clearPointerGesture();
    this.boundRoot?.removeEventListener?.("click", this.clickHandler);
    this.boundRoot?.removeEventListener?.("pointerdown", this.pointerDownHandler);
    this.boundRoot?.removeEventListener?.("pointermove", this.pointerMoveHandler);
    this.boundRoot?.removeEventListener?.("pointerup", this.pointerUpHandler);
    this.boundRoot?.removeEventListener?.("pointercancel", this.pointerCancelHandler);
    this.boundRoot?.removeEventListener?.("contextmenu", this.contextMenuHandler);
    this.boundRoot = root;
    this.boundRoot?.addEventListener?.("click", this.clickHandler);
    this.boundRoot?.addEventListener?.("pointerdown", this.pointerDownHandler, { passive: true });
    this.boundRoot?.addEventListener?.("pointermove", this.pointerMoveHandler, { passive: true });
    this.boundRoot?.addEventListener?.("pointerup", this.pointerUpHandler, { passive: true });
    this.boundRoot?.addEventListener?.("pointercancel", this.pointerCancelHandler, { passive: true });
    this.boundRoot?.addEventListener?.("contextmenu", this.contextMenuHandler);
  }
  async #loadProfiles(ids) {
    const unique = [...new Set((ids || []).filter(Boolean).map(String))];
    if (!unique.length) return {};
    const now = Date.now();
    const expired = unique.filter((id) => {
      const cached = this.profileCache.get(id);
      return !cached || cached.expiresAt <= now;
    });
    const fetchIds = expired.filter((id) => !this.profileRequests.has(id));
    if (fetchIds.length) {
      const request = Promise.resolve().then(async () => {
        const { data, error } = await this.client.from("profiles").select("id,username,display_name,avatar_url,name_color").in("id", fetchIds);
        if (error) throw error;
        const found = new Map((data || []).map((profile) => [String(profile.id), profile]));
        const expiresAt = Date.now() + this.profileCacheTtlMs;
        for (const id of fetchIds) this.profileCache.set(id, { value: found.get(id) || null, expiresAt });
      });
      const tracked = request.finally(() => {
        for (const id of fetchIds) {
          if (this.profileRequests.get(id) === tracked) this.profileRequests.delete(id);
        }
      });
      for (const id of fetchIds) this.profileRequests.set(id, tracked);
    }
    const pending = unique.map((id) => this.profileRequests.get(id)).filter(Boolean);
    if (pending.length) await Promise.all(pending);
    const result = {};
    for (const id of unique) {
      const profile = this.profileCache.get(id)?.value;
      if (profile) result[id] = profile;
    }
    return result;
  }
  #messageSignature(message) {
    return JSON.stringify([
      message?.id,
      message?.sender_id,
      message?.body,
      message?.reply_to_message_id,
      message?._rimPending,
      message?._rimOptimisticId,
      message?.created_at,
      message?.clientCreatedAt,
      message?.edited_at,
      message?.deleted_at,
      message?.image_path,
      message?.sticker_id,
      message?.forwarded_from_user_id,
      message?.forwarded_from_message_id,
      message?.forwarded_hide_sender,
      message?._rimLocalOnly,
      message?._rimOutboxPending,
      message?._rimOutboxStatus,
      message?._rimE2EOutboxPending,
      message?._rimE2EOutboxFailed,
      message?.lastDeliveryError,
      message?._rimE2EMedia
    ]);
  }
  #captureMessageOffsets(box) {
    const offsets = /* @__PURE__ */ new Map();
    this.renderedMessageOffsets = offsets;
    if (!box || typeof box.querySelectorAll !== "function") return;
    const viewportRect = box.getBoundingClientRect?.();
    if (!viewportRect) return;
    const scrollTop = Number(box.scrollTop || 0);
    for (const node of box.querySelectorAll(".message[data-id]") || []) {
      const id = String(node?.dataset?.id ?? "");
      const rect = node?.getBoundingClientRect?.();
      if (!id || !rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) continue;
      offsets.set(id, {
        contentTop: rect.top - viewportRect.top + scrollTop,
        height: Math.max(0, rect.bottom - rect.top)
      });
    }
    this.renderedMessageOffsets = offsets;
  }
  #renderMessageColors(box, messages, profiles) {
    const rowsById = /* @__PURE__ */ new Map();
    for (const row of box?.querySelectorAll(".message[data-id]") || []) {
      rowsById.set(String(row?.dataset?.id ?? ""), row);
    }
    for (const message of messages || []) {
      const profile = profiles?.[message?.sender_id] || profiles?.[String(message?.sender_id)] || null;
      if (!profile) continue;
      const row = rowsById.get(String(message?.id ?? ""));
      const author = row?.querySelector(".message-author");
      if (!author) continue;
      author.textContent = profile.display_name || profile.username || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C";
      const color = profile.name_color;
      if (color && /^#[0-9a-fA-F]{6}$/.test(color)) author.style.color = color;
    }
  }
  #cachedProfiles(ids) {
    const result = {};
    const now = Date.now();
    for (const id of new Set((ids || []).filter(Boolean).map(String))) {
      const cached = this.profileCache.get(id);
      if (cached && cached.expiresAt > now && cached.value) result[id] = cached.value;
    }
    return result;
  }
  async #hydrateProfiles(messages, sequence, box) {
    try {
      const profiles = await withTimeout(
        this.#loadProfiles(messages.map((message) => message.sender_id)),
        4500,
        "profiles_timeout"
      );
      if (sequence !== this.renderSequence || this.disposed) return;
      this.#renderMessageColors(box, messages, profiles);
      this.#captureMessageOffsets(box);
    } catch (error) {
      this.logger?.warn?.("messages.profiles.degraded", { message: rendererErrorMessage(error) });
    }
  }
  async #loadImageUrls(messages) {
    const withImages = (messages || []).filter((message) => message?.image_path);
    const storage = this.client.storage;
    if (!withImages.length || !storage) return {};
    const entries = await Promise.all(withImages.map(async (message) => {
      try {
        const { data, error } = await storage.from("chat-files").createSignedUrl(message.image_path || "", 1800);
        if (error || !data?.signedUrl) return null;
        return [String(message.id), data.signedUrl];
      } catch {
        return null;
      }
    }));
    const urls = {};
    for (const entry of entries) if (entry) urls[entry[0]] = entry[1];
    return urls;
  }
  setDeliveryContext({ peerReadAt = null, receiptsEnabled = true } = {}) {
    this.peerReadAt = peerReadAt;
    this.receiptsEnabled = receiptsEnabled !== false;
  }
  updateProfile(profile) {
    const id = String(profile?.id || "");
    if (!id || this.disposed) return false;
    this.profileCache.set(id, { value: profile, expiresAt: Date.now() + this.profileCacheTtlMs });
    this.hasRenderedTimeline = false;
    this.renderedMessageSignatures = [];
    void this.render().catch((error) => this.logger?.warn?.("messages.profile.refresh.failed", { message: rendererErrorMessage(error) }));
    return true;
  }
  async render() {
    if (this.disposed) return;
    void this.window?.refreshPinnedMessageBanner?.();
    const sequence = this.renderSequence + 1;
    const box = this.document?.getElementById?.("messages");
    if (!box) return;
    this.#bindRoot(box);
    const user = this.getUser?.();
    const serverMessages = this.getMessages?.() || [];
    const pending = typeof this.getOutboxMessages === "function" ? this.getOutboxMessages() || [] : [];
    const messages = [...serverMessages, ...pending];
    const conversationId = this.getActiveConversation?.()?.id ?? null;
    const contextKey = JSON.stringify([user?.id || null, conversationId, this.peerReadAt ?? null, this.receiptsEnabled !== false]);
    const contextChanged = this.renderedContextKey !== contextKey;
    if (contextChanged) {
      this.#clearPointerGesture();
      this.#closeSheet();
    }
    const nearBottom = contextChanged || box.scrollHeight - box.scrollTop - box.clientHeight < 100;
    if (!messages.length) {
      this.renderSequence = sequence;
      box.innerHTML = '<div class="empty-state">\u0417\u0434\u0435\u0441\u044C \u043F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439.<br>\u041D\u0430\u0447\u043D\u0438 \u0440\u0430\u0437\u0433\u043E\u0432\u043E\u0440.</div>';
      this.renderedMessageIds = [];
      this.renderedMessageSignatures = [];
      this.renderedMessageOffsets = /* @__PURE__ */ new Map();
      this.renderedContextKey = contextKey;
      this.hasRenderedTimeline = true;
      return;
    }
    const ids = messages.map((message) => String(message?.id ?? ""));
    const signatures = messages.map((message) => this.#messageSignature(message));
    const renderedNodes = typeof box.querySelectorAll === "function" ? Array.from(box.querySelectorAll(".message[data-id]") || []) : null;
    const domMatchesCache = renderedNodes === null || renderedNodes.length === this.renderedMessageIds.length && this.renderedMessageIds.every(
      (id, index) => String(renderedNodes[index]?.dataset?.id ?? "") === id
    );
    const canAppend = this.hasRenderedTimeline && this.renderedContextKey === contextKey && domMatchesCache && typeof box.insertAdjacentHTML === "function" && this.renderedMessageIds.length > 0 && ids.length >= this.renderedMessageIds.length && this.renderedMessageIds.every(
      (id, index) => ids[index] === id && signatures[index] === this.renderedMessageSignatures[index]
    );
    if (canAppend && ids.length === this.renderedMessageIds.length) return;
    const preserveScrollPosition = !canAppend && !contextChanged && !nearBottom;
    const previousScrollTop = preserveScrollPosition ? Number(box.scrollTop || 0) : 0;
    let scrollAnchor = null;
    if (preserveScrollPosition && renderedNodes?.length) {
      const viewportRect = box.getBoundingClientRect?.();
      if (viewportRect) {
        let candidate = null;
        let candidateDistance = Number.POSITIVE_INFINITY;
        for (const node of renderedNodes) {
          const id = String(node?.dataset?.id ?? "");
          const rect = node?.getBoundingClientRect?.();
          if (!id || !rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) continue;
          const cached = this.renderedMessageOffsets.get(id);
          const cachedHeight = cached?.height;
          const cachedContentTop = cached?.contentTop;
          const height = typeof cachedHeight === "number" && Number.isFinite(cachedHeight) ? cachedHeight : rect.bottom - rect.top;
          const viewportOffset = typeof cachedContentTop === "number" && Number.isFinite(cachedContentTop) ? cachedContentTop - previousScrollTop : rect.top - viewportRect.top;
          const viewportBottom = viewportOffset + height;
          const distance = viewportBottom > 0 ? Math.max(0, viewportOffset) : -viewportBottom;
          if (distance < candidateDistance) {
            candidate = { id, viewportOffset };
            candidateDistance = distance;
          }
          if (viewportOffset <= 0 && viewportBottom > 0) break;
        }
        scrollAnchor = candidate;
      }
    }
    this.renderSequence = sequence;
    const startIndex = canAppend ? this.renderedMessageIds.length : 0;
    const renderRows = canAppend ? messages.slice(startIndex) : messages;
    const profiles = this.#cachedProfiles(renderRows.map((message) => message.sender_id));
    const messageById = new Map(messages.map((message) => [String(message?.id ?? ""), message]));
    const html = renderRows.map((message) => buildMessageArticleHtml(message, {
      currentUserId: user?.id,
      profiles,
      messages,
      messageById,
      imageUrls: {},
      peerReadAt: this.peerReadAt ?? null,
      receiptsEnabled: this.receiptsEnabled !== false
    })).join("");
    if (canAppend) box.insertAdjacentHTML("beforeend", html);
    else box.innerHTML = html;
    this.#renderMessageColors(box, renderRows, profiles);
    if (nearBottom) box.scrollTop = box.scrollHeight;
    else if (preserveScrollPosition) {
      let restoredScrollTop = previousScrollTop;
      if (scrollAnchor && typeof box.querySelectorAll === "function") {
        const restoredNode = Array.from(box.querySelectorAll(".message[data-id]") || []).find((node) => String(node?.dataset?.id ?? "") === scrollAnchor.id);
        const restoredRect = restoredNode?.getBoundingClientRect?.();
        const viewportRect = box.getBoundingClientRect?.();
        if (restoredRect && viewportRect && Number.isFinite(restoredRect.top)) {
          const targetTop = viewportRect.top + scrollAnchor.viewportOffset;
          restoredScrollTop = Number(box.scrollTop || 0) + restoredRect.top - targetTop;
        }
      }
      const maxScroll = Math.max(0, Number(box.scrollHeight || 0) - Number(box.clientHeight || 0));
      box.scrollTop = Math.max(0, Math.min(maxScroll, restoredScrollTop));
    }
    this.renderedMessageIds = ids;
    this.renderedMessageSignatures = signatures;
    this.renderedContextKey = contextKey;
    this.hasRenderedTimeline = true;
    this.#captureMessageOffsets(box);
    const profileRows = messages.filter((message) => String(message?.sender_id || "") !== String(user?.id || ""));
    void this.#hydrateProfiles(profileRows, sequence, box);
    const imageMessages = messages.filter((message) => message?.image_path);
    if (imageMessages.length) void this.#hydrateImages(imageMessages, sequence, box);
  }
  async #hydrateImages(messages, sequence, box) {
    let cursor = 0;
    const worker = async () => {
      while (cursor < messages.length) {
        const message = messages[cursor++];
        if (sequence !== this.renderSequence || this.disposed) return;
        const slot = findElementByDataValue(box, "[data-rim-image-slot]", "rimImageSlot", message.id);
        if (!slot) continue;
        try {
          const storage = this.client.storage;
          if (!storage) return;
          const request = storage.from("chat-files").createSignedUrl(message.image_path || "", 1800);
          const result = await withTimeout(request, 5e3, "media_url_timeout");
          if (sequence !== this.renderSequence || this.disposed || !slot.isConnected) return;
          if (result?.error || !result?.data?.signedUrl) {
            slot.textContent = "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E";
            continue;
          }
          const image = this.document.createElement("img");
          image.className = "message-image";
          image.loading = "lazy";
          image.alt = "\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435";
          image.src = result.data.signedUrl;
          slot.replaceWith(image);
        } catch (error) {
          if (sequence !== this.renderSequence || this.disposed) return;
          if (slot.isConnected) slot.textContent = "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435";
          this.logger?.warn?.("messages.media.hydration.failed", { messageId: message.id, message: rendererErrorMessage(error) });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, messages.length) }, () => worker()));
    if (sequence === this.renderSequence && !this.disposed) this.#captureMessageOffsets(box);
  }
  dispose() {
    this.#closeSheet();
    this.disposed = true;
    this.renderSequence += 1;
    this.renderedMessageOffsets = /* @__PURE__ */ new Map();
    this.#clearPointerGesture();
    this.boundRoot?.removeEventListener?.("click", this.clickHandler);
    this.boundRoot?.removeEventListener?.("pointerdown", this.pointerDownHandler);
    this.boundRoot?.removeEventListener?.("pointermove", this.pointerMoveHandler);
    this.boundRoot?.removeEventListener?.("pointerup", this.pointerUpHandler);
    this.boundRoot?.removeEventListener?.("pointercancel", this.pointerCancelHandler);
    this.boundRoot?.removeEventListener?.("contextmenu", this.contextMenuHandler);
    this.boundRoot = null;
  }
}
function findElementByDataValue(root, selector, datasetKey, value) {
  if (!root?.querySelectorAll) return null;
  const expected = String(value ?? "");
  for (const element of root.querySelectorAll(selector)) {
    if (String(element?.dataset?.[datasetKey] ?? "") === expected) return element;
  }
  return null;
}
export {
  MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS,
  MessageListRenderer,
  buildMessageActionSheetHtml,
  buildMessageArticleHtml,
  findElementByDataValue,
  isSwipeReplyGesture,
  renderMentionsHtml
};
