import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../assets/css/rim-architecture.css', import.meta.url), 'utf8');
const financeCss = await readFile(new URL('../assets/css/rim-finance-workspace.css', import.meta.url), 'utf8');
const navigation = await readFile(new URL('../src/application/navigation-pages-controller.js', import.meta.url), 'utf8');
const financeSurface = await readFile(new URL('../src/composition/financial-surface.js', import.meta.url), 'utf8');
const adminSurface = await readFile(new URL('../src/composition/admin-surface.js', import.meta.url), 'utf8');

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
  assert.doesNotMatch(financeSurface, /Валюты RIM — внутренние единицы закрытого реестра/);
  assert.match(financeSurface, /use === 'cash' \? \['RUB','RUB-RIM'\]/);
  assert.match(financeSurface, /marketsCache = \(marketResult\.value \|\| \[\]\)\.filter/);
  assert.match(financeSurface, /data-finance-currency-select/);
  assert.match(financeSurface, /service\.getCurrencies/);
  assert.match(financeSurface, /service\.getCurrencies/);
  assert.match(financeSurface, /data-finance-refresh/);
  assert.match(financeSurface, /data-finance-issue/);
  assert.match(financeSurface, /service\.issueToUser/);
  assert.match(financeSurface, /data-finance-fraction-digits/);
  assert.match(financeSurface, /fractionDigits = Number\(data\.fractionDigits\)/);
  assert.match(financeSurface, /parseFinancialAmount\(data\.cap, fractionDigits\)/);
  assert.match(financeSurface, /fractionDigits,maxSupplyMinorUnits/);
  assert.match(financeSurface, /currenciesCache\.find\(item => String\(item\.currency_code/);
  assert.match(financeSurface, /parseFinancialAmount\(data\.amount, fractionDigits\)/);
  assert.match(financeSurface, /Выберите активную валюту из загруженного каталога/);
  assert.match(financeSurface, /pattern="\[0-9\]\+\(\[\.,\]\[0-9\]\{1,6\}\)\?" placeholder="100,00"/);
  assert.match(financeSurface, /new BankingService/);
  assert.match(financeSurface, /new BankingRepository/);
  assert.match(financeSurface, /data-finance-bank-create/);
  assert.match(financeSurface, /data-finance-bank-list/);
  assert.match(financeSurface, /data-finance-bank-select/);
  assert.match(financeSurface, /data-bank-deposit-products/);
  assert.match(financeSurface, /item\.early_withdrawal_allowed === true/);
  assert.match(financeSurface, /item\.early_withdrawal_penalty_basis_points/);
  assert.match(financeSurface, /maturityReached/);
  assert.match(financeSurface, /Досрочное закрытие не предусмотрено условиями/);
  assert.match(financeSurface, /item\.early_withdrawal_allowed === true/);
  assert.match(financeSurface, /maturityReached/);
  assert.match(financeSurface, /Досрочное закрытие не предусмотрено условиями/);
  assert.match(financeSurface, /data-bank-loan-products/);
  assert.match(financeSurface, /bankingService\.listDepositProducts/);
  assert.match(financeSurface, /bankingService\.listLoanProducts/);
  assert.match(financeSurface, /deposits\.ok \? deposits\.value/);
  assert.match(financeSurface, /loans\.ok \? loans\.value/);
  assert.match(financeSurface, /bankingService\.createBank/);
  assert.match(financeSurface, /data-deposit-open/);
  assert.match(financeSurface, /bankingService\.openDeposit/);
  assert.match(financeSurface, /data-loan-apply/);
  assert.match(financeSurface, /bankingService\.applyForLoan/);
  assert.match(financeSurface, /bankingService\.listMyDeposits/);
  assert.match(financeSurface, /bankingService\.listMyLoanApplications/);
  assert.match(financeSurface, /bankingService\.listMyLoans/);
  assert.match(financeSurface, /data-bank-loan-review/);
  assert.match(financeSurface, /bankingService\.reviewLoanApplication/);
  assert.match(financeSurface, /bankingService\.listLoanApplications/);
  assert.match(financeSurface, /rim-finance-full-schedule/);
  assert.match(financeSurface, /bankingService\.listLoanInstallments/);
  assert.match(financeSurface, /data-bank-loan-repay/);
  assert.match(financeSurface, /bankingService\.repayLoan/);
  assert.match(financeSurface, /bankLoanInstallmentsCache/);
  assert.match(financeSurface, /canManageLoans =/);
  assert.match(financeSurface, /canChangeProductStatus = \['owner','chair','director'\]\.includes\(role\)/);
  assert.match(financeSurface, /credit_manager/);
  assert.match(financeSurface, /data-bank-governance/);
  assert.match(financeSurface, /data-bank-member-add/);
  assert.match(financeSurface, /bankingService\.addMember/);
  assert.match(financeSurface, /bankingService\.listMembers/);
  assert.match(financeSurface, /bankingService\.getAudit/);
  assert.match(financeSurface, /bankingService\.getLoanPayoffQuote/);
  assert.match(financeSurface, /bankingService\.payoffLoan/);
  assert.match(financeSurface, /data-bank-loan-payoff/);
  assert.match(financeSurface, /bankContractsAvailable !== true/);
  assert.match(financeSurface, /Разрешить досрочное погашение/);
  assert.match(financeSurface, /refreshBankGovernance/);
  assert.match(financeSurface, /availableBanks = banks\.filter/);
  assert.doesNotMatch(financeSurface, /Договоры пока не открываются/);
  assert.match(financeSurface, /calculateDepositMaturity/);
  assert.match(financeSurface, /calculateLoanSchedule/);
  assert.match(financeSurface, /depositProductsCache\.filter\(item => item\.product_status === 'active'\)/);
  assert.match(financeSurface, /loanProductsCache\.filter\(item => item\.product_status === 'active'\)/);
  assert.doesNotMatch(financeSurface, /unsupportedLegacyLoans/);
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
  assert.match(financeSurface, /Расчётный график не является одобрением или договором/);
  assert.match(css, /\.rim-finance-schedule/);
  assert.match(css, /\.rim-finance-table-wrap/);


  assert.match(financeSurface, /announce = false/);
  assert.match(financeSurface, /Обновляем данные выбранного раздела/);
  assert.match(css, /\.rim-finance-head-actions/);
  assert.match(css, /\.rim-finance-form button:hover/);
  assert.match(css, /\.rim-finance-overlay\{/);
  assert.match(css, /\.rim-finance-transaction\{/);
  assert.match(css, /@media\(max-width:620px\)/);
});


test('bank workspace separates catalogue, products and management screens', () => {
  assert.match(financeSurface, /rim-bank-workspace-nav/);
  assert.match(financeSurface, /bankViewDefinitions/);
  assert.match(financeSurface, /Каталог банков/);
  assert.match(financeSurface, /Вклады и кредиты/);
  assert.match(financeSurface, /Управление/);
  assert.match(financeSurface, /selectBankView/);
});

test('financial administration is a section of the existing imperial panel', () => {
  assert.match(adminSurface, /<h3>Финансовое управление<\/h3>/);
  assert.match(adminSurface, /data-rim-admin-action="finance-open"/);
  assert.match(adminSurface, /action === 'finance-open'/);
  assert.match(financeSurface, /rimOpenImperialFinance = \(\) => open\('exchange','issuance'\)/);
});

test('financial transfers resolve usernames to immutable UUIDs before confirmation and RPC', () => {
  assert.match(financeSurface, /new FinancialRecipientResolver/);
  assert.match(financeSurface, /recipientResolver\.resolve\(data\.recipient\)/);
  assert.match(financeSurface, /recipientUserId: recipient\.userId/);
  assert.match(financeSurface, /windowRef\.confirm\(confirmation\)/);
  assert.match(financeSurface, /@username или UUID/);
});


test('finance navigation separates wallet, exchange, banks and RCB workspaces', () => {
  const topLevelButtons = financeSurface.match(/<button[^>]*data-finance-pane-button=/g) || [];
  assert.equal(topLevelButtons.length, 4);
  assert.match(financeSurface, /data-finance-pane-button="wallet"/);
  assert.match(financeSurface, /data-finance-pane-button="exchange"/);
  assert.match(financeSurface, /data-finance-pane-button="banks"/);
  assert.match(financeSurface, /data-finance-pane-button="rcb"/);
  assert.match(financeSurface, /data-exchange-view="currencies"/);
  assert.match(financeSurface, /data-exchange-view="trading"/);
  assert.match(financeSurface, /data-exchange-view="issuance"/);
  assert.match(financeSurface, /data-exchange-view="securities"/);
  assert.match(financeSurface, /data-exchange-view="marketplace"/);
  assert.match(financeSurface, /data-exchange-view-button="marketplace"/);
  assert.doesNotMatch(financeSurface, /data-finance-pane-button="currencies"/);
  assert.doesNotMatch(financeSurface, /data-finance-pane-button="issuance"/);
});

test('finance pane selection is allow-listed before building DOM selectors', () => {
  assert.match(financeSurface, /const allowedPanes = \['wallet','exchange','banks','rcb'\]/);
  assert.match(financeSurface, /activePane = \['currencies','issuance','securities','marketplace'\]\.includes\(pane\) \? 'exchange'/);
  assert.match(financeSurface, /const allowed = new Set\(\['wallet','exchange','banks','rcb'\]\)/);
});


test('finance operation runner preserves intentionally disabled controls and keeps close available', () => {
  assert.match(financeSurface, /const buttonStates = new Map/);
  assert.match(financeSurface, /button\.matches\('\[data-finance-close\]'\)/);
  assert.match(financeSurface, /buttonStates\.forEach\(\(wasDisabled, button\)/);
  assert.match(financeSurface, /Другая финансовая операция ещё выполняется/);
});

test('bank product amounts use the selected currency precision', () => {
  assert.match(financeSurface, /const currencyFractionDigits = currencyCode =>/);
  assert.match(financeSurface, /parseFinancialAmount\(data\.minimum, digits\)/);
  assert.match(financeSurface, /parseFinancialAmount\(data\.maximum, digits\)/);
  assert.match(financeSurface, /parseFinancialAmount\(data\.maximumLateFee \|\| '0', digits\)/);
});


test('currency creation and exchange listing use a single currency workflow', () => {
  assert.match(financeSurface, /<div data-finance-currency-catalog>/);
  assert.match(financeSurface, /Создать валюту/);
  assert.match(financeSurface, /Вывести валюту на биржу/);
  assert.match(financeSurface, /data-finance-my-currency/);
  assert.match(financeSurface, /data-finance-owner-currency-status/);
  assert.match(financeSurface, /ownerCurrencyRpcReady = !!owned\.ok/);
  assert.match(financeSurface, /marketButton\.disabled = !\(financeAdmin \|\| ownerCurrencyRpcReady\)/);
  assert.match(financeSurface, /data-finance-my-issued-currencies/);
  assert.match(financeSurface, /data-finance-issue-my-currency/);
  assert.match(financeSurface, /service\.createMyCurrency/);
  assert.match(financeSurface, /service\.issueMyCurrency/);
  assert.match(financeSurface, /service\.getMyIssuedCurrencies/);
  assert.doesNotMatch(financeSurface, /Создать рынок/);
  assert.match(financeSurface, /data-finance-currency-select data-currency-use="wallet"/);
  assert.match(financeSurface, /Вы назначены её владельцем/);
  assert.match(financeSurface, /Владелец может выставить только собственную валюту/);
});

test('currency issuance is an exchange subview, not a top-level finance destination', () => {
  assert.match(financeSurface, /data-exchange-view-button="issuance"/);
  assert.match(financeSurface, /data-exchange-view-button="securities"/);
  assert.match(financeSurface, /data-exchange-view="issuance"/);
  assert.doesNotMatch(financeSurface, /data-finance-pane="issuance"/);
  assert.match(financeSurface, /data-finance-issue/);
  assert.match(financeSurface, /service\.issueToUser/);
  assert.match(financeSurface, /PostgreSQL повторно проверяет полномочия/);
});

test('finance surface exposes manual deposit and withdrawal request flows with an admin review queue', () => {
  assert.match(financeSurface, /data-finance-cash-deposit/);
  assert.match(financeSurface, /data-finance-cash-withdrawal/);
  assert.match(financeSurface, /data-finance-payment-instructions/);
  assert.match(financeSurface, /data-finance-my-cash-requests/);
  assert.match(financeSurface, /data-finance-admin-cash-requests/);
  assert.match(financeSurface, /service\.createCashRequest/);
  assert.match(financeSurface, /service\.adminReviewCashRequest/);
  assert.match(financeSurface, /Полный номер карты не принимается/);
  assert.match(css, /\.rim-finance-cash-request/);
});

test('financial admin can enable push notifications for cash-request alerts', () => {
  assert.match(financeSurface, /data-finance-enable-admin-push/);
  assert.match(financeSurface, /notificationService\.subscribePush/);
  assert.match(financeSurface, /push_enabled: true/);
  assert.match(css, /\[data-finance-enable-admin-push\]/);
});


test('RUB customer-facing label is canonicalized', () => { assert.match(financeSurface, /Российский рубль/); assert.match(financeSurface, /RIM · FINANCE/); assert.match(financeSurface, /Биржи/); });

test('wallet creation remains available for supported currencies while cash operations are RUB-only', () => {
  const start = financeSurface.indexOf('data-finance-open-wallet');
  const end = financeSurface.indexOf('</form>', start);
  assert.ok(start >= 0 && end > start);
  assert.match(financeSurface.slice(start, end), /data-currency-use="wallet"/);
  const depositStart = financeSurface.indexOf('data-finance-cash-deposit');
  const withdrawalStart = financeSurface.indexOf('data-finance-cash-withdrawal');
  assert.match(financeSurface.slice(depositStart, financeSurface.indexOf('</form>', depositStart)), /data-currency-use="cash"/);
  assert.match(financeSurface.slice(withdrawalStart, financeSurface.indexOf('</form>', withdrawalStart)), /data-currency-use="cash"/);
});


test('finance workspace uses responsive, dedicated wallet and exchange subviews', () => {
  assert.match(financeCss, /grid-template-columns:238px minmax\(0,1fr\)/);
  assert.match(financeCss, /\.rim-finance-wallet-nav/);
  assert.match(financeCss, /\.rim-exchange-workspace-nav/);
  assert.match(financeCss, /\.rim-finance-wallet-view\[hidden\]/);
  assert.match(financeCss, /@media\(max-width:620px\)/);
});

test('RIM Market workspace wires catalogue, seller onboarding, product drafts and checkout through RPC service', () => {
  assert.match(financeSurface, /new MarketplaceService/);
  assert.match(financeSurface, /new MarketplaceRepository/);
  assert.match(financeSurface, /data-exchange-view-button="marketplace"/);
  assert.match(financeSurface, /data-market-products/);
  assert.match(financeSurface, /data-market-search/);
  assert.match(financeSurface, /data-market-seller/);
  assert.match(financeSurface, /data-market-product/);
  assert.match(financeSurface, /data-market-buy/);
  assert.match(financeSurface, /marketplaceService\.placeOrder/);
  assert.match(financeSurface, /marketplaceService\.registerSeller/);
  assert.match(financeSurface, /marketplaceService\.createProduct/);
  assert.match(financeSurface, /data-market-ship/);
  assert.match(financeSurface, /data-market-complete/);
  assert.match(financeSurface, /data-market-admin-sellers/);
  assert.match(financeSurface, /data-market-admin-products/);
  assert.match(financeSurface, /marketplaceService\.listPendingSellers/);
  assert.match(financeSurface, /marketplaceService\.moderateProduct/);
  assert.match(financeCss, /\.rim-market-product-grid/);
  assert.match(financeCss, /@media\(max-width:760px\)/);
});

test('wallet exposes owner-scoped hold history and only enables reservations when the history RPC is ready', () => {
  assert.match(financeSurface, /data-finance-holds/);
  assert.match(financeSurface, /service\.getMyHolds\(\)/);
  assert.match(financeSurface, /function renderHolds\(holds\)/);
  assert.match(financeSurface, /data-finance-hold-release/);
  assert.match(financeSurface, /service\.releaseHold\(holdId\)/);
  assert.match(financeSurface, /holdHistoryRpcReady/);
  assert.match(financeSurface, /if \(!holdHistoryRpcReady\)/);
  assert.match(financeSurface, /Создание новых резервов отключено/);
  assert.match(financeSurface, /Резервы/);
});

test('RCB is a separate server-gated workspace with policy and appointment controls', () => {
  assert.match(financeSurface, /data-finance-pane="rcb"/);
  assert.match(financeSurface, /data-finance-pane-button="rcb"/);
  assert.match(financeSurface, /data-rcb-history/);
  assert.match(financeSurface, /data-rcb-policy-form/);
  assert.match(financeSurface, /rcbPolicyService\.recordDecision/);
  assert.match(financeSurface, /data-rcb-official-form/);
  assert.match(financeSurface, /rcbPolicyService\.setOfficial/);
  assert.match(financeSurface, /rcbPolicyService\.canManageOfficials\(\)/);
  assert.match(financeSurface, /rcbPolicyService\.canRecordPolicy\(\)/);
  assert.match(financeSurface, /rcbCanRecordPolicy/);
  assert.match(financeSurface, /policyButton\.disabled = !\(rcbRpcReady && rcbCanRecordPolicy\)/);
  assert.match(financeSurface, /rcbCanManageOfficials/);
  assert.match(financeSurface, /officialButton\.disabled = !\(rcbRpcReady && rcbCanManageOfficials\)/);
  assert.match(financeSurface, /РЦБ не активирован серверной миграцией/);
  assert.match(financeSurface, /async function refreshActivePane\(/);
  assert.match(financeSurface, /else if \(activePane === 'rcb'\) await refreshRcb\(\)/);
});
