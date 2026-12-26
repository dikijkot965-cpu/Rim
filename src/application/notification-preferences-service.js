import { Err, Ok } from "../core/result.js";
const FIELDS = Object.freeze([
  ["messages_enabled", "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F"],
  ["channel_posts_enabled", "\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 \u043A\u0430\u043D\u0430\u043B\u043E\u0432"],
  ["comments_enabled", "\u041A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0438"],
  ["reactions_enabled", "\u0420\u0435\u0430\u043A\u0446\u0438\u0438"],
  ["announcements_enabled", "\u041E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u044F"],
  ["push_enabled", "Push-\u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F"],
  ["show_message_preview", "\u041F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0442\u044C \u0438\u043C\u044F, \u0447\u0430\u0442 \u0438 \u0442\u0435\u043A\u0441\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0432 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F\u0445"]
]);
function errorMessage(value) {
  return value instanceof Error ? value.message : value && typeof value === "object" && "message" in value ? String(value.message) : String(value);
}
function toError(value) {
  return value instanceof Error ? value : new Error(errorMessage(value));
}
function isRecord(value) {
  return value !== null && typeof value === "object";
}
function decodeVapidPublicKey(value, atobRef) {
  const encoded = String(value || "").trim();
  if (!encoded || !/^[A-Za-z0-9_+/-]+={0,2}$/.test(encoded)) {
    throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 VAPID public key.");
  }
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  let binary;
  try {
    if (!atobRef) throw new Error("atob \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D");
    binary = atobRef(padded);
  } catch {
    throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0434\u0435\u043A\u043E\u0434\u0438\u0440\u043E\u0432\u0430\u0442\u044C VAPID public key.");
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (bytes.length !== 65 || bytes[0] !== 4) {
    throw new Error("VAPID public key \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C 65 \u0431\u0430\u0439\u0442 \u0438 \u0442\u043E\u0447\u043A\u0443 P-256.");
  }
  return bytes;
}
function subscriptionUsesKey(subscription, expectedKey) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  try {
    const actual = ArrayBuffer.isView(current) ? new Uint8Array(current.buffer, current.byteOffset, current.byteLength) : new Uint8Array(current);
    return actual.length === expectedKey.length && actual.every((byte, index) => byte === expectedKey[index]);
  } catch {
    return true;
  }
}
class NotificationPreferencesService {
  client;
  getUser;
  notify;
  showModal;
  closeModal;
  document;
  window;
  logger;
  pushSubscribePromise = null;
  boundModalRoot = null;
  handleModalAction = (event) => {
    const button = event.target?.closest?.("[data-rim-notification-action]");
    if (!button) return;
    const action = button.dataset?.rimNotificationAction;
    if (action === "close") this.closeModal?.();
    else if (action === "save") {
      void this.saveFromDom().then((result) => {
        if (!result?.ok) this.notify(result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438.");
      });
    } else if (action === "subscribe") {
      void this.subscribePush().then((result) => {
        if (!result?.ok) this.notify(result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C push.");
      });
    } else if (action === "unsubscribe") {
      void this.unsubscribePush().then((result) => {
        if (!result?.ok) this.notify(result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C push.");
      });
    }
  };
  constructor({
    client,
    getUser,
    notify = () => {
    },
    showModal = null,
    closeModal = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.window = windowRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.logger = logger;
  }
  show(html) {
    this.showModal(html);
    const root = this.document?.getElementById?.("modalRoot") || null;
    if (root !== this.boundModalRoot) {
      this.boundModalRoot?.removeEventListener?.("click", this.handleModalAction);
      this.boundModalRoot = root;
    } else {
      this.boundModalRoot?.removeEventListener?.("click", this.handleModalAction);
    }
    this.boundModalRoot?.addEventListener?.("click", this.handleModalAction);
  }
  dispose() {
    this.boundModalRoot?.removeEventListener?.("click", this.handleModalAction);
    this.boundModalRoot = null;
  }
  async open() {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
      if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const { data, error } = await this.client.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle();
      if (error) return Err(toError(error));
      const prefs = data || {};
      const rows = FIELDS.map(([key, label]) => {
        const checked = key === "push_enabled" ? prefs[key] === true ? "checked" : "" : prefs[key] !== false ? "checked" : "";
        return `<div class="settings-row"><span>${label}</span>
        <input type="checkbox" id="np_${key}" ${checked}></div>`;
      }).join("");
      this.show(`<h2 class="modal-title">\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439</h2>${rows}
      <div class="feature-small">\u041F\u0440\u0438 \u0432\u043A\u043B\u044E\u0447\u0451\u043D\u043D\u043E\u043C \u043F\u043E\u043A\u0430\u0437\u0435 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442 \u0438\u043C\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u044F, \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0447\u0430\u0442\u0430 \u0438\u043B\u0438 \u043A\u0430\u043D\u0430\u043B\u0430 \u0438 \u043A\u043E\u0440\u043E\u0442\u043A\u0438\u0439 \u0444\u0440\u0430\u0433\u043C\u0435\u043D\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u2014 \u043A\u0430\u043A \u0432 \u043F\u0440\u0438\u0432\u044B\u0447\u043D\u044B\u0445 \u043C\u0435\u0441\u0441\u0435\u043D\u0434\u0436\u0435\u0440\u0430\u0445. \u041E\u0442\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u043D\u0430 \u044D\u043A\u0440\u0430\u043D\u0435 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438 \u0442\u0430\u043A\u0436\u0435 \u0437\u0430\u0432\u0438\u0441\u0438\u0442 \u043E\u0442 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A Android.</div>
      <div class="modal-actions">
        <button class="action-btn" type="button" data-rim-notification-action="close">\u041E\u0442\u043C\u0435\u043D\u0430</button>
        <button class="primary-btn" type="button" data-rim-notification-action="save">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C</button>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:8px" type="button" data-rim-notification-action="subscribe">\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C push \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435</button>
      <button class="action-btn" style="width:100%;margin-top:6px" type="button" data-rim-notification-action="unsubscribe">\u041E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C push \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435</button>`);
      return Ok(prefs);
    } catch (error) {
      try {
        this.logger?.warn?.("notification.preferences.load.failed", { message: errorMessage(error) });
      } catch {
      }
      return Err(toError(error));
    }
  }
  async subscribePush() {
    if (this.pushSubscribePromise) return this.pushSubscribePromise;
    const task = this.subscribePushInternal();
    this.pushSubscribePromise = task;
    try {
      return await task;
    } finally {
      if (this.pushSubscribePromise === task) this.pushSubscribePromise = null;
    }
  }
  async subscribePushInternal() {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u043E\u0439\u0442\u0438 \u0432 \u0420\u0418\u041C."));
      if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 push-\u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const nav = this.window?.navigator;
      if (!nav?.serviceWorker || !this.window?.PushManager || !this.window?.Notification) {
        return Err(new Error("\u042D\u0442\u043E\u0442 \u0431\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 push-\u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F."));
      }
      if (!this.window.isSecureContext) return Err(new Error("Push \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0435\u0440\u0435\u0437 HTTPS."));
      const permission = await this.window.Notification.requestPermission();
      if (permission !== "granted") return Err(new Error("\u0420\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u043D\u0430 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u043D\u0435 \u0432\u044B\u0434\u0430\u043D\u043E."));
      const { data: keyData, error: keyError } = await this.client.functions.invoke("rim-push", { body: { action: "public_key" } });
      if (keyError || !isRecord(keyData) || !keyData.public_key) {
        return Err(new Error("\u0421\u0435\u0440\u0432\u0435\u0440 push \u0435\u0449\u0451 \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D: \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F VAPID public key."));
      }
      const applicationServerKey = decodeVapidPublicKey(keyData.public_key, this.window.atob?.bind(this.window));
      await nav.serviceWorker.register("/service-worker.js", { scope: "/" });
      const registration = await nav.serviceWorker.ready;
      const pushManager = registration?.pushManager;
      if (!pushManager) return Err(new Error("Service Worker \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u043D, \u043D\u043E PushManager \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      let subscription = await pushManager.getSubscription();
      if (subscription && !subscriptionUsesKey(subscription, applicationServerKey)) {
        const { data: removed, error: removeError } = await this.client.functions.invoke("rim-push", {
          body: { action: "unsubscribe", endpoint: subscription.endpoint }
        });
        if (removeError || isRecord(removed) && removed.error) {
          return Err(toError(removeError || (isRecord(removed) ? removed.error : null)));
        }
        await subscription.unsubscribe();
        subscription = null;
      }
      if (!subscription) subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const value = subscription.toJSON();
      const endpoint = String(value.endpoint || "");
      if (!/^https:\/\//i.test(endpoint) || !value.keys?.p256dh || !value.keys?.auth) {
        return Err(new Error("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0443\u044E push-\u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0443."));
      }
      const { data: saved, error: saveError } = await this.client.functions.invoke("rim-push", {
        body: { action: "subscribe", subscription: value, device_label: String(this.window?.navigator?.userAgent || "").slice(0, 180) }
      });
      if (saveError || isRecord(saved) && saved.error) {
        return Err(toError(saveError || (isRecord(saved) ? saved.error : null)));
      }
      const pushToggle = this.document?.getElementById?.("np_push_enabled");
      if (pushToggle) pushToggle.checked = true;
      this.notify("Push-\u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u044B \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435.");
      return Ok({ endpoint, enabled: true });
    } catch (error) {
      try {
        this.logger?.warn?.("notification.push.subscribe.failed", { message: errorMessage(error) });
      } catch {
      }
      return Err(toError(error));
    }
  }
  async unsubscribePush() {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u043E\u0439\u0442\u0438 \u0432 \u0420\u0418\u041C."));
      if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 push-\u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const registration = await this.window?.navigator?.serviceWorker?.getRegistration?.("/");
      const subscription = await registration?.pushManager?.getSubscription?.();
      if (subscription) {
        const { error } = await this.client.functions.invoke("rim-push", {
          body: { action: "unsubscribe", endpoint: subscription.endpoint }
        });
        if (error) return Err(toError(error));
        await subscription.unsubscribe();
      } else {
        this.notify("\u041D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435 \u0430\u043A\u0442\u0438\u0432\u043D\u0430\u044F push-\u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430. \u041E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0435 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430 \u043D\u0435 \u0437\u0430\u0442\u0440\u043E\u043D\u0443\u0442\u044B.");
        return Ok(false);
      }
      const pushToggle = this.document?.getElementById?.("np_push_enabled");
      if (pushToggle) pushToggle.checked = false;
      this.notify("Push-\u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u043E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u044B \u043D\u0430 \u044D\u0442\u043E\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435.");
      return Ok(true);
    } catch (error) {
      try {
        this.logger?.warn?.("notification.push.unsubscribe.failed", { message: errorMessage(error) });
      } catch {
      }
      return Err(toError(error));
    }
  }
  async saveFromDom(preferences = {}) {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
      if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const payload = {
        user_id: user.id,
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      };
      for (const [key] of FIELDS) {
        payload[key] = preferences[key] ?? !!this.document?.getElementById?.(`np_${key}`)?.checked;
      }
      const { error } = await this.client.from("notification_preferences").upsert(payload);
      if (error) return Err(toError(error));
      this.notify("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B.");
      this.closeModal?.();
      return Ok(payload);
    } catch (error) {
      try {
        this.logger?.warn?.("notification.preferences.save.failed", { message: errorMessage(error) });
      } catch {
      }
      return Err(toError(error));
    }
  }
}
export {
  NotificationPreferencesService
};
