import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('composer chrome and viewport controllers exist', () => {
  const chrome = readFileSync(join(root, 'src/application/composer-chrome-controller.js'), 'utf8');
  const viewport = readFileSync(join(root, 'src/application/viewport-controller.ts'), 'utf8');
  const viewportCompat = readFileSync(join(root, 'src/application/viewport-controller.js'), 'utf8');
  const shell = readFileSync(join(root, 'src/composition/shell-surface.js'), 'utf8');
  assert.match(chrome, /class ComposerChromeController/);
  assert.match(chrome, /win\\.messageKeydown/);
  assert.doesNotMatch(chrome, /__RIM_COMPOSER_CHROME_OWNED/);
  assert.match(viewport, /export class ViewportController/);
  assert.match(viewport, /this\\.window\\.updateViewport/);
  assert.match(viewportCompat, /viewport-controller\\.ts/);
  assert.doesNotMatch(viewport, /__RIM_VIEWPORT_OWNED/);
  assert.match(shell, /ComposerChromeController/);
  assert.match(shell, /ViewportController/);
});

test('bootstrap dual-binds composer and viewport', () => {
  const boot = readFileSync(join(root, 'assets/js/rim-runtime-bootstrap.js'), 'utf8');
  const shell = readFileSync(join(root, 'src/composition/shell-surface.js'), 'utf8');
  assert.match(shell, /composerChrome\\.bindGlobals\\(\\)/);
  assert.match(shell, /viewport\\.bindGlobals\\(\\)/);
  assert.match(boot, /Модуль редактора сообщений ещё не готов/);
  assert.doesNotMatch(boot, /event\\.key==='Enter'/);
  const lines = boot.split(/\\n/).length;
  assert.ok(lines <= 350, `lines ${lines}`);
});

test('mobile chat composer is the final fixed flex sibling below the scrolling timeline', () => {
  const css = readFileSync(join(root, 'assets/css/rim.css'), 'utf8');
  assert.match(css, /#chatWindow>#messages\\s*\\{[\\s\\S]*?flex:\\s*1 1 0!important/);
  assert.match(css, /#chatWindow>#composerArea\\s*\\{[\\s\\S]*?order:\\s*2[\\s\\S]*?flex:\\s*0 0 auto!important/);
  assert.match(css, /#chatWindow\\.mobile-active\\s*\\{[\\s\\S]*?height:\\s*100%!important/);
});

test('mobile active chat is fixed to the live visual viewport height', () => {
  const css = readFileSync(join(root, 'assets/css/rim.css'), 'utf8');
  assert.match(css, /#chatWindow\\.mobile-active\\s*\\{[\\s\\S]*?position:\\s*fixed!important/);
  assert.match(css, /height:\\s*calc\\(var\\(--app-height,100dvh\\)/);
  assert.match(css, /top:\\s*calc\\(var\\(--app-offset-top,0px\\)/);
});
