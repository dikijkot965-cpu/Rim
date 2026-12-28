import {
  createChannelSecurity,
  calculateBondCoupon,
  calculateEquityMarketValue,
  assertChannelSecurityTradable,
  type ChannelSecurity
} from '../../src/domain/channel-securities.ts';
import {
  ChannelSecuritiesService,
  type SecurityIssueInstrumentInput,
  type SecurityLimitOrderInput
} from '../../src/application/channel-securities-service.ts';
import {
  ChannelSecuritiesRepository,
  type ChannelSecuritiesRpcClient
} from '../../src/infrastructure/supabase/channel-securities-repository.ts';

const equity = createChannelSecurity({
  type: 'equity', channelId: 'channel-1', issuerUserId: 'issuer-1',
  code: 'RIMCH01', name: 'RIM Channel', totalUnits: '1000000',
  quoteCurrencyCode: 'LUNA', initialPriceMinorUnits: '2500'
});
const security: ChannelSecurity = equity;
void calculateBondCoupon({ parValueMinorUnits: '1000', units: 10n, couponRateBps: 500, couponPeriodDays: 180 });
void calculateEquityMarketValue({ priceMinorUnits: '2500', outstandingUnits: 1000n });
void assertChannelSecurityTradable(security, { channelActive: true, issuerVerified: true, marketActive: true });

const rpc: ChannelSecuritiesRpcClient = {
  rpc: async (_name, _args) => ({ data: [], error: null }),
  channel: (_name) => ({
    on: (_event, _filter, _callback) => ({ on: (_e, _f, _cb) => ({ on: () => { throw new Error(); }, subscribe: () => undefined }), subscribe: () => undefined }),
    subscribe: () => undefined
  }),
  removeChannel: (_channel) => undefined
};
const repository = new ChannelSecuritiesRepository(rpc);
const service = new ChannelSecuritiesService({ repository, getUser: () => ({ id: 'user-1' }) });
const issuance: SecurityIssueInstrumentInput = {
  channelId: 'channel-1', instrumentType: 'equity', symbol: 'RIMCH01',
  name: 'RIM Channel', currencyCode: 'LUNA', totalUnits: '1000',
  initialPriceMinorUnits: '2500', idempotencyKey: 'security-issue-0001'
};
const order: SecurityLimitOrderInput = {
  marketId: 'market-1', side: 'buy', limitPriceMinorUnits: '2500',
  quantityUnits: '10', idempotencyKey: 'security-order-0001'
};
void service.issueInstrument(issuance);
void service.placeLimitOrder(order);
// @ts-expect-error security order side is a closed union.
void service.placeLimitOrder({ ...order, side: 'market' });
// @ts-expect-error securities issuance accepts only equity or bond.
void service.issueInstrument({ ...issuance, instrumentType: 'fund' });
void service.subscribeToQuotes('market-1', tick => { void tick; });
