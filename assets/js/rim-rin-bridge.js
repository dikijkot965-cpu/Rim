/* RIM ↔ RIN embedded bridge.
 * Embedded RIN uses the already authenticated RIM Supabase session.
 * No separate RIM ID login is required inside the RIM application.
 */
(() => {
  'use strict';
  const RIN_ORIGIN = 'https://rin-ai.dikijkot965.workers.dev';
  const RIN_URL = RIN_ORIGIN + '/?embedded=1&v=0.3.0-20261209';
  const state = {
    oauthBusy: false, installBusy: false, authListenerReady: false,
    conversationId: null, botUserId: null, frame: null, overlay: null,
    subscriptions: new Map(), triggerBusy: new Set(), returnTo: 'tools',
    bodyOverflow: ''
  };
  const db = () => window.__RIM_LEGACY_CONTEXT?.db || window.db || null;
  const user = () => window.__RIM_LEGACY_CONTEXT?.getUser?.() || window.currentUser || null;
  const notify = message => {
    try { window.__RIM_LEGACY_CONTEXT?.notify?.(message); }
    catch { console.info('[RIN]', message); }
  };
  async function invoke(action, payload = {}) {
    const client = db();
    if (!client?.functions) throw new Error('Сервис РИН пока не подключён.');
    const { data, error } = await client.functions.invoke('rim-rin', { body: { action, ...payload } });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    if (data?.ok === false) throw new Error(data.error || 'Запрос РИН отклонён.');
    return data?.result ?? data;
  }

  async function ensureInstalled() {
    if (!user()?.id || state.installBusy) return;
    state.installBusy = true;
    try {
      const result = await invoke('install');
      state.conversationId = result.conversation_id || null;
      state.botUserId = result.bot_user_id || null;
      window.__RIM_RIN_CONVERSATION_ID = state.conversationId;
      window.__RIM_RIN_BOT_USER_ID = state.botUserId;
      window.__RIM_RIN_INSTALL_DONE = true;
      if (result.installed) {
        await window.loadConversations?.();
        window.renderConversationList?.();
      }
      await refreshSubscriptions();
    } catch (error) {
      console.warn('[RIN] install deferred:', error?.message || error);
      window.__RIM_RIN_INSTALL_ERROR = String(error?.message || error);
    } finally { state.installBusy = false; }
  }

  function closeRinChat() {
    if (!state.overlay) return;
    state.overlay.remove();
    state.overlay = null;
    state.frame = null;
    document.body.style.overflow = state.bodyOverflow;
    if (state.returnTo === 'tools') {
      if (typeof window.openToolsPage === 'function') window.openToolsPage();
      else if (typeof window.openTools === 'function') window.openTools();
    } else if (typeof window.showSection === 'function') {
      window.showSection('chats');
    }
  }

  function openRinChat(source = 'tools') {
    if (!user()?.id) {
      notify('Сначала войдите в RIM. Отдельная авторизация РИН не нужна.');
      return false;
    }
    if (state.overlay) return true;
    state.returnTo = source === 'chat' ? 'chat' : 'tools';
    const overlay = document.createElement('section');
    overlay.id = 'rimRinFullscreen';
    overlay.setAttribute('aria-label', 'РИН — Русская Императорская Нейросеть');
    overlay.style.cssText = [
      'position:fixed','inset:0','z-index:2147483000','display:flex',
      'flex-direction:column','width:100vw','height:100dvh','min-height:100dvh',
      'margin:0','padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)',
      'background:#101114','overflow:hidden'
    ].join(';');
    const header = document.createElement('header');
    header.style.cssText = 'height:48px;min-height:48px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 14px;background:#17191e;color:#f1f2f4;border-bottom:1px solid #30343d;font:600 13px system-ui,sans-serif';
    const heading = document.createElement('strong');
    heading.textContent = 'РИН · Русская Императорская Нейросеть';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Закрыть';
    close.setAttribute('aria-label', 'Закрыть РИН');
    close.style.cssText = 'border:1px solid #484e59;background:#22252b;color:#f1f2f4;border-radius:9px;padding:8px 13px;font:600 12px system-ui,sans-serif';
    close.addEventListener('click', closeRinChat);
    header.append(heading, close);

    const frame = document.createElement('iframe');
    frame.title = 'РИН — Русская Императорская Нейросеть';
    frame.referrerPolicy = 'strict-origin';
    frame.allow = 'clipboard-write';
    frame.setAttribute('allowfullscreen', '');
    frame.style.cssText = 'display:block;border:0;flex:1 1 auto;width:100%;height:calc(100dvh - 48px);min-height:0;background:#101114';
    // Set the reference and listeners BEFORE navigation so the first auth request cannot race the parent.
    state.frame = frame;
    frame.addEventListener('load', () => { void sendSessionToFrame(); });
    overlay.append(header, frame);
    state.bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    state.overlay = overlay;
    document.body.append(overlay);
    frame.src = RIN_URL;
    return true;
  }
  window.rimOpenRinChat = () => openRinChat('tools');
  window.rimCloseRinChat = closeRinChat;

  async function sendSessionToFrame() {
    const client = db();
    const target = state.frame?.contentWindow;
    if (!client?.auth || !target) return false;
    const { data, error } = await client.auth.getSession();
    const token = data?.session?.access_token;
    if (error || !token) {
      try { target.postMessage({ type: 'RIN_AUTH_ERROR', reason: 'RIM_SESSION_REQUIRED' }, RIN_ORIGIN); } catch {}
      return false;
    }
    try {
      target.postMessage({ type: 'RIN_AUTH', access_token: token }, RIN_ORIGIN);
      return true;
    } catch (error) {
      console.warn('[RIN] session handoff failed:', error?.message || error);
      return false;
    }
  }

  async function handleRinOAuthStart() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('rin_oauth_start') !== '1' || state.oauthBusy) return;
    const client = db();
    if (!client?.auth || !client?.functions) return;
    const { data, error } = await client.auth.getSession();
    if (error || !data?.session?.access_token) {
      notify('Войдите в RIM, чтобы подтвердить вход в отдельную веб-версию РИН.');
      return;
    }
    const stateValue = params.get('state') || '';
    const challenge = params.get('challenge') || '';
    const redirectUri = params.get('redirect_uri') || '';
    if (!/^[0-9a-f-]{36}$/i.test(stateValue) || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge) || redirectUri !== RIN_ORIGIN + '/auth/callback') {
      notify('Некорректный запрос авторизации РИН.');
      return;
    }
    state.oauthBusy = true;
    try {
      const result = await client.functions.invoke('rim-id/authorize', {
        body: {
          client_id: '9f7b1d5e-5c24-4c6b-8f7a-3d2e1a0b9c8d',
          redirect_uri: redirectUri, code_challenge: challenge,
          code_challenge_method: 'S256', scopes: ['openid', 'profile'], state: stateValue
        }
      });
      if (result.error) throw result.error;
      const redirectTo = result.data?.redirect_to || result.data?.result?.redirect_to;
      if (!redirectTo) throw new Error(result.data?.error || 'RIM ID не вернул адрес перенаправления.');
      const target = new URL(redirectTo);
      if (target.origin !== RIN_ORIGIN || target.pathname !== '/auth/callback') throw new Error('RIM ID вернул недопустимый адрес.');
      window.location.replace(target.toString());
    } catch (error) {
      state.oauthBusy = false;
      notify('Не удалось подтвердить вход РИН: ' + (error?.message || error));
      console.error('[RIN] PKCE authorize failed:', error);
    }
  }

  async function sendPopupAuth() {
    if (new URLSearchParams(window.location.search).get('rin_popup') !== '1' || !window.opener) return;
    const client = db();
    if (!client?.auth) return;
    const { data, error } = await client.auth.getSession();
    const accessToken = data?.session?.access_token;
    if (error || !accessToken) return;
    try {
      window.opener.postMessage({ type: 'RIN_AUTH', access_token: accessToken }, RIN_ORIGIN);
      window.setTimeout(() => window.close(), 250);
    } catch (error) { console.warn('[RIN] popup auth handoff failed:', error); }
  }

  function showRinForwardPicker(content) {
    const rows = window.__RIM_LEGACY_CONTEXT?.getConversations?.() || window.conversations || [];
    const targets = rows.filter(row => row && (row.id || row.conversation_id));
    if (!targets.length) { notify('Не удалось получить список чатов для пересылки.'); return; }
    document.getElementById('rimRinForwardPicker')?.remove();
    const layer = document.createElement('div');
    layer.id = 'rimRinForwardPicker';
    layer.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000b;display:grid;place-items:center;padding:16px';
    const panel = document.createElement('section');
    panel.style.cssText = 'width:min(440px,100%);max-height:80dvh;overflow:auto;background:#17191e;color:#f1f2f4;border:1px solid #55432e;border-radius:16px;padding:20px;font:14px system-ui,sans-serif';
    const title = document.createElement('h3');
    title.textContent = 'Переслать ответ РИН';
    title.style.cssText = 'margin:0 0 8px;font:500 22px Georgia';
    const note = document.createElement('p');
    note.textContent = 'Выберите личный чат, группу или канал. Для E2E-чатов текст будет передан в обычный защищённый редактор RIM; отправку выполняете вы.';
    note.style.cssText = 'font-size:12px;line-height:1.5;color:#aab0bb';
    const select = document.createElement('select');
    select.style.cssText = 'width:100%;padding:12px;background:#101216;color:#fff;border:1px solid #414651;border-radius:9px;margin:10px 0';
    for (const row of targets) {
      const id = String(row.id || row.conversation_id);
      const type = String(row.type || row.kind || 'chat');
      const name = String(row.title || row.name || row.display_name || 'Без названия');
      const option = document.createElement('option');
      option.value = id;
      option.textContent = name + ' · ' + type + (row.e2e_mode && row.e2e_mode !== 'off' ? ' · E2E' : '');
      select.append(option);
    }
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px';
    const cancel = document.createElement('button');
    cancel.textContent = 'Отмена';
    const forward = document.createElement('button');
    forward.textContent = 'Открыть чат';
    for (const button of [cancel, forward]) button.style.cssText = 'border:1px solid #55432e;border-radius:9px;padding:10px 14px;background:#252830;color:#f1f2f4';
    cancel.onclick = () => layer.remove();
    forward.onclick = () => {
      const target = targets.find(row => String(row.id || row.conversation_id) === select.value);
      if (!target) return;
      layer.remove();
      closeRinChat();
      const id = String(target.id || target.conversation_id);
      let opening;
      try {
        if (String(target.type || target.kind).toLowerCase() === 'channel' && typeof window.openChannel === 'function') opening = window.openChannel(id);
        else if (typeof window.openConversation === 'function') opening = window.openConversation(id);
        else if (typeof window.openChat === 'function') opening = window.openChat(id);
        else throw new Error('Обработчик открытия чата недоступен.');
      } catch (error) {
        notify('Не удалось открыть выбранный чат: ' + (error?.message || error));
        return;
      }

      Promise.resolve(opening).then(async result => {
        if (result?.ok === false) throw result.error || new Error('Не удалось открыть выбранную переписку.');
        // Modular navigation resolves after the selected conversation is loaded.
        // Legacy/channel openers may return before their composer is mounted, so
        // wait briefly for the target shell instead of relying on a fixed 450 ms race.
        const activeId = () => String(
          window.__RIM_LEGACY_CONTEXT?.getActiveConversation?.()?.id
          || window.activeConversation?.id
          || ''
        );
        let input = null;
        for (let attempt = 0; attempt < 25; attempt += 1) {
          input = document.getElementById('messageInput');
          const selectedId = activeId();
          if (input && selectedId === id) break;
          input = null;
          await new Promise(resolve => window.setTimeout(resolve, 80));
        }
        if (!input) throw new Error('Чат не успел подготовить поле сообщения. Ответ РИН не был отправлен.');
        input.value = content;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        try { input.focus({ preventScroll: true }); } catch { input.focus(); }
        notify('Ответ РИН вставлен в редактор. В секретной переписке RIM применит её E2E-шифрование. Проверьте адресата и нажмите «Отправить».');
      }).catch(error => {
        notify('Не удалось подготовить пересылку: ' + (error?.message || error));
      });
    };
    actions.append(cancel, forward);
    panel.append(title, note, select, actions);
    layer.append(panel);
    layer.addEventListener('click', event => { if (event.target === layer) layer.remove(); });
    document.body.append(layer);
  }

  window.addEventListener('message', event => {
    if (event.origin !== RIN_ORIGIN || event.source !== state.frame?.contentWindow) return;
    if (event.data?.type === 'RIN_AUTH_REQUEST') void sendSessionToFrame();
    if (event.data?.type === 'RIN_REFRESH_SUBSCRIPTIONS') void refreshSubscriptions();
    if (event.data?.type === 'RIN_CLOSE') closeRinChat();
    if (event.data?.type === 'RIN_FORWARD_REQUEST' && typeof event.data.content === 'string') {
      showRinForwardPicker(event.data.content.slice(0, 24000));
    }
  });

  function patchOpenConversation() {
    const original = window.openConversation;
    if (typeof original !== 'function' || original.__rimRinWrapped) return false;
    const wrapped = function(id, ...args) {
      const rinId = state.conversationId || window.__RIM_RIN_CONVERSATION_ID;
      if (rinId && String(id) === String(rinId)) {
        openRinChat('chat');
        return Promise.resolve(true);
      }
      return original.call(this, id, ...args);
    };
    wrapped.__rimRinWrapped = true;
    wrapped.__rimRinOriginal = original;
    window.openConversation = wrapped;
    return true;
  }

  async function refreshSubscriptions() {
    const client = db();
    if (!client?.channel || !user()?.id) return;
    let chats = [];
    try { chats = (await invoke('list_shared_chats')).chats || []; }
    catch (error) {
      console.warn('[RIN] chat permissions unavailable:', error?.message || error);
      return;
    }
    // The personal RIN direct chat keeps its reply trigger. Shared chats subscribe only
    // when this account explicitly enables background context capture for that chat.
    const eligible = new Set();
    if (state.conversationId) eligible.add(state.conversationId);
    for (const chat of chats) {
      if (chat.is_rin_direct !== true && chat.background_read_enabled === true) eligible.add(chat.id);
    }
    for (const [id, channel] of state.subscriptions) {
      if (!eligible.has(id)) {
        try { await client.removeChannel(channel); } catch {}
        state.subscriptions.delete(id);
      }
    }
    for (const id of eligible) {
      if (state.subscriptions.has(id)) continue;
      const channel = client.channel('rin-trigger-' + id).on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'chat_messages', filter: 'conversation_id=eq.' + id
      }, payload => {
        // Never forward message content from Realtime to RIN. Only the row ID is sent;
        // the Edge Function rechecks all consents before reading the body/context.
        const row = payload?.new || {};
        if (!row.id || row.sender_id === state.botUserId || state.triggerBusy.has(row.id)) return;
        state.triggerBusy.add(row.id);
        const action = id === state.conversationId ? 'trigger_chat' : 'capture_shared_message';
        void invoke(action, { conversation_id: id, message_id: row.id })
          .catch(error => console.warn('[RIN] realtime context sync ignored:', error?.message || error))
          .finally(() => state.triggerBusy.delete(row.id));
      }).subscribe();
      state.subscriptions.set(id, channel);
    }
  }

  function attachAuth() {
    const client = db();
    if (!client?.auth) return false;
    if (state.authListenerReady) return true;
    state.authListenerReady = true;
    client.auth.onAuthStateChange((event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
          window.setTimeout(() => {
            patchOpenConversation();
            void ensureInstalled();
            void sendPopupAuth();
            void sendSessionToFrame();
            void handleRinOAuthStart();
          }, 150);
        }
        if (event === 'SIGNED_OUT') {
          try { state.frame?.contentWindow?.postMessage({ type: 'RIN_SIGNED_OUT' }, RIN_ORIGIN); } catch {}
          for (const channel of state.subscriptions.values()) {
            try { void client.removeChannel(channel); } catch {}
          }
          state.subscriptions.clear();
          state.conversationId = null;
          state.botUserId = null;
          window.__RIM_RIN_CONVERSATION_ID = null;
          window.__RIM_RIN_BOT_USER_ID = null;
        }
    });
    client.auth.getSession().then(({ data, error }) => {
      if (!error && data?.session?.user) {
        patchOpenConversation();
        void ensureInstalled();
        void sendPopupAuth();
        void sendSessionToFrame();
        void handleRinOAuthStart();
      }
    }).catch(error => console.warn('[RIN] session bootstrap:', error));
    return true;
  }

  window.__RIM_RIN_REFRESH = refreshSubscriptions;
  window.__RIM_RIN_AFTER_INIT = () => {
    patchOpenConversation();
    void ensureInstalled();
  };

  // The app bundle is loaded asynchronously; retry binding rather than assuming it exists after 1.5 s.
  let attempts = 0;
  const bootstrapTimer = window.setInterval(() => {
    attempts += 1;
    patchOpenConversation();
    attachAuth();
    if (attempts >= 120 || (state.authListenerReady && window.openConversation?.__rimRinWrapped)) {
      window.clearInterval(bootstrapTimer);
    }
  }, 250);
  patchOpenConversation();
  attachAuth();
})();