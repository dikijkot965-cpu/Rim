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
export interface ChatAudienceWindow extends ChatInfoWindow, PinnedWindow {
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

  const chatInfo = new ChatInfoController({
    client,
    getUser: getChatInfoUser,
    getActiveConversation,
    getConversationList,
    getProfiles,
    conversationTitle,
    showModal,
    notify,
    logger,
    windowRef: win
  });
  container?.value?.('chatInfo', chatInfo);
  lifecycle?.add?.(() => chatInfo.dispose?.());
  win.openChatInfo = async () => {
    const result = await chatInfo.open();
    if (!result.ok && result.error?.message) notify?.(result.error.message);
    return result;
  };
  win.addGroupMember = async () => {
    const result = await chatInfo.addGroupMember();
    if (!result.ok && result.error?.message) notify?.(result.error.message);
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
    windowRef: win
  } satisfies PinnedMessagesControllerOptions);
  container?.value?.('pinnedMessages', pinnedMessages);
  win.__RIM_PINNED_MESSAGES_OWNED = true;
  win.openPinnedMessages = async () => {
    const result = await pinnedMessages.open();
    if (!result.ok && result.error?.message) notify?.(result.error.message);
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
