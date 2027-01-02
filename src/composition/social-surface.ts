/**
 * Composition root: typed social actions — direct chat lookup, reports and forwarding.
 */
import { DirectChatService } from '../application/direct-chat-service.js';
import { ReportService } from '../application/report-service.js';
import { ForwardMessageService } from '../application/forward-message-service.js';
import { bindOwnedGlobal, type GlobalLeaseTarget } from '../core/global-lease.ts';

import type {
  ChatServiceClient,
  ChatServiceLogger,
  ChatServiceProfile,
  ChatServiceUser
} from '../domain/chat-service-contracts.ts';
import type {
  ReportClient,
  ReportLogger,
  ReportReason,
  ReportType,
  ReportUser,
  ReportWindow
} from '../application/report-service-contracts.ts';
import type {
  ForwardClient,
  ForwardConversation,
  ForwardE2EScopeRepository,
  ForwardLogger,
  ForwardMessage,
  ForwardUser,
  ForwardWindow
} from '../application/forward-message-service.ts';

export type SocialSurfaceUser = ChatServiceUser & ReportUser & ForwardUser;
export type SocialSurfaceProfile = ChatServiceProfile;
export type SocialSurfaceConversation = ForwardConversation;
export type SocialSurfaceMessage = ForwardMessage;
export type SocialSurfaceClient = ChatServiceClient & ReportClient & ForwardClient;
export interface SocialSurfaceLogger extends ChatServiceLogger, ReportLogger, ForwardLogger {
  info?(event: string, details?: Record<string, unknown>): void;
}

export interface SocialSurfaceContainer {
  value?(token: string, value: unknown): unknown;
}

export interface SocialSurfaceLifecycle {
  add?(dispose: () => void): unknown;
}

export interface SocialSurfaceWindow extends GlobalLeaseTarget, ForwardWindow, ReportWindow {
  showUserProfile?: (profile: SocialSurfaceProfile) => unknown;
  openUserProfile?: (userId: string | number) => unknown;
  loadConversations?: () => unknown | PromiseLike<unknown>;
  openConversation?: (conversationId: string | number) => unknown | PromiseLike<unknown>;
  loadMessages?: () => unknown | PromiseLike<unknown>;
  rimGroupAddMember?: (groupId: string | number, username: string) => unknown;
  alert?: (message: string) => unknown;
}

export type SocialSurfaceRouteKey =
  | 'showUserProfile'
  | 'findUserByName'
  | 'rimOpenAddUserToGroup'
  | 'startChatWith'
  | 'startSecretChatWith'
  | 'newSecretDirectChat'
  | '__RIM_REPORTS_OWNED'
  | 'openReportForm'
  | 'submitReport'
  | 'rimSubmitReport'
  | '__RIM_FORWARD_OWNED'
  | 'rimForwardChoose'
  | 'rimForwardMessage'
  | 'rimDoForward'
  | 'rimForward';

export interface BindSocialSurfaceOptions {
  readonly client?: SocialSurfaceClient;
  readonly e2eScopeRepository?: ForwardE2EScopeRepository | null;
  readonly getUser?: () => SocialSurfaceUser | null | undefined;
  readonly getMessages?: () => ForwardMessage[];
  readonly getConversations?: () => ForwardConversation[];
  readonly getActiveConversation?: () => ForwardConversation | null | undefined;
  readonly notify?: (message: string) => void;
  readonly logger?: SocialSurfaceLogger | null;
  readonly container?: SocialSurfaceContainer | null;
  readonly lifecycle?: SocialSurfaceLifecycle | null;
  readonly documentRef?: Document;
  readonly windowRef?: SocialSurfaceWindow;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return String(error ?? '');
}

const htmlEscapes: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, character => htmlEscapes[character] ?? character);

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
  windowRef = globalThis.window as unknown as SocialSurfaceWindow
}: BindSocialSurfaceOptions = {}) {
  const win = windowRef;
  const doc = documentRef;
  const globalCleanups: Array<() => void> = [];
  const bindGlobal = (key: SocialSurfaceRouteKey, handler: unknown): void => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };

  const directChat = new DirectChatService({
    client: client as ChatServiceClient | undefined,
    getUser: getUser ? () => getUser() ?? null : undefined,
    notify,
    showProfile: (profile: SocialSurfaceProfile) => {
      if (typeof win.showUserProfile === 'function') return win.showUserProfile(profile);
      const name = profile.display_name || profile.username || 'Пользователь';
      win.showModal?.(`<h2 class="modal-title">Профиль пользователя</h2>
      <div class="profile-block"><div class="avatar profile-avatar">${profile.avatar_url ? `<img src="${escapeHtml(profile.avatar_url)}">` : escapeHtml(String(name).slice(0, 1))}</div>
      <div><strong>${escapeHtml(name)}</strong><div class="muted">@${escapeHtml(profile.username || '')}</div></div></div>
      <p>${escapeHtml(profile.bio || 'Пользователь пока не добавил описание.')}</p>
      <div class="modal-actions"><button class="action-btn" onclick="closeModal()">Закрыть</button>
      <button class="primary-btn" onclick="closeModal();startChatWith('${escapeHtml(profile.id)}')">Написать</button>
      <button class="action-btn" onclick="closeModal();startSecretChatWith('${escapeHtml(profile.id)}')">Секретный чат E2E</button></div>`);
    },
    reloadConversations: async () => { await win.loadConversations?.(); },
    openConversation: async (id: string | number) => { await win.openConversation?.(id); },
    logger
  });
  container?.value?.('directChat', directChat);

  const showUserProfile = async (profile: SocialSurfaceProfile): Promise<unknown> => {
    if (typeof win.openUserProfile === 'function' && profile?.id) return win.openUserProfile(profile.id);
    const name = profile?.display_name || profile?.username || 'Пользователь';
    let birthdayMarkup = '';
    if (profile?.id && client?.rpc) {
      try {
        const { data, error } = await client.rpc('rim_get_profile_birthday', { p_user_id: profile.id });
        if (!error && typeof data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data)) {
          const birthday = new Date(data + 'T00:00:00');
          if (!Number.isNaN(birthday.getTime())) {
            birthdayMarkup = '<p class="feature-small">Дата рождения: ' + escapeHtml(birthday.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })) + '</p>';
          }
        }
      } catch (error) {
        logger?.warn?.('profile.birthday.visibility_lookup_failed', {
          message: error instanceof Error ? error.message : String(error)
        });
      }
    }
    return win.showModal?.(`<h2 class="modal-title">Профиль пользователя</h2>
      <div class="profile-block"><div class="avatar profile-avatar">${profile?.avatar_url ? `<img src="${escapeHtml(profile.avatar_url)}">` : escapeHtml(String(name).slice(0, 1))}</div>
      <div><strong>${escapeHtml(name)}</strong><div class="muted">@${escapeHtml(profile?.username || '')}</div></div></div>
      <p>${escapeHtml(profile?.bio || 'Пользователь пока не добавил описание.')}</p>
      ${birthdayMarkup}
      <div class="modal-actions"><button class="action-btn" onclick="closeModal()">Закрыть</button>
      <button class="primary-btn" onclick="closeModal();startChatWith('${escapeHtml(profile?.id)}')">Написать</button>
      <button class="action-btn" onclick="closeModal();startSecretChatWith('${escapeHtml(profile?.id)}')">Секретный чат E2E</button><button class="action-btn" onclick="closeModal();rimOpenAddUserToGroup('${escapeHtml(profile?.id)}','${escapeHtml(profile?.username || '')}')">Добавить в группу</button></div>`);
  };
  bindGlobal('showUserProfile', showUserProfile);

  const findUserByName = async (username: string) => {
    const result = await directChat.findByUsername(username);
    if (!result.ok) notify?.(errorMessage(result.error) || 'Пользователь не найден.');
    return result;
  };
  bindGlobal('findUserByName', findUserByName);

  const rimOpenAddUserToGroup = async (userId: string | number, username: string) => {
    const groups = (getConversations?.() || []).filter(row => row?.type === 'group');
    if (!groups.length) {
      notify?.('Сначала создайте группу или вступите в существующую.');
      return null;
    }
    const rows = groups.map(group => '<button type="button" class="rim-search-result-card" style="width:100%;color:var(--text)" onclick="rimGroupAddMember(\'' + escapeHtml(group.id) + '\',\'' + escapeHtml(username) + '\')"><span class="grow"><b>' + escapeHtml(group.title || 'Группа') + '</b><small class="rim-update-muted">Добавить @' + escapeHtml(username) + '</small></span><span>›</span></button>').join('');
    win.showModal?.('<h2 class="modal-title">Добавить пользователя в группу</h2><p class="feature-small">Права администратора проверяются на сервере.</p>' + rows + '<button class="action-btn" style="width:100%;margin-top:10px" onclick="closeModal()">Отмена</button>');
    return { userId, username };
  };
  bindGlobal('rimOpenAddUserToGroup', rimOpenAddUserToGroup);

  const startChatWith = async (userId: string | number) => {
    const result = await directChat.startWith(userId);
    if (!result.ok) notify?.(errorMessage(result.error) || 'Не удалось начать чат.');
    return result;
  };
  bindGlobal('startChatWith', startChatWith);

  const startSecretChatWith = async (userId: string | number) => {
    const result = await directChat.startSecretWith(userId);
    if (!result.ok) notify?.(errorMessage(result.error) || 'Не удалось создать секретный чат.');
    else notify?.('Секретный чат создан. Сквозное шифрование включается автоматически; проверка личности собеседника доступна отдельно.');
    return result;
  };
  bindGlobal('startSecretChatWith', startSecretChatWith);

  const secretDirectPickerRoot = doc?.getElementById?.('modalRoot') || null;
  const openSecretDirectPicker = (): unknown => {
    if (typeof win.showModal !== 'function') {
      notify?.('Модуль окон ещё не готов.');
      return false;
    }
    return win.showModal(
      '<h2 class="modal-title">Новый секретный чат</h2>' +
      '<p class="feature-small">Найди пользователя по username. Чат создаётся сразу, без подтверждения собеседника.</p>' +
      '<label class="field-label" for="rimSecretDirectUsername">Username пользователя</label>' +
      '<input class="field" id="rimSecretDirectUsername" maxlength="64" autocomplete="off" placeholder="@username">' +
      '<button class="primary-btn" type="button" style="width:100%;margin-top:10px" data-rim-secret-direct-search>Найти пользователя</button>' +
      '<button class="action-btn" type="button" style="width:100%;margin-top:8px" data-rim-secret-direct-cancel>Отмена</button>'
    );
  };

  const lookupSecretDirectUser = async (button?: HTMLButtonElement | null): Promise<void> => {
    const input = doc?.getElementById?.('rimSecretDirectUsername') as HTMLInputElement | null | undefined;
    const username = String(input?.value || '').trim();
    if (!username) {
      notify?.('Укажи username пользователя.');
      input?.focus?.();
      return;
    }
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    try {
      const result = await directChat.findByUsername(username);
      if (!result.ok) notify?.(errorMessage(result.error) || 'Пользователь не найден.');
    } finally {
      if (button?.isConnected) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  };

  const handleSecretDirectPickerClick = (event: MouseEvent): void => {
    const target = event.target as Element | null;
    const find = target?.closest?.('[data-rim-secret-direct-search]');
    if (find && secretDirectPickerRoot?.contains?.(find)) {
      event.preventDefault();
      void lookupSecretDirectUser(find as HTMLButtonElement);
      return;
    }
    const cancel = target?.closest?.('[data-rim-secret-direct-cancel]');
    if (cancel && secretDirectPickerRoot?.contains?.(cancel)) {
      event.preventDefault();
      win.closeModal?.();
    }
  };

  const handleSecretDirectPickerKeydown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLInputElement | null;
    if (target?.id !== 'rimSecretDirectUsername' || event.key !== 'Enter') return;
    event.preventDefault();
    const button = secretDirectPickerRoot?.querySelector<HTMLButtonElement>('[data-rim-secret-direct-search]');
    if (button) void lookupSecretDirectUser(button);
  };

  secretDirectPickerRoot?.addEventListener?.('click', handleSecretDirectPickerClick);
  secretDirectPickerRoot?.addEventListener?.('keydown', handleSecretDirectPickerKeydown);
  bindGlobal('newSecretDirectChat', openSecretDirectPicker);

  const reportService = new ReportService({
    client: client as ReportClient | undefined,
    getUser: getUser as (() => ReportUser | null | undefined) | undefined,
    notify,
    logger
  });
  container?.value?.('reports', reportService);
  bindGlobal('__RIM_REPORTS_OWNED', true);

  const openReportForm = (prefill: Record<string, unknown> = {}) => reportService.openForm(prefill);
  const submitReport = async () => {
    const result = await reportService.submitFromDom();
    if (!result.ok) notify?.(errorMessage(result.error) || 'Не удалось отправить жалобу');
    return result;
  };
  const submitStructuredReport = async (
    type: ReportType,
    messageId?: string | number | null,
    conversationId?: string | number | null,
    channelId?: string | number | null,
    commentId?: string | number | null
  ) => {
    const details = (doc.getElementById('rimReportDetails') as HTMLTextAreaElement | null)?.value;
    const reason = (doc.getElementById('rimReportReason') as HTMLSelectElement | null)?.value as ReportReason | undefined;
    const result = await reportService.submitStructured({
      type, messageId, conversationId, channelId, commentId, reason, details
    });
    if (!result.ok) notify?.(errorMessage(result.error) || 'Не удалось отправить жалобу');
    return result;
  };
  bindGlobal('openReportForm', openReportForm);
  bindGlobal('submitReport', submitReport);
  bindGlobal('rimSubmitReport', submitStructuredReport);

  const forwardMessages = new ForwardMessageService({
    client: client as ForwardClient | undefined,
    e2eScopeRepository,
    getUser: getUser as (() => ForwardUser | null | undefined) | undefined,
    getMessages,
    getConversations,
    getActiveConversation,
    notify,
    reloadMessages: async () => { await win.loadMessages?.(); },
    logger
  });
  container?.value?.('forwardMessages', forwardMessages);
  bindGlobal('__RIM_FORWARD_OWNED', true);

  const rimForwardChoose = (id: string | number) => forwardMessages.chooseTarget(id);
  const rimForwardMessage = async (
    id: string | number,
    targetId: string | number,
    hideSender?: boolean,
    caption = ''
  ) => {
    // The modal controller supplies both options explicitly. Keep the DOM
    // fallback for legacy callers that still invoke this route with two args.
    const hide = typeof hideSender === 'boolean'
      ? hideSender
      : (doc.getElementById('rimForwardHideSender') as HTMLInputElement | null)?.checked === true;
    const result = await forwardMessages.forward(id, targetId, hide, String(caption || ''));
    // ForwardMessageService returns a Result on failure and does not notify
    // there; this composition boundary emits the single user-facing error.
    if (!result.ok) notify?.('Не удалось переслать: ' + (errorMessage(result.error) || 'неизвестная ошибка'));
    return result;
  };
  const rimDoForward = (
    id: string | number,
    conversationId: string | number,
    hideSender = false,
    caption = ''
  ) => forwardMessages.forward(id, conversationId, hideSender, String(caption || ''));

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
