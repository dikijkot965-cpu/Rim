import {
  FinancialLedgerRepository,
  type FinancialRpcClient,
  type FinancialLimitOrderInput
} from '../../src/infrastructure/supabase/financial-ledger-repository.ts';
import type { FinancialRepository } from '../../src/application/financial-core-service.ts';

const client: FinancialRpcClient = {
  rpc: async (_name, _args) => ({ data: { accepted: true }, error: null })
};
const repository = new FinancialLedgerRepository(client);
const port: FinancialRepository = repository;
const order: FinancialLimitOrderInput = {
  marketId: 'market-1', side: 'buy', limitPriceMinorUnits: '1000',
  quantityMinorUnits: '5', idempotencyKey: 'exchange-order-0001', expiresAt: null
};
void repository.placeLimitOrder(order);
void repository.transfer({
  recipientUserId: 'user-2', currencyCode: 'LUNA',
  amountMinorUnits: 1000n, idempotencyKey: 'finance-transfer-0001'
});
// @ts-expect-error exchange order sides are a closed union.
void repository.placeLimitOrder({ ...order, side: 'market' });
// @ts-expect-error settlement amount is represented in minor units, not decimal currency.
void repository.transfer({ recipientUserId: 'user-2', currencyCode: 'LUNA', amountMinorUnits: 10.5, idempotencyKey: 'finance-transfer-0001' });
void port;
