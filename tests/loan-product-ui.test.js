import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/composition/financial-surface.js', import.meta.url), 'utf8');

test('bank loan product form does not advertise unsupported early repayment by default', () => {
  const start = source.indexOf('<form data-bank-loan-create');
  const end = source.indexOf('</form>', start);
  assert.notEqual(start, -1);
  const form = source.slice(start, end);
  assert.match(form, /name="earlyRepaymentAllowed" type="checkbox" disabled/);
  assert.doesNotMatch(form, /name="earlyRepaymentAllowed" type="checkbox" checked/);
  assert.match(form, /Досрочное погашение недоступно в этой версии/);
});

test('loan product submission maps an unchecked early repayment option to false', () => {
  assert.match(source, /earlyRepaymentAllowed: data\.earlyRepaymentAllowed === 'on'/);
});

test('loan calculator exposes net proceeds, full borrowing cost and full schedule disclosure', () => {
  assert.match(source, /К получению после комиссии/);
  assert.match(source, /Полная стоимость кредита/);
  assert.match(source, /Показать весь график/);
  assert.match(source, /Остаток долга/);
  assert.match(source, /выдача и погашение договоров пока отключены/);
});

test('legacy loan products that promise unsupported early repayment are not offered to the calculator', () => {
  assert.match(source, /item\.early_repayment_allowed !== true/);
  assert.match(source, /unsupportedLegacyLoans/);
  assert.match(source, /Условия устарели/);
});
