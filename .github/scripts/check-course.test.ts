import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { anchors, checkBranchFiles, checkLocalLinks, checkMainSpec, checkStage1Spec, checkStage2Spec, links, metaRefresh, scenarios, slug } from './check-course.ts';

const table = (rows: string[][]) => ['| Сценарий | Вход | Ожидаемый результат |', '| --- | --- | --- |', ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const START = [
  ['Обычная ставка', '3 000 000 ₽; 16%; 240 месяцев', 'Ежемесячный платёж 41 738 ₽'],
  ['Нулевая ставка', '120 000 ₽; 0%; 12 месяцев', 'Ежемесячный платёж 10 000 ₽'],
  ['Недопустимая сумма', '0 ₽; 16%; 240 месяцев', 'Ошибка суммы'],
  ['Недопустимый срок', '120 000 ₽; 0%; 1,5 месяца', 'Ошибка срока'],
];
const FIFTH = ['Успешный расчёт, затем ошибка', 'Сначала 120 000 ₽; 0%; 12 месяцев, затем 1,5 месяца', 'Сначала 10 000 ₽; затем ошибка у поля срока и «—»'];
const RESETS = [
  ['Сброс после успешного расчёта', 'Расчёт, затем «Сбросить»', 'Исходные значения, «—»'],
  ['Сброс после ошибки', 'Ошибка, затем «Сбросить»', 'Исходные значения, «—»'],
  ['Повторный сброс', '«Сбросить» дважды', 'Исходные значения, «—»'],
];
const spec = (rules: string, rows: string[][], open: string) => `# Кредитный калькулятор\n\n## Требования и сценарии\n\n${rules}\n\n${table(rows)}\n\n## Открытые вопросы\n\n${open}\n\n## Условия готовности\n\nТекст.\n`;
const MAIN = spec('Допустимы положительные значения.', START, 'Что делать с предыдущим результатом: сохранять или очищать?');
const RULE = 'При ошибочном вводе предыдущий результат очищается и заменяется на «—». Сообщение об ошибке указывает ошибочное поле.';
const STAGE1 = spec(RULE, [...START, FIFTH], 'Для данного упражнения открытых вопросов нет.');
const STAGE2 = spec(`${RULE}\n\nДействие «Сбросить» возвращает исходные значения.`, [...START, FIFTH, ...RESETS], 'Для данного упражнения открытых вопросов нет.');

describe('Markdown helpers', () => {
  it('reads the scenario table and ignores tables inside code fences', () => {
    const md = `\`\`\`md\n${table([['Чужой', 'а', 'б']])}\n\`\`\`\n\n${table(START)}\n\nТекст после таблицы.`;
    assert.deepEqual(scenarios(md).map((s) => s.name), START.map((r) => r[0]));
  });

  it('builds GitHub anchors for Cyrillic headings and numbers duplicates', () => {
    assert.equal(slug('Переход к шагу 2 на следующей ветке'), 'переход-к-шагу-2-на-следующей-ветке');
    assert.equal(slug('Шаг 3: изменение в `OpenSpec`'), 'шаг-3-изменение-в-openspec');
    assert.deepEqual([...anchors('# Итог\n## Итог\n```\n# не заголовок\n```')], ['итог', 'итог-1']);
  });

  it('finds inline, image, auto and reference links outside code', () => {
    const md = '[a](x.md) ![b](img.gif) <https://e.example/> `[c](no.md)`\n[ref]: https://r.example/p\n```\n[d](no2.md)\n```';
    assert.deepEqual(links(md).map((l) => l.target), ['x.md', 'img.gif', 'https://e.example/', 'https://r.example/p']);
  });

  it('reads the target of a meta refresh redirect', () => {
    assert.equal(metaRefresh('<meta http-equiv="refresh" content="0;url=ru/page.html">'), 'ru/page.html');
    assert.equal(metaRefresh('<meta charset="utf-8">'), null);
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
    const edited = STAGE1.replace('41 738 ₽', '41 739 ₽').replace(RULE, '');
    const found = checkStage1Spec(edited, MAIN);
    assert.ok(found.some((p) => p.includes('«Обычная ставка» changed')));
    assert.ok(found.some((p) => p.includes('clearing rule') || p.includes('rule «previous result')));
  });

  it('rejects a step 1 answer with a sixth scenario or a remaining open question', () => {
    const found = checkStage1Spec(spec(RULE, [...START, FIFTH, FIFTH], 'Вопрос остался.'), MAIN);
    assert.ok(found.some((p) => p.includes('expected 5 scenarios, found 6')));
    assert.ok(found.some((p) => p.includes('open questions')));
  });

  it('accepts the step 2 answer and rejects a missing reset scenario', () => {
    assert.deepEqual(checkStage2Spec(STAGE2, STAGE1), []);
    const short = spec(`${RULE}\n\nДействие «Сбросить».`, [...START, FIFTH, ...RESETS.slice(0, 2)], 'Нет.');
    assert.ok(checkStage2Spec(short, STAGE1).some((p) => p.includes('expected 8 scenarios, found 7')));
  });

  it('checks what an example branch has and lacks', () => {
    const files = ['specification.md', 'openspec/changes/x/proposal.md'];
    assert.deepEqual(checkBranchFiles('b', files, ['openspec/changes/x'], ['intents']), []);
    assert.deepEqual(checkBranchFiles('b', [...files, 'intents/a.md'], ['README.md'], ['intents']), ['b: README.md is missing', 'b: intents must not be in the branch']);
  });
});

describe('local links', () => {
  const tree: Record<string, string> = {
    'README.md': '# Курс\n## Переход к шагу 2\n',
    'ai/request.md': '[назад](../README.md#переход-к-шагу-2) [нет](../README.md#шаг-9) [файл](../missing.md)',
    'docs/a.md': '[сайт](https://example.org/x) [свой](https://github.com/apolenkov/ai-pdlc-learning-stage-1/blob/main/README.md#курс) [плашка](https://github.com/apolenkov/ai-pdlc-learning-stage-1/actions/workflows/check.yml)',
  };
  const read = (f: string) => tree[f] ?? null;

  it('resolves relative paths and Cyrillic anchors, reports the broken ones', () => {
    const { problems } = checkLocalLinks('ai/request.md', tree['ai/request.md'], read);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /missing heading #шаг-9/);
    assert.match(problems[1], /missing file missing\.md/);
  });

  it('treats links to this repository as local and leaves the rest for the online pass', () => {
    const { problems, external } = checkLocalLinks('docs/a.md', tree['docs/a.md'], read);
    assert.deepEqual(problems, ['docs/a.md:1: https://github.com/apolenkov/ai-pdlc-learning-stage-1/actions/workflows/check.yml points to a missing file .github/workflows/check.yml']);
    assert.deepEqual(external, ['https://example.org/x']);
  });
});
