import { createRecoveryPhrase, normalizeRecoveryPhrase, validateRecoveryPhrase } from '../domain/recovery-phrase.js';
import type {
  RecoveryCodesServiceOptions,
  RecoverySession,
  RecoveryUser
} from './recovery-codes-service-contracts.ts';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? value as Record<string, unknown> : null;
}

/** Recovery credentials are one-time secrets: raw values are returned once and never persisted client-side. */
export class RecoveryCodesService {
  declare private readonly client?: RecoveryCodesServiceOptions['client'];
  declare private readonly crypto: Crypto | null;

  constructor({ client, cryptoRef = globalThis.crypto }: RecoveryCodesServiceOptions = {}) {
    this.client = client;
    this.crypto = cryptoRef ?? null;
  }

  async #invoke(action: string, body: Record<string, unknown> = {}): Promise<unknown> {
    const client = this.client;
    const auth = client?.auth;
    const functions = client?.functions;
    if (!auth?.getSession || !functions?.invoke) throw new Error('Сервис безопасности аккаунта недоступен.');
    const { data: sessionData, error: sessionError } = await auth.getSession();
    const session = sessionData?.session;
    const accessToken = session?.access_token;
    const accountId = session?.user?.id ?? null;
    if (sessionError || !accessToken) throw new Error('Для этой операции необходимо войти в RIM.');
    const { data, error } = await functions.invoke('rim-account-security', {
      body: { action, ...body },
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const { data: currentSessionData, error: currentSessionError } = await auth.getSession();
    const currentSession = currentSessionData?.session;
    const accountChanged = accountId
      ? currentSession?.user?.id !== accountId
      : currentSession?.access_token !== accessToken;
    if (currentSessionError || accountChanged) throw new Error('Сессия аккаунта изменилась во время операции. Повторите действие.');
    if (error) throw error;
    const response = asRecord(data);
    if (response?.error) {
      const messages: Record<string, string> = {
        rate_limited: 'Слишком много попыток. Попробуйте позже.',
        seed_auth_hook_not_configured: 'Строгий режим ещё не активирован в Supabase Auth. Включение заблокировано, чтобы не потерять доступ.',
        seed_only_activation_pending_retry_required: 'Настройка находится в защищённом промежуточном состоянии. Не выходите из текущей сессии; повторите операцию или обратитесь к администратору.',
        phrase_does_not_match_account: 'Эта фраза не совпадает с активной фразой данного аккаунта.',
        weak_password: 'Новый пароль должен содержать не менее 12 символов.'
      };
      throw new Error(messages[String(response.error)] || 'Операция безопасности не выполнена.');
    }
    return data;
  }

  async issue(): Promise<string[]> {
    const payload = asRecord(await this.#invoke('issue'));
    if (!Array.isArray(payload?.codes) || payload.codes.length !== 10) throw new Error('Сервер не вернул полный набор кодов восстановления.');
    const codes = payload.codes.map(code => String(code ?? ''));
    const validFormat = (code: string) => /^(?:[A-F0-9]{4}-){7}[A-F0-9]{4}$/i.test(code);
    if (codes.some(code => !validFormat(code)) || new Set(codes).size !== 10) {
      throw new Error('Сервер вернул повреждённый или повторяющийся набор кодов восстановления.');
    }
    return codes;
  }

  async createPhraseDraft(wordCount: 12 | 24 = 24): Promise<string> {
    return createRecoveryPhrase(this.crypto, wordCount);
  }

  async savePhrase(phrase: unknown): Promise<true> {
    const normalized = normalizeRecoveryPhrase(phrase);
    if (!await validateRecoveryPhrase(normalized, this.crypto)) throw new Error('Фраза не прошла локальную проверку. Создайте её заново.');
    const result = asRecord(await this.#invoke('save_phrase', { phrase: normalized }));
    if (result?.saved !== true) throw new Error('Сервер не подтвердил сохранение фразы восстановления.');
    return true;
  }

  async issuePhrase(): Promise<string> {
    const phrase = await this.createPhraseDraft();
    await this.savePhrase(phrase);
    return phrase;
  }

  async securityStatus(): Promise<unknown> { return this.#invoke('status'); }
  async markOnboardingSeen(): Promise<unknown> { return this.#invoke('mark_onboarding_seen'); }

  async seedLogin(value: unknown): Promise<RecoveryUser> {
    const phrase = normalizeRecoveryPhrase(value);
    if (!await validateRecoveryPhrase(phrase, this.crypto)) throw new Error('Фраза неверна. Проверьте количество слов и их порядок.');
    const client = this.client;
    const functions = client?.functions;
    const auth = client?.auth;
    if (!functions?.invoke || !auth?.setSession) throw new Error('Вход по секретной фразе недоступен.');
    const { data, error } = await functions.invoke('rim-account-security', { body: { action: 'seed_login', phrase } });
    if (error) throw error;
    const payload = asRecord(data);
    if (payload?.error) throw new Error(payload.error === 'seed_auth_hook_not_configured'
      ? 'Строгий режим входа ещё не активирован на сервере.'
      : 'Фраза не принята или вход временно ограничен.');
    const accessToken = typeof payload?.access_token === 'string' ? payload.access_token : '';
    const refreshToken = typeof payload?.refresh_token === 'string' ? payload.refresh_token : '';
    if (!accessToken || !refreshToken) throw new Error('Сервер не выдал сессию входа.');
    const { data: sessionData, error: sessionError } = await auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken
    });
    if (sessionError) throw sessionError;
    if (!sessionData?.user) throw new Error('Сессия не подтверждена.');
    return sessionData.user;
  }

  async enableSeedOnly(phrase: unknown): Promise<unknown> {
    const normalized = normalizeRecoveryPhrase(phrase);
    if (!await validateRecoveryPhrase(normalized, this.crypto)) throw new Error('Проверьте фразу: требуется 12 или 24 слова.');
    return this.#invoke('seed_only_enable', { phrase: normalized });
  }

  async disableSeedOnly(phrase: unknown, newPassword: unknown): Promise<unknown> {
    const normalized = normalizeRecoveryPhrase(phrase);
    if (!await validateRecoveryPhrase(normalized, this.crypto)) throw new Error('Проверьте фразу: требуется 12 или 24 слова.');
    if (String(newPassword || '').length < 12) throw new Error('Новый пароль должен содержать не менее 12 символов.');
    return this.#invoke('seed_only_disable', { phrase: normalized, new_password: String(newPassword) });
  }

  async redeem(code: unknown): Promise<RecoveryUser> {
    const normalized = String(code || '').trim();
    if (!/^[A-Fa-f0-9-]{20,64}$/.test(normalized)) throw new Error('Введите действительный код восстановления.');
    return this.#redeem('redeem', { code: normalized });
  }

  async redeemPhrase(value: unknown): Promise<RecoveryUser> {
    const phrase = normalizeRecoveryPhrase(value);
    if (!await validateRecoveryPhrase(phrase, this.crypto)) throw new Error('Фраза неверна или содержит ошибку. Проверьте 12 или 24 слова.');
    return this.#redeem('redeem_phrase', { phrase });
  }

  async #redeem(action: string, body: Record<string, unknown>): Promise<RecoveryUser> {
    const client = this.client;
    const functions = client?.functions;
    const auth = client?.auth;
    if (!functions?.invoke || !auth?.verifyOtp) throw new Error('Сервис восстановления недоступен.');
    const { data, error } = await functions.invoke('rim-account-security', { body: { action, ...body } });
    if (error) throw error;
    const payload = asRecord(data);
    const tokenHash = typeof payload?.token_hash === 'string' ? payload.token_hash : '';
    if (!tokenHash) throw new Error('Данные восстановления не приняты. Возможно, секрет уже использован.');
    const { data: authData, error: authError } = await auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
    if (authError) throw authError;
    if (!authData?.user || !authData.session) throw new Error('Сервер не создал действующую сессию.');
    return authData.user;
  }
}
