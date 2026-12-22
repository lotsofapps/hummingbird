import {
  isTableSeparator,
  slugifyHeading,
  splitTableRow,
} from './markdown-utils';

type TableRow = Record<string, string>;

function firstParagraph(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('# '));
  if (start < 0) return '';
  const paragraph: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) {
      if (paragraph.length > 0) break;
      continue;
    }
    if (line.startsWith('#')) break;
    paragraph.push(line.trim());
  }
  return paragraph.join(' ');
}

function tableAfter(markdown: string, heading: string): TableRow[] {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start < 0) return [];
  let index = start + 1;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();
    if (trimmed.startsWith('|')) break;
    if (/^#{1,3}\s/.test(trimmed)) return [];
    index += 1;
  }
  const headerLine = lines[index];
  const separatorLine = lines[index + 1];
  if (headerLine === undefined || separatorLine === undefined) return [];
  if (!isTableSeparator(separatorLine)) return [];
  const headers = splitTableRow(headerLine);
  index += 2;
  const rows: TableRow[] = [];
  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (!line.trim().startsWith('|')) break;
    const cells = splitTableRow(line);
    rows.push(
      Object.fromEntries(
        headers.map((header, column) => [header, cells[column] ?? '']),
      ),
    );
    index += 1;
  }
  return rows;
}

function agentsSection(markdown: string): string {
  const marker = '## For agents';
  const start = markdown.indexOf(marker);
  if (start < 0) return '';
  const rest = markdown.slice(start + marker.length);
  const next = rest.search(/\n## /);
  const body = (next < 0 ? rest : rest.slice(0, next)).trim();
  return body.replace(/\]\(#([^)]+)\)/g, '](/guide.md#$1)');
}

function guideSections(markdown: string): { title: string; url: string }[] {
  const sections: { title: string; url: string }[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^##\s+(.+)$/.exec(line);
    const captured = match?.[1];
    if (!captured) continue;
    const title = captured.trim();
    if (title === 'For agents') continue;
    sections.push({ title, url: `/guide.md#${slugifyHeading(title)}` });
  }
  return sections;
}

function codeRoutes(cell: string): string[] {
  const routes: string[] = [];
  for (const match of cell.matchAll(/`([^`]+)`/g)) {
    const value = match[1];
    if (!value) continue;
    if (value.startsWith('/') || /^[A-Z]+\s+\//.test(value)) {
      routes.push(value);
    }
  }
  return routes;
}

function plainText(value: string): string {
  return value.replace(/`([^`]+)`/g, '$1').trim();
}

function structuredFacts(markdown: string) {
  const baseRows = tableAfter(markdown, '### Base URLs');
  const baseUrls = baseRows.map((row) => ({
    environment: plainText(row.Environment ?? ''),
    baseUrl: plainText(row['Base URL'] ?? ''),
    notes: plainText(row.Notes ?? ''),
  }));
  const endpointRows = tableAfter(markdown, '### Endpoint index');
  const endpoints = endpointRows.map((row) => ({
    area: plainText(row.Area ?? ''),
    routes: codeRoutes(row['Methods and paths'] ?? ''),
  }));
  return {
    name: 'Hummingbird',
    summary: firstParagraph(markdown),
    publicGuide: '/guide',
    canonicalMarkdown: '/guide.md',
    agentIndex: '/llms.txt',
    source: 'docs/guide/hummingbird-guide.md',
    baseUrls,
    endpoints,
    sections: guideSections(markdown),
  };
}

/**
 * Build `/llms.txt` from the one canonical guide Markdown. The agent section
 * and the structured tables are extracted from the guide, so the index cannot
 * drift from the Markdown.
 */
export function buildLlmsTxt(markdown: string): string {
  const facts = structuredFacts(markdown);
  const sections = facts.sections
    .map((section) => `- [${section.title}](${section.url})`)
    .join('\n');
  return [
    '# Hummingbird',
    '',
    '> This file is the agent index for the Hummingbird public guide. It is built from the canonical Markdown at /guide.md. The human guide is at /guide.',
    '',
    '- Public guide page: /guide',
    '- Canonical raw Markdown: /guide.md',
    '- Agent index: /llms.txt',
    `- Repository source: ${facts.source}`,
    '',
    '## For agents',
    '',
    agentsSection(markdown),
    '',
    '## Structured facts',
    '',
    '```json',
    JSON.stringify(facts, null, 2),
    '```',
    '',
    '## Guide sections',
    '',
    sections,
    '',
  ].join('\n');
}
