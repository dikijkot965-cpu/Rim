import { Err, Ok } from "../../core/result.js";
import { normalizeE2EScope, evaluateE2EReadiness } from "../../security/e2e/scope-policy.js";
class E2EScopeRepository {
  constructor(client, { protocolReady = false, isPeerExchangeVerified = null, isScopeVerified = null, isTransportReady = null } = {}) {
    this.client = client;
    this.protocolReady = protocolReady;
    this.isPeerExchangeVerified = typeof isPeerExchangeVerified === "function" ? isPeerExchangeVerified : typeof isScopeVerified === "function" ? isScopeVerified : null;
    this.isTransportReady = isTransportReady;
  }
  async getScope(scopeInput, userId) {
    let scope;
    try {
      scope = normalizeE2EScope(scopeInput);
    } catch (error) {
      return Err(error);
    }
    if (!userId) return Err(new Error("\u0414\u043B\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 E2E \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u044F."));
    const table = scope.type === "private_channel" ? "channels" : ["direct", "group"].includes(scope.type) ? "conversations" : null;
    if (!table) return Err(new Error(scope.reason || "\u0422\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u0443\u044E \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443 E2E."));
    const fields = scope.type === "private_channel" ? "id,is_public,e2e_mode,e2e_epoch" : "id,type,is_private,is_secret,e2e_mode,e2e_epoch";
    const result = await this.client.from(table).select(fields).eq("id", scope.id).maybeSingle();
    if (result.error) {
      const code = String(result.error.code || "");
      const message = String(result.error.message || "");
      if ((code === "42703" || code === "PGRST204") && /e2e_mode/i.test(message)) {
        if (scope.type === "direct") {
          const legacyDirect = await this.client.from("conversations").select("id,is_secret").eq("id", scope.id).maybeSingle();
          if (legacyDirect.error) return Err(legacyDirect.error);
          if (!legacyDirect.data) return Err(new Error("\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u0438\u043B\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430."));
          if (legacyDirect.data.is_secret !== false) {
            return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C, \u0447\u0442\u043E \u043B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u043E\u0431\u044B\u0447\u043D\u044B\u0439: E2E-\u0441\u0445\u0435\u043C\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430, \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
          }
        }
        return Ok({ scope, enabled: false, schemaUnavailable: true, readiness: { ready: false, reason: "E2E-\u0441\u0445\u0435\u043C\u0430 \u0435\u0449\u0451 \u043D\u0435 \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430." } });
      }
      return Err(result.error);
    }
    if (!result.data) return Err(new Error("\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u0438\u043B\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430."));
    if (scope.type !== "private_channel" && result.data.type !== scope.type) {
      return Err(new Error("\u0422\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u0435\u0442 \u0441 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u043E\u0439 \u0437\u0430\u043F\u0438\u0441\u044C\u044E. \u041F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 E2E \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430."));
    }
    scope = normalizeE2EScope({ ...scopeInput, ...result.data, type: scope.type, id: scope.id });
    const mode = result.data.e2e_mode;
    if (!scope.eligible) {
      if (mode === "off") {
        return Ok({ scope: { ...scope, ...result.data }, enabled: false, readiness: { ready: false, reason: scope.reason } });
      }
      return Err(new Error("\u0420\u0435\u0436\u0438\u043C E2E \u043A\u043E\u043D\u0444\u043B\u0438\u043A\u0442\u0443\u0435\u0442 \u0441 \u0442\u0438\u043F\u043E\u043C \u0438\u043B\u0438 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C\u044E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
    }
    if (scope.type === "direct" && result.data.is_secret !== true) {
      if (result.data.is_secret !== false) {
        return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043B\u0438\u0447\u043D\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
      }
      if (mode === "off") {
        return Ok({ scope: { ...scope, ...result.data }, enabled: false, readiness: { ready: false, reason: "E2E \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u0434\u043B\u044F \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u0433\u043E \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u043E\u0433\u043E \u043B\u0438\u0447\u043D\u043E\u0433\u043E \u0447\u0430\u0442\u0430." } });
      }
      return Err(new Error("\u041E\u0431\u044B\u0447\u043D\u044B\u0439 \u043B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u0438\u043C\u0435\u0435\u0442 \u043D\u0435\u0441\u043E\u0432\u043C\u0435\u0441\u0442\u0438\u043C\u043E\u0435 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 E2E. \u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D."));
    }
    if (scope.type === "direct" && result.data.is_secret === true && mode !== "required") {
      return Err(new Error("\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u043B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u0434\u043E\u043B\u0436\u0435\u043D \u043E\u0441\u0442\u0430\u0432\u0430\u0442\u044C\u0441\u044F \u0432 \u0440\u0435\u0436\u0438\u043C\u0435 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0433\u043E E2E. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430 \u0434\u043B\u044F \u043F\u0440\u0435\u0434\u043E\u0442\u0432\u0440\u0430\u0449\u0435\u043D\u0438\u044F plaintext fallback."));
    }
    if (mode === "pending") {
      return Ok({
        scope: { ...scope, ...result.data },
        enabled: true,
        pendingActivation: true,
        readiness: Object.freeze({
          ready: false,
          transportReady: false,
          reason: "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 E2E \u0435\u0449\u0451 \u043D\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0430. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u043E\u0433\u043E \u0442\u0435\u043A\u0441\u0442\u0430 \u0438 \u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0439 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430."
        })
      });
    }
    if (mode === "off") {
      return Ok({ scope: { ...scope, ...result.data }, enabled: false, readiness: { ready: false, reason: null } });
    }
    if (mode !== "required") return Err(new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0440\u0435\u0436\u0438\u043C E2E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438. \u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430 \u0434\u043B\u044F \u043F\u0440\u0435\u0434\u043E\u0442\u0432\u0440\u0430\u0449\u0435\u043D\u0438\u044F plaintext fallback."));
    const membershipTable = scope.type === "private_channel" ? "channel_members" : "conversation_members";
    const membershipKey = scope.type === "private_channel" ? "channel_id" : "conversation_id";
    const membership = await this.client.from(membershipTable).select("user_id").eq(membershipKey, scope.id).eq("user_id", userId).maybeSingle();
    if (membership.error) return Err(membership.error);
    if (!membership.data) return Err(new Error("\u041D\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u0430 \u043A \u044D\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435."));
    const members = await this.client.from(membershipTable).select("user_id").eq(membershipKey, scope.id);
    if (members.error) return Err(members.error);
    const devices = await this.client.rpc("rim_e2e_get_scope_device_readiness", {
      p_scope_type: scope.type,
      p_scope_id: scope.id
    });
    if (devices.error) return Err(devices.error);
    const readinessScope = { ...scopeInput, ...result.data };
    const peerExchangeVerified = typeof this.isPeerExchangeVerified === "function" ? this.isPeerExchangeVerified(readinessScope) === true : typeof this.protocolReady === "function" ? this.protocolReady(readinessScope) === true : this.protocolReady === true;
    const deviceReadiness = evaluateE2EReadiness({
      scope: readinessScope,
      members: members.data || [],
      devices: devices.data || [],
      peerExchangeVerified: true,
      transportReady: true
    });
    const transportReady = Array.isArray(deviceReadiness.missingUserIds) && deviceReadiness.missingUserIds.length === 0 && (typeof this.isTransportReady === "function" ? this.isTransportReady(readinessScope) === true : peerExchangeVerified === true);
    const readiness = evaluateE2EReadiness({
      scope: readinessScope,
      members: members.data || [],
      devices: devices.data || [],
      peerExchangeVerified,
      transportReady
    });
    const peerUserId = scope.type === "direct" ? (members.data || []).map((row) => String(row.user_id)).find((id) => id !== String(userId)) || null : null;
    return Ok({ scope: { ...scope, ...result.data }, enabled: result.data.e2e_mode === "required", readiness, peerUserId, memberUserIds: [...new Set((members.data || []).map((row) => String(row.user_id)).filter(Boolean))] });
  }
  /**
   * Authorize decrypted application messages against the live RIM scope.
   * Signal authenticates the sender; this check confirms current membership.
   */
  async authorizeIncomingMessage({ conversationId, scopeType = null, senderUserId, recipientId = null, localUserId, scopeEpoch = null } = {}) {
    const id = String(conversationId || "");
    const sender = String(senderUserId || "");
    const local = String(localUserId || "");
    if (!id || id.length > 128 || !sender || !local || sender === local) {
      return Err(new Error("\u0412\u0445\u043E\u0434\u044F\u0449\u0435\u0435 E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043F\u0440\u043E\u0448\u043B\u043E \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443 \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u044F \u0438 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    }
    let normalizedType = scopeType == null || scopeType === "" ? null : String(scopeType);
    if (!normalizedType) {
      const conversation = await this.client.from("conversations").select("id,type").eq("id", id).maybeSingle();
      if (conversation.error) return Err(conversation.error);
      if (conversation.data?.type === "direct" || conversation.data?.type === "group") {
        normalizedType = conversation.data.type;
      } else {
        const channel = await this.client.from("channels").select("id").eq("id", id).maybeSingle();
        if (channel.error) return Err(channel.error);
        if (channel.data?.id) normalizedType = "private_channel";
      }
      if (!normalizedType) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0442\u0438\u043F E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u0434\u043B\u044F \u0432\u0445\u043E\u0434\u044F\u0449\u0435\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
    }
    const candidates = [normalizedType];
    if (candidates.some((type) => !["direct", "group", "private_channel"].includes(type))) {
      return Err(new Error("\u0412\u0445\u043E\u0434\u044F\u0449\u0435\u0435 E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442 \u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    }
    const recipients = String(recipientId || "").split(",").map((value) => value.trim()).filter(Boolean);
    if (!recipients.includes(local)) return Err(new Error("\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u043A\u043E\u043D\u0432\u0435\u0440\u0442 \u043D\u0435 \u0430\u0434\u0440\u0435\u0441\u043E\u0432\u0430\u043D \u044D\u0442\u043E\u043C\u0443 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0443 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    const expectedEpoch = scopeEpoch == null ? null : Number(scopeEpoch);
    if (expectedEpoch !== null && (!Number.isSafeInteger(expectedEpoch) || expectedEpoch < 0)) {
      return Err(new Error("\u0412\u0445\u043E\u0434\u044F\u0449\u0435\u0435 E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442 \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0443\u044E \u0432\u0435\u0440\u0441\u0438\u044E \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    }
    for (const type of candidates) {
      const input = type === "direct" ? { type, id, is_secret: true } : type === "group" ? { type, id, is_private: true } : { type: "private_channel", id, is_public: false };
      const checked = await this.getScope(input, local);
      if (!checked.ok) {
        if (!normalizedType && checked.error?.message === "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u0438\u043B\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430.") continue;
        return Err(checked.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0432\u0445\u043E\u0434\u044F\u0449\u0443\u044E E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443."));
      }
      const value = checked.value;
      if (value?.enabled !== true || value?.pendingActivation === true || value?.scope?.e2e_mode !== "required") {
        return Err(new Error("\u0412\u0445\u043E\u0434\u044F\u0449\u0435\u0435 E2E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0441\u044F \u043A \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435, \u0432 \u043A\u043E\u0442\u043E\u0440\u043E\u0439 E2E \u0441\u0435\u0439\u0447\u0430\u0441 \u043D\u0435 \u0430\u043A\u0442\u0438\u0432\u043D\u043E."));
      }
      const members = new Set((value.memberUserIds || []).map((member) => String(member)));
      if (!members.has(local) || !members.has(sender)) {
        return Err(new Error("\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u044C \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435 \u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u043C \u044D\u0442\u043E\u0439 E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
      }
      if (expectedEpoch !== null && Number(value.scope?.e2e_epoch) !== expectedEpoch) {
        return Err(new Error("\u0412\u0435\u0440\u0441\u0438\u044F E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0430\u0441\u044C. \u0423\u0441\u0442\u0430\u0440\u0435\u0432\u0448\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E."));
      }
      return Ok({ scope: value.scope, memberUserIds: [...members], scopeType: type });
    }
    return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0439\u0442\u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u0443\u044E E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0434\u043B\u044F \u0432\u0445\u043E\u0434\u044F\u0449\u0435\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F."));
  }
  isProtocolReady(scope) {
    if (typeof this.isPeerExchangeVerified === "function") return this.isPeerExchangeVerified(scope) === true;
    if (typeof this.protocolReady === "function") return this.protocolReady(scope) === true;
    return this.protocolReady === true;
  }
  async requestPending(scopeInput) {
    let scope;
    try {
      scope = normalizeE2EScope(scopeInput);
    } catch (error) {
      return Err(error);
    }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === "direct") return Err(new Error("\u041E\u0431\u044B\u0447\u043D\u044B\u0439 \u043B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u043D\u0435\u043B\u044C\u0437\u044F \u043F\u0435\u0440\u0435\u0432\u0435\u0441\u0442\u0438 \u0432 E2E. \u0421\u043E\u0437\u0434\u0430\u0439\u0442\u0435 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u044B\u0439 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442."));
    const result = await this.client.rpc("rim_e2e_request_scope_enable", { p_scope_type: scope.type, p_scope_id: scope.id });
    return result.error ? Err(result.error) : Ok(result.data);
  }
  async activateScope(scopeInput) {
    let scope;
    try {
      scope = normalizeE2EScope(scopeInput);
    } catch (error) {
      return Err(error);
    }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === "direct") return Err(new Error("\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u043B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0437\u0434\u0430\u0432\u0430\u0442\u044C\u0441\u044F \u0447\u0435\u0440\u0435\u0437 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u0443\u044E \u043F\u0440\u043E\u0446\u0435\u0434\u0443\u0440\u0443 \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F, \u0430 \u043D\u0435 \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C\u0441\u044F \u043F\u043E\u0432\u0435\u0440\u0445 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0435\u0433\u043E direct-\u0447\u0430\u0442\u0430."));
    if (!this.isProtocolReady(scope)) return Err(new Error("E2E \u043D\u0435\u043B\u044C\u0437\u044F \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0434\u043E \u0443\u0441\u043F\u0435\u0448\u043D\u043E\u0433\u043E \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0433\u043E \u043E\u0431\u043C\u0435\u043D\u0430 \u0441\u043E \u0432\u0441\u0435\u043C\u0438 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C\u0438 \u044D\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    const activation = await this.client.rpc("rim_e2e_activate_scope", { p_scope_type: scope.type, p_scope_id: scope.id });
    return activation.error ? Err(activation.error) : Ok(activation.data);
  }
  async requestEnable(scopeInput) {
    let scope;
    try {
      scope = normalizeE2EScope(scopeInput);
    } catch (error) {
      return Err(error);
    }
    if (!scope.eligible) return Err(new Error(scope.reason));
    if (scope.type === "direct") return Err(new Error("\u041E\u0431\u044B\u0447\u043D\u044B\u0439 \u043B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u043D\u0435\u043B\u044C\u0437\u044F \u043F\u0435\u0440\u0435\u0432\u043E\u0434\u0438\u0442\u044C \u0432 E2E. \u0421\u043E\u0437\u0434\u0430\u0439\u0442\u0435 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u044B\u0439 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442."));
    if (!this.isProtocolReady(scope)) return Err(new Error("E2E \u043D\u0435\u043B\u044C\u0437\u044F \u0432\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0434\u043E \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u043F\u0440\u043E\u0442\u043E\u043A\u043E\u043B\u0430 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u044F \u0438 \u0443\u0441\u043F\u0435\u0448\u043D\u043E\u0433\u043E \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0433\u043E \u043E\u0431\u043C\u0435\u043D\u0430 \u0441\u043E \u0432\u0441\u0435\u043C\u0438 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C\u0438 \u044D\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438."));
    const pending = await this.requestPending(scopeInput);
    if (!pending.ok) return pending;
    return this.activateScope(scopeInput);
  }
}
export {
  E2EScopeRepository
};

