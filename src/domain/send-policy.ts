/**
 * Pure send-policy rules: rate limits and burst protection for messengers.
 * No timers here — caller supplies timestamps.
 */

export const MIN_SEND_INTERVAL_MS = 350;
export const SEND_BURST_LIMIT = 12;
export const SEND_BURST_WINDOW_MS = 10_000;

export interface SendPolicyOptions {
  readonly minIntervalMs?: number;
  readonly burstLimit?: number;
  readonly burstWindowMs?: number;
}

export type SendDecision =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string; readonly retryAfterMs?: number };

export function evaluateSendAllowed(
  recentTimestampsMs: readonly number[],
  nowMs: number,
  policy: SendPolicyOptions = {}
): SendDecision {
  const minInterval = policy.minIntervalMs ?? MIN_SEND_INTERVAL_MS;
  const burstLimit = policy.burstLimit ?? SEND_BURST_LIMIT;
  const burstWindow = policy.burstWindowMs ?? SEND_BURST_WINDOW_MS;
  const now = Number(nowMs) || Date.now();
  const times = (recentTimestampsMs || [])
    .map(timestamp => Number(timestamp))
    .filter(timestamp => Number.isFinite(timestamp))
    .sort((a, b) => a - b);

  if (times.length) {
    const last = times[times.length - 1];
    const delta = now - last;
    if (delta >= 0 && delta < minInterval) {
      return {
        ok: false,
        error: 'Слишком быстро. Подождите мгновение перед следующей отправкой.',
        retryAfterMs: minInterval - delta
      };
    }
  }

  const windowStart = now - burstWindow;
  const inWindow = times.filter(timestamp => timestamp >= windowStart);
  if (inWindow.length >= burstLimit) {
    const oldestInWindow = inWindow[0];
    const retryAfterMs = Math.max(0, burstWindow - (now - oldestInWindow));
    return {
      ok: false,
      error: 'Слишком много сообщений подряд. Небольшая пауза — и снова в строй.',
      retryAfterMs
    };
  }

  return { ok: true };
}

export function recordSendTimestamp(
  recentTimestampsMs: readonly number[],
  nowMs: number,
  burstWindowMs = SEND_BURST_WINDOW_MS
): number[] {
  const now = Number(nowMs) || Date.now();
  const windowStart = now - burstWindowMs;
  const next = (recentTimestampsMs || [])
    .map(timestamp => Number(timestamp))
    .filter(timestamp => Number.isFinite(timestamp) && timestamp >= windowStart);
  next.push(now);
  return next;
}
