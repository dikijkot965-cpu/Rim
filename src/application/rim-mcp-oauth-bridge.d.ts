export interface RimMcpOAuthBridge {
  readonly active: boolean;
  onAuthenticated(providedSession?: unknown): Promise<boolean>;
  destroy(): void;
}

export function installRimMcpOAuthBridge(options: {
  readonly client: unknown;
  readonly windowRef: Window;
  readonly documentRef: Document;
  readonly logger?: Console;
  readonly fetchRef?: typeof fetch;
}): RimMcpOAuthBridge;
