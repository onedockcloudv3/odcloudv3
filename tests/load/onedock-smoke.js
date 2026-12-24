import http from 'k6/http';
import {check, sleep} from 'k6';
import {Rate} from 'k6/metrics';

const failures = new Rate('onedock_failures');
const base = (__ENV.BASE_URL || 'https://onedock.cloud').replace(/\/$/, '');
export const options = {
  scenarios: {
    ramp: {executor: 'ramping-vus', startVUs: 1, stages: [
      {duration: '1m', target: 5}, {duration: '2m', target: 20},
      {duration: '2m', target: 50}, {duration: '1m', target: 0}
    ], gracefulRampDown: '30s'}
  },
  thresholds: {http_req_failed: ['rate<0.02'], http_req_duration: ['p(95)<2000'], onedock_failures: ['rate<0.02']}
};

export default function () {
  for (const path of ['/health', '/ready', '/', '/help', '/contact']) {
    const response = http.get(base + path, {tags: {path}, timeout: '15s'});
    const ok = check(response, {[path + ' returns expected status']: r => r.status >= 200 && r.status < 400});
    failures.add(!ok);
  }
  sleep(1);
}

// Run only against a dedicated staging/test account for authenticated upload/download
// scenarios. Do not add production customer credentials or run destructive tests here.
