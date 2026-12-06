import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { checkExternal, checkLocalLinks } from './lib/links.ts';
import { anchors, links, metaRefresh, rulesText, scenarios, section, slug } from './lib/markdown.ts';
import {
  checkBranchFiles,
  checkBranchSet,
  checkMainSpec,
  checkStage1Spec,
  checkStage2Spec,
  checkStage3Change,
  isLearnerBranch,
  readmeExampleTable,
} from './lib/rules.ts';

const table = (rows: string[][]) =>
  ['| Сценарий | Вход | Ожидаемый результат |', '| --- | --- | --- |', ...rows.map((r) => `| ${r.join(' | ')} |`)].join(
    '\n',
  );
const START = [
  ['Обычная ставка', '3 000 000 ₽; 16%; 240 месяцев', 'Ежемесячный платёж 41 738 ₽'],
  ['Нулевая ставка', '120 000 ₽; 0%; 12 месяцев', 'Ежемесячный платёж 10 000 ₽'],
  ['Недопустимая сумма', '0 ₽; 16%; 240 месяцев', 'Ошибка суммы'],
  ['Недопустимый срок', '120 000 ₽; 0%; 1,5 месяца', 'Ошибка срока'],
];
const FIFTH = [
  'Успешный расчёт, затем ошибка',
  'Сначала 120 000 ₽; 0%; 12 месяцев, затем 1,5 месяца',
  'Сначала 10 000 ₽; затем ошибка у поля срока и «—»',
];
const INITIAL = 'Сумма 3 000 000 ₽, ставка 16%, срок 240 месяцев; результат «—»';
const RESETS = [
  ['Сброс после успешного расчёта', 'Расчёт, затем «Сбросить»', INITIAL],
  ['Сброс после ошибки', 'Ошибка, затем «Сбросить»', INITIAL],
  ['Повторный сброс', '«Сбросить» дважды', INITIAL],
];
const spec = (rules: string, rows: string[][], open: string) =>
  `# Кредитный калькулятор\n\n## Требования и сценарии\n\n${rules}\n\n${table(rows)}\n\n## Открытые вопросы\n\n${open}\n\n## Условия готовности\n\nТекст.\n`;
const NONE = 'Для данного упражнения открытых вопросов нет.';
const MAIN = spec(
  'Допустимы положительные значения.',
  START,
  'Что делать с предыдущим результатом: сохранять или очищать?',
);
const RULE =
  'При ошибочном вводе предыдущий результат очищается и заменяется на «—». Сообщение об ошибке указывает ошибочное поле.';
const RESET_RULE = 'Действие «Сбросить» возвращает исходные значения и «—». Сброс не запускает расчёт автоматически.';
const STAGE1 = spec(RULE, [...START, FIFTH], NONE);
const STAGE2 = spec(`${RULE}\n\n${RESET_RULE}`, [...START, FIFTH, ...RESETS], NONE);

describe('Markdown helpers', () => {
  it('reads the scenario table and ignores tables inside code fences, even a longer fence', () => {
    const md = `\`\`\`\`md\n\`\`\`\n${table([['Чужой', 'а', 'б']])}\n\`\`\`\`\n\n${table(START)}\n\nТекст после таблицы.`;
    assert.deepEqual(
      scenarios(md).map((s) => s.name),
      START.map((r) => r[0]),
    );
  });

  it('keeps headings inside code out of sections', () => {
    const md = '## Открытые вопросы\n\nНет.\n\n```\n## Не раздел\n```\n\nЕщё.\n\n## Дальше\n';
    assert.match(section(md, 'Открытые вопросы'), /Ещё\.$/);
  });

  it('reads rules without the scenario table', () => {
    assert.equal(rulesText(spec('Правило.', RESETS, NONE)).includes('Сбросить'), false);
  });

  it('builds GitHub anchors for Cyrillic headings, keeps underscores and numbers duplicates', () => {
    assert.equal(slug('Переход к шагу 2 на следующей ветке'), 'переход-к-шагу-2-на-следующей-ветке');
    assert.equal(slug('Шаг 3: изменение в `OpenSpec`'), 'шаг-3-изменение-в-openspec');
    assert.equal(slug('Шаг add_payment'), 'шаг-add_payment');
    assert.deepEqual([...anchors('# Итог\n## Итог\n```\n# не заголовок\n```')], ['итог', 'итог-1']);
  });

  it('finds nested image links, autolinks, references and parentheses, skips code', () => {
    const md = [
      '[![check](https://b.example/badge.svg)](https://b.example/runs) [a](x.md) <https://e.example/> `[c](no.md)`',
      '[w](https://w.example/Foo_(bar))',
      '[ref]: https://r.example/p',
      '```',
      '[d](no2.md)',
      '```',
    ].join('\n');
    assert.deepEqual(
      links(md).map((l) => l.target),
      [
        'https://b.example/badge.svg',
        'https://b.example/runs',
        'x.md',
        'https://e.example/',
        'https://w.example/Foo_(bar)',
        'https://r.example/p',
      ],
    );
  });

  it('reads titles, angle-bracket paths and HTML links, and skips code spans of any length', () => {
    const md = [
      "[a](a.md 'title') [b](<b c.md>) [d](d.md (title))",
      '<a href="e.md">e</a> <img src="f.png" alt="">',
      '``[g](g.md)`` and `[h](h.md)`',
      "[ref]: <i j.md> 'title'",
    ].join('\n');
    assert.deepEqual(
      links(md).map((l) => l.target),
      ['a.md', 'b c.md', 'd.md', 'e.md', 'f.png', 'i j.md'],
    );
  });

  it('reads the target of a meta refresh redirect', () => {
    assert.equal(metaRefresh('<meta http-equiv="refresh" content="0;url=ru/page.html">'), 'ru/page.html');
    assert.equal(metaRefresh('<meta charset="utf-8">'), null);
  });

  it('recognises learner branches', () => {
    assert.equal(isLearnerBranch('course/anna/stage-1-error-result'), true);
    assert.equal(isLearnerBranch('main'), false);
    assert.equal(isLearnerBranch(''), false);
  });
});

describe('exercise state', () => {
  it('accepts main with four scenarios and the open question', () => {
    assert.deepEqual(checkMainSpec(MAIN), []);
  });

  it('rejects main that already holds the answer', () => {
    assert.equal(checkMainSpec(STAGE1).length, 3);
  });

  it('accepts the step 1 answer: five scenarios, the rule, no open questions', () => {
    assert.deepEqual(checkStage1Spec(STAGE1, MAIN), []);
  });

  it('rejects a step 1 answer that edits a starting scenario or drops the rule', () => {
    const found = checkStage1Spec(STAGE1.replace('41 738 ₽', '41 739 ₽').replace(RULE, ''), MAIN);
    assert.ok(found.some((p) => p.includes('«Обычная ставка» changed')));
    assert.ok(found.some((p) => p.includes('rule «previous result')));
  });

  it('does not take «—» in the table for the rule', () => {
    const found = checkStage1Spec(STAGE1.replace(' и заменяется на «—»', ''), MAIN);
    assert.ok(found.some((p) => p.includes('rule «previous result')));
  });

  it('rejects a step 1 answer with a sixth scenario or a remaining open question', () => {
    const found = checkStage1Spec(spec(RULE, [...START, FIFTH, FIFTH], 'Вопрос остался.'), MAIN);
    assert.ok(found.some((p) => p.includes('expected 5 scenarios, found 6')));
    assert.ok(found.some((p) => p.includes('open questions')));
  });

  it('accepts the step 2 answer', () => {
    assert.deepEqual(checkStage2Spec(STAGE2, STAGE1), []);
  });

  it('rejects step 2 without the reset rule even though the table mentions «Сбросить»', () => {
    assert.ok(checkStage2Spec(STAGE2.replace(RESET_RULE, ''), STAGE1).some((p) => p.includes('reset rule')));
  });

  it('rejects a repeated reset scenario and a reset that does not end in the initial state', () => {
    const repeated = spec(`${RULE}\n\n${RESET_RULE}`, [...START, FIFTH, RESETS[0], RESETS[1], RESETS[1]], NONE);
    assert.ok(checkStage2Spec(repeated, STAGE1).some((p) => p.includes('expected the reset scenarios')));
    const partial = STAGE2.replace(`«Сбросить» дважды | ${INITIAL}`, '«Сбросить» дважды | Ничего не меняется');
    assert.ok(
      checkStage2Spec(partial, STAGE1).some((p) => p.includes('«Повторный сброс» must end in the initial state')),
    );
  });

  it('requires step 2 scenarios in the step 3 change and no finished task', () => {
    const changeSpec = ['#### Scenario: Обычная ставка', '#### Scenario: Повторный сброс'].join('\n');
    assert.deepEqual(
      checkStage3Change('b', changeSpec, ['- [ ] 1.1 Задача'], ['Обычная ставка', 'Повторный сброс']),
      [],
    );
    const found = checkStage3Change('b', changeSpec, ['- [x] 1.1 Задача'], ['Обычная ставка', 'Сброс после ошибки']);
    assert.deepEqual(found, [
      'b: step 2 scenarios missing from the change: Сброс после ошибки',
      'b: tasks.md #1 marks a task done; the example stops before Apply',
      'b: tasks.md #1 has no open tasks',
    ]);
  });
});

describe('example branches and README', () => {
  const readme = [
    '## Разобранный пример',
    '',
    '| Ветка | Что сверять | Чего в ветке нет |',
    '| --- | --- | --- |',
    '| `course/example/stage-1-error-result` | `specification.md`: сценарии | `intents/clear-calculation-result.md` |',
    '| `course/example/stage-3-reset-years` | change `add-reset-and-years-term` в `openspec/changes/` | `specification.md` и `intents/` |',
    '',
    '## Дальше',
  ].join('\n');

  it('reads branch names, what each branch has and what it lacks from the README table', () => {
    assert.deepEqual(readmeExampleTable(readme), [
      {
        branch: 'course/example/stage-1-error-result',
        has: ['specification.md'],
        lacks: ['intents/clear-calculation-result.md'],
      },
      {
        branch: 'course/example/stage-3-reset-years',
        has: ['openspec/changes/add-reset-and-years-term', 'openspec/changes'],
        lacks: ['specification.md', 'intents'],
      },
    ]);
  });

  it('fails when the README table names a change the branch does not have', () => {
    const row = readmeExampleTable(readme)[1];
    const files = ['openspec/changes/add-other/tasks.md'];
    assert.deepEqual(checkBranchFiles(row.branch, files, row.has, row.lacks), [
      'course/example/stage-3-reset-years: openspec/changes/add-reset-and-years-term is missing',
    ]);
  });

  it('requires the pins and the README table to name the same four branches', () => {
    const found = checkBranchSet({ 'course/example/stage-1-error-result': 'a' }, readmeExampleTable(readme));
    assert.equal(found.length, 2);
  });

  it('checks what an example branch has and lacks', () => {
    const files = ['specification.md', 'openspec/changes/x/proposal.md'];
    assert.deepEqual(checkBranchFiles('b', files, ['openspec/changes/x'], ['intents']), []);
    assert.deepEqual(checkBranchFiles('b', [...files, 'intents/a.md'], ['README.md'], ['intents']), [
      'b: README.md is missing',
      'b: intents must not be in the branch',
    ]);
  });
});

describe('local links', () => {
  const self = 'https://github.com/apolenkov/ai-pdlc-learning-stage-1';
  const tree: Record<string, string> = {
    'README.md': '# Курс\n## Переход к шагу 2\n',
    docs: '',
    'ai/request.md':
      '[назад](../README.md#переход-к-шагу-2) [нет](../README.md#шаг-9) [файл](../missing.md) [папка](../docs/)',
    'docs/a.md': [
      '[сайт](https://example.org/x)',
      `[свой](${self}/blob/main/README.md#курс)`,
      `[![плашка](${self}/actions/workflows/check.yml/badge.svg)](${self}/actions/workflows/check.yml)`,
      `[ветка](${self}/tree/course/example/stage-1-error-result) [нет ветки](${self}/tree/course/example/none)`,
    ].join(' '),
  };
  const read = (f: string, ref?: string) => (ref ? (f === '.' ? '' : null) : (tree[f] ?? null));
  const refs = ['course/example/stage-1-error-result'];

  it('resolves relative paths, folders and Cyrillic anchors, reports the broken ones', () => {
    const { problems } = checkLocalLinks('ai/request.md', tree['ai/request.md'], read, refs);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /missing heading #шаг-9/);
    assert.match(problems[1], /missing file missing\.md/);
  });

  it('treats links to this repository and its branches as local, leaves the rest for --live', () => {
    const { problems, external } = checkLocalLinks('docs/a.md', tree['docs/a.md'], read, refs);
    assert.deepEqual(problems, [
      `docs/a.md:1: ${self}/actions/workflows/check.yml/badge.svg points to a missing file .github/workflows/check.yml`,
      `docs/a.md:1: ${self}/actions/workflows/check.yml points to a missing file .github/workflows/check.yml`,
      `docs/a.md:1: ${self}/tree/course/example/none names a branch this repository does not have`,
    ]);
    assert.deepEqual(external, ['https://example.org/x']);
  });
});

describe('external links (fetch stubbed, no network)', () => {
  type Page = { status: number; body?: string; url?: string };
  const real = globalThis.fetch;
  const serve = (pages: Record<string, Page>) => {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      const p = pages[url] ?? { status: 404 };
      return { status: p.status, url: p.url ?? url, text: async () => p.body ?? '' };
    }) as unknown as typeof fetch;
  };
  after(() => {
    globalThis.fetch = real;
  });

  it('follows a meta refresh and finds the anchor on the target page', async () => {
    serve({
      'https://site.example/page.html': {
        status: 200,
        body: '<meta http-equiv="refresh" content="0;url=ru/page.html">',
      },
      'https://site.example/ru/page.html': { status: 200, body: '<h2 id="kilo">Kilo</h2>' },
    });
    assert.equal(await checkExternal('https://site.example/page.html#kilo'), null);
    assert.match((await checkExternal('https://site.example/page.html#jira')) ?? '', /no element with id/);
  });

  it('reports a page that ends on the GitHub sign-in form', async () => {
    serve({ 'https://github.example/x': { status: 200, url: 'https://github.com/login?return_to=x' } });
    assert.match((await checkExternal('https://github.example/x')) ?? '', /asks to sign in/);
  });

  it('asks the GitHub API whether private vulnerability reporting is on', async () => {
    const api = 'https://api.github.com/repos/o/r/private-vulnerability-reporting';
    serve({ [api]: { status: 200, body: '{"enabled":false}' } });
    assert.match((await checkExternal('https://github.com/o/r/security/advisories/new')) ?? '', /reporting is off/);
    serve({ [api]: { status: 200, body: '{"enabled":true}' } });
    assert.equal(await checkExternal('https://github.com/o/r/security/advisories/new'), null);
  });

  it('names a 429 rate limit without waiting for retries', async () => {
    serve({ 'https://api.github.com/repos/o/r': { status: 429, body: 'API rate limit exceeded' } });
    assert.match((await checkExternal('https://github.com/o/r')) ?? '', /rate limit reached/);
  });

  it('names the GitHub API rate limit instead of blaming the link', async () => {
    serve({ 'https://api.github.com/repos/o/r': { status: 403, body: '{"message":"API rate limit exceeded"}' } });
    assert.match((await checkExternal('https://github.com/o/r')) ?? '', /rate limit reached; set GH_TOKEN/);
  });
});

describe('the script run against a throwaway repository', () => {
  const script = join(import.meta.dirname, 'check-course.ts');
  const dirs: string[] = [];
  after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  // The script calls git too: keep the developer's own git setup (signing, hooks, templates) and any GIT_DIR or
  // GIT_INDEX_FILE inherited from a hook out of the run, so the tests never commit into an outer repository.
  const isolated = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };

  // A repository on main whose only commit holds a specification.md, with the given pins file.
  const repo = (pins: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'check-course-'));
    dirs.push(dir);
    mkdirSync(join(dir, '.github/scripts'), { recursive: true });
    writeFileSync(join(dir, 'specification.md'), '# Спецификация\n');
    writeFileSync(join(dir, '.github/scripts/example-branches.json'), JSON.stringify(pins));
    const git = (...args: string[]) => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd: dir,
        encoding: 'utf8',
        env: isolated,
      });
      assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-q', '-m', 'init');
    return { dir, head: git('rev-parse', 'HEAD') };
  };
  const run = (dir: string) => spawnSync('node', [script], { cwd: dir, encoding: 'utf8', env: isolated });

  it('prints every result when a branch is missing from the pins file', () => {
    const { dir } = repo({});
    const out = run(dir);
    assert.equal(out.status, 1);
    assert.match(out.stdout, /FAIL .*example-branches\.json: expected exactly/);
    assert.match(out.stdout, /FAIL specification\.md/);
    assert.doesNotMatch(out.stdout, /undefined|Command failed|invalid object name/);
  });

  it('prints every other result when the pins file is not valid JSON', () => {
    const { dir } = repo({});
    writeFileSync(join(dir, '.github/scripts/example-branches.json'), '{ not json');
    const out = run(dir);
    assert.equal(out.status, 1);
    assert.match(out.stdout, /FAIL \.github\/scripts\/example-branches\.json: /);
    assert.match(out.stdout, /FAIL specification\.md/);
    assert.doesNotMatch(out.stdout, /undefined|Command failed|fatal:/);
  });

  it('names a pin that is not a full commit SHA and prints the other results', () => {
    const { dir, head } = repo({});
    const pins = { 'course/example/stage-1-error-result': 123, 'course/example/stage-2-reset': head };
    writeFileSync(join(dir, '.github/scripts/example-branches.json'), JSON.stringify(pins));
    const out = run(dir);
    assert.equal(out.status, 1);
    assert.match(
      out.stdout,
      /FAIL \.github\/scripts\/example-branches\.json: course\/example\/stage-1-error-result: expected a full 40-character commit SHA/,
    );
    assert.match(out.stdout, /FAIL specification\.md/);
    assert.doesNotMatch(out.stdout, /is not a function|Command failed|fatal:/);
  });

  it('reports a file that is missing at a pinned commit instead of stopping', () => {
    const { dir, head } = repo({});
    const names = [
      'course/example/stage-1-error-result',
      'course/example/stage-2-reset',
      'course/example/stage-3-reset-years',
      'course/example/stage-3-ai-payment-summary',
    ];
    writeFileSync(
      join(dir, '.github/scripts/example-branches.json'),
      JSON.stringify(Object.fromEntries(names.map((n) => [n, head]))),
    );
    const out = run(dir);
    assert.equal(out.status, 1);
    assert.match(
      out.stdout,
      /FAIL course\/example\/stage-3-reset-years: openspec\/changes\/add-reset-and-years-term\/specs\/credit-calculator\/spec\.md is missing at/,
    );
    assert.match(out.stdout, /FAIL .*relative links|ok   relative links/);
    assert.doesNotMatch(out.stdout, /Command failed|fatal:/);
  });
});
