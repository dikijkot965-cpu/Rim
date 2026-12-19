import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bootstrap = readFileSync(new URL('../assets/js/rim-runtime-bootstrap.js', import.meta.url), 'utf8');

test('module readiness does not reject a slow but still-loading application after a fixed timeout', () => {
  assert.match(bootstrap, /async function waitForRimAppModulesReady\(\)\s*\{/);
  assert.match(bootstrap, /await promise;/);
  assert.doesNotMatch(bootstrap, /setTimeout\(\(\)\s*=>\s*resolve\(false\),\s*timeoutMs\)/);
  assert.doesNotMatch(bootstrap, /не загрузились за 20 секунд/i);
});

test('module readiness propagates app bundle and split-chunk failures instead of hiding them as timeouts', () => {
  assert.match(bootstrap, /window\.__rimFailAppModules\s*=\s*reason\s*=>/);
  assert.match(bootstrap, /window\.addEventListener\('error'/);
  assert.ok(bootstrap.includes('rim-app\\.bundle\\.js'));
  assert.ok(bootstrap.includes('\\/chunks\\/'));
  assert.match(bootstrap, /Не удалось запустить модули RIM:/);
});


test('module readiness also captures rejected application chunk imports before the app is marked ready', () => {
  assert.ok(bootstrap.includes("window.addEventListener('unhandledrejection'"));
  assert.ok(bootstrap.includes("window.__RIM_APP_MODULES_READY_STATE !== 'loading'"));
  assert.ok(bootstrap.includes("['rim-app.bundle.js', '/chunks/', 'src/app.js'].some(part => source.includes(part))"));
  assert.ok(bootstrap.includes("window.__rimFailAppModules(reason instanceof Error"));
});

test('restored Supabase INITIAL_SESSION enters the same app bootstrap path as a fresh sign-in', () => {
  const source = readFileSync(new URL('../assets/js/rim-runtime-bootstrap.js', import.meta.url), 'utf8');
  assert.match(source, /event==='INITIAL_SESSION'\|\|event==='SIGNED_IN'/);
});

test('module failure messages are rendered as text nodes rather than interpolated HTML', () => {
  assert.match(bootstrap, /notice\.textContent\s*=\s*message/);
  assert.match(bootstrap, /list\.replaceChildren\(notice,\s*reload\)/);
  assert.match(bootstrap, /reload\.addEventListener\('click',\s*\(\)\s*=>\s*window\.location\.reload\(\)\)/);
  assert.doesNotMatch(bootstrap, /list\.innerHTML\s*=\s*`<div class="notice">\$\{message\}/);
  assert.doesNotMatch(bootstrap, /onclick="location\.reload\(\)"/);
});



test('auth callback startup rejection is handled and rendered instead of becoming an unhandled promise', () => {
  assert.ok(bootstrap.includes('function reportRimStartupFailure(error)'));
  assert.ok(bootstrap.includes('window.__RIM_APP_MODULES_READY_PROMISE.catch(() => {})'));
  assert.ok(bootstrap.includes('setTimeout(()=>{void initializeApp().catch(reportRimStartupFailure);},0)'));
  assert.ok(bootstrap.includes("notice.className='notice rim-startup-failure'"));
  assert.ok(bootstrap.includes("catch(error){reportRimStartupFailure(error);}"));
  assert.equal(bootstrap.includes('setTimeout(()=>initializeApp(),0)'), false);
});
