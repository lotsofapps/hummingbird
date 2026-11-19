import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The staging script tunnels the fake's port publicly, so the fault face must
// stay off there. The smoke runs need it, so they must opt in. Keep both facts
// pinned: a stray FAKE_FAULTS in stg.sh reopens the exposure, and a missing one
// in a smoke script breaks the check with a 404 it cannot explain.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

function script(name: string): string {
  return readFileSync(`${repoRoot}scripts/${name}`, 'utf8');
}

describe('fake creator exposure', () => {
  it('leaves FAKE_FAULTS unset in the public staging script', () => {
    const staging = script('stg.sh');
    expect(staging).not.toMatch(/FAKE_FAULTS/);
    // Nothing in staging serves or probes the fault face either.
    expect(staging).not.toMatch(/fake\/report|fake\/fault/);
  });

  it('waits on /health and opts into faults in the local smoke run', () => {
    const smoke = script('smoke-local.sh');
    expect(smoke).toMatch(/FAKE_FAULTS=1/);
    expect(smoke).toMatch(/\/health" "the fake creator"/);
    expect(script('buyer-smoke.mjs')).toMatch(/FAKE_FAULTS: '1'/);
  });
});
