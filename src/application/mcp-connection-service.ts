const ALLOWED_SCOPES = new Set([
  'identity:read',
  'conversations:metadata:read',
  'messages:read',
  'finance:read',
  'exchange:read'
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type MCPManageRequest =
  | { readonly action: 'list' }
  | { readonly action: 'create'; readonly name: string; readonly scopes: string[]; readonly expires_in_days: number }
  | { readonly action: 'revoke' | 'rotate'; readonly connection_id: string };

export interface MCPConnectionRecord {
  readonly id: string;
  readonly name: string;
  readonly scopes: string[];
  readonly expires_at: string;
  readonly revoked_at?: string | null;
  readonly last_used_at?: string | null;
}
export interface MCPManageResponse {
  readonly connections?: MCPConnectionRecord[];
  readonly token?: string;
  readonly connection?: { readonly id: string };
  readonly error?: string;
  readonly [key: string]: unknown;
}
interface MCPFunctionResponse {
  readonly data: MCPManageResponse | null;
  readonly error: unknown | null;
}
export interface MCPConnectionClient {
  readonly functions?: {
    invoke(name: 'rim-mcp-manage', options: { body: MCPManageRequest }): Promise<MCPFunctionResponse>;
  };
}
export interface MCPConnectionUser { readonly id?: string | number | null; }
export interface MCPConnectionServiceDependencies {
  readonly client?: MCPConnectionClient | null;
  readonly getUser?: () => MCPConnectionUser | null | undefined;
}
export interface MCPCreateInput {
  readonly name?: unknown;
  readonly scopes?: readonly unknown[];
  readonly expiresInDays?: unknown;
}

export class MCPConnectionService {
  declare readonly client: MCPConnectionClient | null | undefined;
  declare readonly getUser: () => MCPConnectionUser | null | undefined;

  constructor({ client, getUser = () => null }: MCPConnectionServiceDependencies = {}) {
    this.client = client;
    this.getUser = getUser;
  }

  #requireUser(): string {
    const userId = this.getUser?.()?.id;
    if (!userId) throw new Error('Сначала войдите в RIM.');
    if (!this.client?.functions?.invoke) throw new Error('MCP API недоступен.');
    return String(userId);
  }

  async #invoke(body: MCPManageRequest): Promise<MCPManageResponse> {
    const expectedUserId = this.#requireUser();
    const response = await this.client!.functions!.invoke('rim-mcp-manage', { body });
    // The browser session can change while an Edge Function request is in
    // flight. Never surface one account's token or connection data in another
    // account's UI after a sign-out/sign-in race.
    if (String(this.getUser?.()?.id || '') !== expectedUserId) {
      throw new Error('Аккаунт изменился во время операции MCP. Результат не будет показан; повторите действие.');
    }
    if (response.error) throw response.error;
    if (response.data?.error) throw new Error(response.data.error);
    return response.data || {};
  }

  async list(): Promise<MCPConnectionRecord[]> {
    const result = await this.#invoke({ action: 'list' });
    return Array.isArray(result.connections) ? result.connections : [];
  }

  async create({ name, scopes, expiresInDays = 90 }: MCPCreateInput = {}): Promise<MCPManageResponse> {
    const safeName = String(name || '').trim();
    const selectedScopes = Array.isArray(scopes) ? [...new Set(scopes.map(String))] : [];
    const days = Number(expiresInDays);
    if (safeName.length < 3 || safeName.length > 64) throw new TypeError('Имя подключения должно содержать от 3 до 64 символов.');
    if (!selectedScopes.length || selectedScopes.length > 5 || selectedScopes.some(scope => !ALLOWED_SCOPES.has(scope))) {
      throw new TypeError('Выберите хотя бы одно разрешённое право MCP.');
    }
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new RangeError('Срок токена должен быть от 1 до 365 дней.');
    return this.#invoke({ action: 'create', name: safeName, scopes: selectedScopes, expires_in_days: days });
  }

  async revoke(connectionId: string | null | undefined): Promise<MCPManageResponse> {
    const id = String(connectionId || '');
    if (!UUID.test(id)) throw new TypeError('Некорректный идентификатор MCP-подключения.');
    return this.#invoke({ action: 'revoke', connection_id: id });
  }

  async rotate(connectionId: string | null | undefined): Promise<MCPManageResponse> {
    const id = String(connectionId || '');
    if (!UUID.test(id)) throw new TypeError('Некорректный идентификатор MCP-подключения.');
    return this.#invoke({ action: 'rotate', connection_id: id });
  }
}
