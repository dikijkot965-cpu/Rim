import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildZladenTriggerCommand,
  buildZladenJoinTriggerCommand,
  isZladenCommandText,
  ZladenGroupConsoleController
} from '../src/application/zladen-group-console-controller.js';

test('Zladen trigger form builds a valid message-reply command', () => {
  assert.equal(
    buildZladenTriggerCommand({
      name: 'greeting',
      matchType: 'contains',
      matchValue: 'добрый день',
      actionType: 'reply',
      actionValue: 'Здравствуйте!'
    }),
    'триггер добавить greeting | contains:добрый день | reply:Здравствуйте!'
  );
});

test('Zladen trigger form bounds daily point grants and rejects command injection separators', () => {
  assert.equal(
    buildZladenTriggerCommand({
      name: 'daily-welcome',
      matchType: 'starts_with',
      matchValue: 'привет',
      actionType: 'grant',
      actionValue: '25'
    }),
    'триггер добавить daily-welcome | starts_with:привет | grant:25'
  );
  assert.throws(() => buildZladenTriggerCommand({
    name: 'bad|name', matchType: 'contains', matchValue: 'привет',
    actionType: 'reply', actionValue: 'ok'
  }), /символа \|/);
  assert.throws(() => buildZladenTriggerCommand({
    name: 'welcome', matchType: 'contains', matchValue: 'привет',
    actionType: 'grant', actionValue: '1001'
  }), /от 1 до 1000/);
  assert.throws(() => buildZladenTriggerCommand({
    name: 'welcome', matchType: 'contains', matchValue: 'x',
    actionType: 'reply', actionValue: 'ok'
  }), /минимум два символа/);
});

test('Zladen join trigger form creates a safe greeting command', () => {
  assert.equal(
    buildZladenJoinTriggerCommand({ name: 'new-member', text: 'Добро пожаловать!' }),
    'триггер приветствие new-member | reply:Добро пожаловать!'
  );
});

test('Zladen command console refuses plaintext commands in pending and required E2E scopes', async () => {
  for (const e2e_mode of ['pending', 'required']) {
    const inserted = [];
    const notices = [];
    const client = {
      from(table) {
        if (table === 'conversations') return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { id: 'g1', type: 'group', e2e_mode }, error: null })
        };
        if (table === 'chat_messages') return {
          insert(value) { inserted.push(value); return this; },
          select() { return this; },
          maybeSingle: async () => ({ data: { id: 'm1' }, error: null })
        };
        throw new Error('unexpected table ' + table);
      }
    };
    const controller = new ZladenGroupConsoleController({
      client, getUser: () => ({ id: 'u1' }), notify: message => notices.push(message),
      windowRef: {}
    });
    controller.group = { id: 'g1' };
    assert.equal(await controller.sendCommand('/menu'), false);
    assert.equal(inserted.length, 0);
    assert.match(notices[0], /E2E/);
  }
});

test('Zladen command console posts a command only to an ordinary group', async () => {
  const inserted = [];
  const opened = [];
  const client = {
    from(table) {
      if (table === 'conversations') return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: { id: 'g1', type: 'group', e2e_mode: 'off' }, error: null })
      };
      if (table === 'chat_messages') return {
        insert(value) { inserted.push(value); return this; },
        select() { return this; },
        maybeSingle: async () => ({ data: { id: 'm1' }, error: null })
      };
      throw new Error('unexpected table ' + table);
    }
  };
  const controller = new ZladenGroupConsoleController({
    client, getUser: () => ({ id: 'u1' }), notify: () => {},
    windowRef: {
      closeModal() {},
      async openConversation(id) { opened.push(id); },
      async loadMessages() {}
    }
  });
  controller.group = { id: 'g1' };
  assert.equal(await controller.sendCommand('/menu'), true);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].conversation_id, 'g1');
  assert.equal(inserted[0].sender_id, 'u1');
  assert.equal(inserted[0].body, '/menu');
  assert.match(inserted[0].client_message_id, /^zladen-ui:/);
  assert.deepEqual(opened, ['g1']);
});


test('Russian natural-language commands are accepted without a slash', () => {
  for (const command of ['меню', 'помощь', 'бан @user причина', 'мут @user 10 причина', 'разбан @user', 'правила']) {
    assert.equal(isZladenCommandText(command), true, command);
  }
  for (const text of ['', 'просто обычное сообщение', '/menu\nban @user', 'меню\u0000']) {
    assert.equal(isZladenCommandText(text), false, JSON.stringify(text));
  }
});

test('Zladen console sends Russian commands unchanged to the group', async () => {
  const inserted = [];
  const client = {
    from(table) {
      if (table === 'conversations') return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: { id: 'g1', type: 'group', e2e_mode: 'off' }, error: null })
      };
      if (table === 'chat_messages') return {
        insert(value) { inserted.push(value); return this; },
        select() { return this; },
        maybeSingle: async () => ({ data: { id: 'm2' }, error: null })
      };
      throw new Error('unexpected table ' + table);
    }
  };
  const controller = new ZladenGroupConsoleController({
    client, getUser: () => ({ id: 'u1' }), notify: () => {}, windowRef: {}
  });
  controller.group = { id: 'g1' };
  assert.equal(await controller.sendCommand('меню'), true);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].body, 'меню');
  assert.match(inserted[0].client_message_id, /^zladen-ui:/);
});

test('Russian command allowlist covers server-supported commands but rejects ordinary text', () => {
  for (const command of [
    'меню', 'помощь', 'статистика', 'правила', 'админы', 'предупреждения',
    'команды', 'баланс', 'пинг', 'инфо', 'бан @user причина', 'разбан @user',
    'мут @user 10 причина', 'размут @user', 'кик @user', 'варн @user причина',
    'фильтр слово добавить фраза', 'триггеры список', 'клан создать slug',
    'псевдоним добавить test команда', 'правакоманд список',
    'установитьправила текст', 'приветствие текст', 'помоги', 'злыдя', 'возможности',
    'администраторы', 'предупреди @user причина', 'мой профиль', 'моя репутация',
    'фильтры статус', 'кланы список', 'напоминание список', 'напомни завтра встречу'
  ]) assert.equal(isZladenCommandText(command), true, command);
  for (const text of ['просто обычное сообщение', 'дуэль начать', 'игра начать', 'меню\\nбан @user']) {
    assert.equal(isZladenCommandText(text), false, JSON.stringify(text));
  }
});


test('opening two groups out of order cannot replace the newer group console', async () => {
  const pending = new Map();
  const shown = [];
  const root = { addEventListener() {}, removeEventListener() {} };
  const client = {
    from(table) {
      if (table === 'conversations') {
        let id = '';
        return {
          select() { return this; },
          eq(_column, value) { id = value; return this; },
          maybeSingle() { return new Promise(resolve => pending.set(id, resolve)); }
        };
      }
      if (table === 'conversation_members') return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: { role: 'owner' }, error: null })
      };
      throw new Error('unexpected table ' + table);
    }
  };
  const controller = new ZladenGroupConsoleController({
    client,
    getUser: () => ({ id: 'u1' }),
    zladenService: { getPublicProfile: async () => ({ ok: false }) },
    documentRef: { querySelector: () => root },
    windowRef: { showModal: html => shown.push(html) },
    notify: () => {}
  });
  const first = controller.open('g1');
  const second = controller.open('g2');
  pending.get('g2')({ data: { id: 'g2', type: 'group', title: 'Вторая', created_by: 'u1', e2e_mode: 'off' }, error: null });
  assert.equal(await second, true);
  pending.get('g1')({ data: { id: 'g1', type: 'group', title: 'Первая', created_by: 'u1', e2e_mode: 'off' }, error: null });
  assert.equal(await first, false);
  assert.equal(shown.length, 1);
  assert.match(shown[0], /Вторая/);
  assert.match(shown[0], /data-command="меню" disabled/);
  assert.match(shown[0], /name="command"[^>]* disabled/);
  controller.dispose();
});

test('a command lookup finishing after the console switches groups cannot post into the new group', async () => {
  let resolveLookup;
  const inserted = [];
  const client = {
    from(table) {
      if (table === 'conversations') return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: () => new Promise(resolve => { resolveLookup = resolve; })
      };
      if (table === 'chat_messages') return {
        insert(value) { inserted.push(value); return this; },
        select() { return this; },
        maybeSingle: async () => ({ data: { id: 'm1' }, error: null })
      };
      throw new Error('unexpected table ' + table);
    }
  };
  const controller = new ZladenGroupConsoleController({
    client, getUser: () => ({ id: 'u1' }), notify: () => {}, windowRef: {}
  });
  controller.group = { id: 'g1' };
  const sending = controller.sendCommand('меню');
  controller.group = { id: 'g2' };
  resolveLookup({ data: { id: 'g1', type: 'group', e2e_mode: 'off' }, error: null });
  assert.equal(await sending, false);
  assert.equal(inserted.length, 0);
});


test('late analytics responses from a previous group cannot overwrite the current group panel', async () => {
  const analytics = new Map();
  let activeTarget = null;
  const root = {
    addEventListener() {},
    removeEventListener() {},
    querySelector(selector) { return selector === '[data-zc-analytics]' ? activeTarget : null; }
  };
  const client = {
    from(table) {
      if (table === 'conversations') {
        let id = '';
        return {
          select() { return this; },
          eq(_column, value) { id = value; return this; },
          maybeSingle: async () => ({
            data: { id, type: 'group', title: id, created_by: 'u1', e2e_mode: 'off' },
            error: null
          })
        };
      }
      if (table === 'conversation_members') return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: { role: 'owner' }, error: null })
      };
      throw new Error('unexpected table ' + table);
    },
    rpc(_name, args) {
      return new Promise(resolve => analytics.set(args.p_conversation_id, resolve));
    }
  };
  const controller = new ZladenGroupConsoleController({
    client,
    getUser: () => ({ id: 'u1' }),
    zladenService: { getPublicProfile: async () => ({ ok: false }) },
    documentRef: { querySelector: () => root },
    windowRef: {
      showModal(html) {
        activeTarget = { innerHTML: html };
      }
    },
    notify: () => {}
  });
  await controller.open('g1');
  const firstTarget = activeTarget;
  await controller.open('g2');
  const secondTarget = activeTarget;
  analytics.get('g1')({ data: { member_count: 111, top_members: [], recent_actions: [] }, error: null });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(firstTarget.innerHTML.includes('111'), false);
  assert.equal(secondTarget.innerHTML.includes('111'), false);
  analytics.get('g2')({ data: { member_count: 222, top_members: [], recent_actions: [] }, error: null });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(secondTarget.innerHTML, /222/);
  controller.dispose();
});


test('sending a command converts a rejected Supabase request into a handled result', async () => {
  const notices = [];
  const controller = new ZladenGroupConsoleController({
    client: {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => { throw new Error('temporary network failure'); }
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    notify: message => notices.push(message),
    windowRef: {}
  });
  controller.group = { id: 'g1' };
  assert.equal(await controller.sendCommand('меню'), false);
  assert.match(notices[0], /Проверьте соединение/);
});


test('Zladen group console prevents duplicate form submissions while a command is pending', async () => {
  const inserted = [];
  let releaseLookup;
  const lookup = new Promise(resolve => { releaseLookup = resolve; });
  const button = { disabled: false };
  const form = {
    dataset: { zcf: 'command' },
    querySelectorAll: () => [button],
    setAttribute() {},
    removeAttribute() {},
    reset() { this.resetCount = (this.resetCount || 0) + 1; }
  };
  const root = { contains: value => value === form };
  const controller = new ZladenGroupConsoleController({
    client: {
      from(table) {
        if (table === 'conversations') return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: () => lookup
        };
        if (table === 'chat_messages') return {
          insert(value) { inserted.push(value); return this; },
          select() { return this; },
          maybeSingle: async () => ({ data: { id: 'm1' }, error: null })
        };
        throw new Error('unexpected table ' + table);
      }
    },
    getUser: () => ({ id: 'u1' }),
    notify: () => {},
    windowRef: { closeModal() {}, async openConversation() {}, async loadMessages() {} }
  });
  controller.group = { id: 'g1' };
  controller.root = root;

  const originalFormData = globalThis.FormData;
  globalThis.FormData = class {
    get(name) { return name === 'command' ? 'меню' : null; }
  };
  const event = { target: { closest: selector => selector === '[data-zcf]' ? form : null }, preventDefault() {} };
  try {
    controller.onSubmit(event);
    assert.equal(form.dataset.submitting, 'true');
    assert.equal(button.disabled, true);
    controller.onSubmit(event);
    assert.equal(inserted.length, 0);

    releaseLookup({ data: { id: 'g1', type: 'group', e2e_mode: 'off', is_secret: false }, error: null });
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(inserted.length, 1);
    assert.equal(form.resetCount, 1);
    assert.equal(form.dataset.submitting, undefined);
    assert.equal(button.disabled, false);
  } finally {
    globalThis.FormData = originalFormData;
    controller.dispose();
  }
});
