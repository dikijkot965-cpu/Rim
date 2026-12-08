import test from 'node:test';
import assert from 'node:assert/strict';
import { createFinancialAccount, assertCanSpend } from '../src/domain/financial-account.js';
const account=(overrides={})=>createFinancialAccount({id:'wallet',ownerType:'user',ownerId:'u1',currencyCode:'LUNA',accountType:'liability',...overrides});
test('overdraft must have a positive explicit cap',()=>{
 assert.throws(()=>account({allowOverdraft:true}),/positive explicit limit/);
 assert.throws(()=>account({overdraftLimitMinorUnits:1n}),/requires allowOverdraft/);
 assert.throws(()=>account({allowOverdraft:true,overdraftLimitMinorUnits:-1n}),/cannot be negative/);
});
test('spending may cross zero only within the configured overdraft cap',()=>{
 const capped=account({allowOverdraft:true,overdraftLimitMinorUnits:100n});
 assert.equal(assertCanSpend(capped,[],[],100n).remainingAvailableMinorUnits,-100n);
 assert.throws(()=>assertCanSpend(capped,[],[],101n),/overdraft limit exceeded/);
 const regular=account();
 assert.throws(()=>assertCanSpend(regular,[],[],1n),/overdraft limit exceeded/);
});
