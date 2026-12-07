import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatInfoController } from '../src/application/chat-info-controller.js';

function makeClient({ members = [], profiles = [], insertError = null } = {}) {
  return {
    from(table) {
      if (table === 'conversation_members') {
        return {
          select() {
            return {
              eq() {
                return Promise.resolve({ data: members, error: null });
              }
            };
          },
          insert() {
            return Promise.resolve({ data: null, error: insertError });
          }
        };
      }
      if (table === 'profiles') {
        return {
          select() {
            return {
              in() {
                return Promise.resolve({ data: profiles, error: null });
              },
              eq() {
                return {
                  maybeSingle() {
                    return Promise.resolve({
                      data: profiles[0] || null,
                      error: profiles[0] ? null : new Error('not found')
                    });
                  }
                };
              }
            };
          }
        };
      }
      return {
        select() {
          return {
            eq() {
              return Promise.resolve({ data: [], error: null });
            }
          };
        }
      };
    }
  };
}

test('open rejects when no active conversation', async () => {
  const ctrl = new ChatInfoController({
    client: makeClient(),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => null,
    showModal: () => {}
  });
  const result = await ctrl.open();
  assert.equal(result.ok, false);
});

test('pending E2E group explains that plaintext sending is blocked', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'pending-group', type: 'group', is_private: true, e2e_mode: 'pending' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  const result = await ctrl.open();
  assert.equal(result.ok, true);
  assert.match(modalHtml, /Настройка E2E не завершена/);
  assert.match(modalHtml, /Отправка открытого текста и вложений заблокирована/);
  assert.match(modalHtml, /Завершить настройку E2E/);
});

test('open renders members modal', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({
      members: [{ user_id: 'u2' }, { user_id: 'u3' }],
      profiles: [
        { id: 'u2', username: 'alice', display_name: 'Алиса' },
        { id: 'u3', username: 'bob', display_name: 'Боб' }
      ]
    }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'group', title: 'Тест-группа' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null, createElement: () => ({ appendChild() {} }) } }
  });
  const result = await ctrl.open();
  assert.equal(result.ok, true);
  assert.match(modalHtml, /Тест-группа/);
  assert.match(modalHtml, /Алиса/);
  assert.match(modalHtml, /@alice/);
  assert.match(modalHtml, /Добавить участника/);
});

test('ordinary direct chat offers a separate secret E2E conversation with the peer', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }], profiles: [{ id: 'u2', username: 'alice' }] }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct', is_secret: false, e2e_mode: 'off' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  const result = await ctrl.open();
  assert.equal(result.ok, true);
  assert.match(modalHtml, /Создать отдельный секретный чат E2E/);
  assert.match(modalHtml, /data-peer-id="u2"/);
  assert.doesNotMatch(modalHtml, /onclick=/i);
});

test('open omits add-member for direct chats', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u2' }], profiles: [{ id: 'u2', username: 'alice' }] }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  await ctrl.open();
  assert.doesNotMatch(modalHtml, /Добавить участника/);
});

test('addGroupMember cancels on empty prompt', async () => {
  const ctrl = new ChatInfoController({
    client: makeClient(),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'group' }),
    windowRef: { prompt: () => null },
    showModal: () => {}
  });
  const result = await ctrl.addGroupMember();
  assert.equal(result.ok, true);
  assert.equal(result.value?.cancelled, true);
});


test('chat-info actions use DOM data attributes rather than interpolated inline JavaScript', async () => {
  const peerId = 'u2\" onmouseover=\"alert(1)';
  let modalHtml = '';
  let clickHandler = null;
  let invokedPeer = null;
  const card = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const root = { querySelector: selector => selector === '.rim-info-card' ? card : null };
  const document = { getElementById: id => id === 'modalRoot' ? root : null, querySelector: () => null };
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: peerId }] }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct', is_secret: false, e2e_mode: 'off' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document, closeModal() {}, startSecretChatWith(id) { invokedPeer = id; } }
  });
  await ctrl.open();
  assert.match(modalHtml, /data-rim-info-action=\"create-secret-chat\"/);
  assert.match(modalHtml, /data-peer-id="u2&quot; onmouseover=&quot;alert\(1\)"/);
  assert.doesNotMatch(modalHtml, /onclick=/i);
  assert.equal(typeof clickHandler, 'function');
  clickHandler({ target: { closest: () => ({ dataset: { rimInfoAction: 'create-secret-chat', peerId } }) } });
  assert.equal(invokedPeer, peerId);
});

test('member display names are escaped in both labels and avatar glyphs', async () => {
  let modalHtml = '';
  const hostileName = '<img src=x onerror=alert(1)>';
  const ctrl = new ChatInfoController({
    client: makeClient({
      members: [{ user_id: 'u1' }, { user_id: 'u2' }],
      profiles: [{ id: 'u2', username: 'alice', display_name: hostileName }]
    }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct', is_secret: false, e2e_mode: 'off' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  await ctrl.open();
  assert.match(modalHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(modalHtml, /<img src=x onerror=alert\(1\)>/);
  assert.match(modalHtml, /rim-info-avatar[^>]*>&lt;/);
});


test('secret direct invitation exposes accept and decline actions only to the recipient', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
    getUser: () => ({ id: 'u2' }),
    getActiveConversation: () => ({ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
    getE2EScopeRepository: () => ({
      getDirectInvitationStatus: async () => ({ ok: true, value: { accepted: false, created_by: 'u1', peer_user_id: 'u2', can_decline: true } })
    }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  const result = await ctrl.open();
  assert.equal(result.ok, true);
  assert.match(modalHtml, /data-rim-info-action="accept-secret-invitation"/);
  assert.match(modalHtml, /data-rim-info-action="decline-secret-invitation"/);
  assert.match(modalHtml, /Ожидается согласие собеседника/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="verify-e2e"/);
});

test('secret direct invitation exposes cancellation only to its creator', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
    getE2EScopeRepository: () => ({
      getDirectInvitationStatus: async () => ({ ok: true, value: { accepted: false, created_by: 'u1', peer_user_id: 'u2', can_cancel: true } })
    }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  await ctrl.open();
  assert.match(modalHtml, /data-rim-info-action="cancel-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="accept-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="decline-secret-invitation"/);
});

test('secret direct invitation status lookup failure hides all state-changing actions', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
    getUser: () => ({ id: 'u2' }),
    getActiveConversation: () => ({ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
    getE2EScopeRepository: () => ({
      getDirectInvitationStatus: async () => ({ ok: false, error: new Error('RPC unavailable') })
    }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  await ctrl.open();
  assert.match(modalHtml, /Состояние секретной переписки не подтверждено/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="accept-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="cancel-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="decline-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="verify-e2e"/);
});


test('cancel and decline controls stay hidden until the server advertises deployed capabilities', async () => {
  const makeController = async (userId, htmlRef) => {
    const ctrl = new ChatInfoController({
      client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
      getUser: () => ({ id: userId }),
      getActiveConversation: () => ({ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
      getE2EScopeRepository: () => ({
        getDirectInvitationStatus: async () => ({ ok: true, value: { accepted: false, created_by: 'u1', peer_user_id: 'u2' } })
      }),
      showModal: html => { htmlRef.value = html; },
      windowRef: { document: { querySelector: () => null } }
    });
    await ctrl.open();
  };
  const creator = { value: '' };
  const recipient = { value: '' };
  await makeController('u1', creator);
  await makeController('u2', recipient);
  assert.doesNotMatch(creator.value, /data-rim-info-action="cancel-secret-invitation"/);
  assert.match(recipient.value, /data-rim-info-action="accept-secret-invitation"/);
  assert.doesNotMatch(recipient.value, /data-rim-info-action="decline-secret-invitation"/);
});


test('secret direct chats with off or pending E2E mode expose no plaintext or invitation actions', async () => {
  for (const mode of ['off', 'pending']) {
    let modalHtml = '';
    const ctrl = new ChatInfoController({
      client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
      getUser: () => ({ id: 'u2' }),
      getActiveConversation: () => ({ id: 'secret-corrupt', type: 'direct', is_secret: true, e2e_mode: mode }),
      getE2EScopeRepository: () => ({
        getDirectInvitationStatus: async () => { throw new Error('Status lookup must not run for an invalid E2E mode'); }
      }),
      showModal: html => { modalHtml = html; },
      windowRef: { document: { querySelector: () => null } }
    });
    await ctrl.open();
    assert.match(modalHtml, /Состояние секретной переписки не подтверждено/);
    assert.doesNotMatch(modalHtml, /data-rim-info-action="accept-secret-invitation"/);
    assert.doesNotMatch(modalHtml, /data-rim-info-action="decline-secret-invitation"/);
    assert.doesNotMatch(modalHtml, /data-rim-info-action="cancel-secret-invitation"/);
    assert.doesNotMatch(modalHtml, /data-rim-info-action="verify-e2e"/);
  }
});


test('existing messages hide cancel and decline while preserving recipient acceptance', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
    getUser: () => ({ id: 'u2' }),
    getActiveConversation: () => ({ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
    getE2EScopeRepository: () => ({
      getDirectInvitationStatus: async () => ({
        ok: true,
        value: {
          accepted: false,
          created_by: 'u1',
          peer_user_id: 'u2',
          has_messages: true,
          can_accept: true,
          can_cancel: false,
          can_decline: false
        }
      })
    }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  await ctrl.open();
  assert.match(modalHtml, /data-rim-info-action="accept-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="decline-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="cancel-secret-invitation"/);
  assert.match(modalHtml, /В переписке уже есть сообщения/);
});

test('pending pair relay envelopes hide cancel/decline but preserve recipient acceptance', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
    getUser: () => ({ id: 'u2' }),
    getActiveConversation: () => ({ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
    getE2EScopeRepository: () => ({
      getDirectInvitationStatus: async () => ({
        ok: true,
        value: {
          accepted: false,
          created_by: 'u1',
          peer_user_id: 'u2',
          has_unexpired_pair_relay_envelopes: true,
          can_accept: true,
          can_cancel: false,
          can_decline: false
        }
      })
    }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  await ctrl.open();
  assert.match(modalHtml, /data-rim-info-action="accept-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="decline-secret-invitation"/);
  assert.doesNotMatch(modalHtml, /data-rim-info-action="cancel-secret-invitation"/);
  assert.match(modalHtml, /в E2E-ретрансляторе ещё сохраняются неистёкшие конверты/);
});
