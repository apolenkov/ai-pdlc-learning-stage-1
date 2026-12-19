# Как предложить изменение

Этот репозиторий хранит учебный комплект шага 1 курса. Сюда приходят правки самого комплекта: опечатки, уточнения заданий, исправленные ссылки, новые проверки. Решения упражнения учеников сюда не принимаются: ученик работает в своем fork на личной ветке `course/<логин>/...` и не сливает ее в общую `main` ([README](README.md), [AGENTS.md](AGENTS.md)).

Pull request и issue можно писать по-русски или по-английски. English summary: fork the repository, branch from `main`, run the check below, and open a pull request to `main` with a conventional commit title.

## Порядок

1. Сделайте fork и создайте ветку от `main` с понятным именем, например `docs/fix-link` или `fix/scenario-wording`. Ветки `course/example/*` хранят зафиксированный разобранный пример и меняются только отдельной задачей сопровождения.
2. Внесите правку. `main` должна остаться нерешенным упражнением: в `specification.md` четыре сценария и открытый вопрос. Не добавляйте решение шага 1 и не кладите в корень `package.json`.
3. Запустите проверку локально, как описано в [docs/repository-check.md](docs/repository-check.md). Нужен Node.js версии из [`.node-version`](.github/scripts/.node-version):

   ```sh
   git fetch origin
   node --test .github/scripts/check-course.test.ts
   node .github/scripts/check-course.ts
   cd .github/scripts
   npm ci --ignore-scripts
   npm run check
   ```

4. Откройте pull request в `main` по [шаблону](.github/pull_request_template.md). Он запускает workflow [`check`](.github/workflows/check.yml): содержимое курса, локальные ссылки, типы, линтер, формат и тесты скрипта проверки. Внешние ссылки проверяет отдельный ручной workflow `links`.
5. Слияние делает автор репозитория после проверки diff. Автор не одобряет собственный запрос, ИИ и автоматическая проверка одобрение не заменяют.

## Сообщения коммитов и описание

- Заголовок коммита в формате [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `docs(readme): fix a link`, `fix(check): keep example pins in sync`.
- Историю `main` не переписывают: force push и удаление `main` запрещены правилом репозитория.
- Не пишите в коммиты и описания номера задач из внутренних трекеров, ссылки на сессии ИИ-агентов, адреса и имена внутренних машин. Репозиторий открыт.
- Не сохраняйте в Git секреты, токены и персональные данные.

## Если правка меняет проверку

Скрипт проверки лежит в [`.github/scripts`](.github/scripts). Покрытие тестами скрипта не снижайте: пороги записаны в `npm test`. Исключения из линтеров не добавляйте без причины в комментарии рядом. Версии инструментов закреплены в `package-lock.json` и обновляются через Dependabot.

## Уязвимости

Об уязвимостях не пишите в публичные issue и pull request. Порядок описан в [SECURITY.md](SECURITY.md).
