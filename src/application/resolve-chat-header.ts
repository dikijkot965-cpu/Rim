import { displayConversationTitle, isDirectConversation } from '../domain/conversation.js';
import type { ConversationPeer, ConversationSummary } from '../domain/conversation.ts';

export interface ResolvedPeerProfile extends ConversationPeer {
  readonly id?: string | number | null;
  readonly display_name?: string | null;
  readonly username?: string | null;
  readonly avatar_url?: string | null;
  readonly avatar_path?: string | null;
  readonly show_online?: boolean | null;
  readonly last_seen_at?: string | number | Date | null;
}

export interface ChatHeaderConversation extends ConversationSummary {
  readonly id?: string | number | null;
  readonly other_profile?: ResolvedPeerProfile | null;
  readonly peer_profile?: ResolvedPeerProfile | null;
  readonly other_user?: ResolvedPeerProfile | null;
}

export interface ChatHeaderUser { readonly id?: string | number | null; }
export interface ChatHeaderFailure { readonly message?: string; }
export interface ChatHeaderQueryResult<T> {
  readonly ok: boolean;
  readonly value?: T | null;
  readonly error?: ChatHeaderFailure | null;
}
export interface ChatHeaderRepository {
  getPeerPresence?: (peerId: string | number) => Promise<ChatHeaderQueryResult<Partial<ResolvedPeerProfile>>>;
  getDirectPeer?: (conversationId: string | number | null | undefined, userId: string | number | null | undefined) => Promise<ChatHeaderQueryResult<ResolvedPeerProfile>>;
}
export interface ChatHeaderLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
}
export interface ResolveChatHeaderOptions {
  readonly conversation: ChatHeaderConversation;
  readonly user?: ChatHeaderUser | null;
  readonly repository?: ChatHeaderRepository | null;
  readonly logger?: ChatHeaderLogger | null;
}
export interface ResolvedChatHeader {
  readonly title: string;
  readonly peer: ResolvedPeerProfile | null;
}

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message || 'Unknown error');
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Resolve a direct peer from cached conversation metadata first, then refresh
 * the authoritative profile/presence. A failed refresh never erases cached data.
 */
export async function resolveChatHeader({
  conversation,
  user,
  repository,
  logger
}: ResolveChatHeaderOptions): Promise<ResolvedChatHeader> {
  if (!isDirectConversation(conversation)) {
    return { title: displayConversationTitle(conversation, null), peer: null };
  }

  let peer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;

  try {
    if (peer?.id != null && typeof repository?.getPeerPresence === 'function') {
      const presence = await repository.getPeerPresence(peer.id);
      if (presence.ok && presence.value) peer = { ...peer, ...presence.value };
      else if (!presence.ok) {
        logger?.warn?.('chat.peer.presence.failed', {
          conversationId: conversation.id,
          message: presence.error?.message
        });
      }
    } else if (typeof repository?.getDirectPeer === 'function') {
      const result = await repository.getDirectPeer(conversation.id, user?.id);
      if (result.ok && result.value) peer = result.value;
      else if (!result.ok) {
        logger?.warn?.('chat.peer.resolve.failed', {
          conversationId: conversation.id,
          message: result.error?.message
        });
      }
    }
  } catch (error: unknown) {
    logger?.warn?.('chat.peer.resolve.exception', {
      conversationId: conversation.id,
      message: errorMessage(error)
    });
  }

  return { title: displayConversationTitle(conversation, peer), peer };
}
