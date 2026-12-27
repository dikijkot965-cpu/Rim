import {
  RecoveryCodesService,
  type RecoveryClient,
  type RecoveryUser
} from '../../src/application/recovery-codes-service.ts';

const client = {} as RecoveryClient;
const service = new RecoveryCodesService({ client });
const codes: Promise<string[]> = service.issue();
const draft: Promise<string> = service.createPhraseDraft(12);
const user: Promise<RecoveryUser> = service.redeem('ABCD-EF01-2345-6789-ABCD-EF01-2345-6789');
const saved: Promise<true> = service.savePhrase('amber');
void codes;
void draft;
void user;
void saved;

// @ts-expect-error Only the supported 12- and 24-word phrase formats are exposed.
service.createPhraseDraft(18);
