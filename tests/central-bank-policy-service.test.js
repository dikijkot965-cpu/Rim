import test from 'node:test';
import assert from 'node:assert/strict';
import { CentralBankPolicyService } from '../src/application/central-bank-policy-service.js';
import { CentralBankPolicyRepository } from '../src/infrastructure/supabase/central-bank-policy-repository.js';

const valid = (overrides = {}) => ({
  currencyCode: 'LUNA',
  policyRateBasisPoints: 900,
  reserveRatioBasisPoints: 500,
  depositFacilityRateBasisPoints: 800,
  lendingFacilityRateBasisPoints: 1100,
  effectiveAt: '2030-01-01T00:00:00.000Z',
  reason: 'Policy committee decision',
  idempotencyKey: 'rcb-policy-2026-001',
  ...overrides
});

test('policy service fails closed before repository access without authentication', async () => {
  let calls = 0;
  const service = new CentralBankPolicyService({
    repository: { recordPolicyDecision: async () => { calls++; } },
    getUser: async () => null
  });
  const result = await service.recordDecision(valid());
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Authentication/);
  assert.equal(calls, 0);
});

test('policy service validates the interest-rate corridor and bounded integer basis points', async () => {
  const calls = [];
  const service = new CentralBankPolicyService({
    repository: { recordPolicyDecision: async input => { calls.push(input); return { decision_id: 'd1' }; } },
    getUser: async () => ({ id: 'chair-user' })
  });
  assert.equal((await service.recordDecision(valid())).ok, true);
  assert.equal(calls[0].currencyCode, 'LUNA');
  assert.equal(calls[0].policyRateBasisPoints, 900);
  assert.equal('decidedBy' in calls[0], false);
  assert.equal((await service.recordDecision(valid({ depositFacilityRateBasisPoints: 901 }))).ok, false);
  assert.equal((await service.recordDecision(valid({ reserveRatioBasisPoints: 10001 }))).ok, false);
  assert.equal((await service.recordDecision(valid({ policyRateBasisPoints: 100001 }))).ok, false);
});

test('policy service requires a timezone-qualified timestamp, reason and idempotency key', async () => {
  const service = new CentralBankPolicyService({
    repository: { recordPolicyDecision: async () => ({}) },
    getUser: async () => ({ id: 'chair-user' })
  });
  assert.equal((await service.recordDecision(valid({ effectiveAt: '2030-01-01' }))).ok, false);
  assert.equal((await service.recordDecision(valid({ effectiveAt: '2030-02-31T00:00:00.000Z' }))).ok, false);
  assert.equal((await service.recordDecision(valid({ reason: '  ' }))).ok, false);
  assert.equal((await service.recordDecision(valid({ idempotencyKey: 'x' }))).ok, false);
  assert.equal((await service.recordDecision(valid({ currencyCode: 'bad code' }))).ok, false);
});

test('official appointments validate target identity and role before server authorization', async () => {
  const calls = [];
  const service = new CentralBankPolicyService({
    repository: { setOfficial: async input => { calls.push(input); return 'appointment-1'; } },
    getUser: async () => ({ id: 'platform-admin' })
  });
  const result = await service.setOfficial({
    userId: '00000000-0000-4000-8000-000000000001',
    role: 'chair', active: true, reason: 'Appoint independent chair'
  });
  assert.equal(result.ok, true);
  assert.equal(calls[0].role, 'chair');
  assert.equal((await service.setOfficial({ userId: 'not-a-uuid', role: 'chair', active: true, reason: 'Valid reason' })).ok, false);
  assert.equal((await service.setOfficial({ userId: '00000000-0000-4000-8000-000000000001', role: 'superadmin', active: true, reason: 'Valid reason' })).ok, false);
  assert.equal((await service.setOfficial({ userId: '00000000-0000-4000-8000-000000000001', role: 'chair', active: 'true', reason: 'Valid reason' })).ok, false);
  assert.equal(calls.length, 1);
});

test('policy history is currency-scoped and bounded', async () => {
  const calls = [];
  const service = new CentralBankPolicyService({
    repository: { listPolicyHistory: async (...args) => { calls.push(args); return []; } },
    getUser: async () => ({ id: 'viewer' })
  });
  assert.equal((await service.listHistory('LUNA', 25)).ok, true);
  assert.deepEqual(calls, [['LUNA', 25]]);
  assert.equal((await service.listHistory('LUNA', 101)).ok, false);
});

test('policy repository calls only the named RPCs and preserves integer basis-point values', async () => {
  const calls = [];
  const repository = new CentralBankPolicyRepository({
    rpc: async (name, args) => { calls.push({ name, args }); return { data: { ok: true }, error: null }; }
  });
  await repository.recordPolicyDecision(valid());
  await repository.setOfficial({ userId: 'u1', role: 'chair', active: true, reason: 'Appoint chair' });
  await repository.listPolicyHistory('LUNA', 10);
  assert.equal(calls[0].name, 'rim_rcb_record_policy_decision');
  assert.equal(calls[0].args.p_policy_rate_basis_points, 900);
  assert.equal(calls[0].args.p_reserve_ratio_basis_points, 500);
  assert.equal(calls[1].name, 'rim_rcb_set_official');
  assert.deepEqual(calls[1].args, { p_user_id: 'u1', p_role: 'chair', p_active: true, p_reason: 'Appoint chair' });
  assert.equal(calls[2].name, 'rim_rcb_policy_history');
  assert.deepEqual(calls[2].args, { p_currency_code: 'LUNA', p_limit: 10 });
});

test('policy repository propagates server-side authorization and RPC failures', async () => {
  const failure = new Error('rcb_chair_required');
  const repository = new CentralBankPolicyRepository({
    rpc: async () => ({ data: null, error: failure })
  });
  await assert.rejects(() => repository.recordPolicyDecision(valid()), failure);
});

test('official-management permission is resolved from the server role-check RPC', async () => {
  const calls = [];
  const service = new CentralBankPolicyService({
    repository: { canManageOfficials: async () => { calls.push('canManageOfficials'); return true; } },
    getUser: async () => ({ id:'admin-user' })
  });
  const result = await service.canManageOfficials();
  assert.equal(result.ok, true);
  assert.equal(result.value, true);
  assert.deepEqual(calls, ['canManageOfficials']);
});

test('repository reads superadmin capability only through the dedicated RPC', async () => {
  const calls = [];
  const repository = new CentralBankPolicyRepository({
    rpc: async (name, args) => { calls.push({ name, args }); return { data:true, error:null }; }
  });
  assert.equal(await repository.canManageOfficials(), true);
  assert.deepEqual(calls, [{ name:'rim_rcb_can_manage_officials', args:undefined }]);
});

test('active-chair policy permission is resolved from the server capability RPC', async () => {
  const calls = [];
  const service = new CentralBankPolicyService({
    repository: { canRecordPolicy: async () => { calls.push('canRecordPolicy'); return true; } },
    getUser: async () => ({ id:'chair-user' })
  });
  const result = await service.canRecordPolicy();
  assert.equal(result.ok, true);
  assert.equal(result.value, true);
  assert.deepEqual(calls, ['canRecordPolicy']);
});

test('repository reads active-chair policy capability only through its RPC', async () => {
  const calls = [];
  const repository = new CentralBankPolicyRepository({
    rpc: async (name, args) => { calls.push({ name, args }); return { data:true, error:null }; }
  });
  assert.equal(await repository.canRecordPolicy(), true);
  assert.deepEqual(calls, [{ name:'rim_rcb_can_record_policy', args:undefined }]);
});
