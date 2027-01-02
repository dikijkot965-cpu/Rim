import { canPublishToChannel, normalizeChannelPostBody } from '../domain/channel.js';
import { isCommentSwipeReplyGesture, sanitizeChannelMediaUrl } from './channel-feed-input-policy.js';
import { formatWhen } from './channel-feed-formatters.js';
import { escapeHtml, getReactionCategory, sum } from './channel-feed-render-utils.js';
import { getChannelTabFocusIndex, isChannelTabAvailable, normalizeChannelTab, renderChannelTabs } from './channel-tab-policy.js';
import { renderChannelPublicationList } from './channel-publication-renderer.js';
import { renderChannelPostMedia } from './channel-media-renderer.js';
export { isCommentSwipeReplyGesture, sanitizeChannelMediaUrl };

const REACTION_PICKER_EMOJI = '😀 😃 😄 😁 😆 😅 😂 🙂 🙃 😉 😊 🥰 😍 🤩 😘 😋 😜 🤪 🤗 🤔 🫡 😐 😬 🙄 😏 😒 🥹 😔 😴 🤒 🤢 🤮 🥵 🥶 🤯 🥳 😎 🤓 😕 😟 🙁 😮 😲 😳 🥺 😨 😰 😢 😭 😱 😤 😡 😠 🤬 😈 💀 ☠️ 💩 🤡 👻 👽 🤖 🎃 😺 😸 😹 😻 🙈 🙉 🙊 💋 💌 💘 💝 💖 💗 💓 💞 💕 💟 ❣️ 💔 ❤️‍🔥 ❤️‍🩹 ❤️ 🩷 🧡 💛 💚 💙 🩵 💜 🤎 🖤 🩶 🤍 💯 💢 💥 💫 💦 💨 💬 💭 👋 ✋ 👌 🤌 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 🫵 👍 👎 ✊ 👊 👏 🙌 🤲 🙏 💪 🧠 👀 👁️ 👅 👄 🫦 🐶 🐱 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐷 🐸 🐵 🐔 🐧 🦆 🦅 🦉 🐺 🦄 🐝 🦋 🐞 🐢 🐍 🦎 🦖 🐙 🦑 🦀 🐠 🐟 🐬 🐳 🦈 🐘 🦒 🦘 🐎 🐕 🐈 🐇 🐉 🐲 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘️ 🍀 🍃 🍂 🍁 🍄 💐 🌷 🪷 🌹 🌺 🌸 🌼 🌻 🌞 🌝 🌙 🌎 🪐 ⭐ 🌟 ✨ ⚡ ☄️ 🔥 🌪️ 🌈 ☀️ ☁️ 🌧️ ❄️ ☃️ 💧 ☔ 🌊 🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥝 🍅 🍆 🥑 🥦 🥒 🌶️ 🌽 🥕 🧄 🧅 🥔 🍞 🥨 🧀 🥚 🍳 🥞 🧇 🥓 🍔 🍟 🍕 🌮 🌯 🥗 🍝 🍜 🍣 🍱 🥟 🍙 🍚 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍭 🍬 🍫 🍿 🍩 🍪 ☕ 🍵 🧃 🥤 🧋 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🧊 ⚽ 🏀 🏈 ⚾ 🎾 🏐 🏓 🏸 🥅 🎣 🥊 🥋 🛹 🛼 🏆 🥇 🥈 🥉 🏅 🎖️ 🎫 🎟️ 🎪 🎭 🎨 🎵 🎶 🎤 🎧 🎷 🎸 🎹 🎺 🎻 🥁 🎬 🎮 🕹️ 🎲 🧩 🎯 🚗 🚕 🚌 🚓 🚑 🚒 🚲 🛴 🚨 🚦 🛑 ⛵ 🚤 🚢 ✈️ 🛫 🛬 🚁 🚀 🛸 🧳 ⌛ ⏳ ⌚ ⏰ 🔴 🟠 🟡 🟢 🔵 🟣 🟤 ⚫ ⚪ 🟥 🟧 🟨 🟩 🟦 🟪 🟫 🔶 🔷 💠 ☮️ ☯️ ⚜️ ♻️ ✅ ❌ ❗ ❓ 🎉 🎊 🎈 🎁 🧧 🎀 🪄 🧨 🧿 🔮 👑 💎 💍 🏵️ 🪙 💰 💸 💳 📈 📉 📊 🔧 🔨 ⚙️ 🛠️ 🧰 🛡️ ⚔️ 🧪 🧬 🔬 🔭 💉 💊 🩹 🩺 🛏️ 🛋️ 🪑 🚿 🛁 🧴 🧹 🧺 🧻 🧼 🫧 🪥 🧽 📱 💻 🖥️ ⌨️ 🖱️ 📷 📸 📹 📺 💡 🔦 📚 📖 📰 ✉️ 📦 ✏️ 📝 📅 📌 📎 🔒 🔑 🗿'.split(' ');
const REACTION_SEARCH_TERMS = {
  '😀':'улыбка радость', '😂':'смех смешно', '🥰':'любовь влюблённость', '😍':'сердца влюблён', '🤔':'думаю мысль',
  '🥳':'праздник вечеринка', '😎':'круто очки', '😭':'плач грусть', '😡':'злость гнев', '👍':'палец вверх одобрение',
  '👎':'палец вниз неодобрение', '❤️':'сердце любовь', '💔':'разбитое сердце', '🔥':'огонь горячо', '👏':'аплодисменты',
  '🎉':'праздник конфетти', '🎄':'новый год ёлка', '🎁':'подарок', '⭐':'звезда', '✨':'сияние блеск',
  '🐱':'кот кошка', '🐶':'собака пёс', '🌹':'роза цветок', '☀️':'солнце', '❄️':'снег снежинка',
  '🍕':'пицца еда', '☕':'кофе', '⚽':'футбол спорт', '🚀':'ракета космос', '👑':'корона империя'
};





/**
 * Owns the channel full-page feed read model: shell, deferred enrichment and
 * lazy comments. Mutations remain on legacy window entrypoints.
 */
export class ChannelFeedController {
  constructor({
    repository,
    getUser,
    e2eScopeRepository = null,
    e2eRuntime = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null,
    notify = null
  } = {}) {
    this.repository = repository;
    this.getUser = getUser;
    this.e2eScopeRepository = e2eScopeRepository;
    this.e2eRuntime = e2eRuntime;
    this.document = documentRef;
    this.window = windowRef;
    this.e2eMessageHandler = event => this.#onE2EMessage(event);
    this.window?.addEventListener?.('rim:e2e-message', this.e2eMessageHandler);
    this.logger = logger;
    this.notify = notify || ((message) => {
      const fn = this.window?.toast || this.window?.notify || this.window?.notifyMsg;
      if (typeof fn === 'function') fn(String(message ?? 'Неизвестная ошибка'));
      else console.info(String(message ?? 'Неизвестная ошибка'));
    });
    this.requestEpoch = 0;
    this.searchRequestEpoch = 0;
    this.activeChannelId = null;
    this.clickHandler = this.#onClick.bind(this);
    this.submitHandler = this.#onSubmit.bind(this);
    this.changeHandler = this.#onChange.bind(this);
    this.inputHandler = this.#onInput.bind(this);
    this.keydownHandler = this.#onKeydown.bind(this);
    this.commentPointerStart = null;
    this.commentPointerDownHandler = this.#onCommentPointerDown.bind(this);
    this.commentPointerUpHandler = this.#onCommentPointerUp.bind(this);
    this.commentPointerCancelHandler = () => { this.commentPointerStart = null; };
    this.mediaViewerItems = [];
    this.mediaViewerIndex = -1;
    this.mediaViewerReturnFocus = null;
    this.commentDialogReturnFocus = null;
    this.commentDialogPostId = null;
    this.mediaRefreshAttempts = new Map();
    this.mediaErrorHandler = event => this.#onMediaError(event);
    this.window?.addEventListener?.('keydown', this.keydownHandler);
    this.boundRoot = null;
  }

  #say(message) {
    this.notify(message);
  }

  #bindRoot(root) {
    if (this.boundRoot === root) return;
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('submit', this.submitHandler);
    this.boundRoot?.removeEventListener?.('change', this.changeHandler);
    this.boundRoot?.removeEventListener?.('input', this.inputHandler);
    this.boundRoot?.removeEventListener?.('pointerdown', this.commentPointerDownHandler);
    this.boundRoot?.removeEventListener?.('pointerup', this.commentPointerUpHandler);
    this.boundRoot?.removeEventListener?.('pointercancel', this.commentPointerCancelHandler);
    this.boundRoot?.removeEventListener?.('error', this.mediaErrorHandler, true);
    this.boundRoot = root;
    this.boundRoot?.addEventListener?.('click', this.clickHandler);
    this.boundRoot?.addEventListener?.('submit', this.submitHandler);
    this.boundRoot?.addEventListener?.('change', this.changeHandler);
    this.boundRoot?.addEventListener?.('input', this.inputHandler);
    this.boundRoot?.addEventListener?.('pointerdown', this.commentPointerDownHandler, { passive: true });
    this.boundRoot?.addEventListener?.('pointerup', this.commentPointerUpHandler, { passive: true });
    this.boundRoot?.addEventListener?.('pointercancel', this.commentPointerCancelHandler, { passive: true });
    // Storage signed URLs expire. Capture media errors and transparently renew
    // the affected post's URLs instead of leaving a broken attachment forever.
    this.boundRoot?.addEventListener?.('error', this.mediaErrorHandler, true);
  }

  #onMediaError(event) {
    const target = event?.target;
    if (!target || !target.matches?.('img,video,audio,source')) return;
    const mediaContainer = target.closest?.('.rim-cf-post-media');
    const postElement = target.closest?.('[data-rim-post-id]');
    const postId = postElement?.dataset?.rimPostId;
    if (!mediaContainer || !postId) return;
    void this.refreshPostMedia(postId, mediaContainer);
  }

  async refreshPostMedia(postId, mediaContainer) {
    const state = this.feedState;
    const post = state?.posts?.find(item => String(item.id) === String(postId));
    if (!state || !post || !mediaContainer || typeof this.repository?.signPosts !== 'function') return false;
    const key = `${state.channel.id}:${postId}`;
    const attempts = this.mediaRefreshAttempts.get(key) || 0;
    if (attempts >= 2) {
      mediaContainer.innerHTML = '<div class="rim-cf-media-unavailable">Вложение временно недоступно</div>';
      return false;
    }
    this.mediaRefreshAttempts.set(key, attempts + 1);
    const channelId = String(state.channel.id);
    try {
      const result = await this.repository.signPosts([post]);
      if (this.feedState !== state || String(this.activeChannelId) !== channelId || !mediaContainer.isConnected) return false;
      if (!result?.ok) throw result?.error || new Error('Не удалось обновить ссылку на вложение.');
      mediaContainer.innerHTML = renderChannelPostMedia(post)
        || '<div class="rim-cf-media-unavailable">Вложение временно недоступно</div>';
      return true;
    } catch (error) {
      this.logger?.warn?.('channels.feed.media_url.refresh.failed', {
        channelId, postId: String(postId), message: error?.message || String(error)
      });
      if ((this.mediaRefreshAttempts.get(key) || 0) >= 2 && mediaContainer.isConnected) {
        mediaContainer.innerHTML = '<div class="rim-cf-media-unavailable">Вложение временно недоступно</div>';
      }
      return false;
    }
  }

  #closePostPopovers(exceptPost = null, exceptPicker = null) {
    for (const post of this.boundRoot?.querySelectorAll?.('.rim-cf-post') || []) {
      if (post === exceptPost) continue;
      const menu = post.querySelector?.('.rim-cf-post-context');
      const picker = post.querySelector?.('.rim-cf-reaction-picker');
      if (menu) menu.hidden = true;
      if (picker) picker.hidden = true;
      post.querySelector?.('[data-rim-cf-action="toggle-reactions"]')?.setAttribute?.('aria-expanded', 'false');
    }
    if (exceptPost) {
      const menu = exceptPost.querySelector?.('.rim-cf-post-context');
      if (menu && exceptPicker !== menu) menu.hidden = true;
      const picker = exceptPost.querySelector?.('.rim-cf-reaction-picker');
      if (picker && exceptPicker !== picker) picker.hidden = true;
      if (exceptPicker !== picker) exceptPost.querySelector?.('[data-rim-cf-action="toggle-reactions"]')?.setAttribute?.('aria-expanded', 'false');
    }
  }

  #onClick(event) {
    const actionEl = event.target?.closest?.('[data-rim-cf-action]');
    if (!actionEl || !this.boundRoot?.contains?.(actionEl)) {
      const target = event.target;
      if (target?.closest?.('.rim-cf-post-context, .rim-cf-reaction-picker')) return;
      const post = target?.closest?.('.rim-cf-post');
      const viewer = target?.closest?.('.rim-cf-lightbox');
      if (viewer && target === viewer) { this.#closeMediaViewer(); return; }
      if (post && this.boundRoot?.contains?.(post) && !target?.closest?.('button,a,video,audio,input,textarea,form,select')) {
        const menu = post.querySelector?.('.rim-cf-post-context');
        const opening = !!menu?.hidden;
        this.#closePostPopovers(post);
        if (menu) menu.hidden = !opening;
      } else {
        this.#closePostPopovers();
      }
      return;
    }

    const action = actionEl.dataset.rimCfAction;
    const channelId = actionEl.dataset.channelId;
    const postId = actionEl.dataset.postId;
    const pollId = actionEl.dataset.pollId;
    const optionIndex = actionEl.dataset.optionIndex;
    const emoji = actionEl.dataset.emoji;

    if (!['post-menu', 'toggle-reactions', 'filter-reactions', 'emoji-category'].includes(action)) {
      this.#closePostPopovers(actionEl.closest?.('.rim-cf-post') || null);
    }

    switch (action) {
      case 'close':
        this.close();
        break;
      case 'join':
        this.window?.rimJoinChannel?.(channelId);
        break;
      case 'leave':
        this.window?.rimLeaveChannel?.(channelId);
        break;
      case 'profile': {
        if (!this.feedState) break;
        this.feedState.activeTab = 'about';
        const composer = this.boundRoot?.querySelector?.('.rim-cf-composer');
        if (composer) composer.hidden = true;
        const main = this.boundRoot?.querySelector?.('.rim-cf-scroll');
        if (main) main.innerHTML = this.#renderEnrichedFeed(this.feedState);
        break;
      }
      case 'settings':
        if (!this.feedState?.isOwner) { this.#say('Настройки доступны только владельцу канала.'); break; }
        this.window?.rimOpenChannelSettings?.();
        break;
      case 'telegram-bridge-settings':
        if (!this.feedState?.isOwner) { this.#say('Настройки доступны только владельцу канала.'); break; }
        this.window?.rimOpenChannelSettings?.('integrations');
        break;
      case 'search-toggle': {
        const search = this.boundRoot?.querySelector?.('#rimChannelFeedSearch');
        const bar = this.boundRoot?.querySelector?.('.rim-cf-searchbar');
        if (search && bar) {
          const opening = bar.hidden || !bar.classList.contains('is-open');
          bar.hidden = !opening;
          bar.classList.toggle('is-open', opening);
          actionEl.setAttribute('aria-expanded', String(opening));
          if (opening) search.focus?.(); else { search.value = ''; this.#filterFeedPosts(''); }
        }
        break;
      }
      case 'e2e-setup':
        void this.enableE2E();
        break;
      case 'create-poll':
        this.window?.rimCreateChannelPoll?.();
        break;
      case 'publish': {
        const publish = this.window?.rimPublishPost;
        if (typeof publish !== 'function') { this.#say('Публикация недоступна: обработчик не подключён. Обновите страницу.'); break; }
        if (actionEl.dataset.rimPublishing === '1') break;
        actionEl.dataset.rimPublishing = '1'; actionEl.disabled = true;
        Promise.resolve().then(() => publish()).catch(error => {
          this.logger?.error?.('channel.publish.ui.failed', { channelId, message: error?.message || String(error) });
          this.#say('Не удалось опубликовать запись: ' + (error?.message || String(error)));
        }).finally(() => {
          if (actionEl.isConnected) { actionEl.disabled = false; delete actionEl.dataset.rimPublishing; }
        });
        break;
      }
      case 'react':
        this.window?.rimReactChannelPost?.(postId, emoji);
        break;
      case 'react-custom': {
        const picker = actionEl.closest?.('.rim-cf-reaction-picker');
        const input = picker?.querySelector?.('[data-rim-cf-custom-emoji]');
        const value = String(input?.value || '').trim();
        const hasEmoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(value) || /[0-9#*]\uFE0F?\u20E3/u.test(value);
        const validEmoji = value.length <= 16 && hasEmoji && /^[\p{Emoji}\u200D\uFE0F\uFE0E\u20E3]+$/u.test(value);
        if (!validEmoji) { this.#say('Введите эмодзи с клавиатуры.'); input?.focus?.(); break; }
        this.window?.rimReactChannelPost?.(postId, value);
        if (input) input.value = '';
        break;
      }
      case 'open-media':
        this.#openMediaViewer(actionEl.dataset.mediaUrl || '', actionEl.dataset.mediaAlt || 'Медиа канала', actionEl.dataset.mediaType || 'image');
        break;
      case 'close-media':
        this.#closeMediaViewer();
        break;
      case 'media-prev':
        this.#moveMediaViewer(-1);
        break;
      case 'media-next':
        this.#moveMediaViewer(1);
        break;
      case 'toggle-reactions': {
        const post = actionEl.closest?.('.rim-cf-post');
        const picker = post?.querySelector?.('.rim-cf-reaction-picker');
        if (picker) {
          const opening = !!picker.hidden;
          this.#closePostPopovers(post, picker);
          picker.hidden = !opening;
          actionEl.setAttribute('aria-expanded', String(!picker.hidden));
          if (!picker.hidden) {
            const grid = picker.querySelector?.('.rim-cf-emoji-grid');
            if (grid && picker.dataset.ready !== '1') {
              grid.innerHTML = REACTION_PICKER_EMOJI.map(item => {
                const category = getReactionCategory(item);
                const terms = REACTION_SEARCH_TERMS[item] || '';
                return '<button type="button" data-rim-cf-action="react" data-post-id="' + escapeHtml(postId) + '" data-emoji="' + escapeHtml(item) + '" data-emoji-category="' + category + '" data-emoji-search="' + escapeHtml(terms) + '" aria-label="Реакция ' + escapeHtml(item) + (terms ? ', ' + escapeHtml(terms) : '') + '">' + escapeHtml(item) + '</button>';
              }).join('');
              picker.dataset.ready = '1';
            }
            this.#filterReactionChoices(picker);
            // Keep the picker keyboard-neutral: searching is optional, not the default action.
          }
        }
        break;
      }
      case 'filter-reactions': {
        const picker = actionEl.closest?.('.rim-cf-reaction-picker');
        if (picker) this.#filterReactionChoices(picker);
        break;
      }
      case 'emoji-category': {
        const picker = actionEl.closest?.('.rim-cf-reaction-picker');
        if (!picker) break;
        picker.dataset.activeCategory = actionEl.dataset.category || 'all';
        for (const button of picker.querySelectorAll?.('[data-rim-cf-action="emoji-category"]') || []) {
          const active = button === actionEl;
          button.classList.toggle('active', active);
          button.setAttribute('aria-pressed', String(active));
        }
        this.#filterReactionChoices(picker);
        break;
      }
      case 'post-menu': {
        const post = actionEl.closest?.('.rim-cf-post');
        const menu = post?.querySelector?.('.rim-cf-post-context');
        const opening = !!menu?.hidden;
        this.#closePostPopovers(post);
        if (menu) menu.hidden = !opening;
        break;
      }
      case 'copy-post': {
        const post = this.feedState?.posts?.find(item => String(item.id) === String(postId));
        const text = String(post?.body || '').trim();
        if (!text) { this.#say('В публикации нет текста для копирования.'); break; }
        const clipboard = this.window?.navigator?.clipboard;
        if (typeof clipboard?.writeText !== 'function') { this.#say('Буфер обмена недоступен в этом браузере.'); break; }
        Promise.resolve(clipboard.writeText(text)).then(() => this.#say('Текст публикации скопирован.')).catch(() => this.#say('Не удалось скопировать текст публикации.'));
        break;
      }
      case 'forward-post':
        void this.forwardPost(postId);
        break;
      case 'vote':
        this.window?.rimVoteChannelPoll?.(pollId, Number(optionIndex));
        break;
      case 'comments':
        void this.loadComments(actionEl, postId);
        break;
      case 'close-comments':
        this.#closeCommentsDialog();
        break;
      case 'cancel-comment-reply': {
        const form = actionEl.closest?.('.rim-cf-comment-form');
        const target = form?.querySelector?.('[data-rim-cf-reply-target]');
        const preview = form?.querySelector?.('[data-rim-cf-reply-preview]');
        if (target) target.value = '';
        if (preview) { preview.hidden = true; const label = preview.querySelector?.('span'); if (label) label.textContent = ''; }
        break;
      }
      case 'load-older':
        void this.loadOlderPosts(actionEl);
        break;
      case 'tab': {
        if (!this.feedState) break;
        const requestedTab = actionEl.dataset.tab;
        if (!isChannelTabAvailable(requestedTab, { manager: this.feedState.manager })) {
          this.#say('Этот раздел канала недоступен для вашей роли.');
          break;
        }
        this.searchRequestEpoch += 1;
        this.feedState.searchQuery = '';
        this.feedState.activeTab = requestedTab;
        const composer = this.boundRoot?.querySelector?.('.rim-cf-composer');
        if (composer) composer.hidden = requestedTab !== 'posts';
        const main = this.boundRoot?.querySelector?.('.rim-cf-scroll');
        if (main) main.innerHTML = this.#renderEnrichedFeed(this.feedState);
        if (this.feedState.activeTab === 'media' || this.feedState.activeTab === 'links') void this.#ensureAssets();
        if (['members','admins'].includes(this.feedState.activeTab)) void this.#ensureRoster();
        if (this.feedState.activeTab === 'requests') void this.#ensureJoinRequests();
        if (this.feedState.activeTab === 'scheduled') void this.#ensureScheduledPosts();
        if (this.feedState.activeTab === 'audit') void this.#ensureAdminActionLog();
        break;
      }
      case 'review-request':
        void this.reviewJoinRequest(actionEl.dataset.requestId, actionEl.dataset.decision);
        break;
      case 'cancel-scheduled':
        void this.cancelScheduledPost(actionEl.dataset.scheduledId);
        break;
      case 'publish-scheduled':
        void this.publishScheduledPost(actionEl.dataset.scheduledId);
        break;
      case 'moderate-member':
        void this.window?.rimModerateChannel?.(channelId, actionEl.dataset.userId, actionEl.dataset.moderation || 'kick');
        break;
      case 'copy-link': {
        const url = actionEl.dataset.url || '';
        if (url && this.window?.navigator?.clipboard?.writeText) void this.window.navigator.clipboard.writeText(url).then(() => this.#say('Ссылка скопирована.')).catch(() => this.#say(url));
        break;
      }
      case 'pin':
        void this.togglePinnedPost(actionEl, postId);
        break;
      case 'edit-post':
        void this.editPost(postId);
        break;
      case 'delete-post':
        void this.deletePost(postId);
        break;
      case 'share-post':
        void this.sharePost(postId);
        break;
      case 'choose-media':
        this.document?.getElementById?.('rimChannelPostMedia')?.click?.();
        break;
      case 'expand-composer': {
        const dialog = this.boundRoot?.querySelector?.('.rim-cf-compose-dialog');
        const source = this.boundRoot?.querySelector?.('#rimChannelPostBody');
        const target = dialog?.querySelector?.('#rimChannelFullscreenBody');
        if (dialog && source && target) {
          target.value = source.value || '';
          dialog.hidden = false;
          dialog.setAttribute?.('aria-hidden', 'false');
          this.document?.body?.classList?.add?.('rim-cf-compose-open');
          try { target.focus?.({ preventScroll: true }); } catch { target.focus?.(); }
        }
        break;
      }
      case 'close-composer':
        this.#closeComposerDialog();
        break;
      case 'publish-fullscreen': {
        const dialog = actionEl.closest?.('.rim-cf-compose-dialog');
        const source = this.boundRoot?.querySelector?.('#rimChannelPostBody');
        const target = dialog?.querySelector?.('#rimChannelFullscreenBody');
        if (source && target) source.value = target.value;
        this.#closeComposerDialog();
        this.boundRoot?.querySelector?.('[data-rim-cf-action="publish"]')?.click?.();
        break;
      }
      case 'invite':
        void this.window?.rimChannelCreateInvite?.();
        break;
      case 'discussion': {
        const conversationId = this.channel?.discussion_conversation_id;
        if (conversationId) void this.window?.openConversation?.(conversationId);
        break;
      }
      case 'new-post': {
        const composer = this.document?.getElementById?.('rimChannelPostBody');
        composer?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        composer?.focus?.();
        break;
      }
      case 'goto-post': {
        const target = [...(this.document?.querySelectorAll?.('[data-rim-post-id]') || [])]
          .find(node => String(node.dataset.rimPostId) === String(postId));
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        target?.focus?.({ preventScroll: true });
        break;
      }
      default:
        break;
    }
  }

  #onInput(event) {
    const emojiSearch = event.target?.closest?.('[data-rim-emoji-search]');
    if (emojiSearch && this.boundRoot?.contains?.(emojiSearch)) {
      const picker = emojiSearch.closest?.('.rim-cf-reaction-picker');
      if (picker) this.#filterReactionChoices(picker);
      return;
    }
    const input = event.target?.closest?.('#rimChannelFeedSearch');
    if (!input || !this.boundRoot?.contains?.(input)) return;
    void this.#searchFeedPosts(input.value);
  }

  #filterReactionChoices(picker) {
    const term = String(picker?.querySelector?.('[data-rim-emoji-search]')?.value || '').trim().toLocaleLowerCase('ru');
    const category = picker?.dataset?.activeCategory || 'all';
    let visible = 0;
    for (const choice of picker?.querySelectorAll?.('.rim-cf-emoji-grid [data-emoji]') || []) {
      const searchable = (choice.dataset.emoji + ' ' + (choice.dataset.emojiSearch || '')).toLocaleLowerCase('ru');
      const categoryMatch = category === 'all' || choice.dataset.emojiCategory === category;
      const match = categoryMatch && (!term || searchable.includes(term));
      choice.hidden = !match;
      if (match) visible++;
    }
    const status = picker?.querySelector?.('.rim-cf-emoji-results');
    if (status) status.textContent = term || category !== 'all' ? 'Найдено: ' + visible : '';
  }

  async #searchFeedPosts(value) {
    const state = this.feedState;
    if (!state) return;
    const term = String(value || '').trim();
    const epoch = ++this.searchRequestEpoch;
    state.searchQuery = term;
    const list = this.boundRoot?.querySelector?.('.rim-cf-post-list');
    const status = this.boundRoot?.querySelector?.('.rim-cf-search-results');
    if (!list) return;
    const olderButton = this.boundRoot?.querySelector?.('.rim-cf-load-older');
    const endMarker = this.boundRoot?.querySelector?.('.rim-cf-end');
    if (olderButton) olderButton.hidden = !!term;
    if (endMarker) endMarker.hidden = !!term;

    const renderOriginal = () => renderChannelPublicationList({
      posts: state.posts,
      channel: state.channel,
      avatar: state.avatarUrl ? '<img src="' + escapeHtml(state.avatarUrl) + '" alt="" loading="eager">' : '<span>⚜</span>',
      profileById: state.profileById,
      reactions: state.reactions,
      userId: state.userId,
      manager: state.manager,
      joined: state.joined
    });

    if (!term) {
      list.innerHTML = renderOriginal();
      if (status) status.textContent = '';
      return;
    }

    if (term.length < 2 || typeof this.repository.searchPosts !== 'function') {
      list.innerHTML = renderOriginal();
      this.#filterFeedPosts(term);
      return;
    }

    if (status) status.textContent = 'Ищем по публикациям канала…';
    try {
      const result = await this.repository.searchPosts(state.channel.id, term, { limit: 50 });
      if (epoch !== this.searchRequestEpoch || state !== this.feedState || String(this.activeChannelId) !== String(state.channel.id) || !list.isConnected) return;
      if (!result?.ok) throw result?.error || new Error('Поиск публикаций не выполнен.');
      const posts = Array.isArray(result.value) ? result.value : [];
      if (!posts.length) {
        list.innerHTML = '<div class="rim-cf-empty"><b>Ничего не найдено</b><span>Измените поисковый запрос.</span></div>';
        if (status) status.textContent = 'Найдено публикаций: 0';
        return;
      }
      const enrichment = await this.repository.getEnrichment({
        postIds: posts.map(post => post.id),
        authorIds: posts.map(post => post.author_id)
      });
      if (epoch !== this.searchRequestEpoch || state !== this.feedState || String(this.activeChannelId) !== String(state.channel.id) || !list.isConnected) return;
      if (!enrichment?.ok) throw enrichment?.error || new Error('Не удалось загрузить данные найденных публикаций.');
      list.innerHTML = renderChannelPublicationList({
        posts,
        channel: state.channel,
        avatar: state.avatarUrl ? '<img src="' + escapeHtml(state.avatarUrl) + '" alt="" loading="eager">' : '<span>⚜</span>',
        profileById: enrichment.value.profileById,
        reactions: enrichment.value.reactions,
        userId: state.userId,
        manager: state.manager,
        joined: state.joined
      });
      if (status) status.textContent = 'Найдено публикаций: ' + posts.length + (posts.length === 50 ? ' · показаны первые 50' : '');
    } catch (error) {
      if (epoch !== this.searchRequestEpoch || state !== this.feedState || String(this.activeChannelId) !== String(state.channel.id)) return;
      if (status) status.textContent = 'Ошибка поиска. Попробуйте ещё раз.';
      this.logger?.warn?.('channels.search.failed', { message: error?.message || String(error) });
    }
  }

  #filterFeedPosts(value) {
    const term = String(value || '').trim().toLocaleLowerCase('ru');
    const posts = [...(this.boundRoot?.querySelectorAll?.('.rim-cf-post') || [])];
    let visible = 0;
    for (const post of posts) {
      const match = !term || String(post.textContent || '').toLocaleLowerCase('ru').includes(term);
      post.hidden = !match;
      if (match) visible++;
    }
    const status = this.boundRoot?.querySelector?.('.rim-cf-search-results');
    if (status) status.textContent = term ? `Найдено публикаций: ${visible}` : '';
  }

  #onChange(event) {
    const input=event.target?.closest?.('#rimChannelPostMedia');if(!input)return;const label=this.document?.getElementById?.('rimChannelPostMediaName');if(label)label.textContent=input.files?.[0]?input.files[0].name+' · '+(input.files[0].size/1024/1024).toFixed(1)+' МБ':'Можно прикрепить одно изображение до 10 МБ.';
  }

  #onSubmit(event) {
    const form = event.target?.closest?.('.rim-cf-comment-form, .rim-cf-schedule-form');
    if (!form || !this.boundRoot?.contains?.(form)) return;
    event.preventDefault();
    if (form.matches('.rim-cf-schedule-form')) { void this.scheduleFromForm(form); return; }
    void this.#submitComment(form);
  }

  #onCommentPointerDown(event) {
    const comment = event.target?.closest?.('.rim-cf-comment[data-rim-comment-id]');
    if (!comment || !this.boundRoot?.contains?.(comment) || event.target?.closest?.('button,a,input,textarea')) return;
    this.commentPointerStart = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, comment };
  }

  #onCommentPointerUp(event) {
    const start = this.commentPointerStart;
    this.commentPointerStart = null;
    if (!start || !start.comment?.isConnected) return;
    // Ignore pointerup from a second finger/stylus: one gesture must belong
    // to the same pointer from start to finish.
    if (start.pointerId != null && event.pointerId !== start.pointerId) return;
    if (!isCommentSwipeReplyGesture(start, { x: event.clientX, y: event.clientY })) return;
    const comment = start.comment;
    const form = comment.closest?.('.rim-cf-comments-dialog')?.querySelector?.('.rim-cf-comment-form');
    if (!form) return;
    const target = form.querySelector?.('[data-rim-cf-reply-target]');
    const preview = form.querySelector?.('[data-rim-cf-reply-preview]');
    if (target) target.value = String(comment.dataset.rimCommentId || '');
    if (preview) {
      const body = comment.querySelector?.('.rim-cf-comment-body')?.textContent || 'Комментарий';
      const label = preview.querySelector?.('span');
      if (label) label.textContent = 'Ответ на: ' + String(body).trim().slice(0, 140);
      preview.hidden = false;
    }
    const input = form.querySelector?.('input.field');
    try { input?.focus?.({ preventScroll: true }); } catch { input?.focus?.(); }
    comment.classList?.add?.('rim-cf-comment-reply-target');
    this.window?.setTimeout?.(() => comment.classList?.remove?.('rim-cf-comment-reply-target'), 500);
  }

  async #submitComment(form) {
    const user = this.getUser?.();
    const postId = String(form.dataset.postId || '');
    const input = form.querySelector?.('input.field');
    const body = String(input?.value || '').trim();
    const replyToCommentId = String(form.querySelector?.('[data-rim-cf-reply-target]')?.value || '').trim() || null;
    if (!user?.id || !postId || !body) return;
    if (Array.from(body).length > 2000) { this.#say('Комментарий не должен превышать 2000 символов.'); return; }
    const channel = this.feedState?.channel || this.channel;
    if (['required', 'pending'].includes(String(channel?.e2e_mode || '').toLowerCase())) {
      this.#say('Комментарии с открытым текстом отключены для E2E-канала.');
      return;
    }
    if (!(await this.#allowPlaintextChannelOperation(channel, user.id, 'comment'))) return;
    if (String(this.getUser?.()?.id || '') !== String(user.id)
      || String(this.activeChannelId || '') !== String(channel?.id || '')) {
      this.#say('Отправка отменена: аккаунт или канал изменился.');
      return;
    }
    const client = this.repository?.client;
    if (!client) { this.#say('Нет подключения к базе.'); return; }
    const submit = form.querySelector?.('button[type="submit"]');
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    try {
      const { error } = await client.from('channel_post_comments').insert({
        post_id: postId,
        author_id: user.id,
        body,
        reply_to_comment_id: replyToCommentId
      });
      if (error) throw error;
      if (input) input.value = '';
      const target = form.querySelector?.('[data-rim-cf-reply-target]');
      const preview = form.querySelector?.('[data-rim-cf-reply-preview]');
      if (target) target.value = '';
      if (preview) { preview.hidden = true; const label = preview.querySelector?.('span'); if (label) label.textContent = ''; }
      const panel = form.closest?.('.rim-cf-comments-dialog-body');
      const toggle = this.boundRoot?.querySelector?.('.rim-cf-comment-toggle[data-post-id="' + postId.replace(/["\\]/g, '') + '"]');
      const result = await this.repository.getComments(postId);
      if (result?.ok && panel?.isConnected && this.commentDialogPostId === postId) {
        panel.innerHTML = (result.value.comments.length ? this.#renderCommentRows(result.value.comments, result.value.profileById) : '<div class="rim-cf-comments-empty">Комментариев пока нет.</div>') + this.#renderCommentForm(postId);
        if (toggle) {
          toggle.dataset.commentCount = String(result.value.comments.length);
          toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 8v5.5a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-6.5A2.5 2.5 0 0 1 4 11V5.5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg><span>Комментарии</span><b>' + result.value.comments.length + '</b>';
        }
      }
      this.#say(replyToCommentId ? 'Ответ добавлен.' : 'Комментарий добавлен.');
    } catch (error) {
      this.logger?.warn?.('channels.comments.insert.failed', { postId, message: error?.message || String(error) });
      this.#say('Не удалось отправить комментарий: ' + (error?.message || 'ошибка сервера'));
    } finally {
      if (submit?.isConnected) submit.disabled = false;
    }
  }

  #renderCommentRows(comments, profileById = {}) {
    const byId = new Map((comments || []).map(row => [String(row.id), row]));
    return (comments || []).map(row => {
      const profile = profileById[String(row.author_id)] || {};
      const name = escapeHtml(profile.display_name || profile.username || 'Участник');
      const parent = row.reply_to_comment_id ? byId.get(String(row.reply_to_comment_id)) : null;
      const reply = row.reply_to_comment_id
        ? '<div class="rim-cf-comment-reply-preview">↪ ' + escapeHtml(parent?.body || 'Ответ на комментарий') + '</div>'
        : '';
      return '<article class="rim-cf-comment" data-rim-comment-id="' + escapeHtml(row.id) + '">' + reply +
        '<div class="rim-cf-comment-body"><b>' + name + '</b><div>' + escapeHtml(row.body) + '</div><small class="rim-update-muted">' + formatWhen(row.created_at) + '</small></div></article>';
    }).join('');
  }

  #computeFlags(channel, membership, userId) {
    const role = membership?.role || '';
    const isOwner = String(channel.owner_id) === String(userId);
    // Channel privileges are channel-scoped. Global RIM ownership must not
    // silently grant administration rights over every user's channel.
    const manager = isOwner || role === 'admin';
    const canPost = canPublishToChannel({ role, isOwner });
    const joined = !!membership;
    return { role, isOwner, isAdmin: role === 'admin', manager, canPost, joined };
  }

  #renderShell({ channel, posts, avatarUrl, joined, manager, isOwner = false, canPost, memberCount = 0, managerCount = 0 }) {
    const e2eActive = channel.e2e_mode === 'required' || channel.e2e_mode === 'pending';
    const avatar = avatarUrl
      ? `<img src="${escapeHtml(avatarUrl)}" alt="" loading="eager">`
      : '<span>⚜</span>';
    const e2ePending = channel.e2e_mode === 'pending';
    const composerHtml = canPost ? `<section class="rim-cf-composer" aria-label="Новая публикация">
      <div class="rim-cf-composer-row">
        ${e2eActive ? '' : '<button type="button" class="rim-cf-composer-tool" data-rim-cf-action="choose-media" aria-label="Прикрепить фото"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.5" cy="9" r="1.5" fill="currentColor"/><path d="m4 17 5-5 3 3 3-4 5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'}
        <textarea id="rimChannelPostBody" class="field" rows="1" maxlength="8000" aria-label="Текст публикации" placeholder="${e2ePending ? 'Завершите настройку E2E…' : 'Сообщение каналу…'}" ${e2ePending ? 'disabled' : ''}></textarea>
        ${e2eActive ? '' : '<button type="button" class="rim-cf-composer-tool" data-rim-cf-action="create-poll" aria-label="Создать опрос"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 8h8M8 12h5M8 16h8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'}
        <button type="button" class="rim-cf-composer-tool rim-cf-composer-expand" data-rim-cf-action="expand-composer" aria-label="Открыть полноэкранный редактор" title="Развернуть редактор"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button type="button" class="primary-btn rim-cf-composer-send" data-rim-cf-action="publish" aria-label="Опубликовать" ${e2ePending ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 21 3l-5.8 18-3.1-7.1L3 11.5Zm9.1 2.4L21 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <input id="rimChannelPostMedia" class="rim-cf-media-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
      <div class="rim-cf-media-hint" id="rimChannelPostMediaName" aria-live="polite"></div>
    </section>` : '';
    const managerPanelHtml = manager ? [
      '<section class="rim-cf-admin-panel" hidden><div class="rim-cf-admin-title"><div><span>УПРАВЛЕНИЕ КАНАЛОМ</span><h3>Панель администратора</h3></div>',
      isOwner ? '<button type="button" class="rim-cf-settings-round" data-rim-cf-action="settings">⚙</button>' : '',
      '</div><div class="rim-cf-admin-grid"><button type="button" data-rim-cf-action="tab" data-tab="about"><b>' + memberCount.toLocaleString("ru-RU") + '</b><span>Подписчики</span></button><button type="button" data-rim-cf-action="tab" data-tab="admins"><b>' + managerCount.toLocaleString("ru-RU") + '</b><span>Админ-команда</span></button></div><div class="rim-cf-admin-actions">',
      '<button type="button" data-rim-cf-action="new-post">＋ Новая публикация</button><button type="button" data-rim-cf-action="invite">↗ Пригласить</button>',
      channel.discussion_conversation_id ? '<button type="button" data-rim-cf-action="discussion">Обсуждение</button>' : '',
      e2eActive ? '' : '<button type="button" data-rim-cf-action="create-poll">▤ Создать опрос</button>',
      isOwner ? '<button type="button" data-rim-cf-action="settings">Настройки канала</button><button type="button" data-rim-cf-action="telegram-bridge-settings">Связь с Telegram</button>' : '',
      '</div></section>'
    ].join('') : '';
    const postsHtml = (posts || []).map(post => `<article class="rim-cf-post" data-rim-post-id="${escapeHtml(post.id)}" aria-label="Публикация канала">
      <div class="rim-cf-post-topline"><span class="rim-cf-post-channel-label">${escapeHtml(channel.title)}</span></div>
      ${renderChannelPostMedia(post)}
      <div class="rim-cf-post-body">${escapeHtml(post.body || '')}</div>
      <div class="rim-cf-post-meta"><time datetime="${escapeHtml(post.created_at || '')}">${formatWhen(post.created_at)}</time></div>
    </article>`).join('') || '<div class="rim-cf-empty"><b>Пока здесь тихо</b><span>Загружаем публикации канала…</span></div>';
    return `<header class="rim-cf-head">
      <button class="rim-cf-back" type="button" data-rim-cf-action="close" aria-label="Назад"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <button class="rim-cf-profile-trigger" type="button" data-rim-cf-action="profile" aria-label="Открыть информацию о канале">
        <span class="rim-cf-head-avatar">${avatar}</span>
        <span class="rim-cf-head-copy"><h2>${escapeHtml(channel.title)}</h2><p>${memberCount.toLocaleString('ru-RU')} подписчиков${channel.username ? ' · @' + escapeHtml(channel.username) : ''}${manager ? ' · команда: ' + managerCount.toLocaleString('ru-RU') : ''}</p></span>
      </button>
      <button class="rim-cf-head-action rim-cf-search-trigger" type="button" data-rim-cf-action="search-toggle" aria-label="Поиск по публикациям" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4.2 4.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
      ${isOwner ? '<button class="rim-cf-head-action" type="button" data-rim-cf-action="settings" aria-label="Настройки"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Zm0-5.2 1 .2.7 2.3a7 7 0 0 1 1.7.7l2.1-1 1.5 1.5-1 2.1c.3.5.6 1.1.7 1.7l2.3.7.2 1-.2 1-2.3.7a7 7 0 0 1-.7 1.7l1 2.1-1.5 1.5-2.1-1a7 7 0 0 1-1.7.7l-.7 2.3-1 .2-1-.2-.7-2.3a7 7 0 0 1-1.7-.7l-2.1 1L5 18.7l1-2.1a7 7 0 0 1-.7-1.7L3 14.2l-.2-1 .2-1 2.3-.7c.1-.6.4-1.2.7-1.7L5 7.7l1.5-1.5 2.1 1c.5-.3 1.1-.6 1.7-.7L11 4l1-.2Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg></button>' : ''}
    </header>
    <main class="rim-cf-scroll${canPost ? ' rim-cf-has-composer' : ''}">
      <div class="rim-cf-searchbar" hidden><label for="rimChannelFeedSearch">Поиск по публикациям</label><input id="rimChannelFeedSearch" type="search" autocomplete="off" placeholder="Поиск в канале…"><span class="rim-cf-search-results" aria-live="polite"></span></div>
      ${managerPanelHtml}
      <div class="rim-cf-feed-state rim-update-muted" role="status">Загружаем публикации и информацию…</div>
      <div class="rim-cf-post-list">${postsHtml}</div>
    </main>
    ${composerHtml}`;
  }

  #renderEnrichedFeed(state) {
    const { channel, posts = [], polls = [], reactions = [], votes = [], profileById = {}, userId, joined, isOwner = false, manager, canPost, hasMorePosts = false, pinnedPosts = [], memberCount = 0, managerCount = 0, profileDetails = {}, assets = { media: [], links: [] } } = state;
    const id = escapeHtml(channel.id);
    const e2eActive = channel.e2e_mode === 'required' || channel.e2e_mode === 'pending';
    const active = normalizeChannelTab(state.activeTab, { manager });
    const tabHtml = renderChannelTabs({ activeTab: active, manager });
    const pinnedHtml = pinnedPosts.length ? `<section class="rim-cf-pinned-list"><div class="rim-cf-pinned-title">📌 Закреплённые публикации</div>${pinnedPosts.map(post => `<div class="rim-cf-pinned-item"><button class="rim-cf-pinned-jump" type="button" data-rim-cf-action="goto-post" data-post-id="${escapeHtml(post.id)}">${escapeHtml(post.body || 'Медиа-публикация')}</button>${manager ? `<button class="action-btn" type="button" data-rim-cf-action="pin" data-post-id="${escapeHtml(post.id)}">Открепить</button>` : ''}</div>`).join('')}</section>` : '';
    const votesByPoll = new Map();
    for (const vote of votes) { const key=String(vote.poll_id); if(!votesByPoll.has(key)) votesByPoll.set(key,[]); votesByPoll.get(key).push(vote); }
    const pollHtml = polls.map(poll => {
      const pv=votesByPoll.get(String(poll.id))||[]; const own=pv.find(v=>String(v.user_id)===String(userId)); const total=pv.length;
      const options=(poll.options||[]).map((opt,index)=>{const count=pv.filter(v=>Number(v.option_index)===index).length;const pct=total?Math.round(count*100/total):0;return `<button class="rim-cf-poll-option ${own&&Number(own.option_index)===index?'selected':''}" type="button" ${poll.is_closed||own||e2eActive?'disabled':''} data-rim-cf-action="vote" data-poll-id="${escapeHtml(poll.id)}" data-option-index="${index}"><span class="grow">${escapeHtml(opt)}</span><b>${count}</b><span class="rim-update-muted">${pct}%</span></button>`}).join('');
      return `<section class="rim-cf-poll"><div class="rim-update-muted">ОПРОС · ${total} голосов ${poll.is_closed?'· закрыт':''}</div><h3>${escapeHtml(poll.question)}</h3>${options}<div class="rim-update-muted">${own?'Ваш голос учтён':poll.is_closed?'Голосование закрыто':'Выберите вариант'}</div></section>`;
    }).join('');
    const postsHtml = renderChannelPublicationList({ posts, channel, profileById, reactions, userId, manager, joined });
    const searchBar = `<div class="rim-cf-searchbar" hidden><label for="rimChannelFeedSearch">Поиск по публикациям</label><input id="rimChannelFeedSearch" type="search" autocomplete="off" placeholder="Поиск в канале…"><span class="rim-cf-search-results" aria-live="polite"></span></div>`;
    const managerPanel = manager ? `<section class="rim-cf-admin-panel"><div class="rim-cf-admin-title"><div><span>УПРАВЛЕНИЕ КАНАЛОМ</span><h3>Панель администратора</h3></div>${isOwner?'<button type="button" class="rim-cf-settings-round" data-rim-cf-action="settings" aria-label="Настройки канала">⚙</button>':''}</div><div class="rim-cf-admin-grid"><button type="button" data-rim-cf-action="tab" data-tab="members"><b>${Number(memberCount).toLocaleString('ru-RU')}</b><span>Подписчики</span></button><button type="button" data-rim-cf-action="tab" data-tab="admins"><b>${Number(managerCount).toLocaleString('ru-RU')}</b><span>Админ-команда</span></button><button type="button" data-rim-cf-action="tab" data-tab="requests"><b>${profileDetails.pendingCount==null?'—':Number(profileDetails.pendingCount).toLocaleString('ru-RU')}</b><span>Заявки</span></button><button type="button" data-rim-cf-action="tab" data-tab="scheduled"><b>${profileDetails.scheduledCount==null?'—':Number(profileDetails.scheduledCount).toLocaleString('ru-RU')}</b><span>Отложенные</span></button></div><div class="rim-cf-admin-actions"><button type="button" data-rim-cf-action="new-post">＋ Новая публикация</button><button type="button" data-rim-cf-action="invite">↗ Пригласить</button>${channel.discussion_conversation_id?'<button type="button" data-rim-cf-action="discussion">Обсуждение</button>':''}${e2eActive?'':'<button type="button" data-rim-cf-action="create-poll">▤ Создать опрос</button>'}${isOwner?'<button type="button" data-rim-cf-action="settings">Настройки канала</button><button type="button" data-rim-cf-action="telegram-bridge-settings">Связь с Telegram</button>':''}</div></section>` : '';
    const profileDetailsHtml = `<section class="rim-cf-info-card"><h3>Информация</h3><p>${escapeHtml(channel.description||'Описание канала пока не добавлено.')}</p>${channel.username?`<div class="rim-cf-link-row"><span>Публичная ссылка</span><b>@${escapeHtml(channel.username)}</b><button type="button" data-rim-cf-action="copy-link" data-url="${escapeHtml('@'+channel.username)}">Копировать</button></div>`:''}<div class="rim-cf-info-stats"><div><b>${Number(memberCount).toLocaleString('ru-RU')}</b><span>Подписчики</span></div><div><b>${Number(managerCount).toLocaleString('ru-RU')}</b><span>Админ-команда</span></div><div><b>${Number(posts.length).toLocaleString('ru-RU')}</b><span>В ленте</span></div></div><div class="rim-cf-info-navigation"><span>Разделы канала</span><p>Медиафайлы, ссылки и дополнительные разделы находятся здесь.</p></div>${channel.discussion_conversation_id?'<button class="rim-cf-wide-action" type="button" data-rim-cf-action="discussion">Открыть обсуждение</button>':''}${isOwner?'<button class="rim-cf-wide-action rim-cf-telegram-link" type="button" data-rim-cf-action="telegram-bridge-settings">Настроить связь с Telegram ↔ RIM</button>':''}</section>`;
    let content = '';
    const e2ePending = channel.e2e_mode === 'pending';
    const e2eActionHtml = channel.is_public === false && manager ? `<div class="rim-cf-e2e-banner"><span>Защита канала</span><button type="button" class="rim-cf-hero-secondary" data-rim-cf-action="e2e-setup">${channel.e2e_mode === 'required' ? 'Проверить E2E' : channel.e2e_mode === 'pending' ? 'Завершить настройку E2E' : 'Включить E2E'}</button></div>` : '';
    const composerHtml = canPost ? `<section class="rim-cf-composer" aria-label="Новая публикация">
      <div class="rim-cf-composer-row">
        ${e2eActive ? '' : '<button type="button" class="rim-cf-composer-tool" data-rim-cf-action="choose-media" aria-label="Прикрепить фото"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.5" cy="9" r="1.5" fill="currentColor"/><path d="m4 17 5-5 3 3 3-4 5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'}
        <textarea id="rimChannelPostBody" class="field" rows="1" maxlength="8000" aria-label="Текст публикации" placeholder="${e2ePending ? 'Завершите настройку E2E…' : 'Сообщение каналу…'}" ${e2ePending ? 'disabled' : ''}></textarea>
        ${e2eActive ? '' : '<button type="button" class="rim-cf-composer-tool" data-rim-cf-action="create-poll" aria-label="Создать опрос"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5zM8 8h8M8 12h5M8 16h8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'}
        <button type="button" class="primary-btn rim-cf-composer-send" data-rim-cf-action="publish" aria-label="Опубликовать" ${e2ePending ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 21 3l-5.8 18-3.1-7.1L3 11.5Zm9.1 2.4L21 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <input id="rimChannelPostMedia" class="rim-cf-media-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
      <div class="rim-cf-media-hint" id="rimChannelPostMediaName" aria-live="polite"></div>
    </section>` : '';
    if (active === 'posts') content = `${e2eActionHtml}${pinnedHtml}${pollHtml}<div class="rim-cf-section-heading"><h3>Публикации</h3><span>${posts.length} загружено</span></div><div class="rim-cf-post-list">${postsHtml}</div>${hasMorePosts?'<button class="action-btn rim-cf-load-older" type="button" data-rim-cf-action="load-older">Показать более ранние публикации</button>':''}${composerHtml}`;
    else if (active === 'media') content = `<div class="rim-cf-section-heading"><h3>Медиа</h3><span>${assets.media?.length||0}</span></div>${assets.loading?'<div class="rim-cf-empty">Загружаем медиа…</div>':assets.media?.length?`<div class="rim-cf-media-grid">${assets.media.map(item=>{const url=sanitizeChannelMediaUrl(item.media_url);if(!url)return '';const safeUrl=escapeHtml(url);const video=String(item.mime_type||'').toLowerCase().startsWith('video/')||['video','animation','video_note'].includes(String(item.kind||''));const media=video?`<video src="${safeUrl}" muted playsinline preload="metadata"></video><i>▶</i>`:`<img src="${safeUrl}" alt="Медиа канала" loading="lazy">`;return `<button type="button" class="rim-cf-media-tile" data-rim-cf-action="open-media" data-media-url="${safeUrl}" data-media-alt="Медиа канала" data-media-type="${video?'video':'image'}">${media}<span>${formatWhen(item.created_at)}</span></button>`}).filter(Boolean).join('')}</div>`:'<div class="rim-cf-empty"><b>Медиа пока нет</b><span>Фотографии и видео из публикаций будут собираться здесь.</span></div>'}`;
    else if (active === 'links') content = `<div class="rim-cf-section-heading"><h3>Ссылки</h3><span>${assets.links?.length||0}</span></div>${assets.links?.length?assets.links.map(link=>`<div class="rim-cf-link-card"><div><b>${escapeHtml(link.url)}</b><small>${formatWhen(link.created_at)}</small></div><button type="button" data-rim-cf-action="copy-link" data-url="${escapeHtml(link.url)}">Копировать</button><button type="button" data-rim-cf-action="goto-post" data-post-id="${escapeHtml(link.postId)}">Пост</button></div>`).join(''):'<div class="rim-cf-empty"><b>Ссылок пока нет</b><span>Ссылки из публикаций появятся в этом разделе автоматически.</span></div>'}`;
    else if (active === 'about') content = profileDetailsHtml;
    else if (active === 'management') content = manager ? '<div class="rim-cf-management-hint">Инструменты владельца и администраторов канала.</div>' : profileDetailsHtml;
    else if (active === 'stats') {
      const dailyRows = Array.isArray(profileDetails.dailyStats) ? [...profileDetails.dailyStats].sort((a, b) => new Date(a.stat_date || a.date || a.day || a.created_at || 0) - new Date(b.stat_date || b.date || b.day || b.created_at || 0)).slice(-30) : [];
      const maxViews = Math.max(1, ...dailyRows.map(row => Number(row.views_count) || 0));
      const bars = dailyRows.map(row => {
        const views = Math.max(0, Number(row.views_count) || 0);
        const dateValue = row.stat_date || row.date || row.day || row.created_at;
        const date = dateValue ? new Date(dateValue) : null;
        const label = date && Number.isFinite(date.getTime()) ? date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) : '—';
        const height = Math.max(3, Math.round(views / maxViews * 100));
        return `<div class="rim-cf-stats-bar" title="${escapeHtml(label)} · ${views.toLocaleString('ru-RU')} просмотров"><i style="height:${height}%"></i><span>${escapeHtml(label)}</span></div>`;
      }).join('');
      const analyticsError = String(profileDetails.analyticsError || '').trim();
      const metricsHtml = analyticsError
        ? `<div class="rim-cf-empty"><b>Статистика временно недоступна</b><span>${escapeHtml(analyticsError)}</span></div>`
        : `<div class="rim-cf-metric-grid">${this.#metric('Просмотры',sum(profileDetails.dailyStats,'views_count'))}${this.#metric('Новые подписки',sum(profileDetails.dailyStats,'subscribers_count'))}${this.#metric('Публикации',sum(profileDetails.dailyStats,'posts_count'))}${this.#metric('Реакции',sum(profileDetails.dailyStats,'reactions_count'))}</div>`;
      const chartHtml = analyticsError ? '' : `<section class="rim-cf-stats-chart-card"><h4>Просмотры по дням</h4>${bars ? `<div class="rim-cf-stats-chart">${bars}</div>` : '<div class="rim-cf-empty">Ежедневные агрегаты ещё не накоплены.</div>'}</section><p class="rim-cf-stats-footnote">Показатели основаны на сохранённых дневных агрегатах. Если сбор статистики ещё не запускался, нулевые значения не означают отсутствие просмотров.</p>`;
      content = manager ? `<section class="rim-cf-admin-metrics rim-cf-stats-page"><div class="rim-cf-stats-heading"><div><span>АНАЛИТИКА КАНАЛА</span><h3>Статистика</h3><p>Сводные показатели по сохранённым дневным агрегатам за последние 30 дней.</p></div></div>${metricsHtml}${chartHtml}</section>` : profileDetailsHtml;
    }
    else if (active === 'members' || active === 'admins') { const rows=(state.roster||[]).filter(row=>active==='members'||['owner','admin','moderator'].includes(String(row.role||'').toLowerCase())); content=manager?`<section class="rim-cf-info-card"><h3>${active==='admins'?'Админ-команда канала':'Подписчики канала'}</h3><p>${state.rosterLoading?'Загружаем список…':state.rosterError?'Не удалось загрузить список участников. Проверьте права доступа.':`${rows.length} записей загружено`}</p>${rows.map(row=>{const profile=row.profile||{};const name=escapeHtml(profile.display_name||profile.username||'Участник');const role=escapeHtml(row.role||'subscriber');const avatar=profile.avatar_url?`<img src="${escapeHtml(profile.avatar_url)}" alt="">`:'<span>◉</span>';return `<div class="rim-cf-member-row"><div class="rim-cf-member-avatar">${avatar}</div><div class="rim-cf-member-copy"><b>${name}</b><small>${role} · ${formatWhen(row.joined_at)}</small></div>${String(row.user_id)!==String(channel.owner_id)&&String(row.user_id)!==String(userId)?`<button type="button" data-rim-cf-action="moderate-member" data-channel-id="${id}" data-user-id="${escapeHtml(row.user_id)}" data-moderation="kick">Удалить</button>`:''}</div>`}).join('')||'<div class="rim-cf-empty">Список пуст или недоступен.</div>'}</section>`:profileDetailsHtml; }
    else if (active === 'requests') { const rows=state.joinRequests||[]; content=manager?`<section class="rim-cf-info-card"><div class="rim-cf-section-heading"><h3>Заявки на вступление</h3><span>${state.requestsLoading?'Загрузка…':rows.length}</span></div>${state.requestsError?'<div class="rim-cf-empty">Не удалось загрузить заявки. Проверьте права доступа.</div>':rows.map(row=>{const profile=row.profile||{};return `<div class="rim-cf-member-row"><div class="rim-cf-member-avatar">${profile.avatar_url?`<img src="${escapeHtml(profile.avatar_url)}" alt="">`:'<span>◉</span>'}</div><div class="rim-cf-member-copy"><b>${escapeHtml(profile.display_name||profile.username||'Участник')}</b><small>${escapeHtml(row.message||'Без комментария')} · ${formatWhen(row.created_at)}</small></div><button type="button" data-rim-cf-action="review-request" data-request-id="${escapeHtml(row.id)}" data-decision="approved">Принять</button><button type="button" data-rim-cf-action="review-request" data-request-id="${escapeHtml(row.id)}" data-decision="rejected">Отклонить</button></div>`}).join('')||'<div class="rim-cf-empty"><b>Новых заявок нет</b></div>'}</section>`:profileDetailsHtml; }
    else if (active === 'audit') { const rows=state.adminActionLog||[]; content=manager?`<section class="rim-cf-info-card"><div class="rim-cf-section-heading"><h3>Журнал действий</h3><span>${state.auditLoading?'Загрузка…':rows.length}</span></div>${state.auditError?'<div class="rim-cf-empty">Не удалось загрузить журнал.</div>':rows.map(row=>{const profile=row.profile||{};return `<article class="rim-cf-audit-row"><div><b>${escapeHtml(profile.display_name||profile.username||'Администратор')}</b><span>${escapeHtml(row.action)}</span></div><small>${escapeHtml(row.target_type||'—')} ${escapeHtml(row.target_id||'')} · ${formatWhen(row.created_at)}</small></article>`}).join('')||'<div class="rim-cf-empty">Действий пока нет.</div>'}</section>`:profileDetailsHtml; }
    else if (active === 'scheduled') { const rows=state.scheduledPosts||[]; content=manager?`<section class="rim-cf-info-card"><div class="rim-cf-section-heading"><h3>Отложенные публикации</h3><span>${rows.length}</span></div><form class="rim-cf-schedule-form"><textarea class="field" name="body" maxlength="10000" rows="3" placeholder="Текст публикации" required></textarea><label class="field-label">Дата и время публикации</label><input class="field" type="datetime-local" name="scheduled_at" required><button class="primary-btn rim-cf-wide-action" type="submit">Запланировать публикацию</button></form>${state.scheduledError?'<div class="rim-cf-empty">Не удалось загрузить расписание.</div>':''}${rows.map(row=>`<div class="rim-cf-scheduled-row"><div><b>${escapeHtml(row.body||'Медиа-публикация')}</b><small>${formatWhen(row.scheduled_at)}</small></div><button type="button" data-rim-cf-action="publish-scheduled" data-scheduled-id="${escapeHtml(row.id)}">Опубликовать сейчас</button><button type="button" data-rim-cf-action="cancel-scheduled" data-scheduled-id="${escapeHtml(row.id)}">Отменить</button></div>`).join('')||'<div class="rim-cf-empty">Отложенных публикаций пока нет.</div>'}</section>`:profileDetailsHtml; }
    const sectionTabs = active === 'posts' ? '' : tabHtml;
    const managerPanelMarkup = manager && active === 'management' ? `<div class="rim-cf-admin-panel-host" data-active-tab="${active}">${managerPanel}</div>` : '';
    return `${searchBar}${sectionTabs}${managerPanelMarkup}<section class="rim-cf-tab-content" id="rimChannelTabPanel" role="tabpanel" tabindex="-1" aria-label="${escapeHtml(active)}">${content}</section><div class="rim-cf-compose-dialog" hidden aria-hidden="true" role="dialog" aria-modal="true" aria-labelledby="rimCfComposeTitle"><section class="rim-cf-compose-window"><header><div><h3 id="rimCfComposeTitle">Новая публикация</h3><p>Полноэкранный редактор канала</p></div><button type="button" data-rim-cf-action="close-composer" aria-label="Закрыть редактор">×</button></header><textarea id="rimChannelFullscreenBody" maxlength="8000" aria-label="Текст публикации" placeholder="Сообщение каналу…"></textarea><footer><button type="button" class="rim-cf-compose-attach" data-rim-cf-action="choose-media">Прикрепить медиа</button><button type="button" class="rim-cf-compose-send" data-rim-cf-action="publish-fullscreen">Опубликовать</button></footer></section></div><div class="rim-cf-lightbox" hidden aria-hidden="true" role="dialog" aria-modal="true" aria-label="Просмотр медиа"><button type="button" class="rim-cf-lightbox-close" data-rim-cf-action="close-media" aria-label="Закрыть">×</button><button type="button" class="rim-cf-lightbox-nav is-prev" data-rim-cf-action="media-prev" aria-label="Предыдущее медиа">‹</button><figure><img class="rim-cf-lightbox-image" alt=""><video class="rim-cf-lightbox-video" controls playsinline preload="metadata" hidden></video><figcaption class="rim-cf-lightbox-caption"></figcaption><span class="rim-cf-lightbox-count"></span></figure><button type="button" class="rim-cf-lightbox-nav is-next" data-rim-cf-action="media-next" aria-label="Следующее медиа">›</button></div><div class="rim-cf-comments-dialog" hidden aria-hidden="true" role="dialog" aria-modal="true" aria-labelledby="rimCfCommentsTitle"><div class="rim-cf-comments-backdrop" data-rim-cf-action="close-comments" aria-hidden="true"></div><section class="rim-cf-comments-window"><header><div><h3 id="rimCfCommentsTitle">Комментарии</h3><p data-rim-cf-comments-post-title></p></div><button type="button" class="rim-cf-comments-close" data-rim-cf-action="close-comments" aria-label="Закрыть">×</button></header><div class="rim-cf-comments-dialog-body" data-rim-cf-comments-body></div></section></div>`;
  }


  #openMediaViewer(url, alt = 'Медиа канала', type = 'image') {
    const source = sanitizeChannelMediaUrl(url);
    if (!source) return;
    const viewer = this.boundRoot?.querySelector?.('.rim-cf-lightbox');
    if (!viewer) return;
    const mediaNodes = [...(this.boundRoot?.querySelectorAll?.('.rim-cf-post-image, .rim-cf-post-video, .rim-cf-media-tile img, .rim-cf-media-tile video') || [])];
    const items = mediaNodes.map(node => ({
      url: sanitizeChannelMediaUrl(node.currentSrc || node.src || node.getAttribute?.('src') || ''),
      alt: node.alt || node.closest?.('[data-media-alt]')?.dataset?.mediaAlt || 'Медиа канала',
      type: String(node.tagName || '').toLowerCase() === 'video' ? 'video' : 'image'
    })).filter(item => item.url);
    const existing = items.findIndex(item => item.url === source);
    this.mediaViewerReturnFocus = this.document?.activeElement || null;
    this.mediaViewerItems = items.length ? items : [{ url: source, alt, type }];
    if (existing < 0) this.mediaViewerItems.push({ url: source, alt, type });
    this.mediaViewerIndex = existing < 0 ? this.mediaViewerItems.length - 1 : existing;
    this.#renderMediaViewer();
    viewer.hidden = false;
    viewer.setAttribute?.('aria-hidden', 'false');
    this.document?.body?.classList?.add?.('rim-cf-viewer-open');
    viewer.querySelector?.('[data-rim-cf-action="close-media"]')?.focus?.();
  }

  #renderMediaViewer() {
    const viewer = this.boundRoot?.querySelector?.('.rim-cf-lightbox');
    const item = this.mediaViewerItems[this.mediaViewerIndex];
    if (!viewer || !item) return;
    const image = viewer.querySelector?.('.rim-cf-lightbox-image');
    const video = viewer.querySelector?.('.rim-cf-lightbox-video');
    const caption = viewer.querySelector?.('.rim-cf-lightbox-caption');
    const count = viewer.querySelector?.('.rim-cf-lightbox-count');
    const isVideo = item.type === 'video';
    if (image) { image.hidden = isVideo; if (!isVideo) { image.src = item.url; image.alt = item.alt; } }
    if (video) {
      video.hidden = !isVideo;
      if (isVideo && video.src !== item.url) { video.pause?.(); video.src = item.url; video.load?.(); }
      else if (!isVideo) { video.pause?.(); video.removeAttribute?.('src'); video.load?.(); }
    }
    if (caption) caption.textContent = item.alt;
    if (count) count.textContent = this.mediaViewerItems.length > 1 ? (this.mediaViewerIndex + 1) + ' / ' + this.mediaViewerItems.length : '';
    const multiple = this.mediaViewerItems.length > 1;
    const previous = viewer.querySelector?.('[data-rim-cf-action="media-prev"]');
    const next = viewer.querySelector?.('[data-rim-cf-action="media-next"]');
    if (previous) previous.hidden = !multiple;
    if (next) next.hidden = !multiple;
  }

  #moveMediaViewer(direction) {
    if (!this.mediaViewerItems.length) return;
    const length = this.mediaViewerItems.length;
    this.mediaViewerIndex = (this.mediaViewerIndex + direction + length) % length;
    this.#renderMediaViewer();
  }

  #closeMediaViewer() {
    const viewer = this.boundRoot?.querySelector?.('.rim-cf-lightbox');
    if (viewer) { viewer.hidden = true; viewer.setAttribute?.('aria-hidden', 'true'); viewer.querySelector?.('.rim-cf-lightbox-video')?.pause?.(); }
    this.mediaViewerItems = [];
    this.mediaViewerIndex = -1;
    this.document?.body?.classList?.remove?.('rim-cf-viewer-open');
    const returnFocus = this.mediaViewerReturnFocus;
    this.mediaViewerReturnFocus = null;
    returnFocus?.focus?.({ preventScroll: true });
  }

  #onKeydown(event) {
    const tab = event.target?.closest?.('.rim-cf-tab');
    if (tab && this.boundRoot?.contains?.(tab)) {
      const tabs = [...(this.boundRoot?.querySelectorAll?.('.rim-cf-tab') || [])];
      const nextIndex = getChannelTabFocusIndex(tabs.indexOf(tab), event.key, tabs.length);
      if (nextIndex !== null && tabs[nextIndex]) {
        event.preventDefault?.();
        tabs[nextIndex].focus?.();
        tabs[nextIndex].click?.();
        return;
      }
    }
    if (event.key === 'Escape') {
      const composeDialog = this.boundRoot?.querySelector?.('.rim-cf-compose-dialog:not([hidden])');
      if (composeDialog) { event.preventDefault?.(); this.#closeComposerDialog(); return; }
      const openMenu = this.boundRoot?.querySelector?.('.rim-cf-post-context:not([hidden])');
      const openPicker = this.boundRoot?.querySelector?.('.rim-cf-reaction-picker:not([hidden])');
      if (openMenu || openPicker) {
        event.preventDefault?.();
        this.#closePostPopovers();
        return;
      }
    }
    const commentsDialog = this.boundRoot?.querySelector?.('.rim-cf-comments-dialog:not([hidden])');
    if (commentsDialog && event.key === 'Escape') { event.preventDefault?.(); this.#closeCommentsDialog(); return; }
    if (commentsDialog && event.key === 'Tab') {
      const focusable = [...(commentsDialog.querySelectorAll?.('button:not([hidden]),input:not([hidden]),textarea,select') || [])].filter(node => !node.disabled);
      if (focusable.length) { const first = focusable[0]; const last = focusable[focusable.length - 1]; if (event.shiftKey && this.document?.activeElement === first) { event.preventDefault?.(); last.focus?.(); return; } if (!event.shiftKey && this.document?.activeElement === last) { event.preventDefault?.(); first.focus?.(); return; } }
    }
    const viewer = this.boundRoot?.querySelector?.('.rim-cf-lightbox:not([hidden])');
    if (!viewer) return;
    if (event.key === 'Escape') { event.preventDefault?.(); this.#closeMediaViewer(); }
    else if (event.key === 'ArrowRight') { event.preventDefault?.(); this.#moveMediaViewer(1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault?.(); this.#moveMediaViewer(-1); }
    else if (event.key === 'Tab') {
      const focusable = [...(viewer.querySelectorAll?.('button:not([hidden]), video[controls]') || [])].filter(node => !node.disabled);
      if (!focusable.length) { event.preventDefault?.(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && this.document?.activeElement === first) { event.preventDefault?.(); last.focus?.(); }
      else if (!event.shiftKey && this.document?.activeElement === last) { event.preventDefault?.(); first.focus?.(); }
    }
  }

  #onE2EMessage(event) {
    const message = event?.detail?.message || {};
    const state = this.feedState;
    if (!state || state.channel?.e2e_mode !== 'required' || String(message.conversationId || '') !== String(state.channel.id)) return;
    const id = String(message.messageId || '');
    if (!id || state.posts.some(post => String(post.id) === id)) return;
    state.posts.push({ id, channel_id: state.channel.id, author_id: message.senderId, body: String(message.body || ''), created_at: new Date(Number(message.timestamp || Date.now())).toISOString(), _rimE2E: true });
    state.posts.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const main = this.boundRoot?.querySelector?.('.rim-cf-scroll');
    if (main) main.innerHTML = this.#renderEnrichedFeed(state);
  }

  async enableE2E() {
    const state = this.feedState;
    const user = this.getUser?.();
    const channel = state?.channel;
    if (!state || !user?.id || !channel?.id || channel.is_public !== false) { this.#say('E2E доступно только участникам закрытого канала.'); return null; }
    if (!this.e2eRuntime?.startIncoming || !this.e2eRuntime?.verifyScopeExchange || !this.e2eScopeRepository?.requestEnable) { this.#say('Защищённый E2E-модуль недоступен.'); return null; }
    try {
      const scopeInput = { type: 'private_channel', id: channel.id, is_public: false };
      const currentScope = await this.e2eScopeRepository.getScope(scopeInput, user.id);
      if (!currentScope.ok) throw currentScope.error;
      if (channel.e2e_mode !== 'required' && channel.e2e_mode !== 'pending') {
        const pending = await this.e2eScopeRepository.requestPending(scopeInput);
        if (!pending.ok) throw pending.error;
      }
      await this.e2eRuntime.startIncoming();
      const members = await this.repository.client.from('channel_members').select('user_id').eq('channel_id', channel.id);
      if (members.error) throw members.error;
      const memberIds = [...new Set((members.data || []).map(row => String(row.user_id || '')).filter(Boolean))];
      if (!memberIds.includes(String(user.id)) || memberIds.length < 2) throw new Error('Не удалось подтвердить полный состав подписчиков.');
      await this.e2eRuntime.verifyScopeExchange({ type: 'private_channel', id: channel.id }, memberIds);
      if (channel.e2e_mode !== 'required') {
        const result = await this.e2eScopeRepository.activateScope(scopeInput);
        if (!result.ok) throw result.error;
      }
      this.#say('E2E проверено для участников канала. Закрытый канал использует только зашифрованные публикации.');
      await this.open(channel.id);
      return true;
    } catch (error) {
      this.logger?.warn?.('channels.e2e.enable.failed', { channelId: String(channel.id), message: error?.message || String(error) });
      this.#say(error?.message || 'Не удалось включить E2E. Открытая публикация не выполнялась.');
      return null;
    }
  }

  #metric(label, value) { return `<div><b>${Number(value||0).toLocaleString('ru-RU')}</b><span>${label}</span></div>`; }

  async #ensureRoster() {
    const state=this.feedState; if(!state||state.rosterLoaded||state.rosterLoading||!state.manager||!this.repository.getAdminRoster)return;
    state.rosterLoading=true; const main=this.boundRoot?.querySelector?.('.rim-cf-scroll'); if(main)main.innerHTML=this.#renderEnrichedFeed(state);
    try { const result=await this.repository.getAdminRoster(state.channel.id); if(!result.ok)throw result.error; if(this.feedState!==state)return; state.roster=result.value||[];state.rosterLoaded=true; }
    catch(error){this.logger?.warn?.('channels.roster.failed',{message:error?.message||String(error)});state.roster=[];state.rosterError=true;state.rosterLoaded=true;}
    finally{state.rosterLoading=false;const current=this.boundRoot?.querySelector?.('.rim-cf-scroll');if(current)current.innerHTML=this.#renderEnrichedFeed(state);}
  }

  async #ensureAssets() {
    const state=this.feedState; if(!state||state.assetsLoaded||state.assetsLoading)return;
    state.assetsLoading=true; state.assets={...(state.assets||{}),loading:true};
    const main=this.boundRoot?.querySelector?.('.rim-cf-scroll'); if(main) main.innerHTML=this.#renderEnrichedFeed(state);
    try { const result=await this.repository.getChannelAssets(state.channel.id); if(!result.ok) throw result.error; if(this.feedState!==state)return; state.assets=result.value; state.assetsLoaded=true; }
    catch(error){this.logger?.warn?.('channels.assets.failed',{message:error?.message||String(error)});state.assets={media:[],links:[],error:true};state.assetsLoaded=true;}
    finally{state.assetsLoading=false;const current=this.boundRoot?.querySelector?.('.rim-cf-scroll');if(current)current.innerHTML=this.#renderEnrichedFeed(state);}
  }

  #mountLoadingShell(channelId) {
    const existing = this.document?.getElementById?.('rimChannelFull');
    existing?.remove?.();
    const full = this.document?.createElement?.('section');
    if (!full) return null;
    full.id = 'rimChannelFull';
    full.setAttribute?.('aria-busy', 'true');
    full.setAttribute?.('aria-label', 'Загрузка канала');
    if (full.dataset) full.dataset.channelId = String(channelId || '');
    full.innerHTML = `
      <header class="rim-cf-head">
        <button type="button" class="rim-cf-back" data-rim-cf-action="close" aria-label="Назад">‹</button>
        <div class="rim-cf-head-avatar" aria-hidden="true">⚜</div>
        <div class="rim-cf-head-copy"><h2>Загрузка канала…</h2><p>Получаем публикации</p></div>
      </header>
      <main class="rim-cf-scroll rim-cf-loading-surface">
        <div class="rim-cf-loading-card"><span></span><span></span><span></span></div>
        <div class="rim-cf-loading-card"><span></span><span></span><span></span></div>
        <div class="rim-cf-loading-card"><span></span><span></span></div>
      </main>`;
    const host = this.document?.querySelector?.('.main') || this.document?.body;
    host?.appendChild?.(full);
    this.document?.getElementById?.('app')?.classList?.add?.('rim-channel-focus');
    try {
      full.style.position = 'fixed';
      full.style.inset = '0';
      full.style.zIndex = '10050';
      full.style.background = 'var(--bg, #0e1720)';
    } catch { /* optional style host */ }
    this.#bindRoot(full);
    return full;
  }

  async open(channelId) {
    const user = this.getUser?.();
    if (!user?.id) {
      this.#say('Требуется вход в РИМ.');
      return null;
    }

    const epoch = ++this.requestEpoch;
    this.searchRequestEpoch += 1;
    this.activeChannelId = channelId;
    this.mediaRefreshAttempts.clear();
    // A previous channel's pending pagination must not lock this channel.
    this.loadingOlderPosts = false;
    this.publishingPost = false;
    this.#mountLoadingShell(channelId);

    try {
      const shellResult = await this.repository.getShell(channelId, user.id);
      if (epoch !== this.requestEpoch || this.activeChannelId !== channelId) return null;
      if (shellResult?.ok && shellResult.value?.channel) {
        this.channel = shellResult.value.channel;
        try { this.window.currentChannel = this.channel; } catch {}
      }
      if (!shellResult.ok) throw shellResult.error;

      let { channel, membership, posts, polls, pinnedPosts = [], avatarUrl, hasMorePosts = false, memberCount = 0, managerCount = 0, degraded = [] } = shellResult.value;
      for (const item of degraded) {
        this.logger?.warn?.('channels.feed.optional_panel.unavailable', {
          channelId, component: item?.component || 'unknown', message: item?.message || ''
        });
      }
      // Keep the database cursor separate from the merged local E2E history.
      const paginationCursor = Array.isArray(posts) ? posts.at(-1) || null : null;
      const startE2EAfterFirstPaint = (channel.e2e_mode === 'pending' || channel.e2e_mode === 'required')
        && typeof this.e2eRuntime?.startIncoming === 'function';
      // Local E2E history is already device-local; it can be read without
      // waiting for the network relay to reconnect.
      if (channel.e2e_mode === 'required' && this.e2eRuntime?.getLocalConversation) {
        try {
          const localRows = await this.e2eRuntime.getLocalConversation(channelId, { limit: 500 });
          if (epoch !== this.requestEpoch || this.activeChannelId !== channelId) return null;
          const merged = new Map((posts || []).map(post => [String(post.id), post]));
          for (const row of localRows || []) merged.set(String(row.messageId), { id: String(row.messageId), channel_id: channelId, author_id: row.senderId, body: row.body, created_at: new Date(Number(row.timestamp || Date.now())).toISOString(), _rimE2E: true });
          posts = [...merged.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        } catch (error) { this.logger?.warn?.('channels.e2e.local_history.failed', { message: String(error?.message || error) }); }
      }
      const flags = this.#computeFlags(channel, membership, user.id);

      this.window.currentChannel = channel;

      const existing = this.document?.getElementById?.('rimChannelFull');
      existing?.remove?.();

      const full = this.document.createElement('section');
      full.id = 'rimChannelFull';
      try {
        if (full.dataset) full.dataset.channelId = String(channel.id);
        else full.setAttribute?.('data-channel-id', String(channel.id));
      } catch {
        try { full.setAttribute?.('data-channel-id', String(channel.id)); } catch { /* ignore */ }
      }
      try { this.window.__rimCurrentChannelId = channel.id; } catch { /* ignore */ }
      full.innerHTML = this.#renderShell({
        channel,
        posts,
        avatarUrl,
        joined: flags.joined,
        manager: flags.manager,
        isOwner: flags.isOwner,
        canPost: flags.canPost,
        memberCount,
        managerCount
      });
      const host = this.document.querySelector?.('.main') || this.document.body;
      host.appendChild(full);
      this.document?.getElementById?.('app')?.classList.add('rim-channel-focus');
      // Ensure overlay is visible above the channel list
      try {
        full.style.position = full.style.position || 'fixed';
        full.style.inset = full.style.inset || '0';
        full.style.zIndex = full.style.zIndex || '10050';
        full.style.background = full.style.background || 'var(--bg, #17130e)';
      } catch { /* ignore */ }
      this.#bindRoot(full);
      // Paint channel text immediately; Storage URL signing runs in parallel
      // and only refreshes this channel's media once it is still current.
      if (typeof this.repository?.signPosts === 'function') {
        void Promise.resolve().then(() => this.repository.signPosts([...posts, ...pinnedPosts])).then(result => {
          if (result?.ok === false) throw result.error || new Error('Не удалось подготовить медиа канала.');
          if (epoch !== this.requestEpoch || this.activeChannelId !== channelId || !full.isConnected) return;
          const state = this.feedState;
          if (state?.channel && String(state.channel.id) === String(channelId)) {
            const main = full.querySelector('.rim-cf-scroll');
            if (main) main.innerHTML = this.#renderEnrichedFeed(state);
          } else {
            full.innerHTML = this.#renderShell({
              channel, posts, avatarUrl, joined: flags.joined, manager: flags.manager,
              isOwner: flags.isOwner, canPost: flags.canPost, memberCount, managerCount
            });
            this.#bindRoot(full);
          }
        }).catch(error => {
          this.logger?.warn?.('channels.feed.media_signing.failed', { channelId, message: error?.message || String(error) });
        });
      }
      if (startE2EAfterFirstPaint) {
        void Promise.resolve(this.e2eRuntime.startIncoming()).catch(error => {
          this.logger?.warn?.('channels.e2e.runtime_start.failed', { message: String(error?.message || error) });
        });
      }

      // Deferred enrichment — same staging contract as legacy.
      try {
        const enrichmentResult = await this.repository.getEnrichment({
          postIds: posts.map(post => post.id),
          pollIds: polls.map(poll => poll.id),
          authorIds: posts.map(post => post.author_id)
        });
        if (epoch !== this.requestEpoch || this.activeChannelId !== channelId || !full.isConnected) return shellResult.value;
        if (!enrichmentResult.ok) throw enrichmentResult.error;

        const { reactions, votes, profileById } = enrichmentResult.value;
        let profileDetails = {};
        if (flags.manager && this.repository.getProfileDetails) {
          try {
            const details = await this.repository.getProfileDetails(channel.id);
            if (details?.ok) profileDetails = details.value || {};
            else if (details?.error) {
              profileDetails = { analyticsError: details.error.message || 'Не удалось получить статистику канала.' };
              this.logger?.warn?.('channels.profile.details.failed', { message: details.error.message || String(details.error) });
            }
          } catch (detailsError) {
            profileDetails = { analyticsError: detailsError?.message || 'Не удалось получить статистику канала.' };
            this.logger?.warn?.('channels.profile.details.failed', { message: detailsError?.message });
          }
        }
        if (epoch !== this.requestEpoch || this.activeChannelId !== channelId || !full.isConnected) return shellResult.value;
        this.feedState = {
          channel, posts: [...posts], polls, reactions, votes, profileById,
          userId: user.id, joined: flags.joined, isOwner: flags.isOwner, isAdmin: flags.isAdmin, manager: flags.manager,
          canPost: flags.canPost, hasMorePosts, paginationCursor, pinnedPosts: [...pinnedPosts], memberCount, managerCount,
          avatarUrl, profileDetails, activeTab: 'posts', assets: { media: [], links: [] }, assetsLoaded: false, assetsLoading: false
        };
        const main = full.querySelector('.rim-cf-scroll');
        if (main) main.innerHTML = this.#renderEnrichedFeed(this.feedState);

        // View tracking + non-critical advertising stay on legacy helpers when present.
        try {
          if (!this.window.__rimChannelViewTracked) this.window.__rimChannelViewTracked = {};
          const stamp = `${channelId}:${user.id}`;
          if (!this.window.__rimChannelViewTracked[stamp]) {
            this.window.__rimChannelViewTracked[stamp] = true;
            // Best-effort; ignore failures.
            const viewWrite = this.repository.client?.from?.('channel_views')?.insert?.({
              channel_id: channelId,
              user_id: user.id
            });
            if (viewWrite && typeof viewWrite.then === 'function') {
              void Promise.resolve(viewWrite).then(({ error: viewError }) => {
                if (viewError && viewError.code !== '23505') {
                  this.logger?.warn?.('channels.views.track.failed', { message: viewError.message || String(viewError) });
                }
              }).catch(viewError => {
                this.logger?.warn?.('channels.views.track.failed', { message: viewError?.message || String(viewError) });
              });
            }
          }
        } catch {
          /* non-critical */
        }

        // Advertising is non-critical to the feed and remains deferred.
        if (typeof this.window.channelAd === 'function') {
          // legacy helper if still exposed
        }
      } catch (enrichError) {
        if (epoch === this.requestEpoch && this.activeChannelId === channelId && full.isConnected) {
          const state = full.querySelector('.rim-cf-feed-state');
          if (state) state.textContent = 'Дополнительные данные не загрузились. Основные публикации доступны.';
        }
        this.logger?.warn?.('channels.feed.enrichment.failed', { message: enrichError?.message });
      }

      return shellResult.value;
    } catch (error) {
      if (epoch !== this.requestEpoch) return null;
      this.logger?.warn?.('channels.feed.open.failed', { message: error?.message, channelId });
      const active = this.document?.getElementById?.('rimChannelFull');
      if (active && String(active.dataset?.channelId || '') === String(channelId)) {
        active.remove?.();
        this.document?.getElementById?.('app')?.classList?.remove?.('rim-channel-focus');
      }
      this.#say('Не удалось открыть канал: ' + (error?.message || error?.error_description || error));
      return null;
    }
  }

  close() {
    this.requestEpoch += 1;
    this.activeChannelId = null;
    this.feedState = null;
    this.loadingOlderPosts = false;
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('submit', this.submitHandler);
    this.boundRoot?.removeEventListener?.('change', this.changeHandler);
    this.boundRoot?.removeEventListener?.('input', this.inputHandler);
    this.boundRoot?.removeEventListener?.('pointerdown', this.commentPointerDownHandler);
    this.boundRoot?.removeEventListener?.('pointerup', this.commentPointerUpHandler);
    this.boundRoot?.removeEventListener?.('pointercancel', this.commentPointerCancelHandler);
    this.boundRoot?.removeEventListener?.('error', this.mediaErrorHandler, true);
    this.mediaRefreshAttempts.clear();
    this.commentPointerStart = null;
    const modalRoot = this.document?.getElementById?.('modalRoot');
    const hadForwardPicker = !!(this.forwardModalHandler || this.forwardCancelHandler);
    if (this.forwardModalHandler) modalRoot?.removeEventListener?.('click', this.forwardModalHandler);
    if (this.forwardCancelHandler) modalRoot?.removeEventListener?.('click', this.forwardCancelHandler);
    this.forwardModalHandler = null;
    this.forwardCancelHandler = null;
    if (hadForwardPicker) this.window?.closeModal?.();
    this.#closeCommentsDialog();
    this.boundRoot = null;
    this.document?.getElementById?.('rimChannelFull')?.remove?.();
    this.document?.getElementById?.('app')?.classList.remove('rim-channel-focus');
  }

  async togglePinnedPost(button, postId) {
    const state = this.feedState;
    const post = state?.posts?.find(item => String(item.id) === String(postId))
      || state?.pinnedPosts?.find(item => String(item.id) === String(postId));
    if (!state || !post || !this.repository.pinPost) return;
    const nextPinned = !post.is_pinned;
    if (button) { button.disabled = true; button.textContent = 'Сохраняем…'; }
    try {
      const result = await this.repository.pinPost(postId, nextPinned);
      if (!result.ok) throw result.error;
      post.is_pinned = nextPinned;
      post.pinned_at = nextPinned ? new Date().toISOString() : null;
      if (nextPinned) {
        state.pinnedPosts = [post, ...(state.pinnedPosts || []).filter(item => String(item.id) !== String(postId))].slice(0, 5);
      } else {
        state.pinnedPosts = (state.pinnedPosts || []).filter(item => String(item.id) !== String(postId));
      }
      const main = this.boundRoot?.querySelector?.('.rim-cf-scroll');
      if (main) main.innerHTML = this.#renderEnrichedFeed(state);
      await this.#recordAdminAction(nextPinned ? 'post.pin' : 'post.unpin', 'post', postId);
      this.#say(nextPinned ? 'Публикация закреплена.' : 'Публикация откреплена.');
    } catch (error) {
      this.logger?.warn?.('channels.feed.pin.failed', { message: error?.message || String(error) });
      if (button) { button.disabled = false; button.textContent = post.is_pinned ? 'Открепить' : '📌 Закрепить'; }
      this.#say('Не удалось изменить закрепление публикации.');
    }
  }

  async loadOlderPosts(button) {
    const state = this.feedState;
    if (!state || this.loadingOlderPosts || !state.hasMorePosts) return;
    const cursor = state.paginationCursor || state.posts[state.posts.length - 1];
    if (!cursor) {
      state.hasMorePosts = false;
      return;
    }

    const epoch = this.requestEpoch;
    const channelId = state.channel?.id;
    const isCurrent = () => epoch === this.requestEpoch
      && this.activeChannelId === channelId
      && this.feedState === state;
    this.loadingOlderPosts = true;
    if (button) { button.disabled = true; button.textContent = 'Загружаем…'; }
    const main = this.boundRoot?.querySelector?.('.rim-cf-scroll');
    const root = this.boundRoot;
    const previousScrollTop = main?.scrollTop || 0;

    try {
      const result = await this.repository.getOlderPosts(channelId, cursor);
      if (!isCurrent()) return;
      if (!result?.ok) throw result?.error || new Error('Older posts request failed.');
      const older = Array.isArray(result.value) ? result.value : [];
      if (!older.length) {
        state.hasMorePosts = false;
      } else {
        const enrichment = await this.repository.getEnrichment({
          postIds: older.map(post => post.id),
          authorIds: older.map(post => post.author_id)
        });
        if (!isCurrent()) return;
        if (!enrichment?.ok) throw enrichment?.error || new Error('Post enrichment failed.');

        const ids = new Set(state.posts.map(post => String(post.id)));
        const additions = older.filter(post => !ids.has(String(post.id)));
        state.posts.push(...additions);
        state.reactions.push(...(enrichment.value.reactions || []));
        state.votes.push(...(enrichment.value.votes || []));
        Object.assign(state.profileById, enrichment.value.profileById || {});
        // Advance using the server page even when Realtime already inserted its rows.
        state.paginationCursor = older.at(-1);
        state.hasMorePosts = older.length >= (this.repository.postLimit || 30);
      }

      if (isCurrent() && root === this.boundRoot && root?.isConnected !== false && main) {
        main.innerHTML = this.#renderEnrichedFeed(state);
        main.scrollTop = previousScrollTop;
      }
    } catch (error) {
      if (!isCurrent()) return;
      this.logger?.warn?.('channels.feed.pagination.failed', { message: error?.message || String(error), channelId });
      if (button) { button.disabled = false; button.textContent = 'Повторить загрузку'; }
      this.#say('Не удалось загрузить более ранние публикации. Попробуйте ещё раз.');
    } finally {
      // An obsolete request must never clear a newer channel's loading lock.
      if (epoch === this.requestEpoch && this.feedState === state) this.loadingOlderPosts = false;
    }
  }

  #renderCommentForm(postId) {
    const state = this.feedState;
    const channel = state?.channel || this.channel;
    if (!state || !channel || ['required', 'pending'].includes(String(channel.e2e_mode || '').toLowerCase())) {
      return '<div class="rim-cf-comments-note">Комментарии для E2E-публикаций недоступны.</div>';
    }
    if (!state.joined && channel.is_public !== true) {
      return '<div class="rim-cf-comments-note">Подпишитесь на канал, чтобы комментировать.</div>';
    }
    return `<form class="rim-cf-comment-form" data-post-id="${escapeHtml(postId)}">
      <div class="rim-cf-comment-reply-preview" data-rim-cf-reply-preview hidden><span></span><button type="button" data-rim-cf-action="cancel-comment-reply" aria-label="Отменить ответ">×</button></div>
      <input type="hidden" data-rim-cf-reply-target>
      <input class="field" maxlength="2000" placeholder="Написать комментарий…" aria-label="Текст комментария">
      <button class="primary-btn" type="submit" aria-label="Отправить комментарий">Отправить</button>
    </form>`;
  }

  #closeComposerDialog() {
    const dialog = this.boundRoot?.querySelector?.('.rim-cf-compose-dialog');
    if (dialog) {
      dialog.hidden = true;
      dialog.setAttribute?.('aria-hidden', 'true');
    }
    this.document?.body?.classList?.remove?.('rim-cf-compose-open');
    const source = this.boundRoot?.querySelector?.('#rimChannelPostBody');
    try { source?.focus?.({ preventScroll: true }); } catch { source?.focus?.(); }
  }

  #closeCommentsDialog() {
    const dialog = this.boundRoot?.querySelector?.('.rim-cf-comments-dialog');
    if (dialog) { dialog.hidden = true; dialog.setAttribute?.('aria-hidden', 'true'); }
    const postId = String(this.commentDialogPostId || '').replace(/["\\]/g, '');
    const toggle = postId ? this.boundRoot?.querySelector?.('.rim-cf-comment-toggle[data-post-id="' + postId + '"]') : null;
    toggle?.setAttribute?.('aria-expanded', 'false');
    this.document?.body?.classList?.remove?.('rim-cf-comments-open');
    const focus = this.commentDialogReturnFocus;
    this.commentDialogReturnFocus = null;
    this.commentDialogPostId = null;
    focus?.focus?.({ preventScroll: true });
  }

  async loadComments(button, postId) {
    const dialog = this.boundRoot?.querySelector?.('.rim-cf-comments-dialog');
    const body = dialog?.querySelector?.('[data-rim-cf-comments-body]');
    if (!dialog || !body || !postId) return;
    if (!dialog.hidden && this.commentDialogPostId === String(postId)) { this.#closeCommentsDialog(); return; }
    const channelId = this.activeChannelId;
    const epoch = this.requestEpoch;
    const state = this.feedState;
    this.commentDialogPostId = String(postId);
    this.commentDialogReturnFocus = button || this.document?.activeElement || null;
    button?.setAttribute?.('aria-expanded', 'true');
    const post = state?.posts?.find(item => String(item.id) === String(postId));
    const title = dialog.querySelector?.('[data-rim-cf-comments-post-title]');
    if (title) title.textContent = post?.body ? String(post.body).slice(0, 90) : (state?.channel?.title || 'Публикация канала');
    dialog.hidden = false;
    dialog.setAttribute?.('aria-hidden', 'false');
    this.document?.body?.classList?.add?.('rim-cf-comments-open');
    body.innerHTML = '<div class="rim-cf-comments-loading" role="status">Загружаем комментарии…</div>' + this.#renderCommentForm(postId);
    dialog.querySelector?.('.rim-cf-comments-close')?.focus?.();
    if (button?.dataset?.loading === '1') return;
    if (button) button.dataset.loading = '1';
    try {
      const result = await this.repository.getComments(postId);
      if (epoch !== this.requestEpoch || channelId !== this.activeChannelId || state !== this.feedState ||
          this.commentDialogPostId !== String(postId) || dialog.hidden || !body.isConnected) return;
      if (!result?.ok) throw result?.error || new Error('Не удалось загрузить комментарии.');
      const comments = Array.isArray(result.value?.comments) ? result.value.comments : [];
      body.innerHTML = (comments.length ? this.#renderCommentRows(comments, result.value.profileById || {}) : '<div class="rim-cf-comments-empty">Комментариев пока нет.</div>') + this.#renderCommentForm(postId);
      if (button) {
        button.dataset.commentCount = String(comments.length);
        button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 8v5.5a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-6.5A2.5 2.5 0 0 1 4 11V5.5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg><span>Комментарии</span>' + (comments.length ? '<b>' + comments.length + '</b>' : '');
      }
    } catch (error) {
      if (epoch === this.requestEpoch && this.commentDialogPostId === String(postId) && !dialog.hidden) {
        body.innerHTML = '<div class="rim-cf-comments-error">Не удалось загрузить комментарии. Закройте окно и повторите попытку.</div>' + this.#renderCommentForm(postId);
      }
      this.logger?.warn?.('channels.comments.load.failed', { message: error?.message || String(error) });
    } finally { if (button) delete button.dataset.loading; }
  }

  async #ensureJoinRequests() {
    const state=this.feedState; if(!state||state.requestsLoaded||state.requestsLoading||!state.manager)return;
    state.requestsLoading=true; const result=await this.repository.getJoinRequests(state.channel.id);
    if(this.feedState!==state)return; state.requestsLoading=false; state.requestsLoaded=true;
    if(result.ok)state.joinRequests=result.value;else{state.requestsError=true;this.logger?.warn?.('channels.requests.load.failed',{message:result.error?.message});}
    const main=this.boundRoot?.querySelector?.('.rim-cf-scroll');if(main)main.innerHTML=this.#renderEnrichedFeed(state);
  }

  async #ensureAdminActionLog() {
    const state = this.feedState;
    if (!state || !state.manager || state.auditLoaded || state.auditLoading) return;
    state.auditLoading = true;
    let result;
    try {
      result = await this.repository.getAdminActionLog?.(state.channel.id);
    } catch (error) {
      result = { ok: false, error };
    }
    if (this.feedState !== state) return;
    state.auditLoading = false;
    state.auditLoaded = true;
    if (result?.ok) state.adminActionLog = result.value || [];
    else {
      state.auditError = true;
      this.logger?.warn?.('channels.audit.load.failed', { message: result?.error?.message || 'unsupported' });
    }
    const main = this.boundRoot?.querySelector?.('.rim-cf-scroll');
    if (main) main.innerHTML = this.#renderEnrichedFeed(state);
  }

  async #recordAdminAction(action, targetType = '', targetId = '', details = {}, stateOverride = null) {
    const state = stateOverride || this.feedState;
    if (!state?.manager || !state.userId || !this.repository.logAdminAction) return;
    try {
      const result = await this.repository.logAdminAction(state.channel.id, state.userId, action, targetType, targetId, details);
      if (!result?.ok) this.logger?.warn?.('channels.audit.write.failed', { action, message: result?.error?.message || 'unknown' });
      if (state.auditLoaded && result?.ok) {
        state.auditLoaded = false;
        if (state.activeTab === 'audit' && this.feedState === state) void this.#ensureAdminActionLog();
      }
    } catch (error) {
      // Audit is secondary: a successful channel action must not be reported as failed.
      this.logger?.warn?.('channels.audit.write.failed', { action, message: error?.message || String(error) });
    }
  }

  async #ensureScheduledPosts() {
    const state=this.feedState; if(!state||state.scheduledLoaded||state.scheduledLoading||!state.manager)return;
    state.scheduledLoading=true; const result=await this.repository.getScheduledPosts(state.channel.id);
    if(this.feedState!==state)return; state.scheduledLoading=false; state.scheduledLoaded=true;
    if(result.ok)state.scheduledPosts=result.value;else{state.scheduledError=true;this.logger?.warn?.('channels.scheduled.load.failed',{message:result.error?.message});}
    const main=this.boundRoot?.querySelector?.('.rim-cf-scroll');if(main)main.innerHTML=this.#renderEnrichedFeed(state);
  }

  async reviewJoinRequest(requestId, decision) {
    const state=this.feedState;if(!state?.manager)return;
    const result=await this.repository.reviewJoinRequest(requestId,decision);
    if(!result.ok){this.#say('Не удалось обработать заявку: '+(result.error?.message||''));return;}
    await this.#recordAdminAction('join_request.' + decision, 'join_request', requestId);
    state.requestsLoaded=false;state.profileDetails.pendingCount=Math.max(0,Number(state.profileDetails.pendingCount||0)-1);
    await this.#ensureJoinRequests();this.#say(decision==='approved'?'Заявка принята.':'Заявка отклонена.');
  }

  #isCurrentChannel(channel, userId, state = this.feedState) {
    if (state && this.feedState !== state) return false;
    if (String(this.getUser?.()?.id || '') !== String(userId)) return false;
    const activeChannelId = this.activeChannelId == null || this.activeChannelId === ''
      ? channel?.id
      : this.activeChannelId;
    return String(activeChannelId || '') === String(channel?.id || '');
  }

  async #allowPlaintextChannelOperation(channel, userId, operationLabel) {
    if (channel?.is_public === true) return true;
    if (channel?.is_public !== false) {
      this.#say('Не удалось подтвердить тип канала. Операция остановлена.');
      return false;
    }
    if (typeof this.e2eScopeRepository?.getScope !== 'function') {
      this.#say('Не удалось проверить режим защиты канала. Операция остановлена.');
      return false;
    }
    const result = await this.e2eScopeRepository.getScope({ type: 'private_channel', id: channel.id, is_public: false }, userId);
    if (!result?.ok) {
      this.logger?.warn?.('channels.e2e_scope_lookup_failed', { channelId: String(channel.id), operation: operationLabel, message: String(result?.error?.message || 'unknown') });
      this.#say('Не удалось проверить режим защиты канала. Операция остановлена.');
      return false;
    }
    if (result.value?.enabled) {
      this.#say('В этом канале требуется E2E. Операция с открытым текстом недоступна.');
      return false;
    }
    return true;
  }

  async scheduleFromForm(form) {
    const state=this.feedState,user=this.getUser?.();if(!state?.manager||!user?.id)return;
    if (!(await this.#allowPlaintextChannelOperation(state.channel, user.id, 'schedule'))) return;
    if (!this.#isCurrentChannel(state.channel, user.id, state)) {
      this.#say('Планирование отменено: аккаунт или канал изменился.');
      return;
    }
    const data=new FormData(form);const result=await this.repository.schedulePost(state.channel.id,user.id,data.get('body'),data.get('scheduled_at'));
    if(!result.ok){this.#say(result.error?.message||'Не удалось запланировать публикацию.');return;}
    if (!this.#isCurrentChannel(state.channel, user.id, state)) {
      if (result.value?.id) {
        try { await this.repository.cancelScheduledPost(result.value.id); } catch (error) {
          this.logger?.warn?.('channels.schedule.stale_rollback_failed', { message: String(error?.message || error) });
        }
      }
      this.#say('Планирование отменено: аккаунт или канал изменился.');
      return;
    }
    form.reset();state.scheduledLoaded=false;await this.#ensureScheduledPosts();this.#say('Публикация добавлена в расписание.');
  }

  async cancelScheduledPost(id) {
    const state=this.feedState;if(!state?.manager)return;const result=await this.repository.cancelScheduledPost(id);
    if(!result.ok){this.#say(result.error?.message||'Не удалось отменить публикацию.');return;}
    await this.#recordAdminAction('scheduled_post.cancel', 'scheduled_post', id);
    state.scheduledLoaded=false;await this.#ensureScheduledPosts();this.#say('Публикация отменена.');
  }

  async publishScheduledPost(id) {
    const state=this.feedState,user=this.getUser?.();if(!state?.manager||!user?.id)return;
    if (!(await this.#allowPlaintextChannelOperation(state.channel, user.id, 'publish-scheduled'))) return;
    if (!this.#isCurrentChannel(state.channel, user.id, state)) {
      this.#say('Публикация отменена: аккаунт или канал изменился.');
      return;
    }
    const result=await this.repository.publishScheduledPost(id);
    if(!result.ok){this.#say(result.error?.message||'Не удалось опубликовать запись.');return;}
    await this.#recordAdminAction('scheduled_post.publish_now', 'scheduled_post', id, {}, state);
    if (!this.#isCurrentChannel(state.channel, user.id, state)) {
      this.#say('Публикация отправлена, но текущий канал уже изменился.');
      return;
    }
    state.scheduledLoaded=false;await this.#ensureScheduledPosts();this.#say('Публикация опубликована.');
  }

  async editPost(postId) {
    const state=this.feedState;if(!state?.manager)return;const post=state.posts.find(x=>String(x.id)===String(postId));if(!post)return;
    const next=this.window?.prompt?.('Изменить текст публикации:',post.body||'');if(next===null||next===undefined)return;
    const result=await this.repository.updatePost(postId,next);if(!result.ok){this.#say(result.error?.message||'Не удалось изменить публикацию.');return;}
    post.body=result.value.body;post.edited_at=result.value.edited_at;await this.#recordAdminAction('post.edit', 'post', postId);const main=this.boundRoot?.querySelector?.('.rim-cf-scroll');if(main)main.innerHTML=this.#renderEnrichedFeed(state);this.#say('Публикация изменена.');
  }

  async deletePost(postId) {
    const state=this.feedState;if(!state?.manager)return;if(!this.window?.confirm?.('Удалить публикацию?'))return;
    const result=await this.repository.deletePost(postId);if(!result.ok){this.#say(result.error?.message||'Не удалось удалить публикацию.');return;}
    await this.#recordAdminAction('post.delete', 'post', postId);
    state.posts=state.posts.filter(x=>String(x.id)!==String(postId));state.pinnedPosts=state.pinnedPosts.filter(x=>String(x.id)!==String(postId));const main=this.boundRoot?.querySelector?.('.rim-cf-scroll');if(main)main.innerHTML=this.#renderEnrichedFeed(state);this.#say('Публикация удалена.');
  }

  async forwardPost(postId) {
    const state = this.feedState;
    const post = state?.posts?.find(item => String(item.id) === String(postId));
    if (!state || !post) { this.#say('Публикация больше недоступна.'); return; }
    const getTargets = this.window?.rimGetConversations;
    const sendToTarget = this.window?.rimSendTextToConversation;
    if (typeof getTargets !== 'function' || typeof sendToTarget !== 'function') {
      this.#say('Пересылка в чаты пока недоступна в этой версии приложения.');
      return;
    }
    const targets = getTargets().filter(item => item && ['direct', 'group'].includes(item.type));
    const esc = escapeHtml;
    const rows = targets.map(target => {
      const peer = target.other_profile || target.peer_profile || null;
      const title = target.type === 'direct'
        ? (peer?.display_name || peer?.username || target.title || 'Личный чат')
        : (target.title || 'Группа без названия');
      const kind = target.type === 'group' ? 'Групповая беседа' : (peer?.username ? 'Личный чат · @' + peer.username : 'Личный чат');
      return '<button type="button" class="rim-search-result-card rim-cf-forward-target" data-rim-cf-forward-target="' + esc(target.id) + '" style="width:100%;color:var(--text)"><span class="grow"><b>' + esc(title) + '</b><small class="rim-update-muted">' + esc(kind) + '</small></span><span>›</span></button>';
    }).join('') || '<div class="empty-state">Нет доступных личных чатов и групп.</div>';
    const root = this.document?.getElementById?.('modalRoot');
    if (!root || typeof this.window?.showModal !== 'function') {
      this.#say('Не удалось открыть список чатов.');
      return;
    }
    if (this.forwardModalHandler) root.removeEventListener?.('click', this.forwardModalHandler);
    if (this.forwardCancelHandler) root.removeEventListener?.('click', this.forwardCancelHandler);
    this.forwardModalHandler = async event => {
      const button = event.target?.closest?.('[data-rim-cf-forward-target]');
      if (!button || !root.contains?.(button)) return;
      const target = targets.find(item => String(item.id) === String(button.dataset.rimCfForwardTarget));
      if (!target || button.disabled) return;
      button.disabled = true;
      button.querySelector?.('span:last-child')?.replaceChildren?.(this.document.createTextNode('…'));
      const origin = String(this.window?.location?.origin || '').replace(/\/$/, '');
      const url = origin + '/?channel=' + encodeURIComponent(state.channel.id) + '&post=' + encodeURIComponent(post.id);
      const bodyText = String(post.body || '').trim();
      const clipped = Array.from(bodyText).length > 3200 ? Array.from(bodyText).slice(0, 3200).join('') + '…' : bodyText;
      const message = ['📢 Публикация из канала «' + String(state.channel.title || 'Канал') + '»', clipped, post.media_items?.length ? 'В публикации есть медиа — откройте оригинал по ссылке.' : '', 'Открыть публикацию: ' + url].filter(Boolean).join('\n\n');
      try {
        const result = await sendToTarget(message, target);
        if (!result?.ok) throw result?.error || new Error('Не удалось отправить публикацию.');
        root.removeEventListener?.('click', this.forwardModalHandler);
        root.removeEventListener?.('click', this.forwardCancelHandler);
        this.forwardModalHandler = null;
        this.forwardCancelHandler = null;
        this.window?.closeModal?.();
        this.#say('Публикация отправлена в выбранный чат.');
      } catch (error) {
        button.disabled = false;
        this.#say(error?.message || 'Не удалось переслать публикацию.');
      }
    };
    root.addEventListener?.('click', this.forwardModalHandler);
    this.window.showModal('<h2 class="modal-title">Переслать публикацию</h2><p class="rim-update-muted">В чат отправится текст публикации и ссылка на оригинал. Фото и видео останутся в канале.</p><div class="rim-cf-forward-list">' + rows + '</div><button class="action-btn" style="width:100%;margin-top:10px" type="button" data-rim-cf-forward-cancel>Отмена</button>');
    const cancelHandler = event => {
      if (!event.target?.closest?.('[data-rim-cf-forward-cancel]')) return;
      root.removeEventListener?.('click', this.forwardModalHandler);
      root.removeEventListener?.('click', cancelHandler);
      this.forwardModalHandler = null;
      this.forwardCancelHandler = null;
      this.window?.closeModal?.();
    };
    this.forwardCancelHandler = cancelHandler;
    root.addEventListener?.('click', cancelHandler);
  }

  async sharePost(postId) {
    const state=this.feedState;const channel=state?.channel;if(!channel)return;
    const url=`${this.window?.location?.origin||''}/?channel=${encodeURIComponent(channel.id)}&post=${encodeURIComponent(postId)}`;
    try{await this.window?.navigator?.clipboard?.writeText?.(url);this.#say('Ссылка на публикацию скопирована.');}catch{this.#say(url);}
  }

  invalidate() {
    this.requestEpoch += 1;
    this.activeChannelId = null;
    this.feedState = null;
    this.boundRoot?.removeEventListener?.('click', this.clickHandler);
    this.boundRoot?.removeEventListener?.('submit', this.submitHandler);
    this.boundRoot?.removeEventListener?.('change', this.changeHandler);
    this.boundRoot?.removeEventListener?.('input', this.inputHandler);
    this.boundRoot?.removeEventListener?.('pointerdown', this.commentPointerDownHandler);
    this.boundRoot?.removeEventListener?.('pointerup', this.commentPointerUpHandler);
    this.boundRoot?.removeEventListener?.('pointercancel', this.commentPointerCancelHandler);
    this.boundRoot = null;
    this.document?.getElementById?.('rimChannelFull')?.remove?.();
    this.document?.getElementById?.('app')?.classList?.remove?.('rim-channel-focus');
  }


  async publishFromComposer() {
    // UI button disabling is only a convenience; the service boundary must
    // serialize submissions because legacy callers can invoke this directly.
    if (this.publishingPost) {
      this.#say('Публикация уже выполняется.');
      return;
    }
    this.publishingPost = true;
    try {
      return await this.#publishFromComposer();
    } finally {
      this.publishingPost = false;
    }
  }

  async #publishFromComposer() {
    const user = this.getUser?.();
    const channel = this.channel;
    if (!user?.id) {
      this.notify?.('Нужен вход в аккаунт.');
      return;
    }
    if (!channel?.id) {
      this.notify?.('Канал не открыт.');
      return;
    }
    if (typeof channel.is_public !== 'boolean') {
      this.notify?.('Не удалось подтвердить тип канала. Публикация остановлена.');
      return;
    }
    const isCurrentContext = () => {
      const activeUser = this.getUser?.();
      const activeChannel = this.channel;
      return String(activeUser?.id || '') === String(user.id)
        && String(activeChannel?.id || '') === String(channel.id);
    };
    const input = this.document?.getElementById?.('rimChannelPostBody')
      || this.document?.getElementById?.('channelPostText');
    const body = String(input?.value || '').trim();
    const normalized = normalizeChannelPostBody(body);
    if (!normalized.ok) {
      this.notify?.(normalized.error);
      return;
    }
    const postBody = normalized.value;
    const client = this.repository?.client;
    if (!client) { this.notify?.('Нет подключения к базе.'); return; }
    const mediaInput = this.document?.getElementById?.('rimChannelPostMedia');
    const mediaFile = mediaInput?.files?.[0] || null;
    if (mediaFile && (mediaFile.size > 10 * 1024 * 1024 || !/^image\/(jpeg|png|webp|gif)$/.test(mediaFile.type))) {
      this.notify?.('Изображение должно быть JPG, PNG, WebP или GIF и не больше 10 МБ.');
      return;
    }

    // A private channel can be marked E2E-required. This legacy publisher writes
    // plaintext into channel_posts, so it must stop before any media upload or
    // database write when the channel requires encryption.
    if (channel.is_public === false) {
      if (typeof this.e2eScopeRepository?.getScope !== 'function') {
        this.notify?.('Не удалось проверить режим защиты канала. Публикация остановлена.');
        return;
      }
      const scopeResult = await this.e2eScopeRepository.getScope({ type: 'private_channel', id: channel.id, is_public: false }, user.id);
      if (!isCurrentContext()) { this.notify?.('Публикация отменена: аккаунт или канал изменился.'); return; }
      if (!scopeResult?.ok) {
        this.logger?.warn?.('channels.publish.e2e_scope_lookup_failed', { channelId: String(channel.id), message: String(scopeResult?.error?.message || 'unknown') });
        this.notify?.('Не удалось проверить режим защиты канала. Публикация остановлена.');
        return;
      }
      if (typeof scopeResult.value?.enabled !== 'boolean') {
        this.notify?.('Не удалось подтвердить режим защиты канала. Публикация остановлена.');
        return;
      }
      if (scopeResult.value.enabled || scopeResult.value.pendingActivation === true) {
        if (mediaFile) { this.notify?.('Для E2E-канала пока поддерживается только текстовая публикация. Медиа не загружено.'); return; }
        let protectedScope = scopeResult.value;
        if (!protectedScope.readiness?.transportReady && Array.isArray(protectedScope.readiness?.missingUserIds)
          && protectedScope.readiness.missingUserIds.length === 0 && typeof this.e2eRuntime?.startIncoming === 'function') {
          try {
            // Signal prekey encryption lets an already-registered channel member
            // receive the publication when they reconnect. Do not wait for a
            // live challenge/ACK from every subscriber before sending.
            await this.e2eRuntime.startIncoming();
            if (typeof this.e2eRuntime.isTransportReady === 'function' && !this.e2eRuntime.isTransportReady()) {
              throw new Error('Производственный Signal Relay пока не подключён.');
            }
            const refreshed = await this.e2eScopeRepository.getScope({ type: 'private_channel', id: channel.id, is_public: false }, user.id);
            if (!refreshed.ok) throw refreshed.error;
            protectedScope = refreshed.value;
          } catch (error) { this.notify?.(`Не удалось подготовить защищённую доставку Signal: ${error?.message || error}. Открытый текст не отправлен.`); return; }
        }
        if ((!protectedScope.readiness?.ready && !protectedScope.readiness?.transportReady)
          || !Array.isArray(protectedScope.memberUserIds) || !this.e2eRuntime?.sendGroup
          || (typeof this.e2eRuntime.isTransportReady === 'function' && !this.e2eRuntime.isTransportReady())) {
          this.notify?.(protectedScope.readiness?.reason || 'Нет активных устройств участников или подключения Signal Relay. Открытый текст не отправлен.');
          return;
        }
        const memberIds = protectedScope.memberUserIds;
        if (!memberIds.includes(String(user.id)) || memberIds.length < 2) { this.notify?.('Не удалось подтвердить состав участников канала.'); return; }
        if (!isCurrentContext()) { this.notify?.('Публикация отменена: аккаунт или канал изменился.'); return; }
        try {
          const sent = await this.e2eRuntime.sendGroup(memberIds, postBody, {
            conversationId: channel.id, scopeType: 'private_channel',
            scopeEpoch: Number(protectedScope.scope?.e2e_epoch ?? 0),
            clientMessageId: crypto.randomUUID()
          });
          if (input) input.value = '';
          if (mediaInput) mediaInput.value = '';
          if (sent.failedRecipientCount) this.notify?.(`E2E-доставка частичная: принято ${sent.acceptedRecipientCount}, ошибок ${sent.failedRecipientCount}. Не повторяй автоматически.`);
          else this.notify?.('Зашифрованная публикация отправлена участникам канала.');
        } catch (error) { this.notify?.(`E2E-публикация не отправлена: ${error?.message || error}`); }
        return;
      }
    }

    if (!isCurrentContext()) { this.notify?.('Публикация отменена: аккаунт или канал изменился.'); return; }
    let imagePath = null;
    if (mediaFile) {
      const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' })[mediaFile.type];
      imagePath = `channels/${channel.id}/${user.id}/${crypto.randomUUID()}.${ext}`;
      const upload = await client.storage.from('chat-files').upload(imagePath, mediaFile, { contentType: mediaFile.type, upsert: false });
      if (upload.error) { this.notify?.('Не удалось загрузить изображение: ' + upload.error.message); return; }
      if (!isCurrentContext()) {
        await client.storage.from('chat-files').remove([imagePath]);
        this.notify?.('Публикация отменена: аккаунт или канал изменился. Загруженный файл удалён.');
        return;
      }
    }
    if (!isCurrentContext()) {
      if (imagePath) await client.storage.from('chat-files').remove([imagePath]);
      this.notify?.('Публикация отменена: аккаунт или канал изменился.');
      return;
    }
    const { data: createdPost, error } = await client.from('channel_posts').insert({
      channel_id: channel.id, author_id: user.id, body: postBody, image_path: imagePath
    }).select('id').single();
    if (error) {
      if (imagePath) await client.storage.from('chat-files').remove([imagePath]);
      this.notify?.(error.message || 'Ошибка публикации');
      return;
    }
    // A context switch after the insert is rare but cannot be silently treated
    // as success. Remove the just-created row and its media on a best-effort basis.
    if (!isCurrentContext()) {
      if (createdPost?.id) await client.from('channel_posts').delete().eq('id', createdPost.id);
      if (imagePath) await client.storage.from('chat-files').remove([imagePath]);
      this.notify?.('Публикация отменена: аккаунт или канал изменился.');
      return;
    }
    // Best-effort channel push: publication must not fail if push delivery is unavailable.
    try {
      if (createdPost?.id && client.functions?.invoke) {
        void client.functions.invoke('rim-push', { body: { action: 'send_channel_post', post_id: createdPost.id } })
          .then(({ error: pushError, data }) => {
            if (pushError || data?.error) this.logger?.warn?.('channels.push.delivery.failed', { message: String(pushError?.message || data?.error || 'unknown') });
          }).catch(pushError => this.logger?.warn?.('channels.push.delivery.failed', { message: String(pushError?.message || pushError) }));
        // A linked Telegram destination receives the same RIM-authored post.
        // The Edge Function checks ownership, E2E state and its idempotent
        // outbound ledger; mirror failures never roll back the RIM publication.
        void client.functions.invoke('telegram-channel-bridge', {
          body: { action: 'publish_rim_post', post_id: createdPost.id }
        }).then(({ error: mirrorError, data }) => {
          if (mirrorError || data?.error || Number(data?.failed || 0) > 0) {
            this.logger?.warn?.('channels.telegram_bridge.outbound.failed', {
              postId: String(createdPost.id),
              message: String(mirrorError?.message || data?.error || 'telegram_delivery_failed')
            });
            this.notify?.('Публикация добавлена в RIM, но её копию в Telegram доставить не удалось.');
          }
        }).catch(mirrorError => this.logger?.warn?.('channels.telegram_bridge.outbound.failed', {
          postId: String(createdPost.id), message: String(mirrorError?.message || mirrorError)
        }));
      }
    } catch (pushError) {
      this.logger?.warn?.('channels.push.delivery.failed', { message: String(pushError?.message || pushError) });
    }
    if (input) input.value = '';
    if (mediaInput) mediaInput.value = '';
    this.notify?.('Публикация добавлена.');
    await this.open(channel.id);
  }

  async reactToPost(postId, emoji) {
    const user = this.getUser?.();
    const state = this.feedState;
    const channel = state?.channel || this.channel;
    if (!user?.id || !postId || !channel?.id) return;
    if (!(await this.#allowPlaintextChannelOperation(channel, user.id, 'reaction'))) return;
    if (!this.#isCurrentChannel(channel, user.id, state)) {
      this.notify?.('Операция отменена: аккаунт или канал изменился.');
      return;
    }
    const client = this.repository?.client;
    if (!client) { this.notify?.('Нет подключения к базе.'); return; }
    const { error } = await client.from('channel_reactions').upsert({
      post_id: postId,
      user_id: user.id,
      emoji: emoji || '👍'
    });
    if (error) this.notify?.(error.message);
    else {
      this.notify?.('Реакция добавлена.');
      if (channel?.id) await this.open(channel.id);
    }
  }

  dispose() {
    this.close();
    this.window?.removeEventListener?.('rim:e2e-message', this.e2eMessageHandler);
    this.window?.removeEventListener?.('keydown', this.keydownHandler);
  }
}
