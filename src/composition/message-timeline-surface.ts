import type { GlobalLeaseTarget } from '../core/global-lease.ts';
import type { TimelineConversation, TimelineMessage, TimelineUser, TimelineRepository, MessageTimelineOptions } from '../application/message-timeline-controller.ts';
import type { MessageSearchRepositoryPort, MessageSearchE2EStorePort, MessageSearchTimelinePort } from '../application/message-search-controller.ts';
import type { ReplyMessage } from '../application/reply-target-controller.ts';

export interface MessageTimelineSurfaceWindow extends Window, GlobalLeaseTarget {
  renderMessages?: (() => unknown | Promise<unknown>) | null;
  openConversation?: ((id: string) => unknown | Promise<unknown>) | null;
  markConversationRead?: (() => unknown | Promise<unknown>) | null;
  showModal?: (html: string) => void;
  toast?: (message: string) => void;
  URL: typeof URL;
}
export interface MessageTimelineSurfaceLogger {
  info?: (event: string, context?: Record<string, unknown>) => void;
  warn?: (event: string, context?: Record<string, unknown>) => void;
  error?: (event: string, error: unknown, context?: Record<string, unknown>) => void;
}
export interface MessageTimelineSurfaceContainer {
  value?: (key: string, value: unknown) => void;
}
export interface MessageTimelineSurfaceLifecycle {
  add?: (cleanup: () => unknown) => void;
}
export interface MessageTimelineSurfaceStorageClient {
  from(bucket: string): {
    download(path: string): Promise<{ data: Blob | null; error: unknown }>;
  };
}
export interface MessageTimelineSurfaceRepository extends TimelineRepository, MessageSearchRepositoryPort {
  getById?: (conversationId: string, messageId: string) => Promise<{ ok: boolean; value?: TimelineMessage; error?: Error }>;
}
export interface MessageTimelineSurfaceE2EStore extends MessageSearchE2EStorePort {
  getConversation: (conversationId: string, options?: { limit?: number }) => Promise<readonly unknown[]>;
}
export interface MessageTimelineSurfaceDependencies {
  messageRepository: MessageTimelineSurfaceRepository;
  storageClient?: MessageTimelineSurfaceStorageClient | null;
  getActiveConversation: () => TimelineConversation | null | undefined;
  loadLocalMessages?: MessageTimelineOptions['loadLocalMessages'];
  e2eMessageStore?: MessageTimelineSurfaceE2EStore | null;
  getUser?: (() => TimelineUser | null | undefined) | null;
  getMessages: () => TimelineMessage[];
  setMessages: (messages: TimelineMessage[]) => void;
  setReplyTarget?: (message: ReplyMessage | null) => void;
  notify?: (message: string) => void;
  logger?: MessageTimelineSurfaceLogger | null;
  container?: MessageTimelineSurfaceContainer | null;
  lifecycle?: MessageTimelineSurfaceLifecycle | null;
  documentRef?: Document;
  windowRef?: MessageTimelineSurfaceWindow;
  renderMessages?: (() => unknown | Promise<unknown>) | null;
  openConversation?: ((id: string) => unknown | Promise<unknown>) | null;
  markConversationRead?: (() => unknown | Promise<unknown>) | null;
  pageSize?: number;
}
function messageTimelineErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

import { escapeHtml } from '../core/html.ts';
/**
 * Composition: message timeline pagination + reply targets + loadMessages routes.
 */
import { MessageTimelineController } from '../application/message-timeline-controller.ts';
import { ReplyTargetController } from '../application/reply-target-controller.ts';
import { MessageSearchController } from '../application/message-search-controller.ts';
import { OfflineMessageCache } from '../application/offline-message-cache.ts';
import { decryptE2EMedia } from '../security/e2e/media-crypto.ts';
import { bindOwnedGlobal } from '../core/global-lease.ts';

export function bindMessageTimelineSurface({
  messageRepository,
  storageClient = null,
  getActiveConversation,
  loadLocalMessages = null,
  e2eMessageStore = null,
  getUser = null,
  getMessages,
  setMessages,
  setReplyTarget = () => {},
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window as unknown as MessageTimelineSurfaceWindow,
  renderMessages = null,
  openConversation = null,
  markConversationRead = null,
  pageSize = 50
}: MessageTimelineSurfaceDependencies = {} as MessageTimelineSurfaceDependencies) {
  const win = windowRef as MessageTimelineSurfaceWindow;
  const doc = documentRef as Document;
  // Application/UI actions are injected by the composition root. Browser APIs
  // remain on windowRef; these three operations are not browser primitives.
  const renderTimeline = async () => typeof renderMessages === 'function'
    ? renderMessages()
    : win.renderMessages?.();
  const openChat = async (id: string) => typeof openConversation === 'function'
    ? openConversation(id)
    : win.openConversation?.(id);
  const markActiveConversationRead = async () => typeof markConversationRead === 'function'
    ? markConversationRead()
    : win.markConversationRead?.();
  const globalCleanups: Array<() => void> = [];
  const bindGlobal = (key: string, handler: (...args: any[]) => unknown) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };
  const messagesNode = doc.getElementById?.('messages');

  const historyButton = doc.createElement?.('button');
  const newerHistoryButton = doc.createElement?.('button');
  if (historyButton) {
    historyButton.type = 'button';
    historyButton.className = 'action-btn rim-history-button';
    historyButton.textContent = 'Загрузить более ранние сообщения';
    historyButton.hidden = true;
  }
  if (newerHistoryButton) {
    newerHistoryButton.type = 'button';
    newerHistoryButton.className = 'action-btn rim-history-button rim-history-button-newer';
    newerHistoryButton.textContent = 'Загрузить более поздние сообщения';
    newerHistoryButton.hidden = true;
  }

  const updateHistoryButton = () => {
    if (historyButton) {
      historyButton.hidden = !timeline.hasOlder;
      historyButton.disabled = timeline.loadingOlder;
      historyButton.textContent = timeline.loadingOlder
        ? 'Загрузка…'
        : 'Загрузить более ранние сообщения';
    }
    if (newerHistoryButton) {
      const conversationId = String(getActiveConversation?.()?.id || '');
      newerHistoryButton.hidden = !timeline.hasNewer;
      newerHistoryButton.disabled = timeline.loadingNewerConversationIds.has(conversationId);
      newerHistoryButton.textContent = newerHistoryButton.disabled
        ? 'Загрузка…'
        : 'Загрузить более поздние сообщения';
    }
  };

  const offlineCache = new OfflineMessageCache({ logger });
  container?.value?.('offlineMessageCache', offlineCache);

  const timeline = new MessageTimelineController({
    repository: messageRepository,
    getConversation: getActiveConversation,
    getMessages,
    setMessages,
    render: async () => {
      await renderTimeline();
      const existingBanner = doc.getElementById?.('rimOfflineChatBanner');
      if (timeline.offlineFallback) {
        const banner = existingBanner || doc.createElement?.('div');
        if (banner) {
          banner.id = 'rimOfflineChatBanner';
          banner.className = 'rim-offline-chat-banner';
          banner.textContent = 'Офлайн-копия переписки. Новые сообщения появятся после восстановления соединения.';
          messagesNode?.prepend?.(banner);
        }
      } else {
        existingBanner?.remove?.();
      }
      updateHistoryButton();
    },
    logger,
    pageSize,
    loadLocalMessages,
    getUser,
    offlineCache: offlineCache as unknown as import('../application/message-timeline-controller.ts').TimelineOfflineCache
  });
  container?.value?.('timeline', timeline);

  const e2eMediaInFlight = new Set();
  const onE2EMediaClick = async (event: Event) => {
    const button = (event.target as Element | null)?.closest?.('[data-rim-e2e-media-id]') as HTMLButtonElement | null;
    if (!button) return;
    const messageId = String(button.getAttribute('data-rim-e2e-media-id') || '');
    if (!messageId || e2eMediaInFlight.has(messageId)) return;
    const message = (getMessages?.() || []).find(row => String(row.id) === messageId);
    const media = message?._rimE2EMedia as (Parameters<typeof decryptE2EMedia>[1] & { path: string; senderId: string; messageId: string }) | undefined;
    const userId = String(getUser?.()?.id || '');
    const conversationId = String(message?.conversation_id || '');
    if (!media || !userId || !conversationId || !storageClient?.from ||
        media.path !== `${media.senderId}/${conversationId}/e2e/${media.messageId}.bin`) {
      notify?.('Защищённое вложение недоступно или его адрес не прошёл проверку.');
      return;
    }
    e2eMediaInFlight.add(messageId);
    const previousText = button.textContent;
    button.disabled = true;
    button.textContent = 'Скачиваю и расшифровываю…';
    let objectUrl: string | null = null;
    try {
      const result = await storageClient.from('chat-files').download(media.path);
      if (result?.error || !result?.data) throw result?.error || new Error('Зашифрованный файл не найден в хранилище.');
      const encryptedBytes = new Uint8Array(await result.data.arrayBuffer());
      const decrypted = await decryptE2EMedia(encryptedBytes, media, {
        userId: String(media.senderId || ''), conversationId, messageId: media.messageId
      });
      const blob = new Blob([new Uint8Array(decrypted.bytes)], { type: decrypted.mimeType });
      decrypted.bytes.fill(0);
      objectUrl = win.URL.createObjectURL(blob);
      const extension = ({
        'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
        'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'application/pdf': 'pdf'
      })[decrypted.mimeType] || 'bin';
      if (decrypted.mimeType.startsWith('image/') && typeof win.showModal === 'function') {
        win.showModal(`<h2 class="modal-title">Защищённое изображение</h2><img src="${escapeHtml(objectUrl)}" alt="Расшифрованное E2E-изображение" style="display:block;max-width:100%;max-height:70vh;margin:auto;object-fit:contain"><button class="action-btn" style="width:100%;margin-top:10px" onclick="closeModal()">Закрыть</button>`);
      } else if (decrypted.mimeType.startsWith('audio/') && typeof win.showModal === 'function') {
        win.showModal(`<h2 class="modal-title">Защищённое аудио</h2><audio controls src="${escapeHtml(objectUrl)}" style="width:100%"></audio><button class="action-btn" style="width:100%;margin-top:10px" onclick="closeModal()">Закрыть</button>`);
      } else {
        const link = doc.createElement('a');
        link.href = objectUrl;
        link.download = `RIM-E2E-${escapeHtml(String(media.messageId || messageId))}.${extension}`;
        doc.body?.append?.(link);
        link.click();
        link.remove?.();
      }
      notify?.('Вложение расшифровано локально. Сервер хранит только зашифрованный файл.');
      win.setTimeout?.(() => { if (objectUrl) win.URL.revokeObjectURL(objectUrl); }, 60_000);
      objectUrl = null;
    } catch (error) {
      notify?.(messageTimelineErrorMessage(error) || 'Не удалось загрузить или расшифровать E2E-вложение.');
    } finally {
      if (objectUrl) win.URL.revokeObjectURL(objectUrl);
      button.disabled = false;
      button.textContent = previousText;
      e2eMediaInFlight.delete(messageId);
    }
  };
  messagesNode?.addEventListener?.('click', onE2EMediaClick);
  lifecycle?.add?.(() => messagesNode?.removeEventListener?.('click', onE2EMediaClick));

  if (newerHistoryButton) {
    newerHistoryButton.addEventListener('click', async () => {
      newerHistoryButton.disabled = true;
      newerHistoryButton.textContent = 'Загрузка…';
      try {
        await timeline.loadNewer();
      } catch (error) {
        logger?.warn?.('messages.history.load_newer.failed', { message: messageTimelineErrorMessage(error) });
        notify?.(`Не удалось загрузить более поздние сообщения: ${messageTimelineErrorMessage(error)}`);
      } finally {
        updateHistoryButton();
      }
    });
    if (messagesNode?.parentNode) messagesNode.parentNode.insertBefore(newerHistoryButton, messagesNode.nextSibling);
    lifecycle?.add?.(() => newerHistoryButton.remove?.());
  }

  if (historyButton) {
    historyButton.addEventListener('click', async () => {
      historyButton.disabled = true;
      historyButton.textContent = 'Загрузка…';
      try {
        await timeline.loadOlder();
      } catch (error) {
        logger?.warn?.('messages.history.load.failed', { message: messageTimelineErrorMessage(error) });
        notify?.(`Не удалось загрузить историю: ${messageTimelineErrorMessage(error) || error}`);
      } finally {
        updateHistoryButton();
      }
    });
    if (messagesNode?.parentNode) {
      messagesNode.parentNode.insertBefore(historyButton, messagesNode);
    }
    lifecycle?.add?.(() => historyButton.remove?.());
  }

  const messageSearch = new MessageSearchController({
    repository: messageRepository,
    e2eMessageStore,
    getConversation: getActiveConversation,
    timeline: timeline as unknown as MessageSearchTimelinePort,
    documentRef,
    windowRef: win,
    logger
  });
  bindGlobal('rimSearchInConversation', () => messageSearch.open());
  const jumpToMessage = async (messageId: string | number, conversationId: string | number | null = getActiveConversation?.()?.id || null, createdAt: string | null = null) => {
    const id = String(messageId || '');
    const targetConversationId = String(conversationId || '');
    if (!id || !targetConversationId) return [];
    if (String(getActiveConversation?.()?.id || '') !== targetConversationId) {
      await openChat(targetConversationId);
    }
    if (String(getActiveConversation?.()?.id || '') !== targetConversationId) return [];
    const loaded = (getMessages?.() || []).find(row => String(row.id) === id);
    let target = loaded;
    if (target?._rimLocalOnly) {
      await messageSearch.openHit(id);
      return [];
    }
    if (!target?.created_at || !target?.sender_id || !Object.prototype.hasOwnProperty.call(target, 'body')) {
      const fetched = await messageRepository.getById?.(targetConversationId, id);
      if (!fetched?.ok || !fetched.value) {
        if (createdAt) {
          const fallback = await messageSearch.openHit(id);
          return Array.isArray(fallback) ? fallback : [];
        }
        throw fetched?.error || new Error('Не удалось получить полное сообщение для перехода.');
      }
      target = fetched.value;
    }
    try {
      const rows = await timeline.loadAround(target as TimelineMessage);
      const escape = (win as unknown as { CSS?: { escape?: (value: string) => string } }).CSS?.escape || ((value: string) => String(value).replace(/[^a-zA-Z0-9_-]/g, ''));
      const node = doc.querySelector?.('.message[data-id="' + escape(id) + '"]');
      node?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      node?.classList?.add('rim-search-hit-active');
      win.setTimeout?.(() => node?.classList?.remove('rim-search-hit-active'), 2200);
      return rows;
    } catch (error) {
      logger?.warn?.('messages.pinned.jump.failed', { messageId: id, message: messageTimelineErrorMessage(error) });
      notify?.(messageTimelineErrorMessage(error) || 'Не удалось перейти к сообщению.');
      return [];
    }
  };
  bindGlobal('jumpToMessage', jumpToMessage);
  const openGlobalMessageSearchResult = async (target: any) => {
    if (!target?.id || !target?.created_at || !target?.conversation_id) return [];
    if (String(getActiveConversation?.()?.id) !== String(target.conversation_id)) await openChat(target.conversation_id);
    if (String(getActiveConversation?.()?.id) !== String(target.conversation_id)) return [];
    const rows = await timeline.loadAround(target);
    const escape = (win as unknown as { CSS?: { escape?: (value: string) => string } }).CSS?.escape || ((value: string) => String(value).replace(/[^a-zA-Z0-9_-]/g, ''));
    const node = doc.querySelector?.('.message[data-id="' + escape(target.id) + '"]');
    node?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    node?.classList?.add('rim-search-hit-active');
    win.setTimeout?.(() => node?.classList?.remove('rim-search-hit-active'), 2200);
    return rows;
  };
  bindGlobal('rimOpenGlobalMessageSearchResult', openGlobalMessageSearchResult);
  lifecycle?.add?.(() => messageSearch.dispose());
  container?.value?.('messageSearch', messageSearch);

  const replyTargets = new ReplyTargetController({
    getMessages,
    setReplyTarget,
    logger
  });
  container?.value?.('replyTargets', replyTargets);
  bindGlobal('setReply', id => replyTargets.setReply(id));
  bindGlobal('cancelReply', () => replyTargets.cancel());
  lifecycle?.add?.(() => replyTargets.dispose());

  // Each visible open owns a paint token. A superseded timeline request may
  // legitimately return without rows; it must never leave its loading marker
  // behind when this is still the selected conversation.
  let activeTimelineLoadSequence = 0;
  const loadActiveTimeline = async (expectedConversationId = null) => {
    const conversation = getActiveConversation?.();
    if (!conversation?.id) return [];
    const conversationId = String(conversation.id);
    if (expectedConversationId != null && conversationId !== String(expectedConversationId)) return [];
    const sequence = ++activeTimelineLoadSequence;
    const isCurrent = () => sequence === activeTimelineLoadSequence
      && String(getActiveConversation?.()?.id ?? '') === conversationId;
    const node = () => documentRef?.getElementById?.('messages') || messagesNode;
    if (node()) node()!.innerHTML = '<div class="rim-msg-loading" role="status">Открываем переписку…</div>';
    try {
      let rows = await timeline.loadLatest();
      if (!isCurrent()) return rows;
      // A newer timeline generation may supersede this request during a rapid
      // close/reopen cycle. If this chat is still selected, immediately issue
      // one fresh latest-page request rather than accepting a cancelled load.
      if (rows === undefined && isCurrent()) {
        logger?.warn?.('messages.latest.load.superseded', { conversationId, retry: 1 });
        rows = await timeline.loadLatest();
      }
      if (!isCurrent()) return rows;
      const currentNode = node();
      // loadLatest can return undefined when its generation was invalidated by
      // a concurrent navigation/Realtime refresh. Repaint the current model
      // instead of treating that cancellation as a successful empty load.
      if (currentNode?.querySelector?.('.rim-msg-loading')) {
        await timeline.render();
      }
      if (isCurrent() && node()?.querySelector?.('.rim-msg-loading')) {
        const currentRows = getMessages?.() || [];
        node()!.innerHTML = currentRows.length
          ? '<div class="notice" role="status">История обновляется. Повторите открытие переписки.</div>'
          : '<div class="empty-state">Здесь пока нет сообщений.<br>Начни разговор.</div>';
      }
      return rows;
    } catch (error) {
      logger?.error?.('messages.latest.load.failed', error, { conversationId });
      if (isCurrent() && node()) {
        node()!.innerHTML = `<div class="notice" role="alert">Не удалось загрузить сообщения: ${escapeHtml(messageTimelineErrorMessage(error) || error)}</div>`;
      }
      throw error;
    }
  };

  const loadAndMarkActiveTimeline = async (expectedConversationId = null) => {
    const rows = await loadActiveTimeline(expectedConversationId);
    await markActiveConversationRead();
    return rows;
  };

  const onNetworkOnline = () => {
    if (!timeline.offlineFallback) return;
    void loadAndMarkActiveTimeline().catch(error =>
      logger?.warn?.('offline.messages.reconnect.refresh.failed', { message: messageTimelineErrorMessage(error) || String(error) })
    );
  };
  win.addEventListener?.('online', onNetworkOnline);
  lifecycle?.add?.(() => win.removeEventListener?.('online', onNetworkOnline));

  // The modular opener owns mark-read separately; keep the stable loader side-effect free.
  bindGlobal('rimLoadMessagesStable', loadActiveTimeline);
  bindGlobal('loadMessages', loadAndMarkActiveTimeline);
  const onE2EMessage = (event: Event) => {
    const message = (event as CustomEvent<{ message?: any }>).detail?.message;
    const conversationId = message?.conversationId || message?.conversation_id;
    if (!conversationId || String(getActiveConversation?.()?.id) !== String(conversationId)) return;
    timeline.refreshLocalMessages(conversationId).catch(error => logger?.warn?.('e2e.timeline.refresh.failed', { message: messageTimelineErrorMessage(error) || String(error) }));
  };
  win.addEventListener?.('rim:e2e-message', onE2EMessage);
  bindGlobal('subscribeToMessages', options => timeline.subscribe(options));
  const resetConversationTimeline = () => timeline.unsubscribe();
  bindGlobal('rimResetConversationTimeline', resetConversationTimeline);
  lifecycle?.add?.(() => {
    win.removeEventListener?.('rim:e2e-message', onE2EMessage);
    timeline.unsubscribe();
  });
  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });

  logger?.info?.('composition.messageTimelineSurface.bound', {});
  return {
    timeline,
    replyTargets,
    loadActiveTimeline,
    loadAndMarkActiveTimeline,
    updateHistoryButton,
    historyButton
  };
}
