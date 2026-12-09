import { FinancialCoreService } from '../application/financial-core-service.js';
import { FinancialLedgerRepository } from '../infrastructure/supabase/financial-ledger-repository.js';
import { formatDecimalAmount, parseDecimalAmount } from '../domain/money.js';

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const makeKey = prefix => prefix + '-' + (globalThis.crypto?.randomUUID?.() || (Date.now() + '-' + Math.random().toString(36).slice(2)));

export function parseFinancialAmount(value, fractionDigits = 2) {
  return parseDecimalAmount(String(value ?? '').trim().replace(',', '.'), Number(fractionDigits ?? 2)).toString();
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
  let overlay = null, busy = false, marketsCache = [], activeMarketId = null;

  const money = (minor, digits = 2, symbol = '') => formatFinancialAmount(minor, digits, symbol);
  let accountsCache = [];
  const setStatus = (message, isError = false) => {
    const status = overlay?.querySelector('[data-finance-status]');
    if (status) { status.textContent = message; status.dataset.error = isError ? 'true' : 'false'; }
  };
  const renderAccounts = accounts => {
    accountsCache = Array.isArray(accounts) ? accounts : [];
    const target = overlay?.querySelector('[data-finance-accounts]');
    if (!target) return;
    if (!accountsCache.length) {
      target.innerHTML = '<div class="rim-finance-empty">Счетов пока нет. Создайте счёт по коду активной внутренней валюты.</div>';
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
  async function refresh({ announce = false } = {}) {
    if (!overlay || !getUser?.()?.id) return;
    if (!service) {
      renderAccounts([]);
      setStatus('Финансовый сервер не подключён в этой среде. Авторизация RIM доступна; операции отключены.', true);
      return;
    }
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
    if (busy) return;
    if (!service) {
      setStatus('Supabase RPC-клиент недоступен. Финансовая операция не отправлена.', true);
      return;
    }
    busy = true;
    overlay?.querySelectorAll('button').forEach(button => { button.disabled = true; });
    setStatus('Обрабатываем запрос…');
    try {
      const result = await operation();
      if (!result?.ok) throw result?.error || new Error('Операция не выполнена.');
      setStatus(successMessage || 'Операция выполнена.');
      await refresh();
      await refreshExchange();
      return result.value;
    } catch (error) {
      setStatus(error?.message || String(error), true);
      return null;
    } finally {
      busy = false;
      overlay?.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  }
  function close() {
    overlay?.remove(); overlay = null;
    documentRef.body.classList.remove('rim-finance-open');
  }
  function open() {
    if (!getUser?.()?.id) { notify('Для доступа к финансовому разделу необходимо войти в RIM.'); return; }
    if (overlay) { overlay.hidden = false; return; }
    overlay = documentRef.createElement('section');
    overlay.className = 'rim-finance-overlay';
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.setAttribute('aria-labelledby','rimFinancePanelTitle');
    overlay.innerHTML = '<div class="rim-finance-panel"><header class="rim-finance-panel-head"><div><div class="rim-finance-entry-kicker">RIM · INTERNAL LEDGER</div><h2 id="rimFinancePanelTitle">Финансовая система</h2><p>Внутренние виртуальные единицы · без реальных платежей</p></div><div class="rim-finance-head-actions"><button type="button" class="rim-finance-refresh" data-finance-refresh aria-label="Обновить финансовые данные">Обновить</button><button type="button" class="rim-finance-close" data-finance-close aria-label="Закрыть">×</button></div></header><div class="rim-finance-panel-content"><div><div class="rim-finance-section-title">Мои счета</div><div data-finance-accounts><div class="rim-finance-empty">Загружаем счета…</div></div></div><div><div class="rim-finance-section-title">Последние операции</div><div data-finance-transactions><div class="rim-finance-empty">Загружаем историю…</div></div></div><div class="rim-finance-forms"><form data-finance-open-wallet class="rim-finance-form"><h3>Открыть счёт</h3><label>Код валюты<input name="currency" required maxlength="12" pattern="[A-Za-z][A-Za-z0-9_-]{1,11}" placeholder="например, RIM"></label><button type="submit">Открыть внутренний счёт</button></form><form data-finance-transfer class="rim-finance-form"><h3>Перевод пользователю</h3><label>ID получателя<input name="recipient" required autocomplete="off" placeholder="UUID пользователя"></label><div class="rim-finance-form-row"><label>Валюта<input name="currency" required maxlength="12" placeholder="RIM"></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="10,00"></label></div><button type="submit">Выполнить перевод</button></form><form data-finance-hold class="rim-finance-form"><h3>Резервирование</h3><div class="rim-finance-form-row"><label>Валюта<input name="currency" required maxlength="12" placeholder="RIM"></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,6})?" placeholder="5,00"></label></div><button type="submit">Создать резерв на 24 часа</button></form><details class="rim-finance-admin"><summary>Управление валютой · только администратор</summary><form data-exchange-create-market class="rim-finance-form"><h3>Открыть торговый рынок</h3><div class="rim-finance-form-row"><label>Базовая валюта<input name="base" required maxlength="12" placeholder="RIM"></label><label>Валюта котировки<input name="quote" required maxlength="12" placeholder="LUNA"></label></div><button type="submit">Создать рынок</button><small>Только администратор. Обе валюты должны быть активны.</small></form><form data-finance-currency class="rim-finance-form"><label>Код<input name="currency" required maxlength="12" placeholder="RIM"></label><label>Название<input name="name" required maxlength="80" placeholder="Римская единица"></label><label>Символ<input name="symbol" required maxlength="12" placeholder="ℛ"></label><label>Лимит выпуска, в основных единицах (необязательно)<input name="cap" inputmode="decimal" placeholder="1000000"></label><button type="submit">Создать внутреннюю валюту</button></form><form data-finance-issue class="rim-finance-form"><h3>Начисление внутренней валюты</h3><label>ID пользователя<input name="user" required autocomplete="off" placeholder="UUID получателя"></label><div class="rim-finance-form-row"><label>Валюта<input name="currency" required maxlength="12" placeholder="RIM"></label><label>Сумма<input name="amount" required inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" placeholder="100,00"></label></div><button type="submit">Начислить средства</button><p class="rim-finance-disclaimer">Только для администратора. Право выпуска повторно проверяется сервером.</p></form></details></div><div class="rim-finance-exchange" data-finance-exchange><div class="rim-exchange-heading"><div><span>RIM EXCHANGE</span><h3>Биржа внутренних валют</h3><p>Лимитные заявки · стакан · расчёты через финансовый реестр</p></div><select data-exchange-market aria-label="Торговый рынок"></select></div><div class="rim-exchange-order-entry"><form data-exchange-order class="rim-finance-form"><h4>Новая лимитная заявка</h4><label>Направление<select name="side"><option value="buy">Купить</option><option value="sell">Продать</option></select></label><label>Цена за 1 базовую единицу<input name="price" data-exchange-price required inputmode="decimal" placeholder="Цена в валюте котировки"></label><label>Количество<input name="quantity" data-exchange-quantity required inputmode="decimal" placeholder="Количество базовой валюты"></label><button type="submit" data-exchange-submit>Разместить заявку</button><small>Средства блокируются до исполнения, отмены или истечения заявки.</small></form><div class="rim-exchange-book-wrap"><h4>Стакан заявок</h4><div data-exchange-book><div class="rim-finance-empty">Загрузка рынка…</div></div></div></div><div class="rim-exchange-lower"><section><h4>Последние сделки</h4><div data-exchange-trades><div class="rim-finance-empty">Загрузка…</div></div></section><section><h4>Мои активные заявки</h4><div data-exchange-orders><div class="rim-finance-empty">Загрузка…</div></div></section></div></div><div class="rim-finance-status" data-finance-status role="status" aria-live="polite">Подключаем финансовый RPC…</div><p class="rim-finance-disclaimer">Операции выполняются серверными Supabase RPC с проверкой прав, баланса и идемпотентности. Модуль не принимает и не выводит реальные деньги.</p></div></div>';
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
      const cancel = event.target.closest('[data-exchange-cancel]');
      if (!cancel) return;
      const orderId = cancel.getAttribute('data-exchange-cancel');
      void run(() => service.cancelOrder(orderId),'Заявка снята, остаток резерва освобождён.');
    });
    overlay.querySelector('[data-finance-refresh]').addEventListener('click', () => {
      setStatus('Обновляем счета и историю операций…');
      void refresh({ announce: true });
      void refreshExchange();
    });
    overlay.querySelector('[data-finance-open-wallet]').addEventListener('submit', event => {
      event.preventDefault();
      const code = new FormData(event.currentTarget).get('currency');
      void run(() => service.openWallet(code), 'Счёт открыт.');
    });
    overlay.querySelector('[data-finance-transfer]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Supabase RPC-клиент недоступен. Перевод не отправлен.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const currencyCode = String(data.currency ?? '').trim().toUpperCase();
        const account = accountsCache.find(item => String(item.currency_code ?? '').toUpperCase() === currencyCode);
        if (!account) throw new Error('Сначала откройте счёт в указанной валюте.');
        const amountMinorUnits = parseFinancialAmount(data.amount, account.fraction_digits ?? 2);
        void run(() => service.transfer({ recipientUserId:data.recipient,currencyCode,amountMinorUnits,idempotencyKey:makeKey('transfer') }), 'Перевод проведён.');
      } catch (error) {
        setStatus(error?.message || String(error), true);
      }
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
    overlay.querySelector('[data-finance-currency]').addEventListener('submit', event => {
      event.preventDefault();
      if (!service) { setStatus('Supabase RPC-клиент недоступен. Валюта не создана.', true); return; }
      const data = Object.fromEntries(new FormData(event.currentTarget));
      try {
        const maxSupplyMinorUnits = String(data.cap ?? '').trim() ? parseFinancialAmount(data.cap, 2) : null;
        void run(() => service.createCurrency({ currencyCode:data.currency,name:data.name,symbol:data.symbol,fractionDigits:2,maxSupplyMinorUnits }), 'Внутренняя валюта создана.');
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
        const amountMinorUnits = parseFinancialAmount(data.amount, 2);
        void run(() => service.issueToUser({ userId:data.user,currencyCode,amountMinorUnits,idempotencyKey:makeKey('issue') }), 'Средства начислены.');
      } catch (error) {
        setStatus(error?.message || String(error), true);
      }
    });
    documentRef.body.append(overlay);
    documentRef.body.classList.add('rim-finance-open');
    void refresh();
    void refreshExchange();
  }
  const escapeHandler = event => { if(event.key==='Escape' && overlay) close(); };
  documentRef.addEventListener('keydown',escapeHandler);
  windowRef.rimOpenFinance = open;
  windowRef.rimCloseFinance = close;
  return { open,close,refresh,dispose() { close(); documentRef.removeEventListener('keydown',escapeHandler); delete windowRef.rimOpenFinance; delete windowRef.rimCloseFinance; } };
}
