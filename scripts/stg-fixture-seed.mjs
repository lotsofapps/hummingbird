#!/usr/bin/env node
// Developer fixture command for staging. It gives one existing creator the
// service plan the staging fixture needs, without Paddle and without a server
// route or flag.
//
//   DATABASE_URL=<postgres URL> \
//   node scripts/stg-fixture-seed.mjs --creator-id <uuid> [--tier <tier>]
//
// or resolve the creator through one of its projects:
//
//   DATABASE_URL=<postgres URL> \
//   node scripts/stg-fixture-seed.mjs --project-id <uuid>
//
// It updates only that creator's creator_service_plan row. It never creates a
// creator or touches another creator. When that creator has no plan row it
// inserts one. It sets status active, tier (starter by default: one live
// service), an optional studio block count (--studio-extra-blocks N, studio
// tier only), and updated_at now(), and clears any pending tier change. It
// sets no Paddle identifiers. Running it again gives the same row. It prints
// only the creator id and the before and after status, tier and extra blocks.
//
// Staging only, for a developer rehearsal. It is never part of a server.

import { createRequire } from 'node:module';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tiers = ['starter', 'builder', 'studio'];

const usage = `usage: node scripts/stg-fixture-seed.mjs (--creator-id <uuid> | --project-id <uuid>)
         [--tier starter|builder|studio] [--studio-extra-blocks <count>]

  --creator-id <uuid>          creator whose plan row to set
  --project-id <uuid>          resolve the creator from this project
  --tier <tier>                starter (default), builder or studio
  --studio-extra-blocks <n>    extra Studio blocks; studio tier only

Environment: DATABASE_URL (PostgreSQL connection URL, required).`;

let creatorTarget = null;
let projectTarget = null;
let tier = 'starter';
let studioBlocksArg = null;

const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--creator-id') {
    creatorTarget = args[index + 1];
    index += 1;
    if (!creatorTarget || !uuidPattern.test(creatorTarget)) {
      console.error('stg-fixture-seed: --creator-id needs a creator id');
      process.exit(1);
    }
  } else if (arg === '--project-id') {
    projectTarget = args[index + 1];
    index += 1;
    if (!projectTarget || !uuidPattern.test(projectTarget)) {
      console.error('stg-fixture-seed: --project-id needs a project id');
      process.exit(1);
    }
  } else if (arg === '--tier') {
    tier = args[index + 1];
    index += 1;
    if (!tiers.includes(tier)) {
      console.error(
        `stg-fixture-seed: --tier must be one of ${tiers.join(', ')}`,
      );
      process.exit(1);
    }
  } else if (arg === '--studio-extra-blocks') {
    studioBlocksArg = args[index + 1];
    index += 1;
    if (!studioBlocksArg || !/^(0|[1-9][0-9]*)$/.test(studioBlocksArg)) {
      console.error(
        'stg-fixture-seed: --studio-extra-blocks needs a whole number',
      );
      process.exit(1);
    }
  } else {
    console.error(`stg-fixture-seed: unknown argument ${arg}`);
    console.error(usage);
    process.exit(1);
  }
}

if ((creatorTarget === null) === (projectTarget === null)) {
  console.error(
    'stg-fixture-seed: pass exactly one of --creator-id or --project-id',
  );
  console.error(usage);
  process.exit(1);
}
if (studioBlocksArg !== null && tier !== 'studio') {
  console.error('stg-fixture-seed: --studio-extra-blocks needs --tier studio');
  process.exit(1);
}

const studioExtraBlocks =
  studioBlocksArg === null ? 0 : Number(studioBlocksArg);
if (
  !Number.isSafeInteger(studioExtraBlocks) ||
  studioExtraBlocks > 2_147_483_647
) {
  console.error('stg-fixture-seed: --studio-extra-blocks is too large');
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error('stg-fixture-seed: missing DATABASE_URL');
  process.exit(1);
}
try {
  const parsed = new URL(databaseUrl);
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('not a postgres URL');
  }
} catch {
  console.error('stg-fixture-seed: DATABASE_URL must be a postgres URL');
  process.exit(1);
}

// Use the workspace's existing pg dependency through packages/db. Do not add
// a root dependency for one developer command.
const requireFromDb = createRequire(
  new URL('../packages/db/package.json', import.meta.url),
);
const { Pool } = requireFromDb('pg');

function planLabel(row) {
  if (!row) return 'status none tier none studio_extra_blocks none';
  return `status ${row.status} tier ${row.tier} studio_extra_blocks ${row.studio_extra_blocks}`;
}

async function run() {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      let creatorId;
      if (creatorTarget !== null) {
        creatorId = creatorTarget;
      } else {
        const project = await client.query(
          'SELECT creator_id FROM project WHERE id = $1',
          [projectTarget],
        );
        if (project.rowCount === 0)
          throw new Error(`unknown project ${projectTarget}`);
        creatorId = project.rows[0].creator_id;
      }
      const creator = await client.query(
        'SELECT 1 FROM creator WHERE id = $1 FOR UPDATE',
        [creatorId],
      );
      if (creator.rowCount === 0)
        throw new Error(`unknown creator ${creatorId}`);

      const beforeResult = await client.query(
        `SELECT status, tier, studio_extra_blocks
         FROM creator_service_plan
         WHERE creator_id = $1
         FOR UPDATE`,
        [creatorId],
      );
      const before = beforeResult.rows[0] ?? null;
      const afterResult = await client.query(
        `INSERT INTO creator_service_plan
           (creator_id, status, tier, studio_extra_blocks,
            pending_tier, pending_studio_extra_blocks, pending_effective_at,
            updated_at)
         VALUES ($1, 'active', $2, $3, NULL, NULL, NULL, now())
         ON CONFLICT (creator_id) DO UPDATE
           SET status = 'active',
               tier = EXCLUDED.tier,
               studio_extra_blocks = EXCLUDED.studio_extra_blocks,
               pending_tier = NULL,
               pending_studio_extra_blocks = NULL,
               pending_effective_at = NULL,
               updated_at = now()
         RETURNING status, tier, studio_extra_blocks`,
        [creatorId, tier, studioExtraBlocks],
      );
      const after = afterResult.rows[0];
      await client.query('COMMIT');

      console.log(`creator ${creatorId}`);
      console.log(`before ${planLabel(before)}`);
      console.log(`after ${planLabel(after)}`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end().catch(() => {});
  }
}

try {
  await run();
} catch (error) {
  console.error(
    `stg-fixture-seed: ${error instanceof Error ? error.message : error}`,
  );
  process.exitCode = 1;
}
