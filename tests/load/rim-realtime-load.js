import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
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
const holdSeconds = parseLoadTestHoldSeconds(__ENV.RIM_LOAD_TEST_HOLD_SECONDS);
if (!anonKey) throw new Error('Staging anon key is required.');

const joinSuccess = new Rate('rim_realtime_join_success');
const joinLatency = new Trend('rim_realtime_join_latency_ms', true);
const joinTimeouts = new Rate('rim_realtime_join_timeout');
const joinTimeoutMs = 15000;
const ramp = [100, 500, 1000, 2500, 5000, 10000].filter(target => target < vus).concat([vus]);
const stages = ramp.map(target => ({ duration: '30s', target }));
const scenarioHoldSeconds = holdSeconds + ramp.length * 30 + 60;
stages.push({ duration: String(holdSeconds) + 's', target: vus });
stages.push({ duration: '30s', target: 0 });

export const options = {
  scenarios: { realtime_connections: { executor: 'ramping-vus', startVUs: 0, stages, gracefulRampDown: '30s' } },
  thresholds: {
    ws_connecting: ['p(95)<5000'],
    rim_realtime_join_success: ['rate>0.99'],
    rim_realtime_join_latency_ms: ['p(95)<5000'],
    rim_realtime_join_timeout: ['rate<0.01']
  }
};

export default function () {
  const accessToken = tokenPool[(__VU - 1) % tokenPool.length];
  const startedAt = Date.now();
  let recorded = false;
  let joinedSuccessfully = false;
  let ref = 1;
  const wsUrl = baseUrl.replace(/^https:/, 'wss:')
    + '/realtime/v1/websocket?apikey=' + encodeURIComponent(anonKey)
    + '&vsn=1.0.0';

  const response = ws.connect(wsUrl, {
    headers: { Authorization: 'Bearer ' + accessToken },
    tags: { suite: 'realtime-connections' }
  }, socket => {
    socket.on('open', () => {
      socket.send(JSON.stringify({
        topic: 'realtime:public:rim-load-test',
        event: 'phx_join',
        payload: { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, private: false } },
        ref: '1',
        join_ref: '1'
      }));
    });
    socket.on('message', raw => {
      let message;
      try { message = JSON.parse(raw); } catch { return; }
      if (message.event === 'phx_reply' && message.ref === '1' && !recorded) {
        recorded = true;
        const joined = message.payload?.status === 'ok';
        joinedSuccessfully = joined;
        joinSuccess.add(joined ? 1 : 0);
        joinTimeouts.add(0);
        if (joined) joinLatency.add(Date.now() - startedAt);
      }
    });
    socket.on('error', () => {
      if (!recorded) {
        recorded = true;
        joinSuccess.add(0);
        joinTimeouts.add(0);
      }
    });
    socket.setTimeout(() => {
      if (recorded) return;
      recorded = true;
      joinSuccess.add(0);
      joinTimeouts.add(1);
      socket.close();
    }, joinTimeoutMs);
    socket.setInterval(() => {
      ref += 1;
      socket.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref) }));
    }, 25000);
    socket.setTimeout(() => socket.close(), holdSeconds * 1000);
  });

  check(response, { 'Realtime websocket upgraded': result => result && result.status === 101 });
  if (!recorded) {
    joinSuccess.add(0);
    joinTimeouts.add(0);
  }
  // Keep this VU from starting another iteration; the scenario's ramp-down ends it.
  // The bound covers the maximum configured scenario duration, not an arbitrary hour.
  sleep(scenarioHoldSeconds);
}
