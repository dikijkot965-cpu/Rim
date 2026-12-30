const E2E_PROTOCOL_PROFILE = "OPEN-E2EE-SP1";
const E2E_SCOPE_TYPES = Object.freeze(["direct", "group", "private_channel"]);
function normalizeE2EScope(input = {}) {
  const type = String(input.type || input.scopeType || "").trim().toLowerCase();
  const id = String(input.id || input.scopeId || "").trim();
  if (!id || id.length > 128) throw new Error("\u0414\u043B\u044F E2E \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438.");
  if (type === "direct") return Object.freeze({ type, id, eligible: true });
  if (type === "group") {
    if (input.is_private !== true && input.isPrivate !== true) {
      return Object.freeze({ type, id, eligible: false, reason: "E2E \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u0432 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u044B\u0445 \u0433\u0440\u0443\u043F\u043F\u0430\u0445." });
    }
    return Object.freeze({ type, id, eligible: true });
  }
  if (type === "channel" || type === "private_channel") {
    if (input.is_public === true || input.isPublic === true) {
      return Object.freeze({ type: "private_channel", id, eligible: false, reason: "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0435 \u043A\u0430\u043D\u0430\u043B\u044B \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044E\u0442 E2E." });
    }
    if (input.is_public !== false && input.isPublic !== false) {
      return Object.freeze({ type: "private_channel", id, eligible: false, reason: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C \u043A\u0430\u043D\u0430\u043B\u0430." });
    }
    return Object.freeze({ type: "private_channel", id, eligible: true });
  }
  return Object.freeze({ type, id, eligible: false, reason: "\u042D\u0442\u043E\u0442 \u0442\u0438\u043F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 E2E." });
}
function evaluateE2EReadiness(options = {}) {
  const {
    scope = {},
    members = [],
    devices = [],
    protocolReady = false,
    peerExchangeVerified = protocolReady,
    transportReady = peerExchangeVerified
  } = options;
  const normalized = normalizeE2EScope(scope);
  if (!normalized.eligible) {
    return Object.freeze({ ready: false, transportReady: false, peerExchangeVerified: peerExchangeVerified === true, reason: normalized.reason, scope: normalized });
  }
  const memberIds = [...new Set(members.map((row) => String(row?.user_id ?? row?.userId ?? "")).filter(Boolean))];
  if (!memberIds.length) {
    return Object.freeze({ ready: false, transportReady: false, peerExchangeVerified: peerExchangeVerified === true, reason: "\u0421\u043F\u0438\u0441\u043E\u043A \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 \u043F\u0443\u0441\u0442.", scope: normalized });
  }
  const activeByUser = new Set(devices.filter((row) => row?.status === "active" && (row?.protocol_profile ?? row?.algorithm_suite) === E2E_PROTOCOL_PROFILE).map((row) => String(row.user_id ?? row.userId ?? "")));
  const missing = memberIds.filter((id) => !activeByUser.has(id));
  if (missing.length) {
    return Object.freeze({
      ready: false,
      transportReady: false,
      peerExchangeVerified: peerExchangeVerified === true,
      reason: "\u041D\u0435 \u0432\u0441\u0435 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u043B\u0438 \u0441\u043E\u0432\u043C\u0435\u0441\u0442\u0438\u043C\u044B\u0435 E2E-\u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430.",
      missingUserIds: missing,
      scope: normalized
    });
  }
  if (normalized.type !== "direct" && peerExchangeVerified !== true) {
    return Object.freeze({
      ready: false,
      transportReady: true,
      peerExchangeVerified: false,
      reason: "\u0414\u043B\u044F \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u044B\u0445 \u0433\u0440\u0443\u043F\u043F \u0438 \u043A\u0430\u043D\u0430\u043B\u043E\u0432 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u043E\u0431\u043C\u0435\u043D\u0430 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C\u0438.",
      missingUserIds: [],
      scope: normalized
    });
  }
  if (transportReady !== true) {
    return Object.freeze({
      ready: false,
      transportReady: false,
      peerExchangeVerified: peerExchangeVerified === true,
      reason: "\u0417\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u0442\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442 Signal Relay \u0435\u0449\u0451 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D.",
      missingUserIds: [],
      scope: normalized
    });
  }
  return Object.freeze({
    ready: true,
    transportReady: true,
    peerExchangeVerified: peerExchangeVerified === true,
    reason: null,
    missingUserIds: [],
    scope: normalized
  });
}
function assertEncryptedMessageEnvelope(message, { scope, protocolReady = false, transportReady = protocolReady } = {}) {
  const normalized = normalizeE2EScope(scope);
  if (!normalized.eligible) throw new Error(normalized.reason || "E2E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u0434\u043B\u044F \u044D\u0442\u043E\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438.");
  if (!transportReady) throw new Error("\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430: \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0439 E2E-\u0442\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432.");
  if (!message || message.encryption_version !== 1 || !message.encrypted_payload || typeof message.encrypted_payload !== "object") {
    throw new Error("\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430: \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u043A\u043E\u043D\u0432\u0435\u0440\u0442.");
  }
  if (typeof message.body === "string" && message.body.length) {
    throw new Error("\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430: \u0432 E2E-\u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435 \u043D\u0435\u043B\u044C\u0437\u044F \u043F\u0435\u0440\u0435\u0434\u0430\u0432\u0430\u0442\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0439 \u0442\u0435\u043A\u0441\u0442.");
  }
  return true;
}
export {
  E2E_PROTOCOL_PROFILE,
  E2E_SCOPE_TYPES,
  assertEncryptedMessageEnvelope,
  evaluateE2EReadiness,
  normalizeE2EScope
};

