const STORAGE_KEY = "rim.device-lock.v1";
const PBKDF2_ITERATIONS = 31e4;
const encoder = new TextEncoder();
function toHex(bytes) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}
function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}
function normalizePattern(value) {
  return String(value || "").replace(/[^1-9]/g, "").slice(0, 9);
}
function normalizeTimeout(value) {
  const number = Number(value);
  if (number === 15) return 10;
  if (number === 60) return 30;
  return [0, 1, 5, 10, 30].includes(number) ? number : 5;
}
class DeviceLockService {
  document;
  window;
  storage;
  crypto;
  notify;
  client;
  config;
  overlay;
  pattern;
  hiddenAt;
  authSubscription;
  bound;
  visibilityHandler;
  pageHideHandler;
  verificationQueue;
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    storage = globalThis.localStorage,
    cryptoRef = globalThis.crypto,
    notify = null,
    client = null
  } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.storage = storage;
    this.crypto = cryptoRef;
    this.notify = notify || ((message) => this.window?.toast?.(message));
    this.client = client;
    this.config = this.readConfig();
    this.overlay = null;
    this.pattern = "";
    this.hiddenAt = 0;
    this.authSubscription = null;
    this.bound = false;
    this.verificationQueue = Promise.resolve();
    this.visibilityHandler = () => this.onVisibilityChange();
    this.pageHideHandler = () => this.recordBackground();
  }
  readConfig() {
    try {
      const value = JSON.parse(this.storage?.getItem(STORAGE_KEY) || "null");
      if (!value || typeof value !== "object") return null;
      const record = value;
      if (record.version !== 1 || record.mode !== "pin" && record.mode !== "pattern" || typeof record.salt !== "string" || typeof record.verifier !== "string") return null;
      return {
        version: 1,
        mode: record.mode,
        salt: record.salt,
        verifier: record.verifier,
        autoLockMinutes: normalizeTimeout(record.autoLockMinutes),
        failedAttempts: Math.max(0, Number(record.failedAttempts) || 0),
        blockedUntil: Math.max(0, Number(record.blockedUntil) || 0),
        lastBackgroundAt: Math.max(0, Number(record.lastBackgroundAt) || 0),
        pinLength: Math.max(0, Number(record.pinLength) || 0)
      };
    } catch {
      return null;
    }
  }
  async derive(secret, salt) {
    const crypto = this.crypto;
    if (!crypto?.subtle || !crypto.getRandomValues) throw new Error("Web Crypto \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 RIM \u0447\u0435\u0440\u0435\u0437 HTTPS.");
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), "PBKDF2", false, ["deriveBits"]);
    const saltBuffer = new Uint8Array(salt).buffer;
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations: PBKDF2_ITERATIONS }, key, 256);
    return toHex(new Uint8Array(bits));
  }
  normalizeSecret(mode, secret) {
    if (mode === "pin") {
      const value = String(secret || "");
      if (!/^\d{4}$/.test(value)) throw new Error("\u041A\u043E\u0434-\u043F\u0430\u0440\u043E\u043B\u044C \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u0440\u043E\u0432\u043D\u043E 4 \u0446\u0438\u0444\u0440\u044B.");
      return value;
    }
    if (mode === "pattern") {
      const value = normalizePattern(secret);
      if (value.length < 6 || new Set(value).size < 6) throw new Error("\u0413\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043A\u043B\u044E\u0447 \u0434\u043E\u043B\u0436\u0435\u043D \u0432\u043A\u043B\u044E\u0447\u0430\u0442\u044C \u043C\u0438\u043D\u0438\u043C\u0443\u043C 6 \u0440\u0430\u0437\u043D\u044B\u0445 \u0442\u043E\u0447\u0435\u043A.");
      return value;
    }
    throw new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0438\u043F \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438.");
  }
  async matches(secret) {
    if (!this.config) return true;
    if (!/^[0-9a-f]{32}$/i.test(this.config.salt) || !/^[0-9a-f]{64}$/i.test(this.config.verifier)) {
      throw new Error("\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u0430\u044F \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438 \u043F\u043E\u0432\u0440\u0435\u0436\u0434\u0435\u043D\u0430. \u0411\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u0451\u0442\u0441\u044F \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0439.");
    }
    const normalized = this.config.mode === "pattern" ? normalizePattern(secret) : String(secret || "");
    const saltParts = this.config.salt.match(/.{2}/g);
    if (!saltParts) throw new Error("\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u0430\u044F \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438 \u043F\u043E\u0432\u0440\u0435\u0436\u0434\u0435\u043D\u0430. \u0411\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u0451\u0442\u0441\u044F \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0439.");
    const salt = Uint8Array.from(saltParts, (part) => parseInt(part, 16));
    return safeEqual(await this.derive(`${this.config.mode}:${normalized}`, salt), this.config.verifier);
  }
  async assertNotRateLimited() {
    const now = Date.now();
    const blockedUntil = this.config?.blockedUntil || 0;
    if (now < blockedUntil) {
      throw new Error(`\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u043F\u043E\u043F\u044B\u0442\u043E\u043A. \u041F\u043E\u0434\u043E\u0436\u0434\u0438\u0442\u0435 ${Math.ceil((blockedUntil - now) / 1e3)} \u0441\u0435\u043A.`);
    }
  }
  verifyCurrent(secret) {
    const run = async () => {
      if (!this.config) return true;
      await this.assertNotRateLimited();
      if (!await this.matches(secret)) {
        const config = this.config;
        if (!config) return true;
        const attempts = (config.failedAttempts || 0) + 1;
        const delay = attempts < 4 ? 0 : Math.min(15 * 6e4, 3e4 * 2 ** (attempts - 4));
        config.failedAttempts = attempts;
        config.blockedUntil = Date.now() + delay;
        this.persist();
        throw new Error(delay ? `\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u043A\u043B\u044E\u0447. \u041D\u043E\u0432\u0430\u044F \u043F\u043E\u043F\u044B\u0442\u043A\u0430 \u0447\u0435\u0440\u0435\u0437 ${Math.ceil(delay / 1e3)} \u0441\u0435\u043A.` : "\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u043A\u043E\u0434 \u0438\u043B\u0438 \u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043A\u043B\u044E\u0447.");
      }
      if (!this.config) return true;
      this.config.failedAttempts = 0;
      this.config.blockedUntil = 0;
      this.persist();
      return true;
    };
    const operation = this.verificationQueue.then(run, run);
    this.verificationQueue = operation.then(() => void 0, () => void 0);
    return operation;
  }
  async configure(mode, secret, autoLockMinutes = 5, currentSecret = "") {
    const normalized = this.normalizeSecret(mode, secret);
    if (this.config) await this.verifyCurrent(currentSecret);
    const crypto = this.crypto;
    if (!crypto?.getRandomValues) throw new Error("Web Crypto \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 RIM \u0447\u0435\u0440\u0435\u0437 HTTPS.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const verifier = await this.derive(`${mode}:${normalized}`, salt);
    this.config = {
      version: 1,
      mode,
      salt: toHex(salt),
      verifier,
      autoLockMinutes: normalizeTimeout(autoLockMinutes),
      failedAttempts: 0,
      blockedUntil: 0,
      lastBackgroundAt: 0,
      pinLength: mode === "pin" ? 4 : 0
    };
    this.persist();
    this.notify?.(mode === "pin" ? "\u0427\u0435\u0442\u044B\u0440\u0451\u0445\u0437\u043D\u0430\u0447\u043D\u044B\u0439 \u043A\u043E\u0434-\u043F\u0430\u0440\u043E\u043B\u044C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u0432\u043A\u043B\u044E\u0447\u0451\u043D." : "\u0413\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043A\u043B\u044E\u0447 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u0432\u043A\u043B\u044E\u0447\u0451\u043D.");
    return true;
  }
  persist() {
    if (!this.config) {
      this.storage?.removeItem(STORAGE_KEY);
      return;
    }
    const { version, mode, salt, verifier, autoLockMinutes, failedAttempts, blockedUntil, lastBackgroundAt, pinLength } = this.config;
    this.storage?.setItem(STORAGE_KEY, JSON.stringify({ version, mode, salt, verifier, autoLockMinutes, failedAttempts, blockedUntil, lastBackgroundAt, pinLength }));
  }
  async verify(secret) {
    if (!this.config) return true;
    await this.verifyCurrent(secret);
    this.config.lastBackgroundAt = 0;
    this.persist();
    this.unlock();
    return true;
  }
  async remove(secret) {
    if (this.config) await this.verifyCurrent(secret);
    this.config = null;
    this.storage?.removeItem(STORAGE_KEY);
    this.unlock();
    this.notify?.("\u0411\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u043E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u0430 \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435.");
    return true;
  }
  recordBackground() {
    if (!this.config || this.config.autoLockMinutes <= 0) return;
    this.hiddenAt = Date.now();
    this.config.lastBackgroundAt = this.hiddenAt;
    this.persist();
  }
  shouldLockSince(timestamp, now = Date.now()) {
    if (!this.config || this.config.autoLockMinutes <= 0 || !timestamp) return false;
    return now - timestamp >= this.config.autoLockMinutes * 6e4;
  }
  start() {
    if (this.bound) return;
    this.bound = true;
    this.document?.addEventListener?.("visibilitychange", this.visibilityHandler);
    this.window?.addEventListener?.("pagehide", this.pageHideHandler);
    const previousBackground = this.config?.lastBackgroundAt || 0;
    if (this.shouldLockSince(previousBackground)) this.lockNow();
    if (this.config) {
      this.config.lastBackgroundAt = 0;
      this.persist();
    }
  }
  onVisibilityChange() {
    if (!this.config) return;
    if (this.document?.hidden) {
      this.recordBackground();
      return;
    }
    const since = this.hiddenAt || this.config.lastBackgroundAt;
    if (this.shouldLockSince(since)) this.lockNow();
    this.hiddenAt = 0;
    this.config.lastBackgroundAt = 0;
    this.persist();
  }
  lockNow() {
    const config = this.config;
    const documentRef = this.document;
    const body = documentRef?.body;
    if (!config || this.overlay || !documentRef || !body) return;
    this.pattern = "";
    const isPattern = config.mode === "pattern";
    const overlay = documentRef.createElement("div");
    this.overlay = overlay;
    overlay.className = "rim-device-lock-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.innerHTML = `<section class="rim-device-lock-card"><div class="rim-device-lock-mark">\u269C</div><h2>RIM \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D</h2><p>${isPattern ? "\u041D\u0430\u0440\u0438\u0441\u0443\u0439\u0442\u0435 \u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043A\u043B\u044E\u0447 \u043D\u0430 \u0441\u0435\u0442\u043A\u0435." : "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0447\u0435\u0442\u044B\u0440\u0451\u0445\u0437\u043D\u0430\u0447\u043D\u044B\u0439 \u043A\u043E\u0434-\u043F\u0430\u0440\u043E\u043B\u044C."}</p>${isPattern ? `<div class="rim-device-lock-grid">${Array.from({ length: 9 }, (_, i) => `<button type="button" data-lock-dot="${i + 1}" aria-label="\u0422\u043E\u0447\u043A\u0430 ${i + 1}">${i + 1}</button>`).join("")}</div><div class="rim-device-lock-sequence" data-lock-sequence>\u041A\u043B\u044E\u0447 \u043D\u0435 \u0432\u0432\u0435\u0434\u0451\u043D</div>` : `<input class="field" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="${config.pinLength || 16}" data-lock-pin placeholder="${config.pinLength === 4 ? "4 \u0446\u0438\u0444\u0440\u044B" : "\u041A\u043E\u0434-\u043F\u0430\u0440\u043E\u043B\u044C"}"/>`}<div class="rim-device-lock-error" data-lock-error aria-live="polite"></div><button class="primary-btn" type="button" data-lock-unlock>\u0420\u0430\u0437\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C</button>${isPattern ? `<button class="action-btn" type="button" data-lock-clear>\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C</button>` : ""}</section>`;
    overlay.addEventListener("click", (event) => {
      const dot = event.target?.closest?.("[data-lock-dot]");
      if (dot) {
        const value = String(dot.dataset.lockDot);
        if (!this.pattern.includes(value)) this.pattern += value;
        dot.classList.add("selected");
        const label = overlay.querySelector("[data-lock-sequence]");
        if (label) label.textContent = `\u0412\u044B\u0431\u0440\u0430\u043D\u043E \u0442\u043E\u0447\u0435\u043A: ${this.pattern.length}`;
      }
      if (event.target?.closest?.("[data-lock-clear]")) {
        this.pattern = "";
        overlay.querySelectorAll("[data-lock-dot]").forEach((node) => node.classList.remove("selected"));
        const label = overlay.querySelector("[data-lock-sequence]");
        if (label) label.textContent = "\u041A\u043B\u044E\u0447 \u043D\u0435 \u0432\u0432\u0435\u0434\u0451\u043D";
      }
      if (event.target?.closest?.("[data-lock-unlock]")) {
        const value = isPattern ? this.pattern : overlay.querySelector("[data-lock-pin]")?.value || "";
        void this.verify(value).catch((error) => {
          const output = overlay.querySelector("[data-lock-error]");
          if (output) output.textContent = error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0440\u0430\u0437\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C RIM.";
          this.pattern = "";
          overlay.querySelectorAll("[data-lock-dot]")?.forEach((node) => node.classList.remove("selected"));
          const pin = overlay.querySelector("[data-lock-pin]");
          if (pin) {
            pin.value = "";
            pin.focus();
          }
        });
      }
    });
    body.append(overlay);
    overlay.querySelector("[data-lock-pin]")?.focus?.();
  }
  unlock() {
    this.overlay?.remove?.();
    this.overlay = null;
    this.pattern = "";
  }
  openSettings() {
    const timeout = this.config?.autoLockMinutes ?? 5;
    const currentPlaceholder = this.config?.mode === "pin" ? "\u0422\u0435\u043A\u0443\u0449\u0438\u0439 PIN (4 \u0446\u0438\u0444\u0440\u044B)" : "\u0422\u0435\u043A\u0443\u0449\u0438\u0439 \u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043A\u043B\u044E\u0447";
    const html = `<h2 class="modal-title">\u0411\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F</h2><div class="rim-device-lock-note"><b>\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u0430\u044F \u0437\u0430\u0449\u0438\u0442\u0430 \u044D\u043A\u0440\u0430\u043D\u0430</b><p>\u0427\u0435\u0442\u044B\u0440\u0451\u0445\u0437\u043D\u0430\u0447\u043D\u044B\u0439 \u043A\u043E\u0434 \u0441\u043A\u0440\u044B\u0432\u0430\u0435\u0442 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435. \u041F\u043E\u0441\u043B\u0435 \u0443\u0445\u043E\u0434\u0430 \u0432 \u0444\u043E\u043D RIM \u0437\u0430\u043F\u0440\u043E\u0441\u0438\u0442 \u0435\u0433\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u043E \u0438\u0441\u0442\u0435\u0447\u0435\u043D\u0438\u0438 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0433\u043E \u0432\u0440\u0435\u043C\u0435\u043D\u0438. \u042D\u0442\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u0431\u0430\u0440\u044C\u0435\u0440, \u0430 \u043D\u0435 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u0430\u044F \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u044F; \u043E\u0447\u0438\u0441\u0442\u043A\u0430 \u0434\u0430\u043D\u043D\u044B\u0445 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0430 \u043C\u043E\u0436\u0435\u0442 \u0441\u0431\u0440\u043E\u0441\u0438\u0442\u044C \u0435\u0433\u043E.</p></div><label class="field-label">\u0410\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0430\u044F \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430</label><select class="field" id="rimDeviceLockTimeout"><option value="0" ${timeout === 0 ? "selected" : ""}>\u041E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u0430</option><option value="1" ${timeout === 1 ? "selected" : ""}>\u0427\u0435\u0440\u0435\u0437 1 \u043C\u0438\u043D\u0443\u0442\u0443</option><option value="5" ${timeout === 5 ? "selected" : ""}>\u0427\u0435\u0440\u0435\u0437 5 \u043C\u0438\u043D\u0443\u0442</option><option value="10" ${timeout === 10 ? "selected" : ""}>\u0427\u0435\u0440\u0435\u0437 10 \u043C\u0438\u043D\u0443\u0442</option><option value="30" ${timeout === 30 ? "selected" : ""}>\u0427\u0435\u0440\u0435\u0437 30 \u043C\u0438\u043D\u0443\u0442</option></select>${this.config ? `<label class="field-label">\u0422\u0435\u043A\u0443\u0449\u0438\u0439 \u043A\u043E\u0434/\u043A\u043B\u044E\u0447 \u0434\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A</label><input class="field" id="rimDeviceLockCurrentSecret" type="password" autocomplete="off" placeholder="${currentPlaceholder}"/>` : ""}<h3>\u041D\u043E\u0432\u044B\u0439 \u043A\u043E\u0434-\u043F\u0430\u0440\u043E\u043B\u044C</h3><input class="field" id="rimDeviceLockPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" placeholder="\u0420\u043E\u0432\u043D\u043E 4 \u0446\u0438\u0444\u0440\u044B"/><input class="field" id="rimDeviceLockPinConfirm" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="new-password" placeholder="\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043A\u043E\u0434"/><button class="primary-btn" style="width:100%;margin-top:7px" type="button" data-lock-save-pin>${this.config?.mode === "pin" ? "\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C PIN" : "\u0423\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C PIN"}</button><h3 style="margin-top:18px">\u0413\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043A\u043B\u044E\u0447</h3><p class="muted">\u041D\u0430\u0436\u043C\u0438\u0442\u0435 \u043C\u0438\u043D\u0438\u043C\u0443\u043C 6 \u0440\u0430\u0437\u043D\u044B\u0445 \u0442\u043E\u0447\u0435\u043A \u043F\u043E \u043F\u043E\u0440\u044F\u0434\u043A\u0443.</p><div class="rim-device-lock-grid rim-device-lock-setup-grid">${Array.from({ length: 9 }, (_, i) => `<button type="button" data-setup-dot="${i + 1}">${i + 1}</button>`).join("")}</div><div class="rim-device-lock-sequence" data-setup-sequence>\u041A\u043B\u044E\u0447 \u043D\u0435 \u0432\u0432\u0435\u0434\u0451\u043D</div><button class="action-btn" type="button" data-setup-clear>\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0440\u0438\u0441\u0443\u043D\u043E\u043A</button><button class="primary-btn" style="width:100%;margin-top:7px" type="button" data-lock-save-pattern>\u0423\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043A\u043B\u044E\u0447</button>${this.config ? `<button class="action-btn" style="width:100%;margin-top:12px" type="button" data-lock-now>\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0441\u0435\u0439\u0447\u0430\u0441</button><button class="action-btn" style="width:100%;margin-top:8px" type="button" data-lock-remove>\u041E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0443</button>` : ""}`;
    this.window?.showModal?.(html);
    const modal = this.document?.querySelector("#modalRoot .modal");
    let setupPattern = "";
    modal?.addEventListener?.("click", (event) => {
      const dot = event.target?.closest?.("[data-setup-dot]");
      if (dot && modal.contains(dot)) {
        const value = String(dot.dataset.setupDot);
        if (!setupPattern.includes(value)) setupPattern += value;
        dot.classList.add("selected");
        const label = modal.querySelector("[data-setup-sequence]");
        if (label) label.textContent = `\u0412\u044B\u0431\u0440\u0430\u043D\u043E \u0442\u043E\u0447\u0435\u043A: ${setupPattern.length}`;
      }
      if (event.target?.closest?.("[data-setup-clear]")) {
        setupPattern = "";
        modal.querySelectorAll("[data-setup-dot]").forEach((node) => node.classList.remove("selected"));
        const label = modal.querySelector("[data-setup-sequence]");
        if (label) label.textContent = "\u041A\u043B\u044E\u0447 \u043D\u0435 \u0432\u0432\u0435\u0434\u0451\u043D";
      }
      const currentSecret = modal.querySelector("#rimDeviceLockCurrentSecret")?.value || "";
      if (event.target?.closest?.("[data-lock-save-pin]")) {
        const pin = modal.querySelector("#rimDeviceLockPin")?.value || "";
        const confirm = modal.querySelector("#rimDeviceLockPinConfirm")?.value || "";
        if (pin !== confirm) {
          this.notify?.("\u041A\u043E\u0434\u044B \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0442.");
          return;
        }
        void this.configure("pin", pin, modal.querySelector("#rimDeviceLockTimeout")?.value, currentSecret).then(() => this.window?.closeModal?.()).catch((error) => this.notify?.(error.message));
      }
      if (event.target?.closest?.("[data-lock-save-pattern]")) void this.configure("pattern", setupPattern, modal.querySelector("#rimDeviceLockTimeout")?.value, currentSecret).then(() => this.window?.closeModal?.()).catch((error) => this.notify?.(error.message));
      if (event.target?.closest?.("[data-lock-now]")) {
        this.window?.closeModal?.();
        this.lockNow();
      }
      if (event.target?.closest?.("[data-lock-remove]")) void this.remove(currentSecret).then(() => this.window?.closeModal?.()).catch((error) => this.notify?.(error.message));
    });
  }
  dispose() {
    this.window?.removeEventListener?.("pagehide", this.pageHideHandler);
    this.document?.removeEventListener?.("visibilitychange", this.visibilityHandler);
    this.unlock();
    this.bound = false;
  }
}
export {
  DeviceLockService
};
