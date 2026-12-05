// What the course template and its worked-example branches must contain. Pure functions over file contents.

import { rulesText, scenarios, section, tableRows, type Scenario } from './markdown.ts';

export type Problem = string;
export type Pins = Record<string, string>;

export const SELF_REPO = 'apolenkov/ai-pdlc-learning-stage-1';
export const PINS_FILE = '.github/scripts/example-branches.json';
export const EXAMPLE = {
  stage1: 'course/example/stage-1-error-result',
  stage2: 'course/example/stage-2-reset',
  stage3: 'course/example/stage-3-reset-years',
  stage3ai: 'course/example/stage-3-ai-payment-summary',
} as const;
const MAIN_SCENARIOS = ['Обычная ставка', 'Нулевая ставка', 'Недопустимая сумма', 'Недопустимый срок'];
const RESET_SCENARIOS = ['Сброс после успешного расчёта', 'Сброс после ошибки', 'Повторный сброс'];
const RESET_STATE = ['3 000 000 ₽', '16%', '240 месяцев', '«—»'];
const NO_OPEN_QUESTIONS = 'Для данного упражнения открытых вопросов нет.';
export const RESET_CHANGE = 'openspec/changes/add-reset-and-years-term';
export const SUMMARY_CHANGE = 'openspec/changes/add-payment-summary';

/** The check describes the course template; on a learner branch a solved exercise is the expected state. */
export function isLearnerBranch(branch: string): boolean {
  return branch.startsWith('course/');
}

const sameScenario = (a: Scenario, b: Scenario) =>
  a.name === b.name && a.input === b.input && a.expected === b.expected;

/** main is the exercise start: four scenarios and the open question the learner resolves. */
export function checkMainSpec(md: string): Problem[] {
  const p: Problem[] = [];
  const names = scenarios(md).map((s) => s.name);
  if (names.join('|') !== MAIN_SCENARIOS.join('|')) {
    p.push(
      `specification.md: expected the four starting scenarios ${MAIN_SCENARIOS.join(', ')}; found ${names.length}: ${names.join(', ') || 'none'}`,
    );
  }
  if (!/сохранять или очищать/.test(section(md, 'Открытые вопросы'))) {
    p.push(
      'specification.md: the open question about the previous result is missing, so the exercise is already solved',
    );
  }
  if (/очищается/.test(rulesText(md))) {
    p.push('specification.md: the clearing rule is already present, so the exercise is already solved');
  }
  return p;
}

/** Step 1 answer: the four scenarios unchanged, a fifth one, the clearing rule, no open questions. */
export function checkStage1Spec(md: string, mainMd: string): Problem[] {
  const p: Problem[] = [];
  const where = `${EXAMPLE.stage1} specification.md`;
  const rows = scenarios(md);
  if (rows.length !== 5) p.push(`${where}: expected 5 scenarios, found ${rows.length}`);
  scenarios(mainMd)
    .slice(0, MAIN_SCENARIOS.length)
    .forEach((s, i) => {
      if (!rows[i] || !sameScenario(rows[i], s)) p.push(`${where}: starting scenario «${s.name}» changed or moved`);
    });
  const fifth = rows[4];
  if (fifth && !(/1,5 месяца/.test(fifth.input) && /10 000 ₽/.test(fifth.expected) && /«—»/.test(fifth.expected))) {
    p.push(`${where}: the fifth scenario must go from 10 000 ₽ to an error on 1,5 месяца with «—»`);
  }
  const rules = rulesText(md);
  if (!/предыдущий результат очищается/.test(rules) || !/«—»/.test(rules) || !/ошибочное поле/.test(rules)) {
    p.push(`${where}: the rule «previous result is cleared to «—», the message names the field» is missing`);
  }
  if (section(md, 'Открытые вопросы') !== NO_OPEN_QUESTIONS)
    p.push(`${where}: open questions must read «${NO_OPEN_QUESTIONS}»`);
  return p;
}

/** Step 2 answer: the five scenarios of step 1, the reset rule and the three distinct reset scenarios. */
export function checkStage2Spec(md: string, stage1Md: string): Problem[] {
  const p: Problem[] = [];
  const where = `${EXAMPLE.stage2} specification.md`;
  const rows = scenarios(md);
  if (rows.length !== 8) p.push(`${where}: expected 8 scenarios, found ${rows.length}`);
  scenarios(stage1Md).forEach((s, i) => {
    if (!rows[i] || !sameScenario(rows[i], s)) p.push(`${where}: step 1 scenario «${s.name}» changed or moved`);
  });
  const resets = rows.slice(5);
  if (resets.map((s) => s.name).join('|') !== RESET_SCENARIOS.join('|')) {
    p.push(
      `${where}: expected the reset scenarios ${RESET_SCENARIOS.join(', ')}; found ${resets.map((s) => s.name).join(', ') || 'none'}`,
    );
  }
  for (const s of resets) {
    const missing = RESET_STATE.filter((v) => !s.expected.includes(v));
    if (missing.length) p.push(`${where}: «${s.name}» must end in the initial state; missing ${missing.join(', ')}`);
  }
  const rules = rulesText(md);
  if (!/«Сбросить»/.test(rules) || !/не запускает расчёт/.test(rules)) {
    p.push(`${where}: the reset rule (values, errors, «—», no calculation) is missing`);
  }
  return p;
}

/** Step 3: every step 2 scenario is a Scenario of the change, and no task is marked done (Apply is not allowed). */
export function checkStage3Change(branch: string, spec: string, tasks: string[], step2Names: string[]): Problem[] {
  const p: Problem[] = [];
  const named = new Set([...spec.matchAll(/^#### Scenario:\s*(.+?)\s*$/gm)].map((m) => m[1]));
  const lost = step2Names.filter((n) => !named.has(n));
  if (lost.length) p.push(`${branch}: step 2 scenarios missing from the change: ${lost.join(', ')}`);
  tasks.forEach((t, i) => {
    if (/^\s*- \[[xX]\]/m.test(t))
      p.push(`${branch}: tasks.md #${i + 1} marks a task done; the example stops before Apply`);
    if (!/^\s*- \[ \]/m.test(t)) p.push(`${branch}: tasks.md #${i + 1} has no open tasks`);
  });
  return p;
}

/** A name in backticks in the README table: a path (`specification.md`, `openspec/changes/`) or an OpenSpec change name. */
export function tablePath(name: string): string {
  const n = name.replace(/\/$/, '');
  return name.includes('/') || /\.\w+$/.test(n) ? n : `openspec/changes/${n}`;
}

/** Rows of the README table: branch, what the second column names (must exist) and the third (must be absent). */
export function readmeExampleTable(readme: string): { branch: string; has: string[]; lacks: string[] }[] {
  const names = (cell: string | undefined) => [...(cell ?? '').matchAll(/`([^`]+)`/g)].map((m) => tablePath(m[1]));
  return tableRows(section(readme, 'Разобранный пример'), 'Ветка').map((c) => ({
    branch: /`([^`]+)`/.exec(c[0] ?? '')?.[1] ?? '',
    has: names(c[1]),
    lacks: names(c[2]),
  }));
}

/** What an example branch must have and must not have. */
export function checkBranchFiles(branch: string, files: string[], must: string[], mustNot: string[]): Problem[] {
  const has = (f: string) => files.some((x) => x === f || x.startsWith(`${f}/`));
  return [
    ...must.filter((f) => !has(f)).map((f) => `${branch}: ${f} is missing`),
    ...mustNot.filter(has).map((f) => `${branch}: ${f} must not be in the branch`),
  ];
}

/** The pins, the README table and the rules in this file name the same branches. */
export function checkBranchSet(pins: Pins, table: { branch: string }[]): Problem[] {
  const want = Object.values(EXAMPLE).sort().join(', ');
  const p: Problem[] = [];
  if (Object.keys(pins).sort().join(', ') !== want) p.push(`${PINS_FILE}: expected exactly ${want}`);
  if (
    table
      .map((r) => r.branch)
      .sort()
      .join(', ') !== want
  )
    p.push(`README.md example table: expected exactly ${want}`);
  return p;
}
