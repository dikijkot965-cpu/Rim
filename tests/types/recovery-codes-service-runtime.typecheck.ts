import { RecoveryCodesService as RuntimeRecoveryCodesService } from '../../src/application/recovery-codes-service-runtime.ts';
import type { RecoveryClient, RecoveryUser } from '../../src/application/recovery-codes-service-contracts.ts';

declare const client: RecoveryClient;
const service = new RuntimeRecoveryCodesService({ client });
const codes: Promise<string[]> = service.issue();
const draft: Promise<string> = service.createPhraseDraft(12);
const user: Promise<RecoveryUser> = service.redeemPhrase('amber');
const status: Promise<unknown> = service.securityStatus();
void codes;
void draft;
void user;
void status;

// @ts-expect-error Only the supported phrase word counts are accepted.
service.createPhraseDraft(18);
