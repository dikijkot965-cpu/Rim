import { Err, Ok } from '../core/result.js';

export interface MemberCardProfile {
  readonly username?: unknown;
  readonly display_name?: unknown;
  readonly member_number?: unknown;
  readonly created_at?: string | number | Date | null;
  readonly name_color?: unknown;
}
export interface MemberCardUser { readonly id?: string | number | null; }
export interface MemberCardClient {
  from(table: 'profiles'): {
    select(columns: string): {
      eq(column: string, value: string | number): {
        maybeSingle(): Promise<{ readonly data: MemberCardProfile | null; readonly error: unknown | null }>;
      };
    };
  };
}
export interface MemberCardWindow extends Window {
  showModal?: (html: string) => void;
  closeModal?: () => void;
}
export interface MemberCardOptions {
  readonly client?: MemberCardClient;
  readonly getUser?: () => MemberCardUser | null;
  readonly getProfile?: () => MemberCardProfile | null;
  readonly notify?: (message: string) => void;
  readonly showModal?: ((html: string) => void) | null;
  readonly windowRef?: MemberCardWindow | null;
  readonly logger?: { warn?: (event: string, context?: Record<string, unknown>) => void } | null;
}
export class MemberCardController {
  readonly client: MemberCardClient | undefined;
  readonly getUser: (() => MemberCardUser | null) | undefined;
  readonly getProfile: (() => MemberCardProfile | null) | undefined;
  readonly notify: (message: string) => void;
  readonly showModal: (html: string) => void;
  readonly window: MemberCardWindow | null | undefined;
  readonly document: Document | undefined;
  readonly logger: MemberCardOptions['logger'];
  readonly handleAction: EventListener;

  constructor({
    client, getUser, getProfile = () => null, notify = () => {},
    showModal = null, windowRef = globalThis.window, logger = null
  }: MemberCardOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getProfile = getProfile;
    this.notify = notify;
    this.showModal = showModal || ((html: string) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.document = windowRef?.document || globalThis.document;
    this.logger = logger;
    this.handleAction = (event: Event): void => {
      const target = event.target as Element | null;
      if (target?.closest?.('[data-rim-member-card-action="close"]')) this.window?.closeModal?.();
    };
  }

  #esc(value: unknown): string {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch] ?? ch);
  }

  async open() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error('Требуется вход в РИМ.'));
    if (!this.client) return Err(new Error('Сервис удостоверения временно недоступен.'));
    const { data, error } = await this.client.from('profiles')
      .select('username,display_name,member_number,created_at,name_color')
      .eq('id', user.id)
      .maybeSingle();
    if (error) return Err(error);
    const profile = data || this.getProfile?.() || {};
    let created = '—';
    if (profile.created_at) {
      const date = profile.created_at instanceof Date ? profile.created_at : new Date(profile.created_at);
      if (Number.isFinite(date.getTime())) created = date.toLocaleDateString('ru-RU');
    }
    const name = this.#esc(profile.display_name || profile.username || 'Участник');
    const number = profile.member_number ?? 'Не присвоен';
    this.showModal(`<h2 class="modal-title">🪪 Имперское удостоверение</h2>
      <div class="member-id">
        <span class="seal">⚜</span>
        <div class="serial">RIM · MEMBER</div>
        <h2 style="color:var(--gold2);margin:12px 0 5px">${name}</h2>
        <div>@${this.#esc(profile.username || '')}</div>
        <hr style="border-color:var(--border);margin:14px 0">
        <div class="serial">РЕГИСТРАЦИОННЫЙ НОМЕР</div>
        <div style="font-size:23px;font-weight:bold;margin:5px 0">${this.#esc(number)}</div>
        <div class="feature-small">В системе с ${this.#esc(created)}</div>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-member-card-action="close">Закрыть</button>`);
    const modal = this.document?.getElementById?.('modalRoot')?.querySelector?.('.modal')
      || this.document?.querySelector?.('#modalRoot .modal');
    modal?.addEventListener?.('click', this.handleAction);
    return Ok(profile);
  }
}
