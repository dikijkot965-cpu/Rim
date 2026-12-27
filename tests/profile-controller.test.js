import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileController } from '../src/application/profile-controller.js';

test('saveFromDom validates username', async () => {
  const documentRef = {
    getElementById(id) {
      if (id === 'editUsername') return { value: 'ab' };
      if (id === 'editDisplayName') return { value: 'Name' };
      if (id === 'editBio') return { value: '' };
      if (id === 'editNameColor') return { value: '#fff' };
      if (id === 'avatarFile') return { files: [] };
      return null;
    }
  };
  const controller = new ProfileController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    documentRef
  });
  const result = await controller.saveFromDom();
  assert.equal(result.ok, false);
});

test('saveFromDom updates profile row', async () => {
  const calls = [];
  const documentRef = {
    getElementById(id) {
      if (id === 'editUsername') return { value: 'admiral' };
      if (id === 'editDisplayName') return { value: 'Адмирал' };
      if (id === 'editBio') return { value: 'bio' };
      if (id === 'editNameColor') return { value: '#c9a45d' };
      if (id === 'avatarFile') return { files: [] };
      return null;
    }
  };
  const controller = new ProfileController({
    client: {
      from(table) {
        return {
          upsert(payload, options) { calls.push(['upsert', table, payload, options]); return Promise.resolve({ error: null }); },
          update(payload) {
            calls.push(['update', table, payload]);
            return {
              eq() {
                return {
                  select() {
                    return {
                      single: async () => ({
                        data: { id: 'u1', username: 'admiral', display_name: 'Адмирал' },
                        error: null
                      })
                    };
                  }
                };
              }
            };
          }
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    getProfile: () => ({ id: 'u1' }),
    setProfile: p => calls.push(['set', p.username]),
    closeModal: () => calls.push('close'),
    notify: () => {},
    documentRef
  });
  const result = await controller.saveFromDom();
  assert.equal(result.ok, true);
  assert.ok(calls.some(c => c[0] === 'update' && c[1] === 'profiles'));
  assert.ok(calls.some(c => c[0] === 'upsert' && c[1] === 'profile_private_details'));
  assert.ok(calls.includes('close'));
});


test('saveFromDom enforces the database display-name limit before writes', async () => {
  let writes = 0;
  const documentRef = {
    getElementById(id) {
      if (id === 'editUsername') return { value: 'admiral' };
      if (id === 'editDisplayName') return { value: 'A'.repeat(41) };
      if (id === 'editBio') return { value: '' };
      if (id === 'editNameColor') return { value: '#c9a45d' };
      if (id === 'avatarFile') return { files: [] };
      return null;
    }
  };
  const controller = new ProfileController({
    client: { from() { writes += 1; throw new Error('No database write expected'); } },
    getUser: () => ({ id: 'u1' }),
    documentRef
  });
  const result = await controller.saveFromDom();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /1 до 40/);
  assert.equal(writes, 0);
});

test('saveFromDom rejects non-hex name colors before writes', async () => {
  let writes = 0;
  const documentRef = {
    getElementById(id) {
      if (id === 'editUsername') return { value: 'admiral' };
      if (id === 'editDisplayName') return { value: 'Адмирал' };
      if (id === 'editBio') return { value: '' };
      if (id === 'editNameColor') return { value: 'red; background:url(https://example.invalid)' };
      if (id === 'avatarFile') return { files: [] };
      return null;
    }
  };
  const controller = new ProfileController({
    client: { from() { writes += 1; throw new Error('No database write expected'); } },
    getUser: () => ({ id: 'u1' }),
    documentRef
  });
  const result = await controller.saveFromDom();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /корректный цвет/);
  assert.equal(writes, 0);
});

test('profile modal uses delegated DOM actions instead of inline JavaScript', async () => {
  let modalHtml = '';
  let clickHandler = null;
  let closed = 0;
  let openedCard = 0;
  let signedOut = 0;
  let removed = 0;
  const modal = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; }, removeEventListener(type, handler) { if (type === 'click' && handler === clickHandler) removed += 1; } };
  const root = { querySelector: selector => selector === '.modal' ? modal : null };
  const documentRef = { getElementById: id => id === 'modalRoot' ? root : null, querySelector: () => null };
  const client = { from(table) { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'u1', username: 'captain', display_name: 'Captain' } : null, error: null }) }; } };
  const controller = new ProfileController({
    client, getUser: () => ({ id: 'u1' }), documentRef,
    showModal: html => { modalHtml = html; },
    closeModal: () => { closed += 1; },
    windowRef: { document: documentRef, openMemberCard: () => { openedCard += 1; }, signOut: () => { signedOut += 1; } }
  });
  await controller.open();
  assert.doesNotMatch(modalHtml, /onclick=/i);
  assert.match(modalHtml, /data-rim-profile-action="save"/);
  assert.equal(typeof clickHandler, 'function');
  const dispatch = action => clickHandler({ target: { closest: selector => selector === '[data-rim-profile-action]' ? { dataset: { rimProfileAction: action } } : null } });
  dispatch('close'); dispatch('member-card'); dispatch('sign-out');
  assert.equal(closed, 1); assert.equal(openedCard, 1); assert.equal(signedOut, 1);
  controller.dispose();
  assert.equal(removed, 1);
});

test('disposed profile controller rejects future open and save operations', async () => {
  let databaseCalls = 0;
  const controller = new ProfileController({
    client: { from() { databaseCalls += 1; throw new Error('No database call expected'); } },
    getUser: () => ({ id: 'u1' }),
    documentRef: { getElementById: () => null }
  });
  controller.dispose();
  const opened = await controller.open();
  const ensured = await controller.ensureProfile();
  const loaded = await controller.loadProfile();
  const saved = await controller.saveFromDom();
  assert.equal(opened.ok, false);
  assert.equal(ensured.ok, false);
  assert.equal(loaded.ok, false);
  assert.equal(saved.ok, false);
  assert.equal(databaseCalls, 0);
});

test('own profile uses the structured RIM profile editor and preserves editable field contracts', async () => {
  let html = '';
  const modal = { addEventListener() {}, removeEventListener() {} };
  const root = { querySelector: () => modal };
  const doc = { getElementById: id => id === 'modalRoot' ? root : null, querySelector: () => null };
  const client = { from(table) { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: table === 'profiles' ? { id:'u1', username:'captain', display_name:'Captain', bio:'Hello' } : null, error:null }) }; } };
  const controller = new ProfileController({ client, getUser:()=>({id:'u1'}), documentRef:doc, showModal:value=>{html=value;} });
  await controller.open();
  for (const token of ['rim-profile-editor','rim-profile-hero','rim-profile-section','editDisplayName','editUsername','editBio','editBirthDate','editBirthDateVisibility','editNameColor','avatarFile','data-rim-profile-action="save"']) assert.ok(html.includes(token), 'missing profile UI contract: '+token);
  assert.doesNotMatch(html, /onclick=/i);
});

test('public profile view reads public fields only and never queries private birthday details', async () => {
  let selected=''; let html='';
  const modal={addEventListener(){},removeEventListener(){}};
  const doc={getElementById:id=>id==='modalRoot'?{querySelector:()=>modal}:null,querySelector:()=>null};
  const client={from(table){assert.equal(table,'profiles');return {select(columns){selected=columns;return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'u2',username:'reader',display_name:'Reader',bio:'Public bio',member_number:12},error:null})};}};
  const controller=new ProfileController({client,getUser:()=>({id:'u1'}),documentRef:doc,windowRef:{document:doc},showModal:value=>{html=value;}});
  const result=await controller.openPublicProfile('u2');
  assert.equal(result.ok,true);
  assert.match(selected,/bio/);
  assert.doesNotMatch(selected,/birth_date|profile_private_details/);
  assert.match(html,/Public bio/);
  assert.match(html,/@reader/);
  assert.match(html,/rim-public-profile/);
  assert.match(html,/rim-public-profile-topbar/);
  assert.match(html,/rim-tg-profile-hero/);
  assert.match(html,/rim-tg-profile-details/);
  assert.match(html,/rim-tg-profile-message/);
  assert.match(html,/data-rim-profile-action="copy-username"/);
  assert.match(html,/rim-tg-profile-id-row/);
  assert.match(html,/data-rim-profile-action="copy-profile-id"/);
  assert.match(html,/data-rim-profile-action="secret-chat"/);
  assert.match(html,/data-rim-profile-action="add-to-group"/);
  assert.match(html,/data-rim-profile-action="close"/);
});


test('public profile identifier action copies the complete opaque profile ID', async () => {
  let copied = '';
  const notices = [];
  const controller = new ProfileController({
    client: {},
    getUser: () => ({ id: 'viewer' }),
    documentRef: { getElementById: () => null },
    windowRef: { navigator: { clipboard: { writeText: async value => { copied = value; } } } },
    notify: value => notices.push(value)
  });
  const button = { dataset: { rimProfileAction: 'copy-profile-id', profileId: '12345678-90ab-cdef' } };
  controller.handleModalAction({ target: { closest: selector => selector === '[data-rim-profile-action]' ? button : null } });
  await Promise.resolve();
  assert.equal(copied, '12345678-90ab-cdef');
  assert.deepEqual(notices, ['ID профиля скопирован.']);
  controller.dispose();
});


function deferredProfileTest() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function profileEditorDocument() {
  const values = {
    editDisplayName: 'Адмирал',
    editUsername: 'admiral',
    editBio: 'bio',
    editBirthDate: '',
    editBirthDateVisibility: 'private',
    editNameColor: '#c9a45d'
  };
  return {
    getElementById(id) {
      if (id === 'avatarFile') return { files: [] };
      return Object.prototype.hasOwnProperty.call(values, id) ? { value: values[id] } : null;
    }
  };
}

test('loadProfile discards a pending profile response after the authenticated user changes', async () => {
  const profileRequest = deferredProfileTest();
  let userId = 'u1';
  let privateReads = 0;
  const applied = [];
  const controller = new ProfileController({
    client: {
      from(table) {
        if (table === 'profiles') return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: () => profileRequest.promise
        };
        privateReads += 1;
        throw new Error('Private details must not be queried for a stale session');
      }
    },
    getUser: () => ({ id: userId }),
    setProfile: value => applied.push(value),
    documentRef: profileEditorDocument()
  });

  const pending = controller.loadProfile();
  userId = 'u2';
  profileRequest.resolve({ data: { id: 'u1', username: 'old-user' }, error: null });
  const result = await pending;

  assert.equal(result.ok, false);
  assert.match(result.error.message, /Сеанс изменился/);
  assert.equal(privateReads, 0);
  assert.deepEqual(applied, []);
});

test('loadProfile does not publish private details when the account changes during that request', async () => {
  const privateRequest = deferredProfileTest();
  let userId = 'u1';
  const applied = [];
  const controller = new ProfileController({
    client: {
      from(table) {
        if (table === 'profiles') return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { id: 'u1', username: 'old-user' }, error: null })
        };
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: () => privateRequest.promise
        };
      }
    },
    getUser: () => ({ id: userId }),
    setProfile: value => applied.push(value),
    documentRef: profileEditorDocument()
  });

  const pending = controller.loadProfile();
  await Promise.resolve();
  await Promise.resolve();
  userId = 'u2';
  privateRequest.resolve({ data: { birth_date: '1990-01-01' }, error: null });
  const result = await pending;

  assert.equal(result.ok, false);
  assert.match(result.error.message, /Сеанс изменился/);
  assert.equal(controller.privateDetails, null);
  assert.deepEqual(applied, []);
});

test('newer profile load supersedes an older response even for the same account', async () => {
  const first = deferredProfileTest();
  const second = deferredProfileTest();
  const requests = [first, second];
  const applied = [];
  let reads = 0;
  const controller = new ProfileController({
    client: {
      from(table) {
        if (table === 'profiles') return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: () => requests[reads++].promise
        };
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: null, error: null })
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    setProfile: value => applied.push(value),
    documentRef: profileEditorDocument()
  });

  const older = controller.loadProfile();
  const newer = controller.loadProfile();
  second.resolve({ data: { id: 'u1', username: 'newer' }, error: null });
  const newerResult = await newer;
  first.resolve({ data: { id: 'u1', username: 'older' }, error: null });
  const olderResult = await older;

  assert.equal(newerResult.ok, true);
  assert.equal(newerResult.value.username, 'newer');
  assert.equal(olderResult.ok, false);
  assert.deepEqual(applied.map(profile => profile.username), ['newer']);
});

test('saveFromDom stops before private writes when the session changes during profile update', async () => {
  const updateRequest = deferredProfileTest();
  let userId = 'u1';
  let privateWrites = 0;
  const applied = [];
  const controller = new ProfileController({
    client: {
      from(table) {
        if (table === 'profiles') return {
          update() {
            return {
              eq() {
                return {
                  select() {
                    return { single: () => updateRequest.promise };
                  }
                };
              }
            };
          }
        }
        return {
          upsert() { privateWrites += 1; return Promise.resolve({ error: null }); }
        };
      }
    },
    getUser: () => ({ id: userId }),
    getProfile: () => ({ id: 'u1' }),
    setProfile: value => applied.push(value),
    documentRef: profileEditorDocument(),
    closeModal: () => assert.fail('Stale save must not close the active account modal'),
    notify: () => assert.fail('Stale save must not notify the active account')
  });

  const pending = controller.saveFromDom();
  await Promise.resolve();
  userId = 'u2';
  updateRequest.resolve({ data: { id: 'u1', username: 'admiral', display_name: 'Адмирал' }, error: null });
  const result = await pending;

  assert.equal(result.ok, false);
  assert.match(result.error.message, /Сеанс изменился/);
  assert.equal(privateWrites, 0);
  assert.deepEqual(applied, []);
});


test('ensureProfile coalesces concurrent creation attempts for the same account', async () => {
  const insertRequest = deferredProfileTest();
  let inserts = 0;
  let profileReads = 0;
  const applied = [];
  const controller = new ProfileController({
    client: {
      from(table) {
        if (table === 'profiles') return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => {
            profileReads += 1;
            return { data: null, error: null };
          },
          insert() {
            inserts += 1;
            return {
              select() { return this; },
              single: () => insertRequest.promise
            };
          }
        };
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: null, error: null })
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    setProfile: value => applied.push(value),
    documentRef: profileEditorDocument()
  });

  const first = controller.ensureProfile();
  const second = controller.ensureProfile();
  await Promise.resolve();
  await Promise.resolve();
  insertRequest.resolve({ data: { id: 'u1', username: 'user_u1' }, error: null });
  const [firstResult, secondResult] = await Promise.all([first, second]);

  assert.equal(firstResult.ok, true);
  assert.equal(secondResult.ok, true);
  assert.equal(profileReads, 1);
  assert.equal(inserts, 1);
  assert.equal(applied.length, 1);
});

test('loadProfile discards a signed-avatar response after the account changes', async () => {
  const avatarRequest = deferredProfileTest();
  let userId = 'u1';
  const applied = [];
  const controller = new ProfileController({
    client: {
      from(table) {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({
            data: table === 'profiles' ? { id: 'u1', username: 'captain', avatar_path: 'u1/avatar.webp' } : null,
            error: null
          })
        };
      },
      storage: {
        from() {
          return { createSignedUrl: () => avatarRequest.promise };
        }
      }
    },
    getUser: () => ({ id: userId }),
    setProfile: value => applied.push(value),
    documentRef: profileEditorDocument()
  });

  const pending = controller.loadProfile();
  await Promise.resolve();
  await Promise.resolve();
  userId = 'u2';
  avatarRequest.resolve({ data: { signedUrl: 'https://example.invalid/avatar' }, error: null });
  const result = await pending;

  assert.equal(result.ok, false);
  assert.match(result.error.message, /Сеанс изменился/);
  assert.deepEqual(applied, []);
});


test('openPublicProfile ignores an older response after a newer profile request', async () => {
  const olderRequest = deferredProfileTest();
  const newerRequest = deferredProfileTest();
  const requests = [olderRequest, newerRequest];
  let requestIndex = 0;
  let html = '';
  const modal = { addEventListener() {}, removeEventListener() {} };
  const root = { querySelector: selector => selector === '.modal' ? modal : null };
  const documentRef = {
    getElementById: id => id === 'modalRoot' ? root : null,
    querySelector: () => null
  };
  const controller = new ProfileController({
    client: {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: () => requests[requestIndex++].promise
        };
      }
    },
    getUser: () => ({ id: 'viewer' }),
    documentRef,
    showModal: value => { html = value; }
  });

  const older = controller.openPublicProfile('older-user');
  const newer = controller.openPublicProfile('newer-user');
  newerRequest.resolve({ data: { id: 'newer-user', username: 'newer', display_name: 'Newer profile' }, error: null });
  const newerResult = await newer;
  olderRequest.resolve({ data: { id: 'older-user', username: 'older', display_name: 'Older profile' }, error: null });
  const olderResult = await older;

  assert.equal(newerResult.ok, true);
  assert.equal(olderResult.ok, false);
  assert.match(html, /Newer profile/);
  assert.doesNotMatch(html, /Older profile/);
  controller.dispose();
});
