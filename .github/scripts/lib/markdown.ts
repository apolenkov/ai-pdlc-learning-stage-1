// Markdown reading for the course check: prose outside code, tables and sections.

export type Scenario = { name: string; input: string; expected: string };

/** Lines outside fenced code blocks, with their 1-based numbers. A fence closes with the same character, at least as long. */
export function proseLines(md: string): { line: string; no: number }[] {
  const out: { line: string; no: number }[] = [];
  let fence: string | null = null;
  md.split('\n').forEach((line, i) => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (m && fence === null) {
      fence = m[1];
      return;
    }
    if (m && fence !== null && m[1][0] === fence[0] && m[1].length >= fence.length && m[2].trim() === '') {
      fence = null;
      return;
    }
    if (fence === null) out.push({ line, no: i + 1 });
  });
  return out;
}

/** Cells of a Markdown table row, or null for a non-row line. */
function cells(line: string): string[] | null {
  const l = line.trim();
  if (!l.startsWith('|')) return null;
  return l
    .slice(1, l.endsWith('|') ? -1 : undefined)
    .split('|')
    .map((c) => c.trim());
}

/** Rows of the first table whose header starts with `first`, outside code. */
export function tableRows(md: string, first: string): string[][] {
  const lines = proseLines(md).map((l) => l.line);
  const start = lines.findIndex((l) => cells(l)?.[0] === first);
  if (start < 0) return [];
  const rows: string[][] = [];
  for (const l of lines.slice(start + 2)) {
    const c = cells(l);
    if (!c) break;
    rows.push(c);
  }
  return rows;
}

export function scenarios(md: string): Scenario[] {
  return tableRows(md, 'Сценарий').map(([name = '', input = '', expected = '']) => ({ name, input, expected }));
}

/** Body of a level-2 section outside code, without its heading. */
export function section(md: string, heading: string): string {
  const lines = proseLines(md);
  const start = lines.findIndex((l) => l.line.trim() === `## ${heading}`);
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l.line));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .map((l) => l.line)
    .join('\n')
    .trim();
}

/** Section text without table rows: where the rules of a specification live. */
export function rulesText(md: string): string {
  return section(md, 'Требования и сценарии')
    .split('\n')
    .filter((l) => cells(l) === null)
    .join('\n');
}
