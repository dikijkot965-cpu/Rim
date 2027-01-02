import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('social surface disposes report listeners and only clears globals it still owns', () => {
  const source = fs.readFileSync(new URL('../src/composition/social-surface.js', import.meta.url), 'utf8');
  assert.match(source, /reportService\.dispose\(\)/);
  assert.match(source, /bindGlobal\(['\"]openReportForm['\"], openReportForm/);
  assert.match(source, /bindGlobal\(['\"]submitReport['\"], submitReport/);
  assert.match(source, /bindGlobal\(['\"]rimSubmitReport['\"], submitStructuredReport/);
  assert.match(source, /forwardMessages\.dispose\(\)/);
  assert.match(source, /globalCleanups\.reverse\(\)/);
  assert.match(source, /removeEventListener\?\.\((['"])click\1, handleSecretDirectPickerClick\)/);
});
