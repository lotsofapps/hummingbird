/** Shared Markdown helpers for the guide page and the agent index. */

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/`/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.includes('|') &&
    trimmed.includes('-') &&
    /^\|?[\s:|-]+\|?$/.test(trimmed)
  );
}

/** Split a Markdown table row without splitting pipes inside code spans. */
export function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  let inCode = false;
  for (const character of row) {
    if (character === '`') inCode = !inCode;
    if (character === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  cells.push(current.trim());
  return cells;
}
