import {
  createPool,
  PostgresCreatorKeyReader,
  PostgresLedger,
  PostgresOperationPolicies,
  PostgresRunEvents,
} from '@flea-market/db';
import { createServiceLog, serviceSink } from '@flea-market/observability';
import { createServer } from './server.js';

const pool = createPool();
const app = createServer(
  new PostgresLedger(pool),
  new PostgresCreatorKeyReader(pool),
  new PostgresOperationPolicies(pool),
  async () => {
    await pool.query('SELECT 1');
  },
  undefined,
  new PostgresRunEvents(pool),
);
const port = Number(process.env.PORT ?? 3001);

try {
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

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    await pool.end();
  });
}
