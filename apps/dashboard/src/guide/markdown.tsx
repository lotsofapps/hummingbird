import { Fragment, type ReactNode } from 'react';
import {
  isTableSeparator,
  slugifyHeading,
  splitTableRow,
} from './markdown-utils';

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;

function safeHref(href: string): string | null {
  const value = href.trim();
  if (value.startsWith('#') || value.startsWith('/')) return value;
  if (value.startsWith('https://') || value.startsWith('http://')) return value;
  return null;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(text.slice(last, start));
    const token = match[0];
    const key = `${keyPrefix}-i${index++}`;
    if (token.startsWith('`')) {
      nodes.push(
        <code key={key}>{token.slice(1, -1).replace(/\s*\n\s*/g, ' ')}</code>,
      );
    } else if (token.startsWith('**')) {
      nodes.push(
        <strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>,
      );
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) {
        const href = safeHref(link[2]!);
        nodes.push(
          href ? (
            <a key={key} href={href}>
              {renderInline(link[1]!, key)}
            </a>
          ) : (
            <Fragment key={key}>{link[1]}</Fragment>
          ),
        );
      } else {
        nodes.push(token);
      }
    }
    last = start + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function isStructural(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith('```') ||
    /^#{1,3}\s/.test(trimmed) ||
    /^\s*([-*]|\d+\.)\s+/.test(line) ||
    trimmed.startsWith('>') ||
    /^---+\s*$/.test(trimmed)
  );
}

export interface GuideHeading {
  id: string;
  level: 2 | 3;
  text: string;
}

/**
 * List the guide's h2 and h3 headings with the same ids renderMarkdown emits.
 */
export function extractGuideHeadings(markdown: string): GuideHeading[] {
  const headings: GuideHeading[] = [];
  const usedIds = new Map<string, number>();
  let inFence = false;
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (!heading) continue;
    const level = heading[1]!.length;
    const text = heading[2]!.trim();
    const base = slugifyHeading(text);
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count}`;
    if (level === 2 || level === 3) {
      headings.push({ id, level, text });
    }
  }
  return headings;
}

/**
 * Render the guide's Markdown to safe React elements. This is a small,
 * deliberate subset: headings, paragraphs, fenced code, lists, tables,
 * blockquotes, and inline code, bold, and links. Raw HTML is never injected.
 */
export function renderMarkdown(markdown: string): ReactNode[] {
  const lines = markdown.split(/\r?\n/);
  const output: ReactNode[] = [];
  const usedIds = new Map<string, number>();
  let index = 0;
  let block = 0;

  const uniqueId = (text: string) => {
    const base = slugifyHeading(text);
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };

  while (index < lines.length) {
    const line = lines[index]!;
    const trimmed = line.trim();
    const key = `b${block++}`;

    if (!trimmed) {
      index += 1;
      continue;
    }

    const fence = /^```(.*)$/.exec(trimmed);
    if (fence) {
      const language = fence[1]!.trim();
      index += 1;
      const codeLines: string[] = [];
      while (index < lines.length && !lines[index]!.trim().startsWith('```')) {
        codeLines.push(lines[index]!);
        index += 1;
      }
      if (index < lines.length) index += 1;
      output.push(
        <pre key={key} className="guide-md-code">
          <code className={language ? `language-${language}` : undefined}>
            {codeLines.join('\n')}
          </code>
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1]!.length;
      const text = heading[2]!.trim();
      const id = uniqueId(text);
      const content = renderInline(text, key);
      if (level === 1) {
        output.push(
          <h1 key={key} id={id} className="guide-md-title">
            {content}
          </h1>,
        );
      } else if (level === 2) {
        output.push(
          <h2 key={key} id={id}>
            {content}
          </h2>,
        );
      } else {
        output.push(
          <h3 key={key} id={id}>
            {content}
          </h3>,
        );
      }
      index += 1;
      continue;
    }

    if (
      trimmed.startsWith('|') &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1]!)
    ) {
      const headers = splitTableRow(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index]!.trim().startsWith('|')) {
        rows.push(splitTableRow(lines[index]!));
        index += 1;
      }
      output.push(
        <div key={key} className="guide-table-wrap">
          <table>
            <thead>
              <tr>
                {headers.map((cell, column) => (
                  <th key={column}>
                    {renderInline(cell, `${key}-h${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {headers.map((_, column) => (
                    <td key={column}>
                      {renderInline(
                        row[column] ?? '',
                        `${key}-${rowIndex}-${column}`,
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index]!;
        const item = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(current);
        if (item && /^\s*\d+\.\s+/.test(current) === ordered) {
          items.push(item[1]!);
          index += 1;
          continue;
        }
        if (!current.trim()) break;
        if (/^\s+\S/.test(current) && !isStructural(current)) {
          items[items.length - 1] =
            `${items[items.length - 1] ?? ''} ${current.trim()}`;
          index += 1;
          continue;
        }
        break;
      }
      const children = items.map((item, itemIndex) => (
        <li key={itemIndex}>{renderInline(item, `${key}-${itemIndex}`)}</li>
      ));
      output.push(
        ordered ? <ol key={key}>{children}</ol> : <ul key={key}>{children}</ul>,
      );
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quote: string[] = [];
      while (index < lines.length && lines[index]!.trim().startsWith('>')) {
        quote.push(lines[index]!.trim().replace(/^>\s?/, ''));
        index += 1;
      }
      output.push(
        <blockquote key={key}>
          {renderInline(quote.join(' '), `${key}-q`)}
        </blockquote>,
      );
      continue;
    }

    if (/^---+\s*$/.test(trimmed)) {
      output.push(<hr key={key} />);
      index += 1;
      continue;
    }

    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index]!.trim() &&
      !isStructural(lines[index]!) &&
      !(
        lines[index]!.trim().startsWith('|') &&
        index + 1 < lines.length &&
        isTableSeparator(lines[index + 1]!)
      )
    ) {
      paragraph.push(lines[index]!.trim());
      index += 1;
    }
    if (paragraph.length > 0) {
      output.push(
        <p key={key}>{renderInline(paragraph.join(' '), `${key}-p`)}</p>,
      );
    } else {
      index += 1;
    }
  }

  return output;
}
