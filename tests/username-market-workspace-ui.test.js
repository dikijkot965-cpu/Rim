import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const surface=await readFile(new URL('../src/composition/financial-surface.js',import.meta.url),'utf8');
const css=await readFile(new URL('../assets/css/rim-finance-workspace.css',import.meta.url),'utf8');

test('username exchange is a first-class sibling view in Finance → Exchanges',()=>{
 assert.match(surface,/data-exchange-view-button="names">Биржа имён/);
 assert.match(surface,/data-finance-pane="exchange" data-exchange-view="names"/);
 assert.match(surface,/activeExchangeView === 'names'/);
 assert.match(surface,/selected === 'names'.*refreshUsernameMarket/s);
});
test('username exchange provides browse, user listing, platform inventory and personal listing forms',()=>{
 for(const token of ['data-username-market-search','data-username-market-listings','data-username-market-my-listings','data-username-market-create','data-username-market-admin-form']) {
  assert.ok(surface.includes(token),'missing '+token);
 }
 assert.match(surface,/data-username-market-admin-form[\s\S]*?hidden/);
});
test('username exchange actions use the validated application service',()=>{
 for(const token of ['UsernameMarketService','UsernameMarketRepository','usernameMarketService.listListings','usernameMarketService.listMyListings','usernameMarketService.canAdmin','usernameMarketService.createListing','usernameMarketService.adminListUnclaimed','usernameMarketService.buy','usernameMarketService.cancelListing']) {
  assert.ok(surface.includes(token),'missing '+token);
 }
});
test('username exchange has responsive layout rules',()=>{
 assert.match(css,/\.rim-username-market-layout/);
 assert.match(css,/\.rim-username-market-search/);
 assert.match(css,/@media\(max-width:760px\)/);
});
