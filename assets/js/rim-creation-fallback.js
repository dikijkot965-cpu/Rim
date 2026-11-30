/* RIM Iteration 197 — resilient creation and Feed entrypoint bridge.
 * This small classic script is intentionally independent from the large app bundle.
 * It never writes to Supabase itself: mutations remain owned by application services.
 */
(function () {
  'use strict';
  if (window.__RIM_CREATION_FALLBACK_INSTALLED) return;
  window.__RIM_CREATION_FALLBACK_INSTALLED = true;

  function toast(message) {
    if (typeof window.toast === 'function') window.toast(message);
    else if (typeof window.notify === 'function') window.notify(message);
    else console.warn('[RIM fallback]', message);
  }

  function openCommunity() {
    const open = window.rimOpenCommunityCreate;
    if (typeof open === 'function') {
      try {
        document.getElementById('rimCreateSheet')?.remove();
        const result = open();
        if (result === false) toast('Не удалось открыть форму создания сообщества.');
        return result;
      } catch (error) {
        console.error('[RIM fallback] community form failed', error);
        toast(error?.message || 'Не удалось открыть форму создания.');
        return false;
      }
    }
    toast('Модуль создания ещё загружается. Повторите через несколько секунд.');
    return false;
  }

  // Backup route for the alternative "Ещё" entry. The primary button is handled
  // by index.html before this script and opens the same unified form directly.
  document.addEventListener('click', function (event) {
    const trigger = event.target?.closest?.('[data-rim-fallback-create]');
    if (!trigger) return;
    event.preventDefault();
    event.stopPropagation();
    openCommunity();
  }, true);

  function installMoreEntry() {
    const section = document.getElementById('moreSection');
    if (!section || section.querySelector('[data-rim-fallback-create]')) return;
    const body = section.querySelector('.rim-section-body') || section;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'rim-page-tile';
    tile.setAttribute('data-rim-fallback-create', '');
    const title = document.createElement('b');
    title.textContent = '＋ Создать группу или канал';
    const subtitle = document.createElement('small');
    subtitle.textContent = 'Публичный, частный или секретный режим E2E';
    tile.append(title, subtitle);
    body.prepend(tile);
  }

  installMoreEntry();
  if (typeof MutationObserver === 'function' && document.body) {
    const observer = new MutationObserver(installMoreEntry);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
  }

  // Feed compose is a static DOM surface; make its open action independent from
  // the legacy inline-script listener while preserving the existing draft logic.
  document.addEventListener('click', function (event) {
    const compose = event.target?.closest?.('#rimFeedComposeBtn');
    if (!compose) return;
    const modal = document.getElementById('rimFeedComposeModal');
    if (!modal) {
      toast('Окно публикации не найдено. Обновите страницу.');
      return;
    }
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    const input = document.getElementById('rimFeedComposeText');
    if (input) setTimeout(() => input.focus(), 50);
  }, true);

  // The actual write stays in FeedPostCommandService. This is only a fallback
  // entrypoint if the legacy delegation did not invoke it.
  document.addEventListener('click', function (event) {
    const publish = event.target?.closest?.('#rimFeedPublishBtn');
    if (!publish || event.__RIM_FEED_PUBLISH_HANDLED) return;
    const publisher = window.__RIM_FEED_PUBLISHER;
    if (!publisher || typeof publisher.publishFromComposer !== 'function') {
      toast('Сервис публикации не загрузился. Текст черновика сохранён; обновите страницу.');
      return;
    }
    void publisher.publishFromComposer().catch(error => {
      console.error('[RIM fallback] feed publish failed', error);
      toast(error?.message || 'Не удалось опубликовать запись.');
    });
  }, true);

  console.info('[RIM] Iteration 197 creation fallback installed');
})();
