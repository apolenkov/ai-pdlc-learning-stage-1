// Markdown reading for the course check: prose outside code, tables, sections, anchors and links.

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

/** GitHub heading anchor (github-slugger: lower case, drop punctuation except - and _, spaces to hyphens). */
export function slug(heading: string): string {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

export function anchors(md: string): Set<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  const add = (text: string) => {
    const base = slug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n === 0 ? base : `${base}-${n}`);
  };
  // Setext headings: a paragraph (one or more lines) underlined with === or ---.
  let para: string[] = [];
  let inBlock = false;
  let last = 0;
  for (const { line, no } of proseLines(md)) {
    if (no !== last + 1) [para, inBlock] = [[], false]; // a fenced code block ends the paragraph
    last = no;
    const atx = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (atx) {
      add(atx[1]);
      [para, inBlock] = [[], false];
    } else if (!line.trim()) {
      [para, inBlock] = [[], false];
    } else if (/^ {0,3}(?:=+|-+)\s*$/.test(line)) {
      if (para.length && !inBlock) add(para.join(' '));
      para = [];
    } else if (!para.length && /^\s*(?:[*+-]\s|\d+[.)]\s|[|>])/.test(line)) {
      inBlock = true; // list item, table or quote: a line of dashes under it is not a heading
    } else if (!inBlock) {
      para.push(line.trim());
    }
  }
  return out;
}

/** Link targets in prose: inline links (nested image links, <paths with spaces>, any title form), autolinks,
 *  reference definitions and HTML href/src. Code spans of any backtick length are skipped. */
export function links(md: string): { target: string; no: number }[] {
  const out: { target: string; no: number }[] = [];
  const title = String.raw`(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?`;
  const inline = new RegExp(String.raw`\]\(\s*(?:<([^<>\n]+)>|((?:[^()\s<>]|\([^()\s]*\))+))${title}\s*\)`, 'g');
  const reference = new RegExp(String.raw`^\s{0,3}\[[^\]]+\]:\s*(?:<([^<>\n]+)>|(\S+))${title}\s*$`);
  for (const { line, no } of proseLines(md)) {
    const text = line.replace(/(`+)[\s\S]*?\1/g, '');
    for (const m of text.matchAll(inline)) out.push({ target: m[1] ?? m[2], no });
    for (const m of text.matchAll(/<(https?:\/\/[^>\s]+)>/g)) out.push({ target: m[1], no });
    for (const m of text.matchAll(/<(?:a|img)\b[^>]*?\b(?:href|src)=["']([^"']+)["']/gi))
      out.push({ target: m[1], no });
    const ref = reference.exec(text);
    if (ref) out.push({ target: ref[1] ?? ref[2], no });
  }
  return out;
}

/** Target of an HTML <meta http-equiv="refresh"> redirect, if the page has one. */
export function metaRefresh(html: string): string | null {
  const tag = /<meta\b[^>]*http-equiv=["']?refresh["']?[^>]*>/i.exec(html)?.[0];
  return tag ? (/content=["']?\s*\d+\s*;\s*url=([^"'>\s]+)/i.exec(tag)?.[1] ?? null) : null;
}
