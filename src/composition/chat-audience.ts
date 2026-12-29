import { ChatInfoController, type ChatInfoClient, type ChatInfoConversation, type ChatInfoControllerDependencies, type ChatInfoProfile, type ChatInfoWindow } from '../application/chat-info-controller.js';
import { PinnedMessagesController, type PinnedClient, type PinnedMessagesControllerOptions, type PinnedWindow } from '../application/pinned-messages-controller.js';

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
}
export interface ChatAudienceClient extends ChatInfoClient, PinnedClient {
  from(table: string): ChatAudienceQuery;
}
export interface ChatAudienceUser {
  readonly id: string | number;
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
export interface ChatAudienceWindow {
  readonly document?: Document;
  showModal?: (html: string) => void;
  closeModal?: () => void;
  openUserProfile?: (userId: string) => unknown;
  rimEnableE2EScope?: (kind: 'group', conversationId: string) => unknown;
  rimVerifyE2E?: () => unknown;
  openPersonalWallpaper?: () => unknown;
  prompt?: (message: string) => string | null;
  jumpToMessage?: (messageId: string, conversationId: string | number | undefined, createdAt: string | null) => void;
  unpinMessage?: (messageId: string) => void;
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
  readonly getUser?: () => ChatAudienceUser | null | undefined;
  readonly notify?: (message: string) => void;
  readonly getActiveConversation?: () => ChatAudienceConversation | null | undefined;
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
  getActiveConversation = () => null,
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
  const getChatInfoUser = () => {
    const user = getUser?.();
    return user?.id === undefined || user.id === null ? null : { id: String(user.id) };
  };

  const getChatInfoConversation = () => getActiveConversation?.() || null;
  const chatInfo = new ChatInfoController({
    client,
    getUser: getChatInfoUser,
    getActiveConversation: getChatInfoConversation,
    getConversationList,
    getProfiles,
    conversationTitle,
    showModal,
    notify,
    logger,
    windowRef: win as unknown as ChatInfoWindow
  });
  container?.value?.('chatInfo', chatInfo);
  lifecycle?.add?.(() => (chatInfo as ChatInfoController & { dispose?: () => void }).dispose?.());
  win.openChatInfo = async () => {
    const result = await chatInfo.open();
    if (!result.ok) { const message = resultErrorMessage(result.error); if (message) notify?.(message); }
    return result;
  };
  win.addGroupMember = async () => {
    const result = await chatInfo.addGroupMember();
    if (!result.ok) { const message = resultErrorMessage(result.error); if (message) notify?.(message); }
    return result;
  };

  const pinnedMessages = new PinnedMessagesController({
    client,
    getUser,
    getActiveConversation: () => win.activeConversation || null,
    notify,
    featureError: (message, error) => {
      if (typeof win.featureError === 'function') win.featureError(message, error);
      else notify?.(message);
    },
    logger,
    windowRef: win as unknown as PinnedWindow
  } satisfies PinnedMessagesControllerOptions);
  container?.value?.('pinnedMessages', pinnedMessages);
  win.__RIM_PINNED_MESSAGES_OWNED = true;
  win.openPinnedMessages = async () => {
    const result = await pinnedMessages.open();
    if (!result.ok) { const message = resultErrorMessage(result.error); if (message) notify?.(message); }
    return result;
  };
  win.pinMessage = async (messageId: unknown) => {
    const user = getUser?.();
    const conversation = win.activeConversation || null;
    if (!user?.id || !conversation?.id || !messageId) {
      notify?.('Не удалось закрепить сообщение: чат или пользователь не определён.');
      return { ok: false };
    }
    const { error } = await client.from('message_pins').upsert({
      user_id: String(user.id),
      conversation_id: String(conversation.id),
      message_id: String(messageId)
    }, { onConflict: 'user_id,message_id' });
    if (error) {
      logger?.warn?.('message.pin.failed', { message: error.message });
      notify?.('Не удалось закрепить сообщение.');
      return { ok: false, error };
    }
    notify?.('Сообщение добавлено в закреплённые.');
    return { ok: true };
  };
  lifecycle?.add?.(() => {
    win.__RIM_PINNED_MESSAGES_OWNED = false;
    pinnedMessages.dispose?.();
  });

  logger?.info?.('composition.chatAudience.bound', {});
  return { chatInfo, pinnedMessages };
}
