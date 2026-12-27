import type { RecoveryCodesServiceOptions, RecoveryUser } from './recovery-codes-service-contracts.ts';

export declare class RecoveryCodesService {
  constructor(options?: RecoveryCodesServiceOptions);
  issue(): Promise<string[]>;
  createPhraseDraft(wordCount?: 12 | 24): Promise<string>;
  savePhrase(phrase: unknown): Promise<true>;
  issuePhrase(): Promise<string>;
  securityStatus(): Promise<unknown>;
  markOnboardingSeen(): Promise<unknown>;
  seedLogin(value: unknown): Promise<RecoveryUser>;
  enableSeedOnly(phrase: unknown): Promise<unknown>;
  disableSeedOnly(phrase: unknown, newPassword: unknown): Promise<unknown>;
  redeem(code: unknown): Promise<RecoveryUser>;
  redeemPhrase(value: unknown): Promise<RecoveryUser>;
}
