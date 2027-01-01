import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
test('app owns profile open and save routes', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const surface = readFileSync(join(root, 'src/composition/settings-surface.js'), 'utf8');
  assert.match(app, /bindSettingsSurface/);
  // class lives in composition modules: // moved to composition: assert.match(app, /ProfileController/);
  assert.match(surface, /ProfileController/);
  assert.match(surface, /bindGlobal\(['"]openProfile['"],/);
  assert.match(surface, /openProfile/);
  assert.match(surface, /saveProfile/);
  assert.match(surface, /bindGlobal\(['"]saveProfile['"], async/);
});
