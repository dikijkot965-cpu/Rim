export interface TelegramAuthUser { readonly id: string; readonly email?: string | null; }
export type TelegramCallbackResult =
  | Readonly<{ handled: false }>
  | Readonly<{ handled: true; ok: false; error?: { readonly message?: string } }>
  | Readonly<{ handled: true; ok: true; linked?: boolean; user: TelegramAuthUser }>;
export class TelegramAuthService {
  constructor(options?: { readonly client?: unknown; readonly windowRef?: Window; readonly fetchRef?: typeof fetch; readonly clientId?: string; readonly publicAppUrl?: string | null });
  start(options?: { readonly mode?: 'login' | 'link' }): Promise<Readonly<{ ok: true }>>;
  handleCallback(): Promise<TelegramCallbackResult>;
}
