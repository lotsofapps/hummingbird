import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The staging script tunnels the fake's port publicly, so the fault face is
// reachable there. It is safe only because the fault and report face requires
// the server key, separate from the endpoint secret the creator face requires;
// nothing in staging arms a fault or reads the report. The smoke runs do both,
// so they must send the server key to the report and the endpoint secret to
// the creator face. Keep both facts pinned: a stray FAKE_FAULTS would reopen
// the old switch, and a missing key in a smoke script breaks the check with a
// 401 it cannot explain.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

function script(name: string): string {
  return readFileSync(`${repoRoot}scripts/${name}`, 'utf8');
}

describe('fake creator exposure', () => {
  it('leaves the fault face unarmed in the public staging script', () => {
    const staging = script('stg.sh');
    expect(staging).not.toMatch(/FAKE_FAULTS/);
    // Nothing in staging serves or probes the fault face either.
    expect(staging).not.toMatch(/fake\/report|fake\/fault/);
  });

  it('uses separate server and endpoint secrets in the local smoke run', () => {
    const smoke = script('smoke-local.sh');
    expect(smoke).toMatch(/HUMMINGBIRD_SERVER_KEY=dev-server-key/);
    expect(smoke).toMatch(/HUMMINGBIRD_ENDPOINT_SECRET=dev-endpoint-secret/);
    expect(smoke).toMatch(/CREATOR_BEARER_TOKEN=dev-endpoint-secret/);
    expect(smoke).toMatch(/\/health" "the fake creator"/);
    expect(smoke).not.toMatch(/FAKE_FAULTS/);

    const buyer = script('buyer-smoke.mjs');
    expect(buyer).toContain('HUMMINGBIRD_SERVER_KEY: fakeToken');
    expect(buyer).toContain('HUMMINGBIRD_ENDPOINT_SECRET: fakeEndpointSecret');
    expect(buyer).toContain('CREATOR_BEARER_TOKEN: fakeEndpointSecret');
    expect(buyer).toContain('Bearer ${fakeToken}');
    expect(buyer).not.toMatch(/FAKE_FAULTS/);
  });
});
