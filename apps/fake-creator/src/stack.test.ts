import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The platform and the creator side are separate deployables. The platform's
// compose file *is* the platform: the moment the fake creator appears there,
// the separation is gone, whatever a README says. The exact service set is
// asserted first so a parse that quietly finds nothing cannot pass.
//
// The same file also pins the deploy-parity rule: one compose file, one
// command, and the env file as the only difference between a laptop and the
// cloud. Two tests carry it, and they are the two the spec declares for ac-54
// and nfr-deploy-parity.

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const platformServices = [
  'postgres',
  'migrate',
  'expire-holds',
  'creator-api',
  'usage-api',
  'edge',
  'cloudflared',
];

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

function serviceBlocks(compose: string): Map<string, string[]> {
  const lines = compose.split('\n');
  const start = lines.findIndex((line) => line.trim() === 'services:');
  if (start < 0) throw new Error('compose file has no services: block');
  const blocks = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const match = /^ {2}([a-z][\w-]*):\s*$/.exec(line);
    if (match) {
      current = [];
      blocks.set(match[1]!, current);
      continue;
    }
    current?.push(line);
  }
  return blocks;
}

function envKeys(env: string): string[] {
  return env
    .split('\n')
    .filter((line) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(line))
    .map((line) => line.slice(0, line.indexOf('=')));
}

function fmVariables(script: string): string[] {
  return [...new Set(script.match(/\bFM_[A-Z_]+/g) ?? [])].sort();
}

describe('stack contract', () => {
  it('keeps the creator-side service out of the platform compose file', () => {
    expect(serviceKeys(read('compose.yaml'))).toEqual(platformServices);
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

  it('starts the same services from one compose file for every environment', () => {
    const compose = read('compose.yaml');
    const services = serviceKeys(compose);

    // The service set is written once, literally. No service name is an
    // expression, so no env value can add, drop or rename a service.
    expect(services).toEqual(platformServices);
    for (const name of services) expect(name).not.toContain('$');

    // Only the tunnel joins behind a profile; the rest of the stack is the
    // same on a laptop and in the cloud.
    const profileLines = compose
      .split('\n')
      .filter((line) => line.trim().startsWith('profiles:'));
    expect(profileLines).toEqual([`    profiles: ['tunnel']`]);

    // The edge is the only published port. Every other service is reachable on
    // the compose network only, which is what makes one compose file safe on a
    // laptop and in the cloud.
    const blocks = serviceBlocks(compose);
    const published = [...blocks]
      .filter(([, lines]) => lines.some((line) => line.trim() === 'ports:'))
      .map(([name]) => name);
    expect(published).toEqual(['edge']);
    expect(
      blocks.get('edge')!.filter((line) => line.includes('FM_EDGE_PORT')),
    ).toHaveLength(1);

    // The image tag is an env value too: one stack definition, one tag choice.
    const imageLines = compose
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('image:'));
    expect(imageLines.length).toBeGreaterThanOrEqual(5);
    expect(
      imageLines.filter((line) => !line.includes('${FM_IMAGE_TAG')),
    ).toEqual([
      // The two third-party bases are pinned images, not platform builds.
      'image: docker.io/library/postgres:17',
      'image: docker.io/cloudflare/cloudflared:latest',
    ]);

    // The two example env files are the proof of "env only": every variable in
    // one is in the other. A variable present in one and missing from the
    // other is exactly the defect this assertion exists for.
    const local = envKeys(read('deploy/env/local.example.env'));
    const staging = envKeys(read('deploy/env/staging.example.env'));
    expect(local.length).toBeGreaterThan(10);
    // Presence is the contract, not line order: a variable in one file and
    // missing from the other is a host-specific value hiding in a script.
    expect([...local].sort()).toEqual([...staging].sort());
    expect(new Set(local).size).toBe(local.length);

    // Both files name the two knobs the compose file reads.
    expect(local).toContain('FM_PROFILE');
    expect(local).toContain('FM_IMAGE_PLATFORM');
    expect(local).toContain('FM_IMAGE_TAG');
  });

  it('differing only in the env file starts the same stack', () => {
    const script = read('scripts/stack.sh');

    // No host branch: the command is the same on every host, and nothing in it
    // asks which operating system is running it.
    expect(script).not.toMatch(/\buname\b/);
    expect(script).not.toMatch(/darwin|bsd|sw_vers/i);
    expect(script).not.toMatch(/\bcase\s+["']?\$\(?uname/);

    // No process supervision: no PID file, no per-process log, no free-port
    // probe, and nothing that kills a process.
    expect(script).not.toMatch(/\bpids?\b|\bpidfile\b/i);
    expect(script).not.toMatch(/free_port|port_free|\blsof\b|\bpgrep\b/);
    expect(script).not.toMatch(/\bkill\b/);

    // The only two things it takes from the environment are the profile and
    // the platform. Every other value reaches compose through --env-file.
    expect(fmVariables(script)).toEqual([
      'FM_ENV_FILE',
      'FM_IMAGE_PLATFORM',
      'FM_PROFILE',
    ]);
    expect(script).toMatch(/\$profile" == tunnel/);
    expect(script).toMatch(/nix_system "\$platform"/);

    // Both verbs that touch the stack go through podman compose, and the env
    // file is always passed as a file, never sourced into this shell.
    expect(script).toMatch(/podman compose|args\+?=\(compose/);
    expect(script).toMatch(/--env-file "\$env_file"/);
    expect(script).not.toMatch(/\bsource\b|\beval\b|\.\s+"\$env_file"/);
  });
});
