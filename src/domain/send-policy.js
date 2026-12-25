const MIN_SEND_INTERVAL_MS = 350;
const SEND_BURST_LIMIT = 12;
const SEND_BURST_WINDOW_MS = 1e4;
function evaluateSendAllowed(recentTimestampsMs, nowMs, policy = {}) {
  const minInterval = policy.minIntervalMs ?? MIN_SEND_INTERVAL_MS;
  const burstLimit = policy.burstLimit ?? SEND_BURST_LIMIT;
  const burstWindow = policy.burstWindowMs ?? SEND_BURST_WINDOW_MS;
  const now = Number(nowMs) || Date.now();
  const times = (recentTimestampsMs || []).map((timestamp) => Number(timestamp)).filter((timestamp) => Number.isFinite(timestamp)).sort((a, b) => a - b);
  if (times.length) {
    const last = times[times.length - 1];
    const delta = now - last;
    if (delta >= 0 && delta < minInterval) {
      return {
        ok: false,
        error: "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u044B\u0441\u0442\u0440\u043E. \u041F\u043E\u0434\u043E\u0436\u0434\u0438\u0442\u0435 \u043C\u0433\u043D\u043E\u0432\u0435\u043D\u0438\u0435 \u043F\u0435\u0440\u0435\u0434 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0439 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u043E\u0439.",
        retryAfterMs: minInterval - delta
      };
    }
  }
  const windowStart = now - burstWindow;
  const inWindow = times.filter((timestamp) => timestamp >= windowStart);
  if (inWindow.length >= burstLimit) {
    const oldestInWindow = inWindow[0];
    const retryAfterMs = Math.max(0, burstWindow - (now - oldestInWindow));
    return {
      ok: false,
      error: "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043F\u043E\u0434\u0440\u044F\u0434. \u041D\u0435\u0431\u043E\u043B\u044C\u0448\u0430\u044F \u043F\u0430\u0443\u0437\u0430 \u2014 \u0438 \u0441\u043D\u043E\u0432\u0430 \u0432 \u0441\u0442\u0440\u043E\u0439.",
      retryAfterMs
    };
  }
  return { ok: true };
}
function recordSendTimestamp(recentTimestampsMs, nowMs, burstWindowMs = SEND_BURST_WINDOW_MS) {
  const now = Number(nowMs) || Date.now();
  const windowStart = now - burstWindowMs;
  const next = (recentTimestampsMs || []).map((timestamp) => Number(timestamp)).filter((timestamp) => Number.isFinite(timestamp) && timestamp >= windowStart);
  next.push(now);
  return next;
}
export {
  MIN_SEND_INTERVAL_MS,
  SEND_BURST_LIMIT,
  SEND_BURST_WINDOW_MS,
  evaluateSendAllowed,
  recordSendTimestamp
};
