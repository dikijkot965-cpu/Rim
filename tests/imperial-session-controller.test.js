import test from 'node:test';
import assert from 'node:assert/strict';
import { ImperialSessionController } from '../src/application/imperial-session-controller.js';

test('loadRole marks superadmin as imperator', async () => {
  const windowRef = {};
  const controller = new ImperialSessionController({
    client: {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { role: 'superadmin' }, error: null })
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    windowRef
  });
  await controller.loadRole();
  assert.equal(controller.isImperator(), true);
  assert.equal(windowRef.IMPERIAL_FEATURES.admin, true);
  controller.dispose();
});

test('loadRole keeps non-admin false', async () => {
  const controller = new ImperialSessionController({
    client: {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { role: 'user' }, error: null })
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    windowRef: {}
  });
  await controller.loadRole();
  assert.equal(controller.isImperator(), false);
});

test('loadRole safely handles a missing browser window', async () => {
  const controller = new ImperialSessionController({ getUser: () => null, windowRef: undefined });
  const state = await controller.loadRole();
  assert.equal(state.admin, false);
  assert.equal(state.role, null);
});

test('loadRole ignores a stale response after the account changes', async () => {
  let resolveRole;
  let currentUser = { id: 'u1' };
  const controller = new ImperialSessionController({
    client: { from() { return {
      select() { return this; }, eq() { return this; },
      maybeSingle: () => new Promise(resolve => { resolveRole = resolve; })
    }; } },
    getUser: () => currentUser,
    windowRef: {}
  });
  const pending = controller.loadRole();
  currentUser = { id: 'u2' };
  resolveRole({ data: { role: 'superadmin' }, error: null });
  await pending;
  assert.equal(controller.isAdmin(), false);
  assert.equal(controller.features.role, null);
});

test('loadNotificationBadge ignores a stale response after disposal', async () => {
  let resolveQuery;
  const controller = new ImperialSessionController({
    client: { from() {
      let filters = 0;
      return {
        select() { return this; },
        eq() { filters += 1; return filters === 2 ? new Promise(resolve => { resolveQuery = resolve; }) : this; }
      };
    } },
    getUser: () => ({ id: 'u1' }),
    windowRef: {}
  });
  const pending = controller.loadNotificationBadge();
  controller.dispose();
  resolveQuery({ count: 99, error: null });
  assert.equal(await pending, 0);
  assert.equal(controller.features.notificationCount, 0);
});
