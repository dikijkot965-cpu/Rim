async function paintDirectPeerHeader({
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
}) {
  void windowRef;
  if (!conversation || conversation.type !== "direct") return null;
  if (!isCurrent()) return null;
  const cachedPeer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
  const rawFallback = String(conversation.title || "").trim();
  const genericFallback = ["\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430", "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F", "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430"].includes(rawFallback);
  const cachedTitle = cachedPeer?.display_name?.trim() || cachedPeer?.username?.trim() || (!genericFallback ? rawFallback : "");
  const titleNode = documentRef?.getElementById?.("chatHeadName") || null;
  if (titleNode) titleNode.textContent = cachedTitle || "\xA0";
  const avatarNode = documentRef?.getElementById?.("chatHeadAvatar") || null;
  const status = documentRef?.getElementById?.("chatHeadStatus") || null;
  const paintStatus = (peer) => {
    if (!status) return;
    if (!peer) {
      status.textContent = "";
      status.hidden = true;
      status.setAttribute?.("aria-hidden", "true");
      return;
    }
    const seenAt = peer.last_seen_at ? new Date(peer.last_seen_at) : null;
    const visible = peer.showOnline === true || peer.show_online === true;
    const validSeen = Boolean(seenAt && Number.isFinite(seenAt.getTime()) && seenAt.getTime() <= Date.now());
    const online = Boolean(visible && validSeen && seenAt && Date.now() - seenAt.getTime() < 12e4);
    const seenAtLabel = seenAt && validSeen ? seenAt.toLocaleString("ru-RU") : "";
    status.textContent = !visible ? "\u0421\u0442\u0430\u0442\u0443\u0441 \u0441\u043A\u0440\u044B\u0442" : online ? "\u0412 \u0441\u0435\u0442\u0438" : seenAtLabel ? `\u0411\u044B\u043B(\u0430) \u0432 \u0441\u0435\u0442\u0438 ${seenAtLabel}` : "";
    status.hidden = !status.textContent;
    status.setAttribute?.("aria-hidden", status.hidden ? "true" : "false");
  };
  paintStatus(cachedPeer);
  const cachedAvatarTask = applyPeerAvatar ? applyPeerAvatar(avatarNode, cachedPeer, cachedTitle || "\u041F", sequence) : Promise.resolve(null);
  const resolved = await resolveChatHeader({ conversation, user, repository, logger });
  if (!isCurrent()) return null;
  const resolvedTitle = ["\u041B\u0438\u0447\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430", "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F", "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430"].includes(String(resolved.title || "").trim()) ? cachedTitle || "\xA0" : resolved.title || cachedTitle || "\xA0";
  if (titleNode) {
    titleNode.textContent = resolvedTitle;
    const username = resolved.peer?.username;
    const canOpenProfile = Boolean(resolved.peer?.id || username);
    titleNode.onclick = null;
    if (titleNode.style) titleNode.style.cursor = canOpenProfile ? "pointer" : "";
    titleNode.setAttribute("role", canOpenProfile ? "button" : "heading");
    titleNode.setAttribute("tabindex", canOpenProfile ? "0" : "-1");
    titleNode.setAttribute("aria-label", canOpenProfile ? "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C " + (username ? "@" + username : resolved.title || "") : resolved.title || "");
    if (avatarNode) {
      avatarNode.onclick = null;
      if (avatarNode.style) avatarNode.style.cursor = canOpenProfile ? "pointer" : "";
      avatarNode.setAttribute("role", canOpenProfile ? "button" : "img");
      avatarNode.setAttribute("tabindex", canOpenProfile ? "0" : "-1");
      avatarNode.setAttribute("aria-label", canOpenProfile ? "\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C " + (username ? "@" + username : resolved.title || "") : resolved.title || "");
    }
  }
  paintStatus(resolved.peer || cachedPeer);
  if (applyPeerAvatar) {
    const resolvedPeerHasAvatarState = Boolean(resolved.peer?.avatar_path || resolved.peer?.avatar_url);
    if (resolvedPeerHasAvatarState) {
      await Promise.all([
        cachedAvatarTask,
        applyPeerAvatar(avatarNode, resolved.peer || null, resolved.title || cachedTitle || "\u041F", sequence)
      ]);
    } else {
      await cachedAvatarTask;
    }
  }
  return resolved;
}
export {
  paintDirectPeerHeader
};
