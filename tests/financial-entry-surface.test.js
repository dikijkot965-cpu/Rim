import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../assets/css/rim-architecture.css', import.meta.url), 'utf8');

test('finance preview is visible in the authenticated application shell', () => {
  const appStart = html.indexOf('<div id="app" class="hidden">');
  const appHeader = html.indexOf('</header>', appStart);
  const financeEntry = html.indexOf('class="rim-finance-entry"', appHeader);
  const mainContent = html.indexOf('<main class="main">', appHeader);
  assert.ok(appStart >= 0 && appHeader > appStart);
  assert.ok(financeEntry > appHeader && financeEntry < mainContent,
    'finance entry must render directly after the app header, before the main workspace');
  assert.match(html, /Финансовая система RIM/);
  assert.match(html, /В разработке/);
  assert.match(html, /внутренних виртуальных единиц/);
  assert.match(html, /Реальные платежи, банковские операции и вывод денег не поддерживаются/);
});

test('finance preview has responsive styling and accessible expandable details', () => {
  assert.match(html, /aria-labelledby="rimFinanceEntryTitle"/);
  assert.match(html, /<details class="rim-finance-entry-details">/);
  assert.match(css, /\.rim-finance-entry\{/);
  assert.match(css, /@media\(max-width:560px\)\{\.rim-finance-entry/);
});
