import { Err, Ok } from "../core/result.js";
const REPORT_REASONS = /* @__PURE__ */ new Set(["spam", "harassment", "scam", "inappropriate", "other"]);
const REPORT_TYPES = /* @__PURE__ */ new Set(["message", "channel", "comment", "group"]);
function errorValue(error) {
  return error instanceof Error ? error : new Error(String(error || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430."));
}
function escapeAttribute(value) {
  const entities = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };
  return String(value ?? "").replace(/[&<>"']/g, (character) => entities[character] || character);
}
class ReportService {
  constructor({
    client,
    getUser,
    notify = () => {
    },
    closeModal = null,
    documentRef = globalThis.document,
    showModal = null,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.window = windowRef;
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.logger = logger;
    this.boundModalRoot = null;
    this.handleModalAction = (event) => {
      const target = event.target;
      const button = target?.closest("[data-rim-report-action]");
      if (!button) return;
      if (button.dataset?.rimReportAction === "close") this.#closeModal();
      else if (button.dataset?.rimReportAction === "submit") {
        void this.submitFromDom().then((result) => {
          if (!result.ok) this.#safeNotify(result.error.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0436\u0430\u043B\u043E\u0431\u0443.");
        }).catch((error) => {
          this.#logFailure("submit", error);
          this.#safeNotify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0436\u0430\u043B\u043E\u0431\u0443.");
        });
      }
    };
  }
  #detachModal() {
    this.boundModalRoot?.removeEventListener?.("click", this.handleModalAction);
    this.boundModalRoot = null;
  }
  #closeModal() {
    this.#detachModal();
    try {
      this.closeModal?.();
    } catch (error) {
      this.#logFailure("close_modal", error);
    }
  }
  #safeNotify(message) {
    try {
      this.notify(message);
    } catch (error) {
      this.#logFailure("notify", error);
    }
  }
  #logFailure(action, error) {
    try {
      this.logger?.warn?.("reports.action.failed", {
        action,
        message: error instanceof Error ? error.message : String(error)
      });
    } catch {
    }
  }
  #show(html) {
    this.#detachModal();
    this.showModal(html);
    const root = this.document?.getElementById?.("modalRoot");
    if (!root?.addEventListener) return;
    root.addEventListener("click", this.handleModalAction);
    this.boundModalRoot = root;
  }
  openForm(prefill = {}) {
    const username = String(prefill.username ?? "").trim().replace(/^@+/, "").slice(0, 32);
    this.#show(`<h2 class="modal-title">\u2691 \u0416\u0430\u043B\u043E\u0431\u0430</h2>
      <label class="field-label">\u041D\u0430 \u043A\u043E\u0433\u043E \u0436\u0430\u043B\u043E\u0431\u0430 (username)</label>
      <input class="field" id="reportUsername" maxlength="32" value="${escapeAttribute(username)}" placeholder="username">
      <label class="field-label">\u041F\u0440\u0438\u0447\u0438\u043D\u0430</label>
      <select class="field" id="reportReason">
        <option value="spam">\u0421\u043F\u0430\u043C</option>
        <option value="harassment">\u041E\u0441\u043A\u043E\u0440\u0431\u043B\u0435\u043D\u0438\u044F \u0438\u043B\u0438 \u0442\u0440\u0430\u0432\u043B\u044F</option>
        <option value="scam">\u041C\u043E\u0448\u0435\u043D\u043D\u0438\u0447\u0435\u0441\u0442\u0432\u043E</option>
        <option value="inappropriate">\u041D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u043A\u043E\u043D\u0442\u0435\u043D\u0442</option>
        <option value="other">\u0414\u0440\u0443\u0433\u043E\u0435</option>
      </select>
      <label class="field-label">\u041F\u043E\u0434\u0440\u043E\u0431\u043D\u043E\u0441\u0442\u0438</label>
      <textarea class="field" id="reportDetails" rows="4" maxlength="2000" placeholder="\u041E\u043F\u0438\u0448\u0438 \u043F\u0440\u043E\u0431\u043B\u0435\u043C\u0443"></textarea>
      <div class="modal-actions">
        <button class="action-btn" type="button" data-rim-report-action="close">\u041E\u0442\u043C\u0435\u043D\u0430</button>
        <button class="primary-btn" type="button" data-rim-report-action="submit">\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C</button>
      </div>`);
  }
  async #persistReport(payload) {
    try {
      if (!this.client?.from) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0436\u0430\u043B\u043E\u0431 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const { error } = await this.client.from("user_reports").insert(payload);
      if (error) return Err(errorValue(error));
      this.#closeModal();
      this.#safeNotify("\u0416\u0430\u043B\u043E\u0431\u0430 \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u0430 \u043C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440\u0430\u043C.");
      return Ok(true);
    } catch (error) {
      this.#logFailure("persist", error);
      return Err(errorValue(error));
    }
  }
  async submitFromDom() {
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
      const documentRef = this.document;
      if (!documentRef?.getElementById) return Err(new Error("\u0424\u043E\u0440\u043C\u0430 \u0436\u0430\u043B\u043E\u0431\u044B \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430."));
      const username = String(documentRef.getElementById("reportUsername")?.value || "").trim().replace(/^@+/, "").toLowerCase();
      const reason = String(documentRef.getElementById("reportReason")?.value || "other").trim();
      const details = String(documentRef.getElementById("reportDetails")?.value || "").trim();
      if (!details) return Err(new Error("\u0414\u043E\u0431\u0430\u0432\u044C \u043F\u043E\u0434\u0440\u043E\u0431\u043D\u043E\u0441\u0442\u0438 \u0436\u0430\u043B\u043E\u0431\u044B."));
      if (details.length > 2e3) return Err(new Error("\u041F\u043E\u0434\u0440\u043E\u0431\u043D\u043E\u0441\u0442\u0438 \u0436\u0430\u043B\u043E\u0431\u044B \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u044B \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 2000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
      if (!username) return Err(new Error("\u0423\u043A\u0430\u0436\u0438 username \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F, \u043D\u0430 \u043A\u043E\u0442\u043E\u0440\u043E\u0433\u043E \u043F\u043E\u0434\u0430\u0451\u0448\u044C \u0436\u0430\u043B\u043E\u0431\u0443."));
      if (!REPORT_REASONS.has(reason)) return Err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438 \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u0443\u044E \u043F\u0440\u0438\u0447\u0438\u043D\u0443 \u0436\u0430\u043B\u043E\u0431\u044B."));
      if (!this.client?.from) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0436\u0430\u043B\u043E\u0431 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const { data: target, error: targetError } = await this.client.from("profiles").select("id").eq("username", username).maybeSingle();
      if (targetError) return Err(errorValue(targetError));
      const targetRecord = target && typeof target === "object" ? target : null;
      if (!targetRecord?.id) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      if (String(targetRecord.id) === String(user.id)) return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0436\u0430\u043B\u043E\u0431\u0443 \u043D\u0430 \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u0430\u043A\u043A\u0430\u0443\u043D\u0442."));
      return await this.#persistReport({
        reporter_id: user.id,
        reported_user_id: targetRecord.id,
        reason,
        details
      });
    } catch (error) {
      this.#logFailure("submit_from_dom", error);
      return Err(errorValue(error));
    }
  }
  async submitStructured(input = {}) {
    const {
      type = "message",
      messageId = null,
      conversationId = null,
      channelId = null,
      commentId = null,
      reason = "other",
      details
    } = input;
    try {
      const user = this.getUser?.();
      if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
      const text = String(details ?? "").trim();
      const why = String(reason ?? "other").trim();
      if (!text) return Err(new Error("\u0414\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u043F\u043E\u0434\u0440\u043E\u0431\u043D\u043E\u0441\u0442\u0438 \u0436\u0430\u043B\u043E\u0431\u044B."));
      if (text.length > 2e3) return Err(new Error("\u041F\u043E\u0434\u0440\u043E\u0431\u043D\u043E\u0441\u0442\u0438 \u0436\u0430\u043B\u043E\u0431\u044B \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u044B \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 2000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
      if (!REPORT_TYPES.has(type)) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0442\u0438\u043F \u043E\u0431\u044A\u0435\u043A\u0442\u0430 \u0436\u0430\u043B\u043E\u0431\u044B."));
      if (!REPORT_REASONS.has(why)) return Err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438 \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u0443\u044E \u043F\u0440\u0438\u0447\u0438\u043D\u0443 \u0436\u0430\u043B\u043E\u0431\u044B."));
      const targetId = type === "channel" ? channelId : type === "comment" ? commentId : type === "group" ? conversationId : messageId;
      if (targetId === null || targetId === void 0 || !String(targetId).trim()) {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u043E\u0431\u044A\u0435\u043A\u0442 \u0436\u0430\u043B\u043E\u0431\u044B."));
      }
      return await this.#persistReport({
        reporter_id: user.id,
        reason: why,
        details: text,
        report_type: type,
        message_id: type === "message" ? targetId : null,
        reported_conversation_id: conversationId || null,
        reported_channel_id: channelId || null,
        reported_comment_id: commentId || null
      });
    } catch (error) {
      this.#logFailure("submit_structured", error);
      return Err(errorValue(error));
    }
  }
  dispose() {
    this.#detachModal();
  }
}
export {
  ReportService
};
