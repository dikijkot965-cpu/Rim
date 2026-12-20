import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/composition/financial-surface.js', import.meta.url), 'utf8');

test('bank loan product form exposes the database-backed early payoff permission', () => {
  const start = source.indexOf('<form data-bank-loan-create');
  const end = source.indexOf('</form>', start);
  assert.notEqual(start, -1);
  const form = source.slice(start, end);
  assert.match(form, /name="earlyRepaymentAllowed" type="checkbox"/);
  assert.doesNotMatch(form, /name="earlyRepaymentAllowed" type="checkbox" disabled/);
  assert.match(form, /Разрешить досрочное погашение/);
});

test('loan product submission maps an unchecked early repayment option to false', () => {
  assert.match(source, /earlyRepaymentAllowed: data\.earlyRepaymentAllowed === 'on'/);
});

test('loan calculator exposes net proceeds, full borrowing cost and full schedule disclosure', () => {
  assert.match(source, /К получению после комиссии/);
  assert.match(source, /Полная стоимость кредита/);
  assert.match(source, /Показать весь график/);
  assert.match(source, /Остаток долга/);
  assert.match(source, /Заявка, выдача, платежи и досрочное погашение проводятся отдельными серверными операциями/);
});

test('active loan products with server-backed early payoff remain selectable', () => {
  assert.match(source, /loanProductsCache\.filter\(item => item\.product_status === 'active'\)/);
  assert.doesNotMatch(source, /unsupportedLegacyLoans/);
  assert.match(source, /data-bank-loan-payoff/);
  assert.match(source, /bankingService\.getLoanPayoffQuote/);
  assert.match(source, /bankingService\.payoffLoan/);
});
