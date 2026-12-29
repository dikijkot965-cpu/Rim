import test from 'node:test';
import assert from 'node:assert/strict';
import { parseE2ELabMarker } from '../src/security/e2e/e2e-lab-marker.js';
test('E2E lab marker accepts supported canonical scope markers', () => { const marker = parseE2ELabMarker('RIM_E2E_LAB_TEST:123e4567-e89b-42d3-a456-426614174000:private_channel'); assert.deepEqual(marker, { runId: '123e4567-e89b-42d3-a456-426614174000', scopeType: 'private_channel' }); });
test('E2E lab marker rejects malformed UUIDs, scopes and unrelated values', () => { for (const value of [null, '', 'RIM_E2E_LAB_TEST:not-a-uuid:direct', 'RIM_E2E_LAB_TEST:123e4567-e89b-42d3-a456-426614174000:public', 'prefix-RIM_E2E_LAB_TEST:123e4567-e89b-42d3-a456-426614174000:direct']) assert.equal(parseE2ELabMarker(value), null); });
