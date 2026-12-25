const CHANNEL_MEMBER_ROLES = Object.freeze({
  ADMIN: "admin",
  MODERATOR: "moderator",
  SUBSCRIBER: "subscriber"
});
function normalizeChannelTitle(value) {
  const title = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!title) return { ok: false, error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430." };
  if (title.length < 2) return { ok: false, error: "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u043A\u043E\u0440\u043E\u0442\u043A\u043E\u0435." };
  if (title.length > 80) return { ok: false, error: "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430 \u043D\u0435 \u0434\u043B\u0438\u043D\u043D\u0435\u0435 80 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432." };
  return { ok: true, value: title };
}
function normalizeChannelHandle(value) {
  const raw = String(value ?? "").trim().replace(/^@+/, "").toLowerCase();
  if (!raw) return { ok: false, error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 \u043A\u0430\u043D\u0430\u043B\u0430." };
  if (!/^[a-z0-9_]{3,32}$/.test(raw)) {
    return { ok: false, error: "\u0410\u0434\u0440\u0435\u0441: 3\u201332 \u0441\u0438\u043C\u0432\u043E\u043B\u0430, \u043B\u0430\u0442\u0438\u043D\u0438\u0446\u0430, \u0446\u0438\u0444\u0440\u044B \u0438 _." };
  }
  return { ok: true, value: raw };
}
function normalizeChannelPostBody(value) {
  const body = String(value ?? "").trim();
  if (!body) return { ok: false, error: "\u041F\u0443\u0441\u0442\u043E\u0439 \u043F\u043E\u0441\u0442." };
  if (body.length > 8e3) return { ok: false, error: "\u041F\u043E\u0441\u0442 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0434\u043B\u0438\u043D\u043D\u044B\u0439." };
  return { ok: true, value: body };
}
function canPublishToChannel({ role, isOwner = false } = {}) {
  const r = String(role || "").toLowerCase();
  if (isOwner) return true;
  return r === "owner" || r === CHANNEL_MEMBER_ROLES.ADMIN;
}
export {
  CHANNEL_MEMBER_ROLES,
  canPublishToChannel,
  normalizeChannelHandle,
  normalizeChannelPostBody,
  normalizeChannelTitle
};
