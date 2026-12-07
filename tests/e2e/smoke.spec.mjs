/**
 * Minimal shell smoke — loads the app and checks boot markers.
 * Requires @playwright/test (optional devDependency).
 */
import { test, expect } from '@playwright/test';

test.describe('RIM shell smoke', () => {
  test('index loads without console crash markers', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err?.stack || String(err)));
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const hasAuthOrApp = await page.evaluate(() => {
      return !!(document.getElementById('authScreen') || document.getElementById('app'));
    });
    expect(hasAuthOrApp).toBeTruthy();
    expect(errors, `uncaught browser errors: ${errors.join('\n---\n')}`).toEqual([]);
  });

  test('runtime smoke harness sets rimReady when modular loads', async ({ page }) => {
    const errors = [];
    const failedRequests = [];
    page.on('pageerror', error => errors.push(error?.stack || String(error)));
    page.on('requestfailed', request => failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
    await page.goto('/tests/runtime-smoke.html', { waitUntil: 'domcontentloaded' });
    let waitError = null;
    try {
      await page.waitForFunction(() => document.body?.dataset?.rimReady != null, null, { timeout: 20_000 });
    } catch (error) {
      waitError = error?.message || String(error);
    }
    const diagnostics = await page.evaluate(() => ({
      ready: document.body?.dataset?.rimReady ?? null,
      version: document.body?.dataset?.rimVersion ?? null,
      scripts: [...document.scripts].map(script => script.src).filter(Boolean)
    }));
    expect(diagnostics.ready, JSON.stringify({ diagnostics, errors, failedRequests, waitError }, null, 2)).toBe('true');
    expect(errors, errors.join('\\n---\\n')).toEqual([]);
    expect(failedRequests, JSON.stringify(failedRequests, null, 2)).toEqual([]);
  });

  test('device approval vault persists a non-exportable CryptoKey in IndexedDB', async ({ page }) => {
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate(async () => {
      const { RimE2EDeviceLinkApprovalVault } = await import('/src/security/e2e/device-link-approval-vault.js');
      const userId = 'playwright-device-approval-account';
      const first = new RimE2EDeviceLinkApprovalVault({ userId });
      const second = new RimE2EDeviceLinkApprovalVault({ userId });
      const [a, b] = await Promise.all([first.getOrCreate(), second.getOrCreate()]);
      const bound = await Promise.allSettled([first.bindDeviceId(1), second.bindDeviceId(2)]);
      const open = indexedDB.open('rim-e2e-device-approval-v1', 1);
      const db = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      const tx = db.transaction('device-keys', 'readonly');
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      const stored = await new Promise((resolve, reject) => {
        const request = tx.objectStore('device-keys').get(userId);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await done;
      db.close();
      return {
        samePublicKey: a.publicKey === b.publicKey,
        privateKeyExtractable: stored.privateKey.extractable,
        privateKeyType: stored.privateKey.type,
        boundSuccesses: bound.filter(item => item.status === 'fulfilled').length,
        boundFailures: bound.filter(item => item.status === 'rejected').length,
        storedDeviceId: stored.deviceId
      };
    });
    expect(result.samePublicKey).toBeTruthy();
    expect(result.privateKeyExtractable).toBe(false);
    expect(result.privateKeyType).toBe('private');
    expect(result.boundSuccesses).toBe(1);
    expect(result.boundFailures).toBe(1);
    expect([1, 2]).toContain(result.storedDeviceId);
  });
});
