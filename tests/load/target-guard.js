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

export function parseAccessTokenPool({ jsonTokens, singleToken }) {
  let tokens = [];
  if (jsonTokens) {
    try { tokens = JSON.parse(jsonTokens); }
    catch { throw new Error('RIM_LOAD_TEST_ACCESS_TOKENS must be a JSON array of access tokens.'); }
    if (!Array.isArray(tokens) || tokens.some(token => typeof token !== 'string' || !token.trim())) {
      throw new Error('RIM_LOAD_TEST_ACCESS_TOKENS must contain only non-empty strings.');
    }
  } else if (singleToken) {
    tokens = [singleToken];
  }
  tokens = tokens.map(token => token.trim()).filter(Boolean);
  if (!tokens.length) throw new Error('Provide a staging access-token pool or one dedicated test-user token.');
  if (new Set(tokens).size !== tokens.length) throw new Error('Staging access-token pool must not contain duplicate tokens.');
  return tokens;
}

/**
 * Keep the load model from accidentally representing thousands of sessions
 * with one test identity. Allow at most ten VUs per dedicated staging account.
 */
export function validateTokenPoolForVus(tokens, vus, maxSessionsPerAccount = 10) {
  if (!Array.isArray(tokens) || !tokens.length) throw new Error('A non-empty staging access-token pool is required.');
  if (!Number.isInteger(vus) || vus < 1 || vus > 10000) throw new Error('VU count must be an integer from 1 to 10000.');
  const minimumAccounts = Math.ceil(vus / maxSessionsPerAccount);
  if (tokens.length < minimumAccounts) {
    throw new Error('This load profile requires at least ' + minimumAccounts + ' distinct staging test accounts for ' + vus + ' VUs (maximum ' + maxSessionsPerAccount + ' sessions per account).');
  }
  return tokens;
}

/**
 * Bound the sustained socket hold so a manual workflow cannot accidentally
 * run an unbounded or malformed staging test.
 */
export function parseLoadTestHoldSeconds(value, fallback = 600) {
  const seconds = value == null || value === '' ? fallback : Number(value);
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 900) {
    throw new Error('RIM_LOAD_TEST_HOLD_SECONDS must be an integer from 60 to 900.');
  }
  return seconds;
}
