function errorMessage(error) {
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = error.message;
    if (message) return String(message);
  }
  return String(error);
}
function createChannelPlaintextGate({
  getUser,
  getChannel,
  e2eScopeRepository,
  notify = () => {
  },
  logger = null
} = {}) {
  return async function canPerformPlaintextChannelOperation(operation, channelOverride = null) {
    const channel = channelOverride || getChannel?.() || null;
    const user = getUser?.();
    const reject = (message) => {
      notify?.(message);
      return false;
    };
    if (!user?.id) return reject("\u0414\u043B\u044F \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C.");
    if (!channel?.id || typeof channel.is_public !== "boolean") {
      return reject("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0442\u0438\u043F \u043A\u0430\u043D\u0430\u043B\u0430. \u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
    }
    const sameContext = () => {
      const activeChannel = getChannel?.();
      return String(getUser?.()?.id || "") === String(user.id) && String(activeChannel?.id || "") === String(channel.id);
    };
    if (channel.is_public === true) {
      return sameContext() || reject("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430: \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043A\u0430\u043D\u0430\u043B \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F.");
    }
    if (typeof e2eScopeRepository?.getScope !== "function") {
      return reject("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C \u0437\u0430\u0449\u0438\u0442\u044B \u043A\u0430\u043D\u0430\u043B\u0430. \u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
    }
    let result;
    try {
      result = await e2eScopeRepository.getScope({ type: "private_channel", id: channel.id, is_public: false }, user.id);
    } catch (error) {
      logger?.warn?.("channels.plaintext_operation.scope_lookup_failed", {
        operation: String(operation || "unknown"),
        channelId: String(channel.id),
        message: errorMessage(error)
      });
      return reject("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C \u0437\u0430\u0449\u0438\u0442\u044B \u043A\u0430\u043D\u0430\u043B\u0430. \u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
    }
    if (!sameContext()) return reject("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u0430: \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438\u043B\u0438 \u043A\u0430\u043D\u0430\u043B \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F.");
    if (!result?.ok) {
      logger?.warn?.("channels.plaintext_operation.scope_lookup_failed", {
        operation: String(operation || "unknown"),
        channelId: String(channel.id),
        message: result?.error ? errorMessage(result.error) : "unknown"
      });
      return reject("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C \u0437\u0430\u0449\u0438\u0442\u044B \u043A\u0430\u043D\u0430\u043B\u0430. \u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
    }
    if (typeof result.value?.enabled !== "boolean") return reject("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0440\u0435\u0436\u0438\u043C \u0437\u0430\u0449\u0438\u0442\u044B \u043A\u0430\u043D\u0430\u043B\u0430. \u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
    if (result.value.pendingActivation === true && result.value.enabled !== true) return reject("\u0421\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u044F E2E \u043F\u0440\u043E\u0442\u0438\u0432\u043E\u0440\u0435\u0447\u0438\u0432\u043E. \u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430.");
    if (result.value.enabled || result.value.pendingActivation === true) return reject("\u0412 \u044D\u0442\u043E\u043C \u043A\u0430\u043D\u0430\u043B\u0435 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F E2E. \u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0441 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u043C\u0438 \u0434\u0430\u043D\u043D\u044B\u043C\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430.");
    return true;
  };
}
export {
  createChannelPlaintextGate
};
