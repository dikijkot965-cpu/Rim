import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const surface=readFileSync(new URL('../src/composition/financial-surface.js',import.meta.url),'utf8');
const service=readFileSync(new URL('../src/application/channel-securities-service.js',import.meta.url),'utf8');
const repository=readFileSync(new URL('../src/infrastructure/supabase/channel-securities-repository.js',import.meta.url),'utf8');
const styles=readFileSync(new URL('../assets/css/rim-finance-workspace.css',import.meta.url),'utf8');

test('Exchanges exposes a dedicated channel securities workspace and owner issuance form',()=>{
  assert.match(surface,/data-exchange-view-button="securities"/);
  assert.match(surface,/data-exchange-view="securities"/);
  assert.match(surface,/data-security-issue/);
  assert.match(surface,/data-security-channel/);
  assert.match(surface,/data-security-bond-fields/);
  assert.match(surface,/data-security-order/);
  assert.match(surface,/Биржа ценных бумаг ещё не активирована на сервере/);
});

test('securities workspace renders quotes, order book, trade tape, positions and user orders',()=>{
  for(const selector of ['data-security-quote','data-security-instrument-meta','data-security-book','data-security-trades','data-security-positions','data-security-orders']){
    assert.ok(surface.includes(selector),'missing '+selector);
  }
  assert.match(surface,/data-security-cancel/);
  assert.match(surface,/subscribeToQuotes/);
  assert.match(surface,/securityQuoteUnsubscribe/);
});

test('application and repository use authenticated RPC and public-safe Realtime only',()=>{
  assert.match(service,/this\.requireUser\(\)/);
  assert.match(repository,/rim_security_place_limit_order/);
  assert.match(repository,/rim_security_issue_instrument/);
  assert.match(repository,/rim_security_my_channels/);
  assert.match(repository,/postgres_changes/);
  assert.doesNotMatch(repository,/\.from\(['"]rim_private\./);
  assert.doesNotMatch(surface,/\.from\(['"]security_(orders|entries|accounts)/);
});

test('securities styles adapt the order book, portfolio and issuance form to mobile',()=>{
  assert.match(styles,/rim-security-workspace/);
  assert.match(styles,/@media\(max-width:760px\)/);
});

test('bond cashflow and admin obligation surfaces are wired without blocking the market workspace',()=>{
  for(const token of ['data-security-cashflows','data-security-admin-bond-obligations','data-security-process-bond-obligations','renderSecurityCashflows','getMyBondCashflows','listAdminBondObligations','processBondObligations'])assert.ok(surface.includes(token)||service.includes(token)||repository.includes(token),'missing '+token);
  assert.match(surface,/купоны ACT\/365 и номинал выплачиваются через внутренний Ledger/);
  assert.match(surface,/при нехватке средств эмитента выплата ожидает пополнения/);
});
