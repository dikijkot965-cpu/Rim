import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../assets/css/rim-architecture.css', import.meta.url), 'utf8');
const navigation = await readFile(new URL('../src/application/navigation-pages-controller.js', import.meta.url), 'utf8');
const financeSurface = await readFile(new URL('../src/composition/financial-surface.js', import.meta.url), 'utf8');

test('finance workspace no longer occupies the authenticated application shell', () => {
  assert.doesNotMatch(html, /class="rim-finance-entry"/);
  assert.doesNotMatch(html, /data-rim-finance-open/);
  assert.doesNotMatch(css, /\.rim-finance-entry\{/);
  assert.doesNotMatch(css, /\.rim-finance-launch\{/);
  assert.match(navigation, /action: 'rimOpenFinance'/);
  assert.match(navigation, /Финансы/);
});

test('finance workspace is an accessible Tools surface with transaction history', () => {
  assert.match(financeSurface, /windowRef\.rimOpenFinance = open/);
  assert.match(financeSurface, /setAttribute\('role','dialog'\)/);
  assert.match(financeSurface, /setAttribute\('aria-modal','true'\)/);
  assert.match(financeSurface, /aria-labelledby','rimFinancePanelTitle'/);
  assert.match(financeSurface, /data-finance-transactions/);
  assert.match(financeSurface, /data-finance-currency-catalog/);
  assert.match(financeSurface, /фиксированный курс 1:1/);
  assert.match(financeSurface, /data-finance-currency-select/);
  assert.match(financeSurface, /service\.getCurrencies/);
  assert.match(financeSurface, /service\.getCurrencies/);
  assert.match(financeSurface, /data-finance-refresh/);
  assert.match(financeSurface, /data-finance-holds/);
  assert.match(financeSurface, /data-finance-hold-release/);
  assert.match(financeSurface, /service\.getMyHolds/);
  assert.match(financeSurface, /service\.releaseHold/);
  assert.match(financeSurface, /renderHolds/);
  assert.match(financeSurface, /data-finance-issue/);
  assert.match(financeSurface, /service\.issueToUser/);
  assert.match(financeSurface, /data-finance-user-currency-create/);
  assert.match(financeSurface, /data-finance-user-currency-issue/);
  assert.match(financeSurface, /data-finance-my-currency-select/);
  assert.match(financeSurface, /data-finance-my-currencies/);
  assert.match(financeSurface, /service\.createMyCurrency/);
  assert.match(financeSurface, /service\.issueMyCurrency/);
  assert.match(financeSurface, /service\.getMyIssuedCurrencies/);
  assert.match(financeSurface, /Выпуск доступен только владельцу валюты/);
  assert.match(financeSurface, /myCurrencyFeatureAvailable === false/);
  assert.match(financeSurface, /data-finance-fraction-digits/);
  assert.match(financeSurface, /fractionDigits = Number\(data\.fractionDigits\)/);
  assert.match(financeSurface, /parseFinancialAmount\(data\.cap, fractionDigits\)/);
  assert.match(financeSurface, /fractionDigits,maxSupplyMinorUnits/);
  assert.ok(financeSurface.includes('currenciesCache.find(item => String(item.currency_code'));
  assert.match(financeSurface, /parseFinancialAmount\(data\.amount, fractionDigits\)/);
  assert.match(financeSurface, /Выберите активную валюту из загруженного каталога/);
  assert.match(financeSurface, /pattern="\[0-9\]\+\(\[\.,\]\[0-9\]\{1,6\}\)\?" placeholder="100,00"/);
  assert.match(financeSurface, /new BankingService/);
  assert.match(financeSurface, /new BankingRepository/);
  assert.match(financeSurface, /data-finance-bank-create/);
  assert.match(financeSurface, /data-finance-bank-list/);
  assert.match(financeSurface, /data-finance-bank-select/);
  assert.match(financeSurface, /data-bank-deposit-products/);
  assert.match(financeSurface, /data-bank-loan-products/);
  assert.match(financeSurface, /bankingService\.listDepositProducts/);
  assert.match(financeSurface, /bankingService\.listLoanProducts/);
  assert.match(financeSurface, /bankingService\.createBank/);
  assert.match(financeSurface, /data-bank-open-deposit/);
  assert.match(financeSurface, /data-bank-apply-loan/);
  assert.match(financeSurface, /data-my-deposits/);
  assert.match(financeSurface, /data-my-loan-applications/);
  assert.match(financeSurface, /data-my-loans/);
  assert.match(financeSurface, /data-bank-loan-applications/);
  assert.match(financeSurface, /bankingService\.openDeposit/);
  assert.match(financeSurface, /bankingService\.applyForLoan/);
  assert.match(financeSurface, /bankingService\.closeDeposit/);
  assert.match(financeSurface, /bankingService\.reviewLoanApplication/);
  assert.match(financeSurface, /bankingService\.repayLoan/);
  assert.match(financeSurface, /bankingService\.listMyDeposits/);
  assert.match(financeSurface, /bankingService\.listMyLoans/);
  assert.match(financeSurface, /selectableBanks = banks\.filter/);
  assert.match(financeSurface, /canManageLoans =/);
  assert.ok(financeSurface.includes('currenciesCache.find(item => item.currency_code === data.currencyCode'));
  assert.match(financeSurface, /buttonStates\.forEach/);
  assert.match(financeSurface, /data-bank-member-add/);
  assert.match(financeSurface, /data-bank-members/);
  assert.match(financeSurface, /data-bank-audit/);
  assert.match(financeSurface, /bankingService\.addMember/);
  assert.match(financeSurface, /bankingService\.listMembers/);
  assert.match(financeSurface, /bankingService\.getAudit/);
  assert.match(financeSurface, /refreshBankGovernance/);
  assert.match(financeSurface, /calculateDepositMaturity/);
  assert.match(financeSurface, /calculateLoanSchedule/);
  assert.match(financeSurface, /depositProductsCache\.filter\(item => item\.product_status === 'active'\)/);
  assert.match(financeSurface, /loanProductsCache\.filter\(item => item\.product_status === 'active'\)/);
  assert.match(financeSurface, /data-deposit-preview/);
  assert.match(financeSurface, /data-loan-preview/);
  assert.match(financeSurface, /data-deposit-preview-result/);
  assert.match(financeSurface, /data-loan-preview-result/);
  assert.match(financeSurface, /data-bank-product-management/);
  assert.match(financeSurface, /bankingService\.listAdminBanks/);
  assert.match(financeSurface, /data-bank-status-update/);
  assert.match(financeSurface, /bankingService\.setBankStatus/);
  assert.match(financeSurface, /data-bank-deposit-create/);
  assert.match(financeSurface, /data-bank-loan-create/);
  assert.match(financeSurface, /bankingService\.createDepositProduct/);
  assert.match(financeSurface, /bankingService\.createLoanProduct/);
  assert.match(financeSurface, /bankingService\.setProductStatus/);
  assert.match(financeSurface, /data-bank-product-status/);
  assert.match(financeSurface, /parseFinancialRateBasisPoints/);
  assert.match(financeSurface, /Создать депозитный продукт/);
  assert.match(financeSurface, /Создать кредитный продукт/);
  assert.match(financeSurface, /Расчётный график, не одобрение кредита/);
  assert.match(css, /\.rim-finance-schedule/);
  assert.match(css, /\.rim-finance-table-wrap/);


  assert.match(financeSurface, /announce = false/);
  assert.match(financeSurface, /Обновляем счета и историю операций/);
  assert.match(css, /\.rim-finance-head-actions/);
  assert.match(css, /\.rim-finance-form button:hover/);
  assert.match(css, /\.rim-finance-overlay\{/);
  assert.match(css, /\.rim-finance-transaction\{/);
  assert.match(css, /@media\(max-width:620px\)/);
});

test('financial transfers resolve usernames to immutable UUIDs before confirmation and RPC', () => {
  assert.match(financeSurface, /new FinancialRecipientResolver/);
  assert.match(financeSurface, /recipientResolver\.resolve\(data\.recipient\)/);
  assert.match(financeSurface, /recipientUserId: recipient\.userId/);
  assert.match(financeSurface, /windowRef\.confirm\(confirmation\)/);
  assert.match(financeSurface, /@username или UUID/);
});


test('finance panes are siblings so the currency management pane is not hidden by the wallet pane', () => {
  const walletStart = financeSurface.indexOf('<section data-finance-pane="wallet">');
  const secondCurrenciesStart = financeSurface.indexOf('<section data-finance-pane="currencies" hidden>', walletStart);
  const walletEnd = financeSurface.indexOf('</section>', walletStart);
  assert.ok(walletStart >= 0);
  assert.ok(secondCurrenciesStart > walletStart);
  assert.ok(walletEnd > walletStart && walletEnd < secondCurrenciesStart);
});

test('finance pane selection is allow-listed before building DOM selectors', () => {
  assert.match(financeSurface, /const allowedPanes = \['wallet','currencies','banks','exchange'\]/);
  assert.match(financeSurface, /activePane = allowedPanes\.includes\(pane\) \? pane : 'wallet'/);
});
