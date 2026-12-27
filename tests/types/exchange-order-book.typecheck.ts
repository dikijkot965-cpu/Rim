import {
  createLimitOrder,
  matchLimitOrders
} from '../../src/domain/exchange-order-book.ts';
import type {
  LimitOrder,
  LimitOrderFill,
  LimitOrderInput,
  OrderBookMatchResult,
  OrderSide
} from '../../src/domain/exchange-order-book.ts';

const side: OrderSide = 'buy';
const buyInput: LimitOrderInput = {
  id: 'buy-typecheck',
  marketId: 'RUB-LUNA',
  ownerId: 'buyer',
  side,
  quoteCurrencyCode: 'LUNA',
  limitPriceMinorUnits: 100n,
  quantityUnits: 10n
};
const sellInput: LimitOrderInput = {
  ...buyInput,
  id: 'sell-typecheck',
  ownerId: 'seller',
  side: 'sell'
};
const buy: LimitOrder = createLimitOrder(buyInput);
const result: OrderBookMatchResult = matchLimitOrders([buyInput], [sellInput], {
  asOf: '2027-01-01T00:00:00.000Z'
});
const fills: readonly LimitOrderFill[] = result.fills;

// @ts-expect-error order sides are restricted to buy or sell
const invalidSide: OrderSide = 'hold';

void [buy, fills, invalidSide];
