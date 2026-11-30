/* RIM Iteration 199 — resilient entrypoints for creation and Feed. */
(function () {
  'use strict';
  if (window.__RIM_CREATION_FALLBACK_INSTALLED) return;
  window.__RIM_CREATION_FALLBACK_INSTALLED = true;

  const FEED_POSTS_KEY = 'rim_feed_posts_v1';
  const FEED_DRAFT_KEY = 'rim_feed_draft_v2:';

  function toast(message) {
    if (typeof window.toast === 'function') window.toast(message);
    else if (typeof window.notify === 'function') window.notify(message);
    else console.warn('[RIM fallback]', message);
  }

  function userId() {
    const user = window.currentUser || window.__RIM_LEGACY_CONTEXT?.getUser?.();
    return String(user?.id || user?.user_id || 'guest');
  }

  function draftKey() { return FEED_DRAFT_KEY + userId(); }

  function saveDraft() {
    const text = document.getElementById('rimFeedComposeText');
    if (!text) return;
    const topicIds = [...document.querySelectorAll('[data-feed-compose-topic]:checked')]
      .map(node => String(node.value || '')).slice(0, 8);
    try {
      window.localStorage?.setItem?.(draftKey(), JSON.stringify({
        text: String(text.value || '').slice(0, 8000),
        topicIds,
        updatedAt: Date.now()
      }));
    } catch { /* local storage can be disabled */ }
  }

  function restoreDraft() {
    const text = document.getElementById('rimFeedComposeText');
    if (!text) return;
    try {
      const draft = JSON.parse(window.localStorage?.getItem?.(draftKey()) || 'null');
      if (!draft) return;
      text.value = String(draft.text || '').slice(0, 8000);
      const selected = new Set(Array.isArray(draft.topicIds) ? draft.topicIds.map(String) : []);
      document.querySelectorAll('[data-feed-compose-topic]').forEach(node => {
        node.checked = selected.has(String(node.value));
      });
    } catch { /* ignore invalid local draft */ }
  }

  function openComposer() {
    const modal = document.getElementById('rimFeedComposeModal');
    if (!modal) {
      toast('Окно публикации не найдено. Обновите страницу.');
      return false;
    }
    restoreDraft();
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    const text = document.getElementById('rimFeedComposeText');
    if (text) setTimeout(() => text.focus(), 30);
    return true;
  }

  function closeComposer() {
    const modal = document.getElementById('rimFeedComposeModal');
    if (!modal) return false;
    saveDraft();
    if (modal._pendingPreviewUrl) {
      try { URL.revokeObjectURL(modal._pendingPreviewUrl); } catch { /* ignore */ }
    }
    modal._pendingPreviewUrl = null;
    modal._pendingMedia = null;
    modal._pendingFile = null;
    modal._pendingFiles = [];
    for (const id of ['rimFeedImageInput', 'rimFeedFileInput']) {
      const input = document.getElementById(id);
      if (input) input.value = '';
    }
    document.getElementById('rimFeedComposePreview')?.classList?.add('hidden');
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
    return true;
  }

  function renderLocalFeedFallback() {
    const host = document.getElementById('rimFeedList');
    if (!host) return;
    let posts = [];
    try {
      const value = JSON.parse(window.localStorage?.getItem?.(FEED_POSTS_KEY) || '[]');
      posts = Array.isArray(value) ? value : [];
    } catch { posts = []; }
    host.replaceChildren();
    if (!posts.length) {
      const empty = document.createElement('div');
      empty.className = 'rim-feed-empty muted';
      empty.textContent = 'Пока нет публикаций. Нажмите «Написать», чтобы создать первую.';
      host.append(empty);
      return;
    }
    posts.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    for (const post of posts.slice(0, 50)) {
      const card = document.createElement('article');
      card.className = 'rim-feed-post';
      card.dataset.postId = String(post.id || '');
      const header = document.createElement('div');
      header.className = 'rim-feed-post-header';
      const author = document.createElement('b');
      author.className = 'rim-feed-post-community';
      author.textContent = String(post.author || 'Автор');
      const time = document.createElement('span');
      time.className = 'rim-feed-post-time';
      const timestamp = Number(post.createdAt || 0);
      time.textContent = Number.isFinite(timestamp) && timestamp > 0
        ? new Date(timestamp).toLocaleString()
        : '';
      header.append(author, time);
      const body = document.createElement('div');
      body.className = 'rim-feed-post-body';
      body.style.whiteSpace = 'pre-wrap';
      body.textContent = String(post.text || post.body || '');
      card.append(header, body);
      host.append(card);
    }
  }

  if (typeof window.renderFeedList !== 'function') {
    window.renderFeedList = async function () { renderLocalFeedFallback(); };
  }
  window.rimRenderLocalFeedFallback = renderLocalFeedFallback;

  document.addEventListener('input', event => {
    if (event.target?.id === 'rimFeedComposeText') saveDraft();
  });
  document.addEventListener('change', event => {
    if (event.target?.matches?.('[data-feed-compose-topic]')) saveDraft();
  });

  document.addEventListener('click', event => {
    const open = event.target?.closest?.('#rimFeedComposeBtn');
    if (!open || event.__RIM_FEED_COMPOSE_HANDLED) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openComposer();
  }, true);

  document.addEventListener('click', event => {
    const close = event.target?.closest?.('[data-close-feed-compose]');
    if (!close || event.__RIM_FEED_CLOSE_HANDLED) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeComposer();
  }, true);

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const modal = document.getElementById('rimFeedComposeModal');
    if (!modal || modal.classList.contains('hidden')) return;
    event.preventDefault();
    closeComposer();
  }, true);

  document.addEventListener('click', event => {
    const feedTab = event.target?.closest?.('#tabFeed');
    if (feedTab) setTimeout(() => window.renderFeedList?.(), 0);
  }, true);

  document.addEventListener('click', event => {
    const trigger = event.target?.closest?.('[data-rim-fallback-create]');
    if (!trigger) return;
    event.preventDefault();
    event.stopPropagation();
    const open = window.rimOpenCommunityCreate;
    if (typeof open === 'function') open();
    else toast('Модуль создания ещё загружается. Повторите через несколько секунд.');
  }, true);

  document.addEventListener('click', event => {
    const publish = event.target?.closest?.('#rimFeedPublishBtn');
    if (!publish || event.__RIM_FEED_PUBLISH_HANDLED) return;
    const publisher = window.__RIM_FEED_PUBLISHER;
    if (!publisher || typeof publisher.publishFromComposer !== 'function') {
      toast('Сервис публикации не загрузился. Черновик сохранён; обновите страницу.');
      return;
    }
    void publisher.publishFromComposer().then(result => {
      if (result?.ok) return window.renderFeedList?.();
      return undefined;
    }).catch(error => {
      console.error('[RIM fallback] feed publish failed', error);
      toast(error?.message || 'Не удалось опубликовать запись.');
    });
  }, true);

  console.info('[RIM] Iteration 199 fallback installed');
})();
