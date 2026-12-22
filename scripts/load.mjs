#!/usr/bin/env node
// Load check for the Usage API hold path.
//
//   BASE_URL=http://127.0.0.1:3001 \
//   hummingbird_api_token=<key> ENTITLEMENT_ID=<uuid> ACCESS_SECRET=<secret> \
//   UNITS=1 REQUESTS=200 CONCURRENCY=50 node scripts/load.mjs
//
// Exits non-zero when any request fails. The entitlement needs enough quota
// for REQUESTS holds of UNITS units.

const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:3001').replace(
  /\/$/,
  '',
);
const apiToken = process.env.hummingbird_api_token;
const entitlementId = process.env.ENTITLEMENT_ID;
const accessSecret = process.env.ACCESS_SECRET;
const operation = process.env.OPERATION ?? 'call';
const requests = Number(process.env.REQUESTS ?? 200);
const concurrency = Number(process.env.CONCURRENCY ?? 50);
const units = Number(process.env.UNITS ?? 1);

if (!apiToken) throw new Error('hummingbird_api_token is required');
if (!entitlementId) throw new Error('ENTITLEMENT_ID is required');
if (!accessSecret) throw new Error('ACCESS_SECRET is required');
if (!Number.isInteger(requests) || requests < 1)
  throw new Error('REQUESTS must be a positive integer');
if (!Number.isInteger(concurrency) || concurrency < 1)
  throw new Error('CONCURRENCY must be a positive integer');
if (!Number.isInteger(units) || units < 1)
  throw new Error('UNITS must be a positive integer');

const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const durations = [];
const statuses = new Map();
let next = 0;

async function worker() {
  while (true) {
    const index = next++;
    if (index >= requests) return;
    const started = performance.now();
    try {
      const response = await fetch(`${baseUrl}/v1/usage/hold`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          entitlement_id: entitlementId,
          access_secret: accessSecret,
          operation,
          units,
          ttl_seconds: 300,
          idempotency_key: `load-${runId}-${index}`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
      await response.arrayBuffer();
    } catch {
      statuses.set('error', (statuses.get('error') ?? 0) + 1);
    }
    durations.push(performance.now() - started);
  }
}

function percentile(sorted, fraction) {
  const index = Math.min(
    sorted.length - 1,
    Math.ceil(fraction * sorted.length) - 1,
  );
  return sorted[index];
}

const startedAt = performance.now();
await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsed = (performance.now() - startedAt) / 1000;
const sorted = [...durations].sort((left, right) => left - right);
const failed = [...statuses.entries()].filter(([status]) => status !== 200);

console.log(
  JSON.stringify(
    {
      requests,
      concurrency,
      seconds: Number(elapsed.toFixed(2)),
      requests_per_second: Number((requests / elapsed).toFixed(1)),
      statuses: Object.fromEntries(statuses),
      latency_ms: {
        p50: Number(percentile(sorted, 0.5).toFixed(1)),
        p90: Number(percentile(sorted, 0.9).toFixed(1)),
        p99: Number(percentile(sorted, 0.99).toFixed(1)),
        max: Number(sorted[sorted.length - 1].toFixed(1)),
      },
    },
    null,
    2,
  ),
);

if (failed.length > 0) process.exitCode = 1;
