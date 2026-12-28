import {
  CentralBankPolicyService,
  type RecordPolicyDecisionInput,
  type SetRcbOfficialInput
} from '../../src/application/central-bank-policy-service.ts';
import {
  CentralBankPolicyRepository,
  type SupabaseRpcClient
} from '../../src/infrastructure/supabase/central-bank-policy-repository.ts';

const rpc: SupabaseRpcClient = {
  rpc: async (_name, _args) => ({ data: { ok: true }, error: null })
};
const repository = new CentralBankPolicyRepository(rpc);
const service = new CentralBankPolicyService({
  repository,
  getUser: async () => ({ id: 'authenticated-user' })
});
const decision: RecordPolicyDecisionInput = {
  currencyCode: 'LUNA',
  policyRateBasisPoints: 900,
  reserveRatioBasisPoints: 500,
  depositFacilityRateBasisPoints: 800,
  lendingFacilityRateBasisPoints: 1100,
  effectiveAt: '2030-01-01T00:00:00.000Z',
  reason: 'Policy committee decision',
  idempotencyKey: 'rcb-policy-2026-001'
};
const syncResolverService = new CentralBankPolicyService({ repository, getUser: () => ({ id: 'sync-user' }) });
const appointment: SetRcbOfficialInput = {
  userId: '00000000-0000-4000-8000-000000000001',
  role: 'chair',
  active: true,
  reason: 'Appoint independent chair'
};
void service.recordDecision(decision);
void syncResolverService.canRecordPolicy();
void service.setOfficial(appointment);
void service.listHistory('LUNA', 25);
// @ts-expect-error policy rates are integer basis points, not decimal strings.
void service.recordDecision({ ...decision, policyRateBasisPoints: '9%' });
// @ts-expect-error appointment roles are a closed domain.
void service.setOfficial({ ...appointment, role: 'superadmin' });
