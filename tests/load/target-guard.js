const PRODUCTION_PROJECT_REFS = new Set([
  'xxvcsaomkyknudoaixbs',
  'rmfjdzlybnuxywnqhcaj'
]);

export function validateLoadTestTarget({ baseUrl, projectRef, allowStaging }) {
  if (allowStaging !== 'YES') throw new Error('Load tests require explicit RIM_LOAD_TEST_ALLOW_STAGING=YES.');
  if (typeof projectRef !== 'string' || !/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error('RIM_LOAD_TEST_PROJECT_REF must be a 20-character Supabase project ref.');
  }
  if (PRODUCTION_PROJECT_REFS.has(projectRef)) throw new Error('Refusing to generate load against a known production RIM project.');
  let target;
  try { target = new URL(baseUrl); } catch { throw new Error('RIM_LOAD_TEST_BASE_URL must be a valid absolute URL.'); }
  if (target.protocol !== 'https:' || target.username || target.password) {
    throw new Error('Load-test target must use HTTPS and must not contain credentials.');
  }
  if (target.hostname !== projectRef + '.supabase.co') throw new Error('URL hostname must exactly match RIM_LOAD_TEST_PROJECT_REF.');
  if (target.pathname !== '/' || target.search || target.hash) {
    throw new Error('Provide the Supabase project origin only; paths and query strings are not accepted.');
  }
  return target.origin;
}

export function parseLoadTestVus(value) {
  const vus = Number(value || 1000);
  if (!Number.isInteger(vus) || vus < 1 || vus > 10000) throw new Error('RIM_LOAD_TEST_VUS must be an integer from 1 to 10000.');
  return vus;
}
