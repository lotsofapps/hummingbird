import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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

function serviceBlock(compose: string, service: string): string {
  const lines = compose.split('\n');
  const start = lines.findIndex((line) => line === `  ${service}:`);
  if (start < 0) throw new Error(`compose file has no ${service}: service`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}[a-z][\w-]*:\s*$/.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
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

    // Two services are optional and each is behind a named profile: the
    // bundled database (a laptop) and the tunnel (a cloud host). Everything
    // else is the same stack in both places, selected by the env file.
    const profileLines = compose
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('profiles:'));
    expect(profileLines).toEqual([
      `profiles: ['local']`,
      `profiles: ['tunnel']`,
    ]);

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

  it('leaves the bundled database to a laptop', () => {
    const compose = read('compose.yaml');
    const blocks = serviceBlocks(compose);

    // The one service a fleet does not run: DATABASE_URL names a managed
    // server there. A profile is how one compose file serves both.
    expect(blocks.get('postgres')!.join('\n')).toMatch(/profiles: \['local'\]/);

    // Nothing may wait on a service an inactive profile leaves out - compose
    // refuses to start such a service. The order belongs to stack.sh, which
    // starts the database alone and reads its health first.
    for (const [name, lines] of blocks) {
      expect({
        name,
        waits: /^\s+postgres:\s*$/m.test(lines.join('\n')),
      }).toEqual({ name, waits: false });
    }

    // The script keeps that order: the wait happens only when the env file
    // asked for the profile, so a fleet host starts straight into `migrate`.
    const script = read('scripts/stack.sh');
    expect(script).toMatch(
      /if has_profile local; then\n\s+compose up -d postgres\n\s+wait_healthy postgres/,
    );
  });

  it('pulls the platform images from the registry the env names', () => {
    const compose = read('compose.yaml');
    const platformImages = compose
      .split('\n')
      .map((line) => line.trim())
      .filter(
        (line) => line.startsWith('image:') && line.includes('flea-market-'),
      );

    // Four services, five image lines: the jobs image runs two commands.
    expect(platformImages).toHaveLength(5);
    for (const line of platformImages) {
      // The registry is a value in the env file, empty on a laptop that
      // builds its own images and named on a host that pulls them.
      expect(line).toMatch(
        /^image: '\$\{FM_IMAGE_REGISTRY:-\}flea-market-[a-z-]+:\$\{FM_IMAGE_TAG/,
      );
    }
  });

  it('pulls on a host that does not build', () => {
    const script = read('scripts/stack.sh');

    // A fleet host receives its images; it never runs `build`. The verb is in
    // the usage text and goes through compose like every other verb.
    expect(script).toMatch(/^ {2}pull {4}/m);
    expect(script).toMatch(
      /build \| push \| pull \| up \| down \| logs \| status\)/,
    );
    expect(script).toMatch(/cmd_pull\(\) \{/);
    expect(script).toMatch(/compose pull/);
  });

  it('pushes what this host built, and runs the registry on its own', () => {
    const script = read('scripts/stack.sh');

    // The build loads localhost/<name>:<tag>; the fleet asks for
    // <registry>/<name>:<tag>. Push makes that one difference and invents no
    // version of its own: the tag is the one the image already carries.
    expect(script).toMatch(/^ {2}push {4}/m);
    expect(script).toMatch(/cmd_push\(\) \{/);
    expect(script).toMatch(/\$\{ref#localhost\/\}/);
    expect(script).toMatch(/podman tag "\$ref" "\$\{registry\}\$\{name\}"/);
    expect(script).toMatch(/podman push "\$\{registry\}\$\{name\}"/);

    // The registry is a separate deployable with its own project, service and
    // port - it is never a member of the platform stack.
    const registry = read('deploy/registry/compose.yaml');
    expect(registry).toMatch(/^name: flea-market-registry$/m);
    expect(serviceKeys(registry)).toEqual(['registry']);
    expect(registry).toMatch(/image: docker\.io\/library\/registry:2/);
    expect(registry).toMatch(/\$\{REGISTRY_PORT:-5000\}:5000/);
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

    // Four values are read from the env file: the profiles to enable, the
    // platform to build, the registry to pull from, and the edge port the
    // readiness gate probes. Every other value reaches compose through
    // --env-file.
    expect(fmVariables(script)).toEqual([
      'FM_EDGE_PORT',
      'FM_ENV_FILE',
      'FM_IMAGE_PLATFORM',
      'FM_IMAGE_REGISTRY',
      'FM_PROFILE',
    ]);
    expect(script).toMatch(/--profile "\$p"/);
    expect(script).toMatch(/nix_system "\$platform"/);

    // Both verbs that touch the stack go through podman compose, and the env
    // file is always passed as a file, never sourced into this shell.
    expect(script).toMatch(/podman compose|args\+?=\(compose/);
    expect(script).toMatch(/--env-file "\$env_file"/);
    expect(script).not.toMatch(/\bsource\b|\beval\b|\.\s+"\$env_file"/);
  });

  it('promotes a release by moving a tag, and builds nothing', () => {
    const workflow = read('.github/workflows/promote.yml');

    // A pull-based fleet has nothing to push to: the hosts watch one tag, so
    // moving that tag is the deploy.
    expect(workflow).toMatch(/gh workflow run promote\.yml/);
    expect(workflow).toMatch(
      /concurrency:\n {2}group: promote-\$\{\{ inputs\.environment \}\}/,
    );

    // The environment is what carries the approval rule, so the job names it
    // instead of encoding a flag here.
    expect(workflow).toMatch(/environment: \$\{\{ inputs\.environment \}\}/);
    expect(workflow).toMatch(/options: \[stg, prd\]/);

    // A tag that was never released is refused before anything moves.
    expect(workflow).toMatch(/imagetools inspect "\$probe"/);
    expect(workflow).toMatch(/is not a release/);

    // Re-pointing a manifest is registry to registry: no build, no push, and
    // the default set is the four images the contract names. A staging caller
    // narrows it to the roles that fleet runs.
    expect(workflow).not.toMatch(/nix build|docker push/);
    expect(workflow).toMatch(
      /ROLES: \$\{\{ inputs\.roles \|\| 'creator-api usage-api jobs edge' \}\}/,
    );
    expect(workflow).toMatch(/for name in \$\{ROLES\}; do/);
    expect(workflow).toMatch(/--tag "\$\{image\}:\$\{ENVIRONMENT\}"/);
    expect(workflow).toMatch(/"\$\{image\}:\$\{TAG\}"/);

    // Moving the tag is not the same as the fleet running it. The target says
    // which second step it needs, so one command is enough for a human.
    expect(workflow).toMatch(
      /file="deploy\/targets\/\$\{ENVIRONMENT\}\/adapter"/,
    );
    expect(workflow).toMatch(
      /adapter: \$\{\{ steps\.adapter\.outputs\.adapter \}\}/,
    );
    expect(workflow).toMatch(
      /if: needs\.promote\.outputs\.adapter == 'render'/,
    );
    expect(workflow).toMatch(
      /uses: \.\/\.github\/workflows\/deploy-render\.yml/,
    );
    // A compose target has no control plane to call, so the summary gives the
    // two commands instead of pretending to deploy.
    expect(workflow).toMatch(/scripts\/stack\.sh up --env-file/);
  });

  it("implements the contract where traffic and TLS are the platform's job", () => {
    const contract = JSON.parse(read('deploy/roles.json')) as {
      roles: Record<
        string,
        { kind: string; image: string; health?: string; commands?: string[] }
      >;
    };
    const blueprint = read('deploy/targets/stg/render.yaml');
    // `name` and `type` are the first two keys of every entry here, so an entry
    // starts at the two-space dash.
    const entries = blueprint.split(/^ {2}- /m).slice(1);
    const withText = (text: string) => entries.filter((e) => e.includes(text));

    // A web role is a service running a published image, with the image the
    // contract names. Nothing is built here.
    for (const [name, role] of Object.entries(contract.roles)) {
      if (role.kind !== 'web') continue;
      const services = withText(`name: flea-market-${name}`);
      expect(services).toHaveLength(1);
      const service = services[0] ?? '';
      expect(service).toContain('runtime: image');
      expect(service).toContain(`flea-market-${role.image}:`);
      expect(service).toContain(`healthCheckPath: ${role.health}`);
      // The workspace has 750 instance hours a month, so nothing here may ask
      // for a paid instance: a paid plan is not the free tier with more room,
      // it is a bill.
      expect(service).toContain('plan: free');
    }
    // No image is built here: a web role runs a published image, and the
    // platform pulls it. The two builds in this file belong to the static site
    // and to the fixture below, neither of which has an image to run.
    const images = entries.filter((e) => e.includes('runtime: image'));
    expect(images).toHaveLength(2);
    for (const service of images) {
      expect(service).not.toMatch(/buildCommand|dockerfilePath|dockerContext/);
    }
    expect(entries.filter((e) => /plan: (?!free)/.test(e))).toEqual([]);

    // No task role runs here, and that is the free plan talking: a free
    // instance runs no pre-deploy hook and Render's cron services are paid
    // only. The migration runs inside each service at startup instead. The
    // sweep is scheduled off the target - sweep-stg.yml runs the promoted jobs
    // image every ten minutes - so no cron entry may appear here.
    expect(blueprint).not.toMatch(/^\s*preDeployCommand:/m);
    expect(entries.filter((e) => e.includes('type: cron'))).toEqual([]);
    expect(entries.filter((e) => e.includes('dockerCommand'))).toEqual([]);

    // The proxy role is optional, and this target does not need it: the platform
    // terminates TLS and routes traffic, so there is no host to put an edge on.
    expect(withText('name: flea-market-edge')).toEqual([]);
    expect(blueprint).not.toContain('cloudflared');

    // The dashboard is a static site: Render builds it from this repository, so
    // it costs no instance hours, which is the only reason a third service fits
    // in the free workspace. It is the one artifact here whose bytes a release
    // did not smoke, so the facts that keep it usable are asserted: it
    // publishes the app's build, every path falls back to index.html, and the
    // API paths before that fallback are proxied to the two services. The proxy
    // keeps the browser on this one origin, so the session cookie is
    // first-party; the bundle names no API host and calls those paths.
    const statics = entries.filter((e) => e.includes('runtime: static'));
    expect(statics).toHaveLength(2);
    const dashboard = withText('name: flea-market-dashboard')[0] ?? '';
    expect(dashboard).toContain('name: flea-market-dashboard');
    expect(dashboard).toContain('staticPublishPath: apps/dashboard/dist');
    // Nobody deploys this site: Render rebuilds it on each commit to the
    // branch, which is why the deploy workflow holds no hook for it.
    expect(dashboard).toMatch(/branch: master/);
    expect(dashboard).toMatch(/autoDeploy: true/);
    expect(dashboard).toMatch(
      /- type: rewrite\n\s+source: \/\*\n\s+destination: \/index\.html/,
    );
    expect(dashboard).toContain('pnpm --filter @flea-market/contracts build');
    // engine-strict refuses a Node outside the range every package asks for,
    // so the version is pinned instead of left to the platform default.
    expect(dashboard).toMatch(/- key: NODE_VERSION\n\s+value: '24'/);
    // The API paths are proxied to the services' own hosts, derived from their
    // names here, because a rename that left a destination behind would point
    // the browser at a host that does not exist. Specific prefixes come before
    // the `/v1/*` catch-all and the SPA fallback last, because Render applies
    // the first matching rule.
    const creatorName = /name: (flea-market-creator-api-sg)/.exec(
      blueprint,
    )?.[1];
    const usageName = /name: (flea-market-usage-api-sg)/.exec(blueprint)?.[1];
    expect(creatorName).toBeDefined();
    expect(usageName).toBeDefined();
    expect(dashboard).toContain(
      `destination: https://${usageName}.onrender.com/v1/usage/*`,
    );
    expect(dashboard).toContain(
      `destination: https://${usageName}.onrender.com/v1/entitlements/*`,
    );
    expect(dashboard).toContain(
      `destination: https://${creatorName}.onrender.com/v1/*`,
    );
    expect(dashboard).toContain(
      `destination: https://${creatorName}.onrender.com/auth/*`,
    );
    const routeOrder = [
      'source: /v1/usage/*',
      'source: /v1/entitlements/*',
      'source: /v1/*',
      'source: /auth/*',
      'source: /store',
      'source: /store/*',
      'source: /*',
    ].map((rule) => dashboard.indexOf(rule));
    for (const index of routeOrder) expect(index).toBeGreaterThanOrEqual(0);
    expect([...routeOrder].sort((a, b) => a - b)).toEqual(routeOrder);
    // Same-origin paths: an absolute base here would put the browser back on a
    // different site, where mobile browsers withhold the session cookie.
    expect(dashboard).not.toContain('VITE_CREATOR_API_URL');
    // A static site talks to no database, so it holds no database credential.
    expect(dashboard).not.toContain('DATABASE_URL');

    // Hummingbird is the dashboard's build under /store. It is its own site, so
    // its publish path and build match the dashboard's, it falls back to
    // index.html for its own deep links, and the dashboard proxies /store to it
    // by name. The prefix is stripped, so the destination carries no /store.
    const storeSite = withText('name: hummingbird-store');
    expect(storeSite).toHaveLength(1);
    const hummingbird = storeSite[0] ?? '';
    expect(hummingbird).toContain('runtime: static');
    expect(hummingbird).toContain('staticPublishPath: apps/dashboard/dist');
    expect(hummingbird).toMatch(/branch: master/);
    expect(hummingbird).toMatch(/autoDeploy: true/);
    expect(hummingbird).toContain('pnpm --filter @flea-market/dashboard build');
    expect(hummingbird).toMatch(/- key: NODE_VERSION\n\s+value: '24'/);
    expect(hummingbird).toMatch(
      /- type: rewrite\n\s+source: \/\*\n\s+destination: \/index\.html/,
    );
    expect(dashboard).toContain(
      'destination: https://hummingbird-store.onrender.com/*',
    );
    expect(dashboard).toContain(
      'destination: https://hummingbird-store.onrender.com/\n',
    );

    // The fake creator is the second thing here that is not a role, and for the
    // same reason as the static site: it is the counterparty, not the platform.
    // It exists so staging can be exercised by hand without a laptop awake and
    // a re-attach after every restart. Three properties keep it honest - it is
    // built from this repository rather than pinned as an image, so no released
    // tag points at a test double; its probe is liveness, because waking it
    // cheaply is the whole point; and its fault face is off, because those
    // routes are unauthenticated on a public host.
    const fixtures = entries.filter((e) => e.includes('runtime: node'));
    expect(fixtures).toHaveLength(1);
    const fixture = fixtures[0] ?? '';
    expect(fixture).toContain('name: flea-market-fake-creator-sg');
    expect(fixture).toContain('plan: free');
    expect(fixture).toContain('healthCheckPath: /health');
    expect(fixture).toContain(
      'pnpm --filter @flea-market/fake-creator... build',
    );
    expect(fixture).toContain(
      'startCommand: node apps/fake-creator/dist/index.js',
    );
    expect(fixture).toMatch(/- key: HOST\n\s+value: 0\.0\.0\.0/);
    expect(fixture).toMatch(/- key: FAKE_FAULTS\n\s+value: '0'/);
    // Capacity is a lifetime counter, not a concurrency limit, so the fixture
    // must start with enough room for repeated manual testing.
    expect(fixture).toMatch(/- key: CAPACITY\n\s+value: '50'/);
    expect(fixture).toMatch(/- key: CREATOR_TOKEN\n\s+sync: false/);
    // It is staging's fixture alone: the other target carries no blueprint, and
    // nothing outside staging's target may name it either.
    expect(read('deploy/targets/prd/target.conf')).not.toContain(
      'fake-creator',
    );

    // The database is Neon, outside the platform. A Render Postgres would be
    // the one paid resource here, and its free tier is deleted 30 days after
    // creation, so the blueprint provisions no database at all. The URL is a
    // secret, entered in the dashboard and never a value in this file.
    expect(blueprint).not.toMatch(/^databases:/m);
    expect(blueprint).not.toContain('fromDatabase');
    expect(blueprint).not.toContain('postgresMajorVersion');
    const consumers = withText('key: DATABASE_URL');
    // One per instance, and none for the static site.
    expect(consumers.length).toBe(images.length);
    for (const consumer of consumers) expect(consumer).toContain('sync: false');

    // Every image is pinned to the one tag this target moves, so a promotion is
    // a single predicate rather than two coordinated edits.
    const urls = [...blueprint.matchAll(/url: (\S+)/g)].map((m) => m[1] ?? '');
    expect(urls).toHaveLength(2);
    for (const url of urls) {
      expect(url).toMatch(/^ghcr\.io\/lotsofapps\/flea-market-[a-z-]+:stg$/);
    }
  });

  it('schedules the hold sweep from GitHub Actions, not from the target', () => {
    // Render's free plan has no cron service, so something off the target has
    // to run the task role. The schedule pulls the promoted jobs image - the
    // same release the two web services serve - and gives it the Neon URL from
    // a secret in the stg environment.
    const workflow = read('.github/workflows/sweep-stg.yml');
    expect(workflow).toMatch(/cron: '\*\/10 \* \* \* \*'/);
    expect(workflow).toMatch(/environment: stg/);
    expect(workflow).toMatch(/secrets\.STG_DATABASE_URL/);
    expect(workflow).toContain('flea-market-jobs:stg');
    expect(workflow).toContain('/bin/expire-holds');
    // It runs a release; it does not build one, and it holds no Render hook.
    expect(workflow).not.toMatch(/nix build|RENDER_HOOK/);

    // The tag the sweep pulls has to exist and has to move. CI builds the jobs
    // image on every merge, and the staging lane promotes it with the two web
    // services, so the sweep never runs a binary older than the deployed one.
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toMatch(/for name in creator-api usage-api jobs; do/);
    const pipeline = read('.github/workflows/pipeline.yml');
    expect(pipeline).toMatch(/roles: creator-api usage-api jobs/);
  });

  it('carries the whole env inventory, and gives each role what compose gives it', () => {
    // Parity across targets means the same inventory, not a subset of it. v0.0.4
    // shipped a blueprint without PADDLE_API_KEY or the checkout URLs, which a
    // deploy would have found as a crash loop; this test finds it first.
    const blueprint = read('deploy/targets/stg/render.yaml');
    const entries = blueprint.split(/^ {2}- /m).slice(1);
    const entryNamed = (name: string) =>
      entries.find((e) => e.includes(`name: ${name}`)) ?? '';
    const keysOf = (block: string) =>
      [...block.matchAll(/^\s+- key: ([A-Z0-9_]+)$/gm)].map((m) => m[1] ?? '');

    const fleet = read('deploy/env/staging.example.env')
      .split('\n')
      .map((line) => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
      .filter((key): key is string => key !== undefined)
      // The bundled database and the compose knobs are the target's own
      // business; a platform supplies both itself.
      .filter((key) => !key.startsWith('POSTGRES_') && !key.startsWith('FM_'))
      .filter((key) => key !== 'CLOUDFLARE_TUNNEL_TOKEN');

    // Two keys in the inventory belong to a command no role runs - provisioning
    // a creator connection - and one belongs to the tunnel, so no target gives
    // them to a service. Everything else must reach a service somewhere, or a
    // host would render a file with a value nothing can read.
    const commandOnly = ['PADDLE_API_KEY', 'PADDLE_WEBHOOK_SECRET'];
    const declared = new Set(entries.flatMap(keysOf));
    const dropped = fleet.filter(
      (key) => !commandOnly.includes(key) && !declared.has(key),
    );
    expect(dropped).toEqual([]);

    // And the other direction, which nothing checked until a staging service
    // turned out to lack three keys the blueprint declared: the inventory is
    // what a compose host renders its env file from, so a key the blueprint
    // gives a *process* must be named here or that host runs the role without
    // it. The static site's two are build-time only - no process reads them -
    // so the inventory has no business carrying them. `VITE_CREATOR_API_URL`
    // is not one: the site sets no API base and calls same-origin paths.
    const buildOnly = ['NODE_VERSION', 'VITE_PADDLE_CLIENT_TOKEN'];
    const uncovered = [...declared].filter(
      (key) => !fleet.includes(key) && !buildOnly.includes(key),
    );
    expect(uncovered).toEqual([]);

    // And per role, the same keys the compose target gives that role. PORT is
    // the one exception: the platform assigns it.
    const compose = read('compose.yaml');
    const composeEnvKeys = (service: string) => {
      const block = serviceBlock(compose, service);
      const env = block.split('    environment:')[1] ?? '';
      return [...env.matchAll(/^ {6}([A-Z_][A-Z0-9_]*):/gm)]
        .map((m) => m[1] ?? '')
        .filter((key) => key !== 'PORT');
    };

    expect(keysOf(entryNamed('flea-market-creator-api-sg')).sort()).toEqual(
      composeEnvKeys('creator-api').sort(),
    );
    expect(keysOf(entryNamed('flea-market-usage-api-sg')).sort()).toEqual(
      composeEnvKeys('usage-api').sort(),
    );
    // The task role is not deployed here at all, so there is no per-role
    // comparison to make: no cron service, and the migration runs in the deploy
    // workflow rather than in a container. What the fleet must still do is
    // declare every key the inventory names, which the union check above
    // proves; a key that reached no service at all would have been dropped.
    // Staging sells sandbox checkouts, so the base is the sandbox host. The key
    // is not declared: the adapter reads it from the provisioned connection, and
    // env.ts accepts a host Paddle publishes on its own. A live host here would
    // send every staging checkout to the live API.
    const creatorBlock = entryNamed('flea-market-creator-api-sg');
    expect(creatorBlock).toMatch(
      /- key: PADDLE_API_BASE\n\s+value: '?https:\/\/sandbox-api\.paddle\.com'?/,
    );

    expect(entryNamed('flea-market-expire-holds')).toBe('');
    expect(entryNamed('flea-market-purge-run-events')).toBe('');
  });

  it('gives every declared variable a value or a place to type one', () => {
    // A key with neither is the failure that cost a staging evening: Render
    // creates it with no value, an operator does not know what belongs in it,
    // and the service boots without the variable. `sync: false` is the honest
    // statement - the value is entered in the dashboard, never in this file.
    const blueprint = read('deploy/targets/stg/render.yaml');
    const lines = blueprint.split('\n');
    const bare: string[] = [];
    const blank: string[] = [];
    for (const [index, line] of lines.entries()) {
      const key = /^\s+- key: ([A-Z0-9_]+)$/.exec(line)?.[1];
      if (key === undefined) continue;
      const next = (lines[index + 1] ?? '').trim();
      if (next === 'sync: false') continue;
      if (next === "value: ''") blank.push(key);
      else if (!next.startsWith('value: ')) bare.push(key);
    }
    expect(bare).toEqual([]);

    // Blank is a decision and not an omission: each of these means "this
    // feature is off here", and the code reads blank as unset. A new blank has
    // to be argued for, because a placeholder would be worse than nothing - a
    // stated allowlist refuses at boot, and a made-up tax category is rejected
    // by Paddle after the buyer has already paid.
    expect(blank).toEqual([
      'PURCHASE_HANDLE_PREVIOUS_KEYS',
      'PADDLE_TAX_CATEGORY',
      'PAYPAL_API_BASE',
      'CREATOR_ENDPOINT_ALLOWLIST',
      'ALERT_WEBHOOK_URL',
      'SMTP_FROM',
    ]);
  });

  it('deploys by asking the platform to pull, not by reaching a host', () => {
    const workflow = read('.github/workflows/deploy-render.yml');

    // The credential is a deploy hook: one service, one verb. An account API
    // key could read environment values, create services and delete them, for
    // the one thing this job needs to do.
    expect(workflow).toMatch(/secrets\.RENDER_HOOK_CREATOR_API/);
    expect(workflow).toMatch(/secrets\.RENDER_HOOK_USAGE_API/);
    expect(workflow).not.toMatch(/RENDER_API_KEY/);
    expect(workflow).not.toMatch(/api\.render\.com\/v1\/services/);

    // The hook is asked for one exact manifest, by digest, and curl does the
    // encoding rather than a hand-built query string. Without a digest - a
    // manual run - it deploys the tag the blueprint names.
    expect(workflow).toContain('--data-urlencode "imgURL=${REGISTRY}');
    expect(workflow).toMatch(/\$\{\{ inputs\.creatorDigest \}\}/);
    expect(workflow).toMatch(
      /ENVIRONMENT_TAG: \$\{\{ inputs\.environment \}\}/,
    );

    // No build, no push, and no inbound connection to anything: the run hands
    // the platform a reference and the platform pulls.
    expect(workflow).not.toMatch(/nix build|docker push|\bssh\b|\bscp\b/);

    // The migration is not in this workflow. The database credential stays
    // with the service that already needs it: each image applies pending
    // migrations before it opens its port, and the workflow holds no DB URL.
    expect(workflow).not.toContain('/bin/db-migrate');
    expect(workflow).not.toMatch(/secrets\.DATABASE_URL/);
    for (const bootstrap of [
      'apps/creator-api/src/index.ts',
      'apps/usage-api/src/index.ts',
    ]) {
      expect(read(bootstrap)).toMatch(/await applyMigrations\(pool\)/);
    }

    // creator-api before usage-api: the API that reads the schema first is the
    // one a buyer reaches.
    const creator = workflow.indexOf('deploy creator-api');
    expect(creator).toBeGreaterThan(-1);
    expect(creator).toBeLessThan(workflow.indexOf('deploy usage-api'));

    // Three services are pulled by a hook. The dashboard is a static site with
    // no image digest, so it is POSTed with no imgURL and builds master from
    // the commit CI just verified. The run still probes the site, because a
    // hook only says the build was accepted.
    expect(workflow).toMatch(
      /DASHBOARD_HOOK: \$\{\{ secrets\.RENDER_HOOK_DASHBOARD \}\}/,
    );
    expect(workflow.indexOf('deploy dashboard')).toBeGreaterThan(
      workflow.indexOf('deploy usage-api'),
    );
    expect(workflow).toMatch(/deploy dashboard "\$DASHBOARD_HOOK" "" master/);
    expect(workflow).toMatch(/vars\.RENDER_DASHBOARD_URL/);

    // Three hooks, so a hook for a role this target does not
    // run would name a service that does not exist.
    expect(workflow).not.toMatch(/RENDER_HOOK_EXPIRE_HOLDS/);
    expect(workflow).not.toMatch(/RENDER_HOOK_PURGE_RUN_EVENTS/);

    // An unset hook fails the run instead of deploying two services of three.
    expect(workflow).toMatch(/no deploy hook for/);
    // A tag that was never released is refused before anything moves.
    expect(workflow).toMatch(/is not a release/);

    // And the deploy is only as exact as what the promotion hands it: the two
    // web digests cross the boundary, so the hook cannot deploy a tag that
    // moved after the release was smoke-started.
    const promote = read('.github/workflows/promote.yml');
    expect(promote).toMatch(/creator_digest: \$\{\{ steps\.point\.outputs/);
    expect(promote).toMatch(
      /creatorDigest: \$\{\{ needs\.promote\.outputs\.creator_digest \}\}/,
    );
  });

  it('names exactly the roles the contract names', () => {
    // The contract is what a target implements. It is data, so a target can be
    // checked against it instead of against a README, and the rule it enforces
    // travels with it rather than living in someone's head.
    const contract = JSON.parse(read('deploy/roles.json')) as {
      platform: string;
      rule: string;
      roles: Record<
        string,
        {
          kind: string;
          image: string;
          port?: number;
          health?: string;
          commands?: string[];
          optional?: boolean;
          provides?: string;
        }
      >;
    };
    const compose = read('compose.yaml');
    const services = serviceKeys(compose);

    expect(contract.rule).toMatch(/may change how a role is scheduled/);

    // The images are the four the release builds and pushes, one per role.
    expect(
      Object.values(contract.roles)
        .map((role) => role.image)
        .sort(),
    ).toEqual(['creator-api', 'edge', 'jobs', 'usage-api']);

    // A web role says where it answers and how readiness is proved, and the
    // compose target proves it through the port the role declares. Readiness,
    // not liveness: the probe reaches the database.
    for (const [name, role] of Object.entries(contract.roles)) {
      if (role.kind !== 'web') continue;
      expect(role.health).toBe('/readyz');
      expect(services).toContain(name);
      expect(compose).toContain(`127.0.0.1:${role.port}/readyz`);
    }

    // A task role runs and exits, and a target decides how often it runs. The
    // compose target invokes each command from the jobs image, and `migrate`
    // is a command of that one role rather than a service with a life of its
    // own.
    const jobs = contract.roles.jobs;
    expect(jobs?.kind).toBe('task');
    for (const command of jobs?.commands ?? []) {
      expect(compose).toContain(command);
    }
    for (const name of ['migrate', 'expire-holds']) {
      expect(services).toContain(name);
      expect(serviceBlock(compose, name)).toContain('flea-market-jobs:');
    }

    // The proxy is optional: a target that terminates TLS and routes traffic
    // itself needs no edge. This target does not, so it runs one.
    expect(contract.roles.edge?.optional).toBe(true);
    expect(services).toContain('edge');

    // Everything the compose target runs beyond the roles is the target's own
    // business, and only two things are allowed to be: where the database lives
    // and how traffic reaches the platform.
    const targetConcerns = ['postgres', 'cloudflared'].filter((name) =>
      services.includes(name),
    );
    const fromRoles = services.filter(
      (name) =>
        !targetConcerns.includes(name) &&
        ![
          'creator-api',
          'usage-api',
          'edge',
          'migrate',
          'expire-holds',
        ].includes(name),
    );
    expect(fromRoles).toEqual([]);
  });

  it('releases one image per architecture, then one manifest list', () => {
    const workflow = read('.github/workflows/release.yml');

    // A release artifact is built on a runner of its own architecture, never
    // under emulation, so both Linux systems need a native runner. The list is
    // assembled in the prepare job because a job-level `if` cannot read the
    // matrix to skip one entry.
    expect(workflow).toMatch(/"runner":"ubuntu-24\.04"/);
    expect(workflow).toMatch(/"runner":"ubuntu-24\.04-arm"/);
    expect(workflow).toMatch(/"system":"x86_64-linux"/);
    expect(workflow).toMatch(/"system":"aarch64-linux"/);
    expect(workflow).toMatch(
      /matrix: \$\{\{ fromJSON\(needs\.prepare\.outputs\.matrix\) \}\}/,
    );
    // Arm runners are not on every repository; the escape hatch is a variable
    // that drops the entry rather than a release that fails on it.
    expect(workflow).toMatch(/ARM64: \$\{\{ vars\.RELEASE_ARM64 \}\}/);
    expect(workflow).toMatch(/if \[\[ "\$\{ARM64:-\}" == "false" \]\]/);

    // One immutable tag per architecture, and the bare tag is the list a host
    // pulls. `:<tag>-<arch>` is the scheme `FM_IMAGE_TAG=<tag>` relies on.
    expect(workflow).toMatch(/:\$\{TAG\}-\$\{ARCH\}/);
    expect(workflow).toMatch(/docker buildx imagetools create/);
    // Only architectures that were actually pushed go in the list, so an
    // amd64-only release still produces a manifest a host can pull. A prebuilt
    // caller names the commit's tag stem; a full release uses the release tag.
    expect(workflow).toMatch(/for arch in amd64 arm64; do/);
    expect(workflow).toMatch(/stem="\$\{PREBUILT:-\$TAG\}"/);
    expect(workflow).toMatch(
      /docker manifest inspect "\$\{image\}:\$\{stem\}-\$\{arch\}"/,
    );
    expect(workflow).toMatch(
      /imagetools create --tag "\$\{image\}:\$\{TAG\}" "\$\{refs\[@\]\}"/,
    );

    // Pushing needs the one permission; reading the repository is all else.
    expect(workflow).toMatch(/packages: write/);

    // The default set is the four names the compose file asks for, built from
    // the flake rather than from a Dockerfile that could drift from it. A
    // staging caller names only the roles that fleet runs.
    expect(workflow).toMatch(
      /ROLES: \$\{\{ inputs\.roles \|\| 'creator-api usage-api jobs edge' \}\}/,
    );
    expect(workflow).toMatch(/for name in \$\{ROLES\}; do/);
    expect(workflow).toMatch(
      /path:\.#packages\.\$\{SYSTEM\}\.\$\{name\}-image/,
    );
  });

  it('starts the image it just pushed before it publishes the tag', () => {
    const workflow = read('.github/workflows/release.yml');
    const start = workflow.indexOf('\n  smoke:');
    const end = workflow.indexOf('\n  manifest:');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const smoke = workflow.slice(start, end);

    // A release publishes an architecture nothing has executed unless something
    // runs it first, so the manifest waits for the smoke.
    expect(workflow).toMatch(/manifest:\n {4}needs: \[prepare, build, smoke\]/);

    // It runs the artifact: the per-architecture tag the build job pushed, on a
    // runner of that architecture. Not a local build, and not `nix build`.
    expect(smoke).toMatch(/stem="\$\{PREBUILT:-\$TAG\}"/);
    expect(smoke).toMatch(/:\$\{stem\}-\$\{ARCH\}/);
    expect(smoke).toMatch(
      /matrix: \$\{\{ fromJSON\(needs\.prepare\.outputs\.matrix\) \}\}/,
    );
    expect(smoke).not.toMatch(/nix build/);

    // Against a real database, through the command that runs first on a host,
    // and it reads the schema back rather than trusting the exit code.
    expect(smoke).toMatch(/docker\.io\/library\/postgres:17/);
    expect(smoke).toMatch(/\/bin\/db-migrate/);
    expect(smoke).toMatch(/select count\(\*\) from schema_migration/);

    // Readiness, not liveness, for both web roles: /readyz queries the database.
    expect(smoke).toMatch(/for port in 3000 3001; do/);
    expect(smoke).toMatch(/\/readyz/);

    // And it holds no credential beyond the registry login: the database is the
    // container beside it. A release never needs to reach the real one, so there
    // is nothing to leak and nothing to corrupt.
    expect(smoke).not.toMatch(/secrets\.(?!GITHUB_TOKEN)/);
    expect(smoke).toContain('postgresql://flea:smoke@postgres:5432/flea');

    // And it must satisfy every variable the server refuses to start without.
    // v0.0.3 failed here: the smoke ran without the checkout URLs, so the image
    // exited before it could answer. Reading the list from the source means a
    // new required variable fails this test before it fails a release.
    const legacy: Record<string, string> = {
      STRIPE_SUCCESS_URL: 'CHECKOUT_SUCCESS_URL',
      STRIPE_CANCEL_URL: 'CHECKOUT_CANCEL_URL',
    };
    const required = [
      ...read('apps/creator-api/src/index.ts').matchAll(
        /requiredEnv\('([A-Z0-9_]+)'\)/g,
      ),
    ].map((match) => match[1] ?? '');
    expect(required.length).toBeGreaterThan(3);
    for (const name of required) {
      const key = legacy[name] ?? name;
      expect(smoke).toContain(`--env ${key}=`);
    }
  });

  it('releases and deploys staging without a human and without a PAT', () => {
    const pipeline = read('.github/workflows/pipeline.yml');

    // The gate decides, and only on master: a pull request never deploys.
    expect(pipeline).toMatch(/workflow_run:/);
    expect(pipeline).toMatch(/workflows: \[CI\]/);
    expect(pipeline).toMatch(/branches: \[master\]/);
    expect(pipeline).toMatch(/conclusion == 'success'/);

    // The version is computed and the tag is written here. A commit that is
    // already tagged is not tagged twice, so a re-run of one CI run is not a
    // second release.
    expect(pipeline).toMatch(/--points-at/);
    expect(pipeline).toMatch(/git tag "\$next"/);
    expect(pipeline).toMatch(/git push origin "\$next"/);

    // It calls the two workflows rather than waiting for the tag push: a push
    // made by GITHUB_TOKEN does not trigger workflows, and inventing a
    // write-scoped PAT to get around that would be the whole risk again.
    expect(pipeline).toMatch(/uses: \.\/\.github\/workflows\/release\.yml/);
    expect(pipeline).toMatch(/uses: \.\/\.github\/workflows\/promote\.yml/);
    expect(pipeline).toMatch(/environment: stg/);
    expect(pipeline).not.toMatch(/RELEASE_TOKEN|secrets\.PAT/);

    // Both scopes the chain needs come from GITHUB_TOKEN.
    expect(pipeline).toMatch(/contents: write/);
    expect(pipeline).toMatch(/packages: write/);

    // And the deploy is proven, not assumed: a run is not finished until the
    // fleet answers readiness.
    const deploy = read('.github/workflows/deploy-render.yml');
    expect(deploy).toMatch(/vars\.RENDER_READY_URL/);
    expect(deploy).toMatch(/\/readyz/);
    expect(deploy).toMatch(/seq 1 96/);

    // Readiness is not enough: Render keeps the old container serving while the
    // new one warms, so v0.0.12 went green while the fleet still answered
    // v0.0.11. The image bakes the commit it was built from, and the rollout poll
    // compares it, so a deploy that did not take fails the run. The expected
    // commit is the tag's, not github.sha: a run started by a completed CI run
    // sees github.sha as master's head at that moment, which is a later commit
    // when two merges land close together - v0.0.37 released the parent commit
    // correctly and still went red.
    expect(deploy).toMatch(
      /EXPECTED_COMMIT: \$\{\{ steps\.release\.outputs\.commit \}\}/,
    );
    expect(deploy).toMatch(/git rev-parse --verify "\$\{TAG\}\^\{commit\}"/);
    expect(deploy).toMatch(/\$\{READY_URL%\/\}\/version/);
    expect(deploy).toMatch(/never reported commit/);
    const release = read('.github/workflows/release.yml');
    expect(release).toMatch(/FM_BUILD_COMMIT="\$GITHUB_SHA"/);
    expect(release).toMatch(/--impure/);
    const flake = read('flake.nix');
    expect(flake).toMatch(/FM_COMMIT=\$\{builtins\.getEnv "FM_BUILD_COMMIT"\}/);
  });

  it('assembles a matrix the platform reads as a map', () => {
    // The first release failed in six seconds with no build job at all: the
    // prepare job emitted a bare array, and a matrix must be a map. So run the
    // snippet the job runs instead of quoting it, for each setting of the arm
    // gate.
    const workflow = read('.github/workflows/release.yml');
    const lines = workflow.split('\n');
    const start = lines.findIndex((line) =>
      line.includes('# One entry per architecture'),
    );
    expect(start).toBeGreaterThan(-1);
    const indent = /^ */.exec(lines[start] ?? '')?.[0].length ?? 0;
    const body: string[] = [];
    for (const line of lines.slice(start)) {
      if (line.trim() === '') {
        body.push('');
        continue;
      }
      const current = /^ */.exec(line)?.[0].length ?? 0;
      if (current < indent) break;
      body.push(line.slice(indent));
    }
    const script = body.join('\n');

    for (const [arm64, expected] of [
      ['', 2],
      ['false', 1],
      ['true', 2],
    ] as const) {
      const dir = mkdtempSync(`${tmpdir()}/fm-matrix-`);
      try {
        const output = `${dir}/github_output`;
        const result = spawnSync('bash', ['-c', script], {
          env: { ...process.env, ARM64: arm64, GITHUB_OUTPUT: output },
          encoding: 'utf8',
        });
        expect(result.status).toBe(0);
        const value = readFileSync(output, 'utf8').trim();
        expect(value.startsWith('matrix=')).toBe(true);
        const parsed = JSON.parse(value.slice('matrix='.length)) as {
          include?: { runner: string }[];
        };
        // A bare array is what GitHub rejects before the build job exists.
        expect(Array.isArray(parsed)).toBe(false);
        expect(parsed.include).toHaveLength(expected);
        expect(parsed.include?.[0]?.runner).toBe('ubuntu-24.04');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});

describe('a deployment target', () => {
  // A fleet's env file is not edited by hand on each host. Three sources feed
  // it: the committed target, the deployment's secret store, and the tag this
  // run deploys. The renderer below is the one path, and these tests run it.

  const knobs = [
    'FM_IMAGE_REGISTRY',
    'FM_IMAGE_PLATFORM',
    'FM_PROFILE',
    'FM_EDGE_PORT',
    'NODE_ENV',
    'TRUST_PROXY',
    'OPERATOR_ID',
  ];

  const inventory = read('deploy/env/staging.example.env')
    .split('\n')
    .map((line) => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
    .filter((key): key is string => key !== undefined)
    .filter((key) => !key.startsWith('POSTGRES_'));
  const secrets = inventory.filter(
    (key) => !knobs.includes(key) && key !== 'FM_IMAGE_TAG',
  );

  function render(
    args: string[],
    extraEnv: Record<string, string> = {},
  ): { status: number | null; stderr: string; stdout: string } {
    // A clean environment: a key that happens to be set in the shell running
    // the tests must not stand in for a secret the deployment forgot.
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !inventory.includes(key)) env[key] = value;
    }
    return spawnSync('bash', ['scripts/render-env.sh', ...args], {
      cwd: repoRoot,
      env: { ...env, ...extraEnv },
      encoding: 'utf8',
    });
  }

  function secretsFile(dir: string, omit: string[] = []): string {
    const path = `${dir}/secrets.env`;
    writeFileSync(
      path,
      secrets
        .filter((key) => !omit.includes(key))
        .map((key) => `${key}=dummy-${key.toLowerCase()}`)
        .join('\n'),
    );
    return path;
  }

  it('names stg and prd, and says which adapter implements each', () => {
    const targets = readdirSync(`${repoRoot}deploy/targets`).sort();
    expect(targets).toEqual(['prd', 'stg']);

    // The directory says which fleet it is; the adapter says what implements it.
    expect(read('deploy/targets/stg/adapter').trim()).toBe('render');
    expect(read('deploy/targets/prd/adapter').trim()).toBe('compose');

    const keys = read('deploy/targets/prd/target.conf')
      .split('\n')
      .filter((line) => /^[A-Z]/.test(line))
      .map((line) => line.slice(0, line.indexOf('=')));
    // The knob list is exact: a secret added here fails this test before the
    // renderer has to refuse it.
    expect(keys.sort()).toEqual([...knobs].sort());

    // A target with a control plane keeps its environment there. A committed
    // target.conf next to it would be a second copy that nothing reads.
    expect(existsSync(`${repoRoot}deploy/targets/stg/target.conf`)).toBe(false);
  });

  it('refuses to render an env file for a target that keeps one itself', () => {
    const dir = mkdtempSync(`${tmpdir()}/fm-render-`);
    try {
      const out = `${dir}/stg.env`;
      const result = render(['stg', '--out', out], { FM_IMAGE_TAG: 'v9.9.9' });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('is a render target');
      expect(existsSync(out)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders the env file a host runs, from three sources', () => {
    const dir = mkdtempSync(`${tmpdir()}/fm-render-`);
    try {
      const out = `${dir}/prd.env`;
      const result = render(
        ['prd', '--secrets', secretsFile(dir), '--out', out],
        { FM_IMAGE_TAG: 'v9.9.9' },
      );
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);

      const written = readFileSync(out, 'utf8');
      const writtenKeys = written
        .split('\n')
        .filter(Boolean)
        .map((line) => line.slice(0, line.indexOf('=')));

      // Every key the stack reads, no more and no fewer: the examples are the
      // inventory, minus the bundled database a fleet never runs.
      expect(writtenKeys.sort()).toEqual([...inventory].sort());
      expect(written).not.toMatch(/^POSTGRES_/m);

      // Each source lands where it belongs.
      expect(written).toContain('FM_IMAGE_TAG=v9.9.9'); // from the run
      expect(written).toContain('FM_PROFILE=tunnel'); // from the target
      expect(written).toContain('DATABASE_URL=dummy-database_url'); // secret
      expect(written).toContain('TRUST_PROXY=10.231.7.10');

      // The file a host holds is readable by root alone.
      expect(statSync(out).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names every key that came from nowhere', () => {
    const dir = mkdtempSync(`${tmpdir()}/fm-render-`);
    try {
      const out = `${dir}/prd.env`;
      const result = render(
        [
          'prd',
          '--secrets',
          secretsFile(dir, ['DATABASE_URL', 'SESSION_KEY']),
          '--out',
          out,
        ],
        { FM_IMAGE_TAG: 'v9.9.9' },
      );
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('DATABASE_URL');
      expect(result.stderr).toContain('SESSION_KEY');
      // A half-rendered file is never left behind for a host to start on.
      expect(existsSync(out)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a run with no tag, and a target that has no directory', () => {
    const dir = mkdtempSync(`${tmpdir()}/fm-render-`);
    try {
      const noTag = render([
        'prd',
        '--secrets',
        secretsFile(dir),
        '--out',
        `${dir}/prd.env`,
      ]);
      expect(noTag.status).not.toBe(0);
      expect(noTag.stderr).toContain('FM_IMAGE_TAG');

      const noTarget = render(['nope', '--out', `${dir}/nope.env`]);
      expect(noTarget.status).not.toBe(0);
      expect(noTarget.stderr).toContain("no target 'nope'");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a stack that says it is up', () => {
  // `up` means the stack serves. The gate is /readyz through the edge port,
  // read without curl: a deployment host has bash and not much else.

  function runBash(
    source: string,
  ): Promise<{ stdout: string; stderr: string; code: number | null }> {
    return new Promise((resolve) => {
      const child = spawn('bash', ['-c', source]);
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
      child.on('close', (code) => resolve({ stdout, stderr, code }));
    });
  }

  function bashFunction(name: string): string {
    const script = read('scripts/stack.sh');
    const start = script.indexOf(`\n${name}() {`);
    if (start < 0) throw new Error(`scripts/stack.sh has no ${name}()`);
    const end = script.indexOf('\n}\n', start);
    if (end < 0) throw new Error(`${name}() is not closed`);
    return script.slice(start + 1, end + 3);
  }

  it('gates up on /readyz through the edge port', () => {
    const script = read('scripts/stack.sh');

    expect(script).toMatch(/^wait_ready\(\) \{/m);
    // Readiness, not liveness: /readyz is the probe that queries the database.
    expect(script).toMatch(/http_status "\$port" \/readyz/);
    expect(script).toMatch(/\[\[ "\$code" == 200 \]\]/);
    // The port is the one the edge publishes, defaulted the way compose does.
    expect(script).toMatch(/port=\$\(env_value FM_EDGE_PORT "\$env_file"\)/);
    expect(script).toMatch(/port=\$\{port:-8080\}/);
    // And `up` ends on the gate rather than on compose returning.
    expect(script).not.toMatch(/echo "stack: up"/);
    expect(script).toMatch(/wait_ready "\$port" 120 \|\|/);
  });

  it('tells 200 from everything else, and a closed port from both', async () => {
    const server = createServer((request, response) => {
      response.writeHead(request.url === '/readyz' ? 200 : 404);
      response.end('probe');
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const port = (server.address() as AddressInfo).port;

    try {
      const driver = [
        bashFunction('http_status'),
        bashFunction('wait_ready'),
        `echo "ready=$(http_status ${port} /readyz)"`,
        `echo "nope=$(http_status ${port} /nope)"`,
        'echo "closed=$(http_status 1 /)"',
        `wait_ready ${port} 5`,
      ].join('\n');

      const result = await runBash(driver);

      expect(result.stdout).toContain('ready=200');
      expect(result.stdout).toContain('nope=404');
      // A closed port is the normal case while the stack boots; it produces no
      // status and no noise, or the wait below would print for two minutes.
      expect(result.stdout).toContain('closed=\n');
      expect(result.stderr).toBe('');

      // The gate itself passes only on the 200, and says how long it took.
      expect(result.stdout).toMatch(
        /serving, \/readyz 200 on 127\.0\.0\.1:\d+ after \d+s/,
      );
      expect(result.code).toBe(0);
    } finally {
      server.close();
    }
  });
});
