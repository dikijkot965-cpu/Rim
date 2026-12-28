const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
})[ch]);
const SCOPE_LABELS = {
  "identity:read": "\u041F\u0440\u043E\u0444\u0438\u043B\u044C: \u0447\u0442\u0435\u043D\u0438\u0435",
  "conversations:metadata:read": "\u0421\u043F\u0438\u0441\u043E\u043A \u043E\u0431\u044B\u0447\u043D\u044B\u0445 \u0447\u0430\u0442\u043E\u0432 (\u0431\u0435\u0437 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0445/E2E)",
  "messages:read": "\u0422\u0435\u043A\u0441\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043E\u0431\u044B\u0447\u043D\u044B\u0445 \u0447\u0430\u0442\u043E\u0432 (\u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u0435 \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435)",
  "finance:read": "\u0412\u0438\u0440\u0442\u0443\u0430\u043B\u044C\u043D\u044B\u0435 \u0431\u0430\u043B\u0430\u043D\u0441\u044B: \u0447\u0442\u0435\u043D\u0438\u0435",
  "exchange:read": "\u0411\u0438\u0440\u0436\u0430: \u0440\u044B\u043D\u043A\u0438, \u0441\u0442\u0430\u043A\u0430\u043D \u0438 \u043C\u043E\u0438 \u0437\u0430\u044F\u0432\u043A\u0438"
};
class MCPConnectionController {
  constructor({
    service,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    notify = () => {
    }
  }) {
    this.service = service;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
    this.modal = null;
    this.click = this.#onClick.bind(this);
    this.submit = this.#onSubmit.bind(this);
    this.busy = false;
    this.modalGeneration = 0;
  }
  open() {
    this.dispose();
    const generation = ++this.modalGeneration;
    const html = `
      <section class="rim-mcp-settings">
        <header><span class="eyebrow">RIM DEVELOPER PLATFORM</span><h2 class="modal-title">MCP-\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F</h2>
          <p>\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0439\u0442\u0435 \u0432\u043D\u0435\u0448\u043D\u0438\u0435 AI-\u043A\u043B\u0438\u0435\u043D\u0442\u044B \u043A RIM \u0447\u0435\u0440\u0435\u0437 Model Context Protocol. \u0422\u043E\u043A\u0435\u043D\u044B \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u044B \u043F\u0440\u0430\u0432\u0430\u043C\u0438 \u0438 \u0441\u0440\u043E\u043A\u043E\u043C \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F.</p></header>
        <div class="rim-mcp-warning"><b>\u0422\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u0435\u043D\u0438\u0435 \u0432 \u0432\u0435\u0440\u0441\u0438\u0438 1.</b> \u0422\u0435\u043A\u0441\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u0440\u0438 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u043C \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0438; \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0435 \u0447\u0430\u0442\u044B \u0438 E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0432\u0441\u0435\u0433\u0434\u0430 \u0438\u0441\u043A\u043B\u044E\u0447\u0435\u043D\u044B. \u041F\u0435\u0440\u0435\u0432\u043E\u0434\u044B, \u0432\u044B\u043F\u0443\u0441\u043A \u0432\u0430\u043B\u044E\u0442\u044B \u0438 \u0442\u043E\u0440\u0433\u043E\u0432\u044B\u0435 \u0437\u0430\u044F\u0432\u043A\u0438 \u0447\u0435\u0440\u0435\u0437 MCP \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u044B.</div>
        <form class="rim-mcp-create" data-mcp-create>
          <label>\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F<input name="name" required minlength="3" maxlength="64" placeholder="\u041D\u0430\u043F\u0440\u0438\u043C\u0435\u0440, \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 AI-\u0430\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442"></label>
          <label>\u0421\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F<select name="expires_in_days"><option value="30">30 \u0434\u043D\u0435\u0439</option><option value="90" selected>90 \u0434\u043D\u0435\u0439</option><option value="180">180 \u0434\u043D\u0435\u0439</option><option value="365">365 \u0434\u043D\u0435\u0439</option></select></label>
          <fieldset><legend>\u0420\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u044F</legend>
            ${Object.entries(SCOPE_LABELS).map(([scope, label]) => `<label class="rim-mcp-scope"><input type="checkbox" name="scopes" value="${esc(scope)}"><span>${esc(label)}</span></label>`).join("")}
          </fieldset>
          <button class="primary-btn" type="submit">\uFF0B \u0421\u043E\u0437\u0434\u0430\u0442\u044C MCP-\u0442\u043E\u043A\u0435\u043D</button>
        </form>
        <div class="rim-mcp-token-result" data-mcp-token hidden></div>
        <div class="rim-mcp-connections" data-mcp-connections><div class="rim-mcp-empty">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0439\u2026</div></div>
        <button class="action-btn" type="button" data-mcp-action="close">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>
      </section>`;
    this.window?.showModal?.(html);
    queueMicrotask(() => {
      if (generation !== this.modalGeneration) return;
      this.modal = this.document?.querySelector?.("#modalRoot .modal") || null;
      if (!this.modal) return;
      this.modal.removeEventListener("click", this.click);
      this.modal.addEventListener("click", this.click);
      this.modal.removeEventListener("submit", this.submit);
      this.modal.addEventListener("submit", this.submit);
      void this.refresh();
    });
  }
  async refresh() {
    const modal = this.modal;
    const generation = this.modalGeneration;
    const host = modal?.querySelector?.("[data-mcp-connections]");
    if (!host) return;
    host.innerHTML = '<div class="rim-mcp-empty">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0439\u2026</div>';
    try {
      const connections = await this.service.list();
      if (this.modal !== modal || generation !== this.modalGeneration) return;
      host.innerHTML = connections.length ? connections.map((item) => {
        const revoked = !!item.revoked_at || Date.parse(item.expires_at) <= Date.now();
        const scopes = (item.scopes || []).map((scope) => SCOPE_LABELS[scope] || scope).map(esc).join(" \xB7 ");
        return `<article class="rim-mcp-card">
          <div><b>${esc(item.name)}</b><span>${revoked ? "\u041E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u043E / \u0438\u0441\u0442\u0435\u043A\u043B\u043E" : "\u0410\u043A\u0442\u0438\u0432\u043D\u043E"}</span>
            <small>${scopes}</small><small>\u0418\u0441\u0442\u0435\u043A\u0430\u0435\u0442: ${esc(new Date(item.expires_at).toLocaleDateString("ru-RU"))} \xB7 \u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435: ${item.last_used_at ? esc(new Date(item.last_used_at).toLocaleString("ru-RU")) : "\u0435\u0449\u0451 \u043D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043B\u043E\u0441\u044C"}</small></div>
          <div class="rim-mcp-card-actions">
            <button type="button" data-mcp-action="rotate" data-connection-id="${esc(item.id)}" ${revoked ? "disabled" : ""}>\u0420\u043E\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C</button>
            <button type="button" data-mcp-action="revoke" data-connection-id="${esc(item.id)}" ${revoked ? "disabled" : ""}>\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C</button>
          </div>
        </article>`;
      }).join("") : '<div class="rim-mcp-empty">\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0439 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442. \u0421\u043E\u0437\u0434\u0430\u0439\u0442\u0435 \u043F\u0435\u0440\u0432\u043E\u0435 \u0432\u044B\u0448\u0435.</div>';
    } catch (error) {
      if (this.modal !== modal || generation !== this.modalGeneration) return;
      host.innerHTML = '<div class="rim-mcp-empty">\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F: ' + esc(error?.message || "") + "</div>";
    }
  }
  #showToken(token, title, modal = this.modal, generation = this.modalGeneration) {
    if (!modal || this.modal !== modal || generation !== this.modalGeneration) return false;
    const host = modal.querySelector?.("[data-mcp-token]");
    if (!host) return false;
    host.hidden = false;
    host.innerHTML = `<b>${esc(title)}</b><p>\u0422\u043E\u043A\u0435\u043D \u0432\u0438\u0434\u0435\u043D \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0435\u0439\u0447\u0430\u0441. \u0421\u043A\u043E\u043F\u0438\u0440\u0443\u0439\u0442\u0435 \u0435\u0433\u043E \u0432 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0443 MCP-\u043A\u043B\u0438\u0435\u043D\u0442\u0430; \u043F\u043E\u0441\u043B\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0438\u044F \u043E\u043A\u043D\u0430 RIM \u043D\u0435 \u0441\u043C\u043E\u0436\u0435\u0442 \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0435\u0433\u043E \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E.</p><code data-mcp-token-value>${esc(token)}</code><button type="button" data-mcp-action="copy">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0442\u043E\u043A\u0435\u043D</button>`;
    return true;
  }
  async #onSubmit(event) {
    const target = event.target;
    const form = target?.closest?.("[data-mcp-create]");
    if (!form || this.busy) return;
    const modal = this.modal;
    const generation = this.modalGeneration;
    event.preventDefault();
    this.busy = true;
    const button = form.querySelector('button[type="submit"]');
    if (button) {
      button.disabled = true;
      button.textContent = "\u0421\u043E\u0437\u0434\u0430\u0451\u043C\u2026";
    }
    try {
      const data = new FormData(form);
      const result = await this.service.create({
        name: data.get("name"),
        scopes: data.getAll("scopes"),
        expiresInDays: Number(data.get("expires_in_days"))
      });
      if (this.modal !== modal || generation !== this.modalGeneration) {
        try {
          if (!result?.connection?.id) throw new Error("Created MCP connection ID is missing.");
          await this.service.revoke(result.connection.id);
        } catch {
          this.notify("MCP-\u0442\u043E\u043A\u0435\u043D \u0441\u043E\u0437\u0434\u0430\u043D \u043F\u043E\u0441\u043B\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0438\u044F \u043E\u043A\u043D\u0430, \u043D\u0435 \u0431\u044B\u043B \u043F\u043E\u043A\u0430\u0437\u0430\u043D \u0438 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438 \u043E\u0442\u043E\u0437\u0432\u0430\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 MCP.");
        }
        return;
      }
      this.#showToken(result.token, "MCP-\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u0441\u043E\u0437\u0434\u0430\u043D\u043E", modal, generation);
      form.reset();
      await this.refresh();
      if (this.modal === modal && generation === this.modalGeneration) {
        this.notify("MCP-\u0442\u043E\u043A\u0435\u043D \u0441\u043E\u0437\u0434\u0430\u043D. \u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u0435 \u0435\u0433\u043E \u0441\u0435\u0439\u0447\u0430\u0441.");
      }
    } catch (error) {
      if (this.modal === modal && generation === this.modalGeneration) {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C MCP-\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435: " + (error?.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
      }
    } finally {
      this.busy = false;
      if (this.modal === modal && generation === this.modalGeneration && button) {
        button.disabled = false;
        button.textContent = "\uFF0B \u0421\u043E\u0437\u0434\u0430\u0442\u044C MCP-\u0442\u043E\u043A\u0435\u043D";
      }
    }
  }
  async #onClick(event) {
    const target = event.target;
    const button = target?.closest?.("[data-mcp-action]");
    if (!button) return;
    const modal = this.modal;
    const generation = this.modalGeneration;
    const isCurrent = () => this.modal === modal && this.modalGeneration === generation;
    const action = button.dataset.mcpAction;
    if (action === "close") {
      this.window?.closeModal?.();
      this.dispose();
      return;
    }
    if (action === "copy") {
      const token = modal?.querySelector?.("[data-mcp-token-value]")?.textContent || "";
      try {
        await this.window?.navigator?.clipboard?.writeText(token);
        if (isCurrent()) this.notify("\u0422\u043E\u043A\u0435\u043D \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D.");
      } catch {
        if (isCurrent()) this.notify("\u0410\u0432\u0442\u043E\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E. \u0412\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0442\u043E\u043A\u0435\u043D \u0438 \u0441\u043A\u043E\u043F\u0438\u0440\u0443\u0439\u0442\u0435 \u0432\u0440\u0443\u0447\u043D\u0443\u044E.");
      }
      return;
    }
    const id = button.dataset.connectionId;
    if (action === "revoke") {
      if (!this.window?.confirm?.("\u041D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u043E \u043E\u0442\u043E\u0437\u0432\u0430\u0442\u044C MCP-\u0442\u043E\u043A\u0435\u043D? \u0412\u0441\u0435 \u043A\u043B\u0438\u0435\u043D\u0442\u044B \u0441 \u043D\u0438\u043C \u043F\u043E\u0442\u0435\u0440\u044F\u044E\u0442 \u0434\u043E\u0441\u0442\u0443\u043F.")) return;
      button.disabled = true;
      try {
        await this.service.revoke(id);
        if (!isCurrent()) return;
        await this.refresh();
        if (isCurrent()) this.notify("MCP-\u0442\u043E\u043A\u0435\u043D \u043E\u0442\u043E\u0437\u0432\u0430\u043D.");
      } catch (error) {
        if (isCurrent()) {
          button.disabled = false;
          this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043E\u0437\u0432\u0430\u0442\u044C \u0442\u043E\u043A\u0435\u043D: " + (error?.message || ""));
        }
      }
      return;
    }
    if (action === "rotate") {
      if (!this.window?.confirm?.("\u0420\u043E\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0442\u043E\u043A\u0435\u043D? \u0421\u0442\u0430\u0440\u044B\u0439 \u0442\u043E\u043A\u0435\u043D \u043F\u0435\u0440\u0435\u0441\u0442\u0430\u043D\u0435\u0442 \u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C \u043D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u043E.")) return;
      button.disabled = true;
      try {
        const result = await this.service.rotate(id);
        if (!isCurrent()) {
          try {
            await this.service.revoke(id);
          } catch {
            this.notify("\u0420\u043E\u0442\u0430\u0446\u0438\u044F \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u043B\u0430\u0441\u044C \u043F\u043E\u0441\u043B\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0438\u044F \u043E\u043A\u043D\u0430, \u043D\u043E \u043D\u043E\u0432\u044B\u0439 \u0442\u043E\u043A\u0435\u043D \u043D\u0435 \u0431\u044B\u043B \u043F\u043E\u043A\u0430\u0437\u0430\u043D \u0438 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438 \u043E\u0442\u043E\u0437\u0432\u0430\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 MCP.");
          }
          return;
        }
        this.#showToken(result.token, "\u0422\u043E\u043A\u0435\u043D \u0440\u043E\u0442\u0438\u0440\u043E\u0432\u0430\u043D", modal, generation);
        await this.refresh();
        if (isCurrent()) this.notify("\u0421\u0442\u0430\u0440\u044B\u0439 MCP-\u0442\u043E\u043A\u0435\u043D \u043E\u0442\u043E\u0437\u0432\u0430\u043D, \u043D\u043E\u0432\u044B\u0439 \u0441\u043E\u0437\u0434\u0430\u043D.");
      } catch (error) {
        if (isCurrent()) {
          button.disabled = false;
          this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0440\u043E\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0442\u043E\u043A\u0435\u043D: " + (error?.message || ""));
        }
      }
    }
  }
  dispose() {
    const modal = this.modal;
    this.modalGeneration += 1;
    modal?.removeEventListener?.("click", this.click);
    modal?.removeEventListener?.("submit", this.submit);
    const tokenHost = modal?.querySelector?.("[data-mcp-token]");
    if (tokenHost) {
      tokenHost.textContent = "";
      tokenHost.hidden = true;
    }
    this.modal = null;
  }
}
export {
  MCPConnectionController
};
