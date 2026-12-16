import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

test('application auth-state listeners are lifecycle-bound and unsubscribed', () => {
  assert.match(app, /import \{ bindChatRuntimeSurface \} from '\.\/composition\/chat-runtime-surface\.js'/);
  assert.match(app, /import \{ bindAuthStateSubscription \} from '\.\/core\/auth-state-subscription\.js'/);
  assert.doesNotMatch(app, /legacy\.db\.auth\?\.onAuthStateChange/);
  assert.equal((app.match(/bindAuthStateSubscription\(legacy\.db/g) || []).length, 6);
  assert.match(app, /lifecycle\.add\(\(\) => unsubscribeE2EAuth\?\.\(\)\)/);
  assert.match(app, /lifecycle\.add\(\(\) => unsubscribeZladenAuth\?\.\(\)\)/);
  assert.match(app, /lifecycle\.add\(\(\) => unsubscribeDeepLinkAuth\?\.\(\)\)/);
  assert.match(app, /lifecycle\.add\(\(\) => unsubscribeDirectoryAuth\?\.\(\)\)/);
  assert.match(app, /lifecycle\.add\(\(\) => unsubscribeTimelineAuth\?\.\(\)\)/);
  assert.match(app, /lifecycle\.add\(\(\) => unsubscribeChatStateAuth\?\.\(\)\)/);
});

test('Zladen group picker never interpolates group IDs into inline JavaScript', () => {
  const start = app.indexOf('window.rimOpenZladenGroupPicker = async () => {');
  const end = app.indexOf('\nif (legacy.getUser?.()?.id)', start);
  assert.ok(start >= 0 && end > start);
  const picker = app.slice(start, end);
  assert.doesNotMatch(picker, /onclick\s*=/i);
  assert.match(picker, /data-rim-add-zladen-group=/);
  assert.match(app, /groupButton\.dataset\?\.rimAddZladenGroup/);
  assert.match(app, /window\.rimGroupAddZladen\?\.\(groupId\)/);
  assert.match(app, /removeEventListener\?\.\('click', zladenGroupPickerHandler\)/);
});

test('conversation navigation auth listener is lifecycle-bound', () => {
  const surface = fs.readFileSync(path.join(root, 'src/composition/conversation-open-surface.js'), 'utf8');
  assert.match(surface, /bindAuthStateSubscription/);
  assert.doesNotMatch(surface, /legacy\?\.db\?\.auth\?\.onAuthStateChange/);
  assert.match(surface, /lifecycle\?\.add\?\.\(\(\) => unsubscribeNavigationAuth\?\.\(\)\)/);
});


test('async chat-menu event listener observes rejected actions and is lifecycle-cleaned', () => {
  const currentApp = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  assert.match(currentApp, /const onChatMenuClick = event => \{/);
  assert.match(currentApp, /void handleChatMenuClick\(event\)\.catch\(error => \{/);
  assert.match(currentApp, /logger\.error\('chat\.menu\.action\.failed'/);
  assert.match(currentApp, /addEventListener\?\.\('click', onChatMenuClick\)/);
  assert.match(currentApp, /removeEventListener\?\.\('click', onChatMenuClick\)/);
  assert.doesNotMatch(currentApp, /addEventListener\?\.\('click', handleChatMenuClick\)/);
});
