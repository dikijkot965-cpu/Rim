import test from 'node:test';
import assert from 'node:assert/strict';
import { bindOwnedGlobal } from '../src/core/global-lease.js';

test('global lease restores the previous handler on disposal', () => {
  const previous = () => 'previous';
  const target = { route: previous };
  const dispose = bindOwnedGlobal(target, 'route', () => 'owned');
  assert.equal(target.route(), 'owned');
  dispose();
  assert.equal(target.route, previous);
});

test('nested global leases restore the live parent after child disposal', () => {
  const target = {};
  const disposeParent = bindOwnedGlobal(target, 'route', () => 'parent');
  const parent = target.route;
  const disposeChild = bindOwnedGlobal(target, 'route', () => 'child');
  assert.notEqual(target.route, parent);
  disposeChild();
  assert.equal(target.route, parent);
  disposeParent();
  assert.equal(target.route, undefined);
});

test('out-of-order disposal skips a dead parent lease', () => {
  const target = {};
  const disposeParent = bindOwnedGlobal(target, 'route', () => 'parent');
  const disposeChild = bindOwnedGlobal(target, 'route', () => 'child');
  disposeParent();
  const child = target.route;
  disposeChild();
  assert.equal(target.route, undefined);
  assert.notEqual(child, undefined);
});

test('foreign replacement is never overwritten by disposal', () => {
  const target = {};
  const dispose = bindOwnedGlobal(target, 'route', () => 'owned');
  const foreign = () => 'foreign';
  target.route = foreign;
  dispose();
  assert.equal(target.route, foreign);
});

test('disposing an older lease leaves the newer owner intact', () => {
  const target = {};
  const disposeOlder = bindOwnedGlobal(target, 'route', () => 'older');
  const disposeNewer = bindOwnedGlobal(target, 'route', () => 'newer');
  const newer = target.route;
  disposeOlder();
  assert.equal(target.route, newer);
  disposeNewer();
  assert.equal(target.route, undefined);
});

test('shell surface leases every global route it installs directly', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/composition/shell-surface.js', import.meta.url), 'utf8');
  for (const name of [
    'signOut',
    'openNotificationSettings',
    'saveNotificationSettings',
    'subscribePushLocally',
    'unsubscribePushLocally',
    'openMemberCard',
    'rimCalls',
    'openMorePage',
    'openToolsPage',
    'newDirectChat',
    'openImperialCabinet',
    'rimRefreshConnectionStatus',
    'rimSearch',
    'rimSetSearchKind',
    'rimDoSearch'
  ]) {
    assert.match(source, new RegExp(`bindGlobal\\(['"]${name}['"]`), `${name} must be lifecycle-owned`);
  }
  assert.match(source, /for \(const cleanup of globalCleanups\.reverse\(\)\) cleanup\(\)/);
});

test('global lease preserves an own property whose previous value is undefined', () => {
  const target = { route: undefined };
  const cleanup = bindOwnedGlobal(target, 'route', () => 'owned');
  cleanup();
  assert.equal(Object.hasOwn(target, 'route'), true);
  assert.equal(target.route, undefined);
});

test('nested leases with the same primitive marker preserve the live child', () => {
  const target = { owned: false };
  const disposeParent = bindOwnedGlobal(target, 'owned', true);
  const disposeChild = bindOwnedGlobal(target, 'owned', true);

  disposeParent();
  assert.equal(target.owned, true, 'disposing the parent must not clear the child marker');

  disposeChild();
  assert.equal(target.owned, false, 'the final owner restores the original marker');
});
