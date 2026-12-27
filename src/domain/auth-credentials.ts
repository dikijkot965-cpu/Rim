/**
 * Pure auth credential rules for login / registration forms.
 * Validation deliberately does not trim passwords or silently rewrite them.
 */
export type ValidationFailure = { readonly ok: false; readonly error: string };
export type ValidationSuccess<T> = { readonly ok: true } & T;
export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

export interface EmailCredentials { readonly email: string; }
export interface PasswordCredentials { readonly password: string; }
export interface LoginCredentials extends EmailCredentials, PasswordCredentials {}
export interface RegistrationCredentials extends EmailCredentials, PasswordCredentials {}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function validateEmail(raw: unknown): ValidationResult<EmailCredentials> {
  const email = normalizeEmail(raw);
  if (!email) return { ok: false, error: 'Введите адрес электронной почты.' };
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Введите действующий адрес электронной почты.' };
  return { ok: true, email };
}

export function validatePasswordForLogin(raw: unknown): ValidationResult<PasswordCredentials> {
  const password = String(raw ?? '');
  if (!password) return { ok: false, error: 'Введите пароль.' };
  return { ok: true, password };
}

export function validatePasswordForRegistration(raw: unknown, confirmRaw: unknown = ''): ValidationResult<PasswordCredentials> {
  const password = String(raw ?? '');
  const confirm = String(confirmRaw ?? '');
  if (password.length < 8) return { ok: false, error: 'Пароль должен быть не короче 8 символов.' };
  if (confirm && confirm !== password) return { ok: false, error: 'Пароли не совпадают.' };
  return { ok: true, password };
}

export function validateLoginCredentials(emailRaw: unknown, passwordRaw: unknown): ValidationResult<LoginCredentials> {
  const email = validateEmail(emailRaw);
  if (!email.ok) return { ok: false, error: email.error };
  const password = validatePasswordForLogin(passwordRaw);
  if (!password.ok) return { ok: false, error: password.error };
  return { ok: true, email: email.email, password: password.password };
}

export function validateRegistrationCredentials(emailRaw: unknown, passwordRaw: unknown, confirmRaw: unknown): ValidationResult<RegistrationCredentials> {
  const email = validateEmail(emailRaw);
  if (!email.ok) return { ok: false, error: email.error };
  const password = validatePasswordForRegistration(passwordRaw, confirmRaw);
  if (!password.ok) return { ok: false, error: password.error };
  return { ok: true, email: email.email, password: password.password };
}
