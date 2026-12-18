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
    const openProfile = () => {
      if (resolved.peer?.id && typeof windowRef?.showUserProfile === 'function') return windowRef.showUserProfile(resolved.peer);
      if (username) return windowRef?.findUserByName?.(username);
      return null;
    };
    titleNode.onclick = resolved.peer?.id || username ? openProfile : null;
    if (titleNode.style) titleNode.style.cursor = titleNode.onclick ? 'pointer' : '';
    titleNode.setAttribute?.('role', titleNode.onclick ? 'button' : 'heading');
    titleNode.setAttribute?.('tabindex', titleNode.onclick ? '0' : '-1');
    titleNode.setAttribute?.('aria-label', titleNode.onclick ? 'Открыть профиль ' + (username ? '@' + username : resolved.title) : resolved.title);
    if (titleNode.onclick && titleNode.dataset && !titleNode.dataset.rimProfileKeydown) {
      titleNode.dataset.rimProfileKeydown = '1';
      titleNode.addEventListener?.('keydown', event => {
        if ((event.key === 'Enter' || event.key === ' ') && typeof titleNode.onclick === 'function') {
          event.preventDefault(); titleNode.onclick();
        }
      });
    }
    if (avatarNode) {
      avatarNode.onclick = openProfile;
      avatarNode.style && (avatarNode.style.cursor = titleNode.onclick ? 'pointer' : '');
      avatarNode.setAttribute?.('role', titleNode.onclick ? 'button' : 'img');
      avatarNode.setAttribute?.('tabindex', titleNode.onclick ? '0' : '-1');
      avatarNode.setAttribute?.('aria-label', titleNode.onclick ? 'Открыть профиль ' + (username ? '@' + username : resolved.title) : resolved.title);
      if (titleNode.onclick && avatarNode.dataset && !avatarNode.dataset.rimProfileKeydown) {
        avatarNode.dataset.rimProfileKeydown = '1';
        avatarNode.addEventListener?.('keydown', event => {
          if ((event.key === 'Enter' || event.key === ' ') && typeof avatarNode.onclick === 'function') {
            event.preventDefault(); avatarNode.onclick();
          }
        });
      }
    }
  }

  paintStatus(resolved.peer || cachedPeer);

  if (applyPeerAvatar) {
    await Promise.all([
      cachedAvatarTask,
      applyPeerAvatar(avatarNode, resolved.peer, resolved.title, sequence)
    ]);
  }

  return resolved;
}
