import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The staging script tunnels the fake's port publicly, so the fault face is
// reachable there. It is safe only because the fault and report face requires
// the API token, separate from the service secret the creator face requires;
// nothing in staging arms a fault or reads the report. The smoke runs do both,
// so they must send the API token to the report and the service secret to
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

  it('uses separate API token and service secret in the local smoke run', () => {
    const smoke = script('smoke-local.sh');
    expect(smoke).toMatch(/HUMMINGBIRD_API_TOKEN=dev-api-token/);
    expect(smoke).toMatch(/HUMMINGBIRD_SERVICE_SECRET=dev-service-secret/);
    expect(smoke).toMatch(/HUMMINGBIRD_SERVICE_SECRET=dev-service-secret/);
    expect(smoke).toMatch(/\/health" "the fake creator"/);
    expect(smoke).not.toMatch(/FAKE_FAULTS/);

    const buyer = script('buyer-smoke.mjs');
    expect(buyer).toContain('HUMMINGBIRD_API_TOKEN: fakeToken');
    expect(buyer).toContain('HUMMINGBIRD_SERVICE_SECRET: fakeServiceSecret');
    expect(buyer).toContain('HUMMINGBIRD_SERVICE_SECRET: fakeServiceSecret');
    expect(buyer).toContain('Bearer ${fakeToken}');
    expect(buyer).not.toMatch(/FAKE_FAULTS/);
  });
});
