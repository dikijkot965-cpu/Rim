/**
 * Composition root fragment: settings surface.
 * Binds appearance preferences, settings shell, block list entrypoints,
 * and privacy save hook. Bootstrap fallbacks delegate by function identity
 * after these modular entrypoints replace the initial browser functions.
 */
import { AppearancePreferencesService } from '../application/appearance-preferences-service.js';
import { SettingsShellController } from '../application/settings-shell-controller.js';
import { BlockListService } from '../application/block-list-service.js';
import { PrivacySettingsService } from '../application/privacy-settings-service.js';
import { ProfileController } from '../application/profile-controller.js';
import { RecoveryCodesService } from '../application/recovery-codes-service.js';
import { DeviceLockService } from '../application/device-lock-service.js';
import { RimE2EDeviceLinkTransferVault } from '../security/e2e/device-link-transfer-vault.js';
import { wipeDeviceLinkReceiverKeys } from '../security/e2e/device-link-transfer-crypto.js';
import { MCPConnectionService } from '../application/mcp-connection-service.js';
import { MCPConnectionController } from '../application/mcp-connection-controller.js';
import { bindOwnedGlobal } from '../core/global-lease.js';

/**
 * @param {object} deps
 */
export function bindSettingsSurface({
  client,
  getUser,
  e2eRuntime = null,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  isImperator = () => false,
  getProfile = () => null,
  setProfile = () => {}
} = {}) {
  const win = windowRef;
  const doc = documentRef;
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };

  const privacySettings = new PrivacySettingsService({
    client,
    getUser,
    getTheme: () => win.currentTheme || (typeof localStorage !== 'undefined' ? localStorage.getItem('rim_theme') : null) || 'dark',
    getLanguage: () => win.currentLanguage || (typeof localStorage !== 'undefined' ? localStorage.getItem('rim_language') : null) || 'ru',
    notify,
    logger
  });
  container?.value?.('privacySettings', privacySettings);
  bindGlobal('__RIM_PRIVACY_SETTINGS_OWNED', true);

  const appearancePreferences = new AppearancePreferencesService({
    client,
    getUser,
    notify,
    logger
  });
  container?.value?.('appearance', appearancePreferences);
  bindGlobal('applyTheme', () => appearancePreferences.applyTheme());
  bindGlobal('applyLanguage', () => appearancePreferences.applyLanguage());
  bindGlobal('changeTheme', value => appearancePreferences.changeTheme(value));
  bindGlobal('changeLanguage', value => appearancePreferences.changeLanguage(value));
  bindGlobal('saveSettings', () => appearancePreferences.saveSettings());
  bindGlobal('loadSettings', async () => appearancePreferences.loadFromServer());
  try { appearancePreferences.bootstrap(); } catch { /* ignore */ }

  const isE2EDeviceLinkEnabled = () => e2eRuntime?.requirePrimaryDeviceLinkProof === true;
  const requireE2EDeviceLinkEnabled = () => {
    if (!isE2EDeviceLinkEnabled()) {
      throw new Error('Привязка дополнительных устройств пока закрыта: серверная проверка первичного устройства не включена.');
    }
  };

  const recoveryCodes = new RecoveryCodesService({ client });
  const deviceLock = new DeviceLockService({ client, documentRef: doc, windowRef: win, notify });
  deviceLock.start();
  bindGlobal('rimOpenDeviceLockSettings', () => deviceLock.openSettings());
  bindGlobal('rimOpenE2EDeviceLinkSettings', () => {
    if (!isE2EDeviceLinkEnabled()) {
      win.showModal?.(`<h2 class="modal-title">E2E-устройства RIM</h2><div class="rim-recovery-explainer"><b>Привязка дополнительных устройств пока закрыта.</b><p>Клиентский флаг защищённой привязки отключён. Пока он выключен, RIM не будет создавать вторичные слоты или ослаблять проверку идентичности.</p></div><button class="primary-btn" style="width:100%" onclick="closeModal()">Понятно</button>`);
      return false;
    }
    win.showModal?.(`<h2 class="modal-title">Защищённые E2E-устройства</h2>
      <div class="rim-recovery-explainer"><p>Привязка переносит только закрытую Signal-идентичность в зашифрованном гибридном конверте. Сервер получает публичные ключи и шифротекст, но не открытые ключи аккаунта.</p><p><b>Новое устройство:</b> создайте запрос, передайте короткий код основному устройству, затем завершите привязку после подтверждения.</p><p><b>Основное устройство:</b> вставьте код нового устройства и подтвердите запрос.</p></div>
      <button class="primary-btn" style="width:100%" onclick="rimBeginE2EDeviceLink()">Создать запрос на этом устройстве</button>
      <label class="field-label" style="margin-top:12px">Код запроса другого устройства</label>
      <input class="field" id="rimE2EDeviceLinkAddress" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Вставьте 22-символьный код">
      <button class="action-btn" style="width:100%;margin-top:8px" onclick="rimApproveE2EDeviceLink()">Подтвердить на основном устройстве</button>
      <button class="action-btn" style="width:100%;margin-top:8px" onclick="rimRedeemE2EDeviceLink()">Завершить на новом устройстве</button>`);
    return true;
  });

  const createTransferVault = userId => new RimE2EDeviceLinkTransferVault({
    userId,
    indexedDBRef: win.indexedDB,
    cryptoRef: win.crypto
  });

  bindGlobal('rimBeginE2EDeviceLink', async () => {
    try {
      requireE2EDeviceLinkEnabled();
    } catch (error) {
      notify?.(error?.message || 'Привязка дополнительных устройств пока закрыта.');
      return null;
    }
    try {
      const userId = String(getUser?.()?.id || '');
      if (!userId) throw new Error('Сначала войдите в RIM.');
      const transferVault = createTransferVault(userId);
      const coordinator = e2eRuntime.createDeviceLinkTransferCoordinator({ transferVault, storage: null });
      const request = await coordinator.begin();
      let storeReady = true;
      try { await e2eRuntime.openLinkedDeviceStore(request.deviceId); }
      catch { storeReady = false; }
      const safeAddress = escapeHtml(request.address);
      win.showModal?.(`<h2 class="modal-title">Запрос E2E-привязки создан</h2><div class="rim-recovery-explainer"><p>Передайте этот код основному устройству RIM. Код одноразовый и действует около 10 минут.</p><p><b>Устройство №${request.deviceId}</b></p><div class="rim-recovery-phrase" id="rimE2EDeviceLinkCode">${safeAddress}</div><button class="primary-btn" style="width:100%;margin-top:8px" onclick="rimCopyE2EDeviceLinkCode()">Скопировать код</button><label class="field-label" style="margin-top:10px">Код для завершения привязки</label><input class="field" id="rimE2EDeviceLinkAddress" value="${safeAddress}" autocomplete="off" autocapitalize="none" spellcheck="false"><button class="action-btn" style="width:100%;margin-top:8px" onclick="rimRedeemE2EDeviceLink()">Завершить привязку после подтверждения</button><p>${storeReady ? 'После подтверждения нажмите «Завершить привязку».' : 'Локальное хранилище не открылось. Код сохранён; повторите завершение после устранения ошибки хранилища.'}</p></div><button class="action-btn" style="width:100%" onclick="closeModal()">Закрыть</button>`);
      return request;
    } catch (error) {
      notify?.(error?.message || 'Не удалось создать запрос привязки E2E-устройства.');
      return null;
    }
  });

  bindGlobal('rimCopyE2EDeviceLinkCode', async () => {
    const value = doc.getElementById('rimE2EDeviceLinkCode')?.textContent || '';
    if (!value) return;
    try {
      await win.navigator?.clipboard?.writeText?.(value);
      notify?.('Код E2E-привязки скопирован.');
    } catch {
      notify?.('Не удалось скопировать код. Выделите его и скопируйте вручную.');
    }
  });

  bindGlobal('rimApproveE2EDeviceLink', async () => {
    try {
      requireE2EDeviceLinkEnabled();
    } catch (error) {
      notify?.(error?.message || 'Привязка дополнительных устройств пока закрыта.');
      return null;
    }
    try {
      const address = String(doc.getElementById('rimE2EDeviceLinkAddress')?.value || '').trim();
      if (!address) throw new Error('Введите код запроса нового устройства.');
      await e2eRuntime.initialize();
      const coordinator = e2eRuntime.createDeviceLinkTransferCoordinator({ storage: e2eRuntime.storage });
      await coordinator.approve({ address });
      notify?.('Запрос E2E-устройства подтверждён. На новом устройстве завершите привязку.');
    } catch (error) {
      notify?.(error?.message || 'Не удалось подтвердить E2E-устройство.');
    }
  });

  bindGlobal('rimRedeemE2EDeviceLink', async () => {
    try {
      requireE2EDeviceLinkEnabled();
    } catch (error) {
      notify?.(error?.message || 'Привязка дополнительных устройств пока закрыта.');
      return null;
    }
    try {
      const userId = String(getUser?.()?.id || '');
      const address = String(doc.getElementById('rimE2EDeviceLinkAddress')?.value || '').trim();
      if (!userId || !address) throw new Error('Войдите в RIM и введите код запроса.');
      const transferVault = createTransferVault(userId);
      const receiver = await transferVault.get(address);
      if (!receiver?.deviceId) throw new Error('На этом устройстве нет сохранённых ключей для такого запроса.');
      const deviceId = receiver.deviceId;
      wipeDeviceLinkReceiverKeys(receiver);
      const storage = await e2eRuntime.openLinkedDeviceStore(deviceId);
      const coordinator = e2eRuntime.createDeviceLinkTransferCoordinator({ transferVault, storage });
      await coordinator.redeem({ address });
      await e2eRuntime.initialize();
      await e2eRuntime.startIncoming();
      notify?.('Вторичное E2E-устройство зарегистрировано. Новые сообщения будут защищены Signal Protocol.');
    } catch (error) {
      notify?.(error?.message || 'Не удалось завершить E2E-привязку.');
    }
  });
  container?.value?.('deviceLock', deviceLock);
  lifecycle?.add?.(() => deviceLock.dispose());
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  let pendingRecoveryPhrase = '';
  let pendingRecoveryChecks = [];
  bindGlobal('rimGenerateRecoveryPhrase', async (wordCount = 24) => {
    try {
      const count = Number(wordCount) === 12 ? 12 : 24;
      pendingRecoveryPhrase = await recoveryCodes.createPhraseDraft(count);
      const words = pendingRecoveryPhrase.split(' ');
      const picks = new Set();
      while (picks.size < 3) picks.add(crypto.getRandomValues(new Uint32Array(1))[0] % words.length);
      pendingRecoveryChecks = [...picks].sort((a, b) => a - b);
      const safePhrase = escapeHtml(pendingRecoveryPhrase);
      const checks = pendingRecoveryChecks.map((index, i) => `<label class="field-label">Слово №${index + 1}<input class="field" id="rimRecoveryCheck${i}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Введите слово №${index + 1}"></label>`).join('');
      const strength = count === 24 ? 'Повышенная стойкость · 184 бита энтропии' : 'Обычный вариант · 128 бит энтропии';
      win.showModal?.(`<h2 class="modal-title">Секретная фраза RIM · ${count} слов</h2><div class="rim-recovery-explainer"><b>${strength}.</b><p>Фраза нужна, если вы потеряете доступ к Google, Telegram или обычному способу входа. Введите её в форме восстановления RIM — после успешного применения старая фраза становится недействительной.</p><p><b>Хранение:</b> лучше записать слова на бумаге и держать копию в защищённом месте. Допустим надёжный менеджер паролей. Не отправляйте фразу в чаты, письма и формы поддержки; не храните её в открытых заметках или скриншотах.</p><p><b>Важно:</b> любой, кто получит все ${count} слова, сможет восстановить ваш аккаунт. RIM не сможет показать забытую фразу повторно. Создание новой фразы аннулирует предыдущую. Фраза не шифрует переписку и не скрывает сетевые метаданные.</p></div><div class="rim-recovery-phrase" id="rimRecoveryPhraseDisplay">${safePhrase}</div><button class="primary-btn" style="width:100%;margin-top:10px" onclick="rimCopyRecoveryPhrase()">Копировать фразу</button><div class="rim-recovery-confirm"><b>Проверьте, что сохранили фразу</b><p>Введите три слова, которые RIM случайно выбрал из вашей фразы. Это проверка записи, а не дополнительный секрет.</p>${checks}<button class="primary-btn" style="width:100%;margin-top:8px" onclick="rimConfirmRecoveryPhrase()">Подтвердить и активировать</button></div><button class="action-btn" style="width:100%;margin-top:8px" onclick="rimCancelRecoveryPhrase()">Отмена</button>`);
      return true;
    } catch (error) { pendingRecoveryPhrase = ''; pendingRecoveryChecks = []; notify?.(error?.message || 'Не удалось создать секретную фразу.'); return false; }
  });
  bindGlobal('rimConfirmRecoveryPhrase', async () => {
    if (!pendingRecoveryPhrase || pendingRecoveryChecks.length !== 3) return notify?.('Сначала создайте фразу заново.');
    const words = pendingRecoveryPhrase.split(' ');
    const correct = pendingRecoveryChecks.every((index, i) => (doc.getElementById(`rimRecoveryCheck${i}`)?.value || '').trim().toLowerCase() === words[index]);
    if (!correct) return notify?.('Проверка не пройдена. Сверьте три выбранных слова с записью.');
    try {
      await recoveryCodes.savePhrase(pendingRecoveryPhrase);
      pendingRecoveryPhrase = ''; pendingRecoveryChecks = [];
      win.closeModal?.();
      notify?.('Фраза активирована. Сохраните её отдельно: RIM больше не покажет её.');
    } catch (error) { notify?.(error?.message || 'Не удалось активировать фразу.'); }
  });
  bindGlobal('rimCancelRecoveryPhrase', () => { pendingRecoveryPhrase = ''; pendingRecoveryChecks = []; win.closeModal?.(); });
  bindGlobal('rimCopyRecoveryPhrase', async () => {
    const phrase = doc.getElementById('rimRecoveryPhraseDisplay')?.textContent || '';
    try { await win.navigator?.clipboard?.writeText?.(phrase); notify?.('Фраза скопирована. Убедитесь, что сохранили её в безопасном месте.'); }
    catch { notify?.('Автоматическое копирование недоступно. Выделите фразу и скопируйте вручную.'); }
  });
  bindGlobal('rimMaybeShowSecurityOnboarding', async () => {
    try {
      const status = await recoveryCodes.securityStatus();
      if (!status?.onboarding_required) return false;
      await recoveryCodes.markOnboardingSeen();
      const passwordBlock = status.has_password ? '' : `<div class="rim-security-onboarding-option"><b>А. Создать облачный пароль</b><p>Позволит входить в RIM по почте и паролю, независимо от Telegram или Google.</p><input class="field" id="rimCloudPassword" type="password" autocomplete="new-password" placeholder="Новый пароль · минимум 12 символов"><input class="field" id="rimCloudPasswordConfirm" type="password" autocomplete="new-password" placeholder="Повторите пароль"><button class="action-btn" style="width:100%;margin-top:7px" onclick="rimSetCloudPassword()">Создать пароль</button></div>`;
      win.showModal?.(`<h2 class="modal-title">Защитите аккаунт RIM</h2><p class="muted">Настройте независимый способ восстановления доступа. Это предложение показывается один раз; позже фразу можно создать в Настройки → Конфиденциальность → Безопасность аккаунта.</p>${passwordBlock}<div class="rim-security-onboarding-option"><b>Б. Создать секретную фразу RIM</b><p>Выберите формат: 24 слова — повышенная стойкость (184 бита); 12 слов — обычный вариант (128 бит). Оба формата независимы от Google и Telegram, слова не хранятся в открытом виде.</p><button class="primary-btn" style="width:100%" onclick="rimGenerateRecoveryPhrase(24)">Максимальная стойкость · 24 слова</button><button class="action-btn" style="width:100%;margin-top:7px" onclick="rimGenerateRecoveryPhrase(12)">Обычная · 12 слов</button></div><button class="action-btn" style="width:100%;margin-top:8px" onclick="closeModal()">Сделаю позже — создам в настройках</button>`);
      return true;
    } catch (error) { logger?.warn?.('security.onboarding.failed', { message: error?.message || String(error) }); return false; }
  });
  bindGlobal('rimSetCloudPassword', async () => {
    const password = doc.getElementById('rimCloudPassword')?.value || '';
    const confirmation = doc.getElementById('rimCloudPasswordConfirm')?.value || '';
    if (password.length < 12) return notify?.('Пароль должен содержать не менее 12 символов.');
    if (password !== confirmation) return notify?.('Пароли не совпадают.');
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      notify?.('Облачный пароль создан. Теперь можно входить независимо от внешнего провайдера.');
      const button = doc.querySelector('#modalRoot .modal button[onclick="rimSetCloudPassword()"]');
      if (button) { button.textContent = 'Пароль создан'; button.disabled = true; }
    } catch (error) { notify?.(error?.message || 'Не удалось создать облачный пароль.'); }
  });
  bindGlobal('rimOpenSeedOnlySettings', async () => {
    try {
      const status = await recoveryCodes.securityStatus();
      if (!status?.seed_only_ready) {
        win.showModal?.(`<h2 class="modal-title">Строгий вход по seed-фразе</h2><div class="rim-recovery-explainer"><b>Серверная защита подготовлена, но Auth Hook ещё не активирован.</b><p>Пока Custom Access Token Hook не выбран в настройках Supabase Auth, включать режим нельзя: иначе можно заблокировать обычные способы входа, не обеспечив корректную выдачу seed-сессий.</p><p>После подключения функции <code>public.custom_access_token_hook</code> нужно подтвердить готовность сервера. До этого переключатель намеренно закрыт.</p><p>Auth Hook проверяет способ выдачи каждой новой JWT-сессии; вход по email/паролю, OAuth, magic link и OTP будет запрещён. Разрешён будет только пароль, вычисленный из seed-фразы.</p></div><button class="primary-btn" style="width:100%" onclick="closeModal()">Понятно</button>`);
        return false;
      }
      if (status.seed_only_enabled) {
        win.showModal?.(`<h2 class="modal-title">Строгий режим включён</h2><div class="rim-recovery-explainer"><b>Вход разрешён только через вашу seed-фразу.</b><p>Старый пароль заменён производным секретом, который RIM вычисляет из фразы. Внешние OAuth, magic link и обычный OTP должны отклоняться Auth Hook. Остальные устройства отозваны.</p><p>Для отключения режима подтвердите seed-фразу и задайте новый облачный пароль.</p></div><label class="field-label">Ваша seed-фраза</label><textarea class="field" id="rimSeedOnlyDisablePhrase" rows="3" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea><label class="field-label">Новый пароль (не менее 12 символов)</label><input class="field" id="rimSeedOnlyNewPassword" type="password" autocomplete="new-password"/><button class="primary-btn" style="width:100%;margin-top:8px" onclick="rimDisableSeedOnly()">Отключить строгий режим</button>`);
        return true;
      }
      if (!status.has_recovery_phrase) {
        win.showModal?.(`<h2 class="modal-title">Сначала создайте seed-фразу</h2><p class="muted">Для строгого входа нужна активная фраза восстановления. Доступны 24 слова (184 бита) и 12 слов (128 бит). Создайте и проверьте её, затем вернитесь сюда.</p><button class="primary-btn" style="width:100%" onclick="closeModal();rimGenerateRecoveryPhrase(24)">Максимальная стойкость · 24 слова</button><button class="action-btn" style="width:100%;margin-top:7px" onclick="closeModal();rimGenerateRecoveryPhrase(12)">Обычная · 12 слов</button>`);
        return false;
      }
      win.showModal?.(`<h2 class="modal-title">Включить вход только по seed-фразе</h2><div class="rim-recovery-explainer"><b>Это серьёзное изменение способа входа.</b><ul><li>RIM заменит текущий облачный пароль на секрет, производный от seed-фразы.</li><li>Вход через email+старый пароль, OAuth и magic link будет блокироваться серверным Auth Hook.</li><li>Другие активные сессии будут отозваны. После смены пароля текущая сессия тоже может потребовать повторного входа.</li><li>После выхода для входа понадобится вся seed-фраза — 12 или 24 слова, в зависимости от выбранного формата.</li></ul><p><b>Потеря фразы означает потерю доступа.</b> Убедитесь, что сохранили её офлайн и проверили запись.</p></div><label class="field-label">Подтвердите свою seed-фразу</label><textarea class="field" id="rimSeedOnlyEnablePhrase" rows="3" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="12 или 24 слова через пробел"></textarea><button class="primary-btn" style="width:100%;margin-top:8px" onclick="rimEnableSeedOnly()">Включить строгий режим</button>`);
      return true;
    } catch (error) { notify?.(error?.message || 'Не удалось загрузить настройки seed-only.'); return false; }
  });
  bindGlobal('rimEnableSeedOnly', async () => {
    const phrase = doc.getElementById('rimSeedOnlyEnablePhrase')?.value || '';
    try {
      await recoveryCodes.enableSeedOnly(phrase);
      win.closeModal?.();
      notify?.('Строгий вход по seed-фразе включён. Сохраните фразу офлайн.');
    } catch (error) { notify?.(error?.message || 'Не удалось включить строгий режим.'); }
  });
  bindGlobal('rimDisableSeedOnly', async () => {
    const phrase = doc.getElementById('rimSeedOnlyDisablePhrase')?.value || '';
    const password = doc.getElementById('rimSeedOnlyNewPassword')?.value || '';
    try {
      await recoveryCodes.disableSeedOnly(phrase, password);
      win.closeModal?.();
      notify?.('Строгий режим отключён. Новый пароль установлен.');
    } catch (error) { notify?.(error?.message || 'Не удалось отключить строгий режим.'); }
  });

  bindGlobal('rimGenerateRecoveryCodes', async () => {
    try {
      const codes = await recoveryCodes.issue();
      const safeCodes = codes.map(code => String(code).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])).join('\n');
      win.showModal?.(`<h2 class="modal-title">Коды восстановления RIM</h2><p class="muted">Сохраните эти 10 кодов в надёжном месте. Они показываются только сейчас. Выпуск нового набора аннулирует предыдущий.</p><pre style="white-space:pre-wrap;user-select:text;overflow-wrap:anywhere;padding:12px;background:var(--panel2);border-radius:10px">${safeCodes}</pre><button class="primary-btn" style="width:100%" onclick="closeModal()">Я сохранил коды</button>`);
    } catch (error) {
      notify?.(error?.message || 'Не удалось создать коды восстановления.');
    }
  });

  const mcpConnectionService = new MCPConnectionService({ client, getUser });
  const mcpConnections = new MCPConnectionController({ service: mcpConnectionService, documentRef: doc, windowRef: win, notify });
  container?.value?.('mcpConnections', mcpConnections);
  bindGlobal('rimOpenMCPSettings', () => mcpConnections.open());
  lifecycle?.add?.(() => mcpConnections.dispose?.());

  bindGlobal('rimOpenTelegramBotSettings', async () => {
    try {
      const session = await client?.auth?.getSession?.();
      if (session?.error || !session?.data?.session?.access_token) throw new Error('Сначала войдите в RIM.');
      const [settingsResult, botResult] = await Promise.all([
        client.rpc('rim_telegram_get_settings'),
        client.functions.invoke('telegram-channel-bridge', { body: { action: 'bot-info' } })
      ]);
      if (settingsResult.error) throw settingsResult.error;
      const state = settingsResult.data || {};
      const bot = botResult?.data?.bot || null;
      const botLink = bot?.username ? 'https://t.me/' + encodeURIComponent(bot.username) : '';
      const linked = state.account_linked === true;
      const chatLinked = state.bot_chat_linked === true;
      const safeLink = botLink ? escapeHtml(botLink) : '';
      const status = !linked
        ? '<p>Telegram ещё не привязан к этому профилю RIM. Сначала подтвердите владение аккаунтом через Telegram OAuth.</p>'
        : !chatLinked
          ? '<p>Аккаунт Telegram привязан. Теперь откройте бота и отправьте команду <b>/start</b>, чтобы включить переписку.</p>'
          : '<p>Telegram-бот подключён к вашему аккаунту RIM.</p>';
      win.showModal?.(`<h2 class="modal-title">Telegram и RIM</h2><div class="rim-recovery-explainer">${status}<p><b>Безопасность:</b> привязка выполняется только из уже открытой сессии RIM и не переносит аккаунт без подтверждения.</p></div>
        ${!linked ? '<button class="primary-btn" style="width:100%" onclick="rimLinkTelegramAccount()">Привязать Telegram к этому аккаунту</button>' : ''}
        ${linked && botLink ? '<a class="primary-btn" style="display:block;text-align:center;text-decoration:none;margin-top:8px" href="' + safeLink + '" target="_blank" rel="noopener">Открыть Telegram-бота</a>' : ''}
        ${chatLinked ? '<label class="rim-settings-line"><span><b>Уведомления о сообщениях</b><small>Текст новых сообщений будет отправляться в личный чат с ботом. E2E-переписка исключена.</small></span><input class="rim-switch" type="checkbox" id="rimTelegramNotifications" ' + (state.notifications_enabled === true ? 'checked' : '') + '></label><button class="primary-btn" style="width:100%;margin-top:8px" onclick="rimSaveTelegramNotifications()">Сохранить</button>' : ''}
        <button class="action-btn" style="width:100%;margin-top:8px" onclick="closeModal()">Закрыть</button>`);
    } catch (error) {
      notify?.(error?.message || 'Не удалось открыть настройки Telegram.');
    }
  });
  bindGlobal('rimSaveTelegramNotifications', async () => {
    try {
      const enabled = !!doc.getElementById('rimTelegramNotifications')?.checked;
      const { data, error } = await client.rpc('rim_telegram_set_notifications', { p_enabled: enabled });
      if (error || data !== true) throw error || new Error('Сначала подключите Telegram-бота через /start.');
      notify?.(enabled ? 'Уведомления Telegram включены.' : 'Уведомления Telegram отключены.');
    } catch (error) {
      notify?.(error?.message || 'Не удалось сохранить уведомления Telegram.');
    }
  });

  const settingsShell = new SettingsShellController({
    getTheme: () => appearancePreferences.getTheme(),
    getLanguage: () => appearancePreferences.getLanguage(),
    getPrivacy: () => {
      try {
        if (win.privacySettings?.readLocal) return win.privacySettings.readLocal();
      } catch { /* ignore */ }
      try {
        return container?.get?.('privacySettings')?.readLocal?.() || { showOnline: true, allowForward: true, showRead: true };
      } catch {
        return { showOnline: true, allowForward: true, showRead: true, blurLastMessagePreviews: false };
      }
    },
    logger
  });
  container?.value?.('settingsShell', settingsShell);
  bindGlobal('openSettings', () => settingsShell.open());

  const blockList = new BlockListService({
    client,
    getUser,
    notify,
    logger
  });
  container?.value?.('blockList', blockList);
  bindGlobal('__RIM_BLOCK_LIST_OWNED', true);
  bindGlobal('rimOpenBlocks', () => blockList.open());
  bindGlobal('rimAddBlock', () => blockList.promptAdd());
  bindGlobal('rimRemoveBlock', id => blockList.remove(id));
  lifecycle?.add?.(() => { blockList.dispose?.(); });

  const profileController = new ProfileController({
    client,
    getUser,
    getProfile,
    setProfile,
    isImperator,
    notify,
    logger
  });
  container?.value?.('profile', profileController);
  bindGlobal('openProfile', () => profileController.open());
  bindGlobal('openUserProfile', userId => profileController.openPublicProfile(userId));
  bindGlobal('openProfileById', win.openUserProfile);
  bindGlobal('loadProfile', async () => {
    const result = await profileController.ensureProfile();
    if (!result.ok) {
      logger?.warn?.('profile.load.failed', { message: result.error?.message });
    } else {
      try {
      const EventCtor = win.CustomEvent || globalThis.CustomEvent;
      if (EventCtor) win.dispatchEvent?.(new EventCtor('rim:profile-updated', { detail: { profile: result.value } }));
    } catch { /* optional profile projection refresh */ }
    }
    return result;
  });
  bindGlobal('saveProfile', async () => {
    const result = await profileController.saveFromDom();
    if (!result.ok) notify?.(result.error?.message || 'Ошибка сохранения профиля');
    else {
      try {
        const EventCtor = win.CustomEvent || globalThis.CustomEvent;
        if (EventCtor) win.dispatchEvent?.(new EventCtor('rim:profile-updated', { detail: { profile: result.value } }));
      } catch { /* optional realtime profile projection */ }
    }
    return result;
  });
  bindGlobal('saveProfileEnhanced', win.saveProfile);
  lifecycle?.add?.(() => { profileController.dispose?.(); });

  bindGlobal('rimSavePrivacy', async () => {
    const result = await privacySettings.saveFromDom({
      showOnline: !!doc.getElementById('rimOnline')?.checked,
      allowForward: !!doc.getElementById('rimForward')?.checked,
      showRead: !!doc.getElementById('rimRead')?.checked,
      blurLastMessagePreviews: !!doc.getElementById('rimBlurPreviews')?.checked
    });
    try { win.renderConversationList?.(); } catch { /* list repaint is best effort */ }
    return result;
  });


  // Keep a readable alias used by settings shell privacy fallback.
  bindGlobal('privacySettings', privacySettings);

  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });

  logger?.info?.('composition.settingsSurface.bound', {});
  return {
    appearancePreferences,
    settingsShell,
    blockList,
    privacySettings,
    profileController,
    recoveryCodes,
    deviceLock,
    mcpConnections
  };
}
