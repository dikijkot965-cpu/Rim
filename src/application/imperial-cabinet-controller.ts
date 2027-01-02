/** Imperial cabinet modal shell — tiles delegate to existing feature routes. */
export interface ImperialCabinetWindow {
  showModal?(html: string): unknown;
}
export interface ImperialCabinetControllerOptions {
  readonly showModal?: ((html: string) => unknown) | null;
  readonly windowRef?: ImperialCabinetWindow | null;
  readonly notificationCount?: () => number | string | null | undefined;
}
export class ImperialCabinetController {
  private readonly window: ImperialCabinetWindow | null | undefined;
  private readonly showModal: (html: string) => unknown;
  private readonly notificationCount: () => number | string | null | undefined;
  constructor({
    showModal = null,
    windowRef = globalThis.window as unknown as ImperialCabinetWindow | undefined,
    notificationCount = () => 0
  }: ImperialCabinetControllerOptions = {}) {
    this.window = windowRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notificationCount = notificationCount;
  }
  open(): void {
    let rawCount = 0;
    try {
      rawCount = Number(this.notificationCount?.() || 0);
    } catch {
      // Notification counts are optional presentation data; they must not block the cabinet.
      rawCount = 0;
    }
    const count = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
    const badge = count ? ` <span class="feature-count">${count}</span>` : "";
    this.showModal(`<h2 class="modal-title">⚜ Имперский кабинет</h2>
      <p class="muted">Дополнительные разделы и инструменты мессенджера.</p>
      <div class="feature-grid">
        <button class="feature-tile" type="button" onclick="openBulletinBoard()"><b>📜 Доска объявлений</b><small>Объявления и поиск единомышленников</small></button>
        <button class="feature-tile" type="button" onclick="openNotifications()"><b>🔔 Уведомления${badge}</b><small>События мессенджера</small></button>
        <button class="feature-tile" type="button" onclick="openAchievements()"><b>🏅 Достижения</b><small>Награды пользователя</small></button>
        <button class="feature-tile" type="button" onclick="openMemberCard()"><b>🪪 Удостоверение</b><small>Ваш номер участника</small></button>
        <button class="feature-tile" type="button" onclick="openNotificationSettings()"><b>⚙ Оповещения</b><small>Что присылать</small></button>
        <button class="feature-tile" type="button" onclick="rimOpenBlocks()"><b>🚫 Чёрный список</b><small>Заблокированные пользователи</small></button>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" onclick="closeModal()">Закрыть</button>`);
  }
}
