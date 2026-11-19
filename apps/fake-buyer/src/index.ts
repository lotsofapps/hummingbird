#!/usr/bin/env node
// One fake buyer run against a running dev stack. See server.ts for the steps.
//
//   BASE_URL=http://127.0.0.1:3000 USAGE_BASE_URL=http://127.0.0.1:3001 \
//   OPERATOR_TOKEN=<token> CREATOR_ENDPOINT=http://127.0.0.1:4100/creator \
//   CREATOR_BEARER_TOKEN=dev-creator-token PADDLE_API_KEY=... \
//   PADDLE_WEBHOOK_SECRET=... node apps/fake-buyer/dist/index.js
//
// Environment: BASE_URL (3000), USAGE_BASE_URL (3001), OPERATOR_TOKEN,
// CREATOR_ENDPOINT, CREATOR_BEARER_TOKEN, PADDLE_API_KEY,
// PADDLE_WEBHOOK_SECRET (all required), PADDLE_BUSINESS_ID, JOURNAL_DIR
// (default var/runs). scripts/demo.sh starts the stack and runs this once.
//
// It is a development and test tool. NODE_ENV=production is refused. A failing
// step exits non-zero and never stops the stack it drove.

import { assertFakeBuyerEnvironment, runFakeBuyer } from './server.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    process.stderr.write(`fake-buyer: missing ${name}\n`);
    process.exit(1);
  }
  return value;
}

function baseUrl(name: string, fallback: string): string {
  return (process.env[name] ?? fallback).replace(/\/$/, '');
}

try {
  assertFakeBuyerEnvironment(process.env);
} catch (error) {
  process.stderr.write(
    `fake-buyer: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
}

const result = await runFakeBuyer({
  creatorApiUrl: baseUrl('BASE_URL', 'http://127.0.0.1:3000'),
  usageApiUrl: baseUrl('USAGE_BASE_URL', 'http://127.0.0.1:3001'),
  operatorToken: required('OPERATOR_TOKEN'),
  creatorEndpoint: required('CREATOR_ENDPOINT'),
  creatorBearerToken: required('CREATOR_BEARER_TOKEN'),
  paddleApiKey: required('PADDLE_API_KEY'),
  paddleWebhookSecret: required('PADDLE_WEBHOOK_SECRET'),
  ...(process.env.PADDLE_BUSINESS_ID
    ? { paddleBusinessId: process.env.PADDLE_BUSINESS_ID }
    : {}),
  ...(process.env.JOURNAL_DIR ? { journalDir: process.env.JOURNAL_DIR } : {}),
});

if (result.ok) {
  process.stdout.write(
    `fake-buyer: run ${result.runId} passed ${result.steps} steps; journal ${result.journalPath}\n`,
  );
} else {
  const failure = result.failure;
  process.stderr.write(
    `fake-buyer: run ${result.runId} failed at step ${
      failure?.step ?? 'run'
    }: ${failure?.cause ?? 'unknown'}; journal ${result.journalPath}\n`,
  );
  process.exitCode = 1;
}
