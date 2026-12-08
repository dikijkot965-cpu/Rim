/* RIM ↔ RIN bridge. RIN receives only the authenticated session token from this exact iframe origin. */
(() => {
  'use strict';
  const RIN_ORIGIN = 'https://rin-ai.dikijkot965.workers.dev';
  const RIN_URL = RIN_ORIGIN + '/?embedded=1';
  const state = { oauthBusy: false, installBusy: false, conversationId: null, botUserId: null, frame: null, subscriptions: new Map(), triggerBusy: new Set() };
  const db = () => window.db || window.__RIM_LEGACY_CONTEXT?.db || null;
  const user = () => window.__RIM_LEGACY_CONTEXT?.getUser?.() || window.currentUser || null;
  const notify = text => window.__RIM_LEGACY_CONTEXT?.notify?.(text) || console.info('[RIN]', text);
  async function invoke(action, payload = {}) {
    const client = db();
    if (!client?.functions) throw new Error('Сервис RIN пока не подключён.');
    const { data, error } = await client.functions.invoke('rim-rin', { body: { action, ...payload } });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    if (data?.ok === false) throw new Error(data.error || 'Запрос RIN отклонён.');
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
    } finally { state.installBusy = false; }
  }
  function getToolsBody() {
    if (typeof window.rimOpenTools === 'function') window.rimOpenTools();
    else if (typeof window.openTools === 'function') window.openTools();
    const section = document.getElementById('toolsSection');
    if (!section) return null;
    ['chatsSection','feedSection','channelsSection','musicSection','moreSection'].forEach(id => { const node = document.getElementById(id); if (node) { node.classList.add('hidden'); node.style.display = 'none'; } });
    section.classList.remove('hidden');
    section.style.display = 'flex';
    let body = section.querySelector('.rim-section-body');
    if (!body) {
      body = document.createElement('div');
      body.className = 'rim-section-body';
      section.append(body);
    }
    return body;
  }
  window.rimOpenRinChat = () => {
    if (!user()?.id) { notify('Войдите в RIM, чтобы открыть РИН.'); return; }
    const body = getToolsBody();
    if (!body) { notify('Не удалось открыть раздел инструментов.'); return; }
    body.replaceChildren();
    const panel = document.createElement('section');
    panel.className = 'rim-rin-embedded';
    panel.style.cssText = 'display:flex;flex-direction:column;min-height:65vh;height:calc(100dvh - 170px);border:1px solid var(--rim-border,#343943);border-radius:16px;overflow:hidden;background:var(--surface,#17191e)';
    const head = document.createElement('header');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid var(--rim-border,#343943)';
    const title = document.createElement('strong');
    title.textContent = 'РИН · Русская Императорская Нейросеть';
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = 'Закрыть'; close.className = 'secondary-button';
    close.addEventListener('click', () => { if (typeof window.rimOpenTools === 'function') window.rimOpenTools(); });
    head.append(title, close);
    const frame = document.createElement('iframe');
    frame.title = 'РИН — Русская Императорская Нейросеть';
    frame.src = RIN_URL;
    frame.referrerPolicy = 'strict-origin';
    frame.allow = 'clipboard-write';
    frame.style.cssText = 'border:0;flex:1;width:100%;min-height:560px;background:#101114';
    panel.append(head, frame);
    body.append(panel);
    state.frame = frame;
    window.__RIM_RIN_FRAME = frame;
    frame.addEventListener('load', () => sendSessionToFrame());
  };
  async function handleRinOAuthStart() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('rin_oauth_start') !== '1' || state.oauthBusy) return;
    const client = db();
    if (!client?.auth || !client?.functions) return;
    const { data, error } = await client.auth.getSession();
    if (error || !data?.session?.access_token) {
      notify('Войдите в RIM, чтобы подтвердить вход в РИН.');
      return;
    }
    const stateValue = params.get('state') || '';
    const challenge = params.get('challenge') || '';
    const redirectUri = params.get('redirect_uri') || '';
    if (!/^[0-9a-f-]{36}$/i.test(stateValue) || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge) || redirectUri !== 'https://rin-ai.dikijkot965.workers.dev/auth/callback') {
      notify('Некорректный запрос авторизации РИН.');
      return;
    }
    state.oauthBusy = true;
    try {
      const result = await client.functions.invoke('rim-id/authorize', {
        body: {
          client_id: '9f7b1d5e-5c24-4c6b-8f7a-3d2e1a0b9c8d',
          redirect_uri: redirectUri,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          scopes: ['openid', 'profile'],
          state: stateValue
        }
      });
      if (result.error) throw result.error;
      const redirectTo = result.data?.redirect_to || result.data?.result?.redirect_to;
      if (!redirectTo) throw new Error(result.data?.error || 'RIM ID не вернул адрес перенаправления.');
      const target = new URL(redirectTo);
      if (target.origin !== 'https://rin-ai.dikijkot965.workers.dev' || target.pathname !== '/auth/callback') throw new Error('RIM ID вернул недопустимый адрес.');
      window.location.replace(target.toString());
    } catch (error) {
      state.oauthBusy = false;
      notify('Не удалось подтвердить вход РИН: ' + (error?.message || error));
      console.error('[RIN] PKCE authorize failed:', error);
    }
  }
  async function sendSessionToFrame() {
    const client = db();
    if (!client?.auth || !state.frame?.contentWindow) return;
    const { data, error } = await client.auth.getSession();
    if (error || !data?.session?.access_token) return;
    state.frame.contentWindow.postMessage({ type: 'RIN_AUTH', access_token: data.session.access_token }, RIN_ORIGIN);
  }

  async function sendPopupAuth() {
    if (new URLSearchParams(window.location.search).get('rin_popup') !== '1' || !window.opener) return;
    const client = db();
    if (!client?.auth) return;
    const { data, error } = await client.auth.getSession();
    const accessToken = data?.session?.access_token;
    if (error || !accessToken) return;
    try { window.opener.postMessage({ type: 'RIN_AUTH', access_token: accessToken }, RIN_ORIGIN); window.setTimeout(() => window.close(), 250); }
    catch (error) { console.warn('[RIN] popup auth handoff failed:', error); }
  }
  window.addEventListener('message', event => {
    if (event.origin !== RIN_ORIGIN || event.source !== state.frame?.contentWindow) return;
    if (event.data?.type === 'RIN_AUTH_REQUEST') void sendSessionToFrame();
    if (event.data?.type === 'RIN_REFRESH_SUBSCRIPTIONS') void refreshSubscriptions();
    if (event.data?.type === 'RIN_CLOSE') {
      if (typeof window.rimOpenTools === 'function') window.rimOpenTools();
    }
  });
  function patchOpenConversation() {
    const original = window.openConversation;
    if (typeof original !== 'function' || original.__rimRinWrapped) return;
    const wrapped = function(id, ...args) {
      if (state.conversationId && String(id) === String(state.conversationId)) {
        window.rimOpenRinChat();
        return Promise.resolve(true);
      }
      return original.call(this, id, ...args);
    };
    wrapped.__rimRinWrapped = true;
    wrapped.__rimRinOriginal = original;
    window.openConversation = wrapped;
  }
  async function refreshSubscriptions() {
    const client = db();
    if (!client?.channel || !user()?.id) return;
    let chats = [];
    try { chats = (await invoke('list_shared_chats')).chats || []; }
    catch (error) { console.warn('[RIN] chat permissions unavailable:', error?.message || error); return; }
    const eligible = new Set(chats.filter(c => c.id === state.conversationId || c.consent?.read_enabled === true).map(c => c.id));
    for (const [id, channel] of state.subscriptions) {
      if (!eligible.has(id)) { try { await client.removeChannel(channel); } catch {} state.subscriptions.delete(id); }
    }
    for (const id of eligible) {
      if (state.subscriptions.has(id)) continue;
      const channel = client.channel('rin-trigger-' + id).on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'chat_messages', filter: 'conversation_id=eq.' + id
      }, payload => {
        const row = payload?.new || {};
        if (!row.id || row.sender_id === state.botUserId) return;
        if (state.triggerBusy.has(row.id)) return;
        state.triggerBusy.add(row.id);
        void invoke('trigger_chat', { conversation_id: id, message_id: row.id })
          .catch(error => console.warn('[RIN] trigger ignored:', error?.message || error))
          .finally(() => state.triggerBusy.delete(row.id));
      }).subscribe();
      state.subscriptions.set(id, channel);
    }
  }
  const originalSignOut = window.signOut;
  if (typeof originalSignOut === 'function' && !originalSignOut.__rimRinWrapped) {
    const wrapped = async function(...args) {
      for (const channel of state.subscriptions.values()) { try { await db()?.removeChannel(channel); } catch {} }
      state.subscriptions.clear();
      state.conversationId = null; state.botUserId = null;
      return originalSignOut.apply(this, args);
    };
    wrapped.__rimRinWrapped = true;
    window.signOut = wrapped;
  }
  window.__RIM_RIN_REFRESH = refreshSubscriptions;
  window.__RIM_RIN_AFTER_INIT = () => { patchOpenConversation(); void ensureInstalled(); };
  const client = db();
  if (client?.auth) {
    client.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) setTimeout(() => { patchOpenConversation(); void ensureInstalled(); void sendPopupAuth(); void sendSessionToFrame(); void handleRinOAuthStart(); }, 800);
      if (event === 'SIGNED_OUT') {
        try { state.frame?.contentWindow?.postMessage({ type: 'RIN_SIGNED_OUT' }, RIN_ORIGIN); } catch {}
        for (const channel of state.subscriptions.values()) { try { void client.removeChannel(channel); } catch {} }
        state.subscriptions.clear(); state.conversationId = null; state.botUserId = null;
      }
    });
    client.auth.getSession().then(({ data, error }) => {
      if (!error && data?.session?.user) setTimeout(() => { patchOpenConversation(); void ensureInstalled(); void sendPopupAuth(); void handleRinOAuthStart(); }, 2500);
    }).catch(error => console.warn('[RIN] session bootstrap:', error));
  }
  setTimeout(patchOpenConversation, 1500);
})();
