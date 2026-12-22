#!/usr/bin/env node
// Staging money-path page. One button runs the fake buyer once and shows the
// steps. It is a test tool: it holds the operator and Paddle credentials, so it
// is gated by SMOKE_TOKEN and must run with NODE_ENV other than production.
//
//   SMOKE_TOKEN=... BASE_URL=... USAGE_BASE_URL=... OPERATOR_TOKEN=... \
//   CREATOR_ENDPOINT=... hummingbird_service_secret=... \
//   node apps/fake-buyer/dist/web.js
//
// Environment: PORT (3002), HOST (0.0.0.0), SMOKE_TOKEN (required, 16+ chars),
// BUYER_URL (optional buyer page link), SMOKE_REQUEST_TIMEOUT_MS (75000),
// JOURNAL_DIR (var/runs), plus the five values
// runFakeBuyer needs.

import { createHash, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  assertFakeBuyerEnvironment,
  runFakeBuyer,
  type FakeBuyerFailure,
  type FakeBuyerOptions,
  type FakeBuyerResult,
} from './server.js';

export type SmokeRun = (options: FakeBuyerOptions) => Promise<FakeBuyerResult>;

export type SmokeState =
  | { status: 'idle'; lines: string[] }
  | { status: 'running'; startedAt: string; lines: string[] }
  | {
      status: 'done';
      startedAt: string;
      finishedAt: string;
      lines: string[];
      ok: boolean;
      steps: number;
      runId: string | null;
      failure: FakeBuyerFailure | null;
      itemLink: string | null;
    };

export type SmokeConfig = {
  token: string;
  buyerUrl?: string | undefined;
  options: FakeBuyerOptions;
  run?: SmokeRun | undefined;
};

function sameToken(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(value));
}

function sendHtml(res: ServerResponse): void {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
  });
  res.end(PAGE);
}

type SmokeRunner = {
  authorized(req: IncomingMessage): boolean;
  start(): boolean;
  state(): SmokeState;
};

type RunContext = {
  startedAt: string;
  lines: string[];
  buyerUrl?: string | undefined;
};

function doneState(result: FakeBuyerResult, context: RunContext): SmokeState {
  const itemLink =
    result.ok && result.linkId && context.buyerUrl
      ? `${context.buyerUrl.replace(/\/+$/, '')}/buy/${encodeURIComponent(result.linkId)}`
      : null;
  return {
    status: 'done',
    startedAt: context.startedAt,
    finishedAt: new Date().toISOString(),
    lines: context.lines,
    ok: result.ok,
    steps: result.steps,
    runId: result.runId,
    failure: result.failure,
    itemLink,
  };
}

function failedState(error: unknown, context: RunContext): SmokeState {
  return {
    status: 'done',
    startedAt: context.startedAt,
    finishedAt: new Date().toISOString(),
    lines: context.lines,
    ok: false,
    steps: 0,
    runId: null,
    failure: {
      step: 'run',
      cause: error instanceof Error ? error.message : String(error),
    },
    itemLink: null,
  };
}

function runToCompletion(options: {
  run: SmokeRun;
  config: SmokeConfig;
  lines: string[];
  startedAt: string;
  setState: (state: SmokeState) => void;
  setRunning: (running: boolean) => void;
}): void {
  void options
    .run({
      ...options.config.options,
      write: (line) => {
        options.lines.push(line);
      },
    })
    .then((result) => {
      options.setState(
        doneState(result, {
          startedAt: options.startedAt,
          lines: options.lines,
          buyerUrl: options.config.buyerUrl,
        }),
      );
    })
    .catch((error: unknown) => {
      options.setState(
        failedState(error, {
          startedAt: options.startedAt,
          lines: options.lines,
        }),
      );
    })
    .finally(() => {
      options.setRunning(false);
    });
}

function createSmokeRunner(config: SmokeConfig): SmokeRunner {
  const run = config.run ?? runFakeBuyer;
  let state: SmokeState = { status: 'idle', lines: [] };
  let running = false;
  function authorized(req: IncomingMessage): boolean {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      return false;
    }
    return sameToken(header.slice('Bearer '.length), config.token);
  }
  function start(): boolean {
    if (running) return false;
    running = true;
    const startedAt = new Date().toISOString();
    const lines: string[] = [];
    state = { status: 'running', startedAt, lines };
    runToCompletion({
      run,
      config,
      lines,
      startedAt,
      setState: (next) => {
        state = next;
      },
      setRunning: (value) => {
        running = value;
      },
    });
    return true;
  }
  return { authorized, start, state: () => state };
}

type GetRequest = {
  req: IncomingMessage;
  res: ServerResponse;
  path: string;
  runner: SmokeRunner;
};

function handleGet({ req, res, path, runner }: GetRequest): void {
  if (path === '/') {
    sendHtml(res);
    return;
  }
  if (path === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }
  if (!runner.authorized(req)) {
    sendJson(res, 401, { error: 'unauthorized' });
    return;
  }
  if (path === '/status') {
    sendJson(res, 200, runner.state());
    return;
  }
  sendJson(res, 404, { error: 'not found' });
}

function handleRun(res: ServerResponse, runner: SmokeRunner): void {
  if (!runner.start()) {
    sendJson(res, 409, { error: 'a run is in progress' });
    return;
  }
  sendJson(res, 202, { started: true });
}

function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  runner: SmokeRunner,
): void {
  const path = new URL(req.url ?? '/', 'http://smoke.local').pathname;
  if (req.method === 'GET') {
    handleGet({ req, res, path, runner });
    return;
  }
  if (!runner.authorized(req)) {
    sendJson(res, 401, { error: 'unauthorized' });
    return;
  }
  if (req.method === 'POST' && path === '/run') {
    handleRun(res, runner);
    return;
  }
  sendJson(res, 404, { error: 'not found' });
}

export function createSmokeServer(config: SmokeConfig): Server {
  const runner = createSmokeRunner(config);
  return createServer((req, res) => handleRequest(req, res, runner));
}

function integer(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

const requiredNames = [
  'SMOKE_TOKEN',
  'BASE_URL',
  'USAGE_BASE_URL',
  'OPERATOR_TOKEN',
  'CREATOR_ENDPOINT',
  'hummingbird_service_secret',
] as const;

function failStart(message: string): void {
  process.stderr.write(`smoke: ${message}\n`);
  process.exitCode = 1;
}

function smokeEnvironmentProblem(): string | null {
  try {
    assertFakeBuyerEnvironment(process.env);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const missing = requiredNames.filter((name) => !process.env[name]);
  if (missing.length > 0) return `missing ${missing.join(', ')}`;
  const token = process.env.SMOKE_TOKEN ?? '';
  if (token.length < 16) return 'SMOKE_TOKEN must be at least 16 characters';
  return null;
}

function smokeOptions(): FakeBuyerOptions {
  const options: FakeBuyerOptions = {
    creatorApiUrl: process.env.BASE_URL ?? '',
    usageApiUrl: process.env.USAGE_BASE_URL ?? '',
    operatorToken: process.env.OPERATOR_TOKEN ?? '',
    creatorEndpoint: process.env.CREATOR_ENDPOINT ?? '',
    serviceSecret: process.env.hummingbird_service_secret ?? '',
    requestTimeoutMs: integer('SMOKE_REQUEST_TIMEOUT_MS', 75_000),
  };
  const journalDir = process.env.JOURNAL_DIR;
  if (journalDir) options.journalDir = journalDir;
  return options;
}

function smokeConfig(token: string): SmokeConfig {
  const buyerUrl = process.env.BUYER_URL;
  return {
    token,
    ...(buyerUrl ? { buyerUrl } : {}),
    options: smokeOptions(),
  };
}

function start(): void {
  const problem = smokeEnvironmentProblem();
  if (problem) {
    failStart(problem);
    return;
  }
  const token = process.env.SMOKE_TOKEN ?? '';
  const server = createSmokeServer(smokeConfig(token));
  const port = integer('PORT', 3002);
  const host = process.env.HOST ?? '0.0.0.0';
  server.once('error', (error) => {
    failStart(`failed to start: ${error.message}`);
  });
  server.listen(port, host, () => {
    process.stdout.write(`smoke: listening on http://${host}:${port}\n`);
  });
}

const PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Staging money path</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: #f6f6f4; color: #1b1b1b; }
  main { max-width: 860px; margin: 0 auto; padding: 40px 20px 80px; }
  h1 { font-size: 1.5rem; margin: 0 0 8px; }
  p { margin: 0 0 16px; }
  label { display: block; font-weight: 600; margin-bottom: 6px; }
  .row { display: flex; gap: 8px; margin-bottom: 16px; }
  input { flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid #b8b8b2; border-radius: 6px; font: inherit; background: #fff; color: inherit; }
  button { padding: 8px 14px; border: 1px solid #1b1b1b; border-radius: 6px; font: inherit; background: #fff; color: inherit; cursor: pointer; }
  button.run { border-color: #0b6e4f; background: #0b6e4f; color: #fff; font-weight: 600; }
  button:disabled { opacity: 0.55; cursor: default; }
  .status { min-height: 1.5em; font-weight: 600; }
  .status.failed { color: #a12622; }
  #log { margin-top: 24px; padding: 14px; border: 1px solid #d4d4ce; border-radius: 6px; background: #fff; color: inherit; font: 13px/1.5 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
  a { color: #0b5fa5; }
  @media (prefers-color-scheme: dark) {
    body { background: #121212; color: #ededed; }
    input, button, #log { background: #1d1d1d; border-color: #444; }
    button.run { border-color: #2f9e6f; background: #2f9e6f; color: #08130e; }
    #log { border-color: #333; }
    a { color: #7cc4ff; }
  }
</style>
</head>
<body>
<main>
  <h1>Staging money path</h1>
  <p>Runs the full fake buyer once against staging. Each run creates a creator, Paddle connection, endpoint, item, order and entitlement.</p>
  <label for="token">Access token</label>
  <div class="row">
    <input id="token" type="password" autocomplete="off" spellcheck="false" placeholder="SMOKE_TOKEN">
    <button id="save" type="button">Save</button>
  </div>
  <button id="run" type="button" class="run">Run full buyer</button>
  <p id="status" class="status">Idle.</p>
  <p id="item"></p>
  <pre id="log"></pre>
</main>
<script>
  (function () {
    var KEY = 'hummingbird-smoke-token';
    var tokenInput = document.getElementById('token');
    var runButton = document.getElementById('run');
    var statusEl = document.getElementById('status');
    var itemEl = document.getElementById('item');
    var logEl = document.getElementById('log');
    var timer = null;

    function stored() {
      try { return localStorage.getItem(KEY) || ''; } catch (error) { return ''; }
    }
    function remember() {
      try { localStorage.setItem(KEY, tokenInput.value); } catch (error) {}
    }
    function headers() {
      return { Authorization: 'Bearer ' + tokenInput.value };
    }
    function pretty(line) {
      try {
        var o = JSON.parse(line);
        var out = o.event || 'event';
        if (o.outcome) out += ' — ' + o.outcome;
        if (o.failed_step) out += ' — failed at ' + o.failed_step;
        if (o.cause) out += ' — ' + o.cause;
        if (o.order_id) out += ' — order ' + o.order_id;
        if (o.item_id) out += ' — item ' + o.item_id;
        if (o.entitlement_id) out += ' — entitlement ' + o.entitlement_id;
        return out;
      } catch (error) { return line; }
    }
    function show(state) {
      itemEl.textContent = '';
      if (state.status === 'idle') {
        statusEl.className = 'status';
        statusEl.textContent = 'Idle.';
        logEl.textContent = '';
        return;
      }
      if (state.status === 'running') {
        statusEl.className = 'status';
        statusEl.textContent = 'Running since ' + new Date(state.startedAt).toLocaleTimeString() + '…';
      } else {
        statusEl.className = state.ok ? 'status' : 'status failed';
        statusEl.textContent = state.ok
          ? 'Passed ' + state.steps + ' steps. Run ' + state.runId + '.'
          : 'Failed at ' + (state.failure ? state.failure.step : 'run') + ': ' + (state.failure ? state.failure.cause : 'unknown');
        if (state.itemLink) {
          var link = document.createElement('a');
          link.href = state.itemLink;
          link.target = '_blank';
          link.rel = 'noreferrer';
          link.textContent = 'Open the buyer page';
          itemEl.appendChild(link);
        }
      }
      logEl.textContent = state.lines.map(pretty).join('\n');
    }
    function poll() {
      if (timer) { clearTimeout(timer); timer = null; }
      fetch('/status', { headers: headers() }).then(function (response) {
        if (response.status === 401) { statusEl.textContent = 'Token refused.'; return null; }
        return response.json();
      }).then(function (state) {
        if (!state) return;
        show(state);
        if (state.status === 'running') timer = setTimeout(poll, 1500);
      }).catch(function (error) {
        statusEl.textContent = 'Cannot read status: ' + error;
      });
    }
    document.getElementById('save').addEventListener('click', function () {
      remember();
      statusEl.className = 'status';
      statusEl.textContent = 'Token saved in this browser.';
    });
    runButton.addEventListener('click', function () {
      if (!tokenInput.value) {
        statusEl.className = 'status failed';
        statusEl.textContent = 'Enter the access token first.';
        return;
      }
      remember();
      runButton.disabled = true;
      statusEl.className = 'status';
      statusEl.textContent = 'Starting…';
      fetch('/run', { method: 'POST', headers: headers() }).then(function (response) {
        if (response.status === 401) {
          statusEl.className = 'status failed';
          statusEl.textContent = 'Token refused.';
          runButton.disabled = false;
          return;
        }
        if (response.status === 409) {
          statusEl.textContent = 'A run is already in progress; watching it.';
        }
        poll();
        setTimeout(function () { runButton.disabled = false; }, 2000);
      }).catch(function (error) {
        statusEl.className = 'status failed';
        statusEl.textContent = 'Cannot start: ' + error;
        runButton.disabled = false;
      });
    });
    tokenInput.value = stored();
    if (tokenInput.value) poll();
  })();
</script>
</body>
</html>
`;

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) start();
