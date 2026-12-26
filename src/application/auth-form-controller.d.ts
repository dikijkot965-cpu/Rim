export interface AuthFormControllerOptions {
  readonly client?: unknown;
  readonly documentRef?: Document;
  readonly windowRef?: Window;
  readonly onSignedIn?: (user: unknown) => void | Promise<void>;
  readonly logger?: Console | null;
  readonly authTimeoutMs?: number;
}

export class AuthFormController {
  constructor(options?: AuthFormControllerOptions);
  readonly mode: 'login' | 'signup';
  readonly busy: boolean;
  bindGlobals(): void;
  handleTelegramCallback(): Promise<unknown>;
}
