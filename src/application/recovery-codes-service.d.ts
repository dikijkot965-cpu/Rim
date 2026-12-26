export interface RecoveryAuthUser { readonly id: string; readonly email?: string | null; }
export class RecoveryCodesService {
  constructor(options?: { readonly client?: unknown; readonly cryptoRef?: Crypto });
  seedLogin(value: string): Promise<RecoveryAuthUser>;
  redeemPhrase(value: string): Promise<RecoveryAuthUser>;
  redeem(code: string): Promise<RecoveryAuthUser>;
}
