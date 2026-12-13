import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const docs = readFileSync(new URL('../docs/BANK_CREDIT_CONTRACTS_V1.md', import.meta.url), 'utf8');

test('staged credit engine documents its production activation gate and non-production limits', () => {
  assert.match(docs, /archive\/unapplied/);
  assert.match(docs, /not a production-ready lending service/i);
  assert.match(docs, /bank liquidity, reserve and capital limits/i);
  assert.match(docs, /borrower eligibility\/underwriting rules/i);
  assert.match(docs, /early principal repayment/i);
  assert.match(docs, /does not authorize applying this migration to the live database/i);
});
