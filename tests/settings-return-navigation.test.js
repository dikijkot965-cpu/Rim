import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const settings = await readFile(new URL('../src/application/settings-shell-controller.js', import.meta.url), 'utf8');
const modal = await readFile(new URL('../src/application/shell-modal-controller.js', import.meta.url), 'utf8');

test('closing a nested settings page restores the settings shell instead of losing its parent', () => {
  assert.match(settings, /this\.window\.__rimSettingsReturn\s*=\s*\(\)\s*=>\s*this\.open\(\)/);
  assert.match(settings, /action === 'done'[\s\S]*delete this\.window\.__rimSettingsReturn/);
  assert.match(modal, /const returnToSettings = this\.window\?\.__rimSettingsReturn/);
  assert.match(modal, /returnToSettings\(\)/);
});
