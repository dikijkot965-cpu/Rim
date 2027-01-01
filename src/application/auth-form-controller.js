import {
  validateLoginCredentials,
  validateRegistrationCredentials,
  validateEmail
} from "../domain/auth-credentials.js";
import { Err, Ok } from "../core/result.js";
import { bindAuthStateSubscription } from "../core/auth-state-subscription.js";
import { TelegramAuthService } from "./telegram-auth-service.js";
import { RecoveryCodesService } from "./recovery-codes-service.js";
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    return String(error.message ?? "");
  }
  return String(error);
}
class AuthFormController {
  client;
  document;
  window;
  onSignedIn;
  logger;
  authTimeoutMs;
  mode;
  busy;
  disposeAuthStateSubscription;
  telegramAuth;
  recoveryCodes;
  constructor({
    client,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    onSignedIn = async () => {
    },
    logger = null,
    authTimeoutMs = 3e4
  } = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.onSignedIn = onSignedIn;
    this.logger = logger;
    this.authTimeoutMs = Number.isFinite(Number(authTimeoutMs)) && Number(authTimeoutMs) > 0 ? Number(authTimeoutMs) : 3e4;
    this.mode = "login";
    this.busy = false;
    this.telegramAuth = new TelegramAuthService({ client, windowRef });
    this.recoveryCodes = new RecoveryCodesService({ client });
    this.disposeAuthStateSubscription = bindAuthStateSubscription(client, (event) => {
      if (event === "PASSWORD_RECOVERY") this.showPasswordRecoveryForm();
    }, logger, "password-recovery");
  }
  #el(id) {
    return this.document.getElementById?.(id) || null;
  }
  #setStatus(text) {
    const status = this.#el("authStatus");
    if (status) status.textContent = text || "";
  }
  #setCurrentUser(user) {
    try {
      this.window.__RIM_SET_CURRENT_USER?.(user || null);
    } catch (error) {
      try {
        this.logger?.warn?.("auth.current_user_bridge.failed", { message: errorMessage(error) });
      } catch {
      }
    }
    this.window.currentUser = user || null;
  }
  async #withTimeout(promise, timeoutMs, message) {
    let timer;
    try {
      return await Promise.race([
        Promise.resolve(promise),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), timeoutMs);
        })
      ]);
    } finally {
      if (timer !== void 0) clearTimeout(timer);
    }
  }
  showLoginForm() {
    this.mode = "login";
    const extra = this.#el("signupExtras");
    if (extra) extra.hidden = true;
    const reg = this.#el("registerBtn");
    const login = this.#el("loginBtn");
    const pass = this.#el("authPassword");
    if (reg) {
      reg.hidden = false;
      reg.textContent = "\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F";
      reg.onclick = () => this.startRegistration();
    }
    if (login) {
      login.textContent = "\u0412\u043E\u0439\u0442\u0438";
      login.onclick = () => {
        this.signIn();
      };
    }
    if (pass) {
      pass.autocomplete = "current-password";
      pass.placeholder = "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C";
    }
    const label = this.#el("passwordLabel");
    if (label) label.textContent = "\u041F\u0430\u0440\u043E\u043B\u044C \u0434\u043B\u044F \u0432\u0445\u043E\u0434\u0430";
    const confirm = this.#el("authPasswordConfirm");
    if (confirm) confirm.value = "";
    const reset = this.#el("rimAuthReset");
    if (reset) reset.hidden = false;
    this.#setStatus("");
  }
  showPasswordRecoveryForm() {
    this.mode = "recovery";
    const extra = this.#el("signupExtras");
    if (extra) extra.hidden = false;
    const reg = this.#el("registerBtn");
    const login = this.#el("loginBtn");
    const pass = this.#el("authPassword");
    const confirm = this.#el("authPasswordConfirm");
    if (reg) reg.hidden = true;
    if (pass) {
      pass.value = "";
      pass.autocomplete = "new-password";
      pass.placeholder = "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C";
    }
    if (confirm) {
      confirm.value = "";
      confirm.autocomplete = "new-password";
    }
    const label = this.#el("passwordLabel");
    if (label) label.textContent = "\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C";
    const confirmLabel = this.document.querySelector?.('label[for="authPasswordConfirm"]');
    if (confirmLabel) confirmLabel.textContent = "\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C";
    if (login) {
      login.disabled = false;
      login.textContent = "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C";
      login.onclick = () => {
        void this.saveNewPassword();
      };
    }
    const reset = this.#el("rimAuthReset");
    if (reset) reset.hidden = true;
    this.#setStatus("\u0421\u0441\u044B\u043B\u043A\u0430 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0430. \u0423\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u0435 \u043D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C \u0434\u043B\u044F \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 RIM.");
    pass?.focus?.();
  }
  async saveNewPassword() {
    if (this.busy) return Err(new Error("busy"));
    if (!this.client?.auth?.updateUser) {
      const error = new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0441\u043C\u0435\u043D\u044B \u043F\u0430\u0440\u043E\u043B\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
      this.#setStatus(error.message);
      return Err(error);
    }
    const parsed = validateRegistrationCredentials(
      this.#el("authEmail")?.value,
      this.#el("authPassword")?.value,
      this.#el("authPasswordConfirm")?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }
    this.busy = true;
    const button = this.#el("loginBtn");
    if (button) button.disabled = true;
    this.#setStatus("\u0421\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u043C \u043D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C\u2026");
    try {
      const { data, error } = await this.#withTimeout(
        this.client.auth.updateUser({ password: parsed.password }),
        this.authTimeoutMs,
        "\u0421\u0435\u0440\u0432\u0438\u0441 \u0441\u043C\u0435\u043D\u044B \u043F\u0430\u0440\u043E\u043B\u044F \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B \u0432\u043E\u0432\u0440\u0435\u043C\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443."
      );
      if (error) throw error;
      const user = data?.user || this.window.currentUser || null;
      if (user) {
        this.#setCurrentUser(user);
        await this.onSignedIn(user);
      }
      const password = this.#el("authPassword");
      const confirmation = this.#el("authPasswordConfirm");
      if (password) password.value = "";
      if (confirmation) confirmation.value = "";
      this.showLoginForm();
      this.#setStatus("\u041F\u0430\u0440\u043E\u043B\u044C \u0443\u0441\u043F\u0435\u0448\u043D\u043E \u0438\u0437\u043C\u0435\u043D\u0451\u043D. \u0422\u0435\u043F\u0435\u0440\u044C \u043C\u043E\u0436\u043D\u043E \u0432\u043E\u0439\u0442\u0438 \u0441 \u043D\u043E\u0432\u044B\u043C \u043F\u0430\u0440\u043E\u043B\u0435\u043C.");
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C.");
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }
  startRegistration() {
    this.mode = "signup";
    const extra = this.#el("signupExtras");
    if (extra) extra.hidden = false;
    const reg = this.#el("registerBtn");
    const login = this.#el("loginBtn");
    const pass = this.#el("authPassword");
    if (reg) {
      reg.textContent = "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0430\u043A\u043A\u0430\u0443\u043D\u0442";
      reg.onclick = () => {
        this.signUp();
      };
    }
    if (login) {
      login.textContent = "\u041D\u0430\u0437\u0430\u0434 \u043A\u043E \u0432\u0445\u043E\u0434\u0443";
      login.onclick = () => this.showLoginForm();
    }
    if (pass) pass.autocomplete = "new-password";
    const label = this.#el("passwordLabel");
    if (label) label.textContent = "\u041F\u0440\u0438\u0434\u0443\u043C\u0430\u0439\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C \u0434\u043B\u044F \u0432\u0445\u043E\u0434\u0430";
    this.#setStatus("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043F\u043E\u0447\u0442\u0443, \u043F\u0440\u0438\u0434\u0443\u043C\u0430\u0439\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u0435\u0433\u043E.");
    this.#el("authPasswordConfirm")?.focus?.();
  }
  togglePassword(id, button) {
    const input = this.#el(id);
    if (!input) return;
    input.type = input.type === "password" ? "text" : "password";
    if (button) button.textContent = input.type === "password" ? "\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C" : "\u0421\u043A\u0440\u044B\u0442\u044C";
  }
  async signIn() {
    if (this.busy) return Err(new Error("busy"));
    if (!this.client?.auth) {
      this.#setStatus("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0445\u043E\u0434\u0430 \u043F\u043E\u043A\u0430 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u043B\u0441\u044F. \u041E\u0431\u043D\u043E\u0432\u0438\u0442\u0435 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0443.");
      return Err(new Error("no client"));
    }
    const parsed = validateLoginCredentials(
      this.#el("authEmail")?.value,
      this.#el("authPassword")?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }
    this.busy = true;
    const button = this.#el("loginBtn");
    if (button) button.disabled = true;
    this.#setStatus("\u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u043C \u0434\u0430\u043D\u043D\u044B\u0435\u2026");
    try {
      const { data, error } = await this.#withTimeout(
        this.client.auth.signInWithPassword({ email: parsed.email, password: parsed.password }),
        this.authTimeoutMs,
        `\u0421\u0435\u0440\u0432\u0438\u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B \u0437\u0430 ${Math.max(1, Math.ceil(this.authTimeoutMs / 1e3))} \u0441\u0435\u043A\u0443\u043D\u0434. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.`
      );
      if (error) {
        const m = error.message || "";
        if (/invalid login credentials/i.test(m)) {
          this.#setStatus("\u041F\u043E\u0447\u0442\u0430 \u0438\u043B\u0438 \u043F\u0430\u0440\u043E\u043B\u044C \u043D\u0435\u0432\u0435\u0440\u043D\u044B. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.");
        } else if (/email not confirmed/i.test(m)) {
          this.#setStatus("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 \u044D\u043B\u0435\u043A\u0442\u0440\u043E\u043D\u043D\u043E\u0439 \u043F\u043E\u0447\u0442\u044B \u043F\u043E \u0441\u0441\u044B\u043B\u043A\u0435 \u0438\u0437 \u043F\u0438\u0441\u044C\u043C\u0430.");
        } else {
          this.#setStatus(m);
        }
        return Err(error);
      }
      if (!data?.user) throw new Error("Supabase \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u043F\u043E\u0441\u043B\u0435 \u0443\u0441\u043F\u0435\u0448\u043D\u043E\u0433\u043E \u0432\u0445\u043E\u0434\u0430.");
      this.#setCurrentUser(data.user);
      this.#setStatus("\u0412\u0445\u043E\u0434 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D. \u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C RIM\u2026");
      await this.onSignedIn(data.user);
      this.#setStatus("\u0412\u0445\u043E\u0434 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D. \u041E\u0442\u043A\u0440\u044B\u0432\u0430\u0435\u043C RIM\u2026");
      return Ok(data.user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0432\u0445\u043E\u0434. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.");
      this.logger?.warn?.("auth.sign_in.failed", { message: errorMessage(error) });
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }
  async signUp() {
    if (this.busy) return Err(new Error("busy"));
    if (!this.client?.auth) {
      this.#setStatus("\u0421\u0435\u0440\u0432\u0438\u0441 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438 \u043F\u043E\u043A\u0430 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u043B\u0441\u044F.");
      return Err(new Error("no client"));
    }
    const parsed = validateRegistrationCredentials(
      this.#el("authEmail")?.value,
      this.#el("authPassword")?.value,
      this.#el("authPasswordConfirm")?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }
    this.busy = true;
    const regBtn = this.#el("registerBtn");
    if (regBtn) regBtn.disabled = true;
    this.#setStatus("\u0421\u043E\u0437\u0434\u0430\u0451\u043C \u0430\u043A\u043A\u0430\u0443\u043D\u0442...");
    let createdUser = null;
    try {
      const { data, error } = await this.#withTimeout(
        this.client.auth.signUp({
          email: parsed.email,
          password: parsed.password
        }),
        this.authTimeoutMs,
        `\u0421\u0435\u0440\u0432\u0438\u0441 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438 \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B \u0437\u0430 ${Math.max(1, Math.ceil(this.authTimeoutMs / 1e3))} \u0441\u0435\u043A\u0443\u043D\u0434. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.`
      );
      if (error) {
        this.#setStatus(error.message || String(error));
        return Err(error);
      }
      createdUser = data?.user || null;
      if (data?.session) {
        if (!createdUser) throw new Error("Supabase \u0441\u043E\u0437\u0434\u0430\u043B \u0441\u0435\u0441\u0441\u0438\u044E \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438, \u043D\u043E \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F.");
        this.#setCurrentUser(createdUser);
        await this.onSignedIn(createdUser);
      } else {
        this.showLoginForm();
        this.#setStatus("\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F \u0441\u043E\u0437\u0434\u0430\u043D\u0430. \u041F\u0440\u043E\u0432\u0435\u0440\u044C \u043F\u043E\u0447\u0442\u0443 \u0438 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438 \u0430\u0434\u0440\u0435\u0441.");
      }
      return Ok(createdUser);
    } catch (error) {
      const detail = errorMessage(error);
      this.#setStatus(createdUser ? `\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0441\u043E\u0437\u0434\u0430\u043D, \u043D\u043E \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C RIM: ${detail}` : `\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044E: ${detail}`);
      try {
        this.logger?.warn?.("auth.sign_up.failed", {
          accountCreated: Boolean(createdUser),
          message: detail
        });
      } catch {
      }
      return Err(error);
    } finally {
      this.busy = false;
      if (regBtn) regBtn.disabled = false;
    }
  }
  async resetPassword() {
    const parsed = validateEmail(this.#el("authEmail")?.value);
    if (!parsed.ok) {
      this.#setStatus(parsed.error.includes("\u0434\u0435\u0439\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0439") ? "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0443\u043A\u0430\u0436\u0438\u0442\u0435 \u044D\u043B\u0435\u043A\u0442\u0440\u043E\u043D\u043D\u0443\u044E \u043F\u043E\u0447\u0442\u0443, \u043D\u0430 \u043A\u043E\u0442\u043E\u0440\u0443\u044E \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u043D \u0430\u043A\u043A\u0430\u0443\u043D\u0442." : parsed.error);
      return Err(new Error(parsed.error));
    }
    try {
      const location = this.window.location;
      const redirectTo = location?.origin && location?.pathname ? new URL(location.pathname, location.origin).toString() : "";
      if (!redirectTo) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 \u0430\u0434\u0440\u0435\u0441 \u0432\u043E\u0437\u0432\u0440\u0430\u0442\u0430 \u0434\u043B\u044F \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043F\u0430\u0440\u043E\u043B\u044F.");
      const { error } = await this.client.auth.resetPasswordForEmail(parsed.email, { redirectTo });
      if (error) throw error;
      this.#setStatus("\u0415\u0441\u043B\u0438 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0441 \u0442\u0430\u043A\u0438\u043C \u0430\u0434\u0440\u0435\u0441\u043E\u043C \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u0435\u0442, \u043F\u0438\u0441\u044C\u043C\u043E \u0434\u043B\u044F \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E.");
      return Ok(true);
    } catch (error) {
      this.#setStatus(errorMessage(error));
      return Err(error);
    }
  }
  async signInWithSeedPhrase() {
    if (this.busy) return Err(new Error("busy"));
    const phrase = this.#el("rimSeedLoginPhrase")?.value || "";
    this.busy = true;
    const button = this.#el("rimSeedLoginSubmit");
    if (button) button.disabled = true;
    this.#setStatus("\u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u043C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u0443\u044E \u0444\u0440\u0430\u0437\u0443 \u0438 \u043F\u043E\u0434\u0433\u043E\u0442\u0430\u0432\u043B\u0438\u0432\u0430\u0435\u043C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0443\u044E \u0441\u0435\u0441\u0441\u0438\u044E\u2026");
    try {
      const user = await this.recoveryCodes.seedLogin(phrase);
      this.#setCurrentUser(user);
      const input = this.#el("rimSeedLoginPhrase");
      if (input) input.value = "";
      this.#setStatus("\u0412\u0445\u043E\u0434 \u043F\u043E \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u043E\u0439 \u0444\u0440\u0430\u0437\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D. \u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C RIM\u2026");
      await this.onSignedIn(user);
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u043E\u0439\u0442\u0438 \u043F\u043E \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u043E\u0439 \u0444\u0440\u0430\u0437\u0435.");
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }
  async recoverWithPhrase() {
    if (this.busy) return Err(new Error("busy"));
    const phrase = this.#el("rimRecoveryPhrase")?.value || "";
    this.busy = true;
    const button = this.#el("rimRecoveryPhraseSubmit");
    if (button) button.disabled = true;
    this.#setStatus("\u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u043C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u0443\u044E \u0444\u0440\u0430\u0437\u0443 RIM\u2026");
    try {
      const user = await this.recoveryCodes.redeemPhrase(phrase);
      const phraseInput = this.#el("rimRecoveryPhrase");
      if (phraseInput) phraseInput.value = "";
      this.#setCurrentUser(user);
      this.#setStatus("\u0414\u043E\u0441\u0442\u0443\u043F \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D. \u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C RIM\u2026");
      await this.onSignedIn(user);
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0434\u043E\u0441\u0442\u0443\u043F. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0444\u0440\u0430\u0437\u0443.");
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }
  async recoverWithCode() {
    if (this.busy) return Err(new Error("busy"));
    const code = this.#el("rimRecoveryCode")?.value || "";
    this.busy = true;
    const button = this.#el("rimRecoverySubmit");
    if (button) button.disabled = true;
    this.#setStatus("\u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u043C \u043E\u0434\u043D\u043E\u0440\u0430\u0437\u043E\u0432\u044B\u0439 \u043A\u043E\u0434 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F\u2026");
    try {
      const user = await this.recoveryCodes.redeem(code);
      const codeInput = this.#el("rimRecoveryCode");
      if (codeInput) codeInput.value = "";
      this.#setCurrentUser(user);
      this.#setStatus("\u0414\u043E\u0441\u0442\u0443\u043F \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D. \u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C RIM\u2026");
      await this.onSignedIn(user);
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0434\u043E\u0441\u0442\u0443\u043F. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043A\u043E\u0434.");
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }
  async signInWithTelegram() {
    if (this.busy) return Err(new Error("busy"));
    this.busy = true;
    const button = this.#el("telegramAuthBtn");
    if (button) button.disabled = true;
    this.#setStatus("\u041F\u043E\u0434\u0433\u043E\u0442\u0430\u0432\u043B\u0438\u0432\u0430\u0435\u043C \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0439 \u0432\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Telegram\u2026");
    try {
      await this.telegramAuth.start();
      return Ok(true);
    } catch (error) {
      this.#setStatus(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0447\u0430\u0442\u044C \u0432\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Telegram.");
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }
  async handleTelegramCallback() {
    const result = await this.telegramAuth.handleCallback();
    if (!result.handled) return result;
    if (!result.ok) {
      this.#setStatus(result.error?.message || "\u0412\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Telegram \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D.");
      return Err(result.error || new Error("Telegram sign-in failed"));
    }
    this.#setCurrentUser(result.user);
    if (result.linked) {
      this.#setStatus("Telegram \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D \u043A \u0442\u0435\u043A\u0443\u0449\u0435\u043C\u0443 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0443 RIM.");
      try {
        this.window.dispatchEvent?.(new Event("rim:telegram-account-linked"));
      } catch {
      }
      this.window.showToast?.("Telegram \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D \u043A \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0435\u043C\u0443 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0443 RIM.");
      return Ok(result.user);
    }
    this.#setStatus("\u0412\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Telegram \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D. \u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C RIM\u2026");
    try {
      await this.onSignedIn(result.user);
      this.#setStatus("\u0412\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Telegram \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D. \u041E\u0442\u043A\u0440\u044B\u0432\u0430\u0435\u043C RIM\u2026");
      return Ok(result.user);
    } catch (error) {
      this.#setStatus(`Telegram \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043B \u0432\u0445\u043E\u0434, \u043D\u043E \u0420\u0418\u041C \u043D\u0435 \u0441\u043C\u043E\u0433 \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435: ${errorMessage(error) || error}`);
      return Err(error);
    }
  }
  signInWithGithub() {
    this.#setStatus("\u0412\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 GitHub \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u0432 \u0440\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u043A\u0435.");
    return Err(new Error("GitHub sign-in is not configured"));
  }
  signInWithVk() {
    this.#setStatus("\u0412\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 VK \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u0432 \u0440\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u043A\u0435.");
    return Err(new Error("VK sign-in is not configured"));
  }
  /**
   * OAuth Google via Supabase. Requires provider enabled in Supabase + Google Cloud client.
   * Same flow covers first-time registration and returning sign-in.
   */
  async signInWithGoogle() {
    if (this.busy) return Err(new Error("busy"));
    if (!this.client?.auth?.signInWithOAuth) {
      this.#setStatus("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0445\u043E\u0434\u0430 \u0447\u0435\u0440\u0435\u0437 Google \u043F\u043E\u043A\u0430 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u043B\u0441\u044F. \u041E\u0431\u043D\u043E\u0432\u0438\u0442\u0435 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0443.");
      return Err(new Error("no client"));
    }
    this.busy = true;
    const btn = this.#el("googleAuthBtn");
    if (btn) btn.disabled = true;
    this.#setStatus("\u041F\u0435\u0440\u0435\u043D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0432 Google\u2026");
    try {
      const redirectTo = `${this.window.location.origin}${this.window.location.pathname || "/"}`;
      const { data, error } = await this.client.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: { access_type: "offline", prompt: "consent" }
        }
      });
      if (error) {
        this.#setStatus(error.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0447\u0430\u0442\u044C \u0432\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Google.");
        return Err(error);
      }
      if (!data?.url) throw new Error("Supabase \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u0430\u0434\u0440\u0435\u0441 \u043F\u0435\u0440\u0435\u043D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F Google OAuth.");
      this.window.location.href = data.url;
      return Ok(data);
    } catch (error) {
      this.#setStatus(errorMessage(error));
      return Err(error);
    } finally {
      this.busy = false;
      if (btn) btn.disabled = false;
    }
  }
  bindGlobals() {
    const win = this.window;
    win.showLoginForm = () => this.showLoginForm();
    win.startRegistration = () => this.startRegistration();
    win.rimTogglePassword = (id, button) => this.togglePassword(id, button);
    win.rimResetPassword = () => this.resetPassword();
    win.rimRecoverWithCode = () => this.recoverWithCode();
    win.rimRecoverWithPhrase = () => this.recoverWithPhrase();
    win.rimSignInWithSeedPhrase = () => this.signInWithSeedPhrase();
    win.signIn = () => this.signIn();
    win.signUp = () => this.signUp();
    win.signInWithGoogle = () => this.signInWithGoogle();
    win.signInWithTelegram = () => this.signInWithTelegram();
    win.rimLinkTelegramAccount = () => this.telegramAuth.start({ mode: "link" });
    win.__RIM_AUTH_FORM_SIGN_IN_WITH_TELEGRAM = win.signInWithTelegram;
    win.signInWithGithub = () => this.signInWithGithub();
    win.signInWithVk = () => this.signInWithVk();
    void this.handleTelegramCallback().catch((error) => {
      this.#setStatus(error instanceof Error ? error.message : String(error));
      try {
        this.logger?.warn?.("auth.telegram_callback.unexpected_failure", {
          message: error instanceof Error ? error.message : String(error)
        });
      } catch {
      }
    });
  }
}
export {
  AuthFormController
};
