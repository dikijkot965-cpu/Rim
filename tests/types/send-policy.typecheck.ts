import {
  evaluateSendAllowed,
  recordSendTimestamp,
  MIN_SEND_INTERVAL_MS,
  SEND_BURST_LIMIT,
  type SendDecision,
  type SendPolicyOptions
} from '../../src/domain/send-policy.ts';

const policy: SendPolicyOptions = { minIntervalMs: 250, burstLimit: 5, burstWindowMs: 2_000 };
const decision: SendDecision = evaluateSendAllowed([1_000], 2_000, policy);
const timestamps: number[] = recordSendTimestamp([1_000], 2_000);
const interval: number = MIN_SEND_INTERVAL_MS;
const burst: number = SEND_BURST_LIMIT;
void decision; void timestamps; void interval; void burst;

// @ts-expect-error timestamps must be numeric
evaluateSendAllowed(['1000'], 2000);
// @ts-expect-error policy values must be numeric
evaluateSendAllowed([1000], 2000, { burstLimit: 'five' });
