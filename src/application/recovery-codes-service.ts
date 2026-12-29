import { RecoveryCodesService as RuntimeRecoveryCodesService } from './recovery-codes-service-runtime.ts';
import type { RecoveryCodesServiceOptions, RecoveryUser } from './recovery-codes-service-contracts.ts';

export type {
  RecoveryAuthClient,
  RecoveryAuthResponse,
  RecoveryClient,
  RecoveryClientError,
  RecoveryCodesServiceOptions,
  RecoveryFunctionsClient,
  RecoverySession,
  RecoveryUser
} from './recovery-codes-service-contracts.ts';

export interface RecoveryCodesService extends RuntimeRecoveryCodesService {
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

export class RecoveryCodesService extends RuntimeRecoveryCodesService {
  constructor(options: RecoveryCodesServiceOptions = {}) {
    super(options);
  }
}
