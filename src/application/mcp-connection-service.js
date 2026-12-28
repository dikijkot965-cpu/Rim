const ALLOWED_SCOPES = /* @__PURE__ */ new Set([
  "identity:read",
  "conversations:metadata:read",
  "messages:read",
  "finance:read",
  "exchange:read"
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
class MCPConnectionService {
  constructor({ client, getUser = () => null } = {}) {
    this.client = client;
    this.getUser = getUser;
  }
  #requireUser() {
    const userId = this.getUser?.()?.id;
    if (!userId) throw new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 RIM.");
    if (!this.client?.functions?.invoke) throw new Error("MCP API \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    return String(userId);
  }
  async #invoke(body) {
    const expectedUserId = this.#requireUser();
    const response = await this.client.functions.invoke("rim-mcp-manage", { body });
    if (String(this.getUser?.()?.id || "") !== expectedUserId) {
      throw new Error("\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 MCP. \u0420\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u043D\u0435 \u0431\u0443\u0434\u0435\u0442 \u043F\u043E\u043A\u0430\u0437\u0430\u043D; \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435.");
    }
    if (response.error) throw response.error;
    if (response.data?.error) throw new Error(response.data.error);
    return response.data || {};
  }
  async list() {
    const result = await this.#invoke({ action: "list" });
    return Array.isArray(result.connections) ? result.connections : [];
  }
  async create({ name, scopes, expiresInDays = 90 } = {}) {
    const safeName = String(name || "").trim();
    const selectedScopes = Array.isArray(scopes) ? [...new Set(scopes.map(String))] : [];
    const days = Number(expiresInDays);
    if (safeName.length < 3 || safeName.length > 64) throw new TypeError("\u0418\u043C\u044F \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F \u0434\u043E\u043B\u0436\u043D\u043E \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043E\u0442 3 \u0434\u043E 64 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.");
    if (!selectedScopes.length || selectedScopes.length > 5 || selectedScopes.some((scope) => !ALLOWED_SCOPES.has(scope))) {
      throw new TypeError("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0445\u043E\u0442\u044F \u0431\u044B \u043E\u0434\u043D\u043E \u0440\u0430\u0437\u0440\u0435\u0448\u0451\u043D\u043D\u043E\u0435 \u043F\u0440\u0430\u0432\u043E MCP.");
    }
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new RangeError("\u0421\u0440\u043E\u043A \u0442\u043E\u043A\u0435\u043D\u0430 \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u043E\u0442 1 \u0434\u043E 365 \u0434\u043D\u0435\u0439.");
    return this.#invoke({ action: "create", name: safeName, scopes: selectedScopes, expires_in_days: days });
  }
  async revoke(connectionId) {
    const id = String(connectionId || "");
    if (!UUID.test(id)) throw new TypeError("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 MCP-\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F.");
    return this.#invoke({ action: "revoke", connection_id: id });
  }
  async rotate(connectionId) {
    const id = String(connectionId || "");
    if (!UUID.test(id)) throw new TypeError("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 MCP-\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F.");
    return this.#invoke({ action: "rotate", connection_id: id });
  }
}
export {
  MCPConnectionService
};
