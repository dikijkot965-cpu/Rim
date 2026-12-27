const EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
function normalizeEmail(raw) {
  return String(raw ?? "").trim().toLowerCase();
}
function validateEmail(raw) {
  const email = normalizeEmail(raw);
  if (!email) return { ok: false, error: "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 \u044D\u043B\u0435\u043A\u0442\u0440\u043E\u043D\u043D\u043E\u0439 \u043F\u043E\u0447\u0442\u044B." };
  if (!EMAIL_RE.test(email)) return { ok: false, error: "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0439 \u0430\u0434\u0440\u0435\u0441 \u044D\u043B\u0435\u043A\u0442\u0440\u043E\u043D\u043D\u043E\u0439 \u043F\u043E\u0447\u0442\u044B." };
  return { ok: true, email };
}
function validatePasswordForLogin(raw) {
  const password = String(raw ?? "");
  if (!password) return { ok: false, error: "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C." };
  return { ok: true, password };
}
function validatePasswordForRegistration(raw, confirmRaw = "") {
  const password = String(raw ?? "");
  const confirm = String(confirmRaw ?? "");
  if (password.length < 8) return { ok: false, error: "\u041F\u0430\u0440\u043E\u043B\u044C \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u043D\u0435 \u043A\u043E\u0440\u043E\u0447\u0435 8 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432." };
  if (confirm && confirm !== password) return { ok: false, error: "\u041F\u0430\u0440\u043E\u043B\u0438 \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0442." };
  return { ok: true, password };
}
function validateLoginCredentials(emailRaw, passwordRaw) {
  const email = validateEmail(emailRaw);
  if (!email.ok) return { ok: false, error: email.error };
  const password = validatePasswordForLogin(passwordRaw);
  if (!password.ok) return { ok: false, error: password.error };
  return { ok: true, email: email.email, password: password.password };
}
function validateRegistrationCredentials(emailRaw, passwordRaw, confirmRaw) {
  const email = validateEmail(emailRaw);
  if (!email.ok) return { ok: false, error: email.error };
  const password = validatePasswordForRegistration(passwordRaw, confirmRaw);
  if (!password.ok) return { ok: false, error: password.error };
  return { ok: true, email: email.email, password: password.password };
}
export {
  normalizeEmail,
  validateEmail,
  validateLoginCredentials,
  validatePasswordForLogin,
  validatePasswordForRegistration,
  validateRegistrationCredentials
};
