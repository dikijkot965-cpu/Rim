import { ReadReceiptController, type ReadReceiptControllerOptions, type ReadReceiptMessage } from '../application/read-receipt-controller.ts';
import { MessageDecorationsController, type MessageDecorationsControllerOptions, type MessageDecorationMessage } from '../application/message-decorations-controller.ts';
import { MessageListRenderer, type MessageRendererOptions, type MessageRendererMessage } from '../application/message-list-renderer.ts';
import { TypingPresenceController, type TypingPresenceControllerOptions, type PresenceConnectionStatus } from '../application/typing-presence-controller.ts';
import { OwnPresenceController, type OwnPresenceOptions } from '../application/own-presence-controller.ts';
import { bindAuthStateSubscription } from '../core/auth-state-subscription.ts';
import { VoiceMessageController, type VoiceMessageControllerOptions, type VoiceMessageClient } from '../application/voice-message-controller.ts';
import { PinnedMessagesController, type PinnedMessagesControllerOptions } from '../application/pinned-messages-controller.ts';

export interface ChatRuntimeOutbox {
  toLocalMessages?(conversationId: string | number, userId: string | number | undefined): MessageRendererMessage[];
}

export interface ChatRuntimeContainer {
  value?(key: string, value: unknown): unknown;
  has?(key: 'messageOutbox'): boolean;
  get?(key: 'messageOutbox'): ChatRuntimeOutbox | null | undefined;
  get?(key: 'connectionStatus'): PresenceConnectionStatus | null | undefined;
}
export interface ChatRuntimeLifecycle { add?(cleanup: () => unknown): unknown; }
export interface ChatRuntimeLogger {
  info?(event: string, context?: Record<string, unknown>): void;
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface ChatRuntimeUser { readonly id: string | number }
export interface ChatRuntimeConversation {
  readonly id: string | number;
  readonly type: string;
  readonly is_private?: boolean;
}
export type ChatRuntimeMessage = MessageRendererMessage & MessageDecorationMessage & ReadReceiptMessage;
export type ChatRuntimeClient =
  & NonNullable<ReadReceiptControllerOptions['client']>
  & NonNullable<MessageDecorationsControllerOptions['client']>
  & NonNullable<MessageRendererOptions['client']>
  & NonNullable<TypingPresenceControllerOptions['client']>
  & NonNullable<OwnPresenceOptions['client']>
  & NonNullable<VoiceMessageControllerOptions['client']>
  & NonNullable<PinnedMessagesControllerOptions['client']>;
export interface ChatRuntimeWindow extends Window {
  __RIM_READ_RECEIPTS_OWNED?: boolean;
  __RIM_MESSAGE_DECORATIONS_OWNED?: boolean;
  __rimMessageOutbox?: ChatRuntimeOutbox | null;
  __rimMessageListRenderer?: { setDeliveryContext?(context: { readonly peerReadAt: number | null; readonly receiptsEnabled: boolean }): void };
  openPinnedMessages?: () => unknown;
  refreshPinnedMessageBanner?: () => unknown;
  __RIM_VOICE_OWNED?: boolean;
  rimStartVoiceMessage?: () => unknown;
  loadMessages?: () => unknown | Promise<unknown>;
  moveChatToTop?: (id: string, createdAt: string, preview: string) => unknown;
  __RIM_TYPING_PRESENCE_OWNED?: boolean;
  __RIM_OWN_PRESENCE_OWNED?: boolean;
}
export interface ChatRuntimeSurfaceDependencies {
  readonly client: ChatRuntimeClient;
  readonly e2eScopeRepository?: VoiceMessageControllerOptions['e2eScopeRepository'];
  readonly e2eRuntime?: VoiceMessageControllerOptions['e2eRuntime'];
  readonly e2eEncryptedMediaStorageEnabled?: boolean;
  readonly getUser: () => ChatRuntimeUser | null;
  readonly getActiveConversation: () => ChatRuntimeConversation | null;
  readonly getMessages: () => ChatRuntimeMessage[];
  readonly notify?: (message: string) => void;
  readonly logger?: ChatRuntimeLogger | null;
  readonly container?: ChatRuntimeContainer | null;
  readonly lifecycle?: ChatRuntimeLifecycle | null;
  readonly pinnedMessages?: PinnedMessagesController | null;
  readonly documentRef?: Document;
  readonly windowRef?: ChatRuntimeWindow;
}
export interface ChatRuntimeSurfaceControllers { readReceipts: ReadReceiptController; messageDecorations: MessageDecorationsController; messageListRenderer: MessageListRenderer; voiceMessages: VoiceMessageController; typingPresence: TypingPresenceController; ownPresence: OwnPresenceController; }

/** Composition: in-chat runtime — receipts, decorations, list renderer, typing, presence, voice. */
export function bindChatRuntimeSurface({
  client,
  e2eScopeRepository = null,
  e2eRuntime = null,
  e2eEncryptedMediaStorageEnabled = false,
  getUser,
  getActiveConversation,
  getMessages,
  notify,
  logger,
  container,
  lifecycle,
  pinnedMessages: sharedPinnedMessages = null,
  documentRef = globalThis.document,
  windowRef = globalThis.window as ChatRuntimeWindow
}: ChatRuntimeSurfaceDependencies): ChatRuntimeSurfaceControllers {
  const win = windowRef;

  const readReceipts = new ReadReceiptController({
    client,
    getUser,
    getActiveConversation,
    getMessages,
    getPreferences: () => {
      try { return JSON.parse(localStorage.getItem('rim_privacy_preferences_v1') || '{}'); }
      catch { return {}; }
    },
    logger
  });
  container?.value?.('readReceipts', readReceipts);
  win.__RIM_READ_RECEIPTS_OWNED = true;
  lifecycle?.add?.(() => { win.__RIM_READ_RECEIPTS_OWNED = false; });

  const messageDecorations = new MessageDecorationsController({
    client,
    getUser,
    getMessages,
    logger
  });
  container?.value?.('messageDecorations', messageDecorations);
  win.__RIM_MESSAGE_DECORATIONS_OWNED = true;
  lifecycle?.add?.(() => { win.__RIM_MESSAGE_DECORATIONS_OWNED = false; });

  const messageListRenderer = new MessageListRenderer({
    getOutboxMessages: () => {
      try {
        const convId = getActiveConversation?.()?.id;
        const userId = getUser?.()?.id;
        let outbox = null;
        try {
          if (container?.has?.('messageOutbox')) outbox = container.get?.('messageOutbox');
        } catch { /* ignore */ }
        outbox = outbox || win.__rimMessageOutbox || null;
        if (!outbox || !convId) return [];
        return outbox.toLocalMessages?.(convId, userId) || [];
      } catch { return []; }
    },
    client,
    getUser,
    getActiveConversation,
    getMessages,
    logger
  });
  container?.value?.('messageListRenderer', messageListRenderer);

  const pinnedMessages = sharedPinnedMessages || new PinnedMessagesController({
    client, getUser, getActiveConversation, notify,
    windowRef: win, documentRef, logger
  });
  if (!sharedPinnedMessages) {
    container?.value?.('pinnedMessages', pinnedMessages);
    lifecycle?.add?.(() => pinnedMessages.dispose?.());
  }
  const previousOpenPinnedMessages = win.openPinnedMessages;
  const openPinnedMessages = () => pinnedMessages.open();
  const refreshPinnedMessageBanner = () => pinnedMessages.renderCompactBanner();
  win.openPinnedMessages = openPinnedMessages;
  win.refreshPinnedMessageBanner = refreshPinnedMessageBanner;
  lifecycle?.add?.(() => {
    if (win.openPinnedMessages === openPinnedMessages) {
      if (previousOpenPinnedMessages) win.openPinnedMessages = previousOpenPinnedMessages;
      else delete win.openPinnedMessages;
    }
    if (win.refreshPinnedMessageBanner === refreshPinnedMessageBanner) delete win.refreshPinnedMessageBanner;
  });
  win.__rimMessageListRenderer = messageListRenderer;
  lifecycle?.add?.(() => { try { delete win.__rimMessageListRenderer; } catch {} });

  const voiceMessages = new VoiceMessageController({
    client,
    e2eScopeRepository,
    e2eRuntime,
    e2eEncryptedMediaStorageEnabled,
    getUser,
    getActiveConversation,
    notify,
    reloadMessages: async () => { await win.loadMessages?.(); },
    moveChatToTop: (id, createdAt, preview) => {
      try { win.moveChatToTop?.(id, createdAt, preview); } catch { /* optional */ }
    },
    logger
  });
  container?.value?.('voiceMessages', voiceMessages);
  win.__RIM_VOICE_OWNED = true;
  // ComposerChromeController owns the visible mic button's click listener.
  // Expose the action through the exact global entrypoint it invokes.
  const startVoiceMessage = () => voiceMessages.toggleRecording();
  win.rimStartVoiceMessage = startVoiceMessage;
  voiceMessages.ensureButton();
  lifecycle?.add?.(() => {
    win.__RIM_VOICE_OWNED = false;
    if (win.rimStartVoiceMessage === startVoiceMessage) {
      delete win.rimStartVoiceMessage;
    }
    voiceMessages.dispose();
  });
  let voiceRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  let voiceDisposed = false;
  const unsubscribeVoiceAuth = bindAuthStateSubscription(client, event => {
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
      if (voiceRefreshTimer) clearTimeout(voiceRefreshTimer);
      voiceRefreshTimer = setTimeout(() => {
        voiceRefreshTimer = null;
        if (!voiceDisposed) voiceMessages.ensureButton();
      }, 0);
    }
  }, logger, 'voice');
  lifecycle?.add?.(() => {
    voiceDisposed = true;
    if (voiceRefreshTimer) {
      clearTimeout(voiceRefreshTimer);
      voiceRefreshTimer = null;
    }
    unsubscribeVoiceAuth?.();
  });

  const typingPresence = new TypingPresenceController({
    client,
    connectionStatus: container?.get?.('connectionStatus') || null,
    getUser,
    getActiveConversation,
    logger
  });
  container?.value?.('typingPresence', typingPresence);
  win.__RIM_TYPING_PRESENCE_OWNED = true;
  typingPresence.bindInput();
  lifecycle?.add?.(() => {
    win.__RIM_TYPING_PRESENCE_OWNED = false;
    return typingPresence.dispose();
  });

  const ownPresence = new OwnPresenceController({
    client,
    getUser,
    logger
  });
  container?.value?.('ownPresence', ownPresence);
  win.__RIM_OWN_PRESENCE_OWNED = true;
  ownPresence.start();
  lifecycle?.add?.(() => {
    win.__RIM_OWN_PRESENCE_OWNED = false;
    ownPresence.dispose();
  });
  const unsubscribeOwnPresenceAuth = bindAuthStateSubscription(client, event => {
    if (event === 'SIGNED_OUT') ownPresence.stop();
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') ownPresence.start();
  }, logger, 'own-presence');
  lifecycle?.add?.(() => unsubscribeOwnPresenceAuth?.());

  logger?.info?.('composition.chatRuntimeSurface.bound', {});
  return {
    readReceipts,
    messageDecorations,
    messageListRenderer,
    voiceMessages,
    typingPresence,
    ownPresence
  };
}

