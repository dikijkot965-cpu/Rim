/**
 * Composition root: social actions — direct chat lookup, reports, forward.
 */
import { DirectChatService } from '../application/direct-chat-service.js';
import { ReportService } from '../application/report-service.js';
import { ForwardMessageService } from '../application/forward-message-service.js';
import { bindOwnedGlobal } from '../core/global-lease.js';

/**
 * @param {object} deps
 */
export function bindSocialSurface({
  client,
  e2eScopeRepository = null,
  getUser,
  getMessages,
  getConversations,
  getActiveConversation,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const doc = documentRef;
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };

  const directChat = new DirectChatService({
    client,
    getUser,
    notify,
    showProfile: profile => {
      if (typeof win.showUserProfile === 'function') return win.showUserProfile(profile);
      const name = profile.display_name || profile.username || 'Пользователь';
      const esc = (v) => String(v ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[ch]);
      win.showModal?.(`<h2 class="modal-title">Профиль пользователя</h2>
      <div class="profile-block"><div class="avatar profile-avatar">${profile.avatar_url ? `<img src="${esc(profile.avatar_url)}">` : esc(String(name).slice(0, 1))}</div>
      <div><strong>${esc(name)}</strong><div class="muted">@${esc(profile.username || '')}</div></div></div>
      <p>${esc(profile.bio || 'Пользователь пока не добавил описание.')}</p>
      <div class="modal-actions"><button class="action-btn" onclick="closeModal()">Закрыть</button>
      <button class="primary-btn" onclick="closeModal();startChatWith('${esc(profile.id)}')">Написать</button>
      <button class="action-btn" onclick="closeModal();startSecretChatWith('${esc(profile.id)}')">Секретный чат E2E</button></div>`);
    },
    reloadConversations: async () => { await win.loadConversations?.(); },
    openConversation: async id => { await win.openConversation?.(id); },
    logger
  });
  container?.value?.('directChat', directChat);
  const showUserProfile = async profile => {
    if (typeof win.openUserProfile === 'function' && profile?.id) return win.openUserProfile(profile.id);
    const name = profile?.display_name || profile?.username || 'Пользователь';
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
    let birthdayMarkup = '';
    if (profile?.id && client?.rpc) {
      try {
        const { data, error } = await client.rpc('rim_get_profile_birthday', { p_user_id: profile.id });
        if (!error && typeof data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data)) {
          const birthday = new Date(data + 'T00:00:00');
          if (!Number.isNaN(birthday.getTime())) {
            birthdayMarkup = '<p class="feature-small">Дата рождения: ' + esc(birthday.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })) + '</p>';
          }
        }
      } catch (error) {
        logger?.warn?.('profile.birthday.visibility_lookup_failed', { message: error?.message || String(error) });
      }
    }
    win.showModal?.(`<h2 class="modal-title">Профиль пользователя</h2>
      <div class="profile-block"><div class="avatar profile-avatar">${profile?.avatar_url ? `<img src="${esc(profile.avatar_url)}">` : esc(String(name).slice(0, 1))}</div>
      <div><strong>${esc(name)}</strong><div class="muted">@${esc(profile?.username || '')}</div></div></div>
      <p>${esc(profile?.bio || 'Пользователь пока не добавил описание.')}</p>
      ${birthdayMarkup}
      <div class="modal-actions"><button class="action-btn" onclick="closeModal()">Закрыть</button>
      <button class="primary-btn" onclick="closeModal();startChatWith('${esc(profile?.id)}')">Написать</button>
      <button class="action-btn" onclick="closeModal();startSecretChatWith('${esc(profile?.id)}')">Секретный чат E2E</button><button class="action-btn" onclick="closeModal();rimOpenAddUserToGroup('${esc(profile?.id)}','${esc(profile?.username || '')}')">Добавить в группу</button></div>`);
  };
  bindGlobal('showUserProfile', showUserProfile);
  const findUserByName = async username => {
    const result = await directChat.findByUsername(username);
    if (!result.ok) notify?.(result.error?.message || 'Пользователь не найден.');
    return result;
  };
  bindGlobal('findUserByName', findUserByName);
  const rimOpenAddUserToGroup = async (userId, username) => {
    const groups = (getConversations?.() || []).filter(row => row?.type === 'group');
    if (!groups.length) { notify?.('Сначала создайте группу или вступите в существующую.'); return null; }
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    const rows = groups.map(group => '<button type="button" class="rim-search-result-card" style="width:100%;color:var(--text)" onclick="rimGroupAddMember(\'' + esc(group.id) + '\',\'' + esc(username) + '\')"><span class="grow"><b>' + esc(group.title || 'Группа') + '</b><small class="rim-update-muted">Добавить @' + esc(username) + '</small></span><span>›</span></button>').join('');
    win.showModal?.('<h2 class="modal-title">Добавить пользователя в группу</h2><p class="feature-small">Права администратора проверяются на сервере.</p>' + rows + '<button class="action-btn" style="width:100%;margin-top:10px" onclick="closeModal()">Отмена</button>');
    return { userId, username };
  };
  bindGlobal('rimOpenAddUserToGroup', rimOpenAddUserToGroup);
  const startChatWith = async userId => {
    const result = await directChat.startWith(userId);
    if (!result.ok) notify?.(result.error?.message || 'Не удалось начать чат.');
    return result;
  };
  bindGlobal('startChatWith', startChatWith);
  const startSecretChatWith = async userId => {
    const result = await directChat.startSecretWith(userId);
    if (!result.ok) notify?.(result.error?.message || 'Не удалось создать секретный чат.');
    else notify?.('Секретный чат создан. Сквозное шифрование включается автоматически; проверка личности собеседника доступна отдельно.');
    return result;
  };
  bindGlobal('startSecretChatWith', startSecretChatWith);
  const secretDirectPickerRoot = doc?.getElementById?.('modalRoot');
  const openSecretDirectPicker = () => {
    if (typeof win.showModal !== 'function') { notify?.('Модуль окон ещё не готов.'); return false; }
    return win.showModal(
      '<h2 class="modal-title">Новый секретный чат</h2>' +
      '<p class="feature-small">Найди пользователя по username. Чат создаётся сразу, без подтверждения собеседника.</p>' +
      '<label class="field-label" for="rimSecretDirectUsername">Username пользователя</label>' +
      '<input class="field" id="rimSecretDirectUsername" maxlength="64" autocomplete="off" placeholder="@username">' +
      '<button class="primary-btn" type="button" style="width:100%;margin-top:10px" data-rim-secret-direct-search>Найти пользователя</button>' +
      '<button class="action-btn" type="button" style="width:100%;margin-top:8px" data-rim-secret-direct-cancel>Отмена</button>'
    );
  };
  const lookupSecretDirectUser = async button => {
    const input = doc?.getElementById?.('rimSecretDirectUsername');
    const username = String(input?.value || '').trim();
    if (!username) { notify?.('Укажи username пользователя.'); input?.focus?.(); return; }
    if (button) { button.disabled = true; button.setAttribute?.('aria-busy', 'true'); }
    try {
      const result = await directChat.findByUsername(username);
      if (!result.ok) notify?.(result.error?.message || 'Пользователь не найден.');
    } finally {
      if (button?.isConnected) { button.disabled = false; button.removeAttribute?.('aria-busy'); }
    }
  };
  const handleSecretDirectPickerClick = event => {
    const find = event.target?.closest?.('[data-rim-secret-direct-search]');
    if (find && secretDirectPickerRoot?.contains?.(find)) { event.preventDefault?.(); void lookupSecretDirectUser(find); return; }
    const cancel = event.target?.closest?.('[data-rim-secret-direct-cancel]');
    if (cancel && secretDirectPickerRoot?.contains?.(cancel)) { event.preventDefault?.(); win.closeModal?.(); }
  };
  const handleSecretDirectPickerKeydown = event => {
    if (event.target?.id !== 'rimSecretDirectUsername' || event.key !== 'Enter') return;
    event.preventDefault?.();
    const button = secretDirectPickerRoot?.querySelector?.('[data-rim-secret-direct-search]');
    if (button) void lookupSecretDirectUser(button);
  };
  secretDirectPickerRoot?.addEventListener?.('click', handleSecretDirectPickerClick);
  secretDirectPickerRoot?.addEventListener?.('keydown', handleSecretDirectPickerKeydown);
  bindGlobal('newSecretDirectChat', openSecretDirectPicker);

  const reportService = new ReportService({
    client,
    getUser,
    notify,
    logger
  });
  container?.value?.('reports', reportService);
  bindGlobal('__RIM_REPORTS_OWNED', true);
  const openReportForm = (prefill = {}) => reportService.openForm(prefill);
  const submitReport = async () => {
    const result = await reportService.submitFromDom();
    if (!result.ok) notify?.(result.error?.message || 'Не удалось отправить жалобу');
    return result;
  };
  const submitStructuredReport = async (type, messageId, conversationId, channelId, commentId) => {
    const details = doc.getElementById('rimReportDetails')?.value;
    const reason = doc.getElementById('rimReportReason')?.value;
    const result = await reportService.submitStructured({
      type, messageId, conversationId, channelId, commentId, reason, details
    });
    if (!result.ok) notify?.(result.error?.message || 'Не удалось отправить жалобу');
    return result;
  };
  bindGlobal('openReportForm', openReportForm);
  bindGlobal('submitReport', submitReport);
  bindGlobal('rimSubmitReport', submitStructuredReport);

  const forwardMessages = new ForwardMessageService({
    client,
    e2eScopeRepository,
    getUser,
    getMessages,
    getConversations,
    getActiveConversation,
    notify,
    reloadMessages: async () => { await win.loadMessages?.(); },
    logger
  });
  container?.value?.('forwardMessages', forwardMessages);
  bindGlobal('__RIM_FORWARD_OWNED', true);
  const rimForwardChoose = id => forwardMessages.chooseTarget(id);
  const rimForwardMessage = async (id, targetId, hideSender, caption = '') => {
    // The modal controller supplies both options explicitly. Keep the DOM
    // fallback for legacy callers that still invoke this route with two args.
    const hide = typeof hideSender === 'boolean'
      ? hideSender
      : doc.getElementById('rimForwardHideSender')?.checked === true;
    const result = await forwardMessages.forward(id, targetId, hide, String(caption || ''));
    // ForwardMessageService already notifies, closes modal, and reloads when active.
    if (!result.ok) notify?.('Не удалось переслать: ' + (result.error?.message || result.error));
    return result;
  };
  const rimDoForward = (id, conversationId, hideSender = false, caption = '') =>
    forwardMessages.forward(id, conversationId, hideSender, String(caption || ''));
  bindGlobal('rimForwardChoose', rimForwardChoose);
  bindGlobal('rimForwardMessage', rimForwardMessage);
  bindGlobal('rimDoForward', rimDoForward);
  bindGlobal('rimForward', rimForwardChoose);
  lifecycle?.add?.(() => {
    secretDirectPickerRoot?.removeEventListener?.('click', handleSecretDirectPickerClick);
    secretDirectPickerRoot?.removeEventListener?.('keydown', handleSecretDirectPickerKeydown);
    reportService.dispose();
    forwardMessages.dispose();
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });

  logger?.info?.('composition.socialSurface.bound', {});
  return { directChat, reportService, forwardMessages };
}
