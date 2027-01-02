import type { GlobalLeaseTarget } from '../core/global-lease.ts';
import type { MessageCommandServiceOptions, MessageCommandMessage } from '../application/message-command-service.ts';
import type { ReplyMessage } from '../application/reply-target-controller.ts';

export interface MessageCommandsSurfaceWindow extends Window, GlobalLeaseTarget {
  renderMessages?: () => unknown | Promise<unknown>;
  loadMessages?: () => unknown | Promise<unknown>;
  resizeComposer?: (input: HTMLElement) => unknown;
  cancelReply?: () => unknown;
  showModal?: (html: string) => unknown;
  closeModal?: () => unknown;
  rimForwardMessage?: (...args: any[]) => unknown;
  rimCopyMessage?: (id: string) => unknown;
  rimSaveMessageToFavorites?: (id: string) => unknown;
  rimForwardChoose?: (id: string) => unknown;
  setReply?: (id: string) => unknown;
  reactToMessage?: (id: string, emoji: string) => unknown;
}
export interface MessageCommandsSurfaceLogger {
  info?: (event: string, context?: Record<string, unknown>) => void;
  warn?: (event: string, context?: Record<string, unknown>) => void;
  error?: (event: string, context?: Record<string, unknown>) => void;
}
export interface MessageCommandsSurfaceContainer {
  value?: (key: string, value: unknown) => unknown;
  get?: (key: string) => any;
}
export interface MessageCommandsSurfaceLifecycle {
  add?: (cleanup: () => unknown) => unknown;
}
export interface MessageCommandsSurfaceDependencies {
  messageRepository: MessageCommandServiceOptions['repository'];
  e2eScopeRepository?: any;
  e2eRuntime?: any;
  e2eEncryptedMediaStorageEnabled?: boolean;
  storage?: MessageCommandServiceOptions['storage'];
  getUser: () => any;
  getConversation: () => any;
  getConversations?: () => any[];
  getReplyTarget?: () => any;
  getMessages: () => any[];
  setMessages: (messages: MessageCommandMessage[]) => void;
  getTopicId?: () => string | null;
  noteOutgoing?: (message: any, conversationId: any) => Promise<void>;
  client: any;
  notify?: (...args: any[]) => void;
  logger?: MessageCommandsSurfaceLogger | null;
  container?: MessageCommandsSurfaceContainer | null;
  lifecycle?: MessageCommandsSurfaceLifecycle | null;
  documentRef?: Document;
  windowRef?: MessageCommandsSurfaceWindow;
  renderMessages?: (() => unknown | Promise<unknown>) | null;
  loadMessages?: (() => unknown | Promise<unknown>) | null;
  resizeComposer?: ((input: HTMLElement) => unknown) | null;
  cancelReply?: (() => unknown) | null;
  setReplyTarget?: (message: ReplyMessage | null) => void;
  replyTargets?: any;
}
function messageCommandsErrorMessage(error: any): string {
  return String(error?.message || error || '');
}

/**
 * Composition: message mutation window routes (send/edit/delete/react).
 * Timeline binding stays in app.js next to MessageTimelineController.
 */
import { MessageCommandService } from '../application/message-command-service.ts';
import { MessageSendQueueService } from '../application/message-send-queue-service.ts';
import { MessageOutboxService, isNetworkLikeError } from '../application/message-outbox-service.ts';
import { E2EMessageOutboxService } from '../application/e2e-message-outbox-service.ts';
import { toRimE2ETimelineMessage } from '../security/e2e/e2e-timeline-adapter.ts';
import { createClientMessageId } from '../domain/message.ts';

function isQueueableSendError(error: any) {
  const message = String(messageCommandsErrorMessage(error) || error || '').toLowerCase();
  return isNetworkLikeError(error) || /relay.*(not ready|disconnected|unavailable|offline)|transport.*(not ready|disconnected|unavailable)|realtime.*(not ready|disconnected)|websocket.*(closed|disconnect)/.test(message);
}
import { ReplyTargetController } from '../application/reply-target-controller.ts';
import { ForwardMessageService } from '../application/forward-message-service.ts';
import { bindOwnedGlobal } from '../core/global-lease.ts';

function reportMessageCommand(result: any, { notify, logger }: { notify?: (...args: any[]) => void; logger?: MessageCommandsSurfaceLogger | null } = {}) {
  if (!result) return result;
  if (!result.ok) {
    const message = result.error?.message || result.error || 'Операция с сообщением не выполнена.';
    notify?.(String(message));
    logger?.warn?.('message.command.failed', { message: String(message) });
  }
  return result;
}

export function bindMessageCommandsSurface({
  messageRepository,
  e2eScopeRepository = null,
  e2eRuntime = null,
  e2eEncryptedMediaStorageEnabled = false,
  storage,
  getUser,
  getConversation,
  getConversations,
  getReplyTarget,
  getMessages,
  setMessages,
  getTopicId = () => null,
  noteOutgoing = async () => {},
  client,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window as unknown as MessageCommandsSurfaceWindow,
  renderMessages = null,
  loadMessages = null,
  resizeComposer = null,
  cancelReply = null,
  setReplyTarget = () => {},
  replyTargets: sharedReplyTargets = null
}: MessageCommandsSurfaceDependencies = {} as MessageCommandsSurfaceDependencies) {
  const win = windowRef as MessageCommandsSurfaceWindow;
  const doc: any = documentRef as Document;
  // Timeline IO is injected by the composition root; globals remain only as a
  // compatibility fallback for older embedders and isolated test harnesses.
  const renderTimeline = async () => typeof renderMessages === 'function'
    ? renderMessages()
    : win.renderMessages?.();
  const reloadTimeline = async () => typeof loadMessages === 'function'
    ? loadMessages()
    : win.loadMessages?.();
  const resizeMessageComposer = (input: HTMLElement) => typeof resizeComposer === 'function'
    ? resizeComposer(input)
    : win.resizeComposer?.(input);
  const clearReplyTarget = () => typeof cancelReply === 'function'
    ? cancelReply()
    : win.cancelReply?.();
  const globalCleanups: Array<() => void> = [];
  function bindGlobal(key: string, handler: (...args: any[]) => unknown): void;
  function bindGlobal(key: string, handler: unknown): void;
  function bindGlobal(key: string, handler: unknown): void {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  }
  const messageSendQueue = new MessageSendQueueService();
  const lastClientCreatedAtByConversation = new Map<string, number>();
  const pendingImageClientIds = new WeakMap<Blob, string>();
  const nextClientCreatedAt = (conversationId: string | number) => {
    const now = Date.now();
    const key = String(conversationId);
    const next = Math.max(now, Number(lastClientCreatedAtByConversation.get(key) || 0) + 1);
    lastClientCreatedAtByConversation.set(key, next);
    return next;
  };
  lifecycle?.add?.(() => {
    messageSendQueue.dispose();
    lastClientCreatedAtByConversation.clear();
  });

  const canSendCache = new Map<string, { ok: boolean | Error; at: number }>(); // conversationId -> {ok, at}
  const messageCommands: any = new MessageCommandService({
    repository: messageRepository,
    storage,
    getUser,
    getConversation,
    getReplyTarget,
    getTopicId,
    getMessages,
    e2eScopeRepository,
    e2eRuntime,
    e2eEncryptedMediaStorageEnabled,
    setMessages,
    applyLocal: async (message, conversationId) => {
      if (!message?.id) {
        await reloadTimeline();
        return;
      }
      const activeId = getConversation?.()?.id;
      if (String(activeId) !== String(conversationId)) return;
      const current = getMessages?.() || [];
      // Realtime can deliver the committed row before the send promise resolves.
      // Remove that duplicate first, then replace the local pending row in place.
      const updated = message._rimOptimisticId
        ? current.filter(row => String(row.id) !== String(message.id))
        : [...current];
      const optimisticIndex = message._rimOptimisticId
        ? updated.findIndex(row => row?._rimPending === true && String(row.id) === String(message._rimOptimisticId))
        : -1;
      const existingIndex = updated.findIndex(row => String(row.id) === String(message.id));
      const targetIndex = optimisticIndex >= 0 ? optimisticIndex : existingIndex;
      if (targetIndex >= 0) {
        const reconciled = { ...updated[targetIndex], ...message };
        delete reconciled._rimPending;
        delete reconciled._rimOptimisticId;
        updated[targetIndex] = reconciled;
        setMessages?.(updated);
        await renderTimeline();
        const box = doc.getElementById('messages');
        if (box) box.scrollTop = box.scrollHeight;
        return;
      }
      const reconciled = { ...message };
      delete reconciled._rimOptimisticId;
      setMessages?.([...updated, reconciled]);
      const box = doc.getElementById('messages');
      const stickBottom = box ? (box.scrollHeight - box.scrollTop - box.clientHeight < 120) : true;
      await renderTimeline();
      const stick = () => {
        const box2 = doc.getElementById('messages');
        if (box2 && stickBottom) box2.scrollTop = box2.scrollHeight;
      };
      stick();
      requestAnimationFrame(() => { stick(); requestAnimationFrame(stick); });
    },
    onSent: async (message, conversationId) => {
      try { await noteOutgoing(message, conversationId); } catch { /* optional */ }
    },
    notifyPush: message => {
      if (!message?.id || !client?.functions?.invoke) return;
      const isE2E = message._rimE2E === true;
      const body = isE2E
        ? { action: 'send_e2e_message', conversation_id: message.conversation_id, message_id: message.id }
        : { action: 'send_message', message_id: message.id };
      void client.functions.invoke('rim-push', { body })
        .then((response: any) => {
          const { error, data } = response;
          if (error || data?.error) logger?.warn?.('push.message.delivery.failed', { message: String(messageCommandsErrorMessage(error) || data?.error || 'unknown') });
        })
        .catch((error: any) => logger?.warn?.('push.message.delivery.failed', { message: String(messageCommandsErrorMessage(error) || error) }));
    },
    canSend: async ({ user, conversation }) => {
      if (conversation.type === 'group') return true;
      if (conversation.type !== 'direct') return new Error('Не удалось безопасно определить тип переписки для отправки из очереди.');
      if (!client?.from) return true;
      const cacheKey = String(conversation.id);
      const cached = canSendCache.get(cacheKey);
      if (cached && (Date.now() - cached.at) < 30000) return cached.ok;
      const { data: members, error: membersError } = await client.from('conversation_members')
        .select('user_id').eq('conversation_id', conversation.id);
      if (membersError) return membersError;
      const peerId = (members as any[] || []).map((row: any) => row.user_id).find((id: any) => String(id) !== String(user.id));
      if (!peerId) return new Error('Не удалось определить собеседника.');
      const [ownRes, revRes] = await Promise.all([
        client.from('user_blocks').select('blocked_id').eq('blocker_id', user.id).eq('blocked_id', peerId).maybeSingle(),
        client.from('user_blocks').select('blocker_id').eq('blocker_id', peerId).eq('blocked_id', user.id).maybeSingle()
      ]);
      if (ownRes.error) return ownRes.error;
      if (ownRes.data) {
        const err = new Error('Вы заблокировали этого пользователя. Разблокируйте его, чтобы отправлять сообщения.');
        canSendCache.set(cacheKey, { ok: err, at: Date.now() });
        return err;
      }
      if (revRes.error) return revRes.error;
      if (revRes.data) {
        const err = new Error('Этот пользователь ограничил переписку с вами.');
        canSendCache.set(cacheKey, { ok: err, at: Date.now() });
        return err;
      }
      canSendCache.set(cacheKey, { ok: true, at: Date.now() });
      return true;
    },
    notify,
    reload: async () => { await reloadTimeline(); },
    refreshReactions: async () => {
      const decorations = container?.get?.('messageDecorations');
      if (typeof decorations?.decorate === 'function') await decorations.decorate();
    },
    clearReply: () => clearReplyTarget()
  });

  container?.value?.('messageCommands', messageCommands);

  const report = (result: any) => reportMessageCommand(result, { notify, logger });
  const listForwardConversations = (): any[] => {
    const rows = getConversations?.();
    return Array.isArray(rows) ? rows : [];
  };
  const sendTextToConversation = async (body: string, target: any) => report(await messageCommands.sendTextToConversation(body, target));
  bindGlobal('rimGetConversations', listForwardConversations);
  bindGlobal('rimSendTextToConversation', sendTextToConversation);


  const outbox: any = new MessageOutboxService({
    sendText: async (body: string, options: any = {}) => messageCommands.sendText(body, options),
    notify,
    logger,
    windowRef: win,
    getUserId: () => getUser?.()?.id || null
  } as any);
  outbox.bindOnlineListener();
  outbox.bindAuthListener(client?.auth);
  container?.value?.('messageOutbox', outbox);
  bindGlobal('__rimMessageOutbox', outbox);
  bindGlobal('__RIM_MESSAGE_OUTBOX_OWNED', true);
  const e2eOutbox: any = new E2EMessageOutboxService({
    store: e2eRuntime?.messageStore,
    sendText: (body: string, options: any) => messageCommands.sendText(body, options),
    getUser,
    windowRef: win,
    logger
  } as any);
  e2eOutbox.bindOnlineListener();
  e2eOutbox.bindAuthListener(client?.auth);
  e2eOutbox.bindRelayListener(e2eRuntime);
  container?.value?.('e2eMessageOutbox', e2eOutbox);
  bindGlobal('__rimE2EMessageOutbox', e2eOutbox);
  const onE2EOutboxRetry = (event: Event) => {
    const button = (event.target as Element | null)?.closest?.('[data-rim-e2e-outbox-retry]') as HTMLElement | null;
    if (!button) return;
    event.preventDefault?.();
    const messageId = button.getAttribute('data-rim-e2e-outbox-retry');
    void e2eOutbox.retry(messageId).then((result: any) => {
      if (!result?.ok) notify?.(result?.error?.message || 'Не удалось повторить отправку E2E-сообщения.');
      else if (result.value?.sent) notify?.('E2E-сообщение отправлено.');
    });
  };
  doc.addEventListener?.('click', onE2EOutboxRetry);
  lifecycle?.add?.(() => doc.removeEventListener?.('click', onE2EOutboxRetry));
  bindGlobal('rimFlushOutbox', async () => {
    const [plain, encrypted] = await Promise.all([outbox.flush(), e2eOutbox.flush()]);
    return { plain, encrypted };
  });
  lifecycle?.add?.(() => {
    outbox.dispose();
    e2eOutbox.dispose();
  });


    bindGlobal('sendMessage', async () => {
    const input = doc.getElementById('messageInput');
    const submittedText = (input?.value || '').trim();
    if (!submittedText) return null;
    const activeConversation = getConversation?.();
    const conversationId = String(activeConversation?.id || '');
    const activeUser = getUser?.();
    if (!conversationId || !activeUser?.id) return reportMessageCommand({
      ok: false,
      error: new Error('Сначала войдите в аккаунт и откройте переписку.')
    }, { notify, logger });

    const conversation = { ...activeConversation, id: conversationId };
    const user = { ...activeUser, id: String(activeUser.id) };
    const sendQueueKey = `${user.id}:${conversationId}`;
    const reply = getReplyTarget?.();
    const replyToMessageId = reply?.id ? String(reply.id) : null;
    const topicId = getTopicId?.() || null;
    const clientCreatedAt = nextClientCreatedAt(sendQueueKey);
    let clientMessageId;
    try {
      clientMessageId = createClientMessageId(win.crypto || globalThis.crypto);
    } catch (error) {
      notify?.(messageCommandsErrorMessage(error) || 'Не удалось создать безопасный идентификатор сообщения.');
      return null;
    }

    const optimisticId = 'rim-pending-' + clientMessageId;
    const optimistic = {
      id: optimisticId,
      conversation_id: conversationId,
      sender_id: user.id,
      body: submittedText,
      created_at: new Date(clientCreatedAt).toISOString(),
      _rimPending: true
    };
    setMessages?.([...(getMessages?.() || []), optimistic]);
    void renderTimeline();

    if (input) {
      input.value = '';
      input.style.height = '40px';
      resizeMessageComposer(input);
      try { input.focus({ preventScroll: true }); } catch { try { input.focus(); } catch {} }
    }
    doc.getElementById('stickerPanel')?.classList.add('hidden');

    const isCurrentConversation = () => String(getConversation?.()?.id || '') === conversationId;
    const isCurrentUser = () => String(getUser?.()?.id || '') === user.id;
    const runSend = async () => {
      let result = typeof messageCommands.sendTextToConversation === 'function'
        ? await messageCommands.sendTextToConversation(submittedText, conversation, {
            expectedUserId: user.id,
            clientMessageId,
            replyToMessageId,
            topicId,
            optimisticId
          })
        : await messageCommands.sendText(submittedText, { clientMessageId, optimisticId });

      if (!result?.ok) {
        if (isCurrentConversation()) {
          setMessages?.((getMessages?.() || []).filter(row => String(row.id) !== String(optimisticId)));
          try { await renderTimeline(); } catch { /* optional render */ }
        }

        const err = result?.error;
        if (isQueueableSendError(err) || win.navigator?.onLine === false) {
          const e2eQueuePolicy = await messageCommands.canQueueE2EOutbox(conversation, user);
          if (e2eQueuePolicy.ok) {
            const queued = await e2eOutbox.enqueueText({
              conversationId,
              body: submittedText,
              scopeType: e2eQueuePolicy.value.scopeType,
              scopeEpoch: e2eQueuePolicy.value.scopeEpoch,
              replyToMessageId,
              clientMessageId,
              clientCreatedAt
            });
            if (queued.ok) {
              const local = toRimE2ETimelineMessage(queued.value as any, user.id);
              if (local) await messageCommands.applyLocal?.(local, conversationId);
              messageCommands.clearReplyIfUnchanged?.(conversationId, replyToMessageId);
              notify?.('Нет сети. Сообщение зашифровано и сохранено локально; отправка продолжится после восстановления связи.');
              return queued;
            }
            result = queued;
          } else {
            const queuePolicy = await messageCommands.canQueuePlaintextOutbox(conversation, user);
            if (queuePolicy.ok) {
              const queued = outbox.enqueueText({
                userId: user.id,
                conversationId,
                conversationType: conversation.type || '',
                conversationIsPrivate: conversation.is_private ?? null,
                body: submittedText,
                replyToMessageId,
                topicId,
                clientMessageId,
                clientCreatedAt
              });
              if (queued.ok) {
                messageCommands.clearReplyIfUnchanged?.(conversationId, replyToMessageId);
                notify?.('Нет сети. Сообщение сохранено в очереди и уйдёт при восстановлении связи.');
                if (isCurrentConversation()) {
                  try { await renderTimeline(); } catch { /* optional */ }
                }
                return queued;
              }
              result = queued;
            } else {
              result = queuePolicy;
            }
          }
        }

        if (input && isCurrentConversation() && isCurrentUser() && !input.value) {
          input.value = submittedText;
          resizeMessageComposer(input);
        }
      }
      return reportMessageCommand(result, { notify, logger });
    };

    return messageSendQueue.enqueue(sendQueueKey, runSend).catch(error =>
      reportMessageCommand({ ok: false, error }, { notify, logger })
    );
  });

  bindGlobal('sendSticker', async (sticker: any, options: any = {}) => {
    const activeUser = getUser?.();
    const activeConversation = getConversation?.();
    if (!activeUser?.id || !activeConversation?.id) {
      return reportMessageCommand({ ok: false, error: new Error('Сначала войдите в аккаунт и откройте переписку.') }, { notify, logger });
    }
    const userId = String(activeUser.id);
    const conversationId = String(activeConversation.id);
    let clientMessageId;
    try {
      clientMessageId = options.clientMessageId || createClientMessageId(win.crypto || globalThis.crypto);
    } catch (error) {
      return reportMessageCommand({ ok: false, error }, { notify, logger });
    }
    const replyToMessageId = options.replyToMessageId !== undefined
      ? options.replyToMessageId
      : (getReplyTarget?.()?.id ? String(getReplyTarget().id) : null);
    const topicId = options.topicId !== undefined ? options.topicId : (getTopicId?.() || null);
    let result;
    try {
      result = await messageSendQueue.enqueue(`${userId}:${conversationId}`, () =>
        messageCommands.sendSticker(sticker, {
          ...options, clientMessageId, expectedUserId: userId, conversationId,
          replyToMessageId, topicId
        })
      );
    } catch (error) {
      result = { ok: false, error };
    }
    result = report(result);
    if (result?.ok && String(getConversation?.()?.id) === conversationId) {
      doc.getElementById('stickerPanel')?.classList.add('hidden');
    }
    return result;
  });

  bindGlobal('sendImage', async (file: Blob, options: any = {}) => {
    if (!file) return null;
    const activeUser = getUser?.();
    const activeConversation = getConversation?.();
    if (!activeUser?.id || !activeConversation?.id) {
      return reportMessageCommand({ ok: false, error: new Error('Сначала войдите в аккаунт и откройте переписку.') }, { notify, logger });
    }
    const userId = String(activeUser.id);
    const conversationId = String(activeConversation.id);
    let clientMessageId;
    try {
      clientMessageId = options.clientMessageId || pendingImageClientIds.get(file) || createClientMessageId(win.crypto || globalThis.crypto);
      pendingImageClientIds.set(file, clientMessageId);
    } catch (error) {
      return reportMessageCommand({ ok: false, error }, { notify, logger });
    }
    const replyToMessageId = options.replyToMessageId !== undefined
      ? options.replyToMessageId
      : (getReplyTarget?.()?.id ? String(getReplyTarget().id) : null);
    const topicId = options.topicId !== undefined ? options.topicId : (getTopicId?.() || null);
    let result;
    try {
      result = await messageSendQueue.enqueue(`${userId}:${conversationId}`, () =>
        messageCommands.sendImage(file, {
          ...options, clientMessageId, expectedUserId: userId, conversationId,
          replyToMessageId, topicId
        })
      );
    } catch (error) {
      result = { ok: false, error };
    }
    result = report(result);
    if (result?.ok) {
      pendingImageClientIds.delete(file);
      const input = doc.getElementById('imageInput');
      if (input) input.value = '';
    }
    return result;
  });

  bindGlobal('editMessage', async id => {
    const message = (getMessages?.() || []).find(row => String(row.id) === String(id));
    if (!message) return notify?.('Сообщение не найдено.');
    const next = win.prompt?.('Измени текст сообщения:', message.body || '');
    if (next === null || next === undefined) return;
    return report(await messageCommands.edit(id, next));
  });

  bindGlobal('deleteMessage', async id => {
    if (!win.confirm?.('Удалить это сообщение?')) return;
    return report(await messageCommands.remove(id));
  });

  bindGlobal('reactToMessage', async (id, emoji) => {
    const result = report(await messageCommands.react(id, emoji));
    if (result?.ok) notify?.(result.value?.active === false ? 'Реакция снята.' : 'Реакция добавлена.');
    return result;
  });

  const replyTargets: any = sharedReplyTargets || new ReplyTargetController({
    getMessages,
    setReplyTarget,
    logger
  } as any);
  if (!sharedReplyTargets) {
    container?.value?.('replyTargets', replyTargets);
    lifecycle?.add?.(() => replyTargets.dispose?.());
  }
  bindGlobal('setReply', id => replyTargets.setReply(id));
  bindGlobal('cancelReply', () => replyTargets.cancel());
  // Shared reply targets are owned and disposed by the timeline surface.

  const resolveMessageById = (id: string | number) => {
    const rows = getMessages?.() || [];
    return rows.find(row => String(row.id) === String(id)) || null;
  };

  bindGlobal('rimOpenMessageActions', id => {
    const rows = getMessages?.() || [];
    const m = rows.find(row => String(row.id) === String(id));
    if (!m) return notify?.('Сообщение уже не найдено.');
    const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => entities[c] || c);
    const body = esc((m.body || 'Вложение')).slice(0, 800);
    const sid = esc(id);
    win.showModal?.(`<h2 class="modal-title">Действия с сообщением</h2>
      <div class="rim-update-card" style="white-space:pre-wrap;overflow-wrap:anywhere;margin-bottom:10px">${body}</div>
      <div class="rim-page-grid">
        <button class="action-btn" type="button" data-rim-message-action="copy" data-message-id="${sid}">Копировать</button>
        <button class="action-btn" type="button" data-rim-message-action="favorite" data-message-id="${sid}">В Избранное</button>
        <button class="action-btn" type="button" data-rim-message-action="forward" data-message-id="${sid}">Переслать</button>
        <button class="action-btn" type="button" data-rim-message-action="reply" data-message-id="${sid}">Ответить</button>
        <button class="action-btn" type="button" data-rim-message-action="react" data-message-id="${sid}" data-emoji="👍">👍</button>
        <button class="action-btn" type="button" data-rim-message-action="react" data-message-id="${sid}" data-emoji="❤️">❤️</button>
      </div>
      <button class="action-btn" style="width:100%;margin-top:10px" type="button" data-rim-message-action="close">Закрыть</button>`);
  });

  bindGlobal('rimCopyMessage', async id => {
    const m = resolveMessageById(id);
    if (!m) return;
    try {
      await navigator.clipboard.writeText(m.body || '');
      notify?.('Текст скопирован.');
      win.closeModal?.();
    } catch {
      notify?.('Браузер не разрешил копирование.');
    }
  });

  const forwardService: any = new ForwardMessageService({
    client, e2eScopeRepository, getUser, getMessages,
    getConversations: listForwardConversations,
    getActiveConversation: getConversation,
    notify, windowRef: win, documentRef: doc, logger,
    reloadMessages: async () => { await reloadTimeline(); }
  } as any);
  bindGlobal('rimForwardChoose', id => forwardService.chooseTarget(id));
  const doForwardMessage = async (id: string | number, targetId: string | number, hideSender = false, caption = '') => {
    const result = await forwardService.forward(id, targetId, hideSender, caption);
    if (!result?.ok) notify?.(result?.error?.message || 'Не удалось переслать сообщение.');
    return result;
  };
  bindGlobal('rimDoForward', doForwardMessage);
  bindGlobal('rimForwardMessage', doForwardMessage);
  lifecycle?.add?.(() => forwardService.dispose());


  const messageActionRoot = doc.getElementById?.('modalRoot') as HTMLElement | null;
  const messageActionHandler = (event: Event) => {
    const forwardButton = (event.target as Element | null)?.closest?.('[data-rim-forward-target]') as HTMLElement | null;
    if (forwardButton && messageActionRoot?.contains?.(forwardButton)) {
      const item = forwardButton.closest?.('[data-rim-forward-item]') as HTMLElement | null;
      const messageId = forwardButton.dataset?.messageId || '';
      const targetId = forwardButton.dataset?.rimForwardTarget || '';
      const hideSender = !!(item?.querySelector?.('[data-rim-forward-hide]') as HTMLInputElement | null)?.checked;
      if (messageId && targetId) void win.rimForwardMessage?.(messageId, targetId, hideSender);
      return;
    }

    const button = (event.target as Element | null)?.closest?.('[data-rim-message-action]') as HTMLElement | null;
    if (!button || !messageActionRoot?.contains?.(button)) return;
    const action = button.dataset?.rimMessageAction;
    const messageId = button.dataset?.messageId || '';
    if (action === 'close') win.closeModal?.();
    else if (action === 'copy' && messageId) void win.rimCopyMessage?.(messageId);
    else if (action === 'favorite' && messageId) {
      void win.rimSaveMessageToFavorites?.(messageId);
      win.closeModal?.();
    } else if (action === 'forward' && messageId) win.rimForwardChoose?.(messageId);
    else if (action === 'reply' && messageId) {
      win.setReply?.(messageId);
      win.closeModal?.();
    } else if (action === 'react' && messageId) {
      void win.reactToMessage?.(messageId, button.dataset?.emoji || '');
      win.closeModal?.();
    }
  };
  messageActionRoot?.addEventListener?.('click', messageActionHandler);
  lifecycle?.add?.(() => messageActionRoot?.removeEventListener?.('click', messageActionHandler));


  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });

  logger?.info?.('composition.messageCommandsSurface.bound', {});
  return { messageCommands, replyTargets, e2eOutbox };
}

