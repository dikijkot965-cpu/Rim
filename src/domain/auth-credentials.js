const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function normalizeEmail(raw) {
    return String(raw ?? '').trim().toLowerCase();
}
export function validateEmail(raw) {
    const email = normalizeEmail(raw);
    if (!email)
        return { ok: false, error: 'Введите адрес электронной почты.' };
    if (!EMAIL_RE.test(email))
        return { ok: false, error: 'Введите действующий адрес электронной почты.' };
    return { ok: true, email };
}
export function validatePasswordForLogin(raw) {
    const password = String(raw ?? '');
    if (!password)
        return { ok: false, error: 'Введите пароль.' };
    return { ok: true, password };
}
export function validatePasswordForRegistration(raw, confirmRaw = '') {
    const password = String(raw ?? '');
    const confirm = String(confirmRaw ?? '');
    if (password.length < 8)
        return { ok: false, error: 'Пароль должен быть не короче 8 символов.' };
    if (confirm && confirm !== password)
        return { ok: false, error: 'Пароли не совпадают.' };
    return { ok: true, password };
}
export function validateLoginCredentials(emailRaw, passwordRaw) {
    const email = validateEmail(emailRaw);
    if (!email.ok)
        return { ok: false, error: email.error };
    const password = validatePasswordForLogin(passwordRaw);
    if (!password.ok)
        return { ok: false, error: password.error };
    return { ok: true, email: email.email, password: password.password };
}
export function validateRegistrationCredentials(emailRaw, passwordRaw, confirmRaw) {
    const email = validateEmail(emailRaw);
    if (!email.ok)
        return { ok: false, error: email.error };
    const password = validatePasswordForRegistration(passwordRaw, confirmRaw);
    if (!password.ok)
        return { ok: false, error: password.error };
    return { ok: true, email: email.email, password: password.password };
}
