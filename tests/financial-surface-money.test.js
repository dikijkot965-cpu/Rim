import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFinancialAmount, parseFinancialAmount } from '../src/composition/financial-surface.js';

test('major-unit decimal input becomes exact integer minor units', () => {
  assert.equal(parseFinancialAmount('10,25', 2), '1025');
  assert.equal(parseFinancialAmount('10.25', 2), '1025');
  assert.equal(parseFinancialAmount('1.234567', 6), '1234567');
});

test('decimal input rejects precision beyond the currency scale', () => {
  assert.throws(() => parseFinancialAmount('1,001', 2), /excessive fractional precision/i);
  assert.throws(() => parseFinancialAmount('1e6', 2), /plain decimal string/i);
});

test('formatting preserves precision above Number.MAX_SAFE_INTEGER', () => {
  const result = formatFinancialAmount('900719925474099312345', 2, 'ℛ');
  assert.equal(result.replace(/\s/g, ''), '9007199254740993123,45ℛ');
});

test('formatting respects zero-decimal currencies and negative balances', () => {
  assert.match(formatFinancialAmount('1234567', 0, 'R'), /^1[\u00a0\u202f]234[\u00a0\u202f]567 R$/);
  assert.equal(formatFinancialAmount('-12345', 2, 'R'), '-123,45 R');
});
