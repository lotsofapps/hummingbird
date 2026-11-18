#!/usr/bin/env node
// Point the Paddle notification destination at the staging tunnel.
//
// This is best effort. Every outcome prints one line and exits 0, so a
// refusal from Paddle never takes staging down and never hides the tunnel URL
// `up` prints afterwards. The API key and the response body are never printed.

const destination = process.argv[2];
const apiBase = (
  process.env.PADDLE_API_BASE || 'https://api.paddle.com'
).replace(/\/+$/, '');
const apiKey = process.env.PADDLE_API_KEY;

function stop(note) {
  console.log(`stg: paddle destination not updated: ${note}`);
  process.exit(0);
}

if (!destination) stop('no destination');
if (!apiKey) stop('PADDLE_API_KEY is not set');

async function call(method, path, body) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  let parsed;
  try {
    parsed = await response.json();
  } catch {
    parsed = undefined;
  }
  return { status: response.status, ok: response.ok, body: parsed };
}

function refusal(result) {
  const error = result.body?.error;
  const code =
    typeof error?.code === 'string'
      ? error.code
      : typeof error?.type === 'string'
        ? error.type
        : 'unknown';
  return `${result.status} ${code}`;
}

try {
  const list = await call('GET', '/notification-settings?per_page=200');
  if (!list.ok) stop(refusal(list));

  const urls = (list.body?.data ?? []).filter(
    (setting) => setting?.type === 'url',
  );
  // Prefer the destination that already names a Paddle callback path, so a
  // second, unrelated webhook on the same account is left alone.
  const staging = urls.filter(
    (setting) =>
      typeof setting.destination === 'string' &&
      setting.destination.includes('/v1/public/provider-callbacks/paddle/'),
  );
  const target =
    staging.length === 1 ? staging[0] : urls.length === 1 ? urls[0] : undefined;
  if (!target) {
    stop(
      `${urls.length} URL destinations and none is uniquely the staging one`,
    );
  }

  const patch = await call('PATCH', `/notification-settings/${target.id}`, {
    destination,
  });
  if (!patch.ok) stop(refusal(patch));

  console.log('stg: paddle destination updated to the tunnel');
} catch (error) {
  stop(`request failed: ${error instanceof Error ? error.message : error}`);
}
