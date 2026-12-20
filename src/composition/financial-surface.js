import { FinancialCoreService } from '../application/financial-core-service.js';
import { ChannelSecuritiesService } from '../application/channel-securities-service.js';
import { ChannelSecuritiesRepository } from '../infrastructure/supabase/channel-securities-repository.js';
import { MarketplaceService } from '../application/marketplace-service.js';
import { MarketplaceRepository } from '../infrastructure/supabase/marketplace-repository.js';
import { UsernameMarketService } from '../application/username-market-service.js';
import { UsernameMarketRepository } from '../infrastructure/supabase/username-market-repository.js';
import { NotificationPreferencesService } from '../application/notification-preferences-service.js';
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
  const securitiesService = client?.rpc
    ? new ChannelSecuritiesService({ repository: new ChannelSecuritiesRepository(client), getUser })
    : null;
  const marketplaceService = client?.rpc
    ? new MarketplaceService({ repository: new MarketplaceRepository(client), getUser })
    : null;
  const usernameMarketService = client?.rpc
    ? new UsernameMarketService({ repository: new UsernameMarketRepository(client), getUser })
    : null;
  const recipientResolver = client?.from
    ? new FinancialRecipientResolver({ profileRepository: new ProfileRepository(client) })
    : null;
  let overlay = null, busy = false, marketsCache = [], activeMarketId = null;
  let securityMarketsCache = [], securityChannelsCache = [], activeSecurityMarketId = null, securityQuoteUnsubscribe = null, securitySubscribedMarketId = null;
  let bankDirectoryCache = [], myBanksCache = [], adminBanksCache = [], activeBankId = null;
  let depositProductsCache = [], loanProductsCache = [], bankLoansCache = [], bankLoanInstallmentsCache = new Map();
  let marketplaceProductsCache = [], marketplaceQuery = '', marketplaceCategory = null;
  let usernameMarketQuery='',usernameMarketCurrency=null;

  const displayCurrencyCode = code => String(code ?? '').toUpperCase() === 'RUB-RIM' ? 'RUB' : String(code ?? '');
  const displayCurrencyName = currency => String(currency?.currency_code ?? '').toUpperCase() === 'RUB-RIM' ? 'Российский рубль' : String(currency?.name ?? currency?.currency_code ?? '');
  const displaySymbol = symbol => String(symbol ?? '') === '₽R' ? '₽' : String(symbol ?? '');
  const money = (minor, digits = 2, symbol = '') => formatFinancialAmount(minor, digits, displaySymbol(symbol));
  let accountsCache = [], currenciesCache = [], ownedCurrenciesCache = [];
  let ownerCurrencyRpcReady = false, financeAdmin = false;
  const currencyFractionDigits = currencyCode => {
    const currency = currenciesCache.find(item => String(item.currency_code ?? '').toUpperCase() === String(currencyCode ?? '').toUpperCase());
    const digits = Number(currency?.fraction_digits ?? 2);
    if (!Number.isInteger(digits) || digits < 0 || digits > 6) throw new RangeError('Некорректная точность выбранной валюты.');
    return digits;
  };
  const setStatus = (message, isError = false) => {
    const status = overlay?.querySelector('[data-finance-status]');
    if (status) { status.textContent = message; status.dataset.error = isError ? 'true' : 'false'; }
  };
  const notificationService = client?.functions?.invoke
    ? new NotificationPreferencesService({ client, getUser, documentRef, windowRef, notify: message => setStatus(message) })
    : null;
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
        return '<article class="rim-finance-account"><div><strong>' + escapeHTML(displayCurrencyName(currency)) +
          '</strong><small>' + escapeHTML(displayCurrencyCode(currency.currency_code) + ' · ' + displaySymbol(currency.symbol)) +
          '</small></div><div class="rim-finance-balance">' + escapeHTML(supply) +
          '</div><div class="rim-finance-account-meta">В обращении: ' + escapeHTML(supply) +
          ' · Максимум: ' + escapeHTML(cap) + ' · ' + escapeHTML(permissions) + '</div></article>';
      }).join('') : '<div class="rim-finance-empty">Нет активных внутренних валют.</div>';
    }
    overlay?.querySelectorAll('[data-finance-currency-select]').forEach(select => {
      const previous = select.value;
      const use = select.getAttribute('data-currency-use');
      const available = currenciesCache.filter(currency => use === 'cash' ? ['RUB','RUB-RIM'].includes(String(currency.currency_code).toUpperCase()) : use === 'quote' ? !!currency.allow_trading : use !== 'transfer' || currency.allow_transfers);
      select.innerHTML = available.map(currency => '<option value="' + escapeHTML(currency.currency_code) + '">' +
        escapeHTML(displayCurrencyName(currency) + ' · ' + displayCurrencyCode(currency.currency_code)) + '</option>').join('');
      select.disabled = !available.length;
      if (available.some(currency => currency.currency_code === previous)) select.value = previous;
      else if (available.length) select.value = available[0].currency_code;
      else select.innerHTML = '<option value="">Нет доступных валют</option>';
    });
  };
  const renderMyIssuedCurrencies = currencies => {
    ownedCurrenciesCache = Array.isArray(currencies) ? currencies : [];
    const target = overlay?.querySelector('[data-finance-my-issued-currencies]');
    const selector = overlay?.querySelector('[data-finance-owned-currency-select]');
    if (target) {
      target.innerHTML = ownedCurrenciesCache.length ? ownedCurrenciesCache.map(currency => {
        const supply = money(currency.total_supply_minor_units,currency.fraction_digits,currency.symbol);
        const cap = currency.max_supply_minor_units == null ? 'без лимита' : money(currency.max_supply_minor_units,currency.fraction_digits,currency.symbol);
        return '<article class="rim-finance-account"><div><strong>' + escapeHTML(currency.name) + '</strong><small>' +
          escapeHTML(currency.currency_code + ' · ' + currency.symbol) + '</small></div><div class="rim-finance-account-meta">Выпущено: ' +
          escapeHTML(supply) + ' · Максимум: ' + escapeHTML(cap) + '</div></article>';
      }).join('') : '<div class="rim-finance-empty">Вы ещё не создали собственные валюты.</div>';
    }
    if (selector) {
      const previous = selector.value;
      selector.innerHTML = ownedCurrenciesCache.map(currency => '<option value="' + escapeHTML(currency.currency_code) + '">' +
        escapeHTML(currency.name + ' · ' + currency.currency_code) + '</option>').join('');
      selector.disabled = !ownedCurrenciesCache.length;
      if (ownedCurrenciesCache.some(currency => currency.currency_code === previous)) selector.value = previous;
      else if (ownedCurrenciesCache.length) selector.value = ownedCurrenciesCache[0].currency_code;
      else selector.innerHTML = '<option value="">Сначала создайте валюту</option>';
    }
  };
  const updateOwnerCurrencyControls = () => {
    const status = overlay?.querySelector('[data-finance-owner-currency-status]');
    if (status) {
      status.hidden = ownerCurrencyRpcReady;
      status.textContent = ownerCurrencyRpcReady
        ? ''
        : 'Собственные валюты и эмиссия подготовлены в коде. Серверное включение ожидает применения проверенной миграции Supabase; до этого действия отключены.';
    }
    for (const selector of ['[data-finance-my-currency]','[data-finance-issue-my-currency]']) {
      const button = overlay?.querySelector(selector + ' button[type="submit"]');
      if (button) button.disabled = !ownerCurrencyRpcReady;
    }
    const marketButton = overlay?.querySelector('[data-finance-owner-market] button[type="submit"]');
    if (marketButton) marketButton.disabled = !(financeAdmin || ownerCurrencyRpcReady);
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
      escapeHTML(displayCurrencyName({currency_code:account.currency_code,name:account.currency_name})) + '</strong><small>' +
      escapeHTML(displayCurrencyCode(account.currency_code)) + ' · ' + escapeHTML(account.account_status) +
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
        escapeHTML(displayCurrencyCode(item.currency_code)) + ' · ' +
        escapeHTML(statuses[item.transaction_status] || item.transaction_status || 'Статус неизвестен') +
        '</small></div><b class="rim-finance-transaction-amount">' +
        escapeHTML(amountLabel) + '</b></article>';
    }).join('');
  };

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
        '</b><small>' + escapeHTML(displayCurrencyCode(item.base_currency_code)+'/'+displayCurrencyCode(item.quote_currency_code)) + ' · ' +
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
    marketsCache = (marketResult.value || []).filter(market =>
      !['RUB','RUB-RIM'].includes(String(market.base_currency_code ?? '').toUpperCase()) &&
      !['RUB','RUB-RIM'].includes(String(market.quote_currency_code ?? '').toUpperCase())
    );
    const select = overlay.querySelector('[data-exchange-market]');
    const preferred = activeMarketId || select.value;
    select.innerHTML = marketsCache.map(item => '<option value="' + escapeHTML(item.market_id) + '">' +
      escapeHTML(displayCurrencyCode(item.base_currency_code) + '/' + displayCurrencyCode(item.quote_currency_code)) + '</option>').join('');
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
    price.placeholder = 'Цена в ' + displayCurrencyCode(market.quote_currency_code) + ' за 1 ' + displayCurrencyCode(market.base_currency_code);
    quantity.placeholder = 'Количество ' + displayCurrencyCode(market.base_currency_code);
    overlay.querySelector('[data-exchange-submit]').disabled = market.market_status !== 'active';
  }
  function renderSecurityCashflows(cashflows,obligations) {
    const target=overlay?.querySelector('[data-security-cashflows]');
    const rows=Array.isArray(cashflows)?cashflows:[];
    const statusLabels={scheduled:'Запланировано',awaiting_funding:'Ожидает пополнения эмитентом',paid:'Выплачено'};
    const typeLabels={coupon:'Купон',redemption:'Погашение номинала'};
    if(target)target.innerHTML=rows.length?rows.slice(0,30).map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.amount_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const due=item.due_at?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.due_at)):'—';
      return '<article class="rim-security-order"><strong>'+escapeHTML(item.symbol+' · '+(typeLabels[item.cashflow_type]||item.cashflow_type))+
        '</strong><b>'+escapeHTML(amount)+'</b><small>'+escapeHTML(due)+' · '+escapeHTML(statusLabels[item.status]||item.status)+
        ' · '+escapeHTML(item.quantity_units)+' шт.</small></article>';
    }).join(''):'<div class="rim-finance-empty">Начислений по облигациям пока нет. Они появятся после даты фиксации держателей.</div>';
    const panel=overlay?.querySelector('[data-security-admin-bond-obligations]');
    const adminTarget=overlay?.querySelector('[data-security-admin-bond-obligations-list]');
    if(!panel||!adminTarget)return;
    if(!Array.isArray(obligations)){panel.hidden=true;return;}
    panel.hidden=false;
    adminTarget.innerHTML=obligations.length?obligations.slice(0,40).map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.total_amount_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const due=item.due_at?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.due_at)):'—';
      return '<article class="rim-security-order"><strong>'+escapeHTML(item.symbol+' · '+(item.obligation_type==='coupon'?'Купон':'Погашение'))+
        '</strong><b>'+escapeHTML(amount)+'</b><small>'+escapeHTML(due)+' · '+escapeHTML(statusLabels[item.status]||item.status)+
        ' · попыток: '+escapeHTML(item.attempt_count)+'</small></article>';
    }).join(''):'<div class="rim-finance-empty">Открытых обязательств нет.</div>';
  }

  function renderSecurityWorkspace(market,snapshot,positions,orders) {
    const quote=overlay?.querySelector('[data-security-quote]');
    const last=overlay?.querySelector('[data-security-last-price]');
    const quoteTime=overlay?.querySelector('[data-security-quote-time]');
    if(last)last.textContent=money(snapshot.last_price_minor_units,market.currency_fraction_digits,market.currency_symbol);
    const instrumentMeta=overlay?.querySelector('[data-security-instrument-meta]');
    if(instrumentMeta){
      if(market.instrument_type==='bond'){
        const rate=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(market.coupon_rate_bps||0)/100);
        const maturity=market.maturity_at?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(market.maturity_at)):'не задано';
        instrumentMeta.textContent='Облигация · купон '+rate+'% · период '+market.coupon_period_days+' дн. · погашение '+maturity+' · купоны ACT/365 и номинал выплачиваются через внутренний Ledger; при нехватке средств эмитента выплата ожидает пополнения';
      }else instrumentMeta.textContent='Акция канала · обыкновенная доля без обещанной доходности';
    }
    if(quoteTime)quoteTime.textContent=snapshot.last_trade_at
      ? 'Последняя сделка · '+new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(new Date(snapshot.last_trade_at))
      : 'Начальная цена выпуска · сделок пока нет';
    const count=value=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(BigInt(String(value??'0')));
    const book=overlay?.querySelector('[data-security-book]');
    if(book){
      const renderLevels=(items,descending)=>Array.isArray(items)&&items.length
        ?items.map(item=>'<div class="rim-exchange-level"><span>'+escapeHTML(money(item.price_minor_units,market.currency_fraction_digits,market.currency_symbol))+
          '</span><b>'+escapeHTML(count(item.quantity_units))+'</b><small>'+escapeHTML(item.order_count)+' заяв.</small></div>').join('')
        :'<div class="rim-finance-empty">Заявок на этой стороне пока нет.</div>';
      book.innerHTML='<div class="rim-exchange-book-grid"><section><h4>Продажа</h4>'+renderLevels(snapshot.asks,false)+
        '</section><section><h4>Покупка</h4>'+renderLevels(snapshot.bids,true)+'</section></div>';
    }
    const trades=overlay?.querySelector('[data-security-trades]');
    if(trades)trades.innerHTML=Array.isArray(snapshot.recent_trades)&&snapshot.recent_trades.length
      ?snapshot.recent_trades.slice(0,12).map(item=>'<div class="rim-exchange-level"><span>'+
        escapeHTML(money(item.price_minor_units,market.currency_fraction_digits,market.currency_symbol))+'</span><b>'+
        escapeHTML(count(item.quantity_units))+'</b><small>'+escapeHTML(new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date(item.created_at)))+
        '</small></div>').join('')
      :'<div class="rim-finance-empty">Сделок пока нет.</div>';
    const positionsTarget=overlay?.querySelector('[data-security-positions]');
    if(positionsTarget)positionsTarget.innerHTML=Array.isArray(positions)&&positions.length
      ?positions.slice(0,15).map(item=>'<article class="rim-security-position"><strong>'+escapeHTML(item.symbol+' · '+item.instrument_name)+
        '</strong><b>'+escapeHTML(count(item.quantity_units))+' шт.</b><small>'+escapeHTML(item.channel_title)+
        ' · доступно '+escapeHTML(count(item.available_units))+' · в резерве '+escapeHTML(count(item.reserved_units))+'</small></article>').join('')
      :'<div class="rim-finance-empty">Портфель пока пуст. Выпущенные или купленные бумаги появятся здесь.</div>';
    const ordersTarget=overlay?.querySelector('[data-security-orders]');
    if(ordersTarget)ordersTarget.innerHTML=Array.isArray(orders)&&orders.length
      ?orders.filter(item=>['open','partial'].includes(item.order_status)).slice(0,15).map(item=>
        '<article class="rim-security-order"><strong>'+escapeHTML(item.symbol+' · '+(item.side==='buy'?'Покупка':'Продажа'))+
        '</strong><b>'+escapeHTML(count(item.remaining_quantity_units))+' шт.</b><small>Цена '+
        escapeHTML(money(item.limit_price_minor_units,market.currency_fraction_digits,market.currency_symbol))+
        ' · исполнено '+escapeHTML(count(item.filled_quantity_units))+'</small><button type="button" data-security-cancel="'+
        escapeHTML(item.order_id)+'">Снять</button></article>').join('')
      :'<div class="rim-finance-empty">Активных заявок нет.</div>';
    const price=overlay?.querySelector('[data-security-price]');
    if(price)price.placeholder='Цена в '+displayCurrencyCode(market.currency_code)+' за 1 '+market.symbol;
  }

  function securityRpcMessage(error) {
    const code=String(error?.code||'');
    if(['PGRST202','42883','42P01'].includes(code))return 'Биржа ценных бумаг ещё не активирована на сервере. Торговля станет доступна после установки проверенной миграции.';
    if(code==='42501')return 'Недостаточно прав для этой операции с ценными бумагами.';
    return error?.message||'Ошибка сервера ценных бумаг.';
  }

  function disableSecurityActions() {
    for(const selector of ['[data-security-issue-submit]','[data-security-order-submit]']) {
      const button=overlay?.querySelector(selector);if(button)button.disabled=true;
    }
  }

  async function refreshSecurities({subscribe=true}={}) {
    if(!overlay)return;
    const bookTarget=overlay.querySelector('[data-security-book]');
    if(!securitiesService){
      if(bookTarget)bookTarget.innerHTML='<div class="rim-finance-empty">Сервер ценных бумаг недоступен. Торговля отключена.</div>';
      return;
    }
    const [marketsResult,channelsResult,positionsResult,ordersResult]=await Promise.all([
      securitiesService.getMarkets(),securitiesService.getMyChannels(),
      securitiesService.getMyPositions({limit:100}),securitiesService.getMyOrders({limit:100})
    ]);
    if(subscribe){
      const [cashflowsResult,obligationsResult]=await Promise.all([
        securitiesService.getMyBondCashflows({limit:50}),securitiesService.listAdminBondObligations({limit:100})
      ]);
      renderSecurityCashflows(cashflowsResult.ok?cashflowsResult.value||[]:[],obligationsResult.ok?obligationsResult.value:null);
    }
    if(!marketsResult.ok){disableSecurityActions();setStatus(securityRpcMessage(marketsResult.error),true);if(bookTarget)bookTarget.innerHTML='<div class="rim-finance-empty">Биржа временно недоступна.</div>';return;}
    if(!channelsResult.ok){disableSecurityActions();setStatus(securityRpcMessage(channelsResult.error),true);return;}
    if(!positionsResult.ok){disableSecurityActions();setStatus(securityRpcMessage(positionsResult.error),true);return;}
    if(!ordersResult.ok){disableSecurityActions();setStatus(securityRpcMessage(ordersResult.error),true);return;}
    securityMarketsCache=marketsResult.value||[];
    securityChannelsCache=channelsResult.value||[];
    const marketSelect=overlay.querySelector('[data-security-market]');
    const preferred=activeSecurityMarketId||marketSelect.value;
    marketSelect.innerHTML=securityMarketsCache.map(item=>'<option value="'+escapeHTML(item.market_id)+'">'+
      escapeHTML((item.instrument_type==='bond'?'Облигация':'Акция')+' '+item.symbol+' · '+item.channel_title+' · '+item.currency_code)+'</option>').join('');
    const channelSelect=overlay.querySelector('[data-security-channel]');
    const previousChannel=channelSelect.value;
    channelSelect.innerHTML=securityChannelsCache.map(item=>'<option value="'+escapeHTML(item.channel_id)+'">'+
      escapeHTML(item.channel_title)+'</option>').join('');
    if(securityChannelsCache.some(item=>item.channel_id===previousChannel))channelSelect.value=previousChannel;
    if(!securityChannelsCache.length)channelSelect.innerHTML='<option value="">Нет каналов, которыми вы владеете</option>';
    const issueButton=overlay.querySelector('[data-security-issue-submit]');
    if(issueButton)issueButton.disabled=!securityChannelsCache.length;
    if(!securityMarketsCache.length){
      activeSecurityMarketId=null;
      if(bookTarget)bookTarget.innerHTML='<div class="rim-finance-empty">Пока нет выпусков ценных бумаг. Владелец канала может создать первый выпуск ниже.</div>';
      overlay.querySelector('[data-security-trades]').innerHTML='<div class="rim-finance-empty">Сделок пока нет.</div>';
      overlay.querySelector('[data-security-positions]').innerHTML=positionsResult.value?.length
        ?'<div class="rim-finance-empty">Позиции загружены, но активные рынки отсутствуют.</div>'
        :'<div class="rim-finance-empty">Портфель пока пуст.</div>';
      overlay.querySelector('[data-security-orders]').innerHTML='<div class="rim-finance-empty">Активных заявок нет.</div>';
      overlay.querySelector('[data-security-last-price]').textContent='—';
      securityQuoteUnsubscribe?.();securityQuoteUnsubscribe=null;securitySubscribedMarketId=null;
      return;
    }
    activeSecurityMarketId=securityMarketsCache.some(item=>item.market_id===preferred)?preferred:securityMarketsCache[0].market_id;
    marketSelect.value=activeSecurityMarketId;
    const market=securityMarketsCache.find(item=>item.market_id===activeSecurityMarketId);
    const orderSubmit=overlay.querySelector('[data-security-order-submit]');
    if(orderSubmit)orderSubmit.disabled=market?.market_status!=='active';
    const snapshotResult=await securitiesService.getMarketSnapshot(activeSecurityMarketId,{depth:20});
    if(!snapshotResult.ok){disableSecurityActions();setStatus(securityRpcMessage(snapshotResult.error),true);return;}
    renderSecurityWorkspace(market,snapshotResult.value||{},positionsResult.value||[],ordersResult.value||[]);
    if(subscribe&&securitySubscribedMarketId!==activeSecurityMarketId){
      securityQuoteUnsubscribe?.();securityQuoteUnsubscribe=null;securitySubscribedMarketId=null;
      try{
        securityQuoteUnsubscribe=securitiesService.subscribeToQuotes(activeSecurityMarketId,()=>{
          if(activeExchangeView==='securities')void refreshSecurities({subscribe:false});
        });
        securitySubscribedMarketId=activeSecurityMarketId;
      }catch(error){setStatus('Realtime-котировки недоступны: '+(error?.message||String(error)),true);}
    }
  }

  function marketplaceRpcMessage(error) {
    const code=String(error?.code||'');
    if(['PGRST202','42883','42P01'].includes(code))return 'Сервер RIM Маркета пока не активирован. Нужны проверенные миграции каталога и escrow/disputes.';
    if(code==='42501')return 'Для этой операции нет необходимых прав продавца или модератора.';
    return error?.message||'Ошибка сервера RIM Маркета.';
  }

  function renderMarketplaceProducts(products) {
    const target=overlay?.querySelector('[data-market-products]');
    if(!target)return;
    const items=Array.isArray(products)?products:[];
    target.innerHTML=items.length?'<div class="rim-market-product-grid">'+items.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const image=Array.isArray(item.images)?item.images[0]:'';
      const price=money(item.price_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      return '<article class="rim-market-product-card" data-market-product-card="'+escapeHTML(item.product_id)+'">'+
        '<img src="'+escapeHTML(image)+'" alt="'+escapeHTML(item.name)+'" loading="lazy"><div class="rim-market-product-copy">'+
        '<small>'+escapeHTML(item.category)+' · '+escapeHTML(item.seller_name)+'</small><h4>'+escapeHTML(item.name)+'</h4>'+
        '<p>'+escapeHTML(item.description)+'</p><strong>'+escapeHTML(price)+'</strong>'+
        '<small>В наличии: '+escapeHTML(item.stock_quantity)+'</small>'+
        '<div class="rim-market-buy-row"><input data-market-quantity type="number" min="1" max="'+escapeHTML(item.stock_quantity)+'" value="1" aria-label="Количество">'+
        '<button type="button" data-market-buy data-product-id="'+escapeHTML(item.product_id)+'">Купить</button></div></div></article>';
    }).join('')+'</div>':'<div class="rim-finance-empty">Подходящих товаров пока нет. Попробуйте изменить поиск или вернитесь позже.</div>';
  }

  function renderMarketplaceOrders(orders) {
    const target=overlay?.querySelector('[data-market-orders]');if(!target)return;
    const userId=String(getUser?.()?.id||''),items=Array.isArray(orders)?orders:[];
    const labels={escrowed:'Средства зарезервированы',shipped:'Отправлен · ожидает подтверждения',disputed:'Спор на рассмотрении',completed:'Завершён',refunded:'Возврат выполнен',cancelled:'Отменён'};
    target.innerHTML=items.length?items.slice(0,12).map(order=>{
      const buyer=String(order.buyer_user_id)===userId,role=buyer?'Покупка':'Продажа',state=labels[order.status]||order.status;
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(order.currency_code).toUpperCase());
      const amount=escapeHTML(money(order.total_minor_units,currency?.fraction_digits??2,currency?.symbol??order.currency_code));
      const dispute=order.dispute_id?'<small>Спор: '+escapeHTML(order.dispute_status||'открыт')+'</small>':'';
      const cancel=buyer&&order.status==='escrowed'?'<button type="button" data-market-cancel="'+escapeHTML(order.order_id)+'">Отменить заказ</button>':'';
      const ship=!buyer&&order.status==='escrowed'?'<button type="button" data-market-ship="'+escapeHTML(order.order_id)+'">Отметить отправку</button>':'';
      const complete=buyer&&order.status==='shipped'?'<button type="button" data-market-complete="'+escapeHTML(order.order_id)+'">Подтвердить получение</button>':'';
      const disputeForm=buyer&&['escrowed','shipped'].includes(order.status)&&!order.dispute_id?'<details><summary>Открыть спор</summary><form data-market-dispute-form data-order-id="'+escapeHTML(order.order_id)+'"><label>Причина<select name="reasonCode" required><option value="not_received">Не получил заказ</option><option value="damaged">Товар повреждён</option><option value="not_as_described">Не соответствует описанию</option><option value="wrong_item">Получен другой товар</option><option value="seller_unresponsive">Продавец не отвечает</option><option value="other">Другая причина</option></select></label><label>Описание<textarea name="details" minlength="10" maxlength="3000" required></textarea></label><button type="submit">Отправить спор</button></form></details>':'';
      const response=!buyer&&order.status==='disputed'&&order.dispute_id?'<form data-market-dispute-response data-dispute-id="'+escapeHTML(order.dispute_id)+'"><label>Ответ продавца<textarea name="response" minlength="5" maxlength="3000" required></textarea></label><button type="submit">Отправить ответ</button></form>':'';
      return '<article class="rim-market-order"><strong>'+escapeHTML(order.product_name)+'</strong><small>'+role+' · '+state+' · '+escapeHTML(order.quantity)+' шт.</small><b>'+amount+'</b>'+dispute+cancel+ship+complete+disputeForm+response+'</article>';
    }).join(''):'<div class="rim-finance-empty">Заказов пока нет.</div>';
  }

  function renderMarketplaceModeration(sellers,products,disputes=[]) {
    const panel=overlay?.querySelector('[data-market-admin]'),sellerTarget=overlay?.querySelector('[data-market-admin-sellers]'),
      productTarget=overlay?.querySelector('[data-market-admin-products]'),disputeTarget=overlay?.querySelector('[data-market-admin-disputes]');
    if(!panel||!sellerTarget||!productTarget||!disputeTarget)return;panel.hidden=false;
    const sellerRows=Array.isArray(sellers)?sellers:[],productRows=Array.isArray(products)?products:[],disputeRows=Array.isArray(disputes)?disputes:[];
    sellerTarget.innerHTML=sellerRows.length?sellerRows.map(item=>'<article class="rim-market-order"><strong>'+escapeHTML(item.display_name)+'</strong><small>'+escapeHTML(item.about||'')+'</small><button type="button" data-market-seller-review="'+escapeHTML(item.seller_id)+'" data-review-status="active">Одобрить продавца</button></article>').join(''):'<div class="rim-finance-empty">Новых заявок продавцов нет.</div>';
    productTarget.innerHTML=productRows.length?productRows.map(item=>'<article class="rim-market-order"><strong>'+escapeHTML(item.name)+'</strong><small>'+escapeHTML(item.seller_name)+' · '+escapeHTML(item.category)+' · '+escapeHTML(item.stock_quantity)+' шт.</small><p>'+escapeHTML(item.description)+'</p><div class="rim-market-admin-actions"><button type="button" data-market-product-review="'+escapeHTML(item.product_id)+'" data-review-status="active">Одобрить</button><button type="button" data-market-product-review="'+escapeHTML(item.product_id)+'" data-review-status="rejected">Отклонить</button></div></article>').join(''):'<div class="rim-finance-empty">Черновиков на модерации нет.</div>';
    disputeTarget.innerHTML=disputeRows.length?disputeRows.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase()),amount=money(item.total_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const release=item.shipped_at?'<button type="button" data-market-dispute-resolve="'+escapeHTML(item.dispute_id)+'" data-resolution="release_to_seller">Перечислить продавцу</button>':'';
      return '<article class="rim-market-order"><strong>'+escapeHTML(item.product_name)+'</strong><small>'+escapeHTML(item.reason_code)+' · '+escapeHTML(amount)+'</small><p>'+escapeHTML(item.details)+'</p>'+
      (item.seller_response?'<p><b>Ответ продавца:</b> '+escapeHTML(item.seller_response)+'</p>':'<small>Ответ продавца пока не поступил.</small>')+
      '<label>Основание решения<textarea data-market-resolution-note="'+escapeHTML(item.dispute_id)+'" minlength="5" maxlength="1000" required></textarea></label>'+
      '<div class="rim-market-admin-actions"><button type="button" data-market-dispute-resolve="'+escapeHTML(item.dispute_id)+'" data-resolution="refund_buyer">Вернуть средства покупателю</button>'+release+'</div></article>';
    }).join(''):'<div class="rim-finance-empty">Открытых споров нет.</div>';
  }

  function renderUsernameMarketListings(items) {
    const target=overlay?.querySelector('[data-username-market-listings]');
    if(!target)return;
    const rows=Array.isArray(items)?items:[];
    target.innerHTML=rows.length?rows.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.price_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const seller=item.is_platform_listing?'Платформенный резерв':(item.seller_display_name||item.seller_username||'Пользователь RIM');
      return '<article class="rim-market-order rim-username-listing" data-username-market-card="'+escapeHTML(item.listing_id)+'">'+
        '<div><small>'+escapeHTML(seller)+'</small><h4>@'+escapeHTML(item.handle)+'</h4>'+
        '<small>Срок размещения до '+escapeHTML(new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.expires_at)))+'</small></div>'+
        '<strong>'+escapeHTML(amount)+'</strong><button type="button" data-username-market-buy="'+escapeHTML(item.listing_id)+'">Купить имя</button></article>';
    }).join(''):'<div class="rim-finance-empty">Подходящих имён нет. Проверьте написание или попробуйте другую валюту.</div>';
  }

  function renderUsernameMarketMyListings(items) {
    const target=overlay?.querySelector('[data-username-market-my-listings]');
    if(!target)return;
    const rows=Array.isArray(items)?items:[];
    target.innerHTML=rows.length?rows.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.price_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      return '<article class="rim-market-order rim-username-listing"><div><strong>@'+escapeHTML(item.handle)+'</strong>'+
        '<small>До '+escapeHTML(new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.expires_at)))+'</small></div>'+
        '<b>'+escapeHTML(amount)+'</b><button type="button" data-username-market-cancel="'+escapeHTML(item.listing_id)+'">Снять с продажи</button></article>';
    }).join(''):'<div class="rim-finance-empty">У вас пока нет активных объявлений.</div>';
  }

  async function refreshUsernameMarket() {
    const target=overlay?.querySelector('[data-username-market-listings]');
    if(!usernameMarketService){if(target)target.textContent='Supabase RPC недоступен. Биржа имён отключена.';return;}
    const [listings,mine,admin]=await Promise.all([
      usernameMarketService.listListings({query:usernameMarketQuery,currencyCode:usernameMarketCurrency,limit:60}),
      usernameMarketService.listMyListings({limit:50}),
      usernameMarketService.canAdmin()
    ]);
    if(!listings.ok){if(target)target.textContent=marketplaceRpcMessage(listings.error);setStatus(marketplaceRpcMessage(listings.error),true);return;}
    renderUsernameMarketListings(listings.value||[]);
    if(mine.ok)renderUsernameMarketMyListings(mine.value||[]);
    else {const my=overlay?.querySelector('[data-username-market-my-listings]');if(my)my.textContent=marketplaceRpcMessage(mine.error);}
    const adminForm=overlay?.querySelector('[data-username-market-admin-form]');
    if(adminForm)adminForm.hidden=!(admin.ok&&admin.value===true);
  }

  async function refreshMarketplace() {
    const productsTarget=overlay?.querySelector('[data-market-products]');
    if(!marketplaceService){if(productsTarget)productsTarget.textContent='Supabase RPC недоступен. Каталог отключён.';return;}
    const [products,orders]=await Promise.all([
      marketplaceService.listProducts({query:marketplaceQuery,category:marketplaceCategory,limit:60,offset:0}),
      marketplaceService.getMyOrders({limit:50})
    ]);
    if(!products.ok){if(productsTarget)productsTarget.textContent=marketplaceRpcMessage(products.error);setStatus(marketplaceRpcMessage(products.error),true);return;}
    marketplaceProductsCache=products.value||[];
    renderMarketplaceProducts(marketplaceProductsCache);
    if(orders.ok)renderMarketplaceOrders(orders.value||[]);
    else {const target=overlay?.querySelector('[data-market-orders]');if(target)target.textContent=marketplaceRpcMessage(orders.error);}
    const [pendingSellers,pendingProducts,pendingDisputes]=await Promise.all([
      marketplaceService.listPendingSellers({limit:50}),marketplaceService.listPendingProducts({limit:50}),marketplaceService.listDisputes({limit:50})
    ]);
    if(pendingSellers.ok&&pendingProducts.ok&&pendingDisputes.ok)renderMarketplaceModeration(pendingSellers.value||[],pendingProducts.value||[],pendingDisputes.value||[]);
    else {const admin=overlay?.querySelector('[data-market-admin]');if(admin)admin.hidden=true;}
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
    const availableBanks = banks.filter(bank =>
      (bank.status || bank.bank_status) === 'active' ||
      myBanksCache.some(mine => mine.bank_id === bank.bank_id) ||
      adminBanksCache.some(admin => admin.bank_id === bank.bank_id)
    );
    const previous = activeBankId || select.value;
    select.innerHTML = availableBanks.map(bank => '<option value="' + escapeHTML(bank.bank_id) + '">' +
      escapeHTML(bank.name + ' · ' + (bank.member_role || bank.status || bank.bank_status || 'банк')) + '</option>').join('');
    activeBankId = availableBanks.some(bank => bank.bank_id === previous) ? previous : (availableBanks[0]?.bank_id || null);
    if (activeBankId) select.value = activeBankId;
    else select.innerHTML = '<option value="">Нет банков под вашим управлением</option>';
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
    const bankIsActive = (selectedBank?.bank_status || selectedBank?.status) === 'active';
    const management = overlay.querySelector('[data-bank-product-management]');
    if (management) management.hidden = !canManageDeposits && !canManageLoans;
    const depositCreateForm = management?.querySelector('[data-bank-deposit-create]');
    const loanCreateForm = management?.querySelector('[data-bank-loan-create]');
    if (depositCreateForm) depositCreateForm.hidden = !canManageDeposits;
    if (loanCreateForm) loanCreateForm.hidden = !canManageLoans;
    const bankCreateForm = overlay.querySelector('[data-finance-bank-create]');
    if (bankCreateForm) bankCreateForm.hidden = !!role;
    const rate = value => (Number(value || 0) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
    const statusAction = (item, type) => {
      const canManage = type === 'loan' ? canManageLoans : canManageDeposits;
      if (!canManage || item.product_status === 'retired') return '';
      const next = item.product_status === 'active' ? 'paused' : 'active';
      const label = next === 'active' ? 'Опубликовать' : 'Приостановить';
      const disabled = next === 'active' && !bankIsActive ? ' disabled title="Банк должен иметь статус «Действует»"' : '';
      return '<button type="button" data-bank-product-status data-product-type="' + type +
        '" data-product-id="' + escapeHTML(item.product_id) + '" data-next-status="' + next + '"' + disabled + '>' +
        label + '</button>';
    };
    depositTarget.innerHTML = depositProductsCache.length ? depositProductsCache.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(displayCurrencyCode(item.currency_code) + ' · ' + item.product_status) + '</small></div>' +
      (item.early_repayment_allowed ? '<div class="rim-finance-account-meta">Условия устарели: продукт обещает досрочное погашение, которое текущий расчётный модуль не поддерживает.</div>' : '') +
      '<div class="rim-finance-balance">' + escapeHTML(rate(item.annual_rate_basis_points)) + ' годовых</div>' +
      '<div class="rim-finance-account-meta">Срок: ' + escapeHTML(item.term_days) + ' дн. · ' +
      escapeHTML(money(item.minimum_principal_minor_units,item.fraction_digits,item.currency_code)) + ' — ' +
      escapeHTML(money(item.maximum_principal_minor_units,item.fraction_digits,item.currency_code)) +
      ' · Начисление: ' + escapeHTML(item.compounding === 'daily' ? 'ежедневное' : 'простое') + '</div>' +
      statusAction(item,'deposit') + '</article>'
    ).join('') : '<div class="rim-finance-empty">Банк пока не создал депозитные продукты.</div>';
    loanTarget.innerHTML = loanProductsCache.length ? loanProductsCache.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(displayCurrencyCode(item.currency_code) + ' · ' + item.product_status) + '</small></div>' +
      '<div class="rim-finance-balance">' + escapeHTML(rate(item.annual_rate_basis_points)) + ' годовых</div>' +
      '<div class="rim-finance-account-meta">Срок: ' + escapeHTML(item.term_months) + ' мес. · ' +
      escapeHTML(money(item.minimum_principal_minor_units,item.fraction_digits,item.currency_code)) + ' — ' +
      escapeHTML(money(item.maximum_principal_minor_units,item.fraction_digits,item.currency_code)) +
      ' · Погашение: ' + escapeHTML(item.repayment_method === 'equal_principal' ? 'равными долями' : 'аннуитет') + '</div>' +
      statusAction(item,'loan') + '</article>'
    ).join('') : '<div class="rim-finance-empty">Банк пока не создал кредитные продукты.</div>';
    const depositSelect = overlay.querySelector('[data-deposit-preview-product]');
    const loanSelect = overlay.querySelector('[data-loan-preview-product]');
    const activeDeposits = depositProductsCache.filter(item => item.product_status === 'active');
    const activeLoans = loanProductsCache.filter(item => item.product_status === 'active' && item.early_repayment_allowed !== true);
    const unsupportedLegacyLoans = loanProductsCache.filter(item => item.product_status === 'active' && item.early_repayment_allowed === true);
    const depositOptions = activeDeposits.map(item => '<option value="' + escapeHTML(item.product_id) + '">' +
      escapeHTML(item.product_name + ' · ' + displayCurrencyCode(item.currency_code)) + '</option>').join('');
    const loanOptions = activeLoans.map(item => '<option value="' + escapeHTML(item.product_id) + '">' +
      escapeHTML(item.product_name + ' · ' + displayCurrencyCode(item.currency_code)) + '</option>').join('');
    depositSelect.innerHTML = depositOptions;
    loanSelect.innerHTML = loanOptions;
    const depositContractSelect = overlay.querySelector('[data-deposit-contract-product]');
    const loanContractSelect = overlay.querySelector('[data-loan-contract-product]');
    if (depositContractSelect) depositContractSelect.innerHTML = depositOptions;
    if (loanContractSelect) loanContractSelect.innerHTML = loanOptions;
    const depositOpenButton = overlay.querySelector('[data-deposit-open-submit]');
    const loanApplyButton = overlay.querySelector('[data-loan-apply-submit]');
    if (depositOpenButton) depositOpenButton.disabled = !activeDeposits.length;
    if (loanApplyButton) loanApplyButton.disabled = !activeLoans.length;
    depositSelect.disabled = !activeDeposits.length;
    if (!activeLoans.length && unsupportedLegacyLoans.length) loanSelect.innerHTML = '<option value="">Активные продукты требуют неподдерживаемого досрочного погашения</option>';
    loanSelect.disabled = !activeLoans.length;
    overlay.querySelector('[data-deposit-preview-submit]').disabled = !activeDeposits.length;
    overlay.querySelector('[data-loan-preview-submit]').disabled = !activeLoans.length;
    if (!activeLoans.length && unsupportedLegacyLoans.length) overlay.querySelector('[data-loan-preview-result]').textContent = 'В каталоге есть старые кредитные продукты с обещанием досрочного погашения. Они не включены в калькулятор до обновления условий.';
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
    const renderRows = installments => installments.map(item =>
      '<tr><td>' + escapeHTML(item.sequence) + '</td><td>' + escapeHTML(new Intl.DateTimeFormat('ru-RU').format(new Date(item.dueAt))) +
      '</td><td>' + escapeHTML(money(item.principalMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.interestMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.totalMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.remainingPrincipalMinorUnits,product.fraction_digits,product.currency_code)) + '</td></tr>'
    ).join('');
    const tableHead = '<table class="rim-finance-schedule"><thead><tr><th>№</th><th>Дата</th><th>Основной долг</th><th>Проценты</th><th>Платёж</th><th>Остаток долга</th></tr></thead><tbody>';
    const previewRows = renderRows(schedule.installments.slice(0, 12));
    const fullRows = renderRows(schedule.installments);
    overlay.querySelector('[data-loan-preview-result]').innerHTML =
      '<strong>Расчёт графика · ' + escapeHTML(schedule.actualTermMonths) + ' месяцев</strong>' +
      '<div class="rim-finance-balance">' + escapeHTML(money(schedule.totalRepaymentMinorUnits,product.fraction_digits,product.currency_code)) + '</div>' +
      '<div class="rim-finance-account-meta">К получению после комиссии: ' + escapeHTML(money(schedule.netDisbursementMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Первый платёж: ' + escapeHTML(money(schedule.installments[0]?.totalMinorUnits ?? 0n,product.fraction_digits,product.currency_code)) +
      ' · Всего процентов: ' + escapeHTML(money(schedule.totalInterestMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Комиссия выдачи: ' + escapeHTML(money(schedule.originationFeeMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Полная стоимость кредита: ' + escapeHTML(money(schedule.totalBorrowingCostMinorUnits,product.fraction_digits,product.currency_code)) +
      (schedule.scheduledPaymentMinorUnits == null ? '' : ' · Плановый аннуитетный платёж: ' + escapeHTML(money(schedule.scheduledPaymentMinorUnits,product.fraction_digits,product.currency_code))) +
      '</div><div class="rim-finance-table-wrap">' + tableHead + previewRows + '</tbody></table></div>' +
      (schedule.installments.length > 12
        ? '<details class="rim-finance-full-schedule"><summary>Показать весь график · ' + escapeHTML(schedule.installments.length) + ' платежей</summary><div class="rim-finance-table-wrap">' + tableHead + fullRows + '</tbody></table></div></details>'
        : '') +
      '<small>Расчётная модель по условиям продукта. Не является одобрением кредита или договором; выдача и погашение договоров пока отключены.</small>';
  }

  function renderMyBankContracts(deposits, applications, loans) {
    const depositTarget = overlay?.querySelector('[data-bank-my-deposits]');
    const applicationTarget = overlay?.querySelector('[data-bank-my-applications]');
    const loanTarget = overlay?.querySelector('[data-bank-my-loans]');
    const depositRows = Array.isArray(deposits) ? deposits : [];
    const applicationRows = Array.isArray(applications) ? applications : [];
    const loanRows = Array.isArray(loans) ? loans : [];
    bankLoansCache = loanRows;
    if (depositTarget) depositTarget.innerHTML = depositRows.length ? depositRows.map(item => {
      const status = { active:'Действует', closed:'Закрыт' }[item.status] || item.status;
      const maturity = item.maturity_at ? new Date(item.maturity_at).toLocaleString('ru-RU') : '—';
      const close = item.status === 'active'
        ? '<button type="button" data-bank-deposit-close="' + escapeHTML(item.contract_id) + '">Закрыть вклад</button>'
        : '';
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(item.bank_name) + ' · ' + escapeHTML(status) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Срок до: ' + escapeHTML(maturity) +
        ' · Начисленные проценты: ' + escapeHTML(money(item.accrued_interest_minor_units,item.fraction_digits,item.currency_code)) +
        '</div>' + close + '</article>';
    }).join('') : '<div class="rim-finance-empty">Открытых вкладов пока нет.</div>';
    if (applicationTarget) applicationTarget.innerHTML = applicationRows.length ? applicationRows.map(item => {
      const status = { pending:'На рассмотрении', approved:'Одобрена', declined:'Отклонена' }[item.application_status] || item.application_status;
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(item.bank_name) + ' · ' + escapeHTML(status) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.requested_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Первый платёж: ' + escapeHTML(item.first_due_at || '—') +
        (item.review_note ? ' · Комментарий банка: ' + escapeHTML(item.review_note) : '') + '</div></article>';
    }).join('') : '<div class="rim-finance-empty">Заявок на кредит пока нет.</div>';
    if (loanTarget) loanTarget.innerHTML = loanRows.length ? loanRows.map(item => {
      const status = { active:'Действует', paid:'Погашен', defaulted:'Просрочен' }[item.loan_status] || item.loan_status;
      const installments = bankLoanInstallmentsCache.get(item.contract_id) || [];
      const next = installments.find(row => row.installment_status !== 'paid');
      const remainingDue = next
        ? BigInt(next.principal_due_minor_units || 0) - BigInt(next.principal_paid_minor_units || 0) +
          BigInt(next.interest_due_minor_units || 0) - BigInt(next.interest_paid_minor_units || 0) +
          BigInt(next.late_fee_assessed_minor_units || 0) - BigInt(next.late_fee_paid_minor_units || 0)
        : 0n;
      const schedule = installments.length ? '<details class="rim-finance-full-schedule"><summary>График платежей · ' +
        escapeHTML(installments.length) + '</summary><div class="rim-finance-table-wrap"><table class="rim-finance-schedule"><thead><tr><th>№</th><th>Дата</th><th>Основной долг</th><th>Проценты</th><th>Оплачено</th><th>Списано процентов</th><th>Статус</th></tr></thead><tbody>' +
        installments.map(row => {
          const paid = BigInt(row.principal_paid_minor_units || 0) + BigInt(row.interest_paid_minor_units || 0) + BigInt(row.late_fee_paid_minor_units || 0);
          return '<tr><td>' + escapeHTML(row.sequence) + '</td><td>' + escapeHTML(row.due_at) +
            '</td><td>' + escapeHTML(money(row.principal_due_minor_units,item.fraction_digits,item.currency_code)) +
            '</td><td>' + escapeHTML(money(row.interest_due_minor_units,item.fraction_digits,item.currency_code)) +
            '</td><td>' + escapeHTML(money(paid,item.fraction_digits,item.currency_code)) +
            '</td><td>' + escapeHTML(money(row.interest_waived_minor_units,item.fraction_digits,item.currency_code)) +
            '</td><td>' + escapeHTML(row.installment_status) + '</td></tr>';
        }).join('') + '</tbody></table></div></details>' : '<div class="rim-finance-empty">График платежей пока недоступен.</div>';
      const repay = item.loan_status === 'active' && next && remainingDue > 0n
        ? '<form data-bank-loan-repay class="rim-finance-form"><input type="hidden" name="contractId" value="' + escapeHTML(item.contract_id) +
          '"><label>Платёж по ближайшему взносу<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" value="' +
          escapeHTML(formatFinancialAmount(remainingDue,item.fraction_digits)) + '"></label><button type="submit">Внести платёж</button><small>Можно внести полную сумму или частичный платёж. Итоговое распределение выполняет сервер.</small></form>'
        : '';
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(item.bank_name) + ' · ' + escapeHTML(status) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.outstanding_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Первоначальная сумма: ' + escapeHTML(money(item.original_principal_minor_units,item.fraction_digits,item.currency_code)) +
        ' · Проценты по графику: ' + escapeHTML(money(item.total_interest_minor_units,item.fraction_digits,item.currency_code)) +
        ' · Первый платёж: ' + escapeHTML(item.first_due_at || '—') + '</div>' + schedule + repay + '</article>';
    }).join('') : '<div class="rim-finance-empty">Кредитных договоров пока нет.</div>'annelSecuritiesService } from '../application/channel-securities-service.js';
import { ChannelSecuritiesRepository } from '../infrastructure/supabase/channel-securities-repository.js';
import { MarketplaceService } from '../application/marketplace-service.js';
import { MarketplaceRepository } from '../infrastructure/supabase/marketplace-repository.js';
import { UsernameMarketService } from '../application/username-market-service.js';
import { UsernameMarketRepository } from '../infrastructure/supabase/username-market-repository.js';
import { NotificationPreferencesService } from '../application/notification-preferences-service.js';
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
  const securitiesService = client?.rpc
    ? new ChannelSecuritiesService({ repository: new ChannelSecuritiesRepository(client), getUser })
    : null;
  const marketplaceService = client?.rpc
    ? new MarketplaceService({ repository: new MarketplaceRepository(client), getUser })
    : null;
  const usernameMarketService = client?.rpc
    ? new UsernameMarketService({ repository: new UsernameMarketRepository(client), getUser })
    : null;
  const recipientResolver = client?.from
    ? new FinancialRecipientResolver({ profileRepository: new ProfileRepository(client) })
    : null;
  let overlay = null, busy = false, marketsCache = [], activeMarketId = null;
  let securityMarketsCache = [], securityChannelsCache = [], activeSecurityMarketId = null, securityQuoteUnsubscribe = null, securitySubscribedMarketId = null;
  let bankDirectoryCache = [], myBanksCache = [], adminBanksCache = [], activeBankId = null;
  let depositProductsCache = [], loanProductsCache = [], bankLoansCache = [], bankLoanInstallmentsCache = new Map();
  let marketplaceProductsCache = [], marketplaceQuery = '', marketplaceCategory = null;
  let usernameMarketQuery='',usernameMarketCurrency=null;

  const displayCurrencyCode = code => String(code ?? '').toUpperCase() === 'RUB-RIM' ? 'RUB' : String(code ?? '');
  const displayCurrencyName = currency => String(currency?.currency_code ?? '').toUpperCase() === 'RUB-RIM' ? 'Российский рубль' : String(currency?.name ?? currency?.currency_code ?? '');
  const displaySymbol = symbol => String(symbol ?? '') === '₽R' ? '₽' : String(symbol ?? '');
  const money = (minor, digits = 2, symbol = '') => formatFinancialAmount(minor, digits, displaySymbol(symbol));
  let accountsCache = [], currenciesCache = [], ownedCurrenciesCache = [];
  let ownerCurrencyRpcReady = false, financeAdmin = false;
  const currencyFractionDigits = currencyCode => {
    const currency = currenciesCache.find(item => String(item.currency_code ?? '').toUpperCase() === String(currencyCode ?? '').toUpperCase());
    const digits = Number(currency?.fraction_digits ?? 2);
    if (!Number.isInteger(digits) || digits < 0 || digits > 6) throw new RangeError('Некорректная точность выбранной валюты.');
    return digits;
  };
  const setStatus = (message, isError = false) => {
    const status = overlay?.querySelector('[data-finance-status]');
    if (status) { status.textContent = message; status.dataset.error = isError ? 'true' : 'false'; }
  };
  const notificationService = client?.functions?.invoke
    ? new NotificationPreferencesService({ client, getUser, documentRef, windowRef, notify: message => setStatus(message) })
    : null;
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
        return '<article class="rim-finance-account"><div><strong>' + escapeHTML(displayCurrencyName(currency)) +
          '</strong><small>' + escapeHTML(displayCurrencyCode(currency.currency_code) + ' · ' + displaySymbol(currency.symbol)) +
          '</small></div><div class="rim-finance-balance">' + escapeHTML(supply) +
          '</div><div class="rim-finance-account-meta">В обращении: ' + escapeHTML(supply) +
          ' · Максимум: ' + escapeHTML(cap) + ' · ' + escapeHTML(permissions) + '</div></article>';
      }).join('') : '<div class="rim-finance-empty">Нет активных внутренних валют.</div>';
    }
    overlay?.querySelectorAll('[data-finance-currency-select]').forEach(select => {
      const previous = select.value;
      const use = select.getAttribute('data-currency-use');
      const available = currenciesCache.filter(currency => use === 'cash' ? ['RUB','RUB-RIM'].includes(String(currency.currency_code).toUpperCase()) : use === 'quote' ? !!currency.allow_trading : use !== 'transfer' || currency.allow_transfers);
      select.innerHTML = available.map(currency => '<option value="' + escapeHTML(currency.currency_code) + '">' +
        escapeHTML(displayCurrencyName(currency) + ' · ' + displayCurrencyCode(currency.currency_code)) + '</option>').join('');
      select.disabled = !available.length;
      if (available.some(currency => currency.currency_code === previous)) select.value = previous;
      else if (available.length) select.value = available[0].currency_code;
      else select.innerHTML = '<option value="">Нет доступных валют</option>';
    });
  };
  const renderMyIssuedCurrencies = currencies => {
    ownedCurrenciesCache = Array.isArray(currencies) ? currencies : [];
    const target = overlay?.querySelector('[data-finance-my-issued-currencies]');
    const selector = overlay?.querySelector('[data-finance-owned-currency-select]');
    if (target) {
      target.innerHTML = ownedCurrenciesCache.length ? ownedCurrenciesCache.map(currency => {
        const supply = money(currency.total_supply_minor_units,currency.fraction_digits,currency.symbol);
        const cap = currency.max_supply_minor_units == null ? 'без лимита' : money(currency.max_supply_minor_units,currency.fraction_digits,currency.symbol);
        return '<article class="rim-finance-account"><div><strong>' + escapeHTML(currency.name) + '</strong><small>' +
          escapeHTML(currency.currency_code + ' · ' + currency.symbol) + '</small></div><div class="rim-finance-account-meta">Выпущено: ' +
          escapeHTML(supply) + ' · Максимум: ' + escapeHTML(cap) + '</div></article>';
      }).join('') : '<div class="rim-finance-empty">Вы ещё не создали собственные валюты.</div>';
    }
    if (selector) {
      const previous = selector.value;
      selector.innerHTML = ownedCurrenciesCache.map(currency => '<option value="' + escapeHTML(currency.currency_code) + '">' +
        escapeHTML(currency.name + ' · ' + currency.currency_code) + '</option>').join('');
      selector.disabled = !ownedCurrenciesCache.length;
      if (ownedCurrenciesCache.some(currency => currency.currency_code === previous)) selector.value = previous;
      else if (ownedCurrenciesCache.length) selector.value = ownedCurrenciesCache[0].currency_code;
      else selector.innerHTML = '<option value="">Сначала создайте валюту</option>';
    }
  };
  const updateOwnerCurrencyControls = () => {
    const status = overlay?.querySelector('[data-finance-owner-currency-status]');
    if (status) {
      status.hidden = ownerCurrencyRpcReady;
      status.textContent = ownerCurrencyRpcReady
        ? ''
        : 'Собственные валюты и эмиссия подготовлены в коде. Серверное включение ожидает применения проверенной миграции Supabase; до этого действия отключены.';
    }
    for (const selector of ['[data-finance-my-currency]','[data-finance-issue-my-currency]']) {
      const button = overlay?.querySelector(selector + ' button[type="submit"]');
      if (button) button.disabled = !ownerCurrencyRpcReady;
    }
    const marketButton = overlay?.querySelector('[data-finance-owner-market] button[type="submit"]');
    if (marketButton) marketButton.disabled = !(financeAdmin || ownerCurrencyRpcReady);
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
      escapeHTML(displayCurrencyName({currency_code:account.currency_code,name:account.currency_name})) + '</strong><small>' +
      escapeHTML(displayCurrencyCode(account.currency_code)) + ' · ' + escapeHTML(account.account_status) +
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
        escapeHTML(displayCurrencyCode(item.currency_code)) + ' · ' +
        escapeHTML(statuses[item.transaction_status] || item.transaction_status || 'Статус неизвестен') +
        '</small></div><b class="rim-finance-transaction-amount">' +
        escapeHTML(amountLabel) + '</b></article>';
    }).join('');
  };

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
        '</b><small>' + escapeHTML(displayCurrencyCode(item.base_currency_code)+'/'+displayCurrencyCode(item.quote_currency_code)) + ' · ' +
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
    marketsCache = (marketResult.value || []).filter(market =>
      !['RUB','RUB-RIM'].includes(String(market.base_currency_code ?? '').toUpperCase()) &&
      !['RUB','RUB-RIM'].includes(String(market.quote_currency_code ?? '').toUpperCase())
    );
    const select = overlay.querySelector('[data-exchange-market]');
    const preferred = activeMarketId || select.value;
    select.innerHTML = marketsCache.map(item => '<option value="' + escapeHTML(item.market_id) + '">' +
      escapeHTML(displayCurrencyCode(item.base_currency_code) + '/' + displayCurrencyCode(item.quote_currency_code)) + '</option>').join('');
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
    price.placeholder = 'Цена в ' + displayCurrencyCode(market.quote_currency_code) + ' за 1 ' + displayCurrencyCode(market.base_currency_code);
    quantity.placeholder = 'Количество ' + displayCurrencyCode(market.base_currency_code);
    overlay.querySelector('[data-exchange-submit]').disabled = market.market_status !== 'active';
  }
  function renderSecurityCashflows(cashflows,obligations) {
    const target=overlay?.querySelector('[data-security-cashflows]');
    const rows=Array.isArray(cashflows)?cashflows:[];
    const statusLabels={scheduled:'Запланировано',awaiting_funding:'Ожидает пополнения эмитентом',paid:'Выплачено'};
    const typeLabels={coupon:'Купон',redemption:'Погашение номинала'};
    if(target)target.innerHTML=rows.length?rows.slice(0,30).map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.amount_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const due=item.due_at?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.due_at)):'—';
      return '<article class="rim-security-order"><strong>'+escapeHTML(item.symbol+' · '+(typeLabels[item.cashflow_type]||item.cashflow_type))+
        '</strong><b>'+escapeHTML(amount)+'</b><small>'+escapeHTML(due)+' · '+escapeHTML(statusLabels[item.status]||item.status)+
        ' · '+escapeHTML(item.quantity_units)+' шт.</small></article>';
    }).join(''):'<div class="rim-finance-empty">Начислений по облигациям пока нет. Они появятся после даты фиксации держателей.</div>';
    const panel=overlay?.querySelector('[data-security-admin-bond-obligations]');
    const adminTarget=overlay?.querySelector('[data-security-admin-bond-obligations-list]');
    if(!panel||!adminTarget)return;
    if(!Array.isArray(obligations)){panel.hidden=true;return;}
    panel.hidden=false;
    adminTarget.innerHTML=obligations.length?obligations.slice(0,40).map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.total_amount_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const due=item.due_at?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.due_at)):'—';
      return '<article class="rim-security-order"><strong>'+escapeHTML(item.symbol+' · '+(item.obligation_type==='coupon'?'Купон':'Погашение'))+
        '</strong><b>'+escapeHTML(amount)+'</b><small>'+escapeHTML(due)+' · '+escapeHTML(statusLabels[item.status]||item.status)+
        ' · попыток: '+escapeHTML(item.attempt_count)+'</small></article>';
    }).join(''):'<div class="rim-finance-empty">Открытых обязательств нет.</div>';
  }

  function renderSecurityWorkspace(market,snapshot,positions,orders) {
    const quote=overlay?.querySelector('[data-security-quote]');
    const last=overlay?.querySelector('[data-security-last-price]');
    const quoteTime=overlay?.querySelector('[data-security-quote-time]');
    if(last)last.textContent=money(snapshot.last_price_minor_units,market.currency_fraction_digits,market.currency_symbol);
    const instrumentMeta=overlay?.querySelector('[data-security-instrument-meta]');
    if(instrumentMeta){
      if(market.instrument_type==='bond'){
        const rate=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(market.coupon_rate_bps||0)/100);
        const maturity=market.maturity_at?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(market.maturity_at)):'не задано';
        instrumentMeta.textContent='Облигация · купон '+rate+'% · период '+market.coupon_period_days+' дн. · погашение '+maturity+' · купоны ACT/365 и номинал выплачиваются через внутренний Ledger; при нехватке средств эмитента выплата ожидает пополнения';
      }else instrumentMeta.textContent='Акция канала · обыкновенная доля без обещанной доходности';
    }
    if(quoteTime)quoteTime.textContent=snapshot.last_trade_at
      ? 'Последняя сделка · '+new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(new Date(snapshot.last_trade_at))
      : 'Начальная цена выпуска · сделок пока нет';
    const count=value=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(BigInt(String(value??'0')));
    const book=overlay?.querySelector('[data-security-book]');
    if(book){
      const renderLevels=(items,descending)=>Array.isArray(items)&&items.length
        ?items.map(item=>'<div class="rim-exchange-level"><span>'+escapeHTML(money(item.price_minor_units,market.currency_fraction_digits,market.currency_symbol))+
          '</span><b>'+escapeHTML(count(item.quantity_units))+'</b><small>'+escapeHTML(item.order_count)+' заяв.</small></div>').join('')
        :'<div class="rim-finance-empty">Заявок на этой стороне пока нет.</div>';
      book.innerHTML='<div class="rim-exchange-book-grid"><section><h4>Продажа</h4>'+renderLevels(snapshot.asks,false)+
        '</section><section><h4>Покупка</h4>'+renderLevels(snapshot.bids,true)+'</section></div>';
    }
    const trades=overlay?.querySelector('[data-security-trades]');
    if(trades)trades.innerHTML=Array.isArray(snapshot.recent_trades)&&snapshot.recent_trades.length
      ?snapshot.recent_trades.slice(0,12).map(item=>'<div class="rim-exchange-level"><span>'+
        escapeHTML(money(item.price_minor_units,market.currency_fraction_digits,market.currency_symbol))+'</span><b>'+
        escapeHTML(count(item.quantity_units))+'</b><small>'+escapeHTML(new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date(item.created_at)))+
        '</small></div>').join('')
      :'<div class="rim-finance-empty">Сделок пока нет.</div>';
    const positionsTarget=overlay?.querySelector('[data-security-positions]');
    if(positionsTarget)positionsTarget.innerHTML=Array.isArray(positions)&&positions.length
      ?positions.slice(0,15).map(item=>'<article class="rim-security-position"><strong>'+escapeHTML(item.symbol+' · '+item.instrument_name)+
        '</strong><b>'+escapeHTML(count(item.quantity_units))+' шт.</b><small>'+escapeHTML(item.channel_title)+
        ' · доступно '+escapeHTML(count(item.available_units))+' · в резерве '+escapeHTML(count(item.reserved_units))+'</small></article>').join('')
      :'<div class="rim-finance-empty">Портфель пока пуст. Выпущенные или купленные бумаги появятся здесь.</div>';
    const ordersTarget=overlay?.querySelector('[data-security-orders]');
    if(ordersTarget)ordersTarget.innerHTML=Array.isArray(orders)&&orders.length
      ?orders.filter(item=>['open','partial'].includes(item.order_status)).slice(0,15).map(item=>
        '<article class="rim-security-order"><strong>'+escapeHTML(item.symbol+' · '+(item.side==='buy'?'Покупка':'Продажа'))+
        '</strong><b>'+escapeHTML(count(item.remaining_quantity_units))+' шт.</b><small>Цена '+
        escapeHTML(money(item.limit_price_minor_units,market.currency_fraction_digits,market.currency_symbol))+
        ' · исполнено '+escapeHTML(count(item.filled_quantity_units))+'</small><button type="button" data-security-cancel="'+
        escapeHTML(item.order_id)+'">Снять</button></article>').join('')
      :'<div class="rim-finance-empty">Активных заявок нет.</div>';
    const price=overlay?.querySelector('[data-security-price]');
    if(price)price.placeholder='Цена в '+displayCurrencyCode(market.currency_code)+' за 1 '+market.symbol;
  }

  function securityRpcMessage(error) {
    const code=String(error?.code||'');
    if(['PGRST202','42883','42P01'].includes(code))return 'Биржа ценных бумаг ещё не активирована на сервере. Торговля станет доступна после установки проверенной миграции.';
    if(code==='42501')return 'Недостаточно прав для этой операции с ценными бумагами.';
    return error?.message||'Ошибка сервера ценных бумаг.';
  }

  function disableSecurityActions() {
    for(const selector of ['[data-security-issue-submit]','[data-security-order-submit]']) {
      const button=overlay?.querySelector(selector);if(button)button.disabled=true;
    }
  }

  async function refreshSecurities({subscribe=true}={}) {
    if(!overlay)return;
    const bookTarget=overlay.querySelector('[data-security-book]');
    if(!securitiesService){
      if(bookTarget)bookTarget.innerHTML='<div class="rim-finance-empty">Сервер ценных бумаг недоступен. Торговля отключена.</div>';
      return;
    }
    const [marketsResult,channelsResult,positionsResult,ordersResult]=await Promise.all([
      securitiesService.getMarkets(),securitiesService.getMyChannels(),
      securitiesService.getMyPositions({limit:100}),securitiesService.getMyOrders({limit:100})
    ]);
    if(subscribe){
      const [cashflowsResult,obligationsResult]=await Promise.all([
        securitiesService.getMyBondCashflows({limit:50}),securitiesService.listAdminBondObligations({limit:100})
      ]);
      renderSecurityCashflows(cashflowsResult.ok?cashflowsResult.value||[]:[],obligationsResult.ok?obligationsResult.value:null);
    }
    if(!marketsResult.ok){disableSecurityActions();setStatus(securityRpcMessage(marketsResult.error),true);if(bookTarget)bookTarget.innerHTML='<div class="rim-finance-empty">Биржа временно недоступна.</div>';return;}
    if(!channelsResult.ok){disableSecurityActions();setStatus(securityRpcMessage(channelsResult.error),true);return;}
    if(!positionsResult.ok){disableSecurityActions();setStatus(securityRpcMessage(positionsResult.error),true);return;}
    if(!ordersResult.ok){disableSecurityActions();setStatus(securityRpcMessage(ordersResult.error),true);return;}
    securityMarketsCache=marketsResult.value||[];
    securityChannelsCache=channelsResult.value||[];
    const marketSelect=overlay.querySelector('[data-security-market]');
    const preferred=activeSecurityMarketId||marketSelect.value;
    marketSelect.innerHTML=securityMarketsCache.map(item=>'<option value="'+escapeHTML(item.market_id)+'">'+
      escapeHTML((item.instrument_type==='bond'?'Облигация':'Акция')+' '+item.symbol+' · '+item.channel_title+' · '+item.currency_code)+'</option>').join('');
    const channelSelect=overlay.querySelector('[data-security-channel]');
    const previousChannel=channelSelect.value;
    channelSelect.innerHTML=securityChannelsCache.map(item=>'<option value="'+escapeHTML(item.channel_id)+'">'+
      escapeHTML(item.channel_title)+'</option>').join('');
    if(securityChannelsCache.some(item=>item.channel_id===previousChannel))channelSelect.value=previousChannel;
    if(!securityChannelsCache.length)channelSelect.innerHTML='<option value="">Нет каналов, которыми вы владеете</option>';
    const issueButton=overlay.querySelector('[data-security-issue-submit]');
    if(issueButton)issueButton.disabled=!securityChannelsCache.length;
    if(!securityMarketsCache.length){
      activeSecurityMarketId=null;
      if(bookTarget)bookTarget.innerHTML='<div class="rim-finance-empty">Пока нет выпусков ценных бумаг. Владелец канала может создать первый выпуск ниже.</div>';
      overlay.querySelector('[data-security-trades]').innerHTML='<div class="rim-finance-empty">Сделок пока нет.</div>';
      overlay.querySelector('[data-security-positions]').innerHTML=positionsResult.value?.length
        ?'<div class="rim-finance-empty">Позиции загружены, но активные рынки отсутствуют.</div>'
        :'<div class="rim-finance-empty">Портфель пока пуст.</div>';
      overlay.querySelector('[data-security-orders]').innerHTML='<div class="rim-finance-empty">Активных заявок нет.</div>';
      overlay.querySelector('[data-security-last-price]').textContent='—';
      securityQuoteUnsubscribe?.();securityQuoteUnsubscribe=null;securitySubscribedMarketId=null;
      return;
    }
    activeSecurityMarketId=securityMarketsCache.some(item=>item.market_id===preferred)?preferred:securityMarketsCache[0].market_id;
    marketSelect.value=activeSecurityMarketId;
    const market=securityMarketsCache.find(item=>item.market_id===activeSecurityMarketId);
    const orderSubmit=overlay.querySelector('[data-security-order-submit]');
    if(orderSubmit)orderSubmit.disabled=market?.market_status!=='active';
    const snapshotResult=await securitiesService.getMarketSnapshot(activeSecurityMarketId,{depth:20});
    if(!snapshotResult.ok){disableSecurityActions();setStatus(securityRpcMessage(snapshotResult.error),true);return;}
    renderSecurityWorkspace(market,snapshotResult.value||{},positionsResult.value||[],ordersResult.value||[]);
    if(subscribe&&securitySubscribedMarketId!==activeSecurityMarketId){
      securityQuoteUnsubscribe?.();securityQuoteUnsubscribe=null;securitySubscribedMarketId=null;
      try{
        securityQuoteUnsubscribe=securitiesService.subscribeToQuotes(activeSecurityMarketId,()=>{
          if(activeExchangeView==='securities')void refreshSecurities({subscribe:false});
        });
        securitySubscribedMarketId=activeSecurityMarketId;
      }catch(error){setStatus('Realtime-котировки недоступны: '+(error?.message||String(error)),true);}
    }
  }

  function marketplaceRpcMessage(error) {
    const code=String(error?.code||'');
    if(['PGRST202','42883','42P01'].includes(code))return 'Сервер RIM Маркета пока не активирован. Нужны проверенные миграции каталога и escrow/disputes.';
    if(code==='42501')return 'Для этой операции нет необходимых прав продавца или модератора.';
    return error?.message||'Ошибка сервера RIM Маркета.';
  }

  function renderMarketplaceProducts(products) {
    const target=overlay?.querySelector('[data-market-products]');
    if(!target)return;
    const items=Array.isArray(products)?products:[];
    target.innerHTML=items.length?'<div class="rim-market-product-grid">'+items.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const image=Array.isArray(item.images)?item.images[0]:'';
      const price=money(item.price_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      return '<article class="rim-market-product-card" data-market-product-card="'+escapeHTML(item.product_id)+'">'+
        '<img src="'+escapeHTML(image)+'" alt="'+escapeHTML(item.name)+'" loading="lazy"><div class="rim-market-product-copy">'+
        '<small>'+escapeHTML(item.category)+' · '+escapeHTML(item.seller_name)+'</small><h4>'+escapeHTML(item.name)+'</h4>'+
        '<p>'+escapeHTML(item.description)+'</p><strong>'+escapeHTML(price)+'</strong>'+
        '<small>В наличии: '+escapeHTML(item.stock_quantity)+'</small>'+
        '<div class="rim-market-buy-row"><input data-market-quantity type="number" min="1" max="'+escapeHTML(item.stock_quantity)+'" value="1" aria-label="Количество">'+
        '<button type="button" data-market-buy data-product-id="'+escapeHTML(item.product_id)+'">Купить</button></div></div></article>';
    }).join('')+'</div>':'<div class="rim-finance-empty">Подходящих товаров пока нет. Попробуйте изменить поиск или вернитесь позже.</div>';
  }

  function renderMarketplaceOrders(orders) {
    const target=overlay?.querySelector('[data-market-orders]');if(!target)return;
    const userId=String(getUser?.()?.id||''),items=Array.isArray(orders)?orders:[];
    const labels={escrowed:'Средства зарезервированы',shipped:'Отправлен · ожидает подтверждения',disputed:'Спор на рассмотрении',completed:'Завершён',refunded:'Возврат выполнен',cancelled:'Отменён'};
    target.innerHTML=items.length?items.slice(0,12).map(order=>{
      const buyer=String(order.buyer_user_id)===userId,role=buyer?'Покупка':'Продажа',state=labels[order.status]||order.status;
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(order.currency_code).toUpperCase());
      const amount=escapeHTML(money(order.total_minor_units,currency?.fraction_digits??2,currency?.symbol??order.currency_code));
      const dispute=order.dispute_id?'<small>Спор: '+escapeHTML(order.dispute_status||'открыт')+'</small>':'';
      const cancel=buyer&&order.status==='escrowed'?'<button type="button" data-market-cancel="'+escapeHTML(order.order_id)+'">Отменить заказ</button>':'';
      const ship=!buyer&&order.status==='escrowed'?'<button type="button" data-market-ship="'+escapeHTML(order.order_id)+'">Отметить отправку</button>':'';
      const complete=buyer&&order.status==='shipped'?'<button type="button" data-market-complete="'+escapeHTML(order.order_id)+'">Подтвердить получение</button>':'';
      const disputeForm=buyer&&['escrowed','shipped'].includes(order.status)&&!order.dispute_id?'<details><summary>Открыть спор</summary><form data-market-dispute-form data-order-id="'+escapeHTML(order.order_id)+'"><label>Причина<select name="reasonCode" required><option value="not_received">Не получил заказ</option><option value="damaged">Товар повреждён</option><option value="not_as_described">Не соответствует описанию</option><option value="wrong_item">Получен другой товар</option><option value="seller_unresponsive">Продавец не отвечает</option><option value="other">Другая причина</option></select></label><label>Описание<textarea name="details" minlength="10" maxlength="3000" required></textarea></label><button type="submit">Отправить спор</button></form></details>':'';
      const response=!buyer&&order.status==='disputed'&&order.dispute_id?'<form data-market-dispute-response data-dispute-id="'+escapeHTML(order.dispute_id)+'"><label>Ответ продавца<textarea name="response" minlength="5" maxlength="3000" required></textarea></label><button type="submit">Отправить ответ</button></form>':'';
      return '<article class="rim-market-order"><strong>'+escapeHTML(order.product_name)+'</strong><small>'+role+' · '+state+' · '+escapeHTML(order.quantity)+' шт.</small><b>'+amount+'</b>'+dispute+cancel+ship+complete+disputeForm+response+'</article>';
    }).join(''):'<div class="rim-finance-empty">Заказов пока нет.</div>';
  }

  function renderMarketplaceModeration(sellers,products,disputes=[]) {
    const panel=overlay?.querySelector('[data-market-admin]'),sellerTarget=overlay?.querySelector('[data-market-admin-sellers]'),
      productTarget=overlay?.querySelector('[data-market-admin-products]'),disputeTarget=overlay?.querySelector('[data-market-admin-disputes]');
    if(!panel||!sellerTarget||!productTarget||!disputeTarget)return;panel.hidden=false;
    const sellerRows=Array.isArray(sellers)?sellers:[],productRows=Array.isArray(products)?products:[],disputeRows=Array.isArray(disputes)?disputes:[];
    sellerTarget.innerHTML=sellerRows.length?sellerRows.map(item=>'<article class="rim-market-order"><strong>'+escapeHTML(item.display_name)+'</strong><small>'+escapeHTML(item.about||'')+'</small><button type="button" data-market-seller-review="'+escapeHTML(item.seller_id)+'" data-review-status="active">Одобрить продавца</button></article>').join(''):'<div class="rim-finance-empty">Новых заявок продавцов нет.</div>';
    productTarget.innerHTML=productRows.length?productRows.map(item=>'<article class="rim-market-order"><strong>'+escapeHTML(item.name)+'</strong><small>'+escapeHTML(item.seller_name)+' · '+escapeHTML(item.category)+' · '+escapeHTML(item.stock_quantity)+' шт.</small><p>'+escapeHTML(item.description)+'</p><div class="rim-market-admin-actions"><button type="button" data-market-product-review="'+escapeHTML(item.product_id)+'" data-review-status="active">Одобрить</button><button type="button" data-market-product-review="'+escapeHTML(item.product_id)+'" data-review-status="rejected">Отклонить</button></div></article>').join(''):'<div class="rim-finance-empty">Черновиков на модерации нет.</div>';
    disputeTarget.innerHTML=disputeRows.length?disputeRows.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase()),amount=money(item.total_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const release=item.shipped_at?'<button type="button" data-market-dispute-resolve="'+escapeHTML(item.dispute_id)+'" data-resolution="release_to_seller">Перечислить продавцу</button>':'';
      return '<article class="rim-market-order"><strong>'+escapeHTML(item.product_name)+'</strong><small>'+escapeHTML(item.reason_code)+' · '+escapeHTML(amount)+'</small><p>'+escapeHTML(item.details)+'</p>'+
      (item.seller_response?'<p><b>Ответ продавца:</b> '+escapeHTML(item.seller_response)+'</p>':'<small>Ответ продавца пока не поступил.</small>')+
      '<label>Основание решения<textarea data-market-resolution-note="'+escapeHTML(item.dispute_id)+'" minlength="5" maxlength="1000" required></textarea></label>'+
      '<div class="rim-market-admin-actions"><button type="button" data-market-dispute-resolve="'+escapeHTML(item.dispute_id)+'" data-resolution="refund_buyer">Вернуть средства покупателю</button>'+release+'</div></article>';
    }).join(''):'<div class="rim-finance-empty">Открытых споров нет.</div>';
  }

  function renderUsernameMarketListings(items) {
    const target=overlay?.querySelector('[data-username-market-listings]');
    if(!target)return;
    const rows=Array.isArray(items)?items:[];
    target.innerHTML=rows.length?rows.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.price_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      const seller=item.is_platform_listing?'Платформенный резерв':(item.seller_display_name||item.seller_username||'Пользователь RIM');
      return '<article class="rim-market-order rim-username-listing" data-username-market-card="'+escapeHTML(item.listing_id)+'">'+
        '<div><small>'+escapeHTML(seller)+'</small><h4>@'+escapeHTML(item.handle)+'</h4>'+
        '<small>Срок размещения до '+escapeHTML(new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.expires_at)))+'</small></div>'+
        '<strong>'+escapeHTML(amount)+'</strong><button type="button" data-username-market-buy="'+escapeHTML(item.listing_id)+'">Купить имя</button></article>';
    }).join(''):'<div class="rim-finance-empty">Подходящих имён нет. Проверьте написание или попробуйте другую валюту.</div>';
  }

  function renderUsernameMarketMyListings(items) {
    const target=overlay?.querySelector('[data-username-market-my-listings]');
    if(!target)return;
    const rows=Array.isArray(items)?items:[];
    target.innerHTML=rows.length?rows.map(item=>{
      const currency=currenciesCache.find(value=>String(value.currency_code).toUpperCase()===String(item.currency_code).toUpperCase());
      const amount=money(item.price_minor_units,currency?.fraction_digits??2,currency?.symbol??item.currency_code);
      return '<article class="rim-market-order rim-username-listing"><div><strong>@'+escapeHTML(item.handle)+'</strong>'+
        '<small>До '+escapeHTML(new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium'}).format(new Date(item.expires_at)))+'</small></div>'+
        '<b>'+escapeHTML(amount)+'</b><button type="button" data-username-market-cancel="'+escapeHTML(item.listing_id)+'">Снять с продажи</button></article>';
    }).join(''):'<div class="rim-finance-empty">У вас пока нет активных объявлений.</div>';
  }

  async function refreshUsernameMarket() {
    const target=overlay?.querySelector('[data-username-market-listings]');
    if(!usernameMarketService){if(target)target.textContent='Supabase RPC недоступен. Биржа имён отключена.';return;}
    const [listings,mine,admin]=await Promise.all([
      usernameMarketService.listListings({query:usernameMarketQuery,currencyCode:usernameMarketCurrency,limit:60}),
      usernameMarketService.listMyListings({limit:50}),
      usernameMarketService.canAdmin()
    ]);
    if(!listings.ok){if(target)target.textContent=marketplaceRpcMessage(listings.error);setStatus(marketplaceRpcMessage(listings.error),true);return;}
    renderUsernameMarketListings(listings.value||[]);
    if(mine.ok)renderUsernameMarketMyListings(mine.value||[]);
    else {const my=overlay?.querySelector('[data-username-market-my-listings]');if(my)my.textContent=marketplaceRpcMessage(mine.error);}
    const adminForm=overlay?.querySelector('[data-username-market-admin-form]');
    if(adminForm)adminForm.hidden=!(admin.ok&&admin.value===true);
  }

  async function refreshMarketplace() {
    const productsTarget=overlay?.querySelector('[data-market-products]');
    if(!marketplaceService){if(productsTarget)productsTarget.textContent='Supabase RPC недоступен. Каталог отключён.';return;}
    const [products,orders]=await Promise.all([
      marketplaceService.listProducts({query:marketplaceQuery,category:marketplaceCategory,limit:60,offset:0}),
      marketplaceService.getMyOrders({limit:50})
    ]);
    if(!products.ok){if(productsTarget)productsTarget.textContent=marketplaceRpcMessage(products.error);setStatus(marketplaceRpcMessage(products.error),true);return;}
    marketplaceProductsCache=products.value||[];
    renderMarketplaceProducts(marketplaceProductsCache);
    if(orders.ok)renderMarketplaceOrders(orders.value||[]);
    else {const target=overlay?.querySelector('[data-market-orders]');if(target)target.textContent=marketplaceRpcMessage(orders.error);}
    const [pendingSellers,pendingProducts,pendingDisputes]=await Promise.all([
      marketplaceService.listPendingSellers({limit:50}),marketplaceService.listPendingProducts({limit:50}),marketplaceService.listDisputes({limit:50})
    ]);
    if(pendingSellers.ok&&pendingProducts.ok&&pendingDisputes.ok)renderMarketplaceModeration(pendingSellers.value||[],pendingProducts.value||[],pendingDisputes.value||[]);
    else {const admin=overlay?.querySelector('[data-market-admin]');if(admin)admin.hidden=true;}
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
    const availableBanks = banks.filter(bank =>
      (bank.status || bank.bank_status) === 'active' ||
      myBanksCache.some(mine => mine.bank_id === bank.bank_id) ||
      adminBanksCache.some(admin => admin.bank_id === bank.bank_id)
    );
    const previous = activeBankId || select.value;
    select.innerHTML = availableBanks.map(bank => '<option value="' + escapeHTML(bank.bank_id) + '">' +
      escapeHTML(bank.name + ' · ' + (bank.member_role || bank.status || bank.bank_status || 'банк')) + '</option>').join('');
    activeBankId = availableBanks.some(bank => bank.bank_id === previous) ? previous : (availableBanks[0]?.bank_id || null);
    if (activeBankId) select.value = activeBankId;
    else select.innerHTML = '<option value="">Нет банков под вашим управлением</option>';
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
    const bankIsActive = (selectedBank?.bank_status || selectedBank?.status) === 'active';
    const management = overlay.querySelector('[data-bank-product-management]');
    if (management) management.hidden = !canManageDeposits && !canManageLoans;
    const depositCreateForm = management?.querySelector('[data-bank-deposit-create]');
    const loanCreateForm = management?.querySelector('[data-bank-loan-create]');
    if (depositCreateForm) depositCreateForm.hidden = !canManageDeposits;
    if (loanCreateForm) loanCreateForm.hidden = !canManageLoans;
    const bankCreateForm = overlay.querySelector('[data-finance-bank-create]');
    if (bankCreateForm) bankCreateForm.hidden = !!role;
    const rate = value => (Number(value || 0) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
    const statusAction = (item, type) => {
      const canManage = type === 'loan' ? canManageLoans : canManageDeposits;
      if (!canManage || item.product_status === 'retired') return '';
      const next = item.product_status === 'active' ? 'paused' : 'active';
      const label = next === 'active' ? 'Опубликовать' : 'Приостановить';
      const disabled = next === 'active' && !bankIsActive ? ' disabled title="Банк должен иметь статус «Действует»"' : '';
      return '<button type="button" data-bank-product-status data-product-type="' + type +
        '" data-product-id="' + escapeHTML(item.product_id) + '" data-next-status="' + next + '"' + disabled + '>' +
        label + '</button>';
    };
    depositTarget.innerHTML = depositProductsCache.length ? depositProductsCache.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(displayCurrencyCode(item.currency_code) + ' · ' + item.product_status) + '</small></div>' +
      (item.early_repayment_allowed ? '<div class="rim-finance-account-meta">Условия устарели: продукт обещает досрочное погашение, которое текущий расчётный модуль не поддерживает.</div>' : '') +
      '<div class="rim-finance-balance">' + escapeHTML(rate(item.annual_rate_basis_points)) + ' годовых</div>' +
      '<div class="rim-finance-account-meta">Срок: ' + escapeHTML(item.term_days) + ' дн. · ' +
      escapeHTML(money(item.minimum_principal_minor_units,item.fraction_digits,item.currency_code)) + ' — ' +
      escapeHTML(money(item.maximum_principal_minor_units,item.fraction_digits,item.currency_code)) +
      ' · Начисление: ' + escapeHTML(item.compounding === 'daily' ? 'ежедневное' : 'простое') + '</div>' +
      statusAction(item,'deposit') + '</article>'
    ).join('') : '<div class="rim-finance-empty">Банк пока не создал депозитные продукты.</div>';
    loanTarget.innerHTML = loanProductsCache.length ? loanProductsCache.map(item =>
      '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
      '</strong><small>' + escapeHTML(displayCurrencyCode(item.currency_code) + ' · ' + item.product_status) + '</small></div>' +
      '<div class="rim-finance-balance">' + escapeHTML(rate(item.annual_rate_basis_points)) + ' годовых</div>' +
      '<div class="rim-finance-account-meta">Срок: ' + escapeHTML(item.term_months) + ' мес. · ' +
      escapeHTML(money(item.minimum_principal_minor_units,item.fraction_digits,item.currency_code)) + ' — ' +
      escapeHTML(money(item.maximum_principal_minor_units,item.fraction_digits,item.currency_code)) +
      ' · Погашение: ' + escapeHTML(item.repayment_method === 'equal_principal' ? 'равными долями' : 'аннуитет') + '</div>' +
      statusAction(item,'loan') + '</article>'
    ).join('') : '<div class="rim-finance-empty">Банк пока не создал кредитные продукты.</div>';
    const depositSelect = overlay.querySelector('[data-deposit-preview-product]');
    const loanSelect = overlay.querySelector('[data-loan-preview-product]');
    const activeDeposits = depositProductsCache.filter(item => item.product_status === 'active');
    const activeLoans = loanProductsCache.filter(item => item.product_status === 'active' && item.early_repayment_allowed !== true);
    const unsupportedLegacyLoans = loanProductsCache.filter(item => item.product_status === 'active' && item.early_repayment_allowed === true);
    const depositOptions = activeDeposits.map(item => '<option value="' + escapeHTML(item.product_id) + '">' +
      escapeHTML(item.product_name + ' · ' + displayCurrencyCode(item.currency_code)) + '</option>').join('');
    const loanOptions = activeLoans.map(item => '<option value="' + escapeHTML(item.product_id) + '">' +
      escapeHTML(item.product_name + ' · ' + displayCurrencyCode(item.currency_code)) + '</option>').join('');
    depositSelect.innerHTML = depositOptions;
    loanSelect.innerHTML = loanOptions;
    const depositContractSelect = overlay.querySelector('[data-deposit-contract-product]');
    const loanContractSelect = overlay.querySelector('[data-loan-contract-product]');
    if (depositContractSelect) depositContractSelect.innerHTML = depositOptions;
    if (loanContractSelect) loanContractSelect.innerHTML = loanOptions;
    const depositOpenButton = overlay.querySelector('[data-deposit-open-submit]');
    const loanApplyButton = overlay.querySelector('[data-loan-apply-submit]');
    if (depositOpenButton) depositOpenButton.disabled = !activeDeposits.length;
    if (loanApplyButton) loanApplyButton.disabled = !activeLoans.length;
    depositSelect.disabled = !activeDeposits.length;
    if (!activeLoans.length && unsupportedLegacyLoans.length) loanSelect.innerHTML = '<option value="">Активные продукты требуют неподдерживаемого досрочного погашения</option>';
    loanSelect.disabled = !activeLoans.length;
    overlay.querySelector('[data-deposit-preview-submit]').disabled = !activeDeposits.length;
    overlay.querySelector('[data-loan-preview-submit]').disabled = !activeLoans.length;
    if (!activeLoans.length && unsupportedLegacyLoans.length) overlay.querySelector('[data-loan-preview-result]').textContent = 'В каталоге есть старые кредитные продукты с обещанием досрочного погашения. Они не включены в калькулятор до обновления условий.';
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
    const renderRows = installments => installments.map(item =>
      '<tr><td>' + escapeHTML(item.sequence) + '</td><td>' + escapeHTML(new Intl.DateTimeFormat('ru-RU').format(new Date(item.dueAt))) +
      '</td><td>' + escapeHTML(money(item.principalMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.interestMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.totalMinorUnits,product.fraction_digits,product.currency_code)) +
      '</td><td>' + escapeHTML(money(item.remainingPrincipalMinorUnits,product.fraction_digits,product.currency_code)) + '</td></tr>'
    ).join('');
    const tableHead = '<table class="rim-finance-schedule"><thead><tr><th>№</th><th>Дата</th><th>Основной долг</th><th>Проценты</th><th>Платёж</th><th>Остаток долга</th></tr></thead><tbody>';
    const previewRows = renderRows(schedule.installments.slice(0, 12));
    const fullRows = renderRows(schedule.installments);
    overlay.querySelector('[data-loan-preview-result]').innerHTML =
      '<strong>Расчёт графика · ' + escapeHTML(schedule.actualTermMonths) + ' месяцев</strong>' +
      '<div class="rim-finance-balance">' + escapeHTML(money(schedule.totalRepaymentMinorUnits,product.fraction_digits,product.currency_code)) + '</div>' +
      '<div class="rim-finance-account-meta">К получению после комиссии: ' + escapeHTML(money(schedule.netDisbursementMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Первый платёж: ' + escapeHTML(money(schedule.installments[0]?.totalMinorUnits ?? 0n,product.fraction_digits,product.currency_code)) +
      ' · Всего процентов: ' + escapeHTML(money(schedule.totalInterestMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Комиссия выдачи: ' + escapeHTML(money(schedule.originationFeeMinorUnits,product.fraction_digits,product.currency_code)) +
      ' · Полная стоимость кредита: ' + escapeHTML(money(schedule.totalBorrowingCostMinorUnits,product.fraction_digits,product.currency_code)) +
      (schedule.scheduledPaymentMinorUnits == null ? '' : ' · Плановый аннуитетный платёж: ' + escapeHTML(money(schedule.scheduledPaymentMinorUnits,product.fraction_digits,product.currency_code))) +
      '</div><div class="rim-finance-table-wrap">' + tableHead + previewRows + '</tbody></table></div>' +
      (schedule.installments.length > 12
        ? '<details class="rim-finance-full-schedule"><summary>Показать весь график · ' + escapeHTML(schedule.installments.length) + ' платежей</summary><div class="rim-finance-table-wrap">' + tableHead + fullRows + '</tbody></table></div></details>'
        : '') +
      '<small>Расчётная модель по условиям продукта. Не является одобрением кредита или договором; выдача и погашение договоров пока отключены.</small>';
  }

  function renderMyBankContracts(deposits, applications, loans) {
    const depositTarget = overlay?.querySelector('[data-bank-my-deposits]');
    const applicationTarget = overlay?.querySelector('[data-bank-my-applications]');
    const loanTarget = overlay?.querySelector('[data-bank-my-loans]');
    const depositRows = Array.isArray(deposits) ? deposits : [];
    const applicationRows = Array.isArray(applications) ? applications : [];
    const loanRows = Array.isArray(loans) ? loans : [];
    bankLoansCache = loanRows;
    if (depositTarget) depositTarget.innerHTML = depositRows.length ? depositRows.map(item => {
      const status = { active:'Действует', closed:'Закрыт' }[item.status] || item.status;
      const maturity = item.maturity_at ? new Date(item.maturity_at).toLocaleString('ru-RU') : '—';
      const close = item.status === 'active'
        ? '<button type="button" data-bank-deposit-close="' + escapeHTML(item.contract_id) + '">Закрыть вклад</button>'
        : '';
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(item.bank_name) + ' · ' + escapeHTML(status) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Срок до: ' + escapeHTML(maturity) +
        ' · Начисленные проценты: ' + escapeHTML(money(item.accrued_interest_minor_units,item.fraction_digits,item.currency_code)) +
        '</div>' + close + '</article>';
    }).join('') : '<div class="rim-finance-empty">Открытых вкладов пока нет.</div>';
    if (applicationTarget) applicationTarget.innerHTML = applicationRows.length ? applicationRows.map(item => {
      const status = { pending:'На рассмотрении', approved:'Одобрена', declined:'Отклонена' }[item.application_status] || item.application_status;
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(item.bank_name) + ' · ' + escapeHTML(status) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.requested_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Первый платёж: ' + escapeHTML(item.first_due_at || '—') +
        (item.review_note ? ' · Комментарий банка: ' + escapeHTML(item.review_note) : '') + '</div></article>';
    }).join('') : '<div class="rim-finance-empty">Заявок на кредит пока нет.</div>';
    if (loanTarget) loanTarget.innerHTML = loanRows.length ? loanRows.map(item => {
      const status = { active:'Действует', paid:'Погашен', defaulted:'Просрочен' }[item.loan_status] || item.loan_status;
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(item.bank_name) + ' · ' + escapeHTML(status) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.outstanding_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Первоначальная сумма: ' + escapeHTML(money(item.original_principal_minor_units,item.fraction_digits,item.currency_code)) +
        ' · Проценты по графику: ' + escapeHTML(money(item.total_interest_minor_units,item.fraction_digits,item.currency_code)) +
        ' · Первый платёж: ' + escapeHTML(item.first_due_at || '—') + '</div>' +
        '<button type="button" data-bank-loan-schedule="' + escapeHTML(item.contract_id) + '">Показать график платежей</button>' +
        '<div data-bank-loan-schedule-output="' + escapeHTML(item.contract_id) + '" class="rim-finance-empty" hidden></div></article>';
    }).join('') : '<div class="rim-finance-empty">Кредитных договоров пока нет.</div>';
  }

  function renderBankLoanApplications(rows) {
    const target = overlay?.querySelector('[data-bank-loan-applications]');
    if (!target) return;
    if (!Array.isArray(rows) || !rows.length) {
      target.innerHTML = '<div class="rim-finance-empty">Новых заявок на кредит нет.</div>';
      return;
    }
    const bank = myBanksCache.find(item => item.bank_id === activeBankId);
    const canReview = ['owner','chair','director','credit_manager'].includes(bank?.member_role);
    const currentUserId = getUser?.()?.id;
    target.innerHTML = rows.map(item => {
      const status = { pending:'Ожидает решения', approved:'Одобрена', declined:'Отклонена' }[item.application_status] || item.application_status;
      const actions = canReview && item.application_status === 'pending' && item.applicant_user_id !== currentUserId
        ? '<div class="rim-finance-request-actions"><button type="button" data-bank-loan-review="' + escapeHTML(item.application_id) + '" data-review-decision="approve">Одобрить и выдать</button><button type="button" data-bank-loan-review="' + escapeHTML(item.application_id) + '" data-review-decision="decline">Отклонить</button></div>'
        : '';
      return '<article class="rim-finance-account"><div><strong>' + escapeHTML(item.product_name) +
        '</strong><small>' + escapeHTML(status) + ' · ' + escapeHTML(item.applicant_user_id) + '</small></div>' +
        '<div class="rim-finance-balance">' + escapeHTML(money(item.requested_principal_minor_units,item.fraction_digits,item.currency_code)) + '</div>' +
        '<div class="rim-finance-account-meta">Первый платёж: ' + escapeHTML(item.first_due_at || '—') +
        (item.review_note ? ' · ' + escapeHTML(item.review_note) : '') + '</div>' + actions + '</article>';
    }).join('');
  }

  async function refreshBankContracts() {
    if (!overlay || !bankingService) return;
    const [deposits, applications, loans] = await Promise.all([
      bankingService.listMyDeposits(),
      bankingService.listMyLoanApplications(),
      bankingService.listMyLoans()
    ]);
    if (deposits.ok && applications.ok && loans.ok) {
      const loanRows = Array.isArray(loans.value) ? loans.value : [];
      bankLoanInstallmentsCache.clear();
      const schedules = await Promise.all(loanRows.map(async item => ({
        contractId:item.contract_id, result:await bankingService.listLoanInstallments(item.contract_id)
      })));
      for (const schedule of schedules) {
        if (schedule.result.ok) bankLoanInstallmentsCache.set(schedule.contractId,Array.isArray(schedule.result.value) ? schedule.result.value : []);
        else setStatus('Не удалось загрузить график кредита: ' + (schedule.result.error?.message || 'RPC error'),true);
      }
      renderMyBankContracts(deposits.value || [], applications.value || [], loanRows);
    } else {
      const error = [deposits,applications,loans].find(result => !result.ok)?.error;
      setStatus('Не удалось загрузить банковские договоры: ' + (error?.message || 'RPC error'), true);
    }
    const reviewTarget = overlay.querySelector('[data-bank-loan-applications]');
    const selectedBank = myBanksCache.find(item => item.bank_id === activeBankId);
    if (!activeBankId || !['owner','chair','director','credit_manager','analyst','auditor'].includes(selectedBank?.member_role)) {
      if (reviewTarget) reviewTarget.innerHTML = '<div class="rim-finance-empty">Очередь доступна сотрудникам выбранного банка с соответствующими полномочиями.</div>';
      return;
    }
    const queue = await bankingService.listLoanApplications(activeBankId);
    if (queue.ok) renderBankLoanApplications(queue.value || []);
    else if (reviewTarget) reviewTarget.textContent = 'Не удалось загрузить заявки банка: ' + (queue.error?.message || 'RPC error');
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
  }

  function renderCashRequests(rows, target, admin = false) {
    if (!target) return;
    if (!Array.isArray(rows) || !rows.length) {
      target.innerHTML = '<div class="rim-finance-empty">Заявок пока нет.</div>';
      return;
    }
    const statuses = { pending:'Ожидает проверки', rejected:'Отклонена', settled:'Исполнена' };
    target.innerHTML = rows.map(item => {
      const currency = currenciesCache.find(c => c.currency_code === item.currency_code);
      const amount = money(item.amount_minor_units, currency?.fraction_digits ?? 2, currency?.symbol ?? item.currency_code);
      const direction = item.direction === 'deposit' ? 'Пополнение' : 'Вывод';
      const details = admin ? '<small class="rim-finance-request-details">' + escapeHTML(item.method === 'phone_transfer' ? 'Телефонный перевод' : 'Банковский перевод') + ' · ' + escapeHTML(item.payout_details || '') + '</small><small>Пользователь: ' + escapeHTML(item.user_id) + '</small>' : '';
      const actions = admin && item.status === 'pending'
        ? '<div class="rim-finance-request-actions"><button type="button" data-cash-review="settle" data-cash-request-id="' + escapeHTML(item.request_id) + '">Подтвердить исполнение</button><button type="button" data-cash-review="reject" data-cash-request-id="' + escapeHTML(item.request_id) + '">Отклонить</button></div>'
        : '';
      return '<article class="rim-finance-cash-request"><div><strong>' + direction + ' · ' + escapeHTML(amount) + '</strong><small>' + escapeHTML(statuses[item.status] || item.status) + ' · ' + escapeHTML(new Date(item.created_at).toLocaleString('ru-RU')) + '</small>' + details + (item.admin_note ? '<small>Комментарий: ' + escapeHTML(item.admin_note) + '</small>' : '') + '</div>' + actions + '</article>';
    }).join('');
  }

  async function notifyFinancialAdmins(requestId) {
    if (!requestId || typeof client?.functions?.invoke !== 'function') return false;
    try {
      const { data, error } = await client.functions.invoke('rim-push', {
        body: { action: 'send_financial_request', request_id: requestId }
      });
      if (error || data?.error) {
        setStatus('Заявка сохранена. Push-уведомление не доставлено; заявка доступна в административной очереди.', true);
        return false;
      }
      if (!Number(data?.sent)) {
        setStatus('Заявка сохранена. Push не отправлен (нет активных подписок или push не настроен); заявка находится в административной очереди.');
        return false;
      }
      setStatus('Заявка сохранена. Администратор получил push-уведомление.');
      return true;
    } catch (error) {
      setStatus('Заявка сохранена. Не удалось отправить push-уведомление: ' + (error?.message || String(error)), true);
      return false;
    }
  }

  async function refreshCashRequests() {
    if (!overlay || !service) return;
    const [instructions, mine, admin] = await Promise.all([
      service.getPaymentInstructions(),
      service.getMyCashRequests({ limit: 30 }),
      service.adminListCashRequests({ status: 'pending', limit: 100 })
    ]);
    const instructionTarget = overlay.querySelector('[data-finance-payment-instructions]');
    if (instructionTarget) {
      instructionTarget.innerHTML = instructions.ok && instructions.value.length
        ? instructions.value.map(item => '<div class="rim-finance-payment-instruction"><strong>' + escapeHTML(item.recipient_label) + ' · ' + escapeHTML(displayCurrencyCode(item.currency_code)) + '</strong><small>' + escapeHTML(item.method === 'phone_transfer' ? 'Перевод по телефону' : 'Банковский перевод') + '</small><p>' + escapeHTML(item.details) + '</p></div>').join('')
        : '<div class="rim-finance-empty">Реквизиты администратора пока не настроены.</div>';
    }
    if (mine.ok) renderCashRequests(mine.value, overlay.querySelector('[data-finance-my-cash-requests]'));
    else if (overlay.querySelector('[data-finance-my-cash-requests]')) overlay.querySelector('[data-finance-my-cash-requests]').textContent = 'Не удалось загрузить заявки: ' + (mine.error?.message || 'RPC error');
    financeAdmin = !!admin.ok;
    const adminTarget = overlay.querySelector('[data-finance-admin-cash-requests]');
    const adminInstructionForm = overlay.querySelector('[data-finance-payment-instructions-form]');
    const issuanceForm = overlay.querySelector('[data-finance-issue]');
    const currencyAdminTools = overlay.querySelector('.rim-finance-admin');
    const ownerStatus = overlay.querySelector('[data-finance-currency-owner-status]');
    if (adminInstructionForm) adminInstructionForm.hidden = !admin.ok;
    if (issuanceForm) issuanceForm.hidden = !admin.ok;
    if (currencyAdminTools) currencyAdminTools.hidden = !admin.ok;
    if (ownerStatus) ownerStatus.hidden = !!admin.ok;
    const adminPushButton = overlay.querySelector('[data-finance-enable-admin-push]');
    if (adminPushButton) adminPushButton.hidden = !admin.ok;
    if (adminTarget) {
      if (admin.ok) renderCashRequests(admin.value, adminTarget, true);
      else adminTarget.textContent = 'Административная очередь доступна только администраторам.';
    }
    updateOwnerCurrencyControls();
  }

  async function refresh({ announce = false } = {}) {
    if (!overlay || !getUser?.()?.id) return;
    if (!service) {
      renderAccounts([]);
      setStatus('Финансовый сервер не подключён в этой среде. Авторизация RIM доступна; операции отключены.', true);
      return;
    }
    const currencies = await service.getCurrencies();
    if (currencies.ok) renderCurrencies(currencies.value || []);
    else {
      renderCurrencies([]);
      setStatus('Не удалось загрузить каталог валют: ' + (currencies.error?.message || 'RPC error'), true);
    }
    const owned = await service.getMyIssuedCurrencies();
    ownerCurrencyRpcReady = !!owned.ok;
    if (owned.ok) renderMyIssuedCurrencies(owned.value || []);
    else {
      renderMyIssuedCurrencies([]);
      setStatus('Собственные валюты ожидают включения серверной миграцией: ' + (owned.error?.message || 'RPC error'), true);
    }
    updateOwnerCurrencyControls();
    const result = await service.getMyAccounts();
    if (!result.ok) {
      renderAccounts([]);
      setStatus('Серверный финансовый модуль пока недоступен: ' + (result.error?.message || 'RPC error'), true);
      return;
    }
    renderAccounts(result.value || []);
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
    if (busy) { setStatus('Другая финансовая операция ещё выполняется. Дождитесь её завершения.', true); return null; }
    if (!service) {
      setStatus('Supabase RPC-клиент недоступен. Финансовая операция не отправлена.', true);
      return;
    }
    busy = true;
    const panel = overlay?.querySelector('.rim-finance-panel');
    const buttonStates = new Map([...overlay?.querySelectorAll('button') || []].map(button => [button, button.disabled]));
    if (panel) panel.setAttribute('aria-busy', 'true');
    buttonStates.forEach((_, button) => { if (!button.matches('[data-finance-close]')) button.disabled = true; });
    setStatus('Обрабатываем запрос…');
    try {
      const result = await operation();
      if (!result?.ok) throw result?.error || new Error('Операция не выполнена.');
      setStatus(successMessage || 'Операция выполнена.');
      await refresh();
      await refreshExchange();
      if (activePane === 'exchange' && activeExchangeView === 'securities') await refreshSecurities();
      if (activePane === 'exchange' && activeExchangeView === 'marketplace') await refreshMarketplace();
      if (activePane === 'exchange' && activeExchangeView === 'names') await refreshUsernameMarket();
      await refreshBanking();
      return result.value;
    } catch (error) {
      setStatus(error?.message || String(error), true);
      return null;
    } finally {
      busy = false;
      if (panel?.isConnected) panel.removeAttribute('aria-busy');
      buttonStates.forEach((wasDisabled, button) => { if (button.isConnected) button.disabled = wasDisabled; });
    }
  }
  function close() {
    securityQuoteUnsubscribe?.();
    securityQuoteUnsubscribe = null;
    securitySubscribedMarketId = null;
    overlay?.remove(); overlay = null;
    documentRef.body.classList.remove('rim-finance-open');
  }
  function open(pane = 'wallet', exchangeView = 'currencies') {
    const allowedPanes = ['wallet','exchange','banks'];
    activePane = ['currencies','issuance','securities','marketplace'].includes(pane) ? 'exchange' : (allowedPanes.includes(pane) ? pane : 'wallet');
    activeExchangeView = ['issuance','securities','marketplace','names'].includes(pane) ? pane : (['currencies','trading','issuance','securities','marketplace','names'].includes(exchangeView) ? exchangeView : 'currencies');
    if (!getUser?.()?.id) { notify('Для доступа к финансовому разделу необходимо войти в RIM.'); return; }
    if (overlay) {
      overlay.hidden = false;
      overlay.querySelector('[data-finance-pane-button="' + (activePane || 'wallet') + '"]')?.click();
      if (activePane === 'exchange') overlay.querySelector('[data-exchange-view-button="' + activeExchangeView + '"]')?.click();
      return;
    }
    overlay = documentRef.createElement('section');
    overlay.className = 'rim-finance-overlay';
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.setAttribute('aria-labelledby','rimFinancePanelTitle');
    overlay.innerHTML = '<div class="rim-finance-panel"><header class="rim-finance-panel-head"><div class="rim-finance-brand"><div class="rim-finance-entry-kicker">RIM · FINANCE</div><h2 id="rimFinancePanelTitle">Финансовый центр</h2><p>Счета, переводы, валюты и банковские продукты</p></div><div class="rim-finance-head-actions"><button type="button" class="rim-finance-refresh" data-finance-refresh aria-label="Обновить финансовые данные">Обновить</button><button type="button" class="rim-finance-close" data-finance-close aria-label="Закрыть">×</button></div></header><nav class="rim-finance-workspace-nav" aria-label="Разделы финансовой системы"><div class="rim-finance-nav-caption">ЛИЧНЫЙ КАБИНЕТ</div><button type="button" data-finance-pane-button="wallet" aria-current="page"><span class="rim-finance-nav-icon">◈</span><span>Финансы</span></button><button type="button" data-finance-pane-button="exchange"><span class="rim-finance-nav-icon">⌁</span><span>Биржи</span></button><button type="button" data-finance-pane-button="banks"><span class="rim-finance-nav-icon">▤</span><span>Банки</span></button><div class="rim-finance-nav-foot">Единый финансовый кабинет RIM</div></nav><div class="rim-finance-panel-content"><nav class="rim-exchange-workspace-nav" data-exchange-subnav hidden aria-label="Разделы биржи"><button type="button" data-exchange-view-button="currencies" aria-current="page">Валюты</button><button type="button" data-exchange-view-button="trading">Торговля</button><button type="button" data-exchange-view-button="issuance">Эмиссия валют</button><button type="button" data-exchange-view-button="securities">Акции каналов</button><button type="button" data-exchange-view-button="marketplace">RIM Маркет</button><button type="button" data-exchange-view-button="names">Биржа имён</button></nav><section data-finance-pane="wallet"><div class="rim-finance-wallet-hero"><div><span>ЛИЧНЫЕ ФИНАНСЫ</span><h3>Ваши счета и средства</h3><p>Доступные остатки, резервы и движения средств в одном месте.</p></div><div class="rim-finance-wallet-mark">₽</div></div><nav class="rim-finance-quick-nav" aria-label="Быстрые переходы"><a href="#rimFinanceAccountsBlock">Счета</a><a href="#rimFinanceTransferForm">Перевод</a><a href="#rimFinanceDepositForm">Пополнить</a><a href="#rimFinanceWithdrawalForm">Вывести</a><a href="#rimFinanceHistoryBlock">История</a></nav><div id="rimFinanceAccountsBlock"><div class="rim-finance-section-title">Счета и остатки</div><div data-finance-accounts><div class="rim-finance-empty">Загружаем счета…</div></div></div><div id="rimFinanceHistoryBlock"><div class="rim-finance-section-title">Последние операции</div><div data-finance-transactions><div class="rim-finance-empty">Загружаем историю…</div></div></div><div class="rim-finance-forms"><form data-finance-open-wallet class="rim-finance-form"><h3>Открыть счёт</h3><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="wallet" required></select></label><button type="submit">Открыть счёт</button></form><form id="rimFinanceTransferForm" data-finance-transfer class="rim-finance-form"><h3>Перевод пользователю</h3><label>Получатель<input name="recipient" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@username или UUID"></label><small>Username используется только для поиска. Перевод закрепляется за UUID найденного аккаунта.</small><div class="rim-finance-form-row"><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="transfer" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="10,00"></label></div><button type="submit">Выполнить перевод</button></form><form data-finance-hold class="rim-finance-form"><h3>Резервирование</h3><div class="rim-finance-form-row"><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="transfer" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="5,00"></label></div><button type="submit">Создать резерв на 24 часа</button></form></div><div class="rim-finance-forms"> <form id="rimFinanceDepositForm" data-finance-cash-deposit class="rim-finance-form"><h3>Пополнить счёт</h3><p class="rim-finance-disclaimer">Сначала создаётся заявка. Баланс изменится только после проверки поступления администратором.</p><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="cash" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="100,00"></label><label>Способ<select name="method"><option value="bank_transfer">Банковский перевод</option><option value="phone_transfer">Перевод по телефону</option></select></label><label>Комментарий к переводу<input name="details" required maxlength="200" placeholder="Имя отправителя или идентификатор перевода"></label><div data-finance-payment-instructions class="rim-finance-empty">Реквизиты администратора пока не настроены.</div><button type="submit">Отправить заявку на пополнение</button></form> <form id="rimFinanceWithdrawalForm" data-finance-cash-withdrawal class="rim-finance-form"><h3>Вывести средства</h3><p class="rim-finance-disclaimer">Сумма резервируется до решения администратора. Не указывайте CVV, PIN, пароли или коды подтверждения. Полный номер карты не принимается.</p><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="cash" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="50,00"></label><label>Способ получения<select name="method"><option value="phone_transfer">Перевод по телефону</option><option value="bank_transfer">Банковские реквизиты</option></select></label><label>Телефон или банковские реквизиты<input name="details" required maxlength="200" autocomplete="off" placeholder="+7… или реквизиты счёта"></label><button type="submit">Отправить заявку на вывод</button></form> </div><div class="rim-finance-form"><h3>Мои заявки</h3><div data-finance-my-cash-requests class="rim-finance-empty">Загружаем заявки…</div></div></section><section data-finance-pane="exchange" data-exchange-view="currencies" hidden><div class="rim-finance-section-title">Валюты и денежные инструменты</div><div data-finance-currency-catalog><div class="rim-finance-empty">Загружаем каталог валют…</div></div><p class="rim-finance-disclaimer" data-finance-owner-currency-status>Собственные валюты и эмиссия подготовлены в коде. Серверное включение ожидает применения проверенной миграции Supabase; до этого действия отключены.</p><div class="rim-finance-form"><h3>Мои валюты</h3><div data-finance-my-issued-currencies class="rim-finance-empty">Загружаем ваши валюты…</div></div><form data-finance-my-currency class="rim-finance-form"><h3>Создать собственную валюту</h3><div class="rim-finance-form-row"><label>Код валюты<input name="currency" required maxlength="12" pattern="[A-Za-z][A-Za-z0-9_-]{1,11}" placeholder="MYRIM" autocapitalize="characters"></label><label>Символ<input name="symbol" required maxlength="12" placeholder="ℛ"></label></div><label>Название<input name="name" required maxlength="80" placeholder="Моя внутренняя валюта"></label><div class="rim-finance-form-row"><label>Дробных знаков<select name="fractionDigits"><option value="0">0</option><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option></select></label><label>Максимальная эмиссия (необязательно)<input name="cap" inputmode="decimal" placeholder="1000000"></label></div><small>До 10 валют на владельца. Валюта действует внутри RIM и не является внешними деньгами.</small><button type="submit">Создать валюту</button></form><form data-exchange-create-market data-finance-owner-market class="rim-finance-form"><h3>Вывести валюту на биржу</h3><div class="rim-finance-form-row"><label>Валюта<select name="base" data-finance-currency-select data-currency-use="wallet" required></select></label><label>Валюта расчётов<select name="quote" data-finance-currency-select data-currency-use="quote" required></select></label></div><button type="submit">Добавить валютную пару</button><small>Владелец может выставить только собственную валюту. Валюта расчётов должна быть допущена к торгам.</small></form><details class="rim-finance-admin"><summary>Административное создание системной валюты</summary><form data-finance-currency class="rim-finance-form"><label>Код<input name="currency" required maxlength="12" placeholder="RIM"></label><label>Название<input name="name" required maxlength="80" placeholder="Римская единица"></label><label>Символ<input name="symbol" required maxlength="12" placeholder="ℛ"></label><label>Дробных знаков валюты<select name="fractionDigits" data-finance-fraction-digits><option value="0">0 — целые единицы</option><option value="1">1</option><option value="2" selected>2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option></select></label><label>Лимит выпуска, в основных единицах (необязательно)<input name="cap" inputmode="decimal" placeholder="1000000"></label><button type="submit">Создать системную валюту</button></form></details></section><section data-finance-pane="exchange" data-exchange-view="issuance" hidden><div class="rim-finance-section-title">Эмиссия внутренней валюты</div><form data-finance-issue-my-currency class="rim-finance-form"><h3>Выпустить свою валюту</h3><label>Получатель<input name="recipient" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@username или UUID"></label><label>Моя валюта<select name="currency" data-finance-owned-currency-select required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="100,00"></label><small>Выпуск доступен только владельцу выбранной валюты и учитывается в общем лимите эмиссии.</small><button type="submit">Выпустить и зачислить</button></form><form data-finance-issue class="rim-finance-form"><h3>Административное начисление</h3><p class="rim-finance-disclaimer">Это административное начисление для системных валют. Для собственной валюты используйте форму «Выпустить свою валюту» выше.</p><label>ID пользователя или UUID<input name="user" required autocomplete="off" placeholder="UUID получателя"></label><div class="rim-finance-form-row"><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="wallet" required></select></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="100,00"></label></div><button type="submit">Выпустить и начислить</button><p class="rim-finance-disclaimer">Доступно только администраторам. PostgreSQL повторно проверяет полномочия; операция записывается во внутренний двойной бухгалтерский журнал.</p></form><form data-finance-payment-instructions-form class="rim-finance-form" hidden><h3>Реквизиты для пополнения</h3><label>Валюта<select name="currency" data-finance-currency-select data-currency-use="wallet" required></select></label><label>Способ<select name="method"><option value="bank_transfer">Банковский перевод</option><option value="phone_transfer">Перевод по телефону</option></select></label><label>Получатель<input name="recipientLabel" maxlength="80" required value="RIM"></label><label>Инструкция для пользователя<textarea name="details" maxlength="1000" required placeholder="Укажите телефон для перевода или банковские реквизиты"></textarea></label><button type="submit">Сохранить реквизиты</button></form><div class="rim-finance-form"><h3>Заявки пользователей · администратор</h3><div data-finance-admin-cash-requests class="rim-finance-empty">Загрузка очереди заявок…</div><button type="button" data-finance-enable-admin-push hidden>Включить уведомления о финансовых заявках на этом устройстве</button></div></section><section class="rim-finance-exchange rim-marketplace-workspace" data-finance-pane="exchange" data-exchange-view="marketplace" hidden><div class="rim-exchange-heading"><div><span>RIM MARKET</span><h3>Торговая площадка RIM</h3><p>Модерируемый каталог · оплата через финансовый Ledger · история заказов</p></div></div><form data-market-search class="rim-finance-form rim-market-search"><label>Поиск товаров<input name="query" maxlength="80" placeholder="Название или описание"></label><label>Категория<select name="category"><option value="">Все категории</option><option value="electronics">Электроника</option><option value="home">Дом</option><option value="clothing">Одежда</option><option value="books">Книги</option><option value="stationery">Канцелярия</option><option value="toys">Игрушки</option><option value="pets">Товары для животных</option><option value="beauty">Красота</option><option value="groceries">Продукты</option><option value="garden">Сад</option><option value="craft">Рукоделие</option><option value="digital_goods">Цифровые товары</option></select></label><button type="submit">Найти</button></form><div class="rim-market-layout"><section><div class="rim-finance-section-title">Каталог товаров</div><div data-market-products><div class="rim-finance-empty">Загружаем каталог…</div></div></section><aside class="rim-market-seller-column"><form data-market-seller class="rim-finance-form"><h4>Стать продавцом</h4><label>Название магазина<input name="displayName" required minlength="2" maxlength="100" placeholder="Название магазина"></label><label>О магазине<textarea name="about" rows="2" maxlength="2000" placeholder="Краткое описание"></textarea></label><button type="submit">Отправить заявку</button><small>Публикация товаров доступна после одобрения продавца администрацией.</small></form><form data-market-product class="rim-finance-form"><h4>Добавить товар</h4><label>Категория<select name="category" required><option value="electronics">Электроника</option><option value="home">Дом</option><option value="clothing">Одежда</option><option value="books">Книги</option><option value="stationery">Канцелярия</option><option value="toys">Игрушки</option><option value="pets">Товары для животных</option><option value="beauty">Красота</option><option value="groceries">Продукты</option><option value="garden">Сад</option><option value="craft">Рукоделие</option><option value="digital_goods">Цифровые товары</option></select></label><label>Название<input name="name" required minlength="3" maxlength="140"></label><label>Описание<textarea name="description" required minlength="10" maxlength="5000" rows="3"></textarea></label><label>Бренд<input name="brand" maxlength="80"></label><label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label><label>Цена<input name="price" required inputmode="decimal" placeholder="100,00"></label><label>Количество на складе<input name="stockQuantity" type="number" required min="0" max="1000000" step="1" value="1"></label><label>HTTPS-ссылка на изображение<input name="image" type="url" required placeholder="https://..."></label><button type="submit">Создать черновик товара</button><small>Товар попадёт в каталог только после проверки модератором. В первой версии возрастные категории скрыты.</small></form><div class="rim-finance-form"><h4>Мои заказы</h4><div data-market-orders class="rim-finance-empty">Загрузка заказов…</div></div></aside></div><section class="rim-market-admin" data-market-admin hidden><h3>Модерация RIM Маркета</h3><div class="rim-market-admin-grid"><section><h4>Заявки продавцов</h4><div data-market-admin-sellers></div></section><section><h4>Товары на проверке</h4><div data-market-admin-products></div></section><section><h4>Споры покупателей</h4><div data-market-admin-disputes></div></section></div></section></section><section class="rim-finance-exchange rim-username-market-workspace" data-finance-pane="exchange" data-exchange-view="names" hidden> <div class="rim-exchange-heading"><div><span>RIM NAMES</span><h3>Биржа имён</h3><p>Глобальная проверка занятости · атомарная передача username · расчёты через внутренний Ledger</p></div></div> <form data-username-market-search class="rim-finance-form rim-username-market-search"> <label>Поиск имени<input name="query" maxlength="24" autocapitalize="none" spellcheck="false" placeholder="@USA"></label> <label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label> <button type="submit">Найти имена</button></form> <div class="rim-username-market-layout"><section><div class="rim-finance-section-title">Доступные объявления</div><div data-username-market-listings><div class="rim-finance-empty">Загружаем биржу имён…</div></div> <div class="rim-finance-section-title">Мои объявления</div><div data-username-market-my-listings><div class="rim-finance-empty">Загружаем ваши объявления…</div></div></section> <aside class="rim-username-market-aside"> <form data-username-market-create class="rim-finance-form"><h4>Продать свой username</h4> <label>Текущее имя<input name="handle" required maxlength="25" autocapitalize="none" spellcheck="false" placeholder="@мой_username"></label> <label>Новое имя для вашего профиля<input name="replacementHandle" required maxlength="25" autocapitalize="none" spellcheck="false" placeholder="новый_username"></label> <label>Цена<input name="price" required inputmode="decimal" placeholder="100,00"></label> <label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label> <button type="submit">Выставить имя</button><small>Перед размещением профиль автоматически перейдёт на новое имя. После продажи старый username получит покупатель.</small></form> <form data-username-market-admin-form class="rim-finance-form" hidden><h4>Выставить свободное имя от платформы</h4> <label>Незанятое имя<input name="handle" required maxlength="24" autocapitalize="none" spellcheck="false" placeholder="USA"></label> <label>Цена<input name="price" required inputmode="decimal" placeholder="500,00"></label> <label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label> <button type="submit">Добавить в платформенный резерв</button><small>Сервер проверит профили, каналы, ботов, зарезервированные и конфликтующие имена.</small></form> </aside></div></section><section class="rim-finance-banking" data-finance-pane="banks" hidden><div class="rim-finance-section-title">Банковская система RIM</div><div class="rim-finance-forms"><form data-finance-bank-create class="rim-finance-form"><h3>Зарегистрировать банк</h3><label>Название банка<input name="name" required minlength="3" maxlength="80" placeholder="Римский коммерческий банк"></label><label>Краткое название<input name="shortName" required minlength="2" maxlength="24" placeholder="РКБ"></label><label>Описание<input name="description" maxlength="1000" placeholder="Профиль и специализация банка"></label><button type="submit">Подать заявку на регистрацию</button><small>Новый банк получает статус «На проверке» и не может публиковать активные продукты до одобрения.</small></form><div><h3>Банки RIM</h3><div data-finance-bank-list><div class="rim-finance-empty">Загружаем банковский каталог…</div></div></div></div><div class="rim-finance-form"><div class="rim-exchange-heading"><div><h3>Продукты выбранного банка</h3><p>Публичные условия банковских продуктов. Договоры открываются через серверный финансовый реестр RIM.</p></div><select data-finance-bank-select aria-label="Выбрать банк"></select></div><h4>Вклады</h4><div data-bank-deposit-products><div class="rim-finance-empty">Выберите банк.</div></div><h4>Кредиты</h4><div data-bank-loan-products><div class="rim-finance-empty">Выберите банк.</div></div><section data-bank-loan-review class="rim-finance-form"><h4>Заявки на кредит</h4><div data-bank-loan-applications><div class="rim-finance-empty">Выберите банк.</div></div></section></div><div data-bank-product-management hidden class="rim-finance-forms"><form data-bank-deposit-create class="rim-finance-form"><h4>Создать депозитный продукт</h4><label>Название<input name="name" required minlength="3" maxlength="80"></label><label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label><div class="rim-finance-form-row"><label>Минимальная сумма<input name="minimum" required inputmode="decimal" placeholder="100,00"></label><label>Максимальная сумма<input name="maximum" required inputmode="decimal" placeholder="100000,00"></label></div><div class="rim-finance-form-row"><label>Годовая ставка, %<input name="rate" required inputmode="decimal" placeholder="8,50"></label><label>Срок, дней<input name="termDays" type="number" min="1" max="3650" required value="180"></label></div><div class="rim-finance-form-row"><label>База дней<select name="dayCountBasis"><option value="365">365</option><option value="360">360</option><option value="366">366</option></select></label><label>Начисление<select name="compounding"><option value="simple">Простое</option><option value="daily">Ежедневная капитализация</option></select></label></div><label><input name="earlyWithdrawalAllowed" type="checkbox"> Разрешить досрочное снятие</label><label>Штраф при досрочном снятии, % от процентов<input name="earlyWithdrawalPenalty" inputmode="decimal" value="0"></label><button type="submit">Создать депозитный продукт</button><small>Новый продукт создаётся как черновик. Публикация возможна после активации банка.</small></form><form data-bank-loan-create class="rim-finance-form"><h4>Создать кредитный продукт</h4><label>Название<input name="name" required minlength="3" maxlength="80"></label><label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="wallet" required></select></label><div class="rim-finance-form-row"><label>Минимальная сумма<input name="minimum" required inputmode="decimal" placeholder="1000,00"></label><label>Максимальная сумма<input name="maximum" required inputmode="decimal" placeholder="100000,00"></label></div><div class="rim-finance-form-row"><label>Годовая ставка, %<input name="rate" required inputmode="decimal" placeholder="12,00"></label><label>Срок, месяцев<input name="termMonths" type="number" min="1" max="360" required value="24"></label></div><div class="rim-finance-form-row"><label>Погашение<select name="repaymentMethod"><option value="annuity">Аннуитет</option><option value="equal_principal">Равный основной долг</option></select></label><label>Комиссия выдачи, %<input name="originationFee" inputmode="decimal" value="0"></label></div><div class="rim-finance-form-row"><label>Плата за просрочку, %<input name="lateFee" inputmode="decimal" value="0"></label><label>Максимальная плата, сумма<input name="maximumLateFee" inputmode="decimal" value="0"></label></div><label><input name="earlyRepaymentAllowed" type="checkbox" disabled> Досрочное погашение недоступно в этой версии</label><button type="submit">Создать кредитный продукт</button><small>Создание продукта не означает выдачу кредита. Одобрение заявки и выдача выполняются отдельной банковской операцией.</small></form></div><div class="rim-finance-forms"><form data-deposit-preview class="rim-finance-form"><h3>Калькулятор вклада</h3><label>Продукт<select name="product" data-deposit-preview-product></select></label><div class="rim-finance-form-row"><label>Сумма<input name="amount" required inputmode="decimal" placeholder="1000,00"></label><label>Дней<input name="days" type="number" min="0" max="3650" placeholder="Срок продукта"></label></div><button type="submit" data-deposit-preview-submit>Рассчитать доходность</button><div data-deposit-preview-result class="rim-finance-empty">Выберите вклад и сумму для расчёта.</div></form><form data-loan-preview class="rim-finance-form"><h3>Калькулятор кредита</h3><label>Продукт<select name="product" data-loan-preview-product></select></label><label>Сумма кредита<input name="amount" required inputmode="decimal" placeholder="10000,00"></label><label>Первый платёж<input name="firstDue" type="date" required></label><button type="submit" data-loan-preview-submit>Построить график</button><div data-loan-preview-result class="rim-finance-empty">Выберите кредитный продукт и сумму.</div></form><form data-deposit-open class="rim-finance-form"><h3>Открыть вклад</h3><label>Депозитный продукт<select name="product" data-deposit-contract-product required></select></label><label>Сумма вклада<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="1000,00"></label><button type="submit" data-deposit-open-submit disabled>Заключить договор вклада</button><small>Списание и открытие договора выполняются одной транзакцией Ledger. Доступны только внутренние балансы RIM.</small></form><form data-loan-apply class="rim-finance-form"><h3>Подать заявку на кредит</h3><label>Кредитный продукт<select name="product" data-loan-contract-product required></select></label><label>Сумма кредита<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="10000,00"></label><label>Дата первого платежа<input name="firstDue" type="date" required></label><button type="submit" data-loan-apply-submit disabled>Отправить заявку</button><small>Заявка не означает одобрение. Банк рассматривает её отдельно; выдача после одобрения записывается в Ledger.</small></form><section class="rim-finance-form"><h3>Мои банковские договоры</h3><h4>Вклады</h4><div data-bank-my-deposits><div class="rim-finance-empty">Загружаем ваши вклады…</div></div><h4>Заявки на кредит</h4><div data-bank-my-applications><div class="rim-finance-empty">Загружаем ваши заявки…</div></div><h4>Кредиты</h4><div data-bank-my-loans><div class="rim-finance-empty">Загружаем ваши кредиты…</div></div></section></div></section><div class="rim-finance-exchange" data-finance-exchange data-finance-pane="exchange" data-exchange-view="trading" hidden><div class="rim-exchange-heading"><div><span>RIM EXCHANGE</span><h3>Биржа внутренних валют</h3><p>Лимитные заявки · стакан · расчёты через финансовый реестр</p></div><select data-exchange-market aria-label="Торговый рынок"></select></div><div class="rim-exchange-order-entry"><form data-exchange-order class="rim-finance-form"><h4>Новая лимитная заявка</h4><label>Направление<select name="side"><option value="buy">Купить</option><option value="sell">Продать</option></select></label><label>Цена за 1 базовую единицу<input name="price" data-exchange-price required inputmode="decimal" placeholder="Цена в валюте котировки"></label><label>Количество<input name="quantity" data-exchange-quantity required inputmode="decimal" placeholder="Количество базовой валюты"></label><button type="submit" data-exchange-submit>Разместить заявку</button><small>Средства блокируются до исполнения, отмены или истечения заявки.</small></form><div class="rim-exchange-book-wrap"><h4>Стакан заявок</h4><div data-exchange-book><div class="rim-finance-empty">Загрузка рынка…</div></div></div></div><div class="rim-exchange-lower"><section><h4>Последние сделки</h4><div data-exchange-trades><div class="rim-finance-empty">Загрузка…</div></div></section><section><h4>Мои активные заявки</h4><div data-exchange-orders><div class="rim-finance-empty">Загрузка…</div></div></section></div></div><section class="rim-finance-exchange rim-security-workspace" data-finance-pane="exchange" data-exchange-view="securities" hidden><div class="rim-exchange-heading"><div><span>RIM CAPITAL</span><h3>Акции и облигации каналов</h3><p>Лимитные заявки · денежный Ledger · отдельный журнал ценных бумаг</p></div><select data-security-market aria-label="Рынок ценных бумаг"></select></div><div class="rim-security-quote" data-security-quote><span>Последняя цена</span><strong data-security-last-price>—</strong><small data-security-quote-time>Нет сделок</small><small data-security-instrument-meta>—</small></div><div class="rim-exchange-order-entry"><form data-security-order class="rim-finance-form"><h4>Торговая заявка</h4><label>Направление<select name="side"><option value="buy">Купить</option><option value="sell">Продать</option></select></label><label>Цена за единицу<input name="price" data-security-price required inputmode="decimal" placeholder="Цена в валюте инструмента"></label><label>Количество, целые единицы<input name="quantity" required inputmode="numeric" pattern="[0-9]+" placeholder="Например, 10"></label><button type="submit" data-security-order-submit>Разместить заявку</button><small>Покупка резервирует деньги в существующем кошельке. Продажа резервирует бумаги в портфеле.</small></form><div class="rim-exchange-book-wrap"><h4>Стакан заявок</h4><div data-security-book><div class="rim-finance-empty">Выберите рынок.</div></div></div></div><div class="rim-exchange-lower"><section><h4>Последние сделки</h4><div data-security-trades><div class="rim-finance-empty">Нет данных.</div></div></section><section><h4>Мой портфель</h4><div data-security-positions><div class="rim-finance-empty">Загружаем позиции…</div></div></section><section><h4>Мои заявки</h4><div data-security-orders><div class="rim-finance-empty">Загружаем заявки…</div></div></section><section><h4>Купоны и погашения</h4><div data-security-cashflows><div class="rim-finance-empty">Загружаем начисления…</div></div></section></div><section data-security-admin-bond-obligations hidden><h4>Администрирование облигаций</h4><div data-security-admin-bond-obligations-list></div><button type="button" data-security-process-bond-obligations>Обработать обязательства</button></section><form data-security-issue class="rim-finance-form rim-security-issue"><h4>Выпуск ценных бумаг канала</h4><p>Выпускать акции и облигации может владелец канала. Администратор платформы может действовать от имени канала.</p><label>Канал<select name="channelId" data-security-channel required><option value="">Загружаем ваши каналы…</option></select></label><div class="rim-finance-form-row"><label>Тип инструмента<select name="instrumentType" data-security-type><option value="equity">Акция</option><option value="bond">Облигация</option></select></label><label>Тикер<input name="symbol" required maxlength="15" autocapitalize="characters" placeholder="RIMX"></label></div><label>Название выпуска<input name="name" required minlength="2" maxlength="100" placeholder="Акции канала RIM"></label><label>Описание<textarea name="description" rows="2" maxlength="4000" placeholder="Условия и назначение выпуска"></textarea></label><div class="rim-finance-form-row"><label>Валюта<select name="currencyCode" data-finance-currency-select data-currency-use="transfer" data-security-currency required></select></label><label>Количество единиц<input name="totalUnits" required inputmode="numeric" pattern="[0-9]+" placeholder="100000"></label></div><label>Начальная цена за единицу<input name="initialPrice" required inputmode="decimal" placeholder="10,00"></label><div data-security-bond-fields hidden><div class="rim-finance-form-row"><label>Номинал облигации<input name="parValue" inputmode="decimal" placeholder="100,00"></label><label>Купонная ставка, % годовых<input name="couponRate" inputmode="decimal" placeholder="5,00"></label></div><div class="rim-finance-form-row"><label>Период купона<select name="couponPeriodDays"><option value="30">30 дней</option><option value="90">90 дней</option><option value="180">180 дней</option><option value="365">365 дней</option></select></label><label>Погашение<input name="maturityAt" type="date"></label></div><small>Купоны рассчитываются по ACT/365 и выплачиваются из внутреннего кошелька эмитента. При нехватке средств обязательство остаётся в очереди; номинал погашается в дату maturity.</small></div><button type="submit" data-security-issue-submit>Выпустить ценные бумаги</button></form></section><div class="rim-finance-status" data-finance-status role="status" aria-live="polite">Подключаем финансовый RPC…</div><p class="rim-finance-disclaimer">Внутренние операции выполняются серверными RPC. Внешние пополнения и выводы проходят только через ручные заявки и подтверждение администратора; платёжного провайдера и автоматического перевода денег нет.</p></div></div>';
    const walletPane = overlay.querySelector('[data-finance-pane="wallet"]');
    const walletNav = documentRef.createElement('nav');
    walletNav.className = 'rim-finance-wallet-nav';
    walletNav.setAttribute('aria-label','Разделы финансов');
    const walletViewDefinitions = [
      ['overview','Обзор','Счета и остатки'],
      ['transfer','Переводы','Перевод пользователю'],
      ['cash','Пополнение и вывод','Пополнение и вывод'],
      ['history','История','История операций'],
      ['reserves','Резервы','Зарезервированные средства']
    ];
    const walletViews = new Map();
    for (const [key,label,title] of walletViewDefinitions) {
      const button = documentRef.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.dataset.walletViewButton = key;
      walletNav.append(button);
      const view = documentRef.createElement('section');
      view.className = 'rim-finance-wallet-view';
      view.dataset.walletView = key;
      const heading = documentRef.createElement('h3');
      heading.className = 'rim-finance-view-title';
      heading.textContent = title;
      view.append(heading);
      walletViews.set(key,view);
    }
    const walletNodes = [
      ['.rim-finance-wallet-hero','overview'],
      ['#rimFinanceAccountsBlock','overview'],
      ['[data-finance-open-wallet]','overview'],
      ['[data-finance-transfer]','transfer'],
      ['[data-finance-cash-deposit]','cash'],
      ['[data-finance-cash-withdrawal]','cash'],
      ['[data-finance-my-cash-requests]','cash'],
      ['#rimFinanceHistoryBlock','history'],
      ['[data-finance-hold]','reserves']
    ];
    const walletRequestNode = walletPane.querySelector('[data-finance-my-cash-requests]')?.parentElement;
    for (const [selector,key] of walletNodes) {
      const node = selector === '[data-finance-my-cash-requests]' ? walletRequestNode : walletPane.querySelector(selector);
      if (node) walletViews.get(key).append(node);
    }
    walletPane.querySelector('.rim-finance-quick-nav')?.remove();
    walletPane.querySelectorAll('.rim-finance-forms').forEach(group => {
      if (!group.querySelector(':scope > *')) group.remove();
    });
    walletPane.prepend(walletNav);
    for (const [,view] of walletViews) walletPane.append(view);
    const selectWalletView = key => {
      const selected = walletViews.has(key) ? key : 'overview';
      for (const [viewKey,view] of walletViews) view.hidden = viewKey !== selected;
      walletNav.querySelectorAll('[data-wallet-view-button]').forEach(button => {
        if (button.dataset.walletViewButton === selected) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      });
    };
    walletNav.addEventListener('click',event => {
      const button = event.target.closest('[data-wallet-view-button]');
      if (button) selectWalletView(button.dataset.walletViewButton);
    });
    selectWalletView('overview');
    const bankPane = overlay.querySelector('[data-finance-pane="banks"]');
    const bankNav = documentRef.createElement('nav');
    bankNav.className = 'rim-bank-workspace-nav';
    bankNav.setAttribute('aria-label','Разделы банков');
    const bankViewDefinitions = [
      ['catalog','Каталог банков','Банки и доступные продукты'],
      ['products','Вклады и кредиты','Расчёт условий продуктов'],
      ['management','Управление','Создание банка и управление продуктами']
    ];
    const bankViews = new Map();
    for (const [key,label,title] of bankViewDefinitions) {
      const button = documentRef.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.dataset.bankViewButton = key;
      bankNav.append(button);
      const view = documentRef.createElement('section');
      view.className = 'rim-bank-workspace-view';
      view.dataset.bankView = key;
      const heading = documentRef.createElement('h3');
      heading.className = 'rim-finance-view-title';
      heading.textContent = title;
      view.append(heading);
      bankViews.set(key,view);
    }
    const bankGroups = [...bankPane.children].filter(node => node.classList?.contains('rim-finance-forms'));
    const registrationGroup = bankGroups[0];
    const calculatorsGroup = bankGroups[2];
    const bankCreateForm = bankPane.querySelector('[data-finance-bank-create]');
    const bankDirectory = registrationGroup?.querySelector(':scope > div');
    const bankProductsPanel = bankPane.querySelector(':scope > .rim-finance-form');
    const bankManagement = bankPane.querySelector(':scope > [data-bank-product-management]');
    if (bankDirectory) bankViews.get('catalog').append(bankDirectory);
    if (bankProductsPanel) bankViews.get('catalog').append(bankProductsPanel);
    if (calculatorsGroup) bankViews.get('products').append(calculatorsGroup);
    if (bankCreateForm) bankViews.get('management').append(bankCreateForm);
    if (bankManagement) bankViews.get('management').append(bankManagement);
    if (registrationGroup && !registrationGroup.querySelector(':scope > *')) registrationGroup.remove();
    bankPane.insertBefore(bankNav,bankPane.children[1] || null);
    for (const [,view] of bankViews) bankPane.append(view);
    const selectBankView = key => {
      const selected = bankViews.has(key) ? key : 'catalog';
      for (const [viewKey,view] of bankViews) view.hidden = viewKey !== selected;
      bankNav.querySelectorAll('[data-bank-view-button]').forEach(button => {
        if (button.dataset.bankViewButton === selected) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      });
    };
    bankNav.addEventListener('click',event => {
      const button = event.target.closest('[data-bank-view-button]');
      if (button) selectBankView(button.dataset.bankViewButton);
    });
    selectBankView('catalog');
    const selectFinancePane = pane => {
      const allowed = new Set(['wallet','exchange','banks']);
      const selected = allowed.has(pane) ? pane : 'wallet';
      overlay.querySelector('[data-exchange-subnav]').hidden = selected !== 'exchange';
      bankNav.hidden = selected !== 'banks';
      overlay.querySelectorAll('[data-finance-pane]').forEach(node => { node.hidden = node.getAttribute('data-finance-pane') !== selected; });
      if (selected === 'exchange') selectExchangeView(activeExchangeView);
      overlay.querySelectorAll('[data-finance-pane-button]').forEach(button => {
        if (button.getAttribute('data-finance-pane-button') === selected) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      });
    };
    const selectExchangeView = view => {
      const allowed = new Set(['currencies','trading','issuance','securities','marketplace','names']);
      const selected = allowed.has(view) ? view : 'currencies';
      activeExchangeView = selected;
      overlay.querySelectorAll('[data-exchange-view]').forEach(node => { node.hidden = node.getAttribute('data-exchange-view') !== selected; });
      overlay.querySelectorAll('[data-exchange-view-button]').forEach(button => {
        if (button.getAttribute('data-exchange-view-button') === selected) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      });
      if (selected === 'securities') void refreshSecurities();
      else if (selected === 'marketplace') void refreshMarketplace();
      else if (selected === 'names') void refreshUsernameMarket();
      else { securityQuoteUnsubscribe?.(); securityQuoteUnsubscribe = null; securitySubscribedMarketId = null; }
    };
    overlay.querySelectorAll('[data-exchange-view-button]').forEach(button => {
      button.addEventListener('click', () => selectExchangeView(button.getAttribute('data-exchange-view-button')));
    });
    overlay.querySelectorAll('[data-finance-pane-button]').forEach(button => {
      button.addEventListener('click', () => selectFinancePane(button.getAttribute('data-finance-pane-button')));
    });
    overlay.addEventListener('click', event => {
      if(event.target===overlay||event.target.closest('[data-finance-close]')){close();return;}
      const depositClose = event.target.closest('[data-bank-deposit-close]');
      if (depositClose) {
        if (!bankingService) { setStatus('Банковский RPC недоступен.', true); return; }
        const contractId = depositClose.dataset.bankDepositClose;
        if (typeof windowRef.confirm === 'function' && !windowRef.confirm('Закрыть вклад? Итоговая выплата будет рассчитана сервером по зафиксированным условиям договора.')) return;
        void run(() => bankingService.closeDeposit({ contractId, idempotencyKey: makeKey('bank-deposit-close') }), 'Вклад закрыт, расчёт проведён через Ledger.');
        return;
      }
      const loanReview = event.target.closest('[data-bank-loan-review]');
      if (loanReview) {
        if (!bankingService) { setStatus('Банковский RPC недоступен.', true); return; }
        const applicationId = loanReview.dataset.bankLoanReview;
        const decision = loanReview.dataset.reviewDecision;
        const confirmation = decision === 'approve'
          ? 'Одобрить заявку и выполнить выдачу кредита через Ledger?'
          : 'Отклонить заявку на кредит?';
        if (typeof windowRef.confirm === 'function' && !windowRef.confirm(confirmation)) return;
        void run(() => bankingService.reviewLoanApplication({
          applicationId, decision, note: '', idempotencyKey: makeKey('bank-loan-review')
        }), decision === 'approve' ? 'Заявка одобрена, выдача отражена в Ledger.' : 'Заявка отклонена.');
        return;
      }
      const loanScheduleButton = event.target.closest('[data-bank-loan-schedule]');
      if (loanScheduleButton) {
        if (!bankingService) { setStatus('Банковский RPC недоступен.', true); return; }
        const contractId = loanScheduleButton.dataset.bankLoanSchedule;
        const target = overlay.querySelector('[data-bank-loan-schedule-output="' + contractId + '"]');
        if (!target) return;
        target.hidden = false;
        target.textContent = 'Загружаем график…';
        void (async () => {
          const result = await bankingService.listLoanInstallments(contractId);
          if (!result.ok) { target.textContent = result.error?.message || 'Не удалось загрузить график.'; return; }
          const rows = Array.isArray(result.value) ? result.value : [];
          target.innerHTML = rows.length ? '<div class="rim-finance-table-wrap"><table class="rim-finance-schedule"><thead><tr><th>№</th><th>Срок</th><th>Основной долг</th><th>Проценты</th><th>Оплачено</th><th>Статус</th></tr></thead><tbody>' +
            rows.map(item => {
              const principal = BigInt(item.principal_due_minor_units || 0);
              const interest = BigInt(item.interest_due_minor_units || 0);
              const paid = BigInt(item.principal_paid_minor_units || 0) + BigInt(item.interest_paid_minor_units || 0) + BigInt(item.late_fee_paid_minor_units || 0);
              const contract = bankLoansCache.find(row => row.contract_id === contractId);
              const digits = Number(contract?.fraction_digits ?? 2);
              const currency = contract?.currency_code || '';
              return '<tr><td>' + escapeHTML(item.sequence) + '</td><td>' + escapeHTML(item.due_at) +
                '</td><td>' + escapeHTML(money(principal,digits,currency)) + '</td><td>' + escapeHTML(money(interest,digits,currency)) +
                '</td><td>' + escapeHTML(money(paid,digits,currency)) + '</td><td>' + escapeHTML(item.installment_status) + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '<div class="rim-finance-empty">График пуст.</div>';
        })();
        return;
      }
      const usernameBuy=event.target.closest('[data-username-market-buy]');
      if(usernameBuy&&usernameMarketService){void run(()=>usernameMarketService.buy({listingId:usernameBuy.dataset.usernameMarketBuy,idempotencyKey:makeKey('username-market-buy')}),'Username передан покупателю; расчёт завершён через Ledger.');return;}
      const usernameCancel=event.target.closest('[data-username-market-cancel]');
      if(usernameCancel&&usernameMarketService){void run(()=>usernameMarketService.cancelListing(usernameCancel.dataset.usernameMarketCancel),'Объявление снято, имя снова доступно.');return;}
      const sellerReview=event.target.closest('[data-market-seller-review]');
      if(sellerReview&&marketplaceService){void run(()=>marketplaceService.reviewSeller({sellerId:sellerReview.dataset.marketSellerReview,status:sellerReview.dataset.reviewStatus}),'Решение по заявке продавца сохранено.');return;}
      const productReview=event.target.closest('[data-market-product-review]');
      if(productReview&&marketplaceService){void run(()=>marketplaceService.moderateProduct({productId:productReview.dataset.marketProductReview,status:productReview.dataset.reviewStatus,note:productReview.dataset.reviewStatus==='active'?'approved':'rejected by moderator'}),'Решение по товару сохранено.');return;}
      const buy=event.target.closest('[data-market-buy]');
      if(buy){
        if(!marketplaceService){setStatus('Сервер RIM Маркета недоступен.',true);return;}
        const card=buy.closest('[data-market-product-card]');
        const quantity=Number(card?.querySelector('[data-market-quantity]')?.value||1);
        void run(()=>marketplaceService.placeOrder({productId:buy.dataset.productId,quantity,idempotencyKey:makeKey('market-order')}),'Заказ создан; сумма зарезервирована до подтверждения получения.');
        return;
      }
      const ship=event.target.closest('[data-market-ship]');
      if(ship&&marketplaceService){void run(()=>marketplaceService.shipOrder(ship.dataset.marketShip),'Отправка заказа отмечена.');return;}
      const complete=event.target.closest('[data-market-complete]');
      if(complete&&marketplaceService){void run(()=>marketplaceService.completeOrder(complete.dataset.marketComplete),'Получение подтверждено; средства перечислены продавцу.');return;}
      const cancel=event.target.closest('[data-market-cancel]');
      if(cancel&&marketplaceService){void run(()=>marketplaceService.cancelOrder(cancel.dataset.marketCancel),'Заказ отменён, резерв средств освобождён.');return;}
      const resolve=event.target.closest('[data-market-dispute-resolve]');
      if(resolve&&marketplaceService){const note=[...overlay?.querySelectorAll('[data-market-resolution-note]')||[]].find(node=>node.dataset.marketResolutionNote===resolve.dataset.marketDisputeResolve)?.value||'';
        void run(()=>marketplaceService.resolveDispute({disputeId:resolve.dataset.marketDisputeResolve,decision:resolve.dataset.resolution,note}),'Спор рассмотрен, решение сохранено.');}
    });
    overlay.addEventListener('submit',event=>{
      const usernameSearch=event.target.closest('[data-username-market-search]');
      if(usernameSearch){event.preventDefault();const data=Object.fromEntries(new FormData(usernameSearch));usernameMarketQuery=String(data.query||'').trim().replace(/^@/,'').slice(0,24);usernameMarketCurrency=data.currencyCode||null;void refreshUsernameMarket();return;}
      const usernameCreate=event.target.closest('[data-username-market-create]');
      if(usernameCreate){event.preventDefault();if(!usernameMarketService){setStatus('Сервер биржи имён не активирован.',true);return;}const data=Object.fromEntries(new FormData(usernameCreate));try{const price=parseFinancialAmount(data.price,currencyFractionDigits(data.currencyCode));void run(()=>usernameMarketService.createListing({handle:data.handle,replacementHandle:data.replacementHandle,priceMinorUnits:price,currencyCode:data.currencyCode}),'Имя выставлено; ваш профиль переключён на резервный username.');}catch(error){setStatus(error?.message||String(error),true);}return;}
      const usernameAdmin=event.target.closest('[data-username-market-admin-form]');
      if(usernameAdmin){event.preventDefault();if(!usernameMarketService){setStatus('Сервер биржи имён не активирован.',true);return;}const data=Object.fromEntries(new FormData(usernameAdmin));try{const price=parseFinancialAmount(data.price,currencyFractionDigits(data.currencyCode));void run(()=>usernameMarketService.adminListUnclaimed({handle:data.handle,priceMinorUnits:price,currencyCode:data.currencyCode}),'Свободное имя добавлено в платформенный резерв.');}catch(error){setStatus(error?.message||String(error),true);}return;}
      const disputeForm=event.target.closest('[data-market-dispute-form]');
      if(disputeForm){event.preventDefault();if(!marketplaceService)return;const data=Object.fromEntries(new FormData(disputeForm));
        void run(()=>marketplaceService.openDispute({orderId:disputeForm.dataset.orderId,reasonCode:data.reasonCode,details:data.details}),'Спор открыт. Средства остаются зарезервированными до решения.');return;}
      const responseForm=event.target.closest('[data-market-dispute-response]');
      if(responseForm){event.preventDefault();if(!marketplaceService)return;const data=Object.fromEntries(new FormData(responseForm));
        void run(()=>marketplaceService.respondToDispute({disputeId:responseForm.dataset.disputeId,response:data.response}),'Ответ продавца добавлен к спору.');}
    });
    overlay.querySelector('[data-exchange-market]').addEventListener('change', event => { activeMarketId = event.currentTarget.value; void refreshExchange(); });
    overlay.querySelector('[data-security-market]').addEventListener('change', event => { activeSecurityMarketId = event.currentTarget.value; void refreshSecurities(); });
    overlay.querySelector('[data-security-type]').addEventListener('change', event => {
      overlay.querySelector('[data-security-bond-fields]').hidden = event.currentTarget.value !== 'bond';
    });
    overlay.querySelector('[data-market-search]').addEventListener('submit',event=>{
      event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));
      marketplaceQuery=String(data.query||'').trim().slice(0,80);marketplaceCategory=data.category||null;void refreshMarketplace();
    });
    overlay.querySelector('[data-market-seller]').addEventListener('submit',event=>{
      event.preventDefault();if(!marketplaceService){setStatus('Сервер RIM Маркета не активирован.',true);return;}
      const data=Object.fromEntries(new FormData(event.currentTarget));
      void run(()=>marketplaceService.registerSeller({displayName:data.displayName,about:data.about||''}),'Заявка продавца отправлена на проверку.');
    });
    overlay.querySelector('[data-market-product]').addEventListener('submit',event=>{
      event.preventDefault();if(!marketplaceService){setStatus('Сервер RIM Маркета не активирован.',true);return;}
      const data=Object.fromEntries(new FormData(event.currentTarget));
      try{
        const digits=currencyFractionDigits(data.currencyCode);
        const price=parseFinancialAmount(data.price,digits);
        void run(()=>marketplaceService.createProduct({
          category:data.category,name:data.name,description:data.description,brand:data.brand||null,
          currencyCode:data.currencyCode,priceMinorUnits:price,stockQuantity:Number(data.stockQuantity),
          images:[data.image],attributes:{},ageRestriction:0,requiresAgeVerification:false
        }),'Черновик товара создан и ожидает модерации.');
      }catch(error){setStatus(error?.message||String(error),true);}
    });
    overlay.querySelector('[data-security-order]').addEventListener('submit', event => {
      event.preventDefault();
      if (!securitiesService) { setStatus('Сервер ценных бумаг недоступен. Заявка не отправлена.',true); return; }
      const market = securityMarketsCache.find(item => item.market_id === activeSecurityMarketId);
      if (!market) { setStatus('Сначала выберите торговый рынок.',true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const price = parseFinancialAmount(data.price,Number(market.currency_fraction_digits ?? 2));
        if (!/^[1-9][0-9]{0,11}$/.test(String(data.quantity ?? '').trim())) throw new TypeError('Количество должно быть целым числом от 1 до 1 000 000 000 000.');
        void run(() => securitiesService.placeLimitOrder({
          marketId:activeSecurityMarketId,side:data.side,limitPriceMinorUnits:price,
          quantityUnits:BigInt(data.quantity),idempotencyKey:makeKey('security-order')
        }), 'Заявка на ценную бумагу принята сервером.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.querySelector('[data-security-issue]').addEventListener('submit', event => {
      event.preventDefault();
      if (!securitiesService) { setStatus('Сервер выпуска ценных бумаг недоступен.',true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      const currency = currenciesCache.find(item => String(item.currency_code).toUpperCase() === String(data.currencyCode).toUpperCase());
      if (!currency) { setStatus('Выберите активную валюту для выпуска.',true); return; }
      try {
        const type = data.instrumentType;
        const bond = type === 'bond';
        void run(() => securitiesService.issueInstrument({
          channelId:data.channelId,instrumentType:type,symbol:data.symbol,name:data.name,
          description:data.description,currencyCode:data.currencyCode,
          totalUnits:BigInt(data.totalUnits),
          initialPriceMinorUnits:BigInt(parseFinancialAmount(data.initialPrice,currency.fraction_digits)),
          parValueMinorUnits:bond?BigInt(parseFinancialAmount(data.parValue,currency.fraction_digits)):null,
          couponRateBps:bond?parseFinancialRateBasisPoints(data.couponRate):null,
          couponPeriodDays:bond?Number(data.couponPeriodDays):null,
          maturityAt:bond?new Date(data.maturityAt+'T23:59:59Z').toISOString():null,
          idempotencyKey:makeKey('security-issue')
        }), 'Выпуск зарегистрирован. Первичная позиция зачислена владельцу канала.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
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
      const cashReview = event.target.closest('[data-cash-review]');
      if (cashReview) {
        const requestId = cashReview.getAttribute('data-cash-request-id');
        const decision = cashReview.getAttribute('data-cash-review');
        const note = typeof windowRef.prompt === 'function' ? windowRef.prompt(decision === 'settle' ? 'Подтвердите фактическое исполнение. Комментарий или номер операции (необязательно):' : 'Причина отклонения заявки:') : '';
        if (note === null) return;
        const externalReference = decision === 'settle' ? note : '';
        const adminNote = decision === 'reject' ? note : '';
        void run(() => service.adminReviewCashRequest({ requestId, decision, adminNote, externalReference }),
          decision === 'settle' ? 'Заявка исполнена и проведена по бухгалтерскому журналу.' : 'Заявка отклонена, резерв освобождён.')
          .then(() => refreshCashRequests());
        return;
      }
      const processBondObligations=event.target.closest('[data-security-process-bond-obligations]');
      if(processBondObligations&&securitiesService){
        processBondObligations.disabled=true;
        void (async()=>{
          const result=await securitiesService.processBondObligations({limit:100});
          processBondObligations.disabled=false;
          if(!result.ok){setStatus(securityRpcMessage(result.error),true);return;}
          const c=result.value?.coupons||{},r=result.value?.redemptions||{};
          setStatus('Обработано купонов: '+(c.paid||0)+'; погашений: '+(r.paid||0)+'; ожидают пополнения: '+((c.awaiting_funding||0)+(r.awaiting_funding||0))+'.');
          await refreshSecurities({subscribe:false});
        })();
        return;
      }
      const securityCancel = event.target.closest('[data-security-cancel]');
      if (securityCancel) {
        const orderId = securityCancel.getAttribute('data-security-cancel');
        void run(() => securitiesService.cancelOrder(orderId),'Заявка снята, остаток денежного или бумажного резерва освобождён.');
        return;
      }
      const cancel = event.target.closest('[data-exchange-cancel]');
      if (!cancel) return;
      const orderId = cancel.getAttribute('data-exchange-cancel');
      void run(() => service.cancelOrder(orderId),'Заявка снята, остаток резерва освобождён.');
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
    overlay.querySelector('[data-bank-my-loans]').addEventListener('submit', event => {
      const form = event.target.closest('[data-bank-loan-repay]');
      if (!form) return;
      event.preventDefault();
      if (!bankingService) { setStatus('Банковский RPC недоступен. Платёж не проведён.',true); return; }
      const data = Object.fromEntries(new FormData(form));
      try {
        const contract = bankLoansCache.find(item => item.contract_id === data.contractId);
        if (!contract) throw new Error('Кредитный договор не найден.');
        const amountMinorUnits = BigInt(parseFinancialAmount(data.amount,Number(contract.fraction_digits)));
        void run(() => bankingService.repayLoan({
          contractId:contract.contract_id,amountMinorUnits,idempotencyKey:makeKey('bank-loan-repayment')
        }),'Платёж по кредиту проведён через Ledger.');
      } catch (error) { setStatus(error?.message || String(error),true); }
    });
    overlay.querySelector('[data-deposit-open]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService) { setStatus('Банковский RPC недоступен. Договор не открыт.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const product = depositProductsCache.find(item => item.product_id === data.product && item.product_status === 'active');
        if (!product) throw new Error('Выберите активный депозитный продукт.');
        const amountMinorUnits = parseFinancialAmount(data.amount, Number(product.fraction_digits));
        void run(() => bankingService.openDeposit({
          productId: product.product_id, amountMinorUnits, idempotencyKey: makeKey('bank-deposit-open')
        }), 'Договор вклада открыт. Сумма списана и зафиксирована в Ledger.');
      } catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-loan-apply]').addEventListener('submit', event => {
      event.preventDefault();
      if (!bankingService) { setStatus('Банковский RPC недоступен. Заявка не отправлена.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const product = loanProductsCache.find(item => item.product_id === data.product && item.product_status === 'active' && item.early_repayment_allowed !== true);
        if (!product) throw new Error('Выберите активный кредитный продукт.');
        const amountMinorUnits = parseFinancialAmount(data.amount, Number(product.fraction_digits));
        void run(() => bankingService.applyForLoan({
          productId: product.product_id, amountMinorUnits, firstDueAt: data.firstDue,
          idempotencyKey: makeKey('bank-loan-apply')
        }), 'Заявка отправлена в выбранный банк. Ожидайте решения.');
      } catch (error) { setStatus(error?.message || String(error), true); }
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
        const digits = currencyFractionDigits(data.currencyCode);
        const minimumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.minimum, digits));
        const maximumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.maximum, digits));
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
        const digits = currencyFractionDigits(data.currencyCode);
        const minimumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.minimum, digits));
        const maximumPrincipalMinorUnits = BigInt(parseFinancialAmount(data.maximum, digits));
        const annualRateBasisPoints = parseFinancialRateBasisPoints(data.rate);
        const originationFeeBasisPoints = parseFinancialRateBasisPoints(data.originationFee || '0');
        const lateFeeBasisPoints = parseFinancialRateBasisPoints(data.lateFee || '0');
        const maximumLateFeeMinorUnits = BigInt(parseFinancialAmount(data.maximumLateFee || '0', digits));
        void run(() => bankingService.createLoanProduct({
          bankId: activeBankId, name: data.name, currencyCode: data.currencyCode,
          minimumPrincipalMinorUnits, maximumPrincipalMinorUnits, annualRateBasisPoints,
          termMonths: Number(data.termMonths), repaymentMethod: data.repaymentMethod,
          originationFeeBasisPoints, earlyRepaymentAllowed: data.earlyRepaymentAllowed === 'on',
          lateFeeBasisPoints, maximumLateFeeMinorUnits
        }), 'Кредитный продукт создан как черновик.');
      } catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-finance-bank-select]').addEventListener('change', event => {
      activeBankId = event.currentTarget.value || null;
      void refreshBankProducts();
    });
    overlay.querySelector('[data-finance-refresh]').addEventListener('click', () => {
      setStatus('Обновляем счета и историю операций…');
      void refresh({ announce: true });
      void refreshExchange();
      if (activePane === 'exchange' && activeExchangeView === 'securities') void refreshSecurities();
      void refreshBanking();
      void refreshCashRequests();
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
        'Валютная пара добавлена на биржу. Теперь можно размещать лимитные заявки.');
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
    overlay.querySelector('[data-finance-my-currency]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Финансовый сервер недоступен. Валюта не создана.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const fractionDigits = Number(data.fractionDigits);
        if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) throw new RangeError('Точность валюты должна быть от 0 до 6 знаков.');
        const maxSupplyMinorUnits = String(data.cap ?? '').trim() ? parseFinancialAmount(data.cap, fractionDigits) : null;
        void run(() => service.createMyCurrency({
          currencyCode:String(data.currency).trim().toUpperCase(),name:data.name,symbol:data.symbol,
          fractionDigits,maxSupplyMinorUnits
        }), 'Валюта создана. Вы назначены её владельцем.');
      } catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-finance-issue-my-currency]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service || !recipientResolver) { setStatus('Сервис финансов или поиск получателя недоступен.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void (async () => {
        try {
          const currencyCode = String(data.currency ?? '').trim().toUpperCase();
          const currency = ownedCurrenciesCache.find(item => String(item.currency_code).toUpperCase() === currencyCode);
          if (!currency) throw new Error('Выберите валюту, которой вы владеете.');
          const recipient = await recipientResolver.resolve(data.recipient);
          const amountMinorUnits = parseFinancialAmount(data.amount, Number(currency.fraction_digits ?? 2));
          const label = recipient.username ? recipient.displayName + ' · @' + recipient.username : recipient.displayName;
          const confirmation = 'Выпустить ' + money(amountMinorUnits, currency.fraction_digits, currency.symbol) +
            ' валюты ' + currency.name + ' для ' + label + '?\\nUUID: ' + recipient.userId;
          if (typeof windowRef.confirm === 'function' && !windowRef.confirm(confirmation)) {
            setStatus('Выпуск отменён.'); return;
          }
          await run(() => service.issueMyCurrency({
            userId:recipient.userId,currencyCode,amountMinorUnits,idempotencyKey:makeKey('owner-issue')
          }), 'Выпуск выполнен и зачислен получателю.');
        } catch (error) { setStatus(error?.message || String(error), true); }
      })();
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
    overlay.querySelector('[data-finance-cash-deposit]').addEventListener('submit', event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const currencyCode = String(data.currency || '').toUpperCase();
        const amountMinorUnits = parseFinancialAmount(data.amount, currencyFractionDigits(currencyCode));
        void (async () => {
          const requestId = await run(() => service.createCashRequest({ direction:'deposit',currencyCode,amountMinorUnits,method:data.method,payoutDetails:data.details,idempotencyKey:makeKey('cashdep') }),
            'Заявка на пополнение отправлена. Баланс изменится после проверки поступления.');
          if (requestId) await notifyFinancialAdmins(requestId);
          await refreshCashRequests();
        })();
      } catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-finance-cash-withdrawal]').addEventListener('submit', event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const currencyCode = String(data.currency || '').toUpperCase();
        const amountMinorUnits = parseFinancialAmount(data.amount, currencyFractionDigits(currencyCode));
        void (async () => {
          const requestId = await run(() => service.createCashRequest({ direction:'withdrawal',currencyCode,amountMinorUnits,method:data.method,payoutDetails:data.details,idempotencyKey:makeKey('cashout') }),
            'Заявка на вывод отправлена. Сумма зарезервирована до решения администратора.');
          if (requestId) await notifyFinancialAdmins(requestId);
          await refreshCashRequests();
        })();
      } catch (error) { setStatus(error?.message || String(error), true); }
    });
    overlay.querySelector('[data-finance-enable-admin-push]').addEventListener('click', async () => {
      if (!notificationService) { setStatus('Push-уведомления недоступны в этом клиенте.', true); return; }
      const result = await notificationService.subscribePush();
      if (!result?.ok) { setStatus(result?.error?.message || 'Не удалось подключить push.', true); return; }
      const user = getUser?.();
      if (!user?.id) { setStatus('Не удалось определить администратора.', true); return; }
      const { error } = await client.from('notification_preferences').upsert({
        user_id: user.id, push_enabled: true, updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' });
      if (error) { setStatus('Подписка создана, но не удалось включить push в настройках: ' + error.message, true); return; }
      setStatus('Push включён. Новые финансовые заявки будут отправлять уведомление на это устройство.');
    });
    overlay.querySelector('[data-finance-payment-instructions-form]').addEventListener('submit', event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      void run(() => service.adminSetPaymentInstructions({ currencyCode:data.currency,method:data.method,details:data.details,recipientLabel:data.recipientLabel }),
        'Реквизиты сохранены. Они появятся в форме пополнения пользователей.')
        .then(() => refreshCashRequests());
    });
    documentRef.body.append(overlay);
    documentRef.body.classList.add('rim-finance-open');
    overlay.querySelector('[data-finance-pane-button="' + (activePane || 'wallet') + '"]')?.click();
    if (activePane === 'exchange') overlay.querySelector('[data-exchange-view-button="' + activeExchangeView + '"]')?.click();
    void refresh();
    void refreshExchange();
    void refreshBanking();
  }
  const escapeHandler = event => { if(event.key==='Escape' && overlay) close(); };
  documentRef.addEventListener('keydown',escapeHandler);
  let activePane = 'wallet';
  let activeExchangeView = 'currencies';
  windowRef.rimOpenFinance = open;
  windowRef.rimOpenFinanceSection = pane => open(pane);
  windowRef.rimOpenExchanges = () => windowRef.rimOpenFinanceSection('exchange');
  windowRef.rimOpenBanks = () => windowRef.rimOpenFinanceSection('banks');
  windowRef.rimOpenCurrencies = () => windowRef.rimOpenFinanceSection('exchange');
  windowRef.rimOpenImperialFinance = () => open('exchange','issuance');
  windowRef.rimCloseFinance = close;
  return { open,close,refresh,dispose() {
    close(); documentRef.removeEventListener('keydown',escapeHandler);
    delete windowRef.rimOpenFinance; delete windowRef.rimOpenFinanceSection;
    delete windowRef.rimOpenExchanges; delete windowRef.rimOpenBanks; delete windowRef.rimOpenCurrencies;
    delete windowRef.rimCloseFinance;
  } };
}
