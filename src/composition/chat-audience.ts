import {
  ChatInfoController,
  type ChatInfoClient,
  type ChatInfoConversation,
  type ChatInfoControllerDependencies,
  type ChatInfoWindow
} from '../application/chat-info-controller.js';
import {
  PinnedMessagesController,
  type PinnedClient,
  type PinnedMessagesControllerOptions,
  type PinnedWindow
} from '../application/pinned-messages-controller.js';
import { bindOwnedGlobal, type GlobalLeaseTarget } from '../core/global-lease.ts';

interface ChatAudienceQueryResult {
  readonly data: unknown;
  readonly error: Error | null;
}
interface ChatAudienceQuery extends PromiseLike<ChatAudienceQueryResult> {
  select(columns?: string): ChatAudienceQuery;
  eq(column: string, value: unknown): ChatAudienceQuery;
  in(column: string, values: readonly string[]): ChatAudienceQuery;
  order(column: string, options?: { readonly ascending?: boolean }): ChatAudienceQuery;
  limit(count: number): ChatAudienceQuery;
  maybeSingle(): Promise<ChatAudienceQueryResult>;
  insert(payload: Record<string, string>): Promise<ChatAudienceQueryResult>;
  upsert(payload: Record<string, string>, options?: { readonly onConflict?: string }): Promise<ChatAudienceQueryResult>;
  delete(): ChatAudienceQuery;
}

export interface ChatAudienceClient extends ChatInfoClient, PinnedClient {
  from(table: string): ChatAudienceQuery;
}
export interface ChatAudienceUser {
  readonly id: string;
}
export interface ChatAudienceConversation extends ChatInfoConversation {
  readonly id: string;
}
export interface ChatAudienceLogger {
  info?: (event: string, details?: Record<string, unknown>) => void;
  warn?: (event: string, details?: Record<string, unknown>) => void;
}
export interface ChatAudienceContainer {
  value?: (key: 'chatInfo' | 'pinnedMessages', value: ChatInfoController | PinnedMessagesController) => unknown;
}
export interface ChatAudienceLifecycle {
  add?: (dispose: () => void) => unknown;
}
export interface ChatAudienceWindow extends GlobalLeaseTarget {
  readonly document?: Document;
  showModal?: (html: string) => unknown;
  closeModal?: () => void;
  openUserProfile?: (userId: string) => unknown;
  rimEnableE2EScope?: (kind: 'group', conversationId: string) => unknown;
  rimVerifyE2E?: () => unknown;
  openPersonalWallpaper?: () => unknown;
  prompt?: (message: string) => string | null;
  jumpToMessage?: (messageId: string, conversationId: string | number | undefined, createdAt: string | null) => void;
  unpinMessage?: (messageId: string) => unknown | Promise<unknown>;
  activeConversation?: ChatAudienceConversation | null;
  featureError?: (message: string, error: unknown) => void;
  openChatInfo?: () => Promise<unknown>;
  addGroupMember?: () => Promise<unknown>;
  openPinnedMessages?: () => Promise<unknown>;
  pinMessage?: (messageId: unknown) => Promise<{ readonly ok: boolean; readonly error?: unknown }>;
  __RIM_PINNED_MESSAGES_OWNED?: boolean;
}
export interface BindChatAudienceOptions {
  readonly client: ChatAudienceClient;
  readonly getUser?: () => ChatAudienceUser | null;
  readonly notify?: (message: string) => void;
  readonly getActiveConversation?: (() => ChatAudienceConversation | null) | null;
  readonly getConversationList?: () => unknown;
  readonly getProfiles?: ChatInfoControllerDependencies['getProfiles'];
  readonly conversationTitle?: ChatInfoControllerDependencies['conversationTitle'];
  readonly showModal?: ChatInfoControllerDependencies['showModal'];
  readonly logger?: ChatAudienceLogger | null;
  readonly container?: ChatAudienceContainer | null;
  readonly lifecycle?: ChatAudienceLifecycle | null;
  readonly windowRef?: ChatAudienceWindow;
}
export interface ChatAudienceBinding {
  readonly chatInfo: ChatInfoController;
  readonly pinnedMessages: PinnedMessagesController;
}

type PinMutationResult = { readonly ok: true } | { readonly ok: false; readonly error?: unknown };

function resultErrorMessage(error: unknown): string | null {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    return message ? String(message) : null;
  }
  return null;
}

export function bindChatAudience({
  client,
  getUser,
  notify = () => {},
  getActiveConversation = null,
  getConversationList = () => null,
  getProfiles = null,
  conversationTitle = null,
  showModal = null,
  logger = null,
  container = null,
  lifecycle = null,
  windowRef = globalThis.window as unknown as ChatAudienceWindow
}: BindChatAudienceOptions): ChatAudienceBinding {
  const win = windowRef;
  const readActiveConversation = getActiveConversation || (() => win.activeConversation || null);
  const globalCleanups: Array<() => void> = [];
  const bindGlobal = (key: string, handler: unknown): void => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };

  const chatInfo = new ChatInfoController({
    client,
    getUser,
    getActiveConversation: readActiveConversation,
    getConversationList,
    getProfiles,
    conversationTitle,
    showModal,
    notify,
    logger,
    windowRef: win as unknown as ChatInfoWindow
  });
  container?.value?.('chatInfo', chatInfo);

  let pinnedMessages: PinnedMessagesController | null = null;
  const mutatePin = async (action: 'pin' | 'unpin', messageId: unknown): Promise<PinMutationResult> => {
    const user = getUser?.();
    const conversation = readActiveConversation();
    if (!user?.id || !conversation?.id || (typeof messageId !== 'string' && typeof messageId !== 'number') || !String(messageId)) {
      const message = action === 'pin'
        ? 'Не удалось закрепить сообщение: чат или пользователь не определён.'
        : 'Не удалось убрать закреплённое сообщение: чат или пользователь не определён.';
      notify?.(message);
      return { ok: false };
    }

    const userId = String(user.id);
    const conversationId = String(conversation.id);
    const normalizedMessageId = String(messageId);
    const query = client.from('message_pins');
    const { error } = action === 'pin'
      ? await query.upsert({
          user_id: userId,
          conversation_id: conversationId,
          message_id: normalizedMessageId
        }, { onConflict: 'user_id,message_id' })
      : await query.delete()
          .eq('user_id', userId)
          .eq('conversation_id', conversationId)
          .eq('message_id', normalizedMessageId);

    if (error) {
      logger?.warn?.(action === 'pin' ? 'message.pin.failed' : 'message.unpin.failed', {
        message: error.message,
        conversationId,
        messageId: normalizedMessageId
      });
      notify?.(action === 'pin' ? 'Не удалось закрепить сообщение.' : 'Не удалось убрать закреплённое сообщение.');
      return { ok: false, error };
    }

    await pinnedMessages?.renderCompactBanner({ force: true });
    notify?.(action === 'pin' ? 'Сообщение добавлено в закреплённые.' : 'Сообщение убрано из закреплённых.');
    return { ok: true };
  };

  pinnedMessages = new PinnedMessagesController({
    client,
    getUser,
    getActiveConversation: readActiveConversation,
    notify,
    featureError: (message, error) => {
      if (typeof win.featureError === 'function') win.featureError(message, error);
      else notify?.(message);
    },
    logger,
    unpinMessage: messageId => mutatePin('unpin', messageId),
    windowRef: win as unknown as PinnedWindow
  } satisfies PinnedMessagesControllerOptions);
  container?.value?.('pinnedMessages', pinnedMessages);

  bindGlobal('openChatInfo', async () => {
    const result = await chatInfo.open();
    if (!result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  });
  bindGlobal('addGroupMember', async () => {
    const result = await chatInfo.addGroupMember();
    if (!result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  });
  bindGlobal('__RIM_PINNED_MESSAGES_OWNED', true);
  bindGlobal('openPinnedMessages', async () => {
    const result = await pinnedMessages?.open();
    if (result && !result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  });
  bindGlobal('pinMessage', (messageId: unknown) => mutatePin('pin', messageId));
  bindGlobal('unpinMessage', (messageId: unknown) => mutatePin('unpin', messageId));

  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
    (chatInfo as ChatInfoController & { dispose?: () => void }).dispose?.();
    pinnedMessages?.dispose?.();
  });

  logger?.info?.('composition.chatAudience.bound', {});
  return { chatInfo, pinnedMessages };
}
