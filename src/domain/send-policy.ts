export const MIN_SEND_INTERVAL_MS = 350;
export const SEND_BURST_LIMIT = 12;
export const SEND_BURST_WINDOW_MS = 10_000;
export interface SendPolicy { readonly minIntervalMs?: number; readonly burstLimit?: number; readonly burstWindowMs?: number }
export type SendDecision = { readonly ok: true } | { readonly ok: false; readonly error: string; readonly retryAfterMs?: number };
export function evaluateSendAllowed(recentTimestampsMs: readonly number[] | null | undefined, nowMs: number, policy: SendPolicy = {}): SendDecision {
  const minInterval = policy.minIntervalMs ?? MIN_SEND_INTERVAL_MS;
  const burstLimit = policy.burstLimit ?? SEND_BURST_LIMIT;
  const burstWindow = policy.burstWindowMs ?? SEND_BURST_WINDOW_MS;
  const now = Number(nowMs) || Date.now();
  const times = (recentTimestampsMs || []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (times.length) {
    const delta = now - times[times.length - 1];
    if (delta >= 0 && delta < minInterval) return { ok: false, error: 'Слишком быстро. Подождите мгновение перед следующей отправкой.', retryAfterMs: minInterval - delta };
  }
  const inWindow = times.filter(timestamp => timestamp >= now - burstWindow);
  if (inWindow.length >= burstLimit) return { ok: false, error: 'Слишком много сообщений подряд. Небольшая пауза — и снова в строй.', retryAfterMs: Math.max(0, burstWindow - (now - inWindow[0])) };
  return { ok: true };
}
export function recordSendTimestamp(recentTimestampsMs: readonly number[] | null | undefined, nowMs: number, burstWindowMs = SEND_BURST_WINDOW_MS): number[] {
  const now = Number(nowMs) || Date.now();
  const windowStart = now - burstWindowMs;
  return [...(recentTimestampsMs || []).map(Number).filter(timestamp => Number.isFinite(timestamp) && timestamp >= windowStart), now];
}
