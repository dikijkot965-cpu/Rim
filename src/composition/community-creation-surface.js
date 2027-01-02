import { CommunityCreationService } from '../application/community-creation-service.js';
export function bindCommunityCreationSurface({
  client, groupCommands, channelCommands, notify = () => {}, logger = null,
  container, lifecycle, documentRef = globalThis.document, windowRef = globalThis.window
} = {}) {
  const win = windowRef, doc = documentRef;
  const modalRoot = doc?.getElementById?.('modalRoot');
  const safeLog = (level, event, details = {}) => {
    try { logger?.[level]?.(event, details); } catch { /* diagnostics are non-critical */ }
  };
  const safeNotify = message => {
    try { notify(message); }
    catch (error) { safeLog('warn', 'community.create.notify_failed', { message: error instanceof Error ? error.message : String(error) }); }
  };

  const service = new CommunityCreationService({ groupCommands, channelCommands });
  let submitting = false;
  container?.value?.('communityCreation', service);
  const renderKind = () => {
    const kind = doc?.getElementById?.('rimCommunityKind')?.value || 'group', group = kind === 'group';
    const groupFields = doc?.getElementById?.('rimCommunityGroupFields'), channelFields = doc?.getElementById?.('rimCommunityChannelFields');
    if (groupFields) groupFields.hidden = !group;
    if (channelFields) channelFields.hidden = group;
    const title = doc?.getElementById?.('rimCommunityTitle');
    if (title) { title.placeholder = group ? 'Название группы' : 'Название канала'; title.maxLength = group ? 60 : 80; }
    const heading = doc?.getElementById?.('rimCommunityHeading');
    if (heading) heading.textContent = group ? 'Новая группа' : 'Новый канал';
    const button = doc?.getElementById?.('rimCommunitySubmit');
    if (button) button.textContent = group ? 'Создать группу' : 'Создать канал';
  };
  const renderVisibility = () => {
    const visibility = doc?.getElementById?.('rimCommunityVisibility')?.value || 'private';
    const hint = doc?.getElementById?.('rimCommunityVisibilityHint');
    const hints = {
      public: 'Объект виден в каталоге и доступен для поиска.',
      private: 'Объект закрыт от публичного каталога. Доступ выдаётся участникам или по приглашению.',
      secret: 'Секретный режим: закрытый доступ и обязательное сквозное шифрование E2E с момента создания.'
    };
    if (hint) hint.textContent = hints[visibility] || hints.private;
    const bot = doc?.getElementById?.('rimCommunityAddZladen');
    if (bot && visibility === 'secret') { bot.checked = false; bot.disabled = true; }
    else if (bot) bot.disabled = false;
  };
  const open = kind => {
    if (typeof win?.showModal !== 'function') { safeNotify('Не удалось открыть форму: модуль окон ещё не загружен.'); return false; }
    const initialKind = kind === 'channel' ? 'channel' : 'group';
    const shown = win.showModal(
      '<section class="rim-community-create" aria-labelledby="rimCommunityHeading">' +
      '<div class="rim-community-create-kicker">СОЗДАНИЕ СООБЩЕСТВА</div>' +
      '<button class="action-btn rim-community-directory-open" type="button" data-rim-community-directory>Найти публичную группу</button>' +
      '<h2 class="modal-title" id="rimCommunityHeading">' + (initialKind === 'group' ? 'Новая группа' : 'Новый канал') + '</h2>' +
      '<button class="action-btn" type="button" style="width:100%;margin-bottom:12px" data-rim-community-secret-direct>Создать секретный чат с пользователем</button>' +
      '<p class="feature-small">Секретный личный чат создаётся сразу у обоих участников, без подтверждения собеседника.</p>' +
      '<label class="field-label" for="rimCommunityKind">Что создаём</label>' +
      '<select class="field rim-community-select" id="rimCommunityKind"><option value="group" ' + (initialKind === 'group' ? 'selected' : '') + '>Группа</option><option value="channel" ' + (initialKind === 'channel' ? 'selected' : '') + '>Канал</option></select>' +
      '<label class="field-label" for="rimCommunityVisibility">Тип доступа</label>' +
      '<select class="field rim-community-select" id="rimCommunityVisibility"><option value="public">Публичный</option><option value="private" selected>Частный</option><option value="secret">Секретный · E2E</option></select>' +
      '<p class="rim-community-visibility-hint" id="rimCommunityVisibilityHint">Объект закрыт от публичного каталога. Доступ выдаётся участникам или по приглашению.</p>' +
      '<label class="field-label" for="rimCommunityTitle">Название</label><input class="field" id="rimCommunityTitle" maxlength="' + (initialKind === 'group' ? '60' : '80') + '" placeholder="' + (initialKind === 'group' ? 'Название группы' : 'Название канала') + '" autocomplete="off" required>' +
      '<div id="rimCommunityGroupFields" ' + (initialKind === 'group' ? '' : 'hidden') + '><label class="field-label" for="rimCommunityMembers">Участники по username (через запятую, необязательно)</label><input class="field" id="rimCommunityMembers" maxlength="1200" placeholder="username1, username2" autocomplete="off"><label class="rim-community-zladen"><input id="rimCommunityAddZladen" type="checkbox" checked> Добавить Злыдю в группу</label></div>' +
      '<div id="rimCommunityChannelFields" ' + (initialKind === 'channel' ? '' : 'hidden') + '><label class="field-label" for="rimCommunityDescription">Описание канала</label><textarea class="field" id="rimCommunityDescription" maxlength="1000" rows="3" placeholder="О чём этот канал?"></textarea><label class="field-label" for="rimCommunityUsername">Адрес канала (необязательно)</label><input class="field" id="rimCommunityUsername" maxlength="32" placeholder="channel_name" autocomplete="off"></div>' +
      '<label class="field-label" for="rimCommunityAvatar">Аватар (необязательно, до 3 МБ)</label><input class="field" id="rimCommunityAvatar" type="file" accept="image/jpeg,image/png,image/webp,image/gif">' +
      '<div class="rim-community-create-actions"><button class="action-btn" type="button" data-rim-community-cancel>Отмена</button><button class="primary-btn rim-community-submit" type="button" id="rimCommunitySubmit" data-rim-community-submit>' + (initialKind === 'group' ? 'Создать группу' : 'Создать канал') + '</button></div></section>'
    );
    if (shown === false) { safeNotify('Не удалось открыть окно создания: контейнер диалогов недоступен.'); return false; }
    renderKind(); renderVisibility(); return true;
  };
  const submit = async () => {
    const kind = doc?.getElementById?.('rimCommunityKind')?.value || 'group';
    const visibility = doc?.getElementById?.('rimCommunityVisibility')?.value || 'private';
    const title = doc?.getElementById?.('rimCommunityTitle')?.value || '';
    const memberUsernames = String(doc?.getElementById?.('rimCommunityMembers')?.value || '').split(',').map(value => value.trim()).filter(Boolean);
    let zladenWarning = false;
    if (kind === 'group' && visibility !== 'secret' && doc?.getElementById?.('rimCommunityAddZladen')?.checked) {
      try {
        const profile = await container?.get?.('zladenBot')?.getPublicProfile?.();
        const username = profile?.ok ? profile.value?.username : null;
        if (username && client) {
          const lookup = await client.from('profiles').select('id').eq('username', username).maybeSingle();
          if (!lookup.error && lookup.data?.id) memberUsernames.push(username); else zladenWarning = true;
        } else zladenWarning = true;
      } catch (error) { safeLog('warn', 'community.create.zladen_lookup_failed', { message: error instanceof Error ? error.message : String(error) }); zladenWarning = true; }
    }
    const result = await service.create({
      kind, visibility, title, memberUsernames,
      description: doc?.getElementById?.('rimCommunityDescription')?.value || '',
      username: doc?.getElementById?.('rimCommunityUsername')?.value || null,
      avatarFile: doc?.getElementById?.('rimCommunityAvatar')?.files?.[0] || null
    });
    if (!result?.ok) {
      const message = result?.error?.message || 'Не удалось создать сообщество.';
      safeLog('warn', 'community.create.failed', { kind, visibility, message }); safeNotify(message); return result;
    }
    if (visibility === 'secret') safeNotify(kind === 'group' ? 'Секретная группа создана. E2E-шифрование обязательно.' : 'Секретный канал создан. E2E-шифрование обязательно.');
    else safeNotify((kind === 'group' ? 'Группа' : 'Канал') + ' создан' + (kind === 'group' ? 'а.' : '.'));
    // The command adapters own modal closure after a successful server mutation.
    // Keeping closure there prevents the surface and adapter from closing twice.
    if (zladenWarning) safeNotify('Сообщество создано, но профиль Злыди не удалось добавить автоматически.');
    return result;
  };
  const runSubmit = (button = null) => {
    if (submitting) return Promise.resolve(null);
    submitting = true;
    const target = button || doc?.getElementById?.('rimCommunitySubmit');
    const previousText = target?.textContent;
    if (target) {
      target.disabled = true;
      target.setAttribute?.('aria-busy', 'true');
      target.textContent = 'Создаём…';
    }
    return Promise.resolve().then(submit).catch(error => {
      const message = error instanceof Error ? error.message : String(error ?? '');
      safeLog('error', 'community.create.unhandled', { message });
      safeNotify('Не удалось создать сообщество: ' + message);
      return { ok: false, error };
    }).finally(() => {
      submitting = false;
      try {
        if (target?.isConnected) {
          target.disabled = false;
          target.removeAttribute?.('aria-busy');
          target.textContent = previousText;
        }
      } catch (error) {
        safeLog('warn', 'community.create.button_cleanup_failed', { message: error instanceof Error ? error.message : String(error) });
      }
    });
  };
  const onClick = event => {
    const directory = event.target?.closest?.('[data-rim-community-directory]');
    if (directory && modalRoot?.contains?.(directory)) {
      event.preventDefault();
      win.closeModal?.();
      if (typeof win.rimOpenGroupDirectory === 'function') void win.rimOpenGroupDirectory();
      else safeNotify('Каталог групп временно недоступен.');
      return;
    }
    const secretDirect = event.target?.closest?.('[data-rim-community-secret-direct]');
    if (secretDirect && modalRoot?.contains?.(secretDirect)) {
      event.preventDefault();
      win.closeModal?.();
      void win.newSecretDirectChat?.();
      return;
    }
    const cancel = event.target?.closest?.('[data-rim-community-cancel]');
    if (cancel && modalRoot?.contains?.(cancel)) { event.preventDefault(); win.closeModal?.(); return; }
    const button = event.target?.closest?.('[data-rim-community-submit]');
    if (!button || !modalRoot?.contains?.(button) || submitting) return;
    event.preventDefault();
    void runSubmit(button);
  };
  const onChange = event => {
    if (event.target?.id === 'rimCommunityKind') renderKind();
    if (event.target?.id === 'rimCommunityVisibility') renderVisibility();
  };
  modalRoot?.addEventListener?.('click', onClick);
  modalRoot?.addEventListener?.('change', onChange);
  const routes = [
    ['rimOpenCommunityCreate', open],
    ['newGroupChat', () => open('group')],
    ['createChannel', () => open('channel')],
    ['rimCreateCommunity', () => runSubmit()]
  ];
  const previousRoutes = new Map();
  for (const [key, handler] of routes) {
    previousRoutes.set(key, win[key]);
    win[key] = handler;
  }
  lifecycle?.add?.(() => {
    modalRoot?.removeEventListener?.('click', onClick);
    modalRoot?.removeEventListener?.('change', onChange);
    for (const [key, handler] of [...routes].reverse()) {
      if (win[key] !== handler) continue;
      const previous = previousRoutes.get(key);
      if (previous === undefined) delete win[key];
      else win[key] = previous;
    }
  });
  safeLog('info', 'composition.communityCreation.bound', {});
  return { service, open };
}
