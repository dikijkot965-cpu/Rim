export interface DirectPeerHeaderProfile {
  readonly id?: string | number | null;
  readonly display_name?: string | null;
  readonly username?: string | null;
  readonly avatar_path?: string | null;
  readonly avatar_url?: string | null;
  readonly last_seen_at?: string | number | Date | null;
  readonly showOnline?: boolean;
  readonly show_online?: boolean;
}

export interface DirectPeerHeaderConversation {
  readonly id?: string | number | null;
  readonly type?: string | null;
  readonly title?: string | null;
  readonly other_profile?: DirectPeerHeaderProfile | null;
  readonly peer_profile?: DirectPeerHeaderProfile | null;
  readonly other_user?: DirectPeerHeaderProfile | null;
}

export interface DirectPeerHeaderResolved {
  readonly title?: string | null;
  readonly peer?: DirectPeerHeaderProfile | null;
}

export interface DirectPeerHeaderDocument {
  getElementById(id: string): HTMLElement | null;
}

export interface DirectPeerHeaderLogger {
  warn?(event: string, context?: Record<string, unknown>): void;
}

export interface PaintDirectPeerHeaderOptions {
  readonly conversation?: DirectPeerHeaderConversation | null;
  readonly user?: unknown;
  readonly repository?: unknown;
  readonly resolveChatHeader: (context: {
    conversation: DirectPeerHeaderConversation;
    user: unknown;
    repository: unknown;
    logger: DirectPeerHeaderLogger | null;
  }) => Promise<DirectPeerHeaderResolved>;
  readonly applyPeerAvatar?: (
    node: HTMLElement | null,
    peer: DirectPeerHeaderProfile | null,
    fallback: string,
    sequence: number
  ) => Promise<unknown>;
  readonly documentRef?: DirectPeerHeaderDocument | null;
  readonly windowRef?: unknown;
  readonly isCurrent?: () => boolean;
  readonly sequence?: number;
  readonly logger?: DirectPeerHeaderLogger | null;
}

/**
 * Paints direct-chat header title, online status and avatar after open.
 * Sequence-aware: callers pass isCurrent() to drop stale navigations.
 */
export async function paintDirectPeerHeader({
  conversation,
  user,
  repository,
  resolveChatHeader,
  applyPeerAvatar,
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  isCurrent = () => true,
  sequence = 0,
  logger = null
}: PaintDirectPeerHeaderOptions): Promise<DirectPeerHeaderResolved | null> {
  void windowRef;
  if (!conversation || conversation.type !== 'direct') return null;
  if (!isCurrent()) return null;

  const cachedPeer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
  const rawFallback = String(conversation.title || '').trim();
  const genericFallback = ['Личная переписка', 'Личные сообщения', 'Переписка'].includes(rawFallback);
  const cachedTitle = cachedPeer?.display_name?.trim()
    || cachedPeer?.username?.trim()
    || (!genericFallback ? rawFallback : '');

  const titleNode = documentRef?.getElementById?.('chatHeadName') || null;
  if (titleNode) titleNode.textContent = cachedTitle || '\u00a0';
  const avatarNode = documentRef?.getElementById?.('chatHeadAvatar') || null;
  const status = documentRef?.getElementById?.('chatHeadStatus') || null;
  const paintStatus = (peer: DirectPeerHeaderProfile | null): void => {
    if (!status) return;
    if (!peer) {
      status.textContent = '';
      status.hidden = true;
      status.setAttribute?.('aria-hidden', 'true');
      return;
    }
    const seenAt = peer.last_seen_at ? new Date(peer.last_seen_at) : null;
    const visible = peer.showOnline === true || peer.show_online === true;
    const validSeen = Boolean(seenAt && Number.isFinite(seenAt.getTime()) && seenAt.getTime() <= Date.now());
    const online = Boolean(visible && validSeen && seenAt && (Date.now() - seenAt.getTime() < 120000));
    const seenAtLabel = seenAt && validSeen ? seenAt.toLocaleString('ru-RU') : '';
    status.textContent = !visible
      ? 'Статус скрыт'
      : (online ? 'В сети' : (seenAtLabel ? `Был(а) в сети ${seenAtLabel}` : ''));
    status.hidden = !status.textContent;
    status.setAttribute?.('aria-hidden', status.hidden ? 'true' : 'false');
  };

  paintStatus(cachedPeer);
  const cachedAvatarTask = applyPeerAvatar
    ? applyPeerAvatar(avatarNode, cachedPeer, cachedTitle || 'П', sequence)
    : Promise.resolve(null);

  const resolved = await resolveChatHeader({ conversation, user, repository, logger });
  if (!isCurrent()) return null;

  const resolvedTitle = ['Личная переписка', 'Личные сообщения', 'Переписка'].includes(String(resolved.title || '').trim())
    ? (cachedTitle || '\u00a0')
    : (resolved.title || cachedTitle || '\u00a0');
  if (titleNode) {
    titleNode.textContent = resolvedTitle;
    const username = resolved.peer?.username;
    const canOpenProfile = Boolean(resolved.peer?.id || username);
    /*! @preserve ConversationShellController owns click and keyboard activation for the header. */
    titleNode.onclick = null;
    if (titleNode.style) titleNode.style.cursor = canOpenProfile ? 'pointer' : '';
    titleNode.setAttribute('role', canOpenProfile ? 'button' : 'heading');
    titleNode.setAttribute('tabindex', canOpenProfile ? '0' : '-1');
    titleNode.setAttribute('aria-label', canOpenProfile
      ? 'Открыть профиль ' + (username ? '@' + username : resolved.title || '')
      : resolved.title || '');
    if (avatarNode) {
      avatarNode.onclick = null;
      if (avatarNode.style) avatarNode.style.cursor = canOpenProfile ? 'pointer' : '';
      avatarNode.setAttribute('role', canOpenProfile ? 'button' : 'img');
      avatarNode.setAttribute('tabindex', canOpenProfile ? '0' : '-1');
      avatarNode.setAttribute('aria-label', canOpenProfile
        ? 'Открыть профиль ' + (username ? '@' + username : resolved.title || '')
        : resolved.title || '');
    }
  }

  paintStatus(resolved.peer || cachedPeer);
  if (applyPeerAvatar) {
    const resolvedPeerHasAvatarState = Boolean(resolved.peer?.avatar_path || resolved.peer?.avatar_url);
    if (resolvedPeerHasAvatarState) {
      await Promise.all([
        cachedAvatarTask,
        applyPeerAvatar(avatarNode, resolved.peer || null, resolved.title || cachedTitle || 'П', sequence)
      ]);
    } else {
      await cachedAvatarTask;
    }
  }

  return resolved;
}
