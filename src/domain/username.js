const USERNAME_RE = /^[a-zA-Z0-9_]{3,24}$/;
function normalizeUsername(raw) {
  return String(raw ?? "").trim().replace(/^@+/, "").toLowerCase();
}
function validateUsername(raw) {
  const username = normalizeUsername(raw);
  if (!username) return { ok: false, error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 username." };
  if (!USERNAME_RE.test(username)) {
    return { ok: false, error: "Username: 3\u201324 \u0441\u0438\u043C\u0432\u043E\u043B\u0430, \u043B\u0430\u0442\u0438\u043D\u0438\u0446\u0430, \u0446\u0438\u0444\u0440\u044B, _." };
  }
  return { ok: true, username };
}
export {
  normalizeUsername,
  validateUsername
};
