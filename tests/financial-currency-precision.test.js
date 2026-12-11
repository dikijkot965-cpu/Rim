import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFinancialAmount } from '../src/composition/financial-surface.js';

test('financial amounts scale exactly for every supported currency precision', () => {
  const cases = [
    ['12', 0, '12'],
    ['12,3', 1, '123'],
    ['12,34', 2, '1234'],
    ['12,345', 3, '12345'],
    ['12,3456', 4, '123456'],
    ['12,34567', 5, '1234567'],
    ['12,345678', 6, '12345678']
  ];
  for (const [input, fractionDigits, expected] of cases) {
    assert.equal(parseFinancialAmount(input, fractionDigits), expected);
  }
});

test('financial amount parsing rejects precision beyond the currency definition', () => {
  assert.throws(() => parseFinancialAmount('1,01', 0), /excessive fractional precision/i);
  assert.throws(() => parseFinancialAmount('1,001', 2), /excessive fractional precision/i);
  assert.throws(() => parseFinancialAmount('1,0000001', 6), /excessive fractional precision/i);
});

test('financial amount parsing rejects invalid or unsafe decimal notation', () => {
  for (const input of ['01,25', '1e6', '1.2.3', 'NaN', '-Infinity']) {
    assert.throws(() => parseFinancialAmount(input, 2));
  }
});
