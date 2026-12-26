import { Err, Ok, type Result } from '../core/result.js';

export interface BlockListUser { readonly id: string }
export interface BlockListProfile {
  readonly id: string;
  readonly username?: string | null;
  readonly display_name?: string | null;
}
export interface BlockListRow {
  readonly blocked_id: string;
  readonly created_at?: string | null;
}
export interface BlockListError {
  readonly message: string;
  readonly code?: string;
  readonly [key: string]: unknown;
}
interface BlockListQuery {
  select(columns: string): BlockListQuery;
  eq(column: string, value: string): BlockListQuery;
  in(column: string, values: readonly string[]): Promise<{ data: BlockListProfile[] | null; error: BlockListError | null }>;
  order(column: string, options: { ascending: boolean }): Promise<{ data: BlockListRow[] | null; error: BlockListError | null }>;
  maybeSingle(): Promise<{ data: BlockListProfile | null; error: BlockListError | null }>;
  insert(values: { blocker_id: string; blocked_id: string }): Promise<{ error: BlockListError | null }>;
  delete(): { eq(column: string, value: string): { eq(column: string, value: string): Promise<{ error: BlockListError | null }> } };
}
export interface BlockListClient {
  from(table: 'user_blocks' | 'profiles'): BlockListQuery;
}
export interface BlockListProfileMap {
  readonly [userId: string]: BlockListProfile | undefined;
}
export interface BlockListData {
  readonly rows: readonly BlockListRow[];
  readonly profiles: BlockListProfileMap;
}
export interface BlockListWindow {
  readonly document?: { getElementById(id: string): BlockListEventRoot | null };
  closeModal?(): void;
  showModal?(html: string): void;
}
export interface BlockListEventRoot {
  addEventListener(type: 'click', listener: (event: BlockListClickEvent) => void): void;
  removeEventListener(type: 'click', listener: (event: BlockListClickEvent) => void): void;
}
export interface BlockListClickEvent {
  readonly target: { closest?(selector: string): { dataset?: Record<string, string | undefined> } | null } | null;
}
export interface BlockListOptions {
  readonly client?: BlockListClient | null;
  readonly getUser?: () => BlockListUser | null | undefined;
  readonly notify?: (message: string) => void;
  readonly showModal?: ((html: string) => void) | null;
  readonly prompt?: ((message: string) => string | null) | null;
  readonly windowRef?: BlockListWindow;
  readonly logger?: { warn?(event: string, details?: Readonly<Record<string, unknown>>): void } | null;
}
export type BlockListResult<T> = Result<T, Error | BlockListError>;

function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  if (value && typeof value === 'object' && 'message' in value) {
    return new Error(String(value.message));
  }
  return new Error('Не удалось выполнить операцию с чёрным списком.');
}
function isDuplicateError(error: BlockListError): boolean {
  return error.code === '23505' || String(error.message || '').toLowerCase().includes('duplicate');
}

/** User-owned block-list boundary over user_blocks + profiles. RLS remains authoritative. */
export class BlockListService {
  private readonly client: BlockListClient | null | undefined;
  private readonly getUser: (() => BlockListUser | null | undefined) | undefined;
  private readonly notify: (message: string) => void;
  private readonly showModal: (html: string) => void;
  private readonly prompt: (message: string) => string | null;
  private readonly window: BlockListWindow | undefined;
  private readonly logger: BlockListOptions['logger'];
  private readonly inFlight = new Set<string>();
  private boundModalRoot: BlockListEventRoot | null = null;
  private readonly handleModalAction = (event: BlockListClickEvent): void => {
    const button = event.target?.closest?.('[data-rim-block-action]');
    if (!button) return;
    const action = button.dataset?.rimBlockAction;
    if (action === 'remove') void this.remove(button.dataset?.userId || '');
    else if (action === 'add') void this.promptAdd();
    else if (action === 'close') this.window?.closeModal?.();
  };

  constructor({
    client,
    getUser,
    notify = () => {},
    showModal = null,
    prompt = globalThis.prompt?.bind(globalThis) || (() => null),
    windowRef = globalThis.window as unknown as BlockListWindow,
    logger = null
  }: BlockListOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.window = windowRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.prompt = prompt || (() => null);
    this.logger = logger;
  }

  private async exclusive<T>(key: string, operation: () => Promise<BlockListResult<T>>): Promise<BlockListResult<T>> {
    if (this.inFlight.has(key)) return Err(new Error('Операция уже выполняется.'));
    this.inFlight.add(key);
    try { return await operation(); }
    catch (error: unknown) {
      this.logger?.warn?.('block-list.operation.failed', { message: toError(error).message });
      return Err(toError(error));
    } finally { this.inFlight.delete(key); }
  }

  private escape(value: unknown): string {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch] || ch);
  }

  private show(html: string): void {
    this.showModal(html);
    const root = this.window?.document?.getElementById?.('modalRoot') || null;
    if (root !== this.boundModalRoot) {
      this.boundModalRoot?.removeEventListener?.('click', this.handleModalAction);
      this.boundModalRoot = root;
      this.boundModalRoot?.addEventListener?.('click', this.handleModalAction);
    }
  }

  dispose(): void {
    this.boundModalRoot?.removeEventListener?.('click', this.handleModalAction);
    this.boundModalRoot = null;
  }

  async list(): Promise<BlockListResult<BlockListData>> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!this.client) return Err(new Error('Сервис чёрного списка временно недоступен.'));

    try {
      const { data, error } = await this.client
        .from('user_blocks')
        .select('blocked_id,created_at')
        .eq('blocker_id', user.id)
        .order('created_at', { ascending: false });
      if (error) return Err(error);

      const rows = data || [];
      // A malformed/repeated ID should not trigger duplicate profile fetches.\n      const ids = [...new Set(rows.map(row => row.blocked_id).filter((id): id is string => Boolean(id)))];
      let profiles: BlockListProfile[] = [];
      if (ids.length) {
        const response = await this.client
          .from('profiles')
          .select('id,username,display_name')
          .in('id', ids);
        if (response.error) return Err(response.error);
        profiles = (response as unknown as { data: BlockListProfile[] | null }).data || [];
      }
      const map = Object.fromEntries(profiles.map(profile => [profile.id, profile])) as BlockListProfileMap;
      return Ok({ rows, profiles: map });
    } catch (error: unknown) {
      this.logger?.warn?.('block-list.list.failed', { message: toError(error).message });
      return Err(toError(error));
    }
  }

  async open(): Promise<BlockListResult<BlockListData>> {
    const result = await this.list();
    if (!result.ok) {
      this.notify(result.error?.message || 'Не удалось загрузить чёрный список');
      return result;
    }
    const { rows, profiles } = result.value;
    const body = rows.map(row => {
      const profile: BlockListProfile = profiles[row.blocked_id] || { id: row.blocked_id };
      const id = this.escape(row.blocked_id);
      const name = this.escape(profile.display_name || profile.username || 'Пользователь');
      const username = this.escape(profile.username || '');
      return `<div class="settings-row"><span>${name} <small>@${username}</small></span>
        <button class="action-btn" type="button" data-rim-block-action="remove" data-user-id="${id}">Разблокировать</button></div>`;
    }).join('') || '<div class="empty-state">Список пуст.</div>';

    try {
      this.show(`<h2 class="modal-title">Заблокированные пользователи</h2>
      <button class="primary-btn" style="width:100%" type="button" data-rim-block-action="add">＋ Заблокировать пользователя</button>
      ${body}
      <button class="action-btn" style="width:100%" type="button" data-rim-block-action="close">Закрыть</button>`);
    } catch (error: unknown) {
      this.logger?.warn?.('block-list.modal.failed', { message: toError(error).message });
      const failure = Err(toError(error));
      this.notify(failure.error.message);
      return failure;
    }
    return result;
  }

  async addByUsername(username: unknown): Promise<BlockListResult<BlockListData | { readonly cancelled: true }>> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!this.client) return Err(new Error('Сервис чёрного списка временно недоступен.'));
    const name = String(username ?? '').trim().replace(/^@/, '');
    if (!name) return Ok({ cancelled: true });

    return this.exclusive(`block:${name}`, async () => {
      const { data: profile, error } = await this.client!.from('profiles')
        .select('id,username')
        .eq('username', name)
        .maybeSingle();
      if (error) return Err(error);
      if (!profile) return Err(new Error('Пользователь не найден.'));
      if (String(profile.id) === String(user.id)) {
        return Err(new Error('Нельзя заблокировать собственный аккаунт.'));
      }

      const { error: insertError } = await this.client!.from('user_blocks').insert({
        blocker_id: user.id,
        blocked_id: profile.id
      });
      if (insertError && !isDuplicateError(insertError)) return Err(insertError);
      return this.open();
    });
  }

  async remove(blockedId: string): Promise<BlockListResult<BlockListData>> {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!this.client) return Err(new Error('Сервис чёрного списка временно недоступен.'));
    if (!blockedId) return Err(new Error('Не указан пользователь.'));

    return this.exclusive(`unblock:${blockedId}`, async () => {
      const { error } = await this.client!.from('user_blocks')
        .delete()
        .eq('blocker_id', user.id)
        .eq('blocked_id', blockedId);
      if (error) return Err(error);
      return this.open();
    });
  }

  async promptAdd(): Promise<BlockListResult<BlockListData | { readonly cancelled: true }>> {
    let name: string | null;
    try { name = this.prompt('Username пользователя для блокировки:'); }
    catch (error: unknown) { return Err(toError(error)); }
    if (name === null) return Ok({ cancelled: true });
    return this.addByUsername(name);
  }
}
