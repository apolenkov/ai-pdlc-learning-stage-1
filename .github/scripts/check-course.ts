// Checks the course template without npm. Run from the repository root:
//   node .github/scripts/check-course.ts          deterministic: exercise state, example branches at their pinned
//                                                 commits, README table, relative links and anchors
//   node .github/scripts/check-course.ts --live   also external links and whether the example branches moved
// Node.js 24.2+ runs this file directly (type stripping, import.meta.main); only built-in modules are used.

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { checkExternal, checkLocalLinks, inBatches } from './lib/links.ts';
import { scenarios } from './lib/markdown.ts';
import {
  checkBranchFiles,
  checkBranchSet,
  checkMainSpec,
  checkStage1Spec,
  checkStage2Spec,
  checkStage3Change,
  EXAMPLE,
  isLearnerBranch,
  PINS_FILE,
  readmeExampleTable,
  RESET_CHANGE,
  SUMMARY_CHANGE,
  type Pins,
  type Problem,
} from './lib/rules.ts';

// ---------- Repository access ----------

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function hasCommit(sha: string): boolean {
  try {
    git('cat-file', '-e', `${sha}^{commit}`);
    return true;
  } catch {
    return false;
  }
}

function branchHead(branch: string): string | null {
  for (const ref of [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`]) {
    try {
      return git('rev-parse', '--verify', '--quiet', ref).trim();
    } catch {}
  }
  return null;
}

const show = (sha: string, file: string) => git('show', `${sha}:${file}`);
// A pinned commit may lack a file the checks read: say so in the results, do not stop before they are printed.
const readPinned = (found: Problem[], branch: string, sha: string, file: string): string => {
  try {
    return show(sha, file);
  } catch {
    found.push(`${branch}: ${file} is missing at ${sha.slice(0, 7)}`);
    return '';
  }
};
const tree = (sha: string) => git('ls-tree', '-r', '--name-only', sha).split('\n').filter(Boolean);

// A missing or broken pins file is a result like any other: the checks that do not need it still print.
function readPins(): { pins: Pins; problem: Problem | null } {
  try {
    const parsed: unknown = JSON.parse(readFileSync(PINS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return { pins: {}, problem: `${PINS_FILE}: expected an object of branch names and commits` };
    const pins: Pins = {};
    const bad: string[] = [];
    for (const [branch, sha] of Object.entries(parsed)) {
      if (typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha)) pins[branch] = sha;
      else bad.push(branch);
    }
    return {
      pins,
      problem: bad.length ? `${PINS_FILE}: ${bad.join(', ')}: expected a full 40-character commit SHA` : null,
    };
  } catch (e) {
    return { pins: {}, problem: `${PINS_FILE}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

// ---------- Main ----------

async function main(): Promise<number> {
  const live = process.argv.includes('--live');
  const branch = git('branch', '--show-current').trim();
  if (isLearnerBranch(branch)) {
    console.log(
      `skip ${branch} is a learner branch: this check describes the unsolved template on main. Follow README.md instead.`,
    );
    return 2;
  }
  const problems: Problem[] = [];
  const passed: string[] = [];
  const run = (label: string, found: Problem[]) => (found.length ? problems.push(...found) : passed.push(label));
  const files = [...new Set(git('ls-files', '--cached', '--others', '--exclude-standard').split('\n'))].filter(
    (f) => f && statSync(f, { throwIfNoEntry: false }),
  );
  const readTree = (f: string) => (files.includes(f) ? readFileSync(f, 'utf8') : null);

  const mainSpec = readTree('specification.md');
  run(
    'specification.md: four starting scenarios and the open question',
    mainSpec === null ? ['specification.md is missing'] : checkMainSpec(mainSpec),
  );

  // Example branches are read at the commits pinned in PINS_FILE, so a result can be reproduced for any commit of main.
  const { pins, problem: pinsProblem } = readPins();
  if (pinsProblem) problems.push(pinsProblem);
  const table = readmeExampleTable(readTree('README.md') ?? '');
  if (!pinsProblem) run(`${PINS_FILE} and the README table name the same four branches`, checkBranchSet(pins, table));
  const unfetched = Object.entries(pins).filter(([, sha]) => !hasCommit(sha));
  // A branch missing from the pins file is already reported by checkBranchSet; the checks below need all four.
  const unpinned = Object.values(EXAMPLE).filter((b) => !pins[b]);
  if (unfetched.length || unpinned.length) {
    problems.push(
      ...unfetched.map(
        ([b, sha]) =>
          `${b}: pinned commit ${sha} is not here. Fetch all branches (git fetch origin; fetch-depth: 0 in CI). If the branch was rewritten, pin its new head in ${PINS_FILE}`,
      ),
    );
  } else {
    const absent: Problem[] = [];
    const at = (branch: string, file: string) => readPinned(absent, branch, pins[branch], file);
    const s1 = at(EXAMPLE.stage1, 'specification.md');
    const s2 = at(EXAMPLE.stage2, 'specification.md');
    // Step 1 must keep the four scenarios of the current exercise: a fix on main needs the example updated too.
    run(`${EXAMPLE.stage1}: five scenarios, the clearing rule, no open questions`, checkStage1Spec(s1, mainSpec ?? ''));
    run(`${EXAMPLE.stage2}: eight scenarios, three distinct resets, the reset rule`, checkStage2Spec(s2, s1));
    const step2 = scenarios(s2).map((s) => s.name);
    const changeFiles = (c: string) => [`${c}/proposal.md`, `${c}/tasks.md`, `${c}/specs`];
    const sha3 = pins[EXAMPLE.stage3];
    const sha3ai = pins[EXAMPLE.stage3ai];
    const spec = `${RESET_CHANGE}/specs/credit-calculator/spec.md`;
    run(`${EXAMPLE.stage3}: every step 2 scenario in add-reset-and-years-term, no task done`, [
      ...checkBranchFiles(
        EXAMPLE.stage3,
        tree(sha3),
        [...changeFiles(RESET_CHANGE), `${RESET_CHANGE}/traceability.md`],
        [],
      ),
      ...checkStage3Change(
        EXAMPLE.stage3,
        at(EXAMPLE.stage3, spec),
        [at(EXAMPLE.stage3, `${RESET_CHANGE}/tasks.md`)],
        step2,
      ),
    ]);
    run(`${EXAMPLE.stage3ai}: add-payment-summary next to add-reset-and-years-term, no task done`, [
      ...checkBranchFiles(
        EXAMPLE.stage3ai,
        tree(sha3ai),
        [...changeFiles(RESET_CHANGE), ...changeFiles(SUMMARY_CHANGE)],
        [],
      ),
      ...checkStage3Change(
        EXAMPLE.stage3ai,
        at(EXAMPLE.stage3ai, spec),
        [at(EXAMPLE.stage3ai, `${RESET_CHANGE}/tasks.md`), at(EXAMPLE.stage3ai, `${SUMMARY_CHANGE}/tasks.md`)],
        step2,
      ),
    ]);
    run(
      'README table: each example branch has what the table names and lacks what it excludes',
      table.flatMap((r) => (pins[r.branch] ? checkBranchFiles(r.branch, tree(pins[r.branch]), r.has, r.lacks) : [])),
    );
    run('example branches hold the files the checks read', absent);
  }

  const external = new Set<string>();
  const linkProblems: Problem[] = [];
  const readAt = (f: string, ref?: string): string | null => {
    if (!ref) return readTree(f) ?? (f === '.' || files.some((x) => x.startsWith(`${f}/`)) ? '' : null);
    const t = pins[ref] && hasCommit(pins[ref]) ? tree(pins[ref]) : [];
    if (t.includes(f)) return f.endsWith('.md') ? show(pins[ref], f) : '';
    return f === '.' || t.some((x) => x.startsWith(`${f}/`)) ? '' : null;
  };
  const markdown = files.filter((f) => f.endsWith('.md'));
  for (const f of markdown) {
    const r = checkLocalLinks(f, readFileSync(f, 'utf8'), readAt, Object.keys(pins));
    linkProblems.push(...r.problems);
    r.external.forEach((u) => external.add(u));
  }
  run(`relative links and headings in ${markdown.length} Markdown files`, linkProblems);

  if (live) {
    const found = (await inBatches([...external], 4, checkExternal)).filter((x): x is Problem => x !== null);
    run(`${external.size} external links answer, anchors exist`, found);
    const moved = Object.entries(pins).flatMap(([b, sha]) => {
      const head = branchHead(b);
      if (!head) return [`${b}: branch not found; fetch all branches`];
      return head === sha
        ? []
        : [`${b}: moved from ${sha.slice(0, 7)} to ${head.slice(0, 7)}; review it and update ${PINS_FILE}`];
    });
    run('example branches are still at their pinned commits', moved);
  }

  for (const l of passed) console.log(`ok   ${l}`);
  for (const p of problems) console.log(`FAIL ${p}`);
  if (!live) console.log(`skip ${external.size} external links and branch heads (run with --live)`);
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
