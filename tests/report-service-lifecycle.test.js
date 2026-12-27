import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('social surface disposes report listeners and only clears globals it still owns', () => {
  const source = fs.readFileSync(new URL('../src/composition/social-surface.js', import.meta.url), 'utf8');
  assert.match(source, /reportService\.dispose\(\)/);
  assert.match(source, /win\.openReportForm === openReportForm/);
  assert.match(source, /win\.submitReport === submitReport/);
  assert.match(source, /win\.rimSubmitReport === submitStructuredReport/);
});
