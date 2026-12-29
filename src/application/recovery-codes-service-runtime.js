import { createRecoveryPhrase, normalizeRecoveryPhrase, validateRecoveryPhrase } from "../domain/recovery-phrase.js";
function asRecord(value) {
  return value && typeof value === "object" ? value : null;
}
class RecoveryCodesService {
  constructor({ client, cryptoRef = globalThis.crypto } = {}) {
    this.client = client;
    this.crypto = cryptoRef ?? null;
  }
  async #invoke(action, body = {}) {
    const client = this.client;
    const auth = client?.auth;
    const functions = client?.functions;
    if (!auth?.getSession || !functions?.invoke) throw new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u0438 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { data: sessionData, error: sessionError } = await auth.getSession();
    const session = sessionData?.session;
    const accessToken = session?.access_token;
    const accountId = session?.user?.id ?? null;
    if (sessionError || !accessToken) throw new Error("\u0414\u043B\u044F \u044D\u0442\u043E\u0439 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 \u043D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C\u043E \u0432\u043E\u0439\u0442\u0438 \u0432 RIM.");
    const { data, error } = await functions.invoke("rim-account-security", {
      body: { action, ...body },
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const { data: currentSessionData, error: currentSessionError } = await auth.getSession();
    const currentSession = currentSessionData?.session;
    const accountChanged = accountId ? currentSession?.user?.id !== accountId : currentSession?.access_token !== accessToken;
    if (currentSessionError || accountChanged) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0430\u0441\u044C \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435.");
    if (error) throw error;
    const response = asRecord(data);
    if (response?.error) {
      const messages = {
        rate_limited: "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u043F\u043E\u043F\u044B\u0442\u043E\u043A. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u043F\u043E\u0437\u0436\u0435.",
        seed_auth_hook_not_configured: "\u0421\u0442\u0440\u043E\u0433\u0438\u0439 \u0440\u0435\u0436\u0438\u043C \u0435\u0449\u0451 \u043D\u0435 \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u043D \u0432 Supabase Auth. \u0412\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043E, \u0447\u0442\u043E\u0431\u044B \u043D\u0435 \u043F\u043E\u0442\u0435\u0440\u044F\u0442\u044C \u0434\u043E\u0441\u0442\u0443\u043F.",
        seed_only_activation_pending_retry_required: "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u043C \u043F\u0440\u043E\u043C\u0435\u0436\u0443\u0442\u043E\u0447\u043D\u043E\u043C \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0438. \u041D\u0435 \u0432\u044B\u0445\u043E\u0434\u0438\u0442\u0435 \u0438\u0437 \u0442\u0435\u043A\u0443\u0449\u0435\u0439 \u0441\u0435\u0441\u0441\u0438\u0438; \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E \u0438\u043B\u0438 \u043E\u0431\u0440\u0430\u0442\u0438\u0442\u0435\u0441\u044C \u043A \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0443.",
        phrase_does_not_match_account: "\u042D\u0442\u0430 \u0444\u0440\u0430\u0437\u0430 \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u0435\u0442 \u0441 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0439 \u0444\u0440\u0430\u0437\u043E\u0439 \u0434\u0430\u043D\u043D\u043E\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430.",
        weak_password: "\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043D\u0435 \u043C\u0435\u043D\u0435\u0435 12 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."
      };
      throw new Error(messages[String(response.error)] || "\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u0438 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0430.");
    }
    return data;
  }
  async issue() {
    const payload = asRecord(await this.#invoke("issue"));
    if (!Array.isArray(payload?.codes) || payload.codes.length !== 10) throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u043F\u043E\u043B\u043D\u044B\u0439 \u043D\u0430\u0431\u043E\u0440 \u043A\u043E\u0434\u043E\u0432 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F.");
    const codes = payload.codes.map((code) => String(code ?? ""));
    const validFormat = (code) => /^(?:[A-F0-9]{4}-){7}[A-F0-9]{4}$/i.test(code);
    if (codes.some((code) => !validFormat(code)) || new Set(codes).size !== 10) {
      throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0432\u0435\u0440\u043D\u0443\u043B \u043F\u043E\u0432\u0440\u0435\u0436\u0434\u0451\u043D\u043D\u044B\u0439 \u0438\u043B\u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u044F\u044E\u0449\u0438\u0439\u0441\u044F \u043D\u0430\u0431\u043E\u0440 \u043A\u043E\u0434\u043E\u0432 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F.");
    }
    return codes;
  }
  async createPhraseDraft(wordCount = 24) {
    return createRecoveryPhrase(this.crypto, wordCount);
  }
  async savePhrase(phrase) {
    const normalized = normalizeRecoveryPhrase(phrase);
    if (!await validateRecoveryPhrase(normalized, this.crypto)) throw new Error("\u0424\u0440\u0430\u0437\u0430 \u043D\u0435 \u043F\u0440\u043E\u0448\u043B\u0430 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443. \u0421\u043E\u0437\u0434\u0430\u0439\u0442\u0435 \u0435\u0451 \u0437\u0430\u043D\u043E\u0432\u043E.");
    const result = asRecord(await this.#invoke("save_phrase", { phrase: normalized }));
    if (result?.saved !== true) throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043B \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u0435 \u0444\u0440\u0430\u0437\u044B \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F.");
    return true;
  }
  async issuePhrase() {
    const phrase = await this.createPhraseDraft();
    await this.savePhrase(phrase);
    return phrase;
  }
  async securityStatus() {
    return this.#invoke("status");
  }
  async markOnboardingSeen() {
    return this.#invoke("mark_onboarding_seen");
  }
  async seedLogin(value) {
    const phrase = normalizeRecoveryPhrase(value);
    if (!await validateRecoveryPhrase(phrase, this.crypto)) throw new Error("\u0424\u0440\u0430\u0437\u0430 \u043D\u0435\u0432\u0435\u0440\u043D\u0430. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u043E \u0441\u043B\u043E\u0432 \u0438 \u0438\u0445 \u043F\u043E\u0440\u044F\u0434\u043E\u043A.");
    const client = this.client;
    const functions = client?.functions;
    const auth = client?.auth;
    if (!functions?.invoke || !auth?.setSession) throw new Error("\u0412\u0445\u043E\u0434 \u043F\u043E \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u043E\u0439 \u0444\u0440\u0430\u0437\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { data, error } = await functions.invoke("rim-account-security", { body: { action: "seed_login", phrase } });
    if (error) throw error;
    const payload = asRecord(data);
    if (payload?.error) throw new Error(payload.error === "seed_auth_hook_not_configured" ? "\u0421\u0442\u0440\u043E\u0433\u0438\u0439 \u0440\u0435\u0436\u0438\u043C \u0432\u0445\u043E\u0434\u0430 \u0435\u0449\u0451 \u043D\u0435 \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u043D \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435." : "\u0424\u0440\u0430\u0437\u0430 \u043D\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u0430 \u0438\u043B\u0438 \u0432\u0445\u043E\u0434 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D.");
    const accessToken = typeof payload?.access_token === "string" ? payload.access_token : "";
    const refreshToken = typeof payload?.refresh_token === "string" ? payload.refresh_token : "";
    if (!accessToken || !refreshToken) throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u0432\u044B\u0434\u0430\u043B \u0441\u0435\u0441\u0441\u0438\u044E \u0432\u0445\u043E\u0434\u0430.");
    const { data: sessionData, error: sessionError } = await auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken
    });
    if (sessionError) throw sessionError;
    if (!sessionData?.user) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0430.");
    return sessionData.user;
  }
  async enableSeedOnly(phrase) {
    const normalized = normalizeRecoveryPhrase(phrase);
    if (!await validateRecoveryPhrase(normalized, this.crypto)) throw new Error("\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0444\u0440\u0430\u0437\u0443: \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F 12 \u0438\u043B\u0438 24 \u0441\u043B\u043E\u0432\u0430.");
    return this.#invoke("seed_only_enable", { phrase: normalized });
  }
  async disableSeedOnly(phrase, newPassword) {
    const normalized = normalizeRecoveryPhrase(phrase);
    if (!await validateRecoveryPhrase(normalized, this.crypto)) throw new Error("\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0444\u0440\u0430\u0437\u0443: \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F 12 \u0438\u043B\u0438 24 \u0441\u043B\u043E\u0432\u0430.");
    if (String(newPassword || "").length < 12) throw new Error("\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043D\u0435 \u043C\u0435\u043D\u0435\u0435 12 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.");
    return this.#invoke("seed_only_disable", { phrase: normalized, new_password: String(newPassword) });
  }
  async redeem(code) {
    const normalized = String(code || "").trim();
    if (!/^[A-Fa-f0-9-]{20,64}$/.test(normalized)) throw new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u0434 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F.");
    return this.#redeem("redeem", { code: normalized });
  }
  async redeemPhrase(value) {
    const phrase = normalizeRecoveryPhrase(value);
    if (!await validateRecoveryPhrase(phrase, this.crypto)) throw new Error("\u0424\u0440\u0430\u0437\u0430 \u043D\u0435\u0432\u0435\u0440\u043D\u0430 \u0438\u043B\u0438 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442 \u043E\u0448\u0438\u0431\u043A\u0443. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 12 \u0438\u043B\u0438 24 \u0441\u043B\u043E\u0432\u0430.");
    return this.#redeem("redeem_phrase", { phrase });
  }
  async #redeem(action, body) {
    const client = this.client;
    const functions = client?.functions;
    const auth = client?.auth;
    if (!functions?.invoke || !auth?.verifyOtp) throw new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { data, error } = await functions.invoke("rim-account-security", { body: { action, ...body } });
    if (error) throw error;
    const payload = asRecord(data);
    const tokenHash = typeof payload?.token_hash === "string" ? payload.token_hash : "";
    if (!tokenHash) throw new Error("\u0414\u0430\u043D\u043D\u044B\u0435 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043D\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u044B. \u0412\u043E\u0437\u043C\u043E\u0436\u043D\u043E, \u0441\u0435\u043A\u0440\u0435\u0442 \u0443\u0436\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D.");
    const { data: authData, error: authError } = await auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
    if (authError) throw authError;
    if (!authData?.user || !authData.session) throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u0441\u043E\u0437\u0434\u0430\u043B \u0434\u0435\u0439\u0441\u0442\u0432\u0443\u044E\u0449\u0443\u044E \u0441\u0435\u0441\u0441\u0438\u044E.");
    return authData.user;
  }
}
export {
  RecoveryCodesService
};
