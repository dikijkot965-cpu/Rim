class ImperialCabinetController {
  window;
  showModal;
  notificationCount;
  constructor({
    showModal = null,
    windowRef = globalThis.window,
    notificationCount = () => 0
  } = {}) {
    this.window = windowRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notificationCount = notificationCount;
  }
  open() {
    let rawCount = 0;
    try {
      rawCount = Number(this.notificationCount?.() || 0);
    } catch {
      rawCount = 0;
    }
    const count = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
    const badge = count ? ` <span class="feature-count">${count}</span>` : "";
    this.showModal(`<h2 class="modal-title">\u269C \u0418\u043C\u043F\u0435\u0440\u0441\u043A\u0438\u0439 \u043A\u0430\u0431\u0438\u043D\u0435\u0442</h2>
      <p class="muted">\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0435 \u0440\u0430\u0437\u0434\u0435\u043B\u044B \u0438 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B \u043C\u0435\u0441\u0441\u0435\u043D\u0434\u0436\u0435\u0440\u0430.</p>
      <div class="feature-grid">
        <button class="feature-tile" type="button" onclick="openBulletinBoard()"><b>\u{1F4DC} \u0414\u043E\u0441\u043A\u0430 \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0439</b><small>\u041E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u044F \u0438 \u043F\u043E\u0438\u0441\u043A \u0435\u0434\u0438\u043D\u043E\u043C\u044B\u0448\u043B\u0435\u043D\u043D\u0438\u043A\u043E\u0432</small></button>
        <button class="feature-tile" type="button" onclick="openNotifications()"><b>\u{1F514} \u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F${badge}</b><small>\u0421\u043E\u0431\u044B\u0442\u0438\u044F \u043C\u0435\u0441\u0441\u0435\u043D\u0434\u0436\u0435\u0440\u0430</small></button>
        <button class="feature-tile" type="button" onclick="openAchievements()"><b>\u{1F3C5} \u0414\u043E\u0441\u0442\u0438\u0436\u0435\u043D\u0438\u044F</b><small>\u041D\u0430\u0433\u0440\u0430\u0434\u044B \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</small></button>
        <button class="feature-tile" type="button" onclick="openMemberCard()"><b>\u{1FAAA} \u0423\u0434\u043E\u0441\u0442\u043E\u0432\u0435\u0440\u0435\u043D\u0438\u0435</b><small>\u0412\u0430\u0448 \u043D\u043E\u043C\u0435\u0440 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430</small></button>
        <button class="feature-tile" type="button" onclick="openNotificationSettings()"><b>\u2699 \u041E\u043F\u043E\u0432\u0435\u0449\u0435\u043D\u0438\u044F</b><small>\u0427\u0442\u043E \u043F\u0440\u0438\u0441\u044B\u043B\u0430\u0442\u044C</small></button>
        <button class="feature-tile" type="button" onclick="rimOpenBlocks()"><b>\u{1F6AB} \u0427\u0451\u0440\u043D\u044B\u0439 \u0441\u043F\u0438\u0441\u043E\u043A</b><small>\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438</small></button>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" onclick="closeModal()">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
  }
}
export {
  ImperialCabinetController
};
