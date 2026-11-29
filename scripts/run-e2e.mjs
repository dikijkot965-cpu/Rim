#!/usr/bin/env node
/**
 * Playwright runner.
 *
 * The default command is developer-friendly and reports an explicit SKIP when
 * Playwright is absent. CI/release gates can use --required (or
 * RIM_E2E_REQUIRED=1) to make a missing test dependency a hard failure.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const required = process.argv.includes('--required') || process.env.RIM_E2E_REQUIRED === '1';

try {
  require.resolve('@playwright/test');
} catch (error) {
  const message = '[@playwright/test] is not installed; browser E2E tests were not executed.';
  if (required) {
    console.error(`[E2E] ERROR: ${message}`);
    process.exit(1);
  }
  console.warn(`[E2E] SKIP: ${message}`);
  process.exit(0);
}

const result = spawnSync('npx', ['playwright', 'test'], {
  stdio: 'inherit',
  shell: process.platform === 'win32'
});

if (result.error) {
  console.error('[E2E] Failed to start Playwright:', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
