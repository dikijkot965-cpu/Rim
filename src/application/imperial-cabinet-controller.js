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
    this.showModal(`<h2 class="modal-title">\u269c \u0418\u043c\u043f\u0435\u0440\u0441\u043a\u0438\u0439 \u043a\u0430\u0431\u0438\u043d\u0435\u0442</h2>
      <p class="muted">\u0414\u043e\u043f\u043e\u043b\u043d\u0438\u0442\u0435\u043b\u044c\u043d\u044b\u0435 \u0440\u0430\u0437\u0434\u0435\u043b\u044b \u0438 \u0438\u043d\u0441\u0442\u0440\u0443\u043c\u0435\u043d\u0442\u044b \u043c\u0435\u0441\u0441\u0435\u043d\u0434\u0436\u0435\u0440\u0430.</p>
      <div class="feature-grid">
        <button class="feature-tile" type="button" onclick="openBulletinBoard()"><b>\u{1F4DC} \u0414\u043e\u0441\u043a\u0430 \u043e\u0431\u044a\u044f\u0432\u043b\u0435\u043d\u0438\u0439</b><small>\u041e\u0431\u044a\u044f\u0432\u043b\u0435\u043d\u0438\u044f \u0438 \u043f\u043e\u0438\u0441\u043a \u0435\u0434\u0438\u043d\u043e\u043c\u044b\u0448\u043b\u0435\u043d\u043d\u0438\u043a\u043e\u0432</small></button>
        <button class="feature-tile" type="button" onclick="openNotifications()"><b>\u{1F514} \u0423\u0432\u0435\u0434\u043e\u043c\u043b\u0435\u043d\u0438\u044f${badge}</b><small>\u0421\u043e\u0431\u044b\u0442\u0438\u044f \u043c\u0435\u0441\u0441\u0435\u043d\u0434\u0436\u0435\u0440\u0430</small></button>
        <button class="feature-tile" type="button" onclick="openAchievements()"><b>\u{1F3C5} \u0414\u043e\u0441\u0442\u0438\u0436\u0435\u043d\u0438\u044f</b><small>\u041d\u0430\u0433\u0440\u0430\u0434\u044b \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044f</small></button>
        <button class="feature-tile" type="button" onclick="openMemberCard()"><b>\u{1FAAA} \u0423\u0434\u043e\u0441\u0442\u043e\u0432\u0435\u0440\u0435\u043d\u0438\u0435</b><small>\u0412\u0430\u0448 \u043d\u043e\u043c\u0435\u0440 \u0443\u0447\u0430\u0441\u0442\u043d\u0438\u043a\u0430</small></button>
        <button class="feature-tile" type="button" onclick="openNotificationSettings()"><b>\u2699 \u041e\u043f\u043e\u0432\u0435\u0449\u0435\u043d\u0438\u044f</b><small>\u0427\u0442\u043e \u043f\u0440\u0438\u0441\u044b\u043b\u0430\u0442\u044c</small></button>
        <button class="feature-tile" type="button" onclick="rimOpenBlocks()"><b>\u{1F6AB} \u0427\u0451\u0440\u043d\u044b\u0439 \u0441\u043f\u0438\u0441\u043e\u043a</b><small>\u0417\u0430\u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u0430\u043d\u043d\u044b\u0435 \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u0438</small></button>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" onclick="closeModal()">\u0417\u0430\u043a\u0440\u044b\u0442\u044c</button>`);
  }
}
export {
  ImperialCabinetController
};
