import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AppearancePreferencesService } from '../src/application/appearance-preferences-service.js';

test('applyTheme sets body dataset and stores local value', () => {
  const store = {};
  const body = { dataset: {} };
  const meta = { content: '', setAttribute(_, v) { this.content = v; } };
  const service = new AppearancePreferencesService({
    client: {},
    getUser: () => null,
    documentRef: {
      body,
      querySelector: () => meta,
      getElementById: () => null
    },
    windowRef: {},
    storage: {
      getItem: k => store[k] || null,
      setItem: (k, v) => { store[k] = v; }
    }
  });
  assert.equal(service.applyTheme('halloween-imperial'), 'halloween-imperial');
  assert.equal(body.dataset.theme, 'halloween-imperial');
  assert.equal(store.rim_theme, 'halloween-imperial');
  assert.equal(meta.content, '#100d19');
});

test('saveSettings aliases halloween-imperial for database', async () => {
  const calls = [];
  const service = new AppearancePreferencesService({
    client: {
      from() {
        return {
          upsert: async payload => { calls.push(payload); return { error: null }; }
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    windowRef: { currentTheme: 'halloween-imperial', currentLanguage: 'ru' },
    storage: { getItem: () => 'halloween-imperial', setItem() {} },
    documentRef: { body: { dataset: {} }, querySelector: () => null, getElementById: () => null }
  });
  const result = await service.saveSettings();
  assert.equal(result.ok, true);
  assert.equal(calls[0].theme, 'halloween');
});

test('new-year theme is allowed locally and maps to the existing database theme constraint', async () => {
  const store={}; const body={dataset:{}}; const calls=[];
  const service=new AppearancePreferencesService({client:{from(){return {upsert:async value=>{calls.push(value);return {error:null};}};}},getUser:()=>({id:'u1'}),documentRef:{body,querySelector:()=>null,getElementById:()=>null},windowRef:{},storage:{getItem:key=>store[key]||null,setItem:(key,value)=>{store[key]=value;}}});
  assert.equal(service.applyTheme('new-year'),'new-year');
  assert.equal(body.dataset.theme,'new-year');
  assert.equal(store.rim_theme,'new-year');
  const saved=await service.saveSettings();
  assert.equal(saved.ok,true);
  assert.equal(calls[0].theme,'imperial');
  assert.equal(calls[0].theme_preference,'new-year');
});

test('server canonical theme wins over legacy alias and survives missing local storage', async () => {
  const body={dataset:{}}; const store={};
  const service=new AppearancePreferencesService({
    client:{from(){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{theme:'imperial',theme_preference:'new-year',language:'ru'},error:null})};}},
    getUser:()=>({id:'u1'}),
    documentRef:{body,querySelector:()=>null,getElementById:()=>null},
    windowRef:{currentTheme:'imperial'},
    storage:{getItem:key=>store[key]||null,setItem:(key,value)=>{store[key]=value;}}
  });
  const result=await service.loadFromServer();
  assert.equal(result.ok,true);
  assert.equal(result.value.theme,'new-year');
  assert.equal(body.dataset.theme,'new-year');
  assert.equal(store.rim_theme,'new-year');
});

test('stored theme is authoritative over a stale in-memory imperial default', () => {
  const service=new AppearancePreferencesService({
    getUser:()=>null,windowRef:{currentTheme:'imperial'},
    storage:{getItem:key=>key==='rim_theme'?'new-year':null,setItem(){}},
    documentRef:{body:{dataset:{}},querySelector:()=>null}
  });
  assert.equal(service.getTheme(),'new-year');
});


test('exact theme preference migration source matches applied production version', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const productionPath = join(root, 'supabase/migrations/20261219143743_rim_exact_theme_preference_v1.sql');
  const staged = join(root, 'supabase', 'staged', ['rim-exact-theme-preference', 'v1.sql'].join('-'));
  assert.equal(existsSync(productionPath), true);
  assert.equal(existsSync(staged), false);
  const sql = readFileSync(productionPath, 'utf8');
  assert.match(sql, /add column if not exists theme_preference text/);
  assert.match(sql, /'new-year'/);
});


test('applying a theme updates the document underlay used by Android system navigation area', () => {
  const rootStyle = { backgroundColor: '' };
  const body = { dataset: {} };
  const store = {};
  const service = new AppearancePreferencesService({
    getUser: () => null,
    documentRef: { body, documentElement: { style: rootStyle }, querySelector: () => null },
    windowRef: {},
    storage: { getItem: key => store[key] || null, setItem: (key, value) => { store[key] = value; } }
  });
  service.applyTheme('dark');
  assert.equal(body.dataset.theme, 'dark');
  assert.equal(rootStyle.backgroundColor, '#101216');
  service.applyTheme('new-year');
  assert.equal(rootStyle.backgroundColor, '#101b2a');
});


test('invalid persisted theme falls back to the supported in-memory theme', () => {
  const service = new AppearancePreferencesService({
    getUser: () => null,
    windowRef: { currentTheme: 'new-year' },
    storage: { getItem: () => 'not-a-rim-theme', setItem() {} },
    documentRef: { body: { dataset: {} }, querySelector: () => null }
  });
  assert.equal(service.getTheme(), 'new-year');
});

test('missing Supabase client returns a controlled local-sync error', async () => {
  const service = new AppearancePreferencesService({
    getUser: () => ({ id: 'u1' }),
    windowRef: { currentTheme: 'imperial', currentLanguage: 'ru' },
    storage: { getItem: () => null, setItem() {} },
    documentRef: { body: { dataset: {} }, querySelector: () => null }
  });
  const result = await service.saveSettings();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Supabase client/);
});
