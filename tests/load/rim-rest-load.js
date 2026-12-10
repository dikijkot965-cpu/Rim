import http from 'k6/http';
import { check, sleep } from 'k6';
import { validateLoadTestTarget, parseLoadTestVus, parseAccessTokenPool, validateTokenPoolForVus, parseLoadTestHoldSeconds } from './target-guard.js';

const baseUrl = validateLoadTestTarget({
  baseUrl: __ENV.RIM_LOAD_TEST_BASE_URL,
  projectRef: __ENV.RIM_LOAD_TEST_PROJECT_REF,
  allowStaging: __ENV.RIM_LOAD_TEST_ALLOW_STAGING
});
const vus = parseLoadTestVus(__ENV.RIM_LOAD_TEST_VUS);
const anonKey = __ENV.RIM_LOAD_TEST_ANON_KEY;
const tokenPool = validateTokenPoolForVus(parseAccessTokenPool({
  jsonTokens: __ENV.RIM_LOAD_TEST_ACCESS_TOKENS,
  singleToken: __ENV.RIM_LOAD_TEST_ACCESS_TOKEN
}), vus);
if (!anonKey) throw new Error('Staging anon key is required.');
const holdSeconds = parseLoadTestHoldSeconds(__ENV.RIM_LOAD_TEST_HOLD_SECONDS);

const ramp = [100, 500, 1000, 2500, 5000, 10000].filter(target => target < vus).concat([vus]);
const stages = ramp.map(target => ({ duration: '30s', target }));
stages.push({ duration: String(Math.min(holdSeconds, 120)) + 's', target: vus });
stages.push({ duration: '30s', target: 0 });

export const options = {
  scenarios: { rest_read_only: { executor: 'ramping-vus', startVUs: 0, stages, gracefulRampDown: '30s' } },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<1500'] }
};

const readEndpoints = [
  { path: '/rest/v1/profiles?select=id&limit=1', name: 'profile-id-probe' },
  { path: '/rest/v1/conversation_members?select=conversation_id&limit=50', name: 'membership-read' },
  { path: '/rest/v1/chat_messages?select=id,conversation_id,created_at&order=created_at.desc&limit=20', name: 'message-history-read' }
];

export default function () {
  const endpoint = readEndpoints[__ITER % readEndpoints.length];
  const token = tokenPool[(__VU - 1) % tokenPool.length];
  const response = http.get(baseUrl + endpoint.path, {
    headers: {
      apikey: anonKey,
      Authorization: 'Bearer ' + token,
      Accept: 'application/json'
    },
    tags: { suite: 'rest-read-only', operation: endpoint.name }
  });
  check(response, { [endpoint.name + ' responds 200']: result => result.status === 200 });
  sleep(5);
}
