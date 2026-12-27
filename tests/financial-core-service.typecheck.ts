import { FinancialCoreService } from '../src/application/financial-core-service.js';

const repository = {
  getCurrencies: async () => [],
  getMyAccounts: async () => [],
  getMyTransactions: async (_limit: number) => [],
  getMyHolds: async () => [],
  openWallet: async (_currency: string) => ({}),
  transfer: async (_input: { recipientUserId: string; currencyCode: string; amountMinorUnits: string; idempotencyKey: string }) => ({}),
  createHold: async (_input: { currencyCode: string; amountMinorUnits: string; idempotencyKey: string; expiresAt: string }) => ({}),
  releaseHold: async (_id: string) => ({}),
  createCurrency: async (_input: unknown) => ({}),
  createMyCurrency: async (_input: unknown) => ({}),
  getMyIssuedCurrencies: async () => [],
  issueMyCurrency: async (_input: unknown) => ({}),
  issueToUser: async (_input: unknown) => ({}),
  getPaymentInstructions: async () => ({}),
  getMyCashRequests: async (_limit: number) => [],
  createCashRequest: async (_input: unknown) => ({}),
  adminSetPaymentInstructions: async (_input: unknown) => ({}),
  adminListCashRequests: async (_input: unknown) => [],
  adminReviewCashRequest: async (_input: unknown) => ({}),
  getMarkets: async () => [],
  getOrderBook: async (_id: string, _depth: number) => [],
  getMyOrders: async (_limit: number) => [],
  placeLimitOrder: async (_input: unknown) => ({}),
  cancelOrder: async (_id: string) => ({}),
  createMarket: async (_input: unknown) => ({})
};

const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'user-1' }) });
void service.transfer({
  recipientUserId: 'user-2', currencyCode: 'LUNA',
  amountMinorUnits: 10n, idempotencyKey: 'typecheck-0001'
});
// @ts-expect-error Monetary amounts must not accept floating point values.
void service.transfer({ recipientUserId: 'user-2', currencyCode: 'LUNA', amountMinorUnits: 1.25, idempotencyKey: 'typecheck-0002' });
// @ts-expect-error Minor-unit inputs are BigInt or canonical integer strings, never floating-point numbers.
void service.transfer({ recipientUserId: 'user-2', currencyCode: 'LUNA', amountMinorUnits: 1.25, idempotencyKey: 'typecheck-0002' });
// @ts-expect-error Limit order sides are a closed union.
void service.placeLimitOrder({ marketId: 'market-1', side: 'short', limitPriceMinorUnits: 1n, quantityMinorUnits: 1n, idempotencyKey: 'typecheck-0003' });
