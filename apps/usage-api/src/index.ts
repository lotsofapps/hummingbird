import {
  createPool,
  PostgresApiTokenReader,
  PostgresLedger,
  PostgresOperationPolicies,
  PostgresRunEvents,
} from '@hummingbird/db';
import { applyMigrations } from '@hummingbird/db/migrate';
import { createServiceLog, serviceSink } from '@hummingbird/observability';
import { parseUsageApiEnvironment } from './env.js';
import { createServer } from './server.js';

const environment = parseUsageApiEnvironment(process.env);
const pool = createPool(environment.databaseUrl);
const app = createServer(
  new PostgresLedger(pool),
  new PostgresApiTokenReader(pool),
  new PostgresOperationPolicies(pool),
  async () => {
    await pool.query('SELECT 1');
  },
  undefined,
  new PostgresRunEvents(pool),
);
const { port } = environment;

try {
  // The schema moves before the port opens, as in the creator API: a free
  // instance has no pre-deploy command, and the advisory lock makes a boot race
  // between the two services harmless.
  await applyMigrations(pool);
  await app.listen({ host: '0.0.0.0', port });
} catch (error) {
  createServiceLog({ service: 'usage-api', write: serviceSink(app.log) }).write(
    {
      event: 'service.start.failed',
      level: 'error',
      cause: error instanceof Error ? error.message : String(error),
    },
  );
  await pool.end();
  process.exitCode = 1;
}

const shutdown = async () => {
  await app.close();
  await pool.end();
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void shutdown();
  });
}
