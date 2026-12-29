import { ReadReceiptController } from '../application/read-receipt-controller.ts';
import { MessageDecorationsController } from '../application/message-decorations-controller.ts';
import { MessageListRenderer } from '../application/message-list-renderer.ts';
import { TypingPresenceController } from '../application/typing-presence-controller.ts';
import { OwnPresenceController } from '../application/own-presence-controller.ts';
import { bindAuthStateSubscription } from '../core/auth-state-subscription.ts';
import { VoiceMessageController, type VoiceMessageControllerOptions } from '../application/voice-message-controller.ts';
import { PinnedMessagesController } from '../application/pinned-messages-controller.ts';

export interface ChatRuntimeContainer { value?(key: string, value: unknown): unknown; has?(key: string): boolean; get?(key: string): any; }
export interface ChatRuntimeLifecycle { add?(cleanup: () => unknown): unknown; }
export interface ChatRuntimeLogger { info?(event: string, context?: Record<string, unknown>): void; warn?(event: string, context?: Record<string, unknown>): void; }
export interface ChatRuntimeSurfaceDependencies {
  client: any;
  e2eScopeRepository?: VoiceMessageControllerOptions['e2eScopeRepository'];
  e2eRuntime?: VoiceMessageControllerOptions['e2eRuntime'];
  e2eEncryptedMediaStorageEnabled?: boolean;
  getUser?: () => { id: string | number } | null | undefined;
  getActiveConversation?: () => { id: string | number; type: string; is_private?: boolean } | null | undefined;
  getMessages?: () => any[];
  notify?: (message: string) => void;
  logger?: ChatRuntimeLogger | null;
  container?: ChatRuntimeContainer | null;
  lifecycle?: ChatRuntimeLifecycle | null;
  pinnedMessages?: PinnedMessagesController | null;
  documentRef?: Document;
  windowRef?: any;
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
  windowRef = globalThis.window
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
    getActiveConversation,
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
          if (container?.has?.('messageOutbox')) outbox = container.get('messageOutbox');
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

