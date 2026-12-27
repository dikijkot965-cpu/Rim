export interface RecoveryUser {
  readonly id: string;
  readonly [key: string]: unknown;
}

export interface RecoverySession {
  readonly access_token: string;
  readonly refresh_token?: string;
  readonly user?: RecoveryUser;
}

export interface RecoveryClientError {
  readonly message: string;
  readonly code?: string;
  readonly details?: string;
}

export interface RecoveryAuthResponse<T> {
  readonly data: T;
  readonly error: RecoveryClientError | null;
}

export interface RecoveryAuthClient {
  getSession?: () => Promise<RecoveryAuthResponse<{ session: RecoverySession | null }>>;
  setSession?: (tokens: { access_token: string; refresh_token: string }) => Promise<RecoveryAuthResponse<{ user: RecoveryUser | null }>>;
  verifyOtp?: (input: { token_hash: string; type: 'magiclink' }) => Promise<RecoveryAuthResponse<{ user: RecoveryUser | null; session: RecoverySession | null }>>;
}

export interface RecoveryFunctionsClient {
  invoke?: (
    name: string,
    options: { body: Record<string, unknown>; headers?: Record<string, string> }
  ) => Promise<{ data: unknown; error: RecoveryClientError | null }>;
}

export interface RecoveryClient {
  readonly auth?: RecoveryAuthClient;
  readonly functions?: RecoveryFunctionsClient;
}

export interface RecoveryCodesServiceOptions {
  readonly client?: RecoveryClient;
  readonly cryptoRef?: Crypto | null;
}
