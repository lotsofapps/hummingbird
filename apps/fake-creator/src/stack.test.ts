import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The platform and the creator side are separate deployables. The platform's
// compose file *is* the platform: the moment the fake creator appears there,
// the separation is gone, whatever a README says. The exact service set is
// asserted first so a parse that quietly finds nothing cannot pass.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

function read(relative: string): string {
  return readFileSync(`${repoRoot}${relative}`, 'utf8');
}

function serviceKeys(compose: string): string[] {
  const lines = compose.split('\n');
  const start = lines.findIndex((line) => line.trim() === 'services:');
  if (start < 0) throw new Error('compose file has no services: block');
  const keys: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const match = /^ {2}([a-z][\w-]*):\s*$/.exec(line);
    if (match) keys.push(match[1]!);
  }
  return keys;
}

describe('stack contract', () => {
  it('keeps the creator-side service out of the platform compose file', () => {
    expect(serviceKeys(read('compose.yaml'))).toEqual([
      'postgres',
      'migrate',
      'expire-holds',
      'creator-api',
      'usage-api',
      'edge',
    ]);
    // Not by name, and not by its fault gate either.
    expect(read('compose.yaml')).not.toMatch(
      /fake-creator|fake_buyer|FAKE_FAULTS/,
    );

    // The creator side stands on its own: its own project, service and port.
    const creator = read('deploy/creator-test/compose.yaml');
    expect(creator).toMatch(/^name: creator-test$/m);
    expect(serviceKeys(creator)).toEqual(['fake-creator']);
    expect(creator).toMatch(/\$\{PORT:-4100\}:\$\{PORT:-4100\}/);
  });
});
