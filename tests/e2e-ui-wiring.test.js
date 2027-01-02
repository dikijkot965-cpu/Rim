import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('secret direct chats are created without a lock button and retain optional identity verification', () => {
  const service = read('src/application/direct-chat-service.js');
  const profile = read('src/composition/social-surface.js');
  const open = read('src/composition/conversation-open-surface.js');
  const app = read('src/app.js');
  assert.match(service, /rim_create_secret_direct_chat/);
  assert.ok(profile.includes('Секретный чат E2E') || profile.includes('\\u0421\\u0435\\u043A\\u0440\\u0435\\u0442\\u043D\\u044B\\u0439 \\u0447\\u0430\\u0442 E2E'));
  assert.match(open, /conversation\.opened/);
  assert.match(app, /verifyScopeExchange\(\{ type: 'direct', id: conversation\.id \}, scope\.value\.memberUserIds\)/);
  assert.doesNotMatch(app, /rimE2EVerifyBtn/);
  assert.match(app, /window\.rimVerifyE2E = async/);
  assert.match(app, /Создай секретный чат через меню переписки/);
});

test('private groups and private channels can be prepared, verified and activated without plaintext fallback', () => {
  const app = read('src/app.js');
  const channel = read('src/application/channel-feed-controller.js');
  const scope = read('src/infrastructure/supabase/e2e-scope-repository.js');
  assert.match(app, /requestPending\(scopeInput\)/);
  assert.match(app, /verifyScopeExchange\(\{ type, id \}, memberIds\)/);
  assert.match(app, /activateScope\(scopeInput\)/);
  assert.match(channel, /scopeType: 'private_channel'/);
  assert.match(channel, /sendGroup\(memberIds, postBody/);
  assert.match(channel, /e2e_mode === 'required'/);
  assert.match(scope, /rim_e2e_activate_scope/);
});

test('E2E diagnostics are wired to the protected conversation lifecycle and admin view', () => {
  const app = read('src/app.js');
  const admin = read('src/composition/admin-surface.js');
  const reporter = read('src/security/e2e/e2e-diagnostics-reporter.js');
  assert.match(app, /events\.on\('conversation\.opened'/);
  assert.match(app, /startE2ERuntimeForProtectedConversation/);
  assert.match(admin, /rimLoadE2EDiagnostics/);
  assert.match(reporter, /rim_e2e_diagnostics/);
  assert.match(reporter, /body\|text\|cipher/);
  assert.match(app, /diagnostics: e2eDiagnostics/);
});

test('E2E Live Lab supports secret direct, private group and private channel round-trip checks', () => {
  const lab = read('src/security/e2e/e2e-live-lab.js');
  const app = read('src/app.js');
  assert.match(lab, /private_channel/);
  assert.doesNotMatch(lab, /verifyScopeExchange\(/);
  assert.doesNotMatch(lab, /windowRef\.confirm\(/);
  assert.match(lab, /sendDirect\(targetId, testText/);
  assert.match(lab, /sendGroup\(memberIds, testText, \{ conversationId, scopeType: selectedScope/);
  assert.match(lab, /e2e_mode !== 'required'/);
  assert.match(lab, /RIM_E2E_LAB_TEST/);
  assert.match(lab, /lab_test_started/);
  assert.match(lab, /lab_test_sent/);
  assert.doesNotMatch(lab, /lab_test_received/);
  assert.match(lab, /parseE2ELabMarker/);
  assert.match(app, /e2eDiagnostics\.record\('lab_test_received'/);
  assert.match(app, /rim:e2e-lab-audit-result/);
  assert.doesNotMatch(lab, /runtime\.dispose\(\)/);
  assert.match(lab, /if \(detail\.eventName !== 'received'\) return/);
  assert.doesNotMatch(lab, /close\.addEventListener\([^\n]*runtime\.dispose/);
});


test('chat actions menu exposes wallpaper, scoped search, secret direct creation and local-history deletion', () => {
  const app = read('src/app.js');
  const html = read('index.html');
  const social = read('src/composition/social-surface.js');
  const creation = read('src/composition/community-creation-surface.js');
  assert.match(html, /id="rimChatMoreBtn"/);
  assert.doesNotMatch(html, /id="rimE2EVerifyBtn"/);
  assert.match(app, /data-rim-chat-menu-action="wallpaper"/);
  assert.match(app, /data-rim-chat-menu-action="search"/);
  assert.match(app, /data-rim-chat-menu-action="delete"/);
  assert.match(app, /e2eMessageStore\.removeConversation\(conversation\.id, \{ expectedUserId: user\.id \}\)/);
  assert.match(app, /localStorage\.removeItem\(wallpaperKey\)/);
  assert.match(social, /bindGlobal\(["']newSecretDirectChat["'], openSecretDirectPicker\)/);
  assert.doesNotMatch(social, /🔒 Секретный чат E2E/);
  assert.doesNotMatch(creation, /🔒 Создать секретный чат/);
  assert.match(social, /directChat\.findByUsername\(username\)/);
  assert.match(creation, /data-rim-community-secret-direct/);
});

test('secret direct conversations are visually distinct in the chat list and open chat chrome', () => {
  const list = read('src/application/conversation-list-controller.ts');
  const open = read('src/composition/conversation-open-surface.js');
  const css = read('assets/css/rim.css');
  assert.match(list, /rim-secret-chat-indicator/);
  assert.match(list, /data-rim-e2e=.*required/);
  assert.match(list, /chat\.is_secret === true \|\| chat\.e2e_mode === 'required'/);
  assert.match(open, /rim-secret-chat-open/);
  assert.match(css, /\.chat-item\.rim-secret-chat/);
  assert.match(css, /\.chat-window\.rim-secret-chat-open \.chat-head-name::before/);
});
