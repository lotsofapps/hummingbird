// Fail closed: without a database every integration test would skip and pass.
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required for integration tests');
}
