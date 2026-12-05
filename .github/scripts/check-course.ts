// Checks the course repository without npm: the exercise state in the working tree, the
// worked-example branches described in README.md, and Markdown links.
// Run from the repository root:
//   node .github/scripts/check-course.ts            content and local links
//   node .github/scripts/check-course.ts --online   external links as well
// Node.js 24.2+ runs this file directly (type stripping, import.meta.main); only built-in modules are used.

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

export type Scenario = { name: string; input: string; expected: string };
export type Problem = string;

const SELF_REPO = 'apolenkov/ai-pdlc-learning-stage-1';
const EXAMPLE = {
  stage1: 'course/example/stage-1-error-result',
  stage2: 'course/example/stage-2-reset',
  stage3: 'course/example/stage-3-reset-years',
  stage3ai: 'course/example/stage-3-ai-payment-summary',
} as const;
const MAIN_SCENARIOS = ['Обычная ставка', 'Нулевая ставка', 'Недопустимая сумма', 'Недопустимый срок'];
const NO_OPEN_QUESTIONS = 'Для данного упражнения открытых вопросов нет.';

// ---------- Markdown helpers (pure, unit-tested) ----------

/** Lines outside fenced code blocks, with their 1-based numbers. */
export function proseLines(md: string): { line: string; no: number }[] {
  const out: { line: string; no: number }[] = [];
  let fence: string | null = null;
  md.split('\n').forEach((line, i) => {
    const m = /^\s*(`{3,}|~{3,})/.exec(line);
    if (m) {
      if (fence === null) fence = m[1][0];
      else if (m[1][0] === fence) fence = null;
      return;
    }
    if (fence === null) out.push({ line, no: i + 1 });
  });
  return out;
}

/** Rows of the first table whose header starts with «Сценарий». */
export function scenarios(md: string): Scenario[] {
  const lines = proseLines(md).map((l) => l.line.trim());
  const start = lines.findIndex((l) => /^\|\s*Сценарий\s*\|/.test(l));
  if (start < 0) return [];
  const rows: Scenario[] = [];
  for (const l of lines.slice(start + 2)) {
    if (!l.startsWith('|')) break;
    const [name = '', input = '', expected = ''] = l.slice(1, l.endsWith('|') ? -1 : undefined).split('|').map((c) => c.trim());
    rows.push({ name, input, expected });
  }
  return rows;
}

/** Body of a level-2 section, without its heading. */
export function section(md: string, heading: string): string {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

/** GitHub heading anchor (github-slugger rules: lower case, drop punctuation, spaces to hyphens). */
export function slug(heading: string): string {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

export function anchors(md: string): Set<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  for (const { line } of proseLines(md)) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = slug(m[1]);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n === 0 ? base : `${base}-${n}`);
  }
  return out;
}

/** Link targets in prose: inline links and images, autolinks, reference definitions. */
export function links(md: string): { target: string; no: number }[] {
  const out: { target: string; no: number }[] = [];
  for (const { line, no } of proseLines(md)) {
    const text = line.replace(/`[^`]*`/g, '');
    for (const m of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) out.push({ target: m[1], no });
    for (const m of text.matchAll(/<(https?:\/\/[^>\s]+)>/g)) out.push({ target: m[1], no });
    const ref = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+"[^"]*")?\s*$/.exec(text);
    if (ref) out.push({ target: ref[1], no });
  }
  return out;
}

/** Target of an HTML <meta http-equiv="refresh"> redirect, if the page has one. */
export function metaRefresh(html: string): string | null {
  const tag = /<meta\b[^>]*http-equiv=["']?refresh["']?[^>]*>/i.exec(html)?.[0];
  return tag ? (/content=["']?\s*\d+\s*;\s*url=([^"'>\s]+)/i.exec(tag)?.[1] ?? null) : null;
}

// ---------- Content rules (pure, unit-tested) ----------

const sameScenario = (a: Scenario, b: Scenario) => a.name === b.name && a.input === b.input && a.expected === b.expected;

/** main is the exercise start: four scenarios and the open question the learner resolves. */
export function checkMainSpec(md: string): Problem[] {
  const p: Problem[] = [];
  const names = scenarios(md).map((s) => s.name);
  if (names.join('|') !== MAIN_SCENARIOS.join('|')) p.push(`main specification.md: expected the four starting scenarios ${MAIN_SCENARIOS.join(', ')}; found ${names.length}: ${names.join(', ') || 'none'}`);
  if (!/сохранять или очищать/.test(section(md, 'Открытые вопросы'))) p.push('main specification.md: the open question about the previous result is missing, so the exercise is already solved');
  if (/очищается/.test(section(md, 'Требования и сценарии'))) p.push('main specification.md: the clearing rule is already present, so the exercise is already solved');
  return p;
}

/** Step 1 answer: the four scenarios unchanged, a fifth one, the clearing rule, no open questions. */
export function checkStage1Spec(md: string, mainMd: string): Problem[] {
  const p: Problem[] = [];
  const where = `${EXAMPLE.stage1} specification.md`;
  const rows = scenarios(md);
  const base = scenarios(mainMd).slice(0, MAIN_SCENARIOS.length);
  if (rows.length !== 5) p.push(`${where}: expected 5 scenarios, found ${rows.length}`);
  base.forEach((s, i) => {
    if (!rows[i] || !sameScenario(rows[i], s)) p.push(`${where}: starting scenario «${s.name}» changed or moved`);
  });
  const fifth = rows[4];
  if (fifth && !(/1,5 месяца/.test(fifth.input) && /10 000 ₽/.test(fifth.expected) && /«—»/.test(fifth.expected))) p.push(`${where}: the fifth scenario must go from 10 000 ₽ to an error on 1,5 месяца with «—»`);
  const rules = section(md, 'Требования и сценарии');
  if (!/предыдущий результат очищается/.test(rules) || !/«—»/.test(rules) || !/ошибочное поле/.test(rules)) p.push(`${where}: the rule «previous result is cleared to «—», the message names the field» is missing`);
  if (section(md, 'Открытые вопросы') !== NO_OPEN_QUESTIONS) p.push(`${where}: open questions must read «${NO_OPEN_QUESTIONS}»`);
  return p;
}

/** Step 2 answer: the five scenarios of step 1, the reset rule and three reset scenarios. */
export function checkStage2Spec(md: string, stage1Md: string): Problem[] {
  const p: Problem[] = [];
  const where = `${EXAMPLE.stage2} specification.md`;
  const rows = scenarios(md);
  const base = scenarios(stage1Md);
  if (rows.length !== 8) p.push(`${where}: expected 8 scenarios, found ${rows.length}`);
  base.forEach((s, i) => {
    if (!rows[i] || !sameScenario(rows[i], s)) p.push(`${where}: step 1 scenario «${s.name}» changed or moved`);
  });
  const resets = rows.slice(5).filter((s) => /сброс/i.test(s.name));
  if (resets.length !== 3) p.push(`${where}: expected 3 reset scenarios after the step 1 ones, found ${resets.length}`);
  if (!/«Сбросить»/.test(section(md, 'Требования и сценарии'))) p.push(`${where}: the reset rule is missing`);
  return p;
}

/** What README.md says each example branch has and lacks. */
export function checkBranchFiles(branch: string, files: string[], must: string[], mustNot: string[]): Problem[] {
  const p: Problem[] = [];
  for (const f of must) if (!files.some((x) => x === f || x.startsWith(`${f}/`))) p.push(`${branch}: ${f} is missing`);
  for (const f of mustNot) if (files.some((x) => x === f || x.startsWith(`${f}/`))) p.push(`${branch}: ${f} must not be in the branch`);
  return p;
}

/** Relative links and anchors resolve inside the tree; links to this repository on GitHub count as relative. */
export function checkLocalLinks(path: string, md: string, read: (file: string) => string | null): { problems: Problem[]; external: string[] } {
  const problems: Problem[] = [];
  const external: string[] = [];
  for (const { target, no } of links(md)) {
    const at = `${path}:${no}`;
    let file: string;
    let frag = '';
    const self = new RegExp(`^https://github\\.com/${SELF_REPO}(?:/(?:blob|tree)/main/([^#]*))?(?:#(.*))?$`).exec(target);
    const badge = new RegExp(`^https://github\\.com/${SELF_REPO}/actions/workflows/([^/]+)`).exec(target);
    if (badge) {
      file = `.github/workflows/${badge[1]}`;
    } else if (self) {
      file = self[1] ? decodeURIComponent(self[1]) : 'README.md';
      frag = self[2] ? decodeURIComponent(self[2]) : '';
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      if (/^https?:/i.test(target)) external.push(target);
      else if (!/^mailto:/i.test(target)) problems.push(`${at}: unsupported link scheme ${target}`);
      continue;
    } else {
      const [p, f = ''] = target.split('#');
      file = p ? normalize(join(dirname(path), decodeURIComponent(p))) : path;
      frag = decodeURIComponent(f);
    }
    const content = read(file);
    if (content === null) {
      problems.push(`${at}: ${target} points to a missing file ${file}`);
      continue;
    }
    if (frag && file.endsWith('.md') && !anchors(content).has(frag)) problems.push(`${at}: ${target} points to a missing heading #${frag} in ${file}`);
  }
  return { problems, external };
}

// ---------- Repository access ----------

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function branchRef(branch: string): string {
  for (const ref of [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`]) {
    try {
      git('rev-parse', '--verify', '--quiet', ref);
      return ref;
    } catch {}
  }
  throw new Error(`branch ${branch} not found: fetch all branches (actions/checkout with fetch-depth: 0, or git fetch origin)`);
}

const show = (ref: string, file: string) => git('show', `${ref}:${file}`);
const tree = (ref: string) => git('ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean);

// ---------- External links ----------

async function fetchText(url: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string; url: string }> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'course-link-check', ...headers }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      const body = await res.text();
      if (res.status < 500 && res.status !== 429) return { status: res.status, body, url: res.url };
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, attempt * 2_000));
  }
  throw new Error(String(last));
}

async function checkExternal(url: string): Promise<Problem | null> {
  const [base, frag] = url.split('#');
  const gh = /^https:\/\/github\.com\/([^/]+)\/([^/#]+)(?:\/(?:blob|tree)\/([^/]+)\/(.+))?$/.exec(base);
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  try {
    if (gh) {
      // GitHub pages rate-limit runners; the REST API answers the same question.
      const api = gh[4] ? `https://api.github.com/repos/${gh[1]}/${gh[2]}/contents/${gh[4]}?ref=${gh[3]}` : `https://api.github.com/repos/${gh[1]}/${gh[2]}`;
      const { status } = await fetchText(api, { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) });
      return status === 200 ? null : `${url}: GitHub API answered ${status}`;
    }
    let page = await fetchText(base);
    // The course site serves language stubs that move to ru/… by meta refresh and keep the anchor.
    for (let hop = 0; hop < 3 && page.status === 200; hop++) {
      const next = metaRefresh(page.body);
      if (!next) break;
      page = await fetchText(new URL(next, page.url).href);
    }
    const { status, body } = page;
    if (status !== 200) return `${url}: HTTP ${status}`;
    if (frag && !new RegExp(`\\s(?:id|name)=["']?${frag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'\\s>]`).test(body)) return `${url}: no element with id «${frag}» on the page`;
    return null;
  } catch (e) {
    return `${url}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

// ---------- Main ----------

async function main(): Promise<number> {
  const online = process.argv.includes('--online');
  const problems: Problem[] = [];
  const passed: string[] = [];
  const run = (label: string, found: Problem[]) => (found.length ? problems.push(...found) : passed.push(label));

  const mainSpec = readFileSync('specification.md', 'utf8');
  run('main: specification.md has the four starting scenarios and the open question', checkMainSpec(mainSpec));

  const ref1 = branchRef(EXAMPLE.stage1);
  const ref2 = branchRef(EXAMPLE.stage2);
  const ref3 = branchRef(EXAMPLE.stage3);
  const ref3ai = branchRef(EXAMPLE.stage3ai);
  const stage1Spec = show(ref1, 'specification.md');
  run(`${EXAMPLE.stage1}: five scenarios, the clearing rule, no open questions`, checkStage1Spec(stage1Spec, mainSpec));
  run(`${EXAMPLE.stage2}: eight scenarios, the reset rule`, checkStage2Spec(show(ref2, 'specification.md'), stage1Spec));
  const change = 'openspec/changes/add-reset-and-years-term';
  run(`${EXAMPLE.stage1}, ${EXAMPLE.stage2}: no intents/`, [
    ...checkBranchFiles(EXAMPLE.stage1, tree(ref1), ['specification.md'], ['intents']),
    ...checkBranchFiles(EXAMPLE.stage2, tree(ref2), ['specification.md'], ['intents']),
  ]);
  run(`${EXAMPLE.stage3}: change add-reset-and-years-term, no specification.md or intents/`, checkBranchFiles(EXAMPLE.stage3, tree(ref3), [`${change}/proposal.md`, `${change}/tasks.md`, `${change}/specs`], ['specification.md', 'intents']));
  run(`${EXAMPLE.stage3ai}: change add-payment-summary next to add-reset-and-years-term`, checkBranchFiles(EXAMPLE.stage3ai, tree(ref3ai), [`${change}/proposal.md`, 'openspec/changes/add-payment-summary/proposal.md', 'openspec/changes/add-payment-summary/specs'], ['specification.md', 'intents']));

  // The working tree as git sees it: tracked and new files, without ignored ones.
  const files = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter((f) => f && statSync(f, { throwIfNoEntry: false }));
  const read = (f: string) => (files.includes(f) ? readFileSync(f, 'utf8') : files.some((x) => x.startsWith(`${f}/`)) ? '' : null);
  const external = new Set<string>();
  const linkProblems: Problem[] = [];
  for (const f of files.filter((x) => x.endsWith('.md'))) {
    const r = checkLocalLinks(f, readFileSync(f, 'utf8'), read);
    linkProblems.push(...r.problems);
    r.external.forEach((u) => external.add(u));
  }
  run(`main: relative links and headings in ${files.filter((x) => x.endsWith('.md')).length} Markdown files`, linkProblems);

  if (online) {
    const found = (await Promise.all([...external].map(checkExternal))).filter((x): x is Problem => x !== null);
    run(`main: ${external.size} external links answer, anchors exist`, found);
  }

  for (const l of passed) console.log(`ok   ${l}`);
  for (const p of problems) console.log(`FAIL ${p}`);
  if (!online) console.log(`skip ${external.size} external links (run with --online)`);
  return problems.length ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (e) {
    console.log(`FAIL ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
}
