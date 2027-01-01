import test from 'node:test';
import assert from 'node:assert/strict';
import { bindSettingsSurface } from '../src/composition/settings-surface.js';

function eventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, handler) {
      const current = listeners.get(type) || new Set();
      current.add(handler);
      listeners.set(type, current);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    }
  };
}

test('settings surface restores all settings and profile globals and releases device listeners', () => {
  const keys = [
    '__RIM_PRIVACY_SETTINGS_OWNED',
    'applyTheme', 'applyLanguage', 'changeTheme', 'changeLanguage', 'saveSettings', 'loadSettings',
    'rimOpenDeviceLockSettings', 'rimOpenE2EDeviceLinkSettings', 'rimBeginE2EDeviceLink',
    'rimCopyE2EDeviceLinkCode', 'rimApproveE2EDeviceLink', 'rimRedeemE2EDeviceLink',
    'rimGenerateRecoveryPhrase', 'rimConfirmRecoveryPhrase', 'rimCancelRecoveryPhrase',
    'rimCopyRecoveryPhrase', 'rimMaybeShowSecurityOnboarding', 'rimSetCloudPassword',
    'rimOpenSeedOnlySettings', 'rimEnableSeedOnly', 'rimDisableSeedOnly', 'rimGenerateRecoveryCodes',
    'rimOpenMCPSettings', 'rimOpenTelegramBotSettings', 'rimSaveTelegramNotifications',
    'openSettings', '__RIM_BLOCK_LIST_OWNED', 'rimOpenBlocks', 'rimAddBlock', 'rimRemoveBlock',
    'openProfile', 'openUserProfile', 'openProfileById', 'loadProfile', 'saveProfile',
    'saveProfileEnhanced', 'rimSavePrivacy', 'privacySettings'
  ];
  const previous = Object.fromEntries(keys.map(key => [
    key,
    key.endsWith('_OWNED') ? false : key === 'privacySettings' ? { previous: true } : () => key
  ]));
  const windowRef = { ...previous, ...eventTarget(), navigator: {}, showModal() {}, closeModal() {} };
  const documentRef = {
    ...eventTarget(),
    hidden: false,
    getElementById: () => null,
    querySelector: () => null,
    body: { append() {} }
  };
  const disposers = [];
  bindSettingsSurface({
    client: null,
    getUser: () => null,
    notify() {},
    logger: null,
    documentRef,
    windowRef,
    container: { value() {}, get: () => null },
    lifecycle: { add(dispose) { disposers.push(dispose); } }
  });

  for (const key of keys) assert.notEqual(windowRef[key], previous[key], key);
  assert.equal(windowRef.listeners.get('pagehide')?.size, 1);
  assert.equal(documentRef.listeners.get('visibilitychange')?.size, 1);

  const newerSettings = () => 'newer-settings-owner';
  windowRef.openSettings = newerSettings;
  for (const dispose of disposers.reverse()) dispose();

  for (const [key, handler] of Object.entries(previous)) {
    assert.equal(windowRef[key], key === 'openSettings' ? newerSettings : handler, key);
  }
  assert.equal(windowRef.listeners.get('pagehide')?.size, 0);
  assert.equal(documentRef.listeners.get('visibilitychange')?.size, 0);
});
