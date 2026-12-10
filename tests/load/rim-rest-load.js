import http from 'k6/http';
import { check, sleep } from 'k6';
import { validateLoadTestTarget, parseLoadTestVus } from './target-guard.js';

const baseUrl = validateLoadTestTarget({
  baseUrl: __ENV.RIM_LOAD_TEST_BASE_URL,
  projectRef: __ENV.RIM_LOAD_TEST_PROJECT_REF,
  allowStaging: __ENV.RIM_LOAD_TEST_ALLOW_STAGING
});
const vus = parseLoadTestVus(__ENV.RIM_LOAD_TEST_VUS);
const anonKey = __ENV.RIM_LOAD_TEST_ANON_KEY;
const accessToken = __ENV.RIM_LOAD_TEST_ACCESS_TOKEN;
if (!anonKey || !accessToken) throw new Error('Staging anon key and dedicated test-user access token are required.');

const ramp = [100, 500, 1000, 2500, 5000, 10000].filter(target => target < vus).concat([vus]);
const stages = ramp.map(target => ({ duration: '30s', target }));
stages.push({ duration: '2m', target: vus });
stages.push({ duration: '30s', target: 0 });

export const options = {
  scenarios: { rest_read_only: { executor: 'ramping-vus', startVUs: 0, stages, gracefulRampDown: '30s' } },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<1500'] }
};

export default function () {
  const response = http.get(baseUrl + '/rest/v1/profiles?select=id&limit=1', {
    headers: {
      apikey: anonKey,
      Authorization: 'Bearer ' + accessToken,
      Accept: 'application/json'
    },
    tags: { suite: 'rest-read-only', operation: 'profile-id-probe' }
  });
  check(response, { 'PostgREST responds 200': result => result.status === 200 });
  sleep(5);
}
