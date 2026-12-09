import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFinancialRateBasisPoints } from '../src/composition/financial-surface.js';

test('financial product rate parser converts decimal percentages to exact basis points', () => {
  assert.equal(parseFinancialRateBasisPoints('8'), 800);
  assert.equal(parseFinancialRateBasisPoints('8.5'), 850);
  assert.equal(parseFinancialRateBasisPoints('0,25'), 25);
  assert.equal(parseFinancialRateBasisPoints('1000.00'), 100000);
});

test('financial product rate parser rejects invalid precision and out-of-range values', () => {
  for (const value of ['', '-1', '1.234', '1000.01', '1e2', '1.']) {
    assert.throws(() => parseFinancialRateBasisPoints(value));
  }
});
