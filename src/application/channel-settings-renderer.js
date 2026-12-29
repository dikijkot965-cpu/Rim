import { CHANNEL_MEMBER_ROLES } from "../domain/channel.js";
import { sanitizeChannelMediaUrl } from "./channel-feed-input-policy.js";
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}
function formatWhen(value) {
  if (!value) return "\u0431\u0435\u0437 \u0441\u0440\u043E\u043A\u0430";
  try {
    const date = new Date(value instanceof Date ? value.getTime() : value);
    if (!Number.isFinite(date.getTime())) return "\u0431\u0435\u0437 \u0441\u0440\u043E\u043A\u0430";
    return "\u0434\u043E " + date.toLocaleString("ru-RU");
  } catch {
    return "\u0431\u0435\u0437 \u0441\u0440\u043E\u043A\u0430";
  }
}
function renderChannelSettingsShell(channel, { canManageRoles = false, canManageTelegramBridge = false } = {}) {
  const id = escapeHtml(channel.id);
  const title = escapeHtml(channel.title || "");
  const description = escapeHtml(channel.description || "");
  const username = escapeHtml(channel.username || "");
  const avatarUrl = sanitizeChannelMediaUrl(channel.avatar_url);
  const avatarMarkup = avatarUrl ? `<img src="${escapeHtml(avatarUrl)}" alt="\u0410\u0432\u0430\u0442\u0430\u0440 \u043A\u0430\u043D\u0430\u043B\u0430" loading="eager" referrerpolicy="no-referrer">` : '<span aria-hidden="true">\u269C</span>';
  const e2eMode = channel.e2e_mode === "required" ? "\u0412\u043A\u043B\u044E\u0447\u0435\u043D\u043E" : channel.e2e_mode === "pending" ? "\u041E\u0436\u0438\u0434\u0430\u0435\u0442 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438" : "\u0412\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u043E";
  const roleManagement = canManageRoles ? [
    '<section class="rim-cs-card" data-rim-cs-panel="access" hidden><div class="rim-cs-card-heading"><span>\u041F\u0440\u0438\u0433\u043B\u0430\u0441\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0435 \u0441\u0441\u044B\u043B\u043A\u0438</span><small>\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043E\u043C</small></div><p class="rim-cs-hint">\u0421\u043E\u0437\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u0441\u0441\u044B\u043B\u043A\u0438 \u0441 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0435\u043C \u043F\u043E \u0447\u0438\u0441\u043B\u0443 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0439 \u0438 \u0441\u0440\u043E\u043A\u0443 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F. \u0417\u0434\u0435\u0441\u044C \u0436\u0435 \u043C\u043E\u0436\u043D\u043E \u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0438 \u043E\u0442\u0437\u044B\u0432\u0430\u0442\u044C \u0440\u0430\u043D\u0435\u0435 \u0441\u043E\u0437\u0434\u0430\u043D\u043D\u044B\u0435 \u0441\u0441\u044B\u043B\u043A\u0438.</p>',
    '<button class="rim-cs-action-row" type="button" data-rim-cs-action="create-invite"><span class="rim-cs-action-icon">\u2197</span><span><b>\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443-\u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435</b><small>\u041D\u0430\u0441\u0442\u0440\u0430\u0438\u0432\u0430\u0435\u043C\u044B\u0439 \u043B\u0438\u043C\u0438\u0442 \u0438 \u0441\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F</small></span><span class="rim-cs-chevron">\u203A</span></button>',
    '<div id="rimChannelSettingsInvites" class="rim-cs-data-list" role="status">\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F\u2026</div></section>',
    '<section class="rim-cs-card" data-rim-cs-panel="access" hidden><div class="rim-cs-card-heading"><span>\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B \u0438 \u0440\u043E\u043B\u0438</span><small>\u041D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u0435 \u0440\u043E\u043B\u0438 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0443</small></div>',
    '<label for="rimChannelRoleUsername">Username \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430</label><input id="rimChannelRoleUsername" class="field" maxlength="32" placeholder="@username" autocomplete="off" autocapitalize="none" spellcheck="false">',
    `<label for="rimChannelRoleSelect">\u0420\u043E\u043B\u044C \u0432 \u043A\u0430\u043D\u0430\u043B\u0435</label><select id="rimChannelRoleSelect" class="field"><option value="${CHANNEL_MEMBER_ROLES.ADMIN}">\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440</option><option value="${CHANNEL_MEMBER_ROLES.MODERATOR}">\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440</option><option value="${CHANNEL_MEMBER_ROLES.SUBSCRIBER}">\u041F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A</option></select>`,
    '<button class="action-btn rim-cs-primary-action" type="button" data-rim-cs-action="set-role">\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C \u0440\u043E\u043B\u044C</button><p class="rim-cs-hint">\u041D\u0430\u0437\u043D\u0430\u0447\u0430\u0442\u044C \u0440\u043E\u043B\u0438 \u043C\u043E\u0436\u0435\u0442 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u043A\u0430\u043D\u0430\u043B\u0430. \u0412\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u0437\u0430\u0449\u0438\u0449\u0451\u043D \u043E\u0442 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0439 \u0440\u043E\u043B\u0438.</p></section>'
  ].join("") : "";
  const telegramBridgeManagement = canManageTelegramBridge ? `
    <section class="rim-cs-card rim-cs-telegram-bridge" data-rim-cs-panel="integrations" hidden>
      <div class="rim-cs-card-heading"><span>\u0421\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F \u0441 Telegram</span><small>RIM \u2194 Telegram</small></div>
      <p class="rim-cs-hint">\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0438\u0440\u0443\u044E\u0442\u0441\u044F \u0432 \u043E\u0431\u0435 \u0441\u0442\u043E\u0440\u043E\u043D\u044B: Telegram \u2192 RIM \u0438 \u043D\u043E\u0432\u044B\u0435 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 RIM \u2192 Telegram. \u0411\u043E\u0442 \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u043C Telegram-\u043A\u0430\u043D\u0430\u043B\u0430.</p>
      <label for="rimTelegramBridgeSource">Username \u0438\u043B\u0438 ID Telegram-\u043A\u0430\u043D\u0430\u043B\u0430</label>
      <input id="rimTelegramBridgeSource" class="field" maxlength="256" placeholder="@channelname, t.me/channelname \u0438\u043B\u0438 -100\u2026" autocomplete="off" autocapitalize="none" spellcheck="false">
      <button class="action-btn rim-cs-primary-action" type="button" data-rim-cs-action="telegram-bridge-create">\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C Telegram-\u043A\u0430\u043D\u0430\u043B</button>
      <div id="rimTelegramBridgeList" class="rim-cs-data-list" role="status">\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F\u2026</div>
    </section>` : "";
  return `<div class="rim-channel-settings rim-cs-telegram" data-channel-settings="${id}">
    <header class="rim-cs-header"><div><span class="rim-cs-eyebrow">\u0423\u041F\u0420\u0410\u0412\u041B\u0415\u041D\u0418\u0415 \u041A\u0410\u041D\u0410\u041B\u041E\u041C</span><h2 class="modal-title">\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043A\u0430\u043D\u0430\u043B\u0430</h2><p>\u041F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B, \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u0438 \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F\u043C\u0438</p></div><span class="rim-cs-header-icon" aria-hidden="true">\u2699</span><button class="rim-cs-close" type="button" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043A\u0430\u043D\u0430\u043B\u0430" data-rim-cs-action="close">\xD7</button></header>
    <nav class="rim-cs-tabs" role="tablist" aria-label="\u0420\u0430\u0437\u0434\u0435\u043B\u044B \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A \u043A\u0430\u043D\u0430\u043B\u0430">
      <button type="button" role="tab" class="is-active" aria-selected="true" tabindex="0" data-rim-cs-tab="general">\u041E\u0431\u0449\u0435\u0435</button>
      <button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="members">\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438</button>
      ${canManageRoles ? '<button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="access">\u0414\u043E\u0441\u0442\u0443\u043F \u0438 \u0440\u043E\u043B\u0438</button>' : ""}
      <button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="moderation">\u041C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u044F</button>
      ${canManageTelegramBridge ? '<button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="integrations">\u0418\u043D\u0442\u0435\u0433\u0440\u0430\u0446\u0438\u0438</button>' : ""}
      <button type="button" role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="security">\u0417\u0430\u0449\u0438\u0442\u0430</button>
    </nav>
    <section class="rim-cs-profile" data-rim-cs-panel="general"><div class="rim-cs-avatar" aria-label="\u0410\u0432\u0430\u0442\u0430\u0440 \u043A\u0430\u043D\u0430\u043B\u0430">${avatarMarkup}</div><div class="rim-cs-profile-copy"><b>${title}</b><span>${channel.is_public ? "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439 \u043A\u0430\u043D\u0430\u043B" : "\u0427\u0430\u0441\u0442\u043D\u044B\u0439 \u043A\u0430\u043D\u0430\u043B"}</span><small>${username ? "@" + username : "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u0430\u044F \u0441\u0441\u044B\u043B\u043A\u0430 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D\u0430"}</small></div><button class="action-btn" type="button" data-rim-cs-action="pick-avatar">\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0444\u043E\u0442\u043E</button><input id="rimChannelAvatarFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-rim-cs-action="upload-avatar"></section>
    <section class="rim-cs-card" data-rim-cs-panel="general"><div class="rim-cs-card-heading"><span>\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u0438\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F</span><small>\u0412\u0438\u0434\u043D\u0430 \u043F\u043E\u0441\u0435\u0442\u0438\u0442\u0435\u043B\u044F\u043C \u043A\u0430\u043D\u0430\u043B\u0430</small></div>
      <label for="rimChTitle">\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430</label><input id="rimChTitle" class="field" maxlength="80" required value="${title}" autocomplete="off">
      <label for="rimChDesc">\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435</label><textarea id="rimChDesc" class="field" rows="3" maxlength="1000">${description}</textarea><div class="rim-cs-hint">\u0414\u043E 1000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.</div>
      <label for="rimChUsername">\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u0430\u044F \u0441\u0441\u044B\u043B\u043A\u0430</label><div class="rim-cs-handle"><span>t.me/</span><input id="rimChUsername" class="field" maxlength="32" value="${username}" placeholder="\u0438\u043C\u044F_\u043A\u0430\u043D\u0430\u043B\u0430" autocomplete="off" autocapitalize="none" spellcheck="false"></div>
      <p class="rim-cs-hint">3\u201332 \u0441\u0438\u043C\u0432\u043E\u043B\u0430: \u043B\u0430\u0442\u0438\u043D\u0441\u043A\u0438\u0435 \u0431\u0443\u043A\u0432\u044B, \u0446\u0438\u0444\u0440\u044B \u0438 \u043F\u043E\u0434\u0447\u0451\u0440\u043A\u0438\u0432\u0430\u043D\u0438\u0435. \u041E\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u043F\u0443\u0441\u0442\u044B\u043C, \u0447\u0442\u043E\u0431\u044B \u0443\u0431\u0440\u0430\u0442\u044C \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439 \u0430\u0434\u0440\u0435\u0441.</p></section>
    <section class="rim-cs-card" data-rim-cs-panel="general"><div class="rim-cs-card-heading"><span>\u0422\u0438\u043F \u043A\u0430\u043D\u0430\u043B\u0430</span><small>\u041A\u0442\u043E \u043C\u043E\u0436\u0435\u0442 \u043D\u0430\u0439\u0442\u0438 \u043A\u0430\u043D\u0430\u043B</small></div>
      <label class="rim-cs-choice"><input id="rimChPublic" type="radio" name="rimChPublic" value="true" ${channel.is_public ? "checked" : ""}><span><b>\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439</b><small>\u041A\u0430\u043D\u0430\u043B \u043C\u043E\u0436\u043D\u043E \u043D\u0430\u0439\u0442\u0438 \u043F\u043E \u0441\u0441\u044B\u043B\u043A\u0435 \u0438 \u0432 \u043F\u043E\u0438\u0441\u043A\u0435.</small></span></label>
      <label class="rim-cs-choice"><input type="radio" name="rimChPublic" value="false" ${!channel.is_public ? "checked" : ""}><span><b>\u0427\u0430\u0441\u0442\u043D\u044B\u0439</b><small>\u0414\u043E\u0441\u0442\u0443\u043F \u043F\u0440\u0435\u0434\u043E\u0441\u0442\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0447\u0435\u0440\u0435\u0437 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435.</small></span></label>
      <div class="rim-cs-card-heading rim-cs-discussion-heading"><span>\u041E\u0431\u0441\u0443\u0436\u0434\u0435\u043D\u0438\u0435</span><small>\u0421\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u0439 \u0433\u0440\u0443\u043F\u043F\u043E\u0432\u043E\u0439 \u0447\u0430\u0442</small></div><select id="rimChGroup" class="field" disabled><option value="">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0433\u0440\u0443\u043F\u043F\u2026</option></select>
      <p class="rim-cs-hint">\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D\u043D\u0430\u044F \u0433\u0440\u0443\u043F\u043F\u0430 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F \u0434\u043B\u044F \u043E\u0431\u0441\u0443\u0436\u0434\u0435\u043D\u0438\u0439 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0439.</p></section>
    ${roleManagement}
    ${telegramBridgeManagement}
    <section class="rim-cs-card" data-rim-cs-panel="members" hidden><div class="rim-cs-card-heading"><span>\u041F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u0438</span><small>\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0430\u0443\u0434\u0438\u0442\u043E\u0440\u0438\u0435\u0439</small></div><div id="rimChannelSettingsMembers" class="rim-cs-data-list" role="status">\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C \u043F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u043E\u0432\u2026</div></section>
    <section class="rim-cs-card" data-rim-cs-panel="moderation" hidden><div class="rim-cs-card-heading"><span>\u041E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F \u0438 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438</span><small>\u041C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u044F \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432</small></div><div id="rimChannelSettingsModeration" class="rim-cs-data-list" role="status">\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F\u2026</div><p class="rim-cs-hint">\u041C\u0443\u0442 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u0432\u0430\u0435\u0442 \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438; \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0441\u043D\u0438\u043C\u0430\u0435\u0442 \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0443; \u0431\u0430\u043D \u0431\u043B\u043E\u043A\u0438\u0440\u0443\u0435\u0442 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u0443\u044E \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0443.</p></section>
    <section class="rim-cs-card rim-cs-security-card" data-rim-cs-panel="security" hidden><div class="rim-cs-card-heading"><span>\u041A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C</span><small>\u0417\u0430\u0449\u0438\u0442\u0430 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u043C\u043E\u0433\u043E</small></div><div class="rim-cs-security-row"><span>\u0421\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435</span><b>${e2eMode}</b></div><p class="rim-cs-hint">\u0420\u0435\u0436\u0438\u043C E2E \u0443\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u044B\u043C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u043C \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u043E\u043C. \u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043D\u0435 \u043F\u043E\u0437\u0432\u043E\u043B\u044F\u044E\u0442 \u043E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435.</p></section>
    <footer class="rim-cs-footer"><button class="primary-btn" type="button" data-rim-cs-action="save">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F</button></footer>
  </div>`;
}
function renderChannelMembers(members, channel) {
  const rows = Array.isArray(members) ? members : [];
  const admins = rows.filter((member) => member.role === CHANNEL_MEMBER_ROLES.ADMIN).length;
  const moderators = rows.filter((member) => member.role === CHANNEL_MEMBER_ROLES.MODERATOR).length;
  const subscribers = rows.filter((member) => member.role === CHANNEL_MEMBER_ROLES.SUBSCRIBER).length;
  const summary = `<div class="rim-cs-member-stats" aria-label="\u0421\u043E\u0441\u0442\u0430\u0432 \u043A\u0430\u043D\u0430\u043B\u0430">
    <div><b>${rows.length.toLocaleString("ru-RU")}</b><span>\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432</span></div>
    <div><b>${admins.toLocaleString("ru-RU")}</b><span>\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u0432</span></div>
    <div><b>${moderators.toLocaleString("ru-RU")}</b><span>\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440\u043E\u0432</span></div>
    <div><b>${subscribers.toLocaleString("ru-RU")}</b><span>\u041F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u043E\u0432</span></div>
  </div>
  <div class="rim-cs-member-tools">
    <label class="rim-cs-member-search" for="rimChannelMemberSearch"><span aria-hidden="true">\u2315</span><input id="rimChannelMemberSearch" type="search" placeholder="\u0418\u043C\u044F \u0438\u043B\u0438 @username" autocomplete="off" aria-label="\u041F\u043E\u0438\u0441\u043A \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432"></label>
    <select id="rimChannelMemberRoleFilter" class="field" aria-label="\u0424\u0438\u043B\u044C\u0442\u0440 \u043F\u043E \u0440\u043E\u043B\u0438">
      <option value="all">\u0412\u0441\u0435 \u0440\u043E\u043B\u0438</option><option value="${CHANNEL_MEMBER_ROLES.ADMIN}">\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B</option><option value="${CHANNEL_MEMBER_ROLES.MODERATOR}">\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440\u044B</option><option value="${CHANNEL_MEMBER_ROLES.SUBSCRIBER}">\u041F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u0438</option>
    </select>
  </div>
  <p class="rim-cs-member-result" id="rimChannelMemberResult" aria-live="polite">${rows.length ? `\u041F\u043E\u043A\u0430\u0437\u0430\u043D\u043E: ${rows.length}` : "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442."}</p>`;
  if (!rows.length) return summary + '<div class="rim-cs-member-empty"><b>\u041F\u043E\u043A\u0430 \u043D\u0438\u043A\u043E\u0433\u043E \u043D\u0435\u0442</b><span>\u041F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u0438 \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u0437\u0434\u0435\u0441\u044C \u043F\u043E\u0441\u043B\u0435 \u0432\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u044F \u0432 \u043A\u0430\u043D\u0430\u043B.</span></div>';
  const items = rows.map((member) => {
    const profile = member.profile || {};
    const rawName = profile.display_name || profile.username || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A";
    const rawUsername = profile.username || "";
    const name = escapeHtml(rawName);
    const username = escapeHtml(rawUsername || "\u2014");
    const isOwner = String(member.user_id) === String(channel.owner_id);
    const roleValue = isOwner ? "owner" : Object.values(CHANNEL_MEMBER_ROLES).some((role2) => role2 === member.role) ? member.role : CHANNEL_MEMBER_ROLES.SUBSCRIBER;
    const roleLabel = isOwner ? "\u0412\u043B\u0430\u0434\u0435\u043B\u0435\u0446" : roleValue === CHANNEL_MEMBER_ROLES.ADMIN ? "\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440" : roleValue === CHANNEL_MEMBER_ROLES.MODERATOR ? "\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440" : "\u041F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A";
    const role = escapeHtml(roleLabel);
    const searchText = escapeHtml(`${rawName} ${rawUsername} ${member.user_id || ""} ${roleLabel}`.toLocaleLowerCase("ru-RU"));
    const roleBadge = isOwner ? `<span class="rim-cs-owner-badge">${role}</span>` : `<span class="rim-cs-role-badge is-${roleValue}">${role}</span>`;
    const actions = isOwner ? "" : `<div class="rim-channel-member-actions">
          <button class="action-btn" type="button" aria-label="\u041E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u0442\u044C \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0443 ${name}" data-rim-cs-action="moderate" data-channel-id="${escapeHtml(channel.id)}" data-user-id="${escapeHtml(member.user_id)}" data-mod-action="mute">\u041E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u0442\u044C</button>
          <button class="action-btn" type="button" aria-label="\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430 ${name}" data-rim-cs-action="moderate" data-channel-id="${escapeHtml(channel.id)}" data-user-id="${escapeHtml(member.user_id)}" data-mod-action="kick">\u0423\u0434\u0430\u043B\u0438\u0442\u044C</button>
          <button class="action-btn danger-btn" type="button" aria-label="\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430 ${name}" data-rim-cs-action="moderate" data-channel-id="${escapeHtml(channel.id)}" data-user-id="${escapeHtml(member.user_id)}" data-mod-action="ban">\u0411\u0430\u043D</button>
        </div>`;
    return `<div class="rim-channel-member rim-cs-member-row" data-search="${searchText}" data-role="${roleValue}">
      <div class="rim-cs-member-identity"><span class="rim-cs-member-avatar" aria-hidden="true">${escapeHtml(String(rawName).trim().slice(0, 1).toUpperCase() || "\u2022")}</span><span class="rim-cs-member-copy"><b>${name}</b><span>@${username}</span></span>${roleBadge}</div>${actions}
    </div>`;
  }).join("");
  return summary + '<div class="rim-cs-member-list">' + items + '</div><div class="rim-cs-member-empty" data-rim-cs-no-members hidden><b>\u041D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E</b><span>\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u0435 \u0437\u0430\u043F\u0440\u043E\u0441 \u0438\u043B\u0438 \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0434\u0440\u0443\u0433\u0443\u044E \u0440\u043E\u043B\u044C.</span></div>';
}
function renderChannelModeration(rows, channelId, error) {
  if (error) return `<div class="notice">${escapeHtml(error.message || error)}</div>`;
  if (!rows?.length) return '<p class="feature-small">\u0410\u043A\u0442\u0438\u0432\u043D\u044B\u0445 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0439 \u043D\u0435\u0442.</p>';
  return rows.map((row) => {
    const label = row.action === "ban" ? "\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D" : "\u041E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D \u0432 \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u044F\u0445";
    const undo = row.action === "ban" ? "unban" : "unmute";
    return `<div class="rim-channel-member">
      <div><b>${escapeHtml(label)}</b><div class="feature-small">${escapeHtml(row.user_id)} \xB7 ${formatWhen(row.expires_at)}</div></div>
      <button class="action-btn" type="button" data-rim-cs-action="unrestrict" data-channel-id="${escapeHtml(channelId)}" data-user-id="${escapeHtml(row.user_id)}" data-mod-action="${escapeHtml(undo)}">\u0421\u043D\u044F\u0442\u044C</button>
    </div>`;
  }).join("");
}
function renderGroupOptions(groups, selectedId, groupsError) {
  let html = '<option value="">\u041D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D\u0430</option>';
  for (const group of groups || []) {
    const selected = String(group.id) === String(selectedId) ? "selected" : "";
    html += `<option value="${escapeHtml(group.id)}" ${selected}>${escapeHtml(group.title || "\u0413\u0440\u0443\u043F\u043F\u0430")}</option>`;
  }
  if (groupsError) html += "<option disabled>\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u044B</option>";
  return html;
}
function renderChannelInvites(rows, channelId, error) {
  if (error) return `<div class="notice">${escapeHtml(error.message || error)}</div>`;
  if (!rows?.length) return '<p class="feature-small">\u041F\u0440\u0438\u0433\u043B\u0430\u0441\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0445 \u0441\u0441\u044B\u043B\u043E\u043A \u043F\u043E\u043A\u0430 \u043D\u0435\u0442.</p>';
  return rows.map((row) => {
    const expiryTime = row.expires_at ? new Date(row.expires_at).getTime() : null;
    const expired = expiryTime !== null && (!Number.isFinite(expiryTime) || expiryTime <= Date.now());
    const status = row.revoked ? "\u041E\u0442\u043E\u0437\u0432\u0430\u043D\u0430" : expired ? "\u0418\u0441\u0442\u0435\u043A\u043B\u0430 \u0438\u043B\u0438 \u043D\u0435\u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0442\u0435\u043B\u044C\u043D\u0430" : "\u0410\u043A\u0442\u0438\u0432\u043D\u0430";
    const usage = row.max_uses == null ? String(row.uses_count || 0) : `${row.uses_count || 0} / ${row.max_uses}`;
    const revoke = row.revoked || expired ? "" : `<button class="action-btn danger-btn" type="button" data-rim-cs-action="revoke-invite" data-invite-id="${escapeHtml(row.id)}">\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C</button>`;
    return `<div class="rim-channel-member"><div><b>${escapeHtml(row.invite_code || "\u041A\u043E\u0434 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D")}</b><div class="feature-small">${escapeHtml(status)} \xB7 \u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043E: ${escapeHtml(usage)} \xB7 ${escapeHtml(formatWhen(row.expires_at))}</div></div><div class="rim-channel-member-actions"><button class="action-btn" type="button" data-rim-cs-action="copy-invite" data-invite-code="${escapeHtml(row.invite_code || "")}">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C</button>${revoke}</div></div>`;
  }).join("");
}
export {
  renderChannelInvites,
  renderChannelMembers,
  renderChannelModeration,
  renderChannelSettingsShell,
  renderGroupOptions
};
