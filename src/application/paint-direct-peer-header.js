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
} = {}) {
  if (!conversation || conversation.type !== 'direct') return null;
  if (!isCurrent()) return null;

  const cachedPeer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
  const rawFallback = String(conversation.title || '').trim();
  const genericFallback = ['Личная переписка', 'Личные сообщения', 'Переписка'].includes(rawFallback);
  const cachedTitle = cachedPeer?.display_name?.trim()
    || cachedPeer?.username?.trim()
    || (!genericFallback ? rawFallback : '');

  const titleNode = documentRef.getElementById?.('chatHeadName');
  if (titleNode) titleNode.textContent = cachedTitle || '\u00a0';
  const avatarNode = documentRef.getElementById?.('chatHeadAvatar');
  const status = documentRef.getElementById?.('chatHeadStatus');
  const paintStatus = peer => {
    if (!status) return;
    if (!peer) {
      status.textContent = '';
      status.hidden = true;
      status.setAttribute?.('aria-hidden', 'true');
      return;
    }
    const seenAt = peer.last_seen_at ? new Date(peer.last_seen_at) : null;
    const visible = peer.showOnline === true || peer.show_online === true;
    const validSeen = seenAt && Number.isFinite(seenAt.getTime()) && seenAt.getTime() <= Date.now();
    const online = visible && validSeen && (Date.now() - seenAt.getTime() < 120000);
    status.textContent = !visible
      ? 'Статус скрыт'
      : (online ? 'В сети' : (validSeen ? `Был(а) в сети ${seenAt.toLocaleString('ru-RU')}` : ''));
    status.hidden = !status.textContent;
    status.setAttribute?.('aria-hidden', status.hidden ? 'true' : 'false');
  };
  // Paint cached identity and presence before any network-backed presence refresh.
  paintStatus(cachedPeer);
  const cachedAvatarTask = applyPeerAvatar
    ? applyPeerAvatar(avatarNode, cachedPeer, cachedTitle || 'П', sequence)
    : Promise.resolve(null);

  const resolved = await resolveChatHeader({
    conversation,
    user,
    repository,
    logger
  });

  if (!isCurrent()) return null;
  const resolvedTitle = ['Личная переписка', 'Личные сообщения', 'Переписка'].includes(String(resolved.title || '').trim())
    ? (cachedTitle || '\u00a0')
    : (resolved.title || cachedTitle || '\u00a0');
  if (titleNode) {
    titleNode.textContent = resolvedTitle;
    const username = resolved.peer?.username;
    const canOpenProfile = Boolean(resolved.peer?.id || username);
    // ConversationShellController owns click and keyboard activation for the
    // complete header surface. Do not install a second onclick here: bubbling
    // would otherwise open the same profile twice.
    titleNode.onclick = null;
    if (titleNode.style) titleNode.style.cursor = canOpenProfile ? 'pointer' : '';
    titleNode.setAttribute?.('role', canOpenProfile ? 'button' : 'heading');
    titleNode.setAttribute?.('tabindex', canOpenProfile ? '0' : '-1');
    titleNode.setAttribute?.('aria-label', canOpenProfile
      ? 'Открыть профиль ' + (username ? '@' + username : resolved.title)
      : resolved.title);
    if (avatarNode) {
      avatarNode.onclick = null;
      if (avatarNode.style) avatarNode.style.cursor = canOpenProfile ? 'pointer' : '';
      avatarNode.setAttribute?.('role', canOpenProfile ? 'button' : 'img');
      avatarNode.setAttribute?.('tabindex', canOpenProfile ? '0' : '-1');
      avatarNode.setAttribute?.('aria-label', canOpenProfile
        ? 'Открыть профиль ' + (username ? '@' + username : resolved.title)
        : resolved.title);
    }
  }

  paintStatus(resolved.peer || cachedPeer);

  if (applyPeerAvatar) {
    const resolvedPeerHasAvatarState = Boolean(resolved.peer?.avatar_path || resolved.peer?.avatar_url);
    // Presence lookups may return a smaller peer projection than the cached
    // conversation. A partial response must not invalidate a valid cached avatar.
    if (resolvedPeerHasAvatarState) {
      await Promise.all([
        cachedAvatarTask,
        applyPeerAvatar(avatarNode, resolved.peer, resolved.title, sequence)
      ]);
    } else {
      await cachedAvatarTask;
    }
  }

  return resolved;
}
