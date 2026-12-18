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

test('ordinary direct chat info does not create a secret conversation or request peer acceptance', async () => {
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
  assert.doesNotMatch(modalHtml, /Создать отдельный секретный чат E2E|create-secret-chat|accept.*invitation/i);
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


test('chat-info actions use DOM data attributes for optional identity verification only', async () => {
  const peerId = 'u2" onmouseover="alert(1)';
  let modalHtml = '';
  let clickHandler = null;
  let verified = false;
  const card = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const root = { querySelector: selector => selector === '.rim-info-card' ? card : null };
  const document = { getElementById: id => id === 'modalRoot' ? root : null, querySelector: () => null };
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: peerId }] }),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document, rimVerifyE2E() { verified = true; } }
  });
  await ctrl.open();
  assert.match(modalHtml, /data-rim-info-action="verify-e2e"/);
  assert.match(modalHtml, /data-user-id="u2&quot; onmouseover=&quot;alert\\(1\\)"/);
  assert.doesNotMatch(modalHtml, /create-secret-chat|data-peer-id|onclick=|data-user-id="u2" onmouseover=/);
  assert.equal(typeof clickHandler, 'function');
  clickHandler({ target: { closest: () => ({ dataset: { rimInfoAction: 'verify-e2e' } }) } });
  assert.equal(verified, true);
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



test('secret direct chat exposes optional encrypted-link check without recipient consent actions', async () => {
  let modalHtml = '';
  const ctrl = new ChatInfoController({
    client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
    getUser: () => ({ id: 'u2' }),
    getActiveConversation: () => ({ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }),
    showModal: html => { modalHtml = html; },
    windowRef: { document: { querySelector: () => null } }
  });
  const result = await ctrl.open();
  assert.equal(result.ok, true);
  assert.match(modalHtml, /data-rim-info-action="verify-e2e"/);
  assert.match(modalHtml, /E2E-шифрование обязательно/);
  assert.match(modalHtml, /не требуется для отправки первого сообщения/);
  assert.match(modalHtml, /не заменяет сверку криптографического отпечатка/);
  assert.doesNotMatch(modalHtml, /accept-secret-invitation|decline-secret-invitation|cancel-secret-invitation|Ожидается согласие/);
});

test('secret direct chat with off or pending E2E mode remains quarantined', async () => {
  for (const mode of ['off', 'pending']) {
    let modalHtml = '';
    const ctrl = new ChatInfoController({
      client: makeClient({ members: [{ user_id: 'u1' }, { user_id: 'u2' }] }),
      getUser: () => ({ id: 'u2' }),
      getActiveConversation: () => ({ id: 'secret-corrupt', type: 'direct', is_secret: true, e2e_mode: mode }),
      showModal: html => { modalHtml = html; },
      windowRef: { document: { querySelector: () => null } }
    });
    await ctrl.open();
    assert.match(modalHtml, /Состояние секретной переписки не подтверждено/);
    assert.match(modalHtml, /открытый текст не используется/i);
    assert.doesNotMatch(modalHtml, /data-rim-info-action="verify-e2e"/);
    assert.doesNotMatch(modalHtml, /accept-secret-invitation|decline-secret-invitation|cancel-secret-invitation/);
  }
});

test('group member profile action routes to the selected public profile', async () => {
  let html=''; let clickHandler=null; let opened='';
  const modal={addEventListener(type,fn){if(type==='click')clickHandler=fn;},removeEventListener(){}};
  const doc={getElementById:id=>id==='modalRoot'?{querySelector:()=>modal}:null,querySelector:()=>null};
  const controller=new ChatInfoController({
    client:{from(){return {select(){return this;},eq(){return Promise.resolve({data:[{user_id:'u1'},{user_id:'u2'}],error:null});}};}},
    getActiveConversation:()=>({id:'c1',type:'group'}),
    getProfiles:async()=>({u1:{username:'owner',display_name:'Owner'},u2:{username:'reader',display_name:'Reader'}}),
    showModal:value=>{html=value;},
    documentRef:doc,
    windowRef:{document:doc,openUserProfile:id=>{opened=id;},closeModal(){}}
  });
  await controller.open();
  assert.match(html,/data-rim-info-action="profile"/);
  assert.match(html,/data-user-id="u2"/);
  assert.doesNotMatch(html,/onclick=/i);
  clickHandler({target:{closest:selector=>selector==='[data-rim-info-action]'?{dataset:{rimInfoAction:'profile',userId:'u2'}}:null}});
  assert.equal(opened,'u2');
});
