/** Return the single row a query must produce, or fail loudly. */
export function oneRow<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (!row) throw new Error('Expected one row from query');
  return row;
}
