import { renderChannelSettingsShell, renderChannelMembers, renderChannelModeration, renderGroupOptions, renderChannelInvites } from "./channel-settings-renderer.js";
import { renderChannelSettingsShell as renderChannelSettingsShell2, renderChannelMembers as renderChannelMembers2, renderChannelModeration as renderChannelModeration2, renderGroupOptions as renderGroupOptions2, renderChannelInvites as renderChannelInvites2 } from "./channel-settings-renderer.js";
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}
class ChannelSettingsController {
  constructor({
    repository,
    getUser,
    getChannel,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null,
    showModal = null,
    notify = null
  }) {
    this.repository = repository;
    this.getUser = getUser;
    this.getChannel = getChannel || (() => this.window?.currentChannel || null);
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notify = notify || ((message) => {
      const fn = this.window?.toast || this.window?.notify || this.window?.notifyMsg;
      if (typeof fn === "function") fn(String(message ?? "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"));
      else console.info(String(message ?? "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"));
    });
    this.requestSequence = 0;
    this.clickHandler = this.#onClick.bind(this);
    this.changeHandler = this.#onChange.bind(this);
    this.inputHandler = this.#onInput.bind(this);
    this.boundRoot = null;
  }
  #say(message) {
    this.notify(message);
  }
  #bindRoot(root) {
    if (this.boundRoot === root) return;
    this.boundRoot?.removeEventListener?.("click", this.clickHandler);
    this.boundRoot?.removeEventListener?.("change", this.changeHandler);
    this.boundRoot?.removeEventListener?.("input", this.inputHandler);
    this.boundRoot = root;
    this.boundRoot?.addEventListener?.("click", this.clickHandler);
    this.boundRoot?.addEventListener?.("change", this.changeHandler);
    this.boundRoot?.addEventListener?.("input", this.inputHandler);
  }
  #onClick(event) {
    const tab = event.target?.closest?.("[data-rim-cs-tab]");
    if (tab && this.boundRoot?.contains?.(tab)) {
      const target = String(tab.dataset.rimCsTab || "general");
      this.boundRoot.querySelectorAll?.("[data-rim-cs-panel]")?.forEach?.((panel) => {
        panel.hidden = panel.dataset.rimCsPanel !== target;
      });
      this.boundRoot.querySelectorAll?.("[data-rim-cs-tab]")?.forEach?.((button) => {
        const active = button === tab;
        button.classList?.toggle?.("is-active", active);
        button.setAttribute?.("aria-selected", String(active));
        button.tabIndex = active ? 0 : -1;
        if (active) button.setAttribute?.("aria-current", "page");
        else button.removeAttribute?.("aria-current");
      });
      tab.focus?.();
      event.preventDefault?.();
      return;
    }
    const el = event.target?.closest?.("[data-rim-cs-action]");
    if (!el || !this.boundRoot?.contains?.(el)) return;
    const action = el.dataset.rimCsAction;
    if (action === "upload-avatar") return;
    switch (action) {
      case "pick-avatar":
        this.document?.getElementById?.("rimChannelAvatarFile")?.click();
        break;
      case "save":
        this.window?.rimSaveChannelSettings?.();
        break;
      case "close":
        this.window?.closeModal?.();
        break;
      case "moderate":
        this.window?.rimModerateChannel?.(el.dataset.channelId, el.dataset.userId, el.dataset.modAction);
        break;
      case "unrestrict":
        this.window?.rimChannelUnrestrict?.(el.dataset.channelId, el.dataset.userId, el.dataset.modAction);
        break;
      case "create-invite":
        if (typeof this.window?.rimOpenChannelInviteCreator === "function") this.window.rimOpenChannelInviteCreator();
        else this.window?.rimChannelCreateInvite?.();
        break;
      case "copy-invite":
        this.window?.rimChannelCopyInvite?.(el.dataset.inviteCode || "");
        break;
      case "revoke-invite":
        this.window?.rimChannelRevokeInvite?.(el.dataset.inviteId || "");
        break;
      case "set-role":
        this.window?.rimSetChannelMemberRoleByName?.();
        break;
      case "telegram-bridge-create":
        void this.#createTelegramBridge(el);
        break;
      case "telegram-bridge-toggle":
        void this.#setTelegramBridgeActive(el);
        break;
      case "telegram-bridge-direction":
        void this.#setTelegramBridgeDirection(el);
        break;
      case "telegram-bridge-delete":
        void this.#deleteTelegramBridge(el);
        break;
      default:
        break;
    }
  }
  async #invokeTelegramBridge(body) {
    const functions = this.repository?.client?.functions;
    const invoke = functions?.invoke;
    if (typeof invoke !== "function") throw new Error("Telegram Bridge API \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u041E\u0431\u043D\u043E\u0432\u0438\u0442\u0435 \u043A\u043B\u0438\u0435\u043D\u0442 \u0420\u0418\u041C\u0430.");
    let response;
    try {
      response = await invoke.call(functions, "telegram-channel-bridge", { body });
    } catch (error2) {
      if (/failed to fetch|networkerror|load failed/i.test(String(error2?.message || ""))) {
        throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u0432\u044F\u0437\u0430\u0442\u044C\u0441\u044F \u0441 Telegram Bridge. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u043A \u0438\u043D\u0442\u0435\u0440\u043D\u0435\u0442\u0443 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.");
      }
      throw error2;
    }
    const { data, error } = response || {};
    if (error) {
      let payload = null;
      try {
        if (error.context && typeof error.context.clone === "function") payload = await error.context.clone().json();
      } catch {
      }
      if (payload?.error) {
        const mapped = this.#telegramBridgeError(payload.error);
        const retry = Number(payload.retry_after);
        throw new Error(retry > 0 ? mapped + " \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 " + retry + " \u0441\u0435\u043A." : mapped);
      }
      if (/failed to fetch|networkerror|load failed/i.test(String(error.message || ""))) {
        throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u0432\u044F\u0437\u0430\u0442\u044C\u0441\u044F \u0441 Telegram Bridge. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u043A \u0438\u043D\u0442\u0435\u0440\u043D\u0435\u0442\u0443 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.");
      }
      throw error;
    }
    if (data?.error) throw new Error(this.#telegramBridgeError(data.error));
    return data;
  }
  #telegramBridgeError(code) {
    const messages = {
      telegram_bot_must_be_channel_admin: "\u0414\u043E\u0431\u0430\u0432\u044C\u0442\u0435 Telegram-\u0431\u043E\u0442\u0430 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u043C \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0433\u043E \u043A\u0430\u043D\u0430\u043B\u0430 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.",
      telegram_source_must_be_a_channel: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0438\u043C\u0435\u043D\u043D\u043E Telegram-\u043A\u0430\u043D\u0430\u043B, \u0430 \u043D\u0435 \u0433\u0440\u0443\u043F\u043F\u0443 \u0438\u043B\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F.",
      e2e_channels_cannot_be_mirrored: "\u0412 \u043A\u0430\u043D\u0430\u043B \u0441 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u043C E2E-\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435\u043C \u043D\u0435\u043B\u044C\u0437\u044F \u043F\u0435\u0440\u0435\u0434\u0430\u0432\u0430\u0442\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438.",
      rim_channel_not_owned: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0442\u044C Telegram-\u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u043A\u0430\u043D\u0430\u043B\u0430 RIM.",
      telegram_bot_token_missing: "\u0412 Supabase \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u0442\u043E\u043A\u0435\u043D Telegram-\u0431\u043E\u0442\u0430.",
      telegram_webhook_rate_limited: "Telegram \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u043B \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0443 webhook. \u041F\u043E\u0434\u043E\u0436\u0434\u0438\u0442\u0435 \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0441\u0435\u043A\u0443\u043D\u0434 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.",
      telegram_api_timeout: "Telegram \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B \u0432\u043E\u0432\u0440\u0435\u043C\u044F. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.",
      telegram_api_unavailable: "\u0421\u0435\u0440\u0432\u0435\u0440 RIM \u043D\u0435 \u0441\u043C\u043E\u0433 \u0441\u0432\u044F\u0437\u0430\u0442\u044C\u0441\u044F \u0441 Telegram. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E\u0441\u0442\u044C Telegram \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.",
      telegram_api_rate_limited: "Telegram \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u043B \u0437\u0430\u043F\u0440\u043E\u0441\u044B \u0431\u043E\u0442\u0430. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443 \u0447\u0443\u0442\u044C \u043F\u043E\u0437\u0436\u0435.",
      invalid_telegram_chat_or_rim_channel: "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 username Telegram-\u043A\u0430\u043D\u0430\u043B\u0430 \u0438 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u0439 \u043A\u0430\u043D\u0430\u043B RIM."
    };
    return messages[code] || code || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E Telegram Bridge.";
  }
  async #loadTelegramBridges(root, channel) {
    const output = root?.querySelector?.("#rimTelegramBridgeList");
    if (!output) return;
    output.textContent = "\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F\u2026";
    try {
      const result = await this.#invokeTelegramBridge({ action: "list" });
      if (!root.isConnected || String(this.getChannel?.()?.id) !== String(channel.id)) return;
      const bridges = (Array.isArray(result.bridges) ? result.bridges : []).filter((item) => String(item.rim_channel_id) === String(channel.id));
      if (!bridges.length) {
        output.innerHTML = '<p class="rim-cs-hint">Telegram-\u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0438 \u043F\u043E\u043A\u0430 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u044B.</p>';
        return;
      }
      output.innerHTML = bridges.map((item) => {
        const title = escapeHtml(item.telegram_title || item.telegram_username || String(item.telegram_chat_id));
        const source = escapeHtml(item.telegram_username ? "@" + item.telegram_username : String(item.telegram_chat_id));
        const status = item.is_active ? "\u0410\u043A\u0442\u0438\u0432\u0435\u043D" : "\u041F\u0440\u0438\u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D";
        const direction = item.sync_rim_to_telegram === false ? "Telegram \u2192 RIM" : "\u0434\u0432\u0443\u0441\u0442\u043E\u0440\u043E\u043D\u043D\u044F\u044F \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F";
        const toggleLabel = item.is_active ? "\u041F\u0440\u0438\u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C" : "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C";
        const outboundEnabled = item.sync_rim_to_telegram !== false;
        const directionLabel = outboundEnabled ? "\u041E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C RIM \u2192 Telegram" : "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C RIM \u2192 Telegram";
        return `<div class="rim-cs-telegram-bridge-row">
          <div class="rim-cs-telegram-bridge-copy"><b>${title}</b><small>${source} \xB7 ${status} \xB7 ${direction}</small></div>
          <div class="rim-channel-member-actions">
            <button class="action-btn" type="button" data-rim-cs-action="telegram-bridge-direction" data-bridge-id="${escapeHtml(item.id)}" data-next-enabled="${String(!outboundEnabled)}">${directionLabel}</button>
            <button class="action-btn" type="button" data-rim-cs-action="telegram-bridge-toggle" data-bridge-id="${escapeHtml(item.id)}" data-next-active="${String(!item.is_active)}">${toggleLabel}</button>
            <button class="action-btn danger-btn" type="button" data-rim-cs-action="telegram-bridge-delete" data-bridge-id="${escapeHtml(item.id)}">\u0423\u0434\u0430\u043B\u0438\u0442\u044C</button>
          </div>
        </div>`;
      }).join("");
    } catch (error) {
      if (root?.isConnected) output.innerHTML = `<p class="notice">${escapeHtml(error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F.")}</p>`;
      this.logger?.warn?.("channels.telegram_bridge.list.failed", { message: error?.message });
    }
  }
  async #createTelegramBridge(button) {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const input = root?.querySelector?.("#rimTelegramBridgeSource");
    const rawSource = String(input?.value || "").trim();
    const source = rawSource.replace(/^https?:\/\/(?:www\.)?t\.me\//i, "").replace(/^t\.me\//i, "").replace(/\/+$/, "");
    const normalizedSource = /^-?[0-9]+$/.test(source) ? source : source.startsWith("@") ? source : "@" + source;
    if (!channel?.id || !source) {
      this.#say("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 @username, \u0441\u0441\u044B\u043B\u043A\u0443 t.me/username \u0438\u043B\u0438 \u0447\u0438\u0441\u043B\u043E\u0432\u043E\u0439 ID Telegram-\u043A\u0430\u043D\u0430\u043B\u0430.");
      return;
    }
    if (!/^-?[0-9]+$/.test(normalizedSource) && !/^@[A-Za-z0-9_]{5,32}$/.test(normalizedSource)) {
      this.#say("\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u0441\u044B\u043B\u043A\u0443 \u0438\u043B\u0438 username Telegram-\u043A\u0430\u043D\u0430\u043B\u0430.");
      return;
    }
    if (button?.disabled) return;
    if (button) {
      button.disabled = true;
      button.textContent = "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0435\u043C\u2026";
    }
    try {
      await this.#invokeTelegramBridge({
        action: "create",
        telegram_chat_id: normalizedSource,
        rim_channel_id: channel.id,
        sync_edits: true,
        include_source_link: true,
        sync_rim_to_telegram: true
      });
      if (input) input.value = "";
      this.#say("Telegram-\u043A\u0430\u043D\u0430\u043B \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D. Webhook \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438.");
      await this.#loadTelegramBridges(root, channel);
    } catch (error) {
      this.#say(error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C Telegram-\u043A\u0430\u043D\u0430\u043B.");
      this.logger?.warn?.("channels.telegram_bridge.create.failed", { message: error?.message });
    } finally {
      if (button?.isConnected) {
        button.disabled = false;
        button.textContent = "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C Telegram-\u043A\u0430\u043D\u0430\u043B";
      }
    }
  }
  async #setTelegramBridgeActive(button) {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const bridgeId = button?.dataset?.bridgeId;
    if (!bridgeId || !channel?.id) return;
    button.disabled = true;
    try {
      await this.#invokeTelegramBridge({
        action: "set_active",
        bridge_id: bridgeId,
        is_active: button.dataset.nextActive === "true"
      });
      await this.#loadTelegramBridges(root, channel);
    } catch (error) {
      this.#say(error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F.");
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }
  async #setTelegramBridgeDirection(button) {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const bridgeId = button?.dataset?.bridgeId;
    if (!bridgeId || !channel?.id) return;
    button.disabled = true;
    try {
      await this.#invokeTelegramBridge({
        action: "set_direction",
        bridge_id: bridgeId,
        sync_rim_to_telegram: button.dataset.nextEnabled === "true"
      });
      await this.#loadTelegramBridges(root, channel);
      this.#say(button.dataset.nextEnabled === "true" ? "\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 RIM \u0431\u0443\u0434\u0443\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0442\u044C\u0441\u044F \u0432 Telegram." : "\u0418\u0441\u0445\u043E\u0434\u044F\u0449\u0430\u044F \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F RIM \u0432 Telegram \u043E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u0430.");
    } catch (error) {
      this.#say(error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u043D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u0438.");
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }
  async #deleteTelegramBridge(button) {
    const root = this.boundRoot;
    const channel = this.getChannel?.();
    const bridgeId = button?.dataset?.bridgeId;
    if (!bridgeId || !channel?.id) return;
    if (typeof this.window?.confirm === "function" && !this.window.confirm("\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0441\u0432\u044F\u0437\u044C Telegram \u0441 \u044D\u0442\u0438\u043C \u043A\u0430\u043D\u0430\u043B\u043E\u043C RIM?")) return;
    button.disabled = true;
    try {
      await this.#invokeTelegramBridge({ action: "delete", bridge_id: bridgeId });
      this.#say("\u0421\u0432\u044F\u0437\u044C Telegram \u0443\u0434\u0430\u043B\u0435\u043D\u0430.");
      await this.#loadTelegramBridges(root, channel);
    } catch (error) {
      this.#say(error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435.");
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }
  #onInput(event) {
    if (event.target?.id === "rimChannelMemberSearch") this.#filterMembers();
  }
  #filterMembers() {
    const root = this.boundRoot;
    if (!root) return;
    const query = String(root.querySelector?.("#rimChannelMemberSearch")?.value || "").trim().toLocaleLowerCase("ru-RU");
    const role = root.querySelector?.("#rimChannelMemberRoleFilter")?.value || "all";
    const rows = Array.from(root.querySelectorAll?.(".rim-cs-member-row") || []);
    let visible = 0;
    for (const row of rows) {
      const matchesText = !query || String(row.dataset?.search || "").includes(query);
      const matchesRole = role === "all" || row.dataset?.role === role;
      const show = matchesText && matchesRole;
      row.hidden = !show;
      if (show) visible += 1;
    }
    const result = root.querySelector?.("#rimChannelMemberResult");
    if (result) result.textContent = rows.length ? `\u041F\u043E\u043A\u0430\u0437\u0430\u043D\u043E: ${visible} \u0438\u0437 ${rows.length}` : "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442.";
    const empty = root.querySelector?.("[data-rim-cs-no-members]");
    if (empty) empty.hidden = visible !== 0 || rows.length === 0;
  }
  #onChange(event) {
    const input = event.target;
    if (!input) return;
    if (input.id === "rimChannelMemberRoleFilter") {
      this.#filterMembers();
      return;
    }
    if (input.id !== "rimChannelAvatarFile" || !this.boundRoot?.contains?.(input)) return;
    const file = input.files?.[0];
    if (!file || input.disabled) return;
    const changeAvatar = this.window?.rimChangeChannelAvatar;
    if (typeof changeAvatar !== "function") {
      this.#say("\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0430\u0432\u0430\u0442\u0430\u0440\u0430 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430.");
      input.value = "";
      return;
    }
    input.disabled = true;
    Promise.resolve().then(() => changeAvatar.call(this.window, file)).catch((error) => {
      this.logger?.warn?.("channels.settings.avatar.upload.failed", { message: error?.message || String(error) });
      this.#say(error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0430\u0432\u0430\u0442\u0430\u0440 \u043A\u0430\u043D\u0430\u043B\u0430.");
    }).finally(() => {
      input.value = "";
      input.disabled = false;
    });
  }
  async #resolveChannel() {
    let channel = this.getChannel?.();
    if (channel?.id) return channel;
    const id = this.window?.__rimCurrentChannelId || this.document?.getElementById?.("rimChannelFull")?.dataset?.channelId || null;
    if (!id || !this.repository?.client) return null;
    try {
      const { data, error } = await this.repository.client.from("channels").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      if (data) return data;
    } catch (error) {
      this.logger?.warn?.("channels.settings.resolve.failed", { message: error?.message });
    }
    return null;
  }
  async open() {
    const sequence = ++this.requestSequence;
    const user = this.getUser?.();
    const channel = await this.#resolveChannel();
    if (sequence !== this.requestSequence) return null;
    if (!user?.id) {
      this.#say("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C.");
      return null;
    }
    if (!channel?.id) {
      this.#say("\u041A\u0430\u043D\u0430\u043B \u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D. \u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u043A\u0430\u043D\u0430\u043B \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u2699 \u0441\u043D\u043E\u0432\u0430.");
      return null;
    }
    try {
      const manageResult = await this.repository.canManage(channel, user.id);
      if (sequence !== this.requestSequence) return null;
      if (!manageResult.ok) throw manageResult.error;
      const isImperator = this.window?.isImperator?.() === true;
      if (!manageResult.value && !isImperator) {
        this.#say("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430\u043C \u043A\u0430\u043D\u0430\u043B\u0430");
        return null;
      }
      this.window.currentChannel = channel;
      try {
        this.window.__rimCurrentChannelId = channel.id;
      } catch {
      }
      const canManageRoles = String(channel.owner_id) === String(user.id) || isImperator;
      const canManageTelegramBridge = String(channel.owner_id) === String(user.id);
      const html = renderChannelSettingsShell(channel, { canManageRoles, canManageTelegramBridge });
      this.showModal(html);
      const safeId = String(channel.id).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const root = this.document?.querySelector?.(`.rim-channel-settings[data-channel-settings="${safeId}"]`) || this.document?.querySelector?.(".rim-channel-settings");
      if (root) {
        this.#bindRoot(root);
        if (canManageTelegramBridge) void this.#loadTelegramBridges(root, channel);
      }
      const ancillary = await this.repository.getAncillary(channel.id, { includeInvites: canManageRoles });
      if (sequence !== this.requestSequence) return null;
      if (!ancillary.ok) throw ancillary.error;
      const current = this.getChannel?.();
      if (!root || String(current?.id) !== String(channel.id)) return ancillary.value;
      const groupSelect = root.querySelector?.("#rimChGroup");
      if (groupSelect) {
        groupSelect.innerHTML = renderGroupOptions(
          ancillary.value.groups,
          channel.discussion_conversation_id,
          ancillary.value.groupsError
        );
        groupSelect.disabled = false;
      }
      const memberOut = root.querySelector?.("#rimChannelSettingsMembers");
      if (memberOut) memberOut.innerHTML = renderChannelMembers(ancillary.value.members, channel);
      const inviteOut = root.querySelector?.("#rimChannelSettingsInvites");
      if (inviteOut && canManageRoles) inviteOut.innerHTML = renderChannelInvites(ancillary.value.invites, channel.id, ancillary.value.invitesError);
      const modOut = root.querySelector?.("#rimChannelSettingsModeration");
      if (modOut) {
        modOut.innerHTML = renderChannelModeration(
          ancillary.value.moderation,
          channel.id,
          ancillary.value.moderationError
        );
      }
      return { channel, ...ancillary.value };
    } catch (error) {
      if (sequence !== this.requestSequence) return null;
      this.logger?.warn?.("channels.settings.open.failed", { message: error?.message });
      this.#say(error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043A\u0430\u043D\u0430\u043B\u0430.");
      return null;
    }
  }
  invalidate() {
    this.requestSequence += 1;
  }
  dispose() {
    this.invalidate();
    this.boundRoot?.removeEventListener?.("click", this.clickHandler);
    this.boundRoot?.removeEventListener?.("change", this.changeHandler);
    this.boundRoot?.removeEventListener?.("input", this.inputHandler);
    this.boundRoot = null;
  }
}
export {
  ChannelSettingsController,
  renderChannelInvites2 as renderChannelInvites,
  renderChannelMembers2 as renderChannelMembers,
  renderChannelModeration2 as renderChannelModeration,
  renderChannelSettingsShell2 as renderChannelSettingsShell,
  renderGroupOptions2 as renderGroupOptions
};
