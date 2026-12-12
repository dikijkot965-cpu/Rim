import { FinancialCoreService } from '../application/financial-core-service.js';
import { FinancialRecipientResolver } from '../application/financial-recipient-resolver.js';
import { ProfileRepository } from '../infrastructure/supabase/profile-repository.js';
import { FinancialLedgerRepository } from '../infrastructure/supabase/financial-ledger-repository.js';
import { BankingService } from '../application/banking-service.js';
import { BankingRepository } from '../infrastructure/supabase/banking-repository.js';
import { calculateDepositMaturity, calculateLoanSchedule } from '../domain/banking.js';
import { formatDecimalAmount, parseDecimalAmount } from '../domain/money.js';

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const makeKey = prefix => prefix + '-' + (globalThis.crypto?.randomUUID?.() || (Date.now() + '-' + Math.random().toString(36).slice(2)));

export function parseFinancialAmount(value, fractionDigits = 2) {
  return parseDecimalAmount(String(value ?? '').trim().replace(',', '.'), Number(fractionDigits ?? 2)).toString();
}

export function parseFinancialRateBasisPoints(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!/^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,2})?$/.test(text)) {
    throw new TypeError('Ставка должна быть числом с точностью до 0,01%.');
  }
  const [whole, fraction = ''] = text.split('.');
  const basisPoints = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (basisPoints > 100000n) throw new RangeError('Ставка не может превышать 1000%.');
  return Number(basisPoints);
}

export function formatFinancialAmount(minorUnits, fractionDigits = 2, symbol = '') {
  const decimal = formatDecimalAmount(String(minorUnits ?? '0'), Number(fractionDigits ?? 2), { trimTrailingZeros: false });
  const [whole, fraction] = decimal.split('.');
  const groupedWhole = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(BigInt(whole));
  return groupedWhole + (fraction === undefined ? '' : ',' + fraction) + (symbol ? ' ' + symbol : '');
}

export function bindFinancialSurface({ client, getUser, documentRef = globalThis.document, windowRef = globalThis.window, notify = message => windowRef?.alert?.(message) } = {}) {
  if (!documentRef || !windowRef) throw new Error('RIM finance: browser document/window are unavailable.');
  // The main shell and smoke harness must boot even when an injected test or
  // offline context has no Supabase RPC client. The panel then reports the
  // unavailable backend instead of aborting the entire messenger startup.
  const service = client?.rpc
    ? new FinancialCoreService({ repository: new FinancialLedgerRepository(client), getUser })
    : null;
  const bankingService = client?.rpc
    ? new BankingService({ repository: new BankingRepository(client), getUser: async () => getUser?.() })
    : null;
  const recipientResolver = client?.from
    ? new FinancialRecipientResolver({ profileRepository: new ProfileRepository(client) })
    : null;
  let overlay = null, busy = false, marketsCache = [], activeMarketId = null;
  let bankDirectoryCache = [], myBanksCache = [], adminBanksCache = [], activeBankId = null;
  let depositProductsCache = [], loanProductsCache = [], bankLoanApplicationsCache = [], myLoansCache = [];
  let bankContractsAvailable = null;
  const loanInstallmentsCache = new Map();
  const loanPayoffQuotesCache = new Map();
  let loanPayoffAvailable = true;

  const money = (minor, digits = 2, symbol = '') => formatFinancialAmount(minor, digits, symbol);
  let accountsCache = [], currenciesCache = [], myIssuedCurrenciesCache = [];
  let myCurrencyFeatureAvailable = null;
  const setStatus = (message, isError = false) => {
    const status = overlay?.querySelector('[data-finance-status]');
    if (status) { status.textContent = message; status.dataset.error = isError ? 'true' : 'false'; }
  };
  const renderCurrencies = currencies => {
    currenciesCache = Array.isArray(currencies) ? currencies : [];
    const target = overlay?.querySelector('[data-finance-currency-catalog]');
    if (target) {
      target.innerHTML = currenciesCache.length ? currenciesCache.map(currency => {
        const supply = money(currency.total_supply_minor_units,currency.fraction_digits,currency.symbol);
        const cap = currency.max_supply_minor_units == null
          ? 'без установленного лимита'
          : money(currency.max_supply_minor_units,currency.fraction_digits,currency.symbol);
        const permissions = [
          currency.allow_transfers ? 'переводы' : 'переводы отключены',
          currency.allow_trading ? 'торговля' : 'торговля отключена'
        ].join(' · ');
        return '<article class="rim-finance-account"><div><strong>' + escapeHTML(currency.name) +
          '</strong><small>' + escapeHTML(currency.currency_code + ' · ' + currency.symbol) +
          '</small></div><div class="rim-finance-balance">' + escapeHTML(supply) +
          '</div><div class="rim-finance-account-meta">В обращении: ' + escapeHTML(supply) +
          ' · Максимум: ' + escapeHTML(cap) + ' · ' + escapeHTML(permissions) + '</div></article>';
      }).join('') : '<div class="rim-finance-empty">Нет активных внутренних валют.</div>';
    }
    overlay?.querySelectorAll('[data-finance-currency-select]').forEach(select => {
      const previous = select.value;
      const use = select.getAttribute('data-currency-use');
      const available = currenciesCache.filter(currency => use !== 'transfer' || currency.allow_transfers);
      select.innerHTML = available.map(currency => '<option value="' + escapeHTML(currency.currency_code) + '">' +
        escapeHTML(currency.name + ' · ' + currency.currency_code) + '</option>').join('');
      select.disabled = !available.length;
      if (available.some(currency => currency.currency_code === previous)) select.value = previous;
      else if (available.length) select.value = available[0].currency_code;
      else select.innerHTML = '<option value="">Нет доступных валют</option>';
    });
  };
  const renderMyIssuedCurrencies = currencies => {
    myIssuedCurrenciesCache = Array.isArray(currencies) ? currencies : [];
    const target = overlay?.querySelector('[data-finance-my-currencies]');
    const select = overlay?.querySelector('[data-finance-my-currency-select]');
    if (target) {
      target.innerHTML = myIssuedCurrenciesCache.length ? myIssuedCurrenciesCache.map(currency => {
        const supply = money(currency.total_supply_minor_units,currency.fraction_digits,currency.symbol);
        const cap = currency.max_supply_minor_units == null
          ? 'без лимита' : money(currency.max_supply_minor_units,currency.fraction_digits,currency.symbol);
        return '<article class="rim-finance-account"><div><strong>' + escapeHTML(currency.name) +
          '</strong><small>' + escapeHTML(currency.currency_code + ' · ' + currency.symbol + ' · точность ' + currency.fraction_digits) +
          '</small></div><div class="rim-finance-balance">' + escapeHTML(supply) +
          '</div><div class="rim-finance-account-meta">Эмиссия: ' + escapeHTML(supply) + ' · Максимум: ' +
          escapeHTML(cap) + ' · Переводы: ' + (currency.allow_transfers ? 'разрешены' : 'отключены') +
          ' · Торговля: ' + (currency.allow_trading ? 'разрешена' : 'отключена') + '</div></article>';
      }).join('') : (myCurrencyFeatureAvailable === false
        ? '<div class="rim-finance-empty">Серверные RPC частных валют ещё не установлены. Создание и выпуск отключены, пока не установлена проверенная миграция.</div>'
        : '<div class="rim-finance-empty">Вы ещё не создали собственную валюту.</div>');
    }
    if (select) {
      const previous = select.value;
      select.innerHTML = myIssuedCurrenciesCache.map(currency =>
        '<option value="' + escapeHTML(currency.currency_code) + '">' +
        escapeHTML(currency.name + ' · ' + currency.currency_code) + '</option>'
      ).join('');
      if (myIssuedCurrenciesCache.some(currency => currency.currency_code === previous)) select.value = previous;
      else if (!myIssuedCurrenciesCache.length) select.innerHTML = '<option value="">Сначала создайте свою валюту</option>';
      select.disabled = !myIssuedCurrenciesCache.length || myCurrencyFeatureAvailable === false;
    }
    const createButton = overlay?.querySelector('[data-finance-user-currency-create-submit]');
    const issueButton = overlay?.querySelector('[data-finance-user-currency-issue-submit]');
    if (createButton) createButton.disabled = myCurrencyFeatureAvailable !== true;
    if (issueButton) issueButton.disabled = myCurrencyFeatureAvailable !== true || !myIssuedCurrenciesCache.length;
  };

  const renderAccounts = accounts => {
    accountsCache = Array.isArray(accounts) ? accounts : [];
    const target = overlay?.querySelector('[data-finance-accounts]');
    if (!target) return;
    if (!accountsCache.length) {
      target.innerHTML = '<div class="rim-finance-empty">Счетов пока нет. Выберите активную валюту и откройте внутренний счёт.</div>';
      return;
    }
    target.innerHTML = accountsCache.map(account => '<article class="rim-finance-account"><div><strong>' +
      escapeHTML(account.currency_name || account.currency_code) + '</strong><small>' +
      escapeHTML(account.currency_code) + ' · ' + escapeHTML(account.account_status) +
      '</small></div><div class="rim-finance-balance">' +
      escapeHTML(money(account.balance_minor_units,account.fraction_digits,account.currency_symbol)) +
      '</div><div class="rim-finance-account-meta">Доступно: ' +
      escapeHTML(money(account.available_minor_units,account.fraction_digits,account.currency_symbol)) +
      ' · В резерве: ' + escapeHTML(money(account.reserved_minor_units,account.fraction_digits,account.currency_symbol)) +
      '</div></article>').join('');
  };
  const renderTransactions = transactions => {
    const target = overlay?.querySelector('[data-finance-transactions]');
    if (!target) return;
    const rows = Array.isArray(transactions) ? transactions : [];
    if (!rows.length) {
      target.innerHTML = '<div class="rim-finance-empty">Операций пока нет.</div>';
      return;
    }
    const labels = { transfer:'Перевод', issuance:'Начисление', adjustment:'Корректировка' };
    const statuses = { posted:'Проведена', reversed:'Отменена', pending:'Ожидает' };
    target.innerHTML = rows.map(item => {
      const amount = BigInt(String(item.amount_minor_units ?? '0'));
      const date = new Date(item.created_at);
      const dateLabel = Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(date)
        : 'Дата неизвестна';
      const amountLabel = (amount > 0n ? '+' : '') + money(amount,item.fraction_digits,item.currency_symbol);
      return '<article class="rim-finance-transaction"><div><strong>' +
        escapeHTML(labels[item.transaction_type] || item.transaction_type || 'Операция') +
        '</strong><small>' + escapeHTML(dateLabel) + ' · ' +
        escapeHTML(item.currency_code) + ' · ' +
        escapeHTML(statuses[item.transaction_status] || item.transaction_status || 'Статус неизвестен') +
        '</small></div><b class="rim-finance-transaction-amount">' +
        escapeHTML(amountLabel) + '</b></article>';
    }).join('');
  };

  function renderHolds(holds) {
    const target = overlay?.querySelector('[data-finance-holds]');
    if (!target) return;
    const rows = Array.isArray(holds) ? holds : [];
    const statuses = { active:'Активен',released:'Освобождён',captured:'Списан',expired:'Истёк' };
    target.innerHTML = rows.length ? rows.map(item => {
      const expired = new Date(item.expires_at).getTime() <= Date.now();
      return '<article class="rim-finance-account"><div><strong>' +
        escapeHTML(money(item.amount_minor_units,item.fraction_digits,item.currency_symbol || item.currency_code)) +
        '</strong><small>' + escapeHTML(item.currency_name + ' · ' +
          (expired && item.hold_status === 'active' ? 'Срок истёк; средства больше не блокируются' : (statuses[item.hold_status] || item.hold_status))) +
        '</small></div><div class="rim-finance-account-meta">До: ' +
        escapeHTML(new Date(item.expires_at).toLocaleString('ru-RU')) + '</div>' +
        (item.hold_status === 'active' ? '<button type="button" data-finance-hold-release="' +
          escapeHTML(item.hold_id) + '">Освободить резерв</button>' : '') + '</article>';
    }).join('') : '<div class="rim-finance-empty">Активных и завершённых резервов пока нет.</div>';
  }

  function renderExchangeBook(market, book, orders) {
    const target = overlay?.querySelector('[data-exchange-book]');
    if (!target) return;
    const levels = (items, side) => {
      if (!Array.isArray(items) || !items.length) return '<div class="rim-finance-empty">Заявок пока нет</div>';
      return items.map(item => '<div class="rim-exchange-level"><span>' +
        escapeHTML(money(item.price_minor_units,market.quote_fraction_digits,market.quote_symbol)) +
        '</span><b>' + escapeHTML(money(item.quantity_minor_units,market.base_fraction_digits,market.base_symbol)) +
        '</b><small>' + escapeHTML(item.order_count) + ' заяв.</small></div>').join('');
    };
    target.innerHTML = '<div class="rim-exchange-book-grid"><section><h4>Продажа</h4>' +
      levels(book.asks,'sell') + '</section><section><h4>Покупка</h4>' +
      levels(book.bids,'buy') + '</section></div>';
    const tape = overlay.querySelector('[data-exchange-trades]');
    tape.innerHTML = Array.isArray(book.recent_trades) && book.recent_trades.length
      ? book.recent_trades.slice(0,12).map(item => '<div class="rim-exchange-level"><span>' +
        escapeHTML(money(item.price_minor_units,market.quote_fraction_digits,market.quote_symbol)) +
        '</span><b>' + escapeHTML(money(item.quantity_minor_units,market.base_fraction_digits,market.base_symbol)) +
        '</b><small>' + escapeHTML(new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date(item.created_at))) +
        '</small></div>').join('')
      : '<div class="rim-finance-empty">Сделок пока нет</div>';
    const myOrders = overlay.querySelector('[data-exchange-orders]');
    myOrders.innerHTML = Array.isArray(orders) && orders.length
      ? orders.filter(item => ['open','partial'].includes(item.order_status)).slice(0,12).map(item =>
        '<div class="rim-exchange-my-order"><span><b>' + escapeHTML(item.side==='buy'?'Покупка':'Продажа') +
        '</b><small>' + escapeHTML(item.base_currency_code+'/'+item.quote_currency_code) + ' · ' +
        escapeHTML(money(item.limit_price_minor_units,market.quote_fraction_digits,market.quote_symbol)) +
        ' · остаток ' + escapeHTML(money(item.remaining_quantity_minor_units,market.base_fraction_digits,market.base_symbol)) +
        '</small></span><button type="button" data-exchange-cancel="' + escapeHTML(item.order_id) + '">Снять</button></div>'
      ).join('') || '<div class="rim-finance-empty">Активных заявок нет</div>'
      : '<div class="rim-finance-empty">Активных заявок нет</div>';
  }
  async function refreshExchange() {
    if (!overlay) return;
    if (!service) {
      overlay.querySelector('[data-exchange-book]').innerHTML = '<div class="rim-finance-empty">Биржевой RPC недоступен в этой среде.</div>';
      return;
    }
    const marketResult = await service.getMarkets();
    if (!marketResult.ok) {
      setStatus('Не удалось загрузить рынки: ' + (marketResult.error?.message || 'RPC error'), true);
      return;
    }
    marketsCache = marketResult.value || [];
    const select = overlay.querySelector('[data-exchange-market]');
    const preferred = activeMarketId || select.value;
    select.innerHTML = marketsCache.map(item => '<option value="' + escapeHTML(item.market_id) + '">' +
      escapeHTML(item.base_currency_code + '/' + item.quote_currency_code) + '</option>').join('');
    if (!marketsCache.length) {
      activeMarketId = null;
      overlay.querySelector('[data-exchange-book]').innerHTML = '<div class="rim-finance-empty">Рынков пока нет. Администратор может открыть первый рынок в управлении валютами.</div>';
      overlay.querySelector('[data-exchange-trades]').innerHTML = '<div class="rim-finance-empty">Нет данных</div>';
      overlay.querySelector('[data-exchange-orders]').innerHTML = '<div class="rim-finance-empty">Нет активных заявок</div>';
      return;
    }
    activeMarketId = marketsCache.some(item => item.market_id === preferred) ? preferred : marketsCache[0].market_id;
    select.value = activeMarketId;
    const market = marketsCache.find(item => item.market_id === activeMarketId);
    const [bookResult, ordersResult] = await Promise.all([
      service.getOrderBook(activeMarketId,{depth:20}),
      service.getMyOrders({limit:50})
    ]);
    if (!bookResult.ok) { setStatus('Не удалось загрузить стакан: ' + (bookResult.error?.message || 'RPC error'),true); return; }
    if (!ordersResult.ok) { setStatus('Не удалось загрузить ваши заявки: ' + (ordersResult.error?.message || 'RPC error'),true); return; }
    renderExchangeBook(market,bookResult.value || {},ordersResult.value || []);
    const price = overlay.querySelector('[data-exchange-price]');
    const quantity = overlay.querySelector('[data-exchange-quantity]');
    price.placeholder = 'Цена в ' + market.quote_currency_code + ' за 1 ' + market.base_currency_code;
    quantity.placeholder = 'Количество ' + market.base_currency_code;
    overlay.querySelector('[data-exchange-submit]').disabled = market.market_status !== 'active';
  }
  function renderBanks() {
    const target = overlay?.querySelector('[data-finance-bank-list]');
    const select = overlay?.querySelector('[data-finance-bank-select]');
    if (!target || !select) return;
    const merged = new Map();
    bankDirectoryCache.forEach(bank => merged.set(bank.bank_id, bank));
    myBanksCache.forEach(bank => merged.set(bank.bank_id, { ...(merged.get(bank.bank_id) || {}), ...bank }));
    adminBanksCache.forEach(bank => merged.set(bank.bank_id, { ...(merged.get(bank.bank_id) || {}), ...bank, platform_admin_view: true }));
    const banks = [...merged.values()];
    target.innerHTML = banks.length ? banks.map(bank => {
      const bankStatus = bank.status || bank.bank_status;
      const status = { active:'Действует', pending_review:'На проверке', paused:'Приостановлен', resolution:'Санация', closed:'Закрыт' }[bankStatus] || 'Статус неизвестен';
      const role = bank.member_role ? ' · роль: ' + bank.member_role : '';
      const nextStatus = bankStatus === 'pending_review' ? 'active'
        : bankStatus === 'active' ? 'paused'
        : ['paused','resolution'].includes(bankStatus) ? 'active' : null;
      const actionLabel = bankStatus === 'pending_review' ? 'Одобрить банк'
        : bankStatus === 'active' ? 'Приостановить'
        : bankStatus === 'resolution' ? 'Завершить санацию'
        : 'Возобновить';
      const action = bank.platform_admin_view && nextStatus
        ? '<button type="button" data-bank-status-update data-bank-id="' + escapeHTML(bank.bank_id) +
          '" data-next-status="' + nextStatus + '">' + actionLabel + '</button>'
        : '';
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(bank.name) +
        '</strong><small>' + escapeHTML(bank.short_name || bank.slug || '') + ' · ' + escapeHTML(status + role) +
        '</small></div><div class="rim-finance-account-meta">' + escapeHTML(bank.description || 'Внутренний банк RIM') +
        '</div><div class="rim-finance-account-meta">Вкладов: ' + escapeHTML(bank.deposit_product_count ?? '—') +
        ' · Кредитов: ' + escapeHTML(bank.loan_product_count ?? '—') + '</div>' + action + '</article>';
    }).join('') : '<div class="rim-finance-empty">Банков пока нет. Можно зарегистрировать первый банк RIM.</div>';
    const selectableBanks = banks.filter(bank =>
      (bank.status || bank.bank_status) === 'active' || myBanksCache.some(mine => mine.bank_id === bank.bank_id)
    );
    const previous = activeBankId || select.value;
    select.innerHTML = selectableBanks.map(bank => '<option value="' + escapeHTML(bank.bank_id) + '">' +
      escapeHTML(bank.name + ' · ' + (bank.member_role || bank.status || bank.bank_status || 'банк')) + '</option>').join('');
    activeBankId = selectableBanks.some(bank => bank.bank_id === previous) ? previous : (selectableBanks[0]?.bank_id || null);
    if (activeBankId) select.value = activeBankId;
    else select.innerHTML = '<option value="">Нет доступных банков</option>';
  }

  function renderBankProducts(deposits, loans) {
    depositProductsCache = Array.isArray(deposits) ? deposits : [];
    loanProductsCache = Array.isArray(loans) ? loans : [];
    const depositTarget = overlay?.querySelector('[data-bank-deposit-products]');
    const loanTarget = overlay?.querySelector('[data-bank-loan-products]');
    if (!depositTarget || !loanTarget) return;
    const selectedBank = myBanksCache.find(bank => bank.bank_id === activeBankId);
    const role = selectedBank?.member_role;
    const canManageDeposits = ['owner','chair','director'].includes(role);
    const canManageLoans = [...['owner','chair','director'],'credit_manager'].includes(role);
    const canManageProductStatus = canManageDeposits;
    const bankIsActive = (selectedBank?.bank_status || selectedBank?.status) === 'active';
    const management = overlay.querySelector('[data-bank-product-management]');
    if (management) {
      management.hidden = !canManageDeposits && !canManageLoans;
      const depositForm = management.querySelector('[data-bank-deposit-create]');
      const loanForm = management.querySelector('[data-bank-loan-create]');
      if (depositForm) depositForm.hidden = !canManageDeposits;
      if (loanForm) loanForm.hidden = !canManageLoans;
    }
    const rate = value => (Number(value || 0) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
    const statusAction = (item, type) => {
      if (!canManageProductStatus || item.product_status === 'retired') return '';
      const next = item.product_status === 'active' ? 'paused' : 'active';
      const label = next === 'active' ? 'Опубликовать' : 'Приостановить';
      const disabled = next === 'active' && !bankIsActive ? ' disabled title="Банк должен иметь статус «Действует»"' : '';
      return '<button type="button" data-bank-product-status data-product-type="' + type +
        '" data-product-id="' + escapeHTML(item.product_id) + '" data-next-status="' + next + '"' + disabled + '>' +
        label + '</button>';
    };
    depositTarget.innerHTML = depositProductsCache.length ? depositProductsCache.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(item.currency_code + ' · ' + item.product_status) + '</small></div>' +
      '<div class="rim-finance-balance">' + escapeHTML(rate(item.annual_rate_basis_points)) + ' годовых</div>' +
      '<div class="rim-finance-account-meta">Срок: ' + escapeHTML(item.term_days) + ' дн. · ' +
      escapeHTML(money(item.minimum_principal_minor_units,item.fraction_digits,item.currency_code)) + ' — ' +
      escapeHTML(money(item.maximum_principal_minor_units,item.fraction_digits,item.currency_code)) +
      ' · Начисление: ' + escapeHTML(item.compounding === 'daily' ? 'ежедневное' : 'простое') + '</div>' +
      statusAction(item,'deposit') + '</article>'
    ).join('') : '<div class="rim-finance-empty">Банк пока не создал депозитные продукты.</div>';
    loanTarget.innerHTML = loanProductsCache.length ? loanProductsCache.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(item.currency_code + ' · ' + item.product_status) + '</small></div>' +
      '<div class="rim-finance-balance">' + escapeHTML(rate(item.annual_rate_basis_points)) + ' годовых</div>' +
      '<div class="rim-finance-account-meta">Срок: ' + escapeHTML(item.term_months) + ' мес. · ' +
      escapeHTML(money(item.minimum_principal_minor_units,item.fraction_digits,item.currency_code)) + ' — ' +
      escapeHTML(money(item.maximum_principal_minor_units,item.fraction_digits,item.currency_code)) +
      ' · Погашение: ' + escapeHTML(item.repayment_method === 'equal_principal' ? 'равными долями' : 'аннуитет') + '</div>' +
      statusAction(item,'loan') + '</article>'
    ).join('') : '<div class="rim-finance-empty">Банк пока не создал кредитные продукты.</div>';
    const depositSelect = overlay.querySelector('[data-deposit-preview-product]');
    const loanSelect = overlay.querySelector('[data-loan-preview-product]');
    const openDepositSelect = overlay.querySelector('[data-bank-open-deposit-product]');
    const applyLoanSelect = overlay.querySelector('[data-bank-apply-loan-product]');
    const activeDeposits = depositProductsCache.filter(item => item.product_status === 'active');
    const activeLoans = loanProductsCache.filter(item => item.product_status === 'active');
    const fillProductSelect = (select, items) => {
      if (!select) return;
      const previous = select.value;
      select.innerHTML = items.map(item => '<option value="' + escapeHTML(item.product_id) + '">' +
        escapeHTML(item.product_name + ' · ' + item.currency_code) + '</option>').join('');
      select.disabled = !items.length;
      if (items.some(item => item.product_id === previous)) select.value = previous;
      else if (!items.length) select.innerHTML = '<option value="">Нет активных продуктов</option>';
    };
    fillProductSelect(depositSelect, activeDeposits);
    fillProductSelect(openDepositSelect, activeDeposits);
    fillProductSelect(loanSelect, activeLoans);
    fillProductSelect(applyLoanSelect, activeLoans);
    overlay.querySelector('[data-deposit-preview-submit]').disabled = !activeDeposits.length;
    overlay.querySelector('[data-loan-preview-submit]').disabled = !activeLoans.length;
    overlay.querySelector('[data-bank-open-deposit-submit]')?.toggleAttribute('disabled', !activeDeposits.length || bankContractsAvailable === false);
    overlay.querySelector('[data-bank-apply-loan-submit]')?.toggleAttribute('disabled', !activeLoans.length || bankContractsAvailable === false);
  }

  function renderBankContracts({ deposits = [], applications = [], loans = [], bankApplications = [] } = {}) {
    myLoansCache = Array.isArray(loans) ? loans : [];
    const depositTarget = overlay?.querySelector('[data-my-deposits]');
    const applicationTarget = overlay?.querySelector('[data-my-loan-applications]');
    const loanTarget = overlay?.querySelector('[data-my-loans]');
    const bankApplicationTarget = overlay?.querySelector('[data-bank-loan-applications]');
    if (!depositTarget || !applicationTarget || !loanTarget || !bankApplicationTarget) return;
    const depositStatuses = { active:'Действует', closed:'Закрыт' };
    depositTarget.innerHTML = deposits.length ? deposits.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(item.bank_name + ' · ' + (depositStatuses[item.status] || item.status)) + '</small></div>' +
      '<div class="rim-finance-balance">' + escapeHTML(money(item.principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
      '<div class="rim-finance-account-meta">Открыт: ' + escapeHTML(new Date(item.opened_at).toLocaleDateString('ru-RU')) +
      ' · До: ' + escapeHTML(new Date(item.maturity_at).toLocaleDateString('ru-RU')) +
      (item.status === 'closed' ? ' · Выплачено: ' + escapeHTML(money(item.payout_minor_units,item.fraction_digits,item.currency_code)) : '') +
      '</div>' + (item.status === 'active' ? '<button type="button" data-deposit-close="' + escapeHTML(item.contract_id) + '">Закрыть вклад</button>' : '') +
      '</article>'
    ).join('') : '<div class="rim-finance-empty">У вас пока нет открытых вкладов.</div>';

    const applicationStatuses = { pending:'На рассмотрении', approved:'Одобрена', declined:'Отклонена', cancelled:'Отменена' };
    applicationTarget.innerHTML = applications.length ? applications.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(item.bank_name + ' · ' + (applicationStatuses[item.application_status] || item.application_status)) + '</small></div>' +
      '<div class="rim-finance-balance">' + escapeHTML(money(item.requested_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
      '<div class="rim-finance-account-meta">Первый платёж: ' + escapeHTML(item.first_due_at) +
      (item.review_note ? ' · Решение: ' + escapeHTML(item.review_note) : '') + '</div></article>'
    ).join('') : '<div class="rim-finance-empty">Заявок на кредит пока нет.</div>';

    loanTarget.innerHTML = loans.length ? loans.map(item => {
      const installments = loanInstallmentsCache.get(item.contract_id) || [];
      const next = installments.find(row => row.installment_status !== 'paid');
      const remainingDue = next
        ? BigInt(next.principal_due_minor_units) - BigInt(next.principal_paid_minor_units) +
          BigInt(next.interest_due_minor_units) - BigInt(next.interest_paid_minor_units) +
          BigInt(next.late_fee_assessed_minor_units) - BigInt(next.late_fee_paid_minor_units)
        : 0n;
      const schedule = installments.length ? '<details><summary>График платежей (' + installments.length + ')</summary><div class="rim-finance-table-wrap"><table class="rim-finance-schedule"><thead><tr><th>№</th><th>Дата</th><th>Основной долг</th><th>Проценты</th><th>Оплачено</th><th>Проценты списаны</th><th>Статус</th></tr></thead><tbody>' +
        installments.map(row => '<tr><td>' + escapeHTML(row.sequence) + '</td><td>' + escapeHTML(row.due_at) +
          '</td><td>' + escapeHTML(money(row.principal_due_minor_units,item.fraction_digits,item.currency_code)) +
          '</td><td>' + escapeHTML(money(row.interest_due_minor_units,item.fraction_digits,item.currency_code)) +
          '</td><td>' + escapeHTML(money(BigInt(row.principal_paid_minor_units)+BigInt(row.interest_paid_minor_units)+BigInt(row.late_fee_paid_minor_units),item.fraction_digits,item.currency_code)) +
          '</td><td>' + escapeHTML(money(row.interest_waived_minor_units,item.fraction_digits,item.currency_code)) +
          '</td><td>' + escapeHTML(row.installment_status) + '</td></tr>').join('') +
        '</tbody></table></div></details>' : '';
      const repay = item.loan_status === 'active' && next
        ? '<form data-loan-repay class="rim-finance-form"><input type="hidden" name="contractId" value="' + escapeHTML(item.contract_id) +
          '"><label>Платёж по ближайшему взносу<input name="amount" required inputmode="decimal" placeholder="' +
          escapeHTML(formatFinancialAmount(remainingDue,item.fraction_digits)) + '"></label><button type="submit">Внести платёж</button><small>Полная или частичная оплата ближайшего взноса.</small></form>'
        : '';
      const payoffQuote = loanPayoffQuotesCache.get(item.contract_id);
      const payoff = item.loan_status === 'active' && loanPayoffAvailable && payoffQuote?.early_repayment_allowed === true
        && BigInt(payoffQuote.payoff_total_minor_units ?? '0') > 0n
        ? '<div class="rim-finance-account-meta">Досрочное погашение: ' +
          escapeHTML(money(payoffQuote.payoff_total_minor_units,item.fraction_digits,item.currency_code)) +
          ' · Будущие проценты к списанию: ' +
          escapeHTML(money(payoffQuote.future_interest_waived_minor_units,item.fraction_digits,item.currency_code)) +
          '</div><button type="button" data-loan-payoff="' + escapeHTML(item.contract_id) + '">Погасить кредит досрочно</button>'
        : '';
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(item.bank_name + ' · ' + item.loan_status) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.outstanding_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Первоначально: ' + escapeHTML(money(item.original_principal_minor_units,item.fraction_digits,item.currency_code)) +
        ' · Проценты по графику: ' + escapeHTML(money(item.total_interest_minor_units,item.fraction_digits,item.currency_code)) +
        ' · Комиссия при выдаче: ' + escapeHTML(money(item.origination_fee_minor_units,item.fraction_digits,item.currency_code)) +
        ' · Срок до: ' + escapeHTML(item.maturity_at) + '</div>' + schedule + repay + payoff + '</article>';
    }).join('') : '<div class="rim-finance-empty">Кредитных договоров пока нет.</div>';

    bankApplicationTarget.innerHTML = bankApplications.length ? bankApplications.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(item.applicant_user_id + ' · ' + item.application_status) + '</small></div>' +
      '<div class="rim-finance-balance">' + escapeHTML(money(item.requested_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
      '<div class="rim-finance-account-meta">Первый платёж: ' + escapeHTML(item.first_due_at) + '</div>' +
      (item.application_status === 'pending' ? '<div class="rim-finance-form-row"><button type="button" data-loan-application-review data-application-id="' +
        escapeHTML(item.application_id) + '" data-decision="approve">Одобрить и выдать</button><button type="button" data-loan-application-review data-application-id="' +
        escapeHTML(item.application_id) + '" data-decision="decline">Отклонить</button></div>' : '') +
      (item.review_note ? '<small>' + escapeHTML(item.review_note) + '</small>' : '') + '</article>'
    ).join('') : '<div class="rim-finance-empty">Новых заявок в выбранном банке нет или у вас нет прав на их рассмотрение.</div>';
  }

  async function refreshBankContracts() {
    if (!overlay || !bankingService) return;
    const [deposits, applications, loans] = await Promise.all([
      bankingService.listMyDeposits(),
      bankingService.listMyLoanApplications(),
      bankingService.listMyLoans()
    ]);
    const contractResults = [deposits,applications,loans];
    const contractError = contractResults.find(result => !result.ok)?.error;
    if (contractError) {
      const message = String(contractError.message || contractError);
      const missingRpc = /PGRST202|function .* does not exist|could not find the function|schema cache/i.test(message);
      if (missingRpc) {
        bankContractsAvailable = false;
        const unavailable = '<div class="rim-finance-empty">Серверные договоры вкладов и кредитов ещё не установлены в этой базе. Интерфейс подключён, но операции отключены до установки проверенной миграции.</div>';
        ['[data-my-deposits]','[data-my-loan-applications]','[data-my-loans]','[data-bank-loan-applications]']
          .forEach(selector => { const target = overlay.querySelector(selector); if (target) target.innerHTML = unavailable; });
        overlay.querySelector('[data-bank-open-deposit-submit]')?.setAttribute('disabled','disabled');
        overlay.querySelector('[data-bank-apply-loan-submit]')?.setAttribute('disabled','disabled');
        setStatus('Банковские договоры не включены в текущей базе данных. Никаких операций не имитируем.',true);
        return;
      }
      setStatus('Не удалось загрузить банковские договоры: ' + message,true);
      return;
    }
    bankContractsAvailable = true;
    renderBankProducts(depositProductsCache,loanProductsCache);
    const loanRows = Array.isArray(loans.value) ? loans.value : [];
    loanInstallmentsCache.clear();
    loanPayoffQuotesCache.clear();
    loanPayoffAvailable = true;
    const installmentResults = await Promise.all(loanRows.map(item =>
      bankingService.listLoanInstallments(item.contract_id).then(result => ({ id:item.contract_id,result }))
    ));
    for (const item of installmentResults) {
      if (!item.result.ok) { setStatus('Не удалось загрузить график кредита: ' + (item.result.error?.message || 'RPC error'),true); return; }
      loanInstallmentsCache.set(item.id,Array.isArray(item.result.value) ? item.result.value : []);
    }
    const activeLoans = loanRows.filter(item => item.loan_status === 'active');
    const payoffResults = await Promise.all(activeLoans.map(item =>
      bankingService.getLoanPayoffQuote(item.contract_id).then(result => ({ id:item.contract_id,result }))
    ));
    for (const item of payoffResults) {
      if (!item.result.ok) {
        const message = String(item.result.error?.message || item.result.error || '');
        if (/PGRST202|function .* does not exist|could not find the function|schema cache/i.test(message)) {
          loanPayoffAvailable = false;
          break;
        }
        setStatus('Не удалось рассчитать досрочное погашение: ' + message,true);
        return;
      }
      loanPayoffQuotesCache.set(item.id,item.result.value);
    }
    bankLoanApplicationsCache = [];
    const selectedBank = myBanksCache.find(bank => bank.bank_id === activeBankId);
    if (activeBankId && ['owner','chair','director','credit_manager','analyst','auditor'].includes(selectedBank?.member_role)) {
      const queue = await bankingService.listLoanApplications(activeBankId);
      if (queue.ok) bankLoanApplicationsCache = Array.isArray(queue.value) ? queue.value : [];
      else setStatus('Не удалось загрузить очередь заявок банка: ' + (queue.error?.message || 'RPC error'),true);
    }
    renderBankContracts({
      deposits:Array.isArray(deposits.value) ? deposits.value : [],
      applications:Array.isArray(applications.value) ? applications.value : [],
      loans:loanRows,bankApplications:bankLoanApplicationsCache
    });
  }

  async function refreshBankGovernance() {
    if (!overlay || !bankingService) return;
    const membersTarget = overlay.querySelector('[data-bank-members]');
    const auditTarget = overlay.querySelector('[data-bank-audit]');
    const memberForm = overlay.querySelector('[data-bank-member-add]');
    const selected = myBanksCache.find(bank => bank.bank_id === activeBankId);
    const role = selected?.member_role;
    if (memberForm) memberForm.hidden = role !== 'owner';
    const memberRoles = ['owner','chair','director','analyst','auditor'];
    const auditRoles = ['owner','chair','director','auditor'];
    if (!activeBankId || !memberRoles.includes(role)) {
      if (membersTarget) membersTarget.innerHTML = '<div class="rim-finance-empty">Состав доступен сотрудникам банка с соответствующими полномочиями.</div>';
    } else {
      const result = await bankingService.listMembers(activeBankId);
      if (!result.ok) {
        membersTarget.innerHTML = '<div class="rim-finance-empty">Не удалось загрузить состав: ' + escapeHTML(result.error?.message || 'RPC error') + '</div>';
      } else {
        const members = Array.isArray(result.value) ? result.value : [];
        membersTarget.innerHTML = members.length ? members.map(item =>
          '<article class="rim-finance-account"><strong>' + escapeHTML(item.member_role) +
          '</strong><small>' + escapeHTML(item.user_id) + '</small></article>'
        ).join('') : '<div class="rim-finance-empty">Состав банка пуст.</div>';
      }
    }
    if (!activeBankId || !auditRoles.includes(role)) {
      if (auditTarget) auditTarget.innerHTML = '<div class="rim-finance-empty">Журнал доступен владельцу, руководителям и аудитору.</div>';
    } else {
      const result = await bankingService.getAudit(activeBankId,50);
      if (!result.ok) {
        auditTarget.innerHTML = '<div class="rim-finance-empty">Не удалось загрузить аудит: ' + escapeHTML(result.error?.message || 'RPC error') + '</div>';
      } else {
        const rows = Array.isArray(result.value) ? result.value : [];
        auditTarget.innerHTML = rows.length ? rows.map(item =>
          '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.action) +
          '</strong><small>' + escapeHTML(new Date(item.created_at).toLocaleString('ru-RU')) +
          ' · ' + escapeHTML(item.actor_user_id) + '</small></div><div class="rim-finance-account-meta">' +
          escapeHTML(item.subject_type) + ' · ' + escapeHTML(item.subject_id || '') +
          '</div><small>' + escapeHTML(JSON.stringify(item.details || {})) + '</small></article>'
        ).join('') : '<div class="rim-finance-empty">Событий аудита пока нет.</div>';
      }
    }
  }

  function previewProduct(item, type) {
    const common = {
      id: item.product_id, bankId: item.bank_id, currencyCode: item.currency_code,
      minimumPrincipalMinorUnits: BigInt(item.minimum_principal_minor_units),
      maximumPrincipalMinorUnits: BigInt(item.maximum_principal_minor_units),
      annualRateBasisPoints: Number(item.annual_rate_basis_points), status: item.product_status
    };
    return type === 'deposit'
      ? { ...common, termDays: Number(item.term_days), dayCountBasis: Number(item.day_count_basis),
          compounding: item.compounding, earlyWithdrawalAllowed: item.early_withdrawal_allowed,
          earlyWithdrawalPenaltyBasisPoints: Number(item.early_withdrawal_penalty_basis_points) }
      : { ...common, termMonths: Number(item.term_months), repaymentMethod: item.repayment_method,
          originationFeeBasisPoints: Number(item.origination_fee_basis_points),
          earlyRepaymentAllowed: item.early_repayment_allowed, lateFeeBasisPoints: Number(item.late_fee_basis_points),
          maximumLateFeeMinorUnits: BigInt(item.maximum_late_fee_minor_units) };
  }

  function showDepositPreview(data) {
    const product = depositProductsCache.find(item => item.product_id === data.product);
    if (!product) throw new Error('Выберите доступный вклад.');
    const amount = parseFinancialAmount(data.amount, Number(product.fraction_digits));
    const result = calculateDepositMaturity(previewProduct(product, 'deposit'), BigInt(amount), Number(data.days || product.term_days));
    overlay.querySelector('[data-deposit-preview-result]').innerHTML =
      '<strong>Прогноз на ' + escapeHTML(result.accrualDays) + ' дней</strong>' +
      '<div class="rim-finance-balance">' + escapeHTML(money(result.maturityMinorUnits,product.fraction_digits,product.currency_code)) + '</div>' +
      '<div class="rim-finance-account-meta">Начисленные проценты: ' + escapeHTML(money(result.interestMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Первоначальная сумма: ' + escapeHTML(money(result.principalMinorUnits,product.fraction_digits,product.currency_code)) + '</div>' +
      '<small>Расчётная модель, не банковский договор. Фактическое начисление возможно только после запуска депозитного сервиса.</small>';
  }

  function showLoanPreview(data) {
    const product = loanProductsCache.find(item => item.product_id === data.product);
    if (!product) throw new Error('Выберите доступный кредитный продукт.');
    const amount = parseFinancialAmount(data.amount, Number(product.fraction_digits));
    const schedule = calculateLoanSchedule(previewProduct(product, 'loan'), BigInt(amount), data.firstDue);
    const rows = schedule.installments.slice(0, 12).map(item =>
      '<tr><td>' + escapeHTML(item.sequence) + '</td><td>' + escapeHTML(new Intl.DateTimeFormat('ru-RU').format(new Date(item.dueAt))) +
      '</td><td>' + escapeHTML(money(item.principalMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.interestMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.totalMinorUnits,product.fraction_digits,product.currency_code)) + '</td></tr>'
    ).join('');
    overlay.querySelector('[data-loan-preview-result]').innerHTML =
      '<strong>Расчёт графика · ' + escapeHTML(schedule.actualTermMonths) + ' месяцев</strong>' +
      '<div class="rim-finance-balance">' + escapeHTML(money(schedule.totalRepaymentMinorUnits,product.fraction_digits,product.currency_code)) + '</div>' +
      '<div class="rim-finance-account-meta">Всего процентов: ' + escapeHTML(money(schedule.totalInterestMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Комиссия выдачи: ' + escapeHTML(money(schedule.originationFeeMinorUnits,product.fraction_digits,product.currency_code)) +
      (schedule.scheduledPaymentMinorUnits == null ? '' : ' · Плановый платёж: ' + escapeHTML(money(schedule.scheduledPaymentMinorUnits,product.fraction_digits,product.currency_code))) +
      '</div><div class="rim-finance-table-wrap"><table class="rim-finance-schedule"><thead><tr><th>№</th><th>Дата</th><th>Основной долг</th><th>Проценты</th><th>Платёж</th></tr></thead><tbody>' +
      rows + '</tbody></table></div><small>Показаны первые 12 платежей. Расчётный график, не одобрение кредита и не договор.</small>';
  }

  async function refreshBankProducts() {
    if (!bankingService || !activeBankId) {
      renderBankProducts([], []);
      return;
    }
    const [deposits, loans] = await Promise.all([
      bankingService.listDepositProducts(activeBankId),
      bankingService.listLoanProducts(activeBankId)
    ]);
    if (!deposits.ok) { setStatus('Не удалось загрузить вклады: ' + (deposits.error?.message || 'RPC error'), true); return; }
    if (!loans.ok) { setStatus('Не удалось загрузить кредиты: ' + (loans.error?.message || 'RPC error'), true); return; }
    renderBankProducts(deposits.value || [], loans.value || []);
  }

  async function refreshBanking() {
    if (!overlay) return;
    if (!bankingService) {
      overlay.querySelector('[data-finance-bank-list]').innerHTML = '<div class="rim-finance-empty">Банковский RPC недоступен в этой среде.</div>';
      renderBankProducts([], []);
      return;
    }
    const [directory, mine, admin] = await Promise.all([bankingService.listBanks(), bankingService.getMyBanks(), bankingService.listAdminBanks()]);
    if (!directory.ok) { setStatus('Не удалось загрузить каталог банков: ' + (directory.error?.message || 'RPC error'), true); return; }
    if (!mine.ok) { setStatus('Не удалось загрузить ваши банки: ' + (mine.error?.message || 'RPC error'), true); return; }
    bankDirectoryCache = Array.isArray(directory.value) ? directory.value : [];
    myBanksCache = Array.isArray(mine.value) ? mine.value : [];
    adminBanksCache = admin?.ok && Array.isArray(admin.value) ? admin.value : [];
    renderBanks();
    await refreshBankProducts();
    await refreshBankContracts();
    await refreshBankGovernance();
  }

  async function refresh({ announce = false } = {}) {
    if (!overlay || !getUser?.()?.id) return;
    if (!service) {
      renderAccounts([]);
      myCurrencyFeatureAvailable = false;
      renderMyIssuedCurrencies([]);
      setStatus('Финансовый сервер не подключён в этой среде. Авторизация RIM доступна; операции отключены.', true);
      return;
    }
    const currencies = await service.getCurrencies();
    if (currencies.ok) renderCurrencies(currencies.value || []);
    else renderCurrencies([]);
    const myIssued = await service.getMyIssuedCurrencies();
    if (myIssued.ok) {
      myCurrencyFeatureAvailable = true;
      renderMyIssuedCurrencies(myIssued.value || []);
    } else {
      const message = String(myIssued.error?.message || myIssued.error || '');
      if (/PGRST202|function .* does not exist|could not find the function|schema cache/i.test(message)) {
        myCurrencyFeatureAvailable = false;
        renderMyIssuedCurrencies([]);
        setStatus('Частные валюты не включены в текущей базе данных. Никаких выпусков не имитируем.',true);
      } else {
        renderMyIssuedCurrencies([]);
        setStatus('Не удалось загрузить ваши валюты: ' + message,true);
      }
    }
    const result = await service.getMyAccounts();
    if (!result.ok) {
      renderAccounts([]);
      setStatus('Серверный финансовый модуль пока недоступен: ' + (result.error?.message || 'RPC error'), true);
      return;
    }
    renderAccounts(result.value || []);
    const holds = await service.getMyHolds();
    if (holds.ok) renderHolds(holds.value || []);
    else {
      const message = String(holds.error?.message || holds.error || '');
      const missingRpc = /PGRST202|function .* does not exist|could not find the function|schema cache/i.test(message);
      const target = overlay?.querySelector('[data-finance-holds]');
      if (target) target.innerHTML = '<div class="rim-finance-empty">' +
        (missingRpc ? 'История резервов будет доступна после установки проверенной миграции.' : 'Не удалось загрузить резервы: ' + escapeHTML(message)) +
        '</div>';
    }
    const history = await service.getMyTransactions({ limit: 50 });
    if (!history.ok) {
      renderTransactions([]);
      setStatus('История операций пока недоступна: ' + (history.error?.message || 'RPC error'), true);
      return;
    }
    renderTransactions(history.value || []);
    if (announce) setStatus('Данные счетов и операций обновлены.');
  }
  async function run(operation, successMessage) {
    if (busy) return;
    if (!service) {
      setStatus('Supabase RPC-клиент недоступен. Финансовая операция не отправлена.', true);
      return;
    }
    busy = true;
    const buttonStates = new Map();
    overlay?.querySelectorAll('button').forEach(button => {
      buttonStates.set(button, button.disabled);
      button.disabled = true;
    });
    overlay?.setAttribute('aria-busy','true');
    setStatus('Обрабатываем запрос…');
    try {
      const result = await operation();
      if (!result?.ok) throw result?.error || new Error('Операция не выполнена.');
      setStatus(successMessage || 'Операция выполнена.');
      await refresh();
      await refreshExchange();
      await refreshBanking();
      return result.value;
    } catch (error) {
      setStatus(error?.message || String(error), true);
      return null;
    } finally {
      busy = false;
      overlay?.removeAttribute('aria-busy');
      buttonStates.forEach((wasDisabled, button) => {
        if (button.isConnected) button.disabled = wasDisabled;
      });
    }
  }
  function close() {
    overlay?.remove(); overlay = null;
    documentRef.body.classList.remove('rim-finance-open');
  }
  function open(pane = 'wallet') {
    const allowedPanes = ['wallet','currencies','banks','exchange'];
    activePane = allowedPanes.includes(pane) ? pane : 'wallet';
    if (!getUser?.()?.id) { notify('Для доступа к финансовому разделу необходимо войти в RIM.'); return; }
    if (overlay) {
      overlay.hidden = false;
      overlay.querySelector('[data-finance-pane-button="' + (activePane || 'wallet') + '"]')?.click();
      return;
    }
    overlay = documentRef.createElement('section');
    overlay.className = 'rim-finance-overlay';
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.setAttribute('aria-labelledby','rimFinancePanelTitle');
    overlay.innerHTML = '<div class="rim-finance-panel"><header class="rim-finance-panel-head"><div><div class="rim-finance-entry-kicker">RIM · INTERNAL LEDGER</div><h2 id="rimFinancePanelTitle">Финансовая система</h2><p>Внутренние виртуальные единицы · без реальных платежей</p></div><div class="rim-finance-head-actions"><button type="button" class="rim-finance-refresh" data-finance-refresh aria-label="Обновить финансовые данные">Обновить</button><button type="button" class="rim-finance-close" data-finance-close aria-label="Закрыть">×</button></div></header><nav class="rim-finance-workspace-nav" aria-label="Разделы финансовой системы"><button type="button" data-finance-pane-button="wallet" aria-current="page">Финансы</button><button type="button" data-finance-pane-button="currencies">Валюты</button><button type="button" data-finance-pane-button="banks">Банки</button><button type="button" data-finance-pane-button="exchange">Биржи</button></nav><div class="rim-finance-panel-content"><section data-finance-pane="currencies" hidden><div><div class="rim-finance-section-title">Валюты RIM</div><div data-finance-currency-catalog><div class="rim-finance-empty">Загружаем каталог валют…</div></div><p class="rim-finance-disclaimer">Валюты RIM — внутренние единицы закрытого реестра, а не реальные банковские деньги. Для LUN и RUB-RIM не установлены фиксированный курс 1:1 или гарантированный внешний вывод.</p><div class="rim-finance-section-title">Мои частные валюты</div><div class="rim-finance-forms"><form data-finance-user-currency-create class="rim-finance-form"><h3>Создать свою валюту</h3><label>Код<input name="currencyCode" required maxlength="12" placeholder="MYCOIN"></label><label>Название<input name="name" required maxlength="80" placeholder="Моя расчётная единица"></label><label>Символ<input name="symbol" required maxlength="12" placeholder="MC"></label><label>Дробных знаков<select name="fractionDigits"><option value="0">0 — целые</option><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option></select></label><label>Максимальная эмиссия (необязательно)<input name="cap" inputmode="decimal" placeholder="1000000"></label><button type="submit" data-finance-user-currency-create-submit disabled>Создать валюту</button><small>Можно создать до 10 внутренних валют. Код уникален; эмиссия ограничивается заданным лимитом.</small></form><form data-finance-user-currency-issue class="rim-finance-form"><h3>Выпустить свою валюту</h3><label>Получатель UUID<input name="user" required placeholder="UUID пользователя"></label><label>Ваша валюта<select name="currency" data-finance-my-currency-select required></select></label><label>Количество<input name="amount" required inputmode="decimal" placeholder="100,00"></label><button type="submit" data-finance-user-currency-issue-submit disabled>Выпустить и зачислить</button><small>Выпуск доступен только владельцу валюты; лимит эмиссии и проводки проверяются сервером.</small></form></div><div data-finance-my-currencies><div class="rim-finance-empty">Загружаем ваши валюты…</div></div></div></section><section data-finance-pane="wallet"><div><div class="rim-finance-section-title">Мои счета</div><div data-finance-accounts><div class="rim-finance-empty">Загружаем счета…</div></div><div class="rim-finance-section-title">Мои резервы</div><div data-finance-holds><div class="rim-finance-empty">Загружаем резервы…</div></div></div><div><div class="rim-finance-section-title">Последние операции</div><div data-finance-transactions><div class="rim-finance-empty">Загружаем историю…</div></div></div><div class="rim-finance-forms"><form data-finance-open-wallet class="rim-finance-form"><h3>Открыть счёт</h3><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="wallet" required></select></label><button type="submit">Открыть внутренний счёт</button></form><form data-finance-transfer class="rim-finance-form"><h3>Перевод пользователю</h3><label>Получатель<input name="recipient" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@username или UUID"></label><small>Username используется только для поиска. Перевод закрепляется за UUID найденного аккаунта.</small><div class="rim-finance-form-row"><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="transfer" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="10,00"></label></div><button type="submit">Выполнить перевод</button></form><form data-finance-hold class="rim-finance-form"><h3>Резервирование</h3><div class="rim-finance-form-row"><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="transfer" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="5,00"></label></div><button type="submit">Создать резерв на 24 часа</button></form></div></section><section data-finance-pane="currencies" hidden><details class="rim-finance-admin"><summary>Управление валютой · только администратор</summary><form data-exchange-create-market class="rim-finance-form"><h3>Открыть торговый рынок</h3><div class="rim-finance-form-row"><label>Базовая валюта<input name="base" required maxlength="12" placeholder="RIM"></label><label>Валюта котировки<input name="quote" required maxlength="12" placeholder="LUNA"></label></div><button type="submit">Создать рынок</button><small>Только администратор. Обе валюты должны быть активны.</small></form><form data-finance-currency class="rim-finance-form"><label>Код<input name="currency" required maxlength="12" placeholder="RIM"></label><label>Название<input name="name" required maxlength="80" placeholder="Римская единица"></label><label>Символ<input name="symbol" required maxlength="12" placeholder="ℛ"></label><label>Дробных знаков валюты<select name="fractionDigits" data-finance-fraction-digits><option value="0">0 — целые единицы</option><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option></select></label><label>Лимит выпуска, в основных единицах (необязательно)<input name="cap" inputmode="decimal" placeholder="1000000"></label><small>Точность фиксируется при создании валюты; лимит переводится в минимальные единицы с выбранной точностью.</small><button type="submit">Создать внутреннюю валюту</button></form><form data-finance-issue class="rim-finance-form"><h3>Начисление внутренней валюты</h3><label>ID пользователя<input name="user" required autocomplete="off" placeholder="UUID получателя"></label><div class="rim-finance-form-row"><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="wallet" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="100,00"></label></div><button type="submit">Начислить средства</button><p class="rim-finance-disclaimer">Только для администратора. Право выпуска повторно проверяется сервером.</p></form></details></section><section class="rim-finance-banking" data-finance-pane="banks" hidden><div class="rim-finance-section-title">Банковская система RIM</div><div class="rim-finance-forms"><form data-finance-bank-create class="rim-finance-form"><h3>Зарегистрировать банк</h3><label>Название банка<input name="name" required minlength="3" maxlength="80" placeholder="Римский коммерческий банк"></label><label>Краткое название<input name="shortName" required minlength="2" maxlength="24" placeholder="РКБ"></label><label>Описание<input name="description" maxlength="1000" placeholder="Профиль и специализация банка"></label><button type="submit">Подать заявку на регистрацию</button><small>Новый банк получает статус «На проверке» и не может публиковать активные продукты до одобрения.</small></form><div><h3>Банки RIM</h3><div data-finance-bank-list><div class="rim-finance-empty">Загружаем банковский каталог…</div></div></div></div><div class="rim-finance-form"><div class="rim-exchange-heading"><div><h3>Продукты выбранного банка</h3><p>Публичные условия вкладов и кредитов. Договоры открываются через финансовый реестр.</p></div><select data-finance-bank-select aria-label="Выбрать банк"></select></div><h4>Вклады</h4><div data-bank-deposit-products><div class="rim-finance-empty">Выберите банк.</div></div><h4>Кредиты</h4><div data-bank-loan-products><div class="rim-finance-empty">Выберите банк.</div></div></div><div data-bank-product-management hidden class="rim-finance-forms"><form data-bank-deposit-create class="rim-finance-form"><h4>Создать депозитный продукт</h4><label>Название<input name="name" required minlength="3" maxlength="80"></label><label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label><div class="rim-finance-form-row"><label>Минимальная сумма<input name="minimum" required inputmode="decimal" placeholder="100,00"></label><label>Максимальная сумма<input name="maximum" required inputmode="decimal" placeholder="100000,00"></label></div><div class="rim-finance-form-row"><label>Годовая ставка, %<input name="rate" required inputmode="decimal" placeholder="8,50"></label><label>Срок, дней<input name="termDays" type="number" min="1" max="3650" required value="180"></label></div><div class="rim-finance-form-row"><label>База дней<select name="dayCountBasis"><option value="365">365</option><option value="360">360</option><option value="366">366</option></select></label><label>Начисление<select name="compounding"><option value="simple">Простое</option><option value="daily">Ежедневная капитализация</option></select></label></div><label><input name="earlyWithdrawalAllowed" type="checkbox"> Разрешить досрочное снятие</label><label>Штраф при досрочном снятии, % от процентов<input name="earlyWithdrawalPenalty" inputmode="decimal" value="0"></label><button type="submit">Создать депозитный продукт</button><small>Новый продукт создаётся как черновик. Публикация возможна после активации банка.</small></form><form data-bank-loan-create class="rim-finance-form"><h4>Создать кредитный продукт</h4><label>Название<input name="name" required minlength="3" maxlength="80"></label><label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label><div class="rim-finance-form-row"><label>Минимальная сумма<input name="minimum" required inputmode="decimal" placeholder="1000,00"></label><label>Максимальная сумма<input name="maximum" required inputmode="decimal" placeholder="100000,00"></label></div><div class="rim-finance-form-row"><label>Годовая ставка, %<input name="rate" required inputmode="decimal" placeholder="12,00"></label><label>Срок, месяцев<input name="termMonths" type="number" min="1" max="360" required value="24"></label></div><div class="rim-finance-form-row"><label>Погашение<select name="repaymentMethod"><option value="annuity">Аннуитет</option><option value="equal_principal">Равный основной долг</option></select></label><label>Комиссия выдачи, %<input name="originationFee" inputmode="decimal" value="0"></label></div><div class="rim-finance-form-row"><label>Плата за просрочку, %<input name="lateFee" inputmode="decimal" value="0"></label><label>Максимальная плата, сумма<input name="maximumLateFee" inputmode="decimal" value="0"></label></div><label><input name="earlyRepaymentAllowed" type="checkbox" checked> Разрешить досрочное погашение</label><button type="submit">Создать кредитный продукт</button><small>Создание продукта не означает выдачу кредита. Заявки и договоры пока не реализованы.</small></form></div><div class="rim-finance-forms"><form data-bank-open-deposit class="rim-finance-form"><h3>Открыть вклад</h3><label>Продукт<select name="product" data-bank-open-deposit-product required></select></label><label>Сумма<input name="amount" required inputmode="decimal" placeholder="100,00"></label><button type="submit" data-bank-open-deposit-submit>Открыть вклад</button><small>Сумма списывается с вашего внутреннего счёта. Условия и начисления фиксируются сервером.</small></form><form data-bank-apply-loan class="rim-finance-form"><h3>Заявка на кредит</h3><label>Продукт<select name="product" data-bank-apply-loan-product required></select></label><label>Сумма<input name="amount" required inputmode="decimal" placeholder="1000,00"></label><label>Первый платёж<input name="firstDueAt" type="date" required></label><button type="submit" data-bank-apply-loan-submit>Подать заявку</button><small>Заявка поступает выбранному банку. Зачисление возможно только после решения уполномоченного сотрудника.</small></form></div><div class="rim-finance-forms"><form data-deposit-preview class="rim-finance-form"><h3>Калькулятор вклада</h3><label>Продукт<select name="product" data-deposit-preview-product></select></label><div class="rim-finance-form-row"><label>Сумма<input name="amount" required inputmode="decimal" placeholder="1000,00"></label><label>Дней<input name="days" type="number" min="0" max="3650" placeholder="Срок продукта"></label></div><button type="submit" data-deposit-preview-submit>Рассчитать доходность</button><div data-deposit-preview-result class="rim-finance-empty">Выберите вклад и сумму для расчёта.</div></form><form data-loan-preview class="rim-finance-form"><h3>Калькулятор кредита</h3><label>Продукт<select name="product" data-loan-preview-product></select></label><label>Сумма кредита<input name="amount" required inputmode="decimal" placeholder="10000,00"></label><label>Первый платёж<input name="firstDue" type="date" required></label><button type="submit" data-loan-preview-submit>Построить график</button><div data-loan-preview-result class="rim-finance-empty">Выберите кредитный продукт и сумму.</div></form></div><div class="rim-finance-section-title">Мои договоры и заявки</div><div class="rim-finance-forms"><section><h4>Мои вклады</h4><div data-my-deposits><div class="rim-finance-empty">Загружаем договоры вкладов…</div></div></section><section><h4>Мои заявки на кредит</h4><div data-my-loan-applications><div class="rim-finance-empty">Загружаем заявки…</div></div></section><section><h4>Мои кредиты</h4><div data-my-loans><div class="rim-finance-empty">Загружаем кредитные договоры…</div></div></section><section><h4>Заявки в выбранный банк</h4><div data-bank-loan-applications><div class="rim-finance-empty">Выберите банк, которым вы управляете.</div></div></section></div><div class="rim-finance-section-title">Управление банком</div><div class="rim-finance-forms"><form data-bank-member-add class="rim-finance-form"><h4>Добавить сотрудника</h4><label>UUID пользователя<input name="userId" required placeholder="UUID аккаунта RIM"></label><label>Полномочия<select name="role"><option value="chair">Председатель</option><option value="director">Директор</option><option value="credit_manager">Кредитный менеджер</option><option value="cashier">Кассир</option><option value="analyst">Аналитик</option><option value="auditor">Аудитор</option></select></label><button type="submit">Назначить сотрудника</button><small>Назначение доступно только владельцу банка. Права дополнительно проверяются сервером.</small></form><section><h4>Состав банка</h4><div data-bank-members><div class="rim-finance-empty">Выберите банк под вашим управлением.</div></div></section><section><h4>Журнал аудита</h4><div data-bank-audit><div class="rim-finance-empty">Выберите банк под вашим управлением.</div></div></section></div></section><div class="rim-finance-exchange" data-finance-exchange data-finance-pane="exchange" hidden><div class="rim-exchange-heading"><div><span>RIM EXCHANGE</span><h3>Биржа внутренних валют</h3><p>Лимитные заявки · стакан · расчёты через финансовый реестр</p></div><select data-exchange-market aria-label="Торговый рынок"></select></div><div class="rim-exchange-order-entry"><form data-exchange-order class="rim-finance-form"><h4>Новая лимитная заявка</h4><label>Направление<select name="side"><option value="buy">Купить</option><option value="sell">Продать</option></select></label><label>Цена за 1 базовую единицу<input name="price" data-exchange-price required inputmode="decimal" placeholder="Цена в валюте котировки"></label><label>Количество<input name="quantity" data-exchange-quantity required inputmode="decimal" placeholder="Количество базовой валюты"></label><button type="submit" data-exchange-submit>Разместить заявку</button><small>Средства блокируются до исполнения, отмены или истечения заявки.</small></form><div class="rim-exchange-book-wrap"><h4>Стакан заявок</h4><div data-exchange-book><div class="rim-finance-empty">Загрузка рынка…</div></div></div></div><div class="rim-exchange-lower"><section><h4>Последние сделки</h4><div data-exchange-trades><div class="rim-finance-empty">Загрузка…</div></div></section><section><h4>Мои активные заявки</h4><div data-exchange-orders><div class="rim-finance-empty">Загрузка…</div></div></section></div></div><div class="rim-finance-status" data-finance-status role="status" aria-live="polite">Подключаем финансовый RPC…</div><p class="rim-finance-disclaimer">Операции выполняются серверными Supabase RPC с проверкой прав, баланса и идемпотентности. Модуль не принимает и не выводит реальные деньги.</p></div></div>';
    const selectFinancePane = pane => {
      const allowed = new Set(['wallet','currencies','banks','exchange']);
      const selected = allowed.has(pane) ? pane : 'wallet';
      overlay.querySelectorAll('[data-finance-pane]').forEach(node => { node.hidden = node.getAttribute('data-finance-pane') !== selected; });
      overlay.querySelectorAll('[data-finance-pane-button]').forEach(button => {
        if (button.getAttribute('data-finance-pane-button') === selected) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      });
    };
    overlay.querySelectorAll('[data-finance-pane-button]').forEach(button => {
      button.addEventListener('click', () => selectFinancePane(button.getAttribute('data-finance-pane-button')));
    });
    overlay.addEventListener('click', event => { if (event.target === overlay || event.target.closest('[data-finance-close]')) close(); });
    overlay.querySelector('[data-exchange-market]').addEventListener('change', event => { activeMarketId = event.currentTarget.value; void refreshExchange(); });
    overlay.querySelector('[data-exchange-order]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Биржевой RPC недоступен. Заявка не отправлена.',true); return; }
      const market = marketsCache.find(item => item.market_id === activeMarketId);
      if (!market) { setStatus('Сначала дождитесь загрузки торгового рынка.',true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const price = parseFinancialAmount(data.price,market.quote_fraction_digits);
        const quantity = parseFinancialAmount(data.quantity,market.base_fraction_digits);
        void run(() => service.placeLimitOrder({
          marketId:activeMarketId,side:data.side,limitPriceMinorUnits:price,
          quantityMinorUnits:quantity,idempotencyKey:makeKey('exchange')
        }), 'Биржевая заявка принята. Расчёты выполняются сервером.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.addEventListener('click', event => {
      const holdRelease = event.target.closest('[data-finance-hold-release]');
      if (holdRelease) {
        const holdId = holdRelease.getAttribute('data-finance-hold-release');
        void run(() => service.releaseHold(holdId),'Резерв освобождён. Доступный остаток пересчитан.');
        return;
      }
      const depositClose = event.target.closest('[data-deposit-close]');
      if (depositClose) {
        const contractId = depositClose.getAttribute('data-deposit-close');
        void run(() => bankingService.closeDeposit({ contractId,idempotencyKey:makeKey('deposit-close') }),
          'Вклад закрыт. Выплата зачислена на внутренний счёт.');
        return;
      }
      const loanReview = event.target.closest('[data-loan-application-review]');
      if (loanReview) {
        const applicationId = loanReview.getAttribute('data-application-id');
        const decision = loanReview.getAttribute('data-decision');
        const prompt = decision === 'approve'
          ? 'Одобрить заявку и провести выдачу виртуального кредита?'
          : 'Отклонить заявку на кредит?';
        if (typeof windowRef.confirm === 'function' && !windowRef.confirm(prompt)) return;
        void run(() => bankingService.reviewLoanApplication({
          applicationId,decision,note:'',idempotencyKey:makeKey('loan-review')
        }),decision === 'approve' ? 'Кредит одобрен, средства зачислены.' : 'Заявка отклонена.');
        return;
      }
      const bankStatusAction = event.target.closest('[data-bank-status-update]');
      if (bankStatusAction) {
        const bankId = bankStatusAction.getAttribute('data-bank-id');
        const status = bankStatusAction.getAttribute('data-next-status');
        void run(() => bankingService.setBankStatus({ bankId, status }),
          status === 'active' ? 'Статус банка изменён: деятельность разрешена.' : 'Банк приостановлен.');
        return;
      }
      const productAction = event.target.closest('[data-bank-product-status]');
      if (productAction) {
        const productId = productAction.getAttribute('data-product-id');
        const productType = productAction.getAttribute('data-product-type');
        const status = productAction.getAttribute('data-next-status');
        void run(() => bankingService.setProductStatus({ productId, productType, status }),
          status === 'active' ? 'Банковский продукт опубликован.' : 'Банковский продукт приостановлен.');
        return;
      }
      const cancel = event.target.closest('[data-exchange-cancel]');
      if (!cancel) return;
      const orderId = cancel.getAttribute('data-exchange-cancel');
      void run(() => service.cancelOrder(orderId),'Заявка снята, остаток резерва освобождён.');
    });
    overlay.querySelector('[data-bank-open-deposit]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService) { setStatus('Банковский RPC недоступен. Вклад не открыт.',true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const product = depositProductsCache.find(item => item.product_id === data.product && item.product_status === 'active');
        if (!product) throw new Error('Выберите активный депозитный продукт.');
        const amountMinorUnits = BigInt(parseFinancialAmount(data.amount,Number(product.fraction_digits)));
        void run(() => bankingService.openDeposit({
          productId:product.product_id,amountMinorUnits,idempotencyKey:makeKey('deposit-open')
        }),'Вклад открыт. Сумма переведена на депозитный счёт.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.querySelector('[data-bank-apply-loan]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService) { setStatus('Банковский RPC недоступен. Заявка не отправлена.',true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const product = loanProductsCache.find(item => item.product_id === data.product && item.product_status === 'active');
        if (!product) throw new Error('Выберите активный кредитный продукт.');
        const amountMinorUnits = BigInt(parseFinancialAmount(data.amount,Number(product.fraction_digits)));
        void run(() => bankingService.applyForLoan({
          productId:product.product_id,amountMinorUnits,firstDueAt:data.firstDueAt,
          idempotencyKey:makeKey('loan-application')
        }),'Заявка на кредит отправлена в выбранный банк.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.querySelector('[data-my-loans]').addEventListener('click', event => {
      const button = event.target.closest('[data-loan-payoff]');
      if (!button) return;
      const contractId = button.getAttribute('data-loan-payoff');
      const contract = myLoansCache.find(item => item.contract_id === contractId);
      const quote = loanPayoffQuotesCache.get(contractId);
      if (!contract || !quote || !bankingService) {
        setStatus('Котировка досрочного погашения недоступна. Обновите банковские данные.',true);
        return;
      }
      const amount = money(quote.payoff_total_minor_units,contract.fraction_digits,contract.currency_code);
      const waived = money(quote.future_interest_waived_minor_units,contract.fraction_digits,contract.currency_code);
      const confirmation = 'Погасить кредит полностью за ' + amount + '?\nБудущие проценты по графику будут списаны: ' + waived + '.';
      if (typeof windowRef.confirm === 'function' && !windowRef.confirm(confirmation)) return;
      void run(() => bankingService.payoffLoan({
        contractId,idempotencyKey:makeKey('loan-payoff')
      }),'Кредит погашен досрочно. Будущие проценты по графику списаны.');
    });
    overlay.querySelector('[data-my-loans]').addEventListener('submit', event => {
      const form = event.target.closest('[data-loan-repay]');
      if (!form) return;
      event.preventDefault();
      if (!bankingService) { setStatus('Банковский RPC недоступен. Платёж не проведён.',true); return; }
      const data = Object.fromEntries(new FormData(form));
      try {
        const contract = myLoansCache.find(item => item.contract_id === data.contractId);
        if (!contract) throw new Error('Кредитный договор не найден.');
        const amountMinorUnits = BigInt(parseFinancialAmount(data.amount,Number(contract.fraction_digits)));
        void run(() => bankingService.repayLoan({
          contractId:contract.contract_id,amountMinorUnits,idempotencyKey:makeKey('loan-repayment')
        }),'Платёж по кредиту проведён.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.querySelector('[data-deposit-preview]').addEventListener('submit', event => {
      event.preventDefault();
      try { showDepositPreview(Object.fromEntries(new FormData(event.currentTarget))); }
      catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-loan-preview]').addEventListener('submit', event => {
      event.preventDefault();
      try { showLoanPreview(Object.fromEntries(new FormData(event.currentTarget))); }
      catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-finance-bank-create]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService) { setStatus('Банковский RPC недоступен. Заявка не отправлена.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void run(() => bankingService.createBank({ name:data.name, shortName:data.shortName, description:data.description }),
        'Заявка на создание банка принята. Банк появится в списке после проверки.');
    });
    overlay.querySelector('[data-bank-deposit-create]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService || !activeBankId) { setStatus('Сначала выберите банк, которым вы управляете.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const fractionDigits = Number(currenciesCache.find(item => item.currency_code === data.currencyCode)?.fraction_digits ?? 2);
        const minimumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.minimum, fractionDigits));
        const maximumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.maximum, fractionDigits));
        const annualRateBasisPoints = parseFinancialRateBasisPoints(data.rate);
        const earlyWithdrawalPenaltyBasisPoints = parseFinancialRateBasisPoints(data.earlyWithdrawalPenalty || '0');
        void run(() => bankingService.createDepositProduct({
          bankId: activeBankId, name: data.name, currencyCode: data.currencyCode,
          minimumPrincipalMinorUnits, maximumPrincipalMinorUnits, annualRateBasisPoints,
          termDays: Number(data.termDays), dayCountBasis: Number(data.dayCountBasis),
          compounding: data.compounding, earlyWithdrawalAllowed: data.earlyWithdrawalAllowed === 'on',
          earlyWithdrawalPenaltyBasisPoints
        }), 'Депозитный продукт создан как черновик.');
      } catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-bank-loan-create]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService || !activeBankId) { setStatus('Сначала выберите банк, которым вы управляете.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const fractionDigits = Number(currenciesCache.find(item => item.currency_code === data.currencyCode)?.fraction_digits ?? 2);
        const minimumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.minimum, fractionDigits));
        const maximumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.maximum, fractionDigits));
        const annualRateBasisPoints = parseFinancialRateBasisPoints(data.rate);
        const originationFeeBasisPoints = parseFinancialRateBasisPoints(data.originationFee || '0');
        const lateFeeBasisPoints = parseFinancialRateBasisPoints(data.lateFee || '0');
        const maximumLateFeeMinorUnits = BigInt(parseFinancialAmount(data.maximumLateFee || '0', fractionDigits));
        void run(() => bankingService.createLoanProduct({
          bankId: activeBankId, name: data.name, currencyCode: data.currencyCode,
          minimumPrincipalMinorUnits, maximumPrincipalMinorUnits, annualRateBasisPoints,
          termMonths: Number(data.termMonths), repaymentMethod: data.repaymentMethod,
          originationFeeBasisPoints, earlyRepaymentAllowed: data.earlyRepaymentAllowed === 'on',
          lateFeeBasisPoints, maximumLateFeeMinorUnits
        }), 'Кредитный продукт создан как черновик.');
      } catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-bank-member-add]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService || !activeBankId) { setStatus('Выберите банк, которым вы владеете.',true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void run(() => bankingService.addMember({
        bankId:activeBankId,userId:data.userId,role:data.role
      }),'Сотрудник назначен. Изменение записано в аудит банка.');
    });
    overlay.querySelector('[data-finance-bank-select]').addEventListener('change', event => {
      activeBankId = event.currentTarget.value || null;
      void refreshBankProducts();
    });
    overlay.querySelector('[data-finance-refresh]').addEventListener('click', () => {
      setStatus('Обновляем счета и историю операций…');
      void refresh({ announce: true });
      void refreshExchange();
      void refreshBanking();
    });
    overlay.querySelector('[data-finance-open-wallet]').addEventListener('submit', event => {
      event.preventDefault();
      const code = new FormData(event.currentTarget).get('currency');
      void run(() => service.openWallet(code), 'Счёт открыт.');
    });
    overlay.querySelector('[data-finance-transfer]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Supabase RPC-клиент недоступен. Перевод не отправлен.', true); return; }
      if (!recipientResolver) { setStatus('Поиск получателя временно недоступен.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void (async () => {
        try {
          const recipient = await recipientResolver.resolve(data.recipient);
          const currencyCode = String(data.currency ?? '').trim().toUpperCase();
          const account = accountsCache.find(item => String(item.currency_code ?? '').toUpperCase() === currencyCode);
          if (!account) throw new Error('Сначала откройте счёт в указанной валюте.');
          const amountMinorUnits = parseFinancialAmount(data.amount, account.fraction_digits ?? 2);
          const recipientLabel = recipient.username
            ? (recipient.displayName + ' · @' + recipient.username)
            : recipient.displayName;
          const confirmation = 'Перевести ' + money(amountMinorUnits, account.fraction_digits ?? 2, account.currency_symbol || currencyCode) +
            ' получателю ' + recipientLabel + '?\nUUID: ' + recipient.userId;
          if (typeof windowRef.confirm === 'function' && !windowRef.confirm(confirmation)) {
            setStatus('Перевод отменён.');
            return;
          }
          await run(() => service.transfer({
            recipientUserId: recipient.userId, currencyCode, amountMinorUnits,
            idempotencyKey: makeKey('transfer')
          }), 'Перевод проведён.');
        } catch (error) {
          setStatus(error?.message || String(error), true);
        }
      })();
    });
    overlay.querySelector('[data-finance-hold]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Supabase RPC-клиент недоступен. Резерв не создан.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const currencyCode = String(data.currency ?? '').trim().toUpperCase();
        const account = accountsCache.find(item => String(item.currency_code ?? '').toUpperCase() === currencyCode);
        if (!account) throw new Error('Сначала откройте счёт в указанной валюте.');
        const amountMinorUnits = parseFinancialAmount(data.amount, account.fraction_digits ?? 2);
        void run(() => service.createHold({ currencyCode,amountMinorUnits,idempotencyKey:makeKey('hold'),expiresAt:new Date(Date.now()+86400000).toISOString() }), 'Средства зарезервированы на 24 часа.');
      } catch (error) {
        setStatus(error?.message || String(error), true);
      }
    });
    overlay.querySelector('[data-exchange-create-market]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Биржевой RPC недоступен. Рынок не создан.',true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void run(() => service.createMarket({baseCurrencyCode:data.base,quoteCurrencyCode:data.quote}),
        'Торговый рынок создан. Теперь можно размещать лимитные заявки.');
    });
    overlay.querySelector('[data-finance-user-currency-create]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service || myCurrencyFeatureAvailable === false) {
        setStatus('Серверная поддержка частных валют не установлена. Создание отключено.',true);
        return;
      }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const fractionDigits = Number(data.fractionDigits);
        if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
          throw new RangeError('Точность валюты должна быть от 0 до 6 знаков.');
        }
        const maxSupplyMinorUnits = String(data.cap ?? '').trim()
          ? parseFinancialAmount(data.cap,fractionDigits)
          : null;
        void run(() => service.createMyCurrency({
          currencyCode:data.currencyCode,name:data.name,symbol:data.symbol,
          fractionDigits,maxSupplyMinorUnits
        }),'Ваша внутренняя валюта создана. Теперь можно выпускать единицы другим пользователям.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.querySelector('[data-finance-user-currency-issue]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service || myCurrencyFeatureAvailable === false) {
        setStatus('Серверная поддержка частных валют не установлена. Выпуск отключён.',true);
        return;
      }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const currency = myIssuedCurrenciesCache.find(item => item.currency_code === data.currency);
        if (!currency) throw new Error('Выберите валюту, которую выпустили вы.');
        const amountMinorUnits = parseFinancialAmount(data.amount,Number(currency.fraction_digits));
        void run(() => service.issueMyCurrency({
          userId:data.user,currencyCode:currency.currency_code,
          amountMinorUnits,idempotencyKey:makeKey('private-issue')
        }),'Частная валюта выпущена и зачислена получателю.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.querySelector('[data-finance-currency]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Supabase RPC-клиент недоступен. Валюта не создана.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const fractionDigits = Number(data.fractionDigits);
        if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
          throw new RangeError('Точность валюты должна быть от 0 до 6 знаков.');
        }
        const maxSupplyMinorUnits = String(data.cap ?? '').trim()
          ? parseFinancialAmount(data.cap, fractionDigits)
          : null;
        void run(() => service.createCurrency({
          currencyCode:data.currency,name:data.name,symbol:data.symbol,
          fractionDigits,maxSupplyMinorUnits
        }), 'Внутренняя валюта создана.');
      } catch (error) {
        setStatus(error?.message || String(error), true);
      }
    });
    overlay.querySelector('[data-finance-issue]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Supabase RPC-клиент недоступен. Начисление не выполнено.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const currencyCode = String(data.currency ?? '').trim().toUpperCase();
        const currency = currenciesCache.find(item => String(item.currency_code ?? '').toUpperCase() === currencyCode);
        if (!currency) throw new Error('Выберите активную валюту из загруженного каталога.');
        const fractionDigits = Number(currency.fraction_digits ?? 2);
        const amountMinorUnits = parseFinancialAmount(data.amount, fractionDigits);
        void run(() => service.issueToUser({
          userId:data.user,currencyCode,amountMinorUnits,idempotencyKey:makeKey('issue')
        }), 'Средства начислены.');
      } catch (error) {
        setStatus(error?.message || String(error), true);
      }
    });
    documentRef.body.append(overlay);
    documentRef.body.classList.add('rim-finance-open');
    overlay.querySelector('[data-finance-pane-button="' + (activePane || 'wallet') + '"]')?.click();
    void refresh();
    void refreshExchange();
    void refreshBanking();
  }
  const escapeHandler = event => { if(event.key==='Escape' && overlay) close(); };
  documentRef.addEventListener('keydown',escapeHandler);
  let activePane = 'wallet';
  windowRef.rimOpenFinance = open;
  windowRef.rimOpenFinanceSection = pane => open(pane);
  windowRef.rimOpenExchanges = () => windowRef.rimOpenFinanceSection('exchange');
  windowRef.rimOpenBanks = () => windowRef.rimOpenFinanceSection('banks');
  windowRef.rimOpenCurrencies = () => windowRef.rimOpenFinanceSection('currencies');
  windowRef.rimCloseFinance = close;
  return { open,close,refresh,dispose() {
    close(); documentRef.removeEventListener('keydown',escapeHandler);
    delete windowRef.rimOpenFinance; delete windowRef.rimOpenFinanceSection;
    delete windowRef.rimOpenExchanges; delete windowRef.rimOpenBanks; delete windowRef.rimOpenCurrencies;
    delete windowRef.rimCloseFinance;
  } };
}
